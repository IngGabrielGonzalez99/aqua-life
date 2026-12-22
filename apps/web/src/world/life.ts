import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, InstancedMesh, LineSegments, MathUtils, Mesh, MeshStandardMaterial, Object3D, Points, ShaderMaterial, Vector3 } from "three";
import type { Scene } from "three";
import { createFish } from "../fishing/fish-model.ts";
import type { Droplets } from "../render/droplets.ts";
import { paint } from "../render/geometry.ts";
import type { Sky } from "../render/sky.ts";
import type { Water } from "../render/water.ts";
import { groundHeight, HOUSE, LAKE } from "./heightfield.ts";
import { fromLocal } from "./buildings.ts";

const BIRDS = 7, RAIN_LINES = 1700, FIREFLIES = 60, PUFFS = 14;
const { clamp } = MathUtils;

/** Un ala por malla: así baten con un solo giro. */
function birdParts(): { body: BufferGeometry; wing: BufferGeometry } {
  const tri = (v: number[]): BufferGeometry => new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(v), 3));
  const body = paint(tri([0, 0, 0.3, 0.05, 0, 0, 0, 0.05, 0, 0, 0, 0.3, 0, 0.05, 0, -0.05, 0, 0, 0, 0, 0.3, -0.05, 0, 0, 0.05, 0, 0, 0.05, 0, 0, 0, 0, -0.22, 0, 0.05, 0, -0.05, 0, 0, 0, 0.05, 0, 0, 0, -0.22, 0.05, 0, -0.05, -0.05, 0, -0.05, 0, 0.01, -0.36]), new Color("#e4ddd0"), 0.06);
  const wing = paint(tri([0, 0.02, 0.1, 0.36, 0.05, 0.08, 0, 0.02, -0.09, 0.36, 0.05, 0.08, 0.34, 0.04, -0.07, 0, 0.02, -0.09, 0.36, 0.05, 0.08, 0.78, 0, -0.1, 0.34, 0.04, -0.07]), new Color("#cfc8ba"), 0.1);
  return { body, wing };
}

/** Todo lo que se mueve sin que el jugador lo toque: aves, peces que saltan, lluvia, luciérnagas y humo. */
export class Life {
  /** Salto de un pez cerca de aquí, para el sonido. */
  onJump: (at: Vector3) => void = () => undefined;
  readonly #birds: { group: Group; left: Mesh; right: Mesh; phase: number; radius: number; height: number }[] = [];
  readonly #flock = new Group();
  readonly #rain: LineSegments<BufferGeometry, ShaderMaterial>;
  readonly #fireflies: Points<BufferGeometry, ShaderMaterial>;
  readonly #smoke: InstancedMesh;
  readonly #chimney: Vector3;
  readonly #dummy = new Object3D();
  readonly #water: Water;
  readonly #drops: Droplets;
  readonly #boat: Object3D;
  readonly #boatY: number;
  readonly #jumper: Mesh;
  #jump: { at: Vector3; yaw: number; t: number; size: number } | null = null;
  #nextJump = 6;

