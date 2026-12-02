// `pkill -f PAT` / `pgrep -f PAT` match full argv, and the ssh (or bash -c) that carries the command has PAT in its own argv, so the kill takes
// out the very session running it (exit 255 / 143, work half done). A bracket class in the pattern ('[v]scode-server') matches the target but
// not its own text, so that form is the exemption. Without -f (name match) is fine. TOPHAT_PKILL_GUARD=0 turns the guard off.
const RE = /\b(pkill|pgrep)\b((?:\s+-[A-Za-z0-9]+(?:\s+[A-Za-z0-9_,.]+)?|\s+--[a-z-]+)*)\s+(?:--\s+)?(['"]?)([^\s'";|&)]+)\3/g;
export function selfMatchingKills(command) {
  const bad = [];
  for (const m of String(command || '').matchAll(RE)) {
    const flags = m[2] || '';
    if (!/(^|\s)-[A-Za-z0-9]*f/.test(flags) && !/--full\b/.test(flags)) continue;
    if (/\[[^\]]+\]/.test(m[4])) continue;
    bad.push(`${m[1]}${flags} ${m[4]}`);
  }
  return bad;
}
export function pkillRefusal(command, env = {}) {
  if (env.TOPHAT_PKILL_GUARD === '0') return null;
  const bad = selfMatchingKills(command);
  if (!bad.length) return null;
  return `refused, nothing ran: \`${bad.join('` and `')}\` matches its own carrier (the ssh or bash -c whose argv contains the pattern) and would kill this very command. `
    + `Bracket one character so the pattern no longer matches its own text, e.g. pkill -f '[r]ecord_cams.py', or kill by pid (pgrep -f '[r]ecord_cams.py' then kill), or drop -f.`;
}
