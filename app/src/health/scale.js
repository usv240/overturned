// Scale scan (DESIGN.md 11.3, test 2): how fast does the production read path
// page through a large set of requests inside one queue consumer?
//
// It runs searchRequests, the same function the batch build and the Rovo tools
// use, with the same fields and the audit property. It only reads: nothing on
// any request changes. An admin starts it from Health.
//
//   scale:seq       the run counter
//   scale:runs      the last 10 runs, newest first, with their figures
//
// Scopes:
//   desk      the refused requests on the configured desk
//   project   the refused requests on another project (FIN, the full sample desk)
//   site      every issue on the site (project is not EMPTY), as the day-1 spike did
import api from '@forge/api';
import { kvs } from '@forge/kvs';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { add, touch } from '../platform/metrics.js';
import { queueJob, jobRunning, beat, jobDone, jobFailed } from '../platform/jobs.js';
import { getConfig } from '../services/config.js';
import { searchRequests, batchJql } from '../batches/search.js';

export const SCAN_QUEUE = 'overturned-scan';
const KEEP = 10;
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,9}$/;

export function scaleJql(scope, config, projectKey) {
  if (scope === 'site') return 'project is not EMPTY'; // the day-1 spike's JQL, for a like-for-like figure
  if (scope === 'project') {
    if (!PROJECT_KEY.test(projectKey ?? '')) throw new Error('Enter a project key, for example FIN.');
    return batchJql({ ...config, projectKey }, config.statuses.refused);
  }
  return batchJql(config, config.statuses.refused);
}

async function saveRun(run) {
  const runs = ((await kvs.get('scale:runs')) ?? []).filter((r) => r.id !== run.id);
  runs.unshift(run);
  await kvs.set('scale:runs', runs.slice(0, KEEP));
}

export async function scaleRuns() {
  return (await kvs.get('scale:runs')) ?? [];
}

/** Starts a scan. Admin check happens in the resolver. */
export async function startScaleScan({ scope = 'desk', projectKey, accountId }) {
  const config = await getConfig();
  if (!config?.projectKey) throw new Error('Set up the desk first.');
  const jql = scaleJql(scope, config, projectKey?.toUpperCase());
  const n = ((await kvs.get('scale:seq')) ?? 0) + 1;
  await kvs.set('scale:seq', n);
  const id = `S-${n}`;
  const label = scope === 'site' ? 'Every issue on the site' : `Refused requests on ${scope === 'project' ? projectKey.toUpperCase() : config.projectKey}`;
  await saveRun({ id, scope, label, jql, state: 'queued', startedBy: accountId ?? null, queuedAt: new Date().toISOString() });
  await queueJob({ kind: 'scan', subject: id, queue: SCAN_QUEUE, body: { scaleId: id } });
  return id;
}

export async function scaleConsumer(event) {
  const id = event.body?.scaleId;
  const run = (await scaleRuns()).find((r) => r.id === id);
  if (!run) return;
  const jobId = `scan:${id}`;
  await jobRunning(jobId, { kind: 'scan', subject: id, queue: SCAN_QUEUE, body: { scaleId: id } });
  const config = await getConfig();
  const j = jiraClient(api.asApp(), { corr: jobId });
  const t0 = Date.now();
  let pages = 0;
  try {
    const rows = await searchRequests(j, run.jql, config, {
      onPage: async (p) => {
        pages = p.pages;
        await beat(jobId, { progress: { done: p.rows, unit: 'rows read' }, jiraCalls: j.stats.calls, retries429: j.stats.retries429 });
      },
    });
    const ms = Date.now() - t0;
    const result = {
      rows: rows.length, pages, ms, rowsPerSecond: Math.round(rows.length / (ms / 1000)),
      jiraCalls: j.stats.calls, retries429: j.stats.retries429, retries5xx: j.stats.retries5xx,
    };
    Object.assign(run, { state: 'done', finishedAt: new Date().toISOString(), ...result });
    await saveRun(run);
    await add({ scanRows: rows.length, scanMs: ms, jiraCalls: j.stats.calls, jira429: j.stats.retries429 });
    await jobDone(jobId, { progress: { done: rows.length, total: rows.length, unit: 'rows read' }, jiraCalls: j.stats.calls, retries429: j.stats.retries429, result });
    await touch('forgeQueue', 'forgeFunctions', 'forgeKvs', 'jiraRest');
    log.info('scale.scan.done', { corr: jobId, scope: run.scope, ...result });
  } catch (e) {
    const ms = Date.now() - t0;
    Object.assign(run, { state: 'failed', finishedAt: new Date().toISOString(), ms, pages, error: String(e?.message ?? e).slice(0, 300), jiraCalls: j.stats.calls, retries429: j.stats.retries429 });
    await saveRun(run);
    await add({ jiraCalls: j.stats.calls, jira429: j.stats.retries429 });
    await jobFailed(jobId, run.error, { jiraCalls: j.stats.calls, retries429: j.stats.retries429 });
  }
}
