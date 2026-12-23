import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, ShaderChunk, UnsignedByteType, Vector4 } from "three";
import type { MeshStandardMaterial, Vector3 } from "three";
import { createRng } from "@aqua/sim";

const SIZE = 256;
export const MAX_CONTACTS = 5;

/** Ruido que se repite sin costura: `cells` divisiones por lado. */
function tiled(seed: number, cellsX: number, cellsY: number): (x: number, y: number) => number {
  const rng = createRng(seed), grid = Float32Array.from({ length: cellsX * cellsY }, () => rng.range(0, 1));
  const at = (i: number, j: number): number => grid[(((j % cellsY) + cellsY) % cellsY) * cellsX + (((i % cellsX) + cellsX) % cellsX)] ?? 0;
  return (x, y) => {
    const u = (x / SIZE) * cellsX, v = (y / SIZE) * cellsY, i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (at(i, j) * (1 - sx) + at(i + 1, j) * sx) * (1 - sy) + (at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx) * sy;
  };
}

/** Una sola textura para todo: grano fino, veta de madera, manchas amplias y poros de piedra, uno por canal. */
function grainTexture(): DataTexture {
  const fine = [tiled(3, 64, 64), tiled(4, 128, 128)], vein = [tiled(5, 5, 40), tiled(6, 9, 110)], blotch = [tiled(7, 6, 6), tiled(8, 15, 15), tiled(9, 34, 34)], pit = [tiled(10, 22, 22), tiled(12, 52, 52)];
  const mix = (layers: ((x: number, y: number) => number)[], weights: number[], x: number, y: number): number => layers.reduce((sum, layer, i) => sum + layer(x, y) * (weights[i] ?? 0), 0);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const p = mix(pit, [0.62, 0.38], x, y);
    data.set([mix(fine, [0.55, 0.45], x, y), mix(vein, [0.6, 0.4], x, y), mix(blotch, [0.5, 0.3, 0.2], x, y), 1 - Math.max(0, 0.42 - p) * 2.4 - Math.abs(p - 0.5) * 0.35].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), (y * SIZE + x) * 4);
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Valores que comparten todos los materiales del mundo. El juego los actualiza una vez por cuadro. */
export const surface = {
  uGrain: { value: grainTexture() },
  uSkyLow: { value: new Color("#cfdcdc") }, uSkyHigh: { value: new Color("#3a78b0") }, uEarth: { value: new Color("#73684a") },
  uWet: { value: 0 }, uWind: { value: 0 }, uWindStrength: { value: 1 },
  /** Sombra de contacto bajo quien pisa el suelo: x, y, z y radio. */
  uContacts: { value: Array.from({ length: MAX_CONTACTS }, () => new Vector4(0, -999, 0, 1)) },
};

// La bruma se enciende hacia el sol. Se hace aquí una vez para que ningún material se quede fuera
ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace("gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );", /* glsl */ `
  vec3 haze = fogColor;
  #if defined( STANDARD ) && NUM_DIR_LIGHTS > 0
    haze += directionalLights[ 0 ].color * .055 * pow( max( dot( - normalize( vViewPosition ), directionalLights[ 0 ].direction ), 0. ), 7. );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, haze, fogFactor );`);

const touching: { x: number; y: number; z: number; radius: number }[] = [];
/** Quien está de pie lo dice cada cuadro; solo los más cercanos a la cámara reciben sombra de contacto. */
export function touchGround(at: Vector3, radius: number): void { touching.push({ x: at.x, y: at.y, z: at.z, radius }); }
export function settleContacts(camera: Vector3): void {
  const far = (c: { x: number; z: number }): number => (c.x - camera.x) ** 2 + (c.z - camera.z) ** 2;
  touching.sort((a, b) => far(a) - far(b));
  surface.uContacts.value.forEach((slot, i) => { const c = touching[i]; if (c) slot.set(c.x, c.y, c.z, c.radius); else slot.set(0, -999, 0, 1); });
  touching.length = 0;
}

/** Qué es la superficie cuando no lo dice cada vértice. */
export type Kind = "pieces" | "ground" | "pavement" | "grass" | "cloth";

const vertexPars = /* glsl */ `#include <common>
  varying vec3 vSpot, vFacet, vWorldSpot; uniform float uWind, uWindStrength;`;
