import { BufferAttribute, CircleGeometry, Color, Mesh, PlaneGeometry, ShaderMaterial, Vector3, Vector4 } from "three";
import type { BufferGeometry } from "three";
import type { WaterLight } from "../render/water.ts";
import { siteShape } from "./heightfield.ts";
import type { Site } from "./heightfield.ts";

const RIPPLES = 6, SKY_TINT = new Color(0.8, 1.15, 1.35);
const vertexShader = "attribute float shape; varying vec3 vWorld; varying float vShape; void main(){ vec4 p = modelMatrix * vec4(position, 1.); vWorld = p.xyz; vShape = shape; gl_Position = projectionMatrix * viewMatrix * p; }";
const fragmentShader = /* glsl */ `
  uniform vec3 uSun, uSunColor, uAmbient, uFogColor, uSky;
  uniform vec4 uRipples[${RIPPLES}];
  uniform float uTime, uFog, uWind, uRain, uDirt, uFill, uMurk;
  varying vec3 vWorld; varying float vShape;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float waves(vec2 p){
    float h = (noise(p*vec2(1.3,2.1) + uTime*vec2(.2,.3))*.6 + noise(p*4.3 - uTime*vec2(.35,-.3))*.25) * (.35 + .5*uWind);
    for (int i = 0; i < ${RIPPLES}; i++) { vec4 r = uRipples[i]; float age = uTime - r.z; if (age < 0. || age > 2.4) continue; float d = length(p - r.xy), front = age*1.1; h += r.w * sin((d-front)*17.) * exp(-abs(d-front)*4.) * exp(-age*1.7) * .5; }
    if (uRain > .01) { vec2 c = floor(p*2.4), f = fract(p*2.4)-.5; float s = hash(c), t = fract(uTime*1.1+s), d = length(f-(vec2(s,hash(c+9.))-.5)*.5); h += uRain*sin((d-t*.5)*46.)*exp(-abs(d-t*.5)*16.)*(1.-t)*.35; }
    return h;
  }
  void main(){
    const float e = .06; float h = waves(vWorld.xz);
    vec2 slope = vec2(h - waves(vWorld.xz+vec2(e,0.)), h - waves(vWorld.xz+vec2(0.,e))) / e * .055;
    vec3 n = normalize(vec3(slope.x, 1., slope.y)), v = normalize(cameraPosition - vWorld);
    float fresnel = .02 + .75*pow(1. - max(dot(n, v), 0.), 4.6), depth = smoothstep(uFill, uFill - .6, vShape);
    vec3 light = uAmbient + uSunColor*max(uSun.y,0.)*.35;
    // El color cuenta el estado: verde azulado limpio, verde de algas y al final café espeso
    vec3 clean = vec3(.035,.30,.29), algae = vec3(.17,.31,.035), foul = vec3(.21,.13,.035);
    vec3 body = mix(mix(clean, algae, smoothstep(.12,.42,uDirt)), foul, smoothstep(.45,.85,uDirt)) * light * (1.25 - .55*depth);
    float scum = smoothstep(.35,.8,uDirt) * smoothstep(.52,.72,noise(vWorld.xz*1.6 + uTime*.03)+.18*noise(vWorld.xz*9.));
    vec3 color = mix(body, uSky, clamp(fresnel, 0., .8));
    color += uSunColor * pow(max(dot(reflect(-v, normalize(vec3(n.x*1.7,1.,n.z*1.7))), uSun), 0.), 260.) * .8 * smoothstep(-.02,.06,uSun.y);
    color = mix(color, vec3(.33,.36,.14)*light, scum*.55);
    float dist = length(cameraPosition - vWorld), fog = 1. - exp(-uFog*uFog*dist*dist);
    float murk = mix(uMurk, .95, smoothstep(.02,.6,uDirt));
    gl_FragColor = vec4(mix(color, uFogColor, fog), clamp(mix(.2, murk, depth) + fresnel*.7 + scum*.4, 0., .97) * smoothstep(uFill, uFill - .03, vShape));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Agua de un estanque: su color y su transparencia dicen qué tan limpia está. */
export class PondWater {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #ripples = Array.from({ length: RIPPLES }, () => new Vector4(0, 0, -99, 0));
  readonly #uniforms = {
    uSun: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Color() }, uAmbient: { value: new Color() }, uFogColor: { value: new Color() }, uSky: { value: new Color() }, uRipples: { value: this.#ripples },
    uTime: { value: 0 }, uFog: { value: 0 }, uWind: { value: 0.4 }, uRain: { value: 0 }, uDirt: { value: 0 }, uFill: { value: 1 }, uMurk: { value: 0.52 },
  };
  #next = 0;

  /** `murk`: cuánto tapa el fondo el agua limpia en lo hondo. */
  constructor(site: Site, shapeAt = (x: number, z: number): number => siteShape(site, x, z), murk = 0.52) {
    this.#uniforms.uMurk.value = murk;
    // En un canal el agua es pareja: no hay orilla que se aclare
    const g: BufferGeometry = site.canal ? new PlaneGeometry(site.rx * 2, site.rz * 2, 10, 3).rotateX(-Math.PI / 2) : new CircleGeometry(1.12, 48).rotateX(-Math.PI / 2).scale(site.rx, 1, site.rz), p = g.getAttribute("position"), count = p.count;
    const values = new Float32Array(count);
    for (let i = 0; i < count; i++) values[i] = site.canal ? 0.72 : shapeAt(site.x + p.getX(i), site.z + p.getZ(i));
    g.setAttribute("shape", new BufferAttribute(values, 1));
    this.mesh = new Mesh(g, new ShaderMaterial({ transparent: true, depthWrite: false, vertexShader, fragmentShader, uniforms: this.#uniforms }));
    this.mesh.renderOrder = 1;
  }

  ripple(x: number, z: number, strength: number): void {
    this.#ripples[this.#next]?.set(x, z, this.#uniforms.uTime.value, strength);
    this.#next = (this.#next + 1) % RIPPLES;
  }

  /** `fill` va de 0, vacío, a 1, lleno. */
  update(time: number, light: WaterLight, wind: number, rain: number, dirt: number, fill: number): void {
    const u = this.#uniforms;
    u.uTime.value = time;
    u.uSun.value.copy(light.sunDirection);
    u.uSunColor.value.copy(light.sunColor);
    u.uAmbient.value.copy(light.ambient);
    u.uFogColor.value.copy(light.fog.color);
    // Reflejo barato: el cielo de arriba es más azul que la bruma del horizonte
    u.uSky.value.copy(light.ambient).multiply(SKY_TINT).lerp(light.fog.color, 0.3);
    u.uFog.value = light.fog.density;
    u.uWind.value = wind;
    u.uRain.value = rain;
    u.uDirt.value = dirt;
    u.uFill.value = fill;
  }
}
