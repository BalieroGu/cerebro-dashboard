import { useEffect, useState } from 'react';
import { Inline } from '../components/Inline.tsx';
import type { FocusTask, Mode } from './FocusContext.tsx';
import { sfx } from './sound.ts';

type Props = { task: FocusTask; mode: Mode; onDone: () => void };

const BEAT = 1000;
const STEPS = ['3', '2', '1', 'Foco.'];

/** Full-screen 3 · 2 · 1 over a dimmed, blurred page, then "Foco." and the focus screen takes over. */
export function Countdown({ task, mode, onDone }: Props) {
  const [i, setI] = useState(0);

  useEffect(() => {
    if (i < 3) sfx.tick(i);
    else sfx.go();
    const t = setTimeout(() => (i < STEPS.length - 1 ? setI(i + 1) : onDone()), i < 3 ? BEAT : 1300);
    return () => clearTimeout(t);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`fx-countdown ${i === 3 ? 'is-go' : ''}`} style={{ ['--goal' as string]: task.color }} onClick={onDone}>
      <div className="fx-cd-ring" key={`r${i}`} />
      <div className="fx-cd-num" key={i}>{STEPS[i]}</div>
      <div className="fx-cd-task">
        <span className="fx-eyebrow"><span className="dot" style={{ background: task.color }} />{task.goal} · {mode === 'livre' ? 'foco livre' : `pomodoro ${mode === 'p25' ? 25 : 50}`}</span>
        <p><Inline text={task.label} /></p>
      </div>
      <span className="fx-cd-skip">clique para pular</span>
    </div>
  );
}
