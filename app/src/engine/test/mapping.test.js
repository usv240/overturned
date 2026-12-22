// "Use your own desk": reading requests from any desk's own fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain, isoDay, money, toEngineRequest, mappingProblems, sampleSummary, fieldIds } from '../mapping.js';
import { failures } from '../policy.js';

const MAP = { category: 'customfield_1', amount: 'customfield_2', expense_date: 'customfield_3', submitted: 'created', receipt: 'customfield_4', preapproval_ref: 'customfield_5' };

test('plain reads options, arrays, names and ADF text', () => {
  assert.equal(plain({ value: 'Client meals', id: '10' }), 'Client meals');
  assert.equal(plain([{ value: 'Yes' }]), 'Yes');
  assert.equal(plain({ name: 'Declined' }), 'Declined');
  assert.equal(plain({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'PO-77' }] }] }), 'PO-77');
  assert.equal(plain([]), null);
});

test('dates and amounts come from any common Jira shape', () => {
  assert.equal(isoDay('2026-10-24'), '2026-10-24');
  assert.equal(isoDay('2026-10-24T09:12:00.000+0000'), '2026-10-24');
  assert.equal(isoDay(''), null);
  assert.equal(money(614.83), 614.83);
  assert.equal(money('$1,204.50'), 1204.5);
  assert.equal(money('none'), null);
  assert.equal(money(null), null);
});

test('a request on a foreign desk reads into the engine shape', () => {
  const fields = {
    customfield_1: { value: 'Client meals' }, customfield_2: '614.83', customfield_3: '2026-10-16',
    created: '2026-10-24T08:00:00.000+0000', customfield_4: [{ value: 'Attached' }], customfield_5: null,
  };
  const r = toEngineRequest('EXP-9', 'Rejected', fields, MAP, { receiptYes: 'attached' });
  assert.deepEqual(r, { key: 'EXP-9', status: 'Rejected', category: 'Client meals', amount: 614.83, expense_date: '2026-10-16', submitted: '2026-10-24', receipt: 'Yes', preapproval_ref: '' });
});

test('unmapped optional fields fail safe: their rule never fires', () => {
  const r = toEngineRequest('EXP-1', 'Rejected', { customfield_1: 'Training', customfield_2: 1800, created: '2026-11-02T10:00:00Z' }, { category: 'customfield_1', amount: 'customfield_2', submitted: 'created' });
  assert.equal(r.expense_date, '2026-11-02');
  assert.equal(r.receipt, 'Yes');
  const policy = { category_limit: { Training: 2000 }, receipt_required_over: 25, submission_window_days: 60, training_preapproval_over: 1000 };
  assert.deepEqual(failures(r, policy), []);
});

test('a missing required value is a reason, not a crash', () => {
  const r = toEngineRequest('EXP-2', 'Rejected', { created: '2026-11-02T10:00:00Z' }, MAP);
  const f = failures(r, { category_limit: {}, receipt_required_over: 25, submission_window_days: 60, training_preapproval_over: 1000 });
  assert.equal(f[0].code, 'missing_field');
});

test('mapping problems name what is missing, in plain words', () => {
  assert.deepEqual(mappingProblems({}).slice(0, 2), ['Choose the service project.', 'Choose the category field.']);
  const ok = { projectKey: 'EXP', fields: { category: 'a', amount: 'b', submitted: 'created' }, statuses: { refused: ['Rejected'], approved: ['Done'], redress: 'Reopened' } };
  assert.deepEqual(mappingProblems(ok), []);
  assert.match(mappingProblems({ ...ok, statuses: { ...ok.statuses, approved: ['Rejected'] } })[0], /both refused and approved/);
});

test('the sample summary counts checkable requests and categories', () => {
  const s = sampleSummary([
    { category: 'Lodging', amount: 10, submitted: '2026-01-01' },
    { category: 'Lodging', amount: null, submitted: '2026-01-01' },
    { category: null, amount: 5, submitted: '2026-01-01' },
  ]);
  assert.equal(s.complete, 1);
  assert.deepEqual(s.categories, [{ name: 'Lodging', n: 2 }]);
  assert.deepEqual(s.empty, { category: 1, amount: 1, submitted: 0 });
  assert.deepEqual(fieldIds(MAP).length, 6);
});
