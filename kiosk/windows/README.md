# Attendance display on a Windows 11 mini PC

Turns a low-power mini PC (tested target: Intel Celeron J3355, 6 GB RAM, 128 GB eMMC,
Windows 11 Pro) into a screen that shows `https://presensi.alfalahassalam.my.id/display`
automatically after every power-on.

How it works:

- A standard local account (`display`) signs in automatically at boot.
- A scheduled task starts `start-display.cmd`, which waits until the server answers, then opens
  Chrome full screen (kiosk mode) on `/display`. If Chrome closes or crashes it reopens in 10 s.
- No login: the launcher opens `/display?key=...` with the server's `DISPLAY_KEY`. The server
  then gives this Chrome a display-only cookie (it opens nothing but the QR display) and removes
  the key from the address.
- The PC restarts itself every day at 04:30 to clear memory and finish Windows updates.
- Windows extras that use CPU/RAM/eMMC in the background are switched off (search indexing,
  widgets, background apps, OneDrive, Edge preloading, hibernation).

Expected use on the J3355: Windows ~2-2.5 GB RAM + Chrome ~0.3-0.5 GB, leaving plenty free.
Most CPU goes to the page's own animation (QR countdown bar and clock).

---

## 1. BIOS (once)

Open the BIOS (usually `Del` or `F2` at power-on) and set **Restore on AC power loss / After
power failure = Power On**, so the PC starts by itself after a power cut. Save and exit.

## 2. Windows basics (signed in with your admin account)

1. Connect to the network and run **Settings > Windows Update** until no updates remain.
2. Install **Google Chrome** from <https://www.google.com/chrome/>.
3. Set the screen to **1920 x 1080** in **Settings > System > Display**, even on a 4K TV. The
   built-in Intel HD 500 graphics struggles at 4K, and 1080p is plenty for a QR code.
4. Turn **off**: **Settings > Accounts > Sign-in options > "For improved security, only allow
   Windows Hello sign-in"** (otherwise automatic sign-in does not work).

## 3. Create the display account

**Settings > Accounts > Other users > Add account > "I don't have this person's sign-in
information" > "Add a user without a Microsoft account"**

- User name: `display`
- A password you choose (needed once for automatic sign-in). Leave it as a **standard user**.

## 4. Run the setup script (as admin)

Copy the `kiosk\windows` folder to the PC (USB stick, or download the three files from the
`deploy` branch on GitHub).

Get the display key from the server (on the VPS, as `deploy`):

```bash
grep '^DISPLAY_KEY=' /opt/presensi/app/.env
```

Then open **Terminal (Admin)** / **PowerShell (Admin)** in the copied folder and paste the key
(the part after `DISPLAY_KEY=`) in place of `PASTE_KEY_HERE`:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup-kiosk.ps1 -KioskUser display -DisplayKey PASTE_KEY_HERE
```

It ends by listing two tasks, `Presensi Display` and `Presensi Daily Restart`, both `Ready`.
The key is saved in `C:\PresensiKiosk\display-key.txt`, readable only by `display`,
Administrators and SYSTEM. Different restart time: add `-RebootTime 05:00`.

## 5. Automatic sign-in for `display`

Download **Autologon** from Microsoft Sysinternals:
<https://learn.microsoft.com/sysinternals/downloads/autologon>.
Run `Autologon64.exe`, enter Username `display`, Domain = this PC's name (pre-filled) and the
password from step 3, click **Enable**. Autologon stores the password encrypted, not in plain text.

## 6. First start as `display` (once, with keyboard and mouse)

1. Restart. Windows signs in as `display`; ~15 s later Chrome opens full screen on the QR display,
   without any login.
   - If it shows the **login page** instead, the key is missing or wrong: rerun step 4 with the
     exact `DISPLAY_KEY` from the server.
2. To change a setting for this account, exit kiosk (see *Maintenance*), then:
   - **Settings > System > Notifications**: turn on **Do not disturb**.
   - **Settings > Apps > Startup**: turn everything off.
   - Search **"Adjust the appearance and performance of Windows"** > **Adjust for best performance** > OK.
3. Restart once more and check the display comes back on its own.

After that you can unplug the keyboard and mouse. The display cookie only opens the QR display,
not the admin dashboard, so a keyboard left at the TV is not an admin login.

## Maintenance

- **Leave kiosk mode:** `Ctrl+Alt+Del` > **Task Manager** > end **Windows Command Processor**
  (*Presensi display*) first, then press `Alt+F4` on Chrome. Otherwise Chrome reopens in 10 s.
  Or simply `Ctrl+Alt+Del` > **Sign out** and sign in with your admin account.
- **Back to the display:** restart the PC.
- **Screen shows the login page:** the server's `DISPLAY_KEY` changed (or was removed). Rerun
  step 4 with the current key, then restart.
- **Mini PC lost or stolen:** change `DISPLAY_KEY` on the server (see `DEPLOY.md` step 5); the old
  key and cookie stop working immediately.
- **Screen shows the desktop for a long time after boot:** the server is unreachable; the launcher
  keeps retrying every 5 s and opens Chrome as soon as the site answers.
- **Remove everything:** in PowerShell (Admin):

  ```powershell
  Unregister-ScheduledTask -TaskName 'Presensi Display','Presensi Daily Restart' -Confirm:$false
  Remove-Item C:\PresensiKiosk -Recurse -Force
  ```

  then run Autologon again and click **Disable**.
