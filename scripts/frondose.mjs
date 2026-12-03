#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const text = (description, max = 200) => ({ description, max });
const identity = (description) => ({ description, pattern: /^[A-Za-z0-9_-]{1,100}$/ });
const choice = (description, ...values) => ({ description, values });
const flags = {
  port: text('Frondose local port (default 4174).', 5),
  workspace: identity('An exact workspace ID from workspace list.'),
  area: identity('An Area ID in this workspace.'),
  project: identity('A project ID in this workspace.'),
  title: text('The title.'),
  name: text('The name.'),
  description: text('The description.', 8000),
  'request-id': identity('Retry key; reuse with the exact same To Do command.'),
  id: identity('An exact record ID from the corresponding list.'),
  version: text('The To Do version from todo list.', 10),
  archived: { description: 'List archived records instead of active records.', boolean: true },
  apply: { description: 'Apply the displayed kind of change.', boolean: true },
  'dry-run': { description: 'Show the proposed payload without writing.', boolean: true },
  json: { description: 'Print machine-readable output.', boolean: true },
};
const commands = [
  { name: 'workspace list', help: 'List workspace names and IDs.', route: 'workspaces', key: 'workspaces', fields: {} },
  { name: 'area list', help: 'List Areas in a workspace.', route: 'areas', key: 'teams', fields: {} },
  { name: 'project list', help: 'List projects in a workspace.', route: 'projects', key: 'projects', fields: { area: flags.area } },
  { name: 'project show', help: 'Read one project brief.', route: 'projects', recordKey: 'project', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'project create', help: 'Create a local project record; do not link or create a directory.', route: 'projects', key: 'project', write: true, required: ['name'], fields: { name: flags.name, description: flags.description, area: flags.area } },
  { name: 'route list', help: 'List Routes in a workspace or project.', route: 'tasks', key: 'tasks', fields: { project: flags.project, area: flags.area } },
  { name: 'route show', help: 'Read one Route and its saved description.', route: 'tasks', recordKey: 'task', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'route create', help: 'Create a Route without launching an agent.', route: 'tasks', key: 'task', write: true, required: ['title'], fields: { title: flags.title, description: flags.description, project: flags.project, area: flags.area } },
  { name: 'todo list', help: 'List To Dos with their IDs and versions.', route: 'local-todos', key: 'items', fields: { area: flags.area } },
  { name: 'todo show', help: 'Read one To Do, its checklist and deadline.', route: 'local-todos', key: 'items', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'todo create', help: 'Create a To Do on the workspace board.', route: 'local-todos', write: true, required: ['title'], fields: { title: flags.title, description: flags.description, area: flags.area, priority: choice('Board priority (default neither).', 'urgent-important', 'urgent', 'important', 'neither'), 'request-id': flags['request-id'] } },
  { name: 'todo move', help: 'Change the status of an exact To Do version, without overwriting its text.', route: 'local-todos/move', write: true, required: ['id', 'version', 'status'], fields: { id: flags.id, version: flags.version, status: choice('Destination status.', 'in-progress', 'finished'), 'request-id': flags['request-id'] } },
  { name: 'document list', help: 'List local documents in a workspace or project.', route: 'documents', key: 'documents', fields: { project: flags.project, area: flags.area } },
  { name: 'document show', help: 'Read the saved content of one local document.', route: 'documents', recordKey: 'document', readOne: true, required: ['id'], fields: { id: flags.id } },
];

function problem(message, code = 'invalid_arguments') {
  return Object.assign(new Error(message), { code });
}

function optionsFor(command) {
  return { port: flags.port, json: flags.json, ...(command.name !== 'workspace list' && { workspace: flags.workspace }),
    ...command.fields, ...(command.write ? { 'dry-run': flags['dry-run'], apply: flags.apply } : { archived: flags.archived }) };
}

