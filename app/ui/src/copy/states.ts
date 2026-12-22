// Words for reversal states, used by every screen (DESIGN.md 12.5: words of the trade).
import type { ReversalState } from '../types';

export const STATE: Record<ReversalState, { label: string; tone: 'success' | 'warning' | 'neutral' | 'inprogress' | 'removed'; line: string }> = {
  detected: { label: 'Reading the note', tone: 'inprogress', line: 'Overturned is reading the approver\'s note.' },
  proposing: { label: 'Proposing a rule', tone: 'inprogress', line: 'Overturned is turning the note into a rule change.' },
  proposed: { label: 'Rule to confirm', tone: 'warning', line: 'A rule change is proposed. Confirm it, edit it, or say it is not a rule change.' },
  needs_input: { label: 'Needs an answer', tone: 'warning', line: 'The note says a rule changed but not to what. Answer one question.' },
  needs_note: { label: 'Needs a note', tone: 'warning', line: 'No reversal note was found. Add one sentence about why it was reversed.' },
  awaiting_rule: { label: 'Write the rule', tone: 'warning', line: 'Write the rule change yourself.' },
  failed_check: { label: 'Check did not pass', tone: 'warning', line: 'The proposed rule does not explain the reversal. Edit it.' },
  no_rule: { label: 'Not a rule change', tone: 'neutral', line: 'The note describes a one-off decision, so nothing else is reopened.' },
  confirmed: { label: 'Rule confirmed', tone: 'success', line: 'The rule is confirmed. The batch of earlier requests is next.' },
  applied: { label: 'Batch applied', tone: 'success', line: 'The rule is confirmed and its batch is applied.' },
  dismissed: { label: 'Closed', tone: 'neutral', line: 'A person closed this reversal.' },
};

export const RULE_NAMES: Record<string, string> = {
  category_limit: 'Category limit',
  receipt_required_over: 'Receipt threshold',
  submission_window_days: 'Submission window (days)',
  training_preapproval_over: 'Training pre-approval threshold',
};

// The rules a change can name on a desk: the four built-in kinds, then the
// desk's own rules as "field_rule:<id>".
type OwnRule = { id: string; label: string; op: 'min' | 'max'; category?: string };
export function ruleOptions(policy: { field_rules?: OwnRule[]; [k: string]: unknown } | null | undefined): [string, string][] {
  return [
    ...Object.entries(RULE_NAMES),
    ...(policy?.field_rules ?? []).map((fr): [string, string] => [`field_rule:${fr.id}`, `${fr.label}${fr.category ? ` (${fr.category})` : ''}, ${fr.op === 'max' ? 'at most' : 'at least'}`]),
  ];
}

/** "field_rule:device_age" -> { rule: 'field_rule', id: 'device_age' }; built-in ids pass through. */
export const splitRule = (v: string): { rule: string; id?: string } => (v.startsWith('field_rule:') ? { rule: 'field_rule', id: v.slice(11) } : { rule: v });
