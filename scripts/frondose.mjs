#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const text = (description, max = 200) => ({ description, max });
const identity = (description) => ({ description, pattern: /^[A-Za-z0-9_-]{1,100}$/ });
const choice = (description, ...values) => ({ description, values });
const integer = (description, min, max) => ({ description, min, max });
const todoStatus = choice('To Do status.', 'in-progress', 'finished');
const todoPriority = choice('To Do priority.', 'urgent-important', 'urgent', 'important', 'neither');
const planKey = description => ({ description, pattern: /^(todo|route):[A-Za-z0-9_-]{1,100}$/ });
const dateOption = description => ({ description, pattern: /^\d{4}-\d{2}-\d{2}$/ });
const milestoneStatus = choice('Milestone status.', 'planned', 'in_progress', 'completed');
const scheduleState = choice('Schedule state.', 'active', 'paused', 'finished');
const projectState = choice('Project status.', 'planned', 'active', 'paused', 'completed', 'cancelled');
const routeStage = choice('Route stage.', 'backlog', 'ready', 'in_progress', 'review', 'blocked', 'done', 'cancelled');
const routePriority = choice('Route priority.', 'no_priority', 'low', 'medium', 'high', 'urgent');
const clear = description => ({ description, boolean: true });
const relativeFile = text('Workspace-relative file or folder path.', 2048);
const bindingRevision = identity('Exact binding version from directory show.');
const fileRevision = { description: 'Exact file version from file show.', pattern: /^[a-f0-9]{64}$/ };
const projectPlanning = {
  status: projectState, goal: text('Project goal.', 8000), lead: text('Display name of the project lead.'),
  'start-date': dateOption('Start date in YYYY-MM-DD.'),
  'target-date': dateOption('Target date in YYYY-MM-DD.'),
};
const routePlanning = {
  status: routeStage, priority: routePriority, 'due-date': dateOption('Due date in YYYY-MM-DD.'),
};
const flags = {
  port: text('Frondose local port (default 4174).', 5),
  workspace: identity('An exact workspace ID from workspace list.'),
  area: identity('An Area ID in this workspace.'),
  project: identity('A project ID in this workspace.'),
  title: text('The title.'),
  name: text('The name.'),
  description: text('The description.', 8000),
  content: text('Document text.', 16000),
  'expect-updated-at': text('Exact updated_at timestamp from the show command.', 30),
  'request-id': identity('Retry key; reuse with the exact same To Do command.'),
  id: identity('An exact record ID from the corresponding list.'),
  version: integer('The To Do version from todo list.', 1, Number.MAX_SAFE_INTEGER),
  search: text('Case-insensitive substring of the record name, title or ID.', 200),
  sort: choice('Order records by this field.', 'title', 'created', 'updated', 'id'),
  order: choice('Sort direction (default asc).', 'asc', 'desc'),
  limit: integer('Maximum records to return (1–200).', 1, 200),
  offset: integer('Number of matching records to skip.', 0, Number.MAX_SAFE_INTEGER),
  archived: { description: 'List archived records instead of active records.', boolean: true },
  apply: { description: 'Apply the displayed kind of change.', boolean: true },
  'dry-run': { description: 'Show the proposed payload without writing.', boolean: true },
  json: { description: 'Print machine-readable output.', boolean: true },
};
const commands = [
  { name: 'workspace list', help: 'List workspace names and IDs.', route: 'workspaces', key: 'workspaces', unscoped: true, fields: {} },
  { name: 'workspace show', help: 'Read the selected active workspace.', route: 'workspaces', workspaceRecord: true, fields: {} },
  { name: 'workspace create', help: 'Create a local workspace record without opening a folder or terminal.', route: 'workspaces', key: 'workspace', unscoped: true, write: true, required: ['name'], fields: { name: flags.name, description: flags.description } },
  { name: 'workspace update', help: 'Rename or describe an exact local workspace revision.', route: 'workspaces', key: 'workspace', unscoped: true, write: true, update: true, fields: { name: flags.name, description: flags.description } },
  { name: 'area list', help: 'List Areas in a workspace.', route: 'areas', key: 'teams', fields: {} },
  { name: 'area show', help: 'Read the name and description of an Area.', route: 'teams', recordKey: 'team', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'area create', help: 'Create a local Area.', route: 'areas', key: 'team', write: true, required: ['name'], fields: { name: flags.name, description: flags.description } },
  { name: 'area update', help: 'Edit an exact Area version without touching appearance or members.', route: 'teams', key: 'team', update: true, write: true, fields: { name: flags.name, description: flags.description } },
  { name: 'project list', help: 'List projects in a workspace.', route: 'projects', key: 'projects', fields: { area: flags.area, status: choice('Project status filter.', 'planned', 'active', 'paused', 'completed', 'cancelled') } },
  { name: 'project show', help: 'Read one project brief.', route: 'projects', recordKey: 'project', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'project create', help: 'Create a local project with its plan; do not link or create a directory.', route: 'projects', key: 'project', write: true, required: ['name'], fields: { name: flags.name, description: flags.description, area: flags.area, ...projectPlanning } },
  { name: 'project update', help: 'Edit an exact project’s name, status or planning fields.', route: 'projects', key: 'project', update: true, write: true, fields: { name: flags.name, description: flags.description, ...projectPlanning, 'clear-start-date':clear('Clear the start date.'), 'clear-target-date':clear('Clear the target date.'), 'clear-goal':clear('Clear the goal.'), 'clear-lead':clear('Clear the project lead.') } },
  { name: 'route list', help: 'List Routes in a workspace or project.', route: 'tasks', key: 'tasks', fields: { project: flags.project, area: flags.area, status: choice('Route stage filter.', 'backlog', 'ready', 'in_progress', 'review', 'blocked', 'done', 'cancelled'), priority: choice('Route priority filter.', 'no_priority', 'low', 'medium', 'high', 'urgent') } },
  { name: 'route show', help: 'Read one Route and its saved description.', route: 'tasks', recordKey: 'task', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'route create', help: 'Create a Route without launching an agent.', route: 'tasks', key: 'task', write: true, required: ['title'], fields: { title: flags.title, description: flags.description, project: flags.project, area: flags.area, ...routePlanning } },
  { name: 'route update', help: 'Edit the title, description, priority, stage, or due date of an exact Route version.', route: 'tasks', key: 'task', update: true, write: true, fields: { title: flags.title, description: flags.description, ...routePlanning, 'clear-due-date':clear('Clear the due date.') } },
  { name: 'todo list', help: 'List To Dos with their IDs and versions.', route: 'local-todos', key: 'items', fields: { area: flags.area, status: todoStatus, priority: todoPriority } },
  { name: 'todo show', help: 'Read one To Do, its checklist and deadline.', route: 'local-todos', key: 'items', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'todo create', help: 'Create a To Do on the workspace board.', route: 'local-todos', write: true, detailed: true, required: ['title'], fields: { title: flags.title, description: flags.description, area: flags.area, priority: todoPriority, status: todoStatus, 'start-date':dateOption('Start date in YYYY-MM-DD.'), deadline:dateOption('Deadline in YYYY-MM-DD.'), 'request-id': flags['request-id'] } },
  { name: 'todo update', help: 'Edit To Do text or dates without changing links, checklist or Area membership.', route: 'local-todos/edit', write: true, detailed: true, required: ['id', 'version'], fields: {
    id: flags.id, version: flags.version, title: flags.title, description: flags.description,
    'start-date': { description: 'Start date in YYYY-MM-DD.', pattern: /^\d{4}-\d{2}-\d{2}$/ },
    deadline: { description: 'Deadline in YYYY-MM-DD.', pattern: /^\d{4}-\d{2}-\d{2}$/ },
    'clear-description': { description: 'Clear the description.', boolean: true },
    'clear-start-date': { description: 'Clear the start date.', boolean: true },
    'clear-deadline': { description: 'Clear the deadline.', boolean: true }, 'request-id': flags['request-id'],
  } },
  { name: 'todo move', help: 'Change status, priority, or both on an exact To Do version.', route: 'local-todos/move', write: true, required: ['id', 'version'], fields: { id: flags.id, version: flags.version, status: todoStatus, priority: todoPriority, 'before-id': identity('Place before an exact To Do ID in the destination lane.'), 'request-id': flags['request-id'] } },
  ...['add','set','remove'].map(action => ({
    name: `todo checklist-${action}`, help: `${{add:'Add',set:'Edit or complete',remove:'Remove'}[action]} one checklist entry without replacing the rest.`,
    route:'local-todos/edit', checklistAction:action, detailed:true, write:true,
    required: ['id','version','item-id', ...(action==='add'?['text']:[])],
    fields:{ id:flags.id, version:flags.version, 'item-id':identity('Stable checklist entry ID.'), 'request-id':flags['request-id'],
      ...(action!=='remove'&&{text:text('Checklist item text.',500),done:choice('Completion state.','true','false')}) },
  })),
  ...['archive', 'restore'].map(action => ({ name: `todo ${action}`, help: `${action === 'archive' ? 'Archive' : 'Restore'} an exact To Do version without deleting its content.`, route: `local-todos/${action}`, write: true, required: ['id', 'version'], fields: { id: flags.id, version: flags.version, 'request-id': flags['request-id'] } })),
  { name: 'document list', help: 'List local documents in a workspace or project.', route: 'documents', key: 'documents', fields: { project: flags.project, area: flags.area } },
  { name: 'document show', help: 'Read the saved content of one local document.', route: 'documents', recordKey: 'document', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'document create', help: 'Create a document under exactly one Area or project.', route: 'documents', key: 'document', write: true, required: ['title'], fields: { title: flags.title, content: flags.content, area: flags.area, project: flags.project } },
  { name: 'document update', help: 'Edit the title or content of an exact document version.', route: 'documents', key: 'document', update: true, write: true, fields: { title: flags.title, content: flags.content } },
  { name: 'memory list', help: 'List user-saved Memory notes, optionally by project.', route: 'memory-notes', key: 'memory_notes', fields: { project: flags.project } },
  { name: 'memory show', help: 'Read one exact saved Memory note.', route: 'memory-notes', recordKey: 'memory_note', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'memory create', help: 'Save a local Memory note, without sending it to an agent.', route: 'memory-notes', key: 'memory_note', write: true, detailed: true, required: ['title'], fields: { title: flags.title, content: flags.content, project: flags.project } },
  { name: 'memory update', help: 'Edit an exact saved Memory note revision.', route: 'memory-notes', key: 'memory_note', update: true, write: true, fields: { title: flags.title, content: flags.content, 'clear-content':clear('Clear the note content.') } },
  { name: 'chat list', help: 'List saved Frondose chat records (not provider CLI history).', route: 'chats', key: 'chats', fields: { project: flags.project } },
  { name: 'chat show', help: 'Read local chat metadata without fetching the transcript.', route: 'chats', recordKey: 'chat', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'chat create', help: 'Create an empty local chat without sending to a provider.', route: 'chats', key: 'chat', write: true, required: ['title'], fields: { title: flags.title, project: flags.project } },
  { name: 'chat messages', help: 'Read a page of saved messages from one exact workspace chat.', route: 'chats', nestedMessages: true, key: 'messages', required: ['id'], fields: { id: flags.id, limit: flags.limit, offset: flags.offset } },
  { name: 'milestone list', help: 'List planning milestones, optionally scoped to a project.', route: 'milestones', key: 'milestones', fields: { project: flags.project, status: milestoneStatus } },
  { name: 'milestone show', help: 'Read an exact milestone and its last saved revision.', route: 'milestones', recordKey: 'milestone', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'milestone create', help: 'Create a milestone in an existing project.', route: 'milestones', key: 'milestone', write: true, required: ['title', 'project'], fields: { project: flags.project, title: flags.title, description: flags.description, status: milestoneStatus, 'target-date': dateOption('Target date in YYYY-MM-DD.') } },
  { name: 'milestone update', help: 'Edit a milestone without moving it to another project.', route: 'milestones', key: 'milestone', write: true, update: true, fields: { title: flags.title, description: flags.description, status: milestoneStatus, 'target-date': dateOption('Target date in YYYY-MM-DD.'), 'clear-target-date': { description: 'Clear the target date.', boolean: true } } },
  ...[['area','teams','team'], ['project','projects','project'], ['route','tasks','task'], ['document','documents','document'], ['milestone','milestones','milestone'], ['memory','memory-notes','memory_note']].flatMap(([group, route, key]) =>
    ['archive','restore'].map(action => ({ name: `${group} ${action}`, help: `${action === 'archive' ? 'Archive' : 'Restore'} this saved record without deleting it.`, route, key, write: true, update: true, recordAction: action, fields: {} }))),
  { name: 'plan show', help: 'Read the workspace or Area Work Plan and its revision.', plan: true, route: 'work-plan', fields: { area: flags.area } },
  { name: 'plan routes', help: 'Set whether this Work Plan includes open Routes.', plan: true, route: 'work-plan', write: true, required: ['revision', 'include'], fields: {
    area: flags.area, revision: integer('Current Work Plan revision from plan show.', 0, Number.MAX_SAFE_INTEGER), include: choice('Include Routes.', 'true', 'false'),
  } },
  { name: 'plan move', help: 'Move an active To Do or Route within the Work Plan; never changes the source record.', plan: true, route: 'work-plan', write: true, required: ['revision', 'item', 'lane'], fields: {
    area: flags.area, revision: integer('Current Work Plan revision from plan show.', 0, Number.MAX_SAFE_INTEGER),
    item: planKey('Exact card key, todo:ID or route:ID.'), before: planKey('Place before a card already in the destination lane.'),
    lane: choice('Destination lane.', 'first', 'parallel', 'tomorrow', 'later', 'unplanned'), date: dateOption('Date for the Tomorrow lane in YYYY-MM-DD.'),
  } },
  { name: 'automation list', help: 'List local schedules without starting or enabling them.', automation: true, route: 'local-automations', key: 'automations', fields: { state: scheduleState, project: flags.project } },
  { name: 'automation show', help: 'Read the public metadata and current version of one schedule.', automation: 'show', route: 'local-automations', key: 'automations', readOne: true, required: ['id'], fields: { id: flags.id } },
  { name: 'automation runs', help: 'List recorded automation outcomes without reading process output or prompts.', automation: 'runs', route: 'local-automations', key: 'runs', fields: { automation: identity('Filter by automation ID.') } },
  { name: 'automation pause', help: 'Pause future launches; it does not stop running work.', automation: 'pause', route: 'local-automations/pause', write: true, required: ['id','version'], fields: { id: flags.id, version: flags.version } },
  { name: 'logs list', help: 'Read redacted local support log entries for one UTC calendar date.', logs: true, unscoped: true, required: ['date'], fields: { date: dateOption('UTC date in YYYY-MM-DD.'), limit: flags.limit, offset: flags.offset } },
  { name: 'directory show', help: 'Read the selected workspace’s linked folder, revision and active-work blockers.', fileAction: 'directory', route: 'directory-workspace', fields: {} },
  { name: 'file list', help: 'List the root or a folder in the linked workspace directory.', fileAction:'list', route:'directory-workspace/tree', fields:{ path:relativeFile, limit:flags.limit, offset:flags.offset } },
  { name: 'file search', help: 'Search visible file names or bounded text inside the linked directory.', fileAction:'search', route:'directory-workspace/search', required:['query'], fields:{ query:text('Search text.',200), mode:choice('Search mode.','names','contents'), limit:flags.limit, offset:flags.offset } },
  { name: 'file show', help: 'Read a bounded UTF-8 text file in a specific linked directory revision.', fileAction:'show', route:'directory-workspace/file', required:['path','expect-binding'], fields:{ path:relativeFile, 'expect-binding':bindingRevision } },
  ...['create','update'].map(action=>({
    name:`file ${action}`, help:action==='create'?'Create a new Markdown file; never overwrite an existing file.':'Save reviewed text only if the linked folder and saved file are still at the exact revisions.',
    fileAction:action, route:'directory-workspace/file', write:true,
    required:['path','expect-binding',...(action==='update'?['expect-file-version']:[])],
    fields:{ path:relativeFile, 'expect-binding':bindingRevision,
      ...(action==='update'&&{'expect-file-version':fileRevision}), content:flags.content, 'clear-content':clear('Use empty file content.') },
  })),
  { name: 'runtime show', help:'Read the local host platform, architecture and shell. Does not run a provider.', runtimeAction:'host', route:'local-runtime', unscoped:true, fields:{} },
  { name: 'provider list', help:'List detected local CLI installations; not accounts, quota, or credentials.', runtimeAction:'list', route:'local-runtime', unscoped:true, fields:{ state:choice('Installation state.','installed','not_found'), limit:flags.limit, offset:flags.offset } },
  { name: 'provider show', help:'Read whether an exact provider CLI is detected. Never signs in or starts a session.', runtimeAction:'show', route:'local-runtime', unscoped:true, required:['id'], fields:{ id:flags.id } },
  { name: 'dashboard', help: 'Open a read-only workspace dashboard; use --json for scripts.', dashboard: true, fields: {} },
  { name: 'settings list', help: 'List CLI-supported personal appearance preferences and their revision.', setting: 'list', unscoped: true, fields: {} },
  { name: 'settings get', help: 'Read one supported setting with its type, choices and revision.', setting: 'get', unscoped: true, required: ['key'], fields: { key: { description: 'Exact key from settings list.', pattern: /^[a-z][a-zA-Z]*\.[a-z][a-zA-Z]*$/ } } },
  { name: 'settings set', help: 'Update one supported setting, using the current revision.', setting: 'set', unscoped: true, write: true, required: ['key', 'expect-revision'], fields: {
    key: { description: 'Exact key from settings list.', pattern: /^[a-z][a-zA-Z]*\.[a-z][a-zA-Z]*$/ },
    value: text('String value from the setting’s choices.'), boolean: choice('Boolean value.', 'true', 'false'),
    'expect-revision': { description: 'Exact revision from settings list or get.', pattern: /^[0-9a-f]{64}$/ },
  } },
];

