// A foreground shell call still running after TOPHAT_SHELL_AUTOBG_MS becomes a background job and the turn carries on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTools } from '../rev6/pull/tools.mjs';
import { openLedger } from '../rev6/pull/ledger.mjs';

const stubs = { cua: () => ({ specs: [], ready: async () => {}, prompt: () => null, run: async () => ({ content: '', isError: true }), close() {} }), tabs: () => ({ around: (f) => f() }) };
function tools(env) {
  const dir = mkdtempSync(join(tmpdir(), 'autobg-'));
  return createTools({ db: openLedger(':memory:').db, sessionId: 's1', cwd: dir, roots: [dir], env: { HOME: dir, TOPHAT_STATE_DIR: dir, PATH: process.env.PATH, ...env }, factories: stubs });
}

test('a quick command returns inline', async () => {
  const t = tools({ TOPHAT_SHELL_AUTOBG_MS: '1500' });
  const r = await t.run('shell', { command: 'echo hi' });
  assert.match(JSON.stringify(r), /hi/);
  assert.doesNotMatch(JSON.stringify(r), /backgrounded as/);
});

test('a slow command is backgrounded, finishes, and job_wait returns its output', async () => {
  const t = tools({ TOPHAT_SHELL_AUTOBG_MS: '300' });
  const t0 = Date.now();
  const r = await t.run('shell', { command: 'sleep 1; echo done-slow' });
  assert.ok(Date.now() - t0 < 900, 'returned before the command finished');
  const text = typeof r === 'string' ? r : r.content ?? JSON.stringify(r);
  const id = /backgrounded as (job_\w+)/.exec(text)?.[1];
  assert.ok(id, text);
  const w = await t.run('job_wait', { job_id: id, timeout_ms: 5000 });
  assert.match(JSON.stringify(w), /done-slow/);
  assert.match(JSON.stringify(w), /done/);
});

test('a backgrounded command can be cancelled', async () => {
  const t = tools({ TOPHAT_SHELL_AUTOBG_MS: '200' });
  const r = await t.run('shell', { command: 'sleep 30' });
  const id = /backgrounded as (job_\w+)/.exec(typeof r === 'string' ? r : r.content ?? JSON.stringify(r))?.[1];
  assert.ok(id);
  await t.run('job_cancel', { job_id: id });
  const w = await t.run('job_wait', { job_id: id, timeout_ms: 5000 });
  assert.match(JSON.stringify(w), /cancel/);
});

test('TOPHAT_SHELL_AUTOBG_MS=0 keeps it in the foreground', async () => {
  const t = tools({ TOPHAT_SHELL_AUTOBG_MS: '0' });
  const r = await t.run('shell', { command: 'sleep 1; echo fg' });
  assert.match(JSON.stringify(r), /fg/);
});
