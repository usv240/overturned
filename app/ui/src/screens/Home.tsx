// Home: what needs my decision, and what is this? (DESIGN.md 12.3)
import { useState } from 'react';
import Lozenge from '@atlaskit/lozenge';
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Loading } from '../components/Loading';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import { count, dateWords, plural, since } from '../format';
import { StateTag } from '../components/StateTag';
import { call } from '../hooks/useResolver';
import type { HomeData, LastBatch as LastBatchData } from '../types';
import { ScrollX } from '../components/ScrollX';
import { HowItWorks } from '../components/HowItWorks';
import { JudgePath } from '../components/JudgePath';
import { STATE_WORDS } from './Records';

// The first scenarios show at once; the rest wait behind one click, so the
// side column does not run far past the fold beside a short main column.
const SHOWN = 4;

// Batch state words come from Records, so both screens name a state the same way.
const BATCH_TONE: Record<LastBatchData['state'], 'success' | 'inprogress' | 'moved' | 'default'> = {
  applied: 'success', applying: 'inprogress', building: 'inprogress', ready: 'moved', failed: 'default', cancelled: 'default', stopped: 'default',
};

// The newest batch, small: its change, how many it reopened, its state, and a way in.
function LastBatch({ b, onOpen }: { b: LastBatchData; onOpen: (id: string) => void }) {
  const reopened = b.approvedAt
    ? (b.total != null ? `${count(b.reopened)} of ${plural(b.total, 'request')}` : plural(b.reopened, 'request'))
    : b.owed != null && b.state === 'ready' ? `Not approved yet, ${plural(b.owed, 'request')} now a yes` : 'Not approved yet';
  return (
    <section aria-labelledby="h-last" className="stack-md">
      <h2 id="h-last">Last batch</h2>
      <dl className="facts">
        <div><dt>Rule change</dt><dd>{b.change ?? <span className="subtle">-</span>}</dd></div>
        <div><dt>Reopened</dt><dd>{reopened}</dd></div>
        <div><dt>State</dt><dd><span className="tag-wrap"><Lozenge appearance={BATCH_TONE[b.state]}>{STATE_WORDS[b.state]}</Lozenge></span></dd></div>
      </dl>
      {b.reversalId && (
        <div><Action infoId="home.openBatch" label={`Open batch ${b.id}`} onClick={() => onOpen(b.reversalId!)}>{`Open batch ${b.id}`}</Action></div>
      )}
    </section>
  );
}

function finding(d: HomeData) {
  // A confirmed rule waits on its batch, not on a rule decision: say so apart.
  const batches = d.waiting.filter((r) => r.state === 'confirmed').length;
  const rules = d.waiting.length - batches;
  if (batches && rules) {
    return `${plural(rules, 'reversal')} ${rules === 1 ? 'needs' : 'need'} a rule decision, and ${plural(batches, 'batch', 'batches')} ${batches === 1 ? 'is' : 'are'} ready to review.`;
  }
  if (batches) return batches === 1 ? '1 batch is ready to review.' : `${count(batches)} batches are ready to review.`;
  const w = d.waiting;
  if (w.length === 1) {
    const r = w[0];
    if (r.change && r.owed != null) return `1 reversal is waiting: ${r.change}, ${plural(r.owed, 'request')} now a yes.`;
    return r.change ? `1 reversal is waiting: ${r.change}.` : `1 reversal is waiting on ${r.issueKey}.`;
  }
  if (w.length > 1) return `${count(w.length)} reversals are waiting for a decision.`;
  if (d.config && d.canBrowse === false) {
    return `Overturned is watching ${d.config.projectKey}. Its reversals show here for people who can browse ${d.config.projectKey}; a Jira administrator can give you access.`;
  }
  const last = d.lastBatch;
  if (last?.state === 'applied' && last.approvedAt) {
    return `Nothing is waiting. The last batch reopened ${plural(last.reopened, 'request')} on ${dateWords(last.finishedAt ?? last.approvedAt)}.`;
  }
  if (d.config) return `Nothing is waiting. Overturned is watching ${d.config.projectKey} for reversals.`;
  // First visit after install: the sample desk's story, in a person and dollars (S1).
  return 'One approver reversed a $640.00 refusal; 13 colleagues refused under the same old limit were owed $12,117.30. Build the sample desk in Setup to watch Overturned find them.';
}

