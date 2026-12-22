// Reversal detection and note capture rules (pure). DESIGN.md 7.1, 7.2, 14.3.

/** Plain text from Atlassian Document Format (or a plain string). */
export function adfText(body) {
  if (body == null) return '';
  if (typeof body === 'string') return body;
  const out = [];
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'text') out.push(n.text ?? '');
    if (n.type === 'hardBreak') out.push('\n');
    (n.content ?? []).forEach(walk);
    if (['paragraph', 'heading', 'listItem', 'blockquote'].includes(n.type)) out.push('\n');
  };
  walk(body);
  return out.join('').replace(/\n{2,}/g, '\n').trim();
}

/**
 * Is this status change a reversal of a refusal?
 * @param change   { from, to } status names
 * @param statuses { refused: string[], approved: string[], redress?: string }
 * @param history  status names the request has had before this change, oldest first
 * @returns { reversal: boolean, why: string }
 */
export function classifyChange({ from, to }, statuses, history = []) {
  if (!statuses.approved.includes(to)) return { reversal: false, why: `not an approval (to ${to})` };
  if (statuses.refused.includes(from)) return { reversal: true, why: `${from} to ${to}` };
  if (statuses.redress && from === statuses.redress) {
    return history.some((s) => statuses.refused.includes(s))
      ? { reversal: true, why: `${from} to ${to}, refused earlier` }
      : { reversal: false, why: `${from} to ${to}, never refused` };
  }
  return { reversal: false, why: `approved from ${from}, not from a refusal` };
}

const WINDOW_MS = 15 * 60 * 1000;

/**
 * The approver's reversal note: their comments within 15 minutes of the
 * reversal, newest first, joined. Comments: { authorId, created (ISO), text }.
 */
export function pickApproverNote(comments, actorId, atIso) {
  const at = Date.parse(atIso);
  const mine = comments
    .filter((c) => c.authorId === actorId && Math.abs(Date.parse(c.created) - at) <= WINDOW_MS && c.text.trim())
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  return mine.length ? mine.map((c) => c.text.trim()).join('\n') : null;
}

/**
 * The original decline note: the earliest public comment by someone other
 * than the requester, made before the reversal.
 */
export function pickDeclineNote(comments, requesterId, beforeIso) {
  const before = Date.parse(beforeIso);
  const c = comments
    .filter((x) => x.public && x.authorId !== requesterId && Date.parse(x.created) < before && x.text.trim())
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created))[0];
  return c ? c.text.trim() : null;
}

/** Removes contact details and long numbers before text goes to a model. */
export function redact(text) {
  return String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (/^\d{4}-\d{2}-\d{2}$/.test(m.trim()) ? m : '[number]'));
}

/** Strips code fences and parses JSON; throws with a readable message. */
export function parseModelJson(text) {
  const s = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The answer has no JSON object.');
  return JSON.parse(s.slice(start, end + 1));
}