const requiredFor = (command) => [...(command.name === 'workspace list' ? [] : ['workspace']), ...(command.required || [])];
export const commandCatalog = () => commands.map(command => ({ name: command.name, description: command.help,
  writes: Boolean(command.write), options: Object.entries(optionsFor(command)).map(([name, field]) => ({ name: `--${name}`,
    description: field.description, required: requiredFor(command).includes(name), ...(field.values && { values: field.values }) })) }));

const completionShells = ['bash', 'zsh'];
const commandGroups = [...new Set(commands.map(command => command.name.split(' ')[0]))];
const localCommands = ['help', 'commands', 'completion'];

// Completion never calls the app or reads workspace records.
export function completionCandidates(args) {
  if (args.length > 80) return [];
  const prefix = args.at(-1) || '';
  const prior = args.slice(0, -1);
  const matches = list => list.filter(item => item.startsWith(prefix));
  if (!prior.length) return matches([...commandGroups, ...localCommands]);
  if (prior[0] === 'completion') return prior.length === 1 ? matches(completionShells) : [];
  if (['help', 'commands'].includes(prior[0])) return prior.length === 1 ? matches(['--json']) : [];
  if (prior.length === 1) return matches(commands.filter(command => command.name.startsWith(prior[0] + ' ')).map(command => command.name.split(' ')[1]));
  const command = commands.find(item => item.name === prior[0] + ' ' + prior[1]);
  if (!command) return [];
  const rules = optionsFor(command), used = new Set();
  let expecting = null;
  for (const word of prior.slice(2)) {
    if (expecting) {
      // Bash can split an attached value into flag, equals, and value.
      if (word !== '=') expecting = null;
      continue;
    }
    if (!word.startsWith('--')) return [];
    const [name, ...attached] = word.slice(2).split('=');
    if (!Object.hasOwn(rules, name) || used.has(name)) return [];
    used.add(name);
    if (!rules[name].boolean && !attached.length) expecting = name;
  }
  if (expecting) return matches(rules[expecting].values || []);
  const equal = /^--([a-z-]+)=(.*)$/.exec(prefix);
  if (equal) {
    const [, name, value] = equal;
    if (!Object.hasOwn(rules, name) || used.has(name)) return [];
    return (rules[name].values || []).filter(item => item.startsWith(value)).map(item => '--' + name + '=' + item);
  }
  return matches(Object.keys(rules).filter(name => !used.has(name)
    && !(name === 'apply' && used.has('dry-run')) && !(name === 'dry-run' && used.has('apply')))
    .map(name => '--' + name));
}

const completionScripts = {
  bash: [
    '# Frondose completion for Bash; source after defining the frondose command.',
    '_frondose_bash_complete() {',
    '  local candidate suggestions',
    '  COMPREPLY=()',
    '  suggestions=$(frondose __complete "${COMP_WORDS[@]:1:COMP_CWORD-1}" "${COMP_WORDS[COMP_CWORD]-}") || return 0',
    '  [[ -n $suggestions ]] || return 0',
    '  while IFS= read -r candidate; do',
    '    COMPREPLY[${#COMPREPLY[@]}]=$candidate',
    '  done <<< "$suggestions"',
    '}',
    'complete -F _frondose_bash_complete frondose',
  ].join('\n'),
  zsh: [
    '# Frondose completion for Zsh; source after compinit and defining the frondose command.',
    '_frondose_zsh_complete() {',
    '  local suggestions',
    '  local -a candidates',
    '  suggestions=$(frondose __complete "${words[@]:1:$((CURRENT - 2))}" "${PREFIX-${words[CURRENT]}}") || return 0',
    '  [[ -n $suggestions ]] || return 0',
    '  candidates=("${(@f)suggestions}")',
    '  compadd -U -- "${candidates[@]}"',
    '}',
    'compdef _frondose_zsh_complete frondose',
  ].join('\n'),
};

function validatePort(value) {
  if (!/^\d{1,5}$/.test(String(value)) || Number(value) < 1 || Number(value) > 65535) throw problem('Choose a local port between 1 and 65535.');
  return Number(value);
}

