// Where an apply run ends (DESIGN.md 7.6). Pure, so cancel and resume are
// unit-tested without Forge.
//
// After each run of the apply job:
//   - a person pressed Cancel        -> "cancelled"; rows already done stay done
//   - the run hit its time budget, or rows are still queued or running
//                                     -> "continue" in a fresh run
//   - otherwise                       -> "applied"
export function applyCounts(rows) {
  const owed = rows.filter((r) => r.lane === 'owed' && r.apply);
  const count = (st) => owed.filter((r) => r.apply.state === st).length;
  return { done: count('done'), skipped: count('skipped'), failed: count('failed'), total: owed.length };
}

export function applyOutcome(rows, { cancelRequested = null, stopped = false } = {}) {
  const applied = applyCounts(rows);
  if (cancelRequested) return { state: 'cancelled', applied, cancelNote: `cancelled after ${applied.done} of ${applied.total}` };
  const pending = rows.some((r) => r.lane === 'owed' && r.apply && ['queued', 'running'].includes(r.apply.state));
  if (stopped || pending) return { state: 'continue', applied };
  return { state: 'applied', applied };
}
