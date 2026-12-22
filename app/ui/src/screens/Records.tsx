// Records: what was reopened, when, why and by whom? (DESIGN.md 12.3)
// One row per batch; open one for the full record and export it.
import { useEffect, useRef, useState } from 'react';
import { router } from '@forge/bridge';
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Loading } from '../components/Loading';
import { Action } from '../components/Action';
import { useResolver } from '../hooks/useResolver';
import { useBatch } from '../hooks/useBatch';
import { plural, usd } from '../format';
import type { Batch, BatchRow } from '../types';
import { ScrollX } from '../components/ScrollX';

export const STATE_WORDS: Record<Batch['state'], string> = {
  building: 'Building', ready: 'Ready to review', failed: 'Did not finish', applying: 'Reopening', applied: 'Applied', cancelled: 'Stopped', stopped: 'Paused, retry on Health',
};
const LANE_WORDS = { owed: 'Now a yes', held: 'Needs a person', notOwed: 'Not owed', handled: 'Already handled' } as const;

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');

// A cell that starts with = + - @ is read as a formula by spreadsheets: prefix it.
export function csvCell(v: unknown) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function rowsCsv(b: Batch) {
  const head = ['batch', 'request', 'lane', 'reason', 'requester', 'category', 'amount', 'expense_date', 'submitted', 'outcome', 'comment_id', 'detail'];
  const lines = b.rows.map((r: BatchRow) => [b.id, r.key, LANE_WORDS[r.lane], r.reason, r.sampleRequester ? `${r.sampleRequester} (sample)` : r.requesterName, r.category, r.amount, r.expenseDate, r.submitted,
    r.apply?.state ?? '', r.apply?.commentId ?? '', r.apply?.reason ?? r.apply?.error ?? ''].map(csvCell).join(','));
  return [head.join(','), ...lines].join('\r\n');
}

// Forge pages cannot save files, so an export is shown as text, selected and
// copied to the clipboard. Jira's own search can export the requests too.
export async function copyText(text: string, box: HTMLTextAreaElement | null) {
  box?.focus(); box?.select();
  try { await navigator.clipboard.writeText(text); return true; } catch { /* clipboard blocked in this frame */ }
  try { return document.execCommand('copy'); } catch { return false; }
}

