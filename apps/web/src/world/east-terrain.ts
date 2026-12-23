import { BufferAttribute, BufferGeometry, Color, DoubleSide, MathUtils, Mesh, MeshStandardMaterial, ShaderMaterial, Vector3 } from "three";
import type { Object3D , Group} from "three";
import { rand } from "../render/geometry.ts";
import { PAL } from "../render/palette.ts";
import { finish } from "../render/surface.ts";
import type { WaterLight } from "../render/water.ts";
import { fbm, groundHeight } from "./heightfield.ts";
import { SPUR_HALF, spurAt } from "./route.ts";
import { sierraEdge } from "./sierra-layout.ts";
import { alongRoad, CITY, cityDistance, inCity, PAVED_FROM, RIVER, riverDistance, riverX, ROAD_HALF, ROAD_LENGTH, roadAt, STREETS } from "./route.ts";

const { smoothstep } = MathUtils;
/** Paso de la malla fina junto al camino y ancho que cubre. */
const FINE = 3.6, REACH = 56, CHUNK = 26;
export const ASPHALT = new Color("#54534f"), GRAVEL = new Color("#94836a"), STONE = new Color("#8d857a"), TILE = new Color("#b59f82"), LINE = new Color("#d9d2bf"), YELLOW = new Color("#d3a23c");

/** Acumula triángulos planos con color por cara. */
export class Facets {
  readonly #position: number[] = [];
  readonly #color: number[] = [];
  triangle(a: readonly number[], b: readonly number[], c: readonly number[], color: Color): void { this.#position.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.#color.push(color.r, color.g, color.b); }
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], color: Color): void { this.triangle(a, b, c, color); this.triangle(a, c, d, color); }
  get empty(): boolean { return this.#position.length === 0; }
  build(): BufferGeometry {
    const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(this.#position), 3)).setAttribute("color", new BufferAttribute(new Float32Array(this.#color), 3));
    g.computeVertexNormals();
    return g;
  }
}
export const groundMaterial = finish(new MeshStandardMaterial({ vertexColors: true }), "ground");
export const pavementMaterial = finish(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide }), "pavement");

function shade(x: number, y: number, z: number, normalY: number, c: Color): Color {
  const road = roadAt(x, z), river = riverDistance(x, z);
  c.copy(PAL.grassB).lerp(PAL.grassA, smoothstep(fbm(x * 0.1, z * 0.1), 0.3, 0.65)).lerp(PAL.grassDry, smoothstep(fbm(x * 0.045 + 40, z * 0.045), 0.42, 0.72) * 0.8);
  c.lerp(PAL.pine, smoothstep(road.d, 34, 54) * smoothstep(cityDistance(x, z), 6, 24) * 0.55);
  c.lerp(PAL.rock, smoothstep(0.9 - normalY, 0, 0.12) * 0.85);
  c.lerp(GRAVEL, 0.9 * (1 - smoothstep(road.d + (fbm(x * 0.8, z * 0.8) - 0.5) * 1.1, 3.6, 5.4)));
  if (z > 36 && x > 230) c.lerp(GRAVEL, 0.85 * (1 - smoothstep(spurAt(x, z).d + (fbm(x * 0.8, z * 0.8) - 0.5) * 1.2, SPUR_HALF - 0.4, SPUR_HALF + 1.6)));
  c.lerp(PAL.sand, (1 - smoothstep(y, RIVER.level + 0.1, RIVER.level + 1)) * (1 - smoothstep(river, 12, 20)));
  if (y < RIVER.level) c.lerp(PAL.soil, 0.6 * (1 - smoothstep(river, 10, 16)));
  if (inCity(x, z)) c.lerp(PAL.soil, 0.75);
  return c.multiplyScalar(rand(0.93, 1.07));
}

const covered = (x: number, z: number): boolean => roadAt(x, z).d < REACH || cityDistance(x, z) < 26;
/** Dónde el relieve lejano se hunde porque la malla fina ya lo cubre. */
export const coveredByFine = (x: number, z: number): boolean => x > 66 && (roadAt(x, z).d < REACH - 11 || cityDistance(x, z) < 14 || sierraEdge(x, z) < -11);

