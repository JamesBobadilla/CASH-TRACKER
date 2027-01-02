// Packs the app folder into dist/cash-tracker-app.zip, ready to drop onto the
// Netlify dashboard (Deploys page) to publish or update the site.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = join(root, 'app');
const out = join(root, 'dist', 'cash-tracker-app.zip');
const entries = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'icons', 'js', 'vendor'];

mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });

// Windows' built-in tar.exe writes .zip files; elsewhere use the zip command.
const isWin = process.platform === 'win32';
const cmd = isWin ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'zip';
const args = isWin ? ['-a', '-c', '-f', out, ...entries] : ['-r', '-q', out, ...entries];
const result = spawnSync(cmd, args, { cwd: appDir, stdio: 'inherit' });
if (result.status !== 0) {
  console.error('Could not create the zip.');
  process.exit(1);
}
console.log(`Created ${out} (${(statSync(out).size / 1048576).toFixed(1)} MB)`);
