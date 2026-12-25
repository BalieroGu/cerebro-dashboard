import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import type { Goal } from '../../shared/types.ts';
import { Inline } from '../components/Inline.tsx';
import { Shortcuts } from '../components/Shortcuts.tsx';
import { type Active, phaseLength, POMODORO, runningMs, TREE_MIN } from './FocusContext.tsx';
import { sfx } from './sound.ts';
import { planSession } from './session.ts';
import { Tree } from './Tree.tsx';

type Props = {
  active: Active;
  goal?: Goal; // the task's goal, for its shortcuts (reminders have none)
  vault: string;
  onError: (msg: string) => void;
  taskElapsed: (now: number) => number;
  noise: boolean;
  onNoise: (on: boolean) => void;
  onOpenGoal?: (goal: Goal) => void;
  noiseVolume: number;
  onNoiseVolume: (v: number) => void;
  onPause: () => void;
  onResume: () => void;
  onSkipBreak: () => void;
  onFinish: (kind: 'parar' | 'murchar' | 'concluir') => Promise<void>;
  elapsedOf: (taskId: string, now?: number) => number; // any task's timed ms, live for the running one
  onAddTasks: () => void; // open the "get ahead" picker
  onSkip: () => void; // next queued task, leaving this one pending
};

const HOLD_MS = 1400;
const R = 150;
const CIRC = 2 * Math.PI * R;

