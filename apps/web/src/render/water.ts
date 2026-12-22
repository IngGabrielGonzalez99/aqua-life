import { Color, DataTexture, FloatType, HalfFloatType, Mesh, NearestFilter, PerspectiveCamera, Plane, PlaneGeometry, RedFormat, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget } from "three";
import type { FogExp2, Scene, WebGLRenderer } from "three";
import { DETAIL_LAYER } from "../world/vegetation.ts";
import { groundHeight, LAKE, WATER_LEVEL } from "../world/heightfield.ts";

const SIZE = 82, GRID = 256, MAX_RIPPLES = 8;

const vertexShader = "varying vec3 vWorld; void main(){ vec4 p = modelMatrix * vec4(position, 1.); vWorld = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }";
const fragmentShader = /* glsl */ `
  uniform sampler2D uReflection, uDepth;
  uniform vec3 uSun, uSunColor, uAmbient, uFogColor, uOrigin;
  uniform vec2 uResolution;
  uniform vec4 uRipples[${MAX_RIPPLES}];
  uniform float uTime, uFog, uWind, uRain;
  varying vec3 vWorld;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float waves(vec2 p){
    float h = noise(p*vec2(.55,1.2) + uTime*vec2(.18,.32))*.58 + noise(p*vec2(1.7,3.1) - uTime*vec2(.25,-.42))*.27 + noise(p*vec2(4.,7.) + uTime*vec2(.6,.5))*.15;
    h *= .6 + .7*uWind;
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      vec4 r = uRipples[i]; float age = uTime - r.z; if (age < 0. || age > 2.6) continue;
      float d = length(p - r.xy), front = age*1.5; h += r.w * sin((d-front)*13.) * exp(-abs(d-front)*3.2) * exp(-age*1.5) * .55;
    }
    if (uRain > .01) { vec2 c = floor(p*2.2), f = fract(p*2.2)-.5; float seed = hash(c), t = fract(uTime*1.1+seed), d = length(f-(vec2(seed,hash(c+9.))-.5)*.5); h += uRain*sin((d-t*.5)*46.)*exp(-abs(d-t*.5)*16.)*(1.-t)*.35; }
    return h;
  }
  float depthAt(vec2 p){ vec2 u = (p-uOrigin.xy)/uOrigin.z*${GRID}. - .5, i = floor(u), f = fract(u); vec2 g = vec2(${GRID}.);
    return mix(mix(texture2D(uDepth,(i+.5)/g).r, texture2D(uDepth,(i+vec2(1.5,.5))/g).r, f.x), mix(texture2D(uDepth,(i+vec2(.5,1.5))/g).r, texture2D(uDepth,(i+1.5)/g).r, f.x), f.y); }
  void main(){
    const float e = .07; float h = waves(vWorld.xz);
    vec2 slope = vec2(h - waves(vWorld.xz+vec2(e,0.)), h - waves(vWorld.xz+vec2(0.,e))) / e * .05;
    float dist = length(cameraPosition - vWorld); slope *= mix(1., .35, smoothstep(12., 70., dist));
    vec3 n = normalize(vec3(slope.x, 1., slope.y)), v = normalize(cameraPosition - vWorld);
    float fresnel = .03 + .97*pow(1. - max(dot(normalize(vec3(n.x*.6,1.,n.z*.6)), v), 0.), 4.2);
    vec2 uv = gl_FragCoord.xy/uResolution;
    vec3 reflection = texture2D(uReflection, vec2(uv.x, 1.-uv.y) + slope*vec2(.32,.5)).rgb;
    float depth = max(0., -depthAt(vWorld.xz));
    vec3 light = uAmbient + uSunColor*max(uSun.y,0.)*.35;
    vec3 body = mix(vec3(.30,.42,.27), vec3(.030,.135,.135), smoothstep(.1,2.1,depth)) * light;
    vec3 color = mix(body, reflection, clamp(fresnel*1.02+.05, 0., .92));
    color += uSunColor * pow(max(dot(reflect(-v, normalize(vec3(n.x*1.6,1.,n.z*1.6))), uSun), 0.), 320.) * .9 * smoothstep(-.02,.06,uSun.y);
    float shore = 1. - smoothstep(.015, .06+.05*noise(vWorld.xz*1.4+uTime*.12)+.02*sin(uTime*1.1+noise(vWorld.xz*.5)*9.), depth);
    float foam = shore*smoothstep(.25,.7,noise(vWorld.xz*2.3+uTime*.05)); color = mix(color, vec3(.85,.82,.74)*light, foam*.4);
    float fog = 1. - exp(-uFog*uFog*dist*dist); color = mix(color, uFogColor, fog);
    gl_FragColor = vec4(color, max(mix(.25,.97,smoothstep(0.,.8,depth)), foam*.5));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export interface WaterLight { readonly sunDirection: Vector3; readonly sunColor: Color; readonly ambient: Color; readonly fog: FogExp2 }

export class Water {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly #target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 2 });
  readonly #mirror = new PerspectiveCamera();
  readonly #clip = [new Plane(new Vector3(0, 1, 0), -WATER_LEVEL + 0.03)];
  readonly #ripples = Array.from({ length: MAX_RIPPLES }, () => new Vector4(0, 0, -99, 0));
  /** Lejos del lago no hace falta dibujar el reflejo. */
  mirrors = true;
  #nextRipple = 0;
  #scale = 0.5;

  constructor(scene: Scene) {
    const ox = LAKE.x - SIZE / 2, oz = LAKE.z - SIZE / 2, heights = new Float32Array(GRID * GRID);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) heights[j * GRID + i] = groundHeight(ox + ((i + 0.5) / GRID) * SIZE, oz + ((j + 0.5) / GRID) * SIZE);
    const depth = new DataTexture(heights, GRID, GRID, RedFormat, FloatType);
    depth.magFilter = depth.minFilter = NearestFilter;
    depth.needsUpdate = true;
    const material = new ShaderMaterial({
      transparent: true, vertexShader, fragmentShader,
      uniforms: {
        uReflection: { value: this.#target.texture }, uDepth: { value: depth }, uSun: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Color() }, uAmbient: { value: new Color() }, uFogColor: { value: new Color() },
        uOrigin: { value: new Vector3(ox, oz, SIZE) }, uResolution: { value: new Vector2(1, 1) }, uRipples: { value: this.#ripples }, uTime: { value: 0 }, uFog: { value: 0 }, uWind: { value: 0.5 }, uRain: { value: 0 },
      },
    });
    this.mesh = new Mesh(new PlaneGeometry(SIZE - 1, SIZE - 1).rotateX(-Math.PI / 2), material);
    this.mesh.position.set(LAKE.x, WATER_LEVEL, LAKE.z);
    scene.add(this.mesh);
    this.#mirror.layers.enable(0);
    this.#mirror.layers.disable(DETAIL_LAYER);
  }

  set reflectionScale(scale: number) { this.#scale = scale; }

  #uniform(name: string): { value: unknown } {
    const uniform = this.mesh.material.uniforms[name];
    if (uniform === undefined) throw new Error(`Falta el uniforme ${name}`);
    return uniform;
  }

  ripple(x: number, z: number, strength: number): void {
    this.#ripples[this.#nextRipple]?.set(x, z, this.#uniform("uTime").value as number, strength);
    this.#nextRipple = (this.#nextRipple + 1) % MAX_RIPPLES;
  }

  update(time: number, light: WaterLight, wind: number, rain: number): void {
    this.#uniform("uTime").value = time;
    (this.#uniform("uSun").value as Vector3).copy(light.sunDirection);
    this.#uniform("uSunColor").value = light.sunColor;
    this.#uniform("uAmbient").value = light.ambient;
    this.#uniform("uFogColor").value = light.fog.color;
    this.#uniform("uFog").value = light.fog.density;
    this.#uniform("uWind").value = wind;
    this.#uniform("uRain").value = rain;
  }

  /** Dibuja la escena vista desde debajo del agua. La imagen conserva la x en pantalla e invierte la y. */
  renderReflection(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {
    if (!this.mirrors) return;
    const size = renderer.getDrawingBufferSize(this.#uniform("uResolution").value as Vector2);
    const w = Math.max(2, Math.round(size.x * this.#scale)), h = Math.max(2, Math.round(size.y * this.#scale));
    if (this.#target.width !== w || this.#target.height !== h) this.#target.setSize(w, h);
    const { position } = camera, look = camera.getWorldDirection(new Vector3()), m = this.#mirror;
    m.position.set(position.x, 2 * WATER_LEVEL - position.y, position.z);
    m.lookAt(position.x + look.x, m.position.y - look.y, position.z + look.z);
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    const autoUpdate = renderer.shadowMap.autoUpdate;
    this.mesh.visible = false;
    renderer.clippingPlanes = this.#clip;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.#target);
    renderer.clear();
    renderer.render(scene, m);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = autoUpdate;
    renderer.clippingPlanes = [];
    this.mesh.visible = true;
  }
}
