import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { completionCandidates, runFrondoseCli } from '../scripts/frondose.mjs';
import { createFrondoseStore } from '../src/data/frondoseStore.js';
import { createLocalApi } from '../server/local-api.mjs';

const script = fileURLToPath(new URL('../scripts/frondose.mjs', import.meta.url));
const exec = promisify(execFile);

test('CLI completion is offline, follows the catalog, and never suggests a contradictory write flag', async () => {
  const fetcher = () => assert.fail('completion contacted the host');
  assert.deepEqual(completionCandidates(['wo']), ['workspace']);
  assert.deepEqual(completionCandidates(['workspace', '']), ['list']);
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
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), ['urgent-important', 'urgent', 'list']);
});

test('help and preview do not read or write the host, and a write requires an explicit choice', async () => {
  const fetcher = () => assert.fail('preview contacted the host');
  const help = await runFrondoseCli(['commands', '--json'], { fetcher });
  assert.equal(help.commands.length, 14);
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
  const command = async (...args) => {
    const result = await exec(process.execPath, [script, ...args, '--port', String(port), '--json']);
    assert.equal(result.stderr, '');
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
});
