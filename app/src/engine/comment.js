// The customer comment posted when a request is reopened, and the fingerprint
// of an approved list (DESIGN.md 7.6). Pure: shared with the Custom UI preview.

export const DEFAULT_COMMENT = 'Your request {key} has been reopened under the updated policy: {change}, effective {effectiveFrom}. The team that handles your request will complete it. You do not need to do anything.';

// Customer copy never says these (DESIGN.md 12.10, 16.4).
export const BANNED_CUSTOMER_WORDS = /\b(wrong|error|errors|mistake|mistakes|sorry)\b/i;

const dateWords = (iso) => {
  if (!iso) return 'now';
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** The comment for one request, from the desk's template (variables in braces). */
export function commentText(template, { key, change, effectiveFrom }) {
  return (template || DEFAULT_COMMENT)
    .replaceAll('{key}', key)
    .replaceAll('{change}', change)
    .replaceAll('{effectiveFrom}', dateWords(effectiveFrom));
}

/** A short, stable fingerprint of the frozen owed list (order does not matter). */
export function listHash(keys) {
  let h = 2166136261;
  for (const c of [...keys].sort().join(',')) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
