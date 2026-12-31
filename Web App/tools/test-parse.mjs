// Tests for the receipt parser and the fee table.
//   node tools/test-parse.mjs          -> parser + fee tests on sample OCR text
//   node tools/test-parse.mjs --ocr    -> also runs real OCR on test/samples/*.webp|png|jpg
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReceipt } from '../app/js/parse.js';
import { computeFee, DEFAULT_FEE_SETTINGS } from '../app/js/fees.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0, failed = 0;

function check(name, text, want) {
  const got = parseReceipt(text);
  try {
    if ('amount' in want) assert.equal(got.amount, want.amount, 'amount');
    if ('ref' in want) assert.equal(got.ref, want.ref, 'ref');
    if ('date' in want) {
      assert.ok(got.date != null, 'date missing');
      const d = new Date(got.date);
      const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      assert.equal(s, want.date, 'date');
    }
    if ('mobile' in want) assert.equal(got.mobile, want.mobile, 'mobile');
    passed++;
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}\n  got: ${JSON.stringify({ ...got, lines: undefined, date: got.date && new Date(got.date).toString() })}`);
  }
}

// 1. Clean QR payment screenshot (the sample receipt)
check('qrph clean', `SAMPLE STORE 1234
Paid via GCash
Amount 350.00
Total P 350.00
Your payment was successfully processed. You may present
reference number below as your proof of payment.
Date Oct 20, 2026 4:03 PM
Reference No. 123456789 O
QRPH Invoice No. 246810 0`, { amount: 350, ref: '123456789', date: '2026-10-20 16:03' });

// 2. Same receipt, camera photo with typical OCR mistakes
check('qrph photo errors', `Paid via GCash
Arnount 35O,OO
Total ₱ 350. 00
Date 0ct 20, 2O26 4:03 PM
Referance No, 12345678g [D
QRPH lnvoice No. 246810`, { amount: 350, ref: '123456789', date: '2026-10-20 16:03' });

// 3. Labels and values split into columns
check('columns split', `Amount
Total
Date
Reference No.
350.00
₱ 350.00
Oct 20, 2026 4:03 PM
123456789`, { amount: 350, ref: '123456789', date: '2026-10-20 16:03' });

// 4. Express Send receipt: 13-digit ref with spaces, ref and date on one line
check('express send', `Express Send
Sent via GCash
JU*N D*** C***
+63 917 123 4567
Amount 1,500.00
Total Amount Sent ₱1,500.00
Ref No. 2014 263 945826 Dec 14, 2026 10:21 AM`, { amount: 1500, ref: '2014263945826', date: '2026-12-14 10:21', mobile: '09171234567' });

// 5. Bank transfer with fee: amount must not be the total
check('amount with fee', `Amount 1,000.00
Fee 15.00
Total ₱1,015.00
Reference Number 5123 456 789012
Nov 3, 2026 12:05 AM`, { amount: 1000, ref: '5123456789012', date: '2026-11-03 00:05' });

// 6. SMS / notification text, no labels
check('sms received', `You have received PHP 2,000.00 of GCash from MARIA C. 09281234567 w/ MSG: . Your new balance is PHP 5,120.50. Ref. No. 1018234567890. 10-21-2026 08:15 PM`, { amount: 2000, ref: '1018234567890', date: '2026-10-21 20:15', mobile: '09281234567' });

// 7. Reference on the next line
check('ref next line', `Amount 500.00
Reference No.
9001 234 567890
12/01/2026 1:30 PM`, { amount: 500, ref: '9001234567890', date: '2026-12-01 13:30' });

// 8. Time read as "4.03 PM" must not become the amount
check('time not money', `Date Oct 20, 2026 4.03 PM
Total P 350.00
Ref No 123456789`, { amount: 350, ref: '123456789', date: '2026-10-20 16:03' });

// 9. Nothing useful
const empty = parseReceipt('hello world\nno numbers here');
assert.equal(empty.amount, null);
assert.equal(empty.ref, null);
assert.equal(empty.date, null);
passed++;

// Fee table from the store poster
const fee = (pesos) => computeFee(Math.round(pesos * 100), DEFAULT_FEE_SETTINGS) / 100;
const feeCases = [[1, 5], [350, 5], [500, 5], [500.5, 10], [501, 10], [1000, 10], [1001, 20], [2000, 20], [2001, 30], [5000, 50], [9001, 100], [10000, 100], [10001, 110], [15000, 150], [0, 0]];
for (const [amt, want] of feeCases) {
  try { assert.equal(fee(amt), want, `fee for ${amt}`); passed++; } catch (e) { failed++; console.log('FAIL', e.message, 'got', fee(amt)); }
}

console.log(`${passed} passed, ${failed} failed`);

if (process.argv.includes('--ocr')) {
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, { langPath: join(root, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'), gzip: true, cacheMethod: 'none' });
  const dir = join(root, 'test', 'samples');
  for (const f of readdirSync(dir).filter((n) => /receipt/i.test(n) && /\.(webp|png|jpe?g)$/i.test(n))) {
    for (const psm of [PSM.AUTO, PSM.SINGLE_COLUMN, PSM.SINGLE_BLOCK, PSM.SPARSE_TEXT]) {
      await worker.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: '1' });
      const t0 = Date.now();
      const { data } = await worker.recognize(join(dir, f));
      const r = parseReceipt(data.text);
      console.log(`\n=== ${f} psm=${psm} (${Date.now() - t0} ms)`);
      console.log(data.text.split('\n').filter((l) => l.trim()).slice(0, 14).map((l) => '  | ' + l).join('\n'));
      console.log('  =>', JSON.stringify({ amount: r.amount, amountSource: r.amountSource, ref: r.ref, refSource: r.refSource, date: r.date && new Date(r.date).toLocaleString('en-PH'), mobile: r.mobile }));
    }
  }
  await worker.terminate();
}

process.exit(failed ? 1 : 0);
