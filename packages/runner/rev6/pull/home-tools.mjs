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
// Stateful tools (browser leases, credential fills, reading a Mac file) go through the door's own tool endpoint instead: `<door tool> tool NAME`
// with the JSON input on stdin (so typed text is in no argv), served by a long-lived per-chat session on the home host (webchat host-tools.js)
// that keeps the leases between calls. The mail and messages tools use it too; a door whose host has no such endpoint (an older webchat, whose
// installed `door` has no `tool` verb) answers no result line, and those four fall back to the one-shot command above.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { doorPeer } from './remote-search.mjs';
import { mailToolSpecs } from '../tools/runner/mail.mjs';
import { messagesToolSpec } from '../tools/runner/messages.mjs';
import { readDocumentToolSpec } from '../tools/runner/attachments.mjs';

export const HOME_TOOL_NAMES = Object.freeze(['mail_search', 'mail_read', 'mail_send', 'messages_recent']);
/** Tools that need the home host's session state: the names the model sees here. `home_read_document` is the home host's `read_document` (a path there). */
export const HOME_STATEFUL_NAMES = Object.freeze(['browser_acquire', 'browser_navigate', 'browser_read', 'browser_click', 'browser_type', 'browser_release',
  'credential_list', 'credential_fill_login', 'credential_fill_totp', 'home_read_document']);
export const HOME_ALL_NAMES = Object.freeze([...HOME_TOOL_NAMES, ...HOME_STATEFUL_NAMES]);
const remoteName = (name) => (name === 'home_read_document' ? 'read_document' : name);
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

/** Run `<door tool> ARGS` with `stdin` text; { out, err, timedOut, error } (never throws). */
function spawnDoor(peer, args, stdin, { env, timeoutMs }) {
  return new Promise((done) => {
    const child = spawn(peer.tool, args, { env: { ...env, DOOR_WAIT: '20', DOOR_TIMEOUT: String(Math.ceil(timeoutMs / 1000)) }, stdio: [stdin == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } done({ timedOut: true, out, err }); }, timeoutMs + 2000);
    timer.unref?.();
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); done({ error: e.message, out, err }); });
    child.on('close', () => { clearTimeout(timer); done({ out, err }); });
    if (stdin != null) { child.stdin.on('error', () => {}); child.stdin.end(stdin); }
  });
}

/** Run one home tool through the turn's door: { content, isError }. Stateful endpoint first; the four one-shot tools fall back to the command path. */
export async function runHomeTool(door, tool, input, { env = process.env, timeoutMs = HOME_TOOL_MS } = {}) {
  const peer = doorPeer(door);
  if (!peer) return { content: `${tool}: this turn has no door to the home host`, isError: true };
  if (!existsSync(peer.tool)) return { content: `${tool}: no door tool at ${peer.tool}`, isError: true };
  const fail = (text) => ({ content: `${tool} (home host): ${text}`, isError: true });
  const first = await spawnDoor(peer, ['tool', remoteName(tool)], JSON.stringify(input ?? {}), { env, timeoutMs });
  if (first.timedOut) return { content: `${tool}: the home host answered nothing in ${timeoutMs} ms`, isError: true };
  if (first.error) return { content: `${tool}: ${first.error}`, isError: true };
  const stateful = parseHome(first.out);
  if (stateful.ok) return { content: stateful.content, isError: Boolean(stateful.isError) };
  if (!HOME_TOOL_NAMES.includes(tool)) return fail(`the door has no stateful tool endpoint (${String(first.err || first.out).trim().split('\n').pop()?.slice(0, 160) || 'no answer'}); its home host needs the current webchat`);
  const one = await spawnDoor(peer, ['run', homeCommand(tool, input)], null, { env, timeoutMs });
  if (one.timedOut) return { content: `${tool}: the home host answered nothing in ${timeoutMs} ms`, isError: true };
  if (one.error) return { content: `${tool}: ${one.error}`, isError: true };
  const r = parseHome(one.out || one.err);
  return r.ok ? { content: r.content, isError: Boolean(r.isError) } : fail(r.error);
}

/** Specs of the home tools: the real schemas, with the account list replaced by where the names live (this host does not know them). */
export function homeToolSpecs(wanted = HOME_ALL_NAMES, { browserSpecs = () => [] } = {}) {
  const mail = mailToolSpecs({ TOPHAT_RUNNER_MAIL_ACCOUNTS: '{}' }).map((spec) => {
    const props = { ...spec.input_schema.properties };
    if (props.account) props.account = { ...props.account, description: 'account name on the home host (the first column of `albot-mail accounts`, or the name the owner uses; "all" is not valid here)' };
    return { ...spec, description: `${spec.description} Runs on the owner's home host through the door.`, input_schema: { ...spec.input_schema, properties: props } };
  });
  const msg = [messagesToolSpec()].map((spec) => ({ ...spec, description: `${spec.description} Runs on the owner's home host through the door.` }));
  const note = (spec) => ({ ...spec, description: `${spec.description} Runs on the owner's home host (its signed-in Chrome and vault), through the door; leases and tabs persist between calls.` });
  const browser = browserSpecs({}).map(note);
  const doc = [readDocumentToolSpec()].map((spec) => ({ ...note(spec), name: 'home_read_document', description: `Read a document, image or attachment that is a file on the owner's home host (a path there, not on this host): PDF text layer and OCR, image OCR, Office files, ZIP. Runs on the home host through the door.` }));
  return [...mail, ...msg, ...browser, ...doc].filter((spec) => wanted.includes(spec.name));
}
