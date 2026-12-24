import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { addDays } from '../shared/date.ts';
import type { Appointment, FocusLog, FocusSession } from '../shared/types.ts';
import { parseDuration } from './markdown.ts';

// ---------- Agenda.md: timed commitments ("- Visita ⏰ 14:00 ⏱ 2h 📅 2026-12-24") ----------

export const AGENDA_FILE = 'Agenda.md';
const APPT_RE = /^\s*[-*]\s+(?!\[.\])(.+?)\s+⏰\s*(\d{1,2}):(\d{2})\s+⏱\s*(\S+)\s+📅\s*(\d{4}-\d{2}-\d{2})\s*$/u;

export function parseAppointments(rel: string, lines: string[]): Appointment[] {
  const out: Appointment[] = [];
  lines.forEach((raw, line) => {
    const m = raw.match(APPT_RE);
    const minutes = m && parseDuration(m[4]);
    if (!m || !minutes) return;
    out.push({ id: `${rel}:${line}`, path: rel, line, raw, text: m[1].trim(), start: +m[2] * 60 + +m[3], minutes, date: m[5] });
  });
  return out;
}

const AGENDA_TEMPLATE = `---
tipo: agenda
---
# Agenda

> Compromissos com hora marcada (visitas, consultas, reuniões). Não são tarefas: ocupam espaço no relógio do dia e a sugestão de horários desvia deles.
> Formato: \`- Texto ⏰ HH:MM ⏱ duração 📅 AAAA-MM-DD\` (o dashboard adiciona e remove por você).

`;

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const durText = (min: number) => (min % 60 ? (min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}` : `${min}min`) : `${min / 60}h`);

export async function addAppointment(vaultDir: string, a: { date: string; start: number; minutes: number; text: string }): Promise<void> {
  const text = a.text.replace(/[⏰⏱📅\n\r]/gu, '').trim();
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(a.date) || !(a.start >= 0 && a.start < 1440) || !(a.minutes > 0 && a.minutes <= 1440)) {
    throw new Error('Compromisso inválido');
  }
  const abs = path.join(vaultDir, AGENDA_FILE);
  const src = existsSync(abs) ? await readFile(abs, 'utf8') : AGENDA_TEMPLATE;
  const line = `- ${text} ⏰ ${hhmm(Math.round(a.start))} ⏱ ${durText(Math.round(a.minutes))} 📅 ${a.date}`;
  const body = src.replace(/\s*$/, '');
  // Keep a blank line after the intro quote so the list doesn't read as part of it.
  await writeFile(abs, `${body}${/\n>[^\n]*$/.test(body) ? '\n' : ''}\n${line}\n`);
}

export async function removeAppointment(vaultDir: string, req: { line: number; raw: string }): Promise<void> {
  const abs = path.join(vaultDir, AGENDA_FILE);
  const lines = (await readFile(abs, 'utf8')).split('\n');
  if (lines[req.line] !== req.raw) throw new Error('A agenda mudou desde a última leitura. Atualizei a tela, tente de novo.');
  lines.splice(req.line, 1);
  await writeFile(abs, lines.join('\n'));
}

// ---------- Foco.md: stopwatch sessions, trees and the streak ----------

export const FOCUS_FILE = 'Foco.md';
const DAY_RE = /^- (\d{4}-\d{2}-\d{2}) (🔥|🌙)/u;
const SESSION_RE = /^- (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) · (\d+)min · (🌳|🥀|⏱) · (.+?) · (.*)$/u;
const RESULT = { '🌳': 'arvore', '🥀': 'murcha', '⏱': 'livre' } as const;
const SYMBOL = { arvore: '🌳', murcha: '🥀', livre: '⏱' } as const;

const FOCUS_TEMPLATE = `---
tipo: foco
---
# Foco

> Registro automático do cronômetro do dashboard: cada sessão de foco, as árvores plantadas (🌳 pomodoro concluído ou 25 min de foco), as que murcharam (🥀 pomodoro abandonado) e os dias em que tudo foi feito (🔥, que contam no streak). 🌙 = dia sem tarefas, não quebra o streak.

## Dias

## Sessões
`;

export function parseFocus(lines: string[], today: string): FocusLog {
  const days = new Map<string, 'completo' | 'livre'>();
  const sessions: FocusSession[] = [];
  for (const l of lines) {
    const d = l.match(DAY_RE);
    if (d) { days.set(d[1], d[2] === '🔥' ? 'completo' : 'livre'); continue; }
    const s = l.match(SESSION_RE);
    if (s) sessions.push({ date: s[1], time: s[2], minutes: +s[3], result: RESULT[s[4] as keyof typeof RESULT], goal: s[5], label: s[6] });
  }
  // Walk back from today: complete days count, free days are neutral, any other day breaks the chain.
  // Today itself only counts once complete (it's still open otherwise).
  let streak = 0;
  let day = days.get(today) === 'completo' ? today : addDays(today, -1);
  for (let guard = 0; guard < 3650; guard++, day = addDays(day, -1)) {
    const k = days.get(day);
    if (k === 'completo') streak++;
    else if (k !== 'livre') break;
  }
  let best = 0;
  let run = 0;
  const sorted = [...days].sort(([a], [b]) => a.localeCompare(b));
  let prev: string | undefined;
  for (const [date, kind] of sorted) {
    if (prev && addDays(prev, 1) !== date) run = 0;
    if (kind === 'completo') best = Math.max(best, ++run);
    prev = date;
  }
  // Every past day since the first record needs a 🔥 or 🌙; a day without one is a day the fire escaped.
  const burns: string[] = [];
  const first = [...days.keys(), ...sessions.map((x) => x.date)].sort()[0];
  if (first) {
    for (let d = first, guard = 0; d < today && guard < 3650; d = addDays(d, 1), guard++) if (!days.has(d)) burns.push(d);
  }
  return {
    sessions,
    burns,
    days: [...days].map(([date, kind]) => ({ date, kind })),
    streak,
    best: Math.max(best, streak),
    completedToday: days.get(today) === 'completo',
  };
}

async function readFocus(vaultDir: string): Promise<{ abs: string; lines: string[] }> {
  const abs = path.join(vaultDir, FOCUS_FILE);
  const src = existsSync(abs) ? await readFile(abs, 'utf8') : FOCUS_TEMPLATE;
  return { abs, lines: src.replace(/\s*$/, '').split('\n') };
}

export async function markDay(vaultDir: string, date: string, kind: 'completo' | 'livre'): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Data inválida');
  const { abs, lines } = await readFocus(vaultDir);
  const existing = lines.findIndex((l) => l.startsWith(`- ${date} `) && DAY_RE.test(l));
  const line = `- ${date} ${kind === 'completo' ? '🔥 tudo feito' : '🌙 dia sem tarefas'}`;
  if (existing >= 0) {
    if (kind === 'livre' && lines[existing].includes('🔥')) return; // never downgrade a complete day
    lines[existing] = line;
  } else {
    let at = lines.findIndex((l) => /^## Dias/.test(l));
    if (at < 0) { lines.push('', '## Dias'); at = lines.length - 1; }
    let end = at + 1;
    while (end < lines.length && !/^## /.test(lines[end])) end++;
    while (end > at + 1 && !lines[end - 1].trim()) end--;
    lines.splice(end, 0, line);
  }
  await writeFile(abs, `${lines.join('\n')}\n`);
}

export async function logSession(vaultDir: string, s: FocusSession): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || !/^\d{2}:\d{2}$/.test(s.time) || !(s.minutes >= 1)) throw new Error('Sessão inválida');
  const clean = (t: string) => t.replace(/[·\n\r]/g, '-').trim() || '—';
  const { abs, lines } = await readFocus(vaultDir);
  if (!lines.some((l) => /^## Sessões/.test(l))) lines.push('', '## Sessões');
  lines.push(`- ${s.date} ${s.time} · ${Math.round(s.minutes)}min · ${SYMBOL[s.result]} · ${clean(s.goal)} · ${clean(s.label)}`);
  await writeFile(abs, `${lines.join('\n')}\n`);
}
