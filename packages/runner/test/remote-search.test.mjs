// The other machine as a leg of the unified search: the door peer, the hosts.json peers, one leg per peer with its own clock, the hosts line
// (answered, timed out, freshness), the refs and opens that work from here, and the guarantee that a slow or dead peer never holds up the first block.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { doorOf } from '../rev6/base/door-tag.mjs';
import { doorPeer, dbFreshness, httpPeers, parseAnswer, remotePeers, resetSelfFreshness, selfFreshness } from '../rev6/pull/remote-search.mjs';
import { hostsLine, remoteHits, remoteOpen, startUnifiedSearch, unifiedSearch } from '../rev6/pull/unified-search.mjs';
import { peerDeps } from '../rev6/pull/search-remote.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'remote-search-'));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

const NOTICE = '[Automated event from albot-mac2: this turn has a door into albot-mac2, as his user: run commands. Tool: /Users/pinkbot/.tophat-doors/chat-1/door (`/Users/pinkbot/.tophat-doors/chat-1/door help`). Commands start in /Users/x. door grant g7f3]';
const door = () => doorOf(`do the thing\n${NOTICE}`);
const NOW = '2026-11-27T22:00:00.000Z';
const memHit = (id, snippet, at = '2026-11-20T10:00:00.000Z') => ({ kind: 'raw', id, source: 'webchat', thread: 's1', occurred_at: at, role: 'owner', snippet });
const base = (extra = {}) => ({ env: { TOPHAT_REV6_UNIFY: 'all' }, now: NOW, selfLabel: 'pinkbot', webchatRun: async (asks) => asks.map(() => ({ hits: [] })), memorySearch: async () => ({ hits: [memHit('r_aaaaaaaa11', 'local note about the vance clock')] }), ...extra });
const peer = { id: 'albot-mac2', label: 'albot-mac2', kind: 'door', tool: '/Users/pinkbot/.tophat-doors/chat-1/door', legs: ['webchat', 'memory', 'source', 'entities'] };

test('a door in the turn makes his home host the one peer, over the door, with every leg', () => {
  const p = doorPeer(door());
  assert.equal(p.kind, 'door');
  assert.equal(p.id, 'albot-mac2');
  assert.equal(p.tool, '/Users/pinkbot/.tophat-doors/chat-1/door');
  assert.deepEqual(p.legs, ['webchat', 'memory', 'source', 'entities']);
  assert.deepEqual(remotePeers({ env: {}, door: door() }).map((x) => x.id), ['albot-mac2']);
  assert.equal(doorPeer(null), null);
});

test('without a door a team host searches no peer: a member chat never reaches his home host', () => {
  const dir = join(tmp, 'noh'); mkdirSync(dir, { recursive: true });
  // no hosts.json: nothing; and a door-less chat on a host whose hosts.json lists peers uses them only as http peers (memory and entities)
  assert.deepEqual(remotePeers({ env: { TOPHAT_REMOTE_HOSTS_FILE: join(dir, 'none.json') }, door: null }), []);
});

test('hosts.json peers: only those with a url and a token, not this device, search not switched off; http peers offer memory and entities only', () => {
  const file = join(tmp, 'hosts.json');
  writeFileSync(file, JSON.stringify({ 'pinkbot-tophat': { label: 'pinkbot', url: 'http://127.0.0.1:14191/', tokenFile: '/t' }, 'albot-mac2': { url: 'http://x', tokenFile: '/t' }, 'pinkbot-jrpink': { at: 'x' }, off: { url: 'http://y', tokenFile: '/t', search: false } }));
  const peers = httpPeers({ TOPHAT_REMOTE_HOSTS_FILE: file, TOPHAT_DEVICE: 'albot-mac2' });
  assert.deepEqual(peers.map((p) => p.id), ['pinkbot-tophat']);
  assert.deepEqual(peers[0].legs, ['memory', 'entities']);
  assert.equal(peers[0].url, 'http://127.0.0.1:14191');
  assert.deepEqual(httpPeers({ TOPHAT_REMOTE_HOSTS_FILE: file, TOPHAT_REV6_REMOTE_HTTP: '0' }), []);
});

