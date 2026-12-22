// Rules a desk sets itself (policy.field_rules): the engine, the proposer
// check, the Rovo/MCP input parsing, the mapping, the guard, and the figures
// published for the IT request desk (evidence/spikes/FIELD-RULES.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { failures, applyChanges, currentValue, describeChange, fieldRuleProblems, cleanFieldRules, withUnit, RULE_KEYS } from '../policy.js';
import { checkProposal, proposerSystemPrompt, PROPOSER_SYSTEM_PROMPT } from '../proposal.js';
import { parseChange, matchRule, ToolInputError } from '../tools.js';
import { toEngineRequest, fieldIds, cleanGuardTerms, fieldRuleReads } from '../mapping.js';
import { checkNote } from '../guard.js';
import { redecideLanes } from '../redecide.js';

const here = dirname(fileURLToPath(import.meta.url));
const seed = join(here, '..', '..', 'seed');
const desk = JSON.parse(readFileSync(join(seed, 'itDesk.json'), 'utf8'));
const key = JSON.parse(readFileSync(join(here, '..', '..', '..', '..', 'seed', 'it-desk', 'key.json'), 'utf8'));
const P = desk.policy_v1;

const base = { category: 'Laptop refresh', amount: 1500, expense_date: '2026-09-01', submitted: '2026-09-01', receipt: 'Yes', preapproval_ref: '' };
const AGE = P.field_rules.find((r) => r.id === 'device_age');

test('field_rule is a rule key, and the four built-in kinds are unchanged', () => {
  assert.deepEqual(RULE_KEYS, ['category_limit', 'receipt_required_over', 'submission_window_days', 'training_preapproval_over', 'field_rule']);
});

test('a number rule: at least, with its unit, only in its category', () => {
  const f = failures({ ...base, device_age_months: 31 }, P);
  assert.equal(f.length, 1);
  assert.equal(f[0].code, 'under_min');
  assert.equal(f[0].reason, 'device age is 31 months, under the minimum of 36 months');
  assert.deepEqual(failures({ ...base, device_age_months: 36 }, P), []);
  assert.deepEqual(failures({ ...base, category: 'Monitor', amount: 300, device_age_months: 2 }, P), [], 'the rule applies to Laptop refresh only');
});

test('a days rule: at most, between two date fields', () => {
  const r = { ...base, category: 'Admin access', amount: 0, security_training: '2025-08-01' };
  const f = failures(r, P);
  assert.equal(f[0].code, 'over_max');
  assert.equal(f[0].reason, 'security training age is 396 days, over the limit of 365 days');
  assert.deepEqual(failures({ ...r, security_training: '2026-01-01' }, P), []);
});

test('an empty value is a failure no change can clear', () => {
  const f = failures({ ...base, device_age_months: '' }, P);
  assert.equal(f[0].code, 'missing_field');
  const after = applyChanges(P, [{ rule: 'field_rule', id: 'device_age', from: 36, to: 0 }]);
  assert.equal(failures({ ...base, device_age_months: '' }, after)[0].code, 'missing_field');
});

test('a change reads, applies and describes like any other rule', () => {
  const c = { rule: 'field_rule', id: 'device_age', from: 36, to: 30 };
  assert.equal(currentValue(P, c), 36);
  const next = applyChanges(P, [c]);
  assert.equal(next.field_rules.find((r) => r.id === 'device_age').limit, 30);
  assert.equal(AGE.limit, 36, 'the old policy is not changed');
  assert.equal(describeChange(c, P), 'Device age (Laptop refresh), at least: 36 months to 30 months');
  assert.equal(withUnit(1, 'nights'), '1 night');
  assert.equal(withUnit(750, 'dollars'), '$750');
  assert.throws(() => applyChanges(P, [{ rule: 'field_rule', id: 'nope', to: 1 }]), /no rule of your own/i);
});

