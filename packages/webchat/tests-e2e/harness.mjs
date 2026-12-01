// Paths and environment for one e2e server. Every spec file gets its own server process on a port the kernel hands out and its
// own scratch data directory, so one file's chats, reader library and settings can never leak into another's (and never into the
// owner's real state: TOPHAT_STATE_DIR points at the scratch directory).
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A free loopback port from the kernel. WEBCHAT_TEST_PORT pins one (a debugging aid for a single manual run). */
export async function claimPort() {
  if (process.env.WEBCHAT_TEST_PORT) return Number(process.env.WEBCHAT_TEST_PORT);
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const claimed = probe.address().port;
      probe.close(() => resolve(claimed));
    });
  });
}

/** The build every server in a run serves; `npm run e2e:build` writes it. */
export const BUILD_OUT = process.env.WEBCHAT_E2E_BUILD || 'build.e2e';
export const KIT_OUT = process.env.WEBCHAT_E2E_KIT || '.svelte-kit-e2e';

export function paths(port) {
  const data = join(tmpdir(), `tophat-e2e-${port}`);
  return { port, data, db: join(data, 'webchat', 'events.sqlite'), webchat: join(data, 'webchat'), uploads: join(data, 'uploads') };
}

/**
 * What the server inherits from the shell that runs the suite: the plain process basics and nothing of any tophat instance. A suite
 * run from inside a live instance carries that instance's TOPHAT_* and WEBCHAT_* settings (its scope, its passkey sign-in, its store),
 * and a server that read them would demand a sign-in or touch the live state. HOME is the scratch directory for the same reason.
 */
export function hermeticBase(home = tmpdir()) {
  const keep = ['PATH', 'TMPDIR', 'LANG', 'LC_ALL', 'TZ', 'NODE_OPTIONS', 'NODE_PATH'];
  const base = Object.fromEntries(keep.filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]));
  return { ...base, HOME: home };
}

/** The server's environment: no auth, scratch state, loopback only. */
export function serverEnv(port) {
  const at = paths(port);
  return {
    PORT: String(port),
    HOST: '127.0.0.1',
    ORIGIN: `http://127.0.0.1:${port}`,
    WEBCHAT_TEST_PORT: String(port),
    WEBCHAT_AUTH_DISABLED: '1',
    WEBCHAT_BUILD_OUT: BUILD_OUT,
    WEBCHAT_DB: at.db,
    WEBCHAT_UPLOADS: at.uploads,
    WEBCHAT_BRIEF_REFRESH: '0',
    TOPHAT_STATE_DIR: at.data,
    TOPHAT_CONFIG_DIR: join(at.data, 'config'),
    TOPHAT_VAULT_DIR: join(at.data, 'vault-private', 'entries'),
    TOPHAT_VAULT_KEY_FILE: join(at.data, 'vault-private', 'master-key'),
    TOPHAT_SECRETS_DIR: join(at.data, 'secrets'),
    WEBCHAT_CWD: at.data
  };
}
