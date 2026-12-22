// Reversal detection (DESIGN.md 7.1).
//
// The trigger is fast and does no AI: it decides whether a status change is a
// reversal of a refusal, records it, and queues the proposer. The hourly sweep
// catches anything the trigger missed (an outage, a bulk change) by JQL.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { add as addMetrics, touch } from '../platform/metrics.js';
import { sweepJobs } from '../platform/jobs.js';
import { getConfig } from '../services/config.js';
import { classifyChange } from '../engine/notes.js';
import { createReversal, noteEvent } from './store.js';
import { readStatusHistory, readAudit, appendAudit } from './jiraRead.js';

const proposeQueue = new Queue({ key: 'ot-propose' });

/**
 * Shared by the trigger and the sweep.
 * @param change { issueId, issueKey, changelogId, from, to, at, actorId, via }
 */
export async function considerChange(change, config, j) {
  const { statuses } = config;
  // Quick answers first: most status changes are not approvals at all.
  if (!statuses.approved.includes(change.to)) return { decision: `ignored: not an approval (to ${change.to})` };

  const history = await readStatusHistory(j, change.issueKey);
  const before = history.filter((h) => h.changelogId !== change.changelogId && Date.parse(h.at) <= Date.parse(change.at))
    .flatMap((h) => [h.from, h.to]);
  const c = classifyChange(change, statuses, before);
  if (!c.reversal) return { decision: `ignored: ${c.why}` };

  // A request a batch reopened must not start a new reversal (no cascade).
  const audit = await readAudit(j, change.issueKey);
  if (audit.some((a) => a.type === 'reopened')) return { decision: 'ignored: reopened by an Overturned batch' };

  const replay = await kvs.get(`replay:${change.issueKey}`);
  const { created, reversal } = await createReversal({
    issueId: change.issueId, issueKey: change.issueKey, changelogId: change.changelogId,
    via: replay ? 'scenario' : change.via, scenarioId: replay?.scenarioId ?? null,
    actorAccountId: change.actorId, fromStatus: change.from, toStatus: change.to,
    reversedAt: change.at, reversedOn: change.at.slice(0, 10),
  });
  if (!created) return { decision: 'already recorded', id: reversal.id };

  await appendAudit(j, change.issueKey, { type: 'reversal-detected', reversal: reversal.id, from: change.from, to: change.to, by: change.actorId });
  await proposeQueue.push({ body: { id: reversal.id } });
  await addMetrics({ reversals: 1 });
  log.info('reversal.detected', { corr: reversal.id, key: change.issueKey, via: reversal.via });
  return { decision: 'reversal', id: reversal.id };
}

// ---- trigger: avi:jira:updated:issue ------------------------------------

export async function onIssueUpdated(event) {
  if (event?.selfGenerated) return;
  const items = (event?.changelog?.items ?? []).filter((i) => i.field === 'status');
  if (!items.length) return;
  const config = await getConfig();
  const key = event?.issue?.key;
  if (!config?.projectKey || !key?.startsWith(`${config.projectKey}-`)) return;

  const j = jiraClient(api.asApp(), { corr: `event:${key}` });
  const item = items[items.length - 1];
  const change = {
    issueId: String(event.issue.id), issueKey: key, changelogId: String(event.changelog.id ?? Date.now()),
    from: item.fromString, to: item.toString, at: new Date().toISOString(),
    actorId: event.atlassianId ?? event.user?.accountId ?? null, via: 'event',
  };
  try {
    const res = await considerChange(change, config, j);
    await noteEvent({ key, from: change.from, to: change.to, via: 'event', decision: res.decision });
    await touch('forgeEvents', 'jiraRest');
  } catch (e) {
    log.error('reversal.event.failed', { key, error: String(e?.message ?? e).slice(0, 300) });
    await noteEvent({ key, from: change.from, to: change.to, via: 'event', decision: `failed: ${String(e?.message ?? e).slice(0, 120)}` });
  }
}

// ---- scheduled sweep (hourly) -------------------------------------------

export async function sweep() {
  // Stuck jobs first (DESIGN 10.4): independent of the desk, and must not wait on it.
  let jobs = { requeued: [], failed: [] };
  try { jobs = await sweepJobs(); } catch (e) { log.error('sweep.jobs.failed', { error: String(e?.message ?? e).slice(0, 200) }); }
  const config = await getConfig();
  if (!config?.projectKey) {
    await kvs.set('sweep:last', { at: new Date().toISOString(), candidates: 0, found: 0, jobs });
    return;
  }
  const j = jiraClient(api.asApp(), { corr: 'sweep' });
  const { statuses, projectKey } = config;
  const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
  const refused = statuses.refused.map(q).join(', ');
  const approved = statuses.approved.map(q).join(', ');
  const jqls = [`project = ${q(projectKey)} AND status changed FROM (${refused}) TO (${approved}) AFTER -2h`];
  if (statuses.redress) {
    jqls.push(`project = ${q(projectKey)} AND status changed FROM ${q(statuses.redress)} TO (${approved}) AFTER -2h AND status was in (${refused})`);
  }
  const keys = new Set();
  for (const jql of jqls) {
    const page = await j.json(route`/rest/api/3/search/jql`, { method: 'POST', body: { jql, maxResults: 100, fields: ['status'] } });
    for (const iss of page.issues ?? []) keys.add(`${iss.id}|${iss.key}`);
  }
  let found = 0;
  for (const k of keys) {
    const [issueId, issueKey] = k.split('|');
    const history = await readStatusHistory(j, issueKey);
    const last = [...history].reverse().find((h) => statuses.approved.includes(h.to) && Date.now() - Date.parse(h.at) < 3 * 3600 * 1000);
    if (!last) continue;
    const res = await considerChange({ issueId, issueKey, changelogId: last.changelogId, from: last.from, to: last.to, at: last.at, actorId: last.by, via: 'sweep' }, config, j);
    if (res.decision === 'reversal') found += 1;
  }
  await addMetrics({ sweeps: 1, jiraCalls: j.stats.calls, jira429: j.stats.retries429 });
  await kvs.set('sweep:last', { at: new Date().toISOString(), candidates: keys.size, found, jobs });
  log.info('sweep.done', { candidates: keys.size, found, requeued: jobs.requeued.length, failed: jobs.failed.length });
}
