// The engine is plain JavaScript shared with the backend (../../src/engine).
declare module '*/engine/redecide.js' {
  export function redecideLanes(all: unknown[], policy: unknown, change: unknown, reversal: unknown, opts?: unknown): {
    rows: Array<{ key: string; lane: 'owed' | 'held' | 'notOwed' | 'handled'; code: string; reason: string; before?: Array<{ reason: string }>; after?: Array<{ reason: string }>; guard?: { sentence: string; kind: string }[] | null }>;
    counts: Record<'owed' | 'held' | 'notOwed' | 'handled', number>;
  };
}
declare module '*/engine/policy.js' {
  export function describeChange(c: unknown, policy?: unknown): string;
  export function withUnit(n: number, unit?: string): string;
  export function findFieldRule(policy: unknown, id: string): { id: string; label: string; op: 'min' | 'max'; limit: number; unit?: string; category?: string; field?: string; days?: { from: string; to: string } } | undefined;
  export function fieldRuleProblems(list: unknown[], fields?: string[] | null): string[];
}
