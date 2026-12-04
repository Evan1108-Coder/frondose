import { StringDecoder } from 'node:string_decoder';

const ESC = '\x1b';
const PASTE_START = ESC + '[200~', PASTE_END = ESC + '[201~';
const START_SCREEN = ESC + '[?1049h' + ESC + '[?25l' + ESC + '[?2004h';
const END_SCREEN = ESC + '[?2004l' + ESC + '[?25h' + ESC + '[?1049l';
const MAX_QUERY = 512;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const widthless = /[\p{Mark}\u200c\u200d\ufe0e\ufe0f\u{e0020}-\u{e007f}]/u;
const pictographic = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}/u;

const segments = text => Array.from(graphemes.segment(text), ({ segment, index }) => ({
  segment, index, end: index + segment.length,
}));
const safeText = value => (typeof value === 'string' ? value : '')
  .slice(0, 4096)
  .replace(/\x1b\](?:(?!\x1b\\)[^\x07])*(?:\x07|\x1b\\|$)|\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  .replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ');

function wide(point) {
  return point >= 0x1100 && (
    point <= 0x115f || point === 0x2329 || point === 0x232a ||
    point >= 0x2e80 && point <= 0xa4cf || point >= 0xac00 && point <= 0xd7a3 ||
    point >= 0xf900 && point <= 0xfaff || point >= 0xfe10 && point <= 0xfe6f ||
    point >= 0xff01 && point <= 0xff60 || point >= 0xffe0 && point <= 0xffe6 ||
    point >= 0x16fe0 && point <= 0x18dff || point >= 0x1aff0 && point <= 0x1b2ff ||
    point >= 0x1f200 && point <= 0x1f2ff || point >= 0x20000 && point <= 0x3fffd
  );
}

function cell(segment) {
  let width = 0;
  for (const point of segment) {
    if (!widthless.test(point)) width += wide(point.codePointAt(0)) || pictographic.test(point) ? 2 : 1;
  }
  // Some terminals lay joined emoji out as separate glyphs. Budget for that
  // larger rendering, rather than letting a complex glyph wrap the frame.
  return width ? { text: segment, width: segment.includes('\ufe0f') ? Math.max(2, width) : width } : { text: '?', width: 1 };
}

export function dashboardCellWidth(text) {
  return segments(safeText(text)).reduce((width, { segment }) => width + cell(segment).width, 0);
}

function fit(text, columns, { pad = false } = {}) {
  const cells = segments(safeText(text)).map(({ segment }) => cell(segment));
  const total = cells.reduce((width, value) => width + value.width, 0);
  const clipped = total > columns && columns > 2;
  const limit = columns - (clipped ? 1 : 0);
  let used = 0, result = '';
  for (const value of cells) {
    if (used + value.width > limit) break;
    result += value.text;
    used += value.width;
  }
  if (clipped) { result += '~'; used++; }
  return pad ? result + ' '.repeat(columns - used) : result;
}

function inputLine(state, columns) {
  const label = columns >= 16 ? 'Filter: ' : '/';
  if (columns === 1) return '|';
  const before = segments(state.filter.slice(0, state.cursor)).map(({ segment }) => cell(segment));
  const after = segments(state.filter.slice(state.cursor)).map(({ segment }) => cell(segment));
  // Keep the glyph just after the caret visible even if the left context is
  // long. Leave extra room in tight panes: ConPTY can consume an extra cell
  // when combining accents next to a boundary.
  let remain = columns - label.length - 1 - (columns >= 8 && columns < 16 ? 2 : 0);
  const firstAfter = after[0]?.width ?? 0;
  const reserve = firstAfter <= remain ? firstAfter : 0;
  let left = '', right = '';
  for (let index = before.length - 1; index >= 0; index--) {
    const value = before[index];
    if (value.width > remain - reserve) break;
    left = value.text + left;
    remain -= value.width;
  }
  for (const value of after) {
    if (value.width > remain) break;
    right += value.text;
    remain -= value.width;
  }
  return label + left + '|' + right;
}

