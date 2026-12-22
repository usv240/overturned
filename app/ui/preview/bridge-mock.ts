// A stand-in for @forge/bridge, used only by the local preview (vite.preview.config.ts).
// It lets every screen be drawn outside Jira, so axe, dark mode and phone widths
// can be checked in a normal browser. Batches are made by the real engine from
// the quick sample desk, so rows and reasons are the ones the app shows.
//
// URL parameters:
//   tab=home|reversals|records|evidence|developers|health|setup   which screen
//   theme=dark                                                     dark tokens
//   state=loading|error|empty                                      force a state for every resolver
//   axe=1                                                          run axe-core after 3 s; results in window.__axe
import { setGlobalTheme } from '@atlaskit/tokens/set-global-theme';
// @ts-expect-error plain JS engine shared with the backend
import { redecideLanes } from '../../src/engine/redecide.js';
// @ts-expect-error plain JS engine shared with the backend
import { describeChange } from '../../src/engine/policy.js';
import desk from '../../src/seed/quickDesk.json';
import truth from '../../src/seed/quickTruth.json';
import scenarios from '../../src/seed/scenarios.json';

const params = new URLSearchParams(location.search);
const STATE = params.get('state');
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();

type Row = Record<string, unknown> & { key: string };
const site = (k: string) => `OVT-${Number(k.split('-')[1]) % 240 || 240}`;
const reqs = (desk.requests as Row[]);

function batch(id: string, sid: 'S1' | 'S3', state: string) {
  const t = (truth as Record<string, { changes: unknown[]; effective_from: string; reversed_request: string }>)[sid];
  const s = (scenarios as { id: string; reversed_on: string }[]).find((x) => x.id === sid)!;
  const res = redecideLanes(reqs, desk.policy_v1, { changes: t.changes, effective_from: t.effective_from },
    { key: t.reversed_request, reversed_on: s.reversed_on }, { guard: true, holdUnclear: true });
  const byKey = new Map(reqs.map((r) => [r.key, r]));
  const rows = res.rows.map((row: { key: string; lane: string; code: string; reason: string; before: { reason: string }[]; after?: { reason: string }[]; guard?: unknown }) => {
    const r = byKey.get(row.key)!;
    return {
      key: site(row.key), summary: `${r.category}: ${r.description}`, requesterName: r.requester, category: r.category, amount: r.amount,
      submitted: r.submitted, expenseDate: r.expense_date, lane: row.lane, code: row.code, reason: row.reason,
      before: row.before.map((x) => x.reason), after: (row.after ?? []).map((x) => x.reason), guard: row.guard ?? null,
      declineNote: row.lane === 'owed' || row.lane === 'held' ? (r.decline_note as string) || null : null,
      ...(state === 'applied' && row.lane === 'owed' ? { apply: { state: 'done', commentId: String(10400 + Number(row.key.split('-')[1])) } } : {}),
    };
  });
  const owed = res.counts.owed;
  return {
    id, reversalId: `rev-${sid}`, reversedKey: site(t.reversed_request), state, counts: res.counts, rows,
    change: (t.changes as { rule: string }[]).map((c) => describeChange(c, desk.policy_v1)).join('; '), effectiveFrom: t.effective_from,
    builtAt: ago(300), buildMs: 4200, read: { refused: 118, approved: 92 }, jiraCalls: 61,
    ...(state === 'applied' ? { approvedAt: ago(240), approvedBy: 'acc-1', finishedAt: ago(239), applyMs: 13500, applied: { done: owed, skipped: 0, failed: 0, total: owed }, frozen: { keys: [], hash: '04239acc' } } : {}),
    policyVersionBefore: 1, policyVersionAfter: 2,
    hearing: state === 'applied' ? [{ at: ago(250), source: 'rovo', stance: 'conclusion', text: 'Approve as it stands. Every row meets the $750 limit and was submitted after 1 Sep 2026.', suggestedHolds: [] }] : [],
  };
}

const B2 = batch('B-2', 'S1', 'applied');
const B1 = batch('B-1', 'S3', 'ready');

