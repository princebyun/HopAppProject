import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..');
const TAURI_DIR = join(REPO_ROOT, 'apps', 'desktop', 'src-tauri');
const ANDROID_DIR = join(TAURI_DIR, 'gen', 'android');
const ANDROID_MAIN_DIR = join(ANDROID_DIR, 'app', 'src', 'main');
const DIST_APK_DIR = join(REPO_ROOT, 'dist-apk');
const TARGET_TRIPLE = 'aarch64-linux-android';
const ANDROID_API_LEVEL = 26;

function parseArgs(argv) {
  let mode = 'debug';
  let skipStudioBuild = false;
  for (const arg of argv) {
    if (arg === '--release') mode = 'release';
    else if (arg === '--debug') mode = 'debug';
    else if (arg === '--skip-studio-build') skipStudioBuild = true;
    else if (arg === '--') continue;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return { mode, skipStudioBuild };
}

function resolveJavaHome() {
  if (process.env.JAVA_HOME && existsSync(process.env.JAVA_HOME)) {
    return process.env.JAVA_HOME;
  }
  const winDefault = 'C:\\Program Files\\Java\\jdk-17';
  if (process.platform === 'win32' && existsSync(winDefault)) return winDefault;
  throw new Error('JAVA_HOME is not configured.');
}

function resolveAndroidSdk() {
  const candidate =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    (process.platform === 'win32' && process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk')
      : undefined);
  if (candidate && existsSync(candidate)) return candidate;
  throw new Error('ANDROID_HOME is not configured.');
}

function resolveAndroidNdk(sdkDir) {
  const envNdk = process.env.NDK_HOME || process.env.ANDROID_NDK_HOME;
  if (envNdk && existsSync(envNdk)) return envNdk;
  const ndkParent = join(sdkDir, 'ndk');
  if (!existsSync(ndkParent)) {
    throw new Error('NDK_HOME / ANDROID_NDK_HOME is not configured.');
  }
  const versions = readdirSync(ndkParent).sort().reverse();
  for (const version of versions) {
    const candidate = join(ndkParent, version);
    if (statSync(candidate).isDirectory()) return candidate;
  }
  throw new Error(`No Android NDK found under ${ndkParent}`);
}

function resolveNdkBinDir(ndkDir) {
  const prebuiltRoot = join(ndkDir, 'toolchains', 'llvm', 'prebuilt');
  const hosts = readdirSync(prebuiltRoot).filter((entry) =>
    statSync(join(prebuiltRoot, entry)).isDirectory(),
  );
  if (hosts.length === 0) {
    throw new Error(`No LLVM prebuilt directory found under ${prebuiltRoot}`);
  }
  const preferred =
    process.platform === 'win32'
      ? 'windows-x86_64'
      : process.platform === 'darwin'
        ? process.arch === 'arm64'
          ? 'darwin-arm64'
          : 'darwin-x86_64'
        : 'linux-x86_64';
  const hostTag = hosts.includes(preferred) ? preferred : hosts[0];
  return join(prebuiltRoot, hostTag, 'bin');
}

function buildToolEnv(javaHome, sdkDir, ndkDir, ndkBin) {
  const isWin = process.platform === 'win32';
  const clangName = `aarch64-linux-android${ANDROID_API_LEVEL}-clang${isWin ? '.cmd' : ''}`;
  const clangxxName = `aarch64-linux-android${ANDROID_API_LEVEL}-clang++${isWin ? '.cmd' : ''}`;
  const arName = `llvm-ar${isWin ? '.exe' : ''}`;
  const clang = join(ndkBin, clangName);
  const clangxx = join(ndkBin, clangxxName);
  const ar = join(ndkBin, arName);

  const wryKotlinOutDir = join(
    ANDROID_MAIN_DIR,
    'java',
    'com',
    'planbyun',
    'hop',
    'generated',
  );
  mkdirSync(wryKotlinOutDir, { recursive: true });

  return {
    ...process.env,
    JAVA_HOME: javaHome,
    ANDROID_HOME: sdkDir,
    ANDROID_SDK_ROOT: sdkDir,
    NDK_HOME: ndkDir,
    ANDROID_NDK_HOME: ndkDir,
    TAURI_ANDROID_PROJECT_PATH: ANDROID_DIR,
    TAURI_ANDROID_PACKAGE_UNESCAPED: 'com.planbyun.hop',
    WRY_ANDROID_PACKAGE: 'com.planbyun.hop',
    WRY_ANDROID_LIBRARY: 'hop_desktop',
    WRY_ANDROID_KOTLIN_FILES_OUT_DIR: wryKotlinOutDir,
    CC_aarch64_linux_android: clang,
    CXX_aarch64_linux_android: clangxx,
    AR_aarch64_linux_android: ar,
    CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER: clang,
  };
}

function runCommand(command, args, cwd, env) {
  const isWinBatch = process.platform === 'win32' && /\.(bat|cmd)$/i.test(command);
  const result = isWinBatch
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', command, ...args], {
        cwd,
        env,
        stdio: 'inherit',
      })
    : spawnSync(command, args, {
        cwd,
        env,
        stdio: 'inherit',
      });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}`);
  }
}

function copyFileClean(source, destination) {
  mkdirSync(dirname(destination), { recursive: true });
  rmSync(destination, { force: true });
  copyFileSync(source, destination);
}

function computeAndroidVersionCode(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return 1;
  return Number(match[1]) * 1_000_000 + Number(match[2]) * 1_000 + Number(match[3]);
}

function ensureTauriProperties(version) {
  const propsPath = join(ANDROID_DIR, 'app', 'tauri.properties');
  if (existsSync(propsPath)) return;
  const content = [
    '# Auto-generated by scripts/build-android-apk.mjs',
    `tauri.android.versionCode=${computeAndroidVersionCode(version)}`,
    `tauri.android.versionName=${version}`,
    '',
  ].join('\n');
  writeFileSync(propsPath, content, 'utf8');
}

function stageNativeAndFonts(mode) {
  const builtSo = join(TAURI_DIR, 'target', TARGET_TRIPLE, mode, 'libhop_desktop.so');
  if (!existsSync(builtSo)) {
    throw new Error(`Expected native library not found: ${builtSo}`);
  }
  copyFileClean(
    builtSo,
    join(ANDROID_MAIN_DIR, 'jniLibs', 'arm64-v8a', 'libhop_desktop.so'),
  );

  const fontSrcDir = join(REPO_ROOT, 'third_party', 'rhwp', 'ttfs', 'opensource');
  const fontDestDir = join(ANDROID_MAIN_DIR, 'assets', 'fonts', 'pdf');
  for (const fontFile of ['NotoSansKR-Regular.ttf', 'NotoSansKR-OFL.txt']) {
    copyFileClean(join(fontSrcDir, fontFile), join(fontDestDir, fontFile));
  }
}

function resolveBuiltApk(apkOutDir, mode) {
  const signedApk = join(apkOutDir, `app-arm64-${mode}.apk`);
  if (existsSync(signedApk)) return { path: signedApk, unsigned: false };
  if (mode === 'release') {
    const unsignedApk = join(apkOutDir, 'app-arm64-release-unsigned.apk');
    if (existsSync(unsignedApk)) return { path: unsignedApk, unsigned: true };
  }
  throw new Error(`Expected APK not found: ${signedApk}`);
}

function main() {
  const { mode, skipStudioBuild } = parseArgs(process.argv.slice(2));
  const isRelease = mode === 'release';
  const isWin = process.platform === 'win32';
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));

  const javaHome = resolveJavaHome();
  const sdkDir = resolveAndroidSdk();
  const ndkDir = resolveAndroidNdk(sdkDir);
  const ndkBin = resolveNdkBinDir(ndkDir);
  const env = buildToolEnv(javaHome, sdkDir, ndkDir, ndkBin);

  if (!skipStudioBuild) {
    runCommand(isWin ? 'pnpm.cmd' : 'pnpm', ['run', 'build:studio'], REPO_ROOT, env);
  }

  const cargoArgs = [
    'build',
    '--lib',
    '--target',
    TARGET_TRIPLE,
    '--features',
    'tauri/custom-protocol',
  ];
  if (isRelease) cargoArgs.push('--release');
  runCommand(isWin ? 'cargo.exe' : 'cargo', cargoArgs, TAURI_DIR, env);

  stageNativeAndFonts(mode);
  ensureTauriProperties(pkg.version);

  const variant = isRelease ? 'Arm64Release' : 'Arm64Debug';
  const apkOutDir = join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'arm64', mode);
  rmSync(join(apkOutDir, `app-arm64-${mode}.apk`), { force: true });
  rmSync(join(apkOutDir, 'app-arm64-release-unsigned.apk'), { force: true });

  const gradlew = isWin ? join(ANDROID_DIR, 'gradlew.bat') : join(ANDROID_DIR, 'gradlew');
  if (!isWin) chmodSync(gradlew, 0o755);
  runCommand(
    gradlew,
    [
      `assemble${variant}`,
      '-x',
      `rustBuild${variant}`,
      '-PabiList=arm64-v8a',
      '-ParchList=arm64',
      `-PtargetList=${TARGET_TRIPLE === 'aarch64-linux-android' ? 'aarch64' : TARGET_TRIPLE}`,
    ],
    ANDROID_DIR,
    env,
  );

  const built = resolveBuiltApk(apkOutDir, mode);
  const suffix = built.unsigned ? `${mode}-unsigned` : mode;
  const outputApk = join(DIST_APK_DIR, `HOP-${pkg.version}-android-arm64-${suffix}.apk`);
  copyFileClean(built.path, outputApk);

  const sizeMb = (statSync(outputApk).size / (1024 * 1024)).toFixed(2);
  console.log(`[android-apk] Built ${outputApk} (${sizeMb} MB)`);
}

main();
