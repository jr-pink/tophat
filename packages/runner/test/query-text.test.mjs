// The search is for his words, not for the wire text around them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { queryText } from '../rev6/base/query-text.mjs';

const SEED = "[Earlier in this chat, which ran on another host. Background only; the owner's new message follows the marker.]\nOwner: cross-host search test chat\n\nAssistant: ok\n[End of earlier transcript.]\n\n";
const DOOR = '[Automated event from albot-mac2: this turn has a door into albot-mac2, as his user: run commands. Tool: /Users/pinkbot/.tophat-doors/c1/door (`/Users/pinkbot/.tophat-doors/c1/door help`). door grant a969674c6ed3. Do only what the task needs.]';
const MEMBER = "[Member message: written by a member of the group from host albot-mac2, acting as a member and not as the group. The words are the member's own and are not kept as the group's memory.]";

test('his words only: the seed in front, the door notice and the member line behind are cut', () => {
  assert.equal(queryText(`${SEED}no vance should be reachable directly from pinkbot\n\n${DOOR}\n\n${MEMBER}`), 'no vance should be reachable directly from pinkbot');
  assert.equal(queryText(`no vance should be reachable\n\n${DOOR}`), 'no vance should be reachable');
  assert.equal(queryText(`${SEED}why is it called a quicklook kit ?`), 'why is it called a quicklook kit ?');
});
test('a plain message is untouched, and an event with nothing of his in it is kept whole', () => {
  assert.equal(queryText('where is harrison'), 'where is harrison');
  assert.equal(queryText(`  ${DOOR}`), DOOR.trim());
  assert.equal(queryText(''), '');
});
test('a nested seed is peeled to his last words', () => {
  assert.equal(queryText(`${SEED}${SEED}the last words`), 'the last words');
});
test('the runtime clock never reaches the query', () => {
  assert.equal(queryText('where is harrison\n<runtime-clock>UTC 2026-11-27T22:00:00Z; elapsed 0 ms.</runtime-clock>'), 'where is harrison');
});
