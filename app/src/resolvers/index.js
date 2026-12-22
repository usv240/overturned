// Resolver: the backend functions the Custom UI pages call with invoke().
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { startSetup, setupStatus, retrySetup, retryScaleSetup } from '../setup/job.js';
import { getConfig, currentPolicy } from '../services/config.js';
import { lastUsed, touch } from '../platform/metrics.js';
import scenarios from '../seed/scenarios.json';
import truth from '../seed/truth.json';
import { reversalsView, reversalView, replayScenario, scenarioStates, saveRule, confirmRule, dismiss, addNote, retryProposal } from '../reversals/actions.js';
import { OPEN_STATES, listReversals } from '../reversals/store.js';
import { spentToday } from '../ai/llm.js';
import { batchView, holdRow, releaseRow, rebuildBatch, batchesList, latestBatch, withLiveApply } from '../batches/actions.js';
import { approveBatch, cancelApply, canApprove, commentText } from '../batches/apply.js';
import { runTool, TOOLS } from '../rovo/tools.js';
import { healthView } from '../health/view.js';
import { runSelfCheck } from '../health/selfcheck.js';
import { startScaleScan } from '../health/scale.js';
import { startRerun, lastRerun } from '../health/rerun.js';
import { startProposerRun, lastProposerRun } from '../health/proposerRun.js';
import { applyTestStatus, startApplyTestBuild } from '../health/applyTest.js';
import { getJob, retryJob } from '../platform/jobs.js';
import { jiraClient } from '../platform/jira.js';
import * as ownDesk from '../setup/ownDesk.js';
import { canBrowseProject, requireBrowse } from '../platform/permissions.js';

const resolver = new Resolver();

// Small helper: run a Jira request and return status plus parsed body,
// so the panel can show exactly what happened, success or failure.
async function call(requester, path, options = {}) {
  const res = await requester.requestJira(path, {
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...options,
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 500); }
  return { ok: res.ok, status: res.status, body };
}

// Setup on any site. Only a Jira administrator may start it: it creates a
// project, fields, a work type and a workflow.
async function requireJiraAdmin(what = 'Setup') {
  const r = await call(api.asUser(), route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!r.ok || !r.body?.permissions?.ADMINISTER?.havePermission) {
    throw new Error(`${what} needs a Jira administrator. Ask one to run it, or to give you the Administer Jira permission.`);
  }
}
// Screens show data the app read from the desk as the app (DESIGN.md 14.2): before
// any of it goes back, the signed-in person must be able to browse the desk.
// Before a desk is set up there is nothing to protect, so nothing is checked.
async function requireDesk() {
  const config = await getConfig();
  if (config?.projectKey) await requireBrowse(config.projectKey);
  return config;
}

// Health (day 8). Open to anyone who can browse the desk (its events name requests);
// the scale scan reads every issue on the site, so it needs a Jira administrator.
resolver.define('health', async () => { await requireDesk(); return healthView(); });
// The self-check reads the desk's statuses and requests as the app.
resolver.define('selfCheck', async () => { await requireDesk(); return runSelfCheck(); });
resolver.define('startScaleScan', async ({ payload, context }) => {
  await requireJiraAdmin('A scale scan');
  await requireDesk();
  const other = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (payload?.scope === 'project' && other) await requireBrowse(other);
  return startScaleScan({ scope: payload?.scope, projectKey: payload?.projectKey, accountId: context.accountId });
});
// Retry resumes a stopped job from its checkpoint. Batch jobs need the approver's
// permissions on the desk; a scan needs a Jira administrator.
// Evidence: the last rerun on this site (the published table ships with the UI). Anyone who can
// browse the desk can start a rerun; it reads only.
// Apply test (DESIGN 11.3 test 3): a separate desk, then a batch on it. Approving
// goes through approveBatch like any batch. Admin only: it creates a project.
resolver.define('applyTest', async () => applyTestStatus());
resolver.define('startApplyDesk', async ({ payload, context }) => {
  await requireJiraAdmin('The apply test');
  return startSetup({ projectKey: String(payload?.projectKey ?? 'OVA').toUpperCase(), preset: 'scale', purpose: 'scale', accountId: context.accountId });
});
resolver.define('retryApplyDesk', async () => { await requireJiraAdmin('The apply test'); return retryScaleSetup(); });
resolver.define('startApplyBatch', async () => { await requireJiraAdmin('The apply test'); return startApplyTestBuild(); });
resolver.define('evidence', async () => { await requireDesk(); return { rerun: await lastRerun(), proposer: await lastProposerRun() }; });
// The proposer run spends Forge LLM credit (about nine calls, inside the daily cap), so a Jira admin starts it.
resolver.define('startProposerRun', async ({ context }) => {
  await requireJiraAdmin('Measuring the proposer on Forge LLM');
  return startProposerRun({ accountId: context.accountId });
});
resolver.define('startRerun', async ({ context }) => {
  const config = await getConfig();
  if (!(await canBrowseProject(config?.projectKey))) throw new Error('The rerun needs permission to browse the desk.');
  return startRerun({ accountId: context.accountId });
});
resolver.define('retryJob', async ({ payload }) => {
  const job = await getJob(payload?.id);
  if (job?.kind === 'build' || job?.kind === 'apply') {
    const can = await canApprove(await getConfig());
    if (!can.ok) throw new Error(`Retrying needs the ${can.missing.join(' and ')} permission on the desk.`);
  } else {
    await requireJiraAdmin('Retrying this job');
  }
  return retryJob(payload?.id);
});

