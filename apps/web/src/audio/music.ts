import { hertz } from "./instruments.ts";
import type { Instruments } from "./instruments.ts";

/** Dónde y cuándo está el jugador: decide qué pieza suena. */
export interface Scene { readonly place: "valley" | "city" | "sierra"; readonly hour: number; readonly rain: number }
export type SongId = "dawn" | "day" | "dusk" | "night" | "rain" | "town" | "sierra";

interface Song {
  readonly bpm: number;
  /** Octavos por compás. */
  readonly steps: 6 | 8;
  readonly root: number;
  readonly scale: readonly number[];
  /** Grados de los acordes, uno por compás: la estrofa y el puente. */
  readonly verse: readonly number[];
  readonly bridge: readonly number[];
  /** Qué nota del acorde toca la guitarra en cada octavo; -1 es silencio. */
  readonly picking: readonly number[];
  readonly bass: readonly number[];
  readonly lead: "guitar" | "flute" | "marimba";
  readonly rhythms: readonly (readonly number[])[];
  readonly shaker: readonly number[];
  readonly pad: number;
  /** Silencio entre una pieza y otra, en segundos. */
  readonly rest: readonly [number, number];
}
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], NONE: readonly number[] = [];
export const SONGS: Readonly<Record<SongId, Song>> = {
  dawn: { bpm: 66, steps: 8, root: 50, scale: MAJOR, verse: [0, 4, 3, 0], bridge: [5, 3, 1, 4], picking: [0, 2, 3, 2, 4, 3, 2, -1], bass: [0], lead: "flute", rhythms: [[0, 3, 4], [0, 4], [2, 4, 6]], shaker: NONE, pad: 0.02, rest: [22, 44] },
  day: { bpm: 84, steps: 8, root: 50, scale: MAJOR, verse: [0, 3, 0, 4], bridge: [5, 4, 3, 4], picking: [0, 2, 3, 4, 3, 2, 3, 2], bass: [0, 4], lead: "guitar", rhythms: [[0, 2, 3, 4], [0, 3, 4, 6], [1, 2, 4], [0, 4, 5, 6]], shaker: NONE, pad: 0, rest: [24, 50] },
  dusk: { bpm: 72, steps: 6, root: 47, scale: DORIAN, verse: [0, 3, 0, 6], bridge: [2, 6, 3, 0], picking: [0, 2, 3, 4, 3, 2], bass: [0], lead: "guitar", rhythms: [[0, 2, 3], [0, 3, 5], [0, 3]], shaker: NONE, pad: 0.016, rest: [20, 42] },
  night: { bpm: 56, steps: 8, root: 45, scale: MINOR, verse: [0, 5, 3, 4], bridge: [2, 6, 5, 4], picking: [0, -1, 3, -1, 2, -1, 4, -1], bass: [0], lead: "flute", rhythms: [[0, 4], [2, 4], [0]], shaker: NONE, pad: 0.026, rest: [30, 60] },
  rain: { bpm: 62, steps: 8, root: 48, scale: MAJOR, verse: [5, 3, 0, 4], bridge: [1, 5, 3, 4], picking: [0, 3, 2, 4, 3, 2, -1, 2], bass: [0], lead: "marimba", rhythms: [[0, 3, 6], [0, 2, 4], [3, 6]], shaker: NONE, pad: 0.02, rest: [20, 40] },
  // En San Jacinto suena a son: seis octavos que se acentúan en dos y en tres
  town: { bpm: 104, steps: 6, root: 55, scale: MAJOR, verse: [0, 3, 4, 0], bridge: [3, 0, 4, 0], picking: [0, 3, 4, 2, 3, 4], bass: [0, 4], lead: "marimba", rhythms: [[0, 1, 2, 4], [0, 2, 3, 5], [0, 3, 4, 5], [1, 2, 3]], shaker: [0, 2, 3, 5], pad: 0, rest: [16, 34] },
  sierra: { bpm: 60, steps: 6, root: 52, scale: DORIAN, verse: [0, 6, 3, 0], bridge: [2, 3, 6, 4], picking: [0, 2, 4, -1, 3, 2], bass: [0], lead: "flute", rhythms: [[0, 3], [0, 2, 3], [0, 4, 5]], shaker: NONE, pad: 0.024, rest: [26, 52] },
};

