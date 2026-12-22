// The Setup job: builds the sample desk, loads its requests, records the
// approvers' decisions, then checks that the site holds exactly the measured
// data (SHA-256 fingerprint). Runs in the "ot-setup" queue consumer and
// re-queues itself before the 900 s limit, so one click does the whole job.
//
// Everything runs as the app. Decisions and decline notes are therefore shown
// as written by "Overturned"; each request's description says it is
// constructed sample data, with its seed key.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { createHash } from 'node:crypto';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { add as addMetrics, touch } from '../platform/metrics.js';
import { runBuild, BUILD_STEPS, STEP_LABELS } from './buildDesk.js';
import { saveConfig, currentPolicy, writePolicy } from '../services/config.js';
import { policyFields, samePolicy } from './ownDesk.js';
import fullDesk from '../seed/sampleDesk.json';
import quickDesk from '../seed/quickDesk.json';
import scaleDesk from '../seed/scaleDesk.json';

const queue = new Queue({ key: 'ot-setup' });
const STATE_KEY = 'setup:state';
// The apply-test desk (DESIGN 11.3 test 3) is built by the same job under its own
// state key, and never becomes the configured desk: the demo desk stays as it is.
export const SCALE_STATE_KEY = 'setup:state:scale';
const MAP_KEY = (k) => `setup:map:${k}`;
const BUDGET_MS = 780 * 1000;
const PRESETS = {
  quick: { data: quickDesk, label: 'Quick sample desk (240 requests)' },
  full: { data: fullDesk, label: 'Full sample desk (1,034 requests, as measured)' },
  scale: { data: scaleDesk, label: 'Apply-test desk (231 requests, 200 owed)' },
};

export const PHASES = ['build', 'create', 'decide', 'verify', 'done'];

// Site key -> the seed requester's constructed name, on a sample desk. Setup
// shares the seed's requesters among the site's own users, so on a small site
// several names sit on one account; batches count and show people by these
// names. Comments still go to the real account on each request.
export async function sampleRequesters(config) {
  if (!config?.sample?.seeded) return new Map();
  const desk = PRESETS[config.sample.preset]?.data;
  if (!desk) return new Map();
  const map = (await kvs.get(MAP_KEY(config.projectKey))) ?? {};
  const name = new Map(desk.requests.map((r) => [r.key, r.requester]));
  return new Map(Object.entries(map).map(([seed, site]) => [site, name.get(seed)]).filter(([, n]) => n));
}

// ---- public API used by resolvers -------------------------------------

export async function startSetup({ projectKey, preset, accountId, purpose = 'desk' }) {
  const stateKey = purpose === 'scale' ? SCALE_STATE_KEY : STATE_KEY;
  const current = await kvs.get(stateKey);
  if (current && !['done', 'failed'].includes(current.phase)) {
    throw new Error('Setup is already running.');
  }
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(projectKey)) throw new Error('A project key is 2 to 10 capital letters or digits, starting with a letter.');
  if (!PRESETS[preset]) throw new Error('Unknown preset.');
  const state = {
    projectKey, projectName: purpose === 'scale' ? `Overturned apply test (${projectKey})` : `Overturned sample desk (${projectKey})`,
    preset, purpose, leadAccountId: accountId,
    startedBy: accountId, startedAt: new Date().toISOString(), phase: 'build', steps: {},
    created: 0, decided: 0, noted: 0, errors: [], total: PRESETS[preset].data.requests.length, runs: 0,
  };
  await kvs.set(stateKey, state);
  await kvs.delete(MAP_KEY(projectKey));
  await queue.push({ body: { projectKey, stateKey } });
  return publicState(state);
}

export async function scaleSetupStatus() {
  const s = await kvs.get(SCALE_STATE_KEY);
  return s ? { ...publicState(s), fieldIds: s.fieldIds ?? null } : null;
}

export async function retryScaleSetup() {
  const state = await kvs.get(SCALE_STATE_KEY);
  if (state?.phase !== 'failed') throw new Error('The apply-test desk has not failed.');
  state.phase = state.failedPhase ?? 'build';
  state.errors = [];
  for (const s of Object.values(state.steps)) if (s.state === 'failed') s.state = 'todo';
  await kvs.set(SCALE_STATE_KEY, state);
  await queue.push({ body: { projectKey: state.projectKey, stateKey: SCALE_STATE_KEY } });
  return publicState(state);
}

