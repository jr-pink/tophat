// Procedural memory: the autoskills folder, its loader, the `skill` tool, the system-prompt table and the router pass.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SKILL_TOOL, autoskillsDir, autoskillsPrompt, indexText, loadSkills, skillText } from '../rev6/autoskills/store.mjs';
import { autoskillPass, parseSlugs, routeMessage } from '../rev6/autoskills/router.mjs';
import { prefetchPasses } from '../rev6/pull/prefetch.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'autoskills-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const skill = (slug, title, triggers, tools, body) => {
  mkdirSync(path.join(dir, slug), { recursive: true });
  writeFileSync(path.join(dir, slug, 'SKILL.md'), `---\nslug: ${slug}\ntitle: ${title}\ntriggers: ${triggers}\ntools: ${tools}\n---\n# ${slug}: ${title}\n\n${body}\n`);
};
skill('albot-findmy', 'Where a person is', 'where is X; how far is X', 'albot-findmy', 'Use `albot-findmy where NAME`.');
skill('albot-track', 'Package tracking', 'track my package', 'albot-track', 'Use `albot-track NUMBER`.');
mkdirSync(path.join(dir, 'Not-A-Slug'), { recursive: true });
writeFileSync(path.join(dir, 'Not-A-Slug', 'SKILL.md'), 'ignored');
writeFileSync(path.join(dir, 'INDEX.md'), '# autoskills\nalbot-findmy: where is X, location reminders\nalbot-track: package tracking\n');
const env = { TOPHAT_RUNNER_AUTOSKILLS_DIR: dir, HOME: dir };
const route = { name: 'gpt-oss-120b', baseUrl: 'https://example.invalid/v1', model: 'gpt-oss-120b', keyFile: path.join(dir, 'key'), body: {}, maxTokensField: 'max_tokens' };
writeFileSync(route.keyFile, 'k\n');
const answering = (content, { status = 200, delay = 0 } = {}) => async (url, init) => {
  if (delay) await new Promise((r, j) => { const t = setTimeout(r, delay); init.signal?.addEventListener('abort', () => { clearTimeout(t); j(new Error('aborted')); }); });
  return { ok: status === 200, status, json: async () => ({ choices: [{ message: { content } }] }), _body: init.body };
};

test('the loader reads valid skills only, and re-reads a changed file', () => {
  assert.equal(autoskillsDir(env), dir);
  assert.deepEqual(loadSkills(dir).map((s) => s.slug), ['albot-findmy', 'albot-track']);
  skill('albot-track', 'Package tracking', 'track my package; where is my order', 'albot-track', 'Changed body.');
  assert.match(loadSkills(dir).find((s) => s.slug === 'albot-track').triggers.join('|'), /where is my order/);
});

test('no folder means no table, no skill, no pass', async () => {
  const none = { TOPHAT_RUNNER_AUTOSKILLS_DIR: path.join(dir, 'missing'), HOME: dir };
  assert.equal(autoskillsDir(none), null);
  assert.equal(autoskillsPrompt(none), null);
  assert.equal(autoskillPass('where is hux', 'now', { env: none }), null);
  assert.deepEqual(prefetchPasses('hi', 'now', { env: { ...none, TOPHAT_RUNNER_NO_RETRIEVAL: '1' } }), []);
});

test('the system-prompt table is the INDEX text, and off with TOPHAT_RUNNER_AUTOSKILLS=0', () => {
  assert.match(autoskillsPrompt(env), /albot-findmy: where is X/);
  assert.equal(autoskillsPrompt({ ...env, TOPHAT_RUNNER_AUTOSKILLS: '0' }), null);
  assert.match(indexText(dir), /albot-track: package tracking/);
});

test('the skill tool returns one SKILL.md, and names the slugs for an unknown one', () => {
  assert.equal(SKILL_TOOL.name, 'skill');
  assert.match(skillText(dir, 'albot-findmy'), /albot-findmy where NAME/);
  assert.match(skillText(dir, ' ALBOT-FINDMY '), /albot-findmy where NAME/);
  assert.match(skillText(dir, 'nope').error, /slugs: albot-findmy, albot-track/);
});