export function songFor({ place, hour, rain }: Scene): SongId {
  if (hour >= 20 || hour < 5) return "night";
  if (rain > 0.35) return "rain";
  if (place === "city") return "town";
  if (place === "sierra") return "sierra";
  return hour < 8.5 ? "dawn" : hour < 17.5 ? "day" : "dusk";
}

/** Nota de la escala; los grados siguen de una octava a otra. */
export function note(song: Pick<Song, "root" | "scale">, degree: number): number {
  const n = song.scale.length, octave = Math.floor(degree / n);
  return song.root + octave * 12 + (song.scale[degree - octave * n] ?? 0);
}

export interface Motif { readonly step: number; readonly degree: number }
/** Frase de dos compases que se repite para que la melodía se recuerde. Los tiempos fuertes caen en notas del acorde. */
export function motif(song: Song, chords: readonly number[], random: () => number): Motif[] {
  let degree = 7 + (random() < 0.5 ? 2 : 4);
  return chords.flatMap((chord, bar) => {
    const rhythm = song.rhythms[Math.floor(random() * song.rhythms.length)] ?? [0];
    return rhythm.map((at, i) => {
      if (at === 0 || i === 0) { const tones = [0, 2, 4, 7, 9, 11].map((t) => chord % 7 + t).filter((t) => t >= 5 && t <= 13); degree = tones.reduce((best, t) => (Math.abs(t - degree) < Math.abs(best - degree) ? t : best), tones[0] ?? 7); }
      else degree = Math.max(5, Math.min(13, degree + (random() < 0.5 ? -1 : 1) * (random() < 0.8 ? 1 : 2)));
      return { step: bar * song.steps + at, degree };
    });
  });
}

const BARS = 20, INTRO = 2, AHEAD = 0.4;

/** Toca una pieza a la vez, compás por compás, y deja silencio entre una y otra. Durante la pelea con un pez grande marca el pulso. */
export class Music {
  readonly #c: AudioContext;
  readonly #play: Instruments;
  readonly #fader: GainNode;
  readonly #drums: GainNode;
  readonly #random: () => number;
  #song: SongId | null = null;
  #bar = 0;
  /** Hora en que empieza el siguiente compás. */
  #next = 0;
  #verse: Motif[] = [];
  #bridge: Motif[] = [];
  #beat = 0;
  #beats = 0;

  constructor(context: AudioContext, instruments: Instruments, out: AudioNode, random: () => number = Math.random) {
    this.#c = context; this.#play = instruments; this.#random = random;
    this.#fader = context.createGain(); this.#drums = context.createGain();
    this.#fader.connect(out); this.#drums.connect(out);
    this.#next = context.currentTime + 2.5;
  }

