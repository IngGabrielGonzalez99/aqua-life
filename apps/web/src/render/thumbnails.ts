import { Box3, DirectionalLight, Group, HemisphereLight, OrthographicCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderTarget } from "three";
import type { Object3D, WebGLRenderer } from "three";
import type { ProductForm } from "@aqua/content";
import { items, legends, market, species, vehicles } from "@aqua/content";
import { vehicleModel } from "../vehicles/models.ts";
import { backpackModel } from "../character/character.ts";
import { Rod } from "../character/rod.ts";
import { createFish } from "../fishing/fish-model.ts";
import { aeratorModel, coldRoomModel, crateGeometry, feederModel, kitModel, plantModel, sackGeometry, siloModel } from "../world/farm-models.ts";
import { smokehouseModel } from "../world/sierra-models.ts";
import { box, cylinder, solid } from "./geometry.ts";
import { PAL } from "./palette.ts";

const W = 288, H = 168;

function itemModel(id: string): Object3D {
  if (id.startsWith("rod_")) {
    const rod = new Rod(), group = new Group();
    rod.setModel(id);
    rod.group.scale.set(3.2, 3.2, 1);
    rod.group.rotation.set(0, Math.PI / 2, 0);
    group.add(rod.group);
    group.rotation.z = 0.35;
    return group;
  }
  const tilt = (model: Object3D, x = 0.3, y = -0.6): Object3D => { model.rotation.set(x, y, 0); return new Group().add(model); };
  if (id === "test_kit") return tilt(kitModel(), 0.35, -0.35);
  if (id === "aerator") return tilt(aeratorModel().group);
  if (id === "feeder") return tilt(feederModel().group, 0.12, -0.4);
  if (id === "feed_sack") return tilt(solid([sackGeometry()]), 0.55, -0.35);
  if (id === "pack_large") { const pack = backpackModel(true); pack.rotation.set(0.15, Math.PI - 0.6, 0); return pack; }
  const jar = [cylinder(0.3, 0.27, 0.42, 14, [0, 0, 0], PAL.metal), cylinder(0.31, 0.31, 0.05, 14, [0, 0.2, 0], PAL.wood)];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, r = 0.25 * Math.sqrt(i / 26), y = 0.25 + (1 - r / 0.25) * 0.09;
    if (id === "bait_corn") jar.push(box([0.07, 0.055, 0.06], [Math.cos(a) * r, y, Math.sin(a) * r], PAL.straw, [a, a, 0]));
    else if (id === "bait_worm") jar.push(cylinder(0.022, 0.022, 0.17, 6, [Math.cos(a) * r, y, Math.sin(a) * r], PAL.roof, [1.3, a, i]));
  }
  if (id === "bait_lure") return solid([cylinder(0.02, 0.13, 0.25, 8, [-0.3, 0, 0], PAL.metal, [0, 0, 1.57]), cylinder(0.13, 0.1, 0.35, 8, [0, 0, 0], PAL.metal, [0, 0, 1.57]), cylinder(0.1, 0.03, 0.22, 8, [0.28, 0, 0], PAL.red, [0, 0, 1.57]), cylinder(0.012, 0.012, 0.22, 5, [0.05, -0.18, 0], PAL.rockDark), cylinder(0.012, 0.012, 0.14, 5, [0.1, -0.27, 0], PAL.rockDark, [0, 0, 1.1]), cylinder(0.035, 0.035, 0.27, 6, [0, 0.03, 0.1], PAL.teal, [0, 0, 1.57])]);
  const group = new Group().add(solid(jar));
  group.rotation.x = 0.45;
  return group;
}

/** Presentaciones que salen de las salas de proceso y del camión de peces vivos. */
const goods = (): string[] => [...market.upgrades.flatMap((u) => u.process?.species.map((id) => `${id}:${u.process?.form ?? ""}`) ?? []), ...species.filter((s) => s.farm).map((s) => `${s.id}:live`)];

/** Retratos de peces y artículos hechos con los mismos modelos del juego. */
export function renderThumbnails(renderer: WebGLRenderer): ReadonlyMap<string, string> {
  const scene = new Scene(), sun = new DirectionalLight("#fff0d8", 3.4), target = new WebGLRenderTarget(W, H, { samples: 4, colorSpace: SRGBColorSpace });
  sun.position.set(-2, 4, 5);
  scene.add(new HemisphereLight("#dfe8ea", "#8f7d60", 2), sun);
  const canvas = document.createElement("canvas"), context = canvas.getContext("2d"), pixels = new Uint8Array(W * H * 4), out = new Map<string, string>();
  canvas.width = W;
  canvas.height = H;
  if (context === null) return out;
  const models: [string, Object3D][] = [...[...species, ...legends].map((s): [string, Object3D] => { const fish = createFish(s.id, 1); fish.rotation.y = -0.28; return [s.id, fish]; }), ...items.map((item): [string, Object3D] => [item.id, itemModel(item.id)]), ["feed_sack", itemModel("feed_sack")], ...([["coldroom", coldRoomModel()], ["silo", siloModel()], ["sierra_cold", coldRoomModel()], ["plant", plantModel()], ["smokehouse", smokehouseModel()]] as const).map(([id, model]): [string, Object3D] => { model.rotation.set(0.16, -0.5, 0); return [id, new Group().add(model)]; }), ...goods().map((key): [string, Object3D] => { const [id = "", form] = key.split(":"), crate = solid([crateGeometry(id, form as ProductForm)]); crate.rotation.set(0.62, -0.45, 0); return [key, new Group().add(crate)]; }), ...vehicles.map(({ id }): [string, Object3D] => { const { root } = vehicleModel(id); root.rotation.set(0.2, 0.95, 0); return [id, new Group().add(root)]; })];
  for (const [id, model] of models) {
    scene.add(model);
    model.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(model, true), size = bounds.getSize(new Vector3()), center = bounds.getCenter(new Vector3());
    const half = Math.max(size.y / 2, (size.x / 2) * (H / W)) * 1.1, camera = new OrthographicCamera((-half * W) / H, (half * W) / H, half, -half, 0.1, 20);
    camera.position.set(center.x, center.y, center.z + 10);
    renderer.setRenderTarget(target);
    renderer.setClearColor("#000000", 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
    const image = context.createImageData(W, H);
    for (let y = 0; y < H; y++) image.data.set(pixels.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    context.putImageData(image, 0, 0);
    out.set(id, canvas.toDataURL("image/png"));
    model.removeFromParent();
  }
  renderer.setRenderTarget(null);
  target.dispose();
  return out;
}
