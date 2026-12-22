// Sandbox: what would Overturned do with this desk and this rule change?
// (DESIGN.md 12.3.) The same engine the batch build uses, run in this page on a
// preset desk or a pasted CSV. Nothing is read from or written to Jira.
import { useEffect, useMemo, useRef, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import { Lanes } from '../components/Lanes';
import { RULE_NAMES, ruleOptions, splitRule } from '../copy/states';
import { OwnRules, fromDrafts, toDraft, type DraftRule, type FieldChoice } from '../components/OwnRules';
import { count, dateWords, plural, usd } from '../format';
import { parseCsv } from '../csv';
import { copyText, csvCell } from './Records';
import { redecideLanes } from '../../../src/engine/redecide.js';
import { describeChange, findFieldRule, withUnit, fieldRuleProblems } from '../../../src/engine/policy.js';
import published from '../../../../evidence/spikes/test5-results.json';
import scenarioList from '../../../src/seed/scenarios.json';
import type { BatchRow, Lane } from '../types';

type Req = Record<string, any>;
type PolicyShape = { category_limit: Record<string, number>; [rule: string]: any };
type DeskKind = 'sample' | 'quick' | 'it' | 'csv';
type Result = { rows: BatchRow[]; counts: Record<Lane, number>; ms: number; text: string; owedTotal: number; refused: number };

const NEEDED = ['key', 'category', 'amount', 'submitted', 'status'];
// Columns the engine reads by name; any other column can hold a rule of your own.
const KNOWN = new Set(['key', 'requester', 'category', 'amount', 'expense_date', 'submitted', 'status', 'receipt', 'preapproval_ref', 'decline_note', 'description']);
const looksDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
const looksNumber = (v: unknown) => v !== '' && v != null && Number.isFinite(Number(String(v).replace(/[$,\s]/g, '')));

/** The other columns of a desk, split into number and date columns by their first values. */
function otherColumns(requests: Req[]): { numbers: FieldChoice[]; dates: FieldChoice[] } {
  const cols = [...new Set(requests.slice(0, 200).flatMap((r) => Object.keys(r)))].filter((c) => !KNOWN.has(c));
  const kind = (c: string) => {
    const vals = requests.map((r) => r[c]).filter((v) => v !== '' && v != null).slice(0, 25);
    if (!vals.length) return null;
    if (vals.every(looksDate)) return 'date';
    if (vals.every(looksNumber)) return 'number';
    return null;
  };
  const numbers = cols.filter((c) => kind(c) === 'number').map((c) => ({ id: c, name: c }));
  const dates = cols.filter((c) => kind(c) === 'date').map((c) => ({ id: c, name: c }));
  return {
    numbers: [{ id: 'amount', name: 'amount' }, ...numbers],
    dates: [{ id: 'submitted', name: 'submitted' }, { id: 'expense_date', name: 'expense_date' }, ...dates],
  };
}
const OPTS = { guard: true, holdUnclear: true };
const REFUSED = ['Declined', 'Refused', 'Rejected'];
const LABELS: Record<string, string> = {
  S1: 'Client meals limit raised', S2: 'Longer submission window', S3: 'Home office cap, no figure given',
  S4: 'Training pre-approval threshold', S5: 'One-off CFO exception', S6: 'Receipt was attached all along',
  S7: 'Wine allowed with clients', S8: 'Filed under Software, was Training', S9: 'Approved after a call',
};
// S3: the proposer asked for the figure; this is the person's recorded answer ("$450, effective 1 July 2026").
const ANSWERED: Record<string, { changes: any[]; effectiveFrom: string }> = {
  S3: { changes: [{ rule: 'category_limit', category: 'Home office equipment', from: 300, to: 450 }], effectiveFrom: '2026-07-01' },
};
const SCENARIOS = published.scenarios.map((s) => {
  const meta = scenarioList.find((x) => x.id === s.id)!;
  const changes = s.proposer_changes?.length ? s.proposer_changes : ANSWERED[s.id]?.changes ?? [];
  return {
    id: s.id, label: LABELS[s.id] ?? s.id, key: meta.reversed_request, reversedOn: meta.reversed_on, changes,
    effectiveFrom: s.proposer_effective_from ?? ANSWERED[s.id]?.effectiveFrom ?? '', why: s.proposer_why as string,
  };
});

// The IT request desk: rules the desk set itself (device age, security training), two recorded reversals.
type ItScenario = { id: string; label: string; reversed_request: string; reversed_on: string; changes: any[]; effective_from: string };
let itScenarios: ItScenario[] = [];

async function loadPreset(kind: 'sample' | 'quick' | 'it') {
  const d = kind === 'sample' ? await import('../../../src/seed/sampleDesk.json')
    : kind === 'quick' ? await import('../../../src/seed/quickDesk.json')
      : await import('../../../src/seed/itDesk.json');
  const data = (d as any).default ?? d;
  if (kind === 'it') itScenarios = data.scenarios;
  return { requests: data.requests as Req[], policy: data.policy_v1 as PolicyShape };
}

function readCsv(text: string, base: PolicyShape): { requests: Req[]; policy: PolicyShape } | string {
  const grid = parseCsv(text);
  if (grid.length < 2) return 'The CSV needs a header row and at least one request under it.';
  const head = grid[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const missing = NEEDED.filter((c) => !head.includes(c));
  if (missing.length) return `The CSV needs these columns: ${NEEDED.join(', ')}. Add ${missing.join(', ')} and paste it again.`;
  const requests = grid.slice(1).map((cells) => {
    const r: Req = Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? '').trim()]));
    r.amount = r.amount === '' ? '' : Number(String(r.amount).replace(/[$,\s]/g, ''));
    if (!r.expense_date) r.expense_date = r.submitted;
    return r;
  });
  const policy = structuredClone(base);
  delete policy.field_rules;
  const cats = [...new Set(requests.map((r) => r.category).filter(Boolean))] as string[];
  policy.category_limit = Object.fromEntries(cats.map((c) => [c, base.category_limit[c] ?? 0]));
  return { requests, policy };
}

