// Home, below the fold (DESIGN.md 12.3): "How it works" as four crops of the
// app's own interface, and "Why it matters" as three sourced facts. The crops
// show scenario S1 on the quick sample desk, run through the real engine by
// scripts/build-how-it-works.mjs, so every figure here is one the app produces.
import Lozenge from '@atlaskit/lozenge';
import { InfoButton } from './InfoButton';
import { count, dateWords, usd } from '../format';
import how from '../copy/howItWorks.json';
import type { InfoId } from '../copy/info';

const c = how.changes[0];
const LANES = [
  { name: 'Now a yes', n: how.counts.owed },
  { name: 'Needs a person', n: how.counts.held },
  { name: 'Not owed', n: how.counts.notOwed },
  { name: 'Already handled', n: how.counts.handled },
];
const row = how.owed[0];

const FACTS: { figure: string; text: string; source: string; info: InfoId }[] = [
  {
    figure: '43,372',
    text: 'US checking and savings complaints were closed with an explanation and no money, in the same company, issue, sub-issue and month in which 8,269 others got money back.',
    source: 'CFPB complaint database, checking and savings, 2025',
    info: 'home.factCfpb',
  },
  {
    figure: 'DISP 1.3.6 G',
    text: 'UK guidance says firms should consider the customers who did not complain when one complaint shows a wider problem.',
    source: 'FCA Handbook, Dispute resolution: complaints',
    info: 'home.factFca',
  },
  {
    figure: '4 years',
    text: 'An Apache request refused in 2015 was fixed in 2019, and the request itself was never updated.',
    source: 'Apache Jira, BCEL-105',
    info: 'home.factApache',
  },
];

export function HowItWorks() {
  return (
    <>
      <section aria-labelledby="h-how" className="stack-md how">
        <div className="section-head">
          <h2 id="h-how">How it works</h2>
          <InfoButton id="home.howItWorks" />
        </div>
        <ol className="how-steps">
          <li>
            <p className="how-step"><span className="how-n">1</span>An approver reverses one refusal and says why.</p>
            <div className="crop" aria-hidden="true">
              <p className="crop-line"><span className="key">{how.reversed.key}</span> <span className="subtle">{how.reversed.summary}</span></p>
              <p className="crop-line crop-status"><Lozenge appearance="removed">Declined</Lozenge><span className="subtle">to</span><Lozenge appearance="success">Approved</Lozenge></p>
              <p className="crop-quote">{how.reversed.note}</p>
            </div>
          </li>
          <li>
            <p className="how-step"><span className="how-n">2</span>Overturned reads the rule that changed, and a person confirms it.</p>
            <div className="crop" aria-hidden="true">
              <p className="rule-name">{c.category} limit</p>
              <p className="rule-values crop-values">
                <del>{usd(c.from)}</del>
                <span className="rule-arrow">to</span>
                <ins>{usd(c.to)}</ins>
              </p>
              <p className="crop-line subtle">Applies from {dateWords(how.effectiveFrom)}</p>
            </div>
          </li>
          <li>
            <p className="how-step"><span className="how-n">3</span>Every earlier refusal is sorted, with a reason on each one.</p>
            <div className="crop" aria-hidden="true">
              <ul className="crop-lanes">
                {LANES.map((l, i) => <li key={l.name} className={i === 0 ? 'on' : undefined}>{l.name} <span className="count">{count(l.n)}</span></li>)}
              </ul>
              <p className="crop-line"><span className="key">{row.key}</span> <span className="num">{usd(row.amount)}</span></p>
              <p className="crop-line subtle">{row.reason[0].toUpperCase() + row.reason.slice(1)}.</p>
            </div>
          </li>
          <li>
            <p className="how-step"><span className="how-n">4</span>One approval reopens them, and each requester is told.</p>
            <div className="crop" aria-hidden="true">
              <p className="crop-line subtle">Comment on {row.key}, visible to the requester</p>
              <div className="comment-preview"><p>{how.comment}</p></div>
            </div>
          </li>
        </ol>
        <p className="small subtle measure">
          Scenario S1 from the published sample desk, so the request keys are from that desk. Run through the engine over the category the rule covers: {count(how.counts.owed)} requests now a yes, {count(how.counts.held)} for a person, {count(how.counts.notOwed)} still refused, {count(how.counts.handled)} already handled.
        </p>
      </section>

      <section aria-labelledby="h-why" className="stack-md why">
        <h2 id="h-why">Why it matters</h2>
        <ul className="facts">
          {FACTS.map((f) => (
            <li key={f.info}>
              <p className="fact-figure">{f.figure}</p>
              <p>{f.text}</p>
              <p className="fact-source subtle small">{f.source} <InfoButton id={f.info} /></p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
