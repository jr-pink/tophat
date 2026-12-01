// The other machine as one more leg of the unified search.
//
// Why: a chat that runs on pinkbot sees only pinkbot's stores, and a chat on this Mac sees only the Mac's, with nothing in the block saying so
// ("repo not on this machine", "no ssh config for vance", a note that sat on the other host: the wrong-machine family, 17 of the 47
// never-searched incidents of 2026-11-22). Here a peer host answers the same query with its own legs and the answer joins the local fusion;
// the block says which hosts answered, which timed out, and how fresh each one's store is.
//
// Peers and how they are reached (only ever the owner's own machines):
//   door  a chat that runs on a team host (pinkbot) while its owner is on his home host carries a door grant (door-tag.mjs). The home host is
//         searched through that door: `<door tool> run <search-remote.mjs ...>`, which runs as his user on the home host with its env. No door,
//         no peer: a member's chat on the team host never reaches his home host.
//   http  a home host reaches each configured peer's machine surface (hosts.json url + tokenFile, `POST /api/agent {op:'search'}`); the peer
//         answers with the legs its own instance allows (memory and entities; never its webchat transcripts, which hold other members' chats).
//
// A peer leg is a leg like the others (unified-search.mjs): its own wall-clock bound, not one of the fast legs, so it never holds up the first
// block; a failure or timeout is reported as unknown, never as empty.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

export const REMOTE_MS = Number(process.env.TOPHAT_REV6_REMOTE_MS) || 9000;
/** What a peer may be asked to search: the home host over the door answers with everything of his; a team host with its memory only. */
export const DOOR_LEGS = Object.freeze(['webchat', 'memory', 'source', 'entities']);
export const HTTP_LEGS = Object.freeze(['memory', 'entities']);

const expandHome = (p) => String(p || '').replace(/^~(?=\/|$)/u, process.env.HOME || homedir());

/** The door a text or a stored turn names, as a peer: { id, label, kind: 'door', tool, legs } or null. `door` is door-tag.mjs doorOf()'s { grant, notice }. */
export function doorPeer(door) {
  const notice = door?.notice;
  if (!notice) return null;
  const tool = /\bTool: (\S+)/u.exec(notice)?.[1];
  if (!tool) return null;
  const label = (/Automated event from ([^:\]]+):/u.exec(notice)?.[1] || 'his home host').trim();
  return { id: label.replace(/\s+/gu, '-'), label, kind: 'door', tool: expandHome(tool), grant: door.grant, legs: [...DOOR_LEGS] };
}

/** hosts.json of this instance's webchat (hosts.js): the peers a home host can ask, { id, label, kind: 'http', url, tokenFile, legs }. */
export function httpPeers(env = process.env) {
  if (env.TOPHAT_REV6_REMOTE_HTTP === '0') return [];
  const file = env.TOPHAT_REMOTE_HOSTS_FILE || join(env.TOPHAT_WEBCHAT_STORE_DIR || join(env.TOPHAT_STATE_DIR || join(env.HOME || homedir(), '.local', 'state', 'tophat'), 'webchat'), 'hosts.json');
  let all;
  try { all = JSON.parse(readFileSync(file, 'utf8')) || {}; } catch { return []; }
  const self = String(env.TOPHAT_DEVICE || '');
  const out = [];
  for (const [id, v] of Object.entries(all)) {
    if (!v || id === self || !v.url || !v.tokenFile || v.search === false) continue;
    out.push({ id, label: String(v.label || id), kind: 'http', url: String(v.url).replace(/\/+$/u, ''), tokenFile: String(v.tokenFile), legs: [...HTTP_LEGS] });
  }
  return out;
}

/** The peers one turn searches. `door` is the turn's door; a turn that carries one is on a team host and searches its home host. */
export function remotePeers({ env = process.env, door = null } = {}) {
  if (env.TOPHAT_REV6_REMOTE === '0') return [];
  const viaDoor = doorPeer(door);
  return viaDoor ? [viaDoor] : httpPeers(env);
}

const b64 = (o) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');

/** The shell line that runs one of this package's rev6/pull scripts on the home host through the door, with a base64 JSON argument. */
export const doorScript = (script, payload) => `exec "\${TOPHAT_RUNNER_NODE:-$(command -v node || ls -d "$HOME"/.local/opt/node-*/bin/node | tail -1)}" --no-warnings "$TOPHAT_RUNTIME_DIR/rev6/pull/${script}" --b64 ${b64(payload)}`;

