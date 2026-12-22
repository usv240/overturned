// The batch for a confirmed rule: the finding line, the lanes, and the
// decision panel (DESIGN.md 12.3, Review). Approving and reopening is wired in
// the apply step; until then the panel shows what approving will do.
import { useEffect, useRef, useState } from 'react';
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Action } from '../components/Action';
import { Lanes } from '../components/Lanes';
import ModalDialog, { ModalBody, ModalFooter, ModalHeader, ModalTitle } from '@atlaskit/modal-dialog';
import ProgressBar from '@atlaskit/progress-bar';
import { call, useResolver } from '../hooks/useResolver';
import { reloadBatch, useBatch } from '../hooks/useBatch';
import { plural, usd } from '../format';
import type { Batch, HearingNote, Reversal } from '../types';
import { InfoButton } from '../components/InfoButton';

// The money the owed lane adds up to, from each request's own amount.
export function owedTotal(b: Batch) {
  return Math.round(b.rows.filter((r) => r.lane === 'owed').reduce((a, r) => a + (r.amount ?? 0), 0) * 100) / 100;
}

// How many different people the owed lane reaches: by the sample requester on
// a sample desk, otherwise by account, then by name.
export function owedPeople(b: Batch) {
  const owed = b.rows.filter((r) => r.lane === 'owed');
  return new Set(owed.map((r) => r.sampleRequester ?? r.requesterId ?? r.requesterName ?? r.key)).size;
}

export function batchFinding(b: Batch) {
  const c = b.counts!;
  const total = owedTotal(b);
  const money = total > 0 ? `, ${usd(total)} in all` : '';
  const people = owedPeople(b);
  const from = people > 0 ? ` from ${plural(people, 'person', 'people')}` : '';
  const parts = [
    c.owed === 1 ? `1 earlier request${from} meets the updated policy${money}.` : `${c.owed} earlier requests${from} meet the updated policy${money}.`,
    c.held ? `${c.held} ${c.held === 1 ? 'needs' : 'need'} a person.` : null,
    `${c.notOwed} ${c.notOwed === 1 ? 'is' : 'are'} not owed.`,
  ];
  return parts.filter(Boolean).join(' ');
}

export function BatchSection({ r, onFinding, onChanged }: { r: Reversal; onFinding: (s: string | null) => void; onChanged: () => void }) {
  const b = useBatch(r.batchId!);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const data = b.data;

  useEffect(() => {
    onFinding(data?.state === 'ready' && data.counts ? batchFinding(data)
      : data?.state === 'applied' && data.applied ? `${plural(data.applied.done, 'earlier request')} reopened under the updated policy.`
        : data?.state === 'applying' ? 'Reopening the approved requests.'
          : data?.state === 'cancelled' ? `Reopening stopped: ${data.cancelNote}.`
            : data?.state === 'stopped' ? 'Reopening paused. Retry it on the Health tab; it resumes where it stopped.' : null);
  }, [data, onFinding]);

  const rebuild = async () => {
    setBusy(true); setErr(null);
    try { await call('rebuildBatch', { reversalId: r.id }); onChanged(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  if (!data || data.state === 'building') {
    return (
      <div className="stack-md" aria-busy="true">
        <p className="subtle" aria-live="polite">Reading earlier refusals and sorting them under the confirmed rule.</p>
        <Skeleton width="100%" height="32px" />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} width="100%" height="44px" />)}
      </div>
    );
  }
  if (data.state === 'failed') {
    return (
      <SectionMessage appearance="warning" title="The batch did not finish">
        <p>{data.error}</p>
        <Action infoId="batch.rebuild" isLoading={busy} onClick={rebuild}>Build the batch again</Action>
        {err && <p className="error-text" role="alert">{err}</p>}
      </SectionMessage>
    );
  }

  const act = (name: 'holdRow' | 'releaseRow') => async (key: string, reason: string) => {
    await call(name, { id: data.id, key, reason });
    await b.reload();
  };

  return (
    <div className="stack-md">
      <Lanes rows={data.rows} counts={data.counts!} onHold={act('holdRow')} onRelease={act('releaseRow')} locked={Boolean(data.approvedAt)} />
      <p className="subtle small">
        Batch {data.id}: {plural(data.read?.refused ?? 0, 'refused request')} read
        {data.buildMs != null ? ` in ${(data.buildMs / 1000).toFixed(1)} s` : ''}, policy version {r.policyVersionAfter}.
      </p>
    </div>
  );
}

