// The sidebar holds still unless he writes (albot3 sidebar-order.spec): the chat he just sent to is the first row, it stays first while
// the answer streams and lands, and merely opening/reading a chat does not promote it. Real reducer, real ranking.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyState, reduceEvents } from '../src/lib/core/reducer.js';
import { CONTRACT_VERSION, SCHEMA_HASH } from '../src/lib/core/contract.js';
import { rankConversations } from '../src/lib/core/frecency.js';

let cursor = 0;
const T0 = Date.parse('2026-11-30T20:00:00Z');
const iso = (minutes) => new Date(T0 + minutes * 60_000).toISOString();
const event = (conversation, kind, minutes, content = {}) => ({
  contract_version: CONTRACT_VERSION, schema_hash: SCHEMA_HASH, event_id: `e${++cursor}`, cursor, conversation_id: conversation, kind, at: iso(minutes), content });
const sent = (c, minutes, text) => event(c, 'message.user', minutes, { text, itemId: `m${cursor + 1}` });
const order = (state, minutes) => rankConversations(state.conversations, { now: T0 + minutes * 60_000 }).map((c) => c.id);

function seeded() {
  const events = [];
  for (const [i, id] of ['seed-a', 'seed-b', 'seed-c'].entries()) {
    events.push(event(id, 'conversation.created', i, { title: id }), sent(id, i + 0.5, `hello ${id}`), event(id, 'run.completed', i + 0.8, {}));
  }
  return reduceEvents(emptyState(), events);
}

test('the chat he just sent to is the first row', () => {
  let state = seeded();
  state = reduceEvents(state, [event('fresh', 'conversation.created', 30, { title: 'fresh' }), sent('fresh', 31, 'the newest thing I am working on')]);
  assert.equal(order(state, 32)[0], 'fresh');
});

test('it stays first while the answer streams and after it lands', () => {
  let state = seeded();
  state = reduceEvents(state, [event('fresh', 'conversation.created', 30, { title: 'fresh' }), sent('fresh', 31, 'count out a long answer')]);
  for (const [at, s] of [[31.1, 'starting'], [31.5, 'running']]) {
    state = reduceEvents(state, [event('fresh', 'run.status', at, { state: s })]);
    assert.equal(order(state, at + 0.1)[0], 'fresh', `while ${s}`);
  }
  state = reduceEvents(state, [event('fresh', 'run.completed', 33, {})]);
  assert.equal(order(state, 34)[0], 'fresh', 'after it lands');
});

test('merely opening a chat does not promote it', () => {
  let state = seeded();
  const before = order(state, 40);
  const [reference, target] = before; // target is below reference
  state = reduceEvents(state, [event(target, 'conversation.opened', 41, {})]);
  const after = order(state, 42);
  assert.deepEqual(after, before, 'opening changed the order');
  assert.ok(after.indexOf(reference) < after.indexOf(target));
});

test('opening does not move activeAt, only sending does', () => {
  let state = seeded();
  const was = state.conversations['seed-a'].activeAt;
  state = reduceEvents(state, [event('seed-a', 'conversation.opened', 50, {})]);
  assert.equal(state.conversations['seed-a'].activeAt, was);
  state = reduceEvents(state, [sent('seed-a', 51, 'now I write')]);
  assert.equal(state.conversations['seed-a'].activeAt, iso(51));
});
