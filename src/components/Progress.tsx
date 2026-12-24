import type { Goal } from '../../shared/types.ts';

export function Progress({ goal, thin }: { goal: Goal; thin?: boolean }) {
  const pct = goal.total ? Math.round((goal.doneCount / goal.total) * 100) : 0;
  return (
    <div className={`progress ${thin ? 'is-thin' : ''}`} title={`${goal.doneCount}/${goal.total} etapas (${pct}%)`}>
      <div className="progress-fill" style={{ width: `${pct}%`, background: goal.color }} />
    </div>
  );
}
