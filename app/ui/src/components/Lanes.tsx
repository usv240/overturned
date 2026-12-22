// The four lanes of a batch, as tabs with counts, and the rows of the chosen
// lane (DESIGN.md 12.3, Review). The same component serves the Sandbox later,
// without the row actions. Tabs are a real tablist: arrow keys move between them.
import { Fragment, useRef, useState, type KeyboardEvent } from 'react';
import Textfield from '@atlaskit/textfield';
import { Action } from './Action';
import { InfoButton } from './InfoButton';
import { usd } from '../format';
import type { BatchRow, Lane } from '../types';
import type { InfoId } from '../copy/info';
import { ScrollX } from './ScrollX';

const LANES: { key: Lane; name: string; info: InfoId; empty: string }[] = [
  { key: 'owed', name: 'Now a yes', info: 'lane.owed', empty: 'No earlier request meets the updated rule.' },
  { key: 'held', name: 'Needs a person', info: 'lane.held', empty: 'No request needs a person.' },
  { key: 'notOwed', name: 'Not owed', info: 'lane.notOwed', empty: 'Every earlier refusal is owed or handled.' },
  { key: 'handled', name: 'Already handled', info: 'lane.handled', empty: 'Nothing was reopened or paid already.' },
];

// Capitalised, with one closing full stop (none added after a quoted sentence that has its own).
const OUTCOME = { queued: 'Waiting', running: 'Reopening', done: 'Reopened', skipped: 'Skipped', failed: 'Not reopened' } as const;

const sentence = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) + (/[.!?]["')]?$/.test(s) ? '' : '.') : '');

type Props = {
  rows: BatchRow[];
  counts: Record<Lane, number>;
  onHold?: (key: string, reason: string) => Promise<void>;
  onRelease?: (key: string, reason: string) => Promise<void>;
  locked?: boolean;
};

export function Lanes({ rows, counts, onHold, onRelease, locked }: Props) {
  const [lane, setLane] = useState<Lane>('owed');
  const [editing, setEditing] = useState<{ key: string; kind: 'hold' | 'release' } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const shown = rows.filter((r) => r.lane === lane);
  const actions = Boolean(onHold || onRelease) && !locked && (lane === 'owed' || lane === 'held');
  const cols = actions ? 7 : 6;

  const onKey = (e: KeyboardEvent, i: number) => {
    const n = LANES.length;
    const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setLane(LANES[next].key); setEditing(null);
    refs.current[next]?.focus();
  };

  const submit = async () => {
    if (!editing) return;
    setBusy(true); setErr(null);
    try {
      await (editing.kind === 'hold' ? onHold : onRelease)?.(editing.key, reason);
      setEditing(null); setReason('');
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  return (
    <section className="stack-md" aria-labelledby="h-lanes">
      <h2 id="h-lanes" className="sr-only">Earlier requests, by lane</h2>
      <div className="lane-tabs-row">
      <div role="tablist" aria-label="Lanes" className="lane-tabs">
        {LANES.map((l, i) => (
            <button
              key={l.key}
              ref={(el) => { refs.current[i] = el; }}
              role="tab" type="button" id={`lane-${l.key}`} aria-selected={lane === l.key} aria-controls="lane-panel"
              tabIndex={lane === l.key ? 0 : -1} className="tab" onClick={() => { setLane(l.key); setEditing(null); }} onKeyDown={(e) => onKey(e, i)}
            >
              {l.name} <span className="count">{counts[l.key] ?? 0}</span>
            </button>
        ))}
      </div>
      <span className="tab-info"><InfoButton id={LANES.find((l) => l.key === lane)!.info} /></span>
      </div>

      <div id="lane-panel" role="tabpanel" aria-labelledby={`lane-${lane}`}>
        {shown.length === 0 ? (
          <p className="empty">{LANES.find((l) => l.key === lane)!.empty}</p>
        ) : (
          <ScrollX label="Requests in this lane">
            <table className="table lane-table" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">Request</th>
                  <th role="columnheader" scope="col" className="col-who">Requester</th>
                  <th role="columnheader" scope="col" className="num">Amount</th>
                  <th role="columnheader" scope="col" className="col-date">Expense date</th>
                  <th role="columnheader" scope="col" className="col-date">Submitted</th>
                  <th role="columnheader" scope="col">Reason</th>
                  {actions && (
                    <th role="columnheader" scope="col">
                      {lane === 'owed' && onHold ? <span className="th-info">Hold <InfoButton id="batch.hold" /></span>
                        : lane === 'held' && onRelease ? <span className="th-info">Release <InfoButton id="batch.release" /></span>
                        : <span className="sr-only">Action</span>}
                    </th>
                  )}
                  {locked && lane === 'owed' && <th role="columnheader" scope="col">Outcome</th>}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {shown.map((r) => (
                  <Fragment key={r.key}>
                    <tr role="row">
                      <td role="cell" className="col-req"><span className="key">{r.key}</span> <span className="subtle truncate">{r.summary}</span></td>
                      <td role="cell" className="nowrap col-who">{r.sampleRequester ? `${r.sampleRequester} (sample)` : r.requesterName ?? <span className="subtle">-</span>}</td>
                      <td role="cell" className="num col-amt">{r.amount == null ? '-' : usd(r.amount)}</td>
                      <td role="cell" className="nowrap col-date">{r.expenseDate ?? '-'}</td>
                      <td role="cell" className="nowrap col-date">{r.submitted ?? '-'}</td>
                      <td role="cell" className="reason col-reason">{sentence(r.reason)}</td>
                      {locked && r.apply && (
                        <td role="cell" className="nowrap col-act"><span className={`outcome outcome-${r.apply.state}`}>{OUTCOME[r.apply.state]}</span></td>
                      )}
                      {actions && (
                        <td role="cell" className="nowrap col-act">
                          {lane === 'owed' && onHold && (
                            <Action infoId="batch.hold" infoInHeader label={`Hold ${r.key}`} appearance="subtle" onClick={() => { setEditing({ key: r.key, kind: 'hold' }); setReason(''); setErr(null); }}>Hold</Action>
                          )}
                          {lane === 'held' && onRelease && r.before.length > 0 && (
                            <Action infoId="batch.release" infoInHeader label={`Release ${r.key}`} appearance="subtle" onClick={() => { setEditing({ key: r.key, kind: 'release' }); setReason(''); setErr(null); }}>Release</Action>
                          )}
                        </td>
                      )}
                    </tr>
                    {editing?.key === r.key && (
                      <tr className="row-edit">
                        <td colSpan={cols}>
                          <form className="row-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                            {r.declineNote && <p className="subtle">Decline note: "{r.declineNote}"</p>}
                            <label className="field grow">
                              <span className="field-label">{editing.kind === 'hold' ? `Why hold ${r.key}?` : `Why release ${r.key}?`}</span>
                              <Textfield value={reason} autoFocus onChange={(e) => setReason((e.target as HTMLInputElement).value)} aria-label="Reason" />
                            </label>
                            {err && <p className="error-text" role="alert">{err}</p>}
                            <div className="actions-row">
                              <Action infoId={editing.kind === 'hold' ? 'batch.hold' : 'batch.release'} appearance="primary" isLoading={busy} isDisabled={!reason.trim()} onClick={submit}>
                                {editing.kind === 'hold' ? 'Hold it' : 'Release it'}
                              </Action>
                              <Action infoId="editor.cancel" appearance="subtle" onClick={() => setEditing(null)}>Cancel</Action>
                            </div>
                          </form>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </ScrollX>
        )}
      </div>
    </section>
  );
}
