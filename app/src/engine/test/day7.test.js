// Day 7: input checks shared by the Rovo actions, the MCP tools and the live
// call, and where an apply run ends (cancel and resume).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchRule, parseChange, parseKey, parseBatchId, parseLimit, parseDate, parseHearingNote, ToolInputError } from '../tools.js';
import { applyOutcome } from '../applyState.js';

const policy = {
  category_limit: { 'Client meals': 500, 'Home office equipment': 300, Airfare: 900, Training: 2000 },
  receipt_required_over: 25, submission_window_days: 60, training_preapproval_over: 1000,
};

const code = (fn) => { try { fn(); return null; } catch (e) { assert.ok(e instanceof ToolInputError); return e.code; } };

test('plain words find the rule and the category', () => {
  assert.deepEqual(matchRule('client meals limit', '', policy), { rule: 'category_limit', category: 'Client meals' });
  assert.deepEqual(matchRule('old meals cap', '', policy), { rule: 'category_limit', category: 'Client meals' });
  assert.deepEqual(matchRule('category_limit', 'home office equipment', policy), { rule: 'category_limit', category: 'Home office equipment' });
  assert.equal(matchRule('late submissions', '', policy).rule, 'submission_window_days');
  assert.equal(matchRule('receipt rule', '', policy).rule, 'receipt_required_over');
  assert.deepEqual(matchRule('training pre-approval', '', policy), { rule: 'training_preapproval_over', category: 'Training' });
  assert.equal(code(() => matchRule('', '', policy)), 'BAD_INPUT');
  assert.equal(code(() => matchRule('limit', 'Yachts', policy)), 'BAD_INPUT');
});

test('a rule change is read from JSON and checked against the policy', () => {
  const c = parseChange('{"rule":"category_limit","category":"client meals","to":750,"effectiveFrom":"2026-09-01"}', policy);
  assert.deepEqual(c, { changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }], effective_from: '2026-09-01' });
  assert.equal(parseChange({ rule: 'submission_window_days', to: 90 }, policy).changes[0].from, 60);
  assert.equal(code(() => parseChange('not json', policy)), 'BAD_INPUT');
  assert.equal(code(() => parseChange('{"rule":"approve_everything","to":1}', policy)), 'BAD_INPUT');
  assert.equal(code(() => parseChange('{"rule":"category_limit","category":"Yachts","to":1}', policy)), 'BAD_INPUT');
  assert.equal(code(() => parseChange('{"rule":"category_limit","category":"Client meals","to":500}', policy)), 'BAD_INPUT');
  assert.equal(code(() => parseChange('{"rule":"submission_window_days","to":90,"effectiveFrom":"1 Sep"}', policy)), 'BAD_INPUT');
});

test('propose-rule from Rovo chat reads four plain fields, as the confirm card shows them', () => {
  // Rovo sends inputs as strings or numbers; the tool assembles them into one change.
  const fields = { rule: 'category_limit', category: 'client meals', to: '750', effectiveFrom: '2026-09-01' };
  const c = parseChange(fields, policy);
  assert.deepEqual(c, { changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }], effective_from: '2026-09-01' });
  assert.equal(code(() => parseChange({ ...fields, to: 'seven fifty' }, policy)), 'BAD_INPUT');
  assert.equal(code(() => parseChange({ ...fields, effectiveFrom: 'September' }, policy)), 'BAD_INPUT');
});

test('keys and batch ids are checked against the desk', () => {
  assert.equal(parseKey(' ovt-27 ', 'OVT'), 'OVT-27');
  assert.equal(code(() => parseKey('EBOOK-12', 'OVT')), 'NOT_FOUND');
  assert.equal(code(() => parseKey('OVT 27', 'OVT')), 'BAD_INPUT');
  assert.equal(parseBatchId('b-2'), 'B-2');
  assert.equal(parseBatchId(''), 'latest');
  assert.equal(code(() => parseBatchId('batch two')), 'BAD_INPUT');
  assert.equal(parseLimit(''), 25);
  assert.equal(parseLimit('80'), 50);
  assert.equal(code(() => parseLimit('0')), 'BAD_INPUT');
  assert.equal(parseDate('', 'since'), null);
  assert.equal(code(() => parseDate('2026-13-40', 'since')), 'BAD_INPUT');
});

test('a hearing note keeps only desk keys and caps the text', () => {
  const n = parseHearingNote({ stance: 'Conclusion', text: 'Approve after holding OVT-169.', holdKeys: 'ovt-169, OVT-169 EBOOK-3' }, 'OVT');
  assert.deepEqual(n, { stance: 'conclusion', text: 'Approve after holding OVT-169.', holdKeys: ['OVT-169'], invalidKeys: ['EBOOK-3'] });
  assert.equal(code(() => parseHearingNote({ stance: 'approve', text: 'x' }, 'OVT')), 'BAD_INPUT');
  assert.equal(code(() => parseHearingNote({ stance: 'for', text: 'x'.repeat(1201) }, 'OVT')), 'BAD_INPUT');
});

const rows = (states) => states.map((s, i) => ({ key: `OVT-${i + 1}`, lane: 'owed', apply: { state: s } }))
  .concat([{ key: 'OVT-99', lane: 'held' }]);

test('cancel stops the batch where it is; rows already done stay done', () => {
  const out = applyOutcome(rows(['done', 'done', 'done', 'queued', 'queued']), { cancelRequested: { by: 'x', at: 'now' } });
  assert.equal(out.state, 'cancelled');
  assert.deepEqual(out.applied, { done: 3, skipped: 0, failed: 0, total: 5 });
  assert.equal(out.cancelNote, 'cancelled after 3 of 5');
});

test('a run that hits its time budget, or leaves rows queued, continues', () => {
  assert.equal(applyOutcome(rows(['done', 'queued'])).state, 'continue');
  assert.equal(applyOutcome(rows(['done', 'done']), { stopped: true }).state, 'continue');
});

test('a run with nothing left is applied, counting skipped and failed rows', () => {
  const out = applyOutcome(rows(['done', 'skipped', 'failed', 'done']));
  assert.equal(out.state, 'applied');
  assert.deepEqual(out.applied, { done: 2, skipped: 1, failed: 1, total: 4 });
});
