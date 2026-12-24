import { useState } from 'react';
import { diffDays } from '../../shared/date.ts';
import type { Goal, Step, Tracker, VaultState } from '../../shared/types.ts';
import { longDate, obsidianUrl, shortDate } from '../format.ts';
import { StepRow } from './StepRow.tsx';

type Props = {
  tracker: Tracker;
  state: VaultState;
  onToggle: (s: Step) => Promise<void>;
  onOpenGoal: (g: Goal) => void;
  compact?: boolean; // calendar banner: summary only
  narrow?: boolean; // side column: summary balloon, sources still expandable
};

const fmtHours = (n: number, unit: string) => `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')}${unit}`;

/** Deadline-driven reminder for a tracker: confirmed vs. expected hours against the target. */
export function TrackerAlert({ tracker: t, state, onToggle, onOpenGoal, compact, narrow }: Props) {
  const [open, setOpen] = useState(false);
  const goalsById = new Map(state.goals.map((g) => [g.id, g]));
  const daysLeft = t.deadline ? diffDays(t.deadline, state.today) : undefined;
  const missing = Math.max(t.target - t.projected, 0);
  const late = t.sources.some((s) => !s.confirmed && s.date && t.deadline && s.date > t.deadline);
  const unknown = t.sources.filter((s) => s.hours === undefined).length;

  const blocked = t.sources.filter((s) => s.status === 'bloqueado').length;
  const tone = t.confirmed >= t.target ? 'done' : missing > 0 || late ? 'warn' : 'ok';
  const pct = (n: number) => `${Math.min((n / (t.target || 1)) * 100, 100)}%`;

  const message =
    tone === 'done'
      ? `Meta batida: ${fmtHours(t.confirmed, t.unit)} confirmadas.`
      : missing > 0
        ? `Faltam ${fmtHours(missing, t.unit)} sem fonte definida.`
        : late
          ? 'A previsão cobre o alvo, mas alguma fonte termina depois do prazo.'
          : 'A previsão cobre o alvo se as metas forem concluídas.';

  return (
    <section className={`card tracker t-${tone} ${compact ? 'is-compact' : ''} ${narrow ? 'is-narrow' : ''}`}>
      <div className="tracker-head">
        <a className="tracker-name" href={obsidianUrl(state.vaultName, t.path)} title="Abrir no Obsidian">⏳ {t.name}</a>
        {t.deadline && (
          <span className="tracker-deadline">
            {narrow ? shortDate(t.deadline) : `prazo ${longDate(t.deadline)}`}
            {daysLeft !== undefined && <span className="muted"> · {daysLeft >= 0 ? `${daysLeft} dias` : `vencido há ${-daysLeft} dias`}</span>}
          </span>
        )}
      </div>

      <div className="tracker-bar" aria-label={`${t.confirmed} de ${t.target} confirmadas`}>
        <div className="tracker-projected" style={{ width: pct(t.projected) }} />
        <div className="tracker-review" style={{ width: pct(t.confirmed + t.inReview) }} />
        <div className="tracker-confirmed" style={{ width: pct(t.confirmed) }} />
      </div>

      <div className="tracker-numbers small">
        <span><strong>{fmtHours(t.confirmed, t.unit)}</strong> efetivas</span>
        {t.inReview > 0 && <span><strong>{fmtHours(t.inReview, t.unit)}</strong> em análise</span>}
        <span><strong>{fmtHours(t.projected, t.unit)}</strong> {narrow ? 'previstas' : `previstas de ${fmtHours(t.target, t.unit)}`}</span>
        <span className={`tracker-msg ${tone === 'warn' ? 'is-warn' : ''}`}>
          {message}
          {!narrow && unknown > 0 && ` ${unknown} fonte(s) sem horas estimadas`}
          {!narrow && blocked > 0 && `${unknown > 0 ? ',' : ''} ${blocked} bloqueada(s)`}
          {!narrow && (unknown > 0 || blocked > 0) ? '.' : ''}
        </span>
      </div>

      {!compact && (
        <>
          <button className="tracker-toggle small" onClick={() => setOpen((v) => !v)}>
            {open ? '▾' : '▸'} {t.sources.length} fontes de horas
            {narrow && (unknown > 0 || blocked > 0) && <span className="muted"> · {[unknown > 0 && `${unknown} sem horas`, blocked > 0 && `${blocked} 🔒`].filter(Boolean).join(', ')}</span>}
          </button>
          {open && (
            <ul className="steps tracker-sources">
              {t.sources.map((src, i) =>
                src.kind === 'lancamento' && src.step ? (
                  <StepRow key={src.step.id} step={src.step} today={state.today} onToggle={onToggle} />
                ) : (
                  <li key={i} className="step">
                    <span className={`src-state ${src.confirmed ? 'is-on' : ''}`}>{src.confirmed ? '✓' : '◷'}</span>
                    <button className="step-text src-goal" onClick={() => { const g = goalsById.get(src.goalId!); if (g) onOpenGoal(g); }}>
                      {src.label} <span className="muted small">{src.hours !== undefined ? `· ${fmtHours(src.hours, t.unit)}` : '· horas a definir'}</span>
                    </button>
                    <span className="step-date">{src.confirmed ? 'concluída' : src.date ? `prev. ${shortDate(src.date)}` : 'sem plano'}</span>
                  </li>
                ),
              )}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