export async function retrySetup() {
  const state = await kvs.get(STATE_KEY);
  if (!state) throw new Error('Setup has not started.');
  if (state.phase !== 'failed') throw new Error('Setup has not failed.');
  state.phase = state.failedPhase ?? 'build';
  // Errors before a retry are kept as history, not shown as current problems.
  state.resolved = [...(state.resolved ?? []), ...state.errors.map((e) => ({ error: e, retriedAt: new Date().toISOString() }))];
  state.errors = [];
  for (const s of Object.values(state.steps)) if (s.state === 'failed') s.state = 'todo';
  await kvs.set(STATE_KEY, state);
  await queue.push({ body: { projectKey: state.projectKey } });
  return publicState(state);
}

export async function setupStatus() {
  const s = await kvs.get(STATE_KEY);
  return s ? publicState(s) : null;
}

// Errors written by fail() start with their phase ("build: ..."). In a finished
// run those were all retried, so only per-request problems remain current.
const FATAL = /^(build|create|decide|verify): /;

function publicState(s) {
  const errors = (s.errors ?? []).filter((e) => s.phase !== 'done' || !FATAL.test(e));
  return {
    projectKey: s.projectKey, preset: s.preset, presetLabel: PRESETS[s.preset]?.label, phase: s.phase,
    steps: BUILD_STEPS.map((name) => ({ name, label: STEP_LABELS[name], ...(s.steps?.[name] ?? { state: 'todo' }) })),
    created: s.created, decided: s.decided, noted: s.noted, total: s.total,
    errors: errors.slice(-5), errorCount: errors.length,
    resolvedCount: (s.resolved ?? []).length,
    fingerprint: s.fingerprint ?? null, startedAt: s.startedAt, finishedAt: s.finishedAt ?? null, updatedAt: s.updatedAt,
  };
}

// ---- the consumer ------------------------------------------------------

export async function setupConsumer(event) {
  const started = Date.now();
  const stateKey = event.body?.stateKey ?? STATE_KEY;
  const state = await kvs.get(stateKey);
  if (!state || state.projectKey !== event.body?.projectKey) return;
  const save = async (s) => { s.updatedAt = new Date().toISOString(); await kvs.set(stateKey, s); };
  const outOfTime = () => Date.now() - started > BUDGET_MS;
  state.runs += 1;
  let calls = 0;

  const fail = async (phase, e) => {
    state.errors.push(`${phase}: ${String(e?.message ?? e).slice(0, 400)}`);
    state.failedPhase = phase;
    state.phase = 'failed';
    await save(state);
    log.error('setup.failed', { corr: state.projectKey, phase, error: String(e?.message ?? e).slice(0, 300) });
  };

  try {
    if (state.phase === 'build') {
      const r = await runBuild(state, save, BUDGET_MS);
      calls += r.jiraCalls;
      if (r.failed) return fail('build', new Error(state.steps[r.failed].detail));
      if (r.finished) { state.phase = 'create'; await save(state); }
    }
    if (state.phase === 'create' && !outOfTime()) calls += await createRequests(state, save, outOfTime);
    if (state.phase === 'decide' && !outOfTime()) calls += await decideRequests(state, save, outOfTime);
    if (state.phase === 'verify' && !outOfTime()) calls += await verify(state, save);
  } catch (e) {
    await fail(state.phase, e);
    return;
  } finally {
    await addMetrics({ jiraCalls: calls, jobRuns: 1 });
  }

  if (state.phase === 'done') {
    await touch('forgeQueue', 'forgeFunctions', 'forgeKvs', 'jiraRest', 'jsm');
    log.info('setup.done', { corr: state.projectKey, runs: state.runs });
  } else if (state.phase !== 'failed') {
    await queue.push({ body: { projectKey: state.projectKey, stateKey } }); // carry on in a fresh run
  }
}

// ---- phases ------------------------------------------------------------

async function sitePeople(j) {
  let users = [];
  for (let start = 0; start < 2000; start += 200) {
    const page = await j.json(route`/rest/api/3/users/search?maxResults=200&startAt=${start}`);
    users = users.concat(page);
    if (page.length < 200) break;
  }
  const people = users.filter((u) => u.active && /\s/.test(u.displayName ?? '')
    && ['atlassian', 'customer'].includes(u.accountType)
    && !/bot|bitbucket|atlassian|automation|system/i.test(u.displayName));
  return people.length ? people : users.filter((u) => u.active && u.accountType === 'atlassian');
}

