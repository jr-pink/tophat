import test from 'node:test';
import assert from 'node:assert/strict';
import { continuationDecision, needsApproval } from '../rev6/pull/goals.mjs';

const open = { items: [{ id: 'g1', status: 'todo' }] };
const call = (text, extra = {}) => continuationDecision({ ledger: open, text, worked: 5, toolsAvailable: true, looseEndsChecked: true, ...extra });

test('a decision question does not release the hook', () => {
  assert.equal(call('Which do you prefer, A or B?').continue, true);
});
test('a trailing offer is a loose end that keeps the turn going', () => {
  const d = continuationDecision({ ledger: { items: [] }, text: 'Done.\n\nWant me to run the shots?', worked: 5, toolsAvailable: true });
  assert.equal(d.continue, true);
  assert.deepEqual(d.loose, ['offer']);
});
test('spending under $1,000 is not an approval; $1,000 or more is', () => {
  assert.equal(needsApproval('I can order the part for $500, want me to?'), false);
  assert.equal(needsApproval('This needs a $5,000 purchase; say go and I will order it.'), true);
  assert.equal(call('I need your go to spend $5,000 on the plate.').continue, false);
});
test('an outside message needing a go releases the hook', () => {
  assert.equal(needsApproval('Draft ready; say go and I will send the email to the vendor.'), true);
});
test('the prompt tells the model to decide, search and enumerate outcomes', () => {
  const d = call('Anything.');
  assert.match(d.message, /what happens if we do it/);
  assert.match(d.message, /under \$1,000 is yours/);
});
