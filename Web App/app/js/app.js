// Cash In / Cash Out Tracker: the app screens.
import * as db from './db.js';
import { hashPin } from './sha256.js';
import { computeFee, feeBracketLabel, DEFAULT_FEE_TABLE, sortedTable } from './fees.js';
import { decodeImage, receiptForStorage } from './image.js';
import { readReceipt, warmUpScanner } from './ocr.js';
import { buildXlsx, buildCsv } from './xlsx.js';
import {
  $, $$, esc, uid, peso, compact, toCents, centsToInput, dayKey, monthKey, startOfDay, keyToDate,
  fmtDate, fmtTime, fmtDateTime, fmtDay, fmtShort, fmtMonth, fmtWeekday, fmtMonthShort, toLocalInput, fromLocalInput,
  formatRef, normalizeRef, initials, debounce, toast, openSheet, closeSheet, closeAllSheets,
  confirmBox, saveFile, shareFile, blobToDataURL, dataURLToBlob,
  isNativeApp, isDesktopApp, nativeFilesPlace, saveFileNative, shareFileNative,
} from './util.js';

const VERSION = '1.0.4';
const TABS = ['home', 'add', 'records', 'reports', 'more'];

// Demo mode: open the app with ?demo to try it with a sample store, logins and records.
// It uses its own database, so real records on the same phone are never touched.
const DEMO = new URLSearchParams(location.search).has('demo');
const DEMO_LOGINS = [
  { name: 'Demo Manager', role: 'manager', pin: '1234' },
  { name: 'Demo Staff', role: 'staff', pin: '0000' },
];

const DEFAULT_SETTINGS = {
  key: 'main',
  storeName: '',
  feeTable: DEFAULT_FEE_TABLE,
  feeBeyondPer1000: 10,
  cashOutFee: 'deduct', // or 'separate'
  autoLockMin: 10,
  saveReceiptPhotos: true,
};

const S = {
  settings: { ...DEFAULT_SETTINGS },
  users: [],
  user: null,
  tx: [], // newest first
  route: 'home',
  form: null,
  rec: { range: 'today', type: 'all', staff: 'all', q: '', from: '', to: '', limit: 100 },
  rep: { mode: 'daily', month: monthKey(Date.now()), year: String(new Date().getFullYear()) },
  installEvt: null,
  lastActive: Date.now(),
  failed: 0,
  lockUntil: 0,
};

const ICON = {
  plus: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  lock: '<svg class="ico" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  camera: '<svg class="ico" viewBox="0 0 24 24"><path d="M3 8.5h3.5L8.5 5h7l2 3.5H21V19H3z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
  image: '<svg class="ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  rotate: '<svg class="ico" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5"/><path d="M20 3.5v5h-5"/></svg>',
  check: '<svg class="ico" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  alert: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/></svg>',
  download: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>',
  share: '<svg class="ico" viewBox="0 0 24 24"><circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/></svg>',
  search: '<svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
  scan: '<svg class="ico" viewBox="0 0 24 24"><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 9h8M8 12h8M8 15h5"/></svg>',
  chevron: '<svg class="ico" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  close: '<svg class="ico" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  copy: '<svg class="ico" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/></svg>',
};

const isManager = () => S.user?.role === 'manager';
const typeLabel = (t) => (t === 'in' ? 'Cash in' : 'Cash out');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const activeUsers = () =>
  S.users
    .filter((u) => u.active !== false)
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'manager' ? -1 : 1));

/** Cash that changes hands: what the customer pays (cash in) or receives (cash out). */
function cashFor(type, amount, fee, mode = S.settings.cashOutFee) {
  if (type === 'in') return amount + fee;
  return mode === 'deduct' ? amount - fee : amount;
}

function summarize(list) {
  const s = { count: 0, inCount: 0, outCount: 0, inAmt: 0, outAmt: 0, fees: 0 };
  for (const t of list) {
    s.count++;
    s.fees += t.fee;
    if (t.type === 'in') { s.inCount++; s.inAmt += t.amount; } else { s.outCount++; s.outAmt += t.amount; }
  }
  return s;
}

function groupBy(list, keyFn) {
  const m = new Map();
  for (const x of list) {
    const k = keyFn(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

const view = (html) => { $('#view').innerHTML = html; };
const emptyState = (title, text) => `<div class="empty"><b>${esc(title)}</b><p>${esc(text)}</p></div>`;

// ================= Start-up =================

async function boot() {
  watchHostBadge();
  if (DEMO) startDemoMode();
  try {
    await db.openDB();
    const saved = await db.get('settings', 'main');
    S.settings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
    S.users = await db.getAll('users');
    if (DEMO && !S.users.length) await seedDemo();
  } catch (e) {
    $('#gate').hidden = false;
    $('#gate').innerHTML = `<div class="gate-card"><h1>Storage is not available</h1><p class="muted">${esc(e.message || e)}</p><p class="small">Open the app in Chrome (not in private / incognito mode).</p></div>`;
    return;
  }
  registerServiceWorker();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    S.installEvt = e;
    if (S.user && (S.route === 'home' || S.route === 'more')) show(S.route);
  });
  window.addEventListener('appinstalled', () => { S.installEvt = null; });
  window.addEventListener('hashchange', () => { if (S.user) show(routeFromHash()); });
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', onKey);
  setupIdleLock();
  if (!S.users.length) renderSetup();
  else renderLogin();
}

function startDemoMode() {
  db.useDatabase('cash-in-tracker-demo');
  document.title = `Demo · ${document.title}`;
  const bar = document.createElement('div');
  bar.className = 'demo-banner';
  bar.innerHTML = `<b>Demo</b><span>Sample data only</span>
    <button type="button" data-act="demo-reset">Reset demo</button><a href="./">Open real app</a>`;
  document.body.prepend(bar);
}

const demoHint = () =>
  DEMO ? `<p class="demo-hint">Demo logins: ${DEMO_LOGINS.map((u) => `${esc(u.name)}, PIN <b>${u.pin}</b>`).join(' · ')}</p>` : '';

/** Fills the demo database with a sample store, two logins and about a week of records. */
async function seedDemo() {
  const settings = { ...DEFAULT_SETTINGS, storeName: 'Demo Store' };
  const users = DEMO_LOGINS.map((u) => makeUser(u.name, u.role, u.pin));
  const customers = ['Juan D.', 'Maria S.', 'Pedro R.', 'Liza M.', 'Jose P.', '', '', ''];
  const amounts = [150, 200, 300, 350, 500, 700, 1000, 1200, 1500, 2000, 2500, 3000, 5000];
  let seed = 20261214;
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const now = new Date();
  const ops = [{ store: 'settings', put: settings }, ...users.map((u) => ({ store: 'users', put: u }))];
  for (let daysAgo = 8; daysAgo >= 0; daysAgo--) {
    const count = 3 + Math.floor(rand() * 5);
    for (let i = 0; i < count; i++) {
      let at = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 8 + Math.floor(rand() * 12), Math.floor(rand() * 60)).getTime();
      if (at > now.getTime()) at = now.getTime() - (i + 1) * 17 * 60000;
      const type = rand() < 0.65 ? 'in' : 'out';
      const amount = amounts[Math.floor(rand() * amounts.length)] * 100;
      const fee = computeFee(amount, settings);
      const by = users[rand() < 0.55 ? 0 : 1];
      ops.push({
        store: 'tx',
        put: {
          id: uid(), type, amount, fee, cash: cashFor(type, amount, fee, settings.cashOutFee),
          ref: String(1000000000000 + Math.floor(rand() * 8999999999999)),
          at, customer: customers[Math.floor(rand() * customers.length)], mobile: '', notes: '',
          staffId: by.id, staffName: by.name, createdAt: at, updatedAt: null, updatedBy: null,
          source: rand() < 0.4 ? 'scan' : 'manual', hasImage: false,
        },
      });
    }
  }
  await db.batch(ops);
  S.settings = settings;
  S.users = users;
}

async function resetDemo() {
  const ok = await confirmBox({
    title: 'Reset the demo?',
    message: 'Your changes in the demo are removed and the sample records come back. Your real records are not touched.',
    okText: 'Reset demo',
  });
  if (!ok) return;
  await db.deleteDatabase();
  location.reload();
}

// Netlify's free plan pins a "Powered by Netlify" badge to the bottom-right corner,
// on top of everything. It can't be hidden on that plan, so instead the bottom menu,
// sheets and messages move up by the badge's height (CSS variable --host-badge).
function watchHostBadge() {
  const MAX_CLOSED_HEIGHT = 96; // when opened, the badge grows into a card: keep the space as is
  let current = -1;
  const apply = () => {
    let h = 0;
    for (const frame of document.querySelectorAll('iframe[id^="nl-"]')) {
      const r = frame.getBoundingClientRect();
      if (r.height > MAX_CLOSED_HEIGHT) return;
      if (r.height > 0 && r.bottom >= window.innerHeight - 4) h = Math.max(h, Math.ceil(r.height));
    }
    if (h !== current) {
      current = h;
      document.documentElement.style.setProperty('--host-badge', `${h}px`);
    }
  };
  const sizes = new ResizeObserver(apply);
  const watched = new WeakSet();
  const scan = () => {
    for (const frame of document.querySelectorAll('iframe[id^="nl-"]')) {
      if (!watched.has(frame)) { watched.add(frame); sizes.observe(frame); }
    }
    apply();
  };
  new MutationObserver(scan).observe(document.body, { childList: true }); // the badge is added to <body>
  window.addEventListener('resize', apply);
  scan();
}

