// Estudio de dirección artística: fija paleta, luz, facetado y agua. No es arte final ni código del juego.
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

let s = 11;
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rr = (a, b) => a + (b - a) * rnd();
const lerp = THREE.MathUtils.lerp, smooth = THREE.MathUtils.smoothstep;
const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i, 0, 1), v = smooth(y - j, 0, 1); return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3) * 0.17;

const PAL = { grassA: "#7f8f45", grassB: "#5c7539", grassDry: "#b09b55", soil: "#8a6a48", sand: "#c2a878", rock: "#82807a", rockDark: "#5f6163", pine: "#2f5140", pineLit: "#47694a", leafA: "#6d8a3c", leafB: "#8a9a42", leafWarm: "#b98a3c", trunk: "#5b4433", wood: "#8f6b4a", woodPale: "#ad8a62", roof: "#7a4636", wall: "#d9c7a3", metal: "#6f8b93" };
const C = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, new THREE.Color(v)]));

const W = 1600, H = 900;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); document.body.append(renderer.domElement);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2("#d9c3a0", 0.0062);
const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 900);
camera.position.set(-13, 9.2, 27); camera.lookAt(5.5, 3.1, -8);
const sunDir = new THREE.Vector3(-0.62, 0.36, -0.42).normalize();

// Cielo
const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: sunDir } },
  vertexShader: "varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `uniform vec3 sun; varying vec3 d; void main(){ vec3 n=normalize(d); float h=clamp(n.y,0.,1.); vec3 c=mix(vec3(.93,.72,.46),vec3(.60,.68,.70),smoothstep(0.,.22,h)); c=mix(c,vec3(.25,.42,.58),smoothstep(.15,.75,h)); float g=max(dot(n,sun),0.); c+=vec3(1.,.62,.28)*(pow(g,7.)*.28+pow(g,60.)*.35); gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` }));
scene.add(sky);
scene.add(new THREE.HemisphereLight("#a9c3d6", "#6d5a3a", 1.25));
const sun = new THREE.DirectionalLight("#ffc98a", 4.2);
sun.position.copy(sunDir).multiplyScalar(90).add(new THREE.Vector3(4, 0, 0)); sun.target.position.set(4, 0, 0);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 40, bottom: -40, near: 1, far: 220 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05; sun.shadow.radius = 3;
scene.add(sun, sun.target);

