// Day-1 test 5: precision of the re-decision on the labelled sample desk.
//
// For each reversal scenario:
//   1. Check the proposer's answer (seed/proposer/<id>.output.json) with the
//      same code the app uses (checkProposal).
//   2. If it is a rule change, run the re-decision engine with it.
//      If it asks a question, use the scripted human answer from truth.json
//      (the person confirms the value), then run the engine.
//   3. Compare the requests put in the batch with the ground truth.
// Also runs the engine with the true rule ("oracle") so engine errors and
// proposer errors are reported separately.
//
// Usage: node scripts/measure.mjs   (writes ../evidence/spikes/test5-results.json)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { checkProposal } from '../src/engine/proposal.js';
import { redecide, redecideLanes } from '../src/engine/redecide.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '..', '..', 'seed');
const read = (f) => JSON.parse(readFileSync(join(seedDir, f), 'utf8'));

const { policy_v1: policy, requests } = read('requests.json');
const scenarios = read('scenarios.json');
const truth = read('truth.json');
const hidden = read('hidden.json'); // used only to explain errors, never by the engine

const fieldsOnly = (r) => r; // the engine reads fields and status only

function score(batch, owed) {
  const got = new Set(batch.map((b) => b.key));
  const want = new Set(owed);
  const tp = [...got].filter((k) => want.has(k));
  const fp = [...got].filter((k) => !want.has(k));
  const fn = [...want].filter((k) => !got.has(k));
  return { batch: got.size, owed: want.size, tp: tp.length, fp, fn };
}

function explain(key) {
  const h = hidden[key];
  const r = requests.find((x) => x.key === key);
  const why = [];
  if (h.alcohol) why.push('alcohol on the bill (text only)');
  if (h.personal) why.push('personal item (text only)');
  if (h.premium_cabin) why.push('upgraded seat (text only)');
  if (h.paid_via) why.push(`already paid through ${h.paid_via}`);
  return { key, amount: r.amount, category: r.category, decline_note: r.decline_note, hidden_reason: why.join('; ') || 'none' };
}

const results = [];
for (const s of scenarios) {
  const t = truth[s.id];
  const reversed = requests.find((r) => r.key === s.reversed_request);
  const reversal = { key: s.reversed_request, reversed_on: s.reversed_on };
  const outFile = join(seedDir, 'proposer', `${s.id}.output.json`);
  const row = { id: s.id, kind: t.kind, owed: t.owed.length };

  // Proposer path
  if (!existsSync(outFile)) { row.proposer = 'missing output'; results.push(row); continue; }
  const proposal = JSON.parse(readFileSync(outFile, 'utf8'));
  const checked = checkProposal(proposal, { policy, request: reversed });
  row.proposer_decision = proposal.decision;
  row.proposer_changes = proposal.changes ?? [];
  row.proposer_effective_from = proposal.effective_from ?? null;
  row.proposer_why = proposal.why;
  row.proposer_question = proposal.question;
  row.check = checked.ok ? 'passed' : `turned down: ${checked.problem}`;

  const expected = t.kind === 'unstructured_rule' ? 'no_rule' : t.kind;
  row.decision_correct = proposal.decision === expected;

  let confirmed = null;
  if (checked.ok && proposal.decision === 'rule_change') {
    confirmed = { changes: proposal.changes, effective_from: proposal.effective_from };
    row.rule_correct = JSON.stringify(proposal.changes.map(({ rule, category, from, to }) => ({ rule, category, from, to })))
        === JSON.stringify(t.changes.map(({ rule, category, from, to }) => ({ rule, category, from, to })))
      && (proposal.effective_from ?? null) === (t.effective_from ?? null);
  } else if (checked.ok && proposal.decision === 'needs_input' && t.human_answer) {
    // The person answers the question; the confirmed rule is what they say.
    row.human_answer = t.human_answer;
    confirmed = { changes: t.changes, effective_from: t.effective_from };
  }

  if (confirmed) {
    const { included, excluded } = redecide(requests.map(fieldsOnly), policy, confirmed, reversal);
    const sc = score(included, t.owed);
    row.end_to_end = { ...sc, precision: sc.batch ? sc.tp / sc.batch : null, recall: sc.owed ? sc.tp / sc.owed : null,
      false_positives: sc.fp.map(explain), missed: sc.fn.map(explain), excluded_count: excluded.length };
    row.sample_included = included.slice(0, 3);

    // Same rule with the second-reason guard on (the build's default).
    const lanes = redecideLanes(requests, policy, confirmed, reversal, { guard: true });
    const owedLane = lanes.rows.filter((x) => x.lane === 'owed');
    const heldLane = lanes.rows.filter((x) => x.lane === 'held');
    const sg = score(owedLane, t.owed);
    const want = new Set(t.owed);
    row.with_guard = {
      ...sg, precision: sg.batch ? sg.tp / sg.batch : null, recall: sg.owed ? sg.tp / sg.owed : null,
      held: heldLane.length,
      held_truly_owed: heldLane.filter((x) => want.has(x.key)).map((x) => ({ key: x.key, reason: x.reason })),
      held_not_owed: heldLane.filter((x) => !want.has(x.key)).map((x) => ({ key: x.key, reason: x.reason, hidden: explain(x.key).hidden_reason })),
      false_positives: sg.fp.map(explain),
      counts: lanes.counts,
    };
    // AI switched off: sentences that read as a refusal but match no word list
    // are also held for a person (DESIGN.md 6.5 step 6).
    const strict = redecideLanes(requests, policy, confirmed, reversal, { guard: true, holdUnclear: true });
    const sOwed = strict.rows.filter((x) => x.lane === 'owed');
    const sHeld = strict.rows.filter((x) => x.lane === 'held');
    row.with_guard_unclear_held = {
      batch: sOwed.length, tp: sOwed.filter((x) => want.has(x.key)).length,
      held: sHeld.length, held_truly_owed: sHeld.filter((x) => want.has(x.key)).length,
      unclear_sentences: [...new Set(strict.rows.flatMap((x) => (x.guard ?? []).filter((h) => h.kind === 'unclear').map((h) => h.sentence)))],
    };
    row.sample_excluded = excluded.filter((e) => !e.reason.startsWith('submitted')).slice(0, 4);
  } else {
    row.end_to_end = { batch: 0, actions: 'none' };
  }

  // Oracle path: the engine with the true rule, for genuine rule changes.
  if (t.changes.length) {
    const { included } = redecide(requests, policy, { changes: t.changes, effective_from: t.effective_from }, reversal);
    const sc = score(included, t.owed);
    row.oracle = { ...sc, precision: sc.batch ? sc.tp / sc.batch : null, recall: sc.owed ? sc.tp / sc.owed : null,
      false_positives: sc.fp.map(explain), missed: sc.fn.map(explain) };
  }
  if (t.owed_if_text_rules_counted) row.left_out_by_safety_rule = t.owed_if_text_rules_counted.length;
  results.push(row);
}

