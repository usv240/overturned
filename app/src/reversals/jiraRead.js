// Reads what the engine needs about one request from Jira, as the app, and
// appends to the request's own audit record (issue property overturned.audit).
import { route } from '@forge/api';
import { adfText } from '../engine/notes.js';
import { fieldIds, toEngineRequest } from '../engine/mapping.js';

/** The request in the engine's shape, plus requester and summary. */
export async function readRequest(j, key, config) {
  const ids = ['summary', 'status', 'reporter', ...fieldIds(config.fields)];
  const iss = await j.json(route`/rest/api/3/issue/${key}?fields=${ids.join(',')}`);
  const x = iss.fields;
  return {
    issueId: String(iss.id),
    summary: x.summary,
    requesterId: x.reporter?.accountId ?? null,
    request: toEngineRequest(key, x.status?.name, x, config.fields, config.values),
  };
}

/** All comments, oldest first: { id, authorId, created, text, public }. */
export async function readComments(j, key) {
  const out = [];
  for (let start = 0; start < 500; start += 100) {
    const page = await j.json(route`/rest/api/3/issue/${key}/comment?startAt=${start}&maxResults=100&expand=properties`);
    for (const c of page.comments ?? []) {
      const internal = (c.properties ?? []).find((p) => p.key === 'sd.public.comment')?.value?.internal === true;
      out.push({ id: c.id, authorId: c.author?.accountId, created: c.created, text: adfText(c.body), public: !internal && c.jsdPublic !== false });
    }
    if ((page.comments ?? []).length < 100) break;
  }
  return out;
}

/**
 * Status changes, oldest first: { changelogId, at, by, from, to }.
 */
export async function readStatusHistory(j, key) {
  const out = [];
  for (let start = 0; start < 1000; start += 100) {
    const page = await j.json(route`/rest/api/3/issue/${key}/changelog?startAt=${start}&maxResults=100`);
    for (const h of page.values ?? []) {
      for (const it of h.items ?? []) {
        if (it.field === 'status') out.push({ changelogId: String(h.id), at: h.created, by: h.author?.accountId ?? null, from: it.fromString, to: it.toString });
      }
    }
    if (page.isLast !== false || (page.values ?? []).length < 100) break;
  }
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** Appends one entry to overturned.audit (at most 50 kept, newest last). */
export async function appendAudit(j, key, entry) {
  const r = await j.request(route`/rest/api/3/issue/${key}/properties/overturned.audit`);
  const list = r.ok && Array.isArray(r.body?.value) ? r.body.value : [];
  list.push({ at: new Date().toISOString(), app: 'overturned', v: 1, ...entry });
  await j.json(route`/rest/api/3/issue/${key}/properties/overturned.audit`, { method: 'PUT', body: list.slice(-50) });
}

export async function readAudit(j, key) {
  const r = await j.request(route`/rest/api/3/issue/${key}/properties/overturned.audit`);
  return r.ok && Array.isArray(r.body?.value) ? r.body.value : [];
}