// Terreno: lago al centro-izquierda, granja a la derecha, montañas al fondo
const ponds = [[24, -4.6, 4.8, 3.1], [35, -6.2, 4.6, 3.1]];
const lake = (x, z) => Math.hypot((x + 9) / 25, (z + 7) / 19) + (fbm(x * 0.07 + 3, z * 0.07) - 0.5) * 0.45;
const path = (x, z) => Math.abs(z - (3.2 + Math.sin(x * 0.17) * 1.6 - (x - 10) * 0.12));
function ground(x, z) {
  const d = lake(x, z);
  let h = d < 1 ? -2.6 * smooth(1 - d, 0, 0.5) : 2.1 * smooth(d, 1, 1.6);
  h += (fbm(x * 0.09, z * 0.09) - 0.45) * 1.5 * smooth(d, 1.05, 1.6);
  const far = Math.max(0, Math.hypot(x * 0.8, z) - 48);
  h += Math.pow(far, 1.1) * 0.2 * (0.35 + fbm(x * 0.022 + 9, z * 0.022)) * (z < 10 ? 1 : 0.35);
  const farm = smooth(26 - Math.hypot(x - 27, (z + 6) * 1.3), 0, 9); h = lerp(h, 1.75, farm * smooth(d, 1.1, 1.7));
  for (const [px, pz, a, b] of ponds) { const q = Math.hypot((x - px) / a, (z - pz) / b); if (q < 1.5) h = lerp(2.05 - 1.6 * smooth(1.12 - q, 0, 0.6), h, smooth(q, 1.2, 1.5)); }
  return h;
}
function terrain(size, seg, cx, cz) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2), p = g.attributes.position, step = size / seg;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + cx + rr(-0.33, 0.33) * step, z = p.getZ(i) + cz + rr(-0.33, 0.33) * step; p.setXYZ(i, x, ground(x, z), z); }
  const f = g.toNonIndexed(); f.computeVertexNormals();
  const q = f.attributes.position, n = f.attributes.normal, col = new Float32Array(q.count * 3), c = new THREE.Color();
  for (let i = 0; i < q.count; i += 3) {
    const x = (q.getX(i) + q.getX(i + 1) + q.getX(i + 2)) / 3, y = (q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3, z = (q.getZ(i) + q.getZ(i + 1) + q.getZ(i + 2)) / 3;
    c.copy(C.grassB).lerp(C.grassA, smooth(fbm(x * 0.12, z * 0.12), 0.3, 0.65)).lerp(C.grassDry, smooth(fbm(x * 0.06 + 40, z * 0.06), 0.45, 0.75) * 0.75);
    c.lerp(C.sand, 1 - smooth(y, 0.12, 0.75)); if (y < 0) c.lerp(C.soil, smooth(-y, 0, 1.2));
    c.lerp(C.rock, smooth(0.86 - n.getY(i), 0, 0.14) * smooth(y, 1, 6));
    if (lake(x, z) > 1.12) c.lerp(C.soil, (1 - smooth(path(x, z), 0.75, 1.5)) * smooth(x, 1, 5) * (x < 45 ? 0.85 : 0));
    for (const [px, pz, a, b] of ponds) { const r = Math.hypot((x - px) / a, (z - pz) / b); if (r < 1.25) c.lerp(C.soil, 0.8 * (1 - smooth(r, 1.1, 1.25))); }
    c.multiplyScalar(rr(0.93, 1.07)); for (let k = 0; k < 3; k++) c.toArray(col, (i + k) * 3);
  }
  f.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(f, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 })); m.receiveShadow = true; m.castShadow = true; scene.add(m);
}
terrain(110, 190, 2, -6);
let farMesh;
// Anillo lejano: más grueso, se hunde bajo el terreno cercano
{ const size = 560, seg = 150, g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) + rr(-1.2, 1.2), z = p.getZ(i) + rr(-1.2, 1.2), near = Math.abs(x - 2) < 52 && Math.abs(z + 6) < 52; p.setXYZ(i, x, near ? -8 : ground(x, z) - 0.25, z); }
  const f = g.toNonIndexed(); f.computeVertexNormals(); const q = f.attributes.position, n = f.attributes.normal, col = new Float32Array(q.count * 3), c = new THREE.Color();
  for (let i = 0; i < q.count; i += 3) { const y = (q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3; c.copy(C.pine).lerp(C.grassB, rnd() * 0.5).lerp(C.rock, smooth(0.9 - n.getY(i), 0, 0.12) * smooth(y, 14, 34)).multiplyScalar(rr(0.92, 1.08)); for (let k = 0; k < 3; k++) c.toArray(col, (i + k) * 3); }
  f.setAttribute("color", new THREE.BufferAttribute(col, 3)); farMesh = new THREE.Mesh(f, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); scene.add(farMesh); }

