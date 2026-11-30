// The auto-router: which skills does this owner message need loaded before the model answers. One small, fast model
// reads the routing table and the message and names at most two slugs ({"skills":[...]} or []); the Skill block that
// carries their SKILL.md goes beside the search block of the same turn. Measured against BM25, bge-small
// embeddings and Haiku/Sonnet on 384 real owner messages in ~/.local/state/tophat-albot6/workspace/autoskills-bench (README there).
// No route, no key, a timeout or a bad answer all mean "no skill loaded": the table in the system prompt and the
// `skill` tool stay, so a failed router costs nothing but the shortcut.
import { readFileSync } from 'node:fs';
import { contextBlock } from '../pull/context.mjs';
import { anthropicHeaders } from '../pull/credentials.mjs';
import { baseUrl } from '../pull/wire.mjs';
import { routeFor } from '../pull/routes.mjs';
import { autoskillsDir, indexText, loadSkills, skillText } from './store.mjs';

const INSTRUCTIONS = 'You route one message the owner typed to his assistant to the skills the assistant should load before it answers. Skills are listed below as `slug: task type`. '
  + 'Answer ONLY with JSON like {"skills":["slug1","slug2"]}: at most two slugs, best first; a slug is the word before the colon, not a description. '
  + 'Use {"skills":[]} when no tool skill applies (general chat, UI or design feedback, coding discussion, physics or medical questions, plain opinions).\n\n';

/** The router's model: TOPHAT_RUNNER_AUTOSKILLS_MODEL; else claude-haiku-5-5 where the runner has an Anthropic key file, else gpt-oss-120b
 * (served by its config.json rev5.modelRoutes entry). A claude-* model is called on the Anthropic Messages API, any other through its route. */
export const routerModel = (env = process.env) => env.TOPHAT_RUNNER_AUTOSKILLS_MODEL || (env.TOPHAT_RUNNER_API_KEY_FILE ? 'claude-haiku-5-5' : 'gpt-oss-120b');
export const routerTimeoutMs = (env = process.env) => Number(env.TOPHAT_RUNNER_AUTOSKILLS_TIMEOUT_MS) || 2500;

/** Parse a model answer into valid slugs (at most two, in order, no repeats); anything unparseable is []. */
export function parseSlugs(text, known) {
  const m = /\{[\s\S]*?\}/.exec(String(text || ''));
  let list = [];
  try { list = JSON.parse(m?.[0] ?? '{}').skills; } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  const out = [];
  for (const s of list) if (typeof s === 'string' && known.has(s) && !out.includes(s)) out.push(s);
  return out.slice(0, 2);
}

/** One request to the router model: the Anthropic Messages API for claude-*, else an OpenAI-compatible chat-completions route.
 * `fetchImpl`, `route` and `model` are for tests. Returns { ok, text } or { ok: false, reason }. */
export async function completeRoute({ system, user, env = process.env, fetchImpl = globalThis.fetch, route = null, signal, model = routerModel(env) }) {
  if (/^claude-/.test(model)) {
    let headers;
    try { headers = anthropicHeaders(env, 'pipes'); } catch (error) { return { ok: false, reason: `no key: ${String(error?.message || error).slice(0, 60)}` }; }
    const res = await fetchImpl(`${baseUrl(env)}/v1/messages`, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ model, max_tokens: 400, system, messages: [{ role: 'user', content: user }] }) });
    if (!res.ok) return { ok: false, reason: `http ${res.status}` };
    const j = await res.json();
    return { ok: true, text: (j?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('') };
  }
  const r = route || routeFor(model, env);
  if (!r) return { ok: false, reason: 'no route' };
  let key;
  try { key = readFileSync(r.keyFile, 'utf8').trim(); } catch { return { ok: false, reason: 'no key file' }; }
  const res = await fetchImpl(`${r.baseUrl}/chat/completions`, { method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, 'user-agent': 'tophat-autoskills/1' },
    body: JSON.stringify({ ...r.body, model: r.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0, [r.maxTokensField]: 400, reasoning_effort: 'low' }) });
  if (!res.ok) return { ok: false, reason: `http ${res.status}` };
  const j = await res.json();
  return { ok: true, text: j?.choices?.[0]?.message?.content || '' };
}

/** The routing prompt: the table, then each skill's title and typical asks (the measured best prompt: table alone loses 12 points). */
export function routingPrompt(table, skills) {
  return `${INSTRUCTIONS}${table}\n\nSkill descriptions:\n${skills.map((s) => `- ${s.slug}: ${s.title}. Typical asks: ${s.triggers.join('; ')}. Tools: ${s.tools}`).join('\n')}`;
}

/** Route one message: { slugs, ms, reason }. Never throws; slugs [] on any failure. */
export async function routeMessage(text, { env = process.env, complete = completeRoute, fetchImpl, route } = {}) {
  const started = Date.now(), dir = autoskillsDir(env), table = indexText(dir), skills = loadSkills(dir);
  if (!table || !skills.length) return { slugs: [], ms: 0, reason: 'no table' };
  const known = new Set(skills.map((s) => s.slug));
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), routerTimeoutMs(env));
  try {
    const r = await complete({ system: routingPrompt(table, skills), user: String(text || '').slice(0, 2000), env, fetchImpl, route, signal: ac.signal });
    return r.ok ? { slugs: parseSlugs(r.text, known), ms: Date.now() - started, reason: 'ok' } : { slugs: [], ms: Date.now() - started, reason: r.reason };
  } catch (error) { return { slugs: [], ms: Date.now() - started, reason: ac.signal.aborted ? 'timeout' : String(error?.message || error).slice(0, 80) }; }
  finally { clearTimeout(timer); }
}

/**
 * The prefetch pass: a promise of a Skill context block (or null), for prefetchPasses to hand to the turn. TOPHAT_RUNNER_AUTOSKILLS=0
 * turns it off. The block names the routing, not a command: the loaded skill is evidence about which tool to use.
 */
export function autoskillPass(text, saidAt, { env = process.env, ...deps } = {}) {
  if (env.TOPHAT_RUNNER_AUTOSKILLS === '0' || !autoskillsDir(env)) return null;
  return routeMessage(text, { env, ...deps }).then((r) => {
    if (!r.slugs.length) return null;
    const dir = autoskillsDir(env);
    const parts = r.slugs.map((s) => skillText(dir, s)).filter((t) => typeof t === 'string');
    return parts.length ? contextBlock('Skill', `for the owner message at ${saidAt}, routed to ${r.slugs.join(', ')} in ${r.ms} ms; the skill text is the standing procedure for this kind of task, load another with the skill tool if it does not fit.\n\n${parts.join('\n\n---\n\n')}`) : null;
  }, () => null);
}
