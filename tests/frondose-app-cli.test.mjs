import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dirname } from 'node:path';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { commandCatalog, completionCandidates, runFrondoseCli } from '../scripts/frondose.mjs';
import { createFrondoseStore } from '../src/data/frondoseStore.js';
import { createLocalApi } from '../server/local-api.mjs';

const script = fileURLToPath(new URL('../scripts/frondose.mjs', import.meta.url));
const exec = promisify(execFile);

test('CLI completion is offline, follows the catalog, and never suggests a contradictory write flag', async () => {
  const fetcher = () => assert.fail('completion contacted the host');
  assert.deepEqual(completionCandidates(['wo']), ['workspace']);
  assert.deepEqual(completionCandidates(['workspace', '']), ['list', 'show', 'create', 'update']);
  assert.deepEqual(completionCandidates(['todo', 'move', '--status', 'f']), ['finished']);
  assert.deepEqual(completionCandidates(['todo', 'move', '--status', '=', 'i']), ['in-progress']);
  assert.deepEqual(completionCandidates(['todo', 'move', '--status=f']), ['--status=finished']);
  assert.deepEqual(completionCandidates(['todo', 'create', '--title', '']), []);
  assert.deepEqual(completionCandidates(['route', 'create', '--dry-run', '--a']), ['--area']);
  assert.deepEqual(completionCandidates(['route', 'create', '--area', 'some-area', '--a']), ['--apply']);
  assert.deepEqual(completionCandidates(['route', 'create', '--unknown', '--']), []);
  assert.deepEqual(await runFrondoseCli(['__complete', 'completion', 'z'], { fetcher }), { completion: 'zsh' });
  assert.match((await runFrondoseCli(['completion', 'bash'], { fetcher })).completion, /complete -F _frondose_bash_complete frondose/);
  await assert.rejects(runFrondoseCli(['completion', 'sh;anything'], { fetcher }), /completion bash or frondose completion zsh/);
});

for (const shell of ['bash', 'zsh']) test(`generated ${shell} adapter passes quoted words and returns suggestions`, async t => {
  const executable = '/bin/' + shell;
  try { await access(executable); } catch { return t.skip('Shell not installed on this test host'); }
  const directory = await mkdtemp(join(tmpdir(), 'frondose-cli-completion-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const scriptFile = join(directory, 'completion.' + shell);
  await writeFile(scriptFile, (await runFrondoseCli(['completion', shell])).completion + '\n', { mode: 0o600 });
  const setup = 'frondose() { "$FRONDOSE_TEST_NODE" "$FRONDOSE_TEST_SCRIPT" "$@"; }; ';
  const adapter = shell === 'bash'
    ? 'source "$FRONDOSE_TEST_COMPLETION"; COMP_WORDS=(frondose todo create --title "with spaces" --priority u); COMP_CWORD=6; _frondose_bash_complete; printf "%s\\n" "${COMPREPLY[@]}"; COMP_WORDS=(frondose workspace); COMP_CWORD=2; _frondose_bash_complete; printf "%s\\n" "${COMPREPLY[@]}"'
    : 'compdef() { :; }; compadd() { shift 2; printf "%s\\n" "$@"; }; source "$FRONDOSE_TEST_COMPLETION"; words=(frondose todo create --title "with spaces" --priority u); CURRENT=7; _frondose_zsh_complete; words=(frondose workspace); CURRENT=3; _frondose_zsh_complete';
  const result = await exec(executable, shell === 'bash' ? ['--noprofile', '--norc', '-c', setup + adapter] : ['-f', '-c', setup + adapter],
    { env: { PATH: process.env.PATH || '', FRONDOSE_TEST_NODE: process.execPath, FRONDOSE_TEST_SCRIPT: script, FRONDOSE_TEST_COMPLETION: scriptFile }, timeout: 5000 });
  assert.equal(result.stderr, '');
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), ['urgent-important', 'urgent', 'list', 'show', 'create', 'update']);
});

