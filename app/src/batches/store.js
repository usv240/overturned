// Batches in Forge KVS (DESIGN.md 5.3, 7.4).
//
//   seq:batch              the batch counter (B-1, B-2, ...)
//   batch:{id}             one batch: change, counts, state, who held or released what
//   batchrows:{id}:{n}     its rows, 200 to a chunk, every lane
//
// A desk's batch holds every refused request the change could touch: a few
// hundred rows on the sample desk. Chunks keep each value well under the KVS
// size limit; DESIGN 5.3's entity design is for desks far larger than this.
import { kvs } from '@forge/kvs';

export const CHUNK = 200;
const rowsKey = (id, n) => `batchrows:${id}:${n}`;

export async function nextBatchId() {
  const n = ((await kvs.get('seq:batch')) ?? 0) + 1;
  await kvs.set('seq:batch', n);
  return `B-${n}`;
}

export const getBatch = (id) => kvs.get(`batch:${id}`);

export async function saveBatch(b) {
  b.updatedAt = new Date().toISOString();
  await kvs.set(`batch:${b.id}`, b);
  return b;
}

export async function saveRows(id, rows) {
  const chunks = Math.ceil(rows.length / CHUNK);
  for (let n = 0; n < chunks; n += 1) await kvs.set(rowsKey(id, n), rows.slice(n * CHUNK, (n + 1) * CHUNK));
  return chunks;
}

export async function getRows(b) {
  const out = [];
  for (let n = 0; n < (b.chunks ?? 0); n += 1) out.push(...((await kvs.get(rowsKey(b.id, n))) ?? []));
  return out;
}

/**
 * Rewrites the one chunk that holds a row, after a person holds or releases it.
 * With no patch it only reads the row.
 */
export async function updateRow(b, key, patch) {
  for (let n = 0; n < (b.chunks ?? 0); n += 1) {
    const chunk = (await kvs.get(rowsKey(b.id, n))) ?? [];
    const i = chunk.findIndex((r) => r.key === key);
    if (i < 0) continue;
    if (!patch) return chunk[i];
    chunk[i] = { ...chunk[i], ...patch };
    await kvs.set(rowsKey(b.id, n), chunk);
    return chunk[i];
  }
  return null;
}