function parseCommand(args) {
  const command = commands.find(item => item.name === args.slice(0, 2).join(' '));
  if (!command) throw problem('Unknown command. Run frondose help for the command list.');
  const rules = optionsFor(command);
  const { values, tokens } = parseArgs({ args: args.slice(2), tokens: true,
    options: Object.fromEntries(Object.entries(rules).map(([option, field]) => [option, { type: field.boolean ? 'boolean' : 'string' }])) });
  const supplied = tokens.filter(token => token.kind === 'option').map(token => token.name);
  if (new Set(supplied).size !== supplied.length) throw problem('Pass each flag only once.');
  for (const [name, value] of Object.entries(values)) {
    const { max, pattern, values: allowed } = rules[name];
    if (typeof value === 'string' && ((max && (value.length > max || !value.trim())) || (pattern && !pattern.test(value)) || (allowed && !allowed.includes(value)) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(value))) {
      throw problem(`Invalid --${name}${allowed ? ` (choose ${allowed.join(' or ')})` : ''}.`);
    }
  }
  for (const name of requiredFor(command)) if (!values[name]) throw problem(`Provide --${name}.`);
  if (values.apply && values['dry-run']) throw problem('Choose either --apply or --dry-run.');
  if (command.write && !values.apply && !values['dry-run']) throw problem('Use --dry-run to preview, or --apply to save.');
  if (values.version && (!/^\d+$/.test(values.version) || Number(values.version) < 1)) throw problem('Choose a positive To Do version from todo list.');
  return { command, values, port: validatePort(values.port ?? 4174) };
}

function payloadFor(command, values, requestId) {
  const body = { workspace_id: values.workspace };
  for (const name of ['name', 'title', 'description']) if (values[name] !== undefined) body[name] = values[name].trim();
  if (values.area) body.team_id = values.area;
  if (values.project) body.project_id = values.project;
  if (command.name === 'todo create') Object.assign(body, { priority: values.priority || 'neither', status: 'in-progress', resources: [] });
  if (command.name === 'todo move') Object.assign(body, { id: values.id, version: Number(values.version), axis: 'status', status: values.status });
  if (command.route.startsWith('local-todos')) body.request_id = values['request-id'] || requestId;
  return body;
}

async function request(fetcher, port, route, { body, query } = {}) {
  const url = new URL(`/api/${route}`, `http://127.0.0.1:${port}`);
  if (query) url.search = new URLSearchParams(query).toString();
  let response;
  try {
    response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(8000), method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', 'X-Frondose-Client': 'app-cli-v1', ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }) });
  } catch {
    throw problem(body ? 'Frondose did not confirm the write. List records before retrying.' : `The local host did not answer on port ${port}. Open Frondose or specify its port.`, body ? 'write_unconfirmed' : 'host_unavailable');
  }
  if (!response.headers.get('content-type')?.includes('application/json')) throw problem('This port did not return a Frondose API response.', body ? 'write_unconfirmed' : 'host_unavailable');
  let result;
  try { result = await response.json(); }
  catch { throw problem('Frondose returned an unreadable response.', body ? 'write_unconfirmed' : 'invalid_response'); }
  if (!response.ok) throw problem(result?.error?.message || `HTTP ${response.status}.`, result?.error?.code || 'request_failed');
  return result.result ?? result;
}

const summary = item => Object.fromEntries(['id', 'workspace_id', 'team_id', 'project_id', 'name', 'title', 'number', 'status', 'priority', 'version', 'archived_at']
  .filter(key => Object.hasOwn(item, key)).map(key => [key, item[key]]));
const detail = item => ({ ...summary(item), ...Object.fromEntries(
  ['description', 'goal', 'due_at', 'deadline', 'checklist', 'content', 'created_at', 'updated_at']
    .filter(key => Object.hasOwn(item, key)).map(key => [key, item[key]]),
) });