test('help and preview do not read or write the host, and a write requires an explicit choice', async () => {
  const fetcher = () => assert.fail('preview contacted the host');
  const help = await runFrondoseCli(['commands', '--json'], { fetcher });
  for (const name of ['workspace show', 'area show', 'chat messages', 'todo archive', 'todo restore', 'settings set', 'dashboard']) {
    assert.ok(help.commands.some(command => command.name === name), `Missing catalog entry: ${name}`);
  }
  assert.ok((await runFrondoseCli(['route', 'list', '--help'], { fetcher })).commands[0].options.some(option => option.name === '--limit'));
  assert.equal(help.commands.find(item => item.name === 'route create').writes, true);
  const draft = await runFrondoseCli(['route', 'create', '--workspace', 'fixture', '--title', 'A route', '--dry-run'], { fetcher });
  assert.deepEqual(draft, { dry_run: true, command: 'route create', port: 4174, workspace_id: 'fixture', title: 'A route', validated_by_host: false });
  await assert.rejects(runFrondoseCli(['route', 'create', '--workspace', 'fixture', '--title', 'A route'], { fetcher }), /--dry-run.*--apply/);
  await assert.rejects(runFrondoseCli(['route', 'list', '--workspace', '../another'], { fetcher }), /Invalid --workspace/);
  await assert.rejects(runFrondoseCli(['route', 'list', '--workspace', 'fixture', '--workspace', 'another'], { fetcher }), /once/);
  await assert.rejects(runFrondoseCli(['workspace', 'list', '--port', '80000'], { fetcher }), /65535/);
  await assert.rejects(runFrondoseCli(['todo', 'delete', '--workspace', 'fixture'], { fetcher }), /Unknown command/);
});

test('CLI pins network requests to loopback, never follows redirects and checks host compatibility before reading data', async () => {
  const args = ['workspace', 'list', '--port', '8675'];
  const seen = [];
  await assert.rejects(runFrondoseCli(args, { fetcher: async (url, options) => {
    seen.push(url.href);
    assert.equal(options.redirect, 'error');
    return Response.json({ product: { edition: 'local' }, localOnly: true });
  } }), { code: 'incompatible_host' });
  assert.deepEqual(seen, ['http://127.0.0.1:8675/api/health']);
});

function readCliTar(bytes) {
  const tar = gunzipSync(bytes), entries = new Map();
  for (let offset = 0; offset < tar.length; ) {
    const header = tar.subarray(offset, offset + 512);
    const path = header.subarray(0, 100).toString().split('\0')[0];
    if (!path) break;
    const number = (start, end) => parseInt(header.subarray(start, end).toString(), 8);
    const expectedChecksum = number(148, 156);
    const copy = Buffer.from(header);
    copy.fill(0x20, 148, 156);
    assert.equal(copy.reduce((sum, byte) => sum + byte, 0), expectedChecksum);
    assert.equal(header[156], 0x30);
    const length = number(124, 136);
    entries.set(path, { mode: number(100, 108), data: tar.subarray(offset + 512, offset + 512 + length) });
    offset += 512 + Math.ceil(length / 512) * 512;
  }
  return entries;
}

