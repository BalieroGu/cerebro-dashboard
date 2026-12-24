import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { localToday } from '../shared/date.ts';
import { TASK_RE } from './markdown.ts';

/** Flips a checkbox line, adding/removing the Obsidian Tasks "✅ YYYY-MM-DD" completion marker. */
export function toggleLine(raw: string, today: string): string {
  const m = raw.match(TASK_RE);
  if (!m) throw new Error('Linha não é uma tarefa');
  const [, indent, bullet, status, rest] = m;
  if (status === 'x' || status === 'X') {
    return `${indent}${bullet} [ ] ${rest.replace(/\s*✅\s*\d{4}-\d{2}-\d{2}/, '').trimEnd()}`;
  }
  return `${indent}${bullet} [x] ${rest.trimEnd()} ✅ ${today}`;
}

export type ToggleRequest = { path: string; line: number; raw: string };

export async function toggleStep(
  vaultDir: string,
  req: ToggleRequest,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const abs = path.resolve(vaultDir, req.path);
  // Only allow writing markdown files inside the vault.
  if (!abs.startsWith(vaultDir + path.sep) || !abs.endsWith('.md')) {
    return { ok: false, error: 'Caminho inválido' };
  }
  const src = await readFile(abs, 'utf8');
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const lines = src.split(/\r?\n/);
  // Optimistic concurrency: refuse if the note changed (e.g. edited in Obsidian) since the UI loaded it.
  if (lines[req.line] !== req.raw) {
    return { ok: false, error: 'A nota mudou desde a última leitura. Atualizei a tela, tente de novo.' };
  }
  const lockedUntil = req.raw.match(/🔒\s*(\d{4}-\d{2}-\d{2})/)?.[1];
  if (lockedUntil && lockedUntil > localToday() && !/\[[xX]\]/.test(req.raw)) {
    return { ok: false, error: `Bloqueado até ${lockedUntil.split('-').reverse().join('/')}` };
  }
  lines[req.line] = toggleLine(req.raw, localToday());
  await writeFile(abs, lines.join(eol));
  return { ok: true };
}
