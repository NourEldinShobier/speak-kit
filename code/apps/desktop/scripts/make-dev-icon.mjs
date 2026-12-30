// Generates src/main/dev-icon-data.ts: the app icon with an amber "DEV" pill bottom-right, plus the 32 px tray icons with an amber bar bottom-left.
// Zero dependencies (own PNG codec + 5x7 bitmap font). Reads src/main/icon-data.ts, so run make-icons.mjs first. Run: node scripts/make-dev-icon.mjs [previewDir]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import zlib from "node:zlib";

const AMBER = [0xf5, 0x9e, 0x0b, 255];
const INK = [0x14, 0x14, 0x14, 255];

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function paeth(a, b, c) {
  const p = a + b - c,
    pa = Math.abs(p - a),
    pb = Math.abs(p - b),
    pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** One scanline (filter byte first) reversed against the previous reconstructed line. */
function unfilter(line, prev, bpp) {
  const f = line[0],
    cur = new Uint8Array(prev.length);
  for (let i = 0; i < cur.length; i++) {
    const a = i >= bpp ? cur[i - bpp] : 0,
      b = prev[i],
      c = i >= bpp ? prev[i - bpp] : 0,
      pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][f];
    cur[i] = (line[i + 1] + pred) & 255;
  }
  return cur;
}

/** Decodes an 8-bit, non-interlaced RGB/RGBA PNG to { w, h, px: Uint8Array RGBA }. */
export function decodePng(buf) {
  let p = 8,
    w = 0,
    h = 0,
    ct = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p),
      type = buf.toString("latin1", p + 4, p + 8),
      d = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") {
      w = d.readUInt32BE(0);
      h = d.readUInt32BE(4);
      ct = d[9];
      if (d[8] !== 8 || d[12] !== 0 || (ct !== 6 && ct !== 2)) throw new Error("unsupported PNG");
    } else if (type === "IDAT") idat.push(d);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3,
    raw = zlib.inflateSync(Buffer.concat(idat)),
    stride = w * bpp,
    out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const cur = unfilter(raw.subarray(y * (stride + 1), (y + 1) * (stride + 1)), prev, bpp);
    for (let x = 0; x < w; x++) out.set([cur[x * bpp], cur[x * bpp + 1], cur[x * bpp + 2], bpp === 4 ? cur[x * 4 + 3] : 255], (y * w + x) * 4);
    prev = cur;
  }
  return { w, h, px: out };
}

export function encodePng({ w, h, px }) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, "latin1");
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Box-filter downscale by an integer factor. */
export function downscale({ w, h, px }, f) {
  const nw = w / f,
    nh = h / f,
    out = new Uint8Array(nw * nh * 4),
    mean = (x, y, c) => {
      let sum = 0;
      for (let k = 0; k < f * f; k++) sum += px[((y * f + ((k / f) | 0)) * w + x * f + (k % f)) * 4 + c];
      return Math.round(sum / (f * f));
    };
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let c = 0; c < 4; c++) out[(y * nw + x) * 4 + c] = mean(x, y, c);
  return { w: nw, h: nh, px: out };
}

const FONT = {
  D: ["1110 ", "1  01", "1   1", "1   1", "1   1", "1  01", "1110 "],
  E: ["11111", "1    ", "1    ", "11110", "1    ", "1    ", "11111"],
  V: ["1   1", "1   1", "1   1", "1   1", "0 1 0", "0 1 0", "00100"],
}; // 5x7, "1" = ink
const lit = (ch) => ch === "1";

const blend = (img, { x, y, color, cover = 1 }) => {
  const a = cover,
    i = (y * img.w + x) * 4,
    o = img.px[i + 3] / 255,
    na = a + o * (1 - a);
  for (let c = 0; c < 3; c++) img.px[i + c] = Math.round((color[c] * a + img.px[i + c] * o * (1 - a)) / (na || 1));
  img.px[i + 3] = Math.round(na * 255);
};

/** Share (0..1) of pixel (x, y) inside the rounded rectangle r, by 4x4 supersampling. */
function coverage(x, y, { x0, y0, w, h, r }) {
  let cov = 0;
  for (let k = 0; k < 16; k++) {
    const px = x + ((k % 4) + 0.5) / 4 - x0,
      py = y + (((k / 4) | 0) + 0.5) / 4 - y0,
      dx = Math.max(r - px, px - (w - r), 0),
      dy = Math.max(r - py, py - (h - r), 0);
    if (dx * dx + dy * dy <= r * r) cov++;
  }
  return cov / 16;
}

