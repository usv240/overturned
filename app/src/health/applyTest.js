// Apply test (DESIGN.md 11.3, test 3): time the production apply job on 200
// rows, on a separate desk so the demo desk stays as it is.
//
// 1. Setup builds the apply-test desk (preset "scale") under its own state key.
// 2. This job builds a batch on that desk: it reads the desk through the
//    production search, reads the decline notes of the owed rows, and sorts
//    them with the engine (the S1 change, guard on). The batch is marked
//    `scaleTest` and carries its own project key.
// 3. A person approves the batch on Health. Approving and reopening are the
//    production code paths: approveBatch checks the person's permissions on the
//    test desk, and the apply job transitions, links, comments and records
//    each request. Its time, Jira calls and 429s are the measurement.
//
// No reversal record is created: the reversal on the test desk is fixed in
// the seed (SC-1), so nothing waits in "Waiting for you" on the demo desk.
import api from '@forge/api';
import { kvs } from '@forge/kvs';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { add } from '../platform/metrics.js';
import { queueJob, jobRunning, beat, jobDone, jobFailed } from '../platform/jobs.js';
import { getConfig } from '../services/config.js';
import { searchRequests, batchJql, touchedCategories } from '../batches/search.js';
import { pool } from '../batches/build.js';
import { nextBatchId, getBatch, saveBatch, saveRows } from '../batches/store.js';
import { readComments } from '../reversals/jiraRead.js';
import { redecideLanes } from '../engine/redecide.js';
import { describeChange } from '../engine/policy.js';
import { pickDeclineNote } from '../engine/notes.js';
import { SCALE_STATE_KEY, scaleSetupStatus } from '../setup/job.js';
import scaleDesk from '../seed/scaleDesk.json';
import { SCAN_QUEUE } from './scale.js';
import { withLiveApply } from '../batches/actions.js';

export async function applyTestStatus() {
  const desk = await scaleSetupStatus();
  const batchId = await kvs.get('applytest:batch');
  const b = batchId ? await withLiveApply(await getBatch(batchId)) : null;
  return {
    desk: desk ? { projectKey: desk.projectKey, phase: desk.phase, created: desk.created, decided: desk.decided, total: desk.total, errors: desk.errors, fingerprint: desk.fingerprint } : null,
    batch: b ? {
      id: b.id, state: b.state, counts: b.counts ?? null, applied: b.applied ?? null, applyMs: b.applyMs ?? null, buildMs: b.buildMs ?? null,
      jiraCalls: b.jiraCalls ?? null, retries429: b.retries429 ?? null, approvedAt: b.approvedAt ?? null, finishedAt: b.finishedAt ?? null,
      projectKey: b.projectKey, change: b.change, error: b.error ?? null,
    } : null,
    expected: scaleDesk.expected,
  };
}

export async function startApplyTestBuild() {
  const s = await kvs.get(SCALE_STATE_KEY);
  if (s?.phase !== 'done') throw new Error('Build the apply-test desk first.');
  const prior = await kvs.get('applytest:batch');
  if (prior) {
    const b = await getBatch(prior);
    if (b && ['building', 'ready', 'applying'].includes(b.state)) throw new Error(`Batch ${b.id} for the apply test is already ${b.state}.`);
  }
  const map = (await kvs.get(`setup:map:${s.projectKey}`)) ?? {};
  const id = await nextBatchId();
  await saveBatch({
    id, reversalId: null, reversedKey: map[scaleDesk.reversed.key], projectKey: s.projectKey, scaleTest: true,
    state: 'building', startedAt: new Date().toISOString(), counts: null,
  });
  await kvs.set('applytest:batch', id);
  await queueJob({ kind: 'build', subject: id, queue: SCAN_QUEUE, body: { applyTestBatch: id } });
  return id;
}

