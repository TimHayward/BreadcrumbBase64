/**
 * Draws the BreadcrumbBase64 icon: the Breadcrumb family's trail of crumbs falling
 * away to the bottom right (same geometry and colours as BreadCrumb's icon).
 *
 * Writes assets/icon.svg and PNGs with Node's zlib, so there are no dependencies.
 * Run: node scripts/make-icons.mjs
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const OUT = resolve(import.meta.dirname, "..", "assets");
const SIZES = [16, 32, 48, 180, 192, 512];

/** Crumbs as unit circles: x, y and radius as fractions of the icon. */
const CRUMBS = [
  { x: 0.2, y: 0.22, r: 0.15 },
  { x: 0.45, y: 0.44, r: 0.12 },
  { x: 0.66, y: 0.64, r: 0.095 },
  { x: 0.83, y: 0.82, r: 0.07 },
];
const INNER = 0.62; // the outer part of each radius is crust, the middle is crumb
const CRUST = [176, 118, 54];
const CRUMB = [222, 171, 106];
const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

const crc32Table = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = crc32Table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
  header[8] = 8; header[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}
const SAMPLES = 4; // per axis, for smooth edges at 16px
function draw(size) {
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let hits = 0, crustHits = 0;
    for (let sy = 0; sy < SAMPLES; sy++) for (let sx = 0; sx < SAMPLES; sx++) {
      const px = (x + (sx + 0.5) / SAMPLES) / size, py = (y + (sy + 0.5) / SAMPLES) / size;
      for (const c of CRUMBS) {
        const d = Math.hypot(px - c.x, py - c.y);
        if (d <= c.r) { hits++; if (d > c.r * INNER) crustHits++; break; }
      }
    }
    if (!hits) continue;
    const share = crustHits / hits, at = (y * size + x) * 4;
    for (let i = 0; i < 3; i++) pixels[at + i] = Math.round(CRUMB[i] * (1 - share) + CRUST[i] * share);
    pixels[at + 3] = Math.round((hits / (SAMPLES * SAMPLES)) * 255);
  }
  return pixels;
}

mkdirSync(OUT, { recursive: true });
for (const size of SIZES) writeFileSync(resolve(OUT, `icon-${size}.png`), png(size, draw(size)));
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${CRUMBS.map((c) =>
  `<circle cx="${c.x * 100}" cy="${c.y * 100}" r="${+(c.r * 100).toFixed(2)}" fill="${hex(CRUST)}"/>` +
  `<circle cx="${c.x * 100}" cy="${c.y * 100}" r="${+(c.r * 100 * INNER).toFixed(3)}" fill="${hex(CRUMB)}"/>`).join("")}</svg>\n`;
writeFileSync(resolve(OUT, "icon.svg"), svg);
console.log(`wrote assets/icon.svg and ${SIZES.length} PNGs`);
