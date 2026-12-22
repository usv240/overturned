// Batch build (DESIGN.md 7.4): after a person confirms a rule, sort every
// earlier refused request into four lanes with a reason on every row.
//
// Runs in the ot-batch queue consumer, as the app. It only reads Jira; nothing
// here changes a request. Approving and reopening is a separate, later step
// that a person starts.
//
// Steps:
//   1. Read refused requests (narrowed to the changed category when the rule
//      is a category limit) and approved ones for the "already paid" check.
//   2. Run the engine once without notes to find the rows that would be owed.
//   3. For those rows only, read the public decline note and run again with
//      the second-reason guard. A sentence the word list cannot place holds the
//      row for a person (DESIGN 6.5 step 6, the no-AI path).
import api from '@forge/api';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { add, touch } from '../platform/metrics.js';
import { queueJob, jobRunning, beat, jobDone, jobFailed } from '../platform/jobs.js';
import { getConfig, policyVersion } from '../services/config.js';
import { sampleRequesters } from '../setup/job.js';
import { redecideLanes, LANES } from '../engine/redecide.js';
import { describeChange } from '../engine/policy.js';
import { pickDeclineNote } from '../engine/notes.js';
import { getReversal, saveReversal } from '../reversals/store.js';
import { readComments } from '../reversals/jiraRead.js';
import { nextBatchId, getBatch, saveBatch, saveRows } from './store.js';
import { touchedCategories, batchJql, searchRequests as search } from './search.js';

export { touchedCategories, batchJql };

export const BATCH_QUEUE = 'ot-batch';

/** Runs fn over items, at most `n` at a time. */
export async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i; i += 1; await fn(items[k]); }
  }));
}

/** Starts a batch for a confirmed reversal. Returns the batch id. */
export async function startBatch(r) {
  const id = await nextBatchId();
  await saveBatch({ id, reversalId: r.id, reversedKey: r.issueKey, state: 'building', startedAt: new Date().toISOString(), counts: null });
  r.batchId = id;
  await saveReversal(r);
  await queueJob({ kind: 'build', subject: id, queue: BATCH_QUEUE, body: { id } });
  return id;
}

export async function batchConsumer(event) {
  const b = await getBatch(event.body?.id);
  if (!b || b.state !== 'building') return;
  const t0 = Date.now();
  const r = await getReversal(b.reversalId);
  const config = await getConfig();
  const j = jiraClient(api.asApp(), { corr: b.id });
  const jobId = `build:${b.id}`;
  await jobRunning(jobId, { kind: 'build', subject: b.id, queue: BATCH_QUEUE, body: { id: b.id } });
  let read = 0;
  // Both searches report pages; 100 rows a page is close enough for progress.
  const onPage = async () => { read += 100; await beat(jobId, { progress: { done: read, unit: 'requests read' }, jiraCalls: j.stats.calls, retries429: j.stats.retries429 }); };
  try {
    // The rule as it stood before this change: the version the confirm replaced.
    const before = await policyVersion((r.policyVersionAfter ?? 2) - 1);
    if (!before) throw new Error(`Policy version ${(r.policyVersionAfter ?? 2) - 1} was not found.`);
    const change = { changes: r.proposal.changes, effective_from: r.proposal.effective_from ?? null };
    const cats = touchedCategories(change.changes, before);
    const [refused, approved] = await Promise.all([
      search(j, batchJql(config, config.statuses.refused, cats), config, { onPage }),
      search(j, batchJql(config, config.statuses.approved, cats), config, { onPage }),
    ]);
    const all = [...refused, ...approved];
    const reversal = { key: r.issueKey, reversed_on: r.reversedOn };
    const opts = { refused: config.statuses.refused, approved: config.statuses.approved, guardTerms: config.guard?.extraOtherReasonTerms ?? [] };

    // Pass 1, no notes: which rows would be owed?
    const first = redecideLanes(all, before, change, reversal, { ...opts, guard: false });
    const owedKeys = new Set(first.rows.filter((x) => x.lane === 'owed').map((x) => x.key));
    // Read the decline note for those rows only.
    const byKey = new Map(all.map((x) => [x.key, x]));
    await pool([...owedKeys], 4, async (key) => {
      const req = byKey.get(key);
      const comments = await readComments(j, key);
      req.decline_note = pickDeclineNote(comments, req.requester, r.reversedAt ?? new Date().toISOString()) ?? '';
    });
    // Pass 2, with the guard on the notes.
    const res = redecideLanes(all, before, change, reversal, { ...opts, guard: true, holdUnclear: true });

    const sample = await sampleRequesters(config);
    const rows = res.rows.map((row) => {
      const req = byKey.get(row.key);
      return {
        key: row.key, issueId: req.issueId, summary: req.summary, requesterId: req.requester, requesterName: req.requesterName, sampleRequester: sample.get(row.key) ?? null,
        category: req.category, amount: req.amount, submitted: req.submitted, expenseDate: req.expense_date,
        lane: row.lane, code: row.code, reason: row.reason,
        before: row.before.map((x) => x.reason), after: (row.after ?? []).map((x) => x.reason),
        guard: row.guard ?? null, declineNote: owedKeys.has(row.key) ? (req.decline_note || null) : null,
      };
    });
    const chunks = await saveRows(b.id, rows);
    Object.assign(b, {
      state: 'ready', counts: res.counts, chunks, builtAt: new Date().toISOString(), buildMs: Date.now() - t0,
      change: change.changes.map((c) => describeChange(c, before)).join('; '), effectiveFrom: change.effective_from,
      policyVersionBefore: before.version, policyVersionAfter: r.policyVersionAfter, read: { refused: refused.length, approved: approved.length },
      jiraCalls: j.stats.calls, persons: {},
    });
    await saveBatch(b);
    await add({
      batches: 1, batchesBuilt: 1, rowsOwed: res.counts.owed ?? 0, rowsHeld: res.counts.held ?? 0, rowsNotOwed: res.counts.notOwed ?? 0,
      jiraCalls: j.stats.calls, jira429: j.stats.retries429,
    });
    await jobDone(jobId, {
      progress: { done: all.length, total: all.length, unit: 'requests read' }, jiraCalls: j.stats.calls, retries429: j.stats.retries429,
      result: { counts: res.counts, ms: b.buildMs },
    });
    await touch('forgeQueue', 'forgeFunctions', 'forgeKvs', 'jiraRest', 'jsm');
    log.info('batch.built', { corr: b.id, reversal: r.id, counts: res.counts, ms: b.buildMs, jiraCalls: j.stats.calls });
  } catch (e) {
    Object.assign(b, { state: 'failed', error: String(e.message ?? e).slice(0, 500), buildMs: Date.now() - t0 });
    await saveBatch(b);
    await add({ jiraCalls: j.stats.calls, jira429: j.stats.retries429 });
    await jobFailed(jobId, b.error, { jiraCalls: j.stats.calls, retries429: j.stats.retries429 });
    log.error('batch.failed', { corr: b.id, error: b.error });
  }
}

export { LANES };
