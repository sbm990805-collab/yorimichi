// Raster exports of the code-native bowl mark in public/icons/brand.svg.
import fs from 'node:fs/promises';
import { PNG } from 'pngjs';
const root = new URL('../public/icons/', import.meta.url);
const paper = [244, 249, 254], accent = [54, 127, 183], ink = [255, 255, 255];
const segment = (x, y, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};
function color(x, y) {
  const r = x < 256 && y > 256 ? 28 : 110;
  const qx = Math.abs(x - 256) - (216 - r), qy = Math.abs(y - 256) - (216 - r);
  const inMark = Math.hypot(Math.max(0, qx), Math.max(0, qy)) + Math.min(Math.max(qx, qy), 0) <= r;
  if (!inMark) return paper;
  const bowl = y >= 240 && Math.abs(Math.hypot(x - 256, y - 240) - 106) <= 9;
  const lines = [[150, 240, 362, 240], [178, 362, 334, 362], [214, 151, 214, 195], [256, 132, 256, 195], [298, 151, 298, 195]];
  return bowl || lines.some(l => segment(x, y, ...l) <= 9) ? ink : accent;
}
for (const size of [192, 512]) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0], scale = 512 / size;
    for (const oy of [.25, .75]) for (const ox of [.25, .75]) {
      const pixel = color((x + ox) * scale, (y + oy) * scale);
      pixel.forEach((v, c) => { sum[c] += v; });
    }
    const offset = (y * size + x) * 4;
    for (let c = 0; c < 3; c++) png.data[offset + c] = Math.round(sum[c] / 4);
    png.data[offset + 3] = 255;
  }
  await fs.writeFile(new URL('icon-' + size + '.png', root), PNG.sync.write(png));
}
console.log('Exported local 192px / 512px bowl icons.');
