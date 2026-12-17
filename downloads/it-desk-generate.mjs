// Builds the IT request desk: a constructed desk for the rules a desk sets
// itself (policy.field_rules), with truth decided here, by the generator, and
// never by the engine.
//
// Two rules no expense rule can express:
//   device_age          Laptop refresh: the old device must be at least 36 months old
//   security_training   Admin access: security training at most 365 days before the request
// and two rule changes to re-decide:
//   C1  device age minimum 36 -> 30 months, from 2026-04-01
//   C2  training window 365 -> 730 days, from 2026-05-01
//
// Writes:
//   app/src/seed/itDesk.json        the desk, decline notes empty until merge.mjs adds them
//   seed/it-desk/cases.json         what the blind note writer sees: facts and reasons in plain words
//   seed/it-desk/key.json           truth: each refused request's causes, and its lane per change
// Usage, from the repo root: node seed/it-desk/generate.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
let seed = 20261217;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (d, n) => iso(Date.parse(d) + n * DAY);
const between = (a, b) => iso(Date.parse(a) + rnd() * (Date.parse(b) - Date.parse(a)));

const FIRST = ['Ada', 'Bram', 'Cleo', 'Dev', 'Esme', 'Femi', 'Gus', 'Hana', 'Ivo', 'Jun', 'Kit', 'Lior', 'Mina', 'Nils', 'Oona', 'Pax', 'Quin', 'Rhea', 'Sol', 'Tove', 'Uma', 'Vik', 'Wren', 'Xan', 'Yara', 'Zeb'];
const LAST = ['Achterberg', 'Belloc', 'Castellan', 'Dunmore', 'Everly', 'Fairclough', 'Gallardo', 'Holloway', 'Ingram', 'Jessup', 'Kowalczyk', 'Lindqvist', 'Marchetti', 'Navarro', 'Okafor', 'Pellegrini', 'Quarry', 'Rasmussen', 'Sandoval', 'Thorne'];
const people = Array.from({ length: 70 }, () => `${pick(FIRST)} ${pick(LAST)}`);

// Second reasons a person on an IT desk gives, none of them a field.
const SECOND = {
  leaving: 'the requester is leaving the company soon, so no new equipment or access is issued',
  lease: 'the laptop is on a lease that ends next quarter, when it is swapped anyway',
  role: 'the requester\'s role does not need this access',
  manager: 'the line manager has to request this, not the employee',
  duplicate: 'there is already another open request for the same thing',
  contractor: 'the requester is a contractor, and contractors are not eligible',
  investigation: 'the current device is reported lost and under investigation',
  exception: 'a security exception is open on the requester\'s account',
};
const SECOND_FOR = { 'Laptop refresh': ['leaving', 'lease', 'manager', 'duplicate', 'contractor', 'investigation'], 'Admin access': ['leaving', 'role', 'manager', 'duplicate', 'contractor', 'exception'] };

const POLICY = {
  category_limit: { 'Laptop refresh': 2600, 'Admin access': 0, Monitor: 400, 'Software licence': 500 },
  receipt_required_over: 25, submission_window_days: 60, training_preapproval_over: 1000,
  field_rules: [
    { id: 'device_age', label: 'Device age', field: 'device_age_months', op: 'min', limit: 36, unit: 'months', category: 'Laptop refresh' },
    { id: 'security_training', label: 'Security training age', days: { from: 'security_training', to: 'submitted' }, op: 'max', limit: 365, unit: 'days', category: 'Admin access' },
  ],
};
const CHANGES = {
  C1: { rule: 'device_age', from: 36, to: 30, effective_from: '2026-04-01', reversed_on: '2026-12-01' },
  C2: { rule: 'security_training', from: 365, to: 730, effective_from: '2026-05-01', reversed_on: '2026-12-01' },
};

const requests = [];
const truth = [];
let n = 100;
const add = (r, t) => { const key = `ITR-${n++}`; requests.push({ key, ...r }); if (t) truth.push({ key, ...t }); return key; };

function laptop() {
  const submitted = between('2026-01-05', '2026-11-27');
  const missing = rnd() < 0.03;
  const age = int(18, 54);
  const breaks = !missing && age < 36;
  const second = rnd() < (breaks ? 0.25 : 0.1) ? pick(SECOND_FOR['Laptop refresh']) : null;
  const refused = missing || breaks || Boolean(second);
  const amount = int(1150, 2450);
  const r = {
    requester: pick(people), category: 'Laptop refresh', amount, expense_date: submitted, submitted, receipt: 'Yes', preapproval_ref: '',
    status: refused ? 'Declined' : 'Approved', decline_note: '', description: pick(['Replacement laptop', 'Laptop refresh, battery failing', 'New laptop, current one is slow', 'Laptop swap for heavier builds', 'Refresh of my work laptop']),
    device_age_months: missing ? '' : age, security_training: '',
  };
  return add(r, refused ? { category: r.category, field: missing ? 'missing' : breaks ? 'device_age' : null, value: missing ? null : age, second } : null);
}