function registerServiceWorker() {
  // The phone apps carry their files inside the app, so they need no offline cache.
  if (isNativeApp() || isDesktopApp() || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline support not available:', e));
}

function routeFromHash() {
  const h = location.hash.replace('#', '');
  return TABS.includes(h) ? h : 'home';
}

function show(route) {
  S.route = route;
  $$('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === route));
  window.scrollTo(0, 0);
  ({ home: renderHome, add: renderAdd, records: renderRecords, reports: renderReports, more: renderMore })[route]();
}

// ================= Setup & login =================

function showGate(html) {
  $('#shell').hidden = true;
  const g = $('#gate');
  g.hidden = false;
  g.innerHTML = html;
}

function renderSetup() {
  showGate(`<div class="gate-card">
    <img class="gate-logo" src="icons/icon-192.png" alt="">
    <h1>Set up your store</h1>
    <p class="muted">Records are saved on this device only. You can add staff later.</p>
    <form id="setup-form" class="stack" autocomplete="off">
      <label class="field"><span>Store name</span><input name="store" required maxlength="40" placeholder="e.g. My Store"></label>
      <label class="field"><span>Manager name</span><input name="name" required maxlength="30" placeholder="Your name"></label>
      <label class="field"><span>Manager PIN (4–6 digits)</span><input name="pin" required type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
      <label class="field"><span>Repeat PIN</span><input name="pin2" required type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
      <p class="form-error" hidden></p>
      <button class="btn primary block lg" type="submit">Start using the app</button>
    </form>
  </div>`);
}

async function submitSetup(form) {
  const f = new FormData(form);
  const store = String(f.get('store')).trim();
  const name = String(f.get('name')).trim();
  const pin = String(f.get('pin'));
  const err = (m) => showFormError(form, m);
  if (!store) return err('Enter the store name.');
  if (!name) return err('Enter your name.');
  if (!/^\d{4,6}$/.test(pin)) return err('The PIN must be 4 to 6 digits.');
  if (pin !== f.get('pin2')) return err('The two PINs are not the same.');
  S.settings.storeName = store;
  await db.put('settings', S.settings);
  const user = makeUser(name, 'manager', pin);
  await db.put('users', user);
  S.users = [user];
  login(user);
}

function makeUser(name, role, pin) {
  const salt = uid();
  return { id: uid(), name, role, salt, pinHash: hashPin(pin, salt), pinLen: pin.length, active: true, createdAt: Date.now() };
}

let pinEntry = '';
let pinUser = null;

function renderLogin(userId) {
  const users = activeUsers();
  pinUser = users.find((u) => u.id === userId) || (users.length === 1 ? users[0] : null);
  pinEntry = '';
  if (!pinUser) {
    showGate(`<div class="gate-card">
      <img class="gate-logo" src="icons/icon-192.png" alt="">
      <h1>${esc(S.settings.storeName || 'Cash In / Cash Out')}</h1>
      <p class="muted">Who is using the app?</p>
      <div class="user-grid">${users.map((u) => `
        <button class="user-tile" data-act="pick-user" data-id="${esc(u.id)}">
          <span class="avatar">${esc(initials(u.name))}</span>
          <span class="name">${esc(u.name)}</span>
          <span class="role">${u.role === 'manager' ? 'Manager' : 'Staff'}</span>
        </button>`).join('')}
      </div>
      ${demoHint()}
    </div>`);
    return;
  }
  showGate(`<div class="gate-card pin-card">
    ${users.length > 1 ? '<button class="link back" data-act="change-user">‹ Change user</button>' : ''}
    <span class="avatar lg">${esc(initials(pinUser.name))}</span>
    <h2>Hi, ${esc(pinUser.name)}</h2>
    <p class="muted" id="pin-msg">Enter your PIN</p>
    <div class="pin-dots" id="pin-dots"></div>
    <div class="keypad">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="key" data-act="pin-key" data-key="${n}">${n}</button>`).join('')}
      <span></span>
      <button class="key" data-act="pin-key" data-key="0">0</button>
      <button class="key soft" data-act="pin-key" data-key="back" aria-label="Delete">⌫</button>
    </div>
    ${demoHint()}
    <p class="muted tiny">${esc(S.settings.storeName || '')}</p>
  </div>`);
  drawPinDots();
}

function drawPinDots(extra = '') {
  const box = $('#pin-dots');
  if (!box) return;
  const len = pinUser?.pinLen || Math.max(4, pinEntry.length);
  box.className = 'pin-dots ' + extra;
  box.innerHTML = Array.from({ length: len }, (_, i) => `<i class="${i < pinEntry.length ? 'on' : ''}"></i>`).join('');
}

function pinKey(key) {
  if (!pinUser) return;
  const msg = $('#pin-msg');
  if (Date.now() < S.lockUntil) {
    msg.textContent = `Too many wrong tries. Wait ${Math.ceil((S.lockUntil - Date.now()) / 1000)} seconds.`;
    return;
  }
  if (key === 'back') pinEntry = pinEntry.slice(0, -1);
  else if (pinEntry.length < 6) pinEntry += key;
  drawPinDots();
  const len = pinUser.pinLen || 6;
  if (pinEntry.length < len && !(pinUser.pinLen == null && pinEntry.length >= 4)) return;
  if (hashPin(pinEntry, pinUser.salt) === pinUser.pinHash) {
    login(pinUser);
    return;
  }
  if (pinEntry.length < len) return;
  S.failed++;
  pinEntry = '';
  drawPinDots('shake');
  if (S.failed >= 5) {
    S.failed = 0;
    S.lockUntil = Date.now() + 30000;
    msg.textContent = 'Too many wrong tries. Wait 30 seconds.';
  } else msg.textContent = 'Wrong PIN. Try again.';
}

async function login(user) {
  S.user = user;
  S.failed = 0;
  S.lastActive = Date.now();
  S.tx = (await db.getAll('tx')).sort((a, b) => b.at - a.at);
  $('#gate').hidden = true;
  $('#gate').innerHTML = '';
  $('#shell').hidden = false;
  renderHeader();
  navigator.storage?.persist?.().catch(() => {});
  const r = routeFromHash();
  if (location.hash !== '#' + r) history.replaceState(history.state, '', '#' + r);
  show(r);
}

function renderHeader() {
  $('#store-name').textContent = S.settings.storeName || 'My store';
  $('#user-chip').innerHTML = `<span class="avatar sm">${esc(initials(S.user.name))}</span><span class="uname">${esc(S.user.name)}</span>${ICON.lock}`;
}

async function lock() {
  await closeAllSheets();
  if (S.form) releaseImage(S.form);
  S.user = null;
  S.form = null;
  S.tx = [];
  renderLogin();
}

function setupIdleLock() {
  const touch = () => { S.lastActive = Date.now(); };
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => window.addEventListener(ev, touch, { passive: true, capture: true }));
  const check = () => {
    const min = Number(S.settings.autoLockMin) || 0;
    if (!S.user || !min || S.form?.scan?.status === 'working') return;
    if (Date.now() - S.lastActive > min * 60000) {
      lock();
      toast('Locked after no activity');
    }
  };
  setInterval(check, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}

// ================= Home =================

function txItem(t, withDate = false) {
  return `<button class="tx" data-act="open-tx" data-id="${esc(t.id)}">
    <span class="badge ${t.type}">${t.type === 'in' ? 'IN' : 'OUT'}</span>
    <span class="tx-main">
      <span class="tx-amt">${peso(t.amount)}</span>
      <span class="tx-ref">Ref ${esc(formatRef(t.ref))}</span>
      ${t.customer ? `<span class="tx-cust">${esc(t.customer)}</span>` : ''}
    </span>
    <span class="tx-side">
      <span class="tx-when">${withDate ? `${esc(fmtShort(t.at))} · ` : ''}${esc(fmtTime(t.at))}</span>
      <span class="tx-fee">fee ${peso(t.fee)}</span>
      <span class="tx-staff">${esc(t.staffName)}</span>
    </span>
  </button>`;
}

function renderHome() {
  const now = Date.now();
  const today = summarize(S.tx.filter((t) => dayKey(t.at) === dayKey(now)));
  const month = summarize(S.tx.filter((t) => monthKey(t.at) === monthKey(now)));
  const latest = S.tx.slice(0, 6);
  view(`
    <section class="hero">
      <div class="hero-top"><span>Today</span><span>${esc(fmtDay(now))}</span></div>
      <div class="stat-grid">
        <div class="stat in"><span class="lbl">Cash in</span><b>${peso(today.inAmt)}</b><small>${plural(today.inCount, 'transaction')}</small></div>
        <div class="stat out"><span class="lbl">Cash out</span><b>${peso(today.outAmt)}</b><small>${plural(today.outCount, 'transaction')}</small></div>
        <div class="stat fee wide"><span class="lbl">Fees earned today</span><b>${peso(today.fees)}</b><small>This month: ${peso(month.fees)} from ${plural(month.count, 'transaction')}</small></div>
      </div>
    </section>
    <div class="quick">
      <button class="btn in lg" data-act="new" data-type="in">${ICON.plus}Cash in</button>
      <button class="btn out lg" data-act="new" data-type="out">${ICON.plus}Cash out</button>
    </div>
    ${S.installEvt ? `<button class="install-banner" data-act="install">${ICON.download}<span><b>Install this app</b><small>Open it from your home screen. Works without internet.</small></span></button>` : ''}
    <div class="section-head"><h3>Latest</h3>${S.tx.length ? '<a href="#records" class="link">See all</a>' : ''}</div>
    ${latest.length ? `<div class="tx-list">${latest.map((t) => txItem(t, true)).join('')}</div>` : emptyState('No transactions yet', 'Tap Cash in or Cash out to record the first one.')}
  `);
}

// ================= Add / edit =================

function newForm(type = 'in') {
  return {
    type, amount: '', fee: '', feeManual: false, ref: '', at: Date.now(), atSet: false,
    customer: '', mobile: '', notes: '', auto: {}, source: 'manual', editId: null,
    image: null, imageUrl: null, bitmap: null, rotation: 0, keepImage: false, scan: null, receiptHasTime: true,
  };
}

const isDirty = (f) => !!(f && (f.amount || f.ref || f.imageUrl || f.customer || f.mobile || f.notes));

function releaseImage(f) {
  if (f.imageUrl) URL.revokeObjectURL(f.imageUrl);
  f.bitmap?.close?.();
  f.image = null;
  f.imageUrl = null;
  f.bitmap = null;
}

function feeInputValue() {
  const f = S.form;
  if (f.feeManual) return f.fee;
  const amount = toCents(f.amount);
  return amount ? centsToInput(computeFee(amount, S.settings)) : '';
}

function dateNotes() {
  const f = S.form;
  let note = '';
  let warn = '';
  if (f.auto.at) {
    note = f.receiptHasTime ? 'Taken from the receipt.' : 'Date taken from the receipt. Check the time.';
    const days = Math.round((startOfDay() - startOfDay(new Date(f.at))) / 86400000);
    if (days === 1) warn = 'This receipt is from yesterday. Make sure it is not an old payment.';
    else if (days > 1) warn = `This receipt is from ${days} days ago. Make sure it is not an old payment.`;
    else if (days < 0) warn = 'The receipt date is in the future. Check the phone date or the receipt.';
  } else if (!f.atSet && !f.editId) note = 'Now. Change it if the transaction happened earlier.';
  return { note, warn };
}

function renderAdd() {
  if (!S.form) S.form = newForm();
  const f = S.form;
  if (!f.atSet && !f.editId) f.at = Date.now();
  const editing = !!f.editId;
  const dn = dateNotes();
  view(`
    <div class="page-head"><h2>${editing ? 'Edit record' : 'New transaction'}</h2>${!editing && isDirty(f) ? '<button class="link" data-act="clear-form">Clear</button>' : ''}</div>
    <div class="seg two">
      <button class="seg-btn in ${f.type === 'in' ? 'on' : ''}" data-act="set-type" data-type="in">Cash in</button>
      <button class="seg-btn out ${f.type === 'out' ? 'on' : ''}" data-act="set-type" data-type="out">Cash out</button>
    </div>
    <p class="hint">${f.type === 'in' ? 'Customer gives cash, you send GCash to them.' : 'Customer sends GCash to you, you give cash.'}</p>
    <section class="card scan-card" id="scan-card">${scanCardHtml()}</section>
    <form id="tx-form" class="card stack" novalidate autocomplete="off">
      <label class="field"><span>Amount (₱)</span>
        <input id="f-amount" class="money ${f.auto.amount ? 'auto' : ''}" inputmode="decimal" placeholder="0.00" value="${esc(f.amount)}"></label>
      <div class="field">
        <label for="f-fee">Service fee (₱)</label>
        <div class="row gap"><input id="f-fee" class="money" inputmode="decimal" placeholder="0.00" value="${esc(feeInputValue())}">
          <button type="button" class="chip" data-act="fee-auto" id="fee-auto" ${f.feeManual ? '' : 'hidden'}>Use fee table</button></div>
        <small class="muted" id="fee-note"></small>
      </div>
      <div class="cash-line" id="cash-line" hidden></div>
      <label class="field"><span>GCash reference no.</span>
        <input id="f-ref" class="mono ${f.auto.ref ? 'auto' : ''}" inputmode="numeric" placeholder="e.g. 1234 567 890123" value="${esc(f.ref)}"></label>
      <p class="warn" id="dup-warn" hidden></p>
      <div class="field">
        <label for="f-at">Date &amp; time</label>
        <div class="row gap"><input id="f-at" class="${f.auto.at ? 'auto' : ''}" type="datetime-local" value="${toLocalInput(f.at)}">
          <button type="button" class="chip" data-act="at-now">Now</button></div>
        <small class="muted" id="at-note">${esc(dn.note)}</small>
      </div>
      <p class="warn" id="at-warn" ${dn.warn ? '' : 'hidden'}>${ICON.alert}${esc(dn.warn)}</p>
      <details class="more-fields" ${f.customer || f.mobile || f.notes ? 'open' : ''}>
        <summary>Customer &amp; notes (optional)</summary>
        <div class="stack">
          <label class="field"><span>Customer name</span><input id="f-customer" maxlength="40" value="${esc(f.customer)}"></label>
          <label class="field"><span>Mobile no.</span><input id="f-mobile" class="${f.auto.mobile ? 'auto' : ''}" inputmode="tel" maxlength="16" placeholder="09XX XXX XXXX" value="${esc(f.mobile)}"></label>
          <label class="field"><span>Notes</span><textarea id="f-notes" rows="2" maxlength="200">${esc(f.notes)}</textarea></label>
        </div>
      </details>
      <p class="form-error" hidden></p>
      <button class="btn primary block lg" type="submit">${editing ? 'Save changes' : `Save ${typeLabel(f.type).toLowerCase()}`}</button>
      ${editing ? '<button type="button" class="btn ghost block" data-act="cancel-edit">Cancel</button>' : ''}
    </form>
  `);
  updateMoney();
  checkDuplicate();
  warmUpScanner();
}

function scanCardHtml() {
  const f = S.form;
  const desktop = isDesktopApp(); // a computer has no camera button: just pick a picture file
  if (!f.imageUrl) {
    return `<div class="scan-empty">
      <div class="scan-ico">${ICON.scan}</div>
      <div><b>Scan the GCash receipt</b>
        <p class="muted small">${desktop
          ? 'Choose a screenshot or photo of the receipt. The amount, reference no., date and time are filled in for you.'
          : 'Take a photo of the receipt or upload a screenshot. The amount, reference no., date and time are filled in for you.'}</p></div>
      <div class="scan-btns${desktop ? ' one' : ''}">
        ${desktop
          ? `<label class="btn primary"><input type="file" accept="image/*" data-pick hidden>${ICON.image}Choose receipt picture</label>`
          : `<label class="btn primary"><input type="file" accept="image/*" capture="environment" data-pick hidden>${ICON.camera}Take photo</label>
        <label class="btn ghost"><input type="file" accept="image/*" data-pick hidden>${ICON.image}Upload</label>`}
      </div>
      <p class="muted tiny center">Or type the details below.</p>
    </div>`;
  }
  const s = f.scan;
  const working = s?.status === 'working';
  let status = '';
  if (working) {
    status = `<div class="scan-status"><b>Reading the receipt…</b><div class="progress"><i style="width:${Math.round((s.progress || 0) * 100)}%"></i></div><span class="small muted" id="scan-label">${esc(s.label || '')}</span></div>`;
  } else if (s?.status === 'done') status = foundList(s.result);
  else if (s?.status === 'error') status = `<p class="warn">${ICON.alert}${esc(s.message)}</p>`;
  else if (f.keepImage) status = '<p class="muted small">Receipt photo saved with this record.</p>';
  return `<div class="scan-has">
      <button type="button" class="thumb" data-act="view-image" aria-label="View the photo"><img src="${f.imageUrl}" alt="Receipt"></button>
      <div class="scan-info">${status}</div>
    </div>
    <div class="scan-actions">
      ${f.bitmap ? `<button type="button" class="chip" data-act="rotate" ${working ? 'disabled' : ''}>${ICON.rotate}Rotate</button>
      <button type="button" class="chip" data-act="rescan" ${working ? 'disabled' : ''}>Read again</button>` : ''}
      ${desktop ? '' : `<label class="chip"><input type="file" accept="image/*" capture="environment" data-pick hidden>${ICON.camera}New photo</label>`}
      <label class="chip"><input type="file" accept="image/*" data-pick hidden>${ICON.image}${desktop ? 'Other picture' : 'Upload'}</label>
      <button type="button" class="chip danger" data-act="remove-image">Remove</button>
    </div>
    ${s?.status === 'done' && s.text ? `<details class="ocr-text"><summary>What the scanner read</summary><pre>${esc(s.text)}</pre></details>` : ''}`;
}

function foundList(r) {
  const row = (ok, label, value) =>
    `<li class="${ok ? 'ok' : 'miss'}">${ok ? ICON.check : ICON.alert}<span>${label}</span><b>${ok ? value : 'not found, type it in'}</b></li>`;
  const dateText = r.date == null ? '' : r.hasTime ? fmtDateTime(r.date) : `${fmtDate(r.date)} (no time)`;
  return `<ul class="found">
      ${row(r.amount != null, 'Amount', r.amount != null ? esc(peso(Math.round(r.amount * 100))) : '')}
      ${row(!!r.ref, 'Reference no.', esc(formatRef(r.ref)))}
      ${row(r.date != null, 'Date &amp; time', esc(dateText))}
    </ul>
    <p class="muted tiny">Check these against the receipt before saving.</p>`;
}

function refreshScanCard() {
  const card = $('#scan-card');
  if (card) card.innerHTML = scanCardHtml();
}

function updateMoney() {
  const f = S.form;
  if (!f || !$('#f-fee')) return;
  const amount = toCents(f.amount) || 0;
  const auto = computeFee(amount, S.settings);
  if (!f.feeManual) $('#f-fee').value = amount ? centsToInput(auto) : '';
  const fee = f.feeManual ? toCents(f.fee) ?? 0 : auto;
  $('#fee-auto').hidden = !f.feeManual;
  $('#fee-note').textContent = !amount
    ? 'Filled in from your fee table when you enter the amount.'
    : f.feeManual
      ? `Fee table says ${peso(auto)} for ${feeBracketLabel(amount, S.settings)}.`
      : `From the fee table (${feeBracketLabel(amount, S.settings)}).`;
  const line = $('#cash-line');
  line.hidden = !amount;
  if (!amount) return;
  if (f.type === 'in') {
    line.innerHTML = `Customer pays <b>${peso(amount + fee)}</b> cash <span>(${peso(amount)} + ${peso(fee)} fee)</span>`;
  } else if (S.settings.cashOutFee === 'deduct') {
    line.innerHTML = `Give the customer <b>${peso(amount - fee)}</b> cash <span>(${peso(amount)} − ${peso(fee)} fee)</span>`;
  } else {
    line.innerHTML = `Give the customer <b>${peso(amount)}</b> cash <span>and collect the ${peso(fee)} fee</span>`;
  }
}

function checkDuplicate() {
  const f = S.form;
  const el = $('#dup-warn');
  if (!f || !el) return;
  const ref = normalizeRef(f.ref);
  const dups = ref.length >= 4 ? S.tx.filter((t) => t.ref === ref && t.id !== f.editId) : [];
  el.hidden = !dups.length;
  if (dups.length) {
    const d = dups[0];
    el.innerHTML = `${ICON.alert}<span>Already recorded: ${typeLabel(d.type)} ${peso(d.amount)} on ${esc(fmtDateTime(d.at))} by ${esc(d.staffName)}.</span>`;
  }
}
const checkDuplicateSoon = debounce(checkDuplicate, 250);

async function onPickFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file || !S.form) return;
  const f = S.form;
  let bitmap;
  try {
    bitmap = await decodeImage(file);
  } catch {
    toast('Could not open this picture. Try a JPG or PNG.', 'err');
    return;
  }
  releaseImage(f);
  f.bitmap = bitmap;
  f.rotation = 0;
  f.keepImage = false;
  await refreshPreview(f);
  runScan();
}

async function refreshPreview(f) {
  const blob = await receiptForStorage(f.bitmap, f.rotation);
  if (f.imageUrl) URL.revokeObjectURL(f.imageUrl);
  f.image = blob;
  f.imageUrl = URL.createObjectURL(blob);
}

let scanSeq = 0;
async function runScan() {
  const f = S.form;
  if (!f?.bitmap) return;
  const seq = ++scanSeq;
  const current = () => seq === scanSeq && S.form === f;
  f.scan = { status: 'working', progress: 0, label: 'Starting the scanner…' };
  refreshScanCard();
  try {
    const result = await readReceipt(f.bitmap, {
      rotation: f.rotation,
      onProgress: (p, label) => {
        if (!current()) return;
        f.scan.progress = p;
        f.scan.label = label;
        const bar = $('#scan-card .progress i');
        if (bar) bar.style.width = `${Math.round(p * 100)}%`;
        const lab = $('#scan-label');
        if (lab) lab.textContent = label;
      },
    });
    if (!current()) return;
    applyScan(f, result);
    f.scan = { status: 'done', result, text: result.text };
    f.source = 'scan';
  } catch (e) {
    if (!current()) return;
    console.error(e);
    f.scan = { status: 'error', message: `Could not read the receipt${e?.message ? ` (${e.message})` : ''}. You can type the details below.` };
  }
  if (S.route === 'add' && S.form === f && S.user) renderAdd();
}

function applyScan(f, r) {
  f.auto = {};
  if (r.amount != null) {
    f.amount = r.amount.toFixed(2);
    f.feeManual = false;
    f.auto.amount = true;
  }
  if (r.ref) {
    f.ref = r.ref;
    f.auto.ref = true;
  }
  if (r.date != null) {
    let at = r.date;
    if (!r.hasTime) {
      const now = new Date();
      const d = new Date(r.date);
      d.setHours(now.getHours(), now.getMinutes(), 0, 0);
      at = d.getTime();
    }
    f.at = at;
    f.atSet = true;
    f.auto.at = true;
    f.receiptHasTime = r.hasTime;
  }
  if (r.mobile && !f.mobile) {
    f.mobile = r.mobile;
    f.auto.mobile = true;
  }
}

function showFormError(form, message, focusSel) {
  const el = form.querySelector('.form-error');
  el.textContent = message;
  el.hidden = false;
  if (focusSel) form.querySelector(focusSel)?.focus();
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

async function saveForm(form) {
  const f = S.form;
  if (!f) return;
  const err = (m, sel) => showFormError(form, m, sel);
  const amount = toCents(f.amount);
  if (!amount || amount <= 0) return err('Enter the amount.', '#f-amount');
  if (amount > 100000000) return err('That amount looks too big. Check it.', '#f-amount');
  const autoFee = computeFee(amount, S.settings);
  const fee = f.feeManual ? toCents(f.fee) : autoFee;
  if (fee == null || fee < 0) return err('Enter the service fee (0 if none).', '#f-fee');
  if (f.type === 'out' && S.settings.cashOutFee === 'deduct' && fee > amount) return err('The fee is bigger than the amount.', '#f-fee');
  const ref = normalizeRef(f.ref);
  if (!ref) return err('Enter the GCash reference number.', '#f-ref');
  if (!/^[0-9A-Z]{4,30}$/.test(ref)) return err('The reference number should only have numbers (and letters).', '#f-ref');
  const at = f.atSet || f.editId ? f.at : Date.now();
  if (!at) return err('Enter the date and time.', '#f-at');

  const dups = S.tx.filter((t) => t.ref === ref && t.id !== f.editId);
  if (dups.length) {
    const d = dups[0];
    const ok = await confirmBox({
      title: 'Reference no. already saved',
      message: `${formatRef(ref)} was already recorded on ${fmtDateTime(d.at)} (${typeLabel(d.type)} ${peso(d.amount)}, by ${d.staffName}). Saving it again may count the same payment twice.`,
      okText: 'Save anyway',
      danger: true,
    });
    if (!ok) return;
  }

  const old = f.editId ? S.tx.find((t) => t.id === f.editId) : null;
  const now = Date.now();
  const tx = {
    id: old?.id || uid(),
    type: f.type,
    amount,
    fee,
    cash: cashFor(f.type, amount, fee),
    ref,
    at,
    customer: f.customer.trim(),
    mobile: f.mobile.trim(),
    notes: f.notes.trim(),
    staffId: old?.staffId || S.user.id,
    staffName: old?.staffName || S.user.name,
    createdAt: old?.createdAt || now,
    updatedAt: old ? now : null,
    updatedBy: old ? S.user.name : null,
    source: f.source,
    hasImage: false,
  };
  const ops = [];
  if (f.image && S.settings.saveReceiptPhotos) {
    tx.hasImage = true;
    ops.push({ store: 'images', put: { id: tx.id, blob: f.image } });
  } else if (old?.hasImage && f.keepImage) tx.hasImage = true;
  else if (old?.hasImage) ops.push({ store: 'images', del: tx.id });
  ops.push({ store: 'tx', put: tx });
  try {
    await db.batch(ops);
  } catch (e) {
    return err(`Could not save: ${e.message || e}`);
  }
  S.tx = [tx, ...S.tx.filter((t) => t.id !== tx.id)].sort((a, b) => b.at - a.at);
  releaseImage(f);
  if (old) {
    S.form = null;
    toast('Changes saved');
    location.hash = '#records';
    return;
  }
  toast(`Saved: ${typeLabel(tx.type)} ${peso(tx.amount)}, fee ${peso(tx.fee)}`);
  S.form = newForm(tx.type);
  renderAdd();
  window.scrollTo(0, 0);
}

async function startEdit(id) {
  const t = S.tx.find((x) => x.id === id);
  if (!t || !isManager()) return;
  await closeSheet();
  if (S.form) releaseImage(S.form);
  const f = newForm(t.type);
  Object.assign(f, {
    editId: t.id,
    amount: centsToInput(t.amount),
    fee: centsToInput(t.fee),
    feeManual: t.fee !== computeFee(t.amount, S.settings),
    ref: t.ref,
    at: t.at,
    atSet: true,
    customer: t.customer || '',
    mobile: t.mobile || '',
    notes: t.notes || '',
    source: t.source || 'manual',
  });
  if (t.hasImage) {
    const rec = await db.get('images', t.id);
    if (rec?.blob) {
      f.keepImage = true;
      f.imageUrl = URL.createObjectURL(rec.blob);
    }
  }
  S.form = f;
  if (location.hash === '#add') show('add');
  else location.hash = '#add';
}

// ================= Record details =================

async function openTx(id) {
  const t = S.tx.find((x) => x.id === id);
  if (!t) return;
  const cash = t.cash ?? cashFor(t.type, t.amount, t.fee);
  const sheet = openSheet(`
    <div class="sheet-head">
      <span class="badge lg ${t.type}">${typeLabel(t.type)}</span>
      <button class="icon-btn" data-close aria-label="Close">${ICON.close}</button>
    </div>
    <div class="detail-amount">${peso(t.amount)}</div>
    <dl class="detail">
      <dt>Service fee</dt><dd>${peso(t.fee)}</dd>
      <dt>${t.type === 'in' ? 'Customer paid' : 'Cash given'}</dt><dd>${peso(cash)}</dd>
      <dt>Reference no.</dt><dd class="mono">${esc(formatRef(t.ref))} <button class="chip sm" data-copy="${esc(t.ref)}">${ICON.copy}Copy</button></dd>
      <dt>Date</dt><dd>${esc(fmtDay(t.at))}</dd>
      <dt>Time</dt><dd>${esc(fmtTime(t.at))}</dd>
      ${t.customer ? `<dt>Customer</dt><dd>${esc(t.customer)}</dd>` : ''}
      ${t.mobile ? `<dt>Mobile no.</dt><dd>${esc(t.mobile)}</dd>` : ''}
      ${t.notes ? `<dt>Notes</dt><dd>${esc(t.notes)}</dd>` : ''}
      <dt>Recorded by</dt><dd>${esc(t.staffName)}, ${esc(fmtDateTime(t.createdAt))}</dd>
      ${t.updatedAt ? `<dt>Edited by</dt><dd>${esc(t.updatedBy || '')}, ${esc(fmtDateTime(t.updatedAt))}</dd>` : ''}
      <dt>Entry</dt><dd>${t.source === 'scan' ? 'Scanned receipt' : 'Typed in'}</dd>
    </dl>
    <div class="detail-img" id="detail-img">${t.hasImage ? '<p class="muted small">Loading photo…</p>' : ''}</div>
    ${isManager() ? `<div class="row gap end">
      <button class="btn ghost" data-act="edit-tx" data-id="${esc(t.id)}">Edit</button>
      <button class="btn danger" data-act="delete-tx" data-id="${esc(t.id)}">Delete</button></div>` : ''}
  `);
  if (t.hasImage) {
    const rec = await db.get('images', t.id);
    const box = sheet.querySelector('#detail-img');
    if (rec?.blob && box) {
      const url = URL.createObjectURL(rec.blob);
      box.innerHTML = `<img src="${url}" alt="Receipt photo">`;
    } else if (box) box.innerHTML = '';
  }
}

async function deleteTx(id) {
  const t = S.tx.find((x) => x.id === id);
  if (!t || !isManager()) return;
  await closeSheet();
  const ok = await confirmBox({
    title: 'Delete this record?',
    message: `${typeLabel(t.type)} ${peso(t.amount)}, ref ${formatRef(t.ref)}, ${fmtDateTime(t.at)}. This cannot be undone.`,
    okText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  await db.batch([{ store: 'tx', del: id }, { store: 'images', del: id }]);
  S.tx = S.tx.filter((x) => x.id !== id);
  toast('Record deleted');
  show(S.route);
}

// ================= Records =================

function rangeBounds() {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const endOfKey = (k) => { const x = keyToDate(k); return new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1).getTime(); };
  switch (S.rec.range) {
    case 'today': return [new Date(y, m, d).getTime(), Infinity];
    case 'yesterday': return [new Date(y, m, d - 1).getTime(), new Date(y, m, d).getTime()];
    case 'week': return [new Date(y, m, d - 6).getTime(), Infinity];
    case 'month': return [new Date(y, m, 1).getTime(), Infinity];
    case 'custom': return [S.rec.from ? keyToDate(S.rec.from).getTime() : -Infinity, S.rec.to ? endOfKey(S.rec.to) : Infinity];
    default: return [-Infinity, Infinity];
  }
}

function filteredTx() {
  const [a, b] = rangeBounds();
  const q = S.rec.q.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const qCents = /^[\d,.₱\s]+$/.test(q) ? toCents(q) : null;
  return S.tx.filter((t) => {
    if (t.at < a || t.at >= b) return false;
    if (S.rec.type !== 'all' && t.type !== S.rec.type) return false;
    if (S.rec.staff !== 'all' && t.staffId !== S.rec.staff) return false;
    if (!q) return true;
    if (qDigits.length >= 3 && t.ref.includes(qDigits)) return true;
    if (qCents && t.amount === qCents) return true;
    return [t.customer, t.mobile, t.notes, t.staffName].some((s) => s && s.toLowerCase().includes(q));
  });
}

function renderRecords() {
  const r = S.rec;
  const ranges = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month'], ['all', 'All'], ['custom', 'Pick dates']];
  const staffPick = S.users.length > 1
    ? `<select id="rec-staff" class="chip-select" aria-label="Staff"><option value="all">All staff</option>${S.users.map((u) => `<option value="${esc(u.id)}" ${r.staff === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>`
    : '';
  view(`
    <div class="page-head"><h2>Records</h2></div>
    <div class="search">${ICON.search}<input id="rec-q" type="search" placeholder="Search reference no., name or amount" value="${esc(r.q)}" autocomplete="off"></div>
    <div class="chips scroll">${ranges.map(([k, l]) => `<button class="chip ${r.range === k ? 'on' : ''}" data-act="rec-range" data-range="${k}">${l}</button>`).join('')}</div>
    ${r.range === 'custom' ? `<div class="row gap dates">
      <label class="field"><span>From</span><input type="date" id="rec-from" value="${esc(r.from)}"></label>
      <label class="field"><span>To</span><input type="date" id="rec-to" value="${esc(r.to)}"></label></div>` : ''}
    <div class="chips">${[['all', 'All types'], ['in', 'Cash in'], ['out', 'Cash out']].map(([k, l]) => `<button class="chip ${r.type === k ? 'on' : ''}" data-act="rec-type" data-type="${k}">${l}</button>`).join('')}${staffPick}</div>
    <div id="rec-list"></div>
  `);
  renderRecordList();
}

function renderRecordList() {
  const box = $('#rec-list');
  if (!box) return;
  const list = filteredTx();
  const s = summarize(list);
  let html = `<div class="sum-bar">
    <div><span>Cash in</span><b class="t-in">${peso(s.inAmt)}</b></div>
    <div><span>Cash out</span><b class="t-out">${peso(s.outAmt)}</b></div>
    <div><span>Fees</span><b>${peso(s.fees)}</b></div>
    <div><span>Count</span><b>${s.count}</b></div>
  </div>`;
  if (!list.length) {
    box.innerHTML = html + emptyState('Nothing here', S.tx.length ? 'Try another date range or search.' : 'Saved transactions will show up here.');
    return;
  }
  const perDay = groupBy(list, (t) => dayKey(t.at));
  const shown = list.slice(0, S.rec.limit);
  let day = null;
  html += '<div class="tx-list">';
  for (const t of shown) {
    const k = dayKey(t.at);
    if (k !== day) {
      day = k;
      const ds = summarize(perDay.get(k));
      html += `<div class="day-head"><span>${esc(fmtDay(t.at))}</span><span>${plural(ds.count, 'txn')} · fees ${peso(ds.fees)}</span></div>`;
    }
    html += txItem(t);
  }
  html += '</div>';
  if (list.length > shown.length) html += `<button class="btn ghost block" data-act="rec-more">Show more (${list.length - shown.length} more)</button>`;
  box.innerHTML = html;
}

// ================= Reports & export =================

function periodList() {
  if (S.rep.mode === 'daily') return S.tx.filter((t) => monthKey(t.at) === S.rep.month);
  return S.tx.filter((t) => String(new Date(t.at).getFullYear()) === S.rep.year);
}

function renderReports() {
  const r = S.rep;
  const daily = r.mode === 'daily';
  const list = periodList();
  const total = summarize(list);
  let rows;
  if (daily) {
    const byDay = groupBy(list, (t) => dayKey(t.at));
    rows = [...byDay.keys()].sort().map((k) => ({ key: k, label: fmtWeekday(keyToDate(k)), s: summarize(byDay.get(k)) }));
  } else {
    const byMonth = groupBy(list, (t) => monthKey(t.at));
    rows = Array.from({ length: 12 }, (_, i) => {
      const k = `${r.year}-${String(i + 1).padStart(2, '0')}`;
      return { key: k, label: fmtMonthShort(keyToDate(`${k}-01`)), s: summarize(byMonth.get(k) || []) };
    });
  }
  const staffRows = [...groupBy(list, (t) => t.staffId).values()]
    .map((l) => ({ name: l[0].staffName, s: summarize(l) }))
    .sort((a, b) => b.s.fees - a.s.fees);
  const years = [...new Set([new Date().getFullYear(), ...S.tx.map((t) => new Date(t.at).getFullYear())])].sort((a, b) => b - a);
  const periodName = daily ? fmtMonth(keyToDate(`${r.month}-01`)) : r.year;
  const cellMoney = (c) => (c ? compact(c) : '<span class="muted">–</span>');
  const canShare = !isNativeApp() && !!navigator.canShare; // the phone app always offers to share

  view(`
    <div class="page-head"><h2>Reports</h2></div>
    <div class="seg two">
      <button class="seg-btn ${daily ? 'on' : ''}" data-act="rep-mode" data-mode="daily">Daily</button>
      <button class="seg-btn ${daily ? '' : 'on'}" data-act="rep-mode" data-mode="monthly">Monthly</button>
    </div>
    <div class="row gap period">
      ${daily
        ? `<label class="field grow"><span>Month</span><input type="month" id="rep-month" value="${esc(r.month)}"></label>`
        : `<label class="field grow"><span>Year</span><select id="rep-year">${years.map((y) => `<option ${String(y) === r.year ? 'selected' : ''}>${y}</option>`).join('')}</select></label>`}
    </div>
    <div class="stat-grid four">
      <div class="stat in"><span class="lbl">Cash in</span><b>${peso(total.inAmt)}</b><small>${plural(total.inCount, 'txn')}</small></div>
      <div class="stat out"><span class="lbl">Cash out</span><b>${peso(total.outAmt)}</b><small>${plural(total.outCount, 'txn')}</small></div>
      <div class="stat fee"><span class="lbl">Fees earned</span><b>${peso(total.fees)}</b><small>${esc(periodName)}</small></div>
      <div class="stat"><span class="lbl">Transactions</span><b>${total.count}</b><small>${esc(periodName)}</small></div>
    </div>
    <section class="card flush">
      <h3 class="card-title">${daily ? 'By day' : 'By month'}</h3>
      ${daily && !rows.length ? emptyState('No transactions this month', 'Pick another month.') : `
      <div class="table-wrap"><table class="report">
        <thead><tr><th>${daily ? 'Date' : 'Month'}</th><th class="num">#</th><th class="num">Cash in</th><th class="num">Cash out</th><th class="num">Fees</th></tr></thead>
        <tbody>${rows.map((x) => `<tr ${x.s.count ? `class="click" data-act="${daily ? 'rep-day' : 'rep-month-row'}" data-key="${x.key}"` : ''}>
          <td>${esc(x.label)}</td><td class="num">${x.s.count || '<span class="muted">–</span>'}</td>
          <td class="num">${cellMoney(x.s.inAmt)}</td><td class="num">${cellMoney(x.s.outAmt)}</td><td class="num">${cellMoney(x.s.fees)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><th>Total</th><th class="num">${total.count}</th><th class="num">${compact(total.inAmt)}</th><th class="num">${compact(total.outAmt)}</th><th class="num">${compact(total.fees)}</th></tr></tfoot>
      </table></div>
      <p class="muted tiny pad">Amounts in pesos (₱). Tap a row to see its records.</p>`}
    </section>
    ${staffRows.length > 1 || (staffRows.length && S.users.length > 1) ? `<section class="card flush">
      <h3 class="card-title">By staff</h3>
      <div class="table-wrap"><table class="report">
        <thead><tr><th>Staff</th><th class="num">#</th><th class="num">Cash in</th><th class="num">Cash out</th><th class="num">Fees</th></tr></thead>
        <tbody>${staffRows.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${x.s.count}</td><td class="num">${compact(x.s.inAmt)}</td><td class="num">${compact(x.s.outAmt)}</td><td class="num">${compact(x.s.fees)}</td></tr>`).join('')}</tbody>
      </table></div></section>` : ''}
    <section class="card stack">
      <h3>Export</h3>
      <label class="field"><span>Records to include</span>
        <select id="exp-range"><option value="period">${esc(periodName)}</option><option value="all">All records (${S.tx.length})</option></select></label>
      <div class="row gap wrap">
        <button class="btn primary" data-act="export" data-kind="xlsx">${ICON.download}Excel (.xlsx)</button>
        <button class="btn ghost" data-act="export" data-kind="csv">${ICON.download}CSV</button>
        ${canShare ? `<button class="btn ghost" data-act="export" data-kind="share">${ICON.share}Share</button>` : ''}
      </div>
      <p class="muted small">The Excel file has every transaction (date, time, type, amount, fee, reference no., staff) plus daily and monthly totals. ${isNativeApp() ? `It is saved in ${esc(nativeFilesPlace())}, and you can send it right away.` : isDesktopApp() ? 'You choose where to save it (it starts in Documents › Cash Tracker).' : 'It is saved to your Downloads.'}</p>
    </section>
  `);
}

const TX_COLUMNS = [
  { header: 'Date', width: 12 },
  { header: 'Time', width: 10 },
  { header: 'Type', width: 10 },
  { header: 'Amount', kind: 'money', width: 13 },
  { header: 'Fee', kind: 'money', width: 10 },
  { header: 'Cash paid / given', kind: 'money', width: 17 },
  { header: 'Reference No.', kind: 'ref', width: 17 },
  { header: 'Customer', width: 18 },
  { header: 'Mobile No.', kind: 'ref', width: 14 },
  { header: 'Staff', width: 14 },
  { header: 'Notes', width: 26 },
  { header: 'Entry', width: 10 },
  { header: 'Recorded at', width: 21 },
];

const txRow = (t) => [
  dayKey(t.at), fmtTime(t.at), typeLabel(t.type), t.amount / 100, t.fee / 100,
  (t.cash ?? cashFor(t.type, t.amount, t.fee)) / 100, t.ref, t.customer || '', t.mobile || '',
  t.staffName, t.notes || '', t.source === 'scan' ? 'Scanned' : 'Typed', fmtDateTime(t.createdAt),
];

function summarySheet(name, firstHeader, groups, labelFn) {
  const columns = [
    { header: firstHeader, width: 16 },
    { header: 'Transactions', kind: 'int', width: 13 },
    { header: 'Cash in', kind: 'money', width: 14 },
    { header: 'Cash out', kind: 'money', width: 14 },
    { header: 'Fees', kind: 'money', width: 12 },
  ];
  const rows = [];
  const all = [];
  for (const [k, l] of groups) {
    const s = summarize(l);
    all.push(...l);
    rows.push([labelFn(k, l), s.count, s.inAmt / 100, s.outAmt / 100, s.fees / 100]);
  }
  const t = summarize(all);
  rows.push({ bold: true, cells: ['Total', t.count, t.inAmt / 100, t.outAmt / 100, t.fees / 100] });
  return { name, columns, rows };
}

/**
 * Hands over an export or backup: a download on the website; in the phone app, a real file
 * in Documents/Cash Tracker plus the share sheet (to open it in Excel or send it).
 */
async function deliverFile(blob, filename, what) {
  if (isNativeApp()) {
    try {
      const { uri, saved } = await saveFileNative(blob, filename);
      if (saved) toast(`${what} saved in ${nativeFilesPlace()}`);
      await shareFileNative(uri, filename);
    } catch (e) {
      console.error(e);
      toast(`Could not save the ${what.toLowerCase()}: ${e.message || e}`, 'err');
    }
    return;
  }
  saveFile(blob, filename);
  toast(isDesktopApp() ? `Choose where to save the ${what.toLowerCase()}` : `${what} saved to Downloads`);
}

async function doExport(kind) {
  const which = $('#exp-range')?.value || 'period';
  const list = which === 'all' ? S.tx : periodList();
  if (!list.length) {
    toast('No records to export', 'err');
    return;
  }
  const label = which === 'all' ? `all_${dayKey(Date.now())}` : S.rep.mode === 'daily' ? S.rep.month : S.rep.year;
  const sorted = [...list].sort((a, b) => a.at - b.at);
  const base = `cash-in-out_${label}`;
  if (kind === 'csv') {
    await deliverFile(buildCsv(TX_COLUMNS, sorted.map(txRow)), `${base}.csv`, 'CSV file');
    return;
  }
  const byDay = [...groupBy(sorted, (t) => dayKey(t.at)).entries()];
  const byMonth = [...groupBy(sorted, (t) => monthKey(t.at)).entries()];
  const byStaff = [...groupBy(sorted, (t) => t.staffId).entries()];
  const blob = buildXlsx([
    { name: 'Transactions', columns: TX_COLUMNS.map((c) => ({ ...c, kind: c.kind === 'ref' ? 'text' : c.kind })), rows: sorted.map(txRow) },
    summarySheet('Daily totals', 'Date', byDay, (k) => k),
    summarySheet('Monthly totals', 'Month', byMonth, (k) => fmtMonth(keyToDate(`${k}-01`))),
    summarySheet('By staff', 'Staff', byStaff, (_, l) => l[0].staffName),
  ]);
  if (kind === 'share' && !isNativeApp()) {
    const shared = await shareFile(blob, `${base}.xlsx`, 'Cash in / cash out records').catch(() => false);
    if (shared) return;
  }
  await deliverFile(blob, `${base}.xlsx`, 'Excel file');
}

// ================= More (settings) =================

function renderMore() {
  const m = isManager();
  const st = S.settings;
  const table = sortedTable(st.feeTable);
  view(`
    <div class="page-head"><h2>More</h2></div>
    <section class="card">
      <div class="me"><span class="avatar">${esc(initials(S.user.name))}</span><div><b>${esc(S.user.name)}</b><div class="muted small">${m ? 'Manager' : 'Staff'}</div></div></div>
      <div class="row gap wrap"><button class="btn ghost" data-act="change-pin">Change my PIN</button><button class="btn ghost" data-act="lock">${ICON.lock}Lock now</button></div>
    </section>

    ${m ? `<section class="card stack">
      <h3>Store</h3>
      <div class="field"><label for="set-store">Store name</label>
        <div class="row gap"><input id="set-store" maxlength="40" value="${esc(st.storeName)}"><button class="btn primary" data-act="save-store">Save</button></div></div>
    </section>

    <section class="card">
      <div class="section-head"><h3>Staff</h3><button class="btn ghost sm" data-act="add-staff">${ICON.plus}Add staff</button></div>
      <ul class="staff-list">${S.users.map((u) => `<li><button class="staff-row" data-act="edit-staff" data-id="${esc(u.id)}">
        <span class="avatar sm">${esc(initials(u.name))}</span>
        <span class="grow"><b>${esc(u.name)}</b><small>${u.role === 'manager' ? 'Manager' : 'Staff'}${u.active === false ? ' · cannot log in' : ''}${u.id === S.user.id ? ' · you' : ''}</small></span>${ICON.chevron}</button></li>`).join('')}</ul>
      <p class="muted small">Everyone logs in with their own PIN, so each record shows who made it. Staff can add and view records; only managers can edit or delete them and change settings.</p>
    </section>` : ''}

    <section class="card stack">
      <h3>Service fees</h3>
      ${m ? `<p class="muted small">Each row covers amounts above the row before it, up to the amount shown.</p>
      <div class="fee-table" id="fee-rows">
        <div class="fee-head"><span>Amount up to (₱)</span><span>Fee (₱)</span><span></span></div>
        ${table.map((row) => feeRowHtml(row)).join('')}
      </div>
      <button class="btn ghost sm" data-act="fee-add-row">${ICON.plus}Add row</button>
      <div class="field inline-field"><label for="fee-beyond">Above the last row, add ₱</label><input id="fee-beyond" class="money short" inputmode="decimal" value="${esc(st.feeBeyondPer1000)}"><span>for every ₱1,000</span></div>
      <fieldset class="radios"><legend>Cash out fee</legend>
        <label class="radio"><input type="radio" name="cashout" value="deduct" ${st.cashOutFee === 'deduct' ? 'checked' : ''}><span>Take it from the cash given<small>₱1,000 cash out: give ₱990</small></span></label>
        <label class="radio"><input type="radio" name="cashout" value="separate" ${st.cashOutFee !== 'deduct' ? 'checked' : ''}><span>Customer pays it separately<small>₱1,000 cash out: give ₱1,000, collect ₱10</small></span></label>
      </fieldset>
      <div class="row gap wrap"><button class="btn primary" data-act="save-fees">Save fees</button><button class="btn ghost" data-act="reset-fees">Use the poster table</button></div>`
      : `<div class="table-wrap"><table class="report">
        <thead><tr><th>Amount</th><th class="num">Fee</th></tr></thead>
        <tbody>${table.map((row, i) => `<tr><td>₱${(i ? table[i - 1].upTo + 1 : 1).toLocaleString('en-PH')} – ₱${row.upTo.toLocaleString('en-PH')}</td><td class="num">₱${row.fee}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">Above ₱${(table.at(-1)?.upTo || 0).toLocaleString('en-PH')}: add ₱${esc(st.feeBeyondPer1000)} for every ₱1,000. Cash out fee is ${st.cashOutFee === 'deduct' ? 'taken from the cash given' : 'paid separately by the customer'}.</p>`}
    </section>

    ${m ? `<section class="card stack">
      <h3>Options</h3>
      <label class="switch-row"><span><b>Keep receipt photos</b><small>Saves a small copy of each scanned receipt with its record.</small></span><input type="checkbox" id="set-photos" ${st.saveReceiptPhotos ? 'checked' : ''}></label>
      <label class="field"><span>Lock the app after no activity</span>
        <select id="set-autolock">${[[5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [0, 'Never']].map(([v, l]) => `<option value="${v}" ${Number(st.autoLockMin) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </section>` : ''}

    ${installSection()}

    <section class="card stack">
      <h3>Data on this device</h3>
      <p class="small" id="storage-info">Counting…</p>
      <p class="muted small">${isNativeApp()
        ? 'Records are kept only on this phone, inside this app. Uninstalling the app or clearing its data deletes them'
        : isDesktopApp()
          ? 'Records are kept only on this computer, inside this app (in your user folder, AppData › Roaming › Cash Tracker). Deleting that folder deletes them'
          : "Records are kept only on this phone, in this browser. Clearing the browser's data deletes them"}, so download a backup now and then${m ? '' : ' (ask your manager)'}.</p>
      ${m ? `<div class="row gap wrap">
        <button class="btn ghost" data-act="backup">${ICON.download}Download backup</button>
        <label class="btn ghost"><input type="file" id="restore-file" accept=".json,application/json" hidden>Restore backup</label>
      </div>
      <label class="check"><input type="checkbox" id="backup-photos"> Include receipt photos (bigger file)</label>` : ''}
    </section>

    <section class="card about">
      <p class="small"><b>Cash In / Cash Out Tracker</b> · version ${VERSION}</p>
      <p class="muted small">Receipt scanning runs on this phone (Tesseract OCR). No data is sent to any server.</p>
    </section>
  `);
  fillStorageInfo();
}

const feeRowHtml = (row = { upTo: '', fee: '' }) => `<div class="fee-row">
  <input class="fee-upto money" inputmode="decimal" aria-label="Amount up to" value="${esc(row.upTo)}">
  <input class="fee-fee money" inputmode="decimal" aria-label="Fee" value="${esc(row.fee)}">
  <button class="icon-btn" data-act="fee-del-row" aria-label="Remove row">${ICON.close}</button></div>`;

function installSection() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone || isNativeApp() || isDesktopApp()) return '';
  return `<section class="card stack"><h3>Install on this phone</h3>
    ${S.installEvt
      ? `<button class="btn primary" data-act="install">${ICON.download}Install app</button>`
      : '<p class="small">In Chrome, tap the <b>⋮</b> menu, then <b>Add to Home screen</b> (or <b>Install app</b>).</p>'}
    <p class="muted small">Then open it from the home screen icon. It works without internet.</p></section>`;
}

async function fillStorageInfo() {
  const el = $('#storage-info');
  if (!el) return;
  const n = S.tx.length;
  const photos = S.tx.filter((t) => t.hasImage).length;
  let s = `${plural(n, 'record')}, ${plural(photos, 'receipt photo')}.`;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.usage != null) s += ` Using ${(est.usage / 1048576).toFixed(1)} MB.`;
    if (await navigator.storage?.persisted?.()) s += ' Protected from automatic cleanup.';
  } catch { /* not supported */ }
  el.textContent = s;
}

async function saveSettings(patch, message = 'Saved') {
  S.settings = { ...S.settings, ...patch };
  await db.put('settings', S.settings);
  toast(message);
}

async function saveFees() {
  const rows = $$('#fee-rows .fee-row').map((r) => ({
    upTo: Number($('.fee-upto', r).value.replace(/[₱,\s]/g, '')),
    fee: Number($('.fee-fee', r).value.replace(/[₱,\s]/g, '')),
  })).filter((r) => r.upTo || r.fee);
  if (!rows.length) return toast('Add at least one fee row', 'err');
  if (rows.some((r) => !(r.upTo > 0) || !(r.fee >= 0))) return toast('Each row needs an amount above 0 and a fee', 'err');
  const ups = rows.map((r) => r.upTo);
  if (new Set(ups).size !== ups.length) return toast('Two rows have the same amount', 'err');
  const beyond = Number($('#fee-beyond').value.replace(/[₱,\s]/g, ''));
  if (!(beyond >= 0)) return toast('Enter the fee for every ₱1,000 above the table', 'err');
  const mode = $('input[name="cashout"]:checked')?.value || 'deduct';
  await saveSettings({ feeTable: sortedTable(rows), feeBeyondPer1000: beyond, cashOutFee: mode }, 'Fees saved');
  renderMore();
}

function changePinSheet() {
  const sheet = openSheet(`<form class="stack" id="pin-form" autocomplete="off">
    <h3>Change my PIN</h3>
    <label class="field"><span>Current PIN</span><input name="cur" type="password" inputmode="numeric" maxlength="6" required></label>
    <label class="field"><span>New PIN (4–6 digits)</span><input name="pin" type="password" inputmode="numeric" maxlength="6" required autocomplete="new-password"></label>
    <label class="field"><span>Repeat new PIN</span><input name="pin2" type="password" inputmode="numeric" maxlength="6" required autocomplete="new-password"></label>
    <p class="form-error" hidden></p>
    <div class="row gap end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Save PIN</button></div>
  </form>`);
  sheet.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const f = new FormData(form);
    const u = S.user;
    if (hashPin(String(f.get('cur')), u.salt) !== u.pinHash) return showFormError(form, 'The current PIN is wrong.');
    const pin = String(f.get('pin'));
    if (!/^\d{4,6}$/.test(pin)) return showFormError(form, 'The new PIN must be 4 to 6 digits.');
    if (pin !== f.get('pin2')) return showFormError(form, 'The two new PINs are not the same.');
    const salt = uid();
    const updated = { ...u, salt, pinHash: hashPin(pin, salt), pinLen: pin.length };
    await db.put('users', updated);
    S.users = S.users.map((x) => (x.id === u.id ? updated : x));
    S.user = updated;
    await closeSheet();
    toast('PIN changed');
  });
}

