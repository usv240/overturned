// The Rovo actions and MCP tools (DESIGN.md 9.3). One handler per tool, run in
// three places with the same input checks and the same output:
//   - Rovo chat, through the action modules (src/rovo/actions.js)
//   - an external MCP client, through the rovo:mcp module (the five GET tools)
//   - the live call on the Developers screen (resolver "liveCall")
//
// Safety rules, enforced here:
//   - Every Jira read runs as the person who asked (api.asUser()), so Jira's own
//     permissions decide what they can see. Before any read, the person must be
//     able to browse the configured project.
//   - No tool approves a batch, reopens a request or messages a requester.
//     record-hearing-note only stores a note and suggested holds on the batch;
//     a person still holds rows and approves on the Review screen.
//     propose-rule only fills in the rule a reversal is waiting for; a person
//     confirms it on the Review screen before anything is re-decided.
//   - The account id comes from the Forge context, never from tool inputs.
import api, { route, getAppContext } from '@forge/api';
import { jiraClient, JiraError } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { touch } from '../platform/metrics.js';
import { getConfig, currentPolicy, policyVersion } from '../services/config.js';
import { listReversals, OPEN_STATES } from '../reversals/store.js';
import { readAudit, readComments } from '../reversals/jiraRead.js';
import { saveRule } from '../reversals/actions.js';
import { getBatch, saveBatch, getRows } from '../batches/store.js';
import { batchesList, latestBatch } from '../batches/actions.js';
import { canBrowseProject } from '../platform/permissions.js';
import { searchRequests, touchedCategories, batchJql } from '../batches/search.js';
import { pool } from '../batches/build.js';
import { redecideLanes, LANES } from '../engine/redecide.js';
import { failures, describeChange } from '../engine/policy.js';
import { pickDeclineNote } from '../engine/notes.js';
import { ToolInputError, parseDate, parseLimit, parseKey, parseBatchId, matchRule, parseChange, parseHearingNote, firstN } from '../engine/tools.js';

const LANE_WORDS = { owed: 'Now a yes', held: 'Needs a person', notOwed: 'Not owed', handled: 'Already handled' };
const laneCounts = (counts) => Object.fromEntries(LANES.map((l) => [LANE_WORDS[l], counts?.[l] ?? 0]));
const PREVIEW_MAX = 5000;

// ---- shared context -------------------------------------------------------

/** The configured desk, the person's access to it, and links into Jira. */
async function deskContext(accountId) {
  const config = await getConfig();
  if (!config?.projectKey) throw new ToolInputError('NOT_CONFIGURED', 'Overturned is not set up on this site yet. A Jira administrator runs Setup in the Overturned app first.');
  const j = jiraClient(api.asUser());
  if (!(await canBrowseProject(config.projectKey))) {
    throw new ToolInputError('FORBIDDEN', `You cannot browse the ${config.projectKey} project, so Overturned cannot show its requests to you.`);
  }
  const base = (await j.json(route`/rest/api/3/serverInfo`)).baseUrl;
  let appPage = null;
  try {
    const app = getAppContext();
    const ids = String(app.environmentAri).match(/[0-9a-f-]{36}/g) ?? [];
    if (ids.length >= 2) appPage = `${base}/jira/apps/${ids[0]}/${ids[1]}`;
  } catch { /* no app context outside Forge */ }
  return { config, j, accountId, links: { request: (k) => `${base}/browse/${k}`, app: appPage } };
}

const rowOut = (r, links) => ({
  key: r.key, link: links.request(r.key), summary: r.summary, requester: (r.sampleRequester ? `${r.sampleRequester} (sample)` : r.requesterName) ?? undefined,
  category: r.category, amount: r.amount, submitted: r.submitted, reason: r.reason,
});

// ---- the tools ------------------------------------------------------------

