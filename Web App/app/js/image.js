// Image helpers: open photos the right way up, resize, and clean them up for OCR.
// Camera photos need extra work compared to screenshots: uneven light, shadows,
// dark-mode screens and small text.

export async function decodeImage(file) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch { /* fall back below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

const sizeOf = (src) => ({ w: src.naturalWidth || src.width, h: src.naturalHeight || src.height });

/** Draw `src` rotated by 0/90/180/270 degrees, scaled so its long side fits [minLong, maxLong]. */
export function drawToCanvas(src, { rotation = 0, maxLong = 2000, minLong = 0 } = {}) {
  const { w: sw, h: sh } = sizeOf(src);
  const long = Math.max(sw, sh);
  let scale = 1;
  if (long > maxLong) scale = maxLong / long;
  else if (minLong && long < minLong) scale = Math.min(2.5, minLong / long);
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const rot = ((rotation % 360) + 360) % 360;
  const c = document.createElement('canvas');
  c.width = rot % 180 ? h : w;
  c.height = rot % 180 ? w : h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(src, -w / 2, -h / 2, w, h);
  return c;
}

function percentile(hist, total, p) {
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= total * p) return v;
  }
  return 255;
}

/**
 * Grayscale + contrast stretch. Dark-mode screens (light text on dark) are inverted
 * so the text is always dark on light, which is what OCR reads best.
 * Returns { canvas, gray (Uint8ClampedArray), width, height }.
 */
export function grayscale(canvas) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const gray = new Uint8ClampedArray(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) {
    const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    gray[j] = v;
    hist[gray[j]]++;
  }
  // Is the middle of the picture (where the receipt usually is) dark? Then invert.
  const cHist = new Uint32Array(256);
  const x0 = Math.floor(w * 0.25), x1 = Math.ceil(w * 0.75), y0 = Math.floor(h * 0.25), y1 = Math.ceil(h * 0.75);
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) cHist[gray[y * w + x]]++;
  const cTotal = cHist.reduce((a, b) => a + b, 0);
  const invert = percentile(cHist, cTotal, 0.5) < 96;

  const lo = percentile(hist, gray.length, 0.01);
  const hi = percentile(hist, gray.length, 0.99);
  const range = Math.max(32, hi - lo);
  for (let j = 0, i = 0; j < gray.length; j++, i += 4) {
    let v = ((gray[j] - lo) * 255) / range;
    if (invert) v = 255 - v;
    gray[j] = v;
    d[i] = d[i + 1] = d[i + 2] = gray[j];
    d[i + 3] = 255;
  }
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').putImageData(img, 0, 0);
  return { canvas: out, gray, width: w, height: h, inverted: invert };
}

/**
 * Black-and-white with a local (adaptive) threshold, which removes shadows and
 * uneven lighting from camera photos. Bradley–Roth method using an integral image.
 */
export function binarize({ gray, width: w, height: h }, { t = 0.15 } = {}) {
  const win = Math.max(15, Math.round(Math.min(w, h) / 20)) | 1;
  const half = win >> 1;
  const W = w + 1;
  const integral = new Uint32Array(W * (h + 1)); // max 255 * 2200 * 2200 fits in 32 bits
  for (let y = 1; y <= h; y++) {
    let row = 0;
    for (let x = 1; x <= w; x++) {
      row += gray[(y - 1) * w + (x - 1)];
      integral[y * W + x] = integral[(y - 1) * W + x] + row;
    }
  }
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d');
  const img = octx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - half), yb = Math.min(h, y + half + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - half), xb = Math.min(w, x + half + 1);
      const count = (yb - ya) * (xb - xa);
      const sum = integral[yb * W + xb] - integral[ya * W + xb] - integral[yb * W + xa] + integral[ya * W + xa];
      const v = gray[y * w + x] * count <= sum * (1 - t) ? 0 : 255;
      const i = (y * w + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

export function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.78) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save image'))), type, quality);
  });
}

/** Smaller JPEG copy of the receipt to keep with the record. */
export function receiptForStorage(src, rotation) {
  return canvasToBlob(drawToCanvas(src, { rotation, maxLong: 1400 }), 'image/jpeg', 0.75);
}
