// An Agent call whose result is only the launch receipt leaves the subagent running, so its card reads "launched";
// "done" is for a result that is the subagent's own.
import assert from 'node:assert/strict';
import test from 'node:test';
import { translateAll, agentLaunched, subagentReport } from '../src/lib/server/translate.js';
import { CONTRACT_VERSION, SCHEMA_HASH } from '../src/lib/core/contract.js';
import { conversationItems, emptyState, reduceEvents } from '../src/lib/core/reducer.js';

const call = (id) => ({ type: 'assistant', session_id: 's', message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id, name: 'Agent', input: { description: 'Fix card', subagent_type: 'general' } }] } });
const result = (id, content, extra = {}) => ({ type: 'user', session_id: 's', uuid: `u-${id}`, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] }, ...extra });

test('a background launch receipt is a launch, a real report is not', () => {
  const receipt = JSON.stringify({ agent_id: 'agent_ab12cd34', status: 'running', note: 'running in the background; its report arrives on its own' });
  assert.equal(agentLaunched({ content: receipt }, {}), true);
  assert.equal(agentLaunched({ content: 'Fixed it. Tests pass.' }, {}), false);
  assert.equal(agentLaunched({ content: receipt, is_error: true }, {}), false);
});

test('translate marks the completed event launched only for a receipt', () => {
  const receipt = JSON.stringify({ agent_id: 'agent_ab12cd34', status: 'running', note: 'running in the background; its report arrives on its own' });
  const a = translateAll([call('t1'), result('t1', receipt)]).events.filter((e) => e.kind === 'agent.completed');
  assert.equal(a.length, 1);
  assert.equal(a[0].content.launched, true);
  const b = translateAll([call('t2'), result('t2', 'All done.')]).events.filter((e) => e.kind === 'agent.completed');
  assert.equal(b[0].content.launched, undefined);
});

test('the reducer holds a launched card as launched, and a real report as completed', () => {
  const run = (launched) => {
    const wrap = (kind, content, cursor) => ({ contract_version: CONTRACT_VERSION, schema_hash: SCHEMA_HASH, kind, content, conversation_id: 'c1', event_id: `e${cursor}`, cursor, at: cursor });
    const state = reduceEvents(emptyState(), [
      wrap('agent.started', { agentId: 'a1', agentType: 'general', description: 'Fix card' }, 1),
      wrap('agent.completed', { agentId: 'a1', result: 'r', ...(launched ? { launched: true } : {}) }, 2)
    ]);
    return conversationItems(state, 'c1').find((item) => item.type === 'agent').state;
  };
  assert.equal(run(true), 'launched');
  assert.equal(run(false), 'completed');
});

test('the report block of a background subagent is parsed by run id and status', () => {
  const block = '[Subagent report context for the assistant, not owner-visible]\nsubagent agent_ab12cd34 (Fix card (v2)) is done, cost 0.5 USD.\nAll shipped.\nTests pass.\n\n[Inbox context]';
  assert.deepEqual(subagentReport(block), { runId: 'agent_ab12cd34', status: 'done', result: 'All shipped.\nTests pass.\n\n[Inbox context]' });
  assert.equal(subagentReport('[Subagent check-in context]\nsubagent agent_ab12cd34 (x) is running'), null);
  assert.equal(subagentReport('hello'), null);
});

test('the report moves the launched card to done, failed or cancelled by run id, and an unknown run id changes nothing', () => {
  const receipt = (n) => JSON.stringify({ agent_id: `agent_0000000${n}`, status: 'running', note: 'running in the background; its report arrives on its own' });
  const report = (n, status) => ({ type: 'user', session_id: 's', uuid: `r${n}`, isSynthetic: true, message: { role: 'user', content: [{ type: 'text', text: `[Subagent report context for the assistant, not owner-visible]\nsubagent agent_0000000${n} (job ${n}) is ${status}.\nresult ${n}` }] } });
  const msgs = [call('t1'), result('t1', receipt(1)), call('t2'), result('t2', receipt(2)), call('t3'), result('t3', receipt(3)), report(1, 'done'), report(2, 'failed'), report(3, 'cancelled'), report(9, 'done')];
  const events = [];
  const t = translateAll(msgs);
  events.push(...t.events);
  const wrap = (e, i) => ({ contract_version: CONTRACT_VERSION, schema_hash: SCHEMA_HASH, kind: e.kind, content: e.content, conversation_id: 'c1', event_id: `e${i}`, cursor: i + 1, at: i + 1 });
  const state = reduceEvents(emptyState(), events.map(wrap));
  const cards = conversationItems(state, 'c1').filter((item) => item.type === 'agent');
  assert.deepEqual(cards.map((c) => c.state), ['completed', 'failed', 'cancelled']);
  assert.equal(cards[0].result, 'result 1');
});
