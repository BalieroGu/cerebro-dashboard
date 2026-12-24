import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { isIsoDate, localToday } from '../shared/date.ts';
import type {
  Goal, GoalStatus, Note, Shortcut, ShortcutKind, Step, Tracker, TrackerSource, VaultState,
} from '../shared/types.ts';
import { parseAppointments, parseFocus } from './focus.ts';
import { extractLinks, firstParagraph, introBlock, leadParagraph, parseDuration, parseTasks, splitFrontmatter, type Frontmatter } from './markdown.ts';
import { scheduleGoal } from './schedule.ts';

const PALETTE = [
  '#e0603c', '#2f80c2', '#3f9b62', '#8e5bd6', '#d99a1f',
  '#d1456e', '#1f9e9a', '#5b6fd6', '#a26a3c', '#6f8f2a',
];

const WEEKDAYS: Record<string, number> = {
  dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6, 'sáb': 6,
};

type Doc = {
  rel: string; // posix, vault-relative
  name: string;
  folder: string;
  fm: Frontmatter;
  lines: string[];
  bodyStart: number;
  links: Set<string>;
  created: number;
  modified: number;
};

/** Recursively lists .md files, skipping hidden folders (.obsidian, .dashboard, .trash...). */
async function listMarkdown(root: string, dir = ''): Promise<string[]> {
  const entries = await readdir(path.join(root, dir), { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await listMarkdown(root, rel)));
    else if (e.isFile() && e.name.endsWith('.md')) out.push(rel);
  }
  return out;
}

async function readDoc(root: string, rel: string): Promise<Doc> {
  const abs = path.join(root, rel);
  const [src, info] = await Promise.all([readFile(abs, 'utf8'), stat(abs)]);
  const lines = src.split(/\r?\n/);
  const { fm, bodyStart } = splitFrontmatter(lines);
  const folder = path.posix.dirname(rel);
  return {
    rel,
    name: path.posix.basename(rel, '.md'),
    folder: folder === '.' ? '' : folder,
    fm,
    lines,
    bodyStart,
    links: extractLinks(lines.slice(bodyStart).join('\n')),
    created: info.birthtimeMs || info.ctimeMs,
    modified: info.mtimeMs,
  };
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined;

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Accepts [seg, qua, sex], "seg, qua", "uteis" or "todos". Defaults to every day. */
function parseDays(v: unknown): number[] {
  const tokens = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\s]+/) : [])
    .map((t) => String(t).trim().toLowerCase().slice(0, 3))
    .filter(Boolean);
  if (tokens.includes('ute') || tokens.includes('úte')) return [1, 2, 3, 4, 5];
  const days = [...new Set(tokens.map((t) => WEEKDAYS[t]).filter((d) => d !== undefined))];
  return days.length ? days.sort() : [0, 1, 2, 3, 4, 5, 6];
}

const expandHome = (p: string) => (p === '~' || p.startsWith('~/') ? path.join(homedir(), p.slice(1)) : p);

/**
 * atalhos:
 *   - nome: App
 *     url: https://...
 *   - nome: Código
 *     vscode: ~/Desktop/projetos/app
 *   - nome: Arquivos
 *     pasta: ~/Documents/app
 */
