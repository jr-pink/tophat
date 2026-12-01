// Chat ids across hosts: where a chat an agent names lives, and the agent op sent on to the host that holds it.
//
// Why: /api/agent resolved a chat id against this host's store only. An id from a peer (search shows a peer's memory under its own
// runner session id, "webchat/<session>/<n>"; a chat started on the team host exists only there) answered "no conversation", so
// chat_handoff, archive and rename could not reach a chat the agent could plainly read through search (2026-11-30: a handoff from
// the home host to the Mantis chat named by the team host's session id 56212dd1 failed, while the same chat sat in the home store
// as bae96b5a).
//
// How: an id this store lacks is asked of each peer this host holds an address and token for (hosts.json via loadRuntimes), with
// op resolve. A peer answers the conversation id it knows the id by (its own id or its runner session id). If that conversation is
// also in this store (a chat of his hosted on the peer has the same id on both sides) the op runs here; otherwise it is sent on to
// the peer as the same op, marked `hop`, so the peer never sends it further (no loops). A peer that is down is skipped and named.
import { readFileSync } from 'node:fs';
import { loadRuntimes } from './hosts.js';

export const PEER_OP_MS = 6_000;

/** This store's conversation for a conversation id or a runner session id, or null. */
export function resolveLocal(store, id) {
  if (!id) return null;
  return store.conversation(id)?.id || store.conversationBySession?.(id)?.id || null;
}

async function post(peer, body, { fetchImpl = fetch, timeoutMs = PEER_OP_MS } = {}) {
  const token = readFileSync(peer.tokenFile, 'utf8').trim();
  const res = await fetchImpl(`${peer.url}/api/agent`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...body, hop: 1 }), signal: AbortSignal.timeout(timeoutMs) });
  let out = {};
  try { out = JSON.parse(await res.text() || '{}'); } catch { /* not json */ }
  return { status: res.status, body: out };
}

/**
 * Where `id` lives: { where: 'local', id } | { where: 'peer', peer, id } | { where: 'none', tried: [{ peer, error }] }.
 * `hop` set (the request came from a peer) means this host answers from its own store only.
 */
export async function locateConversation({ store, id, hop = false, runtimes = () => loadRuntimes(), fetchImpl = fetch, timeoutMs = PEER_OP_MS } = {}) {
  const key = String(id || '').trim();
  const here = resolveLocal(store, key);
  if (here) return { where: 'local', id: here };
  const tried = [];
  if (hop || !key) return { where: 'none', tried };
  let peers = {};
  try { peers = runtimes() || {}; } catch { peers = {}; }
  for (const peer of Object.values(peers)) {
    try {
      const r = await post(peer, { op: 'resolve', id: key }, { fetchImpl, timeoutMs });
      if (r.status === 200 && r.body?.conversationId) {
        const same = resolveLocal(store, r.body.conversationId);
        return same ? { where: 'local', id: same, via: peer.id } : { where: 'peer', peer, id: r.body.conversationId };
      }
      tried.push({ peer: peer.id, error: r.status === 404 ? 'not there' : `HTTP ${r.status}` });
    } catch (error) { tried.push({ peer: peer.id, error: `unreachable: ${error.name}` }); }
  }
  return { where: 'none', tried };
}

/** The answer for an id no host holds: names every host asked, so "no conversation" is never claimed for a host that was not reachable. */
export function notFound(id, tried = []) {
  const asked = tried.length ? `; asked ${tried.map((t) => `${t.peer} (${t.error})`).join(', ')}` : '';
  return { error: `no conversation ${id} on this host${asked}`, tried };
}

/** The op sent on to the peer that holds the chat, ids replaced by the peer's own. Resolves { status, body }. */
export async function forwardOp(peer, body, { fetchImpl = fetch, timeoutMs = PEER_OP_MS } = {}) {
  try {
    const r = await post(peer, body, { fetchImpl, timeoutMs });
    return { status: r.status, body: { ...r.body, host: peer.id } };
  } catch (error) {
    return { status: 502, body: { error: `${peer.label || peer.id} unreachable: ${error.name}: ${error.message}`, host: peer.id } };
  }
}
