import { useCallback, useEffect, useState } from 'react';
import type { ServerEvent, Step, VaultState } from '../shared/types.ts';

/** Live vault state pushed by the server via Server-Sent Events. */
export function useVault(onAdded: (paths: string[], state: VaultState) => void) {
  const [state, setState] = useState<VaultState | null>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const source = new EventSource('/api/events');
    source.onopen = () => setLive(true);
    source.onerror = () => setLive(false); // EventSource reconnects on its own
    source.onmessage = (e) => {
      const event = JSON.parse(e.data) as ServerEvent;
      setState(event.state);
      if (event.added.length) onAdded(event.added, event.state);
    };
    return () => source.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = useCallback(async (step: Step) => {
    const res = await fetch('/api/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: step.path, line: step.line, raw: step.raw }),
    });
    const body = await res.json();
    if (body.state) setState(body.state);
    else if (res.ok) setState(body);
    if (!res.ok) throw new Error(body.error ?? 'Erro ao salvar');
  }, []);

  return { state, live, toggle, replace: setState };
}

const SEEN_KEY = 'cerebro.seen';

/** Per-goal "last opened" timestamps, used to flag notes created since then as new. */
export function useSeen(goalIds: string[]) {
  const [seen, setSeen] = useState<Record<string, number>>(() =>
    JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}'),
  );

  useEffect(() => {
    // Goals seen for the first time start "caught up" so old notes don't show as new.
    const missing = goalIds.filter((id) => !(id in seen));
    if (!missing.length) return;
    const next = { ...seen };
    for (const id of missing) next[id] = Date.now();
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    setSeen(next);
  }, [goalIds.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const markSeen = useCallback((id: string) => {
    setSeen((prev) => {
      const next = { ...prev, [id]: Date.now() };
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return { seen, markSeen };
}