test('parseSlugs keeps known slugs, at most two, in order, and survives prose', () => {
  const known = new Set(['albot-findmy', 'albot-track', 'albot-mail']);
  assert.deepEqual(parseSlugs('{"skills":["albot-track","x","albot-findmy","albot-mail"]}', known), ['albot-track', 'albot-findmy']);
  assert.deepEqual(parseSlugs('Sure: {"skills":["albot-mail","albot-mail"]}', known), ['albot-mail']);
  assert.deepEqual(parseSlugs('not json', known), []);
  assert.deepEqual(parseSlugs('{"skills":"albot-mail"}', known), []);
  assert.deepEqual(parseSlugs('', known), []);
});

test('the router sends the table and the message to the route and loads what it names', async () => {
  let sent = null;
  const fetchImpl = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return answering('{"skills":["albot-findmy"]}')(url, init); };
  const r = await routeMessage('where is hux', { env, fetchImpl, route });
  assert.deepEqual(r.slugs, ['albot-findmy']);
  assert.equal(sent.url, 'https://example.invalid/v1/chat/completions');
  assert.match(sent.body.messages[0].content, /albot-track: package tracking/);
  assert.match(sent.body.messages[0].content, /albot-track: Package tracking\. Typical asks: track my package/);
  assert.equal(sent.body.messages[1].content, 'where is hux');
  const block = await autoskillPass('where is hux', '2026-11-27T22:00:00Z', { env, fetchImpl, route });
  assert.match(block.text, /^\[Skill context for the assistant/);
  assert.match(block.text, /albot-findmy where NAME/);
});

test('a claude router model goes to the Messages API with the runner key, anything else through its route', async () => {
  const keyFile = path.join(dir, 'anthropic-key'); writeFileSync(keyFile, 'sk-test\n');
  const cenv = { ...env, TOPHAT_RUNNER_API_KEY_FILE: keyFile };
  let seen = null;
  const fetchImpl = async (url, init) => { seen = { url, headers: init.headers, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '{"skills":["albot-track"]}' }] }) }; };
  const r = await routeMessage('where is my order', { env: cenv, fetchImpl });
  assert.deepEqual(r.slugs, ['albot-track']);
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen.headers['x-api-key'], 'sk-test');
  assert.equal(seen.body.model, 'claude-haiku-5-5');
  assert.equal('temperature' in seen.body, false, 'the 5.5 models reject a temperature');
  const viaRoute = await routeMessage('x', { env: { ...cenv, TOPHAT_RUNNER_AUTOSKILLS_MODEL: 'gpt-oss-120b' }, fetchImpl: answering('{"skills":["albot-findmy"]}'), route });
  assert.deepEqual(viaRoute.slugs, ['albot-findmy']);
  assert.equal((await routeMessage('x', { env: { ...env, TOPHAT_RUNNER_API_KEY_FILE: path.join(dir, 'nokey') }, fetchImpl })).reason.slice(0, 6), 'no key');
});

test('a router failure, timeout, bad answer or empty list loads nothing and never throws', async () => {
  assert.deepEqual((await routeMessage('x', { env, fetchImpl: answering('', { status: 500 }), route })).slugs, []);
  assert.deepEqual((await routeMessage('x', { env, fetchImpl: answering('{"skills":["bogus"]}'), route })).slugs, []);
  const slow = await routeMessage('x', { env: { ...env, TOPHAT_RUNNER_AUTOSKILLS_TIMEOUT_MS: '40' }, fetchImpl: answering('{"skills":["albot-track"]}', { delay: 400 }), route });
  assert.deepEqual([slow.slugs, slow.reason], [[], 'timeout']);
  assert.equal(await autoskillPass('x', 'now', { env, fetchImpl: answering('{"skills":[]}'), route }), null);
  assert.equal(await autoskillPass('x', 'now', { env, fetchImpl: answering('', { status: 500 }), route }), null);
  assert.deepEqual((await routeMessage('x', { env: { ...env, TOPHAT_RUNNER_AUTOSKILLS_DIR: path.join(dir, 'missing') }, route })).reason, 'no table');
});
