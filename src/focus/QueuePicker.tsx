import { useEffect, useMemo, useState } from 'react';
import { Inline } from '../components/Inline.tsx';
import type { FocusTask } from './FocusContext.tsx';
import { allocate, type CandidateGroup } from './session.ts';

type Props = {
  groups: CandidateGroup[];
  left: number; // session ms still free for new tasks
  budget: number; // the session's whole budget, for the label
  elapsedOf: (id: string) => number;
  today: string;
  afterConclude: boolean; // opened by "concluir": the alternative is ending the session
  onConfirm: (tasks: FocusTask[]) => void;
  onClose: () => void; // end the session (afterConclude) or just close
};

const MIN = 60_000;

function words(ms: number): string {
  const m = Math.round(ms / MIN);
  const h = Math.floor(m / 60);
  return h ? `${h}h${String(m % 60).padStart(2, '0')}` : `${m}min`;
}

/** "Get ahead" picker: choose tasks for the time left in this focus session. */
export function QueuePicker({ groups, left, budget, elapsedOf, today, afterConclude, onConfirm, onClose }: Props) {
  const [picked, setPicked] = useState<FocusTask[]>([]); // in click order = execution order
  const slots = useMemo(() => allocate(picked, left, elapsedOf), [picked, left, elapsedOf]);
  const reserved = slots.reduce((sum, s) => sum + s.alloc, 0);
  const free = left - reserved;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Enter' && slots.some((s) => s.alloc > 0)) onConfirm(slots.filter((s) => s.alloc > 0).map((s) => s.task));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [slots, onClose, onConfirm]);

  const toggle = (t: FocusTask) =>
    setPicked((p) => (p.some((x) => x.id === t.id) ? p.filter((x) => x.id !== t.id) : [...p, t]));

  const usable = slots.filter((s) => s.alloc > 0);

  return (
    <div className="fx-picker-backdrop">
      <div className="fx-picker" role="dialog" aria-label="Antecipar tarefas nesta sessão">
        <header className="fx-picker-head">
          <span className="fx-picker-kicker">{afterConclude ? 'Tarefa concluída ✓' : 'Sessão de foco'}</span>
          <h2>Quer adiantar mais alguma coisa?</h2>
          <p>Ainda restam <strong>{words(left)}</strong> desta sessão de {words(budget)}. Escolha uma ou várias tarefas; elas entram em fila, na ordem em que você clicar, sem passar do tempo.</p>
        </header>

        <div className="fx-picker-bar" aria-hidden>
          {slots.filter((s) => s.alloc > 0).map((s, i) => (
            <span key={s.task.id} style={{ flex: s.alloc, background: s.task.color }} title={`${i + 1}. ${s.task.label}`}>{i + 1}</span>
          ))}
          {free > 0 && <span className="is-free" style={{ flex: free }}>{words(free)} livres</span>}
        </div>

        <div className="fx-picker-list">
          {groups.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              {g.tasks.map((t) => {
                const order = picked.findIndex((x) => x.id === t.id);
                const slot = order >= 0 ? slots[order] : undefined;
                const need = Math.max(0, t.minutes * MIN - elapsedOf(t.id));
                const fits = slot ? slot.alloc > 0 : free > 0 && need > 0;
                const badge = slot
                  ? slot.alloc === 0 ? 'não cabe' : slot.alloc < slot.need - MIN ? `parcial · ${words(slot.alloc)} de ${words(slot.need)}` : words(slot.alloc)
                  : need === 0 ? 'tempo já gasto' : need > free + MIN ? (free > 0 ? `cabe ${words(free)} de ${words(need)}` : 'não cabe') : words(need);
                return (
                  <button
                    key={t.id} type="button"
                    className={`fx-pick ${order >= 0 ? 'is-on' : ''} ${!fits && order < 0 ? 'is-off' : ''}`}
                    onClick={() => (order >= 0 || fits) && toggle(t)}
                    style={{ ['--c' as string]: t.color }}
                  >
                    <span className="fx-pick-check">{order >= 0 ? order + 1 : ''}</span>
                    <span className="fx-pick-text">
                      <span className="fx-pick-goal"><i />{t.goal}{t.step?.date && t.step.date > today && <em>· previsto para {t.step.date.slice(8)}/{t.step.date.slice(5, 7)}</em>}</span>
                      <Inline text={t.label} />
                    </span>
                    <span className={`fx-pick-time ${slot && slot.alloc < slot.need ? 'is-partial' : ''}`}>{badge}</span>
                  </button>
                );
              })}
            </section>
          ))}
          {groups.length === 0 && <p className="fx-picker-empty">Não há mais tarefas disponíveis para adiantar.</p>}
        </div>

        <footer className="fx-picker-actions">
          <button className="fx-btn" onClick={onClose}>{afterConclude ? 'Encerrar sessão' : 'Cancelar'}</button>
          <button className="fx-btn is-primary" disabled={usable.length === 0} onClick={() => onConfirm(usable.map((s) => s.task))}>
            {usable.length === 0 ? 'Escolha uma tarefa' : `Continuar com ${usable.length} ${usable.length === 1 ? 'tarefa' : 'tarefas'} ▶`}
          </button>
        </footer>
      </div>
    </div>
  );
}
