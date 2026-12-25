import { useEffect, useMemo, useRef, useState } from 'react';
import type { VaultState } from '../../shared/types.ts';
import { treesOf } from '../focus/Forest.tsx';
import { audio, cricketSong, cricketSound, fireSound, RACING_TEST } from '../focus/sound.ts';

// ============================================================================
// Layout: one year per row (newest in front), months left → right, each month a
// calendar of day plots (7 columns × up to 6 weeks), trees of a day inside its plot.
// ============================================================================

type Tree3 = {
  x: number; z: number; date: string; goal: string; color: string;
  kind: 'arvore' | 'murcha'; burned: boolean; seed: number; scale: number; pine: boolean;
};
type Plot = {
  date: string; x: number; z: number; size: number; trees: number; withered: number; minutes: number;
  goals: Map<string, number>; complete: boolean; burned: boolean; isToday: boolean; dayNum: number;
};
type Block = { key: string; label: string; x: number; z: number; w: number; d: number; trees: number };
type Cricket = { x: number; z: number; color: string; facing: 1 | -1 };
/** A cricket's live state: where it is now and the hop it's in (world units, ms). */
type Bug = Cricket & {
  home: { x: number; z: number }; h: number; next: number;
  hop: { fx: number; fz: number; tx: number; tz: number; start: number; dur: number; height: number } | null;
};
type World = {
  trees: Tree3[]; plots: Plot[]; blocks: Block[]; fire: { x: number; z: number }; crickets: Cricket[];
  bounds: { x0: number; x1: number; z0: number; z1: number }; todayPlot?: Plot;
};

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTH_GAP = 4;
const YEAR_GAP = 10;

/** Deterministic 0..1 noise so the forest looks the same on every render. */
function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
const ym = (d: string) => d.slice(0, 7);

function buildWorld(state: VaultState): World {
  const { focus, today } = state;
  const colors = new Map(state.goals.map((g) => [g.name, g.color]));
  const lastBurn = focus.burns[focus.burns.length - 1];
  const complete = new Set(focus.days.filter((d) => d.kind === 'completo').map((d) => d.date));
  const burnDays = new Set(focus.burns);

  // Trees per day, in the order they were planted.
  const byDay = new Map<string, { color: string; goal: string; kind: 'arvore' | 'murcha' }[]>();
  const minutes = new Map<string, number>();
  for (const s of [...focus.sessions].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))) {
    const list = byDay.get(s.date) ?? [];
    const color = colors.get(s.goal) ?? '#3f9b5a';
    for (let i = 0; i < treesOf(s); i++) list.push({ color, goal: s.goal, kind: 'arvore' });
    if (s.result === 'murcha') list.push({ color, goal: s.goal, kind: 'murcha' });
    byDay.set(s.date, list);
    minutes.set(s.date, (minutes.get(s.date) ?? 0) + s.minutes);
  }
  const maxPerDay = Math.max(9, ...[...byDay.values()].map((l) => l.length));
  const P = Math.ceil(Math.sqrt(maxPerDay)); // plot side, in tree cells
  const DAY = P + 1;
  const BW = 7 * DAY + 1;
  const BD = 6 * DAY + 1;

  // Months from the first record (or this month) to this month.
  const first = [...byDay.keys(), ...focus.days.map((d) => d.date), today].sort()[0];
  const months: string[] = [];
  for (let [y, m] = first.slice(0, 7).split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= ym(today); m === 12 ? (y++, m = 1) : m++) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  const years = [...new Set(months.map((k) => +k.slice(0, 4)))];
  const newestYear = years[years.length - 1];

  const trees: Tree3[] = [];
  const plots: Plot[] = [];
  const blocks: Block[] = [];
  for (const key of months) {
    const [y, m] = key.split('-').map(Number);
    const bx = (m - 1) * (BW + MONTH_GAP);
    const bz = (newestYear - y) * (BD + YEAR_GAP);
    const firstDow = new Date(y, m - 1, 1).getDay();
    const daysIn = new Date(y, m, 0).getDate();
    let monthTrees = 0;
    for (let d = 1; d <= daysIn; d++) {
      const date = `${key}-${String(d).padStart(2, '0')}`;
      const idx = firstDow + d - 1;
      const x0 = bx + 1 + (idx % 7) * DAY;
      const z0 = bz + 1 + (5 - Math.floor(idx / 7)) * DAY; // first week at the back
      const list = byDay.get(date) ?? [];
      const burned = !!lastBurn && date <= lastBurn;
      const goals = new Map<string, number>();
      list.forEach((t, k) => {
        goals.set(t.goal, (goals.get(t.goal) ?? 0) + (t.kind === 'arvore' ? 1 : 0));
        const seed = date.split('-').reduce((n, p) => n * 37 + +p, 0) + k * 7.31;
        const cx = k % P;
        const cz = Math.floor(k / P);
        trees.push({
          x: x0 + cx + 0.5 + (rand(seed) - 0.5) * 0.3,
          z: z0 + (P - 1 - cz) + 0.5 + (rand(seed + 1) - 0.5) * 0.3,
          date, goal: t.goal, color: t.color, kind: t.kind, burned, seed,
          scale: 0.85 + rand(seed + 2) * 0.3, pine: rand(seed + 3) < 0.45,
        });
      });
      monthTrees += list.filter((t) => t.kind === 'arvore').length;
      plots.push({
        date, x: x0, z: z0, size: P, trees: list.filter((t) => t.kind === 'arvore').length,
        withered: list.filter((t) => t.kind === 'murcha').length, minutes: minutes.get(date) ?? 0,
        goals, complete: complete.has(date), burned: burnDays.has(date), isToday: date === today, dayNum: d,
      });
    }
    blocks.push({ key, label: `${MONTHS[m - 1]} ${y}`, x: bx, z: bz, w: BW, d: BD, trees: monthTrees });
  }
  const cur = blocks.find((b) => b.key === ym(today))!;
  const fire = { x: cur.x + cur.w / 2, z: cur.z - 4.5 };
  // Three crickets in the grass around the current month: left, right and by the campfire.
  const crickets: Cricket[] = [
    { x: cur.x - 2.2, z: cur.z + cur.d * 0.35, color: '#4ade80', facing: 1 },
    { x: cur.x + cur.w + 2.4, z: cur.z + cur.d * 0.7, color: '#facc15', facing: -1 },
    { x: fire.x + 4.2, z: fire.z - 1.6, color: '#a78bfa', facing: -1 },
  ];
  const bounds = {
    x0: Math.min(...blocks.map((b) => b.x)), x1: Math.max(...blocks.map((b) => b.x + b.w)),
    z0: Math.min(fire.z - 2, ...blocks.map((b) => b.z)), z1: Math.max(...blocks.map((b) => b.z + b.d)),
  };
  return { trees, plots, blocks, fire, crickets, bounds, todayPlot: plots.find((p) => p.isToday) };
}

