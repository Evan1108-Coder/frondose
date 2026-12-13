export const CONFIRMATIONS = Object.freeze([
  ['close-terminal', 'Close a working terminal tab', 'Skip the prompt and leave its processes running. Stopping processes still needs an explicit action.'],
  ['close-browser', 'Close browser pages', 'Closed pages may lose unsaved forms.'],
  ['delete-todo', 'Delete a To Do', 'Permanently remove that item from the workspace and every Area that shows it.'],
]);

const keys = new Set(CONFIRMATIONS.map(([type]) => type));
const prefix = 'frondose.confirmation.v1:';

export function shouldConfirm(type, storage) {
  if (!keys.has(type)) return true;
  try { return (storage ?? globalThis.localStorage).getItem(prefix + type) !== 'skip'; } catch { return true; }
}

export function setConfirmation(type, ask, storage) {
  if (!keys.has(type) || typeof ask !== 'boolean') return false;
  try {
    storage ??= globalThis.localStorage;
    if (ask) storage.removeItem(prefix + type);
    else storage.setItem(prefix + type, 'skip');
    return true;
  } catch { return false; }
}
