// Safety invariants of the re-decision, checked on the labelled sample desk
// and on 300 random desks. These are the rules the product promises:
//   - only refused requests are ever owed or held
//   - an owed row failed the old policy and meets the new one
//   - the guard only removes rows from "Now a yes"; it never adds one
//   - free text never puts a row into "Now a yes"
//   - the same input always gives the same output
//   - raising a limit further never takes a row out of "Now a yes or Needs a person"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { redecideLanes } from '../redecide.js';
import { failures, applyChanges } from '../policy.js';

const here = dirname(fileURLToPath(import.meta.url));
const seed = JSON.parse(readFileSync(join(here, '..', '..', 'seed', 'sampleDesk.json'), 'utf8'));
const scenarios = JSON.parse(readFileSync(join(here, '..', '..', '..', '..', 'seed', 'scenarios.json'), 'utf8'));
const truth = JSON.parse(readFileSync(join(here, '..', '..', '..', '..', 'seed', 'truth.json'), 'utf8'));

// Small deterministic random generator, so failures can be reproduced.
function rng(seedNum) {
  let s = seedNum >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const CATS = ['Client meals', 'Lodging', 'Airfare', 'Software', 'Training'];
const NOTES = ['', 'Over the limit.', 'Alcohol isn\'t reimbursable.', 'Personal purchase.', 'Please resubmit.', 'Outside policy.', 'No receipt.'];
const iso = (d) => new Date(Date.UTC(2026, 0, 1) + d * 86400000).toISOString().slice(0, 10);

function randomDesk(r, n) {
  const policy = {
    category_limit: Object.fromEntries(CATS.map((c) => [c, 100 + Math.round(r() * 20) * 50])),
    receipt_required_over: 25, submission_window_days: 30 + Math.round(r() * 60), training_preapproval_over: 1000,
  };
  const reqs = [];
  for (let i = 0; i < n; i += 1) {
    const exp = Math.floor(r() * 300);
    reqs.push({
      key: `R-${i}`, requester: `P${Math.floor(r() * 12)}`, category: CATS[Math.floor(r() * CATS.length)],
      amount: Math.round(r() * 2000 * 100) / 100, expense_date: iso(exp), submitted: iso(exp + Math.floor(r() * 120)),
      receipt: r() < 0.85 ? 'Yes' : 'No', preapproval_ref: r() < 0.5 ? 'PA-1' : '',
      status: r() < 0.45 ? 'Declined' : (r() < 0.9 ? 'Approved' : 'Waiting'),
      decline_note: NOTES[Math.floor(r() * NOTES.length)] + (r() < 0.3 ? ` ${NOTES[Math.floor(r() * NOTES.length)]}` : ''),
      handled: r() < 0.03 ? { batch: 'B-1' } : null,
    });
  }
  const cat = CATS[Math.floor(r() * CATS.length)];
  const from = policy.category_limit[cat];
  return { policy, reqs, change: { changes: [{ rule: 'category_limit', category: cat, from, to: from + 50 + Math.round(r() * 10) * 50 }], effective_from: iso(Math.floor(r() * 200)) },
    reversal: { key: 'none', reversed_on: iso(330) } };
}

function checkInvariants({ policy, reqs, change, reversal }, label) {
  const on = redecideLanes(reqs, policy, change, reversal, { guard: true, holdUnclear: true });
  const off = redecideLanes(reqs, policy, change, reversal, { guard: false });
  const byKey = new Map(reqs.map((x) => [x.key, x]));
  const after = applyChanges(policy, change.changes);

  for (const row of on.rows) {
    const r = byKey.get(row.key);
    assert.equal(r.status, 'Declined', `${label}: ${row.key} is not refused`);
    if (row.lane === 'owed') {
      assert.ok(failures(r, policy).length > 0, `${label}: owed row ${row.key} met the old policy`);
      assert.equal(failures(r, after).length, 0, `${label}: owed row ${row.key} fails the new policy`);
    }
  }
  const owedOn = new Set(on.rows.filter((x) => x.lane === 'owed').map((x) => x.key));
  const owedOff = new Set(off.rows.filter((x) => x.lane === 'owed').map((x) => x.key));
  for (const k of owedOn) assert.ok(owedOff.has(k), `${label}: guard added ${k}`);

  // Free text never adds: blanking every note can only grow "Now a yes".
  const blank = redecideLanes(reqs.map((x) => ({ ...x, decline_note: '' })), policy, change, reversal, { guard: true, holdUnclear: true });
  const owedBlank = new Set(blank.rows.filter((x) => x.lane === 'owed').map((x) => x.key));
  for (const k of owedOn) assert.ok(owedBlank.has(k), `${label}: a note put ${k} into the batch`);

  // Determinism.
  assert.equal(JSON.stringify(redecideLanes(reqs, policy, change, reversal, { guard: true })),
    JSON.stringify(redecideLanes(reqs, policy, change, reversal, { guard: true })), `${label}: not deterministic`);

  // Monotonic for limits.
  const c = change.changes[0];
  if (c.rule === 'category_limit') {
    const more = { ...change, changes: [{ ...c, to: c.to + 250 }] };
    const wider = redecideLanes(reqs, policy, more, reversal, { guard: true });
    const keep = new Set(wider.rows.filter((x) => x.lane === 'owed' || x.lane === 'held').map((x) => x.key));
    for (const row of on.rows.filter((x) => x.lane === 'owed' || x.lane === 'held')) {
      assert.ok(keep.has(row.key), `${label}: raising the limit dropped ${row.key}`);
    }
  }
}

test('invariants hold on the labelled sample desk for every genuine scenario', () => {
  for (const s of scenarios) {
    const t = truth[s.id];
    if (!t.changes.length) continue;
    checkInvariants({ policy: seed.policy_v1, reqs: seed.requests, change: { changes: t.changes, effective_from: t.effective_from },
      reversal: { key: s.reversed_request, reversed_on: s.reversed_on } }, s.id);
  }
});

test('invariants hold on 300 random desks', () => {
  const r = rng(20261209);
  for (let i = 0; i < 300; i += 1) checkInvariants(randomDesk(r, 150), `desk ${i}`);
});
