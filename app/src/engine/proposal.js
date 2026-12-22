// The rule proposer's contract: the prompt the model gets, and the code that
// checks its answer before anything else happens. The model never acts; it
// only proposes, and this check can turn a proposal down.
import { RULE_KEYS, applyChanges, failures, currentValue } from './policy.js';
import { isIsoDate } from './format.js';

export const PROPOSER_PROMPT_VERSION = 'v2 2026-12-08';

export const PROPOSER_SYSTEM_PROMPT = `You read one reversed refusal on a finance expense desk and decide whether it reveals a change to a written, field-based rule.

You get: the field schema, the current structured policy, the reversed request's fields, its original decline note, and the approver's reversal note.

Answer with JSON only, in exactly this shape:
{
  "decision": "rule_change" | "no_rule" | "needs_input",
  "changes": [ { "rule": <one of the rule keys>, "category": <only for category_limit>, "from": <current value>, "to": <new value> } ],
  "effective_from": "YYYY-MM-DD" or null,
  "why": "<one sentence, quoting the approver's words that support the decision>",
  "question": "<only for needs_input: the single question a person must answer>"
}

Rules for deciding:
- "rule_change" only when the approver's note states or clearly implies that a written policy value changed or was out of date, AND the change is expressible as one of the rule keys with a concrete new value stated in the note.
- "needs_input" when the note says a field-based rule changed but does not give the new value or the date it applies from. Never guess a number. Never use the reversed request's own amount as the new limit.
- "no_rule" for a one-off exception, a mistake on this one request, a request filed under the wrong category, a reason with no rule stated, or a change to a rule that no field can express (for example about alcohol, seat class or what the item is). Say which in "why".
- "from" must equal the current policy value. "effective_from" is the date the approver says the new value applies from; null if none is stated.
- Do not add changes the note does not support.`;

// Added to the system prompt only when the desk has rules of its own
// (policy.field_rules), so the prompt measured on the sample desk is unchanged.
export const FIELD_RULE_ADDENDUM = `

This desk also has rules of its own, listed in current_policy.field_rules. Each has an id, a label, the field it reads (or "days" between two date fields), "op" ("max": the value must be at most the limit; "min": at least the limit) and a "limit".
- To change one, use { "rule": "field_rule", "id": <its id>, "from": <its current limit>, "to": <new limit> }. Leave "category" out.
- The same rules for deciding apply: only a limit the approver states, never the reversed request's own value unless the note says that value is the new limit.`;

/** The system prompt for a policy: the measured prompt, plus field rules when the desk has them. */
export const proposerSystemPrompt = (policy) => (policy?.field_rules?.length ? PROPOSER_SYSTEM_PROMPT + FIELD_RULE_ADDENDUM : PROPOSER_SYSTEM_PROMPT);

// Builds the user message for one reversal.
export function proposerInput({ schema, policy, request, declineNote, approverNote, reversedOn }) {
  return JSON.stringify({
    rule_keys: RULE_KEYS,
    field_schema: schema,
    current_policy: policy,
    reversed_request: request,
    original_decline_note: declineNote,
    approver_reversal_note: approverNote,
    reversed_on: reversedOn,
  }, null, 1);
}

// Checks a proposal against the schema and the reversed request. Returns
// { ok: true, proposal } or { ok: false, problem }.
// Reads numbers written as "$750", "750.00" or "1,500".
export const toNumber = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[$,\s]/g, '')));

const MAX_CHANGES = 3;

/**
 * @param proposal  the model's (or a person's) answer
 * @param ctx       { policy, request, reversedOn? }
 * @returns { ok: true, proposal } with numbers normalised, or { ok: false, problem }
 */
