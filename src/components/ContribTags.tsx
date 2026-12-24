import type { Goal, VaultState } from '../../shared/types.ts';

/** Chips showing which trackers a goal feeds, e.g. "AC · 86h". */
export function ContribTags({ goal, state }: { goal: Goal; state: VaultState }) {
  if (!goal.contributes.length) return null;
  return (
    <>
      {goal.contributes.map((c) => {
        const t = state.trackers.find((x) => x.id === c.trackerId);
        if (!t) return null;
        return (
          <span key={c.trackerId} className="contrib-tag" title={`Conta para ${t.name}`} style={{ ['--c' as string]: t.color }}>
            {t.tag} · {c.hours !== undefined ? `${c.hours}${t.unit}` : `?${t.unit}`}
          </span>
        );
      })}
    </>
  );
}
