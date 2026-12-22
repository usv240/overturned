// Self-check (DESIGN.md 10.3): is everything Overturned depends on in place?
// Each check returns pass, or a fix in plain words. Reads only, except one
// probe value written to and read back from KVS. Forge LLM list() is free.
//
//   selfcheck:last   the last result, shown on Health without rerunning
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { list } from '@forge/llm';
import { jiraClient } from '../platform/jira.js';
import { log } from '../platform/log.js';
import { listJobs } from '../platform/jobs.js';
import { stuckAction } from '../engine/health.js';
import { getConfig } from '../services/config.js';

import { ROLES as FIELD_NAMES, REQUIRED_ROLES } from '../engine/mapping.js';
// Deployed with this version (manifest.yml). Listed, not fetched: Forge has no API to list them.
export const DEPLOYED = {
  skills: ['overturned-remediation', 'overturned-hearing'],
  actions: ['find-refused-on-rule', 'preview-redecision', 'get-batch', 'explain-request', 'remediation-summary', 'record-hearing-note'],
};

const pass = (id, label, detail) => ({ id, label, state: 'pass', detail });
const fix = (id, label, detail) => ({ id, label, state: 'fix', detail });
const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;

async function guarded(id, label, fn) {
  try { return await fn(); } catch (e) { return fix(id, label, `Could not check: ${String(e?.message ?? e).slice(0, 160)}`); }
}

// One request in `status`, and whether it can move to `target`.
async function canMove(j, projectKey, status, target) {
  const page = await j.json(route`/rest/api/3/search/jql`, { method: 'POST', body: { jql: `project = ${q(projectKey)} AND status = ${q(status)}`, maxResults: 1, fields: ['status'] } });
  const key = page.issues?.[0]?.key;
  if (!key) return { key: null };
  const t = await j.json(route`/rest/api/3/issue/${key}/transitions`);
  return { key, ok: (t.transitions ?? []).some((x) => x.to?.name === target) };
}

