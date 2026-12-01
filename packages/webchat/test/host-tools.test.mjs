// Stateful tool sharing: the door server keeps one tool session per chat (host-tools.js, POST /tool); the team host's runner reaches it through the
// installed `door tool` verb (home-tools.mjs), so a browser lease made by one call is there for the next. Fake driver: no browser, no credentials.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGrantBook } from '../src/lib/server/host-grant.js';
import { createHostDoors, doorScript } from '../src/lib/server/host-door.js';
import { createHostTools } from '../src/lib/server/host-tools.js';
import { createTools } from '../../runner/rev6/pull/tools.mjs';
import { openLedger } from '../../runner/rev6/pull/ledger.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SECRET = 'hunter2-typed-text';
const ok = (o) => ({ content: JSON.stringify(o), isError: false });
const bad = (o) => ({ content: JSON.stringify(o), isError: true });

/** The home host's tool session, faked: leases live in this closure, so state kept between calls is observable. */
function fakeMake(log) {
  return ({ chatId }) => {
    const leases = new Map(); let n = 0;
    log.made.push(chatId);
    return {
      async run(name, input) {
        log.calls.push(name);
        if (name === 'browser_acquire') { const lease = `L${(n += 1)}`; leases.set(lease, { url: '' }); return ok({ lease }); }
        const l = leases.get(input.lease);
        if (!l) return bad({ error: `no such lease ${input.lease}` });
        if (name === 'browser_navigate') { l.url = input.url; return ok({ ok: true, url: l.url }); }
        if (name === 'browser_read') return ok({ url: l.url });
        if (name === 'browser_type') return ok({ ok: true });
        if (name === 'browser_release') { leases.delete(input.lease); return ok({ ok: true }); }
        return bad({ error: 'unhandled in the fake' });
      },
      async closeBrowser() { log.closed.push(chatId); },
    };
  };
}

async function setup(t, { toolHost = undefined } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'host-tools-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'chat'); mkdirSync(root);
  const log = { made: [], calls: [], closed: [] };
  const host = toolHost === undefined ? createHostTools({ make: fakeMake(log) }) : toolHost;
  const doors = createHostDoors({ grants: createGrantBook(), cwdOf: () => root, logPath: join(dir, 'door.jsonl'), log: () => {}, tunnel: false, toolHost: host, pollMs: 50 });
  t.after(() => doors.suspend());
  await doors.open('c1', 'peer', { ssh: 'team' }, { agent: async () => ({ known: false, live: false, grant: '' }) });
  const e = doors.endpoint('c1'), [{ grant }] = doors.active();
  // the team host's side: the installed door tool, its key and its port (what installScript writes there)
  const tooldir = join(dir, 'team', '.tophat-doors', 'c1'); mkdirSync(tooldir, { recursive: true });
  const tool = join(tooldir, 'door');
  writeFileSync(tool, doorScript({ home: 'albot-mac2', root })); chmodSync(tool, 0o755);
  writeFileSync(join(tooldir, 'auth'), `Authorization: Bearer ${e.key}\n`); writeFileSync(join(tooldir, 'port'), String(e.port));
  const notice = `[Automated event from albot-mac2: this turn has a door into albot-mac2, as his user. Tool: ${tool} (\`${tool} help\`) door grant ${grant}]`;
  const stubs = { cua: () => ({ specs: [], ready: async () => {}, prompt: () => null, run: async () => ({ content: '', isError: true }), close() {} }), tabs: () => ({ around: (f) => f() }) };
  const tools = createTools({ db: openLedger(':memory:').db, sessionId: 's1', cwd: dir, roots: [dir], env: { HOME: dir, TOPHAT_STATE_DIR: dir, PATH: process.env.PATH }, factories: stubs, door: () => ({ grant, notice }) });
  return { dir, root, log, host, doors, e, grant, tool, tools, logPath: join(dir, 'door.jsonl') };
}
const names = (tools) => tools.specs.map((s) => s.name);

test('the team host is offered the home browser, credential and document tools', async (t) => {
  const s = await setup(t);
  for (const n of ['browser_acquire', 'browser_navigate', 'credential_fill_login', 'credential_list', 'home_read_document', 'mail_search', 'messages_recent']) assert.ok(names(s.tools).includes(n), n);
});

test('a browser lease made by one call is there for the next, through the real door tool', async (t) => {
  const s = await setup(t);
  const a = await s.tools.run('browser_acquire', {});
  assert.equal(a.isError, false, String(a.content));
  const lease = JSON.parse(a.content).lease;
  assert.equal(lease, 'L1');
  const nav = await s.tools.run('browser_navigate', { lease, url: 'https://example.com/' });
  assert.equal(nav.isError, false, String(nav.content));
  const read = await s.tools.run('browser_read', { lease });
  assert.equal(JSON.parse(read.content).url, 'https://example.com/');
  assert.deepEqual(s.log.made, ['c1'], 'one session served all the calls');
  const miss = await s.tools.run('browser_read', { lease: 'nope' });
  assert.equal(miss.isError, true);
  assert.match(JSON.stringify(miss.content), /no such lease/);
});

test('typed text goes in no argv and in no log line', async (t) => {
  const s = await setup(t);
  const lease = JSON.parse((await s.tools.run('browser_acquire', {})).content).lease;
  const r = await s.tools.run('browser_type', { lease, selector: '#pw', text: SECRET });
  assert.equal(r.isError, false);
  await sleep(50);
  const lines = readFileSync(s.logPath, 'utf8');
  assert.ok(!lines.includes(SECRET), 'the call log carries the keys, not the values');
  const typed = lines.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((l) => l.tool === 'browser_type');
  assert.deepEqual(typed.inputKeys.sort(), ['lease', 'selector', 'text']);
  assert.equal(typed.op, 'tool');
});

test('the session is released when the chat\'s last grant closes', async (t) => {
  const s = await setup(t);
  await s.tools.run('browser_acquire', {});
  assert.ok(s.host.has('c1'));
  s.doors.close('c1', 'test');
  await sleep(50);
  assert.deepEqual(s.log.closed, ['c1']);
  assert.ok(!s.host.has('c1'));
});

test('a tool the door does not serve is refused, and a wrong key too', async (t) => {
  const s = await setup(t);
  const r = await fetch(`http://127.0.0.1:${s.e.port}/tool`, { method: 'POST', headers: { authorization: `Bearer ${s.e.key}` }, body: JSON.stringify({ tool: 'shell', input: { command: 'id' } }) });
  assert.equal(r.status, 403);
  const wrongKey = await fetch(`http://127.0.0.1:${s.e.port}/tool`, { method: 'POST', headers: { authorization: 'Bearer nope' }, body: '{}' });
  assert.equal(wrongKey.status, 401);
});

test('a door with no tool host answers 404 and the stateful tools say so', async (t) => {
  const s = await setup(t, { toolHost: null });
  const r = await fetch(`http://127.0.0.1:${s.e.port}/tool`, { method: 'POST', headers: { authorization: `Bearer ${s.e.key}` }, body: JSON.stringify({ tool: 'browser_acquire', input: {} }) });
  assert.equal(r.status, 404);
  const b = await s.tools.run('browser_acquire', {});
  assert.equal(b.isError, true);
  assert.match(JSON.stringify(b.content), /no stateful tool endpoint/);
});
