import express from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../../db/index.js';
import { DEFAULT_PASSWORD } from '../../db/seed_data.js';
import { login, logout, AuthError, INVALID_CREDENTIALS_MESSAGE } from '../services/authService.js';
import {
  loginRateLimit,
  recordLoginFailure,
  resetLoginFailures
} from '../middlewares/rateLimiter.js';
import { requireAuth } from '../middlewares/authMiddleware.js';
import config from '../config.js';

const router = express.Router();

router.post('/login', loginRateLimit, async (req, res) => {
  try {
    const { identifier, password } = req.body ?? {};

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'NIK / Email dan kata sandi wajib diisi.'
      });
    }

    // Tolak tipe data aneh (objek/array) dan input berukuran berlebihan
    if (
      typeof identifier !== 'string' ||
      typeof password !== 'string' ||
      identifier.length > 150 ||
      password.length > 128
    ) {
      recordLoginFailure(req);
      return res.status(401).json({
        success: false,
        message: INVALID_CREDENTIALS_MESSAGE
      });
    }

    const clientInfo = {
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };

    const { employee, rawSessionToken, expiresAt } = await login(
      identifier.trim(),
      password,
      clientInfo
    );

    resetLoginFailures(req);

    // Set secure persistent cookie
    res.cookie('absensi_session', rawSessionToken, {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      expires: expiresAt
    });

    return res.json({
      success: true,
      message: 'Login berhasil.',
      user: employee
    });
  } catch (err) {
    if (err instanceof AuthError) {
      // Hanya kegagalan kredensial yang dihitung sebagai percobaan gagal
      if (err.message === INVALID_CREDENTIALS_MESSAGE) {
        recordLoginFailure(req);
      }
      return res.status(401).json({
        success: false,
        message: err.message
      });
    }

    // Error tak terduga (DB, bug): jangan bocorkan detail ke klien
    console.error('[LOGIN_ERROR]', err);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server. Silakan coba lagi.'
    });
  }
});

// Pendaftaran hanya dapat dilakukan sekali pada akun yang masih memakai
// kata sandi awal; akun dengan kata sandi yang sudah diubah tidak ditimpa.
router.post('/register', loginRateLimit, async (req, res) => {
  const { identifier, password } = req.body ?? {};
  const invalid = () => res.status(400).json({ success: false, message: 'Akun tidak tersedia untuk pendaftaran. Hubungi admin jika sudah pernah mendaftar.' });
  if (typeof identifier !== 'string' || !identifier.trim() || identifier.length > 150) { recordLoginFailure(req); return invalid(); }
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return res.status(400).json({ success: false, message: 'Kata sandi minimal 12 karakter, maksimal 72 byte, dan harus berisi huruf besar, huruf kecil, serta angka.' });
  }
  try {
    const db = await getDb();
    const found = await db.query("SELECT id, password_hash, registration_completed FROM employees WHERE UPPER(employee_number)=UPPER($1) AND role='EMPLOYEE' AND status='ACTIVE'", [identifier.trim()]);
    const employee = found.rows[0];
    if (!employee || employee.registration_completed || !(await bcrypt.compare(DEFAULT_PASSWORD, employee.password_hash))) { recordLoginFailure(req); return invalid(); }
    const hash = await bcrypt.hash(password, 12);
    const changed = await db.query(`UPDATE employees SET password_hash=$1, registration_completed=TRUE, updated_at=CURRENT_TIMESTAMP
      WHERE id=$2 AND registration_completed=FALSE AND password_hash=$3 RETURNING id`, [hash, employee.id, employee.password_hash]);
    if (!changed.rows.length) { recordLoginFailure(req); return invalid(); }
    await db.query('UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE employee_id=$1 AND revoked_at IS NULL', [employee.id]);
    await db.query("INSERT INTO audit_logs (employee_id, action, ip_address, user_agent) VALUES ($1, 'ACCOUNT_REGISTERED', $2, $3)", [employee.id, req.ip || null, req.get('user-agent') || null]);
    resetLoginFailures(req);
    return res.json({ success: true, message: 'Akun berhasil dibuat. Silakan masuk.' });
  } catch (error) {
    console.error('[REGISTRATION_ERROR]', error.message);
    return res.status(500).json({ success: false, message: 'Pendaftaran gagal. Silakan hubungi admin.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const token = req.cookies?.absensi_session;
    const clientInfo = {
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };
    if (token) {
      await logout(token, clientInfo);
    }
    res.clearCookie('absensi_session');
    return res.json({
      success: true,
      message: 'Logout berhasil.'
    });
  } catch (err) {
    res.clearCookie('absensi_session');
    return res.json({
      success: true,
      message: 'Sesi dibersihkan.'
    });
  }
});

router.get('/me', (req, res) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      authenticated: false,
      user: null
    });
  }

  return res.json({
    success: true,
    authenticated: true,
    user: req.user
  });
});

export default router;
