import { DirectionalLight, HemisphereLight, OrthographicCamera, Scene, SRGBColorSpace, WebGLRenderTarget } from "three";
import type { WebGLRenderer } from "three";
import type { CandidateView } from "@aqua/sim";
import { Character } from "../character/character.ts";
import { outfitOf } from "../crew/looks.ts";

const W = 200, H = 220, HALF = 0.33, MIDDLE = 1.56;

/** Retratos del personal con el mismo cuerpo que se ve en la granja. Se dibujan una vez y se guardan. */
export function portraitStudio(renderer: WebGLRenderer): (who: CandidateView) => string {
  const cache = new Map<string, string>();
  return (who) => {
    const key = `${who.role}|${who.look}|${who.bun}`, ready = cache.get(key);
    if (ready !== undefined) return ready;
    const scene = new Scene(), sun = new DirectionalLight("#fff0d8", 3.2), target = new WebGLRenderTarget(W, H, { samples: 4, colorSpace: SRGBColorSpace }), body = new Character(outfitOf(who), false);
    sun.position.set(-2.4, 3, 5);
    scene.add(new HemisphereLight("#dfe8ea", "#8f7d60", 2.1), sun, body.root);
    body.root.rotation.y = 0.42 - ((who.look % 5) / 5) * 0.84;
    for (let i = 0; i < 4; i++) body.update(0.2, { speed: 0, stance: "free", effort: 0, pulling: false, lineDirection: null, floorAt: () => 0 });
    const camera = new OrthographicCamera((-HALF * W) / H, (HALF * W) / H, HALF, -HALF, 0.1, 20), pixels = new Uint8Array(W * H * 4), canvas = document.createElement("canvas"), context = canvas.getContext("2d"), before = renderer.getRenderTarget();
    camera.position.set(0, MIDDLE, 8);
    canvas.width = W; canvas.height = H;
    if (context === null) return "";
    renderer.setRenderTarget(target);
    renderer.setClearColor("#000000", 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
    renderer.setRenderTarget(before);
    const image = context.createImageData(W, H);
    for (let y = 0; y < H; y++) image.data.set(pixels.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    context.putImageData(image, 0, 0);
    target.dispose();
    const url = canvas.toDataURL("image/png");
    cache.set(key, url);
    return url;
  };
}