test('rule problems are written for a person', () => {
  assert.deepEqual(fieldRuleProblems(P.field_rules, ['device_age_months', 'security_training', 'submitted']), []);
  const bad = fieldRuleProblems([{ id: '1x', label: '', op: 'more', limit: '', field: '' }, { ...AGE }, { ...AGE }], ['device_age_months']);
  assert.ok(bad.some((p) => /needs a name/.test(p)));
  assert.ok(bad.some((p) => /id must start with a letter/.test(p)));
  assert.ok(bad.some((p) => /at most or at least/.test(p)));
  assert.ok(bad.some((p) => /limit needs a number/.test(p)));
  assert.ok(bad.some((p) => /share the id device_age/.test(p)));
  assert.deepEqual(fieldRuleProblems([{ ...AGE, field: 'nights' }], ['device_age_months']), ['Device age: nights is not a field on this desk.']);
});

test('saving a desk keeps valid rules as numbers and refuses bad ones with every problem', () => {
  const draft = [{ ...AGE, limit: '36', unit: ' months ' }];
  assert.deepEqual(cleanFieldRules(draft, ['Laptop refresh'], ['device_age_months']), { field_rules: [{ ...AGE }] });
  assert.deepEqual(cleanFieldRules([], ['Laptop refresh']), {});
  assert.throws(() => cleanFieldRules(draft, ['Monitor'], ['device_age_months']), /Laptop refresh has no limit in this policy/);
  assert.throws(() => cleanFieldRules(Array.from({ length: 6 }, (_, i) => ({ ...AGE, id: `r${i}` })), ['Laptop refresh']), /at most 5/);
});

test('the proposer check accepts a field rule change and turns down a wrong one', () => {
  const s = desk.scenarios.find((x) => x.id === 'C1');
  const request = desk.requests.find((r) => r.key === s.reversed_request);
  const ok = checkProposal({ decision: 'rule_change', changes: s.changes, effective_from: s.effective_from }, { policy: P, request, reversedOn: s.reversed_on });
  assert.equal(ok.ok, true, ok.problem);
  const unknown = checkProposal({ decision: 'rule_change', changes: [{ rule: 'field_rule', id: 'nights', from: 3, to: 5 }] }, { policy: P, request });
  assert.match(unknown.problem, /no rule of its own with the id "nights"/);
  const wrongFrom = checkProposal({ decision: 'rule_change', changes: [{ rule: 'field_rule', id: 'device_age', from: 24, to: 30 }] }, { policy: P, request });
  assert.match(wrongFrom.problem, /policy says 36/);
  const tooFar = checkProposal({ decision: 'rule_change', changes: [{ rule: 'field_rule', id: 'device_age', from: 36, to: request.device_age_months + 0.5 }] }, { policy: P, request });
  assert.match(tooFar.problem, /still fails/);
});

test('the proposer prompt changes only for a desk with rules of its own', () => {
  assert.equal(proposerSystemPrompt({ category_limit: {} }), PROPOSER_SYSTEM_PROMPT, 'the prompt measured on the sample desk is unchanged');
  assert.match(proposerSystemPrompt(P), /"rule": "field_rule", "id"/);
});

test('Rovo and MCP inputs name a rule of the desk own by id or plain words', () => {
  assert.deepEqual(parseChange('{"rule":"device_age","to":30,"effectiveFrom":"2026-04-01"}', P), { changes: [{ rule: 'field_rule', id: 'device_age', from: 36, to: 30 }], effective_from: '2026-04-01' });
  assert.deepEqual(parseChange({ rule: 'field_rule', id: 'security_training', to: 730 }, P).changes[0], { rule: 'field_rule', id: 'security_training', from: 365, to: 730 });
  assert.throws(() => parseChange({ rule: 'field_rule', id: 'nights', to: 5 }, P), (e) => e instanceof ToolInputError && /device_age, security_training/.test(e.message));
  assert.throws(() => parseChange({ rule: 'device_age', to: 36 }, P), /already 36/);
  assert.deepEqual(matchRule('device age minimum', '', P), { rule: 'field_rule', id: 'device_age', category: 'Laptop refresh' });
  assert.deepEqual(matchRule('security_training', '', P), { rule: 'field_rule', id: 'security_training', category: 'Admin access' });
  assert.equal(matchRule('monitor limit', '', P).rule, 'category_limit', 'built-in rules still match');
});

