import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkBudget, costUsd, worstCaseUsd, HARD_CAP_USD } from '../budget.js';
import { classifyChange, pickApproverNote, pickDeclineNote, redact, parseModelJson, adfText } from '../notes.js';
import { checkProposal, proposalChecks } from '../proposal.js';

const seed = (f) => JSON.parse(readFileSync(new URL(`../../../../seed/${f}`, import.meta.url), 'utf8'));
const statuses = { refused: ['Declined'], approved: ['Approved'], redress: 'Redress review' };

test('budget: Sonnet cost, worst case, cap and hard ceiling', () => {
  assert.equal(costUsd(1e6, 0, 20), 2);
  assert.equal(costUsd(0, 1e6, 20), 10);
  assert.ok(Math.abs(worstCaseUsd('x'.repeat(4000), 600, 20) - (1000 * 2 + 600 * 10) / 1e6) < 1e-12);
  assert.equal(checkBudget({ enabled: false, capUsd: 1, spentUsd: 0, nextUsd: 0 }).code, 'AI_OFF');
  assert.equal(checkBudget({ enabled: true, capUsd: 1, spentUsd: 0.99, nextUsd: 0.02 }).code, 'BUDGET_REACHED');
  assert.ok(checkBudget({ enabled: true, capUsd: 1, spentUsd: 0.5, nextUsd: 0.02 }).ok);
  // config cannot raise the approved ceiling
  assert.equal(checkBudget({ enabled: true, capUsd: 50, spentUsd: HARD_CAP_USD, nextUsd: 0.01 }).code, 'BUDGET_REACHED');
});

test('detection: only approvals from a refusal are reversals', () => {
  assert.equal(classifyChange({ from: 'Declined', to: 'Approved' }, statuses).reversal, true);
  assert.equal(classifyChange({ from: 'Redress review', to: 'Approved' }, statuses, ['Waiting for support', 'Declined', 'Redress review']).reversal, true);
  assert.equal(classifyChange({ from: 'Redress review', to: 'Approved' }, statuses, ['Waiting for support']).reversal, false);
  assert.equal(classifyChange({ from: 'Waiting for support', to: 'Approved' }, statuses).reversal, false);
  assert.equal(classifyChange({ from: 'Declined', to: 'Redress review' }, statuses).reversal, false);
});

test('notes: approver note window and decline note choice', () => {
  const at = '2026-12-08T12:00:00Z';
  const comments = [
    { authorId: 'agent', created: '2026-11-01T10:00:00Z', text: 'Over the meals limit.', public: true },
    { authorId: 'req', created: '2026-11-02T10:00:00Z', text: 'Please reconsider.', public: true },
    { authorId: 'boss', created: '2026-12-08T11:50:00Z', text: 'Limit moved to $750.', public: false },
    { authorId: 'boss', created: '2026-12-08T09:00:00Z', text: 'Old comment.', public: false },
  ];
  assert.equal(pickApproverNote(comments, 'boss', at), 'Limit moved to $750.');
  assert.equal(pickApproverNote(comments, 'nobody', at), null);
  assert.equal(pickDeclineNote(comments, 'req', at), 'Over the meals limit.');
  assert.equal(adfText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] }), 'Hi');
});

test('redact and parse', () => {
  assert.equal(redact('mail a.b@x.com or +1 (555) 123-4567 by 2026-09-01'), 'mail [email] or [number] by 2026-09-01');
  assert.equal(parseModelJson('```json\n{"decision":"no_rule"}\n```').decision, 'no_rule');
  assert.throws(() => parseModelJson('no json here'));
});

test('recorded proposer answers give the expected state for S1 to S9', () => {
  const { policy_v1: policy, requests } = seed('requests.json');
  const scenarios = seed('scenarios.json');
  const want = { S1: 'proposed', S2: 'proposed', S3: 'needs_input', S4: 'proposed', S5: 'no_rule', S6: 'no_rule', S7: 'no_rule', S8: 'no_rule', S9: 'no_rule' };
  for (const s of scenarios) {
    const request = requests.find((r) => r.key === s.reversed_request);
    const answer = seed(`proposer/${s.id}.output.json`);
    const checked = checkProposal(answer, { policy, request, reversedOn: s.reversed_on });
    const state = !checked.ok ? 'failed_check' : answer.decision === 'rule_change' ? 'proposed' : answer.decision;
    assert.equal(state, want[s.id], s.id);
    if (state === 'proposed') assert.ok(proposalChecks(checked.proposal, { policy, request, reversedOn: s.reversed_on }).every((c) => c.ok), s.id);
  }
});

test('checks name the problem when a proposal does not explain the reversal', () => {
  const { policy_v1: policy, requests } = seed('requests.json');
  const r = requests.find((x) => x.key === 'FIN-1126');
  const bad = { decision: 'rule_change', changes: [{ rule: 'category_limit', category: 'Client meals', from: 400, to: 501 }], effective_from: '2026-12-31' };
  const checks = proposalChecks(bad, { policy, request: r, reversedOn: '2026-12-02' });
  assert.equal(checks.find((c) => c.id === 'from').ok, false);
  assert.equal(checks.find((c) => c.id === 'date').ok, false);
});
