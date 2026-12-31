// Copies the OCR engine (Tesseract.js) from node_modules into app/vendor,
// so the app reads receipts without any internet connection or CDN.
import { mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = (p) => join(root, 'node_modules', p);
const to = (p) => join(root, 'app', 'vendor', p);

const files = [
  ['tesseract.js/dist/tesseract.min.js', 'tesseract/tesseract.min.js'],
  ['tesseract.js/dist/tesseract.min.js.LICENSE.txt', 'tesseract/tesseract.min.js.LICENSE.txt'],
  ['tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'],
  ['tesseract.js/dist/worker.min.js.LICENSE.txt', 'tesseract/worker.min.js.LICENSE.txt'],
  ['tesseract.js/LICENSE.md', 'tesseract/LICENSE.md'],
  // The worker picks one of these depending on the phone's CPU features
  // (tesseract.js 7 needs tesseract.js-core 7, which adds the "relaxedsimd" builds).
  // Only the "-lstm" builds are copied: the app always runs Tesseract in LSTM-only mode
  // (createWorker('eng', 1) in js/ocr.js), so the other builds are never loaded.
  // If you change that mode, copy tesseract-core{,-simd,-relaxedsimd}.wasm.js too.
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['tesseract.js-core/LICENSE', 'tesseract-core/LICENSE'],
  // English text model (fast "best_int" variant, ~3 MB).
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
  // Nunito, a free rounded font (SIL Open Font License), bundled so it works offline.
  ['@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2', 'fonts/nunito-latin.woff2'],
  ['@fontsource-variable/nunito/files/nunito-latin-ext-wght-normal.woff2', 'fonts/nunito-latin-ext.woff2'],
  ['@fontsource-variable/nunito/LICENSE', 'fonts/LICENSE-Nunito.txt'],
];

for (const [src, dest] of files) {
  mkdirSync(dirname(to(dest)), { recursive: true });
  copyFileSync(from(src), to(dest));
  console.log('copied', dest);
}
