import { useCallback, useEffect, useState } from 'react';
import type { Goal, Step, VaultState } from '../shared/types.ts';
import { useSeen, useVault } from './api.ts';
import { GoalDrawer } from './components/GoalDrawer.tsx';
import { FocusProvider } from './focus/FocusContext.tsx';
import { Calendar } from './views/Calendar.tsx';
import { Goals } from './views/Goals.tsx';
import { Timeline } from './views/Timeline.tsx';
import { Today } from './views/Today.tsx';
import { ForestWorld } from './views/ForestWorld.tsx';

const TABS = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'calendario', label: 'Calendário' },
  { id: 'linha', label: 'Linha do tempo' },
  { id: 'metas', label: 'Metas' },
  { id: 'floresta', label: 'Floresta' },
] as const;
type Tab = (typeof TABS)[number]['id'];

type Toast = { id: number; text: string; tone?: 'error' };

export function App() {
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'hoje');
  const [openGoalId, setOpenGoalId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const pushToast = useCallback((text: string, tone?: 'error') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const onAdded = useCallback((paths: string[], s: VaultState) => {
    for (const p of paths) {
      const note = s.notes.find((n) => n.path === p);
      const goal = s.goals.find((g) => note?.goals.includes(g.id));
      if (note && goal) pushToast(`📝 Nova nota em ${goal.name}: ${note.name}`);
    }
  }, [pushToast]);

  const { state, live, toggle, replace } = useVault(onAdded);
  const { seen, markSeen } = useSeen(state?.goals.map((g) => g.id) ?? []);

  useEffect(() => { location.hash = tab; }, [tab]);
  useEffect(() => {
    const onHash = () => {
      const next = location.hash.slice(1);
      if (TABS.some((t) => t.id === next)) setTab(next as Tab);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const onToggle = useCallback(async (step: Step) => {
    try { await toggle(step); } catch (e) { pushToast((e as Error).message, 'error'); }
  }, [toggle, pushToast]);

  const openGoal = useCallback((g: Goal) => { setOpenGoalId(g.id); markSeen(g.id); }, [markSeen]);
  const closeGoal = useCallback(() => {
    if (openGoalId) markSeen(openGoalId);
    setOpenGoalId(null);
  }, [openGoalId, markSeen]);

  if (!state) return <div className="loading">Lendo o vault…</div>;
  const openGoalObj = state.goals.find((g) => g.id === openGoalId);

  return (
    <FocusProvider onToggle={onToggle} notify={pushToast} onState={replace} state={state} onOpenGoal={openGoal}>
    <div className="app">
      <nav className="topbar">
        <div className="brand">🧠 cérebro</div>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-on' : ''} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <span
          className={`streak-pill ${state.focus.streak ? 'is-on' : ''} ${state.focus.completedToday ? 'is-today' : ''}`}
          title={`${state.focus.streak} ${state.focus.streak === 1 ? 'dia seguido' : 'dias seguidos'} com tudo feito · recorde ${state.focus.best}${state.focus.completedToday ? ' · hoje já conta' : ''}`}
        >
          🔥 {state.focus.streak}
        </span>
        <div className={`live ${live ? 'is-live' : ''}`} title={live ? 'Sincronizado com o vault' : 'Reconectando…'}>
          <span className="live-dot" />{live ? 'ao vivo' : 'offline'}
        </div>
      </nav>

      <main className="content">
        {tab === 'hoje' && <Today state={state} seen={seen} onToggle={onToggle} onOpenGoal={openGoal} onError={(m) => pushToast(m, 'error')} />}
        {tab === 'calendario' && <Calendar state={state} onToggle={onToggle} onOpenGoal={openGoal} />}
        {tab === 'linha' && <Timeline state={state} onOpenGoal={openGoal} />}
        {tab === 'floresta' && <ForestWorld state={state} />}
        {tab === 'metas' && <Goals state={state} seen={seen} onOpenGoal={openGoal} onError={(m) => pushToast(m, 'error')} />}
      </main>

      {openGoalObj && (
        <GoalDrawer goal={openGoalObj} state={state} seenAt={seen[openGoalObj.id] ?? Date.now()} onClose={closeGoal} onToggle={onToggle} onError={(m) => pushToast(m, 'error')} onOpenGoal={openGoal} />
      )}

      <div className="toasts">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tone === 'error' ? 'is-error' : ''}`}>{t.text}</div>)}
      </div>
    </div>
    </FocusProvider>
  );
}
