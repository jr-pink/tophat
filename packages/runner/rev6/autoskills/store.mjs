// Procedural memory: the autoskills/ folder beside the memory store. One INDEX.md (the routing table, one line per
// slug: task type -> tool) and one <slug>/SKILL.md per slug (tool, verbs, workflows, pitfalls). The folder is plain
// files in a git dir that one writer (the owner's agent) commits to; the runner only reads it. Missing folder: every
// function here returns null/empty and the runner behaves as before.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { memoryDb } from '../base/paths.mjs';

export const SLUG = /^[a-z][a-z0-9-]{0,40}$/;

/** TOPHAT_RUNNER_AUTOSKILLS_DIR, else autoskills/ next to the memory store file. Null when it is not a directory. */
export function autoskillsDir(env = process.env) {
  let dir = env.TOPHAT_RUNNER_AUTOSKILLS_DIR || null;
  if (!dir) { try { dir = join(dirname(memoryDb(env)), 'autoskills'); } catch { return null; } }
  try { return statSync(dir).isDirectory() ? dir : null; } catch { return null; }
}

function parseSkill(text, slugFromDir) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split('\n')) { const i = line.indexOf(': '); if (i > 0) fm[line.slice(0, i).trim()] = line.slice(i + 2).trim(); }
  const slug = fm.slug || slugFromDir;
  if (!SLUG.test(slug) || slug !== slugFromDir) return null;
  return { slug, title: fm.title || slug, triggers: (fm.triggers || '').split(';').map((t) => t.trim()).filter(Boolean), tools: fm.tools || '', body: m[2].trim() };
}

const cache = new Map(); // dir -> { stamp, skills }
/** Every skill in the folder, re-read only when a SKILL.md or INDEX.md changed (size and mtime of each). */
export function loadSkills(dir) {
  if (!dir) return [];
  let names;
  try { names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && SLUG.test(d.name)).map((d) => d.name).sort(); } catch { return []; }
  const stat = (p) => { try { const s = statSync(p); return `${s.size}:${s.mtimeMs}`; } catch { return '-'; } };
  const stamp = names.map((n) => `${n}=${stat(join(dir, n, 'SKILL.md'))}`).join('|');
  const hit = cache.get(dir);
  if (hit?.stamp === stamp) return hit.skills;
  const skills = [];
  for (const n of names) { try { const s = parseSkill(readFileSync(join(dir, n, 'SKILL.md'), 'utf8'), n); if (s) skills.push(s); } catch { /* unreadable skill: skipped */ } }
  cache.set(dir, { stamp, skills });
  return skills;
}

/** The routing table text (INDEX.md), or null. */
export function indexText(dir) {
  if (!dir) return null;
  try { return readFileSync(join(dir, 'INDEX.md'), 'utf8').trim() || null; } catch { return null; }
}

/** The one-call loader the `skill` tool and the auto-loader share: a slug's SKILL.md, or the slug list for an unknown one. */
export function skillText(dir, slug) {
  const skills = loadSkills(dir);
  if (!skills.length) return { error: 'no autoskills folder on this machine' };
  const s = skills.find((k) => k.slug === String(slug || '').trim().toLowerCase());
  if (!s) return { error: `no skill "${slug}"; slugs: ${skills.map((k) => k.slug).join(', ')}` };
  return `# ${s.slug}: ${s.title}\ntools: ${s.tools}\n\n${s.body}`;
}

export const SKILL_TOOL = {
  name: 'skill',
  description: 'Load one skill from the autoskills routing table in your instructions: the tool, its verbs, the common workflows and the pitfalls for that kind of task. Call it with the slug before you search or answer from memory when the table names a tool for the task (location, tracking, mail, messages, payments, notes ...).',
  input_schema: { type: 'object', additionalProperties: false, properties: { slug: { type: 'string', description: 'the slug before the colon in a table line, for example location or tracking' } }, required: ['slug'] },
};

/** The system-prompt paragraph: the table, and the one instruction on how to use it. Null when there is no table. */
export function autoskillsPrompt(env = process.env) {
  if (env.TOPHAT_RUNNER_AUTOSKILLS === '0') return null;
  const table = indexText(autoskillsDir(env));
  return table ? `Procedural memory (autoskills): before you search, ask or say a tool does not exist, check this table; a skill is loaded with the skill tool (one call, slug only) and may already be in context as a Skill block.\n${table}` : null;
}