resolver.define('startSetup', async ({ payload, context }) => {
  await requireJiraAdmin();
  return startSetup({ projectKey: String(payload?.projectKey ?? 'OVT').toUpperCase(), preset: payload?.preset ?? 'quick', accountId: context.accountId });
});
resolver.define('retrySetup', async () => { await requireJiraAdmin(); return retrySetup(); });
resolver.define('setupStatus', async () => setupStatus());

// Setup, "Use your own desk" (Jira admins only). Reads run as the app, so reading
// a project's fields and requests also needs the admin to be able to browse it.
const deskClient = () => jiraClient(api.asApp(), { corr: 'own-desk' });
resolver.define('ownDeskChoices', async () => { await requireJiraAdmin(); return ownDesk.choices(deskClient()); });
resolver.define('ownDeskSchema', async ({ payload }) => {
  await requireJiraAdmin();
  const projectKey = String(payload?.projectKey ?? '');
  await requireBrowse(projectKey);
  return ownDesk.schema(deskClient(), projectKey);
});
resolver.define('ownDeskPreview', async ({ payload }) => {
  await requireJiraAdmin();
  await requireBrowse(String(payload?.mapping?.projectKey ?? ''));
  return ownDesk.preview(deskClient(), payload?.mapping ?? {});
});
resolver.define('ownDeskSave', async ({ payload, context }) => {
  await requireJiraAdmin();
  await requireBrowse(String(payload?.mapping?.projectKey ?? ''));
  return ownDesk.save(deskClient(), payload?.mapping ?? {}, payload?.policy ?? {}, context.accountId);
});

