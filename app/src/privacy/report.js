// Weekly personal data report (Atlassian personal data reporting API).
//
//   privacy:seen   { accountId: first stored or last refreshed, ISO }
//   privacy:last   the last run: counts only, never IDs or names
//
// 1. Walk every KVS record and collect the account IDs stored in it.
// 2. Report them. Atlassian answers with the accounts that are closed or updated.
// 3. Closed: erase the ID and its cached name from every record, and from the
//    overturned.audit property on the requests the app wrote to.
//    Updated: refresh the cached display name.
import api, { privacy, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { collectIds, eraseIds, renameIds, toReport } from '../engine/privacy.js';
import { log } from '../platform/log.js';

const SEEN = 'privacy:seen';
const LAST = 'privacy:last';
const SKIP = new Set([SEEN, LAST]);

async function* records() {
  let cursor;
  do {
    let q = kvs.query().limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const it of page.results) if (!SKIP.has(it.key)) yield it;
    cursor = page.nextCursor;
  } while (cursor);
}

async function rewrite(fn) {
  let n = 0;
  for await (const { key, value } of records()) {
    const r = fn(value);
    if (r.changed) {
      await kvs.set(key, r.value);
      n += 1;
    }
  }
  return n;
}

// Requests whose audit property names a closed account: rows held or released
// by it, and rows reopened in a batch it approved.
async function auditKeysFor(closed) {
  const keys = new Set();
  for await (const { key, value } of records()) {
    const m = /^batchrows:(.+):\d+$/.exec(key);
    if (!m || !Array.isArray(value)) continue;
    const batch = await kvs.get(`batch:${m[1]}`);
    for (const row of value) {
      if (closed.has(row?.person?.by)) keys.add(row.key);
      if (closed.has(batch?.approvedBy) && row?.apply?.state === 'done') keys.add(row.key);
    }
  }
  return [...keys];
}

async function eraseAudit(issueKey, closed) {
  const path = route`/rest/api/3/issue/${issueKey}/properties/overturned.audit`;
  const res = await api.asApp().requestJira(path);
  if (!res.ok) return false;
  const body = await res.json();
  const r = eraseIds(body?.value ?? [], closed);
  if (!r.changed) return false;
  await api.asApp().requestJira(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r.value) });
  return true;
}

async function displayName(accountId) {
  const res = await api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
  if (!res.ok) return null;
  return (await res.json())?.displayName ?? null;
}

export async function personalDataReport() {
  const started = Date.now();
  const now = new Date().toISOString();
  const ids = new Set();
  for await (const { value } of records()) collectIds(value, ids);

  const seen = (await kvs.get(SEEN)) ?? {};
  const next = {};
  for (const id of ids) next[id] = seen[id] ?? now;

  let updates = [];
  try {
    updates = await privacy.reportPersonalData(toReport(ids, next, now));
  } catch (e) {
    const status = e?.status ?? null;
    await kvs.set(LAST, { at: now, state: 'failed', status, reported: ids.size });
    log.warn('privacy.report_failed', { status });
    return;
  }

  const closed = new Set(updates.filter((u) => u.status === 'closed').map((u) => u.accountId));
  const updated = updates.filter((u) => u.status === 'updated').map((u) => u.accountId);

  let erasedRecords = 0;
  let erasedAudits = 0;
  if (closed.size) {
    const auditKeys = await auditKeysFor(closed);
    for (const k of auditKeys) if (await eraseAudit(k, closed)) erasedAudits += 1;
    erasedRecords = await rewrite((v) => eraseIds(v, closed));
    for (const id of closed) delete next[id];
  }

  let renamedRecords = 0;
  if (updated.length) {
    const names = new Map();
    for (const id of updated) {
      const name = await displayName(id);
      if (name) names.set(id, name);
      next[id] = now;
    }
    if (names.size) renamedRecords = await rewrite((v) => renameIds(v, names));
  }

  await kvs.set(SEEN, next);
  const result = {
    at: now, state: 'done', reported: ids.size, closed: closed.size, updated: updated.length,
    erasedRecords, erasedAudits, renamedRecords, ms: Date.now() - started,
  };
  await kvs.set(LAST, result);
  log.info('privacy.reported', result);
}