export function checkProposal(proposal, { policy, request, reversedOn }) {
  if (!proposal || !['rule_change', 'no_rule', 'needs_input'].includes(proposal.decision)) {
    return { ok: false, problem: 'The answer is not in the expected shape.' };
  }
  if (proposal.decision === 'needs_input' && !String(proposal.question ?? '').trim()) {
    return { ok: false, problem: 'The answer asks for input but gives no question.' };
  }
  if (proposal.decision !== 'rule_change') return { ok: true, proposal };

  const raw = proposal.changes ?? [];
  if (raw.length === 0) return { ok: false, problem: 'A rule change with no changes listed.' };
  if (raw.length > MAX_CHANGES) return { ok: false, problem: `A reversal can change at most ${MAX_CHANGES} rules; this answer lists ${raw.length}.` };

  const changes = raw.map((c) => ({ ...c, from: toNumber(c.from), to: toNumber(c.to) }));
  const seen = new Set();
  for (const c of changes) {
    if (!RULE_KEYS.includes(c.rule)) return { ok: false, problem: `Unknown rule "${c.rule}".` };
    const which = c.rule === 'field_rule' ? c.id : c.category;
    const id = `${c.rule}|${which ?? ''}`;
    if (seen.has(id)) return { ok: false, problem: `The same rule is changed twice (${c.rule}${which ? `, ${which}` : ''}).` };
    seen.add(id);
    const current = currentValue(policy, c);
    if (current === undefined) return { ok: false, problem: c.rule === 'field_rule' ? `This desk has no rule of its own with the id "${c.id ?? ''}".` : `No current value for ${c.rule} ${c.category ?? ''}.` };
    if (c.from !== Number(current)) {
      return { ok: false, problem: `The proposal says the old value was ${c.from}, but the policy says ${current}.` };
    }
    if (!Number.isFinite(c.to) || c.to < 0) return { ok: false, problem: `The new value for ${c.rule} is not a valid number.` };
    if (c.to === c.from) return { ok: false, problem: `The new value for ${c.rule} is the same as the old one.` };
  }
  const eff = proposal.effective_from ?? null;
  if (eff !== null && !isIsoDate(eff)) {
    return { ok: false, problem: 'The effective date is not a date in the form YYYY-MM-DD.' };
  }
  if (eff && reversedOn && eff > reversedOn) {
    return { ok: false, problem: `The change applies from ${eff}, after the reversal on ${reversedOn}.` };
  }
  // The reversed request must have failed the old policy, and pass under the
  // proposed one; otherwise the proposal does not explain the reversal.
  if (failures(request, policy).length === 0) {
    return { ok: false, problem: 'The reversed request already met the current policy, so a rule change does not explain the reversal.' };
  }
  const stillFails = failures(request, applyChanges(policy, changes));
  if (stillFails.length > 0) {
    return { ok: false, problem: `Under the proposed rule the reversed request still fails: ${stillFails.map((f) => f.reason).join('; ')}.` };
  }
  return { ok: true, proposal: { ...proposal, changes, effective_from: eff } };
}

/**
 * The "Checked by code" list on the rule card (DESIGN.md 12.3). Each line says
 * passed, or the problem in plain words. Only for rule_change proposals.
 * @returns [{ id, label, ok, detail }]
 */
export function proposalChecks(proposal, { policy, request, reversedOn }) {
  const changes = (proposal?.changes ?? []).map((c) => ({ ...c, from: toNumber(c.from), to: toNumber(c.to) }));
  const out = [];
  const mismatched = changes.find((c) => Number(currentValue(policy, c)) !== c.from);
  out.push({
    id: 'from',
    label: 'The old value matches the current policy',
    ok: !mismatched && changes.length > 0,
    detail: mismatched ? `The policy says ${currentValue(policy, mismatched)}, not ${mismatched.from}.` : null,
  });
  const failedBefore = failures(request, policy).length > 0;
  const stillFails = changes.length ? failures(request, applyChanges(policy, changes)) : [];
  out.push({
    id: 'explains',
    label: 'The reversed request passes under the new rule',
    ok: failedBefore && stillFails.length === 0 && changes.length > 0,
    detail: !failedBefore ? 'It already met the current policy.'
      : stillFails.length ? `It still fails: ${stillFails.map((f) => f.reason).join('; ')}.` : null,
  });
  const eff = proposal?.effective_from ?? null;
  out.push({
    id: 'date',
    label: 'The effective date is not after the reversal',
    ok: !eff || !reversedOn || (isIsoDate(eff) && eff <= reversedOn),
    detail: eff && reversedOn && eff > reversedOn ? `${eff} is after the reversal on ${reversedOn}.` : (eff ? null : 'No date given: the change applies to every earlier request.'),
  });
  return out;
}