function pill(img, rect, color) {
  for (let y = rect.y0; y < rect.y0 + rect.h; y++)
    for (let x = rect.x0; x < rect.x0 + rect.w; x++) {
      const cov = coverage(x, y, rect);
      if (cov) blend(img, { x, y, color, cover: cov });
    }
}

/** Solid s x s blocks for every lit cell of the glyph, its top-left at (tx, ty). */
function glyph(img, rows, { x, y, s }) {
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < 5; rx++) if (lit(row[rx])) pill(img, { x0: x + rx * s, y0: y + ry * s, w: s, h: s, r: 0 }, INK);
  });
}

export function badgeApp(base) {
  const img = { w: base.w, h: base.h, px: Uint8Array.from(base.px) },
    pw = Math.round(img.w * 0.45),
    ph = Math.round(pw * 0.5),
    m = Math.round(img.w * 0.04),
    x0 = img.w - m - pw,
    y0 = img.h - m - ph,
    ring = Math.max(2, Math.round(img.w / 64));
  pill(img, { x0: x0 - ring, y0: y0 - ring, w: pw + 2 * ring, h: ph + 2 * ring, r: ph / 2 + ring }, INK);
  pill(img, { x0, y0, w: pw, h: ph, r: ph / 2 }, AMBER);
  const s = Math.floor((pw * 0.72) / 17), // text is 3 glyphs of 5 + 2 gaps = 17 columns
    tx = x0 + Math.round((pw - 17 * s) / 2),
    ty = y0 + Math.round((ph - 7 * s) / 2);
  "DEV".split("").forEach((ch, gi) => glyph(img, FONT[ch], { x: tx + gi * 6 * s, y: ty, s }));
  return img;
}

/** 32 px tray icon: amber bar with a dark edge, bottom-left (the state dots sit bottom-right). */
export function badgeTray(base) {
  const img = { w: base.w, h: base.h, px: Uint8Array.from(base.px) };
  for (let y = 23; y < 32; y++) for (let x = 0; x < 15; x++) blend(img, { x, y, color: x === 0 || x === 14 || y === 23 || y === 31 ? INK : AMBER });
  return img;
}

function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = readFileSync(path.join(here, "../src/main/icon-data.ts"), "utf8");
  const blocks = Object.fromEntries(
    src
      .split("export const ")
      .slice(1)
      .map((b) => [b.split(/[:= ]/)[0], [...b.matchAll(/(\w+): "([^"]+)"/g)].map((m) => [m[1], m[2]])]),
  );
  const appB64 = src.match(/APP_ICON_PNG = "([^"]+)"/)[1];
  const b64 = (img) => JSON.stringify(encodePng(img).toString("base64"));
  const rec = (name) => `{\n${blocks[name].map(([k, v]) => `  ${k}: ${b64(badgeTray(decodePng(Buffer.from(v, "base64"))))},`).join("\n")}\n}`;
  const app = badgeApp(decodePng(Buffer.from(appB64, "base64")));
  writeFileSync(
    path.join(here, "../src/main/dev-icon-data.ts"),
    `// Generated by scripts/make-dev-icon.mjs from icon-data.ts. Do not edit. Used only by the dev app (\`pnpm dev\`).
import type { TrayState } from "../shared/engine-view";
export const DEV_APP_ICON_PNG = ${b64(app)};
export const DEV_TRAY_ICON_PNG: Record<TrayState, string> = ${rec("TRAY_ICON_PNG")};
export const DEV_TRAY_ICON_DARK_PNG: Record<TrayState, string> = ${rec("TRAY_ICON_DARK_PNG")};
`,
  );
  const prev = process.argv[2];
  if (prev) {
    mkdirSync(prev, { recursive: true });
    writeFileSync(path.join(prev, "dev-256.png"), encodePng(app));
    writeFileSync(path.join(prev, "dev-32.png"), encodePng(downscale(app, 8)));
    writeFileSync(path.join(prev, "dev-tray-32.png"), encodePng(badgeTray(decodePng(Buffer.from(blocks.TRAY_ICON_PNG.find(([k]) => k === "normal")[1], "base64")))));
  }
  console.log("dev-icon-data.ts written");
}

// Only when run as a script: the test imports the codec, and must not rewrite the checked-in file.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
