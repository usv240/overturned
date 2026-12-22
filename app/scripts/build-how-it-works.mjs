// Writes ui/src/copy/howItWorks.json: scenario S1 on the quick sample desk, run
// through the real engine, so the Home "How it works" crops show true figures.
// Like the live batch build, it reads only the categories the change touches,
// so the counts match what Review shows.
// Run: node scripts/build-how-it-works.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { redecideLanes } from '../src/engine/redecide.js';
import { describeChange } from '../src/engine/policy.js';
import { commentText } from '../src/engine/comment.js';
import { touchedCategories } from '../src/engine/policy.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const desk = read('../src/seed/quickDesk.json');
const truth = read('../src/seed/quickTruth.json').S1;
const s1 = read('../src/seed/scenarios.json').find((s) => s.id === 'S1');

const cats = touchedCategories(truth.changes, desk.policy_v1);
const inScope = cats ? desk.requests.filter((r) => cats.includes(r.category)) : desk.requests;
const res = redecideLanes(inScope, desk.policy_v1, { changes: truth.changes, effective_from: truth.effective_from },
  { key: truth.reversed_request, reversed_on: s1.reversed_on }, { guard: true, holdUnclear: true });
const counts = { owed: 0, held: 0, notOwed: 0, handled: 0 };
for (const r of res.rows) counts[r.lane] = (counts[r.lane] ?? 0) + 1;
const byKey = new Map(desk.requests.map((r) => [r.key, r]));
const owed = res.rows.filter((r) => r.lane === 'owed').slice(0, 3).map((r) => {
  const q = byKey.get(r.key);
  return { key: r.key, summary: q.description, amount: q.amount, reason: r.reason };
});
const change = truth.changes.map((c) => describeChange(c, desk.policy_v1)).join('; ');
const reversed = byKey.get(truth.reversed_request);
const out = {
  scenario: 'S1',
  reversed: { key: truth.reversed_request, summary: reversed?.description ?? '', amount: reversed?.amount ?? null, on: s1.reversed_on, note: s1.approver_note },
  changes: truth.changes, effectiveFrom: truth.effective_from, change, counts, owed,
  comment: commentText(null, { key: owed[0].key, change, effectiveFrom: truth.effective_from }),
  matchesLabels: counts.owed === truth.owed.length,
};
writeFileSync(new URL('../ui/src/copy/howItWorks.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out, null, 2));
