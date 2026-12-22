// Evidence: how often is "Now a yes" right? (PLAN.md, DESIGN.md 12.3)
// The published measurement on the labelled sample desk, and a rerun of the
// four rule scenarios on this site's desk, compared with the same labels.
import { useState } from 'react';
import { invoke } from '@forge/bridge';
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Loading } from '../components/Loading';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import { useResolver } from '../hooks/useResolver';
import { count, dateWords, plural, since, usd } from '../format';
import published from '../../../../evidence/spikes/test5-results.json';
import owedTotals from '../../../../evidence/spikes/owed-totals.json';
import fr1 from '../../../../evidence/spikes/field-rules/round1-v1.json';
import fr2 from '../../../../evidence/spikes/field-rules/round2-v1.json';
import { ScrollX } from '../components/ScrollX';
import { describeChange } from '../../../src/engine/policy.js';

type Scenario = (typeof published.scenarios)[number] & {
  with_guard_unclear_held?: { batch: number; tp: number; held: number } | null;
};
type RerunRow = { id: string; truthOwed: number; nowAYes: number; correct: number; held: number; extra: string[]; missed: string[]; precision: number | null; recall: number | null };
type Rerun = {
  id: string; state: 'running' | 'done' | 'failed'; projectKey?: string; startedAt?: string; finishedAt?: string; ms?: number;
  rowsRead?: number; notesRead?: number; jiraCalls?: number; scenarios?: RerunRow[]; allMatch?: boolean; error?: string;
};

const KIND: Record<string, string> = {
  rule_change: 'Rule change',
  needs_input: 'Rule change, after one question',
  no_rule: 'One-off, no rule',
  unstructured_rule: 'Rule the fields cannot check',
};
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

