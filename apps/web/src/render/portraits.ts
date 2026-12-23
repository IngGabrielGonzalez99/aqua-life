import { DirectionalLight, HemisphereLight, OrthographicCamera, Scene, SRGBColorSpace, WebGLRenderTarget } from "three";
import type { WebGLRenderer } from "three";
import type { CandidateView } from "@aqua/sim";
import type { Detail, Outfit } from "../character/body.ts";
import { Character } from "../character/character.ts";
import { crewOutfit } from "../crew/looks.ts";

/** Encuadres: medio alto de la foto y altura del centro, en metros. */
const CROPS = { bust: [0.33, 1.56], face: [0.2, 1.665], torso: [0.41, 1.22], legs: [0.56, 0.52], feet: [0.17, 0.13], whole: [1.0, 0.94] } as const;
export type Crop = keyof typeof CROPS;
export interface Shot { readonly crop: Crop; readonly yaw: number; readonly detail?: Detail }

/** Saca fotos con fondo transparente de una persona, con el mismo cuerpo que se ve en el juego. */
export class Photographer {
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  readonly #target: WebGLRenderTarget;
  readonly #canvas = document.createElement("canvas");
  readonly #pixels: Uint8Array;

  constructor(renderer: WebGLRenderer, width: number, height: number) {
    this.#renderer = renderer;
    this.#target = new WebGLRenderTarget(width, height, { samples: 4, colorSpace: SRGBColorSpace });
    this.#pixels = new Uint8Array(width * height * 4);
    this.#canvas.width = width; this.#canvas.height = height;
    const sun = new DirectionalLight("#fff0d8", 3.2);
    sun.position.set(-2.4, 3, 5);
    this.#scene.add(new HemisphereLight("#dfe8ea", "#8f7d60", 2.1), sun);
  }

  shoot(outfit: Outfit, { crop, yaw, detail = "fine" }: Shot): string {
    const { width, height } = this.#canvas, context = this.#canvas.getContext("2d"), [half, middle] = CROPS[crop], renderer = this.#renderer, body = new Character(outfit, { detail, still: true }), before = renderer.getRenderTarget();
    if (context === null) return "";
    body.root.rotation.y = yaw;
    this.#scene.add(body.root);
    for (let i = 0; i < 4; i++) body.update(0.2, { speed: 0, stance: "free", effort: 0, pulling: false, lineDirection: null, floorAt: () => 0 });
    body.lookAhead();
    Object.assign(this.#camera, { left: (-half * width) / height, right: (half * width) / height, top: half, bottom: -half });
    this.#camera.updateProjectionMatrix();
    this.#camera.position.set(0, middle, 8);
    renderer.setRenderTarget(this.#target);
    renderer.setClearColor("#000000", 0);
    renderer.clear();
    renderer.render(this.#scene, this.#camera);
    renderer.readRenderTargetPixels(this.#target, 0, 0, width, height, this.#pixels);
    renderer.setRenderTarget(before);
    const image = context.createImageData(width, height), line = width * 4;
    for (let y = 0; y < height; y++) image.data.set(this.#pixels.subarray((height - 1 - y) * line, (height - y) * line), y * line);
    context.putImageData(image, 0, 0);
    body.root.removeFromParent();
    body.dispose();
    return this.#canvas.toDataURL("image/png");
  }
}

/** Retratos del personal. Se toman una vez y se guardan. */
export function portraitStudio(renderer: WebGLRenderer): (who: CandidateView) => string {
  const cache = new Map<string, string>(), photographer = new Photographer(renderer, 200, 220);
  return (who) => {
    const key = `${who.role}|${who.look}|${who.bun}`, ready = cache.get(key) ?? photographer.shoot(crewOutfit(who), { crop: "bust", yaw: 0.42 - ((who.look % 5) / 5) * 0.84 });
    cache.set(key, ready);
    return ready;
  };
}