export function Home({ data, loading, error, onSetup, onOpen, onChanged }: {
  data: HomeData | null; loading: boolean; error: string | null; onSetup: () => void; onOpen: (id: string) => void; onChanged: () => void;
}) {
  const [replaying, setReplaying] = useState<string | null>(null);
  const [allScenarios, setAllScenarios] = useState(false);
  const [replayErr, setReplayErr] = useState<string | null>(null);
  const replay = async (id: string) => {
    setReplaying(id); setReplayErr(null);
    try { await call('replayScenario', { scenarioId: id }); } catch (e) { setReplayErr(e instanceof Error ? e.message : String(e)); }
    setReplaying(null);
    onChanged();
  };
  if (loading && !data) {
    return (
      <Loading what="Home" className="stack-lg">
        <Skeleton width="60%" height="20px" />
        <Skeleton width="100%" height="160px" />
      </Loading>
    );
  }
  if (error && !data) {
    return <SectionMessage appearance="error" title="Home could not load"><p>{error}</p></SectionMessage>;
  }
  if (!data) return null;
  const project = data.config?.projectKey;
  const sampleReady = Boolean(data.config?.sample?.seeded);
  const setupRunning = data.setup && !['done', 'failed'].includes(data.setup.phase);

  return (
    <div className="stack-lg">
      <p className="finding" aria-live="polite">{finding(data)}</p>
      <JudgePath data={data} />

      <div className="grid-home">
        <div className="col-main stack-lg">
          <section aria-labelledby="h-waiting">
            <h2 id="h-waiting">Waiting for you</h2>
            {data.waiting.length === 0 ? (
              <p className="empty">
                {project
                  ? `When an approver reverses a refusal on ${project}, it appears here within a minute.`
                  : 'When Overturned is connected to a desk, reversals appear here within a minute of an approver making them.'}
              </p>
            ) : (
              <ScrollX label="Waiting for you"><table className="table">
                <thead>
                  <tr>
                    <th scope="col">Request</th>
                    <th scope="col">Rule change</th>
                    <th scope="col">State</th>
                    <th scope="col">Seen</th>
                    <th scope="col"><span className="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.waiting.slice(0, 5).map((r) => (
                    <tr key={r.id}>
                      <td><span className="key">{r.issueKey}</span> <span className="subtle">{r.summary}</span></td>
                      <td>{r.change ?? <span className="subtle">-</span>}</td>
                      <td><StateTag state={r.state} /></td>
                      <td className="subtle">{since(r.detectedAt)}</td>
                      <td><Action infoId="home.open" label={`Open ${r.issueKey}`} onClick={() => onOpen(r.id)}>Open</Action></td>
                    </tr>
                  ))}
                </tbody>
              </table></ScrollX>
            )}
          </section>
          {data.lastBatch && <LastBatch b={data.lastBatch} onOpen={onOpen} />}
        </div>

        <aside aria-labelledby="h-try" className="col-side">
          {sampleReady ? (
            <>
              <h2 id="h-try">Try it on the sample desk</h2>
              {replayErr && <SectionMessage appearance="error" title="Replay did not run"><p>{replayErr}</p></SectionMessage>}
              <ol className="scenarios">
                {(allScenarios ? data.scenarios : data.scenarios.slice(0, SHOWN)).map((s) => {
                  const st = data.scenarioStates?.[s.id];
                  return (
                    <li key={s.id}>
                      <div className="scenario-head">
                        <span className="key">{s.id}</span>
                        <span className="subtle">{s.reversedRequest}, {dateWords(s.reversedOn)}</span>
                        {s.trick && <span className="tag">Should change nothing <InfoButton id="home.trick" /></span>}
                      </div>
                      <p className="note">{s.note}</p>
                      {st?.reversalId && st.state ? (
                        <div className="scenario-done">
                          <StateTag state={st.state} />
                          <Action infoId="home.open" label={`Open ${s.id}`} appearance="subtle" onClick={() => onOpen(st.reversalId!)}>Open</Action>
                        </div>
                      ) : (
                        <Action infoId="home.replay" label={`Replay ${s.id}`} isLoading={replaying === s.id} isDisabled={Boolean(replaying)} onClick={() => replay(s.id)}>Replay</Action>
                      )}
                    </li>
                  );
                })}
              </ol>
              {!allScenarios && data.scenarios.length > SHOWN && (
                <Action infoId="home.moreScenarios" appearance="subtle" onClick={() => setAllScenarios(true)}>{`Show all ${data.scenarios.length} scenarios`}</Action>
              )}
            </>
          ) : (
            <>
              <h2 id="h-try">Set up your desk</h2>
              {setupRunning ? (
                <p>Setup is building {data.setup!.projectKey}: {data.setup!.phase === 'build' ? 'creating the project' : `${count(data.setup!.created)} of ${count(data.setup!.total)} requests loaded`}.</p>
              ) : (
                <p>Build a sample desk of constructed expense claims to try every scenario, or connect your own service project.</p>
              )}
              {data.isAdmin ? (
                <Action infoId="home.setupSample" appearance="primary" onClick={onSetup}>{setupRunning ? 'See progress' : 'Set up the sample desk'}</Action>
              ) : (
                <p className="subtle">A Jira administrator can run Setup.</p>
              )}
            </>
          )}
        </aside>
      </div>

      <HowItWorks />
    </div>
  );
}
