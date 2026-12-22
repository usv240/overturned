// The "i" beside every control (DESIGN.md 12.4).
// Opens after 300 ms of hover, at once on focus or click; closes on Escape,
// blur, a second click or a click outside. Once one has been open in the last
// moment, the next one opens at once and without animation.
import { useEffect, useId, useRef, useState } from 'react';
import Popup from '@atlaskit/popup';
import { INFO, type InfoId } from '../copy/info';

let lastOpenAt = 0; // shared by every InfoButton on the page
const WARM_MS = 600;
const HOVER_DELAY_MS = 300;

export function InfoButton({ id, label }: { id: InfoId; label?: string }) {
  const entry = INFO[id];
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const [pinned, setPinned] = useState(false); // opened by click or Enter
  const timer = useRef<number | undefined>(undefined);
  const titleId = useId();

  const show = (how: 'hover' | 'focus' | 'click') => {
    window.clearTimeout(timer.current);
    const warm = Date.now() - lastOpenAt < WARM_MS;
    const go = () => { setInstant(warm); setOpen(true); lastOpenAt = Date.now(); };
    if (how === 'hover' && !warm) timer.current = window.setTimeout(go, HOVER_DELAY_MS);
    else go();
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    if (open) lastOpenAt = Date.now();
    setOpen(false);
    setPinned(false);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <Popup
      isOpen={open}
      onClose={hide}
      placement="bottom-start"
      role="dialog"
      titleId={titleId}
      shouldReturnFocus
      autoFocus={pinned}
      content={() => (
        <div className={`info-pop${instant ? ' is-instant' : ''}`}>
          <p className="info-title" id={titleId}>{entry.title}</p>
          <p className="info-label">What it does</p>
          <p>{entry.what}</p>
          <p className="info-label">Why it is here</p>
          <p>{entry.why}</p>
        </div>
      )}
      trigger={(triggerProps) => (
        <button
          {...triggerProps}
          type="button"
          className="info-btn"
          aria-label={`About ${label ?? entry.title}`}
          aria-expanded={open}
          onMouseEnter={() => show('hover')}
          onMouseLeave={() => { if (!pinned) hide(); }}
          onFocus={() => show('focus')}
          onBlur={() => { if (!pinned) hide(); }}
          onClick={() => { if (open && pinned) hide(); else { setPinned(true); show('click'); } }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.25" />
            <rect x="7.25" y="7" width="1.5" height="4.5" rx="0.75" fill="currentColor" />
            <circle cx="8" cy="4.9" r="0.95" fill="currentColor" />
          </svg>
        </button>
      )}
    />
  );
}
