// GNU sed on an instance's PATH: planted: a BSD sed triggers the build and its dir goes first on PATH; a GNU sed is left alone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { instanceEnv, resolveInstance } from '../src/instance.mjs';
import { ensureGnuSed, gnuSedDir, isGnuSed } from '../src/gnu-sed.mjs';

const inst = () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'gnused-'));
  return { root, c: resolveInstance({ name: 'demo', components: ['linknotes', 'deploy'], paths: { state: path.join(root, 'state'), config: path.join(root, 'config') } }, { home: root, dir: root }) };
};
const fake = (gnu) => (cmd, args) => (args[0] === '--version' ? { status: gnu(cmd) ? 0 : 1, stdout: gnu(cmd) ? 'sed (GNU sed) 4.9\n' : '' } : { status: 0 });

test('isGnuSed reads the first line of --version', () => {
  assert.equal(isGnuSed('sed', { spawn: fake(() => true) }), true);
  assert.equal(isGnuSed('sed', { spawn: fake(() => false) }), false);
});

test('a GNU system sed installs nothing; a BSD one runs the build script, and the env puts the dir first only once it exists', () => {
  const { root, c } = inst();
  assert.equal(ensureGnuSed(c, { root, spawn: fake(() => true) }).have, 'system');
  assert.ok(!instanceEnv(c).PATH?.includes(path.join('gnu', 'bin')));
  mkdirSync(path.join(root, 'scripts'), { recursive: true });
  writeFileSync(path.join(root, 'scripts', 'build-gnu-sed.sh'), '#!/bin/sh\n');
  const built = new Set();
  const spawn = (cmd, args) => {
    if (cmd === 'sh') { built.add(path.join(args[1], 'sed')); mkdirSync(args[1], { recursive: true }); writeFileSync(path.join(args[1], 'sed'), ''); chmodSync(path.join(args[1], 'sed'), 0o755); return { status: 0 }; }
    return fake((b) => built.has(b))(cmd, args);
  };
  assert.equal(ensureGnuSed(c, { root, spawn }).have, 'built');
  assert.ok(instanceEnv(c).PATH.startsWith(`${gnuSedDir(c)}:`));
  assert.equal(ensureGnuSed(c, { root, spawn }).have, 'installed');
});

test('a failed build is reported, not thrown', () => {
  const { root, c } = inst();
  assert.equal(ensureGnuSed(c, { root, spawn: fake(() => false) }).have, 'failed');
});
