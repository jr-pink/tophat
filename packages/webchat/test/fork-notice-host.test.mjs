// A fork (owner 2026-11-30 21:11 PST: "when i fork, the goals should get cleared (or like, marked as being the prev chat)"; and the fork of a
// chat that runs on pinkbot landed on albot-mac2). The fork starts a fresh runner session with an empty goal ledger, but the copied history holds
// the parent's goal_add/goal_wait calls and retry-timer wakes, which the model re-adopted. The fork banner on its first message says whose they
// are, and the fork keeps its parent's host (conversation.host is not copied with the other conversation.* events).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLegacyStore } from '../src/lib/server/store.js';
import { FORK_BANNER, forkBanner, prepareSend } from '../src/lib/server/sidechat.js';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

test('the fork banner says goals, timers and retry wakes belong to the parent chat', () => {
  const banner = forkBanner('parent-1');
  assert.match(banner, /chat parent-1/);
  assert.match(banner, /goal_wait retry timers/);
  assert.match(banner, /empty goal ledger/);
  assert.match(banner, /do not goal_close, goal_wait or re-add/);
  assert.match(FORK_BANNER, /the parent chat/);
});

test('the first message in a fork carries the banner naming the parent; a later one does not', (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'fork-banner-')));
  const store = openLegacyStore(join(dir, 'events.sqlite'));
  t.after(() => { try { store.close(); } catch { /* closed */ } rmSync(dir, { recursive: true, force: true }); });
  const at = '2026-12-01T00:00:00.000Z';
  store.ensureConversation('p', { at, cwd: '/tmp', settings: {}, title: 'p' });
  store.append('p', 'conversation.created', { title: 'p', settings: {}, cwd: '/tmp' }, { at });
  store.ensureConversation('f', { at, cwd: '/tmp', settings: {}, title: 'f', parentId: 'p' });
  store.append('f', 'conversation.created', { title: 'f', settings: {}, cwd: '/tmp', parentId: 'p' }, { at });
  const first = prepareSend(store, 'f', 'hello');
  assert.match(first.wire, /fork of an earlier conversation/);
  assert.match(first.wire, /chat p/);
  assert.equal(first.display, 'hello');
  store.append('f', 'message.user', { text: 'hello' }, { at });
  assert.equal(prepareSend(store, 'f', 'again').wire.includes('fork of an earlier conversation'), false);
});

test('ACTIONS.FORK gives a plain fork its parent host, the payload host winning, and leaves side threads alone', () => {
  const app = src('lib/server/app.js');
  const fork = app.slice(app.indexOf('case ACTIONS.FORK'), app.indexOf('case ACTIONS.FORK') + 4000);
  assert.match(fork, /if \(!payload\.sidechat\) \{/);
  assert.match(fork, /String\(payload\.host \?\? parent\.host \?\? ''\)\.trim\(\)/);
  assert.match(fork, /store\.append\(id, 'conversation\.host', \{ host: forkHost \}, \{ at \}\)/);
});