function staffSheet(id) {
  const u = id ? S.users.find((x) => x.id === id) : null;
  const self = u?.id === S.user.id;
  const sheet = openSheet(`<form class="stack" id="staff-form" autocomplete="off">
    <h3>${u ? `Edit ${esc(u.name)}` : 'Add staff'}</h3>
    <label class="field"><span>Name</span><input name="name" maxlength="30" required value="${esc(u?.name || '')}"></label>
    <label class="field"><span>Role</span><select name="role">
      <option value="staff" ${u?.role !== 'manager' ? 'selected' : ''}>Staff: add and view records</option>
      <option value="manager" ${u?.role === 'manager' ? 'selected' : ''}>Manager: everything</option></select></label>
    <label class="field"><span>${u ? 'New PIN (leave empty to keep the old one)' : 'PIN (4–6 digits)'}</span><input name="pin" type="password" inputmode="numeric" maxlength="6" ${u ? '' : 'required'} autocomplete="new-password"></label>
    <label class="field"><span>Repeat PIN</span><input name="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></label>
    ${u && !self ? `<label class="check"><input type="checkbox" name="active" ${u.active !== false ? 'checked' : ''}> Can log in</label>` : ''}
    <p class="form-error" hidden></p>
    <div class="row gap end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${u ? 'Save' : 'Add staff'}</button></div>
  </form>`);
  sheet.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const f = new FormData(form);
    const name = String(f.get('name')).trim();
    const role = f.get('role') === 'manager' ? 'manager' : 'staff';
    const pin = String(f.get('pin') || '');
    const active = u && !self ? f.get('active') === 'on' : true;
    if (!name) return showFormError(form, 'Enter a name.');
    if (S.users.some((x) => x.id !== u?.id && x.name.toLowerCase() === name.toLowerCase())) return showFormError(form, 'Someone already has this name.');
    if (pin || !u) {
      if (!/^\d{4,6}$/.test(pin)) return showFormError(form, 'The PIN must be 4 to 6 digits.');
      if (pin !== f.get('pin2')) return showFormError(form, 'The two PINs are not the same.');
    }
    if (u?.role === 'manager' && (role !== 'manager' || !active)) {
      const others = S.users.filter((x) => x.id !== u.id && x.role === 'manager' && x.active !== false);
      if (!others.length) return showFormError(form, 'There must be at least one manager who can log in.');
    }
    let saved;
    if (u) {
      saved = { ...u, name, role, active };
      if (pin) {
        saved.salt = uid();
        saved.pinHash = hashPin(pin, saved.salt);
        saved.pinLen = pin.length;
      }
    } else saved = makeUser(name, role, pin);
    await db.put('users', saved);
    S.users = u ? S.users.map((x) => (x.id === u.id ? saved : x)) : [...S.users, saved];
    if (self) { S.user = saved; renderHeader(); }
    await closeSheet();
    toast(u ? 'Saved' : `${name} added`);
    if (self && role !== 'manager') location.hash = '#home';
    show(S.route);
  });
}

