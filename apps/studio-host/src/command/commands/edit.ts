import { editCommands as upstreamEditCommands } from '@/upstream/commands';
import type { CommandDef, CommandServices } from '@/upstream/commands';
import type { DocumentPosition } from '@/upstream/core';
import {
  prepareRhwpInternalClipboardHtml,
  writeTextHtmlToClipboard,
} from '@/upstream/clipboard';
import { replaceUpstreamCommands } from '../replace-upstream-commands';

type ClipboardInputHandler = {
  focus?: () => void;
  getSelection?: () => { start: DocumentPosition; end: DocumentPosition } | null;
  performCopy?: () => void;
  performCut?: () => void;
  performDelete?: () => void;
  performPaste?: () => boolean | void | Promise<boolean | void>;
};

type ClipboardAction = 'copy' | 'cut';

function overrideExecute(
  id: string,
  execute: CommandDef['execute'],
): CommandDef {
  const upstreamCommand = upstreamEditCommands.find((command) => command.id === id);
  if (!upstreamCommand) throw new Error(`Missing upstream edit command: ${id}`);
  return { ...upstreamCommand, execute };
}

function isNestedCellPosition(position: DocumentPosition): boolean {
  return position.parentParaIndex !== undefined && (position.cellPath?.length ?? 0) > 1;
}

function cellParaIndexOf(position: DocumentPosition): number {
  const path = position.cellPath;
  return path && path.length > 0 ? path[path.length - 1].cellParaIndex : position.cellParaIndex!;
}

function isWasmCopyOk(rawResult: unknown): boolean {
  if (rawResult === undefined) return true;
  if (typeof rawResult === 'string') {
    try {
      const parsed = JSON.parse(rawResult) as { ok?: unknown };
      return parsed.ok === true;
    } catch {
      return false;
    }
  }
  if (typeof rawResult === 'object' && rawResult !== null && 'ok' in rawResult) {
    return (rawResult as { ok?: unknown }).ok === true;
  }
  return false;
}

function copyNestedCellSelectionToWasm(
  services: CommandServices,
  start: DocumentPosition,
  end: DocumentPosition,
): string | null {
  const pathJson = JSON.stringify(start.cellPath);
  const startCellPara = cellParaIndexOf(start);
  const endCellPara = cellParaIndexOf(end);
  const result = services.wasm.copySelectionInCellByPath(
    start.sectionIndex,
    start.parentParaIndex!,
    pathJson,
    startCellPara,
    start.charOffset,
    endCellPara,
    end.charOffset,
  );
  if (!isWasmCopyOk(result)) return null;
  try {
    return services.wasm.exportSelectionInCellHtmlByPath(
      start.sectionIndex,
      start.parentParaIndex!,
      pathJson,
      startCellPara,
      start.charOffset,
      endCellPara,
      end.charOffset,
    );
  } catch {
    return '';
  }
}

function copyCellSelectionToWasm(
  services: CommandServices,
  start: DocumentPosition,
  end: DocumentPosition,
): string | null {
  const result = services.wasm.copySelectionInCell(
    start.sectionIndex,
    start.parentParaIndex!,
    start.controlIndex!,
    start.cellIndex!,
    start.cellParaIndex!,
    start.charOffset,
    end.cellParaIndex!,
    end.charOffset,
  );
  if (!isWasmCopyOk(result)) return null;
  try {
    return services.wasm.exportSelectionInCellHtml(
      start.sectionIndex,
      start.parentParaIndex!,
      start.controlIndex!,
      start.cellIndex!,
      start.cellParaIndex!,
      start.charOffset,
      end.cellParaIndex!,
      end.charOffset,
    );
  } catch {
    return '';
  }
}

function copyBodySelectionToWasm(
  services: CommandServices,
  start: DocumentPosition,
  end: DocumentPosition,
): string | null {
  const result = services.wasm.copySelection(
    start.sectionIndex,
    start.paragraphIndex,
    start.charOffset,
    end.paragraphIndex,
    end.charOffset,
  );
  if (!isWasmCopyOk(result)) return null;
  try {
    return services.wasm.exportSelectionHtml(
      start.sectionIndex,
      start.paragraphIndex,
      start.charOffset,
      end.paragraphIndex,
      end.charOffset,
    );
  } catch {
    return '';
  }
}

