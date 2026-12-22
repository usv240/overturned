// Approve and apply (DESIGN.md 7.6).
//
// Approve runs as the signed-in person, from a resolver: it checks their
// permissions, freezes the owed list and queues the apply job. The apply job
// runs as the app, one owed row at a time (4 at once). Each step is recorded on
// the row, so a rerun after a timeout picks up where it stopped and never
// repeats a step.
//
// Per row:
//   1. Read the status. If it is no longer refused, skip it and touch nothing.
//   2. Move it to the redress status (the transition is found by its target).
//   3. Link it to the reversed request.
//   4. Post the public comment to the requester.
//   5. Append "reopened" to the request's overturned.audit property.
import api, { route } from '@forge/api';
import { Queue } from '@forge/events';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { add, touch } from '../platform/metrics.js';
import { queueJob, jobRunning, beat, jobDone, jobContinues } from '../platform/jobs.js';
import { missingPermissions } from '../platform/permissions.js';
import { getConfig } from '../services/config.js';
import { appendAudit } from '../reversals/jiraRead.js';
import { getBatch, saveBatch, getRows, saveRows } from './store.js';
import { getReversal, setState } from '../reversals/store.js';
import { DEFAULT_COMMENT, commentText, listHash } from '../engine/comment.js';
import { applyOutcome } from '../engine/applyState.js';

export { commentText };

export const APPLY_QUEUE = 'ot-apply';
export const applyQueue = new Queue({ key: APPLY_QUEUE });

const BUDGET_MS = 780 * 1000;

/** Can the signed-in person approve this batch? Used by the decision panel. */
export async function canApprove(config) {
  const missing = await missingPermissions(config.projectKey, ['TRANSITION_ISSUES', 'ADD_COMMENTS']);
  return { ok: missing.length === 0, missing };
}

/** Approve: freeze the owed list and start the apply job. */
export async function approveBatch(id, accountId) {
  const b = await getBatch(id);
  if (!b || b.state !== 'ready') throw new Error('This batch is not ready to approve.');
  if (b.approvedAt) throw new Error('This batch is approved already.');
  const config = await getConfig();
  const project = b.projectKey ?? config.projectKey; // the apply-test batch lives on its own desk
  const missing = await missingPermissions(project, ['BROWSE_PROJECTS', 'TRANSITION_ISSUES', 'ADD_COMMENTS']);
  if (missing.length) throw new Error(`Approving needs the ${missing.join(' and ')} permission on ${project}.`);

  const rows = await getRows(b);
  const owed = rows.filter((r) => r.lane === 'owed');
  if (!owed.length) throw new Error('No request is in "Now a yes", so there is nothing to reopen.');
  for (const r of owed) r.apply = { state: 'queued', steps: {} };
  await saveRows(b.id, rows);
  Object.assign(b, {
    state: 'applying', approvedAt: new Date().toISOString(), approvedBy: accountId,
    frozen: { keys: owed.map((r) => r.key), hash: listHash(owed.map((r) => r.key)) },
    applied: { done: 0, skipped: 0, failed: 0, total: owed.length }, commentTemplate: config.comment?.template ?? DEFAULT_COMMENT,
  });
  await saveBatch(b);
  await queueJob({ kind: 'apply', subject: b.id, queue: APPLY_QUEUE, body: { id: b.id }, total: owed.length });
  log.info('batch.approved', { corr: b.id, owed: owed.length, by: accountId });
  return b;
}

/** Cancel: rows already done stay done; the rest are left as they are. */
export async function cancelApply(id, accountId) {
  const b = await getBatch(id);
  if (!b || b.state !== 'applying') throw new Error('This batch is not being applied.');
  // Stopping changes what the app does to requests, so it needs the same desk access as approving.
  const project = b.projectKey ?? (await getConfig()).projectKey;
  const missing = await missingPermissions(project, ['BROWSE_PROJECTS', 'TRANSITION_ISSUES']);
  if (missing.length) throw new Error(`Stopping needs the ${missing.join(' and ')} permission on ${project}.`);
  b.cancelRequested = { by: accountId, at: new Date().toISOString() };
  await saveBatch(b);
  return b;
}

async function applyRow(j, row, b, config) {
  const s = row.apply.steps;
  const key = row.key;
  if (!s.checked) {
    const iss = await j.json(route`/rest/api/3/issue/${key}?fields=status`);
    const status = iss.fields.status?.name;
    if (!config.statuses.refused.includes(status)) {
      row.apply = { ...row.apply, state: 'skipped', reason: `status changed to ${status} since the batch was built` };
      return;
    }
    s.checked = true;
  }
  if (!s.transition) {
    const t = await j.json(route`/rest/api/3/issue/${key}/transitions`);
    const tr = (t.transitions ?? []).find((x) => x.to?.name === config.statuses.redress);
    if (!tr) throw new Error(`No transition to ${config.statuses.redress} from ${key}'s status.`);
    await j.json(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: tr.id } } });
    s.transition = new Date().toISOString();
  }
  if (!s.link) {
    await j.json(route`/rest/api/3/issueLink`, {
      method: 'POST', body: { type: { name: config.linkType ?? 'Relates' }, inwardIssue: { key }, outwardIssue: { key: b.reversedKey } },
    });
    s.link = new Date().toISOString();
  }
  if (!s.comment) {
    const body = commentText(b.commentTemplate, { key, change: b.change, effectiveFrom: b.effectiveFrom });
    const c = await j.json(route`/rest/servicedeskapi/request/${key}/comment`, { method: 'POST', body: { body, public: true } });
    s.comment = new Date().toISOString();
    row.apply.commentId = String(c.id ?? '');
  }
  if (!s.property) {
    await appendAudit(j, key, {
      type: 'reopened', batch: b.id, reversal: b.reversedKey, change: `${b.change}${b.effectiveFrom ? ` from ${b.effectiveFrom}` : ''}`,
      approvedBy: b.approvedBy, commentId: row.apply.commentId ?? null,
    });
    s.property = new Date().toISOString();
  }
  row.apply.state = 'done';
}