async function backup() {
  const withPhotos = $('#backup-photos')?.checked;
  const data = {
    app: 'cash-in-tracker',
    format: 1,
    exportedAt: new Date().toISOString(),
    settings: S.settings,
    users: await db.getAll('users'),
    tx: await db.getAll('tx'),
  };
  if (withPhotos) {
    data.images = [];
    for (const img of await db.getAll('images')) data.images.push({ id: img.id, data: await blobToDataURL(img.blob) });
  }
  await deliverFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), `cash-tracker-backup_${dayKey(Date.now())}.json`, 'Backup');
}

const validTx = (t) =>
  t && typeof t.id === 'string' && (t.type === 'in' || t.type === 'out') && Number.isInteger(t.amount) &&
  Number.isInteger(t.fee) && typeof t.ref === 'string' && Number.isFinite(t.at) && typeof t.staffName === 'string';
const validUser = (u) => u && typeof u.id === 'string' && typeof u.name === 'string' && typeof u.pinHash === 'string' && typeof u.salt === 'string';

async function restoreBackup(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    data = null;
  }
  if (data?.app !== 'cash-in-tracker' || !Array.isArray(data.tx)) {
    toast('That file is not a backup from this app', 'err');
    return;
  }
  const txs = data.tx.filter(validTx);
  const users = (data.users || []).filter(validUser);
  const have = new Set(S.tx.map((t) => t.id));
  const fresh = txs.filter((t) => !have.has(t.id)).length;
  const when = data.exportedAt ? fmtDateTime(Date.parse(data.exportedAt)) : 'an unknown date';
  const ok = await confirmBox({
    title: 'Restore this backup?',
    message: `Backup from ${when}: ${plural(txs.length, 'record')} (${fresh} not on this phone yet) and ${plural(users.length, 'user')}. Records are added to this phone; ones already here are updated. The fee table and store name are replaced with the backup's.`,
    okText: 'Restore',
  });
  if (!ok) return;
  const ops = [];
  const photoIds = new Set(await db.keys('images'));
  for (const img of data.images || []) {
    if (typeof img?.id === 'string' && /^data:image\//.test(img.data || '')) {
      ops.push({ store: 'images', put: { id: img.id, blob: await dataURLToBlob(img.data) } });
      photoIds.add(img.id);
    }
  }
  // A record only keeps its photo flag if the photo is on this phone or in the backup.
  for (const t of txs) ops.push({ store: 'tx', put: { ...t, hasImage: !!t.hasImage && photoIds.has(t.id) } });
  for (const u of users) ops.push({ store: 'users', put: u });
  if (data.settings && typeof data.settings === 'object') {
    const s = data.settings;
    ops.push({
      store: 'settings',
      put: {
        ...S.settings,
        storeName: typeof s.storeName === 'string' ? s.storeName : S.settings.storeName,
        feeTable: Array.isArray(s.feeTable) && sortedTable(s.feeTable).length ? sortedTable(s.feeTable.map((r) => ({ upTo: Number(r.upTo), fee: Number(r.fee) }))) : S.settings.feeTable,
        feeBeyondPer1000: Number.isFinite(Number(s.feeBeyondPer1000)) ? Number(s.feeBeyondPer1000) : S.settings.feeBeyondPer1000,
        cashOutFee: s.cashOutFee === 'separate' ? 'separate' : 'deduct',
        key: 'main',
      },
    });
  }
  try {
    await db.batch(ops);
  } catch (e) {
    toast(`Restore failed: ${e.message || e}`, 'err');
    return;
  }
  S.settings = { ...DEFAULT_SETTINGS, ...(await db.get('settings', 'main')) };
  S.users = await db.getAll('users');
  S.tx = (await db.getAll('tx')).sort((a, b) => b.at - a.at);
  S.user = S.users.find((u) => u.id === S.user.id) || S.user;
  renderHeader();
  toast(`Restored ${plural(txs.length, 'record')}`);
  show(S.route);
}