function adf(text) {
  return { type: 'doc', version: 1, content: text.split('\n').map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
}

async function createRequests(state, save, outOfTime) {
  const j = jiraClient(api.asApp(), { corr: `setup:${state.projectKey}` });
  const desk = PRESETS[state.preset].data;
  const map = (await kvs.get(MAP_KEY(state.projectKey))) ?? {};

  if (!state.requesterMap) {
    const people = await sitePeople(j);
    const customers = people.filter((u) => u.accountType === 'customer').map((u) => u.accountId);
    if (customers.length) {
      await j.request(route`/rest/servicedeskapi/servicedesk/${state.serviceDeskId}/customer`, {
        method: 'POST', headers: { 'X-ExperimentalApi': 'opt-in' }, body: { accountIds: customers },
      });
    }
    const names = [...new Set(desk.requests.map((r) => r.requester))].sort();
    state.requesterMap = Object.fromEntries(names.map((n, i) => [n, people[i % people.length].accountId]));
    const fields = await j.json(route`/rest/api/3/field`);
    state.requestTypeField = fields.find((f) => f.schema?.custom === 'com.atlassian.servicedesk:vp-origin')?.id;
    await save(state);
  }
  const f = state.fieldIds;
  const todo = desk.requests.filter((r) => !map[r.key]);
  for (let i = 0; i < todo.length && !outOfTime(); i += 50) {
    const batch = todo.slice(i, i + 50);
    const res = await j.json(route`/rest/api/3/issue/bulk`, {
      method: 'POST',
      body: {
        issueUpdates: batch.map((r) => ({
          fields: {
            project: { key: state.projectKey },
            issuetype: { id: state.issueTypeId },
            summary: `${r.category}: ${r.description}`.slice(0, 250),
            description: adf(`${r.description}\nConstructed sample request for testing Overturned. Seed key ${r.key}. Requester in the seed: ${r.requester}.`),
            reporter: { id: state.requesterMap[r.requester] },
            ...(state.requestTypeField ? { [state.requestTypeField]: state.requestTypeId } : {}),
            [f.category]: { value: r.category },
            [f.amount]: r.amount,
            [f.expense_date]: r.expense_date,
            [f.submitted]: r.submitted,
            [f.receipt]: { value: r.receipt },
            ...(r.preapproval_ref ? { [f.preapproval_ref]: r.preapproval_ref } : {}),
          },
        })),
      },
    });
    res.issues?.forEach((iss, n) => { map[batch[n].key] = iss.key; });
    for (const e of res.errors ?? []) state.errors.push(`create ${batch[e.failedElementNumber]?.key}: ${JSON.stringify(e.elementErrors?.errors ?? e).slice(0, 200)}`);
    state.created = Object.keys(map).length;
    await kvs.set(MAP_KEY(state.projectKey), map);
    await save(state);
  }
  if (desk.requests.every((r) => map[r.key])) { state.phase = 'decide'; await save(state); }
  else if (!outOfTime() && todo.length) throw new Error(`${desk.requests.length - Object.keys(map).length} requests could not be created.`);
  return j.stats.calls;
}

async function decideRequests(state, save, outOfTime) {
  const j = jiraClient(api.asApp(), { corr: `setup:${state.projectKey}` });
  const desk = PRESETS[state.preset].data;
  const map = (await kvs.get(MAP_KEY(state.projectKey))) ?? {};
  const done = new Set(state.decidedKeys ?? []);
  const todo = desk.requests.filter((r) => map[r.key] && !done.has(r.key) && ['Approved', 'Declined'].includes(r.status));

  // Look the transition ids up once, by name, on the first request.
  if (!state.transitionIds && todo.length) {
    const t = await j.json(route`/rest/api/3/issue/${map[todo[0].key]}/transitions`);
    const id = (name) => t.transitions.find((x) => x.name === name)?.id;
    state.transitionIds = { approve: id('Approve'), decline: id('Decline') };
    if (!state.transitionIds.approve || !state.transitionIds.decline) throw new Error('The Approve and Decline transitions were not found.');
  }

  let i = 0;
  const worker = async () => {
    while (i < todo.length && !outOfTime()) {
      const r = todo[i++];
      const key = map[r.key];
      try {
        const id = r.status === 'Approved' ? state.transitionIds.approve : state.transitionIds.decline;
        await j.json(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id } } });
        if (r.status === 'Declined' && r.decline_note) {
          await j.json(route`/rest/servicedeskapi/request/${key}/comment`, { method: 'POST', body: { body: r.decline_note, public: true } });
          state.noted += 1;
        }
      } catch (e) {
        state.errors.push(`decide ${r.key}/${key}: ${String(e?.message ?? e).slice(0, 200)}`);
      }
      done.add(r.key);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  state.decidedKeys = [...done];
  state.decided = done.size;
  if (todo.every((r) => done.has(r.key))) state.phase = 'verify';
  await save(state);
  return j.stats.calls;
}