/** The right-rail decision panel: approve, confirm, then progress. */
export function DecisionPanel({ r }: { r: Reversal }) {
  const b = useBatch(r.batchId!);
  const perm = useResolver<{ ok: boolean; missing: string[] }>('canApprove');
  const preview = useResolver<{ key: string; text: string } | null>('commentPreview', { id: r.batchId });
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const d = b.data;

  if (!d || d.state === 'building' || d.state === 'failed') {
    return <section className="decision stack-md" aria-labelledby="h-decision"><h2 id="h-decision">Decision</h2><Skeleton width="100%" height="40px" /></section>;
  }
  const owed = d.counts?.owed ?? 0;
  const run = async (name: 'approveBatch' | 'cancelApply') => {
    setBusy(true); setErr(null);
    try { await call(name, { id: d.id }); setConfirming(false); await reloadBatch(d.id); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const a = d.applied;

  return (
    <section className="decision stack-md" aria-labelledby="h-decision">
      <h2 id="h-decision">Decision</h2>

      {d.state === 'ready' && (
        <>
          <div className="approve-bar">
            <Action infoId="batch.approve" appearance="primary" isDisabled={!owed || perm.data?.ok === false} onClick={() => setConfirming(true)}>
              {`Approve and reopen ${plural(owed, 'request')}`}
            </Action>
          </div>
          {perm.data?.ok === false && (
            <p className="subtle small">You can review this batch. Approving needs the {perm.data.missing.map((m) => m.replace('_ISSUES', ' issues').replace('ADD_COMMENTS', 'Add comments').replace('TRANSITION', 'Transition').toLowerCase()).join(' and ')} permission on this project.</p>
          )}
        </>
      )}

      {d.state === 'applying' && a && (
        <div className="stack-sm">
          <p aria-live="polite">{d.cancelRequested ? 'Stopping after the requests in progress.' : `Reopening ${a.done + a.skipped + a.failed} of ${a.total}.`}</p>
          <ProgressBar value={a.total ? (a.done + a.skipped + a.failed) / a.total : 0} ariaLabel="Reopening progress" />
          {!d.cancelRequested && <Action infoId="batch.cancel" appearance="subtle" isLoading={busy} onClick={() => run('cancelApply')}>Cancel</Action>}
        </div>
      )}

      {d.state === 'stopped' && a && (
        <SectionMessage appearance="warning" title={`Reopening paused at ${a.done + a.skipped + a.failed} of ${a.total}`}>
          <p>{d.stopNote} Retry it on the Health tab. It resumes from the last finished step, so no request is reopened twice.</p>
        </SectionMessage>
      )}

      {(d.state === 'applied' || d.state === 'cancelled') && a && (
        <SectionMessage appearance={d.state === 'applied' && !a.failed ? 'success' : 'information'} title={d.state === 'applied' ? `${plural(a.done, 'request')} reopened` : `Stopped: ${d.cancelNote}`}>
          <p>
            {a.skipped ? `${plural(a.skipped, 'request')} skipped because its status changed. ` : ''}
            {a.failed ? `${plural(a.failed, 'request')} could not be reopened; see the Outcome column. ` : ''}
            Each requester was sent the comment below, and each request records the change. The full record is on the Records tab.
          </p>
        </SectionMessage>
      )}

      {err && <p className="error-text" role="alert">{err}</p>}

      {d.state !== 'applied' && d.state !== 'cancelled' && (
        <div>
          <p className="field-label">What happens when you approve</p>
          <ol className="steps">
            <li>Each request in "Now a yes" moves to Redress review.</li>
            <li>It is linked to {r.issueKey}, the reversed request.</li>
            <li>Its requester gets the comment below on the portal.</li>
            <li>The change is recorded on the request itself.</li>
          </ol>
        </div>
      )}
      {preview.data?.key && (
        <div>
          <p className="field-label">{d.state === 'applied' ? 'Comment sent' : 'Comment the requester sees'}, for {preview.data.key}</p>
          <blockquote className="comment-preview"><p>{preview.data.text}</p></blockquote>
        </div>
      )}

      {(d.hearing?.length ?? 0) > 0 && <HearingNotes notes={d.hearing!} />}

      {confirming && (
        <ModalDialog onClose={() => setConfirming(false)} autoFocus={cancelRef} width="small">
          <ModalHeader><ModalTitle>Reopen {plural(owed, 'request')}?</ModalTitle></ModalHeader>
          <ModalBody>
            <p>This reopens {plural(owed, 'request')}{owedTotal(d) > 0 ? ` (${usd(owedTotal(d))} in all)` : ''} into Redress review and posts {plural(owed, 'comment')} to their requesters. Comments cannot be unsent.</p>
          </ModalBody>
          <ModalFooter>
            <Action infoId="editor.cancel" appearance="subtle" buttonRef={cancelRef} onClick={() => setConfirming(false)}>Cancel</Action>
            <Action infoId="batch.approve" appearance="primary" isLoading={busy} onClick={() => run('approveBatch')}>Reopen and notify</Action>
          </ModalFooter>
        </ModalDialog>
      )}
    </section>
  );
}

const STANCE = { for: 'For', against: 'Against', conclusion: 'Conclusion' } as const;

/** Hearing notes saved from Rovo chat. They inform the decision; they never change a row. */
function HearingNotes({ notes }: { notes: HearingNote[] }) {
  const latest = [...notes].reverse().find((n) => n.stance === 'conclusion') ?? notes[notes.length - 1];
  return (
    <div className="stack-sm">
      <p className="field-label">
        Hearing, from {latest.source === 'rovo' ? 'Rovo chat' : 'the app'}, {new Date(latest.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        {' '}<InfoButton id="batch.hearing" />
      </p>
      <blockquote className="comment-preview hearing-text"><p><strong>{STANCE[latest.stance]}.</strong> {latest.text}</p></blockquote>
      {latest.suggestedHolds.length > 0 && <p className="small">Suggested holds: {latest.suggestedHolds.join(', ')}. Hold them in the lanes if you agree.</p>}
      {notes.length > 1 && <p className="small subtle">{plural(notes.length, 'note')} saved on this batch.</p>}
    </div>
  );
}

/** Shown for a rule confirmed before batches existed. */
export function NoBatch({ r, onChanged }: { r: Reversal; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="stack-md">
      <p>The batch for this rule has not been built yet.</p>
      <Action infoId="batch.rebuild" appearance="primary" isLoading={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try { await call('rebuildBatch', { reversalId: r.id }); onChanged(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        setBusy(false);
      }}>Build the batch</Action>
      {err && <p className="error-text" role="alert">{err}</p>}
    </div>
  );
}
