// Generates the PWA icons in public/icons: the lime square with the forest-green cooking pot
// of the `Logo` component (src/web/components/icons.tsx), drawn without any dependency.
// Run with: node scripts/make-icons.mjs
import { Buffer } from 'node:buffer';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const LIME = [0xc6, 0xeb, 0x5a];
const FOREST = [0x12, 0x37, 0x2a];

const ICONS = [
  { file: 'icon-192.png', size: 192, radius: 9, glyphScale: 1, alpha: true },
  { file: 'icon-512.png', size: 512, radius: 9, glyphScale: 1, alpha: true },
  // Maskable: the background fills the square and the glyph stays well inside the central 80 % safe zone.
  { file: 'icon-maskable-512.png', size: 512, radius: 0, glyphScale: 0.8, alpha: false },
  // iOS rounds the corners itself and paints transparency black, so this one is a full opaque square.
  { file: 'apple-touch-icon.png', size: 180, radius: 0, glyphScale: 0.9, alpha: false },
];

// ---------------------------------------------------------------- shapes
// All coordinates are in the logo's 32×32 viewBox. The glyph is the stroked path
// "M8 14h16v4a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6v-4z M6 14h20 M12 10V8 M16 10V6 M20 10V8".
const VIEWBOX = 32;
const CENTER = VIEWBOX / 2;
const STROKE_WIDTH = 2.2;
const LINES = [
  [6, 14, 26, 14], // rim, also covers the top edge of the pot
  [8, 14, 8, 18],
  [24, 14, 24, 18],
  [14, 24, 18, 24],
  [12, 8, 12, 10], // steam
  [16, 6, 16, 10],
  [20, 8, 20, 10],
];
// The pot's rounded bottom corners: quarter circles below the centre, to the left (-1) or right (1) of it.
const ARCS = [
  { cx: 18, cy: 18, r: 6, side: 1 },
  { cx: 14, cy: 18, r: 6, side: -1 },
];

function distanceToLine(x, y, [x1, y1, x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

function distanceToArc(x, y, { cx, cy, r, side }) {
  const dx = (x - cx) * side;
  const dy = y - cy;
  // Outside the quadrant the adjoining lines are closer anyway.
  return dx >= 0 && dy >= 0 ? Math.abs(Math.hypot(dx, dy) - r) : Infinity;
}

// A stroke with round caps and joins is every point closer to the path than half the stroke width.
function inGlyph(x, y) {
  const reach = STROKE_WIDTH / 2;
  return LINES.some((line) => distanceToLine(x, y, line) <= reach) || ARCS.some((arc) => distanceToArc(x, y, arc) <= reach);
}

function inRoundedSquare(x, y, radius) {
  const qx = Math.abs(x - CENTER) - (CENTER - radius);
  const qy = Math.abs(y - CENTER) - (CENTER - radius);
  return qx <= 0 || qy <= 0 || Math.hypot(qx, qy) <= radius;
}

// ---------------------------------------------------------------- rasteriser
const SAMPLES = 4; // 4×4 sub-pixels per pixel for anti-aliasing

function render({ size, radius, glyphScale, alpha }) {
  const channels = alpha ? 4 : 3;
  const pixels = Buffer.alloc(size * size * channels);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let lime = 0;
      let forest = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = ((px + (sx + 0.5) / SAMPLES) / size) * VIEWBOX;
          const y = ((py + (sy + 0.5) / SAMPLES) / size) * VIEWBOX;
          if (!inRoundedSquare(x, y, radius)) continue;
          // Shrinking the glyph around the centre means looking it up further out.
          if (inGlyph(CENTER + (x - CENTER) / glyphScale, CENTER + (y - CENTER) / glyphScale)) forest++;
          else lime++;
        }
      }
      const covered = lime + forest;
      const offset = (py * size + px) * channels;
      for (let c = 0; c < 3; c++) {
        pixels[offset + c] = covered ? Math.round((LIME[c] * lime + FOREST[c] * forest) / covered) : 0;
      }
      if (alpha) pixels[offset + 3] = Math.round((covered / (SAMPLES * SAMPLES)) * 255);
    }
  }
  return { width: size, height: size, channels, pixels };
}

// ---------------------------------------------------------------- PNG encoder
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const COLOR_TYPE = { 3: 2, 4: 6 }; // channels → PNG colour type (RGB, RGBA)

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng({ width, height, channels, pixels }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = COLOR_TYPE[channels];
  // bytes 10–12: deflate, adaptive filtering, no interlace (all 0)

  // Every scanline starts with its filter type; 0 (none) is fine for flat colours.
  const stride = width * channels;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);

  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- read back and check
function inspectPng(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('not a PNG file');
  const chunks = [];
  for (let offset = 8; offset < buffer.length; ) {
    const length = buffer.readUInt32BE(offset);
    const body = buffer.subarray(offset + 4, offset + 8 + length);
    if (crc32(body) !== buffer.readUInt32BE(offset + 8 + length)) throw new Error('chunk checksum mismatch');
    chunks.push({ type: body.toString('ascii', 0, 4), data: body.subarray(4) });
    offset += 12 + length;
  }
  const header = chunks[0];
  if (header?.type !== 'IHDR' || chunks.at(-1)?.type !== 'IEND') throw new Error('IHDR or IEND chunk missing');
  const width = header.data.readUInt32BE(0);
  const height = header.data.readUInt32BE(4);
  const channels = Number(Object.keys(COLOR_TYPE).find((key) => COLOR_TYPE[key] === header.data[9]));
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  if (raw.length !== height * (width * channels + 1)) throw new Error('unexpected amount of pixel data');
  return { width, height, channels };
}

const outDir = fileURLToPath(new URL('../public/icons/', import.meta.url));
mkdirSync(outDir, { recursive: true });

for (const icon of ICONS) {
  const path = `${outDir}${icon.file}`;
  writeFileSync(path, encodePng(render(icon)));
  const written = readFileSync(path);
  const { width, height, channels } = inspectPng(written);
  if (width !== icon.size || height !== icon.size) throw new Error(`${icon.file}: expected ${icon.size}px, got ${width}×${height}`);
  process.stdout.write(`${icon.file}  ${width}×${height}  ${channels === 4 ? 'RGBA' : 'RGB'}  ${written.length} bytes\n`);
}
