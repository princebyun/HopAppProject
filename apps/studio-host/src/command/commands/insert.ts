import { insertCommands as upstreamInsertCommands } from '@/upstream/commands';
import type { CommandDef } from '@/upstream/commands';
import { showToast } from '@/upstream/ui';
import { prepareImageFileForInsert } from '../../core/image-orientation';
import { t } from '../../hop-i18n';
import { replaceUpstreamCommands } from '../replace-upstream-commands';

const hopInsertOverrides: CommandDef[] = [
  {
    id: 'insert:image',
    label: t('command.insert.image.label'),
    icon: 'icon-image',
    canExecute: (ctx) => ctx.hasDocument,
    execute(services) {
      const ih = services.getInputHandler();
      if (!ih) return;
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/gif,image/bmp,image/webp';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const prepared = await prepareImageFileForInsert(file);
          ih.enterImagePlacementMode(
            prepared.data,
            prepared.ext,
            prepared.naturalWidth,
            prepared.naturalHeight,
            prepared.fileName,
          );
          showToast({
            message: t('command.insert.execute.message'),
            durationMs: 3500,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn('[insert:image] 이미지 준비 실패:', err);
          showToast({
            message: t('command.insert.execute.message.x56c45a', { p1: msg }),
            durationMs: 6000,
          });
        }
      };
      input.click();
    },
  },
];

export const insertCommands: CommandDef[] = upstreamInsertCommands.some(
  (cmd) => cmd.id === 'insert:image',
)
  ? replaceUpstreamCommands(upstreamInsertCommands, hopInsertOverrides)
  : upstreamInsertCommands;
