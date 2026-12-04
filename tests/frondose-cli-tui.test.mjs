import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dashboardCellWidth, renderFrondoseDashboard, runFrondoseDashboard } from '../scripts/frondose-tui.mjs';

const data = {
  workspace: 'Fixture workspace',
  routes: [{ id: 'route-1', title: 'Review launch notes', status: 'in_progress' },
    { id: 'route-2', title: '日本語 e\u0301 👩‍💻'.repeat(20), status: 'ready' }],
  todos: [{ id: 'todo-1', title: 'Publish changelog', status: 'in-progress' }],
};

const stripControls = bytes => bytes.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
const tick = () => new Promise(resolve => setImmediate(resolve));
const pasteStart = '\x1b[200~', pasteEnd = '\x1b[201~';

function terminal({ raw = false } = {}) {
  const input = new EventEmitter();
  const output = new EventEmitter();
  const signals = new EventEmitter();
  const frames = [], rawModes = [];
  Object.assign(input, {
    isTTY: true, isRaw: raw, readableFlowing: false,
    setRawMode(next) { this.isRaw = next; rawModes.push(next); },
    resume() { this.readableFlowing = true; },
    pause() { this.readableFlowing = false; },
  });
  Object.assign(output, {
    isTTY: true, columns: 110, rows: 16, write(frame) { frames.push(frame); return true; },
  });
  return {
    input, output, signals, frames, rawModes,
    send(value) { input.emit('data', value); },
    resize(columns, rows) { Object.assign(output, { columns, rows }); output.emit('resize'); },
    latest() { return stripControls(frames.at(-1) ?? ''); },
  };
}

test('fits the layout to available width and height and keeps the caret visible at the bottom', () => {
  const filter = 'a very long draft of 日本語 with e\u0301 and 👩‍💻 characters';
  for (const [columns, rows, mode] of [
    [120, 25, 'wide'], [90, 10, 'wide'], [80, 24, 'stacked'],
    [48, 12, 'stacked'], [120, 5, 'compact'], [32, 6, 'compact'],
    [18, 3, 'compact'], [32, 2, 'compact'], [6, 1, 'compact'], [1, 1, 'compact'],
  ]) {
    const frame = renderFrondoseDashboard({ data, filter, cursor: filter.length, editing: true }, columns, rows);
    assert.equal(frame.mode, mode, `${columns}x${rows}`);
    assert.equal(frame.lines.length, rows);
    assert.ok(frame.lines.every(line => dashboardCellWidth(line) <= Math.max(1, columns - 1)));
    assert.ok(frame.lines.at(-1).endsWith('|'));
    assert.ok(!frame.lines.join('').includes('\ufffd'));
  }
});

test('uses actual statuses, clamps scrolling and strips record controls in all layouts', () => {
  const unsafe = { ...data, workspace: 'Report\x1b[2J\x1b]0;Example\x07\u202e', routes: [
    ...Array.from({ length: 20 }, (_, index) => ({ id: String(index), title: 'Route ' + index, status: 'ready' })),
    { id: 'last', title: 'Last route\r\n\x1b[?25l', status: 'in_progress' },
  ] };
  for (const [columns, rows] of [[110, 16], [70, 10], [28, 6]]) {
    const frame = renderFrondoseDashboard({ data: unsafe, offset: 10000 }, columns, rows);
    assert.ok(frame.maxOffset > 0);
    assert.ok(frame.lines.every(line => !/[\x00-\x1f\x7f-\x9f\u202e]/u.test(line)));
    assert.match(frame.lines.join('\n'), /Last route/);
    assert.match(frame.lines.join('\n'), /in progress/);
  }
  const filtered = renderFrondoseDashboard({ data, filter: 'TODO-1', editing: false }, 120, 24).lines.join('\n');
  assert.match(filtered, /Publish changelog/);
  assert.doesNotMatch(filtered, /Review launch notes/);
});

