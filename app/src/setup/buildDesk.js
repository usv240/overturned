// Builds the sample desk's structure on any Jira site, as the app:
// project, fields, work type, workflow, workflow scheme, screens and request
// type. Runs inside a queue consumer (project creation alone takes about 21 s,
// too long for a resolver). Each step is idempotent and recorded, so a rerun
// skips what is done and a failure can be retried from where it stopped.
//
// Proven pieces: the day-3 spike created a field, options and a JSM project as
// the app (evidence/setup-spike.md). The workflow shape is copied from the
// measured FIN desk (setup/template.js).
import { randomUUID } from 'node:crypto';
import api, { route } from '@forge/api';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { FIELDS, FIELD_TYPES, STATUSES, TRANSITIONS, ISSUE_TYPE, REQUEST_TYPE, PROJECT_TEMPLATE } from './template.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Step order. Each step reads and writes `state` (persisted by the caller).
export const BUILD_STEPS = ['project', 'fields', 'issueType', 'workflow', 'scheme', 'screens', 'requestType'];

export const STEP_LABELS = {
  project: 'Create the service project',
  fields: 'Create the expense fields',
  issueType: 'Add the "Expense claim" work type',
  workflow: 'Create the workflow with Redress review',
  scheme: 'Use the workflow for expense claims',
  screens: 'Show the fields on the project\'s screens',
  requestType: 'Add the "Claim an expense" request type',
};

// ---- steps -------------------------------------------------------------

async function stepProject(j, s) {
  const existing = await j.request(route`/rest/api/3/project/${s.projectKey}`);
  if (existing.ok) {
    // Reuse only a project this setup made before; never adopt someone else's.
    if (s.projectId && existing.body.id === s.projectId) return 'already there';
    throw new Error(`A project with key ${s.projectKey} already exists. Choose another key.`);
  }
  const body = await j.json(route`/rest/api/3/project`, {
    method: 'POST',
    body: {
      key: s.projectKey, name: s.projectName, leadAccountId: s.leadAccountId,
      projectTypeKey: 'service_desk', projectTemplateKey: PROJECT_TEMPLATE, assigneeType: 'UNASSIGNED',
      description: 'Constructed sample desk for Overturned. Every request in it is labelled as sample data.',
    },
  });
  s.projectId = String(body.id);
  return `created ${s.projectKey}`;
}

async function findFieldByName(j, name) {
  const page = await j.json(route`/rest/api/3/field/search?type=custom&query=${name}&maxResults=50`);
  return page.values?.find((f) => f.name === name) ?? null;
}

// Makes sure a field's values are allowed in our project and its options exist.
async function prepareContext(j, fieldId, def, projectId) {
  const ctxs = await j.json(route`/rest/api/3/field/${fieldId}/context?maxResults=50`);
  let ctx = ctxs.values?.find((c) => c.isGlobalContext) ?? null;
  if (!ctx && ctxs.values?.length) {
    ctx = ctxs.values[0];
    const projects = await j.json(route`/rest/api/3/field/${fieldId}/context/projectmapping?contextId=${ctx.id}`);
    if (!projects.values?.some((m) => m.projectId === projectId)) {
      await j.json(route`/rest/api/3/field/${fieldId}/context/${ctx.id}/project`, { method: 'PUT', body: { projectIds: [projectId] } });
    }
  }
  if (!ctx) {
    const created = await j.json(route`/rest/api/3/field/${fieldId}/context`, {
      method: 'POST', body: { name: 'Overturned sample desk', projectIds: [projectId], issueTypeIds: [] },
    });
    ctx = created;
  }
  if (def.options) {
    const opts = await j.json(route`/rest/api/3/field/${fieldId}/context/${ctx.id}/option?maxResults=100`);
    const have = new Set((opts.values ?? []).map((o) => o.value));
    const missing = def.options.filter((o) => !have.has(o));
    if (missing.length) {
      await j.json(route`/rest/api/3/field/${fieldId}/context/${ctx.id}/option`, {
        method: 'POST', body: { options: missing.map((value) => ({ value })) },
      });
    }
  }
}

