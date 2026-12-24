import { addDays, diffDays, maxDate, weekday } from '../shared/date.ts';
import type { GoalStatus, Step } from '../shared/types.ts';

const MAX_SIMULATED_DAYS = 365 * 5;

/**
 * How many steps fit on the k-th active day for a given pace.
 * Uses cumulative ceilings so fractional paces spread evenly and the
 * first active day always gets work (pace 0.5 → 1,0,1,0...; 1.5 → 2,1,2,1...).
 */
export function capacityAt(k: number, pace: number): number {
  const eps = 1e-9;
  return Math.ceil((k + 1) * pace - eps) - Math.ceil(k * pace - eps);
}

/**
 * Returns one date per step, filling active weekdays from `from` at `pace` steps/day.
 * `usedOnFirstDay` subtracts steps already completed on `from` (only when `from` is today).
 */
export function simulate(
  from: string,
  count: number,
  pace: number,
  activeDays: number[],
  usedOnFirstDay = 0,
  skip?: ReadonlySet<string>, // specific dates this goal is postponed on ("adiado")
): string[] {
  const dates: string[] = [];
  if (pace <= 0 || activeDays.length === 0) return dates;
  let day = from;
  let k = 0;
  for (let guard = 0; dates.length < count && guard < MAX_SIMULATED_DAYS; guard++) {
    if (activeDays.includes(weekday(day)) && !skip?.has(day)) {
      let capacity = capacityAt(k, pace);
      if (day === from) capacity -= usedOnFirstDay;
      for (let i = 0; i < capacity && dates.length < count; i++) dates.push(day);
      k++;
    }
    day = addDays(day, 1);
  }
  return dates;
}

export type ScheduleResult = {
  plannedEnd?: string;
  projectedEnd?: string;
  delayDays?: number;
};

/** Assigns `date` to every step (mutates) and computes end dates. */
export function scheduleGoal(params: {
  steps: Step[];
  status: GoalStatus;
  pace?: number;
  start?: string;
  days: number[];
  today: string;
  fixedPlannedEnd?: string;
  skipDates?: ReadonlySet<string>;
}): ScheduleResult {
  const { steps, status, pace, start, days, today, fixedPlannedEnd, skipDates } = params;
  const live = steps.filter((s) => !s.cancelled);
  const flow = live.filter((s) => !s.pinned);
  const pinned = live.filter((s) => s.pinned);

  for (const s of live) s.date = s.done ? (s.doneDate ?? s.pinned) : s.pinned;

  if (status === 'concluida') {
    const end = maxDate(...live.map((s) => s.doneDate));
    return { plannedEnd: fixedPlannedEnd ?? end, projectedEnd: end };
  }
  if (status !== 'ativa' && status !== 'planejada') return {};
  if (!pace || !start) return {};

  const from = start > today ? start : today;
  const doneToday = flow.filter((s) => s.done && s.doneDate === today).length;
  const pending = flow.filter((s) => !s.done);
  // Postponed dates only move the projection; the baseline (plannedEnd) stays, so the delay shows.
  const dates = simulate(from, pending.length, pace, days, from === today ? doneToday : 0, skipDates);
  pending.forEach((s, i) => (s.date = dates[i]));

  const pinnedMax = maxDate(...pinned.map((s) => s.pinned));
  const projectedEnd = maxDate(
    dates.at(-1),
    ...pinned.filter((s) => !s.done).map((s) => s.pinned),
    // When every flow step is done, the end is the last completion.
    pending.length === 0 ? maxDate(...flow.map((s) => s.doneDate)) : undefined,
  );
  const plannedEnd =
    fixedPlannedEnd ?? maxDate(simulate(start, flow.length, pace, days).at(-1), pinnedMax);

  return {
    plannedEnd,
    projectedEnd,
    delayDays: projectedEnd && plannedEnd ? diffDays(projectedEnd, plannedEnd) : undefined,
  };
}
