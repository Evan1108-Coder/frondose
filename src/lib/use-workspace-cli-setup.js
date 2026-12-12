import { useCallback, useEffect, useRef, useState } from 'react';

export const WORKSPACE_CLI_DOCS = 'frondose-app-cli';

export function useWorkspaceCliSetup(enabled) {
  const bridge = enabled ? globalThis.frondoseDesktop?.workspaceCli : null;
  const [status, setStatus] = useState(null);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    if (!bridge) return null;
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
  const install = useCallback(async () => {
    if (!bridge) throw Error('Use the manual installation in this window.');
    ++revision.current; // Ignore a status read that started before installation.
    const result = await bridge.install();
    if (result?.state !== 'installed') throw Error('The desktop could not verify CLI installation.');
    ++revision.current;
    setStatus(result);
    return result;
  }, [bridge]);
  return { supported: !!bridge, installed: status?.state === 'installed', status, refresh, install };
}
