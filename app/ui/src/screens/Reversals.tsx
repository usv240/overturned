// Reversals: which reversals exist and where is each one? (DESIGN.md 12.3)
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Loading } from '../components/Loading';
import { Action } from '../components/Action';
import { StateTag } from '../components/StateTag';
import { useResolver } from '../hooks/useResolver';
import { plural, since } from '../format';
import type { Reversal } from '../types';
import { ScrollX } from '../components/ScrollX';

const VIA = { event: 'Jira event', sweep: 'Hourly sweep', scenario: 'Scenario replay' } as const;

export function Reversals({ onOpen }: { onOpen: (id: string) => void }) {
  const res = useResolver<Reversal[]>('reversals', undefined, { pollMs: 5000 });
  if (res.loading && !res.data) return <Loading what="reversals" className="stack-md">{[0, 1, 2].map((i) => <Skeleton key={i} width="100%" height="44px" />)}</Loading>;
  if (res.error && !res.data) return <SectionMessage appearance="error" title="Reversals could not load"><p>{res.error}</p></SectionMessage>;
  const list = res.data ?? [];
  const open = list.filter((r) => ['proposed', 'needs_input', 'needs_note', 'failed_check', 'awaiting_rule'].includes(r.state)).length;

  return (
    <section className="stack-md" aria-labelledby="h-rev">
      <h2 id="h-rev">Reversals</h2>
      <p className="finding">{list.length === 0 ? 'No reversals yet.' : `${plural(list.length, 'reversal')}, ${open} waiting for a person.`}</p>
      {list.length === 0 ? (
        <p className="empty">When an approver moves a refused request to approved, it appears here within a minute.</p>
      ) : (
        <ScrollX label="Reversals"><table className="table">
          <thead>
            <tr>
              <th scope="col">Request</th>
              <th scope="col">Rule change or state</th>
              <th scope="col">State</th>
              <th scope="col">Seen</th>
              <th scope="col">Via</th>
              <th scope="col"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id}>
                <td><span className="key">{r.issueKey}</span> <span className="subtle truncate">{r.summary ?? ''}</span></td>
                <td>{r.change ?? <span className="subtle">-</span>}</td>
                <td><StateTag state={r.state} /></td>
                <td className="subtle">{since(r.detectedAt)}</td>
                <td className="subtle">{VIA[r.via]}{r.scenarioId ? ` ${r.scenarioId}` : ''}</td>
                <td><Action infoId="home.open" label={`Open ${r.issueKey}`} onClick={() => onOpen(r.id)}>Open</Action></td>
              </tr>
            ))}
          </tbody>
        </table></ScrollX>
      )}
    </section>
  );
}
