// Chat ops across hosts (2026-11-30: a handoff from the home host to a chat named by the team host's session id answered "no conversation",
// and a rename or archive from a chat hosted on the team host changed only the team host's mirror, never his sidebar).
// A turn with a door sends its chat ops home through the door; without one, or with the home down, they go to this host's webchat.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createChatTools } from '../rev6/pull/chat.mjs';
import { chatsTool } from '../rev5/chats-tool.mjs';

const NOTICE = '[Automated event from albot-mac2: door grant g1] Tool: /tmp/door-tool-x';

function setup(t, { door = null, homeReply = null, homeThrows = null } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'chat-cross-host-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'webchat-service-token'), 'tok\n');
  const local = [], viaDoor = [];
  const fetchImpl = async (url, init) => { local.push(JSON.parse(init.body)); return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, where: 'local' }) }; };
  const runDoor = async (peer, cmd) => {
    const payload = JSON.parse(Buffer.from(/--b64 (\S+)/u.exec(cmd)[1], 'base64').toString('utf8'));
    viaDoor.push({ tool: peer.tool, script: /rev6\/pull\/(\S+?)"/u.exec(cmd)[1], payload });
    if (homeThrows) throw new Error(homeThrows);
    return `noise\n${JSON.stringify({ agentCall: 1, ...(homeReply || { status: 200, body: { ok: true, where: 'home' } }) })}\n`;
  };
  const chat = createChatTools({ env: { TOPHAT_SECRETS_DIR: dir, TOPHAT_WEBCHAT_AGENT_URL: 'http://x/api/agent' }, conversationId: 'c-1', fetchImpl, runDoor,
    door: () => (door ? { grant: 'g1', notice: door } : null) });
  return { chat, local, viaDoor };
}

test('with a door, rename, archive and handoff go home through agent-call.mjs, carrying this chat id', async (t) => {
  const { chat, local, viaDoor } = setup(t, { door: NOTICE });
  assert.equal((await chat.chat_rename({ title: 'Mantis / pool : done' })).where, 'home');
  await chat.chat_archive({});
  const handed = await chat.chat_handoff({ conversation_id: '56212dd1-session-of-the-team-host', text: 'owed: x' });
  assert.match(handed.via, /^home/);
  assert.equal(local.length, 0, 'nothing went to the team host webchat');
  assert.deepEqual(viaDoor.map((v) => [v.script, v.payload.op, v.payload.conversationId]), [['agent-call.mjs', 'rename', 'c-1'], ['agent-call.mjs', 'archive', 'c-1'], ['agent-call.mjs', 'handoff', 'c-1']]);
  assert.equal(viaDoor[2].payload.target, '56212dd1-session-of-the-team-host');
  assert.equal(viaDoor[0].tool, '/tmp/door-tool-x');
});

test('without a door the op goes to this host webchat, as before', async (t) => {
  const { chat, local, viaDoor } = setup(t);
  assert.equal((await chat.chat_rename({ title: 'x' })).where, 'local');
  assert.equal(viaDoor.length, 0);
  assert.deepEqual(local[0], { op: 'rename', title: 'x', conversationId: 'c-1' });
});

test('a home that cannot be reached falls back to this host and says so; a real error from home is returned, not retried here', async (t) => {
  const down = setup(t, { door: NOTICE, homeThrows: 'door answered nothing in 15000 ms' });
  const out = await down.chat.chat_archive({});
  assert.equal(out.where, 'local');
  assert.match(out.home_unreached, /door answered nothing/);
  const refused = setup(t, { door: NOTICE, homeReply: { status: 404, body: { error: 'no conversation zzz on this host; asked pinkbot-tophat (not there)' } } });
  const r = await refused.chat.chat_handoff({ conversation_id: 'zzz', text: 'x' });
  assert.match(r.error, /asked pinkbot-tophat/);
  assert.equal(refused.local.length, 0);
});

test('chats read: an id this store lacks is resolved across hosts, never answered with a bare "no chat"', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'chats-cross-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { DatabaseSync } = await import('node:sqlite');
  const file = path.join(dir, 'events.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE conversations (id TEXT PRIMARY KEY, title TEXT, created_at TEXT, updated_at TEXT, turns INTEGER, archived INTEGER, automated INTEGER, session_id TEXT);
    CREATE TABLE events (cursor INTEGER PRIMARY KEY, conversation_id TEXT, kind TEXT, at TEXT, content TEXT);`);
  db.prepare('INSERT INTO conversations VALUES (?,?,?,?,?,?,?,?)').run('bae96b5a-home', 'mantis chat', '2026-11-30T19:00:00Z', '2026-11-30T20:00:00Z', 1, 0, 0, 'home-session');
  db.prepare('INSERT INTO events VALUES (?,?,?,?,?)').run(1, 'bae96b5a-home', 'message.user', '2026-11-30T19:00:00Z', JSON.stringify({ text: 'hello from mantis' }));
  db.close();
  const here = await chatsTool({ id: '56212dd1-team-session' }, { path: file, env: {}, resolve: async () => ({ conversationId: 'bae96b5a-home' }) });
  assert.match(here, /hello from mantis/);
  const there = await chatsTool({ id: 'only-on-peer-1' }, { path: file, env: {}, resolve: async () => ({ conversationId: 'p-9', host: 'pinkbot-tophat', hostLabel: 'pinkbot' }) });
  assert.match(there.error, /lives on pinkbot as conversation p-9/);
  const none = await chatsTool({ id: 'nowhere-123' }, { path: file, env: {}, resolve: async () => ({ error: 'no conversation nowhere-123 on this host; asked pinkbot-tophat (not there)' }) });
  assert.match(none.error, /asked pinkbot-tophat/);
});
