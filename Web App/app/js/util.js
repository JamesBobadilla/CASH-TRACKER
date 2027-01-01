// Small shared helpers: DOM, money, dates, toasts, bottom sheets, dialogs, files.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export function uid() {
  if (window.crypto?.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// ---- Money (stored as centavos) ----
const NUM = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const peso = (cents) => '₱' + NUM.format((cents || 0) / 100);
export const plain = (cents) => NUM.format((cents || 0) / 100);
export const centsToInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2));
const WHOLE = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 });
/** Short form for tables: 1,500 or 350.50 (no ₱ sign). */
export const compact = (cents) => (cents % 100 === 0 ? WHOLE.format(cents / 100) : NUM.format(cents / 100));

export function toCents(value) {
  const s = String(value ?? '').replace(/[₱,\s]/g, '');
  if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return null;
  const n = Math.round(parseFloat(s) * 100);
  return Number.isFinite(n) ? n : null;
}

// ---- Dates (local time) ----
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const monthKey = (ms) => dayKey(ms).slice(0, 7);
export const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const keyToDate = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const F_DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const F_TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const F_DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const F_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const F_WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const F_MONTH_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short' });
export const fmtWeekday = (ms) => F_WEEKDAY.format(ms);
export const fmtMonthShort = (ms) => F_MONTH_SHORT.format(ms);
const F_MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
export const fmtDate = (ms) => F_DATE.format(ms);
export const fmtTime = (ms) => F_TIME.format(ms);
export const fmtDateTime = (ms) => `${F_DATE.format(ms)}, ${F_TIME.format(ms)}`;
export const fmtDay = (ms) => F_DAY.format(ms);
export const fmtShort = (ms) => F_SHORT.format(ms);
export const fmtMonth = (ms) => F_MONTH.format(ms);
export const toLocalInput = (ms) => {
  const d = new Date(ms);
  return `${dayKey(ms)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null;
};

/** 13-digit GCash refs are shown the way GCash prints them: 1234 567 890123 */
export function formatRef(ref) {
  const r = String(ref || '');
  return /^\d{13}$/.test(r) ? `${r.slice(0, 4)} ${r.slice(4, 7)} ${r.slice(7)}` : r;
}
export const normalizeRef = (s) => String(s || '').replace(/[\s-]/g, '').toUpperCase();

export const initials = (name) =>
  String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

// ---- Toasts ----
export function toast(message, kind = 'ok') {
  const root = document.getElementById('toast-root');
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = message;
  root.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 2800);
}

// ---- Bottom sheets (the phone's Back button closes them) ----
const stack = [];
const waiting = [];

window.addEventListener('popstate', () => {
  if (!stack.length) return;
  const top = stack.pop();
  top.wrap.classList.remove('open');
  setTimeout(() => top.wrap.remove(), 220);
  top.onClose?.();
  waiting.shift()?.();
});

export function openSheet(html, { onClose, wide = false } = {}) {
  const root = document.getElementById('sheet-root');
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-backdrop" data-close></div><div class="sheet${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  stack.push({ wrap, onClose });
  history.pushState({ sheet: stack.length }, '');
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) closeSheet();
  });
  return wrap.querySelector('.sheet');
}

export function closeSheet() {
  return new Promise((resolve) => {
    if (!stack.length) return resolve();
    waiting.push(resolve);
    history.back();
  });
}

export async function closeAllSheets() {
  while (stack.length) await closeSheet();
}

export const sheetOpen = () => stack.length > 0;

export function confirmBox({ title, message, okText = 'OK', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const sheet = openSheet(
      `<div class="dialog">
        <h3>${esc(title)}</h3>
        <p>${esc(message)}</p>
        <div class="row gap end">
          <button class="btn ghost" data-close>${esc(cancelText)}</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okText)}</button>
        </div>
      </div>`,
      { onClose: () => resolve(answer) },
    );
    sheet.querySelector('[data-ok]').addEventListener('click', () => {
      answer = true;
      closeSheet();
    });
  });
}

// ---- Files ----
export function saveFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function shareFile(blob, filename, title) {
  const file = new File([blob], filename, { type: blob.type });
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title });
  } catch (e) {
    if (e.name !== 'AbortError') throw e;
  }
  return true;
}

// ---- Inside the Android / iPhone app (Capacitor) or the Windows app (Electron) ----
export const isNativeApp = () => !!window.Capacitor?.isNativePlatform?.();
export const isDesktopApp = () => /\bElectron\//.test(navigator.userAgent);
const nativePlugin = (name) => window.Capacitor?.Plugins?.[name] || window.Capacitor?.registerPlugin?.(name);

/** Where saved files show up on the phone, in words for the user. */
export function nativeFilesPlace() {
  return window.Capacitor?.getPlatform?.() === 'ios' ? 'Files › On My iPhone › Cash Tracker' : 'Documents › Cash Tracker';
}

/**
 * In the phone app: saves the file in Documents/Cash Tracker (a real file you can find in
 * the phone's Files app). Returns its address, and whether it went to Documents.
 */
export async function saveFileNative(blob, filename) {
  const Filesystem = nativePlugin('Filesystem');
  const data = (await blobToDataURL(blob)).split(',')[1];
  try {
    const r = await Filesystem.writeFile({ path: `Cash Tracker/${filename}`, data, directory: 'DOCUMENTS', recursive: true });
    return { uri: r.uri, saved: true };
  } catch (e) {
    console.warn('Could not save to Documents, sharing instead:', e);
    const r = await Filesystem.writeFile({ path: filename, data, directory: 'CACHE', recursive: true });
    return { uri: r.uri, saved: false };
  }
}

/** In the phone app: opens the share sheet (Messenger, Gmail, Drive, Excel, ...) for a saved file. */
export async function shareFileNative(uri, title) {
  try {
    await nativePlugin('Share').share({ title, url: uri, dialogTitle: title });
  } catch (e) {
    if (!/cancel/i.test(e?.message || '')) throw e;
  }
}

export const blobToDataURL = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function dataURLToBlob(url) {
  return (await fetch(url)).blob();
}
