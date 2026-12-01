import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test('AndroidManifest handles system configuration changes without recreating MainActivity', async () => {
  const manifest = await readFile(
    join(repoRoot, 'apps/desktop/src-tauri/gen/android/app/src/main/AndroidManifest.xml'),
    'utf8',
  );
  const match = manifest.match(/android:configChanges="([^"]+)"/);
  assert.ok(match, 'MainActivity should declare android:configChanges');
  const flags = new Set(match[1].split('|').map((item) => item.trim()));

  for (const required of [
    'orientation',
    'keyboardHidden',
    'keyboard',
    'screenSize',
    'locale',
    'smallestScreenSize',
    'screenLayout',
    'uiMode',
    'density',
    'fontScale',
    'fontWeightAdjustment',
    'layoutDirection',
    'colorMode',
    'navigation',
    'touchscreen',
    'mcc',
    'mnc',
  ]) {
    assert.ok(flags.has(required), `AndroidManifest configChanges missing "${required}"`);
  }
});

test('Android SAF writer validates staged source, captures backup, prefers non-truncating rw, and rolls back on failure', async () => {
  const safTransfer = await readFile(
    join(
      repoRoot,
      'apps/desktop/src-tauri/gen/android/app/src/main/java/com/planbyun/hop/AndroidSafTransfer.kt',
    ),
    'utf8',
  );
  const docSupport = await readFile(
    join(
      repoRoot,
      'apps/desktop/src-tauri/gen/android/app/src/main/java/com/planbyun/hop/AndroidDocumentSupport.kt',
    ),
    'utf8',
  );

  assert.match(docSupport, /AndroidSafTransfer\.copyFileToContentUri\(activity, sourceFile, uri\)/);
  assert.match(safTransfer, /validateSourceFile\(sourceFile\)/);
  assert.match(safTransfer, /captureExistingUriBackup\(activity, uri\)/);
  assert.match(safTransfer, /openFileDescriptor\(uri,\s*"rw"\)/);
  assert.match(safTransfer, /channel\.truncate\(written\)/);
  assert.match(safTransfer, /channel\.force\(true\)/);
  assert.match(safTransfer, /restoreBackupToUri\(activity, backupFile, uri\)/);
});

test('blocking desktop I/O, PDF export, and font commands run async via spawn_blocking', async () => {
  const commandsRs = await readFile(
    join(repoRoot, 'apps/desktop/src-tauri/src/commands.rs'),
    'utf8',
  );

  for (const fnName of [
    'commit_staged_hwp_save',
    'check_external_modification',
    'export_pdf',
    'export_pdf_from_hwp_path',
    'list_local_fonts',
    'read_local_font',
  ]) {
    const match = commandsRs.match(new RegExp(`pub async fn ${fnName}\\b[\\s\\S]{0,600}?spawn_blocking`));
    assert.ok(match, `commands.rs should define "${fnName}" as async fn using spawn_blocking`);
  }
});

test('mobile viewport, touch CSS, and IME caret scroll are properly scoped and wired', async () => {
  const mainTs = await readFile(join(repoRoot, 'apps/studio-host/src/main.ts'), 'utf8');
  const androidCss = await readFile(join(repoRoot, 'apps/studio-host/src/styles/android.css'), 'utf8');

  assert.match(mainTs, /onVirtualKeyboardShown:\s*\(\)\s*=>\s*\{[\s\S]*?updateCaret\?\.\(false\)/);
  assert.match(mainTs, /if \(isMobileTouchUi\) \{[\s\S]*?installMobileViewportSupport\(/);
  assert.doesNotMatch(androidCss, /^\.md-sub\.open:not\(\.disabled\)>\.md-sub-panel/m);
  assert.doesNotMatch(androidCss, /^\.modal-overlay \.dialog-wrap\s*\{/m);
});

test('atomic_write preserves existing Unix file permissions before persisting temp file', async () => {
  const stateRs = await readFile(join(repoRoot, 'apps/desktop/src-tauri/src/state.rs'), 'utf8');
  assert.match(stateRs, /pub fn atomic_write[\s\S]*?std::fs::metadata\(path\)[\s\S]*?set_permissions\(permissions\)/);
});