export function fingerprint(reqs) {
  const lines = reqs.map((r) => [r.key, r.status, r.category, Number(r.amount).toFixed(2), r.expense_date, r.submitted, r.receipt, r.preapproval_ref ?? ''].join('|')).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

async function verify(state, save) {
  const j = jiraClient(api.asApp(), { corr: `setup:${state.projectKey}` });
  const desk = PRESETS[state.preset].data;
  const map = (await kvs.get(MAP_KEY(state.projectKey))) ?? {};
  const back = Object.fromEntries(Object.entries(map).map(([seed, site]) => [site, seed]));
  const f = state.fieldIds;
  const read = [];
  let nextPageToken;
  do {
    const page = await j.json(route`/rest/api/3/search/jql`, {
      method: 'POST',
      body: { jql: `project = "${state.projectKey}" ORDER BY key ASC`, maxResults: 100, nextPageToken,
        fields: ['status', f.category, f.amount, f.expense_date, f.submitted, f.receipt, f.preapproval_ref] },
    });
    for (const iss of page.issues ?? []) {
      const seedKey = back[iss.key];
      if (!seedKey) continue;
      const x = iss.fields;
      read.push({ key: seedKey, status: x.status?.name, category: x[f.category]?.value, amount: x[f.amount],
        expense_date: x[f.expense_date], submitted: x[f.submitted], receipt: x[f.receipt]?.value, preapproval_ref: x[f.preapproval_ref] ?? '' });
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);

  const expected = fingerprint(desk.requests);
  const got = fingerprint(read);
  state.fingerprint = { expected, got, match: expected === got, read: read.length };
  if (expected !== got) {
    const want = new Map(desk.requests.map((r) => [r.key, r]));
    const diffs = read.filter((r) => {
      const w = want.get(r.key);
      return !w || w.status !== r.status || Number(w.amount) !== Number(r.amount) || w.category !== r.category;
    }).slice(0, 5).map((r) => `${r.key}: site has ${r.status}, ${r.category}, ${r.amount}`);
    state.errors.push(`Fingerprint differs (read ${read.length} of ${desk.requests.length}). ${diffs.join('; ')}`);
  }

  if (state.purpose === 'scale') {
    // The apply-test desk is not the configured desk: config and policy stay as they are.
    state.phase = 'done';
    state.finishedAt = new Date().toISOString();
    await save(state);
    return j.stats.calls;
  }
  await saveConfig({
    projectKey: state.projectKey, projectId: state.projectId, serviceDeskId: state.serviceDeskId,
    requestTypeIds: [state.requestTypeId], issueTypeId: state.issueTypeId,
    statuses: { refused: ['Declined'], approved: ['Approved'], redress: 'Redress review' },
    fields: state.fieldIds, values: { receiptYes: 'Yes' },
    sample: { seeded: true, preset: state.preset, fingerprint: state.fingerprint },
    // Settings saved for an own desk do not belong to the sample desk.
    guard: { extraOtherReasonTerms: [] }, fieldTypes: null, ownDesk: null,
  }, { by: state.startedBy });
  // The sample's decisions were made under policy_v1. A rule confirmed on an
  // earlier desk would otherwise carry over and stop its scenarios replaying.
  const cur = await currentPolicy();
  if (!cur || !samePolicy(policyFields(cur), desk.policy_v1)) {
    await writePolicy(desk.policy_v1, { by: state.startedBy, reason: 'Sample desk policy, written by Setup' });
  }
  state.phase = 'done';
  state.finishedAt = new Date().toISOString();
  await save(state);
  return j.stats.calls;
}