/** find-refused-on-rule: refused requests whose fields broke a rule. */
async function findRefusedOnRule(inputs, ctx) {
  const { config, j, links } = ctx;
  const baseline = (await policyVersion(1)) ?? (await currentPolicy());
  const current = await currentPolicy();
  // A rule of the desk's own may be newer than version 1: match it on the current policy.
  const own = matchRule(inputs.rule, inputs.category, current?.field_rules?.length ? current : baseline);
  const { rule, category } = own;
  const ruleId = own.id ?? null;
  // Checked against version 1 unless the rule did not exist then; then against the current version.
  const from = rule === 'field_rule' && !baseline.field_rules?.some((fr) => fr.id === ruleId) ? current : baseline;
  const since = parseDate(inputs.since, 'since');
  const limit = parseLimit(inputs.limit);
  const cats = rule === 'category_limit' || rule === 'training_preapproval_over' || rule === 'field_rule' ? (category ? [category] : null) : null;
  const all = await searchRequests(j, batchJql(config, config.statuses.refused, cats), config, { max: PREVIEW_MAX });
  const matched = [];
  for (const r of all) {
    if (since && (r.submitted ?? '') < since) continue;
    const same = (f) => f.rule === rule && (!ruleId || f.id === ruleId) && f.code !== 'missing_field';
    const hit = failures(r, from).find((f) => same(f) && (!category || r.category === category));
    if (!hit) continue;
    const stillFails = failures(r, current).some(same);
    matched.push({ ...r, requesterName: r.requesterName, reason: `${hit.reason}${stillFails ? '' : '; within the current rule'}`, meetsCurrent: !stillFails });
  }
  const { rows, more } = firstN(matched, limit);
  return {
    rule, ...(ruleId ? { id: ruleId } : {}), category, checkedAgainst: from === baseline ? `policy version ${baseline.version}, the desk's original rules` : `policy version ${from.version}, the current rules, because version ${baseline.version} did not have this rule`, currentPolicyVersion: current?.version ?? null,
    matched: matched.length, withinCurrentRule: matched.filter((m) => m.meetsCurrent).length,
    rows: rows.map((r) => ({ ...rowOut(r, links), withinCurrentRule: r.meetsCurrent })), more,
    note: 'These are requests still refused today. Within the current rule does not mean owed: the date the change applied and the decline note decide that, in a batch. Requests already reopened are no longer refused, so they are not listed; use remediation-summary or get-batch for them.',
  };
}

/** preview-redecision: what a rule change would do, without changing anything. */
async function previewRedecision(inputs, ctx) {
  const { config, j, links } = ctx;
  const policy = await currentPolicy();
  if (!policy) throw new ToolInputError('NOT_CONFIGURED', 'No policy is stored yet. Run Setup in the Overturned app.');
  const change = parseChange(inputs.change, policy);
  const asOf = parseDate(inputs.asOf, 'asOf') ?? new Date().toISOString().slice(0, 10);
  const cats = touchedCategories(change.changes, policy);
  const [refused, approved] = await Promise.all([
    searchRequests(j, batchJql(config, config.statuses.refused, cats), config, { max: PREVIEW_MAX }),
    searchRequests(j, batchJql(config, config.statuses.approved, cats), config, { max: PREVIEW_MAX }),
  ]);
  const all = [...refused, ...approved];
  const reversal = { key: null, reversed_on: asOf };
  const opts = { refused: config.statuses.refused, approved: config.statuses.approved, guardTerms: config.guard?.extraOtherReasonTerms ?? [] };
  // Same two passes as the batch build: find the owed rows, read their decline
  // notes as the person, then run again with the second-reason guard.
  const first = redecideLanes(all, policy, change, reversal, { ...opts, guard: false });
  const owedKeys = first.rows.filter((x) => x.lane === 'owed').map((x) => x.key);
  const byKey = new Map(all.map((x) => [x.key, x]));
  // Actions have about 25 seconds, so a preview reads at most 40 decline notes.
  const noteKeys = owedKeys.slice(0, 40);
  await pool(noteKeys, 4, async (key) => {
    const req = byKey.get(key);
    req.decline_note = pickDeclineNote(await readComments(j, key), req.requester, `${asOf}T23:59:59Z`) ?? '';
  });
  const res = redecideLanes(all, policy, change, reversal, { ...opts, guard: true, holdUnclear: true });
  const pick = (lane, n) => res.rows.filter((x) => x.lane === lane).slice(0, n).map((x) => rowOut({ ...byKey.get(x.key), requesterName: byKey.get(x.key).requesterName, reason: x.reason }, links));
  return {
    change: change.changes.map((c) => describeChange(c, policy)).join('; '), effectiveFrom: change.effective_from,
    counts: laneCounts(res.counts), read: { refused: refused.length, approved: approved.length, capped: refused.length >= PREVIEW_MAX },
    sample: { owed: pick('owed', 10), held: pick('held', 5) },
    note: `Preview only; nothing was changed.${owedKeys.length > noteKeys.length ? ` Decline notes were read for the first ${noteKeys.length} rows; a full build reads them all.` : ''} To change the rule, a person confirms it on a reversal in the Overturned app.`,
  };
}

