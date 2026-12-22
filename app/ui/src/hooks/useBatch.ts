// One shared, self-pacing subscription per batch, so the lanes and the decision
// panel always show the same state from one resolver call. It polls every 3 s
// while the batch is building or being applied, and stops when it settles.
import { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import type { Batch } from '../types';

type Entry = { data: Batch | null; error: string | null; listeners: Set<() => void>; timer: number | null; inflight: boolean };
const entries = new Map<string, Entry>();
const BUSY = ['building', 'applying'];

function entry(id: string): Entry {
  let e = entries.get(id);
  if (!e) { e = { data: null, error: null, listeners: new Set(), timer: null, inflight: false }; entries.set(id, e); }
  return e;
}

async function fetchBatch(id: string) {
  const e = entry(id);
  if (e.inflight) return;
  e.inflight = true;
  try { e.data = (await invoke('batch', { id })) as Batch; e.error = null; } catch (err) { e.error = err instanceof Error ? err.message : String(err); }
  e.inflight = false;
  e.listeners.forEach((l) => l());
  schedule(id);
}

function schedule(id: string) {
  const e = entry(id);
  if (e.timer) window.clearTimeout(e.timer);
  e.timer = null;
  if (e.listeners.size && (!e.data || BUSY.includes(e.data.state))) e.timer = window.setTimeout(() => fetchBatch(id), 3000);
}

/** Fetches now and resumes polling: call after an action changes the batch. */
export const reloadBatch = (id: string) => fetchBatch(id);

export function useBatch(id: string) {
  const e = entry(id);
  const [, tick] = useState(0);
  useEffect(() => {
    const l = () => tick((n) => n + 1);
    e.listeners.add(l);
    if (!e.data && !e.inflight) fetchBatch(id); else schedule(id);
    return () => { e.listeners.delete(l); if (!e.listeners.size && e.timer) { window.clearTimeout(e.timer); e.timer = null; } };
  }, [id, e]);
  return { data: e.data, error: e.error, reload: () => fetchBatch(id) };
}
