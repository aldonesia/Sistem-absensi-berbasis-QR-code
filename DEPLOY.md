# Deploy: presensi.alfalahassalam.my.id (Ubuntu 24.04 VPS + Cloudflare Tunnel)

```
Phone / TV browser ──HTTPS──> Cloudflare ──tunnel──> cloudflared (container) ──> absensi:1116 (container)
                                                                                  └─ PGlite DB + uploads (Docker volumes)
```

- HTTPS is handled by Cloudflare. The VPS opens **no web ports**: only SSH is allowed in.
- The app port is bound to `127.0.0.1:1116` on the VPS (for health checks only).
- Files used: `compose.prod.yaml`, `.env.production.example`, `scripts/backup.sh`,
  `scripts/disable-demo-account.sh`.

Placeholders below: `VPS_IP` = server IP, `deploy` = the admin user you create on the VPS.

---

## 1. Cloudflare: create the tunnel (dashboard, done by the domain owner)

1. Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** →
   type **Cloudflared** → name it `presensi-vps` → Save.
2. On the "Install connector" page pick **Docker** and copy the long token after `--token`.
   Keep it secret; it goes into `.env` in step 5. Do **not** run the shown command.
3. **Public hostname** tab → Add:
   - Subdomain: `presensi` · Domain: `alfalahassalam.my.id` · Path: empty
   - Service type: `HTTP` · URL: `absensi:1116`
4. DNS → check a proxied `CNAME presensi → <id>.cfargotunnel.com` was created and that no
   other `A`/`AAAA` record for `presensi` exists.
5. Recommended: SSL/TLS → Edge Certificates → **Always Use HTTPS** = On.

## 2. VPS base setup (as root, first login)

```bash
timedatectl set-timezone Asia/Jakarta
apt-get update && apt-get -y upgrade
apt-get install -y unattended-upgrades rsync
adduser deploy                      # choose a strong password (used for sudo)
usermod -aG sudo deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/
chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh && chmod 600 /home/deploy/.ssh/authorized_keys
```

From your own computer, confirm `ssh deploy@VPS_IP` works **with the key** before continuing.
Then harden SSH and enable the firewall (only SSH inbound; the tunnel is outbound-only):

```bash
cat >/etc/ssh/sshd_config.d/99-hardening.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
EOF
sshd -t && systemctl reload ssh
ufw allow OpenSSH && ufw --force enable && ufw status
```

Keep your current SSH session open and test a **new** `ssh deploy@VPS_IP` login before closing it.

Low-memory VPS (≤ 2 GB RAM): make sure there is swap so the Docker build does not fail.
First check what already exists (many VPS images ship with a swap file):

```bash
swapon --show && free -h && grep -n swap /etc/fstab
```

If `swapon --show` already lists swap of about 1 GB or more, skip this. If it prints nothing:

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

(`fallocate: Text file busy` means `/swapfile` already exists and is in use: nothing to do.)

## 3. Install Docker (official repository)

```bash
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker deploy      # log out and back in afterwards
sudo mkdir -p /opt/presensi/app /opt/presensi/backups && sudo chown -R deploy:deploy /opt/presensi
```

## 4. Get the code (on the VPS, as `deploy`)

The `deploy` branch lives in the public fork `aldonesia/Sistem-absensi-berbasis-QR-code`
(the original repo is read-only for us). No GitHub login is needed to clone it.

```bash
sudo apt-get install -y git
git clone --branch deploy https://github.com/aldonesia/Sistem-absensi-berbasis-QR-code.git /opt/presensi/app
cd /opt/presensi/app && git log --oneline -1 && ls compose.prod.yaml scripts/backup.sh
```

`/opt/presensi/app` must be empty for the clone to work (it is, right after step 3).

## 5. Configure `.env` on the VPS

```bash
cd /opt/presensi/app
cp .env.production.example .env && chmod 600 .env
sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -hex 32)|" .env
sed -i "s|^SEED_DEFAULT_PASSWORD=.*|SEED_DEFAULT_PASSWORD=$(openssl rand -hex 24)|" .env
sed -i "s|^DISPLAY_KEY=.*|DISPLAY_KEY=$(openssl rand -hex 32)|" .env
nano .env    # paste the tunnel token after TUNNEL_TOKEN= ; check APP_URL, school coordinates, hours, WORK_DAYS, HOLIDAYS
grep -E '^(APP_URL|SESSION_SECRET|TUNNEL_TOKEN|SEED_DEFAULT_PASSWORD|DISPLAY_KEY)=.+' .env | cut -d= -f1   # must list all 5
```

`APP_URL` must be exactly `https://presensi.alfalahassalam.my.id` (it is printed inside every QR code).

