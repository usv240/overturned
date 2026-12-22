// The rule card, Overturned's signature element (DESIGN.md 12.5): the old
// value struck through, becoming the new one; the date; the approver's words;
// and what code checked.
import { InfoButton } from './InfoButton';
import { dateWords, usd } from '../format';
import { RULE_NAMES } from '../copy/states';
import { withUnit } from '../../../src/engine/policy.js';
import type { Change, Reversal } from '../types';

const fmtFor = (c: Change) => (n: number) => (c.own ? withUnit(n, c.own.unit) : c.rule === 'submission_window_days' ? `${n} days` : usd(n));
const nameOf = (c: Change) => (c.own
  ? `${c.own.label}${c.own.category ? ` (${c.own.category})` : ''}, ${c.own.op === 'max' ? 'at most' : 'at least'}`
  : `${RULE_NAMES[c.rule] ?? c.rule}${c.category ? `: ${c.category}` : ''}`);

export function RuleCard({ r }: { r: Reversal }) {
  const p = r.proposal;
  if (!p || p.decision !== 'rule_change' || !p.changes.length) return null;
  return (
    <section className="rule-card" aria-labelledby="h-rule">
      <h2 id="h-rule" className="sr-only">Proposed rule change</h2>
      {p.changes.map((c) => {
        const fmt = fmtFor(c);
        return (
          <div key={`${c.rule}|${c.category ?? c.id ?? ''}`} className="rule-line">
            <p className="rule-name">{nameOf(c)}</p>
            <p className="rule-values">
              <del aria-label={`was ${fmt(c.from)}`}>{fmt(c.from)}</del>
              <span aria-hidden="true" className="rule-arrow">to</span>
              <ins aria-label={`now ${fmt(c.to)}`}>{fmt(c.to)}</ins>
            </p>
          </div>
        );
      })}
      <p className="rule-date">
        {p.effectiveFrom ? <>Applies from {dateWords(p.effectiveFrom)}</> : <>No start date given: applies to every earlier request</>}
        <InfoButton id="review.effective" />
      </p>
      {r.note && (
        <blockquote className="rule-quote">
          <p>{r.note}</p>
          <footer className="subtle">Approver's note on {r.issueKey}, {dateWords(r.reversedOn)}</footer>
        </blockquote>
      )}
      {r.checks && (
        <div className="checks">
          <p className="checks-title">Checked by code <InfoButton id="review.checks" /></p>
          <ul>
            {r.checks.map((c) => (
              <li key={c.id} className={c.ok ? 'check-ok' : 'check-bad'}>
                <span className="check-mark" aria-hidden="true" />
                <span>{c.label}: <strong>{c.ok ? 'passed' : 'did not pass'}</strong>{c.detail ? `. ${c.detail}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="subtle source">
        {r.proposalSource === 'model' && <>Proposed by {r.ai?.model ?? 'Forge LLM'}{r.ai?.costUsd != null ? ` for $${r.ai.costUsd.toFixed(4)}` : ''}. A person confirms every rule.</>}
        {r.proposalSource === 'recorded' && <>{r.ai?.note ?? 'Answer recorded on the measured desk.'}</>}
        {r.proposalSource === 'person' && <>Written by a person and checked by code.</>}
        {r.proposalSource === 'rovo' && <>Written in Rovo chat from the approver's answer, and checked by code. A person confirms every rule.</>}
      </p>
    </section>
  );
}
