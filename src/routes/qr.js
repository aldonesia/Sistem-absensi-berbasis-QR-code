import express from 'express';
import { getCurrentQr } from '../services/qrService.js';
import { getTop5Early, getTodayLiveFeed } from '../services/attendanceService.js';
import config from '../config.js';
import { requireAdmin } from '../middlewares/authMiddleware.js';
import { requireAdminOrDisplay } from '../middlewares/displayAccess.js';

const router = express.Router();

// Token QR hanya boleh dilihat admin / super admin, atau perangkat layar
// yang memegang DISPLAY_KEY, agar pegawai tidak bisa mengambilnya lewat API.

/**
 * Endpoint untuk polling token QR aktif (khusus admin) (berubah setiap 5 detik)
 */
router.get('/current', requireAdmin, async (req, res) => {
  try {
    const qrData = await getCurrentQr();

    return res.json({
      success: true,
      data: qrData
    });
  } catch (err) {
    console.error('[QR_ERROR]', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal menghasilkan token QR.'
    });
  }
});

/**
 * Endpoint data terintegrasi untuk Layar Display Monitor (TV Kiosk)
 * Mengembalikan: QR aktif, Top 5 Terawal, Live Feed terkini, dan Jam Server
 */
router.get('/live-display', requireAdminOrDisplay, async (req, res) => {
  try {
    const qrData = await getCurrentQr();
    const top5 = await getTop5Early();
    const liveFeed = await getTodayLiveFeed(null, 10);
    const now = new Date();

    return res.json({
      success: true,
      serverTime: now.toISOString(),
      displayDate: now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: config.timezone }),
      config: {
        officeName: config.officeName,
        checkInLimit: config.checkInLimit,
        checkInEnd: config.checkInEnd,
        checkOutStart: config.checkOutStart
      },
      qr: qrData,
      top5,
      liveFeed
    });
  } catch (err) {
    console.error('[DISPLAY_ERROR]', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat data display.'
    });
  }
});

export default router;
