import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { scoreAnswer, scoreTotals, expectedDecision } from '../proposerScore.js';

const here = dirname(fileURLToPath(import.meta.url));
const truth = JSON.parse(readFileSync(join(here, '..', '..', 'seed', 'truth.json'), 'utf8'));
const recorded = JSON.parse(readFileSync(join(here, '..', '..', 'seed', 'recordedAnswers.json'), 'utf8'));

test('an unstructured rule expects no_rule', () => {
  assert.equal(expectedDecision('unstructured_rule'), 'no_rule');
  assert.equal(expectedDecision('needs_input'), 'needs_input');
});

test('the recorded answers score 9 of 9 decisions and 3 of 3 rules', () => {
  const rows = Object.values(recorded).map((a) => scoreAnswer(a, truth[a.scenario]));
  const t = scoreTotals(rows);
  assert.equal(t.scenarios, 9);
  assert.equal(t.decisionsCorrect, 9);
  assert.equal(t.rulesExpected, 3);
  assert.equal(t.rulesCorrect, 3);
});

test('a rule with the wrong value or date does not count', () => {
  const s1 = truth.S1;
  const base = { decision: 'rule_change', changes: s1.changes, effective_from: s1.effective_from };
  assert.equal(scoreAnswer(base, s1).ruleCorrect, true);
  assert.equal(scoreAnswer({ ...base, changes: [{ ...s1.changes[0], to: 700 }] }, s1).ruleCorrect, false);
  assert.equal(scoreAnswer({ ...base, effective_from: '2026-08-01' }, s1).ruleCorrect, false);
  assert.equal(scoreAnswer({ ...base, decision: 'no_rule' }, s1).decisionCorrect, false);
});

test('numbers given as strings still match', () => {
  const s2 = truth.S2;
  const a = { decision: 'rule_change', changes: [{ rule: 'submission_window_days', from: '60', to: '90' }], effective_from: s2.effective_from };
  assert.equal(scoreAnswer(a, s2).ruleCorrect, true);
});

// Rules a desk sets itself: the IT request desk's proposer cases (seed/itProposer.json).
const itProposer = JSON.parse(readFileSync(join(here, '..', '..', 'seed', 'itProposer.json'), 'utf8'));
const itDesk = JSON.parse(readFileSync(join(here, '..', '..', 'seed', 'itDesk.json'), 'utf8'));

test('a field rule is only exact with the same rule id', () => {
  const t = { kind: 'rule_change', changes: [{ rule: 'field_rule', id: 'device_age', from: 36, to: 30 }], effective_from: '2026-04-01' };
  const right = { decision: 'rule_change', changes: [{ rule: 'field_rule', id: 'device_age', from: 36, to: 30 }], effective_from: '2026-04-01' };
  const otherId = { ...right, changes: [{ rule: 'field_rule', id: 'security_training', from: 36, to: 30 }] };
  assert.equal(scoreAnswer(right, t).ruleCorrect, true);
  assert.equal(scoreAnswer(otherId, t).ruleCorrect, false);
});

test('the IT proposer cases point at refused requests and at rules the desk has', () => {
  const ids = new Set(itDesk.policy_v1.field_rules.map((f) => f.id));
  assert.equal(itProposer.cases.length, 4);
  for (const c of itProposer.cases) {
    const r = itDesk.requests.find((x) => x.key === c.reversed_request);
    assert.ok(r, c.reversed_request);
    assert.equal(r.status, 'Declined', c.id);
    assert.ok(c.approver_note.length > 20, c.id);
    for (const ch of c.truth.changes ?? []) assert.ok(ids.has(ch.id), `${c.id} ${ch.id}`);
  }
  // The two recorded reversals carry the same change as the desk's scenarios.
  for (const s of itDesk.scenarios) {
    const c = itProposer.cases.find((x) => x.reversed_request === s.reversed_request);
    assert.deepEqual(c.truth.changes, s.changes);
    assert.equal(c.truth.effective_from, s.effective_from);
  }
  assert.deepEqual(itProposer.cases.map((c) => expectedDecision(c.truth.kind)), ['rule_change', 'rule_change', 'no_rule', 'needs_input']);
});