async function install() {
  const e = S.installEvt;
  if (!e) return;
  e.prompt();
  const choice = await e.userChoice.catch(() => null);
  S.installEvt = null;
  if (choice?.outcome === 'accepted') toast('App installed');
  show(S.route);
}

// ================= Events =================

async function onClick(e) {
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    try {
      await navigator.clipboard.writeText(copy.dataset.copy);
      toast('Reference no. copied');
    } catch {
      toast('Could not copy', 'err');
    }
    return;
  }
  if (e.target.closest('#user-chip')) {
    lock();
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const f = S.form;
  switch (act) {
    case 'pick-user': renderLogin(el.dataset.id); break;
    case 'change-user': renderLogin(); break;
    case 'pin-key': pinKey(el.dataset.key); break;
    case 'lock': lock(); break;
    case 'install': install(); break;
    case 'new': {
      if (S.form && isDirty(S.form) && !S.form.editId) S.form.type = el.dataset.type;
      else {
        if (S.form) releaseImage(S.form);
        S.form = newForm(el.dataset.type);
      }
      if (location.hash === '#add') show('add');
      else location.hash = '#add';
      break;
    }
    case 'set-type': f.type = el.dataset.type; renderAdd(); break;
    case 'clear-form': releaseImage(f); S.form = newForm(f.type); renderAdd(); break;
    case 'fee-auto': f.feeManual = false; f.fee = ''; updateMoney(); break;
    case 'at-now': {
      f.at = Date.now();
      f.atSet = false;
      f.auto.at = false;
      const input = $('#f-at');
      input.value = toLocalInput(f.at);
      input.classList.remove('auto');
      $('#at-note').textContent = dateNotes().note;
      $('#at-warn').hidden = true;
      break;
    }
    case 'rotate':
      f.rotation = (f.rotation + 90) % 360;
      await refreshPreview(f);
      runScan();
      break;
    case 'rescan': runScan(); break;
    case 'remove-image':
      scanSeq++;
      releaseImage(f);
      f.keepImage = false;
      f.scan = null;
      refreshScanCard();
      break;
    case 'view-image':
      if (f?.imageUrl) openSheet(`<div class="sheet-head"><b>Receipt</b><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><img class="full-img" src="${f.imageUrl}" alt="Receipt">`, { wide: true });
      break;
    case 'cancel-edit': releaseImage(f); S.form = null; location.hash = '#records'; break;
    case 'open-tx': openTx(el.dataset.id); break;
    case 'edit-tx': startEdit(el.dataset.id); break;
    case 'delete-tx': deleteTx(el.dataset.id); break;
    case 'rec-range':
      S.rec.range = el.dataset.range;
      S.rec.limit = 100;
      if (S.rec.range === 'custom' && !S.rec.from) S.rec.from = S.rec.to = dayKey(Date.now());
      renderRecords();
      break;
    case 'rec-type': S.rec.type = el.dataset.type; S.rec.limit = 100; renderRecords(); break;
    case 'rec-more': S.rec.limit += 100; renderRecordList(); break;
    case 'rep-mode': S.rep.mode = el.dataset.mode; renderReports(); break;
    case 'rep-day':
      Object.assign(S.rec, { range: 'custom', from: el.dataset.key, to: el.dataset.key, type: 'all', q: '', limit: 100 });
      location.hash = '#records';
      break;
    case 'rep-month-row': S.rep.mode = 'daily'; S.rep.month = el.dataset.key; renderReports(); break;
    case 'export': doExport(el.dataset.kind); break;
    case 'change-pin': changePinSheet(); break;
    case 'add-staff': staffSheet(); break;
    case 'edit-staff': staffSheet(el.dataset.id); break;
    case 'save-store': {
      const name = $('#set-store').value.trim();
      if (!name) { toast('Enter the store name', 'err'); break; }
      await saveSettings({ storeName: name });
      renderHeader();
      break;
    }
    case 'fee-add-row': $('#fee-rows').insertAdjacentHTML('beforeend', feeRowHtml()); break;
    case 'fee-del-row': el.closest('.fee-row').remove(); break;
    case 'save-fees': saveFees(); break;
    case 'reset-fees': {
      const ok = await confirmBox({ title: 'Use the poster table?', message: '₱1–500: ₱5, then ₱10 for every ₱1,000 (₱10,000: ₱100). Your current fee rows will be replaced.', okText: 'Use it' });
      if (ok) {
        await saveSettings({ feeTable: DEFAULT_FEE_TABLE, feeBeyondPer1000: 10 }, 'Fee table reset');
        renderMore();
      }
      break;
    }
    case 'backup': backup(); break;
    case 'demo-reset': resetDemo(); break;
    default: break;
  }
}

