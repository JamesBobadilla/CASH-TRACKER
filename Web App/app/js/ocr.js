// Runs Tesseract OCR on the phone (no internet needed once loaded) and reads the receipt.
// Several passes are tried, from fastest to most forgiving, and stop as soon as the
// amount, reference number and date are all found.
import { parseReceipt, mergeResults, isComplete } from './parse.js';
import { drawToCanvas, grayscale, binarize } from './image.js';

const VENDOR = 'vendor/';
let workerPromise = null;
let progressListener = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the scanner. Check the connection and try again.'));
    document.head.appendChild(s);
  });
}

const STATUS = {
  'loading tesseract core': 'Loading scanner…',
  'initializing tesseract': 'Starting scanner…',
  'initialized tesseract': 'Starting scanner…',
  'loading language traineddata': 'Loading text model…',
  'loading language traineddata (from cache)': 'Loading text model…',
  'loaded language traineddata': 'Loading text model…',
  'initializing api': 'Starting scanner…',
  'initialized api': 'Starting scanner…',
};

export function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      if (!window.Tesseract) await loadScript(VENDOR + 'tesseract/tesseract.min.js');
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: VENDOR + 'tesseract/worker.min.js',
        corePath: VENDOR + 'tesseract-core',
        langPath: VENDOR + 'lang',
        // Android's build tools unpack .gz files inside the app and drop the ".gz", so the
        // Android app has vendor/lang/eng.traineddata; the website and iPhone keep the .gz.
        gzip: window.Capacitor?.getPlatform?.() !== 'android',
        workerBlobURL: false,
        logger: (m) => progressListener && progressListener(m),
        errorHandler: (e) => console.warn('OCR worker:', e),
      });
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

/** Start loading the scanner in the background so the first scan is quicker. */
export function warmUpScanner() {
  getWorker().catch(() => {});
}

const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

// Digits on receipts are evenly spaced. When OCR glues a nearby icon (like GCash's
// "copy" icon read as "0") onto a number, that last character sits much farther away.
// Put a space wherever the gap between digits is unusually wide.
function wordText(word) {
  const s = word.symbols;
  if (!s || s.length < 5 || !/^[\dOoQDlI|SsBZ.,]+$/.test(word.text) || (word.text.match(/\d/g) || []).length < 5) return word.text;
  const centers = s.map((x) => (x.bbox.x0 + x.bbox.x1) / 2);
  const steps = centers.slice(1).map((c, i) => c - centers[i]);
  const typical = median(steps);
  if (!(typical > 0)) return word.text;
  let out = s[0].text;
  for (let i = 1; i < s.length; i++) out += (steps[i - 1] > typical * 1.4 ? ' ' : '') + s[i].text;
  return out;
}

function collectLines(blocks) {
  const lines = [];
  const walk = (n) => {
    if (!n) return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.words) return lines.push(n.words.filter((w) => w.bbox && w.text));
    ['blocks', 'paragraphs', 'lines'].forEach((k) => n[k] && walk(n[k]));
  };
  walk(blocks);
  return lines.filter((l) => l.length);
}

// Rebuilds text rows from word boxes. Helps when OCR splits a label from its value.
function rowsFromLines(lines) {
  const words = lines.flat().sort((a, b) => (a.bbox.y0 + a.bbox.y1) - (b.bbox.y0 + b.bbox.y1));
  const rows = [];
  for (const w of words) {
    const cy = (w.bbox.y0 + w.bbox.y1) / 2;
    const row = rows.find((r) => cy >= r.y0 && cy <= r.y1);
    if (row) {
      row.words.push(w);
      row.y0 = Math.min(row.y0, w.bbox.y0);
      row.y1 = Math.max(row.y1, w.bbox.y1);
    } else rows.push({ y0: w.bbox.y0, y1: w.bbox.y1, words: [w] });
  }
  return rows.map((r) => r.words.sort((a, b) => a.bbox.x0 - b.bbox.x0).map(wordText).join(' '));
}

async function recognize(canvas, psm, onProgress) {
  const worker = await getWorker();
  await worker.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: '1' });
  progressListener = (m) => {
    if (m.status === 'recognizing text') onProgress(m.progress);
  };
  try {
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    return data;
  } finally {
    progressListener = null;
  }
}

function parseData(data) {
  let lines = [];
  try {
    lines = collectLines(data.blocks);
  } catch { /* fall back to plain text */ }
  if (!lines.length) return { ...parseReceipt(data.text || ''), text: data.text || '' };
  const text = lines.map((l) => l.map(wordText).join(' ')).join('\n');
  // Tesseract's own lines first; rows rebuilt from word positions as a second opinion.
  return { ...mergeResults([parseReceipt(text), parseReceipt(rowsFromLines(lines))]), text };
}

/**
 * @param {ImageBitmap|HTMLImageElement} src
 * @param {{rotation?:number, onProgress?:(fraction:number, label:string)=>void}} opts
 */
export async function readReceipt(src, { rotation = 0, onProgress = () => {} } = {}) {
  progressListener = (m) => {
    if (STATUS[m.status]) onProgress(m.progress || 0, STATUS[m.status]);
  };
  await getWorker();

  onProgress(0, 'Preparing image…');
  const base = drawToCanvas(src, { rotation, maxLong: 2200, minLong: 1500 });
  const g = grayscale(base);
  const texts = [];
  const results = [];

  // Pass 1: cleaned-up grayscale, one column of text (best for screenshots).
  // Pass 2: black & white with local threshold (shadows / uneven light in photos).
  // Pass 3: sparse text mode (receipt small in the photo, or odd layout).
  const passes = [
    { label: 'Reading receipt…', image: () => g.canvas, psm: '4' },
    { label: 'Reading again (photo mode)…', image: () => binarize(g), psm: '4' },
    { label: 'Reading again (sparse mode)…', image: () => g.canvas, psm: '11' },
  ];
  let merged = null;
  for (const [i, pass] of passes.entries()) {
    onProgress(0, pass.label);
    const data = await recognize(pass.image(), pass.psm, (p) => onProgress(p, pass.label));
    const parsed = parseData(data);
    texts.push(parsed.text);
    results.push(parsed);
    merged = mergeResults(results);
    if (isComplete(merged)) break;
    if (i === 0 && merged.amount != null && merged.ref && merged.refSource === 'label' && merged.amountSource !== 'guess') break;
  }
  return { ...merged, text: texts.join('\n\n— — —\n\n'), passes: texts.length };
}
