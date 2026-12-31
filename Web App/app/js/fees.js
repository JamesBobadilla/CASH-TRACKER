// Service fee rules. Amounts in the app are stored in centavos (₱1.00 = 100).
// The default table matches the store's poster: 1-500 = ₱5, then ₱10 per ₱1,000.

export const DEFAULT_FEE_TABLE = [
  { upTo: 500, fee: 5 },
  { upTo: 1000, fee: 10 },
  { upTo: 2000, fee: 20 },
  { upTo: 3000, fee: 30 },
  { upTo: 4000, fee: 40 },
  { upTo: 5000, fee: 50 },
  { upTo: 6000, fee: 60 },
  { upTo: 7000, fee: 70 },
  { upTo: 8000, fee: 80 },
  { upTo: 9000, fee: 90 },
  { upTo: 10000, fee: 100 },
];

export const DEFAULT_FEE_SETTINGS = {
  feeTable: DEFAULT_FEE_TABLE,
  // Above the last row: add this fee for every ₱1,000 (or part of it).
  feeBeyondPer1000: 10,
};

export function sortedTable(table) {
  return [...(table || [])]
    .filter((r) => Number(r.upTo) > 0 && Number(r.fee) >= 0)
    .sort((a, b) => a.upTo - b.upTo);
}

/** Fee in centavos for an amount in centavos. */
export function computeFee(amountCents, settings = DEFAULT_FEE_SETTINGS) {
  if (!amountCents || amountCents <= 0) return 0;
  const amount = amountCents / 100;
  const table = sortedTable(settings.feeTable);
  if (!table.length) return 0;
  for (const row of table) {
    if (amount <= row.upTo) return Math.round(row.fee * 100);
  }
  const last = table[table.length - 1];
  const per = Number(settings.feeBeyondPer1000) || 0;
  const extra = Math.ceil((amount - last.upTo) / 1000) * per;
  return Math.round((last.fee + extra) * 100);
}

/** Text like "₱501 – ₱1,000" for the table row an amount falls in. */
export function feeBracketLabel(amountCents, settings = DEFAULT_FEE_SETTINGS) {
  if (!amountCents || amountCents <= 0) return '';
  const amount = amountCents / 100;
  const table = sortedTable(settings.feeTable);
  const f = (n) => '₱' + Number(n).toLocaleString('en-PH');
  let lower = 1;
  for (const row of table) {
    if (amount <= row.upTo) return `${f(lower)} – ${f(row.upTo)}`;
    lower = row.upTo + 1;
  }
  return table.length ? `above ${f(table[table.length - 1].upTo)}` : '';
}