async function resolveBatch(id) {
  return id === 'latest' ? latestBatch() : getBatch(id);
}

/** get-batch: one batch with its counts and rows. */
async function getBatchTool(inputs, ctx) {
  const { links } = ctx;
  const id = parseBatchId(inputs.batch);
  const b = await resolveBatch(id);
  if (!b) throw new ToolInputError('NOT_FOUND', id === 'latest' ? 'No batch has been built yet.' : `Batch ${id} was not found.`);
  const rows = ['building', 'failed'].includes(b.state) ? [] : await getRows(b);
  const lane = (l, n) => rows.filter((r) => r.lane === l).slice(0, n).map((r) => ({
    ...rowOut(r, links), ...(r.apply ? { outcome: r.apply.state } : {}), ...(r.guard ? { heldBecause: r.guard.reason ?? r.reason } : {}),
  }));
  const counts = Object.fromEntries(LANES.map((l) => [l, rows.filter((r) => r.lane === l).length]));
  return {
    id: b.id, state: b.state, change: b.change ?? null, effectiveFrom: b.effectiveFrom ?? null, reversedRequest: b.reversedKey,
    counts: laneCounts(counts), approved: Boolean(b.approvedAt), approvedAt: b.approvedAt ?? null,
    applied: b.applied ?? null, hearing: (b.hearing ?? []).slice(-6),
    rows: { owed: lane('owed', 25), held: lane('held', 25) },
    review: links.app ? `${links.app}` : null,
    note: b.state === 'ready' ? 'Only a person can approve this batch, on the Review screen in the Overturned app.' : undefined,
  };
}

/** explain-request: why a request was or was not reopened. */
async function explainRequest(inputs, ctx) {
  const { config, j, links } = ctx;
  const key = parseKey(inputs.key || inputs.issueKey || ctx.issueKey, config.projectKey);
  const iss = await j.request(route`/rest/api/3/issue/${key}?fields=summary,status`);
  if (!iss.ok) throw new ToolInputError('NOT_FOUND', `${key} was not found, or you cannot see it.`);
  const history = (await readAudit(j, key)).map((e) => ({ at: e.at, type: e.type, batch: e.batch, change: e.change, reason: e.reason }));
  // The newest batch that has a row for this request.
  let found = null;
  for (const s of (await batchesList({ includeTests: false })).slice(0, 10)) {
    const b = await getBatch(s.id);
    if (!b || ['building', 'failed'].includes(b.state)) continue;
    const row = (await getRows(b)).find((r) => r.key === key);
    if (row) { found = { b, row }; break; }
  }
  const reversal = (await listReversals()).find((r) => r.issueKey === key);
  const outcome = found?.row.apply?.state === 'done' ? 'reopened'
    : found ? (found.row.lane === 'owed' ? (found.b.approvedAt ? (found.row.apply?.state ?? 'waiting') : 'owed, waiting for approval') : LANE_WORDS[found.row.lane].toLowerCase())
      : reversal ? 'this is a reversed request' : 'not in any batch';
  return {
    key, link: links.request(key), summary: iss.body.fields.summary, status: iss.body.fields.status?.name, outcome,
    lane: found ? LANE_WORDS[found.row.lane] : null, reason: found?.row.reason ?? null, batch: found?.b.id ?? null,
    change: found?.b.change ?? null, declineNote: found?.row.declineNote ?? null,
    reversal: reversal ? { state: reversal.state, batch: reversal.batchId ?? null } : null, history,
  };
}