function runDoor(peer, request, { timeoutMs, env }) {
  return doorRun(peer, doorScript('search-remote.mjs', request), { timeoutMs, env });
}

/** Runs `cmd` on the home host through the turn's door (`<door tool> run <cmd>`): resolves its stdout, rejects on a timeout or a non-zero exit. */
export function doorRun(peer, cmd, { timeoutMs = REMOTE_MS, env = process.env } = {}) {
  return new Promise((done, fail) => {
    if (!existsSync(peer.tool)) return fail(new Error(`no door tool at ${peer.tool}`));
    const child = spawn(peer.tool, ['run', cmd], { env: { ...env, DOOR_WAIT: '4', DOOR_TIMEOUT: String(Math.max(2, Math.ceil(timeoutMs / 1000))) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } fail(Object.assign(new Error(`door answered nothing in ${timeoutMs} ms`), { timeout: true })); }, timeoutMs);
    timer.unref?.();
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); fail(e); });
    child.on('close', (code) => { clearTimeout(timer); code === 0 ? done(out) : fail(new Error(`door run exited ${code}: ${(err || out).trim().split('\n').pop().slice(0, 200)}`)); });
  });
}

async function runHttp(peer, request, { timeoutMs, fetchImpl = fetch }) {
  const token = readFileSync(peer.tokenFile, 'utf8').trim();
  const res = await fetchImpl(`${peer.url}/api/agent`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ op: 'search', request }), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${peer.label} answered HTTP ${res.status}`);
  return res.text();
}

/** Parse the one JSON line search-remote.mjs prints (anything before it, such as a warning, is ignored). */
export function parseAnswer(text) {
  const line = String(text || '').split('\n').reverse().find((l) => l.startsWith('{"remote"'));
  if (!line) throw new Error('the peer answered no search result');
  const r = JSON.parse(line);
  if (!r.ok) throw new Error(r.error || 'the peer search failed');
  return r;
}

/**
 * One search of one peer: resolves { host, ms, legs: [{name, ok, ms, n, err}], fresh, hits } or rejects (timeout, no door, refused). `request` is
 * { query, context, scope, asOf, now, exclude, open? }; the peer's own policy (legs) is applied here for a door and on the peer for http.
 */
export async function askPeer(peer, request, { timeoutMs = REMOTE_MS, env = process.env, fetchImpl } = {}) {
  const req = { ...request, legs: peer.legs, deadlineMs: Math.max(1500, timeoutMs - 1500), from: String(env.TOPHAT_DEVICE || '') };
  const raw = peer.kind === 'door' ? await runDoor(peer, req, { timeoutMs, env }) : await runHttp(peer, req, { timeoutMs, fetchImpl });
  return parseAnswer(raw);
}

// ---- this host's own freshness, for the hosts line ------------------------------------------------------------------------------------

/**
 * { intake, consolidation } of this host's memory store: the newest batch received (any kind) and the newest consolidation (kind push, or an intake derive batch), read straight from
 * the store read-only (about 80 ms on the 17 GB file; `memory status` counts every table and takes 4 to 5 s, which no search can wait for). Null when the store is unreadable.
 */
export function dbFreshness(env = process.env) {
  const path = env.TOPHAT_RUNNER_DB;
  if (!path || !existsSync(path)) return null;
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 1500');
    const last = db.prepare('SELECT MAX(received_at) AS at FROM batches').get()?.at || null;
    // the same definition as the store's own status (push/store.mjs CONSOLIDATION): the heartbeat plane's 'push' batches and an intake instance's derive batches
    const push = db.prepare("SELECT MAX(received_at) AS at FROM batches WHERE kind = 'push' OR (kind = 'apply' AND id LIKE 'push-%')").get()?.at || null;
    return { intake: last, consolidation: push };
  } catch { return null; } finally { try { db?.close(); } catch { /* read-only handle */ } }
}

const fresh = { value: null, at: -Infinity };
/** This host's freshness, cached one minute (the store is re-read at most that often). */
export function selfFreshness(env = process.env, { now = Date.now, read = dbFreshness } = {}) {
  if (now() - fresh.at > 60_000) { fresh.at = now(); fresh.value = read(env); }
  return fresh.value;
}
export function resetSelfFreshness() { fresh.value = null; fresh.at = -Infinity; }
