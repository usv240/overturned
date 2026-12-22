// Setup (admins): a checklist that shows its own progress (DESIGN.md 12.3).
// The sample desk, built from nothing; or your own desk, mapped (OwnDesk).
import { useEffect, useState } from 'react';
import Textfield from '@atlaskit/textfield';
import ProgressBar from '@atlaskit/progress-bar';
import SectionMessage from '@atlaskit/section-message';
import { Action } from '../components/Action';
import { InfoButton } from '../components/InfoButton';
import { call, useResolver } from '../hooks/useResolver';
import { count, plural, since } from '../format';
import type { SetupStatus, StepState } from '../types';
import { OwnDesk } from './OwnDesk';

const LOAD_STEPS = [
  { phase: 'create', label: 'Load the requests' },
  { phase: 'decide', label: 'Record the approvers\' decisions' },
  { phase: 'verify', label: 'Check the data against the published fingerprint' },
] as const;
const ORDER = ['build', 'create', 'decide', 'verify', 'done'];

function loadState(s: SetupStatus, phase: string): StepState {
  const at = ORDER.indexOf(s.phase === 'failed' ? (s.errors.length ? guessFailed(s) : 'build') : s.phase);
  const me = ORDER.indexOf(phase);
  if (s.phase === 'failed' && at === me) return 'failed';
  return at > me ? 'done' : at === me ? 'running' : 'todo';
}
function guessFailed(s: SetupStatus) {
  const last = s.errors[s.errors.length - 1] ?? '';
  return ORDER.find((p) => last.startsWith(`${p}:`)) ?? (s.steps.some((x) => x.state === 'failed') ? 'build' : 'create');
}

const WORD: Record<StepState, string> = { todo: 'To do', running: 'Running', done: 'Done', failed: 'Stopped' };

function Mark({ state }: { state: StepState }) {
  return <span className={`mark mark-${state}`} aria-hidden="true" />;
}

export function Setup({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState('OVT');
  const [preset, setPreset] = useState<'quick' | 'full'>('quick');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [another, setAnother] = useState(false);
  const status = useResolver<SetupStatus | null>('setupStatus', undefined, { pollMs: 3000 });
  // Before the first setup the resolver answers null, which can arrive as an
  // empty object; only a status with its steps counts as a setup run.
  const s = status.data && Array.isArray(status.data.steps) ? status.data : null;
  const running = Boolean(s && !['done', 'failed'].includes(s.phase));

  useEffect(() => { if (s?.phase === 'done') onDone(); }, [s?.phase, onDone]);

  const act = async (name: string, payload?: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try { await call(name, payload); await status.reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  const progress = s && (s.phase === 'create' ? s.created / s.total : s.phase === 'decide' ? s.decided / s.total : null);

  return (
    <div className="stack-lg">
      <section aria-labelledby="h-sample" className="stack-md">
        <h2 id="h-sample">Sample desk</h2>
        <p className="measure">
          Setup creates a new service project of constructed expense claims, with the approvers' decisions and decline notes,
          so every scenario can be replayed. It never changes a project it did not create.
        </p>

        {s?.phase === 'done' && !another && (
          <p>
            {s.projectKey} is set up.{' '}
            <Action infoId="setup.another" appearance="subtle" onClick={() => { setAnother(true); setKey(''); }}>Build another sample desk</Action>
          </p>
        )}
        {(!s || another) && (
          <div className="form-row">
            <label className="field">
              <span className="field-label">Project key <InfoButton id="setup.projectKey" /></span>
              <Textfield value={key} onChange={(e) => setKey((e.target as HTMLInputElement).value.toUpperCase())} width="small" aria-label="Project key" />
            </label>
            <fieldset className="field">
              <legend className="field-label">Desk size <InfoButton id="setup.preset" /></legend>
              <div className="segmented">
                <label><input type="radio" name="preset" checked={preset === 'quick'} onChange={() => setPreset('quick')} /> <span>Quick, 240 requests</span></label>
                <label><input type="radio" name="preset" checked={preset === 'full'} onChange={() => setPreset('full')} /> <span>Full, 1,034 requests</span></label>
              </div>
            </fieldset>
            <Action infoId="setup.start" appearance="primary" isLoading={busy} onClick={() => act('startSetup', { projectKey: key, preset })}>
              Build the sample desk
            </Action>
          </div>
        )}
        {err && <SectionMessage appearance="error" title="Setup did not start"><p>{err}</p></SectionMessage>}
      </section>

      {s && (
        <section aria-labelledby="h-progress" className="stack-md">
          <h2 id="h-progress">{s.phase === 'done' ? `${s.projectKey} is ready` : `Building ${s.projectKey}`}</h2>
          <p className="subtle">{s.presetLabel}. Started {since(s.startedAt)}{s.finishedAt ? `, finished ${since(s.finishedAt)}, in ${Math.max(1, Math.round((Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60000))} min` : ''}.</p>

          <ol className="checklist" aria-live="polite">
            {s.steps.map((st) => (
              <li key={st.name} className={`step step-${st.state}`}>
                <Mark state={st.state} />
                <span className="step-label">{st.label}</span>
                <span className="step-state">{WORD[st.state]}</span>
                {st.detail && <span className="step-detail">{st.detail}</span>}
              </li>
            ))}
            {LOAD_STEPS.map((ls) => {
              const state = loadState(s, ls.phase);
              const detail = ls.phase === 'create' ? `${count(s.created)} of ${count(s.total)} created`
                : ls.phase === 'decide' ? `${count(s.decided)} decided, ${count(s.noted)} decline notes`
                : s.fingerprint ? (s.fingerprint.match ? `Matches, ${count(s.fingerprint.read)} requests read back` : `Differs: read ${count(s.fingerprint.read)}`) : undefined;
              return (
                <li key={ls.phase} className={`step step-${state}`}>
                  <Mark state={state} />
                  <span className="step-label">{ls.label}{ls.phase === 'verify' && <> <InfoButton id="setup.fingerprint" /></>}</span>
                  <span className="step-state">{WORD[state]}</span>
                  {state !== 'todo' && detail && <span className="step-detail">{detail}</span>}
                </li>
              );
            })}
          </ol>

          {running && progress != null && (
            <ProgressBar value={progress} ariaLabel={`${Math.round(progress * 100)} percent of requests`} />
          )}

          {s.fingerprint && (
            <p className="hash">
              <span className="subtle">Fingerprint</span> <code>{s.fingerprint.got.slice(0, 16)}</code>
              {s.fingerprint.match ? ' matches the published hash.' : ` differs from the published ${s.fingerprint.expected.slice(0, 16)}.`}
            </p>
          )}

          {s.errorCount > 0 && (
            <SectionMessage appearance={s.phase === 'failed' ? 'error' : 'warning'} title={s.phase === 'failed' ? 'Setup stopped' : `${plural(s.errorCount, 'request')} could not be loaded as planned`}>
              <ul className="errors">{s.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </SectionMessage>
          )}
          {s.resolvedCount > 0 && s.phase === 'done' && (
            <p className="subtle">{plural(s.resolvedCount, 'step')} stopped once and finished on retry.</p>
          )}
          {s.phase === 'failed' && (
            <Action infoId="setup.retry" isLoading={busy} onClick={() => act('retrySetup')}>Retry from the stopped step</Action>
          )}
        </section>
      )}

      <OwnDesk onSaved={onDone} />
    </div>
  );
}
