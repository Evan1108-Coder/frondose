import { createHash } from 'node:crypto';
import { isRecord, mergeSettings, validationError } from './validation.mjs';

// Installation-wide appearance only. Workspace execution, connections, identity,
// privacy, notifications, and permissions do not belong to this CLI surface.
const choices = (fallback, ...others) => ({ type: 'string', fallback, choices: [fallback, ...others] });
const toggle = fallback => ({ type: 'boolean', fallback });
const fields = new Map(Object.entries({
  'appearance.theme': choices('dark', 'light', 'system'),
  'appearance.density': choices('compact', 'comfortable'),
  'appearance.reduceMotion': toggle(false),
  'appearance.textSize': choices('standard', 'large'),
  'appearance.underlineLinks': toggle(false),
  'appearance.workspaceTabSize': choices('compact', 'comfortable'),
  'appearance.workspaceTabCloseButtons': choices('always', 'hover'),
  'preferences.weekStart': choices('monday', 'sunday'),
  'codeReview.wrap': toggle(true),
}));

function readRows(db) {
  return new Map(db.prepare('SELECT key, value_json, updated_at FROM settings ORDER BY key').all().map(row => {
    let value;
    try { value = JSON.parse(row.value_json); } catch {}
    return [row.key, { value: isRecord(value) ? value : {}, updatedAt: row.updated_at }];
  }));
}

function fieldAccepts(field, value) {
  return typeof value === field.type && (!field.choices || field.choices.includes(value));
}

function cliView(rows) {
  const revisions = [];
  const settings = Array.from(fields, ([key, field]) => {
    const [section, property] = key.split('.');
    const row = rows.get(section);
    const saved = row?.value[property];
    const value = fieldAccepts(field, saved) ? saved : field.fallback;
    revisions.push([key, value, row?.updatedAt ?? null]);
    return { key, value, type: field.type, ...(field.choices ? { choices: field.choices } : {}) };
  });
  const revision = createHash('sha256').update(JSON.stringify(revisions)).digest('hex');
  return { revision, settings };
}

function asObject(rows) {
  return Object.fromEntries(Array.from(rows, ([key, row]) => [key, row.value]));
}

export function readSettings(db) {
  return asObject(readRows(db));
}

export function readCliSettings(db) {
  return cliView(readRows(db));
}

// Both clients use the same settings-row merger and writer. Keep the version
// check, validation, and committed change in one SQLite transaction.
export function writeSettings(db, patch, { expectedRevision, time = Date.now } = {}) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const rows = readRows(db);
    if (expectedRevision !== undefined && cliView(rows).revision !== expectedRevision) {
      throw Object.assign(new Error('Frondose settings changed. List the settings again before retrying.'), { statusCode: 409, errorCode: 'stale_settings' });
    }
    const settings = mergeSettings(asObject(rows), patch);
    const upsert = db.prepare('INSERT INTO settings (key,value_json,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at');
    const now = time();
    for (const key of Object.keys(patch)) {
      const previous = Date.parse(rows.get(key)?.updatedAt);
      const stamp = new Date(Math.max(now, Number.isFinite(previous) ? previous + 1 : now)).toISOString();
      upsert.run(key, JSON.stringify(settings[key]), stamp);
      rows.set(key, { value: settings[key], updatedAt: stamp });
    }
    db.exec('COMMIT');
    return { settings, ...(expectedRevision === undefined ? {} : { cli: cliView(rows) }) };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function writeCliSettings(db, input) {
  if (!isRecord(input) || Object.keys(input).length !== 3 || !['key', 'value', 'expected_revision'].every(key => Object.hasOwn(input, key))) {
    throw validationError('Provide a setting key, a value, and its expected_revision.');
  }
  const { key, value, expected_revision: expectedRevision } = input;
  const field = fields.get(key);
  if (!field) throw validationError('Choose a supported local CLI setting.');
  if (!fieldAccepts(field, value)) {
    throw validationError(field.choices ? `Choose one of: ${field.choices.join(', ')}.` : 'Choose true or false.');
  }
  if (typeof expectedRevision !== 'string' || !/^[0-9a-f]{64}$/.test(expectedRevision)) {
    throw validationError('Copy the exact revision from the CLI settings list.');
  }
  const [section, property] = key.split('.');
  return writeSettings(db, { [section]: { [property]: value } }, { expectedRevision }).cli;
}
