import { useState } from 'react';
import type { Goal, Step } from '../../shared/types.ts';
import { relative, shortDate } from '../format.ts';
import { Inline } from './Inline.tsx';

type Props = {
  step: Step;
  goal?: Goal; // shown as a colored tag when listing steps from several goals
  today: string;
  showDate?: boolean;
  onToggle: (step: Step) => Promise<void>;
  onOpenGoal?: (goal: Goal) => void;
};

export function StepRow({ step, goal, today, showDate, onToggle, onOpenGoal }: Props) {
  const [busy, setBusy] = useState(false);
  const overdue = !step.done && step.pinned && step.pinned < today;
  const locked = !step.done && !!step.lockedUntil && step.lockedUntil > today;

  async function handle() {
    setBusy(true);
    try { await onToggle(step); } finally { setBusy(false); }
  }

  return (
    <li className={`step ${step.done ? 'is-done' : ''} ${step.cancelled ? 'is-cancelled' : ''} ${locked ? 'is-locked' : ''}`}>
      <button
        className="check"
        style={goal ? { ['--c' as string]: goal.color } : undefined}
        aria-label={step.done ? 'Desmarcar' : step.inReview ? 'Marcar como aprovado' : 'Concluir'}
        aria-pressed={step.done}
        data-review={step.inReview || undefined}
        disabled={busy || step.cancelled || locked}
        title={locked ? `Bloqueado até ${shortDate(step.lockedUntil!)}` : undefined}
        onClick={handle}
      >
        {step.done ? '✓' : step.inReview ? '◐' : locked ? '🔒' : ''}
      </button>
      <span className="step-text">
        <Inline text={step.text} />
        {step.pinned && <span className={`pin ${overdue ? 'is-overdue' : ''}`} title="Data fixa">📌 {shortDate(step.pinned)}</span>}
        {step.inReview && !step.done && <span className="state-badge is-review">em análise</span>}
        {locked && <span className="state-badge is-locked">🔒 até {shortDate(step.lockedUntil!)}</span>}
      </span>
      {goal && (
        <button className="goal-tag" style={{ ['--c' as string]: goal.color }} onClick={() => onOpenGoal?.(goal)}>
          {goal.name}
        </button>
      )}
      {showDate && step.date && !step.pinned && (
        <span className="step-date" title={step.date}>
          {step.done ? `✅ ${shortDate(step.date)}` : relative(step.date, today)}
        </span>
      )}
    </li>
  );
}
