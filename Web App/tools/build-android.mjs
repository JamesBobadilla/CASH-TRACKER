// Builds the Android app (APK) from the web app.
//   npm run android
// Steps: copy the latest files from app/ into "../Android App", then build with Gradle using the
// Java and Android SDK in "../build-tools", and put the result at "../Android App/Cash Tracker.apk".
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projectRoot = resolve(webRoot, '..');
const androidDir = join(projectRoot, 'Android App');
const tools = join(projectRoot, 'build-tools');
const isWin = process.platform === 'win32';

const env = {
  ...process.env,
  JAVA_HOME: join(tools, 'jdk-21'),
  ANDROID_HOME: join(tools, 'android-sdk'),
  ANDROID_SDK_ROOT: join(tools, 'android-sdk'),
  // Gradle's downloads and the signing key stay inside build-tools (keep that folder:
  // updates of the app must be signed with the same key, or phones refuse to update it).
  GRADLE_USER_HOME: join(tools, 'gradle-home'),
  ANDROID_USER_HOME: join(tools, 'android-user-home'),
};
env.PATH = `${join(env.JAVA_HOME, 'bin')}${isWin ? ';' : ':'}${process.env.PATH}`;

for (const [what, path] of [['Java 21', env.JAVA_HOME], ['Android SDK', env.ANDROID_HOME], ['Android project', androidDir]]) {
  if (!existsSync(path)) {
    console.error(`${what} not found at ${path}`);
    process.exit(1);
  }
}
mkdirSync(env.ANDROID_USER_HOME, { recursive: true });

function run(cmd, args, cwd) {
  const line = [cmd, ...args].join(' ');
  console.log(`\n> ${line}`);
  // Windows needs a shell to run .cmd/.bat files; these fixed commands need no quoting.
  const r = isWin
    ? spawnSync(line, { cwd, env, stdio: 'inherit', shell: true })
    : spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`Failed: ${line}`);
    process.exit(r.status || 1);
  }
}

// 1. Latest web files and plugins into the Android project.
run('npx', ['cap', 'sync', 'android'], webRoot);

// 2. Tell Gradle where the Android SDK is.
writeFileSync(join(androidDir, 'local.properties'), `sdk.dir=${env.ANDROID_HOME.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`);

// 3. Build.
run(isWin ? '.\\gradlew.bat' : './gradlew', ['assembleDebug', '--no-daemon', '--console=plain'], androidDir);

// 4. Copy the APK somewhere easy to find.
const apk = join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const out = join(androidDir, 'Cash Tracker.apk');
copyFileSync(apk, out);
console.log(`\nAPK ready: ${out} (${(statSync(out).size / 1048576).toFixed(1)} MB)`);
