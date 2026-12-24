import { addDays } from '../../shared/date.ts';
import type { FocusLog, FocusSession } from '../../shared/types.ts';
import { TREE_MIN } from './FocusContext.tsx';
import { Tree } from './Tree.tsx';

const WEEKDAY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Trees a session is worth: one per 25 focused minutes (a pomodoro is always at least one). */
export const treesOf = (s: FocusSession) => (s.result === 'arvore' ? Math.max(1, Math.floor(s.minutes / TREE_MIN)) : 0);

const hours = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}` : `${min}min`);

type Props = { focus: FocusLog; today: string; colors: Map<string, string>; wide: boolean };

/** "Floresta": the last 7 days of focus, one tree per pomodoro, plus the streak. */
export function Forest({ focus, today, colors, wide }: Props) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const byDay = new Map(days.map((d) => [d, focus.sessions.filter((s) => s.date === d)]));
  const complete = new Set(focus.days.filter((d) => d.kind === 'completo').map((d) => d.date));
  const week = days.flatMap((d) => byDay.get(d)!);
  const weekTrees = week.reduce((n, s) => n + treesOf(s), 0);
  const weekMin = week.reduce((n, s) => n + s.minutes, 0);
  const todayMin = (byDay.get(today) ?? []).reduce((n, s) => n + s.minutes, 0);
  const allTrees = focus.sessions.reduce((n, s) => n + treesOf(s), 0);
  const withered = focus.sessions.filter((s) => s.result === 'murcha').length;
  const lastBurn = focus.burns[focus.burns.length - 1];
  const isBurned = (d: string) => !!lastBurn && d <= lastBurn;

  return (
    <section className={`card forest ${wide ? 'is-wide' : ''}`}>
      <h3>🌳 Floresta <span className="muted">· {allTrees} {allTrees === 1 ? 'árvore' : 'árvores'}</span> <a className="forest-open" href="#floresta">ver em 3D →</a></h3>
      <div className="forest-stats">
        <span className={`streak-pill ${focus.streak ? 'is-on' : ''}`} title={`Recorde: ${focus.best} dias`}>🔥 {focus.streak} {focus.streak === 1 ? 'dia' : 'dias'}</span>
        <span className="muted small">hoje {hours(todayMin)} · semana {hours(weekMin)} · {weekTrees} 🌳{withered ? ` · ${withered} 🥀` : ''}</span>
      </div>
      <div className="forest-week">
        {days.map((d) => {
          const list = byDay.get(d)!;
          const grown = list.flatMap((s) => Array.from({ length: treesOf(s) }, () => ({ color: colors.get(s.goal) ?? '#3f9b5a', dead: false })));
          const dead = list.filter((s) => s.result === 'murcha').map((s) => ({ color: colors.get(s.goal) ?? '#3f9b5a', dead: true }));
          const plot = [...grown, ...dead];
          const shown = plot.slice(0, wide ? 10 : 4);
          return (
            <div key={d} className={`forest-day ${d === today ? 'is-today' : ''} ${complete.has(d) ? 'is-complete' : ''}`}>
              <div className="forest-plot">
                {shown.map((t, i) => <Tree key={i} progress={1} color={t.color} withered={t.dead} burned={isBurned(d)} size={wide ? 30 : 22} />)}
                {plot.length > shown.length && <span className="muted small">+{plot.length - shown.length}</span>}
              </div>
              <span className="forest-label">{complete.has(d) ? '🔥 ' : ''}{WEEKDAY[new Date(`${d}T12:00:00`).getDay()]}</span>
            </div>
          );
        })}
      </div>
      {focus.sessions.length === 0 && <p className="muted small">Comece um foco no ▶ de uma tarefa do relógio: cada pomodoro concluído planta uma árvore.</p>}
    </section>
  );
}
