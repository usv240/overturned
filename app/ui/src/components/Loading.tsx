// Wraps skeletons so a screen reader hears what is loading; the skeletons stay visual only.
import type { ReactNode } from 'react';

export function Loading({ what, className, children }: { what: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Loading {what}.</span>
      <div aria-hidden="true" className={className}>{children}</div>
    </div>
  );
}