// Totals over the scenarios that put requests in a batch.
const tot = results.filter((r) => r.end_to_end?.batch > 0)
  .reduce((a, r) => ({ batch: a.batch + r.end_to_end.batch, tp: a.tp + r.end_to_end.tp, owed: a.owed + r.end_to_end.owed }), { batch: 0, tp: 0, owed: 0 });
const genuine = results.filter((r) => ['rule_change', 'needs_input'].includes(r.kind));
const genuineOwed = genuine.reduce((a, r) => a + r.owed, 0);
const genuineTp = genuine.reduce((a, r) => a + (r.end_to_end?.tp ?? 0), 0);
const adversarial = results.filter((r) => !['rule_change', 'needs_input'].includes(r.kind));
const summary = {
  proposer_decisions_correct: `${results.filter((r) => r.decision_correct).length} of ${results.length}`,
  adversarial_scenarios_with_zero_actions: `${adversarial.filter((r) => (r.end_to_end?.batch ?? 0) === 0).length} of ${adversarial.length}`,
  precision: tot.batch ? +(tot.tp / tot.batch).toFixed(3) : null,
  recall_on_genuine_changes: genuineOwed ? +(genuineTp / genuineOwed).toFixed(3) : null,
  in_batches: tot.batch, correct_in_batches: tot.tp, owed_on_genuine_changes: genuineOwed,
};
// With the guard: "Now a yes" precision and recall, and what went to a person.
const g = results.filter((r) => r.with_guard);
const gb = g.reduce((a, r) => ({ batch: a.batch + r.with_guard.batch, tp: a.tp + r.with_guard.tp, held: a.held + r.with_guard.held,
  heldOwed: a.heldOwed + r.with_guard.held_truly_owed.length, heldNot: a.heldNot + r.with_guard.held_not_owed.length }), { batch: 0, tp: 0, held: 0, heldOwed: 0, heldNot: 0 });
summary.with_guard = {
  precision_now_a_yes: gb.batch ? +(gb.tp / gb.batch).toFixed(3) : null,
  recall_now_a_yes: genuineOwed ? +(gb.tp / genuineOwed).toFixed(3) : null,
  recall_now_a_yes_or_needs_a_person: genuineOwed ? +((gb.tp + gb.heldOwed) / genuineOwed).toFixed(3) : null,
  now_a_yes: gb.batch, correct_in_now_a_yes: gb.tp,
  needs_a_person: gb.held, needs_a_person_truly_owed: gb.heldOwed, needs_a_person_not_owed: gb.heldNot,
};
const u = g.filter((r) => r.with_guard_unclear_held).reduce((a, r) => ({ batch: a.batch + r.with_guard_unclear_held.batch, tp: a.tp + r.with_guard_unclear_held.tp,
  held: a.held + r.with_guard_unclear_held.held, heldOwed: a.heldOwed + r.with_guard_unclear_held.held_truly_owed }), { batch: 0, tp: 0, held: 0, heldOwed: 0 });
summary.with_guard_unclear_held = {
  precision_now_a_yes: u.batch ? +(u.tp / u.batch).toFixed(3) : null,
  recall_now_a_yes: genuineOwed ? +(u.tp / genuineOwed).toFixed(3) : null,
  now_a_yes: u.batch, correct_in_now_a_yes: u.tp, needs_a_person: u.held, needs_a_person_truly_owed: u.heldOwed,
};
const out = { run_at: new Date().toISOString(), summary, scenarios: results };
writeFileSync(join(here, '..', '..', 'evidence', 'spikes', 'test5-results.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(summary, null, 1));
for (const r of results) {
  const e = r.end_to_end;
  console.log(`${r.id} ${r.kind.padEnd(17)} proposer=${r.proposer_decision} correct=${r.decision_correct} check=${r.check}` +
    ` | batch=${e.batch ?? 0}${e.precision !== undefined ? ` precision=${e.precision?.toFixed(3)} recall=${e.recall?.toFixed(3)} fp=${e.fp?.length} fn=${e.fn?.length}` : ''}` +
    (r.oracle ? ` | oracle precision=${r.oracle.precision?.toFixed(3)} recall=${r.oracle.recall?.toFixed(3)}` : '') +
    (r.with_guard ? ` | guard: yes=${r.with_guard.batch} correct=${r.with_guard.tp} held=${r.with_guard.held} (owed ${r.with_guard.held_truly_owed.length})` : ''));
}
