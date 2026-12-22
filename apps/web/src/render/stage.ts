import { ACESFilmicToneMapping, Color, PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { DETAIL_LAYER } from "../world/vegetation.ts";
import type { Vegetation } from "../world/vegetation.ts";
import type { Sky } from "./sky.ts";
import type { Water } from "./water.ts";

export type Quality = "low" | "medium" | "high";
interface QualityLevel { readonly pixelRatio: number; readonly shadow: number; readonly grass: number; readonly reflection: number }
const LEVELS: Readonly<Record<Quality, QualityLevel>> = {
  low: { pixelRatio: 1, shadow: 1024, grass: 0.35, reflection: 0.3 },
  medium: { pixelRatio: 1.25, shadow: 2048, grass: 0.7, reflection: 0.4 },
  high: { pixelRatio: 1.75, shadow: 3072, grass: 1, reflection: 0.5 },
};
const MIN_SCALE = 0.6;

/** Dueño del lienzo: tamaño, calidad y orden de dibujo. */
export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(50, 1, 0.1, 900);
  #quality: Quality = "high";
  /** Baja la resolución si el equipo no alcanza 50 fps y la recupera cuando le sobra. */
  #scale = 1;
  #slow = 0;
  #fast = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.scene.background = new Color("#cfc3ac");
    this.camera.layers.enable(DETAIL_LAYER);
    this.resize();
    window.addEventListener("resize", () => { this.resize(); });
  }

  resize(): void {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, LEVELS[this.#quality].pixelRatio) * this.#scale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setQuality(quality: Quality, sky: Sky, water: Water, vegetation: Vegetation): void {
    const level = LEVELS[quality];
    this.#quality = quality;
    this.#scale = 1;
    sky.sun.shadow.mapSize.setScalar(level.shadow);
    sky.sun.shadow.map?.dispose();
    sky.sun.shadow.map = null;
    vegetation.setGrassDensity(level.grass);
    water.reflectionScale = level.reflection;
    this.resize();
  }

  /** `seconds` es la duración real del cuadro anterior. */
  govern(seconds: number): void {
    if (seconds > 0.25) return;
    this.#slow = seconds > 1 / 50 ? this.#slow + seconds : Math.max(0, this.#slow - seconds * 2);
    this.#fast = seconds < 1 / 57 ? this.#fast + seconds : 0;
    if (this.#slow > 1.5 && this.#scale > MIN_SCALE) this.#rescale(-0.12);
    else if (this.#fast > 12 && this.#scale < 1) this.#rescale(0.06);
  }

  #rescale(delta: number): void {
    this.#scale = Math.min(1, Math.max(MIN_SCALE, this.#scale + delta));
    this.#slow = this.#fast = 0;
    this.resize();
  }

  render(water: Water): void {
    this.renderer.info.reset();
    this.camera.updateMatrixWorld();
    water.renderReflection(this.renderer, this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
  }
}
