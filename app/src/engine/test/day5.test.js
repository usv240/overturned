// Day 5: the batch lanes the app builds on the quick sample desk (240 requests,
// the desk Setup builds) match the truth file for every scenario with a rule.
// The batch job runs the engine with the guard on and unclear sentences held
// (DESIGN 6.5 step 6, the no-AI path), which is what these tests run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redecideLanes } from '../redecide.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../../seed/${f}`, import.meta.url)));
const desk = load('quickDesk.json');
const truth = load('quickTruth.json');
const scenarios = load('scenarios.json');

const run = (s, t, extra = {}) => redecideLanes(desk.requests, desk.policy_v1,
  { changes: t.changes, effective_from: t.effective_from },
  { key: s.reversed_request, reversed_on: s.reversed_on },
  { guard: true, holdUnclear: true, ...extra });

for (const s of scenarios) {
  const t = truth[s.id];
  if (!t.changes?.length) {
    test(`${s.id}: no rule change, so no batch is built`, () => {
      assert.ok(['no_rule', 'unstructured_rule'].includes(t.kind));
    });
    continue;
  }
  test(`${s.id}: "Now a yes" equals the truth file (${t.owed.length} requests)`, () => {
    const res = run(s, t);
    const owed = res.rows.filter((r) => r.lane === 'owed').map((r) => r.key).sort();
    assert.deepEqual(owed, [...t.owed].sort());
    for (const r of res.rows) assert.ok(r.reason && r.reason.length > 10, `${r.key} has a reason`);
  });
}

test('S1: "Bar charges are outside policy." holds FIN-828 for a person in both modes', () => {
  // Until 9 Dec this sentence was held only as unclear; the word list now names
  // bar charges (evidence/spikes/GUARD-BLIND.md).
  const s = scenarios.find((x) => x.id === 'S1');
  const res = run(s, truth.S1);
  assert.equal(res.rows.find((r) => r.key === 'FIN-828').lane, 'held');
  const loose = run(s, truth.S1, { holdUnclear: false });
  assert.equal(loose.rows.find((r) => r.key === 'FIN-828').lane, 'held');
  // Holding unclear sentences only ever removes rows from "Now a yes".
  const strict = new Set(res.rows.filter((r) => r.lane === 'owed').map((r) => r.key));
  for (const k of strict) assert.equal(loose.rows.find((r) => r.key === k).lane, 'owed');
});

test('a person can release a held row and hold an owed one, recorded with a reason', () => {
  const s = scenarios.find((x) => x.id === 'S1');
  const res = run(s, truth.S1, { persons: {
    'FIN-828': { lane: 'owed', by: 'Alex', reason: 'bar charges were removed before refusal' },
    'FIN-213': { lane: 'held', by: 'Alex', reason: 'checking with the requester' },
  } });
  assert.equal(res.rows.find((r) => r.key === 'FIN-828').code, 'released_by_person');
  assert.equal(res.rows.find((r) => r.key === 'FIN-213').code, 'held_by_person');
});