function dimensions(columns, rows) {
  const bound = (value, fallback, max) => Number.isFinite(value) && value > 0 ? Math.max(1, Math.min(max, Math.floor(value))) : fallback;
  return [bound(columns, 80, 320), bound(rows, 24, 160)];
}

function itemName(item) {
  return safeText(item?.title || item?.name || item?.id) || '(Untitled)';
}

function itemText(item) {
  const status = safeText(item?.status);
  return status ? '[' + status.replaceAll('_', ' ') + '] ' + itemName(item) : itemName(item);
}

function visibleItems(items, filter) {
  const match = filter.trim().toLowerCase().normalize('NFC');
  return !match ? items : items.filter(item => [item?.title, item?.name, item?.id, item?.status]
    .some(value => safeText(value).toLowerCase().normalize('NFC').includes(match)));
}

export function renderFrondoseDashboard(state, columns, rows) {
  [columns, rows] = dimensions(columns, rows);
  // Keep one cell spare: filling the last column can arm a physical terminal's
  // auto-wrap before the next draw. A one-column viewport is a special case.
  const width = Math.max(1, columns - 1);
  const mode = width >= 88 && rows >= 10 ? 'wide' : width >= 32 && rows >= 8 ? 'stacked' : 'compact';
  const data = state.data ?? { routes: [], todos: [] };
  const filter = state.filter ?? '';
  const routes = visibleItems(data.routes, filter), todos = visibleItems(data.todos, filter);
  const hint = width >= 55 ? '/ filter  Up/Down scroll  r refresh  q quit' : '/ filter  r refresh  q quit';
  const workspace = safeText(data.workspace) || 'Workspace';
  const status = state.error ? (state.data ? 'Stale: ' : 'Error: ') + safeText(state.error) : state.loading ? 'Loading...' : '';
  const footer = state.editing ? inputLine({ ...state, filter, cursor: state.cursor ?? filter.length }, width)
    : filter ? '/ ' + filter + '  |  ' + hint : hint;
  const title = 'Frondose / ' + workspace;
  const marks = state.data
    ? width >= 24 ? `Routes ${routes.length}  |  To Dos ${todos.length}` : `R:${routes.length} T:${todos.length}`
    : status || 'No data loaded';
  if (rows === 1) return { mode, lines: [state.editing ? footer : fit(status || marks, width)], maxOffset: 0 };
  if (rows === 2) return { mode, lines: [fit(status || marks, width), state.editing ? footer : fit(footer, width)], maxOffset: 0 };

  const head = [status && !state.data && mode === 'compact' ? status : title];
  if (rows >= 4 && status && state.data) head.push(status);
  const capacity = rows - head.length - 1;
  const hasResults = Boolean(state.data);
  const offset = Math.max(0, state.offset || 0);
  let body = [], maxOffset = 0;
  if (!hasResults) {
    if (capacity && head[0] !== status) body = [status || 'No data loaded'];
  } else if (mode === 'wide') {
    const left = Math.floor((width - 3) / 2), right = width - left - 3;
    body.push(fit(`Routes (${routes.length})`, left, { pad: true }) + ' | ' + fit(`To Dos (${todos.length})`, right));
    const slots = capacity - 1;
    const routeEnd = Math.max(0, routes.length - slots), todoEnd = Math.max(0, todos.length - slots);
    maxOffset = Math.max(routeEnd, todoEnd);
    const routeStart = Math.min(offset, routeEnd), todoStart = Math.min(offset, todoEnd);
    for (let index = 0; index < Math.min(slots, Math.max(1, routes.length, todos.length)); index++) {
      const route = routes[routeStart + index], todo = todos[todoStart + index];
      const a = route ? itemText(route) : index === 0 && !routes.length ? 'No matching Routes' : '';
      const b = todo ? itemText(todo) : index === 0 && !todos.length ? 'No matching To Dos' : '';
      body.push(fit(a, left, { pad: true }) + ' | ' + fit(b, right));
    }
  } else if (mode === 'stacked') {
    // Give each section an initial slot. Lend spare rows from the shorter list
    // to the longer one, rather than hiding the shorter list until the user scrolls.
    const slots = capacity - 2;
    const routeSlots = Math.min(Math.max(1, routes.length), Math.max(Math.ceil(slots / 2), slots - Math.max(1, todos.length)));
    const todoSlots = slots - routeSlots;
    const routeEnd = Math.max(0, routes.length - routeSlots), todoEnd = Math.max(0, todos.length - todoSlots);
    const routeStart = Math.min(offset, routeEnd), todoStart = Math.min(offset, todoEnd);
    maxOffset = Math.max(routeEnd, todoEnd);
    body = [
      `Routes (${routes.length})`,
      ...(routes.length ? routes.slice(routeStart, routeStart + routeSlots).map(itemText) : ['No matching Routes']),
      `To Dos (${todos.length})`,
      ...(todos.length ? todos.slice(todoStart, todoStart + todoSlots).map(itemText) : ['No matching To Dos']),
    ];
  } else if (capacity) {
    const lead = [...routes.map(item => 'R ' + itemText(item)), ...todos.map(item => 'T ' + itemText(item))];
    const slots = capacity - 1;
    maxOffset = slots > 0 ? Math.max(0, lead.length - slots) : 0;
    const start = Math.min(offset, maxOffset);
    body = [marks, ...lead.slice(start, start + slots)];
    if (slots && !lead.length) body.push('No matching items');
  }
  // Pin the interactive line to the bottom, even if the list is short.
  const lines = [...head, ...body];
  while (lines.length < rows - 1) lines.push('');
  lines.push(footer);
  return { mode, lines: lines.map((line, index) => index === rows - 1 && state.editing ? footer : fit(line, width)), maxOffset };
}