const vertexBody = /* glsl */ `#include <begin_vertex>
  vSpot = position; vFacet = normal; vec3 anchor = vec3(0.);
  #ifdef USE_INSTANCING
    anchor = instanceMatrix[3].xyz; vSpot += anchor * .37;
  #endif
  #if defined( SURFACE_PIECES ) && defined( USE_COLOR_ALPHA )
    if (abs(color.a * 8. - 2.) < .4) {
      // La copa cede con el viento y las hojas tiemblan; el tronco no se mueve
      vec3 at = anchor + position; float slow = sin(uWind * .9 + at.x * .13 + at.z * .09) * .7 + sin(uWind * 2.1 + at.z * .31) * .3;
      transformed.x += (slow * .011 * position.y + sin(uWind * 5.3 + position.x * 5. + position.y * 3. + anchor.x) * .012) * uWindStrength;
      transformed.z += (slow * .006 * position.y + cos(uWind * 4.7 + position.z * 5. + position.y * 4. + anchor.z) * .012) * uWindStrength;
    }
  #endif`;
const vertexWorld = /* glsl */ `#include <project_vertex>
  vec4 spotAt = vec4( transformed, 1. );
  #ifdef USE_INSTANCING
    spotAt = instanceMatrix * spotAt;
  #endif
  vWorldSpot = ( modelMatrix * spotAt ).xyz;`;

const fragmentPars = /* glsl */ `#include <common>
  varying vec3 vSpot, vFacet, vWorldSpot;
  uniform sampler2D uGrain; uniform vec3 uSkyLow, uSkyHigh, uEarth; uniform float uWet; uniform vec4 uContacts[${MAX_CONTACTS}];
  float sGloss = 0., sRough = .9, sMetal = 0., sBump = 0., sLeaf = 0., sHeight = 0., sTint = 0.;`;
