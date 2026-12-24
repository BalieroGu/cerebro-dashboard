import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { TASK_RE } from './markdown.ts';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export type PostponeRequest = {
  date: string; // the day being given up (today)
  goals: string[]; // goal note paths whose flow skips `date`
  pinned: { path: string; line: number; from: string; to: string }[]; // "📅 from" → "📅 to"
  undo?: boolean; // remove `date` from the goals instead of adding it
};

function resolveNote(vaultDir: string, rel: string): string {
  const abs = path.resolve(vaultDir, rel);
  if (!abs.startsWith(vaultDir + path.sep) || !abs.endsWith('.md')) throw new Error('Caminho inválido');
  return abs;
}

/** Adds/removes a date in the goal's frontmatter list `adiado: [..]`, editing only that line. */
async function setPostponed(vaultDir: string, rel: string, date: string, undo: boolean): Promise<void> {
  const abs = resolveNote(vaultDir, rel);
  const src = await readFile(abs, 'utf8');
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const lines = src.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') throw new Error(`Sem frontmatter: ${rel}`);
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error(`Frontmatter aberto: ${rel}`);
  const at = lines.slice(1, end).findIndex((l) => /^adiado:/.test(l)) + 1;
  const current = at > 0 ? [...lines[at].matchAll(/\d{4}-\d{2}-\d{2}/g)].map((m) => m[0]) : [];
  const next = undo ? current.filter((d) => d !== date) : [...new Set([...current, date])].sort();
  const line = `adiado: [${next.join(', ')}]   # dias pulados (o fluxo da meta não anda nesses dias)`;
  if (at > 0) {
    if (next.length) lines[at] = line;
    else lines.splice(at, 1);
  } else if (next.length) {
    const after = lines.slice(1, end).findIndex((l) => /^dias:/.test(l)) + 1;
    lines.splice(after > 0 ? after + 1 : end, 0, line);
  }
  await writeFile(abs, lines.join(eol));
}

/** Moves a fixed-date step: "📅 from" → "📅 to", only if the line is still a task holding `from`. */
async function movePinned(vaultDir: string, item: PostponeRequest['pinned'][number]): Promise<void> {
  if (!ISO.test(item.from) || !ISO.test(item.to)) throw new Error('Data inválida');
  const abs = resolveNote(vaultDir, item.path);
  const src = await readFile(abs, 'utf8');
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const lines = src.split(/\r?\n/);
  const line = lines[item.line] ?? '';
  if (!TASK_RE.test(line) || !line.includes(`📅 ${item.from}`)) {
    throw new Error('A nota mudou desde a última leitura. Atualizei a tela, tente de novo.');
  }
  lines[item.line] = line.replace(`📅 ${item.from}`, `📅 ${item.to}`);
  await writeFile(abs, lines.join(eol));
}

export async function postpone(vaultDir: string, req: PostponeRequest): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    if (!ISO.test(req.date)) throw new Error('Data inválida');
    for (const g of req.goals ?? []) await setPostponed(vaultDir, g, req.date, !!req.undo);
    for (const p of req.pinned ?? []) await movePinned(vaultDir, p);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
