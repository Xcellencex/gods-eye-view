// Packs public/icons/icon-512.png into build/icon.ico (PNG-compressed entries).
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
