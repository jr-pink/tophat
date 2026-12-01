// Interaction, backdrop, escape, caret: the earlier requirements pinned for tophat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { RESPONSE_BUDGET_MS, responseRecord } from '../src/lib/client/freeze-watch.js';
import { KINDS } from '../src/lib/server/client-lag.js';
import { activityOf } from '../src/lib/core/activity.js';
import { blankRow, statePatch } from '../src/lib/core/rowstate.js';

const ui = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'ui');
const src = (name) => readFileSync(join(ui, name), 'utf8');

// ---- 3. the 200 ms rule: an input answered later than the budget is reported, one inside it is not.
test('the interaction budget is 200 ms and a slower input is reported as slow_response', () => {
  assert.equal(RESPONSE_BUDGET_MS, 200);
  assert.ok(KINDS.has('slow_response'), 'the server accepts the record kind');
  const slow = responseRecord({ name: 'pointerdown', interactionId: 7, duration: 248, startTime: 1000, processingStart: 1040, processingEnd: 1200, target: { tagName: 'BUTTON' } });
  assert.equal(slow.kind, 'slow_response');
  assert.equal(slow.durationMs, 248);
  assert.equal(slow.inputDelayMs, 40);
  assert.equal(slow.processingMs, 160);
  assert.equal(slow.target, 'button');
  assert.equal(responseRecord({ name: 'keydown', interactionId: 8, duration: 200, startTime: 0 }), null, 'exactly the budget is inside it');
  assert.equal(responseRecord({ name: 'keydown', interactionId: 8, duration: 88, startTime: 0 }), null);
  assert.equal(responseRecord({ name: 'mousemove', interactionId: 0, duration: 900, startTime: 0 }), null, 'not an interaction');
});

// ---- 6. a fixed overlay inside a blurred bar is clipped to the bar: every one is portalled to <body>.
test('fixed click-out backdrops and sheets inside a backdrop-filter ancestor are portalled to body', () => {
  const composer = src('Composer.svelte'), scope = src('ScopeBar.svelte');
  for (const [name, text, marks] of [['Composer', composer, ['class="alt-backdrop"', 'class="alts"']], ['ScopeBar', scope, ['class="scrim"', 'class="sheet"', 'class="sheet wide"']]]) {
    for (const mark of marks) {
      const at = text.indexOf(mark);
      assert.ok(at > 0, `${name}: ${mark} exists`);
      const tag = text.slice(text.lastIndexOf('<div', at), text.indexOf('>', at));
      assert.match(tag, /use:portal/, `${name}: ${mark} is portalled`);
    }
    assert.match(text, /import \{ portal \} from '\.\/portal\.js'/);
  }
  assert.match(readFileSync(join(ui, 'portal.js'), 'utf8'), /document\.body\.appendChild\(node\)/);
});

test('the pane menu closes on a window pointerdown in capture and on Escape, not on a nested backdrop', () => {
  const menu = src('PaneMenu.svelte');
  assert.match(menu, /addEventListener\('pointerdown', away, true\)/);
  assert.match(menu, /event\.key === 'Escape'/);
  assert.doesNotMatch(menu, /inset: 0/);
});

// ---- 7. Escape on a margin note puts the note away, clears the selection and hands the caret to the composer.
test('Escape in a margin note collapses it; dismissThread clears the selection and blurs to the composer', () => {
  const thread = src('SideThread.svelte'), pane = src('ChatPane.svelte');
  assert.match(thread, /event\.key === 'Escape'[\s\S]{0,120}oncollapse\(\)/);
  const body = pane.slice(pane.indexOf('function dismissThread'), pane.indexOf('const TRIPLE_CLICK_MS'));
  assert.match(body, /removeAllRanges\(\)/);
  assert.match(body, /selection = null/);
  assert.match(body, /intent\.dispatch\('blurThread', \{ pane: focusKey, id \}\)/);
  assert.match(pane, /oncollapse=\{\(id\) => dismissThread\(id\)\}/);
  assert.match(pane, /It no longer arms the keyboard/, 'a stale hover does not re-arm the note');
});

// ---- 8. the caret / strip tells the three hops apart.
test('the activity strip distinguishes starting up, waiting for the model, and working', () => {
  const base = { online: true, connected: true, since: 0, now: 1000 };
  const starting = activityOf({ ...base, runState: 'starting', awaitingFirstToken: true, linked: false });
  const waiting = activityOf({ ...base, runState: 'running', awaitingFirstToken: true, linked: true });
  const working = activityOf({ ...base, runState: 'running', awaitingFirstToken: false, linked: true });
  assert.deepEqual([starting.phase, waiting.phase, working.phase], ['starting', 'waiting', 'working']);
  assert.equal(new Set([starting.label, waiting.label, working.label]).size, 3);
});

test('no two live phases render identically and a live run never looks idle', () => {
  const seen = new Map();
  for (const online of [true, false]) for (const connected of [true, false]) for (const runState of ['idle', 'queued', 'starting', 'thinking', 'running'])
    for (const awaitingFirstToken of [true, false]) for (const linked of [true, false]) for (const maintenance of [true, false]) {
      const a = activityOf({ online, connected, runState, awaitingFirstToken, linked, maintenance, since: 0, now: 1000 });
      if (a.live) assert.notEqual(a.phase, 'idle', JSON.stringify({ runState, linked }));
      seen.set(a.phase, `${a.caret}|${a.spinner}|${a.label}`);
    }
  const rendered = [...seen.values()];
  assert.equal(new Set(rendered).size, rendered.length, `phases render differently: ${[...seen.keys()]}`);
});

test('the run.status link field moves the row from cold to ready', () => {
  const at = '2026-11-30T00:00:00Z';
  const cold = { ...blankRow(), ...statePatch(blankRow(), { kind: 'run.status', at, content: { state: 'starting', link: 'cold' } }) };
  assert.equal(cold.linked, false);
  const ready = { ...cold, ...statePatch(cold, { kind: 'run.status', at, content: { state: 'starting', link: 'ready' } }) };
  assert.equal(ready.linked, true);
});
