// Desk config and policy versions (DESIGN.md 5.1, 5.2).
//
//   config:desk         the one desk config for this site
//   config:history      the last 20 config changes (who, when, what keys)
//   policy:current      the current policy version number
//   policy:v{n}         a policy version; never deleted, a revert writes n+1
//
// Field keys use the seed's names (category, amount, expense_date, submitted,
// receipt, preapproval_ref), as the engine does; DESIGN 5.1 is updated to match.
import { kvs } from '@forge/kvs';

export const AI_DEFAULTS = { enabled: true, dailyCapUsd: 1.0 };

const DEFAULTS = {
  version: 1,
  requestTypeIds: [],
  statuses: { refused: ['Declined'], approved: ['Approved'], redress: 'Redress review' },
  values: { receiptYes: 'Yes' },
  linkType: 'Relates',
  afterReopen: 'leave-in-redress',
  ai: AI_DEFAULTS,
  guard: { extraOtherReasonTerms: [] },
  approvers: { mode: 'project-permission' },
};

export async function getConfig() {
  const c = await kvs.get('config:desk');
  return c ? { ...DEFAULTS, ...c, ai: { ...AI_DEFAULTS, ...(c.ai ?? {}) } } : null;
}

export async function saveConfig(patch, { by } = {}) {
  const before = (await kvs.get('config:desk')) ?? {};
  const next = { ...DEFAULTS, ...before, ...patch, version: 1, updatedAt: new Date().toISOString(), updatedBy: by ?? null };
  await kvs.set('config:desk', next);
  const history = (await kvs.get('config:history')) ?? [];
  history.unshift({ at: next.updatedAt, by: by ?? null, keys: Object.keys(patch) });
  await kvs.set('config:history', history.slice(0, 20));
  return next;
}

// ---- policy versions --------------------------------------------------

export async function currentPolicy() {
  const n = await kvs.get('policy:current');
  if (!n) return null;
  return { version: n, ...(await kvs.get(`policy:v${n}`)) };
}

export async function policyVersion(n) {
  const p = await kvs.get(`policy:v${n}`);
  return p ? { version: n, ...p } : null;
}

/** Writes policy version n+1 and makes it current. */
export async function writePolicy(policy, { by, reason, reversalId } = {}) {
  const n = ((await kvs.get('policy:current')) ?? 0) + 1;
  const { version: _drop, ...body } = policy;
  await kvs.set(`policy:v${n}`, { ...body, meta: { at: new Date().toISOString(), by: by ?? null, reason: reason ?? null, reversalId: reversalId ?? null } });
  await kvs.set('policy:current', n);
  return n;
}

export async function policyHistory() {
  const n = (await kvs.get('policy:current')) ?? 0;
  const out = [];
  for (let v = n; v >= 1 && out.length < 20; v -= 1) {
    const p = await kvs.get(`policy:v${v}`);
    if (p) out.push({ version: v, ...p.meta });
  }
  return out;
}
