import { useDeferredValue, useEffect, useState } from 'react';
import { ArrowDown, BookOpen, Copy, Terminal } from '../components/icons.jsx';
import { Button, ErrorMessage, useApp } from '../ui.jsx';
import { apiRequest } from '../data/api.js';
import './frondose-cli.css';
import { WORKSPACE_CLI_DOCS } from '../lib/use-workspace-cli-setup.js';

const install = 'npm install --global --offline --ignore-scripts ./frondose-cli.tgz';

function CopyCommand({ command, label, onStatus }) {
  return <Button icon={Copy} onClick={async () => {
    try { await navigator.clipboard.writeText(command); onStatus('Command copied.'); }
    catch { onStatus('Could not access the clipboard. Select and copy the command above.'); }
  }}>{label}</Button>;
}

export function FrondoseCliView() {
  const { workspace, navigate, notify, workspaceCliSetup } = useApp();
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState(null);
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState('');
  const [installBusy, setInstallBusy] = useState(false);
  const [installError, setInstallError] = useState(null);
  const search = useDeferredValue(query).trim().toLowerCase();
  useEffect(() => {
    const stop = new AbortController();
    apiRequest('/api/cli-catalog', { signal: stop.signal }).then(({ result }) => {
      if (!stop.signal.aborted) { setCatalog(result.commands); setError(null); }
    }, cause => { if (!stop.signal.aborted) setError(cause); });
    return () => stop.abort();
  }, [reload]);

  const workspaceId = /^[A-Za-z0-9_-]{1,100}$/.test(workspace?.id || '') ? workspace.id : 'WORKSPACE_ID';
  const port = Number(globalThis.location?.port) || 4174;
  const connection = port === 4174 ? '' : ` --port ${port}`;
  const list = `frondose todo list --workspace ${workspaceId}${connection} --json`;
  const dashboard = `frondose dashboard --workspace ${workspaceId}${connection}`;
  const matching = (catalog || []).filter(item => !search || search.split(/\s+/).every(part =>
    [item.name, item.description, ...item.options.map(flag => flag.name)].join(' ').toLowerCase().includes(part)));

  async function installFromDesktop() {
    if (installBusy) return;
    setInstallBusy(true);
    setInstallError(null);
    try {
      await workspaceCliSetup.install();
      notify('Frondose CLI installed. Try frondose help in your terminal.');
    } catch (cause) { setInstallError(new Error(String(cause.message).replace(/^Error invoking remote method 'workspace-cli': (?:Error: )?/, ''))); }
    finally { setInstallBusy(false); }
  }

  const setupStatus = workspaceCliSetup?.status;
  return <main className="frondose-cli-page">
    <div className="frondose-cli-hero">
      <pre className="frondose-cli-backdrop" aria-hidden="true">{'frondose commands --json\nfrondose workspace list --json\nfrondose route show --id …\nfrondose plan show --workspace …\nfrondose settings list --json'}</pre>
      <div className="frondose-cli-terminal">
        <div className="frondose-cli-terminal-bar"><Terminal size={16} aria-hidden="true"/> Local workspace CLI</div>
        <pre><code><span>$</span> frondose commands --json{'\n'}<span>$</span> frondose workspace list --json{'\n'}<span>$</span> frondose todo list --workspace … --json</code></pre>
      </div>
    </div>
    <header className="frondose-cli-intro">
      <h1>Frondose CLI</h1>
      <p>Give your agents a way to work in Frondose. The terminal and app read the same local workspace, so supported changes show up without a reload.</p>
      <div className="frondose-cli-actions">
        {workspaceCliSetup?.supported ? <Button variant="primary" icon={Terminal} busy={installBusy} disabled={setupStatus?.state !== 'not-installed'} onClick={installFromDesktop}>Install Frondose CLI</Button> : null}
        <a className="button" href="/api/cli-package" download="frondose-cli.tgz"><ArrowDown aria-hidden="true"/> Download CLI package</a>
        <Button icon={BookOpen} onClick={() => navigate('docs', WORKSPACE_CLI_DOCS)}>Read the docs</Button>
      </div>
      {workspaceCliSetup?.supported ? <>
        {!setupStatus ? <p role="status">Checking the local installation…</p>
          : setupStatus.state === 'unavailable' ? <p role="status">{setupStatus.reason ?? 'Use the manual installation below in this window.'}</p>
          : <p>Installs the bundled package with your local npm, offline. It does not change your shell configuration.</p>}
        {installError ? <ErrorMessage error={installError}/> : null}
        <Button variant="ghost" disabled={installBusy} onClick={() => { setInstallError(null); void workspaceCliSetup.refresh(); }}>Check installation again</Button>
      </> : null}
    </header>
    <div className="frondose-cli-guides">
      <section aria-labelledby="cli-install"><h2 id="cli-install">Install in your terminal</h2>
        <p>Requires Node 22.17+ (22.x) or Node 24+, and npm. Download the package, then run this in the folder where it was saved. It installs offline and doesn’t run install scripts.</p>
        <pre><code>{install}</code></pre>
        <CopyCommand command={install} label="Copy install command" onStatus={setFeedback}/>
      </section>
      <section aria-labelledby="cli-agent"><h2 id="cli-agent">Use this workspace</h2>
        <p>Keep Frondose running. Agents can use JSON output; use the interactive dashboard to browse Routes and To Dos yourself.</p>
        <pre><code>{list}{'\n'}{dashboard}</code></pre>
        <div className="frondose-cli-actions">
          <CopyCommand command={list} label="Copy agent example" onStatus={setFeedback}/>
          <CopyCommand command={dashboard} label="Copy dashboard command" onStatus={setFeedback}/>
        </div>
      </section>
    </div>
    <p className="frondose-cli-copy-status" role="status">{feedback}</p>
    <section className="frondose-cli-reference" aria-labelledby="cli-reference">
      <h2 id="cli-reference">Command reference</h2>
      <p>Generated from this build’s CLI. Writes use <code>--dry-run</code> or <code>--apply</code>; the reference doesn’t execute them.</p>
      <label>Search commands<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Try to-do, archive, or --json"/></label>
      {error ? <><ErrorMessage error={error}/><Button onClick={() => { setError(null); setReload(value => value + 1); }}>Retry</Button></> : null}
      {!catalog && !error ? <p role="status">Loading command reference…</p> : null}
      {catalog ? <p role="status">{matching.length} of {catalog.length} commands</p> : null}
      {matching.map(item => <details key={item.name}>
        <summary><code>frondose {item.name}</code><span>{item.writes ? 'Write' : 'Read / display'}</span></summary>
        <p>{item.description}</p>
        <dl>{item.options.map(flag => <div key={flag.name}><dt><code>{flag.name}</code>{flag.required ? ' (required)' : ''}</dt>
          <dd>{flag.description}{flag.values?.length ? ' Choices: ' + flag.values.join(', ') : ''}</dd></div>)}</dl>
      </details>)}
    </section>
  </main>;
}
