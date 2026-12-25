import { exec, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { watch } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer as createViteServer } from 'vite';
import { localToday } from '../shared/date.ts';
import type { ServerEvent, VaultState } from '../shared/types.ts';
import { postpone, type PostponeRequest } from './postpone.ts';
import { addAppointment, logSession, markDay, removeAppointment } from './focus.ts';
import type { FocusSession } from '../shared/types.ts';
import { toggleStep, type ToggleRequest } from './toggle.ts';
import { buildState } from './vault.ts';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VAULT_DIR = path.resolve(process.env.VAULT_DIR ?? path.join(APP_DIR, '..'));
const PORT = Number(process.env.PORT ?? 3737);

let state: VaultState = await buildState(VAULT_DIR);
const clients = new Set<http.ServerResponse>();

function broadcast(event: ServerEvent): void {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) res.write(payload);
}

// Scans run one at a time so a burst of file events never interleaves two rebuilds.
let queue: Promise<void> = Promise.resolve();
function rescan(): Promise<void> {
  queue = queue.then(async () => {
    const previous = new Set(state.notes.map((n) => n.path));
    state = await buildState(VAULT_DIR);
    broadcast({ state, added: state.notes.filter((n) => !previous.has(n.path)).map((n) => n.path) });
  }).catch((err) => console.error('[cerebro] falha ao ler o vault:', err));
  return queue;
}

let debounce: NodeJS.Timeout | undefined;
watch(VAULT_DIR, { recursive: true }, (_event, filename) => {
  const parts = filename?.toString().split(path.sep) ?? [];
  if (parts.some((p) => p.startsWith('.') || p === 'node_modules')) return; // .obsidian, .dashboard...
  clearTimeout(debounce);
  debounce = setTimeout(rescan, 150);
});

// Recompute the schedule when the day changes, even if no file changed.
setInterval(() => { if (localToday() !== state.today) void rescan(); }, 60_000);

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readJson<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
}

/** Opens a folder in a new VS Code window (falls back to the app bundle if the `code` CLI is missing) or in Finder. */
function openLocal(kind: 'vscode' | 'pasta', target: string): Promise<void> {
  const run = (cmd: string, args: string[]) =>
    new Promise<void>((resolve, reject) => execFile(cmd, args, (err) => (err ? reject(err) : resolve())));
  if (kind === 'pasta') return run('open', [target]);
  return run('code', ['--new-window', target]).catch(() =>
    run('open', ['-a', 'Visual Studio Code', target]),
  );
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<void> {
  if (req.method === 'GET' && pathname === '/api/state') return sendJson(res, 200, state);

  if (req.method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ state, added: [] } satisfies ServerEvent)}\n\n`);
    clients.add(res);
    const keepAlive = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => { clearInterval(keepAlive); clients.delete(res); });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/toggle') {
    const body = await readJson<ToggleRequest>(req);
    const result = await toggleStep(VAULT_DIR, body);
    await rescan();
    if (!result.ok) return sendJson(res, 409, { error: result.error, state });
    return sendJson(res, 200, state);
  }

  if (req.method === 'POST' && pathname === '/api/adiar') {
    const result = await postpone(VAULT_DIR, await readJson<PostponeRequest>(req));
    await rescan();
    if (!result.ok) return sendJson(res, 409, { error: result.error, state });
    return sendJson(res, 200, state);
  }

  if (req.method === 'POST' && (pathname === '/api/agenda' || pathname === '/api/foco')) {
    try {
      const body = await readJson<Record<string, unknown>>(req);
      if (pathname === '/api/agenda') {
        if (body.action === 'remove') await removeAppointment(VAULT_DIR, body as { line: number; raw: string });
        else await addAppointment(VAULT_DIR, body as { date: string; start: number; minutes: number; text: string });
      } else if (body.action === 'dia') {
        await markDay(VAULT_DIR, String(body.date), body.kind === 'livre' ? 'livre' : 'completo');
      } else {
        await logSession(VAULT_DIR, body as unknown as FocusSession);
      }
      await rescan();
      return sendJson(res, 200, state);
    } catch (e) {
      await rescan();
      return sendJson(res, 409, { error: e instanceof Error ? e.message : String(e), state });
    }
  }

  // macOS Focus / Do Not Disturb through two user-made Shortcuts (there is no public API for it).
  if (req.method === 'POST' && pathname === '/api/mac-foco') {
    const { on } = await readJson<{ on: boolean }>(req);
    const name = on ? 'Cérebro Foco On' : 'Cérebro Foco Off';
    execFile('shortcuts', ['run', name], { timeout: 15_000 }, (err, _out, stderr) => {
      if (err) {
        const detail = err.killed
          ? 'não terminou em 15 s (ele pede alguma confirmação? abra o atalho e deixe a ação sem "Perguntar")'
          : (stderr || err.message).trim().split('\n').pop();
        console.error(`[mac-foco] ${name}: ${detail}`);
        return sendJson(res, 502, { error: `O atalho "${name}" falhou: ${detail}` });
      }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/open') {
    const { goalId, index } = await readJson<{ goalId: string; index: number }>(req);
    // Only shortcuts declared in the vault can be opened, never an arbitrary path from the browser.
    const shortcut = state.goals.find((g) => g.id === goalId)?.shortcuts[index];
    if (!shortcut || shortcut.kind === 'url') return sendJson(res, 404, { error: 'Atalho não encontrado' });
    if (!existsSync(shortcut.target)) return sendJson(res, 404, { error: `Pasta não existe: ${shortcut.target}` });
    await openLocal(shortcut.kind, shortcut.target);
    return sendJson(res, 200, { ok: true });
  }

  sendJson(res, 404, { error: 'Rota não encontrada' });
}

const server = http.createServer();
const vite = await createViteServer({
  root: APP_DIR,
  configFile: false,
  plugins: [react()],
  appType: 'spa',
  logLevel: 'warn',
  server: { middlewareMode: true, hmr: { server } },
});

server.on('request', (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch((err) => {
      console.error(err);
      sendJson(res, 500, { error: String(err?.message ?? err) });
    });
    return;
  }
  vite.middlewares(req, res);
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  🧠 cerebro rodando em ${url}`);
  console.log(`     vault: ${VAULT_DIR}`);
  console.log(`     ${state.goals.length} metas · ${state.notes.length} notas\n`);
  if (!process.env.NO_OPEN) exec(`open ${url}`);
});
