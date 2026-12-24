import { useEffect, useRef, useState } from 'react';
import { sfx } from './sound.ts';

type Props = { streak: number; best: number; tasks: number; colors: string[]; onClose: () => void };

const MILESTONES: [number, string][] = [
  [100, 'Cem dias. Isso já é quem você é.'],
  [60, 'Dois meses sem falhar. Lendário.'],
  [30, 'Um mês inteiro! Hábito construído.'],
  [21, 'Três semanas: dizem que é aqui que vira hábito.'],
  [14, 'Duas semanas seguidas. Que consistência!'],
  [7, 'Uma semana completa! 🏆'],
  [3, 'Três dias: o embalo começou.'],
  [1, 'Primeiro dia da sequência. Amanhã tem mais.'],
];

/** Full-screen reward when every task of the day is done: flame, count-up and confetti. */
export function Celebration({ streak, best, tasks, colors, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(Math.max(streak - 1, 0));
  const message = MILESTONES.find(([n]) => streak >= n)?.[1] ?? '';
  const record = streak > 1 && streak >= best;

  useEffect(() => {
    sfx.fanfare();
    const up = setTimeout(() => setShown(streak), 900);
    const close = setTimeout(onClose, 9000);
    const onKey = () => onClose();
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(up); clearTimeout(close); window.removeEventListener('keydown', onKey); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Confetti: two cannons from the bottom corners, in the goals' colors.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    const resize = () => { c.width = innerWidth * dpr; c.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    resize();
    const palette = [...new Set([...colors, '#ffb703', '#fb5607', '#ffd166', '#ffffff'])];
    type P = { x: number; y: number; vx: number; vy: number; r: number; spin: number; a: number; w: number; h: number; color: string; life: number };
    const parts: P[] = [];
    const burst = (fromLeft: boolean, n: number) => {
      for (let i = 0; i < n; i++) {
        const ang = (fromLeft ? -60 : -120) * (Math.PI / 180) + (Math.random() - 0.5) * 0.9;
        const speed = 9 + Math.random() * 11;
        parts.push({
          x: fromLeft ? 0 : innerWidth, y: innerHeight * 0.9,
          vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
          r: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.4, a: 1,
          w: 6 + Math.random() * 6, h: 3 + Math.random() * 5,
          color: palette[Math.floor(Math.random() * palette.length)], life: 0,
        });
      }
    };
    burst(true, 130); burst(false, 130);
    const later = [setTimeout(() => { burst(true, 70); burst(false, 70); }, 700), setTimeout(() => { burst(true, 50); burst(false, 50); }, 1500)];
    let raf = 0;
    const loop = () => {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.life++;
        p.vy += 0.25; p.vx *= 0.99; p.vy *= 0.99;
        p.x += p.vx; p.y += p.vy; p.r += p.spin;
        if (p.life > 140) p.a -= 0.015;
        if (p.a <= 0) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(p.a, 0);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.scale(1, Math.cos(p.life * 0.15)); // paper flip
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    window.addEventListener('resize', resize);
    return () => { cancelAnimationFrame(raf); later.forEach(clearTimeout); window.removeEventListener('resize', resize); };
  }, [colors]);

  return (
    <div className="fx-celebrate" onClick={onClose} role="dialog" aria-label={`Dia completo. Sequência de ${streak} dias`}>
      <canvas ref={canvas} className="fx-confetti" />
      <div className="fx-cel-card">
        <p className="fx-cel-kicker">Dia completo · {tasks} {tasks === 1 ? 'tarefa feita' : 'tarefas feitas'}</p>
        <div className="fx-flame" aria-hidden>
          <svg viewBox="0 0 120 160">
            <defs>
              <radialGradient id="fl-o" cx="50%" cy="70%" r="60%"><stop offset="0" stopColor="#fff3b0" /><stop offset=".45" stopColor="#ffb703" /><stop offset="1" stopColor="#fb5607" /></radialGradient>
              <radialGradient id="fl-i" cx="50%" cy="75%" r="55%"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#ffd166" /></radialGradient>
            </defs>
            <path className="fl-outer" d="M60 6 C72 40 104 58 102 100 C100 136 80 154 60 154 C40 154 18 138 18 102 C18 76 34 64 40 44 C46 62 52 66 56 66 C54 44 52 26 60 6 Z" fill="url(#fl-o)" />
            <path className="fl-inner" d="M60 70 C68 90 84 100 82 122 C80 140 70 148 60 148 C50 148 38 140 38 122 C38 104 52 96 60 70 Z" fill="url(#fl-i)" />
          </svg>
          <span className="fx-flame-num" key={shown}>{shown}</span>
        </div>
        <h2>{streak === 1 ? '1 dia seguido' : `${streak} dias seguidos`} com tudo feito</h2>
        {message && <p className="fx-cel-msg">{message}</p>}
        {record && <p className="fx-cel-record">🏅 Novo recorde pessoal</p>}
        <p className="fx-cel-close">clique para continuar</p>
      </div>
    </div>
  );
}
