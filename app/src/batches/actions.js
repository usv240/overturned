// What a person does with a batch, from resolvers as the signed-in person
// (DESIGN.md 7.5). Holding or releasing a row changes only the batch and the
// request's own audit record; the request itself is not touched.
import api from '@forge/api';
import { kvs } from '@forge/kvs';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { getConfig } from '../services/config.js';
import { getReversal } from '../reversals/store.js';
import { appendAudit } from '../reversals/jiraRead.js';
import { getBatch, saveBatch, getRows, updateRow } from './store.js';
import { startBatch } from './build.js';
import { LANES } from '../engine/redecide.js';
import { getJob } from '../platform/jobs.js';
import { requireProjectPermission } from '../platform/permissions.js';

const countOf = (rows) => Object.fromEntries(LANES.map((l) => [l, rows.filter((x) => x.lane === l).length]));

/**
 * While a batch applies, its saved counts change only when a run ends; the job
 * heartbeat (at most every 10 s) carries the live count. Merge it in, so the
 * progress line moves during the run. Never lowers a saved count.
 */
export async function withLiveApply(b) {
  if (b?.state !== 'applying' || !b.applied) return b;
  const job = await getJob(`apply:${b.id}`).catch(() => null);
  const live = job?.progress?.done;
  if (typeof live !== 'number') return b;
  const saved = b.applied.done + b.applied.skipped;
  if (live <= saved) return b;
  return { ...b, applied: { ...b.applied, done: b.applied.done + (live - saved) } };
}

/** The batch with every row, each lane sorted by request key. */
export async function batchView(id) {
  const b = await withLiveApply(await getBatch(id));
  if (!b) throw new Error('This batch was not found.');
  if (['building', 'failed'].includes(b.state)) return { ...b, rows: [] };
  const rows = await getRows(b);
  const num = (k) => Number(String(k).split('-')[1] ?? 0);
  rows.sort((a, c) => num(a.key) - num(c.key));
  return { ...b, counts: countOf(rows), rows };
}

async function loadForChange(id, key) {
  const b = await getBatch(id);
  if (!b || b.state !== 'ready') throw new Error('This batch is not ready.');
  if (b.approvedAt) throw new Error('This batch is approved already.');
  const config = await getConfig();
  await requireProjectPermission(config.projectKey);
  return { b, config };
}

/** Holds an owed row for a person, with a reason. */
export async function holdRow(id, key, reason, accountId) {
  const text = String(reason ?? '').trim().slice(0, 300);
  if (!text) throw new Error('Write a short reason for holding this request.');
  const { b } = await loadForChange(id, key);
  const row = await updateRow(b, key, null);
  if (!row || row.lane !== 'owed') throw new Error(`${key} is not in "Now a yes".`);
  await updateRow(b, key, { lane: 'held', code: 'held_by_person', reason: `held by a person: ${text}`, person: { by: accountId, at: new Date().toISOString(), reason: text, from: row.reason } });
  b.persons = { ...(b.persons ?? {}), [key]: { lane: 'held', by: accountId, reason: text, at: new Date().toISOString() } };
  await saveBatch(b);
  await appendAudit(jiraClient(api.asApp(), { corr: b.id }), key, { type: 'held', batch: b.id, by: accountId, reason: text });
  log.info('batch.held', { corr: b.id, key });
  return batchView(id);
}

/** Releases a held row back to owed, only with a reason. */
export async function releaseRow(id, key, reason, accountId) {
  const text = String(reason ?? '').trim().slice(0, 300);
  if (!text) throw new Error('Write a short reason for releasing this request.');
  const { b } = await loadForChange(id, key);
  const row = await updateRow(b, key, null);
  if (!row || row.lane !== 'held') throw new Error(`${key} is not in "Needs a person".`);
  if (!row.before?.length) throw new Error(`${key} cannot be released: its fields did not fail the old rule.`);
  await updateRow(b, key, { lane: 'owed', code: 'released_by_person', reason: `released by a person: ${text}`, person: { by: accountId, at: new Date().toISOString(), reason: text, from: row.reason } });
  b.persons = { ...(b.persons ?? {}), [key]: { lane: 'owed', by: accountId, reason: text, at: new Date().toISOString() } };
  await saveBatch(b);
  await appendAudit(jiraClient(api.asApp(), { corr: b.id }), key, { type: 'released', batch: b.id, by: accountId, reason: text });
  log.info('batch.released', { corr: b.id, key });
  return batchView(id);
}

/** Every batch, newest first, for the Records screen. */
// The apply-test batch (Health) is on its own desk: Records lists it, Rovo does not.
export async function batchesList({ includeTests = true, limit = 50 } = {}) {
  const n = (await kvs.get('seq:batch')) ?? 0;
  const out = [];
  for (let i = n; i >= 1 && out.length < limit; i -= 1) {
    const b = await getBatch(`B-${i}`);
    if (b && (includeTests || !b.scaleTest)) out.push(b);
  }
  return out;
}

/**
 * The newest batch on the desk (not the apply test), or null before the first one.
 * Home and the get-batch "latest" tool use it. Returns the stored batch, so a caller
 * may save it back; merge the live apply count with withLiveApply only for display.
 */
export async function latestBatch() {
  const [b] = await batchesList({ includeTests: false, limit: 1 });
  return b ?? null;
}

/** Builds the batch again (after a failure, or for a rule confirmed before batches existed). */
export async function rebuildBatch(reversalId) {
  const r = await getReversal(reversalId);
  if (!r || r.state !== 'confirmed') throw new Error('Only a confirmed rule has a batch.');
  const old = r.batchId ? await getBatch(r.batchId) : null;
  if (old?.approvedAt) throw new Error('This batch is approved already.');
  if (old?.state === 'building') throw new Error('The batch is being built now.');
  const config = await getConfig();
  await requireProjectPermission(config.projectKey);
  const id = await startBatch(r);
  return { id };
}
