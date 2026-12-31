// Pulls the useful fields (amount, reference no., date & time, mobile no.) out of
// OCR text from a GCash receipt. Built to survive the typical mistakes OCR makes on
// camera photos: O read for 0, l for 1, "350,00" for "350.00", labels slightly misspelled,
// and labels and values ending up on different lines.

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

const TO_DIGIT = {
  O: '0', o: '0', Q: '0', D: '0',
  l: '1', I: '1', i: '1', '|': '1', '!': '1', L: '1',
  S: '5', s: '5', B: '8', Z: '2', z: '2', g: '9', q: '9', G: '6', b: '6', T: '7',
};
const CONFUSABLE = /[OoQDlIi|!LSsBZzgqGbT]/g;

// In a token that is really a number ("35O,OO", "89351l013", "P2O26"), turn look-alike
// letters into digits. Words like "SHOP9Q8ABC" or "PM" are left alone.
function fixToken(tok) {
  const m = tok.match(/^(₱|PHP|Php|php|P)?(.*)$/s);
  const prefix = m[1] || '';
  const body = m[2];
  const chars = body.match(/[A-Za-z0-9|!]/g);
  if (!chars) return tok;
  const digits = chars.filter((c) => c >= '0' && c <= '9').length;
  if (digits === 0) return tok;
  const onlyNumberish = /^[\dOoQDlIi|!LSsBZzgqGbT.,:\-/]+$/.test(body);
  if (!onlyNumberish && digits / chars.length < 0.6) return tok;
  if (!onlyNumberish && digits < 2) return tok;
  return prefix + body.replace(CONFUSABLE, (c) => TO_DIGIT[c]);
}

