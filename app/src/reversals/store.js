// Reversals in Forge KVS (DESIGN.md 5.3, 7.3).
//
//   rv:{issueId}:{changelogId}   one reversal
//   events:recent                the last 50 status events seen, with the decision
//
// Listing uses a key-prefix query, which is all KVS offers and is enough here:
// a desk sees a handful of reversals a week. (DESIGN 5.3 planned custom
// entities with indexes; a prefix query does the same job at this scale.)
import { kvs, WhereConditions } from '@forge/kvs';

export const reversalId = (issueId, changelogId) => `rv:${issueId}:${changelogId}`;

// States a person still has to act on, in the order they sort on screen.
export const OPEN_STATES = ['needs_note', 'needs_input', 'failed_check', 'awaiting_rule', 'proposed', 'detected', 'proposing', 'confirmed'];
export const CLOSED_STATES = ['no_rule', 'dismissed', 'applied'];

export async function getReversal(id) {
  return kvs.get(id);
}

export async function saveReversal(r) {
  r.updatedAt = new Date().toISOString();
  await kvs.set(r.id, r);
  return r;
}

/** Creates the reversal unless it already exists. Returns { created, reversal }. */
export async function createReversal(fields) {
  const id = reversalId(fields.issueId, fields.changelogId);
  const existing = await kvs.get(id);
  if (existing) return { created: false, reversal: existing };
  const r = { id, state: 'detected', detectedAt: new Date().toISOString(), history: [], ...fields };
  r.history.push({ at: r.detectedAt, state: 'detected', by: fields.via });
  await saveReversal(r);
  return { created: true, reversal: r };
}

export async function setState(r, state, extra = {}, by = 'app') {
  Object.assign(r, extra, { state });
  r.history = [...(r.history ?? []), { at: new Date().toISOString(), state, by }].slice(-30);
  return saveReversal(r);
}

export async function listReversals() {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('rv:')).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const it of page.results) out.push(it.value);
    cursor = page.nextCursor;
  } while (cursor);
  return out.sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
}

export async function noteEvent(entry) {
  const list = (await kvs.get('events:recent')) ?? [];
  list.unshift({ at: new Date().toISOString(), ...entry });
  await kvs.set('events:recent', list.slice(0, 50));
}
