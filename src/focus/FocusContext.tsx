import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { FocusSession, Goal, Step, VaultState } from '../../shared/types.ts';
import { Countdown } from './Countdown.tsx';
import { FocusScreen } from './FocusScreen.tsx';
import { audio, brownNoise, setNoiseVolume, sfx } from './sound.ts';
import { StartDialog } from './StartDialog.tsx';
import { QueuePicker } from './QueuePicker.tsx';
import { candidates, planSession, type SessionDone } from './session.ts';

export type FocusTask = { id: string; label: string; goal: string; color: string; minutes: number; step?: Step };
export type Mode = 'livre' | 'p25' | 'p50';
export type Prefs = { mode: Mode; dnd: boolean; noise: boolean; noiseVolume: number; fullscreen: boolean };
export type Phase = 'foco' | 'pausa' | 'espera'; // espera = break is over, waiting for the next pomodoro

export const POMODORO = {
  p25: { focus: 25, short: 5, long: 15 },
  p50: { focus: 50, short: 10, long: 20 },
} as const;
export const TREE_MIN = 25; // free mode: one tree per 25 focused minutes

export type Active = FocusTask & {
  mode: Mode;
  phase: Phase;
  phaseDone: number; // ms already spent in this phase (excluding the running stretch)
  runningSince: number | null; // epoch ms, null = paused
  cycle: number; // pomodoros completed in this session
  sessionFocus: number; // focus ms since the last logged tree
  sessionTotal: number; // focus ms in this whole session (for display)
  sessionStart: string; // HH:MM, for the log
  estimateRung: boolean;
  planted: number; // trees planted in this session (pomodoro; free mode: those already logged)
  // Multi-task session ("get ahead"): the first task's remaining estimate is the budget,
  // later tasks queue inside it and never push the session past it.
  budget?: number; // focus ms this session may use
  queue?: FocusTask[]; // tasks to do next, in order
  done?: SessionDone[]; // tasks already finished or left in this session
  segStart?: number; // sessionTotal when the current task started
  concluded?: boolean; // the current task was concluded and the picker is open
  budgetRung?: boolean;
};

const MIN = 60_000;

type Store = { elapsed: Record<string, { ms: number; at: number }>; active: Active | null; prefs: Prefs };
const KEY = 'cerebro.timer';
const KEEP_DAYS = 21;
const DEFAULT_PREFS: Prefs = { mode: 'p25', dnd: false, noise: false, noiseVolume: 0.5, fullscreen: true };

function load(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Store | null;
    if (s?.elapsed) {
      const cutoff = Date.now() - KEEP_DAYS * 864e5;
      for (const [id, e] of Object.entries(s.elapsed)) if (e.at < cutoff) delete s.elapsed[id];
      return { ...s, prefs: { ...DEFAULT_PREFS, ...s.prefs } };
    }
  } catch { /* corrupted: start fresh */ }
  return { elapsed: {}, active: null, prefs: DEFAULT_PREFS };
}