// Piezas con color por vértice, unidas en una sola malla por conjunto
const paint = (g, color, vary = 0.08) => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute("uv"); f.computeVertexNormals(); const n = f.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(); for (let i = 0; i < n; i += 3) { c.copy(color).multiplyScalar(1 + rr(-vary, vary)); for (let k = 0; k < 3; k++) c.toArray(a, (i + k) * 3); } f.setAttribute("color", new THREE.BufferAttribute(a, 3)); return f; };
const jitter = (g, amt) => { let m = g.clone(); m.deleteAttribute("uv"); m.deleteAttribute("normal"); m = mergeVertices(m, 1e-3); const p = m.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + rr(-amt, amt), p.getY(i) + rr(-amt, amt), p.getZ(i) + rr(-amt, amt)); return m; };
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
const add = (parts, x = 0, y = 0, z = 0, ry = 0) => { const m = new THREE.Mesh(mergeGeometries(parts), mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
const box = (w, h, d, x, y, z, color, rot = [0, 0, 0]) => paint(jitter(new THREE.BoxGeometry(w, h, d), Math.min(w, h, d) * 0.05).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(x, y, z), color);
const cyl = (r1, r2, h, n, x, y, z, color, rot = [0, 0, 0]) => paint(new THREE.CylinderGeometry(r1, r2, h, n).rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(x, y, z), color);

function pine() { const h = rr(5.5, 9), parts = [cyl(0.1, 0.24, h * 0.35, 6, 0, h * 0.17, 0, C.trunk)], n = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) { const t = i / n, r = lerp(h * 0.24, h * 0.05, t) * rr(0.88, 1.1); const cone = jitter(new THREE.ConeGeometry(r, h * 0.27, 10, 1, false), r * 0.11).rotateY(rnd() * 6).translate(rr(-0.06, 0.06), h * (0.27 + t * 0.66), rr(-0.06, 0.06)); parts.push(paint(cone, C.pine.clone().lerp(C.pineLit, t * 0.7 + rr(0, 0.25)), 0.12)); } return mergeGeometries(parts); }
function broadleaf(warm) { const h = rr(4.5, 6.5), parts = [cyl(0.13, 0.3, h * 0.6, 7, 0, h * 0.3, 0, C.trunk, [0, 0, rr(-0.06, 0.06)])], base = warm ? C.leafWarm : rnd() < 0.5 ? C.leafA : C.leafB;
  for (let i = 0; i < 3; i++) { const a = i * 2.1 + rnd(); parts.push(paint(new THREE.CylinderGeometry(0.05, 0.11, h * 0.36, 5).translate(0, h * 0.18, 0).rotateZ(0.7).rotateY(a).translate(0, h * 0.42, 0), C.trunk)); }
  for (let i = 0; i < 11; i++) { const a = rnd() * 6.28, d = Math.sqrt(rnd()) * h * 0.27, y = h * rr(0.58, 0.98), r = h * rr(0.12, 0.2) * (1.15 - (y / h - 0.58) * 0.7); parts.push(paint(jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.15).scale(1.1, 0.82, 1.1).translate(Math.cos(a) * d, y, Math.sin(a) * d), base.clone().lerp(C.leafB, (y / h - 0.58) * 1.1), 0.12)); } return mergeGeometries(parts); }
const rock = () => paint(jitter(new THREE.IcosahedronGeometry(1, 1), 0.17).scale(1.2, 0.7, 1), rnd() < 0.5 ? C.rock : C.rockDark, 0.07);
function scatter(variants, spots) { const by = variants.map(() => []); spots.forEach((p) => by[Math.floor(rnd() * variants.length)].push(p)); variants.forEach((g, i) => { const m = new THREE.InstancedMesh(g, mat, by[i].length), o = new THREE.Object3D(); by[i].forEach(([x, z, k, y], j) => { o.position.set(x, (y ?? ground(x, z)) - 0.08, z); o.rotation.y = rnd() * 6.28; o.scale.setScalar(k); o.updateMatrix(); m.setMatrixAt(j, o.matrix); }); m.castShadow = m.receiveShadow = true; scene.add(m); }); }
const free = (x, z) => lake(x, z) > 1.13 && Math.hypot(x - 26, (z + 6) * 1.25) > 17 && !(x > 2 && path(x, z) < 2.6) && Math.hypot(x + 15, z - 25) > 9 && !(x > -13 && x < 13 && z > 8);
const pick = (n, x0, x1, z0, z1, ok, k0, k1) => { const out = []; for (let i = 0; i < n * 40 && out.length < n; i++) { const x = rr(x0, x1), z = rr(z0, z1); if (ok(x, z)) out.push([x, z, rr(k0, k1)]); } return out; };
const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
const onFar = (list) => list.flatMap(([x, z, k]) => { ray.set(new THREE.Vector3(x, 200, z), down); const hit = ray.intersectObject(farMesh)[0]; return hit ? [[x, z, k, hit.point.y - 0.3]] : []; });
farMesh.updateMatrixWorld();
scatter(Array.from({ length: 5 }, pine), [...pick(210, -56, 58, -60, -16, (x, z) => free(x, z) && fbm(x * 0.06, z * 0.06) > 0.42, 0.8, 1.25), ...onFar(pick(900, -190, 190, -210, -62, (x, z) => fbm(x * 0.03, z * 0.03) > 0.42, 0.8, 1.5))]);
scatter([broadleaf(), broadleaf(), broadleaf(), broadleaf(true)], [...pick(46, -52, 50, -36, 14, free, 0.75, 1.2), [13.2, -17.5, 1.1], [36.5, -1, 1.1], [27, -17, 1.25]]);
scatter([rock(), rock(), rock()], [...pick(70, -40, 34, -34, 18, (x, z) => { const d = lake(x, z); return d > 0.93 && d < 1.06 && Math.hypot(x - 11, z + 4) > 6; }, 0.18, 0.75), ...pick(30, -50, 50, -45, 20, free, 0.15, 0.6)]);
// Hierba y juncos
const blade = (h, w, n, col) => mergeGeometries(Array.from({ length: n }, () => { const g = new THREE.ConeGeometry(w, h * rr(0.7, 1.1), 3).translate(0, h / 2, 0).rotateZ(rr(-0.3, 0.3)).rotateY(rnd() * 6).translate(rr(-0.2, 0.2), 0, rr(-0.2, 0.2)); return paint(g, col, 0.15); }));
scatter([blade(0.5, 0.035, 9, C.grassA), blade(0.42, 0.035, 9, C.grassDry), blade(0.6, 0.03, 7, C.leafB)], pick(4300, -30, 40, -22, 20, (x, z) => lake(x, z) > 1.1 && !(x > 1 && path(x, z) < 1.3) && !ponds.some(([a, b, c, d]) => Math.hypot((x - a) / c, (z - b) / d) < 1.25), 0.35, 0.95));
scatter([blade(1.5, 0.028, 9, C.leafA), blade(1.8, 0.03, 9, C.grassDry)], pick(260, -34, 16, -26, 14, (x, z) => { const d = lake(x, z); return d > 0.94 && d < 1.03 && fbm(x * 0.2, z * 0.2) > 0.5; }, 0.6, 1.05));