const reversal = (id: string, sid: 'S1' | 'S3', state: string, batchId: string | null) => {
  const t = (truth as Record<string, { changes: { rule: string; category?: string; from: number; to: number }[]; effective_from: string; reversed_request: string }>)[sid];
  const s = (scenarios as { id: string; reversed_on: string; approver_note: string }[]).find((x) => x.id === sid)!;
  const r = reqs.find((x) => x.key === t.reversed_request)!;
  return {
    id, issueKey: site(t.reversed_request), summary: `${r.category}: ${r.description}`, state, via: 'scenario', scenarioId: sid,
    detectedAt: ago(300), reversedOn: s.reversed_on, fromStatus: 'Declined', toStatus: 'Approved',
    note: s.approver_note, declineNote: (r.decline_note as string) ?? null, question: null, problem: null, aiBlocked: null,
    ai: { model: 'claude-sonnet-5-5', costUsd: 0.0041, ms: 2900 }, proposalSource: 'model',
    proposal: { decision: 'rule_change', why: 'The note names the policy and the new limit.', effectiveFrom: t.effective_from,
      changes: t.changes.map((c) => ({ ...c, text: describeChange(c, desk.policy_v1) })) },
    change: t.changes.map((c) => describeChange(c, desk.policy_v1)).join('; '),
    checks: [
      { id: 'old', label: 'The old value matches the policy', ok: true, detail: null },
      { id: 'passes', label: 'The reversed request passes under the new rule', ok: true, detail: null },
      { id: 'date', label: 'The date is not after the reversal', ok: true, detail: null },
    ],
    request: { key: site(t.reversed_request), category: r.category, amount: r.amount, expense_date: r.expense_date, submitted: r.submitted, receipt: r.receipt, preapproval_ref: r.preapproval_ref },
    history: [{ at: ago(300), state: 'detected', by: 'app' }, { at: ago(290), state: 'proposed', by: 'app' }],
    policyVersionAfter: 2, batchId,
  };
};
const R1 = reversal('rev-S1', 'S1', 'applied', 'B-2');
const R3 = reversal('rev-S3', 'S3', 'confirmed', 'B-1');

const STACK = ['customUi', 'forgeFunctions', 'forgeEvents', 'forgeQueue', 'forgeKvs', 'forgeLlm', 'jsm', 'jiraRest', 'rovoAgent', 'rovoActions'];