function problem(message, code = 'invalid_arguments') {
  return Object.assign(new Error(message), { code });
}

function optionsFor(command) {
  const list = !command.write && !command.readOne && !command.dashboard && !command.workspaceRecord && !command.nestedMessages && command.key;
  return { port: flags.port, json: flags.json, ...(!command.unscoped && { workspace: flags.workspace }),
    ...command.fields, ...(command.update && { id: flags.id, 'expect-updated-at': flags['expect-updated-at'] }),
    ...(list && { search: flags.search, sort: flags.sort, order: flags.order, limit: flags.limit, offset: flags.offset }),
    ...(command.write ? { 'dry-run': flags['dry-run'], apply: flags.apply } : !command.dashboard && !command.workspaceRecord && !command.setting && !command.plan && !command.automation && !command.logs && !command.fileAction && !command.runtimeAction && { archived: flags.archived }) };
}

const requiredFor = (command) => [...(command.unscoped ? [] : ['workspace']),
  ...(command.update ? ['id', 'expect-updated-at'] : (command.required || []))];
export const commandCatalog = () => commands.map(command => ({ name: command.name, description: command.help,
  writes: Boolean(command.write), options: Object.entries(optionsFor(command)).map(([name, field]) => ({ name: `--${name}`,
    description: field.description, required: requiredFor(command).includes(name), ...(field.values && { values: field.values }) })) }));