const fragmentColor = /* glsl */ `#include <color_fragment>
  {
    vec3 facing = abs(vFacet); int side = facing.y >= facing.x && facing.y >= facing.z ? 1 : facing.x >= facing.z ? 0 : 2;
    vec2 flatUv = side == 1 ? vSpot.xz : side == 0 ? vSpot.zy : vSpot.xy;
    float shift = 0.;
    #if defined( SURFACE_PIECES )
      float code = 8.;
      #ifdef USE_COLOR_ALPHA
        code = floor(vColor.a * 8. + .5);
      #endif
      if (code > 4.5 && code < 7.5) {
        // Madera: la veta corre a lo largo de la pieza
        int axis = int(code) - 5; vec2 uv = axis == side ? flatUv * 2.6 : vec2(vSpot[axis] * .3, (axis + side == 1 ? vSpot.z : axis + side == 2 ? vSpot.y : vSpot.x) * 1.15 + vSpot[side] * .7);
        vec4 t = texture2D(uGrain, uv); shift = (t.g - .5) * .62 + (texture2D(uGrain, flatUv * .21).b - .5) * .22; sHeight = t.g; sBump = .55; sRough = .74 + .2 * t.g; sGloss = .1;
      } else if (code > 3.5 && code < 4.5) { vec4 t = texture2D(uGrain, flatUv * 1.7); shift = (t.b - .5) * .3; sRough = .3 + .35 * t.b; sMetal = .45; sGloss = 1.05; sTint = .7; }
      else if (code > 2.5 && code < 3.5) { vec4 t = texture2D(uGrain, flatUv * .6); shift = (t.b - .5) * .1; sRough = .26 + .2 * t.b; sGloss = .8; }
      else if (code > 1.5 && code < 2.5) { vec4 t = texture2D(uGrain, flatUv * .75); shift = (t.b - .5) * .62 + (t.r - .5) * .3; sHeight = t.b; sBump = .7; sLeaf = 1.; }
      else if (code < 1.5) { vec4 t = texture2D(uGrain, flatUv * .42); shift = max(t.a - .8, -.34) * .5 + (t.b - .5) * .34; sHeight = t.a; sBump = .8; sRough = .84; }
      else { vec4 t = texture2D(uGrain, flatUv * .8); shift = (t.r - .5) * .1 + (texture2D(uGrain, flatUv * .17).b - .5) * .26; sHeight = t.r; sBump = .16; sRough = .88; }
    #elif defined( SURFACE_GROUND )
      vec4 t = texture2D(uGrain, flatUv * .33), far = texture2D(uGrain, flatUv * .043); shift = (t.b - .5) * .3 + (t.r - .5) * .34 + (far.b - .5) * .4; sHeight = t.r * .6 + t.b * .4; sBump = .8; sRough = .95;
      float puddle = uWet * smoothstep(.48, .66, far.b * .55 + t.b * .45) * smoothstep(.93, .99, vFacet.y); sGloss = puddle * .4; sRough = mix(sRough, .3, puddle); sBump *= 1. - puddle; shift -= uWet * .22 + puddle * .16;
    #elif defined( SURFACE_PAVEMENT )
      vec4 t = texture2D(uGrain, flatUv * .55), far = texture2D(uGrain, flatUv * .06); shift = max(t.a - .8, -.3) * .36 + (t.r - .5) * .16 + (far.b - .5) * .3; sHeight = t.a; sBump = .5; sRough = .86;
      float puddle = uWet * (.28 + .5 * smoothstep(.46, .6, far.b * .85 + t.b * .15)); sGloss = puddle * .5; sRough = mix(sRough, .2, puddle); sBump *= 1. - puddle; shift -= uWet * .3;
    #elif defined( SURFACE_GRASS )
      sLeaf = 1.; sRough = .95; shift = -uWet * .12;
    #else
      // Personas: cada tela, la piel y el cabello traen su propia trama. Lo fino se apaga antes de que titile a lo lejos
      float code = 16.;
      #ifdef USE_COLOR_ALPHA
        code = floor(vColor.a * 16. + .5);
      #endif
      float u = side == 0 ? vSpot.z : vSpot.x, v = side == 1 ? vSpot.z : vSpot.y, grainSize = max(fwidth(vSpot.x), max(fwidth(vSpot.y), fwidth(vSpot.z)));
      vec4 soft = texture2D(uGrain, flatUv * 1.6);
      #define SEEN(period) (1. - smoothstep(period * .22, period * .5, grainSize))
      if (code > 14.5 && code < 15.5) { shift = (soft.b - .5) * .07; sRough = .58; sGloss = .1; }
      else if (code > 13.5 && code < 14.5) { float turn = atan(vSpot.x, vSpot.z); vec4 t = texture2D(uGrain, vec2(turn * .56, v * .55)), lock = texture2D(uGrain, vec2(turn * .16, v * .3)); shift = (t.r - .5) * .5 * SEEN(.008) + (lock.r - .5) * .4; sRough = .5 + .2 * lock.r; sGloss = .2; }
      else if (code > 12.5 && code < 13.5) { vec4 t = texture2D(uGrain, flatUv * 3.4); shift = (soft.b - .5) * .4 + (t.r - .5) * .16; sHeight = t.a; sBump = .07; sRough = .5 + .25 * soft.b; sGloss = .22; }
      else if (code > 11.5 && code < 12.5) { vec4 t = texture2D(uGrain, vec2(u * 6., v * 1.4)); shift = sin((u + v) * 1500.) * .1 * SEEN(.0042) + (t.r - .5) * .3 * SEEN(.007) + (soft.b - .5) * .34; sRough = .9; }
      else if (code > 10.5 && code < 11.5) { float rib = abs(fract(u / .0105) - .5) * 2., loop = abs(fract(v / .009 + rib * .55) - .5) * 2.; sHeight = (1. - rib * rib) * .85 + loop * .12 * SEEN(.006); shift = (sHeight - .6) * .26 * SEEN(.0078) + (soft.b - .5) * .14; sBump = .1 * SEEN(.0066); sRough = .95; }
      else if (code > 9.5 && code < 10.5) {
        // Cuadros de leñador: franjas anchas oscuras que se cruzan y un hilo claro
        vec2 cell = vec2(fract(u / .058 + .5), fract(v / .066)), wide = smoothstep(.27, .24, abs(cell - .5)), thread = smoothstep(.035, .02, abs(abs(cell - .5) - .37)) * SEEN(.01);
        diffuseColor.rgb *= mix(1., .5, wide.x) * mix(1., .56, wide.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .62, .44), max(thread.x, thread.y) * .24);
        shift = sin((u - v) * 1400.) * .07 * SEEN(.0045) + (soft.b - .5) * .18; sRough = .92;
      }
      else if (code > 8.5 && code < 9.5) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.77, .7, .56), smoothstep(.23, .25, abs(fract(v / .046) - .5))); shift = (texture2D(uGrain, flatUv * 5.).r - .5) * .1 + (soft.b - .5) * .16; sRough = .92; }
      else if (code > 7.5 && code < 8.5) { float ring = side == 1 ? length(vSpot.xz) : v, turn = atan(vSpot.x, vSpot.z) * .1, over = sin(ring * 900.) * sin(turn * 900. + floor(ring * 143.2) * 3.14159); shift = over * .17 * SEEN(.007) + (soft.b - .5) * .3; sHeight = over; sBump = .035 * SEEN(.007); sRough = .82; }
      else if (code > 6.5 && code < 7.5) { sRough = .16; sGloss = .55; }
      else if (code > 5.5 && code < 6.5) { shift = (soft.b - .5) * .12; sRough = .4 + .2 * soft.b; sGloss = .3; }
      else if (code > 4.5 && code < 5.5) { shift = (soft.b - .5) * .2; sRough = .34; sMetal = .4; sGloss = .9; sTint = .8; }
      else if (code < 3.5) { vec2 cell = vec2(u / .019 + floor(v / .0165) * .5, v / .0165); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .72, .6), smoothstep(.2, .13, length(fract(cell) - .5)) * SEEN(.017)); shift = (soft.b - .5) * .2; sRough = .9; }
      else if (code < 4.5) { vec4 t = texture2D(uGrain, flatUv * 4.); shift = (t.r - .5) * .14 + (soft.b - .5) * .2; sRough = .98; }
      else { vec4 t = texture2D(uGrain, flatUv * 5.); shift = (t.r - .5) * .11 * SEEN(.004) + (soft.b - .5) * .2; sHeight = t.r; sBump = .02; sRough = .9; }
    #endif
    diffuseColor.rgb *= 1. + shift;
    #if ! defined( SURFACE_CLOTH )
      float under = 0.;
      for (int i = 0; i < ${MAX_CONTACTS}; i++) { vec4 c = uContacts[i]; vec3 gap = vWorldSpot - c.xyz; if (abs(gap.y) < .45) under = max(under, exp(- dot(gap.xz, gap.xz) / (c.w * c.w)) * smoothstep(.45, .1, abs(gap.y))); }
      diffuseColor.rgb *= 1. - .62 * under * step(.5, vFacet.y);
    #endif
  }`;
