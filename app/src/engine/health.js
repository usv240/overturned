// Health decisions (DESIGN.md 10.2 to 10.4). Pure: no Forge imports, so the
// stuck-job rule, the throughput figures and the finding line are tested offline.

export const STALE_MS = 20 * 60 * 1000;   // no heartbeat for 20 minutes: stuck
export const MAX_REQUEUES = 1;            // re-queue once, fail on the second time

/**
 * What the hourly sweep does with one job record.
 * @returns 'ok' | 'requeue' | 'fail'
 */
export function stuckAction(job, nowMs, { staleMs = STALE_MS, maxRequeues = MAX_REQUEUES } = {}) {
  if (!job || !['queued', 'running'].includes(job.state)) return 'ok';
  const last = Date.parse(job.heartbeatAt ?? job.startedAt ?? '');
  if (!Number.isFinite(last) || nowMs - last < staleMs) return 'ok';
  return (job.requeues ?? 0) < maxRequeues ? 'requeue' : 'fail';
}

const div = (a, b) => (b > 0 ? a / b : null);

/**
 * Daily counters to the two throughput series Health charts.
 * scan rows per second = scanRows / (scanMs / 1000); apply rows per minute = rowsApplied / (applyMs / 60000).
 */
export function throughput(days) {
  return days.map((d) => ({
    day: d.day,
    scanRowsPerSec: d.scanRows ? round(div(d.scanRows, (d.scanMs ?? 0) / 1000)) : null,
    applyRowsPerMin: d.rowsApplied ? round(div(d.rowsApplied, (d.applyMs ?? 0) / 60000)) : null,
    rate429: d.jiraCalls ? round(div(d.jira429 ?? 0, d.jiraCalls) * 100, 2) : null,
  }));
}

function round(n, places = 1) {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

/**
 * The one sentence at the top of Health: the most important fact right now.
 * Order: a failed job, a stuck job, AI spend at the cap, a failing self-check,
 * a job running, then all quiet.
 */
export function findingLine({ jobs = [], spend = { usd: 0 }, capUsd = 1, selfcheck = null, nowMs = Date.now() } = {}) {
  const dayAgo = nowMs - 86400000;
  const failed = jobs.filter((j) => j.state === 'failed' && Date.parse(j.finishedAt ?? j.heartbeatAt ?? 0) >= dayAgo);
  if (failed.length) {
    const j = failed[0];
    const where = j.progress?.total ? ` at ${j.progress.done} of ${j.progress.total}` : '';
    const more = failed.length > 1 ? ` (${failed.length} in the last 24 hours)` : '';
    return { tone: 'attention', text: `${j.kindLabel ?? j.kind} ${j.subject ?? ''} stopped${where}: ${j.error ?? 'no detail recorded'}${more}`.replace(/\s+/g, ' ').trim(), jobId: j.id };
  }
  const stuck = jobs.find((j) => stuckAction(j, nowMs) !== 'ok');
  if (stuck) return { tone: 'attention', text: `${stuck.kindLabel ?? stuck.kind} ${stuck.subject ?? ''} has not reported progress for over 20 minutes. The hourly sweep restarts it once.`.replace(/\s+/g, ' '), jobId: stuck.id };
  if (spend.usd >= capUsd) return { tone: 'attention', text: `Today's AI limit is reached ($${spend.usd.toFixed(2)} of $${capUsd.toFixed(2)}). Rules are written by a person until tomorrow (UTC).` };
  const failing = (selfcheck?.checks ?? []).filter((c) => c.state === 'fix');
  if (failing.length) return { tone: 'attention', text: `Self-check: ${failing.length} ${failing.length === 1 ? 'item needs' : 'items need'} a fix. ${failing[0].label}: ${failing[0].detail}` };
  const running = jobs.filter((j) => j.state === 'running' || j.state === 'queued');
  if (running.length) {
    const j = running[0];
    const where = j.progress?.total ? `, ${j.progress.done} of ${j.progress.total}` : j.progress?.done ? `, ${j.progress.done} so far` : '';
    return { tone: 'info', text: `${j.kindLabel ?? j.kind} ${j.subject ?? ''} is running${where}.`.replace(/\s+/g, ' '), jobId: j.id };
  }
  return { tone: 'good', text: 'Everything is running. No job failed in the last 24 hours.' };
}
