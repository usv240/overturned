// Personal data in stored records (personal data reporting, DESIGN.md 14).
//
// Overturned stores Atlassian account IDs (who replayed, confirmed, approved,
// held or released something; who made each refused request) and one cached
// name per request row. These pure helpers find those IDs in any stored value,
// erase them for a closed account, and refresh a cached name for an updated one.
// No I/O here, so they are tested directly.

/** Fields whose value is one account ID. */
export const ID_FIELDS = new Set([
  'by', 'actorId', 'actorAccountId', 'requester', 'requesterId', 'approvedBy',
  'confirmedBy', 'startedBy', 'leadAccountId', 'authorId',
]);

/** Name fields cached next to an ID field, keyed by that ID field. */
export const NAME_FOR = { requesterId: 'requesterName', requester: 'requesterName' };

/** Maps whose values are account IDs (sample desk: requester name -> account). */
export const ID_MAPS = new Set(['requesterMap']);

// Values that sit in "by" fields but are not people.
const NOT_PEOPLE = new Set(['app', 'event', 'sweep', 'scenario', 'rovo', 'system', 'liveCall']);

export const isAccountId = (v) => typeof v === 'string' && v.length >= 10 && !NOT_PEOPLE.has(v) && !/\s/.test(v);

/** Every account ID found in a stored value. */
export function collectIds(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const v of value) collectIds(v, out);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (ID_FIELDS.has(k) && isAccountId(v)) out.add(v);
      else if (ID_MAPS.has(k) && v && typeof v === 'object') {
        for (const id of Object.values(v)) if (isAccountId(id)) out.add(id);
      } else collectIds(v, out);
    }
  }
  return out;
}

/**
 * Returns { value, changed } with every closed account's ID set to null and
 * its cached name removed. Map entries pointing at a closed account are dropped.
 */
export function eraseIds(value, closed) {
  let changed = false;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (ID_FIELDS.has(k) && closed.has(x)) {
        out[k] = null;
        changed = true;
      } else if (ID_MAPS.has(k) && x && typeof x === 'object') {
        out[k] = Object.fromEntries(Object.entries(x).filter(([, id]) => {
          const keep = !closed.has(id);
          if (!keep) changed = true;
          return keep;
        }));
      } else out[k] = walk(x);
    }
    for (const [idField, nameField] of Object.entries(NAME_FOR)) {
      if (closed.has(v[idField]) && out[nameField] != null) {
        out[nameField] = null;
        changed = true;
      }
    }
    return out;
  };
  const next = walk(value);
  return { value: changed ? next : value, changed };
}

/** Returns { value, changed } with the cached name for each updated account replaced. */
export function renameIds(value, names) {
  let changed = false;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = walk(x);
    for (const [idField, nameField] of Object.entries(NAME_FOR)) {
      const id = v[idField];
      if (nameField in v && names.has(id) && v[nameField] !== names.get(id)) {
        out[nameField] = names.get(id);
        changed = true;
      }
    }
    return out;
  };
  const next = walk(value);
  return { value: changed ? next : value, changed };
}

/** Accounts to report: every ID now stored, with the time it was first stored. */
export function toReport(ids, seen, nowIso) {
  return [...ids].sort().map((accountId) => ({ accountId, updatedAt: seen[accountId] ?? nowIso }));
}