const completionShells = ['bash', 'zsh'];
const commandGroups = [...new Set(commands.map(command => command.name.split(' ')[0]))];
const commandFor = args => commands.find(item => item.name === args.slice(0, 2).join(' ')) || commands.find(item => item.name === args[0]);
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
  const command = commandFor(prior);
  if (prior.length === 1 && !command) return matches(commands.filter(command => command.name.startsWith(prior[0] + ' ')).map(command => command.name.split(' ')[1]));
  if (!command) return [];
  const rules = optionsFor(command), used = new Set();
  let expecting = null;
  for (const word of prior.slice(command.name.split(' ').length)) {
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
  const command = commandFor(args);
  if (!command) throw problem('Unknown command. Run frondose help for the command list.');
  const rules = optionsFor(command);
  const { values, tokens } = parseArgs({ args: args.slice(command.name.split(' ').length), tokens: true,
    options: Object.fromEntries(Object.entries(rules).map(([option, field]) => [option, { type: field.boolean ? 'boolean' : 'string' }])) });
  const supplied = tokens.filter(token => token.kind === 'option').map(token => token.name);
  if (new Set(supplied).size !== supplied.length) throw problem('Pass each flag only once.');
  for (const [name, value] of Object.entries(values)) {
    const { min, max, pattern, values: allowed } = rules[name];
    if (typeof value === 'string' && ((min === undefined && max && (value.length > max || !value.trim())) || (pattern && !pattern.test(value)) || (allowed && !allowed.includes(value)) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(value))) {
      throw problem(`Invalid --${name}${allowed ? ` (choose ${allowed.join(' or ')})` : ''}.`);
    }
    if (min !== undefined && (!/^\d{1,16}$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)) throw problem(`Choose --${name} between ${min} and ${max}.`);
  }
  for (const name of requiredFor(command)) if (!values[name]) throw problem(`Provide --${name}.`);
  if (values.apply && values['dry-run']) throw problem('Choose either --apply or --dry-run.');
  if (command.write && !values.apply && !values['dry-run']) throw problem('Use --dry-run to preview, or --apply to save.');
  if (command.update) {
    if (!command.recordAction && !Object.keys(command.fields).some(field => Object.hasOwn(values, field))) throw problem('Provide at least one field to update.');
    const at = values['expect-updated-at'], parsed = Date.parse(at);
    if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== at) throw problem('Copy the exact updated_at timestamp from the show command.');
  }
  if (command.name === 'document create' && Boolean(values.area) === Boolean(values.project)) throw problem('Choose exactly one --area or --project.');
  if (values.order && !values.sort) throw problem('Choose --sort before using --order.');
  if (command.name === 'todo move' && !values.status && !values.priority) throw problem('Pass --status, --priority, or both.');
  if (values['before-id'] === values.id && values['before-id']) throw problem('A To Do cannot be placed before itself.');
  if (command.name === 'todo update') {
    if (!['title', 'description', 'start-date', 'deadline', 'clear-description', 'clear-start-date', 'clear-deadline'].some(field => values[field])) throw problem('Provide at least one To Do field to change.');
    for (const field of ['description', 'start-date', 'deadline']) if (values[field] && values[`clear-${field}`]) throw problem(`Choose --${field} or --clear-${field}, not both.`);
    for (const field of ['start-date', 'deadline']) if (values[field]) {
      const date = new Date(`${values[field]}T00:00:00Z`);
      if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== values[field]) throw problem(`Use a valid calendar date for --${field}.`);
    }
  }
  if (command.setting === 'set' && (values.value === undefined) === (values.boolean === undefined)) throw problem('Pass exactly one of --value or --boolean.');
  if (command.checklistAction === 'set' && !values.text && values.done === undefined) throw problem('Pass --text or --done.');
  for (const field of ['date','target-date','due-date','start-date','deadline']) if (values[field]) {
    const at = new Date(`${values[field]}T00:00:00Z`);
    if (!Number.isFinite(at.valueOf()) || at.toISOString().slice(0, 10) !== values[field]) throw problem('Use a valid calendar date.');
  }
  for (const field of ['target-date','due-date','start-date','goal','lead','content']) {
    if (values[field] && values[`clear-${field}`]) throw problem(`Choose --${field} or --clear-${field}, not both.`);
  }
  for (const end of ['target-date','deadline']) {
    if (values['start-date'] && values[end] && values['start-date'] > values[end]) throw problem(`--start-date cannot be after --${end}.`);
  }
  if (command.name === 'plan move') {
    if ((values.lane === 'tomorrow') !== Boolean(values.date)) throw problem('Pass --date only for the tomorrow lane.');
    if (values.before && (values.before === values.item || values.lane === 'unplanned')) throw problem('Choose a different card in a planned destination lane.');
  }
  if (command.fileAction && values.path && (/^[\\/]|:/.test(values.path) || values.path.split(/[\\/]/).some(part=>!part || part==='.' || part==='..'))) throw problem('Choose a relative workspace path without dot segments.');
  if (command.fileAction==='create' && !/\.md$/i.test(values.path)) throw problem('New files must use the .md extension.');
  if (command.fileAction && command.write && values.content === undefined && !values['clear-content']) throw problem('Pass --content or --clear-content.');
  return { command, values, port: validatePort(values.port ?? 4174) };
}

