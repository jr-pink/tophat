import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selfMatchingKills, pkillRefusal } from '../rev6/pull/pkill-guard.mjs';
test('self-matching pkill -f is caught', () => {
  for (const c of ['pkill -f record_cams.py', "ssh h 'pkill -9 -f vscode-server'", 'ssh h "pkill -u me -fl foo"', 'pgrep -f bar | xargs kill']) assert.ok(selfMatchingKills(c).length, c);
});
test('bracketed, name-only and unrelated are exempt', () => {
  for (const c of ["pkill -f '[r]ecord_cams.py'", 'pkill node', 'pkill -9 Safari', 'echo pkill', 'grep -f x file']) assert.equal(selfMatchingKills(c).length, 0, c);
  assert.equal(pkillRefusal('pkill -f x', { TOPHAT_PKILL_GUARD: '0' }), null);
});
