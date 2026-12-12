import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ErrorMessage } from '../../ui.jsx';
import { apiRequest } from '../../data/api.js';
import { workbenchRequest } from '../../lib/workbench.js';
import { localGitApiPath, localGithubReadFailure } from '../../lib/local-git.js';
import { repositoryCheckSummary, repositoryConnectionKey, repositorySourceKey } from '../../lib/tab-apps.js';
import { startForegroundRefresh } from '../../lib/foreground-refresh.js';
import { GitBranch, RotateCw } from '../icons.jsx';
import './tab-apps.css';

export function RepositoryDashboard({ workspaceId, binding, expectedRootVersion, onOpenFile, onDirectory, onOpenWeb }) {
  const [snapshot, setSnapshot] = useState(null), [files, setFiles] = useState(null), [error, setError] = useState(null), [fileError, setFileError] = useState(null);
  const [remote, setRemote] = useState(null), [remoteError, setRemoteError] = useState(null), [liveScope, setLiveScope] = useState(null), [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false), owner = useRef(null), localPoll = useRef(null), remoteRequest = useRef(null), lastRemote = useRef(0), current = useRef(null);
  const liveRef = useRef(null);
  const mismatch = Boolean(expectedRootVersion && expectedRootVersion !== binding?.version);
  const readRemote = useCallback(async state => {
    const consent = repositoryConnectionKey(state);
    if (!consent || consent !== liveRef.current || remoteRequest.current) return;
    const controller = new AbortController(); remoteRequest.current = controller;
    lastRemote.current = Date.now();
    const source = repositorySourceKey(state), body = { expected_version: state.version, expected_binding_version: state.bindingVersion, confirmed: true };
    try {
      const [pulls, issues] = await Promise.allSettled([
        apiRequest(localGitApiPath(workspaceId, 'pull-requests'), { method: 'POST', body, signal: controller.signal }),
        apiRequest(localGitApiPath(workspaceId, 'issues'), { method: 'POST', body: { ...body, state: 'open', limit: 30 }, signal: controller.signal }),
      ]);
      if (controller.signal.aborted || consent !== liveRef.current || source !== repositorySourceKey(current.current || {})) return;
      // Recheck connection identity after network reads; never show old repo data
      // after disconnect, relink, or branch movement in another window.
      const { result: fresh } = await apiRequest(localGitApiPath(workspaceId), { signal: controller.signal });
      if (controller.signal.aborted || consent !== liveRef.current) return;
      if (repositoryConnectionKey(fresh) !== consent || repositorySourceKey(fresh) !== source) { setRemote(null); return; }
      setRemote({ source, pulls: pulls.status === 'fulfilled' ? pulls.value.result : null, issues: issues.status === 'fulfilled' ? issues.value.result : null, at: Date.now() });
      setRemoteError(pulls.status === 'rejected' ? pulls.reason : issues.status === 'rejected' ? issues.reason : null); lastRemote.current = Date.now();
    } catch (cause) { if (!controller.signal.aborted) { setRemote(null); setRemoteError(cause); lastRemote.current = Date.now(); } }
    finally { if (remoteRequest.current === controller) remoteRequest.current = null; }
  }, [workspaceId]);
  useEffect(() => {
    liveRef.current = null; setLiveScope(null); lastRemote.current = 0;
    current.current = null; setSnapshot(null); setRemote(null); setRemoteError(null); setFiles(null); setError(null); setLoading(false);
    if (!binding || mismatch) { current.current = null; setSnapshot(null); setFiles(null); setRemote(null); return; }
    const visible = () => Boolean(owner.current?.getClientRects().length);
    const read = async signal => {
        setLoading(true);
        try {
          const { result: state } = await apiRequest(localGitApiPath(workspaceId), { signal, timeoutMs: 25000 });
          if (signal.aborted) return;
          if (state.bindingVersion !== binding.version) throw Error('The workspace directory changed. Reopen this dashboard from the current workspace.');
          if (!current.current || repositorySourceKey(current.current) !== repositorySourceKey(state)) { setRemote(null); setRemoteError(null); remoteRequest.current?.abort(); remoteRequest.current = null; lastRemote.current = 0; }
          current.current = state; setSnapshot({ state, at: Date.now() }); setError(null);
          if (liveRef.current && liveRef.current !== repositoryConnectionKey(state)) { liveRef.current = null; setLiveScope(null); }
          if (liveRef.current && visible() && !document.hidden && Date.now() - lastRemote.current >= 30000) void readRemote(state);
          if (state.isRepository) {
            try {
              const detail = await workbenchRequest({ workspaceId, projectId: binding.projectId }, 'git', { signal });
              const { result: fresh } = await apiRequest(localGitApiPath(workspaceId), { signal });
              if (!signal.aborted && fresh.bindingVersion === binding.version && fresh.version === state.version) { setFiles(detail.repository ? detail.files : null); setFileError(detail.repository ? null : Error('File status could not be read. Summary above remains the last checked state.')); }
              else if (!signal.aborted) { setFiles(null); setFileError(Error('Repository changed during the read. Refreshing on the next check.')); }
            } catch (cause) { if (!signal.aborted) { setFiles(null); setFileError(cause); } }
          } else { setFiles(null); setFileError(null); }
        } catch (cause) { if (!signal.aborted) { setError(cause); setFiles(null); current.current = null; setRemote(null); remoteRequest.current?.abort(); remoteRequest.current = null; } }
        finally { if (!signal.aborted) setLoading(false); }
    };
    const poll = startForegroundRefresh({ read, visible, delayMs: 5000 });
    localPoll.current = poll;
    const changed = event => { if (event.detail?.workspaceId === workspaceId) { current.current = null; setRemote(null); setRemoteError(null); remoteRequest.current?.abort(); remoteRequest.current = null; lastRemote.current = 0; void poll.refresh({ afterCurrent: true }); } };
    const visibility = () => { if (document.hidden) { setLoading(false); remoteRequest.current?.abort(); remoteRequest.current = null; } };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('frondose:repository-connected', changed);
    return () => { poll.stop(); localPoll.current = null; remoteRequest.current?.abort(); remoteRequest.current = null; document.removeEventListener('visibilitychange', visibility); window.removeEventListener('frondose:repository-connected', changed); };
  }, [workspaceId, binding?.version, binding?.projectId, mismatch, readRemote]);
  const state = snapshot?.state;
  const live = Boolean(liveScope && liveScope === repositoryConnectionKey(state));
  const setLive = enabled => {
    const key = enabled ? repositoryConnectionKey(current.current) : null;
    liveRef.current = key; setLiveScope(key);
    if (!key) { remoteRequest.current?.abort(); remoteRequest.current = null; setRemote(null); setRemoteError(null); }
    lastRemote.current = 0;
    if (key) void localPoll.current?.refresh({ afterCurrent: true });
  };
  const validRemote = state && remote?.source === repositorySourceKey(state) ? remote : null;
  const displayed = (files || []).filter(file => file.path.toLowerCase().includes(query.toLowerCase()));
  const connect = () => window.dispatchEvent(new CustomEvent('frondose:show-repository', { detail: { workspaceId } }));
  return <section ref={owner} className="repository-dashboard" aria-label="GitHub Dashboard">
    <header className="repository-dashboard-heading"><div><h1>GitHub Dashboard</h1><p>{state?.github?.slug || 'Your workspace repository'}{state?.branch ? ` · ${state.branch}` : ''}</p></div><div className="tab-app-actions"><Button onClick={connect} disabled={!binding || mismatch}>{state?.connected ? 'Repository settings' : 'Connect to GitHub'}</Button><Button icon={RotateCw} busy={loading} onClick={() => { lastRemote.current = 0; void localPoll.current?.refresh({ afterCurrent: true }); }}>Refresh</Button></div></header>
    <ErrorMessage error={error} />
    {!binding ? <div className="tab-app-setup"><h2>Choose a project directory</h2><p>Link this workspace to your local repository first.</p><Button onClick={onDirectory}>Choose directory</Button></div> : mismatch ? <p role="alert">This dashboard belongs to a previous workspace directory. Open a new dashboard to inspect the current one.</p> : !state ? <p role="status">{error ? 'Repository unavailable. Retry after checking the directory.' : 'Reading repository…'}</p> : !state.isRepository ? <div className="tab-app-setup"><h2>No Git repository detected</h2><p>Frondose will not initialize or publish a repository automatically.</p><Button onClick={connect}>Setup guide</Button></div> : <>
      <p className="tab-app-check-time" role="status">Local checks every 5 seconds while visible · {error ? 'Last successful check' : 'Checked'} {new Date(snapshot.at).toLocaleTimeString()}{loading ? ' · Refreshing…' : ''}</p>
      <div className="repository-stat-grid">{[['Changed files', state.changes?.changed], ['Staged', state.changes?.staged], ['Untracked', state.changes?.untracked], ['Ahead', state.tracking?.ahead ?? '—'], ['Behind', state.tracking?.behind ?? '—']].map(([label, value]) => <div key={label}><strong>{value ?? '—'}</strong><span>{label}</span></div>)}</div>
      <div className="repository-dashboard-columns"><section><h2>File states</h2><input className="repository-file-filter" type="search" aria-label="Filter changed files" placeholder="Filter changed files…" value={query} onChange={event => setQuery(event.target.value)} /><ErrorMessage error={fileError} />{files === null ? <p>Individual file states are unavailable.</p> : !files.length ? <p>Clean working tree.</p> : !displayed.length ? <p>No matching files.</p> : <ul className="repository-file-list">{displayed.slice(0, 500).map(file => <li key={file.path}><code title="Git index / working-tree status">{file.status}</code><button type="button" onClick={() => onOpenFile(file.path)} title={file.path}>{file.path}</button></li>)}</ul>}{displayed.length > 500 ? <p>Showing the first 500 matching files. Narrow the filter to see others.</p> : null}<small>Index / working-tree status. Deleted files remain listed; opening them preserves an unavailable state.</small></section>
      <section><h2>Branches & commits</h2><ul className="repository-branch-list">{(state.branchDetails || []).slice(0, 12).map(branch => <li key={branch.name}><strong><GitBranch />{branch.name}{branch.name === state.branch ? ' · current' : ''}</strong><code>{branch.shortCommit}</code><p>{branch.subject}</p>{branch.committedAt ? <small>{new Date(branch.committedAt).toLocaleString()}</small> : null}</li>)}</ul>{state.branches?.length > 12 ? <Button onClick={connect}>All branches</Button> : null}<small>Local history only. No fetch, staging, commit, push or branch switch happens automatically.</small></section></div>
      <section className="repository-remote-section"><header><h2>GitHub work</h2><label><input type="checkbox" checked={live} disabled={!state.connected} onChange={event => setLive(event.target.checked)} /> Live GitHub reads</label></header><p>{state.connected ? 'Opt in to read this connected repository’s open issues, pull requests and reported checks every 30 seconds while visible.' : 'Connect this repository to enable GitHub reads. Local file and branch monitoring works without it.'}</p>{remoteError ? <p role="alert">{localGithubReadFailure(remoteError).message}</p> : null}{live && state.connected && !validRemote ? <p role="status">{remoteError ? 'GitHub results are unavailable. Local results remain separate.' : 'Reading GitHub…'}</p> : null}{validRemote ? <><p className="tab-app-check-time">GitHub checked {new Date(validRemote.at).toLocaleTimeString()}</p><div className="repository-dashboard-columns"><section><h3>Open pull requests</h3>{!validRemote.pulls ? <p>Pull requests unavailable.</p> : !validRemote.pulls.requests.length ? <p>No open pull requests.</p> : validRemote.pulls.requests.map(pr => <article className="repository-work-card" key={pr.number}><button onClick={() => onOpenWeb(pr.url)}>#{pr.number} {pr.title}</button><p>{pr.head} → {pr.base}{pr.draft ? ' · Draft' : ''}</p><small>{repositoryCheckSummary(pr.checks)}{pr.review ? ` · ${pr.review.replaceAll('_', ' ').toLowerCase()}` : ''}</small></article>)}{validRemote.pulls?.limited ? <p>Showing at most 20 pull requests.</p> : null}</section><section><h3>Open issues</h3>{!validRemote.issues ? <p>Issues unavailable.</p> : !validRemote.issues.issues.length ? <p>No open issues.</p> : validRemote.issues.issues.map(issue => <article className="repository-work-card" key={issue.number}><button onClick={() => onOpenWeb(issue.url)}>#{issue.number} {issue.title}</button><p>{issue.labels.join(' · ') || 'No labels'}</p></article>)}{validRemote.issues?.limited ? <p>Results are limited; open GitHub for the full list.</p> : null}</section></div></> : null}</section>
    </>}
  </section>;
}