function consumeTerminalInput(handle) {
  let pending = '', paste = false, pasteText = '', control = '', timeout;
  const decoder = new StringDecoder('utf8');
  const keys = {
    [ESC + '[A']: 'up', [ESC + '[B']: 'down', [ESC + '[C']: 'right', [ESC + '[D']: 'left',
    [ESC + 'OA']: 'up', [ESC + 'OB']: 'down', [ESC + 'OC']: 'right', [ESC + 'OD']: 'left',
    [ESC + '[H']: 'home', [ESC + '[F']: 'end', [ESC + 'OH']: 'home', [ESC + 'OF']: 'end',
    [ESC + '[1~']: 'home', [ESC + '[4~']: 'end', [ESC + '[7~']: 'home', [ESC + '[8~']: 'end',
    [ESC + '[3~']: 'delete', [ESC + '[5~']: 'pageup', [ESC + '[6~']: 'pagedown',
    '\r': 'enter', '\n': 'enter', '\x03': 'interrupt', '\b': 'backspace', '\x7f': 'backspace',
    '\x01': 'home', '\x05': 'end', '\x15': 'clear', '\x04': 'delete',
  };
  function feed(chunk) {
    clearTimeout(timeout);
    pending += Buffer.isBuffer(chunk) ? decoder.write(chunk) : String(chunk);
    while (pending) {
      if (paste) {
        const finish = pending.indexOf(PASTE_END);
        if (finish >= 0) {
          pasteText = (pasteText + pending.slice(0, finish)).slice(0, MAX_QUERY);
          pending = pending.slice(finish + PASTE_END.length);
          paste = false;
          handle('paste', pasteText);
          pasteText = '';
        } else {
          let keep = Math.min(PASTE_END.length - 1, pending.length);
          while (keep && !PASTE_END.startsWith(pending.slice(-keep))) keep--;
          const until = pending.length - keep;
          pasteText = (pasteText + pending.slice(0, until)).slice(0, MAX_QUERY);
          pending = pending.slice(until);
          break;
        }
      } else if (control) {
        const finish = control === 'osc' ? /\x07|\x1b\\/.exec(pending) : /\x1b\\/.exec(pending);
        if (finish) {
          pending = pending.slice(finish.index + finish[0].length);
          control = '';
        } else {
          pending = pending.endsWith(ESC) ? ESC : '';
          break;
        }
      } else if (pending[0] === ESC) {
        if (pending === ESC) break;
        if (/^\x1b[\]PX^_]/.test(pending)) {
          control = pending[1] === ']' ? 'osc' : 'st';
          pending = pending.slice(2);
          continue;
        }
        if (pending.startsWith(ESC + '[') || pending.startsWith(ESC + 'O')) {
          const sequence = /^\x1b(?:\[[0-?]*[ -/]*[@-~]|O[0-9;]*[A-Za-z])/.exec(pending)?.[0];
          if (!sequence) {
            if (pending.length < 128) break;
            pending = '';
            break;
          }
          pending = pending.slice(sequence.length);
          if (sequence === PASTE_START) paste = true;
          else if (keys[sequence]) handle(keys[sequence]);
        } else {
          // Ignore unsupported Alt key chords; their character is not input.
          pending = pending.slice(pending.codePointAt(1) > 0xffff ? 3 : 2);
        }
      } else {
        const text = /^[^\x00-\x1f\x7f-\x9f]+/.exec(pending)?.[0];
        if (text) {
          pending = pending.slice(text.length);
          handle('text', text);
        } else {
          const code = pending[0];
          pending = pending.slice(1);
          if (keys[code]) handle(keys[code]);
        }
      }
    }
    if (!paste && !control && pending) {
      timeout = setTimeout(() => {
        const escape = pending === ESC;
        pending = '';
        if (escape) handle('escape');
      }, 50);
      timeout.unref?.();
    }
  }
  return { feed, dispose: () => clearTimeout(timeout) };
}