test('keeps the draft and cursor when live dimensions change; handles UTF-8 chunks and does not submit pasted newlines', async () => {
  const tty = terminal();
  const running = runFrondoseDashboard({ ...tty, refreshMs: 0, load: async () => data });
  try {
    await tick();
    assert.match(tty.latest(), /Review launch notes/);
    tty.send('/');
    // Real TTY data can split both the control delimiters and Unicode bytes.
    for (const byte of Buffer.from(pasteStart + 'a\ne\u0301👩‍💻' + pasteEnd)) tty.send(Buffer.from([byte]));
    assert.match(tty.latest(), /Filter: a e\u0301👩‍💻\|/u);
    tty.send('\x1b[D');
    assert.match(tty.latest(), /Filter: a e\u0301\|👩‍💻/u);
    tty.resize(5, 1);
    assert.match(tty.latest(), /\|/);
    tty.resize(80, 24);
    assert.match(tty.latest(), /Filter: a e\u0301\|👩‍💻/u);
    tty.send('\x7f');
    assert.match(tty.latest(), /Filter: a \|👩‍💻/u);
    tty.send('\x1b[3~');
    assert.match(tty.latest(), /Filter: a \|/u);
    tty.send('\r');
    assert.doesNotMatch(tty.latest(), /Filter:/);
  } finally {
    tty.send('\x03');
    await running;
  }
  assert.deepEqual(tty.rawModes, [true, false]);
  assert.equal(tty.input.readableFlowing, false);
  assert.equal(tty.input.listenerCount('data'), 0);
  assert.equal(tty.output.listenerCount('resize'), 0);
  assert.equal(tty.signals.listenerCount('SIGINT'), 0);
  assert.equal(tty.signals.listenerCount('exit'), 0);
  assert.match(tty.frames[0], /\x1b\[\?1049h/);
  assert.match(tty.frames.at(-1), /\x1b\[\?2004l\x1b\[\?25h\x1b\[\?1049l/);
});

test('ignores pasted keys and unexpected terminal reports; Escape cancels filtering', async () => {
  const tty = terminal();
  let loads = 0;
  const running = runFrondoseDashboard({ ...tty, refreshMs: 0, load: async () => { loads++; return data; } });
  try {
    await tick();
    tty.send(pasteStart + '/q\nr' + pasteEnd);
    tty.send('\x1b]10;q');
    tty.send('r\x1b');
    tty.send('\\');
    assert.equal(loads, 1);
    tty.send('/');
    tty.send('changelog');
    assert.match(tty.latest(), /Filter: changelog\|/);
    assert.match(tty.latest(), /Publish changelog/);
    assert.doesNotMatch(tty.latest(), /Review launch notes/);
    tty.send('\x1b');
    await delay(65);
    assert.match(tty.latest(), /Review launch notes/);
    tty.send('r');
    await tick();
    assert.equal(loads, 2);
  } finally {
    tty.send('q');
    await running;
  }
});

test('labels a failed refresh stale and restores a previously raw terminal on termination', async () => {
  const tty = terminal({ raw: true });
  let calls = 0;
  const running = runFrondoseDashboard({
    ...tty, refreshMs: 0, load: async () => {
      if (++calls === 1) return data;
      throw new Error('Offline');
    },
  });
  try {
    await tick();
    tty.send('r');
    await tick();
    assert.match(tty.latest(), /Stale: Offline/);
    assert.match(tty.latest(), /Review launch notes/);
  } finally {
    tty.signals.emit('SIGTERM');
    await running;
  }
  assert.deepEqual(tty.rawModes, [true, true]);
});

test('rejects redirected non-interactive output without loading or touching terminal modes', async () => {
  const tty = terminal();
  tty.output.isTTY = false;
  await assert.rejects(runFrondoseDashboard({ ...tty, load: () => assert.fail('must not load') }), { code: 'tty_required' });
  assert.deepEqual(tty.rawModes, []);
  assert.deepEqual(tty.frames, []);
});
