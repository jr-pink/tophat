// Playwright fixtures: one server process per spec file (a real process, a kernel-assigned port, its own scratch data directory),
// started on the file's first test and stopped when the next file starts or the worker ends.
import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { BUILD_OUT, claimPort, hermeticBase, paths, serverEnv } from './harness.mjs';
import { seed } from './seed.mjs';

const webchat = fileURLToPath(new URL('..', import.meta.url));
const READY_TIMEOUT_MS = 60_000;

async function waitUntilAnswering(baseURL, child) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`test server exited with ${child.exitCode} before answering`);
    try {
      const response = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(2_000) });
      if (response.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`test server did not answer on ${baseURL} within ${READY_TIMEOUT_MS}ms`);
}

export async function start(file) {
  if (!existsSync(join(webchat, BUILD_OUT, 'handler.js'))) throw new Error(`no build at ${BUILD_OUT}; run \`npm run e2e:build\` in packages/webchat first`);
  const port = await claimPort();
  const at = paths(port);
  rmSync(at.data, { recursive: true, force: true });
  seed(at.db);
  const baseURL = `http://127.0.0.1:${port}`;
  const child = spawn('node', ['serve.mjs'], { cwd: webchat, stdio: 'inherit', env: { ...hermeticBase(at.data), ...serverEnv(port) } });
  await waitUntilAnswering(baseURL, child);
  return { file, port, child, baseURL, at };
}

export async function stop(server) {
  if (!server) return;
  if (server.child && server.child.exitCode === null) {
    const exited = new Promise((resolve) => server.child.once('exit', resolve));
    server.child.kill('SIGTERM');
    const escalation = setTimeout(() => { try { server.child.kill('SIGKILL'); } catch { /* gone */ } }, 5_000);
    await exited;
    clearTimeout(escalation);
  }
  if (!process.env.WEBCHAT_KEEP_TEST_DATA && server.at?.data) rmSync(server.at.data, { recursive: true, force: true });
}

export const test = base.extend({
  servers: [async ({}, use) => {
    const holder = { current: null };
    await use(holder);
    await stop(holder.current);
    holder.current = null;
  }, { scope: 'worker' }],

  serverForFile: [async ({ servers }, use, testInfo) => {
    if (servers.current?.file !== testInfo.file) {
      await stop(servers.current);
      servers.current = await start(testInfo.file);
    }
    await use(servers.current);
  }, { scope: 'test' }],

  baseURL: async ({ serverForFile }, use) => {
    await use(serverForFile.baseURL);
  },

  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error?.message || error)));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.pageErrors = errors;
    await use(page);
  }
});

export { expect };
