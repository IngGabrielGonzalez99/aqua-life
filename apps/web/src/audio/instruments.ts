/** Instrumentos sintetizados que comparten la música y los avisos del juego. Las notas son números MIDI. */
export const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export class Instruments {
  readonly #c: BaseAudioContext;
  readonly #strings = new Map<number, AudioBuffer>();
  readonly #noise: AudioBuffer;

  constructor(context: BaseAudioContext, noise: AudioBuffer) { this.#c = context; this.#noise = noise; }

  /** Cuerda pulsada: ruido que da vueltas y se suaviza (Karplus-Strong). `at` es la hora del contexto de audio. */
  pluck(frequency: number, level: number, at: number, bus: AudioNode, pan = 0): void {
    // La cuerda solo puede medir muestras enteras: se corrige al tocarla para que las notas agudas no desafinen
    const c = this.#c, key = Math.round(frequency * 10), loop = Math.max(2, Math.round(c.sampleRate / frequency - 0.5));
    let buffer = this.#strings.get(key);
    if (!buffer) {
      const rate = c.sampleRate, n = loop, length = Math.floor(rate * 2.6), d = new Float32Array(length);
      let last = 0;
      for (let i = 0; i < n; i++) { last = last * 0.55 + (Math.random() * 2 - 1) * 0.45; d[i] = last; }
      for (let i = n; i < length; i++) d[i] = ((d[i - n] ?? 0) * 0.5 + (d[i - n + 1] ?? 0) * 0.5) * 0.9965;
      for (let i = 0; i < length; i++) d[i] = (d[i] ?? 0) * Math.min(1, (length - i) / 6000);
      buffer = c.createBuffer(1, length, rate);
      buffer.copyToChannel(d, 0);
      this.#strings.set(key, buffer);
    }
    const source = c.createBufferSource(), gain = c.createGain(), side = c.createStereoPanner();
    source.buffer = buffer;
    source.playbackRate.value = (frequency * (loop + 0.5)) / c.sampleRate;
    gain.gain.value = level;
    side.pan.value = pan;
    source.connect(gain).connect(side).connect(bus);
    source.start(at);
  }

  /** Marimba: la barra de madera suena a su nota y, un instante, a dos octavas arriba. */
  marimba(frequency: number, level: number, at: number, bus: AudioNode, pan = 0): void {
    for (const [k, g, s] of [[1, 1, 0.75], [3.98, 0.28, 0.14], [9.2, 0.07, 0.05]] as const) this.#voice("sine", frequency * k, level * g, at, s, 0.003, bus, pan);
  }

  /** Flauta de carrizo: aire más una nota que tiembla cuando se sostiene. */
  flute(frequency: number, level: number, at: number, seconds: number, bus: AudioNode, pan = 0): void {
    const c = this.#c, gain = c.createGain(), side = c.createStereoPanner(), vibrato = c.createOscillator(), depth = c.createGain(), end = at + seconds;
    gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(level, at + Math.min(0.09, seconds * 0.3)); gain.gain.setValueAtTime(level * 0.85, Math.max(at + 0.1, end - 0.12)); gain.gain.linearRampToValueAtTime(0.0001, end + 0.08);
    vibrato.frequency.value = 4.8; depth.gain.setValueAtTime(0, at); depth.gain.linearRampToValueAtTime(frequency * 0.007, at + Math.min(0.5, seconds));
    vibrato.connect(depth); vibrato.start(at); vibrato.stop(end + 0.1);
    for (const [k, g] of [[1, 1], [2, 0.16], [3, 0.05]] as const) { const o = c.createOscillator(), v = c.createGain(); o.frequency.value = frequency * k; v.gain.value = g; depth.connect(o.frequency); o.connect(v).connect(gain); o.start(at); o.stop(end + 0.1); }
    const air = c.createBufferSource(), band = c.createBiquadFilter(), breath = c.createGain();
    air.buffer = this.#noise; band.type = "bandpass"; band.frequency.value = frequency * 2.1; band.Q.value = 2.5; breath.gain.value = 0.16;
    air.connect(band).connect(breath).connect(gain); air.start(at, Math.random() * 2, seconds + 0.1);
    side.pan.value = pan;
    gain.connect(side).connect(bus);
  }

  /** Cojín de fondo que entra y sale despacio. */
  pad(frequency: number, level: number, at: number, seconds: number, bus: AudioNode): void {
    const c = this.#c, filter = c.createBiquadFilter(), gain = c.createGain();
    filter.type = "lowpass"; filter.frequency.value = 620;
    gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(level, at + seconds * 0.4); gain.gain.linearRampToValueAtTime(0.0001, at + seconds * 1.15);
    for (const k of [0.997, 1.003]) { const o = c.createOscillator(); o.type = "triangle"; o.frequency.value = frequency * k; o.connect(filter); o.start(at); o.stop(at + seconds * 1.2); }
    filter.connect(gain).connect(bus);
  }

  /** Semillas de una sonaja. */
  shaker(level: number, at: number, bus: AudioNode, pan = 0.25): void {
    const c = this.#c, source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain(), side = c.createStereoPanner();
    source.buffer = this.#noise; filter.type = "highpass"; filter.frequency.value = 5200; side.pan.value = pan;
    gain.gain.setValueAtTime(0.0001, at); gain.gain.linearRampToValueAtTime(level, at + 0.012); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.075);
    source.connect(filter).connect(gain).connect(side).connect(bus);
    source.start(at, Math.random() * 3, 0.1);
  }

  /** Tambor de parche: el tono cae al soltarse. */
  drum(frequency: number, level: number, at: number, bus: AudioNode): void {
    const c = this.#c, o = c.createOscillator(), gain = c.createGain();
    o.frequency.setValueAtTime(frequency * 1.7, at); o.frequency.exponentialRampToValueAtTime(frequency, at + 0.07);
    gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(level, at + 0.004); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
    o.connect(gain).connect(bus); o.start(at); o.stop(at + 0.35);
  }

  #voice(type: OscillatorType, frequency: number, level: number, at: number, seconds: number, attack: number, bus: AudioNode, pan: number): void {
    const c = this.#c, o = c.createOscillator(), gain = c.createGain(), side = c.createStereoPanner();
    o.type = type; o.frequency.value = frequency; side.pan.value = pan;
    gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(level, at + attack); gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    o.connect(gain).connect(side).connect(bus); o.start(at); o.stop(at + seconds + 0.02);
  }
}

/** Eco de un lugar: ruido que se apaga, más oscuro mientras más tarda. */
export function echoOf(context: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(context.sampleRate * seconds), buffer = context.createBuffer(2, length, context.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buffer.getChannelData(ch);
    let soft = 0;
    for (let i = 0; i < length; i++) { const t = i / length, dark = 0.25 + 0.7 * t; soft = soft * dark + (Math.random() * 2 - 1) * (1 - dark); d[i] = soft * (1 - t) ** 2.6 * Math.min(1, i / 300); }
  }
  return buffer;
}
