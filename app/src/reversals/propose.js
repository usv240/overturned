// The proposer job (DESIGN.md 8.2), queue "ot-propose".
//
// Gathers the reversed request, its original decline note and the approver's
// reversal note, asks the model whether the reversal reveals a rule change,
// then lets code check the answer. The model only proposes: a person confirms
// every rule before anything else happens.
//
// Without AI (turned off, or today's cap reached) a scenario replay on the
// sample desk uses the answer recorded on the measured desk, marked as such;
// any other reversal waits for a person to write the rule.
import api from '@forge/api';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { add as addMetrics } from '../platform/metrics.js';
import { getConfig, currentPolicy } from '../services/config.js';
import { budgetedChat, BudgetError } from '../ai/llm.js';
import { proposerSystemPrompt, PROPOSER_PROMPT_VERSION, proposerInput, checkProposal, proposalChecks } from '../engine/proposal.js';
import { pickApproverNote, pickDeclineNote, redact, parseModelJson } from '../engine/notes.js';
import { getReversal, setState } from './store.js';
import { readRequest, readComments } from './jiraRead.js';
import recorded from '../seed/recordedAnswers.json';

const MODEL = 'claude-sonnet-5-5';

export function deskSchema(policy) {
  return {
    category: { type: 'select', options: Object.keys(policy.category_limit ?? {}) },
    amount: { type: 'number', unit: 'USD' },
    expense_date: { type: 'date' },
    submitted: { type: 'date', note: 'date the request was raised' },
    receipt: { type: 'select', options: ['Yes', 'No'] },
    preapproval_ref: { type: 'text', note: 'training pre-approval reference, may be empty' },
    description: { type: 'text' },
    // Fields read by the desk's own rules (policy.field_rules).
    ...Object.fromEntries((policy.field_rules ?? []).flatMap((fr) => (fr.days
      ? [[fr.days.from, { type: 'date', note: `read by the rule "${fr.label}"` }], [fr.days.to, { type: 'date', note: `read by the rule "${fr.label}"` }]]
      : [[fr.field, { type: 'number', ...(fr.unit ? { unit: fr.unit } : {}), note: `read by the rule "${fr.label}"` }]]))),
  };
}

/** Turns a checked answer into the reversal's next state. */
export function stateFor(answer, checked) {
  if (!checked.ok) return { state: 'failed_check', problem: checked.problem };
  if (answer.decision === 'rule_change') return { state: 'proposed' };
  if (answer.decision === 'needs_input') return { state: 'needs_input', question: answer.question };
  return { state: 'no_rule' };
}

export async function proposeConsumer(event) {
  const r = await getReversal(event.body?.id);
  if (!r || !['detected', 'proposing', 'needs_note'].includes(r.state)) return;
  const config = await getConfig();
  const policy = await currentPolicy();
  const j = jiraClient(api.asApp(), { corr: r.id });
  await setState(r, 'proposing');

  try {
    const { request, requesterId, summary } = await readRequest(j, r.issueKey, config);
    const comments = await readComments(j, r.issueKey);
    const approverNote = r.note ?? pickApproverNote(comments, r.actorAccountId, r.reversedAt);
    const declineNote = pickDeclineNote(comments, requesterId, r.reversedAt);
    Object.assign(r, { summary, request: { ...request, status: config.statuses.refused[0] }, declineNote, policyVersionBefore: policy?.version ?? null });
    if (!approverNote) {
      await setState(r, 'needs_note');
      return;
    }
    r.note = approverNote;
    r.noteSource = r.noteSource ?? 'comment';
    const ctx = { policy, request: r.request, reversedOn: r.reversedOn };

    let answer;
    let source = 'model';
    try {
      const res = await budgetedChat({
        purpose: 'propose', model: MODEL, system: proposerSystemPrompt(policy), maxTokens: 600,
        user: proposerInput({ schema: deskSchema(policy), policy, request: r.request, declineNote: redact(declineNote ?? ''), approverNote: redact(approverNote), reversedOn: r.reversedOn }),
      });
      try {
        answer = parseModelJson(res.text);
      } catch (e) {
        // One retry with the parse error, then fail closed.
        const again = await budgetedChat({ purpose: 'propose-retry', model: MODEL, system: proposerSystemPrompt(policy), maxTokens: 600,
          user: `${proposerInput({ schema: deskSchema(policy), policy, request: r.request, declineNote: redact(declineNote ?? ''), approverNote: redact(approverNote), reversedOn: r.reversedOn })}\n\nYour last answer could not be parsed (${e.message}). Answer with the JSON object only.` });
        answer = parseModelJson(again.text);
      }
      r.ai = { model: res.model, costUsd: res.costUsd, ms: res.ms, tokens: res.usage, promptVersion: `${PROPOSER_PROMPT_VERSION}${policy?.field_rules?.length ? ' + field rules' : ''}` };
    } catch (e) {
      const rec = r.scenarioId ? Object.values(recorded).find((x) => x.scenario === r.scenarioId) : null;
      if (rec) {
        answer = rec;
        source = 'recorded';
        r.ai = { note: `${e instanceof BudgetError ? e.message : 'The AI service did not answer.'} This replay uses the answer recorded on the measured desk.`, promptVersion: `${PROPOSER_PROMPT_VERSION}${policy?.field_rules?.length ? ' + field rules' : ''}` };
      } else if (e instanceof BudgetError) {
        await setState(r, 'awaiting_rule', { aiBlocked: e.message });
        return;
      } else {
        await setState(r, 'awaiting_rule', { aiBlocked: 'The model\'s answer could not be read. Write the rule yourself.' });
        log.warn('propose.unreadable', { corr: r.id, error: String(e?.message ?? e).slice(0, 200) });
        return;
      }
    }

    const checked = checkProposal(answer, ctx);
    const next = stateFor(answer, checked);
    await setState(r, next.state, {
      proposal: checked.ok ? checked.proposal : answer,
      proposalSource: source,
      problem: next.problem ?? null,
      question: next.question ?? null,
      checks: answer.decision === 'rule_change' ? proposalChecks(answer, ctx) : null,
    });
    await addMetrics({ proposals: 1, jiraCalls: j.stats.calls });
    log.info('propose.done', { corr: r.id, state: next.state, source });
  } catch (e) {
    log.error('propose.failed', { corr: r.id, error: String(e?.message ?? e).slice(0, 300) });
    await setState(r, 'awaiting_rule', { aiBlocked: `Overturned could not read the request: ${String(e?.message ?? e).slice(0, 160)}` });
  }
}