function Record({ id, onBack }: { id: string; onBack: () => void }) {
  const b = useBatch(id);
  const [exp, setExp] = useState<{ kind: 'CSV' | 'JSON'; text: string; copied: boolean | null } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (exp && exp.copied === null) copyText(exp.text, box.current).then((ok) => setExp((e) => (e ? { ...e, copied: ok } : e)));
  }, [exp]);
  if (!b.data) return b.error ? <SectionMessage appearance="error" title="This record could not load"><p>{b.error}</p></SectionMessage> : <Loading what="this record"><Skeleton width="100%" height="200px" /></Loading>;
  const d = b.data;
  const reopened = d.rows.filter((r) => r.apply?.state === 'done');
  return (
    <div className="stack-lg">
      <div><Action infoId="records.back" appearance="subtle" onClick={onBack}>All records</Action></div>
      <header className="review-head">
        <h2 className="review-title">Batch {d.id}: {d.change}</h2>
        <span className="tag">{STATE_WORDS[d.state]}</span>
      </header>
      <p className="finding">
        {d.applied ? `${plural(d.applied.done, 'request')} reopened` : 'Not approved yet'}
        {d.applied?.skipped ? `, ${d.applied.skipped} skipped` : ''}{d.applied?.failed ? `, ${d.applied.failed} not reopened` : ''}.
        {' '}Reversal of {d.reversedKey}.
      </p>
      <dl className="facts">
        <div><dt>Applies from</dt><dd>{d.effectiveFrom ?? '-'}</dd></div>
        <div><dt>Policy versions</dt><dd>{d.policyVersionBefore ?? '-'} to {d.policyVersionAfter ?? '-'}</dd></div>
        <div><dt>Built</dt><dd>{when(d.builtAt)}{d.buildMs != null ? `, ${(d.buildMs / 1000).toFixed(1)} s` : ''}</dd></div>
        <div><dt>Approved</dt><dd>{when(d.approvedAt)}</dd></div>
        <div><dt>Finished</dt><dd>{when(d.finishedAt)}{d.applyMs != null ? `, ${(d.applyMs / 1000).toFixed(1)} s` : ''}</dd></div>
        <div><dt>List fingerprint</dt><dd className="key">{d.frozen?.hash ?? '-'}</dd></div>
      </dl>
      <div className="actions-row">
        <Action infoId="records.csv" onClick={() => setExp({ kind: 'CSV', text: rowsCsv(d), copied: null })}>Copy CSV</Action>
        <Action infoId="records.json" onClick={() => setExp({ kind: 'JSON', text: JSON.stringify(d, null, 2), copied: null })}>Copy JSON</Action>
        {reopened.length > 0 && (
          <Action infoId="records.jira" appearance="subtle" onClick={() => router.open(`/issues/?jql=${encodeURIComponent(`key in (${reopened.map((r) => r.key).join(',')}) ORDER BY key ASC`)}`)}>
            Open in Jira
          </Action>
        )}
      </div>
      {exp && (
        <div className="stack-sm">
          <p className="small" role="status">
            {exp.copied === null ? `Copying the ${exp.kind}.` : exp.copied
              ? `${exp.kind} copied, ${plural(d.rows.length, 'row')}. Paste it into a ${exp.kind === 'CSV' ? 'spreadsheet or a .csv file' : '.json file'}.`
              : `The text is selected below. Press Ctrl+C or Cmd+C to copy it.`}
          </p>
          <label className="sr-only" htmlFor="export-text">{exp.kind} export of batch {d.id}</label>
          <textarea id="export-text" ref={box} className="export-text" readOnly value={exp.text} rows={8} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
      {reopened.length > 0 && (
        <ScrollX label="Reopened requests">
          <table className="table">
            <thead><tr><th scope="col">Request</th><th scope="col">Requester</th><th scope="col" className="num">Amount</th><th scope="col">Outcome</th><th scope="col">Comment</th></tr></thead>
            <tbody>
              {d.rows.filter((r) => r.apply).map((r) => (
                <tr key={r.key}>
                  <td><span className="key">{r.key}</span> <span className="subtle truncate">{r.summary}</span></td>
                  <td>{r.sampleRequester ? `${r.sampleRequester} (sample)` : r.requesterName ?? '-'}</td>
                  <td className="num">{r.amount == null ? '-' : usd(r.amount)}</td>
                  <td>{r.apply?.state === 'done' ? 'Reopened' : r.apply?.state === 'skipped' ? `Skipped: ${r.apply.reason}` : r.apply?.state === 'failed' ? `Not reopened: ${r.apply.error}` : 'Waiting'}</td>
                  <td className="subtle">{r.apply?.commentId ? `#${r.apply.commentId}` : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </div>
  );
}

export function Records() {
  const list = useResolver<Batch[]>('batches');
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <Record id={open} onBack={() => { setOpen(null); list.reload(); }} />;
  if (list.loading && !list.data) return <Loading what="records" className="stack-md">{[0, 1, 2].map((i) => <Skeleton key={i} width="100%" height="44px" />)}</Loading>;
  if (list.error && !list.data) return <SectionMessage appearance="error" title="Records could not load"><p>{list.error}</p></SectionMessage>;
  const rows = list.data ?? [];
  const applied = rows.filter((b) => b.state === 'applied');
  return (
    <section className="stack-md" aria-labelledby="h-rec">
      <h2 id="h-rec">Records</h2>
      <p className="finding">
        {applied.length
          ? `${plural(applied.reduce((n, b) => n + (b.applied?.done ?? 0), 0), 'request')} reopened across ${plural(applied.length, 'batch', 'batches')}.`
          : rows.length ? 'No batch has been applied yet.' : 'No batches yet.'}
      </p>
      {rows.length === 0 ? (
        <p className="empty">Each confirmed rule builds a batch. Its record appears here, with every request it reopened.</p>
      ) : (
        <ScrollX label="Records"><table className="table">
          <thead><tr><th scope="col">Batch</th><th scope="col">Rule change</th><th scope="col">State</th><th scope="col" className="num">Reopened</th><th scope="col">Approved</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td className="key">{b.id}</td>
                <td>{b.change ?? <span className="subtle">-</span>}</td>
                <td>{STATE_WORDS[b.state]}</td>
                <td className="num">{b.applied ? `${b.applied.done} of ${b.applied.total}` : '-'}</td>
                <td className="subtle">{when(b.approvedAt)}</td>
                <td><Action infoId="records.open" label={`Open ${b.id}`} onClick={() => setOpen(b.id)}>Open</Action></td>
              </tr>
            ))}
          </tbody>
        </table></ScrollX>
      )}
    </section>
  );
}
