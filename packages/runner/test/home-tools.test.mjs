// A chat on a team host whose turn carries a door is offered the home host's mail and messages tools, and a call runs the home host's own tool
// executor through the door. The fake door runs the command on this machine, as the real one does on the home host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createTools } from '../rev6/pull/tools.mjs';
import { openLedger } from '../rev6/pull/ledger.mjs';
import { HOME_TOOL_NAMES, homeCommand, parseHome } from '../rev6/pull/home-tools.mjs';

const stubs = { cua: () => ({ specs: [], ready: async () => {}, prompt: () => null, run: async () => ({ content: '', isError: true }), close() {} }), tabs: () => ({ around: (f) => f() }) };
const runtime = resolve(import.meta.dirname, '..');

function setup({ withDoor = true, env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'home-tools-'));
  const tool = join(dir, 'door');
  // what the home host's door env carries: its runtime dir, state dir and mail accounts (a fake account whose grant files are missing)
  const homeEnv = { TOPHAT_RUNTIME_DIR: runtime, TOPHAT_STATE_DIR: join(dir, 'home-state'), TOPHAT_RUNNER_MAIL_ACCOUNTS: JSON.stringify({ fake: { dir: join(dir, 'no-grant'), email: 'x@example.com' } }) };
  const exports = Object.entries(homeEnv).map(([k, v]) => `export ${k}='${v}'`).join('\n');
  writeFileSync(tool, `#!/bin/bash\n${exports}\n[ "$1" = run ] && exec bash -c "$2"\n`, { mode: 0o755 }); chmodSync(tool, 0o755);
  const notice = `[Automated event from albot-mac2: this turn has a door into albot-mac2, as his user. Tool: ${tool} (\`${tool} help\`) door grant abc123]`;
  const t = createTools({ db: openLedger(':memory:').db, sessionId: 's1', cwd: dir, roots: [dir], env: { HOME: dir, TOPHAT_STATE_DIR: dir, PATH: process.env.PATH, ...env }, factories: stubs, door: () => (withDoor ? { grant: 'abc123', notice } : null) });
  return { t, homeEnv, dir };
}
const names = (t) => t.specs.map((s) => s.name);

test('no door: no home tools are offered and a call is refused', async () => {
  const { t } = setup({ withDoor: false });
  for (const n of HOME_TOOL_NAMES) assert.ok(!names(t).includes(n), n);
  const r = await t.run('mail_search', { account: 'fake', query: 'x' });
  assert.equal(r.isError, true);
});

test('a door: the home tools appear with their own schemas', () => {
  const { t } = setup();
  for (const n of HOME_TOOL_NAMES) assert.ok(names(t).includes(n), n);
  const send = t.specs.find((s) => s.name === 'mail_send');
  assert.deepEqual(send.input_schema.required.slice(0, 2), ['account', 'to']);
});

test('TOPHAT_REV6_HOME_TOOLS=0 turns them off', () => {
  const { t } = setup({ env: { TOPHAT_REV6_HOME_TOOLS: '0' } });
  assert.ok(!names(t).includes('mail_search'));
});

test('a call runs the home host executor: its real mail tool answers (its own source-policy refusal comes back)', async () => {
  const { t } = setup();
  const r = await t.run('mail_search', { account: 'fake', query: 'in:inbox' });
  assert.equal(r.isError, true);
  assert.match(JSON.stringify(r.content), /no allow policy for gmail-fake/);
  const unknown = await t.run('mail_search', { account: 'nope', query: 'x' });
  assert.match(JSON.stringify(unknown.content), /unknown mail account/);
});

test('the home runner refuses a tool that is not a home tool', async () => {
  const { homeEnv } = setup();
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('bash', ['-c', homeCommand('shell', { command: 'echo hi' })], { env: { ...process.env, ...homeEnv }, encoding: 'utf8' });
  const out = parseHome(r.stdout);
  assert.equal(out.ok, false);
  assert.match(out.error, /not a home tool/);
});