function copySelectionToWasm(
  services: CommandServices,
  start: DocumentPosition,
  end: DocumentPosition,
): string | null {
  if (isNestedCellPosition(start)) {
    return copyNestedCellSelectionToWasm(services, start, end);
  }
  return start.parentParaIndex !== undefined
    ? copyCellSelectionToWasm(services, start, end)
    : copyBodySelectionToWasm(services, start, end);
}

function serializeSelection(selection: { start: DocumentPosition; end: DocumentPosition }): string {
  const keyForPosition = (position: DocumentPosition) => ({
    sectionIndex: position.sectionIndex,
    paragraphIndex: position.paragraphIndex,
    charOffset: position.charOffset,
    parentParaIndex: position.parentParaIndex,
    controlIndex: position.controlIndex,
    cellIndex: position.cellIndex,
    cellParaIndex: position.cellParaIndex,
    cellPath: position.cellPath,
    isTextBox: position.isTextBox,
  });
  return JSON.stringify({
    start: keyForPosition(selection.start),
    end: keyForPosition(selection.end),
  });
}

async function writeSelectedText(
  services: CommandServices,
  inputHandler: ClipboardInputHandler,
): Promise<string | null> {
  const selection = inputHandler.getSelection?.();
  if (!selection) return null;

  const html = copySelectionToWasm(services, selection.start, selection.end);
  if (html === null) return null;
  const text = services.wasm.getClipboardText();
  const markedHtml = prepareRhwpInternalClipboardHtml(inputHandler, html, text);
  await writeTextHtmlToClipboard(text, markedHtml);
  return serializeSelection(selection);
}

function restoreEditorFocusIfNoModal(inputHandler: ClipboardInputHandler): void {
  if (typeof document !== 'undefined' && typeof document.querySelector === 'function'
    && document.querySelector('.modal-overlay')) {
    return;
  }
  inputHandler.focus?.();
}

function executeClipboardAction(
  services: CommandServices,
  action: ClipboardAction,
): void {
  const inputHandler = services.getInputHandler() as ClipboardInputHandler | null;
  if (!inputHandler) return;

  const context = services.getContext();
  if (context.inPictureObjectSelection || context.inTableObjectSelection) {
    if (action === 'cut') inputHandler.performCut?.();
    else inputHandler.performCopy?.();
    restoreEditorFocusIfNoModal(inputHandler);
    return;
  }

  restoreEditorFocusIfNoModal(inputHandler);
  void writeSelectedText(services, inputHandler)
    .then((copiedSelection) => {
      const currentSelection = inputHandler.getSelection?.();
      if (
        action === 'cut' &&
        copiedSelection !== null &&
        currentSelection &&
        copiedSelection === serializeSelection(currentSelection)
      ) {
        inputHandler.performDelete?.();
      }
      restoreEditorFocusIfNoModal(inputHandler);
    })
    .catch((error) => {
      console.warn(`[edit:${action}] ${action === 'cut' ? '오려 두기' : '복사하기'} 실패:`, error);
      restoreEditorFocusIfNoModal(inputHandler);
    });
}

const hopEditCommands: CommandDef[] = [
  overrideExecute('edit:cut', (services) => executeClipboardAction(services, 'cut')),
  overrideExecute('edit:copy', (services) => executeClipboardAction(services, 'copy')),
  overrideExecute('edit:paste', (services) => {
    const pending = (services.getInputHandler() as ClipboardInputHandler | null)?.performPaste?.();
    if (pending) {
      void Promise.resolve(pending).catch((error) => {
        console.warn('[edit:paste] 붙이기 실패:', error);
      });
    }
  }),
];

export const editCommands = replaceUpstreamCommands(upstreamEditCommands, hopEditCommands);
