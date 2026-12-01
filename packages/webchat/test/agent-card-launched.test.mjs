// An Agent call whose result is only the launch receipt leaves the subagent running, so its card reads "launched";
// "done" is for a result that is the subagent's own.
import assert from 'node:assert/strict';
import test from 'node:test';
import { translateAll, agentLaunched } from '../src/lib/server/translate.js';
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
