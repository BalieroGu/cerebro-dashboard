import { useMemo, useState } from 'react';
import { addDays, fromDayNumber, toDayNumber, weekday } from '../../shared/date.ts';
import type { Goal, Step, VaultState } from '../../shared/types.ts';
import { StepRow } from '../components/StepRow.tsx';
import { TrackerAlert } from '../components/TrackerAlert.tsx';
import { Board, type PanelDef } from '../components/Board.tsx';
import type { Tracker } from '../../shared/types.ts';
import { fullDate, monthLabel } from '../format.ts';

type Props = {
  state: VaultState;
  onToggle: (s: Step) => Promise<void>;
  onOpenGoal: (g: Goal) => void;
};

type DayItems = {
  steps: { goal: Goal; step: Step }[];
  ends: Goal[];
  deadlines: Goal[];
  starts: Goal[];
  trackerDeadlines: Tracker[];
  credits: { tracker: Tracker; goal: Goal; hours?: number }[];
  reminders: Step[];
};

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MAX_CHIPS = 4;

export function Calendar({ state, onToggle, onOpenGoal }: Props) {
  const { today, goals } = state;
  const [cursor, setCursor] = useState(() => ({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 }));
  const [selected, setSelected] = useState<string>(today);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const visibleGoals = goals.filter((g) => g.status !== 'rascunho' && !hidden.has(g.id));

  // Index every dated thing by day once per state change.
  const byDay = useMemo(() => {
    const map = new Map<string, DayItems>();
    const at = (d: string) => {
      let v = map.get(d);
      if (!v) map.set(d, (v = { steps: [], ends: [], deadlines: [], starts: [], trackerDeadlines: [], credits: [], reminders: [] }));
      return v;
    };
    for (const g of visibleGoals) {
      for (const s of g.steps) if (s.date && !s.cancelled) at(s.date).steps.push({ goal: g, step: s });
      if (g.projectedEnd) at(g.projectedEnd).ends.push(g);
      if (g.deadline) at(g.deadline).deadlines.push(g);
      if (g.start) at(g.start).starts.push(g);
    }
    for (const t of state.trackers) {
      if (t.deadline) at(t.deadline).trackerDeadlines.push(t);
      // Hours expected to land when a contributing goal finishes.
      for (const src of t.sources) {
        const g = visibleGoals.find((x) => x.id === src.goalId);
        if (g && src.date && !src.confirmed) at(src.date).credits.push({ tracker: t, goal: g, hours: src.hours });
      }
    }
    for (const r of state.reminders) at(r.pinned!).reminders.push(r);
    return map;
  }, [visibleGoals, state.trackers, state.reminders]);

  // 6-week grid starting on the Sunday on/before the 1st of the month.
  const first = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-01`;
  const gridStart = addDays(first, -weekday(first));
  const days = Array.from({ length: 42 }, (_, i) => fromDayNumber(toDayNumber(gridStart) + i));
  const inMonth = (d: string) => +d.slice(5, 7) - 1 === cursor.m;

  const move = (delta: number) =>
    setCursor(({ y, m }) => ({ y: y + Math.floor((m + delta) / 12), m: (((m + delta) % 12) + 12) % 12 }));

  const sel = byDay.get(selected);
  const toggleHidden = (id: string) =>
    setHidden((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const panels: PanelDef[] = [
    {
      id: 'grade', home: 'main', fixed: true,
      render: () => (
        <div className="cal-board-grid">
          <div className="legend">
            {goals.filter((g) => g.status !== 'rascunho').map((g) => (
              <button key={g.id} className={`legend-chip ${hidden.has(g.id) ? 'is-off' : ''}`} style={{ ['--c' as string]: g.color }} onClick={() => toggleHidden(g.id)}>
                <span className="dot" />{g.name}
              </button>
            ))}
          </div>

          <div className="cal-grid">
            {WEEK.map((w) => <div key={w} className="cal-weekday">{w}</div>)}
            {days.map((d) => {
              const items = byDay.get(d);
              const chips = items?.steps ?? [];
              return (
                <button
                  key={d}
                  className={`cal-day ${inMonth(d) ? '' : 'is-out'} ${d === today ? 'is-today' : ''} ${d === selected ? 'is-selected' : ''} ${d < today ? 'is-past' : ''}`}
                  onClick={() => setSelected(d)}
                >
                  <span className="cal-num">{+d.slice(8)}</span>
                  <div className="cal-items">
                    {items?.ends.map((g) => <span key={`e${g.id}`} className="cal-flag" style={{ ['--c' as string]: g.color }}>🏁 {g.name}</span>)}
                    {items?.reminders.map((r) => <span key={r.id} className={`cal-chip is-reminder ${r.done ? 'is-done' : ''}`} title={r.text}>🔔 {r.text}</span>)}
                    {items?.trackerDeadlines.map((t) => <span key={`t${t.id}`} className="cal-flag is-deadline">⏳ {t.tag}</span>)}
                    {items?.credits.map((c) => <span key={`c${c.goal.id}`} className="cal-flag is-credit" style={{ ['--c' as string]: c.tracker.color }}>+{c.hours ?? '?'}{c.tracker.unit} {c.tracker.tag}</span>)}
                    {items?.deadlines.map((g) => <span key={`d${g.id}`} className="cal-flag is-deadline" style={{ ['--c' as string]: g.color }}>⚠️ prazo</span>)}
                    {chips.slice(0, MAX_CHIPS).map(({ goal, step }) => (
                      <span key={step.id} className={`cal-chip ${step.done ? 'is-done' : ''} ${step.pinned ? 'is-pinned' : ''}`} style={{ ['--c' as string]: goal.color }} title={`${goal.name}: ${step.text}`}>
                        {step.pinned ? '📌 ' : ''}{step.text}
                      </span>
                    ))}
                    {chips.length > MAX_CHIPS && <span className="cal-more">+{chips.length - MAX_CHIPS}</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ),
    },
    {
      id: 'dia', home: 'side',
      render: (wide) => (
        <section className="cal-side card">
          <h3>{fullDate(selected)}</h3>
          {sel?.starts.map((g) => <p key={g.id} className="small">🚀 Início de <strong>{g.name}</strong></p>)}
          {sel?.ends.map((g) => <p key={g.id} className="small">🏁 Previsão de término de <strong>{g.name}</strong></p>)}
          {sel?.deadlines.map((g) => <p key={g.id} className="small">⚠️ Prazo de <strong>{g.name}</strong></p>)}
          {sel?.trackerDeadlines.map((t) => <p key={t.id} className="small">⏳ Prazo de <strong>{t.name}</strong></p>)}
          {sel?.credits.map((c) => <p key={c.goal.id} className="small">➕ {c.hours ?? '?'}{c.tracker.unit} de <strong>{c.tracker.name}</strong> previstas com o fim de {c.goal.name}</p>)}
          <ul className={`steps ${wide ? 'is-wide' : ''}`}>
            {sel?.reminders.map((r) => <StepRow key={r.id} step={r} today={today} onToggle={onToggle} />)}
            {sel?.steps.map(({ goal, step }) => (
              <StepRow key={step.id} step={step} goal={goal} today={today} onToggle={onToggle} onOpenGoal={onOpenGoal} />
            ))}
          </ul>
          {!sel?.steps.length && !sel?.reminders.length && <p className="muted small">Nada neste dia.</p>}
          {selected > today && sel?.steps.some((x) => !x.step.done) && (
            <p className="muted small hint">Datas futuras são previsões: se você adiantar ou pular dias, tudo se reorganiza.</p>
          )}
        </section>
      ),
    },
    ...state.trackers.map((t): PanelDef => ({
      id: `contador:${t.id}`, home: 'side',
      render: (wide) => <TrackerAlert tracker={t} state={state} onToggle={onToggle} onOpenGoal={onOpenGoal} narrow={!wide} />,
    })),
  ];

  const head = (
    <header className="cal-head">
      <h2>{monthLabel(cursor.y, cursor.m)}</h2>
      <div className="cal-nav">
        <button className="btn ghost" onClick={() => move(-1)} aria-label="Mês anterior">‹</button>
        <button className="btn ghost" onClick={() => { setCursor({ y: +today.slice(0, 4), m: +today.slice(5, 7) - 1 }); setSelected(today); }}>Hoje</button>
        <button className="btn ghost" onClick={() => move(1)} aria-label="Próximo mês">›</button>
      </div>
    </header>
  );

  return <Board storageKey="cerebro.layout.calendario" panels={panels} mainHeader={head} className="cal-board" />;
}