async function stepFields(j, s) {
  s.fieldIds = s.fieldIds ?? {};
  const made = [];
  for (const def of FIELDS) {
    let field = s.fieldIds[def.key] ? { id: s.fieldIds[def.key] } : await findFieldByName(j, def.name);
    if (!field) {
      field = await j.json(route`/rest/api/3/field`, {
        method: 'POST',
        body: { name: def.name, description: 'Overturned sample desk', ...FIELD_TYPES[def.type] },
      });
      made.push(def.name);
    }
    s.fieldIds[def.key] = field.id;
    await prepareContext(j, field.id, def, s.projectId);
  }
  return made.length ? `created ${made.join(', ')}` : 'reused existing fields';
}

async function stepIssueType(j, s) {
  const all = await j.json(route`/rest/api/3/issuetype`);
  let it = all.find((t) => t.name === ISSUE_TYPE.name && !t.subtask && !t.scope);
  if (!it) {
    it = await j.json(route`/rest/api/3/issuetype`, { method: 'POST', body: { ...ISSUE_TYPE, hierarchyLevel: 0 } });
  }
  s.issueTypeId = String(it.id);
  const schemes = await j.json(route`/rest/api/3/issuetypescheme/project?projectId=${s.projectId}`);
  const scheme = schemes.values?.[0]?.issueTypeScheme;
  if (!scheme) throw new Error('The project has no work type scheme.');
  const items = await j.json(route`/rest/api/3/issuetypescheme/mapping?issueTypeSchemeId=${scheme.id}&maxResults=100`);
  if (!items.values?.some((m) => String(m.issueTypeId) === s.issueTypeId)) {
    await j.json(route`/rest/api/3/issuetypescheme/${scheme.id}/issuetype`, { method: 'PUT', body: { issueTypeIds: [s.issueTypeId] } });
  }
  return `work type ${s.issueTypeId}`;
}

async function resolutionIds(j) {
  const res = await j.json(route`/rest/api/3/resolution/search?maxResults=100`);
  const byName = (n) => res.values?.find((r) => r.name === n)?.id;
  let declined = byName('Declined');
  if (!declined) {
    const made = await j.json(route`/rest/api/3/resolution`, { method: 'POST', body: { name: 'Declined', description: 'The request was refused.' } });
    declined = made.id;
  }
  const done = byName('Done') ?? byName('Resolved');
  if (!done) throw new Error('The site has no "Done" or "Resolved" resolution.');
  return { done: String(done), declined: String(declined) };
}

async function stepWorkflow(j, s) {
  s.workflowName = `${s.projectKey}: Expense claim workflow (Overturned sample)`;
  const found = await j.json(route`/rest/api/3/workflows/search?queryString=${s.workflowName}&maxResults=10`);
  const existing = found.values?.find((w) => w.name === s.workflowName);

  // Reuse statuses that already exist on the site, by name; create the rest.
  // Jira's workflow create API wants every status reference to be a UUID, so
  // each status gets a fresh one for this request; an existing status also
  // carries its real id.
  const statusRefs = {};
  const knownIds = {};
  const statuses = [];
  for (const [role, def] of Object.entries(STATUSES)) {
    const hits = await j.json(route`/rest/api/3/statuses/search?searchString=${def.name}&maxResults=50`);
    const hit = hits.values?.find((x) => x.name === def.name && (!x.scope || x.scope.type === 'GLOBAL'));
    const ref = randomUUID();
    statusRefs[role] = ref;
    if (hit) knownIds[role] = String(hit.id);
    statuses.push(hit ? { id: String(hit.id), name: hit.name, statusCategory: hit.statusCategory, statusReference: ref }
      : { name: def.name, statusCategory: def.category, statusReference: ref });
  }
  if (existing) {
    s.statusIds = { ...knownIds };
    return 'already there';
  }

  const res = await resolutionIds(j);
  const action = (r) => {
    if (!r) return [];
    const value = r === 'clear' ? '' : res[r];
    return [{ ruleKey: 'system:update-field', parameters: { field: 'resolution', value, mode: r === 'clear' ? '' : 'replace' } }];
  };
  const payload = {
    scope: { type: 'GLOBAL' },
    statuses,
    workflows: [{
      name: s.workflowName,
      description: 'Expense claims on the Overturned sample desk. A declined claim can be approved on appeal or opened for redress review.',
      statuses: Object.values(statusRefs).map((ref) => ({ statusReference: ref, properties: {} })),
      transitions: TRANSITIONS.map((t) => ({
        id: t.id, name: t.name, type: t.type ?? 'DIRECTED', toStatusReference: statusRefs[t.to],
        links: t.from.map((f) => ({ fromStatusReference: statusRefs[f] })),
        actions: action(t.resolution), validators: [], properties: {},
      })),
    }],
  };
  const check = await j.json(route`/rest/api/3/workflows/create/validation`, {
    method: 'POST', body: { payload, validationOptions: { levels: ['ERROR'] } },
  });
  if (check.errors?.length) throw new Error(`Workflow check failed: ${check.errors.map((e) => e.message).join('; ').slice(0, 400)}`);
  const made = await j.json(route`/rest/api/3/workflows/create`, { method: 'POST', body: payload });
  // Map our references to the real status ids Jira assigned.
  s.statusIds = {};
  for (const [role, ref] of Object.entries(statusRefs)) {
    const st = made.statuses?.find((x) => x.statusReference === ref || x.id === ref || x.name === STATUSES[role].name);
    s.statusIds[role] = String(st?.id ?? knownIds[role] ?? ref);
  }
  return `created "${s.workflowName}"`;
}