/** remediation-summary: reversals, rule changes, batches and outcomes since a date. */
async function remediationSummary(inputs) {
  const since = parseDate(inputs.since, 'since') ?? new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  // Waiting work is always listed, however old; the counts cover the period from `since`.
  const allReversals = await listReversals();
  const reversals = allReversals.filter((r) => (r.detectedAt ?? '') >= since);
  const policy = await currentPolicy();
  const batches = [];
  const readyBatches = [];
  for (const s of await batchesList({ includeTests: false })) {
    const b = await getBatch(s.id);
    if (!b) continue;
    if ((b.startedAt ?? b.builtAt ?? '') >= since) batches.push(b);
    if (b.state === 'ready') readyBatches.push(b);
  }
  const sum = (f) => batches.reduce((n, b) => n + (f(b) ?? 0), 0);
  return {
    since, reversals: reversals.length,
    rulesChanged: batches.map((b) => ({ batch: b.id, change: b.change ?? null, state: b.state })),
    batches: batches.length, reopened: sum((b) => b.applied?.done), held: sum((b) => b.counts?.held),
    pending: [
      ...allReversals.filter((r) => OPEN_STATES.includes(r.state) && r.state !== 'confirmed').map((r) => ({ what: 'reversal waiting for a rule decision', key: r.issueKey, state: r.state, ...(r.question ? { question: r.question } : {}), ...(r.proposal?.changes?.length ? { proposed: r.proposal.changes.map((c) => describeChange(c, policy ?? {})).join('; ') } : {}) })),
      ...readyBatches.map((b) => ({ what: 'batch waiting for approval', batch: b.id, owed: b.counts?.owed ?? 0 })),
    ],
  };
}

/** record-hearing-note: stores a note from Rovo chat on the batch. Holds stay suggestions. */
async function recordHearingNote(inputs, ctx) {
  const { config, accountId } = ctx;
  const id = parseBatchId(inputs.batch);
  const b = await resolveBatch(id);
  if (!b) throw new ToolInputError('NOT_FOUND', `Batch ${id} was not found.`);
  const note = parseHearingNote(inputs, config.projectKey);
  const owed = new Set(b.state === 'building' ? [] : (await getRows(b)).filter((r) => r.lane === 'owed').map((r) => r.key));
  const kept = note.holdKeys.filter((k) => owed.has(k));
  const entry = { at: new Date().toISOString(), source: 'rovo', by: accountId ?? null, stance: note.stance, text: note.text, suggestedHolds: kept };
  b.hearing = [...(b.hearing ?? []), entry].slice(-20);
  await saveBatch(b);
  return {
    saved: true, batch: b.id, stance: note.stance, suggestedHolds: kept,
    droppedKeys: [...note.invalidKeys, ...note.holdKeys.filter((k) => !owed.has(k))],
    note: 'Saved on the batch as a note from Rovo chat. Suggested holds are not applied; a person holds rows on the Review screen.',
  };
}

// The states in which a reversal is waiting for someone to write its rule. A model
// proposal or a "no rule" answer is never overwritten from chat.
const WAITING_FOR_RULE = ['needs_input', 'awaiting_rule', 'failed_check', 'needs_note'];