`DISPLAY_KEY` lets the display mini PC open `/display` without logging in (see
`kiosk/windows/README.md`). Show it when setting up the mini PC with
`grep '^DISPLAY_KEY=' /opt/presensi/app/.env`. To lock out a lost or stolen display, put a new value
in `.env`, run `docker compose -f compose.prod.yaml up -d`, and give the new key to the remaining displays.

## 6. Start the app only (not public yet)

```bash
cd /opt/presensi/app
docker compose -f compose.prod.yaml up -d --build absensi
docker compose -f compose.prod.yaml ps          # wait until absensi is "healthy"
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:1116/login   # 200
```

## 7. Lock down accounts BEFORE going public (important)

**Why:** on the login page, *Daftar / aktivasi* lets **anyone who knows an employee number**
(`NNN/SPALFASS`, sequential) set the password of an account that has not been activated yet.
That includes the super admin (`025/SPALFASS`) and admins (`001`–`004/SPALFASS`).

1. From your computer open a private tunnel to the app:
   `ssh -L 1116:127.0.0.1:1116 deploy@VPS_IP`, then browse to `http://localhost:1116/login`.
2. Activate (*Daftar*) at least `025/SPALFASS` and `001`–`004/SPALFASS`, ideally with each owner
   choosing their own password. Log in as the super admin and check the dashboard works.
3. Deactivate the built-in demo account (hard-coded password, hidden from the dashboard):

   ```bash
   /opt/presensi/app/scripts/disable-demo-account.sh
   ```

After going public, ask all other staff to activate their accounts quickly; until they do, their
accounts can be claimed by someone who guesses the number.

## 8. Go public: start the tunnel

```bash
cd /opt/presensi/app
docker compose -f compose.prod.yaml up -d
docker compose -f compose.prod.yaml logs cloudflared | grep -i "registered tunnel connection"   # expect 4 lines
curl -s -o /dev/null -w '%{http_code}\n' https://presensi.alfalahassalam.my.id/login               # 200
```

Then check on a phone (mobile data, not school Wi-Fi): login, `/scan` camera opens, location
permission works, and the TV `/display` shows a QR whose link starts with
`https://presensi.alfalahassalam.my.id/a/`.

## 9. Daily backups

As `deploy` (no sudo needed; `deploy` is in the `docker` group and owns `/opt/presensi`):

```bash
/opt/presensi/app/scripts/backup.sh      # run once now: must end with "Backup written: ..."
( crontab -l 2>/dev/null | grep -v 'scripts/backup.sh'; \
  echo '30 2 * * * /opt/presensi/app/scripts/backup.sh >> /opt/presensi/backup.log 2>&1' ) | crontab -
crontab -l                               # shows the 02:30 line once
```

Check the result the next morning with `tail /opt/presensi/backup.log`.

The app is offline for a few seconds at 02:30 WIB. Only the **7 newest** archives are kept in
`/opt/presensi/backups` (older ones are deleted after each successful backup; change it with
`KEEP_COUNT=14` in front of the command in the cron line). Copy them off the VPS regularly,
e.g. from your computer:
`rsync -a -e 'ssh -p 20242' deploy@VPS_IP:/opt/presensi/backups/ ./presensi-backups/`.

Note: the app itself deletes attendance older than about two months (see readme). Download the
monthly report from the admin dashboard if you need longer history.

**Restore** (replaces current data):

```bash
cd /opt/presensi/app && docker compose -f compose.prod.yaml stop absensi
C=$(docker compose -f compose.prod.yaml ps -aq absensi)
docker run --rm --volumes-from "$C" -v /opt/presensi/backups:/backup alpine:3.21 \
  sh -c 'rm -rf /app/data/* /app/uploads/* && tar -xzf /backup/presensi-YYYYMMDD-HHMMSS.tar.gz -C /app'
docker compose -f compose.prod.yaml start absensi
```

## 10. Updating to a new version

First bring the new code into the fork's `deploy` branch (on your computer, in this repo):

```bash
git fetch origin                     # origin = annisashadrina/Sistem-absensi-berbasis-QR-code
git switch deploy && git merge origin/main
git push fork deploy                 # fork = aldonesia/Sistem-absensi-berbasis-QR-code
```

Then on the VPS:

```bash
/opt/presensi/app/scripts/backup.sh
cd /opt/presensi/app && git pull --ff-only
docker compose -f compose.prod.yaml up -d --build
```

Database migrations run automatically on start. `.env` (ignored by git) and the data volumes are kept.
Never edit tracked files directly on the VPS, or `git pull --ff-only` will refuse to update.

## Rules (to avoid data loss)

- **Never** run `docker compose ... down -v` (deletes the database and attachments).
- **Never** run `npm run reseed` in production (wipes all data).
- After editing `.env`: `docker compose -f compose.prod.yaml up -d --force-recreate`.
- Logs: `docker compose -f compose.prod.yaml logs -f absensi` (the first start prints the seed
  password; logs are only readable by users in the `docker` group).
