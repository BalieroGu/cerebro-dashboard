import { useEffect, useState, type FormEvent } from 'react';
import { Inline } from './Inline.tsx';
import { addDays } from '../../shared/date.ts';
import type { Appointment, Step } from '../../shared/types.ts';
import { useFocus } from '../focus/FocusContext.tsx';

// Circadian settings: fixed for now; change here if the routine changes.
// The computer's own time zone; the label under the clock shows its city.
export const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const TZ_LABEL = TIME_ZONE === 'America/Sao_Paulo' ? 'Brasília' : (TIME_ZONE.split('/').pop() ?? TIME_ZONE).replace(/_/g, ' ');
export const WAKE = 7 * 60; // 07:00
export const SLEEP = 23 * 60; // 23:00
const DAY = 24 * 60;
const MAX_GAP = 180; // suggested breaks never exceed 3h; the rest goes to the evening

export type ClockTask = {
  id: string;
  label: string; // step text
  goal: string; // goal name (or "Lembrete")
  color: string;
  minutes: number;
  done: boolean;
  step?: Step; // lets the focus screen conclude it
  spent?: number; // minutes already timed (set by the clock from the stopwatch)
  // How to postpone it: flow steps skip the day for their goal; fixed-date steps move their 📅.
  ref: { kind: 'goal'; goalId: string } | { kind: 'pinned'; path: string; line: number; date: string };
};

type PostponeBody = {
  date: string;
  goals: string[];
  pinned: { path: string; line: number; from: string; to: string }[];
  undo?: boolean;
};

/** Accepted plan for one day, kept in the browser (times) + how to revert the postponements. */
type Accepted = { date: string; blocks: { id: string; start: number; end: number }[]; postponed: number; undo: PostponeBody };
const PLAN_KEY = 'cerebro.plano';

function loadAccepted(today: string): Accepted | null {
  try {
    const a = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as Accepted | null;
    return a?.date === today ? a : null;
  } catch { return null; }
}

async function sendPostpone(body: PostponeBody): Promise<void> {
  if (!body.goals.length && !body.pinned.length) return;
  const res = await fetch('/api/adiar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Erro ao adiar');
}

type Block = ClockTask & { start: number; end: number };

