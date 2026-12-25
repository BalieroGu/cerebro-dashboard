import type { Step, VaultState } from '../../shared/types.ts';
import type { Active, FocusTask } from './FocusContext.tsx';

/** A task finished (or left) earlier in this same session: how much session time it took. */
export type SessionDone = { id: string; label: string; goal: string; color: string; ms: number; concluded: boolean };

/** One task's share of the session budget. `alloc` is what is still reserved for it. */
export type Slot = { task: FocusTask; need: number; alloc: number };

export type SessionPlan = {
  budget: number; // focus ms the session may use (fixed when it starts)
  used: number; // focus ms spent so far
  left: number; // budget - used (never negative)
  current: Slot; // the running task
  queue: Slot[]; // what comes next, in order
  free: number; // budget nobody has claimed yet
};

const MIN = 60_000;

/**
 * Splits what is left of the session among the current task and the queue, in order:
 * each task gets what it still needs (estimate minus time already spent), until the
 * budget runs out. Nothing overlaps and the session never grows past its budget;
 * the last task that fits may be partial, the ones after it get nothing.
 */
export function planSession(a: Active, used: number, elapsedOf: (id: string) => number): SessionPlan {
  const budget = a.budget ?? a.minutes * MIN;
  const left = Math.max(0, budget - used);
  let rest = left;
  const slot = (task: FocusTask, done = false): Slot => {
    const need = done ? 0 : Math.max(0, task.minutes * MIN - elapsedOf(task.id));
    const alloc = Math.min(need, rest);
    rest -= alloc;
    return { task, need, alloc };
  };
  const current = slot(a, !!a.concluded);
  const queue = (a.queue ?? []).map((t) => slot(t));
  return { budget, used, left, current, queue, free: rest };
}

/** Same split for a list chosen in the picker, starting from `left` ms. */
export function allocate(tasks: FocusTask[], left: number, elapsedOf: (id: string) => number): Slot[] {
  let rest = left;
  return tasks.map((task) => {
    const need = Math.max(0, task.minutes * MIN - elapsedOf(task.id));
    const alloc = Math.min(need, rest);
    rest -= alloc;
    return { task, need, alloc };
  });
}

export type CandidateGroup = { title: string; tasks: FocusTask[] };

const available = (s: Step, today: string) =>
  !s.done && !s.cancelled && !s.inReview && (!s.lockedUntil || s.lockedUntil <= today);

/**
 * Tasks that can join the session: what is still due today, the next steps of the
 * current goal, and the next step of every other active goal (to get ahead).
 */
export function candidates(state: VaultState, currentGoal: string, exclude: ReadonlySet<string>): CandidateGroup[] {
  const today = state.today;
  const active = state.goals.filter((g) => g.status === 'ativa');
  const asTask = (s: Step, goal: string, color: string, minutes: number): FocusTask =>
    ({ id: s.id, label: s.text, goal, color, minutes, step: s });
  const ok = (s: Step) => available(s, today) && !exclude.has(s.id);

  const dueToday: FocusTask[] = [
    ...state.reminders.filter((r) => ok(r) && r.pinned && r.pinned <= today)
      .map((r) => asTask(r, 'Lembrete', '#d99a1f', r.minutes ?? 30)),
    ...active.flatMap((g) => g.steps.filter((s) => ok(s) && s.date && s.date <= today)
      .map((s) => asTask(s, g.name, g.color, s.minutes ?? g.duration ?? 60))),
  ];
  const seen = new Set(dueToday.map((t) => t.id));
  const upcoming = (g: (typeof active)[number]) =>
    g.steps.filter((s) => ok(s) && !seen.has(s.id) && s.date && s.date > today)
      .sort((x, y) => (x.date ?? '').localeCompare(y.date ?? '') || x.line - y.line);

  const current = active.find((g) => g.name === currentGoal);
  const sameGoal = current ? upcoming(current).slice(0, 3).map((s) => asTask(s, current.name, current.color, s.minutes ?? current.duration ?? 60)) : [];
  const others = active
    .filter((g) => g !== current)
    .flatMap((g) => upcoming(g).slice(0, 1).map((s) => asTask(s, g.name, g.color, s.minutes ?? g.duration ?? 60)))
    .sort((x, y) => (x.step?.date ?? '').localeCompare(y.step?.date ?? ''));

  return [
    { title: 'Ainda para hoje', tasks: dueToday },
    { title: current ? `Próximas de ${current.name}` : 'Próximas desta meta', tasks: sameGoal },
    { title: 'Antecipar de outras metas', tasks: others },
  ].filter((g) => g.tasks.length > 0);
}
