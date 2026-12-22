// Evidence: the rule proposer measured on Forge LLM, inside the app.
//
// The published proposer figures were first measured with a stand-in model. This job
// sends the same nine inputs (the reversed request, its decline note and the
// approver's note, from the measured desk) through the app's own Forge LLM call,
// prompt and code check, and scores each answer against the labelled truth.
//
// Since 17 Dec it also asks about the IT request desk (constructed), whose rules include
// rules of the desk's own (policy.field_rules): its two recorded reversals, a one-off
// and a note with no value or date (seed/itProposer.json). Those use the prompt with
// the field-rule addendum and are scored apart, so the nine stay comparable.
//
// Every call goes through budgetedChat, so the $1.00 daily cap holds; a run is about
// thirteen calls. It reads seed data only and changes nothing in Jira.
//
//   evidence:proposer:seq    the run counter
//   evidence:proposer:last   the last result
import { kvs } from '@forge/kvs';
import { log } from '../platform/log.js';
import { queueJob, jobRunning, beat, jobDone, jobFailed } from '../platform/jobs.js';
import { budgetedChat, BudgetError } from '../ai/llm.js';
import { PROPOSER_SYSTEM_PROMPT, PROPOSER_PROMPT_VERSION, proposerSystemPrompt, proposerInput, checkProposal } from '../engine/proposal.js';
import { parseModelJson, redact } from '../engine/notes.js';
import { scoreAnswer, scoreTotals } from '../engine/proposerScore.js';
import { deskSchema } from '../reversals/propose.js';
import desk from '../seed/sampleDesk.json';
import scenarios from '../seed/scenarios.json';
import truth from '../seed/truth.json';
import itDesk from '../seed/itDesk.json';
import itProposer from '../seed/itProposer.json';
import { SCAN_QUEUE } from './scale.js';

const MODEL = 'claude-sonnet-5-5';

export async function lastProposerRun() {
  return (await kvs.get('evidence:proposer:last')) ?? null;
}

export async function startProposerRun({ accountId }) {
  const last = await lastProposerRun();
  if (last?.state === 'running') throw new Error(`${last.id} is still running.`);
  const n = ((await kvs.get('evidence:proposer:seq')) ?? 0) + 1;
  await kvs.set('evidence:proposer:seq', n);
  const id = `P-${n}`;
  await kvs.set('evidence:proposer:last', { id, state: 'running', startedAt: new Date().toISOString(), startedBy: accountId ?? null });
  await queueJob({ kind: 'proposer', subject: id, queue: SCAN_QUEUE, body: { proposerRunId: id } });
  return id;
}

export async function proposerRunConsumer(event) {
  const id = event.body?.proposerRunId;
  const jobId = `proposer:${id}`;
  await jobRunning(jobId, { kind: 'proposer', subject: id, queue: SCAN_QUEUE, body: { proposerRunId: id } });
  const t0 = Date.now();
  const rows = [];
  const itRows = [];
  const total = scenarios.length + itProposer.cases.length;
  // Asks the proposer about one reversal and scores the answer.
  const ask = async ({ desk: d, policy, system, id: sid, requestKey, approverNote, reversedOn, label, out }) => {
    const r = d.requests.find((x) => x.key === requestKey);
    const { decline_note: declineNote, status: _s, requester: _p, ...request } = r;
    const user = proposerInput({ schema: deskSchema(policy), policy, request, declineNote: redact(declineNote ?? ''), approverNote: redact(approverNote), reversedOn });
    let answer = null;
    let call = null;
    let problem = null;
    try {
      call = await budgetedChat({ purpose: 'measure-proposer', model: MODEL, system, user, maxTokens: 600 });
      answer = parseModelJson(call.text);
    } catch (e) {
      if (e instanceof BudgetError) throw e; // stop the run; the cap is the cap
      problem = String(e?.message ?? e).slice(0, 160);
    }
    const checked = answer ? checkProposal(answer, { policy, request: { ...request, status: 'Declined' }, reversedOn }) : { ok: false, problem };
    out.push({
      id: sid, request: requestKey, ...scoreAnswer(answer, label),
      checkPassed: checked.ok, checkProblem: checked.ok ? null : checked.problem ?? null,
      changes: answer?.changes ?? [], effective_from: answer?.effective_from ?? null,
      why: String(answer?.why ?? '').slice(0, 400), question: answer?.question ?? null,
      model: call?.model ?? null, ms: call?.ms ?? null, costUsd: call?.costUsd ?? 0, tokens: call?.usage ?? null,
    });
    await beat(jobId, { progress: { done: rows.length + itRows.length, total, unit: 'reversals asked' } });
  };
  try {
    const policy = desk.policy_v1;
    for (const s of scenarios) {
      await ask({ desk, policy, system: PROPOSER_SYSTEM_PROMPT, id: s.id, requestKey: s.reversed_request, approverNote: s.approver_note, reversedOn: s.reversed_on, label: truth[s.id], out: rows });
    }
    const itPolicy = itDesk.policy_v1;
    for (const c of itProposer.cases) {
      await ask({ desk: itDesk, policy: itPolicy, system: proposerSystemPrompt(itPolicy), id: c.id, requestKey: c.reversed_request, approverNote: c.approver_note, reversedOn: c.reversed_on, label: c.truth, out: itRows });
    }
    const all = [...rows, ...itRows];
    const result = {
      id, state: 'done', startedAt: new Date(t0).toISOString(), finishedAt: new Date().toISOString(), ms: Date.now() - t0,
      model: rows.find((x) => x.model)?.model ?? MODEL, promptVersion: PROPOSER_PROMPT_VERSION,
      costUsd: all.reduce((a, x) => a + (x.costUsd ?? 0), 0), totals: scoreTotals(rows), scenarios: rows,
      it: { promptVersion: `${PROPOSER_PROMPT_VERSION} + field rules`, policy: itPolicy, totals: scoreTotals(itRows), scenarios: itRows },
    };
    await kvs.set('evidence:proposer:last', result);
    await jobDone(jobId, { progress: { done: all.length, total, unit: 'reversals asked' }, result: { ...result.totals, it: result.it.totals, costUsd: result.costUsd } });
    log.info('evidence.proposer.done', { corr: jobId, ms: result.ms, ...result.totals, itDecisions: result.it.totals.decisionsCorrect, itRules: result.it.totals.rulesCorrect, usd: Number(result.costUsd.toFixed(4)) });
  } catch (e) {
    const error = e instanceof BudgetError ? `${e.message} The run stopped after ${rows.length + itRows.length} of ${total}.` : String(e?.message ?? e).slice(0, 300);
    await kvs.set('evidence:proposer:last', { id, state: 'failed', error, ms: Date.now() - t0, scenarios: rows, it: { scenarios: itRows } });
    await jobFailed(jobId, error);
  }
}