/** Minutes since midnight in local time, refreshed every 20s. */
function useBrasiliaMinutes(): number {
  const read = () => {
    // "?agora=07:00" in the URL pins the clock (handy to preview other times of day).
    const fake = new URLSearchParams(window.location.search).get('agora')?.match(/^(\d{1,2}):(\d{2})$/);
    if (fake) return +fake[1] * 60 + +fake[2];
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date());
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    return get('hour') * 60 + get('minute') + get('second') / 60;
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 20_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export const hhmm = (min: number) => {
  const m = ((Math.round(min) % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const pluralize = (n: number) => `${n} ${n === 1 ? 'tarefa' : 'tarefas'}`;

export const dur = (min: number) => {
  const m = Math.round(min);
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`) : `${r}min`;
};

// --- geometry: 24h dial, midnight at the top, clockwise ---
const SIZE = 300;
const C = SIZE / 2;
const angle = (min: number) => (min / DAY) * 2 * Math.PI - Math.PI / 2;
const point = (min: number, r: number) => [C + r * Math.cos(angle(min)), C + r * Math.sin(angle(min))] as const;

function arc(start: number, end: number, r: number): string {
  let span = end - start;
  if (span <= 0) span += DAY;
  span = Math.min(span, DAY - 0.01);
  const [x1, y1] = point(start, r);
  const [x2, y2] = point(start + span, r);
  return `M ${x1} ${y1} A ${r} ${r} 0 ${span > DAY / 2 ? 1 : 0} 1 ${x2} ${y2}`;
}

type Busy = { start: number; end: number };

/** Free stretches of [from, until] around the appointments. */
function freeIntervals(from: number, until: number, busy: Busy[]): [number, number][] {
  const out: [number, number][] = [];
  let t = from;
  for (const b of busy) {
    if (b.end <= t) continue;
    if (b.start >= until) break;
    if (b.start > t) out.push([t, Math.min(b.start, until)]);
    t = Math.max(t, b.end);
  }
  if (t < until) out.push([t, until]);
  return out;
}

/** Back-to-back from `from`, flowing around appointments (a task can be split by one). */
function stack(tasks: ClockTask[], from: number, busy: Busy[]): (Block & { segs: [number, number][] })[] {
  let t = from;
  return tasks.map((task) => {
    const segs: [number, number][] = [];
    let left = task.minutes;
    for (let guard = 0; left > 0.01 && guard < 50; guard++) {
      const inside = busy.find((b) => b.start <= t && t < b.end);
      if (inside) { t = inside.end; continue; }
      const next = busy.find((b) => b.start > t)?.start ?? Infinity;
      const chunk = Math.min(left, next - t);
      segs.push([t, t + chunk]);
      t += chunk;
      left -= chunk;
    }
    return { ...task, start: segs[0]?.[0] ?? t, end: t, segs };
  });
}

/** Moves `t` forward by `d` minutes of free time (appointments don't count). */
function advanceFree(t: number, d: number, busy: Busy[]): number {
  for (const b of busy) {
    if (b.end <= t) continue;
    if (b.start <= t) { t = b.end; continue; }
    if (t + d <= b.start) return t + d;
    d -= b.start - t;
    t = b.end;
  }
  return t + d;
}

/** Even split of the free window: equal breaks before, between and after the tasks (capped), around appointments. */
function suggest(tasks: ClockTask[], from: number, busy: Busy[]): Block[] | null {
  const start = Math.ceil(from / 5) * 5;
  const need = tasks.reduce((n, t) => n + t.minutes, 0);
  const free = freeIntervals(start, SLEEP, busy).reduce((n, [a, b]) => n + b - a, 0) - need;
  if (free < 0 || !tasks.length) return null;
  const fullGap = Math.min(free / (tasks.length + 1), MAX_GAP);
  // Pushing a task past an appointment eats slack: retry with smaller breaks until it all fits by 23:00.
  for (const scale of [1, 0.6, 0.3, 0]) {
    const gap = fullGap * scale;
    let t = start;
    let prevEnd = start;
    const out: Block[] = [];
    for (const task of tasks) {
      t = advanceFree(t, gap, busy);
      let s = Math.max(Math.round(t / 5) * 5, prevEnd);
      for (let moved = true, guard = 0; moved && guard < 20; guard++) {
        moved = false;
        for (const b of busy) if (s < b.end && s + task.minutes > b.start) { s = b.end; moved = true; }
      }
      out.push({ ...task, start: s, end: s + task.minutes });
      t = prevEnd = s + task.minutes;
    }
    if (prevEnd <= SLEEP) return out;
  }
  return null;
}

const RING = 118; // day ring (sleep + work)
const SUGG = 80; // suggestion ring, shown on hover
const NUMS = 99; // hour numbers, between the day ring and the suggestion ring
const W = 14;

type Props = { tasks: ClockTask[]; appointments: Appointment[]; today: string; onError: (msg: string) => void };

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

export function DayClock({ tasks, appointments, today, onError }: Props) {
  const now = useBrasiliaMinutes();
  const focus = useFocus();
  const [adding, setAdding] = useState(false);
  const [hover, setHover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [accepted, setAccepted] = useState<Accepted | null>(() => loadAccepted(today));
  useEffect(() => setAccepted(loadAccepted(today)), [today]); // a new day starts without a plan

  // Guard against a stale server that sends no durations: never let NaN reach the dial.
  // Time already timed on a task comes off what's left of it (never below 5 min while it's open).
  tasks = tasks.map((t) => {
    const base = Number.isFinite(t.minutes) && t.minutes > 0 ? t : { ...t, minutes: 60 };
    const spent = focus.elapsed(t.id) / 60_000;
    if (t.done || spent < 1) return base;
    return { ...base, spent, minutes: Math.max(base.minutes - spent, 5) };
  });
  const pending = tasks.filter((t) => !t.done);
  const need = pending.reduce((n, t) => n + t.minutes, 0);
  const asleep = now < WAKE || now >= SLEEP;
  const from = now < WAKE ? WAKE : now; // before waking, the day's window starts at 07:00
  const appts = [...appointments].sort((a, b) => a.start - b.start);
  const busy: Busy[] = appts.map((a) => ({ start: a.start, end: a.start + a.minutes }));
  const available = freeIntervals(from, SLEEP, busy).reduce((n, [a, b]) => n + b - a, 0);
  const apptLeft = SLEEP - from - available;
  const fits = need <= available;

  // When everything doesn't fit, plan what does (in order, skipping what's too long) and postpone the rest.
  const fitted: ClockTask[] = [];
  const postponed: ClockTask[] = [];
  let room = available;
  for (const t of pending) {
    if (t.minutes <= room) { fitted.push(t); room -= t.minutes; } else postponed.push(t);
  }
  let suggestion: Block[] | null = null;
  if (!accepted && hover && pending.length) {
    suggestion = suggest(fitted, from, busy);
    // Appointments can fragment the day: drop the last tasks until the rest fits between them.
    while (!suggestion && fitted.length) {
      postponed.unshift(fitted.pop()!);
      suggestion = suggest(fitted, from, busy);
    }
    suggestion ??= [];
  }

  // Accepted plan: tasks keep their agreed slot; anything new since then is stacked after now.
  const slot = new Map(accepted?.blocks.map((b) => [b.id, b]));
  const acceptedBlocks: Block[] = accepted
    ? [
        ...pending.filter((t) => slot.has(t.id)).map((t) => ({ ...t, start: slot.get(t.id)!.start, end: slot.get(t.id)!.end })),
        ...stack(pending.filter((t) => !slot.has(t.id)), from, busy),
      ]
    : [];
  const blocks = accepted
    ? acceptedBlocks.map((b) => ({ ...b, segs: [[b.start, b.end]] as [number, number][] }))
    : stack(pending, from, busy);

  async function agenda(body: object): Promise<boolean> {
    try {
      const res = await fetch('/api/agenda', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Erro ao salvar o compromisso');
      return true;
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async function addAppointment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const [h, m] = String(f.get('hora')).split(':').map(Number);
    const ok = await agenda({ date: today, text: String(f.get('texto')), start: h * 60 + m, minutes: Number(f.get('duracao')) });
    if (ok) setAdding(false);
  }

  const startFocus = (t: ClockTask) => focus.requestStart({ id: t.id, label: t.label, goal: t.goal, color: t.color, minutes: t.minutes + (t.spent ?? 0), step: t.step });
  const playBtn = (t: ClockTask) => (
    <button className={`dc-play ${focus.active?.id === t.id ? 'is-active' : ''}`} onClick={() => startFocus(t)} title="Começar foco nesta tarefa">▶</button>
  );
  const spentTag = (t: ClockTask) => (t.spent ? <span className="dc-spent" title={`${dur(t.spent)} cronometrados`}>faltam {dur(t.minutes)}</span> : null);
  const apptRow = (a: Appointment) => (
    <li key={a.id} className="is-appt">
      <span className="dc-time">{hhmm(a.start)}–{hhmm(a.start + a.minutes)}</span>
      <span className="dc-appt-dot" />
      <span className="dc-goal">Compromisso</span>
      <span className="dc-label">{a.text}</span>
      <button className="dc-x" title="Remover compromisso" onClick={() => agenda({ action: 'remove', line: a.line, raw: a.raw })}>×</button>
    </li>
  );
  /** Timed rows (tasks with a slot + appointments), in time order. */
  const timeline = (list: Block[], rowClass = '') => [
    ...list.map((b) => ({ at: b.start, el: (
      <li key={b.id} className={rowClass}>
        <span className="dc-time">{hhmm(b.start)}–{hhmm(b.end)}</span>
        <span className="dot" style={{ background: b.color }} />
        <span className="dc-goal">{b.goal}</span>
        <span className="dc-label"><Inline text={b.label} />{spentTag(b)}</span>
        {playBtn(b)}
      </li>
    ) })),
    ...appts.filter((a) => a.start + a.minutes > from).map((a) => ({ at: a.start, el: apptRow(a) })),
  ].sort((x, y) => x.at - y.at).map((x) => x.el);

  async function accept() {
    if (!suggestion) return;
    const tomorrow = addDays(today, 1);
    const keptGoals = new Set(fitted.flatMap((t) => (t.ref.kind === 'goal' ? [t.ref.goalId] : [])));
    // A goal is skipped only when none of its steps stays today (pace > 1 can split a goal).
    const goals = [...new Set(postponed.flatMap((t) => (t.ref.kind === 'goal' && !keptGoals.has(t.ref.goalId) ? [t.ref.goalId] : [])))];
    const pinned = postponed.flatMap((t) => (t.ref.kind === 'pinned' ? [{ path: t.ref.path, line: t.ref.line, from: t.ref.date, to: tomorrow }] : []));
    setSaving(true);
    try {
      await sendPostpone({ date: today, goals, pinned });
      const plan: Accepted = {
        date: today,
        blocks: suggestion.map(({ id, start, end }) => ({ id, start, end })),
        postponed: postponed.length,
        undo: { date: today, goals, pinned: pinned.map((p) => ({ ...p, from: p.to, to: p.from })), undo: true },
      };
      localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
      setAccepted(plan);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function undo() {
    if (!accepted) return;
    setSaving(true);
    try {
      await sendPostpone(accepted.undo);
      localStorage.removeItem(PLAN_KEY);
      setAccepted(null);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const verdict = !pending.length
    ? { tone: 'done', title: tasks.length ? 'Tudo feito por hoje 🎉' : 'Dia livre', text: tasks.length ? `${tasks.length} tarefas concluídas.` : 'Nenhuma tarefa agendada para hoje.' }
    : fits
      ? { tone: 'ok', title: 'Dá tempo ✓', text: `${dur(need)} de tarefas · ${dur(available)} livres até ${hhmm(SLEEP)}${apptLeft > 0 ? ` (fora ${dur(apptLeft)} de compromissos)` : ''} · folga de ${dur(available - need)}` }
      : { tone: 'late', title: 'Não dá tempo hoje', text: `${dur(need)} de tarefas e só ${dur(available)} livres até ${hhmm(SLEEP)}${apptLeft > 0 ? ` (com ${dur(apptLeft)} de compromissos)` : ''}: faltam ${dur(need - available)}` };

  const hourTicks = Array.from({ length: 24 }, (_, h) => h);
  const nowAngleDeg = (now / DAY) * 360;
  const minuteAngleDeg = ((now % 60) / 60) * 360;

  return (
    <section className={`card day-clock v-${verdict.tone}`} onMouseLeave={() => setHover(false)}>
      <div className="dc-dial" onMouseEnter={() => setHover(true)}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`Relógio do dia: ${hhmm(now)} em ${TZ_LABEL}. ${verdict.title}`}>
          <circle cx={C} cy={C} r={C - 6} className="dc-face" />
          <circle cx={C} cy={C} r={RING} className="dc-track" strokeWidth={W} />

          {/* sleep 23:00 → 07:00 */}
          <path d={arc(SLEEP, WAKE, RING)} className="dc-sleep" strokeWidth={W} />
          {(() => { const [x, y] = point(90, NUMS - 4); return <text x={x} y={y} className="dc-sleep-label">sono</text>; })()}

          {/* part of the waking day already gone */}
          {!asleep && now - WAKE > 1 && <path d={arc(WAKE, now, RING)} className="dc-past" strokeWidth={W} />}

          {/* remaining work, stacked from now; past 23:00 it eats into sleep */}
          {/* appointments: hatched, they are not tasks but the time is taken */}
          {appts.map((a) => (
            <g key={a.id}>
              <path d={arc(a.start, a.start + a.minutes, RING)} strokeWidth={W} className="dc-appt" />
              <path d={arc(a.start, a.start + a.minutes, RING)} strokeWidth={W} className="dc-appt-hatch" />
              <title>{`${a.text}: ${hhmm(a.start)}–${hhmm(a.start + a.minutes)}`}</title>
            </g>
          ))}

          {blocks.map((b) => (
            <g key={b.id} className={focus.active?.id === b.id ? 'dc-is-focus' : ''}>
              {b.segs.map(([s0, e0], i) => {
                const last = i === b.segs.length - 1;
                const e = Math.max(e0 - (last && b.minutes > 12 ? 3 : 0), s0 + 1);
                const inDay = Math.min(e, SLEEP);
                return (
                  <g key={i}>
                    {inDay > s0 && <path d={arc(s0, inDay, RING)} stroke={b.color} strokeWidth={W} className="dc-task" />}
                    {e > SLEEP && <path d={arc(Math.max(s0, SLEEP), e, RING)} stroke={b.color} strokeWidth={W} className="dc-task is-over" />}
                  </g>
                );
              })}
              <title>{`${b.goal}: ${b.label} (${dur(b.minutes)}${b.spent ? ' restantes' : ''})`}</title>
            </g>
          ))}
          {!accepted && !fits && pending.length > 0 && blocks.length > 0 && blocks[blocks.length - 1].end > SLEEP && (
            <path d={arc(SLEEP, blocks[blocks.length - 1].end, RING + W / 2 + 4)} className="dc-overflow" />
          )}

          {/* hover: suggested schedule on an inner ring */}
          {suggestion?.map((b) => (
            <path key={b.id} d={arc(b.start, Math.max(b.end - 2, b.start + 1), SUGG)} stroke={b.color} strokeWidth={8} className="dc-sugg" />
          ))}
          {suggestion && appts.map((a) => <path key={a.id} d={arc(a.start, a.start + a.minutes, SUGG)} strokeWidth={8} className="dc-appt is-sugg" />)}

          {hourTicks.map((h) => {
            const major = h % 6 === 0;
            const [x1, y1] = point(h * 60, C - 8);
            const [x2, y2] = point(h * 60, C - (major ? 18 : 13));
            return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} className={`dc-tick ${major ? 'is-major' : ''}`} />;
          })}
          {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => {
            const [x, y] = point(h * 60, NUMS);
            return <text key={h} x={x} y={y} className={`dc-num ${h % 6 === 0 ? 'is-major' : ''}`}>{h}</text>;
          })}

          {/* hands: hour hand turns once a day, minute hand once an hour */}
          <line x1={C} y1={C} x2={C} y2={C - 62} className="dc-hand-h" transform={`rotate(${nowAngleDeg} ${C} ${C})`} />
          <line x1={C} y1={C + 14} x2={C} y2={C - 92} className="dc-hand-m" transform={`rotate(${minuteAngleDeg} ${C} ${C})`} />
          <circle cx={C} cy={C} r={4.5} className="dc-pin" />
          <text x={C} y={C + 44} className="dc-digital">{hhmm(now)}</text>
          <text x={C} y={C + 58} className="dc-tz">{TZ_LABEL}</text>
        </svg>
      </div>

      <div className="dc-info">
        <h3 className={`dc-verdict t-${verdict.tone}`}>{verdict.title}</h3>
        <p className="dc-summary">{verdict.text}</p>

        {accepted ? (
          <>
            <p className="dc-caption">
              Plano de hoje aceito{accepted.postponed > 0 && ` · ${pluralize(accepted.postponed)} para amanhã`}:
            </p>
            <ul className="dc-list">
              {timeline(acceptedBlocks)}
              {tasks.filter((t) => t.done).map((t) => (
                <li key={t.id} className="is-done">
                  <span className="dc-time">feito</span>
                  <span className="dot" style={{ background: t.color }} />
                  <span className="dc-goal">{t.goal}</span>
                  <span className="dc-label"><Inline text={t.label} /></span>
                </li>
              ))}
            </ul>
            <div className="dc-actions">
              <button className="btn ghost small" onClick={undo} disabled={saving}>
                {accepted.postponed > 0 ? 'Desfazer (volta as tarefas adiadas para hoje)' : 'Desfazer plano'}
              </button>
            </div>
          </>
        ) : suggestion ? (
          <>
            {suggestion.length > 0 && (
              <>
                <p className="dc-caption">
                  {postponed.length
                    ? `O que ainda cabe até ${hhmm(SLEEP)}, com pausas iguais:`
                    : 'Sugestão de horários, com pausas iguais ao longo do dia:'}
                </p>
                <ul className="dc-list">{timeline(suggestion)}</ul>
              </>
            )}
            {postponed.length > 0 && (
              <>
                <p className="dc-caption dc-postpone">Fica para amanhã:</p>
                <ul className="dc-list">
                  {postponed.map((t) => (
                    <li key={t.id} className="is-postponed">
                      <span className="dc-time">{dur(t.minutes)}</span>
                      <span className="dot" style={{ background: t.color }} />
                      <span className="dc-goal">{t.goal}</span>
                      <span className="dc-label"><Inline text={t.label} /></span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="dc-actions">
              <button className="btn primary" onClick={accept} disabled={saving}>
                {saving
                  ? 'Salvando…'
                  : postponed.length
                    ? suggestion.length ? `Aceitar e adiar ${pluralize(postponed.length)} para amanhã` : `Adiar ${pluralize(postponed.length)} para amanhã`
                    : 'Aceitar sugestão'}
              </button>
              {postponed.length > 0 && <span className="dc-hint">Cada meta adiada pula hoje: o fim previsto dela anda um dia.</span>}
            </div>
          </>
        ) : (
          <>
            <ul className="dc-list">
              {appts.map(apptRow)}
              {tasks.map((t) => (
                <li key={t.id} className={t.done ? 'is-done' : ''}>
                  <span className="dc-dur">{dur(t.minutes)}</span>
                  <span className="dot" style={{ background: t.color }} />
                  <span className="dc-goal">{t.goal}</span>
                  <span className="dc-label"><Inline text={t.label} />{!t.done && spentTag(t)}</span>
                  {!t.done && playBtn(t)}
                </li>
              ))}
            </ul>
            {pending.length > 0 && fits && <p className="dc-hint">Passe o mouse no relógio para ver uma sugestão de horários e aceitá-la.</p>}
            {pending.length > 0 && !fits && <p className="dc-hint">Passe o mouse no relógio para ver o que ainda cabe hoje e adiar o resto para amanhã.</p>}
          </>
        )}

        {adding ? (
          <form className="dc-appt-form" onSubmit={addAppointment}>
            <input name="texto" placeholder="Compromisso (ex.: visita)" required autoFocus maxLength={80} />
            <input name="hora" type="time" required defaultValue={hhmm(Math.ceil(Math.max(from, WAKE) / 60) * 60)} />
            <select name="duracao" defaultValue={60}>
              {DURATIONS.map((m) => <option key={m} value={m}>{dur(m)}</option>)}
            </select>
            <button className="btn primary small" type="submit">Salvar</button>
            <button className="btn ghost small" type="button" onClick={() => setAdding(false)}>Cancelar</button>
          </form>
        ) : (
          <button className="dc-add" onClick={() => setAdding(true)}>+ compromisso de hoje</button>
        )}
      </div>
    </section>
  );
}
