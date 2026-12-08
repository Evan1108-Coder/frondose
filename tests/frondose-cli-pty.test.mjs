import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node-pty';

const moduleUrl = new URL('../scripts/frondose-tui.mjs', import.meta.url).href;
const here = dirname(fileURLToPath(import.meta.url));
const fixture = `import {runFrondoseDashboard} from ${JSON.stringify(moduleUrl)};
await runFrondoseDashboard({refreshMs:0,load:async()=>({workspace:'PTY Fixture',routes:[{id:'r1',title:'Ready to review',status:'ready'}],todos:[]})});
if(process.stdin.isRaw) throw new Error('Dashboard left the real terminal in raw mode');
await new Promise((resolve,reject)=>process.stdout.write('PTY_CLEAN_EXIT\\n',error=>error?reject(error):resolve()));`;

test('real PTY preserves a Unicode draft and caret through narrow and short resizes', { timeout: 25_000 }, async t => {
  const pty = spawn(process.execPath, ['--input-type=module', '-e', fixture], {
    cwd: here, env: { ...process.env, TERM: 'xterm-256color', ELECTRON_RUN_AS_NODE: '' },
    name: 'xterm-256color', cols: 110, rows: 22,
  });
  let screen = '', exit;
  const waiters = new Set();
  const onData = pty.onData(data => {
    screen = (screen + data).slice(-40_000);
    for (const wake of waiters) wake();
  });
  const onExit = pty.onExit(event => { exit = event; for (const wake of waiters) wake(); });
  t.after(() => { onData.dispose(); onExit.dispose(); if (!exit) pty.kill(); });
  function within(predicate, label) {
    return new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timeout); waiters.delete(check);
        if (error) reject(error); else resolve();
      };
      const check = () => {
        if (predicate(screen)) finish();
        else if (exit) finish(new Error(`${label}: terminal exited ${exit.exitCode}; output: ${JSON.stringify(screen.slice(-500))}`));
      };
      const timeout = setTimeout(() => finish(new Error(`${label}: ${JSON.stringify(screen.slice(-500))}`)), 3500);
      waiters.add(check); check();
    });
  }
  await within(s => s.includes('Ready to review'), 'fixture loaded');
  const after = () => { screen = ''; };
  after(); pty.write('/');
  await within(s => s.includes('Filter: |'), 'filter opened');
  after(); pty.write('\x1b[200~日本 é\r\nlast\x1b[201~');
  await within(s => s.includes('日本 é last|'), 'bracketed paste retained as text');
  after(); pty.write('\x1b[D');
  await within(s => s.includes('日本 é las|t'), 'cursor moved');
  after(); pty.resize(12, 2);
  await within(s => s.includes('/日本 é las|t') || /\/[^\r\n]*las\|t/.test(s), 'narrow view kept caret visible');
  after(); pty.resize(82, 16);
  await within(s => s.includes('Filter: 日本 é las|t'), 'wide view retained draft and caret');
  after(); pty.write('X');
  await within(s => s.includes('日本 é lasX|t'), 'typing after resize');
  after(); pty.write('\r');
  await within(s => s.includes('/ filter'), 'submitted the filter');
  after(); pty.write('q');
  // ConPTY may suppress the last viewport update if the process exits during
  // the alternate-screen switch. The child checks raw mode before exiting.
  await within(s => exit !== undefined && (process.platform === 'win32' || s.includes('PTY_CLEAN_EXIT')), 'restored terminal and exited');
  assert.equal(exit.exitCode, 0);
});