function fineGround(): BufferGeometry[] {
  const x0 = 57, z0 = -152, cols = Math.ceil((CITY.x + CITY.halfX + 28 - x0) / FINE), rows = Math.ceil(212 / FINE), px = new Float32Array((cols + 1) * (rows + 1)), pz = px.slice(), py = px.slice(), use = new Uint8Array(px.length);
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * (cols + 1) + i, x = x0 + (i + rand(-0.28, 0.28)) * FINE, z = z0 + (j + rand(-0.28, 0.28)) * FINE;
    px[k] = x; pz[k] = z; use[k] = covered(x, z) ? 1 : 0;
    if (!use[k]) continue;
    // Bajo la calzada y las calles la malla se hunde un poco para no pelear con el pavimento
    const { d, s } = roadAt(x, z), city = cityDistance(x, z);
    py[k] = groundHeight(x, z) - (s > PAVED_FROM - 6 && d < ROAD_HALF + 2 ? 0.14 : 0) - (city === 0 ? 0.35 : 0) - (x < 61 ? 0.06 : 0);
  }
  const chunks = new Map<number, Facets>(), a = new Vector3(), b = new Vector3(), n = new Vector3(), color = new Color();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = [j * (cols + 1) + i, j * (cols + 1) + i + 1, (j + 1) * (cols + 1) + i + 1, (j + 1) * (cols + 1) + i];
    if (!q.every((k) => use[k])) continue;
    const id = Math.floor(i / CHUNK), facets = chunks.get(id) ?? new Facets(), p = q.map((k) => [px[k] ?? 0, py[k] ?? 0, pz[k] ?? 0] as const);
    chunks.set(id, facets);
    for (const [u, v, w] of (i + j) % 2 ? [[0, 3, 1], [1, 3, 2]] as const : [[0, 3, 2], [0, 2, 1]] as const) {
      const A = p[u], B = p[v], C = p[w];
      if (!A || !B || !C) continue;
      n.crossVectors(a.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]), b.set(C[0] - A[0], C[1] - A[1], C[2] - A[2])).normalize();
      facets.triangle(A, B, C, shade((A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3, n.y, color));
    }
  }
  return [...chunks.values()].map((f) => f.build());
}

/** Calzada: grava, asfalto con parches y rayas. Una malla por tramo para no dibujar lo que no se ve. */
function pavement(): BufferGeometry[] {
  const out: BufferGeometry[] = [], end = ROAD_LENGTH - 27, chunk = 90;
  for (let from = PAVED_FROM; from < end; from += chunk) {
    const f = new Facets(), to = Math.min(end, from + chunk), at = (s: number, offset: number, lift: number): number[] => { const p = alongRoad(s, offset); return [p.x, p.y + lift, p.z]; };
    const strip = (a: number, b: number, o0: number, o1: number, lift: number, color: Color): void => { f.quad(at(a, o0, lift), at(a, o1, lift), at(b, o1, lift), at(b, o0, lift), color); };
    for (let s = from; s < to - 0.01; s += 2.5) {
      const e = Math.min(to, s + 2.5), fresh = smoothstep(s, PAVED_FROM, PAVED_FROM + 30);
      for (const [o0, o1] of [[ROAD_HALF, 1.7], [1.7, 0], [0, -1.7], [-1.7, -ROAD_HALF]] as const) {
        // El pavimento empieza roto: tramos de tierra que se van cerrando
        const color = rand() < fresh ? ASPHALT.clone().multiplyScalar(rand(0.9, 1.08) * (rand() < 0.05 ? 0.72 : 1)) : GRAVEL.clone().lerp(PAL.soil, rand(0.2, 0.7));
        strip(s, e, o0, o1, 0.02, color);
      }
      if (fresh > 0.7) for (const side of [1, -1]) strip(s, e, side * 3.12 + 0.06, side * 3.12 - 0.06, 0.034, LINE);
      if (fresh > 0.7 && Math.floor(s / 2.5) % 4 < 2) strip(s, e, 0.075, -0.075, 0.034, YELLOW);
    }
    out.push(f.build());
  }
  return out;
}

