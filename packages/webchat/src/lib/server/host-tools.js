// The home host's tools, served to a chat that runs on a team host (pinkbot), with their state kept between calls.
//
// The door (host-door.js) is plain access: a command per call. Some tools cannot live in one command: a browser lease is held by one runner
// process and a credential fill needs the tab that lease names. So the door server keeps one long-lived tool session per chat (a runner
// createTools instance, the same code the home host's own chats run) and a `POST /tool` call runs one tool in it. The session starts on the
// chat's first tool call and is closed (browser leases released, tabs closed) when the chat's last door grant closes or this server stops.
//
// Only the tools below are served; shell, files, memory, goals and agents are not (the door shell and the team host's own tools cover them).
// Nothing here logs an input value or a result: the door's call log carries the tool name and the input keys (host-door.js).
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GrantError } from './host-grant.js';

/** The tools a team host may run here: browser leases, credential fills, document reads, mail and messages. */
export const HOST_TOOLS = /^(browser_(acquire|navigate|read|click|type|release)|credential_(list|fill_login|fill_totp)|read_document|mail_(search|read|send)|messages_recent)$/u;
export const TOOL_BODY_BYTES = 1_000_000;
/** Where the home host's signed-in Chrome answers CDP when its own env names none (the albot-cdp / tophat-cdp Chrome). */
export const DEFAULT_BROWSER_CDP = 'http://127.0.0.1:29229';

const stub = { cua: () => ({ specs: [], ready: async () => {}, prompt: () => null, run: async () => ({ content: '', isError: true }), close() {} }), tabs: () => ({ around: (f) => f() }) };

/** The runner's own createTools for one chat: the runtime dir (TOPHAT_RUNTIME_DIR, as the door's env sets it) or the runner beside this package. */
export async function makeRunnerTools({ chatId, root, env = process.env }) {
  const dir = env.TOPHAT_RUNTIME_DIR;
  const at = (rel) => (dir ? pathToFileURL(join(dir, rel)).href : new URL(`../../../../runner/${rel}`, import.meta.url).href);
  const [{ createTools }, { openLedger }] = await Promise.all([import(/* @vite-ignore */ at('rev6/pull/tools.mjs')), import(/* @vite-ignore */ at('rev6/pull/ledger.mjs'))]);
  const state = join(env.TOPHAT_STATE_DIR || join(env.HOME || homedir(), '.local/state/tophat'), 'rev5');
  mkdirSync(state, { recursive: true });
  const toolEnv = { ...env, TOPHAT_RUNNER_BROWSER_CDP: env.TOPHAT_RUNNER_BROWSER_CDP || env.TOPHAT_HOME_TOOLS_BROWSER_CDP || DEFAULT_BROWSER_CDP };
  return createTools({ db: openLedger(join(state, 'door-proxy.sqlite')).db, sessionId: `door-${String(chatId).replace(/[^\w.-]/gu, '_')}`, cwd: root, roots: [], env: toolEnv, factories: stub });
}

/**
 * `make({ chatId, root, env })` builds a chat's tools ({ run(name, input), closeBrowser() }); injectable so tests use a fake driver. One session per
 * chat, started on its first call; concurrent first calls share it.
 */
export function createHostTools({ make = makeRunnerTools, env = process.env, allow = HOST_TOOLS } = {}) {
  const sessions = new Map(); // chat id -> Promise<tools>
  const closing = async (tools) => { try { await tools?.closeBrowser?.(); } catch { /* already closed */ } };
  return {
    has: (chatId) => sessions.has(String(chatId)),
    /** Run one tool in the chat's session: { content, isError }. A tool outside the list is refused (403). */
    async run(chatId, root, name, input = {}) {
      if (!allow.test(String(name))) throw new GrantError(`${name} is not a tool the door serves`, 403);
      const id = String(chatId);
      if (!sessions.has(id)) sessions.set(id, Promise.resolve(make({ chatId: id, root, env })).catch((cause) => { sessions.delete(id); throw cause; }));
      const tools = await sessions.get(id);
      return tools.run(String(name), input && typeof input === 'object' ? input : {});
    },
    /** The chat's last grant closed: release its leases and drop the session. */
    async close(chatId) {
      const p = sessions.get(String(chatId));
      if (!p) return false;
      sessions.delete(String(chatId));
      await closing(await p.catch(() => null));
      return true;
    },
    async closeAll() { await Promise.all([...sessions.keys()].map((id) => this.close(id))); },
  };
}
