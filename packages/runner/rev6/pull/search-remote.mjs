#!/usr/bin/env node
// This host's side of a cross-machine search (remote-search.mjs): run the unified search over the legs this host may offer a peer and print one JSON
// line, {"remote":1,"ok":true,"host","ms","legs","fresh","hits"}. Called on the home host through a door (`door run node search-remote.mjs --b64 <request>`)
// and by the webchat's machine surface (POST /api/agent {op:'search'}), both with this instance's own env, so the stores, the access scope and the
// legs are the ones its own runner uses. Read-only; prints nothing else on stdout.
//
// request: { query, context?, scope?, asOf?, now?, exclude?, legs: ['webchat','memory','source','entities'], deadlineMs?, from?, open? }
// `open` (a ref the peer's earlier answer listed: chat:..., a memory id) returns that text instead of searching: {"remote":1,"ok":true,"text"}.
import { hostname } from 'node:os';
import { pathToFileURL } from 'node:url';
import { dbFreshness } from './remote-search.mjs';
import { askRoot } from './prefetch.mjs';
import { startUnifiedSearch, unifiedSearch, unifyFeatures } from './unified-search.mjs';
import { memoryCli, searchDeps } from './tools.mjs';

const HIT_KEYS = ['leg', 'kind', 'ref', 'title', 'at', 'atNote', 'who', 'snippet', 'open', 'raw', 'derived', 'source', 'session', 'conv', 'cov', 'turns', 'lastAt', 'stale', 'entity', 'score'];
const slim = (h) => Object.fromEntries(HIT_KEYS.filter((k) => h[k] !== undefined && h[k] !== null).map((k) => [k, k === 'snippet' ? String(h[k]).slice(0, 400) : h[k]]));

/** The deps for the legs a peer may be offered: the legs not named are absent, the web and the pre-search linker never run for a peer, and no peer search starts another. */
export function peerDeps(request, { env = process.env, base = searchDeps({ env }) } = {}) {
  const legs = new Set(request.legs?.length ? request.legs : ['memory']);
  const features = unifyFeatures(env);
  features.delete('remote'); features.delete('web'); features.delete('link');
  if (!legs.has('webchat')) features.delete('webchat');
  return {
    ...base, features, keepAll: true, now: request.now || new Date().toISOString(), asOf: request.asOf || null, exclude: request.exclude || [],
    memorySearch: legs.has('memory') ? base.memorySearch : null, sourceSearch: legs.has('source') ? base.sourceSearch : null, entityLookup: legs.has('entities') ? base.entityLookup : null,
    webSearch: null, linkPeople: null, remotePeers: [], sourcePartialMs: 0,
  };
}

export async function answer(request, { env = process.env, deps = null, started = Date.now() } = {}) {
  const host = String(env.TOPHAT_DEVICE || hostname());
  const base = searchDeps({ env, memoryRead: (r) => memoryCli('read', { kind: r.kind, id: r.id, as_of: new Date().toISOString() }, { env }) });
  if (request.open) {
    const text = await unifiedSearch({ open: String(request.open) }, { ...base, env });
    return { remote: 1, ok: true, host, ms: Date.now() - started, text: String(text.text ?? text).slice(0, 30000) };
  }
  const query = String(request.query || '').trim();
  if (!query) return { remote: 1, ok: false, host, error: 'no query' };
  const d = deps || peerDeps(request, { env, base });
  // The source leg's own bound is the request's deadline less what has passed, so a slow corpus is reported as timed out and the rest still comes back.
  const bound = Math.max(800, (Number(request.deadlineMs) || 7000) - 300);
  const penv = { ...env, TOPHAT_REV6_UNIFY_SOURCE_MS: String(bound) };
  const r = await startUnifiedSearch({ query, context: request.context || '', scope: request.scope === 'web' ? 'personal' : request.scope || 'personal', limit: 25 }, { ...d, env: penv }).done;
  const hits = (r.allHits || r.hits || []).slice(0, 30).map(slim);
  return { remote: 1, ok: true, host, ms: Date.now() - started, legs: r.legs.map((l) => ({ name: l.name, ok: l.ok !== false && !l.skipped, ms: l.ms, n: l.n ?? 0, ...(l.err ? { err: l.err } : {}), ...(l.timeout ? { timeout: true } : {}) })), fresh: dbFreshness(env), root: askRoot(env), hits };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const started = Date.now();
  // the search runs on unref'd worker threads and timers, so with no stdin open nothing else holds the loop: an await left pending exits 13
  setInterval(() => {}, 1000);
  try {
    const i = process.argv.indexOf('--b64');
    const raw = i >= 0 ? Buffer.from(process.argv[i + 1] || '', 'base64').toString('utf8') : await new Promise((res) => { let s = ''; process.stdin.on('data', (c) => { s += c; }); process.stdin.on('end', () => res(s)); });
    const out = await answer(JSON.parse(raw), { started });
    process.stdout.write(`${JSON.stringify(out)}\n`);
    process.exit(0);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ remote: 1, ok: false, error: String(error?.message || error).slice(0, 300) })}\n`);
    process.exit(0);
  }
}
