// Setup, "Use your own desk": point Overturned at an existing service project.
//
// 1. choices()      the service projects on this site
// 2. schema(key)    that project's fields and statuses, with a first guess at the mapping
// 3. preview(m)     reads up to 50 refused requests through the mapping and reports
//                   what the engine can check; changes nothing
// 4. save(m, p, by) writes the desk config and a new policy version
//
// Reads run as the app; the resolvers allow only Jira admins to call these.
import { route } from '@forge/api';
import { fieldIds, mappingProblems, sampleSummary, toEngineRequest, fieldRuleReads, extraIds, cleanGuardTerms } from '../engine/mapping.js';
import { cleanFieldRule, cleanFieldRules } from '../engine/policy.js';
import { getConfig, saveConfig, writePolicy, currentPolicy } from '../services/config.js';

const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
const SAMPLE = 50;
// Request fields every desk has under the engine's own names; a rule of the
// desk's own may read these as well as any extra field.
const ENGINE_FIELDS = ['amount', 'expense_date', 'submitted'];


// Field types the mapping can read. "created" is the system field for "submitted on".
const READABLE = new Set(['option', 'number', 'string', 'date', 'datetime', 'array']);

const GUESS = {
  category: /categor|expense type|type of expense|cost type/i,
  amount: /amount|total|cost|price|value/i,
  expense_date: /expense date|date of expense|incurred|spent on|transaction date/i,
  receipt: /receipt/i,
  preapproval_ref: /pre-?approval|approval ref|purchase order|\bpo\b/i,
};
const STATUS_GUESS = {
  refused: /declin|reject|refus|denied/i,
  approved: /approv|paid|reimburs/i,
  redress: /review|reopen|reconsider|in progress/i,
};

export async function choices(j) {
  const out = [];
  for (let start = 0; start < 500; start += 50) {
    const page = await j.json(route`/rest/servicedeskapi/servicedesk?start=${start}&limit=50`);
    for (const d of page.values ?? []) out.push({ serviceDeskId: String(d.id), projectId: String(d.projectId), projectKey: d.projectKey, projectName: d.projectName });
    if (page.isLastPage !== false) break;
  }
  return out.sort((a, b) => a.projectName.localeCompare(b.projectName));
}

function fieldType(f) {
  if (f.id === 'created') return 'datetime';
  const t = f.schema?.type;
  if (t === 'array') return f.schema?.items === 'option' || f.schema?.items === 'string' ? 'array' : null;
  return READABLE.has(t) ? t : null;
}