function payloadFor(command, values, requestId) {
  const body = { workspace_id: values.workspace };
  for (const name of ['name', 'title', 'description', 'goal', 'lead']) {
    if (values[name] !== undefined) body[name] = values[name].trim();
    else if (values[`clear-${name}`]) body[name] = '';
  }
  if (values.content !== undefined || values['clear-content']) body.content = values.content ?? '';
  if (command.update) body.expected_updated_at = values['expect-updated-at'];
  if (values.status) body.status = values.status;
  if (values.priority) body.priority = values.priority;
  if (command.recordAction) body.archived_at = command.recordAction === 'restore' ? null : new Date().toISOString();
  if (values['target-date'] || values['clear-target-date']) body.target_date = values['target-date'] ?? null;
  if (values['due-date'] || values['clear-due-date']) body.due_at = values['due-date'] ? new Date(`${values['due-date']}T12:00:00`).toISOString() : null;
  if (values.area) body.team_id = values.area;
  if (values.project) body.project_id = values.project;
  if (command.name === 'chat create') body.kind = values.project ? 'project' : 'general';
  if (command.name === 'todo create') Object.assign(body, { priority: values.priority || 'neither', status: values.status || 'in-progress', resources: [] });
  if (values.version) Object.assign(body, { id: values.id, version: Number(values.version) });
  if (command.checklistAction) body.checklist_change = { action:command.checklistAction, id:values['item-id'], ...(values.text && {text:values.text}), ...(values.done !== undefined && {done:values.done === 'true'}) };
  for (const field of ['description', 'start-date', 'deadline']) {
    if (values[`clear-${field}`]) body[field.replace('-', '_')] = command.route === 'projects' && field === 'start-date' ? null : '';
    else if (field !== 'description' && values[field]) body[field.replace('-', '_')] = values[field];
  }
  if (command.name === 'todo move') Object.assign(body, { axis: values.status && values.priority ? 'combined' : values.status ? 'status' : 'priority', ...(values.status && { status: values.status }), ...(values.priority && { priority: values.priority }), ...(values['before-id'] && { before_id: values['before-id'] }) });
  if (command.route.startsWith('local-todos')) body.request_id = values['request-id'] || requestId;
  return body;
}

