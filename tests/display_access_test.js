// Akses layar presensi lewat DISPLAY_KEY. Tidak menyentuh database:
// permintaan tanpa cookie sesi tidak pernah memanggil verifySession.
import assert from 'node:assert/strict';
import config from '../src/config.js';

const KEY = 'a'.repeat(16) + 'B'.repeat(16) + '0123456789abcdef';
config.displayKey = KEY;
config.sessionSecret = 'test-session-secret';
config.nodeEnv = 'development';

const {
  DISPLAY_COOKIE,
  isValidDisplayKey,
  hasDisplayAccess,
  requireAdminOrDisplay,
} = await import('../src/middlewares/displayAccess.js');
const { default: app } = await import('../src/app.js');

function fakeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function runGuard(req) {
  const res = fakeRes();
  let passed = false;
  requireAdminOrDisplay(req, res, () => { passed = true; });
  return { passed, status: res.statusCode };
}

const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
const get = (path, cookie) =>
  fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });

try {
  // Validasi kunci
  assert.equal(isValidDisplayKey(KEY), true);
  assert.equal(isValidDisplayKey(KEY + 'x'), false);
  assert.equal(isValidDisplayKey(''), false);
  assert.equal(isValidDisplayKey(['x']), false);

  // Kunci benar -> cookie layar + redirect ke /display tanpa kunci di alamat
  const ok = await get(`/display?key=${KEY}`);
  assert.equal(ok.status, 302);
  assert.equal(ok.headers.get('location'), '/display');
  const setCookie = ok.headers.get('set-cookie');
  assert.match(setCookie, new RegExp(`^${DISPLAY_COOKIE}=[0-9a-f]{64};`));
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.ok(!setCookie.includes(KEY), 'cookie tidak boleh berisi kunci asli');
  const displayCookie = setCookie.split(';')[0];

  // Cookie layar membuka halaman /display
  const page = await get('/display', displayCookie);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<html/i);

  // Kunci salah / tanpa akses -> ke login, tanpa cookie
  const bad = await get('/display?key=salah');
  assert.equal(bad.status, 302);
  assert.equal(bad.headers.get('location'), '/login?redirect=/display');
  assert.equal(bad.headers.get('set-cookie'), null);
  const none = await get('/display');
  assert.equal(none.headers.get('location'), '/login?redirect=/display');
  const forged = await get('/display', `${DISPLAY_COOKIE}=${'0'.repeat(64)}`);
  assert.equal(forged.headers.get('location'), '/login?redirect=/display');

  // Cookie layar TIDAK membuka halaman/API lain
  assert.equal((await get('/admin', displayCookie)).headers.get('location'), '/login?redirect=/admin');
  assert.equal((await get('/api/qr/current', displayCookie)).status, 401);
  assert.equal((await get('/api/admin/employees', displayCookie)).status, 401);
  assert.equal((await get('/api/qr/live-display')).status, 401);

  // Penjaga API live-display
  const cookieValue = displayCookie.split('=')[1];
  assert.equal(runGuard({ cookies: { [DISPLAY_COOKIE]: cookieValue } }).passed, true);
  assert.equal(runGuard({ cookies: {}, user: { admin_access: 'ADMIN' } }).passed, true);
  assert.equal(runGuard({ cookies: {}, user: { admin_access: null } }).status, 403);
  assert.equal(runGuard({ cookies: {} }).status, 401);

  // Mengganti kunci mencabut cookie lama
  config.displayKey = 'Z'.repeat(40);
  assert.equal(hasDisplayAccess({ cookies: { [DISPLAY_COOKIE]: cookieValue } }), false);
  // Kunci terlalu pendek -> fitur mati
  config.displayKey = 'pendek';
  assert.equal(isValidDisplayKey('pendek'), false);
  assert.equal((await get('/display?key=pendek')).headers.get('set-cookie'), null);

  console.log('PASS: kunci layar (cookie, redirect, kunci salah/palsu, batas akses, rotasi, kunci pendek)');
} finally {
  server.close();
}