const fragmentLight = /* glsl */ `#include <emissivemap_fragment>
  {
    vec3 toEye = normalize(vViewPosition), bounce = (vec4(reflect(- toEye, normal), 0.) * viewMatrix).xyz;
    if (sGloss > .01) {
      vec3 around = mix(uEarth * .5, mix(uSkyLow, uSkyHigh, smoothstep(.05, .7, bounce.y)), smoothstep(-.12, .1, bounce.y));
      float edge = pow(1. - max(dot(normal, toEye), 0.), 5.);
      totalEmissiveRadiance += around * mix(vec3(1.), diffuseColor.rgb * 1.6, sTint) * sGloss * mix(.04 + .96 * edge, .42, sMetal);
    }
    #if NUM_DIR_LIGHTS > 0
      // Hojas y pasto dejan pasar la luz cuando el sol queda detrás
      if (sLeaf > .5) totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * .13 * pow(max(dot(- toEye, directionalLights[0].direction), 0.), 3.);
    #endif
  }`;
/** Relieve fino a partir del mismo grano, sin mapa de normales ni tangentes. */
const fragmentNormal = /* glsl */ `#include <normal_fragment_maps>
  if (sBump > .01) {
    vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition), rx = cross(py, normal), ry = cross(normal, px); float det = dot(px, rx);
    vec3 slope = sign(det) * (dFdx(sHeight) * rx + dFdy(sHeight) * ry) * sBump * .035;
    normal = normalize(abs(det) * normal - clamp(slope, - abs(det) * .7, abs(det) * .7));
  }`;

/** Da a un material el acabado del mundo: grano, brillo, humedad y sombra de contacto. */
export function finish<M extends MeshStandardMaterial>(material: M, kind: Kind, also?: (shader: { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> }) => void): M {
  material.defines = { ...material.defines, [`SURFACE_${kind.toUpperCase()}`]: "" };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, surface);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", vertexPars).replace("#include <begin_vertex>", vertexBody).replace("#include <project_vertex>", vertexWorld);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", fragmentPars).replace("#include <color_fragment>", fragmentColor)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = sRough;").replace("#include <metalnessmap_fragment>", "float metalnessFactor = sMetal;")
      .replace("#include <normal_fragment_maps>", fragmentNormal).replace("#include <emissivemap_fragment>", fragmentLight);
    also?.(shader);
  };
  material.customProgramCacheKey = () => `${kind}${also ? "+" : ""}`;
  return material;
}
