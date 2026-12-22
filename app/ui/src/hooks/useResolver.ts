// Calls a resolver and keeps its data, loading and error state together.
import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';

export function useResolver<T>(name: string, payload?: Record<string, unknown>, { pollMs }: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const key = JSON.stringify(payload ?? {});

  const reload = useCallback(async () => {
    try {
      setData((await invoke(name, payload)) as T);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (!pollMs) return;
    const t = window.setInterval(reload, pollMs);
    return () => window.clearInterval(t);
  }, [pollMs, reload]);

  return { data, error, loading, reload };
}

export async function call<T>(name: string, payload?: Record<string, unknown>): Promise<T> {
  return (await invoke(name, payload)) as T;
}