export function Sandbox() {
  const [kind, setKind] = useState<DeskKind>('sample');
  const [desk, setDesk] = useState<{ requests: Req[]; policy: PolicyShape } | null>(null);
  const [policy, setPolicy] = useState<PolicyShape | null>(null);
  const [deskNote, setDeskNote] = useState('Loading the sample desk.');
  const [csv, setCsv] = useState('');
  const [scenario, setScenario] = useState('S1');
  const [rule, setRule] = useState('category_limit');
  const [category, setCategory] = useState('Client meals');
  const [to, setTo] = useState('750');
  const [eff, setEff] = useState('2026-09-01');
  const [asOf, setAsOf] = useState('2026-12-02');
  const [revKey, setRevKey] = useState('FIN-1126');
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [exp, setExp] = useState<{ kind: 'CSV' | 'JSON'; text: string; copied: boolean | null } | null>(null);
  const [own, setOwn] = useState<DraftRule[]>([]);
  const [terms, setTerms] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const basePolicy = useRef<PolicyShape | null>(null);

  const applyDesk = (d: { requests: Req[]; policy: PolicyShape }) => {
    setDesk(d);
    setPolicy(structuredClone(d.policy));
    setOwn((d.policy.field_rules ?? []).map(toDraft));
    setResult(null); setStatus(null); setExp(null);
    const refused = d.requests.filter((r) => REFUSED.includes(r.status)).length;
    setDeskNote(`${plural(d.requests.length, 'request')}, ${count(refused)} refused.`);
  };

  useEffect(() => {
    if (kind === 'csv') { setDesk(null); setResult(null); setDeskNote('Paste a CSV below, then press Read the CSV.'); return; }
    let live = true;
    setDeskNote(`Loading the ${kind === 'sample' ? 'sample' : kind === 'quick' ? 'quick' : 'IT request'} desk.`);
    loadPreset(kind).then((d) => {
      if (!live) return;
      if (kind !== 'it') basePolicy.current ??= d.policy;
      applyDesk(d);
      if (kind === 'it') pickItScenario(itScenarios[0]?.id ?? '', d.policy);
      else if (scenario.startsWith('C')) pickScenario('S1');
    }).catch(() => live && setDeskNote('The desk did not load. Choose it again to retry.'));
    return () => { live = false; };
  }, [kind]);

  useEffect(() => {
    if (exp && exp.copied === null) copyText(exp.text, box.current).then((ok) => setExp((e) => (e ? { ...e, copied: ok } : e)));
  }, [exp]);

  const pickScenario = (id: string) => {
    setScenario(id);
    setResult(null); setExp(null);
    const s = SCENARIOS.find((x) => x.id === id);
    if (!s) { setStatus(null); return; }
    setAsOf(s.reversedOn); setRevKey(s.key);
    const c = s.changes[0];
    if (c) {
      setRule(c.rule); if (c.category) setCategory(c.category); setTo(String(c.to)); setEff(s.effectiveFrom ?? '');
      setStatus(null);
    } else {
      setStatus(`The recorded answer for ${s.key} is no rule change, so nothing is re-decided. ${s.why} Set a rule below to try one anyway.`);
    }
  };

  const pickItScenario = (id: string, p: PolicyShape | null = policy) => {
    setScenario(id);
    setResult(null); setExp(null);
    const s = itScenarios.find((x) => x.id === id);
    if (!s) { setStatus(null); return; }
    const c = s.changes[0];
    setAsOf(s.reversed_on); setRevKey(s.reversed_request);
    setRule(`field_rule:${c.id}`); setTo(String(c.to)); setEff(s.effective_from);
    const fr = findFieldRule(p, c.id);
    setStatus(fr ? `Recorded reversal on ${s.reversed_request}: ${describeChange(c, p)}, from ${dateWords(s.effective_from)}.` : null);
  };

  // The policy the engine runs: the limits above plus the rules of your own as drafted.
  const ownRules = useMemo(() => fromDrafts(own), [own]);
  const runPolicy = useMemo<PolicyShape | null>(() => (policy ? { ...policy, field_rules: ownRules } : null), [policy, ownRules]);
  const cols = useMemo(() => otherColumns(desk?.requests ?? []), [desk]);
  const ownProblems = useMemo(() => fieldRuleProblems(ownRules, [...cols.numbers, ...cols.dates].map((f) => f.id)), [ownRules, cols]);
  const picked = splitRule(rule);
  const ownPicked = picked.id ? findFieldRule(runPolicy, picked.id) : null;
  const current = runPolicy ? (ownPicked ? ownPicked.limit : rule === 'category_limit' ? runPolicy.category_limit[category] : runPolicy[rule]) : null;
  const categories = useMemo(() => Object.keys(policy?.category_limit ?? {}), [policy]);
  const guardTerms = useMemo(() => terms.split(/[,\n]+/).map((t) => t.trim().toLowerCase()).filter((t) => t.length > 1), [terms]);

  const run = () => {
    if (!desk || !runPolicy) return;
    if (ownProblems.length) { setStatus(`A rule of your own needs a fix first: ${ownProblems[0]}`); return; }
    if (picked.id && !ownPicked) { setStatus('That rule of your own was removed. Choose another rule.'); return; }
    const value = Number(to);
    if (to.trim() === '' || !Number.isFinite(value)) { setStatus('Enter a new value for the rule, then re-decide.'); return; }
    const c: any = { rule: picked.rule, from: current, to: value };
    if (rule === 'category_limit') c.category = category;
    if (picked.id) c.id = picked.id;
    const change = { changes: [c], effective_from: eff || null };
    const t0 = performance.now();
    const res = redecideLanes(desk.requests, runPolicy, change, { key: revKey.trim() || null, reversed_on: asOf || null }, { ...OPTS, guardTerms });
    const ms = performance.now() - t0;
    const byKey = new Map(desk.requests.map((r) => [r.key, r]));
    const rows: BatchRow[] = res.rows.map((x) => {
      const r = byKey.get(x.key)!;
      return {
        key: x.key, summary: r.description ?? '', requesterName: r.requester || null, category: r.category ?? null,
        amount: r.amount === '' || r.amount == null ? null : Number(r.amount), submitted: r.submitted || null, expenseDate: r.expense_date || null,
        lane: x.lane, code: x.code, reason: x.reason, before: (x.before ?? []).map((f) => f.reason), after: (x.after ?? []).map((f) => f.reason),
        guard: x.guard ?? null, declineNote: r.decline_note || null,
      };
    });
    const owed = rows.filter((r) => r.lane === 'owed');
    const owedTotal = Math.round(owed.reduce((a, r) => a + (r.amount ?? 0), 0) * 100) / 100;
    const refused = Object.values(res.counts).reduce((a, b) => a + b, 0);
    setResult({ rows, counts: res.counts, ms, text: describeChange(c, runPolicy), owedTotal, refused });
    setStatus(null); setExp(null);
  };

  const exportCsv = () => {
    if (!result) return;
    const cols = ['key', 'lane', 'requesterName', 'category', 'amount', 'submitted', 'reason', 'declineNote'] as const;
    return [cols.join(','), ...result.rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n';
  };

  return (
    <section className="stack-lg" aria-labelledby="h-sandbox">
      <div className="stack-sm">
        <h2 id="h-sandbox">Sandbox</h2>
        <p className="measure">
          Try a rule change on a desk and see every earlier refusal re-decided, with a reason for each. It runs the engine Overturned uses for a batch, in this page.
          Nothing is read from or written to Jira.
        </p>
      </div>

      <section className="stack-md" aria-labelledby="h-desk">
        <h3 id="h-desk">Desk <InfoButton id="sandbox.desk" /></h3>
        <div className="radio-row" role="radiogroup" aria-labelledby="h-desk">
          {([['sample', 'Sample desk, 1,034 requests'], ['quick', 'Quick desk, 240 requests'], ['it', 'IT request desk, 370 requests, rules of its own'], ['csv', 'Your own CSV']] as const).map(([k, label]) => (
            <label key={k} className="radio">
              <input type="radio" name="sandbox-desk" value={k} checked={kind === k} onChange={() => setKind(k)} />
              {label}
            </label>
          ))}
        </div>
        {kind === 'csv' && (
          <div className="stack-sm">
            <label className="field grow">
              <span className="field-label">CSV with the columns {NEEDED.join(', ')}; expense_date, requester, receipt, preapproval_ref, decline_note and description are read when present, and any other number or date column can hold a rule of your own</span>
              <textarea className="export-text" rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} spellCheck={false} />
            </label>
            <div className="actions-row">
              <Action infoId="sandbox.csv" onClick={() => {
                const out = readCsv(csv, basePolicy.current ?? { category_limit: {}, receipt_required_over: 25, submission_window_days: 60, training_preapproval_over: 1000 });
                if (typeof out === 'string') { setDeskNote(out); return; }
                applyDesk(out);
                setDeskNote((n) => `${n} Read in this page. Set a limit for any category the sample policy does not name.`);
              }} isDisabled={!csv.trim()}>Read the CSV</Action>
            </div>
          </div>
        )}
        <p className="small subtle" role="status">{deskNote}</p>
      </section>

      {desk && policy && (
        <section className="stack-md" aria-labelledby="h-policy">
          <h3 id="h-policy">Policy before the change <InfoButton id="sandbox.policy" /></h3>
          <div className="form-row">
            {Object.entries(policy.category_limit).map(([c, v]) => (
              <label key={c} className="field">
                <span className="field-label">{c} limit, $</span>
                <Textfield value={String(v)} width="small" inputMode="decimal" aria-label={`${c} limit in dollars`}
                  onChange={(e) => { const n = Number((e.target as HTMLInputElement).value); setPolicy((p) => (p ? { ...p, category_limit: { ...p.category_limit, [c]: n } } : p)); }} />
              </label>
            ))}
            {(['receipt_required_over', 'submission_window_days', 'training_preapproval_over'] as const).map((k) => (
              <label key={k} className="field">
                <span className="field-label">{RULE_NAMES[k]}</span>
                <Textfield value={String(policy[k] ?? '')} width="small" inputMode="decimal" aria-label={RULE_NAMES[k]}
                  onChange={(e) => { const n = Number((e.target as HTMLInputElement).value); setPolicy((p) => (p ? { ...p, [k]: n } : p)); }} />
              </label>
            ))}
          </div>
          <OwnRules rules={own} onChange={(v) => { setOwn(v); setResult(null); }} numberFields={cols.numbers} dateFields={cols.dates} categories={categories}
            infoId="sandbox.ownRules" addInfoId="sandbox.addRule" removeInfoId="sandbox.removeRule" />
          {ownProblems.length > 0 && own.length > 0 && <p className="small" role="status">{ownProblems[0]}</p>}
          <label className="field grow">
            <span className="field-label">Other reasons this desk gives <InfoButton id="sandbox.guardTerms" /></span>
            <textarea className="export-text terms-text" rows={2} value={terms} spellCheck={false} placeholder="contractor, lease, leaver, line manager, duplicate"
              onChange={(e) => { setTerms(e.target.value); setResult(null); }} aria-label="Other reasons this desk gives" />
          </label>
        </section>
      )}

      {desk && policy && (
        <section className="stack-md" aria-labelledby="h-change">
          <h3 id="h-change">Rule change <InfoButton id="sandbox.change" /></h3>
          <label className="field field-pick">
            <span className="field-label">Start from a sample reversal</span>
            <select className="select" value={scenario} onChange={(e) => (kind === 'it' ? pickItScenario(e.target.value) : pickScenario(e.target.value))}>
              {kind === 'it'
                ? itScenarios.map((s) => <option key={s.id} value={s.id}>{s.reversed_request}: {s.label}</option>)
                : SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.key}: {s.label}</option>)}
              <option value="">None, set my own</option>
            </select>
          </label>
          <form className="editor" onSubmit={(e) => { e.preventDefault(); run(); }}>
            <div className="form-row">
              <label className="field">
                <span className="field-label">Rule</span>
                <select className="select" value={rule} onChange={(e) => setRule(e.target.value)}>
                  {ruleOptions(runPolicy).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              {rule === 'category_limit' && (
                <label className="field">
                  <span className="field-label">Category</span>
                  <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}
              <div className="field">
                <span className="field-label">Now</span>
                <span className="field-static">{current == null ? '-' : ownPicked ? withUnit(current, ownPicked.unit) : rule === 'submission_window_days' ? `${current} days` : usd(current)}</span>
              </div>
              <label className="field">
                <span className="field-label">New value</span>
                <Textfield value={to} onChange={(e) => setTo((e.target as HTMLInputElement).value)} inputMode="decimal" width="small" aria-label="New value" />
              </label>
              <label className="field">
                <span className="field-label">Applies from</span>
                <input className="date" type="date" value={eff} onChange={(e) => setEff(e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Reversed on</span>
                <input className="date" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
              </label>
            </div>
            <div className="actions-row">
              <Action infoId="sandbox.run" appearance="primary" onClick={run}>Re-decide</Action>
            </div>
          </form>
          {status && <SectionMessage appearance="information"><p>{status}</p></SectionMessage>}
        </section>
      )}

      {result && (
        <section className="stack-md" aria-labelledby="h-result">
          <h3 id="h-result">What it would do</h3>
          <p className="measure" role="status">
            {result.text}{eff ? `, from ${dateWords(eff)}` : ''}. Re-decided {plural(result.refused, 'earlier refusal')} in {Math.max(1, Math.round(result.ms))} ms:
            {' '}{count(result.counts.owed)} now a yes{result.owedTotal ? `, ${usd(result.owedTotal)} in total` : ''}.
          </p>
          <Lanes rows={result.rows} counts={result.counts} />
          <div className="actions-row">
            <Action infoId="sandbox.copyCsv" onClick={() => setExp({ kind: 'CSV', text: exportCsv() ?? '', copied: null })}>Copy CSV</Action>
            <Action infoId="sandbox.copyJson" onClick={() => setExp({ kind: 'JSON', text: JSON.stringify({ policy: runPolicy, guardTerms, change: { rule: picked.rule, id: picked.id, category: rule === 'category_limit' ? category : undefined, to: Number(to), effectiveFrom: eff || null }, counts: result.counts, rows: result.rows }, null, 2), copied: null })}>Copy JSON</Action>
          </div>
          {exp && (
            <div className="stack-sm">
              <p className="small" role="status">
                {exp.copied === null ? `Copying the ${exp.kind}.` : exp.copied
                  ? `${exp.kind} copied, ${plural(result.rows.length, 'row')}. Paste it into a ${exp.kind === 'CSV' ? 'spreadsheet or a .csv file' : '.json file'}.`
                  : 'The text is selected below. Press Ctrl+C or Cmd+C to copy it.'}
              </p>
              <label className="sr-only" htmlFor="sandbox-export">{exp.kind} export of the sandbox result</label>
              <textarea id="sandbox-export" ref={box} className="export-text" readOnly value={exp.text} rows={8} onFocus={(e) => e.currentTarget.select()} />
            </div>
          )}
        </section>
      )}
    </section>
  );
}
