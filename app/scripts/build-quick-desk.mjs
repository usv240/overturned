// Builds the quick sample desk: a slice of the measured 1,034-request desk that
// loads on a judge's site in a few minutes and keeps every scenario intact.
//
// What it keeps:
//   - the 9 reversed requests (S1 to S9)
//   - every request truly owed under S1 to S4 (ground truth)
//   - every request the full desk puts in a batch or holds (so the false
//     positives and the guard's holds show up on the quick desk too)
//   - both halves of every "already paid later" pair touched above
//   - then a fixed-seed random fill of other requests up to TARGET
// Ground truth for the slice is the full truth filtered to the slice. That is
// exact for every rule here except "already paid later", which is why both
// halves of each pair are kept.
//
// Usage: node scripts/build-quick-desk.mjs  -> src/seed/quickDesk.json, src/seed/quickTruth.json
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { redecideLanes } from '../src/engine/redecide.js';

const TARGET = 240;
const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '..', '..', 'seed');
const R = (f) => JSON.parse(readFileSync(join(seedDir, f), 'utf8'));
const { policy_v1: policy, requests } = R('requests.json');
const scenarios = R('scenarios.json');
const truth = R('truth.json');
const hidden = R('hidden.json');

const keep = new Set();
for (const s of scenarios) {
  keep.add(s.reversed_request);
  const t = truth[s.id];
  for (const k of t.owed) keep.add(k);
  for (const k of t.owed_if_text_rules_counted ?? []) keep.add(k);
  if (t.changes.length) {
    const { rows } = redecideLanes(requests, policy, { changes: t.changes, effective_from: t.effective_from },
      { key: s.reversed_request, reversed_on: s.reversed_on }, { guard: true });
    for (const r of rows) if (r.lane === 'owed' || r.lane === 'held' || r.code === 'paid_later') keep.add(r.key);
  }
}
// Both halves of paid-later pairs.
for (const [k, h] of Object.entries(hidden)) {
  if (h.paid_via && (keep.has(k) || keep.has(h.paid_via))) { keep.add(k); keep.add(h.paid_via); }
}

// Fixed-seed fill.
let x = 20261210;
const rnd = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
const others = requests.filter((r) => !keep.has(r.key));
while (keep.size < TARGET && others.length) {
  const i = Math.floor(rnd() * others.length);
  keep.add(others.splice(i, 1)[0].key);
}

const slice = requests.filter((r) => keep.has(r.key));
const quickTruth = Object.fromEntries(scenarios.map((s) => {
  const t = truth[s.id];
  return [s.id, { ...t, owed: t.owed.filter((k) => keep.has(k)),
    ...(t.owed_if_text_rules_counted ? { owed_if_text_rules_counted: t.owed_if_text_rules_counted.filter((k) => keep.has(k)) } : {}) }];
}));

// Check: on the slice, the engine's lanes for the owed requests match the full desk.
for (const s of scenarios) {
  const t = quickTruth[s.id];
  if (!t.changes.length) continue;
  const full = redecideLanes(requests, policy, { changes: t.changes, effective_from: t.effective_from }, { key: s.reversed_request, reversed_on: s.reversed_on }, { guard: true });
  const part = redecideLanes(slice, policy, { changes: t.changes, effective_from: t.effective_from }, { key: s.reversed_request, reversed_on: s.reversed_on }, { guard: true });
  const laneOf = (res) => Object.fromEntries(res.rows.map((r) => [r.key, r.lane]));
  const lf = laneOf(full); const lp = laneOf(part);
  for (const k of Object.keys(lp)) {
    if (lf[k] !== lp[k]) throw new Error(`${s.id}: ${k} is ${lp[k]} on the slice but ${lf[k]} on the full desk`);
  }
}

export function fingerprint(reqs) {
  const lines = reqs.map((r) => [r.key, r.status, r.category, Number(r.amount).toFixed(2), r.expense_date, r.submitted, r.receipt, r.preapproval_ref ?? ''].join('|')).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

const out = { preset: 'expense-quick', source: 'slice of seed/requests.json (seed 20261208), fill seed 20261210', policy_v1: policy, requests: slice, fingerprint: fingerprint(slice) };
writeFileSync(join(here, '..', 'src', 'seed', 'quickDesk.json'), JSON.stringify(out));
writeFileSync(join(here, '..', 'src', 'seed', 'quickTruth.json'), JSON.stringify(quickTruth, null, 1));
const full = { fingerprint: fingerprint(requests) };
console.log(JSON.stringify({ quick: slice.length, declined: slice.filter((r) => r.status === 'Declined').length,
  owed: Object.fromEntries(Object.entries(quickTruth).map(([k, t]) => [k, t.owed.length])), quickFingerprint: out.fingerprint, fullFingerprint: full.fingerprint }, null, 1));
