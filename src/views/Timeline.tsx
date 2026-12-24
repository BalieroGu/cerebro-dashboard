import { useState } from 'react';
import { addDays, diffDays, toDayNumber, fromDayNumber } from '../../shared/date.ts';
import type { Goal, VaultState } from '../../shared/types.ts';
import { longDate, monthShort } from '../format.ts';

type Props = { state: VaultState; onOpenGoal: (g: Goal) => void };

const ZOOMS = [
  { label: 'Ano', px: 2.2 },
  { label: 'Trimestre', px: 6 },
  { label: 'Mês', px: 18 },
];

export function Timeline({ state, onOpenGoal }: Props) {
  const { today } = state;
  const [zoom, setZoom] = useState(1);
  const px = ZOOMS[zoom].px;

  const goals = state.goals
    .filter((g) => g.start && (g.projectedEnd || g.plannedEnd))
    .sort((a, b) => a.start!.localeCompare(b.start!));

  if (!goals.length) {
    return (
      <div className="card empty">
        <h3>Linha do tempo vazia</h3>
        <p className="muted">Assim que uma meta for planejada (com início e ritmo), ela aparece aqui com a previsão de término.</p>
      </div>
    );
  }

  const ends = goals.flatMap((g) => [g.projectedEnd, g.plannedEnd, g.deadline]).filter(Boolean) as string[];
  const rangeStart = addDays([today, ...goals.map((g) => g.start!)].sort()[0], -7);
  const rangeEnd = addDays([today, ...ends].sort().at(-1)!, Math.ceil(120 / px) + 7);
  const width = diffDays(rangeEnd, rangeStart) * px;
  const x = (d: string) => diffDays(d, rangeStart) * px;

  // First day of each month inside the range, for the header ticks.
  const months: string[] = [];
  for (let n = toDayNumber(rangeStart); n <= toDayNumber(rangeEnd); n++) {
    const d = fromDayNumber(n);
    if (d.endsWith('-01')) months.push(d);
  }

  return (
    <div className="timeline">
      <header className="cal-head">
        <h2>Linha do tempo</h2>
        <div className="seg">
          {ZOOMS.map((z, i) => (
            <button key={z.label} className={i === zoom ? 'is-on' : ''} onClick={() => setZoom(i)}>{z.label}</button>
          ))}
        </div>
      </header>

      <div className="tl-frame card">
        <div className="tl-labels">
          <div className="tl-label-head" />
          {goals.map((g) => (
            <button key={g.id} className="tl-label" onClick={() => onOpenGoal(g)}>
              <span className="dot" style={{ background: g.color }} />
              <span>{g.name}</span>
            </button>
          ))}
        </div>
        <div className="tl-scroll">
          <div className="tl-canvas" style={{ width }}>
            <div className="tl-months">
              {months.map((m) => (
                <span key={m} style={{ left: x(m) }}>{monthShort(m)}{m.slice(5, 7) === '01' ? ` ${m.slice(0, 4)}` : ''}</span>
              ))}
            </div>
            {months.map((m) => <div key={m} className="tl-gridline" style={{ left: x(m) }} />)}
            <div className="tl-today" style={{ left: x(today) }}><span>hoje</span></div>

            {goals.map((g) => {
              const end = g.projectedEnd ?? g.plannedEnd!;
              const pct = g.total ? g.doneCount / g.total : 0;
              const barW = Math.max((diffDays(end, g.start!) + 1) * px, 6);
              return (
                <div key={g.id} className="tl-row">
                  {g.plannedEnd && g.plannedEnd !== end && (
                    <div className="tl-ghost" style={{ left: x(g.start!), width: (diffDays(g.plannedEnd, g.start!) + 1) * px, borderColor: g.color }} title={`Plano original: ${longDate(g.plannedEnd)}`} />
                  )}
                  <button
                    className="tl-bar"
                    style={{ left: x(g.start!), width: barW, ['--c' as string]: g.color }}
                    onClick={() => onOpenGoal(g)}
                    title={`${g.name}: ${longDate(g.start!)} → ${longDate(end)} · ${g.doneCount}/${g.total}`}
                  >
                    <span className="tl-fill" style={{ width: `${pct * 100}%` }} />
                  </button>
                  <span className="tl-end-label" style={{ left: x(g.start!) + barW }}>🏁 {longDate(end)}</span>
                  {g.steps.filter((s) => s.pinned && !s.cancelled).map((s) => (
                    <span key={s.id} className={`tl-pin ${s.done ? 'is-done' : ''}`} style={{ left: x(s.pinned!), background: g.color }} title={`📌 ${longDate(s.pinned!)} · ${s.text}`} />
                  ))}
                  {g.deadline && <span className="tl-deadline" style={{ left: x(g.deadline) }} title={`Prazo: ${longDate(g.deadline)}`} />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <p className="muted small">Barra cheia = progresso · contorno tracejado = plano original · ◆ = etapa com data fixa · linha vermelha = prazo</p>
    </div>
  );
}