export function normalizeLine(s) {
  s = String(s).replace(/[‘’`´]/g, "'").replace(/\s+/g, ' ').trim();
  s = s.split(' ').map(fixToken).join(' ');
  s = s.replace(/\b0ct\b/gi, 'Oct');
  // "350,00" / "350. 00" -> "350.00" (only when exactly two digits follow)
  s = s.replace(/(\d)\s?[,.]\s?(\d{2})(?!\d)/g, '$1.$2');
  return s;
}

function lev(a, b) {
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function wordIs(word, target, maxDist) {
  const w = word.toLowerCase();
  if (w === target) return true;
  if (maxDist === 0 || Math.abs(w.length - target.length) > maxDist) return false;
  return lev(w, target) <= maxDist;
}

// Finds a label word in a line. Returns the index just after it, or -1.
function findLabel(line, targets) {
  const re = /[A-Za-z]+/g;
  let m;
  while ((m = re.exec(line))) {
    for (const [target, dist] of targets) {
      if (wordIs(m[0], target, dist)) return m.index + m[0].length;
    }
  }
  return -1;
}

const AMOUNT_LABEL = [['amount', 2], ['amt', 0]];
const TOTAL_LABEL = [['total', 1]];
const REF_LABEL = [['reference', 2], ['ref', 0], ['refno', 1], ['reff', 0]];
const OTHER_LABELS = [['date', 1], ['fee', 0], ['total', 1], ['amount', 2], ['reference', 2], ['ref', 0], ['invoice', 2], ['balance', 2], ['time', 0]];

const MONEY_RE = /(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d{1,7})\.(\d{2})(?!\d)(?!\s?[AaPp]\.?[Mm]\b)/g;

function moneyValues(s) {
  const out = [];
  let m;
  MONEY_RE.lastIndex = 0;
  while ((m = MONEY_RE.exec(s))) {
    const v = Number(m[1].replace(/,/g, '') + '.' + m[2]);
    if (v > 0 && v <= 1000000) out.push({ value: v, index: m.index });
  }
  return out;
}

function hasOtherLabel(line) {
  return findLabel(line, OTHER_LABELS) >= 0;
}

function amountAfterLabel(lines, i, labelEnd) {
  const rest = lines[i].slice(labelEnd);
  const same = moneyValues(rest);
  if (same.length) return same[0].value;
  // Decimals lost by OCR: accept a plain whole number right after the label.
  const whole = rest.match(/^\s*[^\d]{0,4}?(\d{1,3}(?:,\d{3})+|\d{1,6})(?![\d:])/);
  if (whole && !/[a-z]{3,}/i.test(rest.slice(0, whole.index))) {
    const v = Number(whole[1].replace(/,/g, ''));
    if (v > 0) return v;
  }
  // Value printed on the next line(s).
  for (let k = i + 1; k <= i + 2 && k < lines.length; k++) {
    if (hasOtherLabel(lines[k])) break;
    const next = moneyValues(lines[k]);
    if (next.length) return next[0].value;
  }
  return null;
}

// Takes the reference digits at the start of `rest`. GCash refs are 13 digits shown as
// "1234 567 890123"; QR payment refs can be shorter ("123456789").
function refDigits(rest) {
  const run = rest.match(/^\s*(\d[\d -]*\d|\d)/);
  if (!run) return null;
  const groups = run[1].split(/[\s-]+/).filter(Boolean);
  let ref = groups[0];
  for (let k = 1; k < groups.length && ref.length < 9 && ref.length + groups[k].length <= 13; k++) ref += groups[k];
  return ref.length >= 6 && ref.length <= 16 ? ref : null;
}

const LABEL_SUFFIX = /^\s*[.:#,]*\s*(?:n[o0]s?|number|num|nr)?\s*[.:#,]*\s*/i;

function refAfterLabel(lines, i, labelEnd) {
  const rest = lines[i].slice(labelEnd).replace(LABEL_SUFFIX, '');
  const same = refDigits(rest);
  if (same) return same;
  for (let k = i + 1; k <= i + 2 && k < lines.length; k++) {
    const r = refDigits(lines[k]);
    if (r) return r;
    if (hasOtherLabel(lines[k])) break;
  }
  return null;
}

const PHONE_RE = /(?:\+?\s?63|0)\s?-?(9\d{2})\s?-?(\d{3})\s?-?(\d{4})(?!\d)/;

function guessRef(lines) {
  const text = lines.join('\n');
  const gcash = text.match(/(?<!\d)(\d{4}) ?(\d{3}) ?(\d{6})(?!\d)/);
  if (gcash) return gcash[1] + gcash[2] + gcash[3];
  let best = null;
  for (const line of lines) {
    if (findLabel(line, [['invoice', 2]]) >= 0) continue;
    for (const m of line.matchAll(/(?<![\d.,])\d{9,13}(?![\d.,])/g)) {
      if (PHONE_RE.test(m[0]) || /^(?:09|639)/.test(m[0])) continue;
      if (!best || m[0].length > best.length) best = m[0];
    }
  }
  return best;
}

function to24h(h, ampm) {
  if (!ampm) return h;
  const pm = ampm.toLowerCase() === 'p';
  if (h === 12) return pm ? 12 : 0;
  return pm ? h + 12 : h;
}

function buildDate(y, mo, d, h, mi) {
  if (y < 2015 || y > 2100 || mo < 0 || mo > 11 || d < 1 || d > 31) return null;
  const hasTime = h != null && mi != null && h >= 0 && h <= 23 && mi >= 0 && mi <= 59;
  const dt = new Date(y, mo, d, hasTime ? h : 0, hasTime ? mi : 0, 0, 0);
  if (dt.getMonth() !== mo) return null;
  return { date: dt.getTime(), hasTime };
}

const TIME_PART = String.raw`(?:\s*,?\s*(?:at\s*)?(\d{1,2})\s*[:.]\s*(\d{2})(?:\s*[:.]\s*\d{2})?\s*(?:([AaPp])\.?\s*[Mm]\.?)?)?`;
const MONTH_FIRST = new RegExp(String.raw`\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})\s*,?\s*(\d{4})` + TIME_PART, 'i');
const DAY_FIRST = new RegExp(String.raw`\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*,?\s*(\d{4})` + TIME_PART, 'i');
const NUMERIC = new RegExp(String.raw`(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?!\d)` + TIME_PART, 'i');

export function findDate(text) {
  let m = text.match(MONTH_FIRST);
  if (m) {
    const r = buildDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2], m[4] != null ? to24h(+m[4], m[6]) : null, m[5] != null ? +m[5] : null);
    if (r) return r;
  }
  m = text.match(DAY_FIRST);
  if (m) {
    const r = buildDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1], m[4] != null ? to24h(+m[4], m[6]) : null, m[5] != null ? +m[5] : null);
    if (r) return r;
  }
  m = text.match(NUMERIC);
  if (m) {
    let mo = +m[1], d = +m[2];
    if (mo > 12 && d <= 12) [mo, d] = [d, mo];
    const r = buildDate(+m[3], mo - 1, d, m[4] != null ? to24h(+m[4], m[6]) : null, m[5] != null ? +m[5] : null);
    if (r) return r;
  }
  return null;
}

/**
 * @param {string[]|string} input OCR lines (or text)
 * @returns {{amount:number|null, amountSource:string|null, ref:string|null, refSource:string|null,
 *            date:number|null, hasTime:boolean, mobile:string|null, lines:string[]}}
 */
export function parseReceipt(input) {
  const raw = Array.isArray(input) ? input : String(input).split(/\r?\n/);
  const lines = raw.map(normalizeLine).filter((l) => l.length > 0);

  let amount = null, amountSource = null;
  for (let i = 0; i < lines.length && amount == null; i++) {
    const end = findLabel(lines[i], AMOUNT_LABEL);
    if (end >= 0 && findLabel(lines[i], TOTAL_LABEL) < 0) {
      const v = amountAfterLabel(lines, i, end);
      if (v != null) { amount = v; amountSource = 'label'; }
    }
  }
  for (let i = 0; i < lines.length && amount == null; i++) {
    const end = findLabel(lines[i], TOTAL_LABEL);
    if (end >= 0) {
      const amtEnd = findLabel(lines[i], AMOUNT_LABEL);
      const v = amountAfterLabel(lines, i, Math.max(end, amtEnd));
      if (v != null) { amount = v; amountSource = 'total'; }
    }
  }
  if (amount == null) {
    // No label found: use the money value that appears most often (receipts repeat it).
    const counts = new Map();
    for (const line of lines) {
      for (const mv of moneyValues(line)) {
        if (/balance/i.test(line.slice(Math.max(0, mv.index - 30), mv.index))) continue;
        counts.set(mv.value, (counts.get(mv.value) || 0) + 1);
      }
    }
    let bestCount = 0;
    for (const [v, c] of counts) if (c > bestCount) { amount = v; bestCount = c; }
    if (amount != null) amountSource = 'guess';
  }

  let ref = null, refSource = null;
  for (let i = 0; i < lines.length && !ref; i++) {
    const end = findLabel(lines[i], REF_LABEL);
    if (end >= 0) {
      const r = refAfterLabel(lines, i, end);
      if (r) { ref = r; refSource = 'label'; }
    }
  }
  if (!ref) {
    const g = guessRef(lines);
    if (g) { ref = g; refSource = 'guess'; }
  }

  const found = findDate(lines.join(' \n '));
  const phone = lines.join(' ').match(PHONE_RE);

  return {
    amount,
    amountSource,
    ref,
    refSource,
    date: found ? found.date : null,
    hasTime: found ? found.hasTime : false,
    mobile: phone ? '0' + phone[1] + phone[2] + phone[3] : null,
    lines,
  };
}

const RANK = { label: 3, total: 2, guess: 1 };

// Combines results from several OCR passes: for each field keep the most trustworthy one.
export function mergeResults(results) {
  const out = { amount: null, amountSource: null, ref: null, refSource: null, date: null, hasTime: false, mobile: null };
  for (const r of results) {
    if (!r) continue;
    if (r.amount != null && (out.amount == null || RANK[r.amountSource] > RANK[out.amountSource])) {
      out.amount = r.amount; out.amountSource = r.amountSource;
    }
    if (r.ref && (!out.ref || RANK[r.refSource] > RANK[out.refSource])) {
      out.ref = r.ref; out.refSource = r.refSource;
    }
    if (r.date != null && (out.date == null || (r.hasTime && !out.hasTime))) {
      out.date = r.date; out.hasTime = r.hasTime;
    }
    if (r.mobile && !out.mobile) out.mobile = r.mobile;
  }
  return out;
}

export function isComplete(r) {
  return r.amount != null && r.amountSource !== 'guess' && !!r.ref && r.refSource === 'label' && r.date != null;
}
