import type { Surface } from "../player/player.ts";

export interface Ambience { readonly night: number; readonly rain: number; readonly wind: number; readonly nearWater: number; readonly hour: number; /** Aireadores cercanos, de 0 a 1. */ readonly motor?: number; /** Ajetreo de la ciudad, de 0 a 1. */ readonly city?: number; /** Cercanía del mercado abierto, de 0 a 1. */ readonly market?: number }
export interface Volumes { readonly master: number; readonly effects: number; readonly ambient: number; readonly music: number }

const PENTATONIC = [146.83, 164.81, 196, 220, 246.94, 293.66, 329.63, 392, 440, 493.88];
const CHORDS = [[0, 2, 5], [3, 5, 8], [1, 4, 6], [2, 4, 7]] as const;

/** Todo el sonido se sintetiza: no hay archivos que descargar ni licencias que cuidar. */
export class GameAudio {
  #context: AudioContext | null = null;
  #master: GainNode | null = null;
  #effects: GainNode | null = null;
  #ambient: GainNode | null = null;
  #music: GainNode | null = null;
  #noise: AudioBuffer | null = null;
  readonly #beds = new Map<string, { gain: GainNode; filter: BiquadFilterNode }>();
  #creak: { gain: GainNode; oscillator: OscillatorNode; filter: BiquadFilterNode } | null = null;
  readonly #plucks = new Map<number, AudioBuffer>();
  #volumes: Volumes = { master: 0.8, effects: 1, ambient: 0.8, music: 0.5 };
  #nextBird = 1;
  #nextBell = 4;
  #bellHour = -1;
  #engine: { oscillators: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode; pulse: OscillatorNode } | null = null;
  #rpm = 0;
  #chain = 0;
  #nextNote = 3;
  #bar = 0;
  #reelClock = 0;
  #muted = false;