  get song(): SongId | null { return this.#song; }

  /** `fight` es la tensión de la línea mientras se pelea con un pez, o null. */
  update(scene: Scene, fight: number | null): void {
    const now = this.#c.currentTime, wanted = songFor(scene);
    this.#fader.gain.setTargetAtTime(fight === null ? 1 : 0.25, now, 0.5);
    this.#pulse(now, fight);
    if (this.#song !== null && this.#song !== wanted && this.#bar < BARS - 1) this.#bar = BARS - 1;
    // Si la pestaña estuvo dormida, se retoma aquí en vez de tocar de golpe lo atrasado
    if (this.#next < now - 1) this.#next = now + 0.1;
    if (this.#next > now + AHEAD) return;
    if (this.#song === null) this.#begin(wanted);
    if (this.#song !== null) this.#playBar(this.#song);
  }

  #begin(id: SongId): void {
    const song = SONGS[id];
    this.#song = id; this.#bar = 0;
    this.#verse = motif(song, song.verse.slice(0, 2), this.#random);
    this.#bridge = motif(song, song.bridge.slice(0, 2), this.#random);
  }

  #playBar(id: SongId): void {
    const song = SONGS[id], play = this.#play, out = this.#fader, step = 30 / song.bpm, start = this.#next, bar = this.#bar, last = bar >= BARS - 1;
    // Estrofa, estrofa, puente, estrofa; la introducción va sin melodía y el último compás descansa en la tónica
    const body = bar - INTRO, inBridge = body >= 8 && body < 12, chords = inBridge ? song.bridge : song.verse, chord = last ? 0 : chords[Math.max(0, body) % 4] ?? 0;
    const human = (): number => (this.#random() - 0.5) * 0.018, tone = (index: number): number => chord + ([0, 2, 4, 7, 9][index] ?? 0);
    if (last) {
      [0, 2, 3, 4].forEach((i, k) => { play.pluck(hertz(note(song, tone(i))), 0.26, start + k * step * 0.7, out, -0.15); });
      play.pluck(hertz(note(song, chord) - 12), 0.34, start, out);
      this.#song = null;
      this.#next = start + song.steps * step + song.rest[0] + this.#random() * (song.rest[1] - song.rest[0]);
      return;
    }
    song.picking.forEach((index, i) => { if (index >= 0) play.pluck(hertz(note(song, tone(index))), (i === 0 ? 0.24 : 0.17) * (0.85 + this.#random() * 0.3), Math.max(this.#c.currentTime, start + i * step + human()), out, -0.18); });
    for (const at of song.bass) play.pluck(hertz(note(song, at === 0 ? chord : chord + 4) - 12), 0.32, start + at * step, out);
    for (const at of song.shaker) play.shaker(at % 3 === 0 ? 0.035 : 0.02, start + at * step + human() * 0.5 + 0.01, out);
    if (song.pad > 0) for (const i of [0, 1, 2]) play.pad(hertz(note(song, tone(i))), song.pad, start, song.steps * step, out);
    if (body >= 0) {
      const line = inBridge ? this.#bridge : this.#verse, half = body % 2, answer = body % 4 >= 2;
      const notes = line.filter((n) => Math.floor(n.step / song.steps) === half);
      notes.forEach((n, i) => {
        const at = start + (n.step - half * song.steps) * step + human(), until = (notes[i + 1]?.step ?? (half + 1) * song.steps) - n.step;
        // La respuesta termina en el acorde: así la frase cierra
        const degree = answer && half === 1 && i === notes.length - 1 ? 7 + chord % 7 - (chord % 7 > 3 ? 7 : 0) : n.degree, f = hertz(note(song, degree) + 12 * (song.lead === "flute" || (song.lead === "marimba" && song.root < 52) ? 1 : 0)), when = Math.max(this.#c.currentTime, at);
        if (song.lead === "flute") play.flute(f, 0.045, when, until * step * 0.92, out, 0.2); else if (song.lead === "marimba") play.marimba(f, 0.11, when, out, 0.22); else play.pluck(f, 0.27, when, out, 0.2);
      });
    }
    this.#bar++;
    this.#next = start + song.steps * step;
  }

  #pulse(now: number, fight: number | null): void {
    this.#drums.gain.setTargetAtTime(fight === null ? 0 : 0.5 + 0.5 * fight, now, 0.25);
    if (fight === null) { this.#beat = 0; return; }
    if (this.#beat < now) { this.#beat = now + 0.05; this.#beats = 0; }
    while (this.#beat < now + 0.25) {
      const k = this.#beats++ % 8;
      if (k % 2 === 0 || fight > 0.55) this.#play.drum(k === 0 ? 72 : k === 4 ? 86 : 108, k % 4 === 0 ? 0.3 : 0.14, this.#beat, this.#drums);
      this.#play.shaker(0.02 + 0.03 * fight, this.#beat, this.#drums);
      this.#beat += 30 / (104 + 42 * fight);
    }
  }
}
