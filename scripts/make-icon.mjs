/**
 * Rasterizes build/icon.svg → build/icon.icns + build/icon.ico (electron-builder).
 * Run: node scripts/make-icon.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const png2icons = require('png2icons');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const svgPath = path.join(root, 'build', 'icon.svg');
const outIcns = path.join(root, 'build', 'icon.icns');
const outIco = path.join(root, 'build', 'icon.ico');

if (!fs.existsSync(svgPath)) {
  console.error('Missing', svgPath);
  process.exit(1);
}

const pngBuf = await sharp(svgPath)
  .resize(1024, 1024, {
    fit: 'contain',
    background: { r: 15, g: 15, b: 14, alpha: 1 },
  })
  .png()
  .toBuffer();

const icns = png2icons.createICNS(pngBuf, png2icons.BICUBIC, 0);
if (!icns || icns.length === 0) {
  console.error('png2icons.createICNS failed');
  process.exit(1);
}
fs.writeFileSync(outIcns, icns);
console.log('Wrote', outIcns);

// forWinExe: BMP for small sizes — required for reliable Windows exe/installer icons
const ico = png2icons.createICO(pngBuf, png2icons.BICUBIC, 0, false, true);
if (!ico || ico.length === 0) {
  console.error('png2icons.createICO failed');
  process.exit(1);
}
fs.writeFileSync(outIco, ico);
console.log('Wrote', outIco);
