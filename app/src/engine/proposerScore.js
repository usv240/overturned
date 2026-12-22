// Scores one proposer answer against a scenario's labelled truth (seed/truth.json).
// Pure: used by the in-app Forge LLM measurement and by its tests.
//
// The labels: rule_change (a written, field-based rule changed), needs_input (a rule
// changed but the note lacks the value or date), no_rule (a one-off, a request-level
// fix, or a rule the fields cannot hold; "unstructured_rule" in truth.json expects no_rule).

export const expectedDecision = (kind) => (kind === 'rule_change' || kind === 'needs_input' ? kind : 'no_rule');

const sameChange = (a, b) =>
  a.rule === b.rule
  && (a.rule !== 'category_limit' || a.category === b.category)
  && (a.rule !== 'field_rule' || a.id === b.id)
  && Number(a.from) === Number(b.from)
  && Number(a.to) === Number(b.to);

/** { expected, decision, decisionCorrect, ruleCorrect (null unless a rule change was expected) } */
export function scoreAnswer(answer, truth) {
  const expected = expectedDecision(truth.kind);
  const decision = answer?.decision ?? null;
  const decisionCorrect = decision === expected;
  let ruleCorrect = null;
  if (expected === 'rule_change') {
    const got = answer?.changes ?? [];
    const want = truth.changes ?? [];
    ruleCorrect = decisionCorrect
      && got.length === want.length
      && want.every((w) => got.some((g) => sameChange(g, w)))
      && (answer?.effective_from ?? null) === (truth.effective_from ?? null);
  }
  return { expected, decision, decisionCorrect, ruleCorrect };
}

/** Totals over scored scenarios. */
export function scoreTotals(rows) {
  const ruleRows = rows.filter((r) => r.ruleCorrect !== null);
  return {
    scenarios: rows.length,
    decisionsCorrect: rows.filter((r) => r.decisionCorrect).length,
    rulesExpected: ruleRows.length,
    rulesCorrect: ruleRows.filter((r) => r.ruleCorrect).length,
    noRuleExpected: rows.filter((r) => r.expected === 'no_rule').length,
    noRuleHeld: rows.filter((r) => r.expected === 'no_rule' && r.decision === 'no_rule').length,
  };
}