// Muelle, con pescador
{ const parts = [], L = 11; for (let i = 0; i < 30; i++) parts.push(box(0.33, 0.07, 1.9 + rr(-0.1, 0.1), -i * 0.37, rr(-0.012, 0.012), 0, C.wood.clone().lerp(C.woodPale, rnd()), [0, rr(-0.02, 0.02), 0]));
  for (const z of [-0.72, 0.72]) { parts.push(box(L, 0.14, 0.12, -L / 2 + 0.2, -0.11, z, C.trunk)); for (let i = 0; i < 5; i++) parts.push(cyl(0.1, 0.12, 3.2 + (i === 4 ? 0.8 : 0), 7, -0.4 - i * 2.55, -1.2 + (i === 4 ? 0.4 : 0.05), z * 1.3, C.trunk)); }
  parts.push(box(0.55, 0.34, 0.4, -7.2, 0.21, -0.55, C.metal), box(0.6, 0.06, 0.44, -7.2, 0.4, -0.55, C.wall), cyl(0.2, 0.16, 0.36, 9, -8.3, 0.22, 0.62, C.metal));
  // Personaje: proporción 7,5 cabezas, sin rasgos caricaturescos
  const shirt = new THREE.Color("#a34f35"), jean = new THREE.Color("#3e4f63"), skin = new THREE.Color("#a8704c"), hat = new THREE.Color("#c9a865"), px = -9.9;
  const limb = (r1, r2, a, b, col) => { const v = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r2, r1, v.length(), 7).translate(0, v.length() / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize())).translate(a.x, a.y, a.z); return paint(g, col, 0.05); };
  const V = (x, y, z) => new THREE.Vector3(px + x, y, z);
  for (const z of [-0.13, 0.15]) parts.push(limb(0.075, 0.09, V(z * 0.5, 0.06, z), V(0.02, 0.5, z), jean), limb(0.09, 0.115, V(0.02, 0.48, z), V(0, 0.95, z * 0.7), jean), box(0.3, 0.1, 0.12, px - 0.05 + z * 0.5, 0.08, z, C.trunk));
  const torso = new THREE.CylinderGeometry(0.21, 0.165, 0.56, 9).scale(0.72, 1, 1.05).translate(px - 0.02, 1.2, 0); parts.push(paint(torso, shirt, 0.05), limb(0.06, 0.055, V(-0.02, 1.45, 0), V(-0.03, 1.57, 0), skin));
  parts.push(paint(jitter(new THREE.IcosahedronGeometry(0.115, 2), 0.004).scale(1, 1.2, 0.9).translate(px - 0.05, 1.67, 0), skin, 0.03), paint(new THREE.CylinderGeometry(0.24, 0.26, 0.025, 14).translate(px - 0.04, 1.74, 0), hat), paint(new THREE.CylinderGeometry(0.105, 0.13, 0.13, 10).translate(px - 0.04, 1.81, 0), hat));
  for (const z of [-0.23, 0.23]) parts.push(limb(0.065, 0.055, V(-0.02, 1.42, z), V(-0.12, 1.15, z * 1.15), shirt), limb(0.05, 0.04, V(-0.12, 1.15, z * 1.15), V(-0.42, 1.18, z * 0.25), skin));
  parts.push(limb(0.02, 0.007, V(-0.2, 1.08, 0), V(-3.1, 2.85, 0.25), new THREE.Color("#3a3028")));
  const m = add(parts, 8.4, 0.78, 1.2, 0.16);
  const line = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 14 }, (_, i) => { const t = i / 13; return new THREE.Vector3(px - 3.1 - 4.2 * t, 2.85 - 3.5 * t ** 1.8, 0.25 + t * 1.2); })); const l = new THREE.Line(line, new THREE.LineBasicMaterial({ color: "#f3e9d2", transparent: true, opacity: 0.6 })); m.add(l);
  const bob = new THREE.Mesh(paint(new THREE.IcosahedronGeometry(0.09, 1), new THREE.Color("#d8452c")), mat); bob.position.set(px - 7.3, -0.66, 1.45); m.add(bob); }