function Published() {
  const s = published.summary;
  const strict = s.with_guard_unclear_held;
  const scenarios = published.scenarios as Scenario[];
  return (
    <section className="stack-md" aria-labelledby="h-pub">
      <h3 id="h-pub">Published measurement <InfoButton id="evidence.published" /></h3>
      <p className="measure">
        Measured on the labelled sample desk: 1,034 constructed expense requests whose right answers were written down before the engine ran, {dateWords(published.run_at)}.
        Nine reversals: four change a rule, five must change nothing.
      </p>
      <dl className="figures">
        <div><dt>Now a yes, correct</dt><dd>{count(strict.correct_in_now_a_yes)} <span className="figures-of">of {count(strict.now_a_yes)}</span></dd></div>
        <div><dt>Owed requests found</dt><dd>{pct(strict.recall_now_a_yes)}</dd></div>
        <div><dt>Held for a person</dt><dd>{count(strict.needs_a_person)}</dd></div>
        <div><dt>Reversals that must change nothing</dt><dd>{s.adversarial_scenarios_with_zero_actions.split(' of ')[0]} <span className="figures-of">of {s.adversarial_scenarios_with_zero_actions.split(' of ')[1]} changed nothing</span></dd></div>
      </dl>
      <p className="small subtle measure">
        Fields alone: {pct(s.precision)} of {count(s.in_batches)} were right. Reading the decline note for a second reason: {pct(s.with_guard.precision_now_a_yes)}
        {s.with_guard.precision_now_a_yes === strict.precision_now_a_yes
          ? <>, with none of the {count(strict.needs_a_person)} held requests truly owed.</>
          : <>. Holding sentences the word list cannot place as well: {pct(strict.precision_now_a_yes)}, with none of the {count(strict.needs_a_person)} held requests truly owed.</>}
        {' '}On new notes written blind by an AI that never saw the word list, the guard held 39 of 46 second reasons; every owed request stayed in Now a yes or Needs a person.
      </p>
      <ScrollX label="Published results by scenario">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Scenario</th><th scope="col">Kind</th><th scope="col">Proposal</th>
              <th scope="col" className="num">Truly owed</th><th scope="col" className="num">Now a yes</th><th scope="col" className="num">Correct</th><th scope="col" className="num">Needs a person</th>
            </tr>
          </thead>
          <tbody>
            {scenarios.map((x) => {
              const st = x.with_guard_unclear_held;
              return (
                <tr key={x.id}>
                  <td className="key">{x.id}</td>
                  <td>{KIND[x.kind] ?? x.kind}</td>
                  <td>{x.decision_correct ? 'Matched the label' : 'Did not match'}</td>
                  <td className="num">{count(x.owed)}</td>
                  <td className="num">{st ? count(st.batch) : '0'}</td>
                  <td className="num">{st ? count(st.tp) : '-'}</td>
                  <td className="num">{st ? count(st.held) : '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollX>
    </section>
  );
}

function RerunSection() {
  const ev = useResolver<{ rerun: Rerun | null }>('evidence', undefined, { pollMs: 5000 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setErr(null);
    try { await invoke('startRerun'); await ev.reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const r = ev.data?.rerun ?? null;
  const running = r?.state === 'running';
  return (
    <section className="stack-md" aria-labelledby="h-rerun">
      <h3 id="h-rerun">Rerun on this site</h3>
      <p className="measure">
        Reads the quick sample desk from Jira, with its decline notes, and re-decides the four rule scenarios with the same engine. Requests Overturned reopened count as refused again, so each scenario starts where its label starts. It changes nothing.
      </p>
      <div className="actions-row">
        <Action infoId="evidence.rerun" onClick={start} isLoading={busy || running} isDisabled={running}>{r ? 'Rerun again' : 'Rerun on this site'}</Action>
        {running && <span className="small subtle" aria-live="polite">Running. This takes about a minute.</span>}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      {ev.loading && !ev.data && <Loading what="evidence"><Skeleton width="100%" height="120px" /></Loading>}
      {r?.state === 'failed' && <SectionMessage appearance="warning" title="The rerun did not finish"><p>{r.error}</p></SectionMessage>}
      {r?.state === 'done' && r.scenarios && (
        <div className="stack-md">
          <p className={`finding${r.allMatch ? '' : ' finding-attention'}`} aria-live="polite">
            {r.allMatch
              ? `All ${r.scenarios.length} scenarios match the labels on ${r.projectKey}: ${plural(r.scenarios.reduce((n, x) => n + x.correct, 0), 'request')} in Now a yes, every one truly owed, none missed.`
              : `${plural(r.scenarios.filter((x) => x.extra.length || x.missed.length).length, 'scenario')} differ from the labels on ${r.projectKey}. The table shows which requests.`}
          </p>
          <p className="small subtle">
            {r.id}, {r.finishedAt ? since(r.finishedAt) : ''}: {plural(r.rowsRead ?? 0, 'request')} and {plural(r.notesRead ?? 0, 'decline note')} read in {((r.ms ?? 0) / 1000).toFixed(1)} s, {plural(r.jiraCalls ?? 0, 'Jira call')}.
          </p>
          <ScrollX label="Rerun results by scenario">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Scenario</th><th scope="col" className="num">Truly owed</th><th scope="col" className="num">Now a yes</th>
                  <th scope="col" className="num">Correct</th><th scope="col" className="num">Needs a person</th><th scope="col">Differences</th>
                </tr>
              </thead>
              <tbody>
                {r.scenarios.map((x) => (
                  <tr key={x.id}>
                    <td className="key">{x.id}</td>
                    <td className="num">{count(x.truthOwed)}</td>
                    <td className="num">{count(x.nowAYes)}</td>
                    <td className="num">{count(x.correct)}</td>
                    <td className="num">{count(x.held)}</td>
                    <td>
                      {!x.extra.length && !x.missed.length ? <span className="subtle">None</span> : (
                        <>
                          {x.extra.length > 0 && <span>Not labelled owed: <span className="key">{x.extra.join(', ')}</span>. </span>}
                          {x.missed.length > 0 && <span>Missed: <span className="key">{x.missed.join(', ')}</span>.</span>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
        </div>
      )}
    </section>
  );
}

type ProposerRow = {
  id: string; request: string; expected: string; decision: string | null; decisionCorrect: boolean; ruleCorrect: boolean | null;
  checkPassed: boolean; changes: { rule: string; category?: string; id?: string; from: number; to: number }[]; effective_from: string | null;
  why: string; question: string | null; ms: number | null; costUsd: number;
};
type ProposerTotals = { scenarios: number; decisionsCorrect: number; rulesExpected: number; rulesCorrect: number; noRuleExpected: number; noRuleHeld: number };
type ProposerRun = {
  id: string; state: 'running' | 'done' | 'failed'; finishedAt?: string; ms?: number; model?: string; costUsd?: number; error?: string;
  totals?: ProposerTotals;
  scenarios?: ProposerRow[];
  // The IT request desk's cases (rules of its own), asked with the field-rule prompt. Runs before 17 Dec have none.
  it?: { policy?: Parameters<typeof describeChange>[1]; totals?: ProposerTotals; scenarios?: ProposerRow[] };
};

const DECISION: Record<string, string> = { rule_change: 'Rule change', needs_input: 'Asks one question', no_rule: 'No rule' };

function ruleText(r: ProposerRow, policy?: Parameters<typeof describeChange>[1]) {
  if (r.decision === 'needs_input') return r.question ?? '';
  if (r.decision !== 'rule_change') return '';
  const c = r.changes.map((x) => describeChange(x, policy)).join('; ');
  return r.effective_from ? `${c}, from ${dateWords(r.effective_from)}` : c;
}

function ProposerTable({ rows, label, policy }: { rows: ProposerRow[]; label: string; policy?: Parameters<typeof describeChange>[1] }) {
  return (
    <ScrollX label={label}>
      <table className="table">
        <thead>
          <tr><th scope="col">Scenario</th><th scope="col">Label</th><th scope="col">Model said</th><th scope="col">Rule or question</th><th scope="col">Check</th><th scope="col">Matched</th></tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id}>
              <td className="key">{x.id}</td>
              <td>{DECISION[x.expected] ?? x.expected}</td>
              <td>{x.decision ? DECISION[x.decision] ?? x.decision : 'No answer'}</td>
              <td className="small">{ruleText(x, policy) || <span className="subtle">-</span>}</td>
              <td>{x.checkPassed ? 'Passed' : 'Held'}</td>
              <td>{x.decisionCorrect && x.ruleCorrect !== false ? 'Yes' : 'No'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

function ProposerSection() {
  const ev = useResolver<{ proposer: ProposerRun | null }>('evidence', undefined, { pollMs: 5000 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setErr(null);
    try { await invoke('startProposerRun'); await ev.reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const p = ev.data?.proposer ?? null;
  const running = p?.state === 'running';
  const t = p?.totals;
  return (
    <section className="stack-md" aria-labelledby="h-proposer">
      <h3 id="h-proposer">The rule proposer on Forge LLM <InfoButton id="evidence.proposer" /></h3>
      <p className="measure">
        Sends the nine reversals of the published measurement through this app's own Forge LLM call, prompt and code check, and compares each answer with its label.
        It then asks about four reversals on the IT request desk, whose rules include rules of its own. It uses about thirteen calls inside the daily AI limit,
        and changes nothing in Jira.
      </p>
      <div className="actions-row">
        <Action infoId="evidence.proposerRun" onClick={start} isLoading={busy || running} isDisabled={running}>{p ? 'Measure again' : 'Measure on Forge LLM'}</Action>
        {running && <span className="small subtle" aria-live="polite">Asking the model about each reversal. This takes about a minute.</span>}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      {p?.state === 'failed' && <SectionMessage appearance="warning" title="The measurement did not finish"><p>{p.error}</p></SectionMessage>}
      {p?.state === 'done' && t && p.scenarios && (
        <div className="stack-md">
          <p className={`finding${t.decisionsCorrect === t.scenarios && t.rulesCorrect === t.rulesExpected ? '' : ' finding-attention'}`} aria-live="polite">
            {count(t.decisionsCorrect)} of {count(t.scenarios)} decisions matched the label, {count(t.rulesCorrect)} of {count(t.rulesExpected)} rules were exact (value and date),
            and {count(t.noRuleHeld)} of {count(t.noRuleExpected)} reversals that must change nothing were read as no rule.
          </p>
          <p className="small subtle">
            {p.id}, {p.finishedAt ? since(p.finishedAt) : ''}: {p.model} on Forge LLM, {((p.ms ?? 0) / 1000).toFixed(1)} s, ${(p.costUsd ?? 0).toFixed(3)} of AI spend.
          </p>
          <ProposerTable rows={p.scenarios} label="Proposer answers by scenario" />
          {p.it?.totals && p.it.scenarios && p.it.scenarios.length > 0 && (
            <>
              <h4>On the IT request desk, rules of its own</h4>
              <p className={`finding${p.it.totals.decisionsCorrect === p.it.totals.scenarios && p.it.totals.rulesCorrect === p.it.totals.rulesExpected ? '' : ' finding-attention'}`}>
                {count(p.it.totals.decisionsCorrect)} of {count(p.it.totals.scenarios)} decisions matched the label and {count(p.it.totals.rulesCorrect)} of {count(p.it.totals.rulesExpected)} rules were exact.
                The labels: two rule changes, one exception that changes nothing, and one note with no value or date, which should get a question.
              </p>
              <ProposerTable rows={p.it.scenarios} label="Proposer answers on the IT request desk" policy={p.it.policy} />
            </>
          )}
        </div>
      )}
    </section>
  );
}

// Rules a desk sets itself, on the constructed IT request desk (evidence/spikes/FIELD-RULES.md).
function FieldRulesSection() {
  const rows = [
    ['Round 1, built-in words', fr1.defaultWords], ['Round 1, desk words', fr1.withDeskWords],
    ['Round 2, built-in words', fr2.defaultWords], ['Round 2, desk words', fr2.withDeskWords],
  ] as const;
  return (
    <section className="stack-md" aria-labelledby="h-fr">
      <h3 id="h-fr">Beyond expenses: rules a desk sets itself <InfoButton id="evidence.fieldRules" /></h3>
      <p className="measure">
        A constructed IT request desk, {count(fr2.requests)} requests, with two rules no expense rule can express: a laptop refresh needs a device at least 36 months old,
        and admin access needs security training in the last 365 days. Two changes re-decided: refresh at 30 months, training valid for two years.
        Truth came from the generator; an AI that never saw the engine wrote the decline notes, in two rounds. Desk words are {count(fr2.deskTerms.length)} words for
        this desk's other reasons, chosen before any note was read. Try the desk in Sandbox.
      </p>
      <ScrollX label="IT request desk results">
        <table className="table">
          <thead><tr><th scope="col">Run</th><th scope="col" className="num">Now a yes</th><th scope="col" className="num">Truly owed</th><th scope="col" className="num">Second reasons held</th></tr></thead>
          <tbody>
            {rows.map(([label, x]) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="num">{count(x.put)}</td>
                <td className="num">{count(x.right)} <span className="subtle">({x.precision}%)</span></td>
                <td className="num">{count(x.secondHeld)} of {count(x.second)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      <p className="small subtle measure">
        Every request put in Now a yes failed only the changed rule. The misses were second reasons the built-in words do not know, such as a requester who is leaving.
        On a desk of another kind, list your approvers' words for other reasons in Setup.
      </p>
    </section>
  );
}

export function Evidence() {
  return (
    <section className="stack-lg" aria-labelledby="h-evidence">
      <div className="stack-md">
        <h2 id="h-evidence">Evidence</h2>
        <p className="finding">
          Across four rule changes on the labelled sample desk, Overturned found {usd(owedTotals.usd)} owed to {count(owedTotals.people)} people:
          {' '}{count(owedTotals.owed)} requests in Now a yes, every one truly owed, none missed.
        </p>      </div>
      <Published />
      <ProposerSection />
      <FieldRulesSection />
      <RerunSection />
    </section>
  );
}
