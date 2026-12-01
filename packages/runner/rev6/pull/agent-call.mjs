#!/usr/bin/env node
// One /api/agent op on THIS host's webchat, for a chat agent running on another host (chat.mjs over the turn's door).
//
// A chat of his hosted on a team host has its home here: his sidebar, titles, archive flags and the other chats he hands work to all live
// in this host's webchat. The team host's agent reaches it through the door (`<door tool> run`, which runs as his user here with this
// host's env), and this script posts the op to the local webchat with this host's own service token. Prints one JSON line:
// {"agentCall":1,"status":<http status>,"body":{...}}; never throws.
import { agentUrl, serviceToken } from './chat.mjs';

const ALLOWED = new Set(['rename', 'archive', 'workspace', 'aside', 'host', 'handoff', 'read', 'resolve']);

async function main(argv = process.argv.slice(2), env = process.env) {
  const at = argv.indexOf('--b64');
  let body = {};
  try { body = JSON.parse(Buffer.from(argv[at + 1] || '', 'base64').toString('utf8')) || {}; } catch { return { status: 400, body: { error: 'agent-call: unreadable request' } }; }
  if (!ALLOWED.has(String(body.op || ''))) return { status: 400, body: { error: `agent-call: op ${body.op} is not offered across hosts` } };
  const token = serviceToken(env);
  if (!token) return { status: 500, body: { error: 'agent-call: no webchat service token on the home host' } };
  try {
    const res = await fetch(agentUrl(env), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    let out = {};
    try { out = JSON.parse(await res.text() || '{}'); } catch { /* not json */ }
    return { status: res.status, body: out };
  } catch (error) { return { status: 502, body: { error: `agent-call: home webchat unreachable: ${error.name}: ${error.message}` } }; }
}

const r = await main();
process.stdout.write(`${JSON.stringify({ agentCall: 1, ...r })}\n`);
