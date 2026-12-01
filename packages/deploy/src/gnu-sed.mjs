// GNU sed for the agent's shell. macOS ships BSD sed, which rejects what models write by habit (`sed -i 's/a/b/' f`,
// `\+`, `\?`, `\|` in basic regexes, `--version`). An instance puts a GNU sed first on the children's PATH: on a host whose
// `sed` is already GNU nothing is installed; elsewhere scripts/build-gnu-sed.sh builds the official 4.9 tarball into
// <state>/gnu/bin on `tophat start`. A failed build is reported and never stops the instance.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { WORKSPACE } from './components.mjs';

export const gnuSedDir = (c) => path.join(c.paths.state, 'gnu', 'bin');

/** True when `bin --version` names GNU sed. */
export function isGnuSed(bin = 'sed', { spawn = spawnSync } = {}) {
  const r = spawn(bin, ['--version'], { encoding: 'utf8', timeout: 10_000 });
  return r.status === 0 && /GNU sed/.test(String(r.stdout || '').split('\n')[0]);
}

/** Make sure the instance has GNU sed. Returns { have: 'system'|'installed'|'built'|'failed', dir, detail? }. */
export function ensureGnuSed(c, { root = WORKSPACE, spawn = spawnSync, env = process.env } = {}) {
  const dir = gnuSedDir(c);
  if (existsSync(path.join(dir, 'sed')) && isGnuSed(path.join(dir, 'sed'), { spawn })) return { have: 'installed', dir };
  if (isGnuSed('sed', { spawn })) return { have: 'system', dir };
  const script = path.join(root, 'scripts', 'build-gnu-sed.sh');
  if (!existsSync(script)) return { have: 'failed', dir, detail: `${script} is missing` };
  const r = spawn('sh', [script, dir], { encoding: 'utf8', env, timeout: 600_000 });
  if (r.status === 0 && isGnuSed(path.join(dir, 'sed'), { spawn })) return { have: 'built', dir };
  return { have: 'failed', dir, detail: String(r.stderr || r.error || `exit ${r.status}`).trim().split('\n').slice(-3).join(' | ') };
}
