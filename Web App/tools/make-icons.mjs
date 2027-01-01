// Draws the app icon (a receipt with a check badge) and saves it as PNG files:
//   - web app icons in app/icons
//   - Android launcher icons and splash screens in ../Android App (if that folder exists)
//   - iPhone app icon and splash screen in ../iOS App (if that folder exists)
// No image tools needed: shapes are computed per pixel and anti-aliased.
import { deflateSync, crc32 } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const webIcons = join(webRoot, 'app', 'icons');
const androidRes = join(webRoot, '..', 'Android App', 'app', 'src', 'main', 'res');
const iosAssets = join(webRoot, '..', 'iOS App', 'App', 'App', 'Assets.xcassets');
const windowsDir = join(webRoot, '..', 'Windows App');

// GCash-style colours: blue #007DFF background, deep blue #002CB8 badge.
const TOP = [14, 136, 255];
const BOTTOM = [0, 112, 240];
const BRAND = [0, 125, 255];
const WHITE = [255, 255, 255];
const LINE = [185, 218, 255];
const ACCENT = [0, 125, 255];
const BADGE = [0, 44, 184];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inReceipt(x, y) {
  const x0 = 0.28, x1 = 0.64, y0 = 0.2;
  if (x < x0 || x > x1 || y < y0) return false;
  const t = (x - x0) / 0.06;
  const tri = Math.abs(2 * (t - Math.floor(t + 0.5)));
  const bottom = 0.78 - 0.03 * tri;
  if (y > bottom) return false;
  return inRoundRect(x, y, x0, y0, x1, 1, 0.035);
}

const bar = (x, y, x0, x1, yc, h) => distToSegment(x, y, x0, yc, x1, yc) <= h / 2;

// The receipt and badge only (no background); coordinates 0..1 of a full icon. null = empty.
function art(x, y) {
  let c = null;
  if (inReceipt(x, y)) {
    c = WHITE;
    if (bar(x, y, 0.345, 0.575, 0.3, 0.03) || bar(x, y, 0.345, 0.515, 0.38, 0.03) || bar(x, y, 0.345, 0.555, 0.46, 0.03)) c = LINE;
    if (bar(x, y, 0.345, 0.45, 0.57, 0.042)) c = ACCENT;
  }
  const d = Math.hypot(x - 0.64, y - 0.68);
  if (d <= 0.16) c = d >= 0.137 ? WHITE : BADGE;
  if (d < 0.137) {
    const r = 0.021;
    if (distToSegment(x, y, 0.578, 0.685, 0.623, 0.73) <= r || distToSegment(x, y, 0.623, 0.73, 0.705, 0.638) <= r) c = WHITE;
  }
  return c;
}

// Shapes of the whole icon. Each returns the colour at (x, y) in 0..1, or null (transparent).
const SHAPES = {
  rounded: (x, y) => (inRoundRect(x, y, 0, 0, 1, 1, 0.225) ? art(x, y) || mix(TOP, BOTTOM, y) : null),
  square: (x, y) => art(x, y) || mix(TOP, BOTTOM, y),
  circle: (x, y) => (Math.hypot(x - 0.5, y - 0.5) <= 0.5 ? art(x, y) || mix(TOP, BOTTOM, y) : null),
  // Android adaptive-icon foreground: the art inside the central 72 of 108 dp, transparent around it.
  foreground: (x, y) => art((x - 1 / 6) * 1.5, (y - 1 / 6) * 1.5),
};

function render(w, h, colourAt, { ss = 4, opaque = false } = {}) {
  const px = new Uint8Array(w * h * 4);
  for (let py = 0; py < h; py++) {
    for (let pxl = 0; pxl < w; pxl++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = colourAt((pxl + (sx + 0.5) / ss) / w, (py + (sy + 0.5) / ss) / h);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
        }
      }
      const i = (py * w + pxl) * 4;
      if (a) {
        px[i] = Math.round(r / a);
        px[i + 1] = Math.round(g / a);
        px[i + 2] = Math.round(b / a);
        px[i + 3] = Math.round((a / (ss * ss)) * 255);
      }
    }
  }
  return encodePng(w, h, px, opaque);
}

const icon = (size, shape, opts) => render(size, size, SHAPES[shape], opts);

/** Blue screen with the receipt art in the middle (launch / splash screens). */
function splash(w, h) {
  const s = Math.min(w, h) * 0.5;
  const left = (w - s) / 2, top = (h - s) / 2;
  return render(w, h, (x, y) => art((x * w - left) / s, (y * h - top) / s) || BRAND, { ss: 2, opaque: true });
}

function encodePng(w, h, rgba, opaque = false) {
  const ch = opaque ? 3 : 4; // App Store icons must have no alpha channel
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * ch + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, d = row + 1 + x * ch;
      raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2];
      if (!opaque) raw[d + 3] = rgba[s + 3];
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = opaque ? 2 : 6; // RGB or RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Windows .ico holding several sizes (PNG-compressed entries, supported since Windows Vista). */
function encodeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size; // 0 means 256
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4); // colour planes
    e.writeUInt16LE(32, 6); // bits per pixel
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

const pngSize = (file) => {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

function save(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  console.log('wrote', file.replace(join(webRoot, '..'), '').replace(/^[\\/]/, ''));
}

// ---- Web app ----
save(join(webIcons, 'icon-192.png'), icon(192, 'rounded'));
save(join(webIcons, 'icon-512.png'), icon(512, 'rounded'));
save(join(webIcons, 'maskable-512.png'), icon(512, 'square'));
save(join(webIcons, 'apple-touch-icon.png'), icon(180, 'square'));

// ---- Android ----
if (existsSync(androidRes)) {
  const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [d, size] of Object.entries(densities)) {
    save(join(androidRes, `mipmap-${d}`, 'ic_launcher.png'), icon(size, 'rounded'));
    save(join(androidRes, `mipmap-${d}`, 'ic_launcher_round.png'), icon(size, 'circle'));
    save(join(androidRes, `mipmap-${d}`, 'ic_launcher_foreground.png'), icon(Math.round(size * 2.25), 'foreground'));
  }
  writeFileSync(join(androidRes, 'values', 'ic_launcher_background.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#007DFF</color>\n</resources>\n');
  // Splash screens: same sizes as the files Capacitor created.
  for (const dir of readdirSync(androidRes).filter((n) => n.startsWith('drawable'))) {
    const file = join(androidRes, dir, 'splash.png');
    if (existsSync(file)) {
      const [w, h] = pngSize(file);
      save(file, splash(w, h));
    }
  }
}

// ---- Windows ----
if (existsSync(windowsDir)) {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  save(join(windowsDir, 'icon.ico'), encodeIco(sizes.map((size) => ({ size, data: icon(size, 'rounded') }))));
  save(join(windowsDir, 'icon.png'), icon(512, 'rounded'));
}

// ---- iPhone ----
if (existsSync(iosAssets)) {
  const appIcon = join(iosAssets, 'AppIcon.appiconset');
  for (const name of readdirSync(appIcon).filter((n) => n.endsWith('.png'))) {
    const [w] = pngSize(join(appIcon, name));
    save(join(appIcon, name), icon(w, 'square', { opaque: true }));
  }
  const splashSet = join(iosAssets, 'Splash.imageset');
  if (existsSync(splashSet)) {
    for (const name of readdirSync(splashSet).filter((n) => n.endsWith('.png'))) {
      const [w, h] = pngSize(join(splashSet, name));
      save(join(splashSet, name), splash(w, h));
    }
  }
}