// ============================================================================
// Camera: perspective look-at a ground point, with yaw (turn) and pitch (tilt).
// ============================================================================

type Cam = { tx: number; tz: number; d: number; yaw: number; pitch: number };
type P2 = { x: number; y: number; depth: number };
const NEAR = 0.6;

function projector(cam: Cam, W: number, H: number) {
  const f = Math.min(W, H) * 1.6;
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const cx0 = W / 2, cy0 = H * 0.55;
  const toCam = (x: number, y: number, z: number) => {
    const dx = x - cam.tx, dz = z - cam.tz;
    const rx = dx * cy - dz * sy;
    const rz = dx * sy + dz * cy;
    return { rx, up: y * cp + rz * sp, depth: cam.d + rz * cp - y * sp };
  };
  const project = (x: number, y: number, z: number): P2 => {
    const c = toCam(x, y, z);
    const depth = Math.max(c.depth, 0.001);
    return { x: cx0 + (f * c.rx) / depth, y: cy0 - (f * c.up) / depth, depth: c.depth };
  };
  /** Screen point → ground (y = 0). */
  const unproject = (sx: number, sy2: number) => {
    const u = (sx - cx0) / f;
    const v = (cy0 - sy2) / f;
    const denom = sp - v * cp;
    if (denom <= 0.0001) return null; // above the horizon
    const rz = (v * cam.d) / denom;
    const rx = u * (cam.d + rz * cp);
    return { x: cam.tx + rx * cy + rz * sy, z: cam.tz - rx * sy + rz * cy };
  };
  return { f, project, unproject, toCam };
}

// ============================================================================
// Colors
// ============================================================================

const colorCache = new Map<string, [number, number, number]>();
function rgb(c: string): [number, number, number] {
  let v = colorCache.get(c);
  if (!v) {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.fillStyle = c;
    const hex = ctx.fillStyle as string; // normalized "#rrggbb"
    v = hex.startsWith('#') ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number] : [63, 155, 90];
    colorCache.set(c, v);
  }
  return v;
}
function shade(c: string, k: number, alpha = 1): string {
  const [r, g, b] = rgb(c);
  const t = k >= 0 ? [255, 255, 255] : [8, 14, 10];
  const a = Math.abs(k);
  return `rgba(${Math.round(r + (t[0] - r) * a)},${Math.round(g + (t[1] - g) * a)},${Math.round(b + (t[2] - b) * a)},${alpha})`;
}

/** Objects stand upright on screen (2.5D), whatever the tilt: height in px per world unit at a given ground scale. */
const upright = (pitch: number) => 0.25 + 0.8 * Math.cos(pitch);
const lift = (p: P2, h: number, pxPerUnit: number, pitch: number): P2 => ({ x: p.x, y: p.y - h * pxPerUnit * upright(pitch), depth: p.depth });

