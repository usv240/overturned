// Forge entry points for the action modules. Rovo chat and the rovo:mcp server
// both call these. Each one hands its inputs to the shared handler in tools.js.
//
// Rovo passes the inputs at the top level of the payload, plus a `context`
// object (for example the Jira issue the person has open). The account id is
// read from the invocation context, never from the inputs.
import { log } from '../platform/log.js';
import { runTool } from './tools.js';

function accountOf(payload, context) {
  return context?.principal?.accountId ?? payload?.context?.accountId ?? null;
}

function make(name) {
  return async (payload = {}, context = {}) => {
    const { context: pctx, ...inputs } = payload;
    // Rovo chat sends the agent's id; an external MCP client does not.
    const via = pctx?.agentId ? 'rovo' : 'mcp';
    log.info('tool.invoked', { tool: name, via, contextKeys: Object.keys(pctx ?? {}).slice(0, 12) });
    const issueKey = pctx?.jira?.issueKey ?? pctx?.jira?.issue?.key ?? null;
    const out = await runTool(name, inputs, { accountId: accountOf(payload, context), issueKey, via });
    // Rovo reads the returned object. A failure is returned, not thrown, so the
    // agent can tell the person what to do next (for example: run Setup).
    return out.ok ? out.result : { error: out.error };
  };
}

export const actionFindRefused = make('find-refused-on-rule');
export const actionPreview = make('preview-redecision');
export const actionGetBatch = make('get-batch');
export const actionExplain = make('explain-request');
export const actionSummary = make('remediation-summary');
export const actionHearingNote = make('record-hearing-note');
export const actionProposeRule = make('propose-rule');
