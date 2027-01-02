// Cash Tracker for Windows (Electron).
// The app's files are inside the program (folder "web"), served from the private address
// app://cash-tracker so nothing is loaded from the internet. Records are kept by Chromium in
// %APPDATA%\Cash Tracker on this computer only.
//
// Options:  "Cash Tracker.exe" --demo          opens the demo store (separate sample data)
//           "Cash Tracker.exe" --selftest=FILE  checks the scanner and storage, writes FILE, quits
const { app, BrowserWindow, Menu, net, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const WEB_ROOT = path.join(__dirname, 'web');
const ORIGIN = 'app://cash-tracker';
const args = process.argv.slice(1);
const demo = args.includes('--demo');
const selftestArg = args.find((a) => a.startsWith('--selftest='));

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
]);

// One window at a time (two copies would fight over the same records).
if (!selftestArg && !app.requestSingleInstanceLock()) app.quit();

let win = null;

function serveAppFiles() {
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    const relative = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
    const file = path.normalize(path.join(WEB_ROOT, relative));
    if (!file.startsWith(WEB_ROOT + path.sep) || !fs.existsSync(file)) {
      return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(file).toString());
  });
}

function keepSafe(contents) {
  // Links to websites open in the normal browser, never inside the app.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith(ORIGIN)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
}

function handleDownloads() {
  // Excel, CSV and backup files: a normal "Save as" box, starting in Documents\Cash Tracker.
  session.defaultSession.on('will-download', (_event, item) => {
    const folder = path.join(app.getPath('documents'), 'Cash Tracker');
    fs.mkdirSync(folder, { recursive: true });
    item.setSaveDialogOptions({ title: 'Save file', defaultPath: path.join(folder, item.getFilename()) });
  });
  // Only what the app uses: copying a reference number.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['clipboard-sanitized-write', 'persistent-storage'].includes(permission));
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 560,
    height: 900,
    minWidth: 380,
    minHeight: 560,
    title: 'Cash Tracker',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#f3f7fc',
    show: !selftestArg,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  keepSafe(win.webContents);
  win.loadURL(`${ORIGIN}/index.html${demo ? '?demo' : ''}`);
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  serveAppFiles();
  handleDownloads();
  createWindow();
  if (selftestArg) runSelfTest(selftestArg.slice('--selftest='.length));
});

app.on('window-all-closed', () => app.quit());

// ---- Self-test: proves the scanner (worker + WebAssembly + language file) and storage work.
async function runSelfTest(outFile) {
  const write = (result) => {
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
    app.quit();
  };
  const timer = setTimeout(() => write({ ok: false, error: 'timed out' }), 120000);
  try {
    await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    const result = await win.webContents.executeJavaScript(`(async () => {
      const out = { origin: location.origin, title: document.title };
      try {
        const db = await new Promise((res, rej) => { const r = indexedDB.open('selftest', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        await new Promise((res, rej) => { const t = db.transaction('s', 'readwrite'); t.objectStore('s').put('works', 'k'); t.oncomplete = res; t.onerror = () => rej(t.error); });
        out.storage = await new Promise((res) => { const q = db.transaction('s').objectStore('s').get('k'); q.onsuccess = () => res(q.result); });
        db.close(); indexedDB.deleteDatabase('selftest');
      } catch (e) { out.storageError = String(e && e.message || e); }
      try {
        const { readReceipt } = await import('/js/ocr.js');
        const c = document.createElement('canvas'); c.width = 900; c.height = 600;
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 600); x.fillStyle = '#1b2a4a'; x.font = '36px Arial';
        [['Amount', '1,500.00'], ['Total', 'P1,500.00'], ['Date', 'Dec 14, 2026 9:41 PM'], ['Ref No.', '2014 263 945826']].forEach(([l, v], i) => {
          x.textAlign = 'left'; x.fillText(l, 50, 110 + i * 120); x.textAlign = 'right'; x.fillText(v, 850, 110 + i * 120);
        });
        const r = await readReceipt(c, {});
        out.scan = { amount: r.amount, ref: r.ref, date: r.date ? new Date(r.date).toString() : null };
      } catch (e) { out.scanError = String(e && e.message || e); }
      out.ok = out.storage === 'works' && !!out.scan && out.scan.amount === 1500 && out.scan.ref === '2014263945826';
      return out;
    })()`);
    clearTimeout(timer);
    write(result);
  } catch (e) {
    clearTimeout(timer);
    write({ ok: false, error: String(e && e.message || e) });
  }
}
