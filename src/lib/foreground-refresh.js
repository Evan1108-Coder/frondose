// One timer and one read per view. Focus resumes a check instead of tearing
// down a request that's already delivering fresh data.
export function startForegroundRefresh({
  read, delayMs, visible = () => true,
  windowTarget = globalThis.window, documentTarget = globalThis.document,
  setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout,
}) {
  let timer, active, disposed = false, repeat = false;
  const canRead = () => !documentTarget?.hidden && visible();
  const clear = () => { if (timer !== undefined) clearTimer(timer); timer = undefined; };
  const later = () => {
    clear();
    if (!disposed && !documentTarget?.hidden) timer = setTimer(() => void refresh(), delayMs);
  };
  async function refresh({ afterCurrent = false } = {}) {
    if (disposed) return;
    clear();
    if (!canRead()) { later(); return; }
    if (active) { repeat ||= afterCurrent || active.signal.aborted; return; }
    const controller = new AbortController();
    active = controller;
    try { await read(controller.signal); }
    finally {
      active = undefined;
      const due = repeat;
      repeat = false;
      if (due && canRead() && !disposed) void refresh();
      else later();
    }
  }
  const wake = () => { if (canRead()) void refresh(); };
  const changed = () => {
    if (documentTarget?.hidden) { clear(); active?.abort(); }
    else wake();
  };
  windowTarget?.addEventListener('focus', wake);
  windowTarget?.addEventListener('online', wake);
  documentTarget?.addEventListener('visibilitychange', changed);
  void refresh();
  return {
    refresh,
    stop() {
      disposed = true; clear(); active?.abort();
      windowTarget?.removeEventListener('focus', wake);
      windowTarget?.removeEventListener('online', wake);
      documentTarget?.removeEventListener('visibilitychange', changed);
    },
  };
}