/** propose-rule: writes the rule a waiting reversal needs, from Rovo chat. A person confirms it. */
async function proposeRule(inputs, ctx) {
  const { config, links, accountId } = ctx;
  const policy = await currentPolicy();
  const waiting = (await listReversals()).filter((r) => WAITING_FOR_RULE.includes(r.state));
  const want = String(inputs.reversal ?? '').trim();
  let r;
  if (!want || want.toLowerCase() === 'latest') {
    if (!waiting.length) throw new ToolInputError('NOT_FOUND', 'No reversal is waiting for a rule. Reversals with a proposal already are confirmed on the Review screen.');
    r = waiting.sort((a, b) => String(b.reversedAt ?? '').localeCompare(String(a.reversedAt ?? '')))[0];
  } else {
    const key = parseKey(want, config.projectKey, 'reversal');
    r = waiting.find((x) => x.issueKey === key);
    if (!r) throw new ToolInputError('NOT_FOUND', `${key} has no reversal waiting for a rule. Ask remediation-summary what is waiting.`);
  }
  // Rovo chat sends the rule as four plain fields, so the person's confirm card reads
  // "Rule, Category, New value, Applies from" instead of a JSON string. A JSON change
  // (the older input) is still accepted from other callers.
  const fields = inputs.rule != null && String(inputs.rule).trim() !== '';
  const change = fields
    ? { rule: inputs.rule, category: inputs.category, to: inputs.to, effectiveFrom: inputs.effectiveFrom }
    : inputs.change;
  const parsed = parseChange(change, policy);
  const input = { changes: parsed.changes.map(({ rule, category, to }) => ({ rule, ...(category ? { category } : {}), to })), effectiveFrom: parsed.effective_from };
  const view = await saveRule(r.id, input, accountId, { source: 'rovo' });
  const v = view?.reversal ?? view ?? {};
  const checks = (v.checks ?? []).map((c) => ({ check: c.label, passed: c.ok }));
  return {
    saved: true, request: r.issueKey, link: links.request(r.issueKey), reviewLink: links.app,
    rule: parsed.changes.map((c) => describeChange(c, policy)).join('; '), effectiveFrom: parsed.effective_from,
    state: v.state === 'proposed' ? 'proposed, waiting for a person to confirm' : 'held: a code check did not pass',
    checks, problem: v.problem ?? null,
    note: 'Nothing is re-decided yet. A person confirms the rule on the Review screen, and only then are earlier refusals sorted.',
  };
}

// ---- registry and dispatcher ---------------------------------------------

export const TOOLS = {
  'find-refused-on-rule': { fn: findRefusedOnRule, verb: 'GET', title: 'Find requests refused on a rule', inputs: ['rule', 'category', 'since', 'limit'] },
  'preview-redecision': { fn: previewRedecision, verb: 'GET', title: 'Preview a re-decision', inputs: ['change', 'asOf'] },
  'get-batch': { fn: getBatchTool, verb: 'GET', title: 'Get a remediation batch', inputs: ['batch'] },
  'explain-request': { fn: explainRequest, verb: 'GET', title: 'Explain a request\'s outcome', inputs: ['key'] },
  'remediation-summary': { fn: remediationSummary, verb: 'GET', title: 'Summarise remediation', inputs: ['since'] },
  'record-hearing-note': { fn: recordHearingNote, verb: 'UPDATE', title: 'Record a hearing note', inputs: ['batch', 'stance', 'text', 'holdKeys'] },
  'propose-rule': { fn: proposeRule, verb: 'UPDATE', title: 'Propose the rule a reversal is waiting for', inputs: ['reversal', 'rule', 'category', 'to', 'effectiveFrom', 'change'] },
};

/**
 * Runs one tool as the signed-in person.
 * @returns {{ ok: true, result, ms } | { ok: false, error: { code, message }, ms }}
 */
export async function runTool(name, inputs = {}, { accountId = null, issueKey = null, via = 'rovo' } = {}) {
  const t0 = Date.now();
  const tool = TOOLS[name];
  try {
    if (!tool) throw new ToolInputError('BAD_INPUT', `Unknown tool ${name}.`);
    const clean = Object.fromEntries(tool.inputs.map((k) => [k, inputs?.[k]]));
    const ctx = await deskContext(accountId);
    const result = await tool.fn(clean, { ...ctx, issueKey });
    log.info('tool.ok', { tool: name, via, ms: Date.now() - t0 });
    // The live call is the Developers screen, not Rovo, so it does not count as Rovo use.
    const used = via === 'liveCall' ? [] : via === 'mcp' ? ['rovoMcp', 'rovoActions'] : ['rovoAgent', 'rovoActions'];
    await touch(...used, 'forgeFunctions').catch(() => {});
    return { ok: true, result, ms: Date.now() - t0 };
  } catch (e) {
    const code = e instanceof ToolInputError ? e.code : e instanceof JiraError && e.status === 404 ? 'NOT_FOUND' : 'FAILED';
    const message = e instanceof ToolInputError ? e.message : 'The tool could not finish. Try again in a minute.';
    log[code === 'FAILED' ? 'error' : 'info']('tool.error', { tool: name, via, code, error: String(e.message ?? e).slice(0, 300) });
    return { ok: false, error: { code, message }, ms: Date.now() - t0 };
  }
}
