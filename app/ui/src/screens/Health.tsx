// Health: is Overturned working right now? (DESIGN.md 10.3, 11.3)
// One finding line, four figures set as type, the self-check, the jobs table,
// throughput for the last 7 days, the scale tests and the last 20 events.
import { useState } from 'react';
import { invoke } from '@forge/bridge';
import SectionMessage from '@atlaskit/section-message';
import Skeleton from '@atlaskit/skeleton';
import { Loading } from '../components/Loading';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import { DayBars } from '../components/DayBars';
import { useResolver } from '../hooks/useResolver';
import { count, plural, since, usd } from '../format';
import bench from '../../../../evidence/bench-engine.json';
import { ScrollX } from '../components/ScrollX';

type Job = {
  id: string; kind: string; kindLabel: string; subject: string; state: 'queued' | 'running' | 'done' | 'failed';
  progress: { done?: number; total?: number | null; unit?: string } | null;
  startedAt: string | null; finishedAt: string | null; heartbeatAt: string | null;
  jiraCalls: number; retries429: number; requeues: number; runs: number; error: string | null; retryable: boolean;
};
type Check = { id: string; label: string; state: 'pass' | 'fix'; detail: string };
type ScaleRun = {
  id: string; scope: 'desk' | 'project' | 'site'; label: string; state: 'queued' | 'done' | 'failed'; queuedAt: string; finishedAt?: string;
  rows?: number; pages?: number; ms?: number; rowsPerSecond?: number; jiraCalls?: number; retries429?: number; error?: string;
};
type HealthData = {
  now: string; projectKey: string | null; lastEventAt: string | null; jobsRunning: number; failed24h: number;
  spend: { usd: number; calls: number; capUsd: number; aiEnabled: boolean };
  finding: { tone: 'good' | 'info' | 'attention'; text: string; jobId?: string };
  jobs: Job[];
  events: { at: string; key: string; from: string; to: string; via: string; decision: string }[];
  today: { jiraCalls: number; jira429: number; jobRuns: number; jobFailures: number };
  throughput: { day: string; scanRowsPerSec: number | null; applyRowsPerMin: number | null; rate429: number | null }[];
  selfcheck: { at: string; ms: number; checks: Check[] } | null;
  privacy: { at: string; state: 'done' | 'failed'; reported: number; closed?: number; updated?: number } | null;
  scale: ScaleRun[];
};