const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${m}min`);
const shortDate = (d: string) => `${+d.slice(8, 10)}/${d.slice(5, 7)}`;

// ============================================================================

type Spark = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number };
const SEEN_BURN = 'cerebro.floresta.queimada';
const SOUND_KEY = 'cerebro.floresta.som';

export function ForestWorld({ state }: { state: VaultState }) {
  const world = useMemo(() => buildWorld(state), [state]);
  const { focus } = state;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const cam = useRef<Cam | null>(null);
  const goal = useRef<Cam | null>(null);
  const hoverRef = useRef<Plot | null>(null);
  const [hover, setHover] = useState<{ plot: Plot; x: number; y: number } | null>(null);
  const [story, setStory] = useState(() => localStorage.getItem('cerebro.floresta.historia') !== 'fechada');
  const [sound, setSound] = useState(() => localStorage.getItem(SOUND_KEY) === '1');
  const [burnMsg, setBurnMsg] = useState<{ date: string; count: number } | null>(null);
  const burnAnim = useRef<{ start: number; delay: Map<Tree3, number>; until: number } | null>(null);
  const sparks = useRef<Spark[]>([]);
  const notes = useRef<{ i: number; born: number; glyph: string; drift: number }[]>([]);
  const lastChirp = useRef<number[]>([-1e9, -1e9, -1e9]);
  const song = false; // cricket band (cricketSong) is ready for a future streak reward
  const bugs = useRef<Bug[]>([]);
  useEffect(() => {
    const now = performance.now();
    bugs.current = world.crickets.map((c, i) => ({ ...c, home: { x: c.x, z: c.z }, h: 0, hop: null, next: now + 3000 + i * 2500 + Math.random() * 4000 }));
  }, [world]);
  const songRef = useRef(song);
  songRef.current = song;

  const lastBurn = focus.burns[focus.burns.length - 1];
  const alive = world.trees.filter((t) => t.kind === 'arvore' && !t.burned).length;
  const charred = world.trees.filter((t) => t.burned).length;
  // "?demo" in the URL shows a showcase button that burns the forest on screen only (no file changes).
  const demo = useMemo(() => new URLSearchParams(location.search).has('demo'), []);
  const [demoOut, setDemoOut] = useState(false);
  const fireSize = !demoOut && focus.streak > 0 ? Math.min(0.75 + focus.streak * 0.14, 4) : 0;

  // ---- camera presets ----
  // Home angle (framed by hand by the user): low, cinematic tilt, month turned ~42°.
  const YAW = 0.73;
  const PITCH = 0.449;
  const fitAll = (): Cam => {
    const b = world.bounds;
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    return { tx: (b.x0 + b.x1) / 2, tz: (b.z0 + b.z1) / 2 - d * 0.05, d: Math.max(w * 1.05, d * 1.6, 30), yaw: YAW, pitch: PITCH };
  };
  /** Current month centered, with the campfire in the lower right. */
  const focusToday = (): Cam => {
    const bl = world.blocks.find((x) => x.key === state.today.slice(0, 7));
    if (!bl) return fitAll();
    return { tx: bl.x + bl.w * (0.5 - 0.08), tz: bl.z + bl.d * (0.5 - 0.347), d: Math.max(bl.w, bl.d) * 1.369, yaw: YAW, pitch: PITCH };
  };
  const go = (c: Cam) => { goal.current = c; };

  useEffect(() => {
    const start = focusToday();
    cam.current ??= { ...start, d: start.d * 2.4, pitch: 1.25 }; // fly-in
    goal.current = start;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the fire escapes: play the burn once per new burn day ----
  useEffect(() => {
    if (!lastBurn) return;
    const seen = localStorage.getItem(SEEN_BURN);
    if (seen && seen >= lastBurn) return;
    startBurn(seen ?? '');
  }, [lastBurn]); // eslint-disable-line react-hooks/exhaustive-deps

  function startBurn(since: string) {
    const victims = world.trees.filter((t) => t.burned && t.date > since);
    if (!victims.length) { localStorage.setItem(SEEN_BURN, lastBurn!); return; }
    const far = Math.max(...victims.map((t) => Math.hypot(t.x - world.fire.x, t.z - world.fire.z)), 1);
    const delay = new Map(victims.map((t) => [t, (Math.hypot(t.x - world.fire.x, t.z - world.fire.z) / far) * 3600 + rand(t.seed + 9) * 400]));
    const now = performance.now() + 900;
    burnAnim.current = { start: now, delay, until: now + 4000 + 1200 };
    go(fitAll());
    setTimeout(() => { try { fireSound(5.5); } catch { /* no audio */ } }, 700);
    setTimeout(() => {
      setBurnMsg({ date: lastBurn!, count: victims.length });
      localStorage.setItem(SEEN_BURN, lastBurn!);
    }, 5600);
  }

  /** Showcase: the fire escapes right now. Visual only, a reload brings the forest back. */
  function demoBurn() {
    audio();
    const victims = world.trees.filter((t) => !t.burned);
    if (!victims.length) return;
    victims.forEach((t) => { t.burned = true; });
    const far = Math.max(...victims.map((t) => Math.hypot(t.x - world.fire.x, t.z - world.fire.z)), 1);
    const delay = new Map(victims.map((t) => [t, (Math.hypot(t.x - world.fire.x, t.z - world.fire.z) / far) * 3600 + rand(t.seed + 9) * 400]));
    const now = performance.now() + 900;
    burnAnim.current = { start: now, delay, until: now + 4000 + 1200 };
    go(fitAll());
    setTimeout(() => { try { fireSound(5.5); } catch { /* no audio */ } }, 700);
    setTimeout(() => setDemoOut(true), 1600); // the campfire is what escaped
    setTimeout(() => setBurnMsg({ date: state.today, count: victims.length }), 5600);
  }

  // ---- night ambience: crickets chirping, or (test) the cricket band playing a song ----
  useEffect(() => {
    const emit = (i: number, dance: boolean) => {
      const now = performance.now();
      if (dance && now - lastChirp.current[i] < 280) return; // keep the notes readable
      lastChirp.current[i] = now;
      notes.current.push({ i, born: now, glyph: Math.random() < 0.5 ? '♪' : '♫', drift: (Math.random() - 0.5) * 0.8 });
      const b = bugs.current[i];
      if (dance && b && !b.hop) b.hop = { fx: b.x, fz: b.z, tx: b.x, tz: b.z, start: now, dur: 220, height: 0.35 }; // dance in place
    };
    if (song) {
      cricketSound(false);
      cricketSong(RACING_TEST, (i) => emit(i, true));
    } else {
      cricketSong(null);
      cricketSound(sound, (i) => emit(i, false));
    }
    return () => { cricketSound(false); cricketSong(null); };
  }, [sound, song]);

  // ---- render loop ----
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    let W = 0, H = 0;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      W = r.width; H = r.height;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const c = cam.current!;
      const g = goal.current;
      if (g) {
        const k = 0.09;
        c.tx += (g.tx - c.tx) * k; c.tz += (g.tz - c.tz) * k; c.d += (g.d - c.d) * k;
        c.yaw += (g.yaw - c.yaw) * k; c.pitch += (g.pitch - c.pitch) * k;
        if (Math.abs(g.d - c.d) < 0.01 && Math.abs(g.tx - c.tx) < 0.005 && Math.abs(g.yaw - c.yaw) < 0.0005) goal.current = null;
      }
      draw(ctx, W, H, now);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [world, fireSize]); // eslint-disable-line react-hooks/exhaustive-deps

  function draw(ctx: CanvasRenderingContext2D, W: number, H: number, now: number) {
    const c = cam.current!;
    const { project, f, toCam } = projector(c, W, H);
    const t = now / 1000;

    // sky / fog
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0b0f0d');
    sky.addColorStop(1, '#141c17');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    const pxPerUnit = f / c.d;
    const b = world.bounds;
    const M = 14;
    const gx0 = Math.floor(b.x0 - M), gx1 = Math.ceil(b.x1 + M), gz0 = Math.floor(b.z0 - M), gz1 = Math.ceil(b.z1 + M);

    // A segment on the ground, clipped against the near plane.
    const groundLine = (x1: number, z1: number, x2: number, z2: number) => {
      let d1 = toCam(x1, 0, z1).depth, d2 = toCam(x2, 0, z2).depth;
      if (d1 < NEAR && d2 < NEAR) return;
      if (d1 < NEAR || d2 < NEAR) {
        const k = (NEAR - d1) / (d2 - d1);
        if (d1 < NEAR) { x1 += (x2 - x1) * k; z1 += (z2 - z1) * k; d1 = NEAR; }
        else { x2 = x1 + (x2 - x1) * k; z2 = z1 + (z2 - z1) * k; d2 = NEAR; }
      }
      const a = project(x1, 0, z1), bb = project(x2, 0, z2);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(bb.x, bb.y);
    };
    const quad = (x: number, z: number, w: number, d: number) => {
      const pts = [project(x, 0, z), project(x + w, 0, z), project(x + w, 0, z + d), project(x, 0, z + d)];
      if (pts.some((p) => p.depth < NEAR)) return false;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      return true;
    };

    // ---- ground grid: perpendicular lines, coarser when zoomed out ----
    const stride = [1, 2, 5, 10, 20].find((s) => s * pxPerUnit >= 7) ?? 40;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(190, 230, 200, 0.07)';
    ctx.beginPath();
    for (let x = Math.ceil(gx0 / stride) * stride; x <= gx1; x += stride) groundLine(x, gz0, x, gz1);
    for (let z = Math.ceil(gz0 / stride) * stride; z <= gz1; z += stride) groundLine(gx0, z, gx1, z);
    ctx.stroke();

    // ---- month districts ----
    for (const bl of world.blocks) {
      if (quad(bl.x, bl.z, bl.w, bl.d)) {
        ctx.fillStyle = 'rgba(160, 210, 170, 0.035)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(190, 230, 200, 0.18)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      const lp = project(bl.x + 0.3, 0, bl.z - 1.1);
      if (lp.depth > NEAR) {
        const size = Math.max(10, Math.min(30, (f / lp.depth) * 1.4));
        ctx.font = `600 ${size}px ui-sans-serif, -apple-system, sans-serif`;
        ctx.fillStyle = 'rgba(220, 240, 225, 0.75)';
        ctx.textAlign = 'left';
        ctx.fillText(bl.label, lp.x, lp.y);
        ctx.font = `${size * 0.6}px ui-sans-serif, -apple-system, sans-serif`;
        ctx.fillStyle = 'rgba(220, 240, 225, 0.45)';
        ctx.fillText(`${bl.trees} ${bl.trees === 1 ? 'árvore' : 'árvores'}`, lp.x, lp.y + size * 0.85);
      }
    }

    // ---- day plots ----
    for (const p of world.plots) {
      if (!quad(p.x, p.z, p.size, p.size)) continue;
      ctx.fillStyle = p.burned ? 'rgba(90, 30, 20, 0.35)'
        : p.trees && world.trees.some((tr) => tr.date === p.date && tr.burned) ? 'rgba(150, 140, 130, 0.16)'
        : p.complete ? 'rgba(251, 146, 60, 0.13)'
        : p.trees ? 'rgba(130, 190, 140, 0.10)' : 'rgba(130, 190, 140, 0.04)';
      ctx.fill();
      if (p.isToday || p.complete || p === hoverRef.current) {
        ctx.lineWidth = p === hoverRef.current ? 2 : 1.4;
        ctx.strokeStyle = p === hoverRef.current ? 'rgba(255,255,255,.8)' : p.isToday ? 'rgba(255,255,255,.55)' : 'rgba(251, 146, 60, .28)';
        ctx.setLineDash(p.isToday && p !== hoverRef.current ? [4, 4] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const np = project(p.x + 0.15, 0, p.z + 0.2);
      const s = f / np.depth;
      if (s > 12) {
        ctx.font = `${Math.min(s * 0.42, 15)}px ui-sans-serif, -apple-system, sans-serif`;
        ctx.fillStyle = p.burned ? 'rgba(248, 113, 113, .55)' : 'rgba(220, 240, 225, .35)';
        ctx.textAlign = 'left';
        ctx.fillText(p.burned ? `${p.dayNum} ✕` : String(p.dayNum), np.x, np.y);
      }
    }

    // ---- warm light pool around the campfire ----
    const fp = project(world.fire.x, 0, world.fire.z);
    if (fp.depth > NEAR && fireSize > 0) {
      const flick = 1 + Math.sin(t * 7) * 0.04 + Math.sin(t * 13.3) * 0.03;
      const r = (f / fp.depth) * (2.5 + fireSize * 2.6) * flick;
      const glow = ctx.createRadialGradient(fp.x, fp.y, 0, fp.x, fp.y, r);
      glow.addColorStop(0, `rgba(251, 146, 60, ${0.22 + fireSize * 0.04})`);
      glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(fp.x, fp.y, r, r * Math.sin(c.pitch), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ---- objects, far to near ----
    type Obj = { depth: number; draw: () => void };
    const objs: Obj[] = [];
    const anim = burnAnim.current;
    if (anim && now > anim.until) burnAnim.current = null;
    for (const tr of world.trees) {
      const base = project(tr.x, 0, tr.z);
      if (base.depth < NEAR) continue;
      if (base.x < -60 || base.x > W + 60 || base.y < -80 || base.y > H + 60) continue;
      objs.push({ depth: base.depth, draw: () => drawTree(ctx, tr, base, f, project, c, now, anim) });
    }
    if (fp.depth > NEAR) objs.push({ depth: fp.depth, draw: () => drawFire(ctx, fp, f, project, t) });
    bugs.current.forEach((b, i) => {
      // Hop now and then: a short arc to a nearby spot, never straying far from home.
      if (b.hop && now >= b.hop.start + b.hop.dur) {
        b.x = b.hop.tx; b.z = b.hop.tz; b.h = 0; b.hop = null;
        if (!songRef.current) b.next = now + 6000 + Math.random() * 9000;
      }
      if (!b.hop && !songRef.current && now >= b.next) {
        const away = Math.hypot(b.x - b.home.x, b.z - b.home.z);
        const ang = away > 2.5 ? Math.atan2(b.home.z - b.z, b.home.x - b.x) + (Math.random() - 0.5) : Math.random() * Math.PI * 2;
        const dist = 1.2 + Math.random() * 1.2;
        const tx = b.x + Math.cos(ang) * dist, tz = b.z + Math.sin(ang) * dist;
        b.facing = project(tx, 0, tz).x >= project(b.x, 0, b.z).x ? 1 : -1;
        b.hop = { fx: b.x, fz: b.z, tx, tz, start: now, dur: 650, height: 1.3 };
      }
      let x = b.x, z = b.z;
      if (b.hop) {
        const k = Math.min((now - b.hop.start) / b.hop.dur, 1);
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        x = b.hop.fx + (b.hop.tx - b.hop.fx) * e;
        z = b.hop.fz + (b.hop.tz - b.hop.fz) * e;
        b.h = Math.sin(Math.PI * k) * b.hop.height;
      }
      const p = project(x, 0, z);
      if (p.depth < NEAR) return;
      const hopping = !!b.hop && b.hop.height > 1;
      objs.push({ depth: p.depth, draw: () => drawCricket(ctx, b, p, f / p.depth, c.pitch, now, now - lastChirp.current[i], b.h, hopping) });
    });
    objs.sort((a, z) => z.depth - a.depth);
    for (const o of objs) o.draw();

    // ---- sparks from the campfire ----
    if (fireSize > 0) {
      if (Math.random() < 0.15 + fireSize * 0.12) {
        sparks.current.push({
          x: world.fire.x + (Math.random() - 0.5) * 0.4 * fireSize, y: fireSize * 0.8, z: world.fire.z + (Math.random() - 0.5) * 0.4,
          vx: (Math.random() - 0.5) * 0.02, vy: 0.03 + Math.random() * 0.04 * fireSize, vz: (Math.random() - 0.5) * 0.02, life: 1,
        });
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const sp of sparks.current) {
        sp.x += sp.vx + Math.sin(t * 3 + sp.y) * 0.004; sp.y += sp.vy; sp.z += sp.vz; sp.life -= 0.012;
        const g0 = project(sp.x, 0, sp.z);
        if (g0.depth < NEAR) continue;
        const p = lift(g0, sp.y, f / g0.depth, c.pitch);
        ctx.fillStyle = `rgba(253, 186, 116, ${Math.max(sp.life, 0)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max((f / p.depth) * 0.05, 0.8), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      sparks.current = sparks.current.filter((s) => s.life > 0);
    }

    // ---- music notes rising from chirping crickets ----
    const NOTE_MS = 2600;
    notes.current = notes.current.filter((n) => now - n.born < NOTE_MS);
    for (const n of notes.current) {
      const cr = bugs.current[n.i] ?? world.crickets[n.i];
      const g0 = project(cr.x, 0, cr.z);
      if (g0.depth < NEAR) continue;
      const k = (now - n.born) / NOTE_MS;
      const s0 = f / g0.depth;
      const p = lift(g0, 0.7 + k * 2.6, s0, c.pitch);
      const x = p.x + (Math.sin(k * Math.PI * 3) * 0.25 + n.drift * k) * s0;
      const size = Math.max(12, Math.min(s0 * 0.75, 34)) * (0.7 + Math.min(k * 4, 1) * 0.3);
      ctx.save();
      ctx.globalAlpha = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      ctx.font = `700 ${size}px ui-sans-serif, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = cr.color;
      ctx.translate(x, p.y);
      ctx.rotate(Math.sin(k * Math.PI * 2) * 0.25);
      ctx.fillText(n.glyph, 0, 0);
      ctx.restore();
    }

    // ---- wildfire tint while the forest burns ----
    if (anim && now > anim.start) {
      const k = Math.min((now - anim.start) / 1500, 1) * Math.min((anim.until - now) / 1500, 1);
      ctx.fillStyle = `rgba(255, 80, 20, ${0.16 * k})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawFire(ctx: CanvasRenderingContext2D, fp: P2, f: number, project: (x: number, y: number, z: number) => P2, t: number) {
    const s = f / fp.depth;
    const { x: fx, z: fz } = world.fire;
    // stone ring + logs
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const p = project(fx + Math.cos(a) * 0.9, 0, fz + Math.sin(a) * 0.9);
      ctx.fillStyle = '#3f3f46';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, s * 0.16, s * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#3b2a1e';
    ctx.lineWidth = Math.max(s * 0.14, 1.5);
    ctx.lineCap = 'round';
    for (const [a, b2] of [[[-0.6, -0.3], [0.6, 0.3]], [[-0.6, 0.3], [0.6, -0.3]]]) {
      const p1 = project(fx + a[0], 0.08, fz + a[1]), p2 = project(fx + b2[0], 0.08, fz + b2[1]);
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    }
    const pitch = cam.current!.pitch;
    const label = lift(fp, Math.max(fireSize * 1.9, 0.6) + 0.6, s, pitch);
    if (fireSize <= 0) {
      // embers and a thin smoke thread
      ctx.fillStyle = `rgba(249, 115, 22, ${0.35 + Math.sin(t * 2) * 0.15})`;
      ctx.beginPath(); ctx.arc(fp.x, fp.y - s * 0.08, s * 0.12, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(200,200,200,.18)';
      ctx.lineWidth = Math.max(s * 0.05, 1);
      ctx.beginPath();
      for (let i = 0; i <= 20; i++) {
        const p = lift(project(fx + Math.sin(t + i * 0.4) * 0.15 * (i / 20), 0, fz), i * 0.12, s, pitch);
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
      }
      ctx.stroke();
    } else {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const layers: [string, number, number][] = [['rgba(234, 88, 12, .85)', 1, 1], ['rgba(251, 191, 36, .8)', 0.7, 0.72], ['rgba(255, 247, 237, .85)', 0.38, 0.45]];
      for (let n = 0; n < 3; n++) {
        const off = (n - 1) * 0.28 * fireSize;
        for (const [col, wk, hk] of layers) {
          const h = fireSize * 1.7 * hk * (n === 1 ? 1 : 0.7) * (1 + Math.sin(t * 9 + n * 2.1) * 0.1 + Math.sin(t * 15.7 + n) * 0.06);
          const w = fireSize * 0.34 * wk;
          const base = project(fx + off, 0.05, fz);
          const top = lift(project(fx + off + Math.sin(t * 5 + n) * 0.12 * fireSize, 0.05, fz), h, f / base.depth, pitch);
          const ww = (f / base.depth) * w;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.moveTo(base.x - ww, base.y);
          ctx.bezierCurveTo(base.x - ww * 1.1, base.y - (base.y - top.y) * 0.5, top.x - ww * 0.2, top.y + (base.y - top.y) * 0.25, top.x, top.y);
          ctx.bezierCurveTo(top.x + ww * 0.2, top.y + (base.y - top.y) * 0.25, base.x + ww * 1.1, base.y - (base.y - top.y) * 0.5, base.x + ww, base.y);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    }
    if (label.depth > NEAR) {
      ctx.font = `700 ${Math.max(11, Math.min(s * 0.55, 22))}px ui-sans-serif, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = fireSize > 0 ? 'rgba(253, 186, 116, .95)' : 'rgba(200,200,200,.5)';
      ctx.fillText(fireSize > 0 ? `🔥 ${focus.streak} ${focus.streak === 1 ? 'dia' : 'dias'}` : 'fogueira apagada', label.x, label.y);
    }
  }

  return (
    <div className="forest-world" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="fw-canvas"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (sound) audio(); // browsers keep audio paused until a click: wake the crickets
          const canvas = canvasRef.current!;
          canvas.setPointerCapture(e.pointerId);
          const rotate = e.button === 2 || e.shiftKey;
          const r = canvas.getBoundingClientRect();
          let last = { x: e.clientX, y: e.clientY };
          goal.current = null;
          const move = (ev: PointerEvent) => {
            const c = cam.current!;
            if (rotate) {
              c.yaw += (ev.clientX - last.x) * 0.006;
              c.pitch = Math.min(Math.max(c.pitch + (ev.clientY - last.y) * 0.004, 0.42), 1.5);
            } else {
              const { unproject } = projector(c, r.width, r.height);
              const a = unproject(last.x - r.left, last.y - r.top), b = unproject(ev.clientX - r.left, ev.clientY - r.top);
              if (a && b) { c.tx -= b.x - a.x; c.tz -= b.z - a.z; }
            }
            last = { x: ev.clientX, y: ev.clientY };
          };
          const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); };
          canvas.addEventListener('pointermove', move);
          canvas.addEventListener('pointerup', up);
        }}
        onWheel={(e) => {
          const canvas = canvasRef.current!;
          const r = canvas.getBoundingClientRect();
          const c = cam.current!;
          goal.current = null;
          const sx = e.clientX - r.left, sy = e.clientY - r.top;
          const before = projector(c, r.width, r.height).unproject(sx, sy);
          const b = world.bounds;
          const maxD = Math.max(b.x1 - b.x0, (b.z1 - b.z0) * 1.6, 30) * 2.2;
          c.d = Math.min(Math.max(c.d * Math.exp(e.deltaY * 0.0009), 3.5), maxD);
          const after = projector(c, r.width, r.height).unproject(sx, sy);
          if (before && after) { c.tx += before.x - after.x; c.tz += before.z - after.z; } // zoom toward the cursor
        }}
        onPointerMove={(e) => {
          if (e.buttons) return;
          const r = canvasRef.current!.getBoundingClientRect();
          const g = projector(cam.current!, r.width, r.height).unproject(e.clientX - r.left, e.clientY - r.top);
          const p = g ? world.plots.find((pl) => g.x >= pl.x && g.x <= pl.x + pl.size && g.z >= pl.z && g.z <= pl.z + pl.size) ?? null : null;
          hoverRef.current = p;
          setHover(p ? { plot: p, x: e.clientX - r.left, y: e.clientY - r.top } : null);
        }}
        onPointerLeave={() => { hoverRef.current = null; setHover(null); }}
      />

      {story ? (
        <aside className="fw-story">
          <button className="fw-close" onClick={() => { setStory(false); localStorage.setItem('cerebro.floresta.historia', 'fechada'); }} title="Recolher">×</button>
          <h2>A floresta e o fogo</h2>
          <p>Cada pomodoro concluído planta uma árvore <b>da cor da meta</b>. Os dias se agrupam em canteiros e os canteiros em meses: de longe, você vê o tamanho do esforço.</p>
          <p>Cada dia com <b>tudo feito</b> alimenta a fogueira. Ela cresce, aquece e protege a floresta.</p>
          <p className="fw-warn">Mas fogo só obedece a quem cuida dele. No primeiro dia em que sobrar tarefa, ele escapa e <b>queima tudo o que estiver de pé</b>. Só restam troncos carbonizados.</p>
          <div className="fw-stats">
            <span>🌳 {alive} {alive === 1 ? 'viva' : 'vivas'}</span>
            {charred > 0 && <span>🪵 {charred} {charred === 1 ? 'queimada' : 'queimadas'}</span>}
            <span>🔥 {focus.streak} · recorde {focus.best}</span>
          </div>
          {lastBurn && <button className="link-btn fw-replay" onClick={() => startBurn('')}>rever o incêndio de {shortDate(lastBurn)}</button>}
        </aside>
      ) : (
        <button className="fw-story-btn" onClick={() => { setStory(true); localStorage.removeItem('cerebro.floresta.historia'); }}>📖 a história</button>
      )}

      <div className="fw-controls">
        {demo && <button className="fw-wide fw-demo" onClick={demoBurn} title="Showcase: só na tela, recarregue para voltar">🔥 queimar tudo</button>}
        <button onClick={() => { const c = { ...(goal.current ?? cam.current!) }; go({ ...c, d: Math.max(c.d / 1.5, 3.5) }); }} title="Aproximar">＋</button>
        <button onClick={() => { const c = { ...(goal.current ?? cam.current!) }; go({ ...c, d: c.d * 1.5 }); }} title="Afastar">－</button>
        <button onClick={() => { const c = { ...(goal.current ?? cam.current!) }; go({ ...c, yaw: c.yaw - Math.PI / 4 }); }} title="Girar">⟲</button>
        <button onClick={() => { const c = { ...(goal.current ?? cam.current!) }; go({ ...c, yaw: c.yaw + Math.PI / 4 }); }} title="Girar">⟳</button>
        <button className="fw-wide" onClick={() => go(focusToday())}>hoje</button>
        <button className="fw-wide" onClick={() => go(fitAll())}>tudo</button>
        <button className="fw-wide" title={sound ? 'Desligar os grilos' : 'Ligar o som ambiente (grilos à noite)'} onClick={() => { audio(); const on = !sound; setSound(on); localStorage.setItem(SOUND_KEY, on ? '1' : '0'); }}>{sound ? '🔊' : '🔈'}</button>
      </div>
      <p className="fw-hint">arraste para mover · role para zoom · shift + arraste (ou botão direito) para girar e inclinar</p>

      {hover && (
        <div className="fw-tip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <b>{shortDate(hover.plot.date)}</b>
          {hover.plot.complete && <span className="fw-tag is-fire">🔥 tudo feito</span>}
          {hover.plot.burned && <span className="fw-tag is-burn">o fogo escapou</span>}
          <div className="muted">
            {hover.plot.trees ? `${hover.plot.trees} ${hover.plot.trees === 1 ? 'árvore' : 'árvores'}` : 'nenhuma árvore'}
            {hover.plot.withered > 0 && ` · ${hover.plot.withered} 🥀`}
            {hover.plot.minutes > 0 && ` · ${fmtMin(hover.plot.minutes)} de foco`}
          </div>
          {[...hover.plot.goals].filter(([, n]) => n).map(([g, n]) => (
            <div key={g} className="fw-tip-goal"><span className="dot" style={{ background: state.goals.find((x) => x.name === g)?.color }} />{g} × {n}</div>
          ))}
        </div>
      )}

      {burnMsg && (
        <div className="fw-burn" onClick={() => setBurnMsg(null)}>
          <div className="fw-burn-card">
            <p className="fw-burn-kicker">{shortDate(burnMsg.date)}</p>
            <h2>O fogo escapou.</h2>
            <p>Nesse dia sobrou tarefa e ninguém cuidou da fogueira. Ela se espalhou e queimou <b>{burnMsg.count} {burnMsg.count === 1 ? 'árvore' : 'árvores'}</b>: cada uma era um bloco de foco seu.</p>
            <p className="muted">Os troncos ficam aí, para lembrar. A próxima árvore nasce no próximo pomodoro, e a fogueira volta a crescer com o próximo dia completo.</p>
            <button className="fx-btn is-primary" onClick={() => setBurnMsg(null)}>Recomeçar</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Tree drawing (screen space, sized by perspective)
// ============================================================================

function drawTree(
  ctx: CanvasRenderingContext2D, tr: Tree3, base: P2, f: number,
  project: (x: number, y: number, z: number) => P2, cam: Cam, now: number,
  anim: { start: number; delay: Map<Tree3, number>; until: number } | null,
) {
  const s = (f / base.depth) * tr.scale;
  // Burn animation state: alive → burning → charred
  let phase: 'alive' | 'burning' | 'charred' = tr.burned ? 'charred' : 'alive';
  let burnK = 0;
  if (tr.burned && anim?.delay.has(tr)) {
    const at = anim.start + anim.delay.get(tr)!;
    if (now < at) phase = 'alive';
    else if (now < at + 1100) { phase = 'burning'; burnK = (now - at) / 1100; }
  }

  if (s < 2.2) { // far away: a dot is enough
    ctx.fillStyle = phase === 'charred' ? '#6b625b' : tr.kind === 'murcha' ? '#8a7a5c' : tr.color;
    ctx.fillRect(base.x - 1, base.y - 2, 2, 2);
    return;
  }

  // shadow
  ctx.fillStyle = phase === 'charred' ? 'rgba(0,0,0,.45)' : 'rgba(0,0,0,.3)';
  ctx.beginPath();
  ctx.ellipse(base.x + s * 0.12, base.y + s * 0.03, s * 0.42, s * 0.42 * Math.sin(cam.pitch) * 0.7, 0, 0, Math.PI * 2);
  ctx.fill();

  const at = (y: number) => lift(base, y * tr.scale, f / base.depth, cam.pitch);

  if (phase === 'charred') {
    const top = at(1.15);
    const b1 = at(0.7), b2 = at(0.88);
    ctx.lineCap = 'round';
    const skeleton = (w: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(s * 0.11 + w, 1 + w);
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      ctx.lineWidth = Math.max(s * 0.06 + w, 0.8 + w);
      ctx.beginPath();
      ctx.moveTo(b1.x, b1.y); ctx.lineTo(b1.x - s * 0.25, b1.y - s * 0.28);
      ctx.moveTo(b2.x, b2.y); ctx.lineTo(b2.x + s * 0.22, b2.y - s * 0.24);
      ctx.stroke();
    };
    skeleton(Math.max(s * 0.05, 1.2), 'rgba(160, 150, 140, .35)'); // ash rim
    skeleton(0, '#14110f');
    if (s > 14 && Math.sin(now / 700 + tr.seed) > 0.85) { // a stubborn ember
      ctx.fillStyle = 'rgba(249, 115, 22, .8)';
      ctx.beginPath(); ctx.arc(b1.x, b1.y, s * 0.03, 0, Math.PI * 2); ctx.fill();
    }
    return;
  }

  const trunkTop = at(0.5);
  ctx.strokeStyle = tr.kind === 'murcha' ? '#5e5240' : '#6b4f35';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(s * 0.1, 1);
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(trunkTop.x, trunkTop.y); ctx.stroke();

  let color = tr.kind === 'murcha' ? '#8a7a5c' : tr.color;
  const crownScale = phase === 'burning' ? 1 - burnK * 0.85 : 1;
  if (phase === 'burning') color = burnK < 0.5 ? '#ea580c' : '#3b2a1e';

  if (tr.kind === 'murcha') {
    const c1 = at(0.62);
    ctx.fillStyle = shade(color, -0.1);
    ctx.beginPath(); ctx.ellipse(c1.x + s * 0.1, c1.y + s * 0.05, s * 0.26, s * 0.18, 0.5, 0, Math.PI * 2); ctx.fill();
  } else if (tr.pine) {
    const apex = at(0.45 + 1.3 * crownScale), left = at(0.45), w = s * 0.42 * crownScale;
    ctx.fillStyle = shade(color, 0.18);
    ctx.beginPath(); ctx.moveTo(apex.x, apex.y); ctx.lineTo(left.x - w, left.y); ctx.lineTo(left.x, left.y + s * 0.06); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(color, -0.28);
    ctx.beginPath(); ctx.moveTo(apex.x, apex.y); ctx.lineTo(left.x, left.y + s * 0.06); ctx.lineTo(left.x + w, left.y); ctx.closePath(); ctx.fill();
  } else {
    const cc = at(1.0);
    const r = s * 0.44 * crownScale;
    ctx.fillStyle = shade(color, -0.28);
    ctx.beginPath(); ctx.arc(cc.x, cc.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(cc.x - r * 0.12, cc.y - r * 0.1, r * 0.86, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(color, 0.3, 0.8);
    ctx.beginPath(); ctx.arc(cc.x - r * 0.38, cc.y - r * 0.38, r * 0.3, 0, Math.PI * 2); ctx.fill();
  }

  if (phase === 'burning') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const k = Math.sin(burnK * Math.PI);
    for (let i = 0; i < 3; i++) {
      const b0 = at(0.3 + i * 0.15);
      const h = s * (0.9 + i * 0.25) * k * (1 + Math.sin(now / 60 + i * 2 + tr.seed) * 0.15);
      const w = s * 0.22;
      ctx.fillStyle = ['rgba(234,88,12,.9)', 'rgba(251,191,36,.85)', 'rgba(255,247,237,.7)'][i];
      ctx.beginPath();
      ctx.moveTo(b0.x - w, b0.y);
      ctx.quadraticCurveTo(b0.x - w * 0.6, b0.y - h * 0.7, b0.x, b0.y - h);
      ctx.quadraticCurveTo(b0.x + w * 0.6, b0.y - h * 0.7, b0.x + w, b0.y);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ============================================================================
// Cricket (screen space, upright): body, big hind leg, long antennae; wings buzz when it chirps.
// ============================================================================

function drawCricket(ctx: CanvasRenderingContext2D, cr: Cricket, base: P2, s: number, pitch: number, now: number, sinceChirp: number, height = 0, hopping = false) {
  const L = Math.max(s * 1.05, 16); // body length in px (a little oversized so it reads from afar)
  const up = upright(pitch);
  const chirping = sinceChirp < 450;
  const bob = Math.sin(now / 900 + cr.x) * L * 0.02;
  const dir = cr.facing;
  const cx = base.x;
  const cy = base.y - L * 0.22 * up - bob - height * s * up;

  ctx.save();
  // shadow stays on the ground and shrinks while it's in the air
  const shrink = 1 / (1 + height * 0.8);
  ctx.fillStyle = `rgba(0,0,0,${0.35 * shrink})`;
  ctx.beginPath(); ctx.ellipse(base.x, base.y, L * 0.55 * shrink, L * 0.55 * Math.sin(pitch) * 0.45 * shrink, 0, 0, Math.PI * 2); ctx.fill();
  if (hopping) { // mid-jump: body tilts up, hind leg kicked straight back
    ctx.translate(cx, cy);
    ctx.rotate(-dir * 0.35);
    ctx.translate(-cx, -cy);
  }

  ctx.lineCap = 'round';
  ctx.strokeStyle = shade(cr.color, -0.55);
  // legs: big folded hind leg + two small ones
  ctx.lineWidth = Math.max(L * 0.07, 1);
  ctx.beginPath();
  ctx.moveTo(cx - dir * L * 0.15, cy + L * 0.05);
  if (hopping) ctx.lineTo(cx - dir * L * 0.85, cy + L * 0.25);
  else { ctx.lineTo(cx - dir * L * 0.42, cy - L * 0.28); ctx.lineTo(cx - dir * L * 0.62, cy + L * 0.2); }
  ctx.moveTo(cx + dir * L * 0.12, cy + L * 0.08); ctx.lineTo(cx + dir * L * 0.2, cy + L * 0.22);
  ctx.moveTo(cx, cy + L * 0.08); ctx.lineTo(cx - dir * L * 0.05, cy + L * 0.22);
  ctx.stroke();

  // body
  ctx.fillStyle = shade(cr.color, -0.2);
  ctx.beginPath(); ctx.ellipse(cx - dir * L * 0.05, cy, L * 0.42, L * 0.15, 0, 0, Math.PI * 2); ctx.fill();
  // wings: lifted and buzzing while chirping
  const lift2 = chirping ? 0.35 + Math.sin(now / 18) * 0.15 : 0.08;
  ctx.fillStyle = chirping ? shade(cr.color, 0.15) : cr.color;
  ctx.beginPath();
  ctx.moveTo(cx + dir * L * 0.12, cy - L * 0.08);
  ctx.lineTo(cx - dir * L * 0.5, cy - L * (0.1 + lift2));
  ctx.lineTo(cx - dir * L * 0.45, cy + L * 0.02);
  ctx.closePath(); ctx.fill();
  // head
  ctx.fillStyle = shade(cr.color, -0.4);
  ctx.beginPath(); ctx.arc(cx + dir * L * 0.4, cy - L * 0.02, L * 0.13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e5e7eb';
  ctx.beginPath(); ctx.arc(cx + dir * L * 0.45, cy - L * 0.05, Math.max(L * 0.03, 0.8), 0, Math.PI * 2); ctx.fill();
  // antennae
  ctx.strokeStyle = shade(cr.color, -0.4);
  ctx.lineWidth = Math.max(L * 0.025, 0.7);
  const sway = Math.sin(now / 500 + cr.z) * L * 0.08;
  ctx.beginPath();
  ctx.moveTo(cx + dir * L * 0.48, cy - L * 0.1);
  ctx.quadraticCurveTo(cx + dir * L * 0.9, cy - L * 0.7, cx + dir * L * 1.2 + sway, cy - L * 0.45);
  ctx.moveTo(cx + dir * L * 0.45, cy - L * 0.12);
  ctx.quadraticCurveTo(cx + dir * L * 0.7, cy - L * 0.8, cx + dir * L * 1.0 - sway, cy - L * 0.75);
  ctx.stroke();
  ctx.restore();
}