export async function runSelfCheck() {
  const t0 = Date.now();
  const config = await getConfig();
  const app = jiraClient(api.asApp(), { corr: 'selfcheck' });
  const user = jiraClient(api.asUser(), { corr: 'selfcheck' });
  const checks = [];

  if (!config?.projectKey) {
    checks.push(fix('config', 'Desk config', 'No desk is set up yet. Open Setup and choose a desk.'));
  } else {
    const missing = REQUIRED_ROLES.filter((f) => !config.fields?.[f]);
    checks.push(missing.length
      ? fix('config', 'Desk config', `The config has no field for ${missing.join(', ')}. Run Setup again.`)
      : pass('config', 'Desk config', `Desk ${config.projectKey}, ${FIELD_NAMES.filter((f) => config.fields?.[f]).length} fields mapped.`));

    checks.push(await guarded('fields', 'Fields exist', async () => {
      const all = await app.json(route`/rest/api/3/field`);
      const ids = new Set(all.map((f) => f.id));
      const gone = FIELD_NAMES.filter((f) => config.fields?.[f] && !ids.has(config.fields[f]));
      return gone.length ? fix('fields', 'Fields exist', `These fields are no longer on the site: ${gone.join(', ')}. Run Setup again.`)
        : pass('fields', 'Fields exist', 'Every mapped field is on the site.');
    }));

    checks.push(await guarded('statuses', 'Statuses exist', async () => {
      const types = await app.json(route`/rest/api/3/project/${config.projectKey}/statuses`);
      const names = new Set(types.flatMap((t) => (t.statuses ?? []).map((s) => s.name)));
      const want = [...config.statuses.refused, ...config.statuses.approved, config.statuses.redress].filter(Boolean);
      const gone = want.filter((s) => !names.has(s));
      return gone.length ? fix('statuses', 'Statuses exist', `The desk workflow has no ${gone.join(', ')} status. Update the workflow or Setup.`)
        : pass('statuses', 'Statuses exist', `${want.join(', ')} are on the workflow.`);
    }));

    checks.push(await guarded('reopen', 'Reopen transition', async () => {
      const r = await canMove(app, config.projectKey, config.statuses.refused[0], config.statuses.redress);
      if (!r.key) return pass('reopen', 'Reopen transition', `No request is in ${config.statuses.refused[0]} right now, so there is nothing to reopen.`);
      return r.ok ? pass('reopen', 'Reopen transition', `${config.statuses.refused[0]} to ${config.statuses.redress} is available (checked on ${r.key}).`)
        : fix('reopen', 'Reopen transition', `${r.key} cannot move from ${config.statuses.refused[0]} to ${config.statuses.redress}. Add that transition to the workflow.`);
    }));

    checks.push(await guarded('approve', 'Approve transition', async () => {
      const r = await canMove(app, config.projectKey, config.statuses.redress, config.statuses.approved[0]);
      if (!r.key) return pass('approve', 'Approve transition', `No request is in ${config.statuses.redress} right now, so this was not needed.`);
      return r.ok ? pass('approve', 'Approve transition', `${config.statuses.redress} to ${config.statuses.approved[0]} is available (checked on ${r.key}).`)
        : fix('approve', 'Approve transition', `${r.key} cannot move from ${config.statuses.redress} to ${config.statuses.approved[0]}. Add that transition to the workflow.`);
    }));

    checks.push(await guarded('permissions', 'Your permissions', async () => {
      const perms = ['BROWSE_PROJECTS', 'TRANSITION_ISSUES', 'ADD_COMMENTS'];
      const r = await user.json(route`/rest/api/3/mypermissions?projectKey=${config.projectKey}&permissions=${perms.join(',')}`);
      const missing = perms.filter((p) => !r.permissions?.[p]?.havePermission);
      return missing.length ? fix('permissions', 'Your permissions', `To approve a batch you need ${missing.join(', ')} on ${config.projectKey}. A Jira admin can add them.`)
        : pass('permissions', 'Your permissions', `You can approve batches on ${config.projectKey}.`);
    }));
  }

  checks.push(await guarded('kvs', 'Storage', async () => {
    const probe = { at: new Date().toISOString() };
    await kvs.set('selfcheck:probe', probe);
    const back = await kvs.get('selfcheck:probe');
    return back?.at === probe.at ? pass('kvs', 'Storage', 'A write and a read worked.') : fix('kvs', 'Storage', 'A value written to storage did not read back. Try again in a minute.');
  }));

  checks.push(await guarded('llm', 'Forge LLM', async () => {
    const res = await list();
    const models = (res.models ?? []).map((m) => m.model).filter((m) => m.startsWith('claude'));
    return models.length ? pass('llm', 'Forge LLM', `${models.length} Claude ${models.length === 1 ? 'model is' : 'models are'} available.`)
      : fix('llm', 'Forge LLM', 'Forge LLM lists no Claude model. Rules can still be written by a person.');
  }));

  checks.push(pass('rovo', 'Rovo skills and actions', `${DEPLOYED.skills.length} skills and ${DEPLOYED.actions.length} actions are deployed with this version.`));

  checks.push(await guarded('sweep', 'Hourly sweep', async () => {
    const last = await kvs.get('sweep:last');
    const age = last?.at ? Date.now() - Date.parse(last.at) : Infinity;
    if (age <= 2 * 3600 * 1000) return pass('sweep', 'Hourly sweep', `Last ran ${Math.max(1, Math.round(age / 60000))} minutes ago.`);
    return fix('sweep', 'Hourly sweep', last?.at ? `Last ran at ${last.at.slice(0, 16).replace('T', ' ')} UTC, over 2 hours ago. Check the app is installed and enabled.` : 'The sweep has not run since this version was deployed. It runs once an hour.');
  }));

  checks.push(await guarded('jobs', 'Background jobs', async () => {
    const stuck = (await listJobs(40)).filter((j) => stuckAction(j, Date.now()) !== 'ok');
    return stuck.length ? fix('jobs', 'Background jobs', `${stuck.map((j) => j.id).join(', ')} stopped reporting progress. The hourly sweep restarts it once.`)
      : pass('jobs', 'Background jobs', 'No job is stuck.');
  }));

  const result = { at: new Date().toISOString(), ms: Date.now() - t0, checks };
  await kvs.set('selfcheck:last', result);
  log.info('selfcheck.done', { ms: result.ms, pass: checks.filter((c) => c.state === 'pass').length, fix: checks.filter((c) => c.state === 'fix').length });
  return result;
}
