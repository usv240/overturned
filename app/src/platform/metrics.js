// Daily counters for the Health screen, stored in Forge KVS under
// "metric:YYYY-MM-DD". Jobs add their counts once per phase, not per row, to
// keep storage writes low. Under concurrency the counts are approximate; the
// Health screen says "about" where that matters.
import { kvs } from '@forge/kvs';

export const today = () => new Date().toISOString().slice(0, 10);
const key = (day) => `metric:${day}`;

// Adds counts, for example add({ jiraCalls: 12, jira429: 1 }).
export async function add(counts, day = today()) {
  const current = (await kvs.get(key(day))) ?? {};
  for (const [k, v] of Object.entries(counts)) {
    if (typeof v === 'number' && Number.isFinite(v)) current[k] = (current[k] ?? 0) + v;
  }
  current.updatedAt = new Date().toISOString();
  await kvs.set(key(day), current);
  return current;
}

// Records when a platform capability last did work, for the stack strip.
// Pass several at once (one read, one write) so parallel calls cannot overwrite each other.
export async function touch(...capabilities) {
  const all = (await kvs.get('metric:lastUsed')) ?? {};
  const now = new Date().toISOString();
  for (const c of capabilities.flat()) all[c] = now;
  await kvs.set('metric:lastUsed', all);
}

export async function lastUsed() {
  return (await kvs.get('metric:lastUsed')) ?? {};
}

// The last n days of counters, newest last.
export async function recent(days = 7) {
  const out = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    out.push({ day: d, ...((await kvs.get(key(d))) ?? {}) });
  }
  return out;
}
