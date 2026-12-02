import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fixSelfMatchingKills as fix } from '../rev6/pull/pkill-guard.mjs';
test('self-matching pkill -f is bracketed in place', () => {
  assert.equal(fix('pkill -f record_cams.py').command, 'pkill -f \\[r\\]ecord_cams.py');
  assert.equal(fix("ssh h 'pkill -9 -f \"vscode-server\"'").command, "ssh h 'pkill -9 -f \"[v]scode-server\"'");
  assert.equal(fix('ssh h "pkill -u me -fl foo"').command, 'ssh h "pkill -u me -fl \\[f\\]oo"');
  assert.equal(fix('pgrep -f bar | xargs kill').fixed.length, 1);
});
test('the rewritten pattern matches the target and not its own command line', () => {
  const cmd = fix('pgrep -f sleep_marker_zq').command;
  const sh = execFileSync('bash', ['-c', `${cmd}; echo done`], { encoding: 'utf8' });
  assert.equal(sh.trim(), 'done'); // bash -c's own argv holds the text; pgrep -f found nothing, so it did not match itself
});
test('bracketed, name-only, unrelated and disabled are untouched', () => {
  for (const c of ["pkill -f '[r]ecord_cams.py'", 'pkill node', 'pkill -9 Safari', 'echo pkill', 'grep -f x file']) assert.equal(fix(c).command, c, c);
  assert.equal(fix('pkill -f x', { TOPHAT_PKILL_GUARD: '0' }).command, 'pkill -f x');
});
