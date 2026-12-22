// The full path on the sample desk, ticked from real state on this site: what a
// new visitor (or a judge) has tried and what is left. Hidden once all is done.
import { InfoButton } from './InfoButton';
import type { HomeData } from '../types';

export function JudgePath({ data }: { data: HomeData }) {
  const st = data.scenarioStates ?? {};
  const s1 = st.S1?.state ?? null;
  const tricks = data.scenarios.filter((s) => s.trick).map((s) => st[s.id]?.state);
  const steps = [
    { label: 'Build the sample desk', hint: 'Setup, about 10 minutes', done: Boolean(data.config?.sample?.seeded) },
    { label: 'Replay S1', hint: 'one reversed refusal', done: Boolean(st.S1?.reversalId) },
    { label: 'Confirm its rule', hint: 'on the Review screen', done: s1 === 'confirmed' || s1 === 'applied' },
    { label: 'Reopen the batch', hint: 'one approval', done: Boolean(data.anyApplied) || s1 === 'applied' },
    { label: 'Ask the Rovo agent', hint: 'in Rovo chat', done: Boolean(data.lastUsed?.rovoAgent) },
    { label: 'Replay a reversal that changes nothing', hint: 'S5 to S9', done: tricks.some((t) => t === 'no_rule' || t === 'dismissed') },
  ];
  const left = steps.filter((s) => !s.done).length;
  if (left === 0) return null;
  const next = steps.findIndex((s) => !s.done);
  return (
    <section className="path" aria-labelledby="h-path">
      <h2 id="h-path" className="path-title">
        The full path: {steps.length - left} of {steps.length} done <InfoButton id="home.path" />
      </h2>
      <ol className="path-steps">
        {steps.map((s, i) => (
          <li key={s.label} className={s.done ? 'path-done' : i === next ? 'path-next' : undefined} aria-current={i === next ? 'step' : undefined}>
            <span className="path-mark" aria-hidden="true">{s.done ? '' : i + 1}</span>
            <span>
              <span className="path-label">{s.label}</span>
              <span className="sr-only">{s.done ? ', done' : i === next ? ', next' : ''}</span>
              <span className="path-hint">{s.hint}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