export async function applyTestConsumer(event) {
  const id = event.body?.applyTestBatch;
  const b = await getBatch(id);
  if (!b || b.state !== 'building') return;
  const jobId = `build:${id}`;
  await jobRunning(jobId, { kind: 'build', subject: id, queue: SCAN_QUEUE, body: { applyTestBatch: id } });
  const t0 = Date.now();
  const s = await kvs.get(SCALE_STATE_KEY);
  const base = await getConfig();
  // The test desk shares the demo desk's statuses and Setup's fields, with its own project key.
  const config = { ...base, projectKey: s.projectKey, fields: s.fieldIds };
  const j = jiraClient(api.asApp(), { corr: id });
  try {
    const policy = scaleDesk.policy_v1;
    const change = scaleDesk.change;
    const cats = touchedCategories(change.changes, policy);
    const onPage = ({ rows }) => beat(jobId, { progress: { done: rows, unit: 'requests read' }, jiraCalls: j.stats.calls });
    const [refused, approved] = await Promise.all([
      searchRequests(j, batchJql(config, config.statuses.refused, cats), config, { onPage }),
      searchRequests(j, batchJql(config, config.statuses.approved, cats), config, { onPage }),
    ]);
    const all = [...refused, ...approved];
    const reversal = { key: b.reversedKey, reversed_on: scaleDesk.reversed.reversed_on };
    const opts = { refused: config.statuses.refused, approved: config.statuses.approved, guardTerms: config.guard?.extraOtherReasonTerms ?? [] };
    const first = redecideLanes(all, policy, change, reversal, { ...opts, guard: false });
    const owedKeys = new Set(first.rows.filter((x) => x.lane === 'owed').map((x) => x.key));
    const byKey = new Map(all.map((x) => [x.key, x]));
    let notes = 0;
    await pool([...owedKeys], 4, async (key) => {
      const req = byKey.get(key);
      req.decline_note = pickDeclineNote(await readComments(j, key), req.requester, new Date().toISOString()) ?? '';
      notes += 1;
      await beat(jobId, { progress: { done: notes, total: owedKeys.size, unit: 'decline notes read' }, jiraCalls: j.stats.calls });
    });
    const res = redecideLanes(all, policy, change, reversal, { ...opts, guard: true, holdUnclear: true });
    const rows = res.rows.map((row) => {
      const req = byKey.get(row.key);
      return {
        key: row.key, issueId: req.issueId, summary: req.summary, requesterId: req.requester, requesterName: req.requesterName,
        category: req.category, amount: req.amount, submitted: req.submitted, expenseDate: req.expense_date,
        lane: row.lane, code: row.code, reason: row.reason,
        before: row.before.map((x) => x.reason), after: (row.after ?? []).map((x) => x.reason),
        guard: row.guard ?? null, declineNote: owedKeys.has(row.key) ? (req.decline_note || null) : null,
      };
    });
    const chunks = await saveRows(id, rows);
    Object.assign(b, {
      state: 'ready', counts: res.counts, chunks, builtAt: new Date().toISOString(), buildMs: Date.now() - t0,
      change: `${change.changes.map((c) => describeChange(c, policy)).join('; ')} (scale test desk ${s.projectKey})`, effectiveFrom: change.effective_from,
      policyVersionBefore: null, policyVersionAfter: null, read: { refused: refused.length, approved: approved.length },
      jiraCalls: 0, buildJiraCalls: j.stats.calls, persons: {},
    });
    await saveBatch(b);
    await add({ batchesBuilt: 1, rowsOwed: res.counts.owed ?? 0, rowsHeld: res.counts.held ?? 0, rowsNotOwed: res.counts.notOwed ?? 0, jiraCalls: j.stats.calls, jira429: j.stats.retries429 });
    await jobDone(jobId, { progress: { done: all.length, total: all.length, unit: 'requests read' }, jiraCalls: j.stats.calls, retries429: j.stats.retries429, result: { counts: res.counts } });
    log.info('applytest.built', { corr: id, counts: res.counts, ms: b.buildMs, jiraCalls: j.stats.calls });
  } catch (e) {
    Object.assign(b, { state: 'failed', error: String(e?.message ?? e).slice(0, 300), buildMs: Date.now() - t0 });
    await saveBatch(b);
    await jobFailed(jobId, b.error, { jiraCalls: j.stats.calls, retries429: j.stats.retries429 });
  }
}