export async function runFrondoseDashboard({
  load, input = process.stdin, output = process.stdout, signals = process, refreshMs = 3000,
} = {}) {
  if (typeof load !== 'function') throw new TypeError('A dashboard loader is required.');
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') {
    throw Object.assign(new Error('The dashboard needs an interactive terminal. Use list commands with --json in scripts.'), { code: 'tty_required' });
  }

  const state = { data: null, loading: true, error: '', filter: '', cursor: 0, editing: false, offset: 0 };
  const [initialWidth, initialRows] = dimensions(output.columns, output.rows);
  let lastDimensions = [initialWidth, initialRows], previousFrame = '', previousFilter = '';
  let closed = false, started = false, fetching = false, stop, failure, refreshTimer, resizeTimer, maxOffset = 0;
  const raw = Boolean(input.isRaw), flowing = input.readableFlowing === true;
  const controller = new AbortController();
  const done = new Promise((resolve, reject) => { stop = resolve; failure = reject; });
  const fail = error => { if (!closed) { closed = true; failure(error); } };
  const quit = () => { if (!closed) { closed = true; stop(); } };

  function draw() {
    if (closed) return;
    const next = dimensions(output.columns, output.rows);
    const { lines, maxOffset: nextMaxOffset } = renderFrondoseDashboard(state, ...next);
    maxOffset = nextMaxOffset;
    state.offset = Math.min(state.offset, maxOffset);
    const frame = ESC + '[H' + lines.map(line => ESC + '[2K' + line).join('\r\n') + ESC + '[J';
    const changed = next.some((value, index) => value !== lastDimensions[index]);
    lastDimensions = next;
    if (changed || frame !== previousFrame) output.write(frame);
    previousFrame = frame;
  }
  const redraw = () => { try { draw(); } catch (error) { fail(error); } };
  const onResize = () => { previousFrame = ''; redraw(); };
  async function refresh({ foreground = false } = {}) {
    if (fetching || closed) return;
    fetching = true;
    if (foreground) { state.loading = true; state.error = ''; redraw(); }
    try {
      const data = await load(controller.signal);
      if (closed) return;
      if (!data || !Array.isArray(data.routes) || !Array.isArray(data.todos)) throw new Error('Invalid dashboard data.');
      state.data = data;
      state.error = '';
    } catch (error) {
      if (!closed) state.error = error?.message || 'Unable to load the workspace.';
    } finally {
      fetching = false;
      state.loading = false;
      redraw();
    }
  }

  function moveCursor(action) {
    const { cursor, filter } = state;
    const boundaries = [0, ...segments(filter).map(({ end }) => end)];
    const before = boundaries.findLast(point => point < cursor) ?? 0;
    const after = boundaries.find(point => point > cursor) ?? filter.length;
    if (action === 'left' || action === 'right') state.cursor = action === 'left' ? before : after;
    else if (action === 'home' || action === 'end') state.cursor = action === 'home' ? 0 : filter.length;
    else if (action === 'backspace' || action === 'delete') {
      state.filter = action === 'backspace' ? filter.slice(0, before) + filter.slice(cursor) : filter.slice(0, cursor) + filter.slice(after);
      state.cursor = action === 'backspace' ? before : cursor;
      state.offset = 0;
    }
  }

  function key(action, value) {
    if (closed) return;
    if (action === 'interrupt' || (!state.editing && action === 'text' && value === 'q')) return quit();
    if (action === 'up' || action === 'down' || action === 'pageup' || action === 'pagedown') {
      const step = action.startsWith('page') ? Math.max(1, lastDimensions[1] - 4) : 1;
      const forward = action === 'down' || action === 'pagedown';
      state.offset = Math.max(0, Math.min(maxOffset, state.offset + (forward ? step : -step)));
    } else if (state.editing) {
      if (action === 'escape' || action === 'enter') {
        if (action === 'escape') { state.filter = previousFilter; state.offset = 0; }
        state.editing = false;
      } else if (action === 'text' || action === 'paste') {
        const available = MAX_QUERY - state.filter.length;
        let insert = '';
        for (const { segment } of segments(safeText(value.replace(/\r\n/g, '\n')))) {
          if (insert.length + segment.length > available) break;
          insert += segment;
        }
        if (insert) {
          const position = state.cursor + insert.length;
          state.filter = state.filter.slice(0, state.cursor) + insert + state.filter.slice(state.cursor);
          state.cursor = segments(state.filter).find(({ end }) => end >= position)?.end ?? position;
          state.offset = 0;
        }
      } else if (action === 'clear') {
        state.filter = '';
        state.cursor = state.offset = 0;
      } else moveCursor(action);
    } else if (action === 'text' && value === '/') {
      previousFilter = state.filter;
      state.editing = true;
      state.cursor = state.filter.length;
    } else if (action === 'text' && value === 'r') {
      void refresh({ foreground: true });
    } else if (action === 'home' || action === 'end') {
      state.offset = action === 'home' ? 0 : maxOffset;
    }
    redraw();
  }

  const reader = consumeTerminalInput(key);
  const onData = chunk => { try { reader.feed(chunk); } catch (error) { fail(error); } };
  const cleanup = () => {
    clearInterval(refreshTimer);
    clearInterval(resizeTimer);
    reader.dispose();
    controller.abort();
    input.off('data', onData);
    input.off('error', fail);
    input.off('end', quit);
    output.off('resize', onResize);
    output.off('error', fail);
    signals.off('SIGINT', quit);
    signals.off('SIGTERM', quit);
    signals.off('SIGHUP', quit);
    signals.off('exit', cleanup);
    if (started) {
      try { input.setRawMode(raw); } catch {}
      if (!flowing) input.pause?.();
      try { output.write(END_SCREEN); } catch {}
    }
  };
  try {
    started = true;
    input.setRawMode(true);
    output.write(START_SCREEN);
    input.on('data', onData);
    input.on('error', fail);
    input.on('end', quit);
    output.on('resize', onResize);
    output.on('error', fail);
    signals.on('SIGINT', quit);
    signals.on('SIGTERM', quit);
    signals.on('SIGHUP', quit);
    signals.on('exit', cleanup);
    input.resume?.();
    redraw();
    void refresh();
    // ConPTY and embedded terminals don't always deliver a resize event.
    resizeTimer = setInterval(() => {
      if (dimensions(output.columns, output.rows).some((value, index) => value !== lastDimensions[index])) redraw();
    }, 250);
    resizeTimer.unref?.();
    if (refreshMs > 0) {
      refreshTimer = setInterval(() => void refresh(), refreshMs);
      refreshTimer.unref?.();
    }
    await done;
  } finally {
    closed = true;
    cleanup();
  }
}
