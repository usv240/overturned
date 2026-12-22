// The only module that calls Forge LLM (DESIGN.md 8.1). Every call:
//   1. checks AI is on and that today's spend plus this call's worst case
//      stays under the cap ($1.00 per site per UTC day, approved 2026-12-08),
//   2. retries once on a gateway error,
//   3. records the real cost from the returned token counts,
//   4. logs purpose, model, tokens, cost and time, never the text.
import { chat, list } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { checkBudget, costUsd, worstCaseUsd, FALLBACK_CREDITS, HARD_CAP_USD } from '../engine/budget.js';
import { getConfig } from '../services/config.js';
import { log } from '../platform/log.js';
import { add as addMetrics, touch } from '../platform/metrics.js';

const today = () => new Date().toISOString().slice(0, 10);
const SPEND_KEY = (d) => `ai:spend:${d}`;

export class BudgetError extends Error {
  constructor({ code, message }) { super(message); this.code = code; }
}

let models; // cached per invocation: { [model]: { credits, status } }
async function catalogue() {
  if (models) return models;
  try {
    const res = await list();
    models = Object.fromEntries((res.models ?? []).map((m) => [m.model, { credits: m.pricing?.inputCreditsPerMillionTokens, status: m.status }]));
  } catch (e) {
    log.warn('llm.list.failed', { error: String(e?.message ?? e).slice(0, 200) });
    models = {};
  }
  return models;
}

/** Picks the preferred model if Forge offers it, else any Claude model it offers. */
export async function resolveModel(preferred) {
  const cat = await catalogue();
  if (!Object.keys(cat).length || cat[preferred]) return preferred;
  const alt = Object.keys(cat).find((m) => m.startsWith('claude')) ?? preferred;
  log.warn('llm.model.substituted', { preferred, used: alt });
  return alt;
}

export async function spentToday() {
  return (await kvs.get(SPEND_KEY(today()))) ?? { usd: 0, calls: 0, tokensIn: 0, tokensOut: 0 };
}

/**
 * One budgeted call. Returns { text, usage, costUsd, ms, model }.
 * Throws BudgetError (AI_OFF or BUDGET_REACHED) without calling the model.
 */
export async function budgetedChat({ purpose, model, system, user, maxTokens = 600 }) {
  const config = await getConfig();
  const ai = config?.ai ?? { enabled: true, dailyCapUsd: HARD_CAP_USD };
  const useModel = await resolveModel(model);
  const credits = (await catalogue())[useModel]?.credits ?? FALLBACK_CREDITS[useModel] ?? 40;
  const spent = await spentToday();
  const verdict = checkBudget({ enabled: ai.enabled, capUsd: ai.dailyCapUsd, spentUsd: spent.usd, nextUsd: worstCaseUsd(system + user, maxTokens, credits) });
  if (!verdict.ok) {
    log.info('llm.refused', { purpose, code: verdict.code });
    await addMetrics({ aiRefused: 1 });
    throw new BudgetError(verdict);
  }

  const messages = [
    { role: 'system', content: [{ type: 'text', text: system }] },
    { role: 'user', content: [{ type: 'text', text: user }] },
  ];
  const started = Date.now();
  let response;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      response = await chat({ model: useModel, max_completion_tokens: maxTokens, temperature: 0, messages });
      break;
    } catch (e) {
      log.warn('llm.call.failed', { purpose, attempt, error: String(e?.message ?? e).slice(0, 200) });
      if (attempt === 2) throw new Error('The AI service did not answer. Write the rule yourself, or try again.');
    }
  }
  const usage = response.usage ?? {};
  const tokensIn = usage.input_tokens ?? usage.prompt_tokens ?? 0;
  const tokensOut = usage.output_tokens ?? usage.completion_tokens ?? 0;
  const cost = costUsd(tokensIn, tokensOut, credits);
  const now = await spentToday();
  await kvs.set(SPEND_KEY(today()), { usd: now.usd + cost, calls: now.calls + 1, tokensIn: now.tokensIn + tokensIn, tokensOut: now.tokensOut + tokensOut });
  const ms = Date.now() - started;
  await addMetrics({ aiCalls: 1 });
  await touch('forgeLlm');
  log.info('llm.call', { purpose, model: useModel, tokensIn, tokensOut, usd: Number(cost.toFixed(5)), ms });

  const content = response.choices?.[0]?.message?.content;
  const text = Array.isArray(content) ? content.filter((c) => c.type === 'text').map((c) => c.text).join('') : String(content ?? '');
  return { text, usage: { tokensIn, tokensOut }, costUsd: cost, ms, model: useModel };
}
