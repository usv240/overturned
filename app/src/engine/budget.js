// Forge LLM spending guard (pure). DESIGN.md 8.1.
//
// Forge converts tokens to credits at a per-model rate (credits per million
// tokens, from list()), then bills $0.10 per input credit and $0.50 per output
// credit. Sonnet 5.5 is 20 credits per million ($2 in, $10 out per million
// tokens); Haiku 5.5 is 5 ($0.50 in, $2.50 out).
//
// The builder approved a cap of $1.00 per site per UTC day on 2026-12-08.
// A call is refused before it is made if its worst case would pass the cap.

export const USD_PER_INPUT_CREDIT = 0.1;
export const USD_PER_OUTPUT_CREDIT = 0.5;
export const FALLBACK_CREDITS = { 'claude-haiku-5-5': 5, 'claude-sonnet-5-5': 20, 'claude-opus-5-5': 40 };
export const HARD_CAP_USD = 1.0; // the approved ceiling; config can lower it, never raise it

/** Characters / 4, rounded up: the estimate used before a call. */
export const estimateTokens = (text) => Math.ceil(String(text ?? '').length / 4);

export const costUsd = (inputTokens, outputTokens, creditsPerMillion) =>
  (inputTokens / 1e6) * creditsPerMillion * USD_PER_INPUT_CREDIT
  + (outputTokens / 1e6) * creditsPerMillion * USD_PER_OUTPUT_CREDIT;

export const worstCaseUsd = (promptText, maxOutputTokens, creditsPerMillion) =>
  costUsd(estimateTokens(promptText), maxOutputTokens, creditsPerMillion);

/**
 * @returns { ok: true } or { ok: false, code: 'AI_OFF' | 'BUDGET_REACHED', message }
 */
export function checkBudget({ enabled, capUsd, spentUsd, nextUsd }) {
  if (!enabled) return { ok: false, code: 'AI_OFF', message: 'AI is turned off for this site. A person writes the rule instead.' };
  const cap = Math.min(Number(capUsd ?? HARD_CAP_USD), HARD_CAP_USD);
  if (spentUsd + nextUsd > cap) {
    return {
      ok: false,
      code: 'BUDGET_REACHED',
      message: `Today's AI limit for this site is reached ($${spentUsd.toFixed(2)} of $${cap.toFixed(2)}). Write the rule yourself, or try again tomorrow.`,
    };
  }
  return { ok: true };
}