export async function schema(j, projectKey) {
  const [all, types] = await Promise.all([
    j.json(route`/rest/api/3/field`),
    j.json(route`/rest/api/3/project/${projectKey}/statuses`),
  ]);
  const fields = all
    .filter((f) => (f.custom || f.id === 'created') && fieldType(f))
    .map((f) => ({ id: f.id, name: f.id === 'created' ? 'Created (when the request was raised)' : f.name, type: fieldType(f) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const statuses = [...new Set(types.flatMap((t) => (t.statuses ?? []).map((s) => s.name)))].sort();

  // Which fields hold values on this project's requests: a guess prefers those.
  const page = await j.json(route`/rest/api/3/search/jql`, { method: 'POST', body: { jql: `project = ${q(projectKey)} ORDER BY created DESC`, maxResults: 25, fields: ['*all'] } });
  const filled = new Map(fields.map((f) => [f.id, 0]));
  for (const iss of page.issues ?? []) for (const f of fields) if (iss.fields?.[f.id] != null && iss.fields[f.id] !== '') filled.set(f.id, filled.get(f.id) + 1);

  const pick = (re, ok) => {
    const named = fields.filter((f) => re.test(f.name) && ok(f));
    named.sort((a, b) => filled.get(b.id) - filled.get(a.id));
    return named[0]?.id ?? null;
  };
  const prefer = (list) => { for (const re of list) { const hit = statuses.find((st) => re.test(st)); if (hit) return hit; } return null; };
  const guess = {
    fields: {
      category: pick(GUESS.category, (f) => f.type === 'option' || f.type === 'string'),
      amount: pick(GUESS.amount, (f) => f.type === 'number' || f.type === 'string'),
      expense_date: pick(GUESS.expense_date, (f) => f.type === 'date' || f.type === 'datetime'),
      // A named "submitted" field that nobody fills is worse than the request's own created date.
      submitted: ((id) => (id && (filled.get(id) || !page.issues?.length) ? id : 'created'))(pick(/submitted|date submitted|claim date/i, (f) => f.type === 'date' || f.type === 'datetime')),
      receipt: pick(GUESS.receipt, (f) => f.type !== 'number'),
      preapproval_ref: pick(GUESS.preapproval_ref, (f) => f.type === 'string'),
    },
    statuses: {
      refused: statuses.filter((st) => STATUS_GUESS.refused.test(st)),
      approved: statuses.filter((st) => STATUS_GUESS.approved.test(st) && !STATUS_GUESS.refused.test(st) && !/waiting|pending|awaiting|for approval/i.test(st)),
      redress: prefer([/redress/i, /reconsider/i, /reopen/i, /review/i, /in progress/i]),
    },
    values: { receiptYes: 'Yes' },
  };
  // Fields filled on this project's requests, so the screen can show it.
  const withFill = fields.map((f) => ({ ...f, filled: filled.get(f.id) ?? 0 }));
  return { projectKey, fields: withFill, statuses, guess, sampled: (page.issues ?? []).length };
}

async function count(j, jql) {
  const r = await j.json(route`/rest/api/3/search/approximate-count`, { method: 'POST', body: { jql } });
  return r.count ?? 0;
}

/** Reads up to 50 refused requests through the mapping. Changes nothing. */
export async function preview(j, m) {
  const problems = mappingProblems(m);
  if (problems.length) return { problems };
  const base = `project = ${q(m.projectKey)}`;
  const refusedJql = `${base} AND status in (${m.statuses.refused.map(q).join(', ')})`;
  const [refusedCount, approvedCount, page] = await Promise.all([
    count(j, refusedJql),
    count(j, `${base} AND status in (${m.statuses.approved.map(q).join(', ')})`),
    j.json(route`/rest/api/3/search/jql`, { method: 'POST', body: { jql: `${refusedJql} ORDER BY created DESC`, maxResults: SAMPLE, fields: ['summary', 'status', ...fieldIds(m.fields)] } }),
  ]);
  const issues = page.issues ?? [];
  const requests = issues.map((iss) => ({ ...toEngineRequest(iss.key, iss.fields.status?.name, iss.fields, m.fields, m.values), summary: iss.fields.summary ?? '' }));

  // Can a refused request be moved to the reopen status? Checked on the newest one.
  let redress = { checked: false, reachable: null, from: null };
  if (issues[0]) {
    const t = await j.json(route`/rest/api/3/issue/${issues[0].key}/transitions`);
    redress = { checked: true, from: issues[0].fields.status?.name ?? null, reachable: (t.transitions ?? []).some((x) => x.to?.name === m.statuses.redress) };
  }
  // Already this site's desk: hand back the policy in force, so the form starts from it.
  const [config, policy] = await Promise.all([getConfig(), currentPolicy()]);
  const current = config?.projectKey === m.projectKey && policy ? policyFields(policy) : null;
  const guardTerms = config?.projectKey === m.projectKey ? config.guard?.extraOtherReasonTerms ?? [] : null;
  // Extra fields read for rules of the desk's own: how many of the sample have a value.
  const extraFilled = Object.fromEntries(extraIds(m.fields).map((id) => [id, requests.filter((r) => r[id] != null).length]));
  return { problems: [], refusedCount, approvedCount, summary: sampleSummary(requests), sample: requests.slice(0, 6), redress, current, extraFilled, guardTerms };
}

// The rule values of a stored policy version, without its version number and meta.
export function policyFields(p) {
  const { version: _v, meta: _m, ...rest } = p;
  return rest;
}

// Same rule values, key order aside. Only the rules this form sets are compared.
export function samePolicy(a, b) {
  const norm = (o) => {
    const lim = o?.category_limit ?? {};
    return JSON.stringify([
      Object.keys(lim).sort().map((k) => [k, Number(lim[k])]),
      Number(o?.receipt_required_over), Number(o?.submission_window_days), Number(o?.training_preapproval_over),
      o?.preapproval_category ?? 'Training',
      (o?.field_rules ?? []).map((fr) => JSON.stringify(cleanFieldRule(fr))).sort(),
    ]);
  };
  return norm(a) === norm(b);
}

function cleanPolicy(p, categories, known = null) {
  const num = (v, name) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${name} needs a number of 0 or more.`);
    return n;
  };
  const limits = {};
  for (const c of categories) {
    if (p?.category_limit?.[c] === undefined || p.category_limit[c] === '') continue;
    limits[c] = num(p.category_limit[c], `The ${c} limit`);
  }
  if (!Object.keys(limits).length) throw new Error('Set a limit for at least one category.');
  return {
    category_limit: limits,
    receipt_required_over: num(p?.receipt_required_over ?? 25, 'Receipt needed over'),
    submission_window_days: num(p?.submission_window_days ?? 60, 'The submission window'),
    training_preapproval_over: num(p?.training_preapproval_over ?? 1000, 'Pre-approval needed over'),
    ...(p?.preapproval_category ? { preapproval_category: String(p.preapproval_category) } : {}),
    ...cleanFieldRules(p?.field_rules, categories, known ? [...ENGINE_FIELDS, ...known] : null),
  };
}


/** Saves the mapping as this site's desk and writes the policy as a new version. */
export async function save(j, m, policyIn, by) {
  const problems = mappingProblems(m);
  if (problems.length) throw new Error(problems.join(' '));
  const desks = await choices(j);
  const desk = desks.find((d) => d.projectKey === m.projectKey);
  if (!desk) throw new Error(`${m.projectKey} is not a service project on this site.`);
  const { fields: known } = await schema(j, m.projectKey);
  const types = Object.fromEntries(known.map((f) => [f.id, f.type]));
  const categories = Object.keys(policyIn?.category_limit ?? {});
  const readable = known.filter((f) => ['number', 'string', 'date', 'datetime'].includes(f.type)).map((f) => f.id);
  const policy = cleanPolicy(policyIn, categories, readable);
  const guard = m.guardTerms === undefined ? null : { extraOtherReasonTerms: cleanGuardTerms(m.guardTerms) };
  const extra = fieldRuleReads(policy.field_rules).filter((x) => !ENGINE_FIELDS.includes(x));

  // Re-mapping the sample desk's own project keeps it a sample desk, so replay still works.
  const prior = await getConfig();
  const sameProject = prior?.projectKey === desk.projectKey;
  const keepSample = sameProject && prior?.sample?.seeded ? prior.sample : null;
  const config = await saveConfig({
    projectKey: desk.projectKey, projectId: desk.projectId, serviceDeskId: desk.serviceDeskId,
    // Request types only matter to the desk Setup built; another project uses all of its own.
    requestTypeIds: sameProject ? prior.requestTypeIds ?? [] : [],
    issueTypeId: sameProject ? prior.issueTypeId ?? null : null,
    statuses: { refused: m.statuses.refused, approved: m.statuses.approved, redress: m.statuses.redress },
    fields: { ...Object.fromEntries(Object.entries(m.fields).filter(([k, v]) => v && k !== 'extra')), ...(extra.length ? { extra } : {}) },
    fieldTypes: Object.fromEntries(Object.entries(m.fields).filter(([k, v]) => v && k !== 'extra').map(([k, v]) => [k, types[v] ?? null])),
    values: { receiptYes: m.values?.receiptYes || 'Yes' },
    sample: keepSample,
    ...(guard ? { guard } : {}),
    ownDesk: { at: new Date().toISOString(), by: by ?? null },
  }, { by });
  // An unchanged policy keeps its version, so the history only records real changes.
  const before = await currentPolicy();
  if (sameProject && before && samePolicy(policyFields(before), policy)) {
    return { projectKey: config.projectKey, policyVersion: before.version, replacedVersion: null, policyUnchanged: true };
  }
  // Wording set for this desk (policy.labels) carries over when the project stays the same.
  const labels = sameProject && before?.labels ? { labels: before.labels } : {};
  const version = await writePolicy({ ...policy, ...labels }, { by, reason: `Policy for ${desk.projectName}, set in Setup` });
  return { projectKey: config.projectKey, policyVersion: version, replacedVersion: before?.version ?? null, policyUnchanged: false };
}
