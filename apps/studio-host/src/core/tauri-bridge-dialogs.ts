import { t } from '../hop-i18n';
import type { ExternalModificationStatus } from './tauri-bridge-types';

export async function selectDesktopOpenPath(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    multiple: false,
    filters: [{ name: t('hop.save.filterHwpHwpx'), extensions: ['hwp', 'hwpx'] }],
  });
  return !selected || Array.isArray(selected) ? null : selected;
}

export async function selectDesktopSavePath(
  defaultPath: string,
  filterName: string,
  extensions: string[],
): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  return save({
    defaultPath,
    filters: [{ name: filterName, extensions }],
  });
}

export async function confirmPlaintextSave(): Promise<boolean> {
  const { message } = await import('@tauri-apps/plugin-dialog');
  const saveWithoutPassword = t('dialog.saveAs.plaintextButton.text');
  const choice = await message(t('hop.save.withoutPasswordPrompt'), {
    title: saveWithoutPassword,
    kind: 'warning',
    buttons: { ok: saveWithoutPassword, cancel: t('hop.common.cancel') },
  });
  return choice === saveWithoutPassword || choice === 'Ok';
}

export async function confirmExternalOverwrite(
  status: ExternalModificationStatus,
): Promise<boolean | null> {
  if (!status.changed) return false;
  const { message } = await import('@tauri-apps/plugin-dialog');
  const overwriteLabel = t('hop.save.overwrite');
  const cancelLabel = t('hop.save.cancelSave');
  const result = await message(
    [
      t('hop.save.externalChanged'),
      status.sourcePath ? t('hop.save.externalFile', { path: status.sourcePath }) : '',
      status.reason ?? '',
      '',
      t('hop.save.externalWarning'),
    ].filter(Boolean).join('\n'),
    {
      title: t('hop.save.externalTitle'),
      kind: 'warning',
      buttons: {
        yes: overwriteLabel,
        no: cancelLabel,
        cancel: t('hop.common.cancel'),
      },
    },
  );
  return result === overwriteLabel || result === 'Yes' ? true : null;
}

export async function promptUnsavedChangesDialog(
  fileName: string,
): Promise<'save' | 'discard' | 'cancel'> {
  const { message } = await import('@tauri-apps/plugin-dialog');
  const saveLabel = t('command.file.save.label');
  const discardLabel = t('dialog.unsavedChanges.discardBtn.text');
  const result = await message(
    t('hop.save.confirmPrompt', { name: fileName || t('hop.save.currentDocument') }),
    {
      title: t('dialog.unsavedChanges.title'),
      kind: 'warning',
      buttons: {
        yes: saveLabel,
        no: discardLabel,
        cancel: t('hop.common.cancel'),
      },
    },
  );
  if (result === saveLabel || result === 'Yes') return 'save';
  if (result === discardLabel || result === 'No') return 'discard';
  return 'cancel';
}

export async function showNativeErrorDialog(title: string, text: string): Promise<void> {
  const { message } = await import('@tauri-apps/plugin-dialog');
  await message(text, {
    title,
    kind: 'error',
    buttons: { ok: t('hop.common.ok') },
  });
}
