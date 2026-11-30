// The home host's tools, carried into a chat that runs on a team host (pinkbot).
//
// A chat whose owner is on his home host (albot-mac2) but whose runner is on pinkbot carries a door grant (door-tag.mjs). Mail, the
// iMessage and Beeper stores and the like exist only on the home host (this runner's own env has no mail accounts there), so the model on
// pinkbot used to see only a shell door and had to drive albot-mail by hand. Here each of those tools that is NOT configured locally is
// offered anyway, under its own name and schema, and a call runs the home host's real tool executor through the door:
//   `<door tool> run node --input-type=module -e <RUNNER> <b64 request>` on the home host, where RUNNER imports that host's own
//   rev6/pull/tools.mjs ($TOPHAT_RUNTIME_DIR, set in the door's env) and runs createTools(...).run(tool, input) with the home host's env:
//   its mail accounts, source policy, private-person rules and send guards are the ones its own runner applies. Nothing is copied here.
// No door on the turn: nothing is offered (a company chat never reaches a home host). Outgoing mail follows the same rules as at home, since
// it is the same tool; the model is still told the owner's say-so is required.
// Browser and credential tools are not proxied: their leases live in one runner process, and a one-shot door command cannot hold one (use
// `albot-cdp` and `albot-pass` through the door shell).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { doorPeer } from './remote-search.mjs';
import { mailToolSpecs } from '../tools/runner/mail.mjs';
import { messagesToolSpec } from '../tools/runner/messages.mjs';

export const HOME_TOOL_NAMES = Object.freeze(['mail_search', 'mail_read', 'mail_send', 'messages_recent']);
export const HOME_TOOL_MS = 90_000;
const MARK = '{"home":1';

/** What runs on the home host: one tool call, one JSON line. Plain ESM so `node --input-type=module -e` takes it as is. */
export const HOME_RUNNER = `
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
const out = (o) => console.log(JSON.stringify({ home: 1, ...o }));
try {
  const req = JSON.parse(Buffer.from(process.argv[1], 'base64').toString('utf8'));
  if (!${JSON.stringify([...HOME_TOOL_NAMES])}.includes(req.tool)) throw new Error('not a home tool: ' + req.tool);
  const dir = process.env.TOPHAT_RUNTIME_DIR;
  if (!dir) throw new Error('TOPHAT_RUNTIME_DIR is not set on the home host');
  const { createTools } = await import(pathToFileURL(join(dir, 'rev6/pull/tools.mjs')).href);
  const { openLedger } = await import(pathToFileURL(join(dir, 'rev6/pull/ledger.mjs')).href);
  const state = join(process.env.TOPHAT_STATE_DIR || join(process.env.HOME, '.local/state/tophat'), 'rev5');
  mkdirSync(state, { recursive: true });
  const stub = { cua: () => ({ specs: [], ready: async () => {}, prompt: () => null, run: async () => ({ content: '', isError: true }), close() {} }), tabs: () => ({ around: (f) => f() }) };
  const tools = createTools({ db: openLedger(join(state, 'door-proxy.sqlite')).db, sessionId: 'door-proxy', cwd: process.cwd(), roots: [], env: process.env, factories: stub });
  const r = await tools.run(req.tool, req.input || {});
  out({ ok: true, content: r.content, isError: Boolean(r.isError) });
} catch (e) { out({ ok: false, error: String(e && e.message || e) }); }
`;

const b64 = (o) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');
const shq = (s) => `'${String(s).replace(/'/gu, `'\\''`)}'`;

/** The command the door runs on the home host. */
export function homeCommand(tool, input) {
  return `exec "\${TOPHAT_RUNNER_NODE:-$(command -v node || ls -d "$HOME"/.local/opt/node-*/bin/node | tail -1)}" --no-warnings --input-type=module -e ${shq(HOME_RUNNER)} ${b64({ tool, input })}`;
}

/** The result line the home host printed, or an error object. */
export function parseHome(text) {
  const line = String(text || '').split('\n').reverse().find((l) => l.startsWith(MARK));
  if (!line) return { ok: false, error: `the home host answered no tool result: ${String(text || '').trim().split('\n').pop()?.slice(0, 200) || 'no output'}` };
  try { return JSON.parse(line); } catch { return { ok: false, error: 'the home host answered an unreadable tool result' }; }
}

/** Run one home tool through the turn's door: { content, isError }. */
export function runHomeTool(door, tool, input, { env = process.env, timeoutMs = HOME_TOOL_MS } = {}) {
  const peer = doorPeer(door);
  if (!peer) return Promise.resolve({ content: `${tool}: this turn has no door to the home host`, isError: true });
  if (!existsSync(peer.tool)) return Promise.resolve({ content: `${tool}: no door tool at ${peer.tool}`, isError: true });
  return new Promise((done) => {
    const child = spawn(peer.tool, ['run', homeCommand(tool, input)], { env: { ...env, DOOR_WAIT: '20', DOOR_TIMEOUT: String(Math.ceil(timeoutMs / 1000)) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } done({ content: `${tool}: the home host answered nothing in ${timeoutMs} ms`, isError: true }); }, timeoutMs + 2000);
    timer.unref?.();
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); done({ content: `${tool}: ${e.message}`, isError: true }); });
    child.on('close', () => {
      clearTimeout(timer);
      const r = parseHome(out || err);
      done(r.ok ? { content: r.content, isError: Boolean(r.isError) } : { content: `${tool} (home host): ${r.error}`, isError: true });
    });
  });
}

/** Specs of the home tools: the real schemas, with the account list replaced by where the names live (this host does not know them). */
export function homeToolSpecs(wanted = HOME_TOOL_NAMES) {
  const mail = mailToolSpecs({ TOPHAT_RUNNER_MAIL_ACCOUNTS: '{}' }).map((spec) => {
    const props = { ...spec.input_schema.properties };
    if (props.account) props.account = { ...props.account, description: 'account name on the home host (the first column of `albot-mail accounts`, or the name the owner uses; "all" is not valid here)' };
    return { ...spec, description: `${spec.description} Runs on the owner's home host through the door.`, input_schema: { ...spec.input_schema, properties: props } };
  });
  const msg = [messagesToolSpec()].map((spec) => ({ ...spec, description: `${spec.description} Runs on the owner's home host through the door.` }));
  return [...mail, ...msg].filter((spec) => wanted.includes(spec.name));
}