function parseShortcuts(v: unknown): Shortcut[] {
  if (!Array.isArray(v)) return [];
  const kinds: ShortcutKind[] = ['url', 'vscode', 'pasta'];
  return v.flatMap((item): Shortcut[] => {
    if (!item || typeof item !== 'object') return [];
    const rec = item as Record<string, unknown>;
    const kind = kinds.find((k) => str(rec[k]));
    if (!kind) return [];
    const raw = str(rec[kind])!;
    const target = kind === 'url' ? raw : path.resolve(expandHome(raw));
    if (kind === 'url' && !/^https?:\/\//i.test(target)) return [];
    const fallback = kind === 'url' ? 'Abrir site' : kind === 'vscode' ? 'VS Code' : 'Pasta';
    return [{ label: str(rec.nome) ?? fallback, kind, target }];
  });
}

/** Lower-cased note name from "[[Name]]", "[[path/Name|alias]]" or a bare "Name". */
const linkTarget = (v: unknown): string | undefined => {
  const raw = str(v);
  if (!raw) return undefined;
  const inner = raw.match(/\[\[([^\]|#]+)/)?.[1] ?? raw;
  return inner.trim().split('/').pop()!.replace(/\.md$/, '').toLowerCase();
};

/**
 * contribui:
 *   - para: "[[180h em AC]]"
 *     horas: 86
 * Also accepts a single object or a bare link (hours not estimated yet).
 * trackerId holds the lower-cased tracker name until buildState resolves it.
 */
function parseContributions(v: unknown): Goal['contributes'] {
  const items = Array.isArray(v) ? v : v ? [v] : [];
  return items.flatMap((item) => {
    const rec: Record<string, unknown> = item && typeof item === 'object' ? (item as Record<string, unknown>) : { para: item };
    const target = linkTarget(rec.para);
    return target ? [{ trackerId: target, hours: num(rec.horas) }] : [];
  });
}

/** Hours in an entry line: the last "60h" / "12,5 h" it mentions. */
function hoursIn(text: string): number | undefined {
  const all = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*h\b/gi)];
  const last = all.at(-1)?.[1];
  return last ? parseFloat(last.replace(',', '.')) : undefined;
}

function deriveStatus(fm: Frontmatter, steps: Step[], today: string, pace?: number, start?: string): GoalStatus {
  const explicit = str(fm.status)?.toLowerCase();
  const live = steps.filter((s) => !s.cancelled);
  if (live.length > 0 && live.every((s) => s.done)) return 'concluida';
  if (explicit === 'pausada') return 'pausada';
  if (explicit === 'rascunho' || !pace || !start || live.length === 0) return 'rascunho';
  return start > today ? 'planejada' : 'ativa';
}

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h;
}

/** Stable color per goal: frontmatter "cor" wins, otherwise hashed palette slot avoiding collisions. */
function assignColors(goals: Goal[], fms: Map<string, Frontmatter>): void {
  const used = new Set<string>();
  for (const g of goals) {
    const custom = str(fms.get(g.id)?.cor);
    if (custom) { g.color = custom; used.add(custom); }
  }
  for (const g of [...goals].sort((a, b) => a.path.localeCompare(b.path))) {
    if (g.color) continue;
    let i = hash(g.name) % PALETTE.length;
    for (let tries = 0; used.has(PALETTE[i]) && tries < PALETTE.length; tries++) i = (i + 1) % PALETTE.length;
    g.color = PALETTE[i];
    used.add(PALETTE[i]);
  }
}

function buildGoal(doc: Doc, today: string): Goal {
  const { fm } = doc;
  const steps: Step[] = parseTasks(doc.lines, doc.bodyStart).map((t) => ({
    id: `${doc.rel}:${t.line}`,
    path: doc.rel,
    ...t,
  }));
  const pace = num(fm.ritmo);
  // An active goal without "inicio" simply starts today (handy for new goals and the example vault).
  const start = isIsoDate(fm.inicio) ? fm.inicio : str(fm.status)?.toLowerCase() === 'ativa' ? today : undefined;
  const days = parseDays(fm.dias);
  const status = deriveStatus(fm, steps, today, pace, start);
  const postponed = (Array.isArray(fm.adiado) ? fm.adiado : [fm.adiado]).map(String).filter(isIsoDate);
  const schedule = scheduleGoal({
    steps, status, pace, start, days, today,
    fixedPlannedEnd: isIsoDate(fm.fim_planejado) ? fm.fim_planejado : undefined,
    skipDates: new Set(postponed),
  });
  const live = steps.filter((s) => !s.cancelled);
  return {
    id: doc.rel,
    name: str(fm.nome) ?? doc.name,
    area: str(fm.area) ?? 'Sem área',
    path: doc.rel,
    folder: doc.folder,
    color: '',
    description: str(fm.descricao) ?? introBlock(doc.lines, doc.bodyStart),
    summary: leadParagraph(str(fm.descricao) ?? introBlock(doc.lines, doc.bodyStart)),
    status,
    start,
    pace,
    duration: parseDuration(fm.duracao) ?? 60,
    postponed,
    days,
    deadline: isIsoDate(fm.prazo) ? fm.prazo : undefined,
    ...schedule,
    total: live.length,
    doneCount: live.filter((s) => s.done).length,
    steps,
    notes: [],
    shortcuts: parseShortcuts(fm.atalhos),
    contributes: parseContributions(fm.contribui),
  };
}

function buildTracker(doc: Doc, goals: Goal[]): Tracker {
  const { fm } = doc;
  const name = str(fm.nome) ?? doc.name;
  const keys = new Set([name.toLowerCase(), doc.name.toLowerCase()]);

  const entrySources: TrackerSource[] = parseTasks(doc.lines, doc.bodyStart)
    .filter((t) => !t.cancelled)
    .map((t) => {
      const step: Step = { id: `${doc.rel}:${t.line}`, path: doc.rel, ...t, date: t.doneDate };
      const status: TrackerSource['status'] = t.done
        ? 'confirmado'
        : t.inReview ? 'analise'
        : t.lockedUntil && t.lockedUntil > localToday() ? 'bloqueado' : 'previsto';
      return { kind: 'lancamento', label: t.text, hours: hoursIn(t.text), confirmed: t.done, status, date: t.doneDate, step };
    });

  const goalSources: TrackerSource[] = goals.flatMap((g) =>
    g.contributes
      .filter((c) => keys.has(c.trackerId))
      .map((c) => {
        c.trackerId = doc.rel; // resolve name → id for the UI
        return {
          kind: 'meta' as const,
          label: g.name,
          hours: c.hours,
          confirmed: g.status === 'concluida',
          status: g.status === 'concluida' ? ('confirmado' as const) : ('previsto' as const),
          date: g.projectedEnd,
          goalId: g.id,
        };
      }),
  );

  const sources = [...goalSources, ...entrySources];
  const sum = (list: TrackerSource[]) => list.reduce((n, src) => n + (src.hours ?? 0), 0);
  return {
    id: doc.rel,
    name,
    tag: str(fm.sigla) ?? name,
    path: doc.rel,
    color: str(fm.cor) ?? '#c8442c',
    target: num(fm.alvo) ?? 0,
    unit: str(fm.unidade) ?? 'h',
    deadline: isIsoDate(fm.prazo) ? fm.prazo : undefined,
    description: str(fm.descricao) ?? firstParagraph(doc.lines, doc.bodyStart),
    confirmed: sum(sources.filter((src) => src.confirmed)),
    inReview: sum(sources.filter((src) => src.status === 'analise')),
    projected: sum(sources),
    sources,
  };
}

function belongsTo(doc: Doc, goal: Goal, goalDoc: Doc): boolean {
  if (goal.folder && doc.rel.startsWith(`${goal.folder}/`)) return true;
  return doc.links.has(goal.name.toLowerCase()) || doc.links.has(goalDoc.name.toLowerCase());
}

export async function buildState(vaultDir: string): Promise<VaultState> {
  const today = localToday();
  const files = await listMarkdown(vaultDir);
  const docs = await Promise.all(files.map((f) => readDoc(vaultDir, f)));

  const kindOf = (d: Doc) => str(d.fm.tipo)?.toLowerCase();
  const goalDocs = docs.filter((d) => kindOf(d) === 'meta');
  const trackerDocs = docs.filter((d) => kindOf(d) === 'contador');
  const reminderDocs = docs.filter((d) => kindOf(d) === 'lembretes');
  const agendaDocs = docs.filter((d) => kindOf(d) === 'agenda');
  const focusDocs = docs.filter((d) => kindOf(d) === 'foco');
  const appointments = agendaDocs.flatMap((d) => parseAppointments(d.rel, d.lines));
  const focus = parseFocus(focusDocs.flatMap((d) => d.lines), today);
  const reminders: Step[] = reminderDocs.flatMap((d) =>
    parseTasks(d.lines, d.bodyStart)
      .filter((t) => t.pinned && !t.cancelled)
      .map((t) => ({ id: `${d.rel}:${t.line}`, path: d.rel, ...t, date: t.pinned })),
  );
  const goals = goalDocs.map((d) => buildGoal(d, today));
  assignColors(goals, new Map(goalDocs.map((d) => [d.rel, d.fm])));
  const trackers = trackerDocs.map((d) => buildTracker(d, goals));
  // Drop contributions pointing at trackers that don't exist (typo, renamed note).
  const trackerIds = new Set(trackers.map((t) => t.id));
  for (const g of goals) g.contributes = g.contributes.filter((c) => trackerIds.has(c.trackerId));

  const notes: Note[] = docs
    .filter((d) => ![...goalDocs, ...trackerDocs, ...reminderDocs, ...agendaDocs, ...focusDocs].includes(d))
    .map((d) => ({
      path: d.rel,
      name: str(d.fm.titulo) ?? d.name,
      folder: d.folder,
      created: d.created,
      modified: d.modified,
      goals: goals.filter((g, i) => belongsTo(d, g, goalDocs[i])).map((g) => g.id),
      kind: str(d.fm.tipo),
      score: typeof d.fm.nota === 'number' ? d.fm.nota : num(d.fm.nota),
      date: isIsoDate(d.fm.data) ? d.fm.data : undefined,
    }));

  for (const g of goals) g.notes = notes.filter((n) => n.goals.includes(g.id)).map((n) => n.path);

  return { today, vaultName: path.basename(vaultDir), goals, notes, trackers, reminders, appointments, focus, generatedAt: Date.now() };
}
