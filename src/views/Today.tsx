import { useEffect, useRef, useState } from 'react';
import { addDays, diffDays } from '../../shared/date.ts';
import type { Goal, Step, VaultState } from '../../shared/types.ts';
import { Progress } from '../components/Progress.tsx';
import { Shortcuts } from '../components/Shortcuts.tsx';
import { ContribTags } from '../components/ContribTags.tsx';
import { TrackerAlert } from '../components/TrackerAlert.tsx';
import { StepRow } from '../components/StepRow.tsx';
import { Board, type PanelDef } from '../components/Board.tsx';
import { DayClock, type ClockTask } from '../components/DayClock.tsx';
import { Celebration } from '../focus/Celebration.tsx';
import { Forest } from '../focus/Forest.tsx';
import { delayLabel, fullDate, pluralize, relative, shortDate } from '../format.ts';

type Props = {
  state: VaultState;
  seen: Record<string, number>;
  onToggle: (s: Step) => Promise<void>;
  onOpenGoal: (g: Goal) => void;
  onError: (msg: string) => void;
};

type Milestone = { date: string; goal: Goal; label: string; kind: 'pin' | 'end' | 'deadline' };

export function Today({ state, seen, onToggle, onOpenGoal, onError }: Props) {
  const { today, goals } = state;
  const [copied, setCopied] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState<{ streak: number; best: number; tasks: number } | null>(null);
  const marking = useRef<string | null>(null);

  const scheduled = goals.filter((g) => g.status === 'ativa');
  const todayByGoal = scheduled
    .map((g) => ({ goal: g, steps: g.steps.filter((s) => s.date === today && !s.pinned && !s.cancelled) }))
    .filter((x) => x.steps.length);
  const overdue = goals.flatMap((g) =>
    g.steps.filter((s) => s.pinned && !s.done && !s.cancelled && s.pinned <= today).map((s) => ({ g, s })),
  );
  const dueReminders = state.reminders.filter((r) => !r.done && r.pinned! <= today);
  const doneTodayReminders = state.reminders.filter((r) => r.done && r.doneDate === today);
  const doneTodayPinned = goals.flatMap((g) => g.steps.filter((s) => s.pinned && s.done && s.doneDate === today).map((s) => ({ g, s })));
  const upcomingReminders = state.reminders.filter((r) => !r.done && r.pinned! > today).sort((a, b) => a.pinned!.localeCompare(b.pinned!)).slice(0, 5);
  const totalToday = todayByGoal.reduce((n, x) => n + x.steps.length, 0);
  const doneToday = todayByGoal.reduce((n, x) => n + x.steps.filter((s) => s.done).length, 0);

  const horizon = addDays(today, 60);
  const milestones: Milestone[] = goals.flatMap((g): Milestone[] => [
    ...g.steps
      .filter((s) => s.pinned && !s.done && s.pinned > today && s.pinned <= horizon)
      .map((s) => ({ date: s.pinned!, goal: g, label: s.text, kind: 'pin' as const })),
    ...(g.projectedEnd && g.status !== 'concluida' && g.projectedEnd >= today
      ? [{ date: g.projectedEnd, goal: g, label: `Fim de ${g.name}`, kind: 'end' as const }] : []),
    ...(g.deadline && g.deadline >= today && g.deadline <= horizon
      ? [{ date: g.deadline, goal: g, label: `Prazo de ${g.name}`, kind: 'deadline' as const }] : []),
  ]).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  const trackerDeadlines = state.trackers.filter((t) => t.deadline && t.deadline >= today);

  const recentNotes = [...state.notes].filter((n) => n.goals.length).sort((a, b) => b.created - a.created).slice(0, 6);
  const drafts = goals.filter((g) => g.status === 'rascunho');
  const running = goals.filter((g) => g.status === 'ativa' || g.status === 'planejada')
    .sort((a, b) => (a.projectedEnd ?? '9').localeCompare(b.projectedEnd ?? '9'));
  const goalById = new Map(goals.map((g) => [g.id, g]));

  async function copyPrompt(g: Goal) {
    await navigator.clipboard.writeText(`vamos planejar a meta ${g.name}`);
    setCopied(g.id);
    setTimeout(() => setCopied(null), 1500);
  }

  const panels: PanelDef[] = [
    {
      id: 'due', home: 'main',
      render: () => overdue.length + dueReminders.length > 0 && (
        <section className="card warn">
          <h3>Com data marcada</h3>
          <ul className="steps">
            {dueReminders.map((r) => <StepRow key={r.id} step={r} today={today} onToggle={onToggle} />)}
            {overdue.map(({ g, s }) => (
              <StepRow key={s.id} step={s} goal={g} today={today} onToggle={onToggle} onOpenGoal={onOpenGoal} />
            ))}
          </ul>
        </section>
      ),
    },
    ...scheduled.map((goal): PanelDef => ({
      id: `hoje:${goal.id}`, home: 'main',
      render: (wide) => {
        const steps = goal.steps.filter((s) => s.date === today && !s.pinned && !s.cancelled);
        if (!steps.length) return null;
        return (
          <section className="card goal-today" style={{ ['--c' as string]: goal.color }}>
            <button className="goal-today-head" onClick={() => onOpenGoal(goal)}>
              <span className="dot" />
              <strong>{goal.name}</strong>
              {wide && <ContribTags goal={goal} state={state} />}
              <span className="muted small">{goal.doneCount}/{goal.total}</span>
            </button>
            <ul className="steps">
              {steps.map((s) => <StepRow key={s.id} step={s} today={today} onToggle={onToggle} />)}
            </ul>
            <Shortcuts goal={goal} vault={state.vaultName} onError={onError} compact />
          </section>
        );
      },
    })),
    {
      id: 'vazio', home: 'main',
      render: () => totalToday === 0 && (
        running.length > 0 ? (
          <section className="card empty">
            <h3>Nada agendado para hoje</h3>
            <p className="muted">
              {running.filter((g) => g.start && g.start > today).map((g) => `${g.name} começa ${relative(g.start!, today)}`).join(' · ') || 'Dia livre nas metas ativas.'}
            </p>
          </section>
        ) : (
          <section className="card empty">
            <h3>Nenhuma meta em andamento ainda</h3>
            <p className="muted">
              As metas abaixo estão em rascunho. Abra o Claude Code na pasta <code>cerebro</code> e peça para planejar uma delas:
              ele te entrevista, quebra a meta em etapas diárias e grava no vault. O calendário se preenche sozinho.
            </p>
          </section>
        )
      ),
    },
    {
      id: 'previsao', home: 'side',
      render: (wide) => running.length > 0 && (
        <section className="card">
          <h3>Previsão de término</h3>
          <ul className={`eta-list ${wide ? 'is-wide' : ''}`}>
            {running.map((g) => {
              const delay = delayLabel(g.delayDays);
              return (
                <li key={g.id}>
                  <button onClick={() => onOpenGoal(g)}>
                    <div className="eta-row">
                      <span className="dot" style={{ background: g.color }} />
                      <span className="eta-name">{g.name}</span>
                      <span className="eta-date">{g.projectedEnd ? shortDate(g.projectedEnd) : '—'}</span>
                    </div>
                    <Progress goal={g} thin />
                    <div className="eta-meta muted small">
                      {g.status === 'planejada' && g.start ? `começa ${relative(g.start, today)}` : g.projectedEnd ? `${diffDays(g.projectedEnd, today)} dias restantes` : ''}
                      {delay && delay.tone !== 'ok' && <span className={`delay d-${delay.tone}`}>{delay.text}</span>}
                    </div>
                    {wide && (
                      <div className="eta-meta muted small">
                        <span>{g.doneCount}/{pluralize(g.total, 'etapa', 'etapas')}</span>
                        {g.deadline && <span>prazo {shortDate(g.deadline)}</span>}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ),
    },
    {
      id: 'marcos', home: 'side',
      render: (wide) => milestones.length + trackerDeadlines.length > 0 && (
        <section className="card">
          <h3>Próximos marcos</h3>
          <ul className={`milestones ${wide ? 'is-wide' : ''}`}>
            {milestones.map((m, i) => (
              <li key={i}>
                <span className="ms-date">{shortDate(m.date)}</span>
                <span className="dot" style={{ background: m.goal.color }} />
                <span className="ms-label">{m.kind === 'end' ? '🏁 ' : m.kind === 'deadline' ? '⚠️ ' : '📌 '}{m.label}</span>
                {wide && <span className="muted small ms-rel">{relative(m.date, today)}</span>}
              </li>
            ))}
            {trackerDeadlines.map((t) => (
              <li key={t.id}>
                <span className="ms-date">{shortDate(t.deadline!)}</span>
                <span className="dot" style={{ background: t.color }} />
                <span className="ms-label">⏳ Prazo de {t.name}</span>
                {wide && <span className="muted small ms-rel">{relative(t.deadline!, today)}</span>}
              </li>
            ))}
          </ul>
        </section>
      ),
    },
    ...state.trackers.map((t): PanelDef => ({
      id: `contador:${t.id}`, home: 'side',
      render: (wide) => <TrackerAlert tracker={t} state={state} onToggle={onToggle} onOpenGoal={onOpenGoal} narrow={!wide} />,
    })),
    {
      id: 'lembretes', home: 'side',
      render: (wide) => upcomingReminders.length > 0 && (
        <section className="card">
          <h3>🔔 Lembretes</h3>
          <ul className={`milestones ${wide ? 'is-wide' : ''}`}>
            {upcomingReminders.map((r) => (
              <li key={r.id}>
                <span className="ms-date">{shortDate(r.pinned!)}</span>
                <span className="ms-label" title={relative(r.pinned!, today)}>{r.text}</span>
                {wide && <span className="muted small ms-rel">{relative(r.pinned!, today)}</span>}
              </li>
            ))}
          </ul>
        </section>
      ),
    },
    {
      id: 'notas', home: 'side',
      render: (wide) => (
        <section className="card">
          <h3>Notas recentes</h3>
          {recentNotes.length === 0 && <p className="muted small">Nenhuma nota ligada a metas ainda.</p>}
          <ul className={`recent-notes ${wide ? 'is-wide' : ''}`}>
            {recentNotes.map((n) => {
              const g = goalById.get(n.goals[0])!;
              const isNew = n.created > (seen[g.id] ?? Infinity);
              return (
                <li key={n.path}>
                  <button onClick={() => onOpenGoal(g)}>
                    <span className="dot" style={{ background: g.color }} />
                    <span className="rn-name">{n.name}</span>
                    {isNew && <span className="badge-new">nova</span>}
                    {wide && <span className="muted small rn-goal">{g.name}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ),
    },
    {
      id: 'rascunhos', home: 'side',
      render: (wide) => drafts.length > 0 && (
        <section className="card">
          <h3>Aguardando planejamento <span className="muted">· {drafts.length}</span></h3>
          <ul className={`drafts ${wide ? 'is-wide' : ''}`}>
            {drafts.map((g) => (
              <li key={g.id}>
                <button className="draft-name" onClick={() => onOpenGoal(g)}>
                  <span className="dot" style={{ background: g.color }} />{g.name}
                </button>
                <button className="btn tiny" onClick={() => copyPrompt(g)} title="Copiar pedido para colar no Claude Code">
                  {copied === g.id ? 'copiado ✓' : 'planejar'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ),
    },
  ];

  const hero = (
    <header className="hero hero-line">
      <h1>{fullDate(today)}</h1>
      <div className="hero-status">
        <span className="muted">
          {totalToday === 0
            ? 'Nada agendado para hoje.'
            : doneToday === totalToday
              ? `Tudo feito por hoje 🎉 (${totalToday}/${totalToday})`
              : `${doneToday} de ${pluralize(totalToday, 'tarefa', 'tarefas')} concluídas`}
        </span>
        {totalToday > 0 && (
          <div className="progress"><div className="progress-fill" style={{ width: `${(doneToday / totalToday) * 100}%` }} /></div>
        )}
      </div>
    </header>
  );

  // Everything due today, in the order the user sees it, with its time estimate.
  const clockTasks: ClockTask[] = [
    ...[...dueReminders, ...doneTodayReminders].map((r): ClockTask => ({
      id: r.id, label: r.text, goal: 'Lembrete', color: '#d99a1f', minutes: r.minutes ?? 30, done: r.done, step: r,
      ref: { kind: 'pinned', path: r.path, line: r.line, date: r.pinned! },
    })),
    ...[...overdue, ...doneTodayPinned].map(({ g, s }): ClockTask => ({
      id: s.id, label: s.text, goal: g.name, color: g.color, minutes: s.minutes ?? g.duration ?? 60, done: s.done, step: s,
      ref: { kind: 'pinned', path: s.path, line: s.line, date: s.pinned! },
    })),
    ...todayByGoal.flatMap(({ goal, steps }) =>
      steps.map((s): ClockTask => ({
        id: s.id, label: s.text, goal: goal.name, color: goal.color, minutes: s.minutes ?? goal.duration ?? 60, done: s.done, step: s,
        ref: { kind: 'goal', goalId: goal.id },
      }))),
  ];

  // Streak: the day counts once every task on the clock is done. A day with nothing scheduled
  // (and nothing postponed by hand) is "livre" and doesn't break the chain.
  const allDone = clockTasks.length > 0 && clockTasks.every((t) => t.done);
  const postponedToday = goals.some((g) => g.postponed.includes(today));
  useEffect(() => {
    const key = `${today}:${allDone ? 'c' : clockTasks.length === 0 && !postponedToday ? 'l' : ''}`;
    if (key.endsWith(':') || marking.current === key) return;
    if (allDone && state.focus.completedToday) return;
    if (!allDone && state.focus.days.some((d) => d.date === today)) return;
    marking.current = key;
    fetch('/api/foco', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'dia', date: today, kind: allDone ? 'completo' : 'livre' }),
    })
      .then((r) => r.json())
      .then((s: VaultState) => {
        if (allDone && s.focus) setCelebrate({ streak: s.focus.streak, best: s.focus.best, tasks: clockTasks.length });
      })
      .catch(() => { marking.current = null; });
  }, [allDone, today, clockTasks.length, postponedToday, state.focus]); // eslint-disable-line react-hooks/exhaustive-deps

  panels.splice(1, 0, {
    id: 'floresta', home: 'side',
    render: (wide) => <Forest focus={state.focus} today={today} colors={new Map(goals.map((g) => [g.name, g.color]))} wide={wide} />,
  });

  return (
    <div className="today-page">
      {hero}
      <DayClock tasks={clockTasks} appointments={state.appointments.filter((a) => a.date === today)} today={today} onError={onError} />
      <Board storageKey="cerebro.layout.hoje" panels={panels} />
      {celebrate && (
        <Celebration {...celebrate} colors={[...new Set(clockTasks.map((t) => t.color))]} onClose={() => setCelebrate(null)} />
      )}
    </div>
  );
}
