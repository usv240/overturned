// Engine bench (DESIGN.md 11.2, 11.3 test 1): how long the pure re-decision
// engine takes on large synthetic desks, offline, in Node.
//
//   node scripts/bench-engine.mjs            -> 100,000 and 1,000,000 rows
//   node scripts/bench-engine.mjs 250000     -> one size
//
// The rows are synthetic, built with a fixed seed: they test speed, not
// accuracy. Each run re-decides the S1 change (client meals $500 to $750 from
// 1 Sep 2026) with the second-reason guard on, as the batch build does after
// it has read the decline notes. A third of refusals carry a one-line note.
import { redecideLanes } from '../src/engine/redecide.js';

const POLICY = {
  version: 1,
  category_limit: { 'Client meals': 500, 'Home office equipment': 300, Airfare: 900, Lodging: 250, Training: 2000, Software: 400 },
  receipt_required_over: 25, submission_window_days: 60, training_preapproval_over: 1000,
};
const CHANGE = { changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }], effective_from: '2026-09-01' };
const REVERSAL = { key: 'X-0', reversed_on: '2026-12-03' };
const CATS = Object.keys(POLICY.category_limit);
const NOTES = ['Over the limit for this category.', 'Alcohol isn\'t reimbursable.', 'Receipt missing.', 'Submitted too late.', 'Bar charges are outside policy.'];

// Small fixed-seed generator (mulberry32), so every run builds the same desk.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const iso = (d) => d.toISOString().slice(0, 10);

function desk(n, seed = 20261208) {
  const r = rng(seed);
  const start = Date.parse('2026-06-01');
  const rows = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const category = CATS[Math.floor(r() * CATS.length)];
    const limit = POLICY.category_limit[category];
    const amount = Math.round(limit * (0.3 + r() * 1.4) * 100) / 100;
    const exp = new Date(start + Math.floor(r() * 170) * 86400000);
    const sub = new Date(exp.getTime() + Math.floor(r() * 80) * 86400000);
    const refused = r() < 0.4;
    rows[i] = {
      key: `X-${i + 1}`, requester: `p${Math.floor(r() * 5000)}`, status: refused ? 'Declined' : 'Approved',
      category, amount, expense_date: iso(exp), submitted: iso(sub), receipt: r() < 0.9 ? 'Yes' : 'No',
      preapproval_ref: r() < 0.5 ? 'PA-1' : '', decline_note: refused && r() < 0.33 ? NOTES[Math.floor(r() * NOTES.length)] : '',
    };
  }
  return rows;
}

function bench(n) {
  const t0 = performance.now();
  const rows = desk(n);
  const built = performance.now() - t0;
  // One warm-up on a small slice, then the timed run.
  redecideLanes(rows.slice(0, 1000), POLICY, CHANGE, REVERSAL, { guard: true, holdUnclear: true });
  const heap0 = process.memoryUsage().heapUsed;
  const t1 = performance.now();
  const res = redecideLanes(rows, POLICY, CHANGE, REVERSAL, { guard: true, holdUnclear: true });
  const ms = performance.now() - t1;
  const heapMb = (process.memoryUsage().heapUsed - heap0) / 1e6;
  return { rows: n, refused: res.rows.length, counts: res.counts, engineMs: Math.round(ms), rowsPerSecond: Math.round(n / (ms / 1000)), buildDeskMs: Math.round(built), heapDeltaMb: Math.round(heapMb) };
}

const sizes = process.argv[2] ? [Number(process.argv[2])] : [100000, 1000000];
const out = { node: process.version, platform: `${process.platform} ${process.arch}`, at: new Date().toISOString(), change: 'Client meals limit $500 to $750 from 2026-09-01, guard on', runs: [] };
for (const n of sizes) out.runs.push(bench(n));
console.log(JSON.stringify(out, null, 2));
