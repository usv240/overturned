// Rebuilds the CFPB figure quoted in DEVPOST.md from the public complaint database.
// Question: in 2025, how many checking and savings complaints were closed without
// money in the same company, issue, sub-issue and month in which another complaint got money back?
// Result on 17 Dec 2026: 84,195 complaints; 2,365 groups; 8,269 paid beside 43,372 closed with
// explanation, the figure in DEVPOST.md.
// Usage: node evidence/cfpb/inconsistency.mjs [out.json]
// Source: https://www.consumerfinance.gov/data-research/consumer-complaints/ (public API, no key).
// The database is updated daily, so counts drift a little over time.
import { writeFileSync } from 'node:fs';
const BASE = 'https://www.consumerfinance.gov/data-research/consumer-complaints/search/api/v1/';
// The search API returns at most 10,000 hits a call, so split a date range in
// half until each piece fits. Both dates are inclusive in this API.
const day = (d) => d.toISOString().slice(0, 10);
async function read(min, max) {
  const q = new URLSearchParams({ product: 'Checking or savings account', date_received_min: day(min), date_received_max: day(max), no_aggs: 'true', size: '10000' });
  const res = await fetch(`${BASE}?${q}`, { headers: { 'User-Agent': 'complaint-figure-check' } });
  if (!res.ok) throw new Error(`CFPB API ${res.status} for ${day(min)}`);
  const body = await res.json();
  if (body.hits.total.value <= 10000) return body.hits.hits.map((h) => h._source);
  const mid = new Date(Math.floor((min.getTime() + max.getTime()) / 2 / 86400000) * 86400000);
  if (mid <= min) throw new Error(`${day(min)}: more than 10,000 complaints on one day`);
  return [...(await read(min, new Date(mid.getTime() - 86400000))), ...(await read(mid, max))];
}
const rows = (await read(new Date('2025-01-01T00:00:00Z'), new Date('2025-12-31T00:00:00Z')))
  .filter((r) => String(r.date_received).startsWith('2025'));
const ids = new Set(rows.map((r) => r.complaint_id));
if (ids.size !== rows.length) throw new Error('duplicate complaints across ranges');
const PAID = 'Closed with monetary relief';
const groups = new Map();
for (const r of rows) {
  const k = `${r.company}|${r.issue}|${r.sub_issue}|${String(r.date_received).slice(0, 7)}`;
  const g = groups.get(k) ?? { paid: 0, explanation: 0, nonMonetary: 0, other: 0 };
  if (r.company_response === PAID) g.paid++;
  else if (r.company_response === 'Closed with explanation') g.explanation++;
  else if (r.company_response === 'Closed with non-monetary relief') g.nonMonetary++;
  else g.other++;
  groups.set(k, g);
}
const mixed = [...groups.values()].filter((g) => g.paid > 0 && g.explanation > 0);
const sum = (f) => mixed.reduce((a, g) => a + f(g), 0);
const out = {
  pulled: new Date().toISOString().slice(0, 10),
  rows: rows.length,
  groupsWithBoth: mixed.length,
  paidInThoseGroups: sum((g) => g.paid),
  closedWithExplanationInThoseGroups: sum((g) => g.explanation),
  definitions: 'group = company + issue + sub-issue + month received; paid = "Closed with monetary relief"; refused = "Closed with explanation" (no money, no other relief)',
  caveat: 'Shows inconsistent outcomes for similar complaints, not that any one refusal should have been paid.',
};
console.log(JSON.stringify(out, null, 1));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