// Bote
{ const rings = []; for (let i = 0; i <= 8; i++) { const t = i / 8, w = 0.72 * Math.sin(Math.PI * Math.min(0.96, 0.16 + t * 0.86)) ** 0.7, y = 0.18 * (t - 0.4) ** 2 * 4; rings.push([[(t - 0.5) * 3.6, 0.5 + y, -w], [(t - 0.5) * 3.5, 0.1 + y * 0.6, -w * 0.72], [(t - 0.5) * 3.3, -0.12 + y * 0.6, 0], [(t - 0.5) * 3.5, 0.1 + y * 0.6, w * 0.72], [(t - 0.5) * 3.6, 0.5 + y, w]]); }
  const v = []; for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { const [a, b, c, d] = [rings[i][j], rings[i + 1][j], rings[i][j + 1], rings[i + 1][j + 1]]; v.push(...a, ...b, ...c, ...b, ...d, ...c, ...a, ...c, ...b, ...b, ...c, ...d); }
  const g = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(v.map((q, i) => q * (Math.floor(i / 18) % 2 && i % 18 >= 0 ? 1 : 0.995)), 3)); add([paint(g, new THREE.Color("#4f7a78"), 0.06), box(0.28, 0.05, 1.2, -0.5, 0.33, 0, C.woodPale), box(0.28, 0.05, 1.25, 0.6, 0.33, 0, C.woodPale)], 3.2, 0.05, -1.9, 0.5); }