/** Empedrado de las calles y losetas de banquetas y plaza. */
function cityFloor(): BufferGeometry[] {
  const streets = new Facets(), walks = new Facets(), y = CITY.y, seen = (i: number, x: number, z: number): boolean => STREETS.slice(0, i).some((s) => x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1);
  STREETS.forEach((s, i) => {
    const station = i >= 4, size = station ? 2 : 1.15, nx = Math.round((s.x1 - s.x0) / size), nz = Math.round((s.z1 - s.z0) / size), dx = (s.x1 - s.x0) / nx, dz = (s.z1 - s.z0) / nz;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const x = s.x0 + a * dx, z = s.z0 + b * dz;
      if (seen(i, x + dx / 2, z + dz / 2)) continue;
      const color = (station ? ASPHALT.clone().lerp(STONE, 0.35) : STONE.clone().lerp(PAL.rockDark, rand(0, 0.35))).multiplyScalar(station ? rand(0.95, 1.05) : rand(0.8, 1.06));
      streets.quad([x, y, z], [x, y, z + dz], [x + dx, y, z + dz], [x + dx, y, z], color);
    }
    // Guarnición: el escalón de la banqueta
    const edge = (ax: number, az: number, bx: number, bz: number, ox: number, oz: number): void => {
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
      for (let k = 0; k < steps; k++) {
        const x = MathUtils.lerp(ax, bx, (k + 0.5) / steps), z = MathUtils.lerp(az, bz, (k + 0.5) / steps);
        if (roadAt(x, z).d < ROAD_HALF + 0.2 || STREETS.some((t) => t !== s && x + ox * 0.3 >= t.x0 && x + ox * 0.3 <= t.x1 && z + oz * 0.3 >= t.z0 && z + oz * 0.3 <= t.z1)) continue;
        const p = (t: number, h: number): number[] => [MathUtils.lerp(ax, bx, t), y + h, MathUtils.lerp(az, bz, t)], c = LINE.clone().multiplyScalar(rand(0.72, 0.85));
        streets.quad(p(k / steps, 0), p((k + 1) / steps, 0), p((k + 1) / steps, 0.14), p(k / steps, 0.14), c);
        const q = (t: number): number[] => { const [px = 0, py = 0, pz = 0] = p(t, 0.142); return [px + ox * 0.22, py, pz + oz * 0.22]; };
        streets.quad(p(k / steps, 0.142), p((k + 1) / steps, 0.142), q((k + 1) / steps), q(k / steps), c);
      }
    };
    edge(s.x0, s.z0, s.x1, s.z0, 0, -1); edge(s.x1, s.z1, s.x0, s.z1, 0, 1); edge(s.x0, s.z1, s.x0, s.z0, -1, 0); edge(s.x1, s.z0, s.x1, s.z1, 1, 0);
  });
  // Banquetas y plaza. Los patios quedan de tierra
  const size = 1.25, plaza = (x: number, z: number): boolean => x > 661 && x < 699 && z > -73 && z < -34;
  for (let x = CITY.x - CITY.halfX + 6; x < CITY.x + CITY.halfX - 6; x += size) for (let z = CITY.z - CITY.halfZ + 8; z < CITY.z + CITY.halfZ - 12; z += size) {
    const cx = x + size / 2, cz = z + size / 2, near = STREETS.some((s) => cx > s.x0 - 3.4 && cx < s.x1 + 3.4 && cz > s.z0 - 3.4 && cz < s.z1 + 3.4), square = plaza(cx, cz), atrium = cx > 662 && cx < 698 && cz < -79 && cz > -92;
    if ((!near && !square && !atrium) || STREETS.some((s) => cx > s.x0 && cx < s.x1 && cz > s.z0 && cz < s.z1)) continue;
    const check = (Math.floor(x / size) + Math.floor(z / size)) % 2 ? 1 : 0.9, color = (square ? TILE.clone().lerp(PAL.canvasCloth, check === 1 ? 0.12 : 0.28) : TILE.clone().lerp(STONE, 0.45)).multiplyScalar(rand(0.92, 1.04) * check), h = y + 0.13;
    walks.quad([x, h, z], [x, h, z + size], [x + size, h, z + size], [x + size, h, z], color);
  }
  return [streets.build(), walks.build()];
}

