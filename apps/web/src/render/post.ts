import { BufferGeometry, Float32BufferAttribute, HalfFloatType, Mesh, OrthographicCamera, ShaderMaterial, Vector2, WebGLRenderTarget } from "three";
import type { IUniform, PerspectiveCamera, Scene, Texture, WebGLRenderer } from "three";

const vertexShader = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";
/** Primer paso: reduce y se queda con lo que brilla. El límite evita que un solo pixel muy intenso parpadee. */
const brightShader = /* glsl */ `uniform sampler2D uFrom; uniform vec2 uStep; varying vec2 vUv;
  vec3 tap(vec2 o){ return min(texture2D(uFrom, vUv + o * uStep).rgb, vec3(12.)); }
  void main(){ vec3 c = (tap(vec2(-1.,-1.)) + tap(vec2(1.,-1.)) + tap(vec2(-1.,1.)) + tap(vec2(1.,1.))) * .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.95, 2.2, l), 1.); }`;
const blurShader = /* glsl */ `uniform sampler2D uFrom; uniform vec2 uStep; varying vec2 vUv;
  void main(){ gl_FragColor = vec4(texture2D(uFrom, vUv).rgb * .227 + (texture2D(uFrom, vUv + uStep * 1.385).rgb + texture2D(uFrom, vUv - uStep * 1.385).rgb) * .316 + (texture2D(uFrom, vUv + uStep * 3.231).rgb + texture2D(uFrom, vUv - uStep * 3.231).rgb) * .0703, 1.); }`;
/** Último paso: suma el resplandor, revela la imagen y la gradúa. El grano mínimo evita bandas en el cielo. */
const finalShader = /* glsl */ `uniform sampler2D uFrom, uNearGlow, uFarGlow; uniform float uGlow, uVignette, uWarmth; varying vec2 vUv;
  void main(){
    vec3 c = texture2D(uFrom, vUv).rgb;
    #ifdef GLOW
      c += (texture2D(uNearGlow, vUv).rgb * .55 + texture2D(uFarGlow, vUv).rgb * .75) * uGlow;
    #endif
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    vec3 g = gl_FragColor.rgb; float l = dot(g, vec3(.299, .587, .114));
    g = mix(vec3(l), g, 1.07); g += (1. - l) * (1. - l) * vec3(.006, .012, .022); g *= mix(vec3(1.), vec3(1.025, 1.004, .97), l * uWarmth);
    vec2 d = vUv - .5; g *= 1. - uVignette * smoothstep(.22, .85, dot(d, d) * 1.9);
    gl_FragColor.rgb = g + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  }`;

/** Dibuja la escena en alta gama de luz y la pasa por resplandor, revelado y color. Un solo camino para todas las calidades. */
export class Post {
  readonly #scene = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
  readonly #near = [0, 1].map(() => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false }));
  readonly #far = [0, 1].map(() => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false }));
  readonly #quad: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #lens = new OrthographicCamera();
  readonly #bright = pass(brightShader);
  readonly #blur = pass(blurShader);
  readonly #final = pass(finalShader, { uNearGlow: { value: null }, uFarGlow: { value: null }, uGlow: { value: 0.5 }, uVignette: { value: 0.2 }, uWarmth: { value: 1 } });
  #glow = true;

  constructor() {
    // Un triángulo que cubre la pantalla: sin la costura de dos
    const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute("uv", new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.#quad = new Mesh(g, this.#final);
    this.#quad.frustumCulled = false;
    this.setGlow(true);
  }

  setGlow(on: boolean): void {
    this.#glow = on;
    this.#final.defines = on ? { GLOW: "" } : {};
    this.#final.needsUpdate = true;
  }
  set samples(count: number) { if (this.#scene.samples !== count) { this.#scene.samples = count; this.#scene.dispose(); } }

  resize(width: number, height: number): void {
    this.#scene.setSize(width, height);
    for (const [targets, share] of [[this.#near, 4], [this.#far, 14]] as const) for (const t of targets) t.setSize(Math.max(2, Math.round(width / share)), Math.max(2, Math.round(height / share)));
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, night: number): void {
    renderer.setRenderTarget(this.#scene);
    renderer.render(scene, camera);
    if (this.#glow) {
      const [near, nearB] = this.#near, [far, farB] = this.#far;
      if (near && nearB && far && farB) {
        this.#draw(renderer, this.#bright, this.#scene.texture, near, 1, 1, this.#scene);
        this.#draw(renderer, this.#blur, near.texture, nearB, 1, 0, near);
        this.#draw(renderer, this.#blur, nearB.texture, near, 0, 1, near);
        this.#draw(renderer, this.#blur, near.texture, farB, 1, 0, far);
        this.#draw(renderer, this.#blur, farB.texture, far, 0, 1, far);
        set(this.#final, "uNearGlow", near.texture);
        set(this.#final, "uFarGlow", far.texture);
      }
    }
    set(this.#final, "uGlow", 0.42 + 0.3 * night);
    set(this.#final, "uWarmth", 1 - night);
    this.#draw(renderer, this.#final, this.#scene.texture, null, 0, 0, this.#scene);
  }

  /** Se compila con el mismo destino con que se dibuja: el programa depende de él. */
  async compile(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): Promise<void> {
    renderer.setRenderTarget(this.#scene);
    // Sin compilación en paralelo no hay a quién esperar: se prepara de una vez
    const ready = renderer.extensions.has("KHR_parallel_shader_compile") ? renderer.compileAsync(scene, camera) : renderer.compile(scene, camera);
    renderer.setRenderTarget(null);
    await ready;
  }

  #draw(renderer: WebGLRenderer, material: ShaderMaterial, from: Texture, to: WebGLRenderTarget | null, dx: number, dy: number, size: WebGLRenderTarget): void {
    set(material, "uFrom", from);
    (material.uniforms["uStep"]?.value as Vector2).set(dx / size.width, dy / size.height);
    this.#quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.#quad, this.#lens);
  }
}

function pass(fragmentShader: string, extra: Record<string, IUniform> = {}): ShaderMaterial {
  return new ShaderMaterial({ vertexShader, fragmentShader, depthTest: false, depthWrite: false, uniforms: { uFrom: { value: null }, uStep: { value: new Vector2() }, ...extra } });
}
function set(material: ShaderMaterial, name: string, value: unknown): void { const u = material.uniforms[name]; if (u) u.value = value; }
