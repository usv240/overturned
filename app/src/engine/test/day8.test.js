// Day 8: the stuck-job rule, the throughput figures and Health's finding line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stuckAction, throughput, findingLine, STALE_MS } from '../health.js';
import { usd, usdRule } from '../format.js';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const ago = (ms) => new Date(NOW - ms).toISOString();

test('a job with a recent heartbeat is left alone', () => {
  assert.equal(stuckAction({ state: 'running', heartbeatAt: ago(60_000) }, NOW), 'ok');
  assert.equal(stuckAction({ state: 'done', heartbeatAt: ago(STALE_MS * 5) }, NOW), 'ok');
  assert.equal(stuckAction(null, NOW), 'ok');
});

test('a silent job is re-queued once, then failed', () => {
  const silent = { state: 'running', heartbeatAt: ago(STALE_MS + 1000) };
  assert.equal(stuckAction({ ...silent, requeues: 0 }, NOW), 'requeue');
  assert.equal(stuckAction({ ...silent, requeues: 1 }, NOW), 'fail');
  // A queued job that never started counts from when it was queued.
  assert.equal(stuckAction({ state: 'queued', startedAt: ago(STALE_MS + 1000) }, NOW), 'requeue');
});

test('throughput turns daily counters into rates, and leaves empty days empty', () => {
  const [a, b] = throughput([
    { day: '2026-12-07' },
    { day: '2026-12-08', scanRows: 48234, scanMs: 172800, rowsApplied: 19, applyMs: 13500, jiraCalls: 200, jira429: 2 },
  ]);
  assert.deepEqual(a, { day: '2026-12-07', scanRowsPerSec: null, applyRowsPerMin: null, rate429: null });
  assert.equal(b.scanRowsPerSec, 279.1);
  assert.equal(b.applyRowsPerMin, 84.4);
  assert.equal(b.rate429, 1);
});

test('the finding line puts a failed job before everything else', () => {
  const jobs = [
    { id: 'apply:B-3', kind: 'apply', kindLabel: 'Apply', subject: 'B-3', state: 'failed', finishedAt: ago(3600_000), progress: { done: 12, total: 19 }, error: 'It stopped reporting progress twice, 20 minutes each time.' },
    { id: 'scan:S-1', kind: 'scan', kindLabel: 'Scale scan', subject: 'S-1', state: 'running', heartbeatAt: ago(1000) },
  ];
  const f = findingLine({ jobs, spend: { usd: 1 }, capUsd: 1, nowMs: NOW });
  assert.equal(f.tone, 'attention');
  assert.equal(f.jobId, 'apply:B-3');
  assert.match(f.text, /^Apply B-3 stopped at 12 of 19: It stopped/);
});

test('the finding line reports spend at the cap, a failing check, a running job, then all quiet', () => {
  assert.match(findingLine({ spend: { usd: 1 }, capUsd: 1, nowMs: NOW }).text, /AI limit is reached \(\$1\.00 of \$1\.00\)/);
  const check = { checks: [{ state: 'fix', label: 'Hourly sweep', detail: 'Last ran over 2 hours ago.' }] };
  assert.match(findingLine({ selfcheck: check, nowMs: NOW }).text, /^Self-check: 1 item needs a fix\. Hourly sweep/);
  const running = [{ id: 'scan:S-2', kind: 'scan', kindLabel: 'Scale scan', subject: 'S-2', state: 'running', heartbeatAt: ago(1000), progress: { done: 4200 } }];
  assert.equal(findingLine({ jobs: running, nowMs: NOW }).text, 'Scale scan S-2 is running, 4200 so far.');
  assert.equal(findingLine({ nowMs: NOW }).tone, 'good');
  // A failure older than 24 hours no longer leads.
  const old = [{ id: 'build:B-1', kind: 'build', state: 'failed', finishedAt: ago(2 * 86400000) }];
  assert.equal(findingLine({ jobs: old, nowMs: NOW }).tone, 'good');
});

test('cached money formatters print what toLocaleString printed', () => {
  assert.equal(usd(1234.5), '$1,234.50');
  assert.equal(usd('640'), '$640.00');
  assert.equal(usdRule(750), '$750');
  assert.equal(usdRule(12500), '$12,500');
  assert.equal(usdRule(99.5), '$99.50');
});