test('real CLI commands and the live workspace store share the guarded local host', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'frondose-app-cli-test-'));
  const api = createLocalApi({ productMode: 'local', dataDir: dir, integrationOptions: { env: {} }, localDiscovery: async () => [] });
  const server = createServer((req, res) => api.middleware(req, res));
  t.after(async () => {
    if (server.listening) await new Promise(yes => server.close(yes));
    api.close();
    await rm(dir, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  let entry = script;
  const exercised = new Set();
  const command = async (...args) => {
    const result = await exec(process.execPath, [entry, ...args, '--port', String(port), '--json']);
    assert.equal(result.stderr, '');
    if (!args.includes('--dry-run')) exercised.add(args[0] === 'dashboard' ? 'dashboard' : args.slice(0,2).join(' '));
    return JSON.parse(result.stdout);
  };
  async function get(route) {
    const response = await fetch(base + '/api/' + route);
    assert.equal(response.status, 200);
    return response.json();
  }
  const created = await fetch(base + '/api/workspaces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'CLI fixture workspace' }) });
  assert.equal(created.status, 201);
  const workspaces = await command('workspace', 'list');
  const workspace = workspaces.items[0].id;
  const scope = ['--workspace', workspace];
  const initial = await get('cli-sync');
  assert.equal(initial.revision, 0);
  const download = await fetch(base + '/api/cli-download');
  assert.equal(download.headers.get('content-disposition'), 'attachment; filename="frondose.mjs"');
  assert.equal(await download.text(), await readFile(script, 'utf8'));
  const archive = await fetch(base + '/api/cli-package');
  assert.equal(archive.status, 200);
  assert.equal(archive.headers.get('content-type'), 'application/gzip');
  assert.equal(archive.headers.get('content-disposition'), 'attachment; filename="frondose-cli.tgz"');
  const archiveBytes=Buffer.from(await archive.arrayBuffer());
  const packaged = readCliTar(archiveBytes);
  assert.deepEqual([...packaged.keys()], ['package/package.json', 'package/frondose.mjs', 'package/frondose-tui.mjs']);
  const metadata = JSON.parse(packaged.get('package/package.json').data);
  assert.equal(metadata.private, true);
  assert.equal(metadata.version, JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version);
  assert.deepEqual(metadata.bin, { frondose: 'frondose.mjs' });
  assert.equal(metadata.dependencies, undefined);
  assert.equal(metadata.scripts, undefined);
  assert.equal(packaged.get('package/frondose.mjs').mode, 0o755);
  assert.deepEqual(packaged.get('package/frondose.mjs').data, await readFile(script));
  assert.deepEqual(packaged.get('package/frondose-tui.mjs').data, await readFile(new URL('../scripts/frondose-tui.mjs', import.meta.url)));
  assert.equal((await fetch(base + '/api/cli-package', { headers: { Origin: 'https://unrelated.example' } })).status, 403);
  const tarPath=join(dir,'frondose-cli.tgz'), prefix=join(dir,'npm-prefix');
  await writeFile(tarPath,archiveBytes);
  const npmPath=process.env.npm_execpath || (process.platform==='win32' ? join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js') : null);
  const npmArgs=['install','--prefix',prefix,'--global','--offline','--ignore-scripts','--no-audit','--no-fund',tarPath];
  await exec(npmPath ? process.execPath : 'npm', npmPath ? [npmPath,...npmArgs] : npmArgs, {
    env:{...process.env,NPM_CONFIG_CACHE:join(dir,'npm-cache'),NPM_CONFIG_USERCONFIG:join(dir,'test-npmrc')},timeout:30_000,
  });
  entry=join(prefix,...(process.platform==='win32'?[]:['lib']),'node_modules','frondose-workspace-cli','frondose.mjs');
  assert.match((await exec(process.execPath,[entry,'help'])).stdout,/Frondose · local workspace CLI/);
  exercised.clear();
  assert.ok((await command('workspace','list')).items.some(item=>item.id===workspace));
  assert.deepEqual((await get('cli-catalog')).commands,commandCatalog());
  assert.equal((await fetch(base+'/api/cli-catalog',{headers:{Origin:'https://unrelated.example'}})).status,403);
  const draft = await command('route', 'create', ...scope, '--title', 'Do not save', '--dry-run');
  assert.equal(draft.validated_by_host, false);
  assert.equal((await get('cli-sync')).revision, 0);
  assert.ok(!(await command('route', 'list', ...scope)).items.some(item => item.title === 'Do not save'));

  const store = createFrondoseStore({
    bootstrap: async () => ({ result: await get('bootstrap') }),
    events: async () => ({ result: {}, bootstrap: (await get('events')).bootstrap }),
    cliSync: async () => ({ result: await get('cli-sync') }),
  });
  await store.actions.refresh();
  let routeId;
  let dispose;
  const observed = new Promise(yes => {
    dispose = store.subscribe(() => { if (routeId && store.getSnapshot().data.tasks.some(item => item.id === routeId)) yes(); });
  });
  t.after(() => dispose());

  const project = await command('project', 'create', ...scope, '--name', 'Fixture project', '--apply');
  const route = await command('route', 'create', ...scope, '--title', 'Fixture Route', '--project', project.item.id, '--description', 'Private workspace brief', '--apply');
  routeId = route.item.id;
  assert.equal(route.item.project_id, project.item.id);
  assert.equal((await command('route', 'show', ...scope, '--id', routeId)).item.description, 'Private workspace brief');
  const document = await fetch(base + '/api/documents', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspace_id: workspace, project_id: project.item.id, title: 'Fixture brief', content: 'Saved document text.' }) });
  assert.equal(document.status, 201);
  const { document: brief } = await document.json();
  assert.equal((await command('document', 'show', ...scope, '--id', brief.id)).item.content, 'Saved document text.');
  const other = await fetch(base + '/api/workspaces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Other workspace' }) });
  const { workspace: foreign } = await other.json();
  await assert.rejects(command('document', 'show', '--workspace', foreign.id, '--id', brief.id), error => {
    const parsed = JSON.parse(error.stderr);
    assert.equal(parsed.error.code, 'invalid_scope');
    assert.doesNotMatch(error.stderr, /Saved document text/);
    return true;
  });
  const todoArgs = ['todo', 'create', ...scope, '--title', 'Fixture To Do', '--request-id', 'fixture-todo-1', '--apply'];
  const first = await command(...todoArgs);
  const repeat = await command(...todoArgs);
  assert.equal(repeat.item.id, first.item.id);
  const moveArgs = ['todo', 'move', ...scope, '--id', first.item.id, '--version', '1', '--status', 'finished', '--apply'];
  const moved = await command(...moveArgs);
  assert.equal(moved.item.status, 'finished');
  assert.equal(moved.item.version, 2);
  await assert.rejects(command(...moveArgs), error => {
    const parsed = JSON.parse(error.stderr);
    assert.equal(parsed.error.code, 'todo_conflict');
    return true;
  });
  assert.equal((await command('todo', 'list', ...scope)).items.find(item => item.id === first.item.id).version, 2);
  assert.equal((await get('cli-sync')).revision, 5);
  assert.equal((await fetch(base + '/api/cli-sync', { headers: { Origin: 'https://unrelated.example' } })).status, 403);
  let timeout;
  try {
    await Promise.race([observed, new Promise((_, no) => { timeout = setTimeout(() => no(Error('The workspace did not observe the CLI write within 5 seconds.')), 5000); })]);
  } finally { clearTimeout(timeout); }

  const area = await command('area', 'create', ...scope, '--name', 'Fixture Area', '--apply');
  const createdDoc = await command('document', 'create', ...scope, '--area', area.item.id, '--title', 'Fixture CLI document', '--content', 'Initial draft.', '--apply');
  const record = (await command('document', 'show', ...scope, '--id', createdDoc.item.id)).item;
  assert.equal(record.content, 'Initial draft.');
  const docArgs = ['document', 'update', ...scope, '--id', record.id, '--expect-updated-at', record.updated_at, '--content', 'Revised draft.'];
  assert.equal((await command(...docArgs, '--dry-run')).validated_by_host, false);
  assert.equal((await command(...docArgs, '--apply')).item.content, 'Revised draft.');
  await assert.rejects(command(...docArgs, '--apply'), error => JSON.parse(error.stderr).error.code === 'stale_document');

  const routeBefore = (await command('route', 'show', ...scope, '--id', routeId)).item;
  const routeArgs = ['route', 'update', ...scope, '--id', routeId, '--expect-updated-at', routeBefore.updated_at, '--status', 'in_progress', '--priority', 'high', '--apply'];
  const editedRoute = (await command(...routeArgs)).item;
  assert.equal(editedRoute.status, 'in_progress');
  assert.equal(editedRoute.priority, 'high');
  assert.equal(editedRoute.description, routeBefore.description);
  await assert.rejects(command(...routeArgs), error => JSON.parse(error.stderr).error.code === 'stale_record');
  const projectBefore = (await command('project', 'show', ...scope, '--id', project.item.id)).item;
  const projectArgs = ['project', 'update', ...scope, '--id', project.item.id, '--expect-updated-at', projectBefore.updated_at, '--name', 'Renamed fixture', '--apply'];
  assert.equal((await command(...projectArgs)).item.name, 'Renamed fixture');
  await assert.rejects(command(...projectArgs), error => JSON.parse(error.stderr).error.code === 'stale_record');
  assert.equal((await get('cli-sync')).revision, 10);

  assert.equal((await command('workspace', 'show', ...scope)).item.name, 'CLI fixture workspace');
  assert.equal((await command('area', 'show', ...scope, '--id', area.item.id)).item.name, 'Fixture Area');
  const routePage = await command('route', 'list', ...scope, '--search', 'fixture', '--status', 'in_progress', '--priority', 'high', '--sort', 'title', '--order', 'desc', '--limit', '1');
  assert.equal(routePage.total, 1);
  assert.equal(routePage.next_offset, null);
  assert.equal(routePage.items[0].id, routeId);
  assert.deepEqual((await command('route', 'list', ...scope, '--search', 'fixture', '--offset', '1', '--limit', '1')).items, []);

  const reprioritized = await command('todo', 'move', ...scope, '--id', first.item.id, '--version', '2', '--priority', 'urgent', '--apply');
  assert.equal(reprioritized.item.status, 'finished');
  assert.equal(reprioritized.item.priority, 'urgent');
  const archived = await command('todo', 'archive', ...scope, '--id', first.item.id, '--version', '3', '--apply');
  assert.ok(archived.item.archived_at);
  assert.equal((await command('todo', 'list', ...scope, '--status', 'finished', '--priority', 'urgent', '--archived')).items[0].id, first.item.id);
  const restored = await command('todo', 'restore', ...scope, '--id', first.item.id, '--version', '4', '--apply');
  assert.equal(restored.item.archived_at, null);
  assert.equal(restored.item.version, 5);

  const beforeChats = await get('runs');
  const chat = (await command('chat', 'create', ...scope, '--title', 'Fixture chat', '--apply')).item;
  assert.equal((await command('chat', 'list', ...scope, '--search', 'fixture chat')).items[0].id, chat.id);
  assert.equal((await command('chat', 'show', ...scope, '--id', chat.id)).item.kind, 'general');
  const posted = await fetch(base + `/api/chats/${chat.id}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'Fixture local note', kind: 'note' }) });
  assert.equal(posted.status, 201);
  const transcript = await command('chat', 'messages', ...scope, '--id', chat.id, '--limit', '1');
  assert.equal(transcript.items[0].content, 'Fixture local note');
  assert.equal(transcript.items[0].metadata, undefined);
  await assert.rejects(command('chat', 'messages', '--workspace', foreign.id, '--id', chat.id), error => {
    assert.equal(JSON.parse(error.stderr).error.code, 'invalid_scope');
    assert.doesNotMatch(error.stderr, /Fixture local note/);
    return true;
  });
  assert.deepEqual(await get('runs'), beforeChats);
  assert.equal((await get('cli-sync')).revision, 14);

  const theme = await command('settings', 'get', '--key', 'appearance.theme');
  const updateTheme = ['settings', 'set', '--key', 'appearance.theme', '--expect-revision', theme.revision, '--value', 'light'];
  assert.equal((await command(...updateTheme, '--dry-run')).validated_by_host, false);
  assert.equal((await command(...updateTheme, '--apply')).setting.value, 'light');
  await assert.rejects(command(...updateTheme, '--apply'), error => JSON.parse(error.stderr).error.code === 'stale_settings');
  assert.equal((await get('cli-sync')).revision, 15);

  const richTodo = await fetch(base + '/api/local-todos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    workspace_id: workspace, request_id: 'desktop-rich-task', title: 'Keep my data', description: 'Existing description', prompt: 'Retain this prompt',
    status: 'in-progress', priority: 'important', deadline: '2027-01-12', team_id: area.item.id,
    checklist: [{ id: 'launch-check', text: 'Check the test package', done: true }],
    resources: [{ kind: 'note', label: 'Context', text: 'Do not remove the note' }],
  }) });
  assert.equal(richTodo.status, 200);
  const { result: rich } = await richTodo.json();
  const edit = ['todo', 'update', ...scope, '--id', rich.id, '--version', '1', '--title', 'Renamed', '--start-date', '2027-01-10', '--clear-description', '--request-id', 'cli-rich-edit'];
  const edited = await command(...edit, '--apply');
  assert.equal(edited.item.version, 2);
  assert.equal(edited.item.description, '');
  assert.equal(edited.item.start_date, '2027-01-10');
  assert.equal((await command(...edit, '--apply')).item.version, 2);
  await assert.rejects(command('todo', 'update', ...scope, '--id', rich.id, '--version', '1', '--title', 'Stale', '--apply'), error => JSON.parse(error.stderr).error.code === 'todo_conflict');
  await assert.rejects(command('todo', 'update', ...scope, '--id', rich.id, '--version', '2', '--deadline', '2027-01-09', '--apply'), /Start date must not be after/);
  const view = (await get(`local-todos?workspace_id=${workspace}`)).result.items.find(item => item.id === rich.id);
  assert.deepEqual(view.resources, rich.resources);
  assert.deepEqual(view.checklist, rich.checklist);
  assert.equal(view.prompt, rich.prompt);
  assert.equal(view.priority, rich.priority);
  assert.equal(view.team_id, rich.team_id);
  assert.equal(view.deadline, rich.deadline);

  const dashboard = await command('dashboard', ...scope);
  assert.equal(dashboard.workspace, 'CLI fixture workspace');
  assert.ok(dashboard.routes.some(item => item.id === routeId));
  assert.ok(dashboard.todos.some(item => item.id === first.item.id));
  let loaded;
  const interactive = await runFrondoseCli(['dashboard', ...scope, '--port', String(port)], { launchDashboard: async ({ load }) => { loaded = await load(); } });
  assert.equal(interactive, null);
  assert.deepEqual(loaded, dashboard);

  const newWorkspace = await command('workspace', 'create', '--name', 'CLI-created fixture', '--apply');
  assert.equal(newWorkspace.item.name, 'CLI-created fixture');
  const areaBefore = (await command('area', 'show', ...scope, '--id', area.item.id)).item;
  const editedArea = await command('area', 'update', ...scope, '--id', area.item.id, '--expect-updated-at', areaBefore.updated_at, '--name', 'Renamed area', '--apply');
  assert.equal(editedArea.item.name, 'Renamed area');
  const staleArea = await fetch(`${base}/api/teams/${area.item.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace, expected_updated_at: areaBefore.updated_at, name: 'Stale app draft' }) });
  assert.equal(staleArea.status, 409);
  const staleProject = await fetch(`${base}/api/projects/${project.item.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace, expected_updated_at: projectBefore.updated_at, name: 'Stale app draft' }) });
  assert.equal(staleProject.status, 409);

  const plan = await command('plan', 'show', ...scope);
  assert.equal(plan.plan.revision, 0);
  const beforePlanSync = (await get('cli-sync')).revision;
  assert.equal((await command('plan', 'routes', ...scope, '--revision', '0', '--include', 'true', '--dry-run')).validated_by_host, false);
  assert.equal((await command('plan', 'routes', ...scope, '--revision', '0', '--include', 'true', '--apply')).plan.includeRoutes, true);
  const movedPlan = await command('plan', 'move', ...scope, '--revision', '1', '--item', `route:${routeId}`, '--lane', 'first', '--apply');
  assert.deepEqual(movedPlan.plan.columns.first, [{ key: `route:${routeId}` }]);
  assert.equal((await get('cli-sync')).revision, beforePlanSync + 2);
  assert.equal((await get(`work-plan?workspace_id=${workspace}`)).result.revision, 2);
  const desktopPlan = await fetch(`${base}/api/work-plan?workspace_id=${workspace}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: 2, includeRoutes: false }) });
  assert.equal(desktopPlan.status, 200);
  assert.equal((await command('plan', 'show', ...scope)).plan.includeRoutes, false);
  await assert.rejects(command('plan', 'move', ...scope, '--revision', '2', '--item', `route:${routeId}`, '--lane', 'first', '--apply'), /changed elsewhere/);
  assert.deepEqual((await command('automation', 'list', ...scope)).items, []);
  const logs = await command('logs', 'list', '--date', new Date().toISOString().slice(0,10));
  assert.ok(logs.items.some(item => item.label));
  assert.doesNotMatch(JSON.stringify(logs), /Private workspace brief|Fixture To Do|Fixture local note/);
  assert.ok((await command('settings','list')).settings.some(item=>item.key==='appearance.theme'));
  assert.ok((await command('area','list',...scope)).items.some(item=>item.id===area.item.id));
  assert.ok((await command('project','list',...scope)).items.some(item=>item.id===project.item.id));
  assert.ok((await command('document','list',...scope)).items.some(item=>item.id===brief.id));
  assert.equal((await command('todo','show',...scope,'--id',rich.id)).item.version,2);
  const checklistCommand=(verb,version,...args)=>command('todo','checklist-'+verb,...scope,'--id',rich.id,'--version',String(version),'--item-id','new-qa-step',...args,'--apply');
  const added=await checklistCommand('add',2,'--text','Check CLI output');
  assert.equal(added.item.checklist.at(-1).done,false);
  const checked=await checklistCommand('set',3,'--done','true');
  assert.equal(checked.item.checklist.at(-1).done,true);
  assert.deepEqual((await checklistCommand('remove',4)).item.checklist,rich.checklist);
  const wsBefore=(await command('workspace','show','--workspace',newWorkspace.item.id)).item;
  const wsUpdated=await command('workspace','update','--id',wsBefore.id,'--expect-updated-at',wsBefore.updated_at,'--description','Edited through CLI','--apply');
  assert.equal(wsUpdated.item.description,'Edited through CLI');
  const milestone=(await command('milestone','create',...scope,'--project',project.item.id,'--title','Final review','--target-date','2027-01-18','--apply')).item;
  const mile=(await command('milestone','show',...scope,'--id',milestone.id)).item;
  assert.equal(mile.target_date,'2027-01-18');
  assert.equal((await command('milestone','update',...scope,'--id',mile.id,'--expect-updated-at',mile.updated_at,'--status','completed','--apply')).item.status,'completed');
  assert.equal((await command('milestone','list',...scope,'--project',project.item.id,'--status','completed')).items[0].id,mile.id);
  const beforePlanning=(await get('cli-sync')).revision;
  const memory=(await command('memory','create',...scope,'--project',project.item.id,'--title','Fixture decision','--content','Keep tests local.','--apply')).item;
  assert.equal(memory.content,'Keep tests local.');
  assert.equal((await command('memory','list',...scope,'--project',project.item.id,'--search','fixture')).items[0].id,memory.id);
  const note=(await command('memory','show',...scope,'--id',memory.id)).item;
  await assert.rejects(command('memory','show','--workspace',newWorkspace.item.id,'--id',note.id));
  const noteFromApp=await fetch(`${base}/api/memory-notes/${note.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspace_id:workspace,expected_updated_at:note.updated_at,content:'Changed in Frondose.'})});
  assert.equal(noteFromApp.status,200);
  await assert.rejects(command('memory','update',...scope,'--id',note.id,'--expect-updated-at',note.updated_at,'--clear-content','--apply'),/changed elsewhere/);
  const updatedNote=(await command('memory','show',...scope,'--id',note.id)).item;
  assert.equal(updatedNote.content,'Changed in Frondose.');
  assert.equal((await command('memory','update',...scope,'--id',note.id,'--expect-updated-at',updatedNote.updated_at,'--clear-content','--apply')).item.content,'');
  assert.equal((await get('cli-sync')).revision,beforePlanning+2);

  const planned=(await command('project','create',...scope,'--name','Launch checkpoint','--status','active','--goal','Pass the installer tests','--lead','Release reviewer','--start-date','2026-12-06','--target-date','2026-12-12','--apply')).item;
  const plannedBefore=(await command('project','show',...scope,'--id',planned.id)).item;
  assert.equal(plannedBefore.start_date,'2026-12-06');
  assert.equal(plannedBefore.goal,'Pass the installer tests');
  assert.equal(plannedBefore.lead,'Release reviewer');
  const cleared=(await command('project','update',...scope,'--id',planned.id,'--expect-updated-at',plannedBefore.updated_at,'--clear-start-date','--clear-target-date','--clear-goal','--clear-lead','--apply')).item;
  assert.deepEqual([cleared.start_date,cleared.target_date,cleared.goal,cleared.lead],[null,null,'','']);
  const datedRoute=(await command('route','create',...scope,'--title','Dated route','--status','ready','--priority','high','--due-date','2026-12-12','--apply')).item;
  const dateBefore=(await command('route','show',...scope,'--id',datedRoute.id)).item;
  assert.equal(dateBefore.due_at,new Date('2026-12-12T12:00:00').toISOString());
  assert.equal((await command('route','update',...scope,'--id',datedRoute.id,'--expect-updated-at',dateBefore.updated_at,'--clear-due-date','--apply')).item.due_at,null);
  const datedTodo=(await command('todo','create',...scope,'--title','Dated to-do','--start-date','2026-12-06','--deadline','2026-12-12','--status','finished','--apply')).item;
  assert.deepEqual([datedTodo.start_date,datedTodo.deadline,datedTodo.status],['2026-12-06','2026-12-12','finished']);
  let todoCheckpoint=datedTodo;
  for (const status of ['in-progress','finished']) for (const priority of ['urgent-important','urgent','important','neither']) {
    const updated=(await command('todo','move',...scope,'--id',todoCheckpoint.id,'--version',String(todoCheckpoint.version),'--status',status,'--priority',priority,'--apply')).item;
    assert.deepEqual([updated.status,updated.priority,updated.version],[status,priority,todoCheckpoint.version+1]);
    assert.equal((await command('todo','list',...scope,'--status',status,'--priority',priority,'--search','Dated to-do')).items[0].id,updated.id);
    todoCheckpoint=updated;
  }

  for(const [name,id] of [['route',routeId],['document',brief.id],['milestone',mile.id],['memory',note.id],['project',project.item.id],['area',area.item.id]]){
    const getRow=async (archived=false)=>(await command(name,'show',...scope,'--id',id,...(archived?['--archived']:[]))).item;
    const row=await getRow();
    await command(name,'archive',...scope,'--id',id,'--expect-updated-at',row.updated_at,'--apply');
    const archived=await getRow(true);
    assert.ok(archived.archived_at);
    await assert.rejects(command(name,'restore',...scope,'--id',id,'--expect-updated-at',row.updated_at,'--apply'));
    assert.equal((await command(name,'restore',...scope,'--id',id,'--expect-updated-at',archived.updated_at,'--apply')).item.archived_at,null);
    assert.equal((await getRow()).id,id);
  }
  const automation='fixture-automation-cli';
  const db=new DatabaseSync(api.dbPath);
  try {
    const stamp=new Date().toISOString(),due=new Date(Date.now()+86_400_000).toISOString();
    db.prepare(`INSERT INTO local_cli_automations (id,workspace_id,project_id,route_id,provider_id,title,binding_version,snapshot_hash,route_version,timezone,recurrence,next_due,state,request_id,request_hash,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(automation,workspace,project.item.id,routeId,'codex','QA schedule','fixture','fixture',1,'UTC','daily',due,'active','fixture','fixture',stamp,stamp);
    db.prepare('INSERT INTO local_cli_automation_runs (id,automation_id,workspace_id,due_key,status,reason,created_at) VALUES (?,?,?,?,?,?,?)').run('fixture-run',automation,workspace,'fixture','completed','Do not expose internal reason',stamp);
  } finally {db.close();}
  assert.equal((await command('automation','show',...scope,'--id',automation)).item.version,1);
  const receipt=await command('automation','runs',...scope,'--automation',automation,'--limit','1');
  assert.equal(receipt.items[0].status,'completed');
  assert.equal(receipt.items[0].reason,undefined);
  assert.equal((await command('automation','pause',...scope,'--id',automation,'--version','1','--apply')).item.state,'paused');
  assert.equal((await command('automation','show',...scope,'--id',automation)).item.version,2);
  const listedSettings=await command('settings','list');
  let revision=listedSettings.revision;
  for (const setting of listedSettings.settings) {
    const kind=setting.type==='boolean'?'--boolean':'--value';
    for (const value of setting.choices ?? [false,true]) {
      const result=await command('settings','set','--key',setting.key,kind,String(value),'--expect-revision',revision,'--apply');
      assert.equal(result.setting.value,value);
      revision=result.revision;
    }
  }
  assert.equal((await command('settings','list')).revision,revision);
  const runtime=await command('runtime','show');
  assert.equal(runtime.host.architecture,process.arch);
  const providers=await command('provider','list','--state','not_found');
  assert.ok(providers.items.some(item=>item.id==='codex'));
  assert.deepEqual((await command('provider','show','--id','codex')).provider,providers.items.find(item=>item.id==='codex'));
  assert.deepEqual((await command('provider','list','--state','installed')).items,[]);
  const root=await mkdtemp(join(tmpdir(),'frondose-cli-directory-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const bindingBefore=(await command('directory','show',...scope)).directory;
  assert.equal(bindingBefore.bound,false);
  const bound=await fetch(base+'/api/directory-workspace',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspace_id:workspace,project_id:project.item.id,path:root,confirmed:true})});
  assert.equal(bound.status,200);
  const directory=(await command('directory','show',...scope)).directory;
  assert.equal(directory.ready,true);
  const fileArgs=['--path','Release brief.md','--expect-binding',directory.binding.version];
  const beforeFiles=(await get('cli-sync')).revision;
  assert.equal((await command('file','create',...scope,...fileArgs,'--content','No disk change','--dry-run')).validated_by_host,false);
  assert.equal((await command('file','list',...scope,'--limit','1')).total,0);
  const createdFile=(await command('file','create',...scope,...fileArgs,'--content','A tested launch brief','--apply')).item;
  assert.equal(await readFile(join(root,'Release brief.md'),'utf8'),'A tested launch brief');
  assert.equal((await command('file','list',...scope)).items[0].path,createdFile.path);
  assert.equal((await command('file','search',...scope,'--query','release','--mode','names')).items[0].path,createdFile.path);
  assert.equal((await command('file','search',...scope,'--query','tested launch','--mode','contents')).items[0].line,1);
  assert.equal((await command('file','show',...scope,...fileArgs)).item.version,createdFile.version);
  await assert.rejects(command('file','create',...scope,...fileArgs,'--content','Do not replace','--apply'),/Refresh the file/);
  const patchFile=(await command('file','update',...scope,...fileArgs,'--expect-file-version',createdFile.version,'--content','CLI edit with revision','--apply')).item;
  await assert.rejects(command('file','update',...scope,...fileArgs,'--expect-file-version',createdFile.version,'--clear-content','--apply'),/changed on disk/);
  await assert.rejects(command('file','show',...scope,'--path','../private.txt','--expect-binding',directory.binding.version),/relative workspace path/);
  await assert.rejects(command('file','show',...scope,'--path','.env','--expect-binding',directory.binding.version),/private files/);
  await assert.rejects(command('file','show',...scope,'--path',createdFile.path,'--expect-binding','old-binding'),/directory selection changed/);
  assert.deepEqual([ (await get('cli-sync')).revision-beforeFiles,(await get('cli-sync')).filesRevision ],[2,2]);
  const guiFile=await fetch(base+'/api/directory-workspace/file',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspace_id:workspace,path:createdFile.path,expected_binding_version:directory.binding.version,expected_version:patchFile.version,content:'Desktop edit',confirmed:true})});
  assert.equal(guiFile.status,200);
  assert.equal((await command('file','show',...scope,...fileArgs)).item.content,'Desktop edit');
  assert.deepEqual([...exercised].sort(), commandCatalog().map(item=>item.name).sort(), 'Every catalog command must have a successful installed-package fixture');
});