test('the mapping reads the extra fields a rule of the desk own needs', () => {
  const map = { category: 'cf1', amount: 'cf2', submitted: 'created', extra: ['cf9', 'cf8'] };
  const r = toEngineRequest('X-1', 'Declined', { cf1: { value: 'Laptop refresh' }, cf2: 900, created: '2026-09-01T10:00:00.000+0000', cf9: '31', cf8: '2025-01-02T00:00:00.000+0000' }, map);
  assert.equal(r.cf9, 31);
  assert.equal(r.cf8, '2025-01-02');
  assert.deepEqual(fieldIds(map), ['cf1', 'cf2', 'created', 'cf9', 'cf8']);
  assert.deepEqual(fieldRuleReads(P.field_rules), ['device_age_months', 'security_training', 'submitted']);
});

test('desk words for other reasons: cleaned, and matched at the start of a word', () => {
  assert.deepEqual(cleanGuardTerms('Contractor, lease\n contractor ,, line manager'), ['contractor', 'lease', 'line manager']);
  assert.throws(() => cleanGuardTerms('x'), /2 to 40 characters/);
  const before = [{ rule: 'field_rule', id: 'device_age', label: 'Device age', code: 'under_min' }];
  assert.equal(checkNote('Contractors are not eligible.', before, ['contractor']).hold, true);
  assert.equal(checkNote('Device age is 31 months, below the 36 month refresh point.', before).hits.length, 0, 'a sentence that names the rule explains it');
});

test('every request put in Now a yes failed only the changed rule and meets the new one', () => {
  for (const s of desk.scenarios) {
    const after = applyChanges(P, s.changes);
    const res = redecideLanes(desk.requests, P, { changes: s.changes, effective_from: s.effective_from }, { key: s.reversed_request, reversed_on: s.reversed_on }, { guard: true, holdUnclear: true });
    const byKey = new Map(desk.requests.map((r) => [r.key, r]));
    for (const row of res.rows.filter((x) => x.lane === 'owed')) {
      const r = byKey.get(row.key);
      assert.equal(r.status, 'Declined');
      assert.ok(failures(r, P).every((f) => f.rule === 'field_rule' && f.id === s.changes[0].id), `${row.key} failed another rule`);
      assert.deepEqual(failures(r, after), []);
    }
  }
});

test('the published IT desk figures (round 2 notes, as shipped) reproduce', () => {
  const truth = new Map(key.map((k) => [k.key, k]));
  const DESK_WORDS = ['leaving', 'leaves', 'last day', 'notice period', 'lease', 'contractor', 'contractors', 'manager', 'duplicate', 'already open', 'role', 'investigation', 'lost', 'security exception'];
  const score = (terms) => {
    let put = 0; let right = 0; let owed = 0;
    for (const s of desk.scenarios) {
      const res = redecideLanes(desk.requests, P, { changes: s.changes, effective_from: s.effective_from }, { key: s.reversed_request, reversed_on: s.reversed_on }, { guard: true, holdUnclear: true, guardTerms: terms });
      for (const row of res.rows) {
        const lane = truth.get(row.key)?.lanes?.[s.id];
        if (!lane) continue;
        if (lane === 'owed') owed += 1;
        if (row.lane === 'owed') { put += 1; if (lane === 'owed') right += 1; }
      }
    }
    return { owed, put, right };
  };
  assert.deepEqual(score([]), { owed: 40, put: 43, right: 36 });
  assert.deepEqual(score(DESK_WORDS), { owed: 40, put: 36, right: 36 });
});