const riverVertex = "varying vec3 vWorld; varying float vAcross, vRush; attribute float across, rush; void main(){ vRush = rush; vec4 p = modelMatrix * vec4(position, 1.); vWorld = p.xyz; vAcross = across; gl_Position = projectionMatrix * viewMatrix * p; }";
const riverFragment = /* glsl */ `
  uniform vec3 uSun, uSunColor, uAmbient, uFogColor, uSky; uniform float uTime, uFog; varying vec3 vWorld; varying float vAcross, vRush;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float waves(vec2 p){ return noise(p*vec2(1.5,.55) + uTime*vec2(.1,1.1))*.6 + noise(p*vec2(3.7,1.6) + uTime*vec2(-.2,2.1))*.3; }
  void main(){
    const float e = .08; float h = waves(vWorld.xz); vec2 slope = vec2(h - waves(vWorld.xz+vec2(e,0.)), h - waves(vWorld.xz+vec2(0.,e))) / e * .06;
    vec3 n = normalize(vec3(slope.x, 1., slope.y)), v = normalize(cameraPosition - vWorld); float dist = length(cameraPosition - vWorld), edge = 1. - abs(vAcross);
    float fresnel = .03 + .8*pow(1. - max(dot(n, v), 0.), 4.4); vec3 light = uAmbient + uSunColor*max(uSun.y,0.)*.35;
    vec3 color = mix(mix(vec3(.21,.33,.22), vec3(.045,.2,.19), smoothstep(.1,.7,edge)) * light, uSky, clamp(fresnel,0.,.8));
    color += uSunColor * pow(max(dot(reflect(-v, normalize(vec3(n.x*1.7,1.,n.z*1.7))), uSun), 0.), 220.) * .8 * smoothstep(-.02,.06,uSun.y);
    float foam = smoothstep(.62,.8,noise(vWorld.xz*vec2(2.2,.8)+uTime*vec2(0.,1.3))) * (1.-smoothstep(.0,.5,edge)); color = mix(color, vec3(.85,.86,.8)*light, foam*.55);
    if (vRush > .01) { float churn = noise(vec2(vWorld.x*5.5, (vWorld.z + vWorld.y*1.6)*1.6 + uTime*(2.2+3.*vRush)))*.65 + noise(vec2(vWorld.x*11., vWorld.y*3. + vWorld.z*4. + uTime*6.))*.35; color = mix(color, vec3(.9,.94,.92)*light*1.1, smoothstep(.95-vRush*.75, 1.05-vRush*.45, churn)*.92); }
    gl_FragColor = vec4(mix(color, uFogColor, 1. - exp(-uFog*uFog*dist*dist)), mix(.35,.93,smoothstep(0.,.45,edge)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Corriente de río o arroyo. Cada punto del eje lleva su medio ancho y qué tanto espumea. */
export interface Course { readonly x: number; readonly y: number; readonly z: number; readonly half: number; readonly foam: number }
export class RiverWater {
  readonly #uniforms = { uSun: { value: new Vector3() }, uSunColor: { value: new Color() }, uAmbient: { value: new Color() }, uFogColor: { value: new Color() }, uSky: { value: new Color() }, uTime: { value: 0 }, uFog: { value: 0 } };
  readonly mesh: Mesh;
  constructor(course: readonly Course[]) {
    const position: number[] = [], across: number[] = [], foam: number[] = [], index: number[] = [];
    course.forEach((p, i) => {
      const a = course[Math.max(0, i - 1)] ?? p, b = course[Math.min(course.length - 1, i + 1)] ?? p, length = Math.hypot(b.x - a.x, b.z - a.z), nx = (b.z - a.z) / length, nz = -(b.x - a.x) / length;
      for (const k of [-1, -0.5, 0, 0.5, 1]) { position.push(p.x + nx * k * p.half, p.y, p.z + nz * k * p.half); across.push(k); foam.push(p.foam); }
    });
    for (let i = 0; i < course.length - 1; i++) for (let k = 0; k < 4; k++) { const a = i * 5 + k; index.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
    const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(position), 3)).setAttribute("across", new BufferAttribute(new Float32Array(across), 1)).setAttribute("rush", new BufferAttribute(new Float32Array(foam), 1)).setIndex(index);
    this.mesh = new Mesh(g, new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, vertexShader: riverVertex, fragmentShader: riverFragment, uniforms: this.#uniforms }));
  }
  update(time: number, light: WaterLight): void {
    const u = this.#uniforms;
    u.uTime.value = time; u.uSun.value.copy(light.sunDirection); u.uSunColor.value.copy(light.sunColor); u.uAmbient.value.copy(light.ambient); u.uFogColor.value.copy(light.fog.color); u.uFog.value = light.fog.density;
    u.uSky.value.copy(light.ambient).multiplyScalar(1.1).lerp(light.fog.color, 0.35);
  }
}

/** Piezas que solo se dibujan cuando la cámara anda cerca. */
export class Nearby {
  readonly #items: { readonly object: Object3D; readonly x: number; readonly z: number; readonly reach: number }[] = [];
  add(object: Object3D, x: number, z: number, reach: number): void { this.#items.push({ object, x, z, reach }); }
  update(camera: Vector3): void { for (const i of this.#items) i.object.visible = Math.hypot(camera.x - i.x, camera.z - i.z) < i.reach; }
}

export interface EastTerrain { update(time: number, light: WaterLight): void }

export function createEastTerrain(root: Group, nearby: Nearby): EastTerrain {
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial, margin: number): void => {
    geometry.computeBoundingSphere();
    const mesh = new Mesh(geometry, material), sphere = geometry.boundingSphere;
    mesh.receiveShadow = true;
    root.add(mesh);
    if (sphere) nearby.add(mesh, sphere.center.x, sphere.center.z, sphere.radius + margin);
  };
  for (const g of fineGround()) add(g, groundMaterial, 330);
  for (const g of pavement()) add(g, pavementMaterial, 240);
  for (const g of cityFloor()) add(g, pavementMaterial, 240);
  // Relieve lejano: continúa el del valle hacia el este
  const far = new Facets(), step = 8, x0 = 276, z0 = -330, cols = 81, rows = 100, color = new Color(), n = new Vector3(), a = new Vector3(), b = new Vector3();
  const points = Array.from({ length: (cols + 1) * (rows + 1) }, (_, k): [number, number, number] => { const x = x0 + ((k % (cols + 1)) + rand(-0.25, 0.25)) * step, z = z0 + (Math.floor(k / (cols + 1)) + rand(-0.25, 0.25)) * step; return [x, coveredByFine(x, z) ? groundHeight(x, z) - 14 : groundHeight(x, z) - 0.35, z]; });
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * (cols + 1) + i, p = [points[k], points[k + cols + 1], points[k + cols + 2], points[k + 1]];
    for (const [u, v, w] of [[0, 1, 2], [0, 2, 3]] as const) {
      const A = p[u], B = p[v], C = p[w];
      if (!A || !B || !C) continue;
      n.crossVectors(a.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]), b.set(C[0] - A[0], C[1] - A[1], C[2] - A[2])).normalize();
      color.copy(PAL.pine).lerp(PAL.grassB, rand(0, 0.5)).lerp(PAL.rock, smoothstep(0.9 - n.y, 0, 0.12) * smoothstep(A[1], 14, 34)).multiplyScalar(rand(0.92, 1.08));
      far.triangle(A, B, C, color);
    }
  }
  const hills = new Mesh(far.build(), groundMaterial), river = new RiverWater(Array.from({ length: 61 }, (_, i) => { const z = -240 + i * 6; return { x: riverX(z), y: RIVER.level, z, half: 10, foam: 0 }; }));
  root.add(hills, river.mesh);
  nearby.add(hills, 600, -20, 620);
  nearby.add(river.mesh, riverX(-60), -60, 420);
  return { update: (time, light) => { if (river.mesh.visible) river.update(time, light); } };
}
