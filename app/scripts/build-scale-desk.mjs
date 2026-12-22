// Builds the apply-test desk (DESIGN.md 11.3 test 3): a separate sample desk
// whose one rule change makes 200 earlier refusals owed, so the apply job can
// be timed on 200 rows without touching the demo desk.
//
// Contents (fixed seed, so every run writes the same file):
//   - SC-1, the reversed request: client meals $640, approved
//   - 200 client meals refusals between $500.01 and $749.99, submitted after
//     1 Sep 2026, each with a decline note naming only the limit (owed under $750)
//   - 15 client meals refusals over $750 (still refused after the change)
//   - 10 small approved client meals, 5 lodging refusals over the lodging limit
//
// The engine sorts the file before it is written; the script stops unless
// exactly 200 rows land in "Now a yes" with the guard on.
//
// Usage: node scripts/build-scale-desk.mjs  -> src/seed/scaleDesk.json
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { redecideLanes } from '../src/engine/redecide.js';

const here = dirname(fileURLToPath(import.meta.url));
const quick = JSON.parse(readFileSync(join(here, '..', 'src', 'seed', 'quickDesk.json'), 'utf8'));

let x = 20261208;
const rnd = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const day = (from, span) => new Date(Date.parse(`${from}T00:00:00Z`) + Math.floor(rnd() * span) * 86400000).toISOString().slice(0, 10);
const plus = (iso, d) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
const cents = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100) / 100;

const PEOPLE = ['Avery Brooks', 'Casey Nguyen', 'Devon Reyes', 'Emerson Park', 'Harper Quinn', 'Jordan Ellis', 'Morgan Lee', 'Riley Shah', 'Sasha Novak', 'Taylor Kim', 'Rowan Diaz', 'Quinn Patel'];
const CLIENTS = ['Contoso', 'Fabrikam', 'Litware', 'Northwind', 'Tailspin', 'Adatum', 'Woodgrove', 'Proseware'];
const NOTES = [
  'Declined: above the $500 limit for client meals.',
  'Over the client meals limit of $500.',
  'Exceeds the $500 cap for client meals.',
];

const requests = [];
let n = 0;
const add = (r) => { n += 1; requests.push({ key: `SC-${n}`, receipt: 'Yes', preapproval_ref: '', ...r }); };

add({ requester: 'Morgan Lee', category: 'Client meals', amount: 640, expense_date: '2026-11-18', submitted: '2026-11-20',
  description: 'Client dinner with Contoso, reversed on appeal under the $750 limit', status: 'Approved', decline_note: '' });
for (let i = 0; i < 200; i += 1) {
  const submitted = day('2026-09-02', 85);
  add({ requester: pick(PEOPLE), category: 'Client meals', amount: cents(500.01, 749.99), expense_date: plus(submitted, -Math.floor(rnd() * 20) - 1), submitted,
    description: `Client dinner, ${pick(CLIENTS)} account`, status: 'Declined', decline_note: pick(NOTES) });
}
for (let i = 0; i < 15; i += 1) {
  const submitted = day('2026-09-02', 85);
  add({ requester: pick(PEOPLE), category: 'Client meals', amount: cents(780, 1400), expense_date: plus(submitted, -5), submitted,
    description: `Client dinner, ${pick(CLIENTS)} offsite`, status: 'Declined', decline_note: 'Above the client meals limit.' });
}
for (let i = 0; i < 10; i += 1) {
  const submitted = day('2026-09-02', 85);
  add({ requester: pick(PEOPLE), category: 'Client meals', amount: cents(40, 300), expense_date: plus(submitted, -3), submitted,
    description: `Team lunch with ${pick(CLIENTS)}`, status: 'Approved', decline_note: '' });
}
for (let i = 0; i < 5; i += 1) {
  const submitted = day('2026-09-02', 85);
  add({ requester: pick(PEOPLE), category: 'Lodging', amount: cents(1300, 1900), expense_date: plus(submitted, -4), submitted,
    description: `Hotel, ${pick(CLIENTS)} site visit`, status: 'Declined', decline_note: 'Above the lodging limit.' });
}

const change = { changes: [{ rule: 'category_limit', category: 'Client meals', from: 500, to: 750 }], effective_from: '2026-09-01' };
const res = redecideLanes(requests, quick.policy_v1, change, { key: 'SC-1', reversed_on: '2026-12-08' }, { guard: true, holdUnclear: true });
if (res.counts.owed !== 200 || res.counts.held !== 0) {
  console.error('Unexpected lanes', res.counts, res.rows.filter((r) => r.lane === 'held').slice(0, 3));
  process.exit(1);
}

const fingerprint = createHash('sha256').update(JSON.stringify(requests)).digest('hex');
const out = {
  preset: 'apply-test', source: 'scripts/build-scale-desk.mjs, seed 20261208',
  change, reversed: { key: 'SC-1', reversed_on: '2026-12-08' }, expected: res.counts,
  policy_v1: quick.policy_v1, fingerprint, requests,
};
writeFileSync(join(here, '..', 'src', 'seed', 'scaleDesk.json'), `${JSON.stringify(out)}\n`);
console.log(`scaleDesk.json: ${requests.length} requests, lanes ${JSON.stringify(res.counts)}`);