function clock(ms: number): string {
  const s = Math.max(Math.round(ms / 1000), 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${String(m).padStart(2, '0')}:${sec}`;
}
const words = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${m}min`;
};

/** The whole site freezes behind this: only the task, its timer and a growing tree. */
export function FocusScreen({ active: a, goal, vault, onError, taskElapsed, noise, onNoise, onOpenGoal, noiseVolume, onNoiseVolume, onPause, onResume, onSkipBreak, onFinish, elapsedOf, onAddTasks, onSkip }: Props) {
  const [now, setNow] = useState(Date.now);
  const [ending, setEnding] = useState<null | 'murchar' | 'concluir'>(null);
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<number | undefined>(undefined);
  const prevTrees = useRef<number | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Freeze the page underneath.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Fireflies: fixed random layout per mount.
  const motes = useMemo(() => Array.from({ length: 26 }, () => ({
    left: Math.random() * 100, top: 40 + Math.random() * 60, size: 2 + Math.random() * 4,
    delay: -Math.random() * 14, dur: 9 + Math.random() * 10, drift: (Math.random() - 0.5) * 120,
  })), []);

  const running = a.runningSince != null;
  const run = runningMs(a, now);
  const len = phaseLength(a);
  const inPhase = a.phaseDone + run;
  const focusRun = a.phase === 'foco' ? run : 0;
  const sessionFocus = a.sessionFocus + focusRun;
  const sessionTotal = a.sessionTotal + focusRun;
  const taskMs = taskElapsed(now);
  const estimate = a.minutes * 60_000;
  const pomodoro = a.mode !== 'livre';

  // Free mode: a tree every 25 focused minutes.
  const freeTrees = Math.floor(sessionFocus / (TREE_MIN * 60_000));
  useEffect(() => {
    if (pomodoro) return;
    if (prevTrees.current != null && freeTrees > prevTrees.current) sfx.plant();
    prevTrees.current = freeTrees;
  }, [freeTrees, pomodoro]);
  const trees = a.planted + (pomodoro ? 0 : freeTrees);

  let big: string;
  let ring: number;
  let tree: number;
  let label: string;
  if (pomodoro) {
    const p = POMODORO[a.mode as 'p25' | 'p50'];
    big = a.phase === 'espera' ? '00:00' : clock((len ?? 0) - inPhase);
    ring = len ? Math.min(inPhase / len, 1) : 1;
    tree = a.phase === 'foco' ? ring : 1;
    label = a.phase === 'foco' ? `Foco · pomodoro ${a.cycle + 1}` : a.phase === 'pausa' ? (a.cycle % 4 === 0 ? `Pausa longa · ${p.long} min` : `Pausa · ${p.short} min`) : 'Pausa encerrada';
  } else {
    big = clock(sessionTotal);
    ring = Math.min(taskMs / estimate, 1);
    tree = (sessionFocus % (TREE_MIN * 60_000)) / (TREE_MIN * 60_000);
    label = 'Foco livre';
  }
  if (ending === 'concluir') tree = 1;
  const over = taskMs - estimate;
  const plan = planSession(a, sessionTotal, (id) => elapsedOf(id, now));
  const multi = !!(a.queue?.length || a.done?.length);
  const sub = over > 0
    ? `+${words(over)} além da estimativa de ${words(estimate)}`
    : multi && plan.current.alloc < plan.current.need - 60_000
      ? `restam ${words(plan.current.alloc)} da sessão para esta tarefa (de ${words(plan.current.need)} que faltam)`
      : `faltam ${words(estimate - taskMs)} de ${words(estimate)} nesta tarefa`;
  const curSpent = sessionTotal - (a.segStart ?? 0);

  // Tab title follows the timer, so it's visible from other windows too.
  useEffect(() => {
    const prev = document.title;
    return () => { document.title = prev; };
  }, []);
  useEffect(() => {
    document.title = `${running ? (a.phase === 'pausa' ? '☕' : '🌱') : '⏸'} ${big} · ${a.label.replace(/[`*[\]]/g, '')}`;
  }, [big, running, a.phase, a.label]);

  const midPomodoro = pomodoro && a.phase === 'foco' && sessionFocus >= 60_000;

  function holdStart() {
    setHolding(true);
    holdTimer.current = window.setTimeout(() => {
      setHolding(false);
      if (midPomodoro) {
        setEnding('murchar');
        sfx.wither();
        setTimeout(() => void onFinish('murchar'), 2000);
      } else void onFinish('parar');
    }, HOLD_MS);
  }
  function holdEnd() {
    setHolding(false);
    clearTimeout(holdTimer.current);
  }
  function conclude() {
    setEnding('concluir');
    sfx.plant();
    setTimeout(sfx.bell, 250);
    setTimeout(() => void onFinish('concluir'), 1800);
  }

  const liveSteps = goal?.steps.filter((st) => !st.cancelled) ?? [];
  const goalTotal = liveSteps.length;
  const goalDone = liveSteps.filter((st) => st.done).length;

  // Keyboard: space pauses/resumes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The goal drawer may be open on top: its own controls get the key, not the timer.
      if (e.code !== 'Space' || ending || document.querySelector('.drawer-backdrop')) return;
      e.preventDefault();
      if (running) onPause(); else onResume();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, ending, onPause, onResume]);

  return (
    <div
      className={`fx-screen ph-${a.phase} ${running ? 'is-running' : 'is-paused'} ${ending ? `is-${ending}` : ''} ${multi ? 'is-multi' : ''}`}
      style={{ ['--goal' as string]: a.color }}
    >
      <div className="fx-aurora"><i /><i /><i /></div>
      <div className="fx-motes">
        {motes.map((m, i) => (
          <span key={i} style={{ left: `${m.left}%`, top: `${m.top}%`, width: m.size, height: m.size, animationDelay: `${m.delay}s`, animationDuration: `${m.dur}s`, ['--drift' as string]: `${m.drift}px` }} />
        ))}
      </div>

      <header className="fx-top">
        <span className="fx-phase">{running || a.phase === 'espera' ? label : 'Pausado'}</span>
        {pomodoro && (
          <span className="fx-cycles" title="Ciclo de 4 pomodoros">
            {[0, 1, 2, 3].map((i) => <i key={i} className={i < a.cycle % 4 || (a.cycle > 0 && a.cycle % 4 === 0 && a.phase !== 'foco') ? 'is-done' : ''} />)}
          </span>
        )}
        <div className={`fx-sound ${noise ? 'is-on' : ''}`}>
          {noise && (
            <input
              type="range" min={0} max={1} step={0.01} value={noiseVolume}
              onChange={(e) => onNoiseVolume(Number(e.target.value))}
              onKeyDown={(e) => e.key !== ' ' && e.stopPropagation()} // arrows adjust volume; space still pauses
              aria-label="Volume do ruído marrom" title={`Volume: ${Math.round(noiseVolume * 100)}%`}
              style={{ '--v': `${noiseVolume * 100}%` } as CSSProperties}
              onPointerUp={(e) => e.currentTarget.blur()} // give space back to pause/resume
            />
          )}
          <button className={`fx-chip ${noise ? 'is-on' : ''}`} onClick={() => onNoise(!noise)} title="Ruído marrom para concentração">
            {noise ? '🔊 som ambiente' : '🔈 som ambiente'}
          </button>
        </div>
      </header>

      <main className="fx-center">
        <div className="fx-ring-wrap">
          <svg viewBox="0 0 340 340" className="fx-ring">
            <circle cx="170" cy="170" r={R} className="fx-ring-track" />
            <circle
              cx="170" cy="170" r={R} className="fx-ring-fill"
              strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - ring)}
              transform="rotate(-90 170 170)"
            />
          </svg>
          {a.phase === 'pausa' && running && <div className="fx-breathe"><span>respire</span></div>}
          <Tree progress={tree} color={a.color} withered={ending === 'murchar'} size={210} className="fx-tree" />
          {trees > 0 && <span className="fx-planted" key={trees}>+1 🌳</span>}
        </div>

        <div className={`fx-time ${running ? '' : 'is-blink'}`}>{big}</div>
        <p className="fx-sub">{ending === 'murchar' ? 'A árvore murchou. Tudo bem: a próxima cresce.' : ending === 'concluir' ? 'Tarefa concluída ✓' : sub}</p>

        <div className="fx-task">
          {goal && onOpenGoal ? (
            <button
              type="button" className="fx-goal-pill" onClick={() => onOpenGoal(goal)}
              style={{ '--g': a.color } as CSSProperties} title="Abrir o painel da meta"
            >
              <span className="fx-goal-dot" />
              <span className="fx-goal-name">{a.goal}</span>
              <span className="fx-goal-count">{goalDone}/{goalTotal}</span>
              <span className="fx-goal-open" aria-hidden>→</span>
            </button>
          ) : (
            <span className="fx-eyebrow"><span className="dot" style={{ background: a.color }} />{a.goal}</span>
          )}
          <h1><Inline text={a.label} /></h1>
          {goal && (
            <div className="fx-shortcuts">
              <Shortcuts goal={goal} vault={vault} onError={onError} compact />
            </div>
          )}
        </div>

        {multi && (
          <div className="fx-queue" aria-label="Fila desta sessão">
            <div className="fx-queue-head">
              <span>Sessão · {plan.left > 0 ? `faltam ${words(plan.left)} de ${words(plan.budget)}` : `tempo de ${words(plan.budget)} esgotado`}</span>
              {!ending && <button type="button" className="fx-queue-add" onClick={onAddTasks} disabled={plan.free <= 0} title={plan.free > 0 ? 'Adicionar tarefas no tempo livre' : 'Não sobrou tempo livre na sessão'}>+ tarefas</button>}
            </div>
            <div className="fx-queue-bar">
              {(a.done ?? []).map((d) => (
                <span key={d.id} className="is-done" style={{ flex: Math.max(d.ms, 1), ['--c' as string]: d.color }} title={`${d.concluded ? '✓' : '↷'} ${d.label}`} />
              ))}
              <span className="is-current" style={{ flex: Math.max(curSpent + plan.current.alloc, 1), ['--c' as string]: a.color }}>
                <i style={{ width: `${(curSpent / Math.max(curSpent + plan.current.alloc, 1)) * 100}%` }} />
              </span>
              {plan.queue.filter((q) => q.alloc > 0).map((q) => (
                <span key={q.task.id} className="is-next" style={{ flex: q.alloc, ['--c' as string]: q.task.color }} title={q.task.label} />
              ))}
              {plan.free > 0 && <span className="is-free" style={{ flex: plan.free }} />}
            </div>
            <ol className="fx-queue-list">
              {(a.done ?? []).map((d) => (
                <li key={d.id} className="is-done" style={{ ['--c' as string]: d.color }}><b>{d.concluded ? '✓' : '↷'}</b><span><Inline text={d.label} /></span><em>{words(d.ms)}</em></li>
              ))}
              <li className="is-current" style={{ ['--c' as string]: a.color }}><b>●</b><span>agora</span><em>{words(plan.current.alloc)}</em></li>
              {plan.queue.map((q, i) => (
                <li key={q.task.id} className={q.alloc === 0 ? 'is-out' : 'is-next'} style={{ ['--c' as string]: q.task.color }}>
                  <b>{i + 1}</b><span><Inline text={q.task.label} /></span>
                  <em>{q.alloc === 0 ? 'sem tempo' : q.alloc < q.need - 60_000 ? `${words(q.alloc)} (parcial)` : words(q.alloc)}</em>
                </li>
              ))}
            </ol>
          </div>
        )}

        {trees > 0 && (
          <div className="fx-grove" aria-label={`${trees} árvores nesta sessão`}>
            {Array.from({ length: trees }, (_, i) => <Tree key={i} progress={1} color={a.color} size={34} />)}
          </div>
        )}
      </main>

      <footer className="fx-actions">
        {a.phase === 'espera' ? (
          <button className="fx-btn is-primary" onClick={onResume}>Começar pomodoro {a.cycle + 1} ▶</button>
        ) : running ? (
          <button className="fx-btn" onClick={onPause}>⏸ Pausar</button>
        ) : (
          <button className="fx-btn is-primary" onClick={onResume}>▶ Retomar</button>
        )}
        {a.phase === 'pausa' && <button className="fx-btn" onClick={onSkipBreak}>Pular pausa</button>}
        {a.step && !a.step.done && !a.concluded && <button className="fx-btn is-done" onClick={conclude} disabled={!!ending}>✓ Concluir tarefa</button>}
        {!!a.queue?.length && !ending && <button className="fx-btn" onClick={onSkip} title="A tarefa atual fica pendente, com o tempo salvo">Próxima →</button>}
        <button
          className={`fx-btn is-hold ${holding ? 'is-holding' : ''}`}
          onPointerDown={holdStart} onPointerUp={holdEnd} onPointerLeave={holdEnd}
          disabled={!!ending}
          style={{ ['--hold' as string]: `${HOLD_MS}ms` }}
        >
          <span>{midPomodoro ? 'Segure para desistir (a árvore murcha)' : 'Segure para sair'}</span>
        </button>
      </footer>
      <p className="fx-hint">
        espaço pausa · o tempo fica salvo na tarefa
      </p>
    </div>
  );
}
