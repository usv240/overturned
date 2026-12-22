// Reading requests from the configured desk, shared by the batch build and the
// Rovo tools. The requester decides whose permissions apply: the batch job reads
// as the app; a Rovo action or MCP tool reads as the person who asked.
import { route } from '@forge/api';
import { touchedCategories } from '../engine/policy.js';
import { fieldIds, toEngineRequest } from '../engine/mapping.js';

const cf = (id) => `cf[${String(id).replace('customfield_', '')}]`;
const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;

// The categories a change can touch live in the engine, so the site and the
// sandbox scope a batch exactly as the app does.
export { touchedCategories };

/** JQL for one status set on the desk, narrowed to categories when it can be. */
export function batchJql(config, statuses, categories) {
  const parts = [`project = ${q(config.projectKey)}`, `status in (${statuses.map(q).join(', ')})`];
  // Narrow by category only where JQL can: a select field (text fields do not support "in").
  if (categories?.length && (config.fieldTypes?.category ?? 'option') === 'option') parts.push(`${cf(config.fields.category)} in (${categories.map(q).join(', ')})`);
  return `${parts.join(' AND ')} ORDER BY key ASC`;
}

/**
 * Every request matching the JQL, as the engine reads it (unbounded unless `max` is set).
 * `onPage({ pages, rows })` runs after each page, for job heartbeats and progress.
 */
export async function searchRequests(j, jql, config, { max = Infinity, onPage } = {}) {
  let pages = 0;
  const f = config.fields;
  const fields = ['summary', 'status', 'reporter', ...fieldIds(f)];
  const out = [];
  let nextPageToken;
  do {
    const page = await j.json(route`/rest/api/3/search/jql`, {
      method: 'POST', body: { jql, maxResults: 100, nextPageToken, fields, properties: ['overturned.audit'] },
    });
    for (const iss of page.issues ?? []) {
      const x = iss.fields;
      const audit = iss.properties?.['overturned.audit'];
      const reopened = Array.isArray(audit) ? audit.find((e) => e.type === 'reopened') : null;
      out.push({
        ...toEngineRequest(iss.key, x.status?.name, x, f, config.values),
        issueId: String(iss.id), summary: x.summary ?? '',
        requester: x.reporter?.accountId ?? null, requesterName: x.reporter?.displayName ?? null,
        ...(reopened ? { handled: { batch: reopened.batch, on: reopened.at } } : {}),
      });
    }
    nextPageToken = page.nextPageToken;
    pages += 1;
    if (onPage) await onPage({ pages, rows: out.length });
  } while (nextPageToken && out.length < max);
  return out;
}

