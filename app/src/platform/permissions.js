// Jira permission checks for resolvers (DESIGN.md 14.2).
//
// Many resolvers read or write Jira data as the app (api.asApp()), or show data
// the app read earlier. Before they do, these helpers ask Jira, as the signed-in
// person (api.asUser()), which project permissions that person holds. So a person
// sees and changes only what Jira itself would let them.
import api, { route } from '@forge/api';
import { jiraClient } from './jira.js';

/**
 * The permissions in `perms` the signed-in person does not hold on the project.
 * A failed read (an unknown project, for example) counts as none held.
 */
export async function missingPermissions(projectKey, perms) {
  const j = jiraClient(api.asUser());
  const r = await j.request(route`/rest/api/3/mypermissions?projectKey=${projectKey ?? ''}&permissions=${perms.join(',')}`);
  if (!r.ok) return [...perms];
  return perms.filter((p) => !r.body?.permissions?.[p]?.havePermission);
}

/** Throws unless the signed-in person holds every permission in `perms` on the project. */
export async function requireProjectPermission(projectKey, perms = ['BROWSE_PROJECTS', 'TRANSITION_ISSUES']) {
  const missing = await missingPermissions(projectKey, perms);
  if (missing.length) throw new Error(`You need the ${missing.join(' and ')} permission on ${projectKey} to do this.`);
}

/** Can the signed-in person browse the project? */
export async function canBrowseProject(projectKey) {
  return (await missingPermissions(projectKey, ['BROWSE_PROJECTS'])).length === 0;
}

/** Throws unless the signed-in person can browse the project, before any of its data is shown. */
export async function requireBrowse(projectKey) {
  if (!(await canBrowseProject(projectKey))) {
    throw new Error(`Overturned shows ${projectKey} requests to people who can browse ${projectKey}. Ask a Jira administrator for access.`);
  }
}
