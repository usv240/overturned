// Review: should these requests be reopened? (DESIGN.md 12.3)
// The rule step (rule card, its states, the rule editor), then, once a person
// confirms the rule, the batch: lanes and the decision panel.
import { useCallback, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Loading } from '../components/Loading';
import Textfield from '@atlaskit/textfield';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import { RuleCard } from '../components/RuleCard';
import { StateTag } from '../components/StateTag';
import { STATE, ruleOptions, splitRule } from '../copy/states';
import { findFieldRule, withUnit } from '../../../src/engine/policy.js';
import { call, useResolver } from '../hooks/useResolver';
import { dateWords, usd } from '../format';
import type { Policy, Reversal } from '../types';
import { BatchSection, DecisionPanel, NoBatch } from './BatchSection';

function RuleEditor({ r, policy, onSaved, onCancel }: { r: Reversal; policy: Policy; onSaved: (r: Reversal) => void; onCancel?: () => void }) {
  const first = r.proposal?.changes?.[0];
  const [rule, setRule] = useState(first?.rule === 'field_rule' ? `field_rule:${first.id}` : first?.rule ?? 'category_limit');
  const [category, setCategory] = useState(first?.category ?? r.request?.category ?? Object.keys(policy.category_limit)[0]);
  const [to, setTo] = useState(first ? String(first.to) : '');
  const [eff, setEff] = useState(r.proposal?.effectiveFrom ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picked = splitRule(rule);
  const own = picked.id ? findFieldRule(policy, picked.id) : null;
  const current = own ? own.limit : rule === 'category_limit' ? policy.category_limit[category] : (policy as unknown as Record<string, number>)[rule];
  const shown = current == null ? '-' : own ? withUnit(current, own.unit) : rule === 'submission_window_days' ? `${current} days` : usd(current);

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      onSaved(await call<Reversal>('saveRule', { id: r.id, rule: { changes: [{ rule: picked.rule, ...(picked.id ? { id: picked.id } : {}), category: rule === 'category_limit' ? category : undefined, to: Number(to) }], effectiveFrom: eff || null } }));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  return (
    <form className="editor" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="form-row">
        <label className="field">
          <span className="field-label">Rule <InfoButton id="editor.rule" /></span>
          <select className="select" value={rule} onChange={(e) => setRule(e.target.value)}>
            {ruleOptions(policy).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {rule === 'category_limit' && (
          <label className="field">
            <span className="field-label">Category</span>
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              {Object.keys(policy.category_limit).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
        <div className="field">
          <span className="field-label">Now</span>
          <span className="field-static">{shown}</span>
        </div>
        <label className="field">
          <span className="field-label">New value <InfoButton id="editor.value" /></span>
          <Textfield value={to} onChange={(e) => setTo((e.target as HTMLInputElement).value)} inputMode="decimal" width="small" aria-label="New value" />
        </label>
        <label className="field">
          <span className="field-label">Applies from <InfoButton id="review.effective" /></span>
          <input className="date" type="date" value={eff} max={r.reversedOn} onChange={(e) => setEff(e.target.value)} />
        </label>
      </div>
      {err && <SectionMessage appearance="error" title="The rule was not saved"><p>{err}</p></SectionMessage>}
      <div className="actions-row">
        <Action infoId="editor.save" appearance="primary" isLoading={busy} onClick={save}>Check and save the rule</Action>
        {onCancel && <Action infoId="editor.cancel" appearance="subtle" onClick={onCancel}>Cancel</Action>}
      </div>
    </form>
  );
}

export function Review({ id, onBack }: { id: string; onBack: () => void }) {
  const res = useResolver<Reversal>('reversal', { id }, { pollMs: 4000 });
  const policy = useResolver<Policy>('policy');
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [closing, setClosing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [batchLine, setBatchLine] = useState<string | null>(null);
  const onFinding = useCallback((s: string | null) => setBatchLine(s), []);
  const r = res.data;

  const act = async (name: string, payload: Record<string, unknown>) => {
    setBusy(name); setErr(null);
    try { await call(name, { id, ...payload }); setEditing(false); setClosing(false); await res.reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(null);
  };

  if (!r) {
    return res.error
      ? <SectionMessage appearance="error" title="This reversal could not load"><p>{res.error}</p></SectionMessage>
      : <Loading what="this reversal" className="stack-lg"><Skeleton width="50%" height="24px" /><Skeleton width="100%" height="220px" /></Loading>;
  }
  // With a batch, the decision panel takes the side column and the history moves
  // under the rule card, so the lanes start higher on the page.
  const hasPanel = ['confirmed', 'applied'].includes(r.state) && !!r.batchId;
  const history = (
    <section className="stack-sm" aria-labelledby="h-trail">
      <h2 id="h-trail">What happened</h2>
      <ol className="trail">
        {r.history.map((h, i) => (
          <li key={i}><span className="key">{h.at.slice(11, 16)}</span> {STATE[h.state as keyof typeof STATE]?.label ?? h.state}</li>
        ))}
      </ol>
      {r.declineNote && (
        <div>
          <p className="field-label">Original decline note</p>
          <p className="subtle">{r.declineNote}</p>
        </div>
      )}
    </section>
  );
  const canEdit = ['proposed', 'needs_input', 'failed_check', 'awaiting_rule', 'no_rule', 'needs_note'].includes(r.state);

  return (
    <div className="stack-lg">
      <div>
        <Action infoId="review.back" appearance="subtle" onClick={onBack}>All reversals</Action>
      </div>
      <div className="stack-sm">
        <header className="review-head">
          <h2 className="review-title">Reversal of <span className="key">{r.issueKey}</span>{r.summary ? `: ${r.summary}` : ''}</h2>
          <StateTag state={r.state} />
        </header>
        <p className="finding" aria-live="polite">{['confirmed', 'applied'].includes(r.state) && batchLine ? batchLine : STATE[r.state].line}</p>
        <p className="subtle">
          {r.fromStatus} to {r.toStatus} on {dateWords(r.reversedOn)}, seen by {r.via === 'event' ? 'the Jira event' : r.via === 'sweep' ? 'the hourly sweep' : `scenario replay ${r.scenarioId}`}.
          {r.request && <> {r.request.category}, {usd(r.request.amount)}, submitted {r.request.submitted}.</>}
        </p>
      </div>

      {err && <SectionMessage appearance="error" title="That did not go through"><p>{err}</p></SectionMessage>}

      <div className="grid-review">
        <div className="col-main stack-md">
          {['detected', 'proposing'].includes(r.state) && <Skeleton width="100%" height="180px" />}

          {r.state === 'needs_note' && (
            <section className="stack-md" aria-labelledby="h-note">
              <h2 id="h-note">Why was it reversed?</h2>
              <p className="subtle">No note from the approver was found within 15 minutes of the reversal. One sentence is enough.</p>
              <Textfield value={note} onChange={(e) => setNote((e.target as HTMLInputElement).value)} aria-label="Reversal note" />
              <Action infoId="review.addNote" appearance="primary" isLoading={busy === 'addNote'} onClick={() => act('addNote', { note })}>Add the note</Action>
            </section>
          )}

          {r.state === 'needs_input' && policy.data && (
            <section className="stack-md" aria-labelledby="h-q">
              <h2 id="h-q">One question</h2>
              <p className="question">{r.question}</p>
              {r.note && <blockquote className="rule-quote"><p>{r.note}</p></blockquote>}
              <RuleEditor r={r} policy={policy.data} onSaved={() => res.reload()} />
            </section>
          )}

          {(r.state === 'awaiting_rule' || r.state === 'failed_check') && !editing && (
            <SectionMessage appearance="warning" title={r.state === 'failed_check' ? 'The proposed rule did not pass a check' : 'Write the rule change'}>
              <p>{r.problem ?? r.aiBlocked ?? STATE[r.state].line}</p>
            </SectionMessage>
          )}

          {r.state === 'no_rule' && (
            <section className="stack-md" aria-labelledby="h-norule">
              <h2 id="h-norule">Not a rule change</h2>
              {r.proposal?.why && <p>{r.proposal.why}</p>}
              <p className="subtle">Nothing else is reopened for a one-off decision. If a written rule did change, write it.</p>
            </section>
          )}

          {r.state !== 'needs_input' && !editing && <RuleCard r={r} />}

          {editing && policy.data && <RuleEditor r={r} policy={policy.data} onSaved={() => { setEditing(false); res.reload(); }} onCancel={() => setEditing(false)} />}

          {closing && (
            <div className="stack-md">
              <label className="field">
                <span className="field-label">Why is this not a rule change?</span>
                <Textfield value={reason} onChange={(e) => setReason((e.target as HTMLInputElement).value)} aria-label="Reason" />
              </label>
              <div className="actions-row">
                <Action infoId="review.notRule" isLoading={busy === 'dismissReversal'} onClick={() => act('dismissReversal', { reason })}>Close as not a rule change</Action>
                <Action infoId="editor.cancel" appearance="subtle" onClick={() => setClosing(false)}>Cancel</Action>
              </div>
            </div>
          )}

          {!editing && !closing && (
            <div className="actions-row">
              {r.state === 'proposed' && (
                <Action infoId="review.confirm" appearance="primary" isLoading={busy === 'confirmRule'} isDisabled={!(r.checks ?? []).every((c) => c.ok)} onClick={() => act('confirmRule', {})}>Confirm rule</Action>
              )}
              {canEdit && r.state !== 'needs_input' && r.state !== 'needs_note' && (
                <Action infoId="review.edit" appearance={r.state === 'proposed' ? 'default' : 'primary'} onClick={() => setEditing(true)}>
                  {r.state === 'proposed' || r.state === 'failed_check' ? 'Edit rule' : 'Write a rule'}
                </Action>
              )}
              {['proposed', 'failed_check', 'awaiting_rule', 'needs_input'].includes(r.state) && (
                <Action infoId="review.notRule" appearance="subtle" onClick={() => setClosing(true)}>Not a rule change</Action>
              )}
              {['awaiting_rule', 'failed_check'].includes(r.state) && (
                <Action infoId="review.retry" appearance="subtle" isLoading={busy === 'retryProposal'} onClick={() => act('retryProposal', {})}>Ask the proposer again</Action>
              )}
            </div>
          )}

          {r.state === 'confirmed' && !r.batchId && <NoBatch r={r} onChanged={res.reload} />}
          {hasPanel && history}
        </div>

        <aside className="col-side stack-md" aria-label={hasPanel ? 'Decision' : 'History'}>
          {hasPanel ? <DecisionPanel key={r.batchId} r={r} /> : history}
        </aside>
      </div>

      {['confirmed', 'applied'].includes(r.state) && r.batchId && <BatchSection key={r.batchId} r={r} onFinding={onFinding} onChanged={res.reload} />}
    </div>
  );
}