async function waitForTask(j, location) {
  const id = String(location).split('/').pop();
  for (let i = 0; i < 40; i += 1) {
    const t = await j.json(route`/rest/api/3/task/${id}`);
    if (t.status === 'COMPLETE') return t;
    if (['FAILED', 'CANCELLED', 'DEAD'].includes(t.status)) throw new Error(`Workflow scheme publish ${t.status}: ${JSON.stringify(t.result ?? t.message).slice(0, 300)}`);
    await sleep(1500);
  }
  throw new Error('Workflow scheme publish is still running after 60 seconds.');
}

async function stepScheme(j, s) {
  const assoc = await j.json(route`/rest/api/3/workflowscheme/project?projectId=${s.projectId}`);
  const scheme = assoc.values?.[0]?.workflowScheme;
  if (!scheme) throw new Error('The project has no workflow scheme.');
  if (scheme.issueTypeMappings?.[s.issueTypeId] === s.workflowName) return 'already mapped';

  await j.request(route`/rest/api/3/workflowscheme/${scheme.id}/createdraft`, { method: 'POST' });
  await j.json(route`/rest/api/3/workflowscheme/${scheme.id}/draft/issuetype/${s.issueTypeId}`, {
    method: 'PUT', body: { issueType: s.issueTypeId, workflow: s.workflowName },
  });

  let statusMappings = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const r = await j.request(route`/rest/api/3/workflowscheme/${scheme.id}/draft/publish`, {
      method: 'POST', body: { statusMappings },
    });
    if (r.status === 204) return 'published';
    if (r.status === 303 || r.status === 200 || r.status === 201) {
      const loc = r.body?.self ?? r.body?.taskId ?? r.body?.id;
      if (loc) await waitForTask(j, loc);
      return 'published';
    }
    // Jira lists the old statuses that need a home in the new workflow.
    const text = JSON.stringify(r.body);
    // e.g. "...missing the mappings required for statuses with IDs 1,4,3,6,5."
    const m = text.match(/status(?:es)?(?:\s+with)?(?:\s+IDs?)?\s+(\d[\d,\s]*)/i);
    if (r.status === 400 && m && attempt === 0) {
      const ids = m[1].split(',').map((x) => x.trim()).filter(Boolean);
      statusMappings = ids.map((statusId) => ({ issueTypeId: s.issueTypeId, statusId, newStatusId: s.statusIds.waiting }));
      continue;
    }
    throw new Error(`Workflow scheme publish -> ${r.status}: ${text.slice(0, 300)}`);
  }
  throw new Error('Workflow scheme publish did not complete.');
}

