// What a person does with a reversal, called from resolvers as the signed-in
// person (DESIGN.md 7.3, 7.7). Nothing here touches a request except the
// scenario replay, which moves one sample request the way an approver would.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { getConfig, currentPolicy, writePolicy } from '../services/config.js';
import { checkProposal, proposalChecks } from '../engine/proposal.js';
import { applyChanges, currentValue, describeChange, findFieldRule } from '../engine/policy.js';
import { getReversal, setState, saveReversal, listReversals, OPEN_STATES } from './store.js';
import scenarios from '../seed/scenarios.json';
import { considerChange } from './detect.js';
import { readStatusHistory } from './jiraRead.js';
import { startBatch } from '../batches/build.js';
import { requireProjectPermission } from '../platform/permissions.js';

const proposeQueue = new Queue({ key: 'ot-propose' });

// ---- reads ----------------------------------------------------------------

export function view(r, policy) {
  const changes = r.proposal?.changes ?? [];
  return {
    id: r.id, issueKey: r.issueKey, summary: r.summary ?? null, state: r.state, via: r.via, scenarioId: r.scenarioId,
    detectedAt: r.detectedAt, reversedOn: r.reversedOn, fromStatus: r.fromStatus, toStatus: r.toStatus,
    note: r.note ?? null, declineNote: r.declineNote ?? null, question: r.question ?? null, problem: r.problem ?? null,
    aiBlocked: r.aiBlocked ?? null, ai: r.ai ?? null, proposalSource: r.proposalSource ?? null,
    proposal: r.proposal ? { decision: r.proposal.decision, why: r.proposal.why ?? null, effectiveFrom: r.proposal.effective_from ?? null,
      changes: changes.map((c) => {
        const fr = c.rule === 'field_rule' ? findFieldRule(policy, c.id) : null;
        return { ...c, text: describeChange(c, policy ?? {}), ...(fr ? { own: { label: fr.label, op: fr.op, ...(fr.unit ? { unit: fr.unit } : {}), ...(fr.category ? { category: fr.category } : {}) } } : {}) };
      }) } : null,
    change: changes.length ? changes.map((c) => describeChange(c, policy ?? {})).join('; ') : null,
    checks: r.checks ?? null, request: r.request ?? null, history: r.history ?? [], confirmedBy: r.confirmedBy ?? null,
    policyVersionAfter: r.policyVersionAfter ?? null, batchId: r.batchId ?? null,
  };
}

