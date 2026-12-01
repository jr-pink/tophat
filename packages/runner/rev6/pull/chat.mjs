// The chat's own agent names, files and homes its conversation: chat_rename, chat_archive, chat_workspace, chat_host. Before this an
// agent had no way to touch its own chat's title or archive flag short of minting a browser session
// cookie.
//
// Scope is the conversation this runner serves (TOPHAT_CONVERSATION_ID, set by the webchat's direct
// provider for the root agent), never an id the model names. Both go through the webchat's local
// POST /api/agent (ops rename, archive) with the service token, which applies the same
// conversation.rename / conversation.set_archived actions the sidebar sends, so every open tab
// updates live. Root agent only: a subagent does not file its parent's chat.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { webchatOrigin } from '../base/endpoints.mjs';
import { doorPeer, doorRun, doorScript } from './remote-search.mjs';

// The webchat address is config.json install.webchatPort (rev6/base/endpoints.mjs), read at call time so a bad config fails the call, not the import.
export const agentUrl = (env = process.env) => env.TOPHAT_WEBCHAT_AGENT_URL || `${webchatOrigin({ env })}/api/agent`;
const MAX_TITLE = 90;
const MAX_WORKSPACE = 60;
const MAX_HOST = 80;
// The specs are data, in tools.json's "chat" group (chatSpecs in tools.mjs).

export function serviceToken(env) {
  const dir = env.TOPHAT_SECRETS_DIR || join(env.HOME || homedir(), '.config', 'tophat', 'secrets');
  try { return readFileSync(join(dir, 'webchat-service-token'), 'utf8').trim(); } catch { return ''; }
}

/** Handlers for one root agent, or null when this runner serves no webchat conversation. */
// A chat of his hosted on a team host has its home on his home host: the sidebar he reads, the title, the archive flag and the chats he
// hands work to are there, and the copy on the team host is a mirror nobody looks at (before 2026-11-30 a rename or archive from a hosted
// chat changed only the mirror, and a handoff could reach only the team host's chats). A turn that carries a door (door-tag.mjs) is such a
// chat, so its chat ops go home through the door (agent-call.mjs there posts them to the home webchat); the home webchat finds a chat on
// any of its peers (peer-ops.js). With no door, or the door down, the op goes to this host's webchat and says the home was not reached.
export const HOME_MS = 15_000;

export function createChatTools({ env = process.env, conversationId = env.TOPHAT_CONVERSATION_ID, fetchImpl = fetch, timeoutMs = 10_000, door = () => null, runDoor = doorRun } = {}) {
  if (!conversationId) return null;
  async function home(body) {
    const peer = doorPeer(door?.());
    if (!peer) return null;
    try {
      const out = await runDoor(peer, doorScript('agent-call.mjs', { ...body, conversationId }), { timeoutMs: HOME_MS, env });
      const line = String(out || '').split('\n').reverse().find((l) => l.startsWith('{"agentCall"'));
      if (!line) return { unreached: 'the home host answered nothing readable' };
      const r = JSON.parse(line);
      // a home webchat that predates the op or cannot reach its peer answers a real error; only an unreachable home falls back
      if (r.status === 502 && /home webchat unreachable/u.test(r.body?.error || '')) return { unreached: r.body.error };
      const answer = r.status >= 200 && r.status < 300 ? r.body : { error: r.body?.error || `home webchat answered HTTP ${r.status}` };
      return { answer: { ...answer, via: `home (${peer.label})` } };
    } catch (error) { return { unreached: error.message }; }
  }
  async function call(body) {
    const viaHome = await home(body);
    if (viaHome?.answer) return viaHome.answer;
    const here = await local(body);
    return viaHome?.unreached ? { ...here, home_unreached: viaHome.unreached } : here;
  }
  async function local(body) {
    const token = serviceToken(env);
    if (!token) return { error: 'no webchat service token; cannot reach this chat' };
    try {
      const res = await fetchImpl(agentUrl(env), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...body, conversationId }), signal: AbortSignal.timeout(timeoutMs) });
      let out = {};
      try { out = JSON.parse(await res.text() || '{}'); } catch { /* not json */ }
      return res.ok ? out : { error: out.error || `webchat answered HTTP ${res.status}` };
    } catch (error) { return { error: `webchat unreachable: ${error.name}: ${error.message}` }; }
  }
  return {
    async chat_rename(i) {
      const title = String(i?.title ?? '').replace(/\s+/gu, ' ').trim();
      if (!title) return { error: 'chat_rename needs a title' };
      if (title.length > MAX_TITLE) return { error: `title is ${title.length} characters; keep it to ${MAX_TITLE}` };
      return call({ op: 'rename', title });
    },
    async chat_archive(i) { return call({ op: 'archive', archived: i?.archived !== false }); },
    // A prose claim is not a handoff: this delivers the work to the other chat as an automated event (/api/agent op handoff, the same
    // settle path push wakes use) and answers delivered or an error.
    async chat_handoff(i) {
      const target = String(i?.conversation_id ?? '').trim(), text = String(i?.text ?? '').trim();
      if (!target) return { error: 'chat_handoff needs the conversation_id of the chat to wake' };
      if (!text) return { error: 'chat_handoff needs the text to hand over: what is owed, to whom, the work item id, the source thread and what you already checked' };
      if (target === conversationId) return { error: 'that is this chat; do the work here' };
      return call({ op: 'handoff', target, text });
    },
    // /api/agent op workspace existed but no tool reached it, so a chat's agent that was told "this chat didn't get filed" could
    // only rename it.
    // The webchat refuses a name that is no existing folder (unless create is true) and lists the folders in its error.
    async chat_workspace(i) {
      const workspace = String(i?.workspace ?? '').replace(/\s+/gu, ' ').trim();
      if (workspace.length > MAX_WORKSPACE) return { error: `workspace is ${workspace.length} characters; keep it to ${MAX_WORKSPACE}` };
      return call({ op: 'workspace', workspace, ...(i?.create === true ? { create: true } : {}) });
    },
    // The host selector in the chat menu, for this chat's agent: /api/agent op host applies the same conversation.set_host action the
    // menu sends and answers the chat's host read back ({ ok, host, label, changed }); the webchat resolves the name against its hosts.
    async chat_host(i) {
      const host = String(i?.host ?? '').replace(/\s+/gu, ' ').trim();
      if (!host) return { error: 'chat_host needs a host: a host name such as "teamhost", or "local" for this host' };
      if (host.length > MAX_HOST) return { error: `host is ${host.length} characters; keep it to ${MAX_HOST}` };
      return call({ op: 'host', host });
    },
  };
}
