import { useCallback, useEffect, useRef, useState } from 'react';

export const WORKSPACE_CLI_DOCS = 'frondose-app-cli';

export function useWorkspaceCliSetup(enabled) {
  const bridge = enabled ? globalThis.frondoseDesktop?.workspaceCli : null;
  const [status, setStatus] = useState(null);
  const revision = useRef(0);
  const installing = useRef(false);
  const refresh = useCallback(async () => {
    if (!bridge || installing.current) return null;
    const current = ++revision.current;
    try {
      const result = await bridge.status();
      if (current === revision.current) setStatus(result);
      return result;
    } catch {
      if (current === revision.current) setStatus({ state: 'unavailable', reason: 'The desktop could not verify the CLI. You can still install it manually.' });
      return null;
    }
  }, [bridge]);
  useEffect(() => {
    if (bridge && !status) void refresh();
  }, [bridge, status, refresh]);
  const installed = status?.state === 'installed';
  useEffect(() => {
    if (!bridge || installed) return;
    const check = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, 20_000);
    return () => { clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, [bridge, installed, refresh]);
  const install = useCallback(async () => {
    if (!bridge) throw Error('Use the manual installation in this window.');
    if (installing.current) throw Error('Wait for this installation to finish.');
    installing.current = true;
    ++revision.current; // Ignore a status read that started before installation.
    try {
      const result = await bridge.install();
      if (result?.state !== 'installed') throw Error('The desktop could not verify CLI installation.');
      ++revision.current;
      setStatus(result);
      return result;
    } finally { installing.current = false; }
  }, [bridge]);
  return { supported: !!bridge, installed, status, install };
}
