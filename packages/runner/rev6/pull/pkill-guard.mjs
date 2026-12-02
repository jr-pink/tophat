// `pkill -f PAT` / `pgrep -f PAT` match full argv, and the ssh (or bash -c) that carries the command has PAT in its own argv, so the kill takes
// out the very session running it (exit 255 / 143, work half done). The shell tool fixes it in place: the first letter or digit of PAT goes into a
// bracket class ('record_cams.py' -> '[r]ecord_cams.py'), which matches the target but not its own text, and the command runs as the model meant.
// Quoted patterns keep their quotes; an unquoted one gets backslash-escaped brackets (\[r\]ecord), which survives any nesting of ssh / bash -c quotes
// and cannot glob. Without -f (name match) nothing changes. TOPHAT_PKILL_GUARD=0 turns it off.
const RE = /\b(pkill|pgrep)\b((?:\s+-[A-Za-z0-9]+(?:\s+[A-Za-z0-9_,.]+)?|\s+--[a-z-]+)*)\s+(?:--\s+)?(['"]?)([^\s'";|&)]+)\3/g;
export function fixSelfMatchingKills(command, env = {}) {
  const text = String(command || '');
  if (env.TOPHAT_PKILL_GUARD === '0') return { command: text, fixed: [] };
  const fixed = [];
  const out = text.replace(RE, (match, tool, flags, q, pat) => {
    if (!/(^|\s)-[A-Za-z0-9]*f/.test(flags) && !/--full\b/.test(flags)) return match;
    if (/\[[^\]]+\]/.test(pat)) return match;
    const at = pat.search(/[A-Za-z0-9]/);
    if (at < 0) return match;
    const open = q ? '[' : '\\[', close = q ? ']' : '\\]';
    const next = `${pat.slice(0, at)}${open}${pat[at]}${close}${pat.slice(at + 1)}`;
    fixed.push(`${tool} -f ${pat}`);
    return match.slice(0, match.length - 2 * q.length - pat.length) + q + next + q;
  });
  return { command: out, fixed };
}