  /** Los navegadores solo permiten sonar después de un gesto del jugador. */
  unlock(): void {
    if (this.#context) { if (this.#context.state === "suspended" && !this.#muted) void this.#context.resume(); return; }
    if (typeof AudioContext === "undefined") return;
    const c = new AudioContext(), bus = (): GainNode => { const g = c.createGain(); g.connect(this.#master ?? c.destination); return g; };
    this.#context = c;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.connect(c.destination);
    this.#master = c.createGain();
    this.#master.connect(limiter);
    this.#effects = bus(); this.#ambient = bus(); this.#music = bus();
    this.setVolumes(this.#volumes);

    const noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.#noise = noise;
    for (const [name, type, frequency, q, lfo, depth] of [["water", "bandpass", 480, 0.7, 0.23, 0.35], ["deep", "lowpass", 210, 0.4, 0.11, 0.3], ["wind", "bandpass", 340, 0.8, 0.13, 0.4], ["leaves", "highpass", 3100, 0.3, 0.19, 0.5], ["rain", "highpass", 1300, 0.2, 0.05, 0.08], ["roof", "bandpass", 900, 0.4, 0.31, 0.12], ["motor", "bandpass", 820, 0.5, 5.2, 0.45], ["crowd", "bandpass", 540, 1.1, 0.37, 0.5], ["tyres", "bandpass", 620, 0.5, 0.9, 0.15], ["rush", "highpass", 1500, 0.3, 0.4, 0.2]] as const) {
      const source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain(), swell = c.createGain(), osc = c.createOscillator(), amount = c.createGain();
      source.buffer = noise; source.loop = true; source.playbackRate.value = 0.85 + Math.random() * 0.3;
      filter.type = type; filter.frequency.value = frequency; filter.Q.value = q;
      gain.gain.value = 0; swell.gain.value = 1 - depth; osc.frequency.value = lfo; amount.gain.value = depth;
      osc.connect(amount).connect(swell.gain);
      source.connect(filter).connect(swell).connect(gain).connect(this.#ambient);
      source.start(0, Math.random() * 3); osc.start();
      this.#beds.set(name, { gain, filter });
    }
    this.#crickets(c);
    const oscillator = c.createOscillator(), filter = c.createBiquadFilter(), gain = c.createGain();
    oscillator.type = "sawtooth"; oscillator.frequency.value = 60; filter.type = "bandpass"; filter.Q.value = 9; gain.gain.value = 0;
    oscillator.connect(filter).connect(gain).connect(this.#effects);
    oscillator.start();
    this.#creak = { gain, oscillator, filter };
  }

  #crickets(c: AudioContext): void {
    if (this.#ambient === null) return;
    // Un compás de canto grabado en un búfer: tres pulsos y silencio
    const length = c.sampleRate * 1.7, buffer = c.createBuffer(2, length, c.sampleRate), gain = c.createGain();
    for (let ch = 0; ch < 2; ch++) {
      const d = buffer.getChannelData(ch);
      for (const [offset, pitch, level] of [[0.05 + ch * 0.4, 4150, 1], [0.7 - ch * 0.3, 4480, 0.5], [1.15 - ch * 0.2, 3900, 0.35]] as const) for (let p = 0; p < 4; p++) {
        const start = Math.floor((offset + p * 0.055) * c.sampleRate), n = Math.floor(0.034 * c.sampleRate);
        for (let i = 0; i < n && start + i < length; i++) d[start + i] = (d[start + i] ?? 0) + Math.sin((i / c.sampleRate) * pitch * 6.283) * Math.sin((Math.PI * i) / n) * level * 0.25;
      }
    }
    const source = c.createBufferSource(), filter = c.createBiquadFilter();
    source.buffer = buffer; source.loop = true; gain.gain.value = 0; filter.type = "lowpass"; filter.frequency.value = 6000;
    source.connect(filter).connect(gain).connect(this.#ambient);
    source.start();
    this.#beds.set("crickets", { gain, filter });
  }

  setVolumes(volumes: Volumes): void {
    this.#volumes = volumes;
    const set = (node: GainNode | null, value: number): void => { if (node && this.#context) node.gain.setTargetAtTime(value, this.#context.currentTime, 0.05); };
    set(this.#master, volumes.master); set(this.#effects, volumes.effects); set(this.#ambient, volumes.ambient); set(this.#music, volumes.music * 0.7);
  }

  setMuted(muted: boolean): void { this.#muted = muted; if (this.#context) void (muted ? this.#context.suspend() : this.#context.resume()); }

  #burst(o: { type: BiquadFilterType; from: number; to: number; q?: number; seconds: number; level: number; attack?: number; pan?: number; delay?: number; bus?: GainNode | null }): void {
    const c = this.#context, bus = o.bus ?? this.#effects;
    if (!c || !bus || !this.#noise) return;
    const t = c.currentTime + (o.delay ?? 0), source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain(), pan = c.createStereoPanner();
    source.buffer = this.#noise;
    filter.type = o.type; filter.Q.value = o.q ?? 0.8;
    filter.frequency.setValueAtTime(o.from, t); filter.frequency.exponentialRampToValueAtTime(o.to, t + o.seconds);
    gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(o.level, t + (o.attack ?? 0.005)); gain.gain.exponentialRampToValueAtTime(0.0001, t + o.seconds);
    pan.pan.value = o.pan ?? 0;
    source.connect(filter).connect(gain).connect(pan).connect(bus);
    source.start(t, Math.random() * 3, o.seconds + 0.05);
  }

  #tone(from: number, to: number, seconds: number, level: number, o: { type?: OscillatorType; delay?: number; attack?: number; pan?: number; bus?: GainNode | null } = {}): void {
    const c = this.#context, bus = o.bus ?? this.#effects;
    if (!c || !bus) return;
    const t = c.currentTime + (o.delay ?? 0), osc = c.createOscillator(), gain = c.createGain(), pan = c.createStereoPanner();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(level, t + (o.attack ?? 0.006)); gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    pan.pan.value = o.pan ?? 0;
    osc.connect(gain).connect(pan).connect(bus);
    osc.start(t); osc.stop(t + seconds + 0.02);
  }

  /** El chirrido del freno de mano y de las curvas muy cerradas. */
  skid(): void { this.#burst({ type: "bandpass", from: 1250, to: 980, q: 7, seconds: 0.22, level: 0.13, attack: 0.03 }); }

  footstep(surface: Surface, running: boolean): void {
    const k = running ? 1.35 : 1, v = 0.85 + Math.random() * 0.3;
    if (surface === "stone") { this.#burst({ type: "bandpass", from: 1900 * v, to: 1100, q: 1.2, seconds: 0.045, level: 0.13 * k }); this.#tone(190 * v, 120, 0.05, 0.07 * k, { type: "triangle" }); }
    else if (surface === "wood") { this.#tone(125 * v, 72, 0.11, 0.2 * k, { type: "triangle" }); this.#burst({ type: "bandpass", from: 620 * v, to: 260, seconds: 0.07, level: 0.12 * k }); }
    else if (surface === "water") this.#burst({ type: "bandpass", from: 900 * v, to: 420, q: 1.4, seconds: 0.24, level: 0.24 * k, attack: 0.02 });
    else if (surface === "sand") this.#burst({ type: "bandpass", from: 1500 * v, to: 700, seconds: 0.12, level: 0.09 * k, attack: 0.015 });
    else this.#burst({ type: "bandpass", from: 2300 * v, to: 900, q: 0.6, seconds: 0.13, level: 0.075 * k, attack: 0.02 });
  }

  cast(): void { this.#burst({ type: "bandpass", from: 500, to: 2900, q: 1.6, seconds: 0.26, level: 0.32, attack: 0.1 }); this.#burst({ type: "highpass", from: 4200, to: 2600, seconds: 0.9, level: 0.035, attack: 0.15, delay: 0.12 }); }
  splash(power: number): void { this.#burst({ type: "bandpass", from: 1500, to: 380, q: 0.7, seconds: 0.2 + power * 0.4, level: 0.12 + power * 0.3 }); this.#tone(260 - power * 120, 520 - power * 160, 0.09, 0.12 + power * 0.1, { delay: 0.015 }); }
  nibble(): void { this.#tone(310, 560, 0.07, 0.14); }
  bite(): void { this.#tone(230, 620, 0.12, 0.34); this.splash(0.35); this.#tone(1480, 1470, 0.5, 0.12, { delay: 0.04 }); this.#tone(2220, 2210, 0.4, 0.06, { delay: 0.04 }); }
  hook(): void { this.#burst({ type: "bandpass", from: 1800, to: 600, q: 2, seconds: 0.14, level: 0.32 }); this.#tone(90, 60, 0.14, 0.3, { type: "triangle" }); }
  snap(): void { this.#burst({ type: "highpass", from: 2600, to: 1200, seconds: 0.09, level: 0.5 }); this.#tone(880, 210, 0.22, 0.22, { type: "triangle" }); }
  escape(): void { this.#tone(330, 220, 0.3, 0.12, { type: "triangle" }); this.splash(0.4); }
  caught(special: boolean): void { (special ? [293.66, 369.99, 440, 587.33] : [293.66, 440, 587.33]).forEach((f, i) => { this.#pluck(f, 0.5, i * 0.11, this.#effects); }); this.splash(0.6); }
  /** Puñado de grano que cae al agua. */
  pellets(): void { for (let i = 0; i < 9; i++) { const f = 1100 + Math.random() * 1500; this.#tone(f, f * 1.5, 0.035, 0.035 + Math.random() * 0.03, { delay: 0.5 + Math.random() * 0.28 }); } this.#burst({ type: "highpass", from: 3000, to: 1800, seconds: 0.25, level: 0.05, attack: 0.05 }); }
  thud(): void { this.#tone(95, 52, 0.18, 0.34); this.#burst({ type: "lowpass", from: 700, to: 200, seconds: 0.2, level: 0.26 }); }
  pour(): void { this.#burst({ type: "bandpass", from: 700, to: 1100, q: 0.6, seconds: 4.2, level: 0.16, attack: 0.5 }); this.#burst({ type: "lowpass", from: 420, to: 520, seconds: 4.2, level: 0.14, attack: 0.5 }); }
  dig(): void { for (let i = 0; i < 3; i++) { this.#burst({ type: "bandpass", from: 1500, to: 480, seconds: 0.2, level: 0.22, attack: 0.03, delay: i * 0.55 }); this.#tone(82, 58, 0.14, 0.2, { delay: i * 0.55 + 0.3 }); } }
  coins(): void { for (let i = 0; i < 5; i++) { const f = 2300 + Math.random() * 1500; this.#tone(f, f * 0.99, 0.16, 0.07, { delay: i * 0.055 + Math.random() * 0.02 }); this.#tone(f * 1.52, f * 1.5, 0.1, 0.035, { delay: i * 0.055 }); } }
  paper(): void { this.#burst({ type: "bandpass", from: 2600, to: 4200, q: 0.7, seconds: 0.16, level: 0.07, attack: 0.04 }); }
  tap(): void { this.#tone(420, 260, 0.045, 0.08, { type: "triangle" }); }
  refuse(): void { this.#tone(190, 150, 0.14, 0.14, { type: "triangle" }); this.#tone(150, 120, 0.16, 0.12, { type: "triangle", delay: 0.12 }); }
  bag(): void { this.#burst({ type: "bandpass", from: 900, to: 380, seconds: 0.2, level: 0.2, attack: 0.03 }); this.#tone(110, 70, 0.12, 0.16, { delay: 0.06 }); }
  thunder(delay: number): void { this.#burst({ type: "lowpass", from: 420, to: 60, seconds: 3.4, level: 0.85, attack: 0.12, delay, bus: this.#ambient }); this.#burst({ type: "lowpass", from: 160, to: 45, seconds: 4.6, level: 0.8, attack: 0.7, delay: delay + 0.35, bus: this.#ambient }); }
  distantSplash(distance: number, pan: number): void { const k = Math.max(0, 1 - distance / 45); if (k > 0) this.#burst({ type: "bandpass", from: 1100, to: 420, seconds: 0.3, level: 0.16 * k, pan, bus: this.#ambient }); }

  /** Las horas en la torre de la iglesia. */
  #bell(times: number, level: number): void { for (let i = 0; i < times; i++) for (const [k, g] of [[1, 0.09], [2.02, 0.05], [2.41, 0.045], [3.01, 0.025], [4.2, 0.015]] as const) this.#tone(262 * k, 261 * k, 2.6 / Math.sqrt(k), g * level, { delay: i * 1.35, attack: 0.004, bus: this.#ambient }); }
  /** Ruidos sueltos de la calle: un perro, un pregón de silbato, una cortina de metal. */
  #street(): void {
    const pan = Math.random() * 1.4 - 0.7, bus = this.#ambient, roll = Math.random();
    if (roll < 0.4) for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) { this.#tone(420, 250, 0.09, 0.05, { type: "sawtooth", delay: i * 0.3, pan, bus }); this.#burst({ type: "bandpass", from: 900, to: 500, seconds: 0.09, level: 0.06, delay: i * 0.3, pan, bus }); }
    else if (roll < 0.75) [660, 784, 880, 784, 660, 587].forEach((f, i) => { this.#tone(f * 2, f * 2, 0.13, 0.014, { delay: i * 0.13, attack: 0.02, pan, bus }); });
    else for (let i = 0; i < 7; i++) this.#burst({ type: "bandpass", from: 1400, to: 900, q: 3, seconds: 0.05, level: 0.05, delay: i * 0.075, pan, bus });
  }

  horn(vehicle = "pickup"): void {
    if (vehicle === "bicycle") { for (const d of [0, 0.14]) { this.#tone(2350, 2340, 0.5, 0.09, { delay: d }); this.#tone(3920, 3900, 0.35, 0.04, { delay: d }); } return; }
    const moto = vehicle === "motorcycle";
    for (const f of moto ? [466, 588] : [349, 440]) this.#tone(f, f * 0.995, moto ? 0.28 : 0.45, 0.075, { type: "square", attack: 0.012 });
  }
  fuel(): void { this.#burst({ type: "bandpass", from: 500, to: 1300, q: 1.2, seconds: 2.2, level: 0.12, attack: 0.2 }); this.#tone(95, 100, 2.2, 0.07, { type: "sawtooth", attack: 0.2 }); this.#tone(1900, 1890, 0.3, 0.08, { delay: 2.2 }); }
  wrench(): void { for (let i = 0; i < 7; i++) this.#burst({ type: "bandpass", from: 3400, to: 2600, q: 6, seconds: 0.03, level: 0.16, delay: i * 0.09 }); this.#tone(720, 700, 0.3, 0.1, { type: "triangle", delay: 0.8 }); this.thud(); }
  crash(power: number): void { this.#tone(80, 42, 0.26, 0.2 + power * 0.3); this.#burst({ type: "bandpass", from: 1500, to: 300, q: 0.7, seconds: 0.22 + power * 0.2, level: 0.18 + power * 0.32 }); this.#burst({ type: "highpass", from: 3800, to: 2400, seconds: 0.16, level: 0.1 * power, delay: 0.03 }); }
  door(): void { this.#burst({ type: "lowpass", from: 900, to: 260, seconds: 0.13, level: 0.3 }); this.#tone(120, 70, 0.12, 0.22); }
  ignition(moto: boolean): void { for (let i = 0; i < (moto ? 2 : 5); i++) this.#burst({ type: "bandpass", from: 300, to: 520, q: 2.4, seconds: 0.1, level: 0.26, delay: i * 0.13 }); this.#tone(moto ? 60 : 40, moto ? 130 : 95, 0.45, 0.16, { type: "sawtooth", delay: moto ? 0.2 : 0.62, attack: 0.05 }); }
  stall(): void { for (let i = 0; i < 4; i++) this.#tone(75 - i * 10, 40, 0.12, 0.2, { type: "sawtooth", delay: i * 0.15 }); this.#burst({ type: "lowpass", from: 500, to: 120, seconds: 0.6, level: 0.2, delay: 0.4 }); }

  /** Motor, llantas y viento de quien maneja. `null` lo apaga. */
  drive(dt: number, d: { readonly id: string; readonly speed: number; readonly top: number; readonly throttle: number; readonly running: boolean; readonly rough: number; readonly loose: boolean } | null): void {
    const c = this.#context;
    if (!c || c.state !== "running" || !this.#effects) return;
    const now = c.currentTime, bed = (name: string, level: number, pitch?: number): void => { const b = this.#beds.get(name); b?.gain.gain.setTargetAtTime(level, now, 0.1); if (pitch !== undefined) b?.filter.frequency.setTargetAtTime(pitch, now, 0.1); };
    const v = d ? Math.abs(d.speed) : 0;
    bed("tyres", Math.min(0.2, v * (d?.loose ? 0.02 : 0.0085)), d?.loose ? 420 + v * 24 : 520 + v * 38);
    bed("rush", Math.min(0.09, (v / 24) ** 2 * 0.1));
    if (d?.id === "bicycle" && v > 0.6) { this.#chain -= dt * v; if (this.#chain < 0) { this.#chain = 0.62; if (d.throttle <= 0) this.#burst({ type: "bandpass", from: 4600, to: 3900, q: 7, seconds: 0.014, level: 0.05 }); else this.#burst({ type: "bandpass", from: 1500, to: 1200, q: 3, seconds: 0.03, level: 0.02 }); } }
    const on = d !== null && d.running && d.id !== "bicycle";
    if (!this.#engine) {
      if (!on) return;
      const gain = c.createGain(), filter = c.createBiquadFilter(), shaper = c.createGain(), pulse = c.createOscillator(), depth = c.createGain(), oscillators = [1, 0.5, 1.51].map((k, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = i === 1 ? "square" : "sawtooth"; o.frequency.value = 40 * k; g.gain.value = [0.5, 0.42, 0.14][i] ?? 0; o.connect(g).connect(shaper); o.start(); return o; });
      gain.gain.value = 0; filter.type = "lowpass"; filter.frequency.value = 400; filter.Q.value = 1.4; shaper.gain.value = 0.75; pulse.type = "sine"; pulse.frequency.value = 20; depth.gain.value = 0.3;
      pulse.connect(depth).connect(shaper.gain); pulse.start();
      shaper.connect(filter).connect(gain).connect(this.#effects);
      this.#engine = { oscillators, filter, gain, pulse };
    }
    const e = this.#engine, moto = d?.id === "motorcycle";
    if (!on) { e.gain.gain.setTargetAtTime(0, now, 0.12); this.#rpm = 0; return; }
    // Cuatro marchas: el tono sube y cae en cada cambio
    const share = Math.min(1, v / d.top), gears = [0, 0.18, 0.4, 0.68, 1.01], gear = Math.max(0, gears.findIndex((g) => share < g) - 1), low = gears[gear] ?? 0, high = gears[gear + 1] ?? 1, goal = 0.16 + (gear === 0 ? 0.62 : 0.4 + 0.4 * ((share - low) / (high - low))) * (gear === 0 ? share / high : 1) + d.throttle * 0.1;
    this.#rpm += (goal - this.#rpm) * Math.min(1, dt * 7);
    const f = (moto ? 46 : 30) + this.#rpm * (moto ? 128 : 74), wobble = d.rough > 0 ? 1 + (Math.random() - 0.5) * 0.16 * d.rough : 1;
    e.oscillators.forEach((o, i) => { o.frequency.setTargetAtTime(f * ([1, 0.5, 1.51][i] ?? 1) * wobble, now, 0.03); });
    e.pulse.frequency.setTargetAtTime(f * 0.25, now, 0.05);
    e.filter.frequency.setTargetAtTime((moto ? 520 : 300) + this.#rpm * (moto ? 1500 : 900) + d.throttle * 300, now, 0.06);
    e.gain.gain.setTargetAtTime((0.07 + this.#rpm * 0.07 + d.throttle * 0.035) * (moto ? 0.85 : 1.15), now, 0.08);
  }

  #pluck(frequency: number, level: number, delay: number, bus: GainNode | null): void {
    const c = this.#context;
    if (!c || !bus) return;
    let buffer = this.#plucks.get(frequency);
    if (!buffer) {
      // Karplus-Strong: una cuerda pulsada a partir de ruido que se va suavizando
      const n = Math.round(c.sampleRate / frequency), length = Math.floor(c.sampleRate * 2.6);
      buffer = c.createBuffer(1, length, c.sampleRate);
      const d = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < n; i++) { last = last * 0.55 + (Math.random() * 2 - 1) * 0.45; d[i] = last; }
      for (let i = n; i < length; i++) d[i] = ((d[i - n] ?? 0) * 0.5 + (d[i - n + 1] ?? 0) * 0.5) * 0.9965;
      for (let i = 0; i < length; i++) d[i] = (d[i] ?? 0) * Math.min(1, (length - i) / 6000);
      this.#plucks.set(frequency, buffer);
    }
    const source = c.createBufferSource(), gain = c.createGain();
    source.buffer = buffer;
    gain.gain.value = level;
    source.connect(gain).connect(bus);
    source.start(c.currentTime + delay);
  }

  /** Tensión y carrete mientras se pelea con el pez. */
  reel(dt: number, active: boolean, pulling: boolean, tension: number): void {
    const c = this.#context;
    if (!c || !this.#creak) return;
    const strain = active ? Math.max(0, tension - 0.5) * 2 : 0;
    this.#creak.gain.gain.setTargetAtTime(strain ** 2 * 0.22, c.currentTime, 0.06);
    this.#creak.oscillator.frequency.setTargetAtTime(48 + tension * 46, c.currentTime, 0.08);
    this.#creak.filter.frequency.setTargetAtTime(420 + tension * 900, c.currentTime, 0.08);
    if (!active || !pulling) return;
    this.#reelClock -= dt;
    if (this.#reelClock > 0) return;
    this.#reelClock = 0.055 + tension * 0.06;
    this.#burst({ type: "bandpass", from: 3300, to: 2500, q: 5, seconds: 0.022, level: 0.12 });
  }

  update(dt: number, a: Ambience): void {
    const c = this.#context;
    if (!c || c.state !== "running") return;
    const bed = (name: string, level: number): void => { this.#beds.get(name)?.gain.gain.setTargetAtTime(level, c.currentTime, 0.4); };
    bed("water", 0.035 + 0.16 * a.nearWater); bed("deep", 0.05 + 0.1 * a.nearWater); bed("wind", 0.03 + 0.13 * a.wind); bed("leaves", 0.008 + 0.028 * a.wind);
    bed("rain", 0.19 * a.rain); bed("roof", 0.12 * a.rain); bed("motor", 0.055 * (a.motor ?? 0)); bed("crickets", 0.32 * a.night * (1 - a.rain) * (1 - 0.7 * (a.city ?? 0))); bed("crowd", (0.1 + 0.16 * (a.market ?? 0)) * (a.city ?? 0) * (1 - a.night * 0.8));
    this.#nextBell -= dt;
    const hour = Math.floor(a.hour);
    if (hour !== this.#bellHour) { if (this.#bellHour >= 0 && (a.city ?? 0) > 0.05 && hour >= 7 && hour <= 20) this.#bell(hour > 12 ? hour - 12 : hour, a.city ?? 0); this.#bellHour = hour; }
    if (this.#nextBell < 0) { this.#nextBell = 5 + Math.random() * 9; if ((a.city ?? 0) > 0.4 && a.night < 0.5) this.#street(); }

    if ((a.market ?? 0) > 0.05) { this.#nextCall -= dt; if (this.#nextCall < 0) { this.#nextCall = 1.6 + Math.random() * 4.5; this.#marketLife(a.market ?? 0); } }

    this.#nextBird -= dt;
    if (this.#nextBird < 0) {
      const dawn = a.hour > 5 && a.hour < 9.5;
      this.#nextBird = (dawn ? 0.9 : 2.6) + Math.random() * (dawn ? 2.4 : 6);
      if (a.night < 0.5 && a.rain < 0.4) this.#bird();
      else if (a.night > 0.5 && a.nearWater > 0.3) this.#frog();
    }
    this.#nextNote -= dt;
    if (this.#nextNote < 0 && this.#volumes.music > 0) this.#phrase();
  }

  #nextCall = 1;
  /** Vida del mercado: un pregón, el cuchillo en la tabla o la báscula. */
  #marketLife(near: number): void {
    const c = this.#context, kind = Math.random();
    if (!c || !this.#ambient) return;
    if (kind > 0.72) { const n = 3 + Math.floor(Math.random() * 4); for (let i = 0; i < n; i++) this.#burst({ type: "bandpass", from: 900, to: 380, q: 2.5, seconds: 0.05, level: 0.09 * near, delay: i * 0.17, bus: this.#ambient }); return; }
    if (kind > 0.55) { for (const [i, f] of [2350, 3120].entries()) { const o = c.createOscillator(), g = c.createGain(), at = c.currentTime + i * 0.07; o.frequency.value = f; g.gain.setValueAtTime(0.022 * near, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5); o.connect(g).connect(this.#ambient); o.start(at); o.stop(at + 0.55); } return; }
    // La voz es un zumbido con dos resonancias que se mueven como vocales
    const base = Math.random() < 0.5 ? 128 + Math.random() * 30 : 215 + Math.random() * 45, vowels = [[720, 1250], [480, 1900], [520, 950], [330, 2150]] as const, syllables = 3 + Math.floor(Math.random() * 3);
    let at = c.currentTime + 0.02;
    for (let i = 0; i < syllables; i++) {
      const long = i === syllables - 1, seconds = long ? 0.5 : 0.15 + Math.random() * 0.07, pitch = base * (long ? 1.12 : 1 + (i % 2) * 0.16), voice = c.createOscillator(), envelope = c.createGain(), pair = vowels[Math.floor(Math.random() * vowels.length)] ?? vowels[0];
      voice.type = "sawtooth"; voice.frequency.setValueAtTime(pitch, at); voice.frequency.linearRampToValueAtTime(pitch * (long ? 0.82 : 1.05), at + seconds);
      envelope.gain.setValueAtTime(0.0001, at); envelope.gain.linearRampToValueAtTime(0.05 * near, at + 0.035); envelope.gain.setValueAtTime(0.05 * near, at + seconds * 0.65); envelope.gain.linearRampToValueAtTime(0.0001, at + seconds);
      for (const f of pair) { const formant = c.createBiquadFilter(); formant.type = "bandpass"; formant.frequency.value = f; formant.Q.value = 7; voice.connect(formant).connect(envelope); }
      envelope.connect(this.#ambient); voice.start(at); voice.stop(at + seconds + 0.02);
      at += seconds + 0.035;
    }
  }

  #bird(): void {
    const pan = Math.random() * 1.6 - 0.8, level = 0.02 + Math.random() * 0.045, base = 2300 + Math.random() * 1900, bus = this.#ambient;
    if (Math.random() < 0.3) { // Paloma: dos notas graves
      for (const [d, f] of [[0, 430], [0.42, 520], [0.8, 420]] as const) this.#tone(f, f * 0.93, 0.32, level * 1.2, { delay: d, attack: 0.07, pan, bus });
      return;
    }
    const notes = 2 + Math.floor(Math.random() * 5), rise = Math.random() < 0.5;
    for (let i = 0; i < notes; i++) { const f = base * (1 + (i % 2) * 0.16); this.#tone(f, f * (rise ? 1.35 : 0.72), 0.07 + Math.random() * 0.06, level, { delay: i * 0.115, attack: 0.015, pan, bus }); }
  }

  #frog(): void {
    const pan = Math.random() * 1.4 - 0.7;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) for (let p = 0; p < 5; p++) this.#tone(210, 165, 0.028, 0.06, { type: "sawtooth", delay: i * 0.42 + p * 0.031, pan, bus: this.#ambient });
  }

  /** Guitarra suelta: un acorde arpegiado, a veces una melodía corta, y mucho silencio. */
  #phrase(): void {
    const chord = CHORDS[this.#bar % CHORDS.length] ?? CHORDS[0], beat = 0.44;
    chord.forEach((n, i) => { this.#pluck((PENTATONIC[n] ?? 220) / (i === 0 ? 2 : 1), 0.4 - i * 0.05, i * beat, this.#music); });
    if (Math.random() < 0.6) for (let i = 0; i < 3; i++) this.#pluck(PENTATONIC[4 + Math.floor(Math.random() * 6)] ?? 293.66, 0.26, (3 + i * (Math.random() < 0.4 ? 0.5 : 1)) * beat, this.#music);
    this.#bar++;
    this.#nextNote = this.#bar % 8 === 0 ? 18 + Math.random() * 20 : 3.4 + Math.random() * 1.3;
  }
}