/** Today and the current local time (the log uses local dates, like the rest of the vault). */
export function localNow(at = new Date()): { date: string; time: string } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(at);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00';
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}` };
}

export function phaseLength(a: Pick<Active, 'mode' | 'phase' | 'cycle'>): number | null {
  if (a.mode === 'livre') return null;
  const p = POMODORO[a.mode];
  if (a.phase === 'foco') return p.focus * 60_000;
  if (a.phase === 'pausa') return (a.cycle % 4 === 0 ? p.long : p.short) * 60_000;
  return 0;
}

export const runningMs = (a: Active, now: number) => (a.runningSince == null ? 0 : now - a.runningSince);

type Ctx = {
  active: Active | null;
  /** Focus time already spent on a task (ms), live for the running one. */
  elapsed: (taskId: string, now?: number) => number;
  requestStart: (task: FocusTask) => void;
  resetTask: (taskId: string) => void;
};

const FocusCtx = createContext<Ctx>({ active: null, elapsed: () => 0, requestStart: () => {}, resetTask: () => {} });
export const useFocus = () => useContext(FocusCtx);

async function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

type Props = {
  children: ReactNode;
  onToggle: (s: Step) => Promise<void>;
  notify: (text: string, tone?: 'error') => void;
  onState: (s: VaultState) => void;
  state: VaultState; // to show the goal's shortcuts on the focus screen
  onOpenGoal?: (goal: Goal) => void; // opens the goal drawer over the focus screen
};

export function FocusProvider({ children, onToggle, notify, onState, state, onOpenGoal }: Props) {
  const [store, setStore] = useState<Store>(load);
  const [dialog, setDialog] = useState<FocusTask | null>(null);
  const [countdown, setCountdown] = useState<{ task: FocusTask; prefs: Prefs } | null>(null);
  // A reload while choosing (task concluded, clock waiting) reopens the picker.
  const [picker, setPicker] = useState<null | 'concluir' | 'add'>(() => (store.active?.concluded ? 'concluir' : null));
  const storeRef = useRef(store);
  storeRef.current = store;
  const stateRef = useRef(state);
  stateRef.current = state;
  const dndWarned = useRef(false);
  const elapsedRef = useRef<(id: string) => number>(() => 0);

  const save = useCallback((next: Store) => {
    storeRef.current = next;
    localStorage.setItem(KEY, JSON.stringify(next));
    setStore(next);
  }, []);

  /** Folds the running stretch into the counters; the clock keeps running from `now`. */
  const commit = useCallback((s: Store, now: number): Store => {
    const a = s.active;
    if (!a || a.runningSince == null) return s;
    const ran = now - a.runningSince;
    const focus = a.phase === 'foco' ? ran : 0;
    const prev = s.elapsed[a.id]?.ms ?? 0;
    return {
      ...s,
      elapsed: focus ? { ...s.elapsed, [a.id]: { ms: prev + focus, at: now } } : s.elapsed,
      active: { ...a, phaseDone: a.phaseDone + ran, sessionFocus: a.sessionFocus + focus, sessionTotal: a.sessionTotal + focus, runningSince: now },
    };
  }, []);

  const logSession = useCallback(async (a: Active, minutes: number, result: FocusSession['result']) => {
    if (minutes < 1) return;
    const { date, time } = localNow(new Date(Date.now() - minutes * 60_000)); // when this block started
    try {
      const res = await post('/api/foco', { date, time, minutes: Math.round(minutes), result, goal: a.goal, label: a.label });
      const body = await res.json();
      if (res.ok) onState(body as VaultState);
    } catch { notify('Não consegui registrar a sessão no Foco.md', 'error'); }
  }, [notify, onState]);

  const macFocus = useCallback(async (on: boolean) => {
    try {
      const res = await post('/api/mac-foco', { on });
      if (!res.ok && !dndWarned.current) {
        dndWarned.current = true;
        const { error } = await res.json().catch(() => ({ error: '' }));
        notify(error || 'Para silenciar o Mac, crie no app Atalhos dois atalhos: "Cérebro Foco On" (Definir Foco → Não Perturbe, ativar) e "Cérebro Foco Off" (desativar).', 'error');
      }
    } catch { /* server offline: nothing to silence */ }
  }, [notify]);

  const exitImmersion = useCallback((prefs: Prefs) => {
    brownNoise(false);
    if (prefs.dnd) void macFocus(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, [macFocus]);

  // ---- phase engine: pomodoro boundaries and the free-mode estimate chime ----
  useEffect(() => {
    if (!store.active || store.active.runningSince == null) return;
    const id = setInterval(() => {
      const now = Date.now();
      const s = storeRef.current;
      const a = s.active;
      if (!a || a.runningSince == null) return;
      const len = phaseLength(a);
      const inPhase = a.phaseDone + runningMs(a, now);
      const multi = !!(a.queue?.length || a.done?.length);
      if (multi && !a.budgetRung && a.budget != null && a.sessionTotal + (a.phase === 'foco' ? runningMs(a, now) : 0) >= a.budget) {
        sfx.chime();
        save({ ...s, active: { ...a, budgetRung: true } });
        return;
      }

      if (a.mode === 'livre') {
        const total = (s.elapsed[a.id]?.ms ?? 0) + runningMs(a, now);
        if (!a.estimateRung && total >= a.minutes * 60_000) {
          sfx.chime();
          save({ ...s, active: { ...a, estimateRung: true } });
        }
        return;
      }
      if (len == null || inPhase < len) return;
      const cs = commit(s, now);
      const c = cs.active!;
      if (a.phase === 'foco') {
        sfx.bell();
        setTimeout(sfx.plant, 700);
        void logSession(a, POMODORO[a.mode].focus, 'arvore');
        save({ ...cs, active: { ...c, phase: 'pausa', phaseDone: 0, runningSince: now, cycle: a.cycle + 1, sessionFocus: 0, planted: a.planted + 1 } });
      } else {
        sfx.chime();
        save({ ...cs, active: { ...c, phase: 'espera', phaseDone: 0, runningSince: null } });
      }
    }, 500);
    return () => clearInterval(id);
  }, [store.active?.runningSince, store.active?.phase, commit, logSession, save]); // eslint-disable-line react-hooks/exhaustive-deps

  // Warn before closing the tab mid-session (the timer survives a reload, but not a forgotten tab).
  useEffect(() => {
    if (!store.active) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [!!store.active]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- actions ----
  const requestStart = useCallback((task: FocusTask) => {
    audio(); // unlock Web Audio inside the click
    setDialog(task);
  }, []);

  /** The vault may have changed since the task was queued: use the step as it is now. */
  const freshStep = useCallback((st?: Step) => {
    if (!st) return st;
    const v = stateRef.current;
    return [...v.goals.flatMap((g) => g.steps), ...v.reminders].find((x) => x.id === st.id) ?? st;
  }, []);

  /** Logs what is left of the session and leaves the immersive mode. */
  const endSession = useCallback(async (s: Store, kind: 'parar' | 'murchar' | 'concluir') => {
    const a = s.active;
    if (!a) return;
    const min = a.sessionFocus / MIN;
    if (a.mode === 'livre') {
      await logSession(a, min, min >= TREE_MIN ? 'arvore' : 'livre');
    } else if (a.phase === 'foco') {
      // Concluding the task early is not giving up: a long enough block still grows a tree.
      const result = kind === 'murchar' ? 'murcha' : kind === 'concluir' && min >= 10 ? 'arvore' : 'livre';
      await logSession(a, min, result);
    }
    setPicker(null);
    save({ ...s, active: null });
    exitImmersion(s.prefs);
  }, [exitImmersion, logSession, save]);

  /** Moves the session to the next queued task (the current one was concluded or skipped). */
  const advance = useCallback((s: Store, now: number) => {
    const a = s.active;
    if (!a?.queue?.length) return;
    const [next, ...rest] = a.queue;
    let { sessionFocus, planted } = a;
    if (a.mode === 'livre') {
      // Free mode logs per task: whole 25-min trees go to this task, the remainder keeps growing.
      const whole = Math.floor(sessionFocus / (TREE_MIN * MIN)) * TREE_MIN;
      if (whole > 0) {
        void logSession(a, whole, 'arvore');
        sessionFocus -= whole * MIN;
        planted += whole / TREE_MIN;
      }
    }
    const done: SessionDone[] = [...(a.done ?? []), { id: a.id, label: a.label, goal: a.goal, color: a.color, ms: a.sessionTotal - (a.segStart ?? 0), concluded: !!a.concluded }];
    const resume = a.runningSince == null && a.phase !== 'espera';
    sfx.go();
    setPicker(null);
    save({
      ...s,
      active: {
        ...a, id: next.id, label: next.label, goal: next.goal, color: next.color, minutes: next.minutes, step: next.step,
        queue: rest, done, segStart: a.sessionTotal, sessionFocus, planted, estimateRung: false, concluded: false,
        runningSince: resume ? now : a.runningSince,
      },
    });
  }, [logSession, save]);

  // Tasks skipped with "Próxima →" are still pending, so they can be picked again.
  const excluded = (a: Active) => new Set([a.id, ...(a.queue ?? []).map((t) => t.id), ...(a.done ?? []).filter((d) => d.concluded).map((d) => d.id)]);

  const finish = useCallback(async (kind: 'parar' | 'murchar' | 'concluir') => {
    const a0 = storeRef.current.active;
    if (!a0) return;
    if (kind !== 'concluir') return endSession(commit(storeRef.current, Date.now()), kind);

    const st = freshStep(a0.step);
    if (st && !st.done && !a0.concluded) await onToggle(st);
    const now = Date.now();
    const s = commit(storeRef.current, now);
    const a = s.active;
    if (!a) return;
    const concluded: Store = { ...s, active: { ...a, concluded: true } };
    if (a.queue?.length) return advance(concluded, now);

    // Time left in the session and something to do: offer to get ahead instead of leaving.
    const left = (a.budget ?? a.minutes * MIN) - a.sessionTotal;
    const hasMore = candidates(stateRef.current, a.goal, excluded(a)).length > 0;
    if (left >= 5 * MIN && hasMore) {
      save({ ...concluded, active: { ...concluded.active!, runningSince: null } }); // the clock waits while choosing
      setPicker('concluir');
      return;
    }
    return endSession(concluded, 'concluir');
  }, [advance, commit, endSession, freshStep, onToggle, save]);

  const confirmPicker = useCallback((tasks: FocusTask[]) => {
    const now = Date.now();
    const s = commit(storeRef.current, now);
    const a = s.active;
    if (!a) return;
    const queued: Store = { ...s, active: { ...a, queue: [...(a.queue ?? []), ...tasks], budgetRung: false } };
    if (picker === 'concluir') advance(queued, now);
    else { save(queued); setPicker(null); }
  }, [advance, commit, picker, save]);

  const closePicker = useCallback(() => {
    if (picker === 'concluir') void endSession(commit(storeRef.current, Date.now()), 'concluir');
    else setPicker(null);
  }, [commit, endSession, picker]);

  /** "Próxima →": leave the current task pending (its time is saved) and start the next one. */
  const skipToNext = useCallback(() => {
    const now = Date.now();
    advance(commit(storeRef.current, now), now);
  }, [advance, commit]);

  const begin = useCallback((task: FocusTask, prefs: Prefs) => {
    setDialog(null);
    if (prefs.fullscreen && !document.fullscreenElement) void document.documentElement.requestFullscreen().catch(() => {});
    if (prefs.dnd) void macFocus(true);
    const go = () => setCountdown({ task, prefs });
    // Switching tasks: the current one is saved (and its pomodoro withers only if it was mid-focus and long).
    if (storeRef.current.active) void finish('parar').then(go);
    else go();
    save({ ...storeRef.current, prefs });
  }, [finish, macFocus, save]);

  const onCountdownDone = useCallback(() => {
    if (!countdown) return;
    const { task, prefs } = countdown;
    const { time } = localNow();
    if (prefs.noise) brownNoise(true);
    save({
      ...storeRef.current,
      active: {
        ...task, mode: prefs.mode, phase: 'foco', phaseDone: 0, runningSince: Date.now(), cycle: 0,
        sessionFocus: 0, sessionTotal: 0, sessionStart: time, estimateRung: false, planted: 0,
        budget: Math.max(0, task.minutes * MIN - elapsedRef.current(task.id)), queue: [], done: [], segStart: 0,
      },
    });
    setCountdown(null);
  }, [countdown, save]);

  const pause = useCallback(() => {
    const s = commit(storeRef.current, Date.now());
    if (s.active) save({ ...s, active: { ...s.active, runningSince: null } });
  }, [commit, save]);

  const resume = useCallback(() => {
    const a = storeRef.current.active;
    if (!a) return;
    if (a.phase === 'espera') {
      sfx.go();
      save({ ...storeRef.current, active: { ...a, phase: 'foco', phaseDone: 0, runningSince: Date.now() } });
    } else save({ ...storeRef.current, active: { ...a, runningSince: Date.now() } });
  }, [save]);

  const skipBreak = useCallback(() => {
    const a = storeRef.current.active;
    if (a?.phase !== 'pausa') return;
    sfx.go();
    save({ ...storeRef.current, active: { ...a, phase: 'foco', phaseDone: 0, runningSince: Date.now() } });
  }, [save]);

  const setNoise = useCallback((on: boolean) => {
    brownNoise(on);
    save({ ...storeRef.current, prefs: { ...storeRef.current.prefs, noise: on } });
  }, [save]);

  const changeNoiseVolume = useCallback((v: number) => {
    setNoiseVolume(v);
    save({ ...storeRef.current, prefs: { ...storeRef.current.prefs, noiseVolume: v } });
  }, [save]);

  const resetTask = useCallback((taskId: string) => {
    const { [taskId]: _, ...rest } = storeRef.current.elapsed;
    save({ ...storeRef.current, elapsed: rest });
  }, [save]);

  useEffect(() => setNoiseVolume(store.prefs.noiseVolume), []); // eslint-disable-line react-hooks/exhaustive-deps

  // A reload mid-session: resume the ambient sound (needs a click, so only after the first one).
  useEffect(() => {
    if (!store.active || !store.prefs.noise) return;
    const on = () => brownNoise(true);
    window.addEventListener('pointerdown', on, { once: true });
    return () => window.removeEventListener('pointerdown', on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const elapsed = useCallback((taskId: string, now = Date.now()) => {
    const s = storeRef.current;
    const base = s.elapsed[taskId]?.ms ?? 0;
    const a = s.active;
    return a?.id === taskId && a.phase === 'foco' ? base + runningMs(a, now) : base;
  }, []);
  elapsedRef.current = elapsed;

  const active = store.active;
  const pickerPlan = active && picker ? planSession(active, active.sessionTotal, (id) => elapsed(id)) : null;

  return (
    <FocusCtx.Provider value={{ active: store.active, elapsed, requestStart, resetTask }}>
      {children}
      {dialog && (
        <StartDialog
          task={dialog}
          prefs={store.prefs}
          elapsedMs={elapsed(dialog.id)}
          switching={store.active && store.active.id !== dialog.id ? store.active : null}
          onCancel={() => setDialog(null)}
          onStart={(prefs) => begin(dialog, prefs)}
          onReset={() => resetTask(dialog.id)}
        />
      )}
      {countdown && <Countdown task={countdown.task} mode={countdown.prefs.mode} onDone={onCountdownDone} />}
      {store.active && !countdown && (
        <FocusScreen
          key={store.active.id}
          elapsedOf={elapsed}
          onAddTasks={() => setPicker('add')}
          onSkip={skipToNext}
          active={store.active}
          goal={state.goals.find((g) => g.name === store.active!.goal)}
          vault={state.vaultName}
          onError={(m) => notify(m, 'error')}
          taskElapsed={(now) => elapsed(store.active!.id, now)}
          noise={store.prefs.noise}
          onNoise={setNoise}
          onOpenGoal={onOpenGoal}
          noiseVolume={store.prefs.noiseVolume}
          onNoiseVolume={changeNoiseVolume}
          onPause={pause}
          onResume={resume}
          onSkipBreak={skipBreak}
          onFinish={finish}
        />
      )}
      {active && pickerPlan && (
        <QueuePicker
          groups={candidates(state, active.goal, excluded(active))}
          left={picker === 'concluir' ? pickerPlan.left : pickerPlan.free}
          budget={pickerPlan.budget}
          elapsedOf={elapsed}
          today={state.today}
          afterConclude={picker === 'concluir'}
          onConfirm={confirmPicker}
          onClose={closePicker}
        />
      )}
    </FocusCtx.Provider>
  );
}