function data(name: string, payload: Record<string, unknown> = {}): unknown {
  const empty = STATE === 'empty';
  switch (name) {
    case 'home': return {
      isAdmin: true, config: { projectKey: 'OVT', sample: { seeded: !empty, preset: 'quick' } }, setup: null,
      scenarios: empty ? [] : (scenarios as { id: string; reversed_request: string; reversed_on: string; approver_note: string }[]).map((s, i) => ({
        id: s.id, reversedRequest: site(s.reversed_request), seedKey: s.reversed_request, reversedOn: s.reversed_on, note: s.approver_note, trick: i >= 4,
      })),
      waiting: empty ? [] : [{ id: 'rev-S3', issueKey: R3.issueKey, summary: R3.summary, change: R3.change, state: 'confirmed', owed: B1.counts.owed, held: B1.counts.held, detectedAt: ago(280) }],
      scenarioStates: empty ? {} : { S1: { key: R1.issueKey, reversalId: 'rev-S1', state: 'applied' }, S3: { key: R3.issueKey, reversalId: 'rev-S3', state: 'confirmed' } },
      aiSpend: { usd: 0.04, calls: 9 }, canBrowse: true,
      lastBatch: empty ? null : {
        id: B2.id, reversalId: 'rev-S1', change: B2.change, state: B2.state, owed: B2.counts.owed,
        reopened: B2.applied?.done ?? 0, total: B2.applied?.total ?? null, approvedAt: B2.approvedAt ?? null, finishedAt: B2.finishedAt ?? null,
      },
      lastUsed: empty ? {} : Object.fromEntries(STACK.map((k, i) => [k, ago(i * 7)])),
    };
    case 'reversals': return empty ? [] : [R3, R1];
    case 'reversal': return payload.id === 'rev-S1' ? R1 : R3;
    case 'batch': return payload.id === 'B-2' ? B2 : B1;
    case 'batches': return empty ? [] : [B2, B1].map(({ rows: _r, ...b }) => b);
    case 'canApprove': return { ok: true, missing: [] };
    case 'commentPreview': return { key: B1.rows[0]?.key, text: 'Good news: your request has been reopened under the updated policy (Home office equipment limit: $300 to $450). It is now in Redress review, and you will hear back here.' };
    case 'policy': return { version: 2, ...desk.policy_v1 };
    case 'setupStatus': return null;
    // Setup, "Use your own desk": an IT project with two extra fields, for looking at the form only.
    case 'ownDeskChoices': return [{ serviceDeskId: '9', projectId: '10090', projectKey: 'ITR', projectName: 'IT requests' }];
    case 'ownDeskSchema': return {
      projectKey: 'ITR', sampled: 25, statuses: ['Approved', 'Declined', 'Open', 'Redress review'],
      fields: [
        { id: 'customfield_10101', name: 'Request type', type: 'option', filled: 25 }, { id: 'customfield_10102', name: 'Cost', type: 'number', filled: 25 },
        { id: 'customfield_10103', name: 'Device age (months)', type: 'number', filled: 14 }, { id: 'customfield_10104', name: 'Security training date', type: 'date', filled: 11 },
        { id: 'created', name: 'Created (when the request was raised)', type: 'datetime', filled: 25 },
      ],
      guess: { fields: { category: 'customfield_10101', amount: 'customfield_10102', submitted: 'created', expense_date: null, receipt: null, preapproval_ref: null }, statuses: { refused: ['Declined'], approved: ['Approved'], redress: 'Redress review' }, values: { receiptYes: 'Yes' } },
    };
    case 'ownDeskPreview': return {
      problems: [], refusedCount: 198, approvedCount: 172, redress: { checked: true, reachable: true, from: 'Declined' }, current: null, guardTerms: null,
      summary: { read: 50, complete: 50, categories: [{ name: 'Laptop refresh', n: 24 }, { name: 'Admin access', n: 18 }, { name: 'Monitor', n: 5 }, { name: 'Software licence', n: 3 }], empty: { category: 0, amount: 0, submitted: 0 } },
      sample: [], extraFilled: Object.fromEntries(((payload.mapping as any)?.fields?.extra ?? []).map((id: string) => [id, id.endsWith('3') ? 23 : 17])),
    };
    case 'evidence': return { rerun: empty ? null : {
      id: 'R-1', state: 'done', projectKey: 'OVT', finishedAt: ago(30), ms: 5100, rowsRead: 240, notesRead: 78, jiraCalls: 81, allMatch: true,
      scenarios: [['S1', 19, 4], ['S2', 6, 1], ['S3', 34, 1], ['S4', 13, 0]].map(([id, n, h]) => ({ id, truthOwed: n, nowAYes: n, correct: n, held: h, extra: [], missed: [], precision: 1, recall: 1 })),
    } };
    case 'health': return {
      now: new Date(NOW).toISOString(), projectKey: 'OVT', lastEventAt: empty ? null : ago(240), jobsRunning: 0, failed24h: 0,
      spend: { usd: 0.04, calls: 9, capUsd: 1, aiEnabled: true },
      finding: { tone: 'good', text: 'Everything is running. No job failed in the last 24 hours.' },
      jobs: empty ? [] : [
        { id: 'rerun:R-1', kind: 'rerun', kindLabel: 'Evidence rerun', subject: 'R-1', state: 'done', progress: { done: 240, total: 240 }, startedAt: ago(30), finishedAt: ago(30), heartbeatAt: ago(30), jiraCalls: 81, retries429: 0, requeues: 0, runs: 1, error: null, retryable: false },
        { id: 'scan:S-1', kind: 'scan', kindLabel: 'Scale scan', subject: 'S-1', state: 'done', progress: { done: 50709, total: 50709 }, startedAt: ago(40), finishedAt: ago(37), heartbeatAt: ago(37), jiraCalls: 508, retries429: 0, requeues: 0, runs: 1, error: null, retryable: false },
      ],
      events: empty ? [] : [{ at: ago(240), key: 'OVT-233', from: 'Declined', to: 'Approved', via: 'event', decision: 'reversal' }],
      today: { jiraCalls: 1055, jira429: 0, jobRuns: 6, jobFailures: 0 },
      throughput: Array.from({ length: 7 }, (_, i) => ({ day: new Date(NOW - (6 - i) * 86400000).toISOString().slice(0, 10), scanRowsPerSec: i === 6 && !empty ? 266.4 : null, applyRowsPerMin: i === 6 && !empty ? 84.4 : null, rate429: null })),
      selfcheck: empty ? null : { at: ago(10), ms: 2900, checks: [
        { id: 'config', label: 'Desk config', state: 'pass', detail: 'Desk OVT, 6 fields mapped.' },
        { id: 'sweep', label: 'Hourly sweep', state: 'fix', detail: 'The sweep has not run since this version was deployed. It runs once an hour.' },
      ] },
      scale: empty ? [] : [{ id: 'S-1', scope: 'site', label: 'Every issue on the site', state: 'done', queuedAt: ago(40), rows: 50709, pages: 508, ms: 190402, rowsPerSecond: 266, jiraCalls: 508, retries429: 0 }],
    };
    case 'applyTest': return { desk: null, batch: null, expected: { owed: 200, held: 0, notOwed: 20, handled: 0 } };
    case 'issueActivity': return { kind: 'none' };
    case 'tools': return [];
    default: return null;
  }
}

export async function invoke(name: string, payload?: Record<string, unknown>) {
  if (STATE === 'loading') return new Promise(() => {});
  await new Promise((r) => setTimeout(r, 60));
  if (STATE === 'error') throw new Error('Jira did not answer in time. Try again in a minute.');
  return data(name, payload);
}

export const view = {
  getContext: async () => ({ extension: { type: 'jira:globalPage', location: `https://example.test/overturned/${params.get('tab') ?? 'home'}` } }),
  theme: { enable: async () => { await setGlobalTheme({ colorMode: params.get('theme') === 'dark' ? 'dark' : 'light' }); } },
};

export const router = { open: async (url: string) => { console.log('router.open', url); }, navigate: async () => {} };
export const requestJira = async () => new Response('{}');

// Accessibility check: axe-core over whatever is drawn, results on window.__axe.
if (params.has('axe')) {
  setTimeout(async () => {
    const axe = (await import('axe-core')).default;
    const res = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
    const out = res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, first: v.nodes[0]?.target.join(' ') }));
    (window as unknown as { __axe: unknown }).__axe = out;
    console.log('axe', JSON.stringify(out));
  }, 3000);
}