// Casa con porche
{ const p = [], w = 6.2, d = 4.6, h = 2.7; p.push(box(w + 0.3, 0.4, d + 0.3, 0, 0.1, 0, C.rock));
  for (let i = 0; i < 9; i++) p.push(box(w, h / 9 - 0.015, d, 0, 0.3 + (i + 0.5) * (h / 9), 0, C.wall.clone().multiplyScalar(rr(0.92, 1.03))));
  for (const x of [-1, 1]) for (const z of [-1, 1]) p.push(box(0.2, h, 0.2, x * w / 2, 0.3 + h / 2, z * d / 2, C.wood));
  const roof = (side) => { for (let r = 0; r < 7; r++) for (let c = 0; c < 12; c++) { const t = (r + 0.5) / 7; p.push(box(0.6, 0.07, 0.58, -3.3 + c * 0.6 + (r % 2) * 0.05, h + 0.3 + 1.75 * (1 - t) + 0.12, side * (t * 2.95), C.roof.clone().multiplyScalar(rr(0.8, 1.2)), [side * 0.54, 0, 0])); } }; roof(1); roof(-1);
  for (const x of [-w / 2, w / 2]) { const tri = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([x, h + 0.3, -d / 2, x, h + 0.3, d / 2, x, h + 1.85, 0, x, h + 0.3, d / 2, x, h + 0.3, -d / 2, x, h + 1.85, 0], 3)); p.push(paint(tri, C.woodPale)); }
  p.push(box(w, 0.14, 1.9, 0, 0.3, d / 2 + 1, C.woodPale)); for (const x of [-2.9, -1, 1, 2.9]) p.push(box(0.14, 2.3, 0.14, x, 1.45, d / 2 + 1.75, C.wood)); p.push(box(w + 0.5, 0.09, 2.3, 0, 2.72, d / 2 + 1.05, C.metal, [0.14, 0, 0]));
  p.push(box(0.95, 2, 0.08, -0.4, 1.35, d / 2 + 0.03, C.trunk), box(0.55, 1.5, 0.55, 1.7, h + 1.5, -0.7, C.rock)); 
  for (const x of [-2.1, 1.6]) p.push(box(1.15, 1.05, 0.07, x, 1.75, d / 2 + 0.03, C.wood)); p.push(box(0.07, 1.05, 1.2, -w / 2 - 0.03, 1.75, 0.2, C.wood));
  const gx = 19.5, gz = -14.2, ry = -0.32, m = add(p, gx, ground(gx, gz) - 0.05, gz, ry), glow = new THREE.MeshStandardMaterial({ color: "#ffcf87", emissive: "#ff9d3d", emissiveIntensity: 1.5 });
  for (const x of [-2.1, 1.6]) { const q = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.82, 0.05), glow); q.position.set(x, 1.75, d / 2 + 0.06); m.add(q); const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.82, 0.07), new THREE.MeshStandardMaterial({ color: PAL.trunk })); bar.position.copy(q.position); m.add(bar); } const q = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.82, 0.96), glow); q.position.set(-w / 2 - 0.06, 1.75, 0.2); m.add(q); }
// Cerca y costales
{ const p = []; let prev; for (let i = 0; i < 15; i++) { const x = 9 + i * 2.1, z = 1.0 + Math.sin(x * 0.17) * 1.6 - (x - 10) * 0.12, y = ground(x, z); p.push(box(0.13, 1.25, 0.13, x, y + 0.5, z, C.wood)); if (prev) for (const k of [0.45, 0.88]) { const a = new THREE.Vector3(...prev).add(new THREE.Vector3(0, k, 0)), b = new THREE.Vector3(x, y + k, z), v = b.clone().sub(a), g = new THREE.BoxGeometry(v.length(), 0.09, 0.05).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), v.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); p.push(paint(g, C.woodPale)); } prev = [x, y, z]; } add(p);
  const sacks = []; for (const [x, y, z] of [[0, 0.2, 0], [0.75, 0.2, 0.08], [0.35, 0.52, 0.03], [0.1, 0.2, 0.5]]) sacks.push(paint(jitter(new THREE.IcosahedronGeometry(0.4, 2), 0.012).scale(0.95, 0.46, 0.62).translate(x, y, z), C.wall)); add(sacks, 14.2, ground(14.2, -9.6), -9.6, 0.4); }

