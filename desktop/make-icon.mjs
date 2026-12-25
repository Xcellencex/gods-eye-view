// Packs public/icons/icon-512.png into build/icon.ico (PNG-compressed entries)
// and build/icon-mac.png (electron-builder turns that one into an .icns).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '..', 'package.json'));
const sharp = require('sharp');
const source = path.join(here, '..', 'public', 'icons', 'icon-512.png');
const sizes = [256, 128, 64, 48, 32, 16];
const images = await Promise.all(sizes.map((s) => sharp(source).resize(s, s).png().toBuffer()));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
const entries = [];
let offset = 6 + 16 * images.length;
images.forEach((img, i) => {
  const e = Buffer.alloc(16);
  const s = sizes[i];
  e.writeUInt8(s >= 256 ? 0 : s, 0);
  e.writeUInt8(s >= 256 ? 0 : s, 1);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(img.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += img.length;
  entries.push(e);
});
mkdirSync(path.join(here, 'build'), { recursive: true });
writeFileSync(path.join(here, 'build', 'icon.ico'), Buffer.concat([header, ...entries, ...images]));
console.log('build/icon.ico written');

// macOS icons are a rounded square on a transparent canvas, with a margin.
const canvas = 1024;
const tile = 824;
const mask = Buffer.from(
  `<svg width="${tile}" height="${tile}"><rect width="${tile}" height="${tile}" rx="185" ry="185"/></svg>`,
);
const art = await sharp(source)
  .resize(tile, tile)
  .ensureAlpha()
  .composite([{ input: mask, blend: 'dest-in' }])
  .png()
  .toBuffer();
await sharp({ create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: art, gravity: 'centre' }])
  .png()
  .toFile(path.join(here, 'build', 'icon-mac.png'));
console.log('build/icon-mac.png written');
