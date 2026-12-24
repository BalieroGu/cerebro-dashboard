import { useEffect, useMemo } from 'react';
import type { Goal, Note, Step, VaultState } from '../../shared/types.ts';
import { delayLabel, longDate, obsidianUrl, pluralize, relative, STATUS_LABEL } from '../format.ts';
import { Progress } from './Progress.tsx';
import { Shortcuts } from './Shortcuts.tsx';
import { ContribTags } from './ContribTags.tsx';
import { StepRow } from './StepRow.tsx';
import { RichText } from './RichText.tsx';

type Props = {
  goal: Goal;
  state: VaultState;
  seenAt: number;
  onClose: () => void;
  onToggle: (step: Step) => Promise<void>;
  onError: (msg: string) => void;
  onOpenGoal?: (goal: Goal) => void;
};

const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function GoalDrawer({ goal, state, seenAt, onClose, onToggle, onError, onOpenGoal }: Props) {
  // Freeze the "new since" threshold while the drawer is open, so badges stay visible.
  const threshold = useMemo(() => seenAt, [goal.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const notes = state.notes
    .filter((n) => goal.notes.includes(n.path))
    .sort((a, b) => b.created - a.created);
  const scored = notes.filter((n) => n.score !== undefined).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.created - b.created);

  const sections = useMemo(() => {
    const map = new Map<string, Step[]>();
    for (const s of goal.steps) {
      const key = s.section ?? 'Etapas';
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map];
  }, [goal.steps]);

  const delay = delayLabel(goal.delayDays);
  const activeDays = goal.days.length === 7 ? 'todos os dias' : goal.days.map((d) => WEEKDAY_SHORT[d]).join(', ');

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} style={{ ['--c' as string]: goal.color }}>
        <header className="drawer-head">
          <div>
            <div className="eyebrow">{goal.area} <ContribTags goal={goal} state={state} /></div>
            <h2>{goal.name}</h2>
            {goal.description && (
              <RichText text={goal.description} vaultName={state.vaultName} goals={state.goals} onOpenGoal={onOpenGoal} className="drawer-desc" />
            )}
          </div>
          <div className="drawer-actions">
            <a className="btn" href={obsidianUrl(state.vaultName, goal.path)}>Abrir no Obsidian</a>
            <button className="btn ghost" onClick={onClose} aria-label="Fechar">✕</button>
          </div>
        </header>
        <Shortcuts goal={goal} onError={onError} />

        <div className="stats">
          <div><span className="stat-label">Status</span><span className={`status s-${goal.status}`}>{STATUS_LABEL[goal.status]}</span></div>
          <div><span className="stat-label">Progresso</span>{goal.doneCount}/{goal.total}</div>
          {goal.pace && <div><span className="stat-label">Ritmo</span>{goal.pace}/dia · {activeDays}</div>}
          {goal.start && <div><span className="stat-label">Início</span>{longDate(goal.start)}</div>}
          {goal.projectedEnd && (
            <div>
              <span className="stat-label">Término previsto</span>
              {longDate(goal.projectedEnd)} <span className="muted">({relative(goal.projectedEnd, state.today)})</span>
              {delay && <span className={`delay d-${delay.tone}`}>{delay.text}</span>}
            </div>
          )}
          {goal.deadline && <div><span className="stat-label">Prazo</span>{longDate(goal.deadline)}</div>}
        </div>
        <Progress goal={goal} />

        {goal.status === 'rascunho' && (
          <div className="callout">
            Esta meta ainda não tem plano. Abra o Claude Code na pasta do vault e diga:
            <code>vamos planejar a meta {goal.name}</code>
          </div>
        )}

        <div className="drawer-cols">
          <section>
            <h3>Etapas</h3>
            {sections.map(([title, steps]) => (
              <div key={title} className="section-block">
                {sections.length > 1 && <h4>{title}</h4>}
                <ul className="steps">
                  {steps.map((s) => (
                    <StepRow key={s.id} step={s} today={state.today} showDate onToggle={onToggle} />
                  ))}
                </ul>
              </div>
            ))}
            {goal.steps.length === 0 && <p className="muted">Nenhuma etapa ainda.</p>}
          </section>

          <section>
            <h3>Notas <span className="muted">· {pluralize(notes.length, 'nota', 'notas')}</span></h3>
            {scored.length > 1 && <ScoreChart notes={scored} color={goal.color} />}
            <ul className="note-list">
              {notes.map((n) => (
                <NoteRow key={n.path} note={n} vault={state.vaultName} isNew={n.created > threshold} />
              ))}
            </ul>
            {notes.length === 0 && (
              <p className="muted small">
                Crie notas dentro de <code>{goal.folder || '/'}</code> ou com um link para <code>[[{goal.name}]]</code> e elas aparecem aqui.
              </p>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

function NoteRow({ note, vault, isNew }: { note: Note; vault: string; isNew: boolean }) {
  return (
    <li>
      <a href={obsidianUrl(vault, note.path)} className="note-link">
        <span>{note.name}</span>
        {isNew && <span className="badge-new">nova</span>}
        {note.score !== undefined && <span className="score">{note.score}</span>}
      </a>
      <span className="muted small">{new Date(note.created).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}</span>
    </li>
  );
}

/** Tiny line chart for notes carrying a numeric "nota" (mock exams, quizzes...). */
function ScoreChart({ notes, color }: { notes: Note[]; color: string }) {
  const w = 320, h = 90, pad = 14;
  const scores = notes.map((n) => n.score!);
  const min = Math.min(...scores), max = Math.max(...scores);
  const span = max - min || 1;
  const pts = scores.map((s, i) => [
    pad + (i * (w - pad * 2)) / Math.max(scores.length - 1, 1),
    h - pad - ((s - min) / span) * (h - pad * 2),
  ]);
  return (
    <svg className="score-chart" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Evolução das notas">
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth="2" />
      {pts.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="3.5" fill={color} />
          <text x={x} y={y - 7} textAnchor="middle">{scores[i]}</text>
        </g>
      ))}
    </svg>
  );
}