async function stepScreens(j, s) {
  const its = await j.json(route`/rest/api/3/issuetypescreenscheme/project?projectId=${s.projectId}`);
  const itss = its.values?.[0]?.issueTypeScreenScheme;
  if (!itss) throw new Error('The project has no screen scheme.');
  const maps = await j.json(route`/rest/api/3/issuetypescreenscheme/mapping?issueTypeScreenSchemeId=${itss.id}&maxResults=100`);
  const mapping = maps.values?.find((m) => String(m.issueTypeId) === s.issueTypeId) ?? maps.values?.find((m) => m.issueTypeId === 'default');
  const ss = await j.json(route`/rest/api/3/screenscheme?id=${mapping.screenSchemeId}`);
  const screenIds = [...new Set(Object.values(ss.values?.[0]?.screens ?? {}).map(String))];

  const added = [];
  const skipped = [];
  for (const id of screenIds) {
    const info = await j.json(route`/rest/api/3/screens?id=${id}`);
    const name = info.values?.[0]?.name ?? '';
    // Only touch screens that belong to this project (their names carry its key).
    if (!name.includes(s.projectKey)) { skipped.push(name || id); continue; }
    const tabs = await j.json(route`/rest/api/3/screens/${id}/tabs`);
    const tab = tabs[0];
    const present = new Set((await j.json(route`/rest/api/3/screens/${id}/tabs/${tab.id}/fields`)).map((f) => f.id));
    for (const fieldId of Object.values(s.fieldIds)) {
      if (present.has(fieldId)) continue;
      await j.json(route`/rest/api/3/screens/${id}/tabs/${tab.id}/fields`, { method: 'POST', body: { fieldId } });
      added.push(`${fieldId}@${id}`);
    }
  }
  s.screensSkipped = skipped;
  if (!screenIds.length || skipped.length === screenIds.length) {
    throw new Error(`No screen of ${s.projectKey} could be updated safely (shared screens: ${skipped.join(', ')}).`);
  }
  return `added ${added.length} field placements${skipped.length ? `; left shared screens alone: ${skipped.join(', ')}` : ''}`;
}

async function stepRequestType(j, s) {
  const desks = await j.json(route`/rest/servicedeskapi/servicedesk?limit=100`);
  const sd = desks.values?.find((d) => d.projectKey === s.projectKey);
  if (!sd) throw new Error('The service desk for the project was not found.');
  s.serviceDeskId = String(sd.id);
  const rts = await j.json(route`/rest/servicedeskapi/servicedesk/${sd.id}/requesttype?limit=100`);
  let rt = rts.values?.find((r) => r.name === REQUEST_TYPE.name);
  if (!rt) {
    rt = await j.json(route`/rest/servicedeskapi/servicedesk/${sd.id}/requesttype`, {
      method: 'POST', headers: { 'X-ExperimentalApi': 'opt-in' },
      body: { issueTypeId: s.issueTypeId, ...REQUEST_TYPE },
    });
  }
  s.requestTypeId = String(rt.id);
  return `request type ${s.requestTypeId}`;
}

const RUN = { project: stepProject, fields: stepFields, issueType: stepIssueType, workflow: stepWorkflow, scheme: stepScheme, screens: stepScreens, requestType: stepRequestType };

/**
 * Runs the remaining build steps.
 * @param state  { projectKey, projectName, leadAccountId, steps: { [name]: { state, detail, ms } }, ... }
 * @param save   async (state) => void, called after every step
 * @param budgetMs  stop starting new steps after this long
 */
export async function runBuild(state, save, budgetMs = 780000) {
  const started = Date.now();
  const j = jiraClient(api.asApp(), { corr: `setup:${state.projectKey}` });
  state.steps = state.steps ?? {};
  for (const name of BUILD_STEPS) {
    if (state.steps[name]?.state === 'done') continue;
    if (Date.now() - started > budgetMs) return { finished: false, jiraCalls: j.stats.calls };
    const t0 = Date.now();
    state.steps[name] = { state: 'running', at: new Date().toISOString() };
    await save(state);
    try {
      const detail = await RUN[name](j, state);
      state.steps[name] = { state: 'done', detail, ms: Date.now() - t0 };
      log.info('setup.step', { corr: state.projectKey, step: name, ms: Date.now() - t0 });
    } catch (e) {
      state.steps[name] = { state: 'failed', detail: String(e?.message ?? e).slice(0, 500), ms: Date.now() - t0 };
      log.error('setup.step.failed', { corr: state.projectKey, step: name, error: String(e?.message ?? e).slice(0, 300) });
      await save(state);
      return { finished: false, failed: name, jiraCalls: j.stats.calls };
    }
    await save(state);
  }
  return { finished: true, jiraCalls: j.stats.calls };
}
