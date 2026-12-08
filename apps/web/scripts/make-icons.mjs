import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "../public");

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + body.length);
  return out;
}

function inside(x, y, a, b, c) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  const ab = (x - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (y - a[1]);
  const bc = (x - b[0]) * (c[1] - b[1]) - (c[0] - b[0]) * (y - b[1]);
  const ca = (x - c[0]) * (a[1] - c[1]) - (a[0] - c[0]) * (y - c[1]);
  const sign = Math.sign(area);
  return sign * ab >= 0 && sign * bc >= 0 && sign * ca >= 0;
}

function pixel(x, y, size) {
  const nx = (x + 0.5) / size;
  const ny = (y + 0.5) / size;
  let color = [7, 20, 28, 255];
  if (inside(nx, ny, [0.56, 0.18], [0.56, 0.7], [0.28, 0.7])) color = [213, 239, 228, 255];
  if (nx > 0.54 && nx < 0.585 && ny > 0.14 && ny < 0.78) color = [231, 242, 246, 255];
  const hull = ny > 0.74 && ny < 0.84 && nx > 0.22 && nx < 0.78;
  const sag = ((nx - 0.5) / 0.28) ** 2;
  if (hull && ny > 0.74 + sag * 0.06 && ny < 0.8 + (1 - sag) * 0.02) color = [240, 195, 106, 255];
  return color;
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixel(x, y, size);
      const index = row + 1 + x * 4;
      raw[index] = r;
      raw[index + 1] = g;
      raw[index + 2] = b;
      raw[index + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

writeFileSync(join(out, "icon-192.png"), png(192));
writeFileSync(join(out, "icon-512.png"), png(512));
console.log("wrote icons");
