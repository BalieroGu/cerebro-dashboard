import { useEffect, useState } from 'react';
import { Inline } from '../components/Inline.tsx';
import type { Active, FocusTask, Mode, Prefs } from './FocusContext.tsx';
import { sfx } from './sound.ts';
import { Tree } from './Tree.tsx';

type Props = {
  task: FocusTask;
  prefs: Prefs;
  elapsedMs: number;
  switching: Active | null;
  onCancel: () => void;
  onStart: (prefs: Prefs) => void;
  onReset: () => void;
};

const MODES: { id: Mode; title: string; text: string }[] = [
  { id: 'p25', title: 'Pomodoro 25', text: '25 min de foco · 5 de pausa · pausa longa a cada 4' },
  { id: 'p50', title: 'Pomodoro 50', text: '50 min de foco · 10 de pausa · para blocos longos' },
  { id: 'livre', title: 'Livre', text: 'Cronômetro corrido até você parar · 1 árvore a cada 25 min' },
];

const fmt = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}min`;
};

export function StartDialog({ task, prefs: initial, elapsedMs, switching, onCancel, onStart, onReset }: Props) {
  const [prefs, setPrefs] = useState<Prefs>(initial);
  const set = (p: Partial<Prefs>) => { sfx.click(); setPrefs((x) => ({ ...x, ...p })); };
  const left = Math.max(task.minutes * 60_000 - elapsedMs, 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') onStart(prefs);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prefs, onCancel, onStart]);

  return (
    <div className="fx-dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="fx-dialog" style={{ ['--goal' as string]: task.color }} role="dialog" aria-modal aria-label="Começar foco">
        <div className="fx-dialog-head">
          <div className="fx-dialog-sprout"><Tree progress={0.17} color={task.color} size={170} /></div>
          <div>
            <p className="fx-eyebrow"><span className="dot" style={{ background: task.color }} />{task.goal}</p>
            <h2><Inline text={task.label} /></h2>
            <p className="muted small">
              Estimativa {fmt(task.minutes * 60_000)}
              {elapsedMs > 30_000 && <> · já cronometrado {fmt(elapsedMs)} · <b>faltam {fmt(left)}</b> <button className="link-btn" onClick={onReset}>zerar</button></>}
            </p>
          </div>
        </div>

        <div className="fx-modes">
          {MODES.map((m) => (
            <button key={m.id} className={`fx-mode ${prefs.mode === m.id ? 'is-on' : ''}`} onClick={() => set({ mode: m.id })}>
              <b>{m.title}</b>
              <span>{m.text}</span>
            </button>
          ))}
        </div>

        <div className="fx-toggles">
          <label><input type="checkbox" checked={prefs.fullscreen} onChange={(e) => set({ fullscreen: e.target.checked })} /> Tela cheia</label>
          <label><input type="checkbox" checked={prefs.noise} onChange={(e) => set({ noise: e.target.checked })} /> Som ambiente (ruído marrom)</label>
          <label title="Roda os atalhos “Cérebro Foco On/Off” do app Atalhos"><input type="checkbox" checked={prefs.dnd} onChange={(e) => set({ dnd: e.target.checked })} /> Não Perturbe no Mac</label>
        </div>

        {switching && <p className="fx-warn">Isso encerra o foco em “{switching.label}” (o tempo dele fica salvo).</p>}

        <div className="fx-dialog-actions">
          <button className="btn ghost" onClick={onCancel}>Cancelar</button>
          <button className="btn primary fx-go" onClick={() => onStart(prefs)}>Começar foco ▶</button>
        </div>
      </div>
    </div>
  );
}
