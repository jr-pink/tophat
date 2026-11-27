// The words of an owner message that the search is for. A chat that moves between hosts carries wire text around his words: the transcript the other
// host missed in front ("[Earlier in this chat, which ran elsewhere. ...]"), the door notice and the member-message line behind. Searching all of it
// made the query about "earlier chat", "background", "marker" and "door grant" (2026-11-27: the pinkbot-hosted chat's search read "[Earlier in this chat,
// which ran elsewhere. Background only; the owner's new message follows the ma…"), so the memory and peer legs answered that, not what he asked.
import { doorOf } from './door-tag.mjs';

const SEED_OPEN = /^\s*\[Earlier in this chat, which ran [^\]]*?\. Background only; the owner's new message follows the marker\.\]\n?/u;
const SEED_CLOSE = '[End of earlier transcript.]';
const MEMBER_LINE = /\n*\[Member message: written by a member of the group[^\]]*\]\s*$/u;
const CLOCK = /<runtime-clock>[\s\S]*?<\/runtime-clock>/gu;

/** `text` without the seed in front, the door notice and the member line behind, and the runtime clock; the text unchanged when nothing of his is left. */
export function queryText(text) {
  const raw = String(text ?? '');
  let s = raw;
  if (SEED_OPEN.test(s)) { const end = s.lastIndexOf(SEED_CLOSE); if (end >= 0) s = s.slice(end + SEED_CLOSE.length); }
  const notice = doorOf(s)?.notice;
  if (notice) s = s.replace(notice, '');
  s = s.replace(MEMBER_LINE, '').replace(CLOCK, '').trim();
  return s || raw.trim();
}
