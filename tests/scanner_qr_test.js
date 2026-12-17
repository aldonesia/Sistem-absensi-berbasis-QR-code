import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';

const url = `https://contoh.ngrok-free.dev/a/${'a1'.repeat(24)}`;
const png = PNG.sync.read(await QRCode.toBuffer(url, {
  errorCorrectionLevel: 'M', margin: 2, width: 320,
  color: { dark: '#0a3d24', light: '#ffffff' }
}));
const pixels = new Uint8ClampedArray(png.data);
assert.equal(jsQR(pixels, png.width, png.height)?.data, url);

// Jalankan loop scanner yang sebenarnya dengan frame QR dan API bawaan yang macet.
const source = fs.readFileSync(new URL('../public/js/scan.js', import.meta.url), 'utf8');
const section = source.slice(source.indexOf('let barcodeDetector = null;'), source.indexOf('// Parsing nilai hasil scan'));
let detected = null;
const cameraStatusText = { textContent: '' };
const context = vm.createContext({
  window: { jsQR, BarcodeDetector: true },
  BarcodeDetector: class { detect() { return new Promise(() => {}); } },
  cameraVideo: { readyState: 2, videoWidth: png.width, videoHeight: png.height },
  cameraCanvas: { getContext: () => ({ drawImage() {}, getImageData: () => ({ data: pixels, width: png.width, height: png.height }) }) },
  cameraStatusText,
  isScanning: true, isProcessing: false,
  handleDetectedPayload: value => { detected = value; },
  requestAnimationFrame() {}, console, Date, Promise
});
vm.runInContext(section, context);
await vm.runInContext('detectQrLoop()', context);
assert.equal(detected, url, 'Loop harus mendeteksi QR meski API bawaan macet');
console.log('LULUS: pemindai web membaca QR tanpa menunggu API bawaan browser.');
