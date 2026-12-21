import crypto from "node:crypto";
import config from "../config.js";
import { requireAdmin } from "./authMiddleware.js";

// Akses layar presensi tanpa login (mini PC / TV).
// Perangkat layar membuka /display?key=DISPLAY_KEY; server memasang cookie
// khusus layar yang HANYA membuka halaman /display dan /api/qr/live-display.
// Mengganti DISPLAY_KEY (atau SESSION_SECRET) di .env mencabut semua perangkat.

export const DISPLAY_COOKIE = "absensi_display";
export const MIN_DISPLAY_KEY_LENGTH = 32;
// Chrome membatasi umur cookie maksimal 400 hari.
const COOKIE_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;

const configuredKey = String(config.displayKey || "").trim();
if (configuredKey && configuredKey.length < MIN_DISPLAY_KEY_LENGTH) {
  console.warn(
    `[CONFIG] DISPLAY_KEY terlalu pendek (< ${MIN_DISPLAY_KEY_LENGTH} karakter); akses layar tanpa login dimatikan.`,
  );
}

function activeKey() {
  const key = String(config.displayKey || "").trim();
  return key.length >= MIN_DISPLAY_KEY_LENGTH ? key : "";
}

// Nilai cookie = HMAC dari kunci, jadi kunci asli tidak pernah tersimpan di cookie.
function cookieValueFor(key) {
  return crypto
    .createHmac("sha256", config.sessionSecret)
    .update(`display-v1:${key}`)
    .digest("hex");
}

// Perbandingan waktu-konstan (panjang input disamakan lewat hash).
function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function isDisplayKeyEnabled() {
  return Boolean(activeKey());
}

export function isValidDisplayKey(candidate) {
  const key = activeKey();
  return Boolean(key) && typeof candidate === "string" && safeEqual(candidate, key);
}

export function hasDisplayAccess(req) {
  const key = activeKey();
  const value = req.cookies?.[DISPLAY_COOKIE];
  return Boolean(key) && typeof value === "string" && safeEqual(value, cookieValueFor(key));
}

export function setDisplayCookie(res) {
  res.cookie(DISPLAY_COOKIE, cookieValueFor(activeKey()), {
    httpOnly: true,
    secure: config.nodeEnv === "production",
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE_MS,
  });
}

export function isAdminUser(user) {
  return Boolean(user) && ["ADMIN", "SUPER_ADMIN"].includes(user.admin_access);
}

// Admin yang login ATAU perangkat layar yang sah; selain itu respons sama
// seperti requireAdmin (401/403).
export function requireAdminOrDisplay(req, res, next) {
  if (isAdminUser(req.user) || hasDisplayAccess(req)) return next();
  return requireAdmin(req, res, next);
}
