// Unit tests for the pure engine. Run: node --test src/engine/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failures, applyChanges, describeChange } from '../policy.js';
import { checkProposal, toNumber } from '../proposal.js';
import { checkNote, sentences } from '../guard.js';
import { redecideLanes } from '../redecide.js';

const policy = {
  category_limit: { 'Client meals': 500, Training: 2000, Software: 200 },
  receipt_required_over: 25,
  submission_window_days: 60,
  training_preapproval_over: 1000,
};
const req = (over = {}) => ({
  key: 'X-1', requester: 'A', category: 'Client meals', amount: 640, expense_date: '2026-10-01',
  submitted: '2026-10-10', receipt: 'Yes', preapproval_ref: '', status: 'Declined', decline_note: '', ...over,
});

test('failures: each rule gives its code and reason', () => {
  assert.deepEqual(failures(req(), policy).map((f) => f.code), ['over_limit']);
  assert.equal(failures(req(), policy)[0].reason, '$640.00 is over the $500.00 client meals limit');
  assert.deepEqual(failures(req({ amount: 40, receipt: 'No' }), policy).map((f) => f.code), ['missing_receipt']);
  assert.equal(failures(req({ amount: 40, submitted: '2026-12-14' }), policy)[0].reason,
    'submitted 74 days after the expense; the window is 60');
  assert.deepEqual(failures(req({ category: 'Training', amount: 1200 }), policy).map((f) => f.code), ['missing_reference']);
  assert.deepEqual(failures(req({ category: 'Training', amount: 1200, preapproval_ref: 'PA-1' }), policy), []);
  assert.deepEqual(failures(req({ category: 'Gifts' }), policy).map((f) => f.code), ['no_limit']);
});

test('failures: bad data is a reason, never a crash', () => {
  const f = failures(req({ amount: '', submitted: 'soon' }), policy);
  assert.deepEqual(f.map((x) => x.code), ['missing_field', 'missing_field']);
  assert.match(f[0].reason, /amount field is empty/);
});

test('applyChanges does not mutate, and describeChange reads well', () => {
  const after = applyChanges(policy, [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }]);
  assert.equal(after.category_limit['Client meals'], 750);
  assert.equal(policy.category_limit['Client meals'], 500);
  assert.equal(describeChange({ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }), 'Client meals limit: $500 to $750');
  assert.equal(describeChange({ rule: 'submission_window_days', from: 60, to: 90 }), 'Submission window: 60 to 90 days');
  assert.equal(describeChange({ rule: 'receipt_required_over', from: 25, to: 50 }), 'Receipt threshold: $25 to $50');
  assert.equal(describeChange({ rule: 'training_preapproval_over', from: 1000, to: 1500 }), 'Training pre-approval threshold: $1,000 to $1,500');
  assert.equal(describeChange({ rule: 'training_preapproval_over', from: 1000, to: 1500 }, { preapproval_category: 'Conference', labels: { reference: 'purchase order' } }), 'Conference purchase order threshold: $1,000 to $1,500');
});

test('checkProposal: accepts a sound change and normalises numbers', () => {
  const r = checkProposal({ decision: 'rule_change', changes: [{ rule: 'category_limit', category: 'Client meals', from: '$500', to: '750.00' }], effective_from: '2026-09-01' },
    { policy, request: req(), reversedOn: '2026-12-02' });
  assert.equal(r.ok, true);
  assert.equal(r.proposal.changes[0].to, 750);
});

test('checkProposal: every problem is caught with a plain message', () => {
  const ctx = { policy, request: req(), reversedOn: '2026-12-02' };
  const base = { decision: 'rule_change', effective_from: '2026-09-01' };
  const cases = [
    [{ decision: 'maybe' }, /expected shape/],
    [{ decision: 'needs_input' }, /no question/],
    [{ ...base, changes: [] }, /no changes/],
    [{ ...base, changes: [{ rule: 'alcohol', to: 1 }] }, /Unknown rule/],
    [{ ...base, changes: [{ rule: 'category_limit', category: 'Client meals', from: 400, to: 750 }] }, /old value was 400/],
    [{ ...base, changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 'lots' }] }, /not a valid number/],
    [{ ...base, changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 500 }] }, /same as the old/],
    [{ ...base, changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 600 }] }, /still fails/],
    [{ ...base, effective_from: '2027-01-01', changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }] }, /after the reversal/],
    [{ ...base, effective_from: '1 Sep', changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }] }, /YYYY-MM-DD/],
    [{ ...base, changes: [
      { rule: 'category_limit', category: 'Client meals', from: 500, to: 750 },
      { rule: 'category_limit', category: 'Client meals', from: 500, to: 800 }] }, /changed twice/],
  ];
  for (const [p, re] of cases) {
    const r = checkProposal(p, ctx);
    assert.equal(r.ok, false, JSON.stringify(p));
    assert.match(r.problem, re);
  }
  const met = checkProposal({ ...base, changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }] },
    { ...ctx, request: req({ amount: 300 }) });
  assert.match(met.problem, /already met the current policy/);
});