function onInput(e) {
  const t = e.target;
  const f = S.form;
  if (f && S.route === 'add' && t.closest('#tx-form')) {
    const clearAuto = (key) => { if (f.auto[key]) { f.auto[key] = false; t.classList.remove('auto'); } };
    switch (t.id) {
      case 'f-amount': f.amount = t.value; clearAuto('amount'); updateMoney(); break;
      case 'f-fee': f.fee = t.value; f.feeManual = true; updateMoney(); break;
      case 'f-ref': f.ref = t.value; clearAuto('ref'); checkDuplicateSoon(); break;
      case 'f-at': {
        const v = fromLocalInput(t.value);
        if (v) { f.at = v; f.atSet = true; }
        clearAuto('at');
        $('#at-note').textContent = '';
        $('#at-warn').hidden = true;
        break;
      }
      case 'f-customer': f.customer = t.value; break;
      case 'f-mobile': f.mobile = t.value; clearAuto('mobile'); break;
      case 'f-notes': f.notes = t.value; break;
      default: break;
    }
    const err = $('#tx-form .form-error');
    if (err) err.hidden = true;
    return;
  }
  if (t.id === 'rec-q') {
    S.rec.q = t.value;
    S.rec.limit = 100;
    renderRecordList();
  }
}

async function onChange(e) {
  const t = e.target;
  if (t.matches('[data-pick]')) {
    onPickFile(t);
    return;
  }
  switch (t.id) {
    case 'rec-from': S.rec.from = t.value; renderRecordList(); break;
    case 'rec-to': S.rec.to = t.value; renderRecordList(); break;
    case 'rec-staff': S.rec.staff = t.value; renderRecordList(); break;
    case 'rep-month': if (t.value) { S.rep.month = t.value; renderReports(); } break;
    case 'rep-year': S.rep.year = t.value; renderReports(); break;
    case 'set-photos': await saveSettings({ saveReceiptPhotos: t.checked }); break;
    case 'set-autolock': await saveSettings({ autoLockMin: Number(t.value) }); break;
    case 'restore-file': restoreBackup(t); break;
    default: break;
  }
}

function onSubmit(e) {
  if (e.target.id === 'tx-form') {
    e.preventDefault();
    saveForm(e.target);
  } else if (e.target.id === 'setup-form') {
    e.preventDefault();
    submitSetup(e.target);
  }
}

function onKey(e) {
  if (!pinUser || S.user || $('#gate').hidden || !$('#pin-dots')) return;
  if (/^\d$/.test(e.key)) pinKey(e.key);
  else if (e.key === 'Backspace') pinKey('back');
}

boot();