const STATE_WORDS: Record<Job['state'], string> = { queued: 'Waiting to run', running: 'Running', done: 'Finished', failed: 'Stopped' };
const secs = (ms?: number | null) => (ms == null ? '-' : ms < 10000 ? `${(ms / 1000).toFixed(1)} s` : ms < 120000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60000).toFixed(1)} min`);
const duration = (j: Job, now: string) => {
  if (!j.startedAt) return '-';
  const end = j.finishedAt ?? (j.state === 'running' ? now : j.heartbeatAt);
  return end ? secs(Date.parse(end) - Date.parse(j.startedAt)) : '-';
};
const progressText = (p: Job['progress']) => {
  if (!p || p.done == null) return '-';
  return p.total ? `${count(p.done)} of ${count(p.total)}` : count(p.done);
};

async function call<T>(name: string, payload?: Record<string, unknown>) {
  return (await invoke(name, payload)) as T;
}

function Figures({ d }: { d: HealthData }) {
  return (
    <dl className="figures">
      <div>
        <dt>Last event received <InfoButton id="health.lastEvent" /></dt>
        <dd>{d.lastEventAt ? since(d.lastEventAt, Date.parse(d.now)) : 'None yet'}</dd>
      </div>
      <div>
        <dt>Jobs running <InfoButton id="health.running" /></dt>
        <dd>{count(d.jobsRunning)}</dd>
      </div>
      <div>
        <dt>AI spend today <InfoButton id="health.spend" /></dt>
        <dd>{d.spend.aiEnabled ? <>{usd(d.spend.usd)} <span className="figures-of">of {usd(d.spend.capUsd)}</span></> : 'AI is off'}</dd>
      </div>
      <div>
        <dt>Stopped jobs, last 24 hours <InfoButton id="health.failed" /></dt>
        <dd>{count(d.failed24h)}</dd>
      </div>
    </dl>
  );
}

function SelfCheck({ last, privacy, onDone }: { last: HealthData['selfcheck']; privacy: HealthData['privacy']; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setErr(null);
    try { await call('selfCheck'); onDone(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const fixes = last?.checks.filter((c) => c.state === 'fix').length ?? 0;
  return (
    <section className="stack-md" aria-labelledby="h-check">
      <h3 id="h-check">Self-check</h3>
      <div className="actions-row">
        <Action infoId="health.selfcheck" onClick={run} isLoading={busy}>{last ? 'Run self-check again' : 'Run self-check'}</Action>
        {last && <span className="small subtle" aria-live="polite">{fixes ? `${plural(fixes, 'item')} to fix` : 'Every check passed'}, {since(last.at)}, {secs(last.ms)}.</span>}
      </div>
      {err && <p className="error-text" role="alert">{err}</p>}
      {last && (
        <ul className="health-checks">
          {last.checks.map((c) => (
            <li key={c.id} className={c.state === 'fix' ? 'check-bad' : undefined}>
              <span className="check-mark" aria-hidden="true" />
              <span><strong>{c.label}</strong> <span className="sr-only">{c.state === 'pass' ? 'passed' : 'needs a fix'}:</span> <span className={c.state === 'pass' ? 'subtle' : undefined}>{c.detail}</span></span>
            </li>
          ))}
        </ul>
      )}
      <p className="small subtle">{privacyLine(privacy)}</p>
    </section>
  );
}

// Weekly personal data report: closed accounts are erased, changed names refreshed.
function privacyLine(p: HealthData['privacy']): string {
  if (!p) return 'Personal data report: runs once a week. The first run has not happened yet.';
  if (p.state === 'failed') return `Personal data report: the last run, ${since(p.at)}, did not finish. It runs again next week.`;
  const closed = p.closed ? `, ${plural(p.closed, 'closed account')} erased` : '';
  const updated = p.updated ? `, ${plural(p.updated, 'changed name')} refreshed` : '';
  return `Personal data report: ${plural(p.reported, 'account')} reported ${since(p.at)}${closed}${updated}.`;
}

function Jobs({ jobs, now, onChanged }: { jobs: Job[]; now: string; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const retry = async (id: string) => {
    setBusy(id); setErr(null);
    try { await call('retryJob', { id }); onChanged(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(null);
  };
  return (
    <section className="stack-md" aria-labelledby="h-jobs">
      <h3 id="h-jobs">Jobs</h3>
      {err && <p className="error-text" role="alert">{err}</p>}
      {jobs.length === 0 ? (
        <p className="empty">Background jobs appear here: building a batch, reopening requests and scale scans.</p>
      ) : (
        <ScrollX label="Jobs">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Job</th><th scope="col">State</th><th scope="col" className="num">Progress</th><th scope="col">Started</th>
                <th scope="col" className="num">Duration</th><th scope="col" className="num">Jira calls</th><th scope="col" className="num">Retries</th>
                <th scope="col"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td><span className="nowrap">{j.kindLabel}</span> <span className="key">{j.subject}</span></td>
                  <td>
                    <span className="job-state">
                      <span className={`mark ${j.state === 'done' ? 'mark-done' : j.state === 'failed' ? 'mark-failed' : j.state === 'running' ? 'mark-running' : ''}`} aria-hidden="true" />
                      {STATE_WORDS[j.state]}
                    </span>
                    {j.error && <span className="small subtle job-error">{j.error}</span>}
                  </td>
                  <td className="num">{progressText(j.progress)}</td>
                  <td className="subtle nowrap">{j.startedAt ? since(j.startedAt, Date.parse(now)) : '-'}</td>
                  <td className="num">{duration(j, now)}</td>
                  <td className="num">{count(j.jiraCalls)}</td>
                  <td className="num">{count(j.retries429 + j.requeues)}</td>
                  <td>{j.retryable && <Action infoId="health.retry" label={`Retry ${j.kindLabel} ${j.subject}`} isLoading={busy === j.id} onClick={() => retry(j.id)}>Retry</Action>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </section>
  );
}

function Throughput({ days }: { days: HealthData['throughput'] }) {
  return (
    <section className="stack-md" aria-labelledby="h-through">
      <h3 id="h-through">Throughput, last 7 days</h3>
      <div className="daybars-pair">
        <DayBars label="Requests read a second, by scans and batch builds" unit="rows a second" points={days.map((d) => ({ day: d.day, value: d.scanRowsPerSec }))} />
        <DayBars label="Requests reopened a minute, by apply jobs" unit="rows a minute" points={days.map((d) => ({ day: d.day, value: d.applyRowsPerMin }))} />
      </div>
    </section>
  );
}

const SCOPE_WORDS = { desk: 'Refused requests on this desk', project: 'Refused requests on another project', site: 'Every issue on the site' } as const;

function Scale({ runs, isAdmin, projectKey, onStarted }: { runs: ScaleRun[]; isAdmin: boolean; projectKey: string | null; onStarted: () => void }) {
  const [scope, setScope] = useState<keyof typeof SCOPE_WORDS>('desk');
  const [project, setProject] = useState('FIN');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setErr(null);
    try { await call('startScaleScan', { scope, projectKey: project }); onStarted(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  const b = bench as { node: string; runs: { rows: number; engineMs: number; rowsPerSecond: number; counts: Record<string, number> }[] };
  return (
    <section className="stack-md" aria-labelledby="h-scale">
      <h3 id="h-scale">Scale tests</h3>
      <p className="measure">
        Each figure is from a run that happened, with its method. A scan reads requests through the same code the batch build uses, and changes nothing.
      </p>
      <ScrollX label="Scale tests">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Test</th><th scope="col">What was read</th><th scope="col" className="num">Rows</th><th scope="col" className="num">Time</th>
              <th scope="col" className="num">Rows a second</th><th scope="col" className="num">Jira calls</th><th scope="col" className="num">Rate limits</th>
            </tr>
          </thead>
          <tbody>
            {b.runs.map((r) => (
              <tr key={`bench-${r.rows}`}>
                <td className="nowrap">Engine, offline</td>
                <td>Synthetic desk, re-decided with the guard on ({b.node})</td>
                <td className="num">{count(r.rows)}</td>
                <td className="num">{secs(r.engineMs)}</td>
                <td className="num">{count(r.rowsPerSecond)}</td>
                <td className="num">-</td><td className="num">-</td>
              </tr>
            ))}
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="nowrap">Scan <span className="key">{r.id}</span></td>
                <td>{r.label}{r.state === 'queued' ? ', running' : r.state === 'failed' ? `, stopped: ${r.error}` : ''}</td>
                <td className="num">{r.rows == null ? '-' : count(r.rows)}</td>
                <td className="num">{secs(r.ms)}</td>
                <td className="num">{r.rowsPerSecond == null ? '-' : count(r.rowsPerSecond)}</td>
                <td className="num">{r.jiraCalls == null ? '-' : count(r.jiraCalls)}</td>
                <td className="num">{r.retries429 == null ? '-' : count(r.retries429)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      {isAdmin ? (
        <div className="stack-sm">
          <div className="form-row">
            <label className="field">
              <span className="field-label dev-label">Read <InfoButton id="health.scanScope" /></span>
              <select className="dev-select" value={scope} onChange={(e) => setScope(e.target.value as keyof typeof SCOPE_WORDS)}>
                {Object.entries(SCOPE_WORDS).map(([k, v]) => <option key={k} value={k}>{k === 'desk' && projectKey ? `${v} (${projectKey})` : v}</option>)}
              </select>
            </label>
            {scope === 'project' && (
              <label className="field">
                <span className="field-label dev-label">Project key <InfoButton id="health.scanProject" /></span>
                <input className="dev-input" value={project} spellCheck={false} maxLength={10} onChange={(e) => setProject(e.target.value.toUpperCase())} />
              </label>
            )}
            <Action infoId="health.scan" onClick={start} isLoading={busy}>Start scan</Action>
          </div>
          {err && <p className="error-text" role="alert">{err}</p>}
        </div>
      ) : (
        <p className="small subtle">A Jira administrator can start a scan here.</p>
      )}
    </section>
  );
}

type ApplyTest = {
  desk: { projectKey: string; phase: string; created: number; decided: number; total: number; errors: string[]; fingerprint: { match: boolean } | null } | null;
  batch: {
    id: string; state: string; counts: Record<string, number> | null; applied: { done: number; skipped: number; failed: number; total: number } | null;
    applyMs: number | null; buildMs: number | null; jiraCalls: number | null; retries429: number | null; projectKey: string; change: string; error: string | null;
  } | null;
  expected: Record<string, number>;
};

const DESK_PHASE: Record<string, string> = { build: 'Creating the project', create: 'Creating requests', decide: 'Recording decisions', verify: 'Checking the data', done: 'Ready', failed: 'Stopped' };

function ApplyTestSection({ onChanged }: { onChanged: () => void }) {
  const t = useResolver<ApplyTest>('applyTest', undefined, { pollMs: 5000 });
  const [key, setKey] = useState('OVA');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const act = async (name: string, payload?: Record<string, unknown>) => {
    setBusy(name); setErr(null);
    try { await call(name, payload); setConfirming(false); await t.reload(); onChanged(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(null);
  };
  const d = t.data?.desk ?? null;
  const b = t.data?.batch ?? null;
  const a = b?.applied ?? null;
  const owed = b?.counts?.owed ?? 0;
  return (
    <section className="stack-md" aria-labelledby="h-applytest">
      <h3 id="h-applytest">Apply test</h3>
      <p className="measure">
        Times the reopening job on 200 requests, on a separate desk so the demo desk stays as it is. Approving moves each request to Redress review, links it, posts a public comment to its requester and records the change on it.
      </p>
      {!d && (
        <div className="form-row">
          <label className="field">
            <span className="field-label dev-label">Project key <InfoButton id="health.applyKey" /></span>
            <input className="dev-input" value={key} spellCheck={false} maxLength={10} onChange={(e) => setKey(e.target.value.toUpperCase())} />
          </label>
          <Action infoId="health.applyDesk" onClick={() => act('startApplyDesk', { projectKey: key })} isLoading={busy === 'startApplyDesk'}>Build the apply-test desk</Action>
        </div>
      )}
      {d && d.phase !== 'done' && (
        <div className="stack-sm">
          <p aria-live="polite">{DESK_PHASE[d.phase] ?? d.phase} on {d.projectKey}: {count(d.created)} of {count(d.total)} created, {count(d.decided)} decided.</p>
          {d.phase === 'failed' && (
            <>
              <p className="small subtle">{d.errors[d.errors.length - 1]}</p>
              <div><Action infoId="health.applyDesk" onClick={() => act('retryApplyDesk')} isLoading={busy === 'retryApplyDesk'}>Retry building the desk</Action></div>
            </>
          )}
        </div>
      )}
      {d?.phase === 'done' && (!b || b.state === 'failed') && (
        <div className="stack-sm">
          <p>Desk {d.projectKey} is ready: {count(d.total)} requests{d.fingerprint?.match ? ', matching the seed exactly' : ''}.</p>
          {b?.state === 'failed' && <p className="small subtle">The last batch did not finish: {b.error}</p>}
          <div><Action infoId="health.applyBatch" onClick={() => act('startApplyBatch')} isLoading={busy === 'startApplyBatch'}>Build the batch</Action></div>
        </div>
      )}
      {b?.state === 'building' && <p aria-live="polite">Building batch {b.id}: reading {d?.projectKey} and its decline notes.</p>}
      {b?.state === 'ready' && (
        <div className="stack-sm">
          <p>
            Batch <span className="key">{b.id}</span>: {plural(owed, 'request')} in Now a yes, {count(b.counts?.held ?? 0)} held, {count(b.counts?.notOwed ?? 0)} not owed
            {b.buildMs != null ? `, built in ${secs(b.buildMs)}` : ''}.
          </p>
          {!confirming ? (
            <div><Action infoId="health.applyApprove" appearance="primary" isDisabled={!owed} onClick={() => setConfirming(true)}>{`Approve and reopen ${plural(owed, 'request')}`}</Action></div>
          ) : (
            <div className="stack-sm">
              <p className="small">This reopens {plural(owed, 'request')} on {b.projectKey} and posts a public comment to each requester. It cannot be undone from here.</p>
              <div className="actions-row">
                <Action infoId="health.applyApprove" appearance="primary" onClick={() => act('approveBatch', { id: b.id })} isLoading={busy === 'approveBatch'}>Yes, reopen them</Action>
                <Action infoId="health.applyBack" appearance="subtle" onClick={() => setConfirming(false)}>Not now</Action>
              </div>
            </div>
          )}
        </div>
      )}
      {b?.state === 'applying' && a && (
        <div className="actions-row">
          <p aria-live="polite">Reopening on {b.projectKey}: {count(a.done + a.skipped + a.failed)} of {count(a.total)}.</p>
          <Action infoId="batch.cancel" appearance="subtle" onClick={() => act('cancelApply', { id: b.id })} isLoading={busy === 'cancelApply'}>Cancel</Action>
        </div>
      )}
      {b && ['applied', 'cancelled', 'stopped'].includes(b.state) && a && (
        <p className="finding" aria-live="polite">
          {b.id}: {plural(a.done, 'request')} reopened{a.skipped ? `, ${a.skipped} skipped` : ''}{a.failed ? `, ${a.failed} not reopened` : ''} in {secs(b.applyMs)},
          {' '}{plural(b.jiraCalls ?? 0, 'Jira call')}, {plural(b.retries429 ?? 0, 'rate-limit retry', 'rate-limit retries')}.
        </p>
      )}
      {err && <p className="error-text" role="alert">{err}</p>}
    </section>
  );
}

function Events({ events }: { events: HealthData['events'] }) {
  return (
    <section className="stack-md" aria-labelledby="h-events">
      <h3 id="h-events">Recent events</h3>
      {events.length === 0 ? (
        <p className="empty">Every status change on the desk is listed here with what Overturned decided.</p>
      ) : (
        <ScrollX label="Recent events">
          <table className="table">
            <thead><tr><th scope="col">When</th><th scope="col">Request</th><th scope="col">Status change</th><th scope="col">Decision</th></tr></thead>
            <tbody>
              {events.map((e, i) => (
                <tr key={`${e.at}-${i}`}>
                  <td className="subtle nowrap">{since(e.at)}</td>
                  <td className="key">{e.key}</td>
                  <td>{e.from} to {e.to}</td>
                  <td>{e.decision}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </section>
  );
}

export function Health({ isAdmin }: { isAdmin: boolean }) {
  const h = useResolver<HealthData>('health', undefined, { pollMs: 10000 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (h.loading && !h.data) return <Loading what="health" className="stack-md">{[0, 1, 2].map((i) => <Skeleton key={i} width="100%" height="44px" />)}</Loading>;
  if (h.error && !h.data) return <SectionMessage appearance="error" title="Health could not load"><p>{h.error}</p></SectionMessage>;
  const d = h.data as HealthData;
  const findingJob = d.finding.jobId ? d.jobs.find((j) => j.id === d.finding.jobId) : null;
  const retry = async (id: string) => {
    setBusy(true); setErr(null);
    try { await call('retryJob', { id }); await h.reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <section className="stack-lg" aria-labelledby="h-health">
      <div className="stack-md">
        <h2 id="h-health">Health</h2>
        <div className="actions-row">
          <p className={`finding finding-${d.finding.tone}`} aria-live="polite">{d.finding.text}</p>
          {findingJob?.retryable && <Action infoId="health.retry" label={`Retry ${findingJob.kindLabel} ${findingJob.subject}`} isLoading={busy} onClick={() => retry(findingJob.id)}>Retry</Action>}
        </div>
        {err && <p className="error-text" role="alert">{err}</p>}
        <Figures d={d} />
        <p className="small subtle">
          Today: {plural(d.today.jiraCalls, 'Jira call')}, {plural(d.today.jira429, 'rate-limit retry', 'rate-limit retries')}, {plural(d.today.jobRuns, 'job run')}.
        </p>
      </div>
      <SelfCheck last={d.selfcheck} privacy={d.privacy} onDone={h.reload} />
      <Jobs jobs={d.jobs} now={d.now} onChanged={h.reload} />
      <Throughput days={d.throughput} />
      <Scale runs={d.scale} isAdmin={isAdmin} projectKey={d.projectKey} onStarted={h.reload} />
      {isAdmin && <ApplyTestSection onChanged={h.reload} />}
      <Events events={d.events} />
    </section>
  );
}