async function isJiraAdmin() {
  const r = await call(api.asUser(), route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  return Boolean(r.ok && r.body?.permissions?.ADMINISTER?.havePermission);
}

// The last batch, small, for Home: its change, how many it reopened, its state,
// and the reversal whose review opens it. Null before the first batch.
async function lastBatchSummary() {
  const stored = await latestBatch();
  if (!stored) return null;
  const b = await withLiveApply(stored);
  return {
    id: b.id, reversalId: b.reversalId ?? null, change: b.change ?? null, state: b.state,
    owed: b.counts?.owed ?? null, reopened: b.applied?.done ?? 0, total: b.applied?.total ?? null,
    approvedAt: b.approvedAt ?? null, finishedAt: b.finishedAt ?? null,
  };
}

// Home: everything the first screen needs in one call.
resolver.define('home', async () => {
  // One round of parallel reads. The reversal list and the seed-to-site key
  // map (FIN-1126 to OVT-...) are each read once and shared below. Desk data
  // (reversals, batches, site keys) goes back only to people who can browse the desk.
  const configAndMap = getConfig().then(async (c) => {
    const [browse, map] = await Promise.all([
      c?.projectKey ? canBrowseProject(c.projectKey) : true,
      c?.sample?.seeded ? kvs.get(`setup:map:${c.projectKey}`) : null,
    ]);
    return [c, browse, browse ? (map ?? {}) : {}];
  });
  const [[config, canBrowse, siteKey], setup, used, admin, listed, spend] = await Promise.all([
    configAndMap, setupStatus(), lastUsed(), isJiraAdmin(), listReversals(), spentToday()]);
  const all = canBrowse ? listed : [];
  const [reversals, states, lastBatch] = await Promise.all([
    reversalsView(all), canBrowse ? scenarioStates(siteKey, all) : {}, canBrowse ? lastBatchSummary() : null]);
  if (!used.customUi || Date.now() - Date.parse(used.customUi) > 5 * 60 * 1000) {
    await touch('customUi', 'forgeFunctions', 'forgeKvs');
  }
  return {
    isAdmin: admin,
    config: config ? { projectKey: config.projectKey, sample: config.sample } : null,
    canBrowse,
    setup,
    scenarios: scenarios.map((s) => ({
      id: s.id, reversedRequest: siteKey[s.reversed_request] ?? s.reversed_request, seedKey: s.reversed_request, reversedOn: s.reversed_on, note: s.approver_note,
      trick: !(truth[s.id]?.changes?.length),
    })),
    waiting: reversals.filter((r) => OPEN_STATES.includes(r.state)).slice(0, 5)
      .map((r) => ({ id: r.id, issueKey: r.issueKey, summary: r.summary ?? '', change: r.change, state: r.state, detectedAt: r.detectedAt })),
    scenarioStates: states,
    aiSpend: spend,
    lastBatch,
    anyApplied: all.some((r) => r.state === 'applied'),
    lastUsed: used,
  };
});

// Reversals (day 4)
resolver.define('reversals', async () => { await requireDesk(); return reversalsView(); });
resolver.define('reversal', async ({ payload }) => { await requireDesk(); return reversalView(payload.id); });
resolver.define('replayScenario', async ({ payload, context }) => replayScenario(payload.scenarioId, context.accountId));
resolver.define('saveRule', async ({ payload, context }) => saveRule(payload.id, payload.rule, context.accountId));
resolver.define('confirmRule', async ({ payload, context }) => confirmRule(payload.id, context.accountId));
resolver.define('dismissReversal', async ({ payload, context }) => dismiss(payload.id, payload.reason, context.accountId));
resolver.define('addNote', async ({ payload, context }) => addNote(payload.id, payload.note, context.accountId));
resolver.define('retryProposal', async ({ payload, context }) => retryProposal(payload.id, context.accountId));
resolver.define('policy', async () => currentPolicy());

// Issue panel: what Overturned did on this request, read as the signed-in
// person so Jira's own permissions decide whether they may see it.
resolver.define('issueActivity', async ({ context }) => {
  const key = context.extension?.issue?.key;
  if (!key) return null;
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}/properties/overturned.audit`, { headers: { Accept: 'application/json' } });
  const audit = res.ok ? ((await res.json())?.value ?? []) : [];
  const reversal = (await listReversals()).find((r) => r.issueKey === key) ?? null;
  const batch = reversal?.batchId ? await batchView(reversal.batchId).catch(() => null) : null;
  const config = await getConfig();
  return {
    key, audit: Array.isArray(audit) ? audit : [], onDesk: Boolean(config?.projectKey && key.startsWith(`${config.projectKey}-`)),
    reversal: reversal ? { id: reversal.id, state: reversal.state, batchId: reversal.batchId ?? null } : null,
    batch: batch ? { id: batch.id, state: batch.state, change: batch.change, effectiveFrom: batch.effectiveFrom, applied: batch.applied ?? null, counts: batch.counts } : null,
  };
});

// Batches (day 5)
// A batch is shown only to people who can browse its desk (the apply-test batch has its own).
resolver.define('batch', async ({ payload }) => {
  const [b, config] = await Promise.all([batchView(payload.id), getConfig()]);
  await requireBrowse(b.projectKey ?? config?.projectKey);
  return b;
});
resolver.define('holdRow', async ({ payload, context }) => holdRow(payload.id, payload.key, payload.reason, context.accountId));
resolver.define('releaseRow', async ({ payload, context }) => releaseRow(payload.id, payload.key, payload.reason, context.accountId));
resolver.define('rebuildBatch', async ({ payload }) => rebuildBatch(payload.reversalId));
resolver.define('approveBatch', async ({ payload, context }) => approveBatch(payload.id, context.accountId));
resolver.define('cancelApply', async ({ payload, context }) => cancelApply(payload.id, context.accountId));
resolver.define('canApprove', async () => canApprove(await getConfig()));
resolver.define('commentPreview', async ({ payload }) => {
  const config = await requireDesk();
  const b = await batchView(payload.id);
  const first = b.rows.find((r) => r.lane === 'owed');
  return first ? { key: first.key, text: commentText(b.commentTemplate ?? config.comment?.template, { key: first.key, change: b.change, effectiveFrom: b.effectiveFrom }) } : null;
});
// Records lists the batches on each desk the person can browse.
resolver.define('batches', async () => {
  const [list, config] = await Promise.all([batchesList(), getConfig()]);
  const keys = [...new Set(list.map((b) => b.projectKey ?? config?.projectKey).filter(Boolean))];
  const ok = new Set((await Promise.all(keys.map(async (k) => [k, await canBrowseProject(k)]))).filter(([, can]) => can).map(([k]) => k));
  return list.filter((b) => ok.has(b.projectKey ?? config?.projectKey));
});

// Developers (day 7): the live call runs the same handler an MCP client or
// Rovo chat calls, with the same checks, as the signed-in person.
resolver.define('tools', async () => Object.entries(TOOLS).map(([name, t]) => ({ name, title: t.title, verb: t.verb, inputs: t.inputs })));
resolver.define('liveCall', async ({ payload, context }) => {
  const name = String(payload?.tool ?? '');
  if (!TOOLS[name] || TOOLS[name].verb !== 'GET') throw new Error('The live call runs the read-only tools only.');
  const inputs = payload?.inputs && typeof payload.inputs === 'object' ? payload.inputs : {};
  const out = await runTool(name, inputs, { accountId: context.accountId, via: 'liveCall' });
  return { request: { tool: name, inputs }, ...out };
});

export const handler = resolver.getDefinitions();