  constructor(scene: Scene, water: Water, drops: Droplets, boat: Object3D) {
    this.#water = water; this.#drops = drops; this.#boat = boat; this.#boatY = boat.position.y;
    const { body, wing } = birdParts(), feathers = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: DoubleSide });
    for (let i = 0; i < BIRDS; i++) {
      const group = new Group(), right = new Mesh(wing, feathers), left = new Mesh(wing, feathers);
      left.scale.x = -1;
      group.add(new Mesh(body, feathers), left, right);
      group.scale.setScalar(0.85 + Math.random() * 0.4);
      this.#flock.add(group);
      this.#birds.push({ group, left, right, phase: i * 0.21 + Math.random() * 0.1, radius: 17 + (i % 3) * 2.2, height: 9 + Math.random() * 3 });
    }
    scene.add(this.#flock);

    const line = new Float32Array(RAIN_LINES * 6);
    for (let i = 0; i < RAIN_LINES; i++) { const x = Math.random(), y = Math.random(), z = Math.random(); line.set([x, y, z, x, y, z], i * 6); }
    const ends = new Float32Array(RAIN_LINES * 2).map((_, i) => i % 2);
    this.#rain = new LineSegments(new BufferGeometry().setAttribute("position", new BufferAttribute(line, 3)).setAttribute("end", new BufferAttribute(ends, 1)), new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 }, uAt: { value: new Vector3() }, uRain: { value: 0 }, uColor: { value: new Color() } },
      vertexShader: `attribute float end; uniform float uTime; uniform vec3 uAt; varying float vA;
        void main(){ vec3 size=vec3(26.,15.,26.); vec3 p=position*size; p.y-=uTime*17.; p.x-=uTime*2.2; vec3 o=uAt-size*.5; p=mod(p-o,size)+o; p.y+=end*.42; p.x+=end*.055; vA=end;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: "uniform float uRain; uniform vec3 uColor; varying float vA; void main(){ gl_FragColor=vec4(uColor,(.12+.26*vA)*uRain);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}",
    }));
    this.#rain.frustumCulled = false;
    this.#rain.renderOrder = 3;

    const home = new Float32Array(FIREFLIES * 3);
    for (let i = 0; i < FIREFLIES; i++) {
      let x = 0, z = 0;
      for (let k = 0; k < 40; k++) { x = -4 + Math.random() * 34; z = -14 + Math.random() * 26; const g = groundHeight(x, z); if (g > 0.05 && g < 2.2) break; }
      home.set([x, groundHeight(x, z) + 0.4 + Math.random() * 1.3, z], i * 3);
    }
    this.#fireflies = new Points(new BufferGeometry().setAttribute("position", new BufferAttribute(home, 3)), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: { value: 0 }, uLevel: { value: 0 }, uScale: { value: 1 } },
      vertexShader: `uniform float uTime,uScale; varying float vGlow; void main(){ float s=position.x*3.1+position.z*1.7; vec3 p=position+vec3(sin(uTime*.5+s)*.9,sin(uTime*.7+s*2.)*.35,cos(uTime*.43+s*1.3)*.9);
        vGlow=pow(max(0.,sin(uTime*1.3+s*4.)),2.); vec4 v=viewMatrix*vec4(p,1.); gl_PointSize=uScale*70./-v.z; gl_Position=projectionMatrix*v; }`,
      fragmentShader: "uniform float uLevel; varying float vGlow; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=exp(-d*d*5.)*vGlow*uLevel; gl_FragColor=vec4(vec3(.85,1.,.35)*a,a); }",
    }));
    this.#fireflies.frustumCulled = false;

    const puff = createPuff();
    this.#smoke = new InstancedMesh(puff, new MeshStandardMaterial({ color: "#d8d2c8", transparent: true, opacity: 0.16, roughness: 1, depthWrite: false }), PUFFS);
    this.#smoke.frustumCulled = false;
    const at = fromLocal(HOUSE, 1.7, -0.7);
    this.#chimney = new Vector3(at.x, groundHeight(HOUSE.x, HOUSE.z) + 5.2, at.z);
    this.#jumper = createFish("tilapia", 0.6);
    this.#jumper.visible = false;
    scene.add(this.#rain, this.#fireflies, this.#smoke, this.#jumper);
  }

  update(dt: number, time: number, sky: Sky, camera: Vector3, pixelScale: number): void {
    const awake = sky.night < 0.6 && sky.rain < 0.35;
    this.#flock.visible = awake;
    if (awake) for (const b of this.#birds) {
      const a = time * 0.11 + b.phase, glide = Math.sin(time * 0.6 + b.phase * 9) > 0.1, flap = glide ? 0.12 + Math.sin(time * 1.3) * 0.05 : Math.sin(time * 9 + b.phase * 20) * 0.55;
      b.group.position.set(LAKE.x + Math.cos(a) * b.radius, b.height + Math.sin(time * 0.4 + b.phase * 7), LAKE.z + Math.sin(a * 1.0) * b.radius * 0.75);
      b.group.rotation.set(0, -a, -0.22, "YXZ");
      b.right.rotation.z = flap;
      b.left.rotation.z = -flap;
    }

    this.#rain.visible = sky.rain > 0.02;
    const rain = this.#rain.material.uniforms;
    if (rain["uTime"]) rain["uTime"].value = time;
    if (rain["uRain"]) rain["uRain"].value = sky.rain;
    (rain["uAt"]?.value as Vector3).copy(camera);
    (rain["uColor"]?.value as Color).copy(sky.ambient).multiplyScalar(1.5);

    const glow = clamp(sky.night * 1.4 - 0.4, 0, 1) * (1 - sky.rain);
    this.#fireflies.visible = glow > 0.02;
    const fly = this.#fireflies.material.uniforms;
    if (fly["uTime"]) fly["uTime"].value = time;
    if (fly["uLevel"]) fly["uLevel"].value = glow;
    if (fly["uScale"]) fly["uScale"].value = pixelScale;

    for (let i = 0; i < PUFFS; i++) {
      const t = (time * 0.085 + i / PUFFS) % 1, drift = t * t * (1.2 + sky.wind * 3.4);
      this.#dummy.position.set(this.#chimney.x + drift + Math.sin(i * 9.1) * t * 0.5, this.#chimney.y + t * 4.4, this.#chimney.z + drift * 0.35 + Math.cos(i * 5.3) * t * 0.4);
      this.#dummy.scale.setScalar((0.12 + t * 0.75) * Math.min(1, (1 - t) * 3));
      this.#dummy.rotation.set(i, t * 2, i * 2);
      this.#dummy.updateMatrix();
      this.#smoke.setMatrixAt(i, this.#dummy.matrix);
    }
    this.#smoke.instanceMatrix.needsUpdate = true;

    this.#boat.position.y = this.#boatY + Math.sin(time * 0.9) * 0.018 * (1 + sky.wind);
    this.#boat.rotation.x = Math.sin(time * 0.8) * 0.02 * (1 + sky.wind);
    this.#boat.rotation.z = Math.sin(time * 0.63 + 1) * 0.012 * (1 + sky.wind);
    this.#updateJump(dt);
  }

  #updateJump(dt: number): void {
    if (this.#jump === null) {
      this.#nextJump -= dt;
      if (this.#nextJump > 0) return;
      this.#nextJump = 5 + Math.random() * 14;
      const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 0.72;
      const at = new Vector3(LAKE.x + Math.cos(a) * LAKE.rx * r, 0, LAKE.z + Math.sin(a) * LAKE.rz * r);
      if (groundHeight(at.x, at.z) > -0.8) return;
      this.#jump = { at, yaw: Math.random() * 6.28, t: 0, size: 0.24 + Math.random() * 0.22 };
      this.#water.ripple(at.x, at.z, 1.1);
      this.#drops.splash(at.x, at.z, 0.4);
      this.onJump(at);
      return;
    }
    const j = this.#jump, fish = this.#jumper;
    j.t += dt / 0.75;
    fish.visible = j.t < 1;
    const k = j.t, x = j.at.x + Math.cos(j.yaw) * k * 0.9, z = j.at.z - Math.sin(j.yaw) * k * 0.9;
    fish.position.set(x, Math.sin(Math.PI * k) * 0.62 - 0.12, z);
    fish.scale.setScalar(j.size);
    fish.rotation.set(0, j.yaw, Math.cos(Math.PI * k) * 0.95, "YXZ");
    if (k < 1) return;
    this.#water.ripple(x, z, 1.5);
    this.#drops.splash(x, z, 0.5);
    this.#jump = null;
  }
}

function createPuff(): BufferGeometry {
  // Octaedro redondeado: basta para el humo y pesa ocho caras
  const v = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const, f = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]] as const;
  const out = f.flatMap((face) => face.flatMap((i) => [...v[i]]));
  const g = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(out), 3));
  g.computeVertexNormals();
  return g;
}