// Agua: reflejo plano, Fresnel, profundidad real del terreno y espuma en la orilla
const N = 256, depth = new Float32Array(N * N), S = 80, ox = -9 - 40, oz = -7 - 40;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) depth[j * N + i] = ground(ox + (i + 0.5) / N * S, oz + (j + 0.5) / N * S);
const depthTex = new THREE.DataTexture(depth, N, N, THREE.RedFormat, THREE.FloatType); depthTex.needsUpdate = true; depthTex.magFilter = depthTex.minFilter = THREE.NearestFilter;
const water = [];
function addWater(geo, y, isLake) { const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, uniforms: { refl: { value: rt.texture }, dep: { value: depthTex }, sun: { value: sunDir }, isLake: { value: isLake ? 1 : 0 }, o: { value: new THREE.Vector3(ox, oz, S) }, res: { value: new THREE.Vector2(W, H) } },
  vertexShader: "varying vec3 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }",
  fragmentShader: `uniform sampler2D refl, dep; uniform vec3 sun, o; uniform vec2 res; uniform float isLake; varying vec3 w;
  float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
  float wave(vec2 p){ return n2(p*vec2(.55,1.3))*.6+n2(p*vec2(1.7,3.4)+7.)*.27+n2(p*vec2(4.,8.)+3.)*.13; }
  float dAt(vec2 p){ vec2 u=(p-o.xy)/o.z*256.-.5, i=floor(u), f=fract(u); float a=texture2D(dep,(i+.5)/256.).r,b=texture2D(dep,(i+vec2(1.5,.5))/256.).r,c=texture2D(dep,(i+vec2(.5,1.5))/256.).r,d=texture2D(dep,(i+1.5)/256.).r; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
  void main(){ float e=.06, a=wave(w.xz); vec3 n=normalize(vec3((a-wave(w.xz+vec2(e,0.)))*.9,1.,(a-wave(w.xz+vec2(0.,e)))*.9)*vec3(1.,1.,1.)); n=normalize(vec3(n.x*.55,1.,n.z*.55));
  vec3 v=normalize(cameraPosition-w); float fr=.03+.97*pow(1.-max(dot(vec3(n.x*.35,1.,n.z*.35)/length(vec3(n.x*.35,1.,n.z*.35)),v),0.),4.);
  vec2 uv=gl_FragCoord.xy/res; vec3 r=texture2D(refl,vec2(uv.x,1.-uv.y)+n.xz*vec2(.05,.09)).rgb;
  float dp=isLake>.5?max(0.,-dAt(w.xz)):.9; vec3 deep=vec3(.018,.085,.088), shallow=vec3(.17,.25,.17); vec3 c=mix(shallow,deep,smoothstep(.1,1.9,dp));
  c=mix(c,r,clamp(fr*1.05+.08,0.,.93)); float sp=pow(max(dot(reflect(-v,n),sun),0.),260.); c+=vec3(1.,.7,.4)*sp*1.6;
  float foam=isLake*(1.-smoothstep(.02,.05+.05*n2(w.xz*1.4),dp))*smoothstep(.25,.7,n2(w.xz*2.3)); c=mix(c,vec3(.86,.8,.68),foam*.4);
  float al=mix(.3,.97,smoothstep(.0,.7,dp)); gl_FragColor=vec4(c,max(al,foam*.5));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` })); m.position.y = y; m.userData.rt = rt; scene.add(m); water.push(m); return m; }
addWater(new THREE.PlaneGeometry(S - 1, S - 1), 0, true).position.set(-9, 0, -7);
for (const [x, z, a, b] of ponds) { const m = addWater(new THREE.CircleGeometry(1, 28).scale(a * 0.97, b * 0.97, 1), 1.45, false); m.position.set(x, 1.45, z);
  const f = []; for (let i = 0; i < 6; i++) f.push(box(0.55, 0.09, 0.16, Math.cos(i * 1.047) * 0.42, 0.24 + Math.sin(i * 1.047) * 0.3, 0, C.metal, [0, 0, i * 1.047])); f.push(cyl(0.16, 0.16, 1.5, 8, 0, 0.02, -0.5, new THREE.Color("#c58b2f"), [0, 0, 1.57]), cyl(0.16, 0.16, 1.5, 8, 0, 0.02, 0.5, new THREE.Color("#c58b2f"), [0, 0, 1.57]), box(0.35, 0.3, 0.3, 0.3, 0.32, -0.45, C.roof)); add(f, x + 0.8, 1.48, z, 0.5); }

function reflect(m) { const y = m.position.y, c = new THREE.PerspectiveCamera(); c.copy(camera); const dir = camera.getWorldDirection(new THREE.Vector3()), t = camera.position.clone().add(dir); c.position.set(camera.position.x, 2 * y - camera.position.y, camera.position.z); c.up.set(0, 1, 0); c.lookAt(t.x, 2 * y - t.y, t.z); c.updateMatrixWorld();
  // Espejo sobre un plano horizontal: la misma x en pantalla y la y invertida; el sombreador lee (x, 1 - y)
  renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -y + 0.02)]; water.forEach((w) => (w.visible = false));
  renderer.setRenderTarget(m.userData.rt); renderer.clear(); renderer.render(scene, c); renderer.setRenderTarget(null); renderer.clippingPlanes = []; water.forEach((w) => (w.visible = true)); }
camera.updateMatrixWorld(); water.forEach(reflect);
renderer.info.autoReset = false; renderer.info.reset(); renderer.render(scene, camera);
window.stats = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; window.done = true;
