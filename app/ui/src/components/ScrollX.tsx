// A sideways scroll box for wide tables and code. It joins the tab order only
// while its content is wider than the box, so keyboard users can scroll it.
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function ScrollX({ label, children, className = 'table-scroll' }: { label: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setWide(el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={className} {...(wide ? { tabIndex: 0, role: 'region', 'aria-label': `${label}, scrolls sideways` } : {})}>
      {children}
    </div>
  );
}