async function request(fetcher, port, route, { body, query, signal, method = body ? 'POST' : 'GET' } = {}) {
  const url = new URL(`/api/${route}`, `http://127.0.0.1:${port}`);
  if (query) url.search = new URLSearchParams(query).toString();
  let response;
  try {
    const timeout = AbortSignal.timeout(8000);
    response = await fetcher(url, { redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout, method,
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

const summary = item => Object.fromEntries(['id', 'workspace_id', 'team_id', 'project_id', 'name', 'title', 'number', 'status', 'priority', 'version', 'archived_at', 'state', 'next_due', 'recurrence', 'timezone','automation_id','automation_title','target_date']
  .filter(key => Object.hasOwn(item, key)).map(key => [key, item[key]]));
const detail = item => ({ ...summary(item), ...Object.fromEntries(
  ['description', 'goal', 'lead', 'due_at', 'start_date', 'deadline', 'checklist', 'content', 'kind', 'pinned', 'created_at', 'updated_at']
    .filter(key => Object.hasOwn(item, key)).map(key => [key, item[key]]),
) });

function page(items, values, defaultLimit) {
  const offset = Number(values.offset || 0);
  const end = offset + (values.limit ? Number(values.limit) : defaultLimit ?? items.length);
  return { items: items.slice(offset, end), total: items.length, next_offset: end < items.length ? end : null };
}

function listRecords(items, values) {
  const term = values.search?.normalize('NFC').toLowerCase();
  const filtered = items.filter(item => (!values.status || item.status === values.status)
    && (!values.priority || item.priority === values.priority)
    && (!values.state || item.state === values.state) && (!values.project || item.project_id === values.project)
    && (!values.automation || item.automation_id === values.automation)
    && (!term || [item.title, item.name, item.id].some(value => value?.normalize('NFC').toLowerCase().includes(term))));
  if (values.sort) {
    const key = item => String(values.sort === 'title' ? item.title || item.name || '' : item[{ created: 'created_at', updated: 'updated_at', id: 'id' }[values.sort]] || '').toLowerCase();
    const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
    filtered.sort((a, b) => compare(key(a), key(b)) * (values.order === 'desc' ? -1 : 1) || compare(a.id, b.id));
  }
  if (values.limit || values.offset) {
    const paged = page(filtered, values, 200);
    return { ...paged, items: paged.items.map(summary) };
  }
  return { items: filtered.map(summary) };
}

async function openDashboard(options) {
  let dashboard;
  try { ({ runFrondoseDashboard: dashboard } = await import('./frondose-tui.mjs')); }
  catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    throw problem('Install the full CLI package to use the dashboard, or run dashboard with --json.', 'dashboard_unavailable');
  }
  await dashboard(options);
}

export async function runFrondoseCli(args, { fetcher = globalThis.fetch, launchDashboard = openDashboard } = {}) {
  if (args[0] === '__complete') return { completion: completionCandidates(args.slice(1)).join('\n') };
  if (args[0] === 'completion') {
    if (args.length !== 2 || !Object.hasOwn(completionScripts, args[1])) throw problem('Use frondose completion bash or frondose completion zsh.');
    return { completion: completionScripts[args[1]] };
  }
  if (!args.length || ['help', '--help', 'commands'].includes(args[0])) {
    if (args.length === 1 || !args.length || (args.length === 2 && args[1] === '--json')) return { commands: commandCatalog() };
    throw problem('Use frondose help or frondose commands --json.');
  }
  const selected = commandFor(args);
  if (selected && args.at(-1) === '--help' && args.length === selected.name.split(' ').length + 1) {
    return { commands: commandCatalog().filter(command => command.name === selected.name), command_help: true };
  }
  const { command, values, port } = parseCommand(args);
  const requestId = command.write && command.route?.startsWith('local-todos') ? values['request-id'] || randomUUID() : undefined;
  const body = command.fileAction && command.write ? { workspace_id:values.workspace, path:values.path, content:values.content ?? '', expected_binding_version:values['expect-binding'], expected_version:values['expect-file-version'] ?? null, confirmed:true }
    : command.setting === 'set' ? { key: values.key, value: values.boolean === undefined ? values.value : values.boolean === 'true', expected_revision: values['expect-revision'] }
    : command.plan && command.write ? { revision: Number(values.revision), ...(command.name === 'plan routes' ? { includeRoutes: values.include === 'true' } : { key: values.item, lane: values.lane, ...(values.before && { before: values.before }), ...(values.date && { date: values.date }) }) }
    : command.write ? payloadFor(command, values, requestId) : undefined;
  if (values['dry-run']) return { dry_run: true, command: command.name, port, ...(command.update && { id: values.id }), ...(command.plan && { workspace_id: values.workspace, ...(values.area && { team_id: values.area }) }), ...body, validated_by_host: false };

  const health = await request(fetcher, port, 'health');
  if (health.product?.edition !== 'local' || health.localOnly !== true || health.appCli !== 1) throw problem('This port is not running a compatible local Frondose host.', 'incompatible_host');
  if (command.update && health.appCliGuardedEdits !== 1) throw problem('Update the Frondose app before editing records with this CLI.', 'incompatible_host');
  if ((command.fileAction || command.runtimeAction) && health.appCliDesktopReads !== 1) throw problem('Update Frondose for these CLI commands.', 'incompatible_host');
  if (command.name === 'area update' && health.appCliAreaEdits !== 1) throw problem('Update Frondose for guarded Area edits.', 'incompatible_host');
  if (command.route === 'memory-notes' && health.appCliPlanningRecords !== 1) throw problem('Update Frondose to use the local Memory commands.', 'incompatible_host');
  if ((command.recordAction || command.route === 'milestones' && command.update || command.name === 'workspace update') && health.appCliRecordLifecycle !== 1) throw problem('Update Frondose for this guarded edit.', 'incompatible_host');
  if (command.setting) {
    if (health.appCliSettings !== 1) throw problem('Update the Frondose app to use CLI settings.', 'incompatible_host');
    const result = await request(fetcher, port, 'cli-settings', command.write ? { body, method: 'PATCH' } : {});
    if (command.setting === 'list') return result;
    const setting = result.settings?.find(item => item.key === values.key);
    if (!setting) throw problem('No supported setting matches --key. See settings list.', 'setting_not_found');
    return { setting, revision: result.revision };
  }
  let workspace;
  if (values.workspace) {
    const current = await request(fetcher, port, `workspaces/${encodeURIComponent(values.workspace)}`);
    if (current.workspace?.id !== values.workspace || current.workspace.archived_at) throw problem('Choose an active workspace.', 'workspace_unavailable');
    workspace = current.workspace;
  }
  if (command.workspaceRecord) return { item: detail(workspace) };
  if (command.runtimeAction) {
    const {host,runtimes}=await request(fetcher,port,command.route);
    if (command.runtimeAction==='host') return { host };
    const providers=(runtimes ?? []).map(({id,title,state,installed})=>({id,title,state,installed}));
    if (command.runtimeAction==='list') return page(providers.filter(row=>!values.state||row.state===values.state),values,100);
    const provider=providers.find(row=>row.id===values.id);
    if (!provider) throw problem('No provider has that ID. Run provider list.', 'record_not_found');
    return { provider };
  }
  if (command.fileAction) {
    const query={workspace_id:workspace.id, ...(values.path&&{path:values.path}), ...(values.query&&{q:values.query}),
      ...(values.mode&&{mode:values.mode}), ...(values['expect-binding']&&{expected_binding_version:values['expect-binding']})};
    const result=await request(fetcher,port,command.route,body?{body,method:'PUT'}:{query});
    if (body) {
      const {path,version,modified_at}=result;
      return { item:{path,version,modified_at} };
    }
    if (command.fileAction==='list'||command.fileAction==='search') {
      const {entries,...meta}=result;
      return { ...meta, ...page(entries,values,200) };
    }
    return { [command.fileAction==='directory'?'directory':'item']:result };
  }
  if (command.logs) {
    const { rows, truncated } = await request(fetcher, port, 'support-logs');
    return { ...page(rows.filter(row => row.recordedAt?.slice(0, 10) === values.date), values, 100), truncated };
  }
  if (command.plan) {
    const query = { workspace_id: workspace.id, ...(values.area && { team_id: values.area }) };
    return { plan: await request(fetcher, port, 'work-plan', { query, ...(body && { body, method: 'PATCH' }) }) };
  }
  if (command.dashboard) {
    const load = async signal => {
      const query = { workspace_id: workspace.id, archived: 'false' };
      const [routes, todos] = await Promise.all([request(fetcher, port, 'tasks', { query, signal }), request(fetcher, port, 'local-todos', { query, signal })]);
      return { workspace: workspace.name, routes: routes.tasks.map(summary), todos: todos.items.map(summary) };
    };
    if (values.json) return load();
    await launchDashboard({ load });
    return null;
  }
  const query = !body ? { archived: values.archived ? 'true' : 'false', ...(values.workspace && { workspace_id: values.workspace }),
    ...(values.area && { team_id: values.area }), ...(values.project && { project_id: values.project }) } : undefined;
  try {
    if (command.nestedMessages) {
      const prefix = `chats/${encodeURIComponent(values.id)}`;
      const { chat } = await request(fetcher, port, prefix, { query });
      if (chat?.workspace_id !== workspace.id || Boolean(chat.archived_at) !== Boolean(values.archived)) throw problem('No matching chat in the selected workspace and archive state.', 'record_not_found');
      const { messages } = await request(fetcher, port, `${prefix}/messages`, { query: { workspace_id: workspace.id } });
      const paged = page(messages.filter(message => message.chat_id === chat.id), values, 50);
      return { ...paged, items: paged.items.map(message => Object.fromEntries(['id', 'chat_id', 'sender_type', 'sender_name', 'content', 'kind', 'created_at'].filter(key => Object.hasOwn(message, key)).map(key => [key, message[key]]))) };
    }
    const route = command.recordKey || command.update ? `${command.route}/${encodeURIComponent(values.id)}` : command.route;
    const result = await request(fetcher, port, route, { body, query, ...(command.update && { method: 'PATCH' }) });
    const items = command.key ? result[command.key] : result;
    if (command.automation === 'show') {
      const row = items?.find(item => item.id === values.id && item.workspace_id === workspace.id);
      if (!row) throw problem('No matching automation in the selected workspace.', 'record_not_found');
      return { item: detail(row) };
    }
    if (command.readOne) {
      const found = command.recordKey ? result[command.recordKey] : items?.find(item => item.id === values.id);
      if (found?.workspace_id !== values.workspace || Boolean(found.archived_at) !== Boolean(values.archived)) throw problem('No matching record in the selected workspace and archive state.', 'record_not_found');
      return { item: detail(found) };
    }
    if (Array.isArray(items)) return listRecords(items, values);
    if (!items?.id) throw problem('Frondose did not return the saved record. List records before retrying.', 'write_unconfirmed');
    return { item: command.update || command.detailed ? detail(items) : summary(items), ...(requestId && { request_id: requestId }) };
  } catch (error) {
    if (requestId) error.requestId = requestId;
    throw error;
  }
}

const printable = value => String(value).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ');
// Keep JSON round-trippable without emitting literal terminal or bidi controls.
const terminalJson = (value, spacing) => JSON.stringify(value, null, spacing).replace(/[\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
function print(result, json) {
  if (Object.hasOwn(result, 'completion')) return result.completion;
  if (json || result.dry_run || result.item || result.plan || result.setting || result.settings || Object.hasOwn(result, 'truncated') || result.items?.some(item => Object.hasOwn(item, 'chat_id'))) return terminalJson(result, 2);
  if (result.command_help) {
    const [command] = result.commands;
    return [`${command.name} — ${command.description}`, ...command.options.map(option => `  ${option.name}${option.required ? ' (required)' : ''}: ${option.description}${option.values ? ` (${option.values.join(', ')})` : ''}`)].join('\n');
  }
  if (result.commands) return ['Frondose · local workspace CLI', '', ...result.commands.map(command => `${command.name.padEnd(18)} ${command.description}`),
    '', 'Run a command with --help for flags, commands --json for the catalog, or completion bash|zsh for shell setup.',
    'Writes require --dry-run or --apply.'].join('\n');
  return result.items.length ? result.items.map(item => [item.id, item.title || item.name, item.status, item.version && `v${item.version}`].filter(Boolean).map(printable).join('  ')).join('\n') : 'No matching records.';
}

function isEntryPoint(file) {
  if (!file) return false;
  try { return import.meta.url === pathToFileURL(realpathSync(resolve(file))).href; }
  catch { return false; }
}

if (isEntryPoint(process.argv[1])) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  try { const result = await runFrondoseCli(args); if (result !== null) console.log(print(result, json)); }
  catch (error) {
    const failure = { code: error.code || 'request_failed', message: error.message, ...(error.requestId && { request_id: error.requestId }) };
    console.error(json ? terminalJson({ error: failure }) : `${printable(failure.message)}${error.requestId ? ` Retry key: ${error.requestId}.` : ''}`);
    process.exitCode = error.code === 'invalid_arguments' || error.code?.startsWith('ERR_PARSE_ARGS') ? 2 : 1;
  }
}
