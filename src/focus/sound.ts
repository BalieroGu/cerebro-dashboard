// Every sound is synthesized with Web Audio: no files, works offline.
let ctx: AudioContext | null = null;

/** Must first run inside a click handler (browsers only allow audio after a user gesture). */
export function audio(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

type Note = { f: number; at?: number; dur?: number; type?: OscillatorType; gain?: number; glideTo?: number };

function play(notes: Note[]): void {
  const a = audio();
  const t0 = a.currentTime + 0.02;
  for (const n of notes) {
    const osc = a.createOscillator();
    const g = a.createGain();
    const start = t0 + (n.at ?? 0);
    const dur = n.dur ?? 0.25;
    osc.type = n.type ?? 'sine';
    osc.frequency.setValueAtTime(n.f, start);
    if (n.glideTo) osc.frequency.exponentialRampToValueAtTime(n.glideTo, start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(n.gain ?? 0.18, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(a.destination);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }
}

/** Bell: fundamental + inharmonic partials with a long decay. */
function bell(f: number, at = 0, gain = 0.16): Note[] {
  return [
    { f, at, dur: 2.4, gain },
    { f: f * 2.01, at, dur: 1.6, gain: gain * 0.5 },
    { f: f * 2.76, at, dur: 1.1, gain: gain * 0.3 },
    { f: f * 5.4, at, dur: 0.5, gain: gain * 0.12 },
  ];
}

export const sfx = {
  /** 3 · 2 · 1: rising wood-block ticks. */
  tick: (step: number) => play([{ f: 520 + step * 140, dur: 0.16, type: 'triangle', gain: 0.22 }, { f: 1040 + step * 280, dur: 0.05, gain: 0.05 }]),
  /** "Foco." — a warm major chord that swells. */
  go: () => play([
    { f: 261.6, dur: 1.4, type: 'triangle', gain: 0.12 },
    { f: 329.6, at: 0.06, dur: 1.4, type: 'triangle', gain: 0.1 },
    { f: 392.0, at: 0.12, dur: 1.4, type: 'triangle', gain: 0.1 },
    { f: 523.3, at: 0.18, dur: 1.6, gain: 0.08 },
    ...bell(1046.5, 0.18, 0.05),
  ]),
  /** End of a focus block. */
  bell: () => play([...bell(659.3), ...bell(987.8, 0.35, 0.12)]),
  /** Soft chime: break is over / estimate reached. */
  chime: () => play([...bell(880, 0, 0.1), ...bell(1318.5, 0.18, 0.07)]),
  /** A tree pops out of the ground. */
  plant: () => play([
    { f: 180, dur: 0.18, glideTo: 420, type: 'sine', gain: 0.25 },
    { f: 784, at: 0.16, dur: 0.12, gain: 0.08 },
    { f: 1175, at: 0.24, dur: 0.16, gain: 0.07 },
    { f: 1568, at: 0.32, dur: 0.3, gain: 0.06 },
  ]),
  /** Giving up a pomodoro: the tree withers. */
  wither: () => play([{ f: 392, dur: 0.9, glideTo: 98, type: 'sawtooth', gain: 0.05 }, { f: 196, at: 0.1, dur: 1, glideTo: 65, gain: 0.08 }]),
  /** Day complete: a little fanfare. */
  fanfare: () => play([
    ...[523.3, 659.3, 784, 1046.5].map((f, i) => ({ f, at: i * 0.11, dur: 0.22, type: 'square' as OscillatorType, gain: 0.05 })),
    ...[523.3, 659.3, 784].map((f) => ({ f, at: 0.5, dur: 1.6, type: 'triangle' as OscillatorType, gain: 0.09 })),
    ...bell(1568, 0.5, 0.06),
    ...[1318.5, 1568, 2093].map((f, i) => ({ f, at: 0.9 + i * 0.09, dur: 0.5, gain: 0.04 })),
  ]),
  click: () => play([{ f: 1200, dur: 0.04, type: 'triangle', gain: 0.06 }]),
};

// Brown noise for deep focus (looping 4s buffer, low-passed random walk).
let noise: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
let noiseLevel = 0.5; // 0..1, user-facing volume

/** Perceptual curve: the slider feels even, and 0.5 keeps the old default loudness. */
const noiseGain = (level: number) => 0.9 * Math.pow(level, 1.5);

export function setNoiseVolume(level: number): void {
  noiseLevel = Math.min(1, Math.max(0, level));
  if (noise) noise.gain.gain.setTargetAtTime(noiseGain(noiseLevel), audio().currentTime, 0.08);
}

export function brownNoise(on: boolean): void {
  if (!on) {
    if (noise) {
      const { src, gain } = noise;
      const a = audio();
      gain.gain.setTargetAtTime(0, a.currentTime, 0.4);
      setTimeout(() => src.stop(), 1500);
      noise = null;
    }
    return;
  }
  if (noise) return;
  const a = audio();
  const buffer = a.createBuffer(1, a.sampleRate * 4, a.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    data[i] = last * 3.5;
  }
  const src = a.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const gain = a.createGain();
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(noiseGain(noiseLevel), a.currentTime, 1.2);
  src.connect(gain).connect(a.destination);
  src.start();
  noise = { src, gain };
}

/** Wildfire: a low roar that swells and fades, with random crackles on top. */
export function fireSound(seconds = 4.5): void {
  const a = audio();
  const t0 = a.currentTime + 0.02;
  const len = Math.floor(a.sampleRate * seconds);
  const buffer = a.createBuffer(1, len, a.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; // brown-ish rumble
    let v = last * 3;
    if (Math.random() < 0.0009) v += (Math.random() * 2 - 1) * 0.9; // crackle
    data[i] = v;
  }
  const src = a.createBufferSource();
  src.buffer = buffer;
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(400, t0);
  lp.frequency.linearRampToValueAtTime(2400, t0 + seconds * 0.45);
  lp.frequency.linearRampToValueAtTime(300, t0 + seconds);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.5, t0 + seconds * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
  src.connect(lp).connect(g).connect(a.destination);
  src.start(t0);
  // A last, sad low note once it's all ash.
  play([{ f: 110, at: seconds - 0.6, dur: 2.2, type: 'triangle', gain: 0.1, glideTo: 73 }]);
}

/**
 * Night crickets: a few insects, each with its own pitch, pan and rhythm. A chirp is
 * 3–4 short sine pulses around 4–5 kHz; chirps repeat with a little randomness.
 */
let crickets: { timer: number; out: GainNode } | null = null;

export function cricketSound(on: boolean, onChirp?: (voice: number) => void): void {
  const a = audio();
  if (!on) {
    if (crickets) {
      clearInterval(crickets.timer);
      crickets.out.gain.setTargetAtTime(0, a.currentTime, 0.3);
      const out = crickets.out;
      setTimeout(() => out.disconnect(), 1500);
      crickets = null;
    }
    return;
  }
  if (crickets) return;
  const out = a.createGain();
  out.gain.value = 0;
  out.gain.setTargetAtTime(0.9, a.currentTime, 0.8);
  out.connect(a.destination);

  // Unhurried: each cricket chirps every few seconds, never in lockstep.
  const voices = [
    { f: 4300, pan: -0.6, every: 3.2, pulses: 3, gain: 0.09 },
    { f: 4750, pan: 0.6, every: 4.4, pulses: 4, gain: 0.07 },
    { f: 3950, pan: 0.15, every: 5.6, pulses: 3, gain: 0.06 },
  ].map((v, i) => ({ ...v, i, next: a.currentTime + 0.6 + Math.random() * 2.5 }));

  const chirp = (v: (typeof voices)[number], t: number) => {
    const pan = a.createStereoPanner();
    pan.pan.value = v.pan;
    pan.connect(out);
    for (let i = 0; i < v.pulses; i++) {
      const start = t + i * 0.032;
      const osc = a.createOscillator();
      const g = a.createGain();
      osc.frequency.setValueAtTime(v.f * (1 + (Math.random() - 0.5) * 0.01), start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(v.gain, start + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.022);
      osc.connect(g).connect(pan);
      osc.start(start);
      osc.stop(start + 0.03);
    }
  };

  // Look-ahead scheduler: keeps the timing tight even if the tab is busy.
  const timer = window.setInterval(() => {
    const horizon = a.currentTime + 0.4;
    for (const v of voices) {
      while (v.next < horizon) {
        // Now and then a cricket rests for a moment, like the real ones.
        if (Math.random() > 0.12) {
          chirp(v, v.next);
          const at = v.next;
          if (onChirp) setTimeout(() => onChirp(v.i), Math.max((at - a.currentTime) * 1000, 0));
        }
        v.next += v.every * (0.75 + Math.random() * 0.5);
      }
    }
  }, 150);
  crickets = { timer, out };
}

// ============================================================================
// Cricket band: the three crickets play a song with their trill as the timbre.
// Voice 0 = melody (green), 1 = bass (yellow), 2 = beat chirps (purple).
// ============================================================================

type SongNote = { at: number; len: number; midi: number | null }; // at/len in eighth notes
export type Song = { name: string; bpm: number; eighths: number; voices: SongNote[][] };

const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midiOf = (n: string) => {
  const m = n.match(/^([A-G])(#|b)?(\d)$/);
  if (!m) return null;
  return 12 * (+m[3] + 1) + NOTE_INDEX[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
};
/** "A4:1 C5:2 -:1" → notes; ":n" is the length in eighths, "-" a rest. */
function line(text: string): SongNote[] {
  let at = 0;
  return text.trim().split(/\s+/).map((tok) => {
    const [n, l] = tok.split(':');
    const note = { at, len: Number(l ?? 1), midi: n === '-' ? null : midiOf(n) };
    at += note.len;
    return note;
  });
}

/** Original test tune: an upbeat 90s racing-game feel (not a copy of any existing song). */
export const RACING_TEST: Song = (() => {
  const melody = line(`
    A4:1 A4:1 C5:1 A4:1 E5:2 D5:1 C5:1   B4:1 B4:1 D5:1 B4:1 G5:2 E5:2
    A4:1 C5:1 E5:1 A5:1 G5:1 E5:1 D5:1 C5:1   D5:2 E5:2 C5:2 B4:2
    A4:1 A4:1 C5:1 A4:1 E5:2 D5:1 C5:1   B4:1 B4:1 D5:1 B4:1 G5:2 B5:2
    C6:1 B5:1 A5:1 G5:1 E5:1 G5:1 A5:2   A5:6 -:2`);
  const roots = ['A2', 'G2', 'F2', 'E2', 'A2', 'G2', 'F2', 'E2'];
  const bass = roots.flatMap((r, bar) => {
    const m = midiOf(r)!;
    return [m, m, m + 12, m, m, m, m + 12, m + 7].map((midi, i) => ({ at: bar * 8 + i, len: 1, midi }));
  });
  const beat = Array.from({ length: 8 }, (_, bar) => [2, 6].map((i) => ({ at: bar * 8 + i, len: 1, midi: 100 }))).flat();
  return { name: 'Corrida (teste)', bpm: 150, eighths: 64, voices: [melody, bass, beat] };
})();

let band: { timer: number; out: GainNode } | null = null;

export function cricketSong(song: Song | null, onNote?: (voice: number) => void): void {
  const a = audio();
  if (band) {
    clearInterval(band.timer);
    band.out.gain.setTargetAtTime(0, a.currentTime, 0.15);
    const out = band.out;
    setTimeout(() => out.disconnect(), 800);
    band = null;
  }
  if (!song) return;
  const out = a.createGain();
  out.gain.value = 0.8;
  out.connect(a.destination);
  const pans = [-0.5, 0.5, 0.1];
  const panners = pans.map((p) => { const n = a.createStereoPanner(); n.pan.value = p; n.connect(out); return n; });
  const eighth = 60 / song.bpm / 2;

  /** A trilled note: a sine pulsed ~40 times a second, like a cricket rubbing its wings. */
  const trill = (voice: number, freq: number, t: number, dur: number, gain: number) => {
    const osc = a.createOscillator();
    osc.type = voice === 1 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, t);
    const am = a.createGain();
    am.gain.value = 0.5;
    const lfo = a.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = voice === 1 ? 28 : 42;
    const lfoDepth = a.createGain();
    lfoDepth.gain.value = 0.5;
    lfo.connect(lfoDepth).connect(am.gain);
    const env = a.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    env.gain.setValueAtTime(gain, t + Math.max(dur - 0.04, 0.012));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(am).connect(env).connect(panners[voice]);
    osc.start(t); lfo.start(t);
    osc.stop(t + dur + 0.02); lfo.stop(t + dur + 0.02);
  };
  const chirpAt = (t: number) => {
    for (let i = 0; i < 3; i++) {
      const s = t + i * 0.03;
      const osc = a.createOscillator();
      const g = a.createGain();
      osc.frequency.setValueAtTime(4500, s);
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.06, s + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.02);
      osc.connect(g).connect(panners[2]);
      osc.start(s); osc.stop(s + 0.03);
    }
  };

  const start = a.currentTime + 0.3;
  const loopLen = song.eighths * eighth;
  let scheduledUntil = start;
  const timer = window.setInterval(() => {
    const horizon = a.currentTime + 0.5;
    while (scheduledUntil < horizon) {
      const loopStart = start + Math.floor((scheduledUntil - start) / loopLen) * loopLen;
      const from = scheduledUntil;
      const to = Math.min(horizon, loopStart + loopLen);
      song.voices.forEach((notes, v) => {
        for (const n of notes) {
          const t = loopStart + n.at * eighth;
          if (t < from || t >= to || n.midi == null) continue;
          const dur = n.len * eighth * 0.92;
          if (v === 2) chirpAt(t);
          else {
            const hz = 440 * 2 ** ((n.midi - 69) / 12);
            trill(v, v === 0 ? hz * 2 : hz * 4, t, dur, v === 0 ? 0.07 : 0.05);
          }
          if (onNote) setTimeout(() => onNote(v), Math.max((t - a.currentTime) * 1000, 0));
        }
      });
      scheduledUntil = to;
    }
  }, 120);
  band = { timer, out };
}