/** Every reversal, open ones first. Pass `all` when the caller has listed them already. */
export async function reversalsView(all) {
  let policy;
  [all, policy] = await Promise.all([all ?? listReversals(), currentPolicy()]);
  const rank = (s) => { const i = OPEN_STATES.indexOf(s); return i < 0 ? 99 : i; };
  return all.map((r) => view(r, policy)).sort((a, b) => rank(a.state) - rank(b.state) || Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
}

export async function reversalView(id) {
  const r = await getReversal(id);
  if (!r) throw new Error('This reversal was not found.');
  return view(r, await currentPolicy());
}

// ---- scenario replay (sample desk only) ------------------------------------

export async function replayScenario(scenarioId, accountId) {
  const config = await getConfig();
  if (!config?.sample?.seeded) throw new Error('Replay works on the sample desk. Build it in Setup first.');
  const s = scenarios.find((x) => x.id === scenarioId);
  if (!s) throw new Error('Unknown scenario.');
  const map = (await kvs.get(`setup:map:${config.projectKey}`)) ?? {};
  const key = map[s.reversed_request];
  if (!key) throw new Error(`${s.reversed_request} is not on ${config.projectKey}.`);
  await requireProjectPermission(config.projectKey, ['BROWSE_PROJECTS', 'TRANSITION_ISSUES', 'ADD_COMMENTS']);

  const j = jiraClient(api.asUser(), { corr: `replay:${scenarioId}` });
  const iss = await j.json(route`/rest/api/3/issue/${key}?fields=status`);
  const status = iss.fields.status.name;
  if (!config.statuses.refused.includes(status)) {
    throw new Error(`${scenarioId} has been replayed already: ${key} is ${status}. Build another sample desk to replay it again.`);
  }
  // Mark the request so the detector records the reversal as this scenario.
  await kvs.set(`replay:${key}`, { scenarioId, at: new Date().toISOString(), by: accountId });

  // 1. The approver's note, as an internal comment (what an approver would write).
  await j.json(route`/rest/servicedeskapi/request/${key}/comment`, { method: 'POST', body: { body: s.approver_note, public: false } });
  // 2. Declined -> Redress review -> Approved, finding each transition by its target.
  const move = async (to) => {
    const t = await j.json(route`/rest/api/3/issue/${key}/transitions`);
    const tr = t.transitions.find((x) => x.to?.name === to);
    if (!tr) throw new Error(`No transition to ${to} from ${key}'s status.`);
    await j.json(route`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: tr.id } } });
  };
  if (config.statuses.redress) await move(config.statuses.redress);
  await move(config.statuses.approved[0]);

  // Jira's event for these transitions is marked as caused by the app (the
  // trigger ignores the app's own changes), so record the reversal here,
  // through the same detection code the event and the sweep use.
  const appJ = jiraClient(api.asApp(), { corr: `replay:${scenarioId}` });
  const history = await readStatusHistory(appJ, key);
  const last = [...history].reverse().find((h) => config.statuses.approved.includes(h.to));
  const res = await considerChange({ issueId: String(iss.id), issueKey: key, changelogId: last.changelogId, from: last.from, to: last.to,
    at: last.at, actorId: accountId, via: 'scenario' }, config, appJ);
  log.info('replay.done', { scenario: scenarioId, key, decision: res.decision });
  return { scenarioId, key, reversalId: res.id ?? null };
}

/**
 * Per scenario: its site key and the state of its reversal, if any.
 * Home passes the seed-to-site key map and the reversal list it has loaded,
 * so one Home load reads each from KVS once.
 */
export async function scenarioStates(map, all) {
  if (!map) {
    const config = await getConfig();
    map = config?.sample?.seeded ? ((await kvs.get(`setup:map:${config.projectKey}`)) ?? {}) : {};
  }
  all = all ?? await listReversals();
  return Object.fromEntries(scenarios.map((s) => {
    const key = map[s.reversed_request];
    const r = all.find((x) => x.issueKey === key);
    return [s.id, { key: key ?? null, reversalId: r?.id ?? null, state: r?.state ?? null }];
  }));
}

// ---- a person decides -------------------------------------------------------

async function load(id) {
  const r = await getReversal(id);
  if (!r) throw new Error('This reversal was not found.');
  const config = await getConfig();
  await requireProjectPermission(config.projectKey);
  return { r, config, policy: await currentPolicy() };
}

/**
 * The manual rule editor, and the answer to a needs_input question.
 * @param input { changes: [{ rule, category?, to }], effectiveFrom? }
 * @param source 'person' (the rule editor) or 'rovo' (the propose-rule action). Either way a person confirms.
 */
export const RULE_STATES = ['needs_input', 'failed_check', 'awaiting_rule', 'proposed', 'no_rule', 'needs_note'];
export async function saveRule(id, input, accountId, { source = 'person' } = {}) {
  const { r, policy } = await load(id);
  if (!RULE_STATES.includes(r.state)) {
    throw new Error('This reversal is past the rule step.');
  }
  const changes = (input?.changes ?? []).map((c) => ({ rule: c.rule, ...(c.category ? { category: c.category } : {}), ...(c.rule === 'field_rule' ? { id: c.id } : {}), from: currentValue(policy, c), to: c.to }));
  const proposal = { decision: 'rule_change', changes, effective_from: input?.effectiveFrom || null, why: source === 'rovo' ? 'Written in Rovo chat.' : 'Written by a person.' };
  const ctx = { policy, request: r.request, reversedOn: r.reversedOn };
  const checked = checkProposal(proposal, ctx);
  await setState(r, checked.ok ? 'proposed' : 'failed_check', {
    proposal: checked.ok ? checked.proposal : proposal, proposalSource: source, problem: checked.ok ? null : checked.problem,
    checks: proposalChecks(proposal, ctx), question: r.state === 'needs_input' ? r.question : null,
  }, accountId);
  return reversalView(id);
}

/** Confirms the proposed rule: writes policy version n+1 (DESIGN.md 5.2). */
export async function confirmRule(id, accountId) {
  const { r, policy } = await load(id);
  if (r.state !== 'proposed') throw new Error('Only a proposed rule can be confirmed.');
  if (!(r.checks ?? []).every((c) => c.ok)) throw new Error('A check did not pass. Edit the rule first.');
  const next = applyChanges(policy, r.proposal.changes);
  const version = await writePolicy(next, { by: accountId, reason: r.proposal.changes.map((c) => describeChange(c, policy)).join('; '), reversalId: r.id });
  await setState(r, 'confirmed', { confirmedBy: accountId, confirmedAt: new Date().toISOString(), policyVersionAfter: version }, accountId);
  // Sort every earlier refusal under the confirmed rule (DESIGN 7.4).
  await startBatch(r);
  return reversalView(id);
}

/** "Not a rule change": closes the reversal with the person's reason. */
export async function dismiss(id, reason, accountId) {
  const { r } = await load(id);
  if (r.state === 'confirmed') throw new Error('The rule is confirmed already.');
  await setState(r, 'dismissed', { dismissedReason: String(reason ?? '').slice(0, 500) || 'Not a rule change.' }, accountId);
  return reversalView(id);
}

/** Adds the missing reversal note and asks for a proposal again. */
export async function addNote(id, note, accountId) {
  const { r } = await load(id);
  if (!String(note ?? '').trim()) throw new Error('Write one sentence about why the request was reversed.');
  r.note = String(note).slice(0, 2000);
  r.noteSource = 'person';
  await saveReversal(r);
  await setState(r, 'detected', {}, accountId);
  await proposeQueue.push({ body: { id } });
  return reversalView(id);
}

/** Asks the proposer again (for example after the daily cap resets). */
export async function retryProposal(id, accountId) {
  const { r } = await load(id);
  if (!['awaiting_rule', 'failed_check', 'no_rule'].includes(r.state)) throw new Error('This reversal does not need a new proposal.');
  await setState(r, 'detected', { aiBlocked: null }, accountId);
  await proposeQueue.push({ body: { id } });
  return reversalView(id);
}
