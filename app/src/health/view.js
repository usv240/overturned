// Everything the Health screen shows, in one resolver call (DESIGN.md 10.3).
import { kvs } from '@forge/kvs';
import { recent } from '../platform/metrics.js';
import { listJobs } from '../platform/jobs.js';
import { spentToday } from '../ai/llm.js';
import { getConfig } from '../services/config.js';
import { HARD_CAP_USD } from '../engine/budget.js';
import { findingLine, throughput } from '../engine/health.js';
import { scaleRuns } from './scale.js';

export async function healthView() {
  const [config, jobs, events, spend, days, selfcheck, scale, sweepLast, privacyLast] = await Promise.all([
    getConfig(), listJobs(20), kvs.get('events:recent'), spentToday(), recent(7),
    kvs.get('selfcheck:last'), scaleRuns(), kvs.get('sweep:last'), kvs.get('privacy:last'),
  ]);
  const nowMs = Date.now();
  const capUsd = Math.min(Number(config?.ai?.dailyCapUsd ?? HARD_CAP_USD), HARD_CAP_USD);
  const dayAgo = nowMs - 86400000;
  const today = days[days.length - 1] ?? {};
  return {
    now: new Date(nowMs).toISOString(),
    projectKey: config?.projectKey ?? null,
    lastEventAt: events?.[0]?.at ?? null,
    jobsRunning: jobs.filter((j) => j.state === 'running' || j.state === 'queued').length,
    failed24h: jobs.filter((j) => j.state === 'failed' && Date.parse(j.finishedAt ?? 0) >= dayAgo).length,
    spend: { usd: spend.usd ?? 0, calls: spend.calls ?? 0, capUsd, aiEnabled: config?.ai?.enabled !== false },
    finding: findingLine({ jobs, spend, capUsd, selfcheck, nowMs }),
    jobs: jobs.map((j) => ({
      id: j.id, kind: j.kind, kindLabel: j.kindLabel, subject: j.subject, state: j.state, progress: j.progress ?? null,
      startedAt: j.startedAt ?? j.queuedAt ?? null, finishedAt: j.finishedAt ?? null, heartbeatAt: j.heartbeatAt ?? null,
      jiraCalls: j.jiraCalls ?? 0, retries429: j.retries429 ?? 0, requeues: j.requeues ?? 0, runs: j.runs ?? 0, error: j.error ?? null,
      retryable: j.state === 'failed' && Boolean(j.queue && j.body),
    })),
    events: (events ?? []).slice(0, 20),
    today: { jiraCalls: today.jiraCalls ?? 0, jira429: today.jira429 ?? 0, jobRuns: today.jobRuns ?? 0, jobFailures: today.jobFailures ?? 0 },
    throughput: throughput(days),
    selfcheck: selfcheck ?? null,
    scale,
    sweepLast: sweepLast ?? null,
    privacy: privacyLast ?? null,
  };
}
