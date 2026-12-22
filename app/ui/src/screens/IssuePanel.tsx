// The issue panel (DESIGN.md 12.2): what Overturned did on this request, from
// the request's own audit record, which stays with it even without the app.
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Loading } from '../components/Loading';
import { InfoButton } from '../components/InfoButton';
import { useResolver } from '../hooks/useResolver';
import { plural } from '../format';

type Entry = { at: string; type: string; batch?: string; reversal?: string; change?: string; reason?: string; commentId?: string | null };
type Activity = {
  key: string; onDesk: boolean; audit: Entry[];
  reversal: { id: string; state: string; batchId: string | null } | null;
  batch: { id: string; state: string; change?: string; effectiveFrom?: string | null; applied: { done: number; total: number } | null; counts: Record<string, number> | null } | null;
};

const WORDS: Record<string, string> = {
  'reversal-detected': 'Reversal seen', held: 'Held for a person', released: 'Released by a person', reopened: 'Reopened under the updated policy',
  'approved-after-reopen': 'Approved after reopening', skipped: 'Skipped',
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// The audit keeps ISO dates for machines; people read "1 Sep 2026".
const readable = (text?: string) => (text ?? '').replace(/(\d{4}-\d{2}-\d{2})/g, (d) => day(`${d}T12:00:00Z`));

function finding(a: Activity) {
  const reopened = [...a.audit].reverse().find((e) => e.type === 'reopened');
  const held = [...a.audit].reverse().find((e) => e.type === 'held' || e.type === 'released');
  if (a.batch) {
    const done = a.batch.applied ? `${plural(a.batch.applied.done, 'request')} reopened` : `${plural(a.batch.counts?.owed ?? 0, 'request')} now a yes, not approved yet`;
    return `This reversal changed a rule: ${a.batch.change}. Batch ${a.batch.id}: ${done}.`;
  }
  if (a.reversal) return 'This reversal is waiting for a rule decision in Overturned.';
  if (reopened) return `Reopened under the updated policy in batch ${reopened.batch} on ${day(reopened.at)}: ${readable(reopened.change)}.`;
  if (held?.type === 'held') return `Held for a person in batch ${held.batch}: ${held.reason}`;
  return null;
}

export function IssuePanel() {
  const res = useResolver<Activity>('issueActivity');
  if (res.loading && !res.data) return <div className="panel-pad"><Loading what="Overturned activity"><Skeleton width="100%" height="40px" /></Loading></div>;
  if (res.error && !res.data) return <div className="panel-pad"><SectionMessage appearance="error" title="Overturned could not load"><p>{res.error}</p></SectionMessage></div>;
  const a = res.data!;
  const line = finding(a);
  if (!line) {
    return <p className="panel-pad subtle">No Overturned activity on this request <InfoButton id="panel.none" /></p>;
  }
  return (
    <div className="panel-pad stack-md">
      <p className="finding">{line}</p>
      {a.audit.length > 0 && (
        <ol className="trail">
          {a.audit.slice().reverse().map((e, i) => (
            <li key={i}><span className="key">{day(e.at)}</span> {WORDS[e.type] ?? e.type}{e.batch ? ` (${e.batch})` : ''}{e.reason ? `: ${e.reason}` : ''}</li>
          ))}
        </ol>
      )}
      <p className="subtle small">Recorded on the request itself, in the issue property overturned.audit. <InfoButton id="panel.record" /></p>
    </div>
  );
}