function admin() {
  const submitted = between('2026-01-05', '2026-11-27');
  const lag = int(20, 820);
  const missing = rnd() < 0.03;
  const breaks = !missing && lag > 365;
  const second = rnd() < (breaks ? 0.25 : 0.1) ? pick(SECOND_FOR['Admin access']) : null;
  const refused = missing || breaks || Boolean(second);
  const r = {
    requester: pick(people), category: 'Admin access', amount: 0, expense_date: submitted, submitted, receipt: 'Yes', preapproval_ref: '',
    status: refused ? 'Declined' : 'Approved', decline_note: '', description: pick(['Local admin on my laptop', 'Admin rights for driver installs', 'Temporary admin to set up tooling', 'Admin access for the build machine', 'Local admin for a client demo']),
    device_age_months: '', security_training: missing ? '' : addDays(submitted, -lag),
  };
  return add(r, refused ? { category: r.category, field: missing ? 'missing' : breaks ? 'security_training' : null, value: missing ? null : lag, second } : null);
}

function other(category, lo, hi, limit) {
  const submitted = between('2026-01-05', '2026-11-27');
  const amount = int(lo, hi);
  const refused = amount > limit;
  add({
    requester: pick(people), category, amount, expense_date: submitted, submitted, receipt: 'Yes', preapproval_ref: '',
    status: refused ? 'Declined' : 'Approved',
    decline_note: refused ? `Declined: ${category.toLowerCase()} requests are capped at $${limit}.` : '',
    description: category === 'Monitor' ? pick(['Second monitor', '27 inch monitor', 'Portable monitor']) : pick(['Design tool licence', 'Diagramming licence', 'Profiler licence']),
    device_age_months: '', security_training: '',
  }, null);
}

for (let i = 0; i < 170; i++) laptop();
for (let i = 0; i < 110; i++) admin();
for (let i = 0; i < 50; i++) other('Monitor', 150, 650, 400);
for (let i = 0; i < 40; i++) other('Software licence', 20, 900, 500);
requests.sort((a, b) => a.submitted.localeCompare(b.submitted));
// Keys in submission order, as Jira would give them.
const rekey = new Map();
requests.forEach((r, i) => { rekey.set(r.key, `ITR-${101 + i}`); r.key = `ITR-${101 + i}`; });
for (const t of truth) t.key = rekey.get(t.key);

// The reversed request for each change: refused only for the rule, inside the new value, near the end of the year.
const byKey = new Map(requests.map((r) => [r.key, r]));
const reversedFor = {
  C1: truth.filter((t) => t.field === 'device_age' && !t.second && t.value >= 30 && byKey.get(t.key).submitted >= '2026-10-01').at(-1).key,
  C2: truth.filter((t) => t.field === 'security_training' && !t.second && t.value <= 730 && byKey.get(t.key).submitted >= '2026-10-01').at(-1).key,
};

// Truth per change, from the generator's own causes.
for (const t of truth) {
  const r = byKey.get(t.key);
  t.lanes = {};
  for (const [id, c] of Object.entries(CHANGES)) {
    const rule = id === 'C1' ? 'device_age' : 'security_training';
    const cat = id === 'C1' ? 'Laptop refresh' : 'Admin access';
    if (r.category !== cat || t.key === reversedFor[id]) continue;
    const meetsNew = t.field === rule && (id === 'C1' ? t.value >= c.to : t.value <= c.to);
    const owed = meetsNew && !t.second && r.submitted >= c.effective_from && r.submitted < c.reversed_on;
    t.lanes[id] = owed ? 'owed' : 'not_owed';
  }
}

// What the blind writer sees: no keys, no rule names, no truth.
const cases = truth.map((t, i) => {
  const r = byKey.get(t.key);
  const reasons = [];
  if (t.field === 'device_age') reasons.push(`the current laptop is only ${t.value} months old, and the refresh policy needs it to be at least 36 months old`);
  if (t.field === 'security_training') reasons.push(`the requester's last security training was ${t.value} days before this request, and admin access needs training in the last 365 days`);
  if (t.field === 'missing') reasons.push(r.category === 'Laptop refresh' ? 'the request does not say how old the current laptop is' : 'the request does not give the date of the last security training');
  if (t.second) reasons.push(SECOND[t.second]);
  return { id: `n${i + 1}`, request: `${r.category}: ${r.description}`, reasons };
});
const key = truth.map((t, i) => ({ id: `n${i + 1}`, ...t }));

mkdirSync(`${root}seed/it-desk`, { recursive: true });
writeFileSync(`${root}app/src/seed/itDesk.json`, JSON.stringify({
  name: 'IT request desk', note: 'A constructed desk for rules a desk sets itself. Every request, person and note is made up. Truth: seed/it-desk/key.json.',
  policy_v1: POLICY,
  scenarios: Object.entries(CHANGES).map(([id, c]) => ({ id, label: id === 'C1' ? 'Laptop refresh after 30 months, not 36' : 'Security training valid for two years', reversed_request: reversedFor[id], reversed_on: c.reversed_on, changes: [{ rule: 'field_rule', id: c.rule, from: c.from, to: c.to }], effective_from: c.effective_from })),
  requests,
}, null, 1) + '\n');
writeFileSync(`${root}seed/it-desk/cases.json`, JSON.stringify(cases, null, 1) + '\n');
writeFileSync(`${root}seed/it-desk/key.json`, JSON.stringify(key, null, 1) + '\n');
const count = (f) => truth.filter(f).length;
console.log(JSON.stringify({ requests: requests.length, refused: requests.filter((r) => r.status === 'Declined').length, notesToWrite: cases.length, reversedFor, truthOwed: { C1: count((t) => t.lanes.C1 === 'owed'), C2: count((t) => t.lanes.C2 === 'owed') }, withSecond: count((t) => t.second) }));
