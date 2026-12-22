// Re-decision: given a confirmed rule change, sort every earlier refused
// request into one of four lanes, with a reason on every row. Deterministic.
// It only ever proposes a yes; it never touches an approval.
//
// Lanes:
//   owed     "Now a yes"        fields fail the old policy and meet the new one
//   held     "Needs a person"   would be owed, but the decline note gives another reason
//   notOwed  "Not owed"         still refused, refused before the change applied, or
//                                refused for a reason the fields do not show
//   handled  "Already handled"  reopened by an earlier batch, or already paid later
import { applyChanges, failures, isRefused, isApproved, REFUSED_STATUSES, APPROVED_STATUSES } from './policy.js';
import { checkNote, holdReason } from './guard.js';
import { dateWords } from './format.js';

export const LANES = ['owed', 'held', 'notOwed', 'handled'];

const paidKey = (r) => `${r.requester}|${r.category}|${Number(r.amount)}|${r.expense_date}`;

// Index of approved requests, for the "already paid later" check.
function paidIndex(all, approved) {
  const idx = new Map();
  for (const o of all) {
    if (!isApproved(o, approved)) continue;
    const k = paidKey(o);
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(o);
  }
  return idx;
}

/**
 * @param all       every request on the desk (fields, status, decline_note, handled?)
 * @param policy    the policy before the change
 * @param change    { changes, effective_from }, confirmed by a person
 * @param reversal  { key, reversed_on }
 * @param opts      { guard: true, guardTerms: [], refused, approved, persons: { [key]: { lane, by, reason } } }
 * @returns { rows: [{ key, lane, code, reason, before, after, guard? }], counts }
 */
export function redecideLanes(all, policy, change, reversal, opts = {}) {
  const refused = opts.refused ?? REFUSED_STATUSES;
  const approved = opts.approved ?? APPROVED_STATUSES;
  const useGuard = opts.guard !== false;
  const after = applyChanges(policy, change.changes);
  const paid = paidIndex(all, approved);
  const rows = [];

  for (const r of all) {
    if (!isRefused(r, refused) || r.key === reversal.key) continue;
    if (reversal.reversed_on && r.submitted >= reversal.reversed_on) continue; // decided after the reversal
    const before = failures(r, policy);
    const row = { key: r.key, before, after: [] };

    if (r.handled) {
      rows.push({ ...row, lane: 'handled', code: 'reopened_earlier', reason: `reopened in ${r.handled.batch}${r.handled.on ? ` on ${dateWords(r.handled.on)}` : ''}` });
      continue;
    }
    if (change.effective_from && r.submitted < change.effective_from) {
      rows.push({ ...row, lane: 'notOwed', code: 'before_effective', reason: `submitted ${r.submitted}, before the change applied on ${change.effective_from}` });
      continue;
    }
    if (before.length === 0) {
      rows.push({ ...row, lane: 'notOwed', code: 'outside_fields', reason: 'its fields met the old policy, so it was refused for a reason the fields do not show; see the decline note' });
      continue;
    }
    const now = failures(r, after);
    if (now.length > 0) {
      rows.push({ ...row, after: now, lane: 'notOwed', code: 'still_refused', reason: `still refused: ${now.map((f) => f.reason).join('; ')}` });
      continue;
    }
    const later = (paid.get(paidKey(r)) ?? []).find((o) => o.key !== r.key && o.submitted >= r.submitted);
    if (later) {
      rows.push({ ...row, lane: 'handled', code: 'paid_later', reason: `already paid through ${later.key}` });
      continue;
    }
    const owed = { ...row, lane: 'owed', code: 'meets_updated_policy', reason: `refused because ${before.map((f) => f.reason).join('; ')}; meets the updated policy` };
    if (useGuard) {
      const g = checkNote(r.decline_note, before, opts.guardTerms ?? []);
      if (g.hits.length) owed.guard = g.hits;
      if (g.hold || (g.hits.length && opts.holdUnclear)) {
        rows.push({ ...owed, lane: 'held', code: 'note_other_reason', reason: holdReason(g.hits) });
        continue;
      }
    }
    rows.push(owed);
  }

  // A person's holds and releases come last, and are recorded.
  for (const [key, p] of Object.entries(opts.persons ?? {})) {
    const row = rows.find((x) => x.key === key);
    if (!row) continue;
    if (p.lane === 'held' && row.lane === 'owed') {
      Object.assign(row, { lane: 'held', code: 'held_by_person', reason: `held by ${p.by}: ${p.reason}` });
    } else if (p.lane === 'owed' && row.lane === 'held') {
      Object.assign(row, { lane: 'owed', code: 'released_by_person', reason: `released by ${p.by}: ${p.reason}` });
    }
  }

  const counts = Object.fromEntries(LANES.map((l) => [l, 0]));
  for (const row of rows) counts[row.lane] += 1;
  return { rows, counts };
}

// The original two-list form, kept for the day-1 measurement and old callers.
// Guard off unless asked, so the published day-1 figures reproduce exactly.
export function redecide(all, policy, change, reversal, opts = { guard: false }) {
  const { rows } = redecideLanes(all, policy, change, reversal, opts);
  return {
    included: rows.filter((r) => r.lane === 'owed').map(({ key, reason }) => ({ key, reason })),
    excluded: rows.filter((r) => r.lane !== 'owed').map(({ key, reason }) => ({ key, reason })),
  };
}
