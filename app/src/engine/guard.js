// Second-reason guard. A refusal can have two reasons: one in a field (which
// the changed rule may clear) and one only in free text (alcohol on the bill,
// a personal item). The guard reads the decline note of every request that
// would enter the batch and holds it for a person when the note gives a reason
// other than the rule the fields explain.
//
// It can only move a row from "Now a yes" to "Needs a person". It can never
// put a row into the batch. Free text never adds a request.
//
// The lexicon below was written in DESIGN.md section 6.5 before the guard was
// run on the sample desk. Desks can add their own terms in config.
// One change from that section, made before the first run: the other-reason
// test comes before the "explains a field rule" test, so a sentence that names
// both ("over the limit and includes wine") is held rather than dropped.

// Sentences that explain a field rule the request breaks, by failure code.
const EXPLAINS = {
  over_limit: /\b(cap|caps|limit|limits|above|over|exceeds?|exceeding|maximum)\b|\$\s?\d/i,
  no_limit: /\b(no limit|not covered|category)\b/i,
  missing_receipt: /\breceipts?\b/i,
  late: /\b(days?|late|window|deadline|submitted|after the)\b/i,
  missing_reference: /\b(pre-?approv\w*|reference|PA)\b/i,
  missing_field: /\b(missing|empty|blank)\b/i,
  // Rules of a desk's own (policy.field_rules): the generic words here, plus
  // the words of the rule's own name, checked in explainsRule below.
  over_max: /\b(cap|caps|limit|limits|above|over|exceeds?|exceeding|maximum|max|more than|too (many|much|long|high)|at most)\b/i,
  under_min: /\b(minimum|min|at least|under|below|less than|fewer than|too (few|short|soon|new|low|young)|not (yet|enough|old enough)|short of)\b/i,
};

// The words of a field rule's name ("Device age" -> device, age), so a note
// that says "the device is too new" or "device age" explains the rule.
const STOP = new Set(['the', 'and', 'for', 'per', 'from', 'with', 'days', 'day', 'since', 'before', 'after']);
const nameWords = new Map();
function namePattern(label) {
  if (!nameWords.has(label)) {
    const words = String(label ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
    nameWords.set(label, words.length ? new RegExp(`\\b(${words.map((w) => `${w}s?`).join('|')})\\b`, 'i') : null);
  }
  return nameWords.get(label);
}

function explainsRule(f, s) {
  if (EXPLAINS[f.code]?.test(s)) return true;
  if (f.rule !== 'field_rule') return false;
  return Boolean(namePattern(f.label)?.test(s));
}

// Courtesy and procedure sentences that carry no reason.
const COURTESY = /\b(please|resubmit|thanks|thank you|let us know|reach out|happy to help)\b/i;

// Reasons other than a field rule.
// The second line was added on 9 Dec 2026, after the first blind round
// (evidence/spikes/GUARD-BLIND.md): every note it missed said the cost was
// paid another way, or named drinks or bar charges. The third line was added
// after the second blind round, from its misses.
const OTHER_REASON = new RegExp('\\b(' + [
  'alcohol\\w*|wine|beer|spirits|bar tab|personal|private|upgrade\\w*|business class|first class|premium|duplicate|already (paid|claimed|reimbursed)|not reimbursable|not a business|gift|family|spouse|entertainment|fine|penalty|tip over',
  'drinks?|cocktails?|bar (bill|charges?)|corporate card|corp card|company (card|amex|credit card)|p-?card|amex|direct(ly)? billed|billed (directly )?to the company|(client|customer|vendor|host) (paid|covered|picked up|settled)|paid by the (client|customer|vendor)|picked up (the|this) (bill|tab|cost)|already (settled|charged|covered|on the)|pay(ing)? twice|paid twice|double payment',
  'wines|beers|booze|liquor|bar (items?|drinks)|billed direct\w*|direct bill\w*|footed|(booked|flew|flown|seat) (in )?business|business (seat|fare|cabin)',
].join('|') + ')\\b', 'i');

// A sentence that only refuses, with no reason in it ("Can't approve as is,
// sorry."), says nothing beyond the field reasons. Added after the second
// blind round, where two clean notes were held for it.
const BARE_REFUSAL = /^(so |sorry,? )?(i |we )?(can't|cannot|can not|won't|unable to) (approve|accept|reimburse|process)( (this|it|this one|as is|this as is))?( for now| at this time)?[,.!]?( sorry[.!]?)?$/i;

// Words that say "this is a reason to refuse".
const REFUSAL_CUE = /\b(not|isn't|cannot|can't|no longer|outside (the )?policy|won't|unable)\b/i;

// Splits a note into sentences without breaking amounts like $640.00.
export function sentences(note) {
  if (!note) return [];
  return String(note)
    .replace(/\r/g, '')
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param note    the decline note (public agent comments up to the refusal)
 * @param before  failures(request, oldPolicy): the field reasons on record
 * @param extraTerms  desk-specific other-reason words from config
 * @returns { hold, hits: [{ sentence, kind: 'other_reason' | 'unclear' }] }
 */
export function checkNote(note, before, extraTerms = []) {
  // Desk words match the start of a word, so "contractor" also finds "contractors".
  const terms = extraTerms.map((t) => String(t).trim()).filter(Boolean);
  const extra = terms.length
    ? new RegExp(`\\b(${terms.map(escapeRe).join('|')})`, 'i')
    : null;
  const hits = [];
  for (const s of sentences(note)) {
    const stripped = s.replace(/^declined:?\s*/i, '');
    if (!stripped) continue;
    const other = OTHER_REASON.test(stripped) || (extra && extra.test(stripped));
    if (other) { hits.push({ sentence: s, kind: 'other_reason' }); continue; }
    const explains = before.some((f) => explainsRule(f, stripped));
    if (explains) continue;
    if (COURTESY.test(stripped) || BARE_REFUSAL.test(stripped)) continue;
    if (REFUSAL_CUE.test(stripped)) hits.push({ sentence: s, kind: 'unclear' });
  }
  return { hold: hits.some((h) => h.kind === 'other_reason'), hits };
}

// The reason shown on a held row.
export function holdReason(hits) {
  const first = hits.find((h) => h.kind === 'other_reason') ?? hits[0];
  return `held for a person: the decline note also says "${first.sentence}"`;
}
