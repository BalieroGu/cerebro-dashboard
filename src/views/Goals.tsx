import type { Goal, VaultState } from '../../shared/types.ts';
import { Progress } from '../components/Progress.tsx';
import { Shortcuts } from '../components/Shortcuts.tsx';
import { RichText } from '../components/RichText.tsx';
import { ContribTags } from '../components/ContribTags.tsx';
import { delayLabel, longDate, pluralize, STATUS_LABEL } from '../format.ts';

type Props = { state: VaultState; seen: Record<string, number>; onOpenGoal: (g: Goal) => void; onError: (msg: string) => void };

const STATUS_ORDER = ['ativa', 'planejada', 'rascunho', 'pausada', 'concluida'];

export function Goals({ state, seen, onOpenGoal, onError }: Props) {
  const areas = new Map<string, Goal[]>();
  for (const g of state.goals) areas.set(g.area, [...(areas.get(g.area) ?? []), g]);
  const noteByPath = new Map(state.notes.map((n) => [n.path, n]));

  if (!state.goals.length) {
    return <div className="card empty"><h3>Nenhuma meta encontrada</h3><p className="muted">Crie notas com <code>tipo: meta</code> no frontmatter.</p></div>;
  }

  return (
    <div className="goals-view">
      {[...areas].sort(([a], [b]) => a.localeCompare(b)).map(([area, goals]) => (
        <section key={area}>
          <h2 className="area-title">{area}</h2>
          <div className="goal-grid">
            {goals
              .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.name.localeCompare(b.name))
              .map((g) => {
                const newNotes = g.notes.filter((p) => (noteByPath.get(p)?.created ?? 0) > (seen[g.id] ?? Infinity)).length;
                const delay = delayLabel(g.delayDays);
                return (
                  <div key={g.id} className="goal-card" role="button" tabIndex={0} style={{ ['--c' as string]: g.color }} onClick={() => onOpenGoal(g)} onKeyDown={(e) => e.key === 'Enter' && onOpenGoal(g)}>
                    <div className="goal-card-top">
                      <span className={`status s-${g.status}`}>{STATUS_LABEL[g.status]}</span>
                      <ContribTags goal={g} state={state} />
                      {newNotes > 0 && <span className="badge-new">{newNotes} nova{newNotes > 1 ? 's' : ''}</span>}
                    </div>
                    <h3>{g.name}</h3>
                    {g.summary && <RichText text={g.summary} inline className="muted small clamp" />}
                    <Progress goal={g} />
                    <div className="goal-card-foot small">
                      <span>{g.doneCount}/{g.total} etapas</span>
                      <span>{pluralize(g.notes.length, 'nota', 'notas')}</span>
                    </div>
                    {g.projectedEnd && (
                      <div className="goal-card-foot small">
                        <span>🏁 {longDate(g.projectedEnd)}</span>
                        {delay && <span className={`delay d-${delay.tone}`}>{delay.text}</span>}
                      </div>
                    )}
                    <Shortcuts goal={g} vault={state.vaultName} onError={onError} compact />
                  </div>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