test('toNumber reads common money forms', () => {
  assert.equal(toNumber('$1,500'), 1500);
  assert.equal(toNumber(' 750.00 '), 750);
  assert.ok(Number.isNaN(toNumber('seven')));
});

test('guard: holds a second reason, ignores the field reason and courtesy', () => {
  const before = [{ code: 'over_limit' }];
  assert.equal(checkNote('Declined: $640.00 is above the $500 cap for client meals.', before).hold, false);
  assert.equal(checkNote('Over client meals limit $500. Alcohol isn\'t reimbursable.', before).hold, true);
  assert.equal(checkNote('Please attach receipt and resubmit.', [{ code: 'missing_receipt' }]).hits.length, 0);
  const unclear = checkNote('Exceeds policy maximum. Some items are outside policy.', before);
  assert.equal(unclear.hold, false);
  assert.deepEqual(unclear.hits.map((h) => h.kind), ['unclear']);
  assert.equal(checkNote('Over limit. Includes a gym bag.', before, ['gym']).hold, true);
  assert.equal(checkNote('Over the limit and includes wine.', before).hold, true);
  assert.equal(checkNote('Over the limit. Already on the corp card.', before).hold, true);
  assert.equal(checkNote('Client picked up this bill.', before).hold, true);
  // A sentence that only refuses gives no other reason; one that names one is held.
  assert.equal(checkNote("Over the $500 cap. Can't approve as is, sorry.", before).hits.length, 0);
  assert.equal(checkNote("Can't approve the wine.", before).hold, true);
});

test('guard: sentence split keeps amounts whole', () => {
  assert.deepEqual(sentences('Declined: $640.00 is above the cap. Alcohol isn\'t reimbursable.'),
    ['Declined: $640.00 is above the cap.', 'Alcohol isn\'t reimbursable.']);
});

test('lanes: each lane and its reason', () => {
  const all = [
    req({ key: 'OWED' }),
    req({ key: 'HELD', decline_note: 'Over limit. Wine is not covered.' }),
    req({ key: 'STILL', amount: 900 }),
    req({ key: 'EARLY', submitted: '2026-08-20', expense_date: '2026-08-10' }),
    req({ key: 'TEXT', amount: 100, decline_note: 'Personal item.' }),
    req({ key: 'PAID' }), req({ key: 'PAID2', status: 'Approved', submitted: '2026-10-20' }),
    req({ key: 'DONE', handled: { batch: 'B-1' } }),
    req({ key: 'APPROVED', status: 'Approved', amount: 10 }),
    req({ key: 'LATER', submitted: '2026-12-05', expense_date: '2026-12-01' }),
    req({ key: 'REV' }),
  ];
  // PAID and PAID2 share requester, category, amount and date; make OWED/HELD distinct.
  all[0].amount = 641; all[1].amount = 642;
  const { rows, counts } = redecideLanes(all, policy,
    { changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }], effective_from: '2026-09-01' },
    { key: 'REV', reversed_on: '2026-12-02' });
  const lane = Object.fromEntries(rows.map((r) => [r.key, r.lane]));
  assert.deepEqual(lane, { OWED: 'owed', HELD: 'held', STILL: 'notOwed', EARLY: 'notOwed', TEXT: 'notOwed', PAID: 'handled', DONE: 'handled' });
  assert.deepEqual(counts, { owed: 1, held: 1, notOwed: 3, handled: 2 });
  assert.match(rows.find((r) => r.key === 'HELD').reason, /also says "Wine is not covered."/);
  assert.match(rows.find((r) => r.key === 'PAID').reason, /already paid through PAID2/);
});

test('lanes: a person can hold and release, with a record', () => {
  const all = [req({ key: 'A1', amount: 600 }), req({ key: 'A2', amount: 610, decline_note: 'Over. Alcohol.' })];
  const change = { changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }], effective_from: null };
  const { rows } = redecideLanes(all, policy, change, { key: 'R', reversed_on: '2026-12-02' }, {
    persons: { A1: { lane: 'held', by: 'Sam', reason: 'check the invoice' }, A2: { lane: 'owed', by: 'Sam', reason: 'alcohol was refunded' } },
  });
  assert.equal(rows.find((r) => r.key === 'A1').lane, 'held');
  assert.equal(rows.find((r) => r.key === 'A2').lane, 'owed');
  assert.match(rows.find((r) => r.key === 'A2').reason, /released by Sam/);
});
