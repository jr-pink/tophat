// Pins for two earlier findings, both verified present in tophat on 2026-11-30:
//  01MGTHEFOLDBUDGETCOUNTSITEMS...: the reducer's per-conversation `seen` set grows one id per event while foldedItemCount stays at the
//    row count, so the budget has to count events too (session.js / engine/core.js EVENT_BUDGET) and evictConversations has to drop the ids.
//  01MDACORRECTIONTHATFIRESITSOWNREAD... and 01MCTHEBANDWASACONSTANT...: a scroll correction's own write must not be re-measured as
//    his scroll, and the follow band is a function of the arrival rate with 120px as the floor, not a fixed 120px.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyState, evictConversations, foldedItemCount, reduceEvents, seenCount } from '../src/lib/core/reducer.js';
import { CONTRACT_VERSION, SCHEMA_HASH } from '../src/lib/core/contract.js';
import { BOTTOM_SLACK, followBand, followDecision, leftEndWhileFollowing } from '../src/lib/core/follow.js';

let cursor = 0;
const event = (conversation, kind, content = {}) => ({
  contract_version: CONTRACT_VERSION, schema_hash: SCHEMA_HASH, event_id: `e${++cursor}`, cursor, conversation_id: conversation, kind, at: '2026-11-30T20:00:00Z', content });

test('deltas grow the event ledger but not the row count, and eviction drops the ledger', () => {
  let state = reduceEvents(emptyState(), [event('c1', 'conversation.created', { title: 'c1' })]);
  for (let chunk = 0; chunk < 5; chunk += 1) {
    const batch = [];
    for (let i = 0; i < 400; i += 1) batch.push(event('c1', 'assistant.delta', { itemId: 'a1', text: 'x' }));
    state = reduceEvents(state, batch);
  }
  assert.equal(foldedItemCount(state), 1, 'one streaming row');
  assert.ok(seenCount(state) >= 2000, `the ledger holds every event id (${seenCount(state)})`);
  state = evictConversations(state, ['c1']);
  assert.equal(seenCount(state), 0, 'eviction releases the ids');
  assert.equal(foldedItemCount(state), 0);
  assert.equal(state.conversations.c1.hydrated, false, 'the header stays so it can be re-read');
});

test('the follow band is rate driven with a 120px floor', () => {
  assert.equal(BOTTOM_SLACK, 120);
  assert.equal(followBand(0, 800), 120);
  assert.ok(followBand(2, 800) > 120, 'a fast stream widens the band');
  assert.equal(followBand(100, 800), 800, 'capped at the viewport height');
});

test('a scroll event that is our own write is not read as his scroll', () => {
  const base = { seenHeight: 2000, seenTop: 1200, seenAt: 1000, now: 1100, scrollHeight: 2000, scrollTop: 1200, clientHeight: 800, following: true };
  const ours = followDecision({ ...base, wrote: 1200 });
  assert.equal(ours.ours, true);
  assert.equal(ours.stick, true);
  assert.equal(ours.band, 0, 'no band is computed from our own write');
  const his = followDecision({ ...base, scrollTop: 900, wrote: 1200 });
  assert.equal(his.ours, false);
  assert.equal(his.upwards, true);
  assert.equal(his.stick, false, 'a real move up leaves the follow');
});

test('only a move up leaves the end while following', () => {
  assert.equal(leftEndWhileFollowing({ scrollTop: 1100, wrote: 1200 }), true);
  assert.equal(leftEndWhileFollowing({ scrollTop: 1300, wrote: 1200 }), false, 'the page moving him down is not leaving');
  assert.equal(leftEndWhileFollowing({ scrollTop: 1200, wrote: -1 }), false);
});
