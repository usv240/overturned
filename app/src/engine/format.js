// Small formatting helpers shared by the engine, the app and the public site.
// Pure functions only.

// Formatters are built once. Number.prototype.toLocaleString builds a new
// formatter on every call, which took most of the engine's time on a 100k-row desk.
const CENTS = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WHOLE = new Intl.NumberFormat('en-US');

export const usd = (n) => `$${CENTS.format(Number(n))}`;

// Whole-dollar form for rule values ("$500"), two decimals for amounts on requests.
export const usdRule = (n) => (Number.isInteger(Number(n))
  ? `$${WHOLE.format(Number(n))}`
  : usd(n));

const DAY_MS = 24 * 60 * 60 * 1000;

export const daysBetween = (fromIso, toIso) =>
  Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS);

export const isIsoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-09-01" -> "1 Sep 2026"
export const dateWords = (iso) => {
  if (!isIsoDate(iso)) return String(iso ?? '');
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
