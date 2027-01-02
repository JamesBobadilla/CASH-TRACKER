// Builds the Windows app from the web app.
//   npm run windows
// Result: "../Windows App/Cash Tracker/Cash Tracker.exe" (a folder you can copy to any
// Windows 10/11 PC), plus shortcuts in "../Windows App". Then a hidden self-test checks
// that the receipt scanner and storage work inside the built program.
import { packager } from '@electron/packager';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projectRoot = resolve(webRoot, '..');
const winDir = join(projectRoot, 'Windows App');
const tools = join(projectRoot, 'build-tools');
const pkg = JSON.parse(readFileSync(join(winDir, 'package.json'), 'utf8'));

// 1. Latest web files into the Windows app.
const webCopy = join(winDir, 'web');
rmSync(webCopy, { recursive: true, force: true });
cpSync(join(webRoot, 'app'), webCopy, { recursive: true });
console.log('Copied the app files into Windows App\\web');

// 2. Package with Electron (downloaded once into build-tools\electron-cache).
const staging = join(tools, 'windows-build');
const [built] = await packager({
  dir: winDir,
  out: staging,
  overwrite: true,
  platform: 'win32',
  arch: 'x64',
  electronVersion: pkg.electronVersion,
  name: 'Cash Tracker',
  executableName: 'Cash Tracker',
  appVersion: pkg.version,
  buildVersion: pkg.version,
  icon: join(winDir, 'icon.ico'),
  asar: true,
  prune: false,
  ignore: [/^\/Cash Tracker($|\/)/, /^\/README\.md$/, /^\/icon\.ico$/, /\.lnk$/, /^\/node_modules($|\/)/],
  win32metadata: {
    CompanyName: 'Cash Tracker',
    FileDescription: 'Cash Tracker',
    ProductName: 'Cash Tracker',
    InternalName: 'Cash Tracker',
    OriginalFilename: 'Cash Tracker.exe',
  },
  download: { cacheRoot: join(tools, 'electron-cache') },
});

// 3. Put it in "Windows App/Cash Tracker". Records are not in this folder (they are in
//    %APPDATA%\Cash Tracker), so replacing it on an update keeps them.
const target = join(winDir, 'Cash Tracker');
rmSync(target, { recursive: true, force: true });
renameSync(built, target);
const exe = join(target, 'Cash Tracker.exe');
// Chromium ships its own menus in 50+ languages; the app only needs English.
const locales = join(target, 'locales');
for (const f of readdirSync(locales)) if (f !== 'en-US.pak') rmSync(join(locales, f));
const mb = readdirSync(target, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .reduce((sum, d) => sum + statSync(join(d.parentPath, d.name)).size, 0) / 1048576;
console.log(`Built: ${exe} (folder ${Math.round(mb)} MB)`);

// 4. Shortcuts next to it (copy them to the Desktop if you like).
if (process.platform === 'win32') {
  const q = (s) => s.replace(/'/g, "''");
  const ps = [
    '$s = New-Object -ComObject WScript.Shell',
    `$l = $s.CreateShortcut('${q(join(winDir, 'Cash Tracker.lnk'))}'); $l.TargetPath = '${q(exe)}'; $l.WorkingDirectory = '${q(target)}'; $l.IconLocation = '${q(exe)},0'; $l.Save()`,
    `$d = $s.CreateShortcut('${q(join(winDir, 'Cash Tracker (demo).lnk'))}'); $d.TargetPath = '${q(exe)}'; $d.Arguments = '--demo'; $d.WorkingDirectory = '${q(target)}'; $d.IconLocation = '${q(exe)},0'; $d.Save()`,
  ].join('; ');
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'inherit' });
  console.log('Shortcuts: Windows App\\Cash Tracker.lnk and Windows App\\Cash Tracker (demo).lnk');
}

// 5. Self-test inside the built program (hidden window).
if (!process.argv.includes('--no-test')) {
  const result = join(tmpdir(), `cash-tracker-selftest-${Date.now()}.json`);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  spawnSync(exe, [`--selftest=${result}`], { env, timeout: 180000 });
  if (!existsSync(result)) {
    console.error('Self-test: no result (the app did not start or timed out).');
    process.exit(1);
  }
  const r = JSON.parse(readFileSync(result, 'utf8'));
  rmSync(result, { force: true });
  console.log('Self-test:', JSON.stringify(r));
  if (!r.ok) process.exit(1);
  console.log('Self-test passed: the scanner and storage work in the Windows app.');
}
