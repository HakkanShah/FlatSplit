/**
 * Generate the PWA icon set.
 *
 * A division sign on the ink-blue from the design tokens: a bar with a dot
 * above and below. It says "split" at 16px as clearly as at 512, which is the
 * only thing an app icon has to do, and it avoids shipping a logo nobody drew.
 *
 * Written as a raw PNG encoder rather than pulling in an image library -- the
 * shapes are two circles and a rounded rectangle, and `sharp` is a large
 * native dependency to add for that.
 *
 *   npm run icons
 */
import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

type RGBA = readonly [number, number, number, number];

/** --primary, oklch(0.505 0.176 263), converted to sRGB. */
const INK: RGBA = [61, 78, 200, 255];
const PAPER: RGBA = [247, 248, 250, 255];

// --- PNG encoding ------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);

  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));

  return Buffer.concat([length, typeAndData, crc]);
}

function encodePng(width: number, height: number, pixels: Uint8Array): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: RGBA
  header[10] = 0; // deflate
  header[11] = 0; // adaptive filtering
  header[12] = 0; // no interlace

  // Each scanline is prefixed with its filter type; 0 means "none", which
  // compresses perfectly well for flat colour.
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1,
    );
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- drawing -----------------------------------------------------------------

type Canvas = { width: number; height: number; data: Uint8Array };

function createCanvas(size: number): Canvas {
  return { width: size, height: size, data: new Uint8Array(size * size * 4) };
}

/** Alpha-blend a colour into one pixel, with `coverage` in [0, 1]. */
function blend(canvas: Canvas, x: number, y: number, colour: RGBA, coverage: number): void {
  if (coverage <= 0) return;
  const i = (y * canvas.width + x) * 4;
  const a = coverage;

  for (let c = 0; c < 3; c++) {
    const existing = canvas.data[i + c] as number;
    canvas.data[i + c] = Math.round(existing * (1 - a) + (colour[c] as number) * a);
  }
  canvas.data[i + 3] = Math.max(canvas.data[i + 3] as number, Math.round(255 * a));
}

/**
 * Supersampled fill: 3x3 samples per pixel, which is enough to keep the
 * circles and the rounded corners from looking jagged at 192px.
 */
function fill(canvas: Canvas, colour: RGBA, inside: (x: number, y: number) => boolean): void {
  const SAMPLES = 3;
  const step = 1 / (SAMPLES + 1);

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      let hits = 0;
      for (let sy = 1; sy <= SAMPLES; sy++) {
        for (let sx = 1; sx <= SAMPLES; sx++) {
          if (inside(x + sx * step, y + sy * step)) hits++;
        }
      }
      if (hits > 0) blend(canvas, x, y, colour, hits / (SAMPLES * SAMPLES));
    }
  }
}

function roundedSquare(size: number, radius: number) {
  return (x: number, y: number): boolean => {
    const cx = Math.min(Math.max(x, radius), size - radius);
    const cy = Math.min(Math.max(y, radius), size - radius);
    if (x >= radius && x <= size - radius) return y >= 0 && y <= size;
    if (y >= radius && y <= size - radius) return x >= 0 && x <= size;
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
  };
}

function circle(cx: number, cy: number, r: number) {
  return (x: number, y: number): boolean => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function bar(x0: number, y0: number, x1: number, y1: number, radius: number) {
  return (x: number, y: number): boolean => {
    const cx = Math.min(Math.max(x, x0 + radius), x1 - radius);
    const cy = Math.min(Math.max(y, y0 + radius), y1 - radius);
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
  };
}

/**
 * The mark: a division sign.
 *
 * `padding` is the fraction of the canvas kept clear around the glyph.
 * Maskable icons need a much larger safe area, because the launcher may crop
 * the square to a circle.
 */
function drawIcon(size: number, options: { maskable: boolean }): Canvas {
  const canvas = createCanvas(size);

  if (options.maskable) {
    // Bleed the background to the edges; the launcher crops it to its own shape.
    fill(canvas, INK, () => true);
  } else {
    fill(canvas, INK, roundedSquare(size, size * 0.22));
  }

  // Glyph geometry, as fractions of the canvas so it scales exactly.
  const inset = options.maskable ? 0.3 : 0.24;
  const centre = size / 2;
  const halfWidth = size * (0.5 - inset);
  const dotRadius = size * 0.062;
  const dotOffset = size * 0.17;
  const barHeight = size * 0.055;

  fill(canvas, PAPER, circle(centre, centre - dotOffset, dotRadius));
  fill(
    canvas,
    PAPER,
    bar(
      centre - halfWidth,
      centre - barHeight / 2,
      centre + halfWidth,
      centre + barHeight / 2,
      barHeight / 2,
    ),
  );
  fill(canvas, PAPER, circle(centre, centre + dotOffset, dotRadius));

  return canvas;
}

async function main(): Promise<void> {
  const outDir = path.join(process.cwd(), "public", "icons");
  await mkdir(outDir, { recursive: true });

  const targets = [
    { name: "icon-192.png", size: 192, maskable: false },
    { name: "icon-512.png", size: 512, maskable: false },
    { name: "maskable-512.png", size: 512, maskable: true },
    { name: "apple-touch-icon.png", size: 180, maskable: true },
  ] as const;

  for (const target of targets) {
    const canvas = drawIcon(target.size, { maskable: target.maskable });
    const png = encodePng(canvas.width, canvas.height, canvas.data);
    await writeFile(path.join(outDir, target.name), png);
    console.log(`wrote icons/${target.name} (${png.length} bytes)`);
  }
}

await main();
