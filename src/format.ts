import { diffDays, toDayNumber } from '../shared/date.ts';
import type { GoalStatus } from '../shared/types.ts';

const asDate = (iso: string) => new Date(toDayNumber(iso) * 86_400_000);
const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', ...opts });

export const shortDate = (iso: string) => fmt({ day: 'numeric', month: 'short' }).format(asDate(iso)).replace('.', '').replace(' de ', ' ');
export const fullDate = (iso: string) => fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(asDate(iso));
export const longDate = (iso: string) => fmt({ day: 'numeric', month: 'short', year: 'numeric' }).format(asDate(iso)).replace('.', '').replace(' de ', ' ');
export const monthLabel = (y: number, m: number) =>
  fmt({ month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m, 1)));
export const monthShort = (iso: string) => fmt({ month: 'short' }).format(asDate(iso)).replace('.', '').replace(' de ', ' ');

/** "hoje", "amanhã", "em 12 dias", "há 3 dias" */
export function relative(iso: string, today: string): string {
  const d = diffDays(iso, today);
  if (d === 0) return 'hoje';
  if (d === 1) return 'amanhã';
  if (d === -1) return 'ontem';
  return d > 0 ? `em ${d} dias` : `há ${-d} dias`;
}

export const STATUS_LABEL: Record<GoalStatus, string> = {
  ativa: 'Em andamento',
  planejada: 'Começa em breve',
  rascunho: 'Aguardando planejamento',
  pausada: 'Pausada',
  concluida: 'Concluída',
};

export function delayLabel(delay?: number): { text: string; tone: 'ok' | 'late' | 'early' } | null {
  if (delay === undefined) return null;
  if (delay === 0) return { text: 'no prazo', tone: 'ok' };
  if (delay > 0) return { text: `${delay}d de atraso`, tone: 'late' };
  return { text: `${-delay}d adiantado`, tone: 'early' };
}

export function obsidianUrl(vault: string, notePath: string): string {
  return `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(notePath.replace(/\.md$/, ''))}`;
}

export const pluralize = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
