// Evidence rerun (DESIGN.md 12.3, Evidence): re-decide the sample scenarios on
// this site's desk and compare the "Now a yes" lane with the labelled truth.
//
// The published figures come from the full 1,034-request desk, offline. This
// rerun reads the quick desk from Jira through the production search, reads
// decline notes from the requests' comments, and runs the same engine with the
// guard on (unclear sentences held), so a judge can see the engine agree on a
// live site. It only reads.
//
// What it reads as the site shows it: every field, every comment, every status,
// with two adjustments so the scenarios start where the labelled truth starts:
//   - a request Overturned reopened (audit "reopened") counts as refused again;
//   - a scenario's reversed request counts as refused (replaying it approved it).
//
//   evidence:rerun:seq    the run counter
//   evidence:rerun:last   the last result
import api from '@forge/api';
import { kvs } from '@forge/kvs';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { queueJob, jobRunning, beat, jobDone, jobFailed } from '../platform/jobs.js';
import { getConfig } from '../services/config.js';
import { searchRequests } from '../batches/search.js';
import { pool } from '../batches/build.js';
import { readComments } from '../reversals/jiraRead.js';
import { redecideLanes } from '../engine/redecide.js';
import { pickDeclineNote } from '../engine/notes.js';
import quickDesk from '../seed/quickDesk.json';
import quickTruth from '../seed/quickTruth.json';
import scenarios from '../seed/scenarios.json';
import { SCAN_QUEUE } from './scale.js';

export const RERUN_SCENARIOS = ['S1', 'S2', 'S3', 'S4'];

export async function lastRerun() {
  return (await kvs.get('evidence:rerun:last')) ?? null;
}

export async function startRerun({ accountId }) {
  const config = await getConfig();
  if (!config?.sample?.seeded) throw new Error('The rerun needs the sample desk. Load it from Setup first.');
  const n = ((await kvs.get('evidence:rerun:seq')) ?? 0) + 1;
  await kvs.set('evidence:rerun:seq', n);
  const id = `R-${n}`;
  await kvs.set('evidence:rerun:last', { id, state: 'running', startedAt: new Date().toISOString(), startedBy: accountId ?? null, projectKey: config.projectKey });
  await queueJob({ kind: 'rerun', subject: id, queue: SCAN_QUEUE, body: { rerunId: id } });
  return id;
}

const ratio = (a, b) => (b ? Math.round((a / b) * 1000) / 1000 : null);

export async function rerunConsumer(event) {
  const id = event.body?.rerunId;
  const jobId = `rerun:${id}`;
  await jobRunning(jobId, { kind: 'rerun', subject: id, queue: SCAN_QUEUE, body: { rerunId: id } });
  const t0 = Date.now();
  const config = await getConfig();
  const j = jiraClient(api.asApp(), { corr: jobId });
  try {
    const map = (await kvs.get(`setup:map:${config.projectKey}`)) ?? {};       // seed key -> site key
    const toSeed = Object.fromEntries(Object.entries(map).map(([seed, site]) => [site, seed]));
    const reversedSeed = new Set(scenarios.map((s) => s.reversed_request));
    const refused = config.statuses.refused[0];

    // 1. Every request on the desk, through the production search.
    const site = await searchRequests(j, `project = "${config.projectKey}" ORDER BY key ASC`, config, {
      onPage: ({ rows }) => beat(jobId, { progress: { done: rows, unit: 'requests read' }, jiraCalls: j.stats.calls }),
    });
    const rows = site.filter((r) => toSeed[r.key]).map((r) => {
      const seedKey = toSeed[r.key];
      const { handled, ...rest } = r;
      const reset = Boolean(handled) || reversedSeed.has(seedKey);
      return { ...rest, siteKey: r.key, key: seedKey, status: reset ? refused : r.status, decline_note: '' };
    });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const opts = { refused: config.statuses.refused, approved: config.statuses.approved, guardTerms: config.guard?.extraOtherReasonTerms ?? [] };
    const runs = RERUN_SCENARIOS.map((sid) => {
      const t = quickTruth[sid];
      const s = scenarios.find((x) => x.id === sid);
      return { sid, truth: t.owed, change: { changes: t.changes, effective_from: t.effective_from ?? null }, reversal: { key: t.reversed_request, reversed_on: s.reversed_on } };
    });

    // 2. Pass 1 without notes: which rows could be owed in any scenario? Read their notes once.
    const candidates = new Set();
    for (const run of runs) {
      for (const x of redecideLanes(rows, quickDesk.policy_v1, run.change, run.reversal, { ...opts, guard: false }).rows) {
        if (x.lane === 'owed') candidates.add(x.key);
      }
    }
    let notesRead = 0;
    const cutoff = new Date().toISOString();
    await pool([...candidates], 4, async (key) => {
      const r = byKey.get(key);
      r.decline_note = pickDeclineNote(await readComments(j, r.siteKey), r.requester, cutoff) ?? '';
      notesRead += 1;
      await beat(jobId, { progress: { done: notesRead, total: candidates.size, unit: 'decline notes read' }, jiraCalls: j.stats.calls });
    });

    // 3. Pass 2 with the guard, unclear sentences held for a person. Compare with the truth.
    const results = runs.map((run) => {
      const res = redecideLanes(rows, quickDesk.policy_v1, run.change, run.reversal, { ...opts, guard: true, holdUnclear: true });
      const owed = res.rows.filter((x) => x.lane === 'owed').map((x) => x.key);
      const truth = new Set(run.truth.filter((k) => byKey.has(k)));
      const tp = owed.filter((k) => truth.has(k));
      const site = (k) => map[k] ?? k;
      return {
        id: run.sid, truthOwed: truth.size, nowAYes: owed.length, correct: tp.length, held: res.counts.held ?? 0,
        extra: owed.filter((k) => !truth.has(k)).map(site), missed: [...truth].filter((k) => !owed.includes(k)).map(site),
        precision: ratio(tp.length, owed.length), recall: ratio(tp.length, truth.size),
      };
    });
    const result = {
      id, state: 'done', projectKey: config.projectKey, startedAt: new Date(t0).toISOString(), finishedAt: new Date().toISOString(),
      ms: Date.now() - t0, rowsRead: site.length, notesRead, jiraCalls: j.stats.calls, retries429: j.stats.retries429, scenarios: results,
      allMatch: results.every((r) => r.extra.length === 0 && r.missed.length === 0),
    };
    await kvs.set('evidence:rerun:last', result);
    await jobDone(jobId, { progress: { done: site.length, total: site.length, unit: 'requests read' }, jiraCalls: j.stats.calls, retries429: j.stats.retries429, result: { allMatch: result.allMatch, ms: result.ms } });
    log.info('evidence.rerun.done', { corr: jobId, ms: result.ms, allMatch: result.allMatch, owed: results.map((r) => `${r.id}:${r.nowAYes}/${r.truthOwed}`).join(' ') });
  } catch (e) {
    const error = String(e?.message ?? e).slice(0, 300);
    await kvs.set('evidence:rerun:last', { id, state: 'failed', error, ms: Date.now() - t0 });
    await jobFailed(jobId, error, { jiraCalls: j.stats.calls, retries429: j.stats.retries429 });
  }
}
