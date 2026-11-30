// Nothing folds under a reader who is away from the end (albot2 finding 01MBFOLDWAITSFORTHEREADER, ported from albot3
// core/toolruns.test.js). Transcript.svelte snapshots foldedRunIds when the end leaves the screen and passes heldFolds to
// groupToolRuns as `keep`; these tests drive that exact composition.
import assert from 'node:assert/strict';
import test from 'node:test';
import { foldedRunIds, groupToolRuns, heldFolds } from '../src/lib/core/toolruns.js';

const tool = (id, state = 'completed') => ({ id, type: 'tool', tool: 'Read', state, at: '2026-08-29T10:00:00Z', endedAt: '2026-08-29T10:00:02Z' });
const render = (items, frozen) => {
  const base = groupToolRuns(items);
  const held = frozen ? heldFolds(base, frozen) : [];
  return held.length ? groupToolRuns(items, { keep: new Set(held) }) : base;
};

test('a run that becomes foldable after the freeze stays as cards', () => {
  const frozen = foldedRunIds(render([tool('a'), tool('b')], null));
  assert.equal(frozen.size, 0);
  assert.deepEqual(render([tool('a'), tool('b'), tool('c')], frozen).map((r) => r.id), ['a', 'b', 'c']);
});

test('the same run folds as soon as the freeze lifts', () => {
  assert.deepEqual(render([tool('a'), tool('b'), tool('c')], null).map((r) => r.type), ['toolrun']);
});

test('a run already folded at the freeze stays folded and absorbs later calls', () => {
  const frozen = foldedRunIds(render([tool('a'), tool('b'), tool('c')], null));
  assert.deepEqual(render([tool('a'), tool('b'), tool('c'), { id: 'm', type: 'assistant', text: 'hi' }], frozen).map((r) => r.type), ['toolrun', 'assistant']);
  const grown = render([tool('a'), tool('b'), tool('c'), tool('d')], frozen);
  assert.deepEqual(grown.map((r) => r.type), ['toolrun']);
  assert.equal(grown[0].count, 4);
});

test('a second run is held while the first stays folded', () => {
  const frozen = foldedRunIds(render([tool('a'), tool('b'), tool('c')], null));
  const rows = render([tool('a'), tool('b'), tool('c'), { id: 'm', type: 'assistant', text: 'hi' }, tool('d'), tool('e'), tool('f')], frozen);
  assert.deepEqual(rows.map((r) => r.type), ['toolrun', 'assistant', 'tool', 'tool', 'tool']);
});

test('over 400 random histories nothing new folds and nothing old unfolds after a freeze', () => {
  let seed = 20260830;
  const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let wouldHaveFolded = 0;
  for (let trial = 0; trial < 400; trial += 1) {
    const items = [];
    const length = 4 + Math.floor(random() * 16);
    for (let i = 0; i < length; i += 1) {
      const roll = random();
      if (roll < 0.62) items.push(tool(`t${i}`));
      else if (roll < 0.78) items.push(tool(`t${i}`, 'running'));
      else if (roll < 0.88) items.push(tool(`t${i}`, 'failed'));
      else items.push({ id: `m${i}`, type: 'assistant', text: 'x' });
    }
    const freezeAt = 1 + Math.floor(random() * (items.length - 1));
    const frozen = foldedRunIds(render(items.slice(0, freezeAt), null));
    if ([...foldedRunIds(groupToolRuns(items))].some((id) => !frozen.has(id))) wouldHaveFolded += 1;
    for (let at = freezeAt; at <= items.length; at += 1) {
      const folded = foldedRunIds(render(items.slice(0, at), frozen));
      for (const id of folded) assert.ok(frozen.has(id), `run ${id} folded after the freeze at ${freezeAt}`);
      for (const id of frozen) assert.ok(folded.has(id), `run ${id} unfolded after the freeze at ${freezeAt}`);
    }
  }
  assert.ok(wouldHaveFolded > 50, `the fuzz is not vacuous (${wouldHaveFolded} of 400 would have folded)`);
});
