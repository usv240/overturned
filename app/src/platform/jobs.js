// Job records for the Health screen and the stuck-job sweep (DESIGN.md 10.3, 10.4).
//
//   job:{id}      one background job: kind, subject, state, progress, heartbeat
//   jobs:index    the last 40 job ids, newest first
//
// A job id is "<kind>:<subject>", for example "apply:B-3", so a job that
// continues in a fresh queue run (apply does, after 13 minutes) keeps one record.
// Jobs write heartbeatAt at least every 30 seconds while they work; the hourly
// sweep re-queues a job that has been silent for 20 minutes once, and fails it
// the second time.
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { log } from './log.js';
import { add } from './metrics.js';
import { stuckAction } from '../engine/health.js';
import { getBatch, saveBatch } from '../batches/store.js';

export const KIND_LABEL = { build: 'Batch build', apply: 'Apply', scan: 'Scale scan', rerun: 'Evidence rerun', proposer: 'Proposer on Forge LLM', setup: 'Setup' };
const KEEP = 40;
const BEAT_MS = 10 * 1000; // write at most every 10 s, well inside the 30 s rule

const key = (id) => `job:${id}`;
const now = () => new Date().toISOString();
const lastBeat = new Map(); // per invocation: id -> ms of the last heartbeat write

export async function getJob(id) {
  return id ? kvs.get(key(id)) : null;
}

async function save(job) {
  await kvs.set(key(job.id), job);
  return job;
}

/** Records a job as queued and pushes it. `body` is what the consumer receives. */
export async function queueJob({ kind, subject, queue, body, total = null }) {
  const id = `${kind}:${subject}`;
  const prior = await getJob(id);
  const job = {
    id, kind, kindLabel: KIND_LABEL[kind] ?? kind, subject, queue, body,
    state: 'queued', queuedAt: now(), heartbeatAt: now(), startedAt: null, finishedAt: null,
    requeues: 0, runs: prior?.runs ?? 0, progress: { done: 0, total }, jiraCalls: 0, retries429: 0, error: null, result: null,
  };
  await save(job);
  const index = ((await kvs.get('jobs:index')) ?? []).filter((x) => x !== id);
  index.unshift(id);
  await kvs.set('jobs:index', index.slice(0, KEEP));
  await new Queue({ key: queue }).push({ body });
  return job;
}

/** Called at the top of a consumer run. Creates the record if the job was queued before jobs existed. */
export async function jobRunning(id, { kind, subject, queue, body, total } = {}) {
  let job = await getJob(id);
  if (!job) {
    job = { id, kind, kindLabel: KIND_LABEL[kind] ?? kind, subject, queue, body, requeues: 0, runs: 0, progress: { done: 0, total: total ?? null }, jiraCalls: 0, retries429: 0 };
    const index = ((await kvs.get('jobs:index')) ?? []).filter((x) => x !== id);
    index.unshift(id);
    await kvs.set('jobs:index', index.slice(0, KEEP));
  }
  Object.assign(job, { state: 'running', startedAt: job.startedAt ?? now(), heartbeatAt: now(), runs: (job.runs ?? 0) + 1, error: null });
  lastBeat.set(id, Date.now());
  return save(job);
}

/** Progress and heartbeat. Cheap to call often: it writes at most every 10 s unless forced. */
export async function beat(id, patch = {}, { force = false } = {}) {
  const t = Date.now();
  if (!force && t - (lastBeat.get(id) ?? 0) < BEAT_MS) return null;
  lastBeat.set(id, t);
  const job = (await getJob(id)) ?? { id };
  Object.assign(job, patch, { heartbeatAt: now() });
  if (patch.progress) job.progress = { ...(job.progress ?? {}), ...patch.progress };
  return save(job);
}

export async function jobDone(id, patch = {}) {
  const job = (await getJob(id)) ?? { id };
  Object.assign(job, patch, { state: 'done', finishedAt: now(), heartbeatAt: now(), error: null });
  if (patch.progress) job.progress = { ...(job.progress ?? {}), ...patch.progress };
  await save(job);
  await add({ jobRuns: 1 });
  log.info('job.done', { corr: id, kind: job.kind });
  return job;
}

export async function jobFailed(id, error, patch = {}) {
  const job = (await getJob(id)) ?? { id };
  Object.assign(job, patch, { state: 'failed', finishedAt: now(), heartbeatAt: now(), error: String(error?.message ?? error ?? '').slice(0, 300) });
  await save(job);
  await add({ jobRuns: 1, jobFailures: 1 });
  log.error('job.failed', { corr: id, kind: job.kind, error: job.error });
  return job;
}

/** Parks a job that will continue in a fresh queue run (apply after its time budget). */
export async function jobContinues(id, patch = {}) {
  return beat(id, { ...patch, state: 'queued' }, { force: true });
}

export async function listJobs(n = 20) {
  const ids = ((await kvs.get('jobs:index')) ?? []).slice(0, n);
  const out = [];
  for (const id of ids) {
    const j = await getJob(id);
    if (j) out.push(j);
  }
  return out;
}

// Batch jobs keep the batch's own state in step, so the batch screen shows the stop too.
async function markBatch(job, state, error) {
  if (job.kind !== 'build' && job.kind !== 'apply') return;
  const b = await getBatch(job.subject);
  if (!b) return;
  if (state === 'failed') {
    if (job.kind === 'build' && b.state === 'building') Object.assign(b, { state: 'failed', error });
    if (job.kind === 'apply' && b.state === 'applying') Object.assign(b, { state: 'stopped', stopNote: error });
  } else if (state === 'retry') {
    if (job.kind === 'build' && b.state === 'failed') Object.assign(b, { state: 'building', error: null });
    if (job.kind === 'apply' && b.state === 'stopped') Object.assign(b, { state: 'applying', stopNote: null });
  }
  await saveBatch(b);
}

/** Hourly: re-queue silent jobs once, fail them the second time. */
export async function sweepJobs(nowMs = Date.now()) {
  const jobs = await listJobs(KEEP);
  const out = { requeued: [], failed: [] };
  for (const job of jobs) {
    const action = stuckAction(job, nowMs);
    if (action === 'requeue') {
      Object.assign(job, { requeues: (job.requeues ?? 0) + 1, state: 'queued', heartbeatAt: now() });
      await save(job);
      await new Queue({ key: job.queue }).push({ body: job.body });
      log.warn('job.stuck', { corr: job.id, action: 'requeued', requeues: job.requeues });
      out.requeued.push(job.id);
    } else if (action === 'fail') {
      const why = 'It stopped reporting progress twice, 20 minutes each time.';
      await jobFailed(job.id, why);
      await markBatch(job, 'failed', why);
      log.warn('job.stuck', { corr: job.id, action: 'failed' });
      out.failed.push(job.id);
    }
  }
  return out;
}

/** Retry from Health: the consumer resumes from its checkpoint. */
export async function retryJob(id) {
  const job = await getJob(id);
  if (!job) throw new Error('That job was not found.');
  if (job.state !== 'failed') throw new Error('Only a stopped job can be retried.');
  if (!job.queue || !job.body) throw new Error('This job cannot be restarted from Health. Start it again from its screen.');
  await markBatch(job, 'retry');
  Object.assign(job, { state: 'queued', requeues: 0, error: null, finishedAt: null, heartbeatAt: now() });
  await save(job);
  await new Queue({ key: job.queue }).push({ body: job.body });
  log.info('job.retry', { corr: id });
  return job;
}
