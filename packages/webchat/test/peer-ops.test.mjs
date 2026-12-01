// peer-ops.js: an id this store lacks is found on a peer (by its conversation id or its runner session id), run here when the peer names a chat
// this store also holds, sent on to the peer otherwise, and never forwarded twice (hop). 2026-11-30: a handoff to the team host's session id of a
// chat that lived here as another id answered "no conversation".
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { locateConversation, forwardOp, notFound } from '../src/lib/server/peer-ops.js';

const store = (convs) => ({ conversation: (id) => convs.find((c) => c.id === id) || null, conversationBySession: (s) => convs.find((c) => c.session === s) || null });

function peers(t, answers) {
  const dir = mkdtempSync(path.join(tmpdir(), 'peer-ops-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'tok'), 'peer-token\n');
  const sent = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({ url, body, auth: init.headers.authorization });
    const a = answers(body);
    if (a instanceof Error) throw a;
    return { status: a.status || 200, text: async () => JSON.stringify(a.body || {}) };
  };
  return { runtimes: () => ({ 'pinkbot-tophat': { id: 'pinkbot-tophat', label: 'pinkbot', url: 'http://127.0.0.1:14191', tokenFile: path.join(dir, 'tok') } }), fetchImpl, sent };
}

test('a local id or local session id never asks a peer', async (t) => {
  const p = peers(t, () => { throw new Error('asked'); });
  const s = store([{ id: 'c1', session: 's1' }]);
  assert.deepEqual(await locateConversation({ store: s, id: 'c1', ...p }), { where: 'local', id: 'c1' });
  assert.deepEqual(await locateConversation({ store: s, id: 's1', ...p }), { where: 'local', id: 'c1' });
  assert.equal(p.sent.length, 0);
});

test("the peer's session id of a chat this store holds resolves to the local chat", async (t) => {
  const p = peers(t, (b) => (b.op === 'resolve' && b.id === '56212dd1' ? { body: { conversationId: 'bae96b5a' } } : { status: 404 }));
  const at = await locateConversation({ store: store([{ id: 'bae96b5a', session: '0289' }]), id: '56212dd1', ...p });
  assert.deepEqual(at, { where: 'local', id: 'bae96b5a', via: 'pinkbot-tophat' });
  assert.equal(p.sent[0].auth, 'Bearer peer-token');
  assert.equal(p.sent[0].body.hop, 1, 'the peer is told not to ask further');
});

test('a chat only the peer holds is located there; forwardOp sends the op with the peer id and names the host', async (t) => {
  const p = peers(t, (b) => (b.op === 'resolve' ? { body: { conversationId: 'p-chat' } } : { body: { ok: true, delivered: true } }));
  const at = await locateConversation({ store: store([]), id: 'p-session', ...p });
  assert.equal(at.where, 'peer');
  assert.equal(at.id, 'p-chat');
  const r = await forwardOp(at.peer, { op: 'handoff', target: at.id, text: 'x' }, { fetchImpl: p.fetchImpl });
  assert.deepEqual(r, { status: 200, body: { ok: true, delivered: true, host: 'pinkbot-tophat' } });
  assert.deepEqual(p.sent[1].body, { op: 'handoff', target: 'p-chat', text: 'x', hop: 1 });
});

test('a forwarded request (hop) is answered from this store only; an unreachable peer is named, never read as absence', async (t) => {
  const p = peers(t, () => new Error('connect ECONNREFUSED'));
  assert.deepEqual(await locateConversation({ store: store([]), id: 'x', hop: true, ...p }), { where: 'none', tried: [] });
  const at = await locateConversation({ store: store([]), id: 'x', ...p });
  assert.equal(at.where, 'none');
  assert.match(notFound('x', at.tried).error, /no conversation x on this host; asked pinkbot-tophat \(unreachable/);
});
