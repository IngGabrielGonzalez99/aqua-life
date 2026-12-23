import { BackSide, Color, DirectionalLight, FogExp2, HemisphereLight, MathUtils, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import type { Scene } from "three";
import type { Weather } from "@aqua/sim";
import { surface } from "./surface.ts";

const { lerp, smoothstep, damp } = MathUtils;

interface Mood { readonly sun: string; readonly power: number; readonly skyLow: string; readonly skyMid: string; readonly skyHigh: string; readonly ambient: string; readonly ground: string; readonly fill: number; readonly fog: string }
/** Claves de luz a lo largo del día. Se interpola entre las dos más cercanas. */
const MOODS: readonly (readonly [hour: number, mood: Mood])[] = [
  [0, { sun: "#7f9bd0", power: 1.7, skyLow: "#22385a", skyMid: "#162641", skyHigh: "#0b1428", ambient: "#5b78ab", ground: "#33405a", fill: 2.5, fog: "#1c2f4a" }],
  [4.8, { sun: "#7f9bd0", power: 1.2, skyLow: "#2a3550", skyMid: "#18263f", skyHigh: "#0b1428", ambient: "#5b78ab", ground: "#36425e", fill: 2.35, fog: "#1f2c42" }],
  [6, { sun: "#ff9f63", power: 2.3, skyLow: "#f0a878", skyMid: "#a99aa6", skyHigh: "#4d6d92", ambient: "#a3b0c4", ground: "#8a7260", fill: 1.95, fog: "#c9a48e" }],
  [7.6, { sun: "#ffd19a", power: 3.7, skyLow: "#e9cfa6", skyMid: "#a5bccb", skyHigh: "#4f81ad", ambient: "#a9c3d6", ground: "#8a7450", fill: 1.75, fog: "#cfc3ac" }],
  [12, { sun: "#fff0d6", power: 3.9, skyLow: "#cfdcdc", skyMid: "#86b3cf", skyHigh: "#3a78b0", ambient: "#b4d0e4", ground: "#857a5a", fill: 1.3, fog: "#bccbcd" }],
  [16.3, { sun: "#ffdba6", power: 4.2, skyLow: "#e6cfa4", skyMid: "#9dbac6", skyHigh: "#447aa6", ambient: "#a9c3d6", ground: "#8a7450", fill: 1.55, fog: "#d2c4a6" }],
  [18.2, { sun: "#ffa765", power: 3, skyLow: "#f5b368", skyMid: "#c39c8b", skyHigh: "#486690", ambient: "#93a6cc", ground: "#8a6f5c", fill: 1.7, fog: "#dcab78" }],
  [19.3, { sun: "#ff9a72", power: 1.4, skyLow: "#c9725a", skyMid: "#6d5a7c", skyHigh: "#23345a", ambient: "#7f8fbe", ground: "#5a4c5c", fill: 2.2, fog: "#8f7078" }],
  [20.4, { sun: "#7f9bd0", power: 1.2, skyLow: "#26385a", skyMid: "#16243e", skyHigh: "#0a1226", ambient: "#5b78ab", ground: "#36425e", fill: 2.35, fog: "#1d2a42" }],
  [24, { sun: "#7f9bd0", power: 1.7, skyLow: "#22385a", skyMid: "#162641", skyHigh: "#0b1428", ambient: "#5b78ab", ground: "#33405a", fill: 2.5, fog: "#1c2f4a" }],
];
const COLOR_KEYS = ["sun", "skyLow", "skyMid", "skyHigh", "ambient", "ground", "fog"] as const;
type MoodColors = Record<(typeof COLOR_KEYS)[number], Color>;
const PARSED = MOODS.map(([hour, m]) => ({ hour, power: m.power, fill: m.fill, colors: Object.fromEntries(COLOR_KEYS.map((k) => [k, new Color(m[k])])) as MoodColors }));

interface WeatherLook { readonly cover: number; readonly dim: number; readonly fog: number; readonly rain: number; readonly wind: number }
const LOOKS: Readonly<Record<Weather, WeatherLook>> = {
  clear: { cover: 0.32, dim: 0, fog: 0.0052, rain: 0, wind: 0.45 },
  cloudy: { cover: 0.72, dim: 0.5, fog: 0.0072, rain: 0, wind: 0.7 },
  rain: { cover: 0.92, dim: 0.74, fog: 0.0125, rain: 0.7, wind: 0.95 },
  storm: { cover: 1, dim: 0.86, fog: 0.0155, rain: 1, wind: 1.6 },
  fog: { cover: 0.6, dim: 0.55, fog: 0.032, rain: 0, wind: 0.12 },
};
const OVERCAST = new Color("#8d989c");

const fragmentShader = /* glsl */ `
  uniform vec3 uSun, uLow, uMid, uHigh, uSunColor; uniform float uCover, uTime, uNight, uFlash; varying vec3 vDir;
  float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ return noise(p)*.5+noise(p*2.03+3.)*.27+noise(p*4.1+7.)*.15+noise(p*8.3)*.08; }
  void main(){
    vec3 n=normalize(vDir); float h=max(n.y,0.);
    vec3 c=mix(uLow,uMid,smoothstep(0.,.2,h)); c=mix(c,uHigh,smoothstep(.12,.75,h));
    float g=max(dot(n,uSun),0.); float clear=1.-uCover*.8;
    c+=uSunColor*(pow(g,8.)*.16+pow(g,70.)*.3)*clear*(1.-uNight*.7);
    c+=uSunColor*smoothstep(mix(.99955,.99975,uNight),.9999,g)*mix(3.5,1.6,uNight)*clear;
    if(uNight>.01){ vec2 s=vec2(atan(n.z,n.x)*58.,n.y*90.); vec2 i=floor(s); float r=hash(i); float d=length(fract(s)-.5-(vec2(hash(i+3.),hash(i+5.))-.5)*.6);
      c+=vec3(.85,.9,1.)*step(.955,r)*smoothstep(.13,.02,d)*(.55+.45*sin(uTime*1.7+r*90.))*uNight*clear*smoothstep(.03,.2,h); }
    if(n.y>.015){ vec2 p=n.xz/(n.y+.16)*1.35+uTime*vec2(.006,.003); float f=fbm(p); float a=smoothstep(1.02-uCover*.78,1.28-uCover*.72,f+.28)*smoothstep(.015,.16,n.y);
      float lit=clamp((f-fbm(p+uSun.xz*.14))*3.2+.55,0.,1.); vec3 cloud=mix(mix(uMid,uHigh,.35)*.8,mix(uLow,vec3(1.),.35)*1.05,lit); cloud=mix(cloud,cloud*.62,smoothstep(.8,1.,uCover)); c=mix(c,cloud,a*.88); }
    c+=vec3(.7,.78,1.)*uFlash;
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Sky {
  readonly fog = new FogExp2("#cfc3ac", 0.0052);
  readonly sunDirection = new Vector3();
  readonly sunColor = new Color();
  readonly ambient = new Color();
  readonly sun = new DirectionalLight();
  /** Luz que rebota del lado contrario al sol: da volumen a lo que queda en sombra. No proyecta sombra. */
  readonly #bounce = new DirectionalLight();
  /** 0 de día, 1 de noche cerrada. */
  night = 0;
  rain = 0;
  wind = 0.45;
  readonly #hemi = new HemisphereLight();
  readonly #dome: Mesh<SphereGeometry, ShaderMaterial>;
  readonly #colors = Object.fromEntries(COLOR_KEYS.map((k) => [k, new Color()])) as MoodColors;
  #cover = 0.32;
  #dim = 0;
  #density = 0.0052;
  #flash = 0;

  constructor(scene: Scene) {
    scene.fog = this.fog;
    this.#dome = new Mesh(new SphereGeometry(700, 32, 20), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, fragmentShader,
      vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      uniforms: { uSun: { value: this.sunDirection }, uLow: { value: this.#colors.skyLow }, uMid: { value: this.#colors.skyMid }, uHigh: { value: this.#colors.skyHigh }, uSunColor: { value: this.#colors.sun }, uCover: { value: 0 }, uTime: { value: 0 }, uNight: { value: 0 }, uFlash: { value: 0 } },
    }));
    this.#dome.renderOrder = -1;
    this.#dome.frustumCulled = false;
    const { sun } = this;
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 190 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.045;
    scene.add(this.#dome, this.#hemi, sun, sun.target, this.#bounce, this.#bounce.target);
  }

  flash(): void { this.#flash = 1; }

  /** Salta al clima actual sin transición, al cargar o despertar. */
  snap(weather: Weather): void {
    const look = LOOKS[weather];
    surface.uWet.value = look.rain > 0 ? 1 : 0;
    this.#cover = look.cover; this.#dim = look.dim; this.#density = look.fog; this.rain = look.rain; this.wind = look.wind;
  }

  update(dt: number, time: number, hour: number, weather: Weather, focus: Vector3, cameraPosition: Vector3): void {
    const look = LOOKS[weather];
    this.#cover = damp(this.#cover, look.cover, 0.35, dt);
    this.#dim = damp(this.#dim, look.dim, 0.35, dt);
    this.#density = damp(this.#density, look.fog, 0.35, dt);
    this.rain = damp(this.rain, look.rain, 0.5, dt);
    this.wind = damp(this.wind, look.wind, 0.5, dt);
    this.#flash = Math.max(0, this.#flash - dt * 3.5);

    const next = PARSED.findIndex((m) => m.hour > hour), b = PARSED[next] ?? PARSED.at(-1), a = PARSED[next - 1] ?? b;
    if (a === undefined || b === undefined) return;
    const t = b.hour === a.hour ? 0 : (hour - a.hour) / (b.hour - a.hour);
    for (const key of COLOR_KEYS) this.#colors[key].copy(a.colors[key]).lerp(b.colors[key], t);
    this.night = 1 - smoothstep(hour, 5, 6.6) + smoothstep(hour, 18.9, 20.4);

    // El sol sale por el este (+x) y cruza por el norte del lago; de noche la luna recorre el mismo arco
    const day = hour >= 5.6 && hour < 19.6;
    const arc = day ? (hour - 5.6) / 14 : ((hour + 24 - 19.6) % 24) / 10;
    const angle = arc * Math.PI;
    this.sunDirection.set(Math.cos(angle), Math.max(0.09, Math.sin(angle) * 0.88), -0.5 + 0.15 * Math.sin(angle)).normalize();

    const greyness = this.#dim * (1 - 0.75 * this.night), dark = lerp(1, 0.72, greyness);
    for (const key of ["skyLow", "skyMid", "skyHigh", "fog"] as const) this.#colors[key].lerp(OVERCAST, greyness * (key === "skyHigh" ? 0.65 : 0.72)).multiplyScalar(dark);
    const horizon = smoothstep(Math.abs(hour - 5.6), 0, 0.35) * smoothstep(Math.abs(hour - 19.6), 0, 0.35);
    const power = lerp(a.power, b.power, t) * (1 - this.#dim * 0.86) * horizon;
    this.sun.color.copy(this.#colors.sun);
    this.sun.intensity = power;
    this.sunColor.copy(this.#colors.sun).multiplyScalar(power * 0.32);
    this.#hemi.color.copy(this.#colors.ambient);
    this.#hemi.groundColor.copy(this.#colors.ground);
    this.#hemi.intensity = lerp(a.fill, b.fill, t) * (1 + 0.25 * greyness) + this.#flash * 3;
    this.ambient.copy(this.#colors.ambient).multiplyScalar(this.#hemi.intensity * 0.55);
    this.#bounce.color.copy(this.#colors.ambient).lerp(this.#colors.sun, 0.35);
    this.#bounce.intensity = this.#hemi.intensity * 0.42;
    this.fog.color.copy(this.#colors.fog);
    // Al amanecer queda bruma baja sobre el valle
    this.fog.density = this.#density * (1 + 0.55 * smoothstep(hour, 4.8, 6) * (1 - smoothstep(hour, 6.8, 8.6)));
    surface.uSkyLow.value.copy(this.#colors.skyLow);
    surface.uSkyHigh.value.copy(this.#colors.skyHigh);
    surface.uEarth.value.copy(this.#colors.ground);
    // El suelo se moja en segundos y se seca despacio
    surface.uWet.value = damp(surface.uWet.value, smoothstep(this.rain, 0.1, 0.6), this.rain > 0.1 ? 0.25 : 0.04, dt);

    // La sombra sigue al jugador en pasos de un texel para que los bordes no tiemblen
    const texel = 60 / this.sun.shadow.mapSize.x * 8, x = Math.round(focus.x / texel) * texel, z = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(x, Math.round(Math.max(0, focus.y - 2) / 2) * 2, z);
    this.sun.position.copy(this.sunDirection).multiplyScalar(90).add(this.sun.target.position);
    this.#bounce.target.position.copy(this.sun.target.position);
    this.#bounce.position.set(-this.sunDirection.x, 0.45, -this.sunDirection.z).normalize().multiplyScalar(90).add(this.sun.target.position);
    this.#dome.position.copy(cameraPosition);
    const u = this.#dome.material.uniforms;
    if (u["uCover"]) u["uCover"].value = this.#cover;
    if (u["uTime"]) u["uTime"].value = time;
    if (u["uNight"]) u["uNight"].value = this.night;
    if (u["uFlash"]) u["uFlash"].value = this.#flash * 0.5;
  }
}