export async function runFrondoseCli(args, { fetcher = globalThis.fetch } = {}) {
  if (args[0] === '__complete') return { completion: completionCandidates(args.slice(1)).join('\n') };
  if (args[0] === 'completion') {
    if (args.length !== 2 || !Object.hasOwn(completionScripts, args[1])) throw problem('Use frondose completion bash or frondose completion zsh.');
    return { completion: completionScripts[args[1]] };
  }
  if (!args.length || ['help', '--help', 'commands'].includes(args[0])) {
    if (args.length === 1 || !args.length || (args.length === 2 && args[1] === '--json')) return { commands: commandCatalog() };
    throw problem('Use frondose help or frondose commands --json.');
  }
  const { command, values, port } = parseCommand(args);
  const requestId = command.write && command.route.startsWith('local-todos') ? values['request-id'] || randomUUID() : undefined;
  const body = command.write ? payloadFor(command, values, requestId) : undefined;
  if (values['dry-run']) return { dry_run: true, command: command.name, port, ...body, validated_by_host: false };

  const health = await request(fetcher, port, 'health');
  if (health.product?.edition !== 'local' || health.localOnly !== true || health.appCli !== 1) throw problem('This port is not running a compatible local Frondose host.', 'incompatible_host');
  if (values.workspace) {
    const current = await request(fetcher, port, `workspaces/${encodeURIComponent(values.workspace)}`);
    if (current.workspace?.id !== values.workspace || current.workspace.archived_at) throw problem('Choose an active workspace.', 'workspace_unavailable');
  }
  const query = !body ? { archived: values.archived ? 'true' : 'false', ...(values.workspace && { workspace_id: values.workspace }),
    ...(values.area && { team_id: values.area }), ...(values.project && { project_id: values.project }) } : undefined;
  try {
    const route = command.recordKey ? `${command.route}/${encodeURIComponent(values.id)}` : command.route;
    const result = await request(fetcher, port, route, { body, query });
    const items = command.key ? result[command.key] : result;
    if (command.readOne) {
      const found = command.recordKey ? result[command.recordKey] : items?.find(item => item.id === values.id);
      if (found?.workspace_id !== values.workspace || Boolean(found.archived_at) !== Boolean(values.archived)) throw problem('No matching record in the selected workspace and archive state.', 'record_not_found');
      return { item: detail(found) };
    }
    if (Array.isArray(items)) return { items: items.map(summary) };
    if (!items?.id) throw problem('Frondose did not return the saved record. List records before retrying.', 'write_unconfirmed');
    return { item: summary(items), ...(requestId && { request_id: requestId }) };
  } catch (error) {
    if (requestId) error.requestId = requestId;
    throw error;
  }
}

const printable = value => String(value).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ');
function print(result, json) {
  if (Object.hasOwn(result, 'completion')) return result.completion;
  if (json || result.dry_run || result.item) return JSON.stringify(result, null, 2);
  if (result.commands) return ['Frondose · local workspace CLI', '', ...result.commands.map(command => `${command.name.padEnd(18)} ${command.description}`),
    '', 'Run commands --json for flags, or completion bash|zsh for shell setup.',
    'Writes require --dry-run or --apply.'].join('\n');
  return result.items.length ? result.items.map(item => [item.id, item.title || item.name, item.status, item.version && `v${item.version}`].filter(Boolean).map(printable).join('  ')).join('\n') : 'No matching records.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  try { console.log(print(await runFrondoseCli(args), json)); }
  catch (error) {
    const failure = { code: error.code || 'request_failed', message: error.message, ...(error.requestId && { request_id: error.requestId }) };
    console.error(json ? JSON.stringify({ error: failure }) : `${printable(failure.message)}${error.requestId ? ` Retry key: ${error.requestId}.` : ''}`);
    process.exitCode = error.code === 'invalid_arguments' || error.code?.startsWith('ERR_PARSE_ARGS') ? 2 : 1;
  }
}
