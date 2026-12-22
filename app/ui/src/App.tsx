// The global page: title row, tabs, the current screen, the stack strip.
// Tabs are a real tablist (arrow keys move between them); below 768 px they
// become a select labelled with the current tab (DESIGN.md 12.2, 12.7).
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { view } from '@forge/bridge';
import { InfoButton } from './components/InfoButton';
import { StackStrip } from './components/StackStrip';
import { Home } from './screens/Home';
import { Setup } from './screens/Setup';
import { Sandbox } from './screens/Sandbox';
import { Reversals } from './screens/Reversals';
import { Review } from './screens/Review';
import { Records } from './screens/Records';
import { Developers } from './screens/Developers';
import { Health } from './screens/Health';
import { Evidence } from './screens/Evidence';
import { useResolver } from './hooks/useResolver';
import type { HomeData } from './types';
import type { InfoId } from './copy/info';

type Tab = { key: string; name: string; info: InfoId };
const TABS: Tab[] = [
  { key: 'home', name: 'Home', info: 'nav.home' },
  { key: 'reversals', name: 'Reversals', info: 'nav.reversals' },
  { key: 'records', name: 'Records', info: 'nav.records' },
  { key: 'evidence', name: 'Evidence', info: 'nav.evidence' },
  { key: 'sandbox', name: 'Sandbox', info: 'nav.sandbox' },
  { key: 'developers', name: 'Developers', info: 'nav.developers' },
  { key: 'health', name: 'Health', info: 'nav.health' },
  { key: 'setup', name: 'Setup', info: 'nav.setup' },
];

export function App() {
  const [tab, setTab] = useState('home');
  const home = useResolver<HomeData>('home', undefined, { pollMs: 15000 });
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  // Deep links: the page URL's last segment picks the tab.
  useEffect(() => {
    view.getContext().then((ctx) => {
      const sub = (ctx as { extension?: { location?: string } })?.extension?.location ?? '';
      const hit = TABS.find((t) => sub.endsWith(`/${t.key}`));
      if (hit) setTab(hit.key);
    }).catch(() => {});
  }, []);

  const visible = TABS.filter((t) => t.key !== 'setup' || home.data?.isAdmin);
  const active = TABS.find((t) => t.key === tab);
  const [openId, setOpenId] = useState<string | null>(null);
  const go = (key: string) => { setTab(key); setOpenId(null); };
  const openReversal = (id: string) => { setTab('reversals'); setOpenId(id); };
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = visible.length;
    const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    go(visible[next].key);
    refs.current[next]?.focus();
  };

  return (
    <div className="page">
      <header className="title-row">
        <h1>Overturned</h1>
        <p className="lede">When one refusal is reversed, find everyone refused under the same rule and reopen their requests.</p>
      </header>

      <nav className="tabs" aria-label="Overturned">
        <div role="tablist" className="tablist">
          {visible.map((t, i) => (
              <button
                key={t.key}
                ref={(el) => { refs.current[i] = el; }}
                role="tab"
                type="button"
                id={`tab-${t.key}`}
                aria-selected={tab === t.key}
                aria-controls="panel"
                tabIndex={tab === t.key ? 0 : -1}
                className="tab"
                onClick={() => go(t.key)}
                onKeyDown={(e) => onKey(e, i)}
              >
                {t.name}
              </button>
          ))}
        </div>
        <label className="tab-select">
          <span className="sr-only">Screen</span>
          <select value={tab} onChange={(e) => go(e.target.value)}>
            {visible.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
          </select>
        </label>
        {active && <span className="tab-info"><InfoButton id={active.info} /></span>}
      </nav>

      <main className="panel">
        <div id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'home' && <Home data={home.data} loading={home.loading} error={home.error} onSetup={() => go('setup')} onOpen={openReversal} onChanged={home.reload} />}
        {tab === 'setup' && <Setup onDone={home.reload} />}
        {tab === 'reversals' && !openId && <Reversals onOpen={openReversal} />}
        {tab === 'reversals' && openId && <Review id={openId} onBack={() => { setOpenId(null); home.reload(); }} />}
        {tab === 'records' && <Records />}
        {tab === 'developers' && <Developers />}

        {tab === 'evidence' && <Evidence />}

        {tab === 'health' && <Health isAdmin={Boolean(home.data?.isAdmin)} />}
        {tab === 'sandbox' && <Sandbox />}
      </div>
      </main>

      {(tab === 'health' || tab === 'developers') && <StackStrip lastUsed={home.data?.lastUsed ?? {}} />}
    </div>
  );
}