export async function applyConsumer(event) {
  const b = await getBatch(event.body?.id);
  if (!b || b.state !== 'applying') return;
  const t0 = Date.now();
  const config = await getConfig();
  const j = jiraClient(api.asApp(), { corr: b.id });
  const rows = await getRows(b);
  const jobId = `apply:${b.id}`;
  await jobRunning(jobId, { kind: 'apply', subject: b.id, queue: APPLY_QUEUE, body: { id: b.id }, total: b.applied?.total ?? null });
  const progress = () => {
    const owed = rows.filter((r) => r.lane === 'owed' && r.apply);
    return { done: owed.filter((r) => ['done', 'skipped'].includes(r.apply.state)).length, total: owed.length, unit: 'requests reopened' };
  };
  const todo = rows.filter((r) => r.lane === 'owed' && r.apply && ['queued', 'running', 'failed'].includes(r.apply.state) && (r.apply.attempts ?? 0) < 3);

  let i = 0;
  let stopped = false;
  const worker = async () => {
    while (i < todo.length) {
      if (Date.now() - t0 > BUDGET_MS) { stopped = true; return; }
      const fresh = await getBatch(b.id);
      if (fresh?.cancelRequested) { b.cancelRequested = fresh.cancelRequested; return; }
      const row = todo[i]; i += 1;
      row.apply.state = 'running';
      row.apply.attempts = (row.apply.attempts ?? 0) + 1;
      try {
        await applyRow(j, row, b, config);
      } catch (e) {
        row.apply.state = 'failed';
        row.apply.error = String(e.message ?? e).slice(0, 300);
        log.warn('apply.row_failed', { corr: b.id, key: row.key, error: row.apply.error });
      }
      await beat(jobId, { progress: progress(), jiraCalls: (b.jiraCalls ?? 0) + j.stats.calls, retries429: (b.retries429 ?? 0) + j.stats.retries429 });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await saveRows(b.id, rows);

  // A Cancel pressed after the workers' last check is still honoured, not overwritten.
  b.cancelRequested = b.cancelRequested ?? (await getBatch(b.id))?.cancelRequested ?? null;
  const outcome = applyOutcome(rows, { cancelRequested: b.cancelRequested, stopped });
  b.applied = outcome.applied;
  b.jiraCalls = (b.jiraCalls ?? 0) + j.stats.calls;
  b.retries429 = (b.retries429 ?? 0) + j.stats.retries429;
  const runMs = Date.now() - t0;
  // Counted per run, so a continued apply adds its rows and time once each.
  const before = { done: b.appliedCounted?.done ?? 0, skipped: b.appliedCounted?.skipped ?? 0, failed: b.appliedCounted?.failed ?? 0 };
  await add({
    rowsApplied: outcome.applied.done - before.done, rowsSkipped: outcome.applied.skipped - before.skipped,
    applyErrors: Math.max(0, outcome.applied.failed - before.failed), applyMs: runMs, jiraCalls: j.stats.calls, jira429: j.stats.retries429,
  });
  b.appliedCounted = { done: outcome.applied.done, skipped: outcome.applied.skipped, failed: outcome.applied.failed };

  if (outcome.state === 'continue') {
    b.applyMs = (b.applyMs ?? 0) + (Date.now() - t0);
    await saveBatch(b);
    // Mark the job queued before pushing, so the next run's "running" is not overwritten.
    await jobContinues(jobId, { progress: progress(), jiraCalls: b.jiraCalls, retries429: b.retries429 });
    await applyQueue.push({ body: { id: b.id } }); // continue in a fresh run
    log.info('apply.continue', { corr: b.id, ...b.applied });
    return;
  }
  b.state = outcome.state;
  b.finishedAt = new Date().toISOString();
  if (outcome.state === 'cancelled') b.cancelNote = outcome.cancelNote;
  else {
    // The reversal is finished: it leaves "Waiting for you".
    const r = b.reversalId ? await getReversal(b.reversalId) : null;
    if (r && r.state === 'confirmed') await setState(r, 'applied', { appliedBatch: b.id }, b.approvedBy ?? 'app');
  }
  b.applyMs = (b.applyMs ?? 0) + (Date.now() - t0);
  await saveBatch(b);
  await add({ reopened: b.applied.done });
  await jobDone(jobId, {
    progress: progress(), jiraCalls: b.jiraCalls, retries429: b.retries429,
    result: { state: b.state, ...b.applied, ms: b.applyMs },
  });
  await touch('forgeQueue', 'forgeFunctions', 'forgeKvs', 'jiraRest', 'jsm');
  log.info('apply.done', { corr: b.id, state: b.state, ...b.applied, ms: b.applyMs });
}