test('peerDeps: the legs not offered are absent, and a peer search never searches the web, links people or asks a peer', () => {
  const b = { env: {}, memorySearch: () => 1, sourceSearch: () => 1, entityLookup: () => 1, webSearch: () => 1, linkPeople: () => 1, remotePeers: [peer], remoteSearch: () => 1 };
  const d = peerDeps({ legs: ['memory'] }, { env: {}, base: b });
  assert.ok(d.memorySearch); assert.equal(d.sourceSearch, null); assert.equal(d.entityLookup, null); assert.equal(d.webSearch, null); assert.equal(d.linkPeople, null);
  assert.deepEqual(d.remotePeers, []);
  assert.equal(d.features.has('webchat'), false); assert.equal(d.features.has('remote'), false);
  assert.equal(peerDeps({ legs: ['webchat', 'memory'] }, { env: {}, base: b }).features.has('webchat'), true);
});

test('a peer answer joins the fusion: tagged with its host, refs and opens that work from here, memory ids deduped against the local copy', async () => {
  const answer = { ok: true, host: 'albot-mac2', root: '/Users/x/albot2', fresh: { intake: '2026-11-27T21:50:00.000Z', consolidation: '2026-11-27T21:40:00.000Z' }, legs: [{ name: 'memory', ok: true, ms: 40, n: 1 }, { name: 'source', ok: true, ms: 900, n: 1 }, { name: 'webchat', ok: true, ms: 30, n: 1 }],
    hits: [
      { leg: 'memory', kind: 'memory raw', ref: 'r_aaaaaaaa11', title: 'webchat | x', at: '2026-11-20T10:00:00.000Z', snippet: 'local note about the vance clock', open: 'memory_read raw r_aaaaaaaa11', raw: true, source: 'webchat', cov: 0.9 },
      { leg: 'source', kind: 'documents', ref: 'notes/vance.md', title: 'vance.md', at: '2026-11-25T10:00:00.000Z', snippet: 'vance route goes through the pinkbot jump host then 10.8.0.4', open: "rg -n -F -m 3 'vance route' notes/vance.md", source: 'documents', cov: 0.9 },
      { leg: 'webchat', kind: 'chat', ref: 'chat:abc#12', title: 'vance route chat', at: '2026-11-24T10:00:00.000Z', who: 'owner', snippet: 'vance clock is on the mac', cov: 0.9 },
    ] };
  const asked = [];
  const r = await unifiedSearch({ query: 'vance route ssh' }, base({ exclude: ['conv-1', 'sess-1'], remotePeers: [peer], remoteSearch: async (p, req) => { asked.push([p.id, req.query, req.scope, req.exclude]); return answer; } }));
  assert.equal(asked.length, 1);
  assert.equal(asked[0][0], 'albot-mac2');
  assert.deepEqual(asked[0][3], ['conv-1', 'sess-1'], 'the peer leaves out this very conversation');
  const refs = r.hits.map((h) => h.ref);
  assert.ok(refs.includes('@albot-mac2:notes/vance.md'), refs.join());
  assert.ok(refs.includes('@albot-mac2:chat:abc#12'));
  assert.equal(refs.filter((x) => /r_aaaaaaaa11/u.test(x)).length, 1, 'the same record held on both hosts is listed once');
  assert.match(r.text, /hosts: pinkbot \(this host; /u);
  assert.match(r.text, /albot-mac2 answered in \d+ ms \(memory 1, source 1, webchat 1; last intake /u);
  assert.match(r.text, /search \{open: "@albot-mac2:chat:abc#12"\}/u);
  assert.match(r.text, /\[on albot-mac2\] DOOR_CWD=\/Users\/x\/albot2 \/Users\/pinkbot\/\.tophat-doors\/chat-1\/door run "rg -n -F -m 3 'vance route' notes\/vance\.md"/u);
  assert.ok(r.legs.some((l) => l.name === 'remote:albot-mac2' && l.ok));
});

test('a peer that times out is reported as unknown, the other legs still answer, and the first block does not wait for it', async () => {
  let release;
  const keep = setTimeout(() => {}, 5000); // the leg's own timer is unref'd, as in the runner
  const never = new Promise((res) => { release = res; });
  const run = startUnifiedSearch({ query: 'vance route ssh' }, base({ env: { TOPHAT_REV6_UNIFY: 'all', TOPHAT_REV6_REMOTE_MS: '300' }, remotePeers: [peer], remoteSearch: () => never }));
  const t0 = Date.now();
  await run.fast;
  assert.ok(Date.now() - t0 < 250, `the fast legs settled in ${Date.now() - t0} ms, not behind the peer`);
  const snap = run.snapshot();
  assert.ok(snap && !snap.complete, 'a partial block is available while the peer is still out');
  assert.deepEqual(snap.pending, ['remote:albot-mac2']);
  assert.match(snap.text, /albot-mac2 still answering/u);
  const full = await run.done;
  release(); clearTimeout(keep);
  assert.match(full.text, /albot-mac2 TIMED OUT after \d+ ms; everything only it holds is unknown for this query, not empty/u);
  assert.match(full.text, /remote:albot-mac2 leg timed out/u);
  assert.ok(full.hits.some((h) => h.ref === 'r_aaaaaaaa11'), 'the local answer is still there');
});

test('a refused or dead peer is a failed leg with its reason, never an empty one', async () => {
  const r = await unifiedSearch({ query: 'vance route ssh' }, base({ remotePeers: [peer], remoteSearch: async () => { throw new Error('door run exited 125: no door into albot-mac2 is reachable right now'); } }));
  assert.match(r.text, /albot-mac2 FAILED \(door run exited 125: no door into albot-mac2 is reachable right now\)/u);
  assert.match(r.text, /remote:albot-mac2 leg failed/u);
});

test('the remote piece can be switched off: no peer is asked', async () => {
  let asked = 0;
  const r = await unifiedSearch({ query: 'vance route ssh' }, base({ env: { TOPHAT_REV6_UNIFY: 'all,-remote' }, remotePeers: [peer], remoteSearch: async () => { asked++; return { ok: true, hits: [], legs: [] }; } }));
  assert.equal(asked, 0);
  assert.doesNotMatch(r.text, /hosts:/u);
});

test('opening @host:ref goes to that host; an unknown host or a dead one is said plainly', async () => {
  const seen = [];
  const out = await unifiedSearch({ open: '@albot-mac2:chat:abc#12' }, { env: {}, remotePeers: [peer], remoteOpen: async (p, ref) => { seen.push([p.id, ref]); return 'chat "vance route chat" ...'; } });
  assert.deepEqual(seen, [['albot-mac2', 'chat:abc#12']]);
  assert.match(out.text, /vance route chat/u);
  assert.match((await unifiedSearch({ open: '@nowhere:chat:x#1' }, { env: {}, remotePeers: [peer], remoteOpen: async () => '' })).text, /no reachable host named nowhere/u);
  assert.match((await unifiedSearch({ open: '@albot-mac2:chat:x#1' }, { env: {}, remotePeers: [peer], remoteOpen: async () => { throw new Error('door answered nothing in 20000 ms'); } })).text, /albot-mac2 did not answer \(door answered nothing/u);
});

test('remoteOpen: chats and memory ids open through @host, files through the door tool', () => {
  assert.equal(remoteOpen({ leg: 'webchat', kind: 'chat', ref: 'chat:a#1' }, peer, null), 'search {open: "@albot-mac2:chat:a#1"}');
  assert.equal(remoteOpen({ leg: 'memory', kind: 'memory raw', ref: 'webchat/s/1', open: 'memory_read raw webchat/s/1' }, peer, null), 'search {open: "@albot-mac2:webchat/s/1"}');
  assert.equal(remoteOpen({ leg: 'source', kind: 'documents', ref: '/a/b.md', open: 'read_file /a/b.md' }, peer, '/r'), '[on albot-mac2] /Users/pinkbot/.tophat-doors/chat-1/door cat /a/b.md');
  assert.equal(remoteHits({ hits: [{ leg: 'source', kind: 'x', ref: 'p', open: 'o' }] }, { ...peer, kind: 'http' })[0].open, '[on albot-mac2] o');
});

test('parseAnswer reads the one JSON line and says what failed', () => {
  assert.equal(parseAnswer('warning\n{"remote":1,"ok":true,"hits":[]}\n').ok, true);
  assert.throws(() => parseAnswer('{"remote":1,"ok":false,"error":"no query"}'), /no query/u);
  assert.throws(() => parseAnswer('garbage'), /no search result/u);
});

test('freshness: the newest batch and the newest consolidation of the store, cached a minute, null for a missing store', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const path = join(tmp, 'm.sqlite');
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE batches (id TEXT, kind TEXT, received_at TEXT)');
  db.prepare('INSERT INTO batches VALUES (?,?,?)').run('a', 'push', '2026-11-27T10:00:00.000Z');
  db.prepare('INSERT INTO batches VALUES (?,?,?)').run('b', 'context', '2026-11-27T11:00:00.000Z');
  // an intake instance's derive batch is a consolidation; a hand-written memory_apply batch is not
  db.prepare('INSERT INTO batches VALUES (?,?,?)').run('push-pinkmatter-intake-webchat/x-3', 'apply', '2026-11-27T10:30:00.000Z');
  db.prepare('INSERT INTO batches VALUES (?,?,?)').run('alias-restore-1', 'apply', '2026-11-27T10:45:00.000Z');
  db.close();
  assert.deepEqual(dbFreshness({ TOPHAT_RUNNER_DB: path }), { intake: '2026-11-27T11:00:00.000Z', consolidation: '2026-11-27T10:30:00.000Z' });
  assert.equal(dbFreshness({ TOPHAT_RUNNER_DB: join(tmp, 'none.sqlite') }), null);
  resetSelfFreshness();
  let reads = 0, t = 0;
  const read = () => { reads++; return { intake: 'x' }; };
  selfFreshness({}, { now: () => t, read }); selfFreshness({}, { now: () => t + 1000, read });
  assert.equal(reads, 1);
  selfFreshness({}, { now: () => t + 61_000, read });
  assert.equal(reads, 2);
  resetSelfFreshness();
});

test('hostsLine: the host itself, an answered peer with its legs and freshness, a failed one, a timed-out one', () => {
  const legs = [
    { name: 'remote:a', ok: true, ms: 800, extra: { legs: [{ name: 'memory', ok: true, n: 5 }, { name: 'source', ok: false, timeout: true }], fresh: { intake: '2026-11-27T20:00:00.000Z', consolidation: null } } },
    { name: 'remote:b', ok: false, ms: 9000, timeout: true, err: 'timed out after 9000ms' },
    { name: 'remote:c', ok: false, ms: 5, err: 'refused' },
    { name: 'remote:d', pending: true, hits: [] },
  ];
  const line = hostsLine(legs, { env: {}, selfLabel: 'pinkbot', selfFresh: { intake: '2026-11-27T21:00:00.000Z' }, nowIso: NOW });
  assert.match(line, /^hosts: pinkbot \(this host; last intake /u);
  assert.match(line, /a answered in 800 ms \(memory 5, source timed out; last intake /u);
  assert.match(line, /b TIMED OUT after 9000 ms; everything only it holds is unknown/u);
  assert.match(line, /c FAILED \(refused\)/u);
  assert.match(line, /d still answering/u);
  assert.match(hostsLine([legs[3]], { env: {}, selfLabel: 'h', selfFresh: null, nowIso: NOW }), /h \(this host; freshness unknown\)/u);
});

test('search-remote.mjs as the door runs it: --b64, no stdin, one JSON line, exit 0 even when the request is empty or the stores are absent', async () => {
  const { spawnSync } = await import('node:child_process');
  const script = new URL('../rev6/pull/search-remote.mjs', import.meta.url).pathname;
  const run = (req) => spawnSync(process.execPath, ['--no-warnings', script, '--b64', Buffer.from(JSON.stringify(req)).toString('base64')], { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: tmp }, encoding: 'utf8', timeout: 20_000 });
  const empty = run({});
  assert.equal(empty.status, 0);
  assert.deepEqual(JSON.parse(empty.stdout.trim()), { remote: 1, ok: false, host: JSON.parse(empty.stdout.trim()).host, error: 'no query' });
  const none = run({ query: 'vance route', legs: ['memory'] });
  assert.equal(none.status, 0, none.stderr);
  const out = parseAnswer(none.stdout);
  assert.equal(out.ok, true);
  assert.deepEqual(out.hits, []);
});
