// The chats every spec starts from: 40 short chats spread over nine days, one long transcript. Ported from the albot3 suite's
// seed, using the same store API (src/lib/server/store.js openStore: ensureConversation, append).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { openStore } from '../src/lib/server/store.js';

const TOPICS = [
  'synthetic signal processing example',
  'the sample transfer ledger',
  'sample records filing',
  'frecency ranking in the sidebar',
  'Cloudflare tunnel ingress rules',
  'the OpenAlex backoff budget',
  'passkey enrolment on a new phone'
];
const LOREM = 'The relevant detail is that the measurement was taken twice and the second run agreed with the first to within a percent.';

export function seed(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const store = openStore(dbPath);
  const day = 86_400_000;
  const base = Date.now() - 9 * day;

  for (let index = 0; index < 40; index += 1) {
    const id = `seed-${String(index).padStart(3, '0')}`;
    const at = (offset) => new Date(base + index * 3_600_000 - (index % 7) * day + offset).toISOString();
    store.ensureConversation(id, { at: at(0), cwd: process.cwd(), settings: {} });
    store.append(id, 'conversation.created', { title: `Seed chat ${index}` }, { at: at(0) });
    store.append(id, 'message.user', { itemId: `${id}-u0`, text: `Seed chat ${index}: ${TOPICS[index % TOPICS.length]}` }, { at: at(1000) });
    store.append(id, 'assistant.message', { itemId: `${id}-a0`, text: `Looking at ${TOPICS[index % TOPICS.length]}. ${LOREM}` }, { at: at(2000) });
    store.append(id, 'run.completed', { costUsd: 0.01 }, { at: at(90_000) });
  }

  const long = 'seed-long';
  const longBase = base - 20 * day;
  store.ensureConversation(long, { at: new Date(longBase).toISOString(), cwd: process.cwd(), settings: {} });
  store.append(long, 'conversation.created', { title: 'Long transcript' }, { at: new Date(longBase).toISOString() });
  for (let index = 0; index < 400; index += 1) {
    const at = new Date(longBase + index * 60_000).toISOString();
    store.append(long, 'message.user', { itemId: `${long}-u${index}`, text: `Question ${index} about synthetic focusing` }, { at });
    store.append(long, 'assistant.message', { itemId: `${long}-a${index}`, text: `Answer ${index}. ${LOREM} The needle phrase is aberration-correction-${index}.` }, { at });
  }
  store.close?.();
}
