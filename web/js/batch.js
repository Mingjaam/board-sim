// Draw-call batching. A model is built from hundreds of small meshes (one per
// pin, key or screw) so each can be described on hover; drawing them one by one
// is what makes weak GPUs slow. Here every model gets a few merged copies, one
// per material, which are what is actually drawn. The original meshes move to
// layer 1: cameras and shadows skip them, the pointer still finds them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { tiny, shadowOnly } from '/models/detail.js';

export const PICK_LAYER = 1;
/** Layer drawn only by the ambient-occlusion pass: one merged shape per model. */
export const AO_LAYER = 2;
const shapeMat = new THREE.MeshBasicMaterial();
const KEEP = ['position', 'normal', 'uv'];

// ---- realism, applied to every model without touching the models -----------------
// 1. Moulded and machined parts never have knife edges: plain boxes are drawn with a small radius,
//    so every edge catches a line of light. (The pointer still uses the original, exact boxes.)
const rounded = new Map();
function softened(mesh) {
  const g = mesh.geometry, q = g.parameters, mat = mesh.material;
  if (g.type !== 'BoxGeometry' || !q || mat.map || mat.transparent || mat.wireframe || q.widthSegments > 1 || q.heightSegments > 1 || q.depthSegments > 1) return g;
  const s = mesh.scale;
  if (Math.abs(s.x - 1) > 0.01 || Math.abs(s.y - 1) > 0.01 || Math.abs(s.z - 1) > 0.01) return g;
  const min = Math.min(q.width, q.height, q.depth), max = Math.max(q.width, q.height, q.depth);
  if (min < 0.0018 || max > 1.2) return g;                    // pins and traces stay as they are; so do walls
  const r = Math.min(Math.max(min * 0.11, 0.00022), 0.0022);
  const key = `${q.width.toFixed(5)}|${q.height.toFixed(5)}|${q.depth.toFixed(5)}`;
  let out = rounded.get(key);
  if (!out) rounded.set(key, out = new RoundedBoxGeometry(q.width, q.height, q.depth, 1, r));
  return out;
}

// 2. No real surface is perfectly even. Each material gets a fine grain (seen close up, in how it catches the
//    light) and slow changes in sheen across the part, both computed in the shader from the position on the part.
const GRAIN = `
  vec3 labGrain(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
  float labCloud(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(labGrain(i).x, labGrain(i + vec3(1, 0, 0)).x, f.x), mix(labGrain(i + vec3(0, 1, 0)).x, labGrain(i + vec3(1, 1, 0)).x, f.x), f.y);
    float b = mix(mix(labGrain(i + vec3(0, 0, 1)).x, labGrain(i + vec3(1, 0, 1)).x, f.x), mix(labGrain(i + vec3(0, 1, 1)).x, labGrain(i + vec3(1, 1, 1)).x, f.x), f.y);
    return mix(a, b, f.z);
  }`;
export function surfaced(mat) {
  if (!mat?.isMeshStandardMaterial || mat.userData.surfaced || Object.hasOwn(mat, 'onBeforeCompile') || mat.transparent) return mat;
  mat.userData.surfaced = true;
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLabPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLabPos = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vLabPos;${GRAIN}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float labNear = clamp(1.0 - length(fwidth(vLabPos)) * 1800.0, 0.0, 1.0);      // the grain fades out before it could shimmer
        float labMatte = smoothstep(0.38, 0.8, roughnessFactor);
        #ifndef USE_NORMALMAP
          normal = normalize(normal + (labGrain(floor(vLabPos * 3200.0)) - 0.5) * 0.1 * labNear * labMatte);
        #endif
        float labSheen = labCloud(vLabPos * 46.0) * 0.6 + labCloud(vLabPos * 190.0) * 0.4;
        roughnessFactor = clamp(roughnessFactor * (0.84 + 0.34 * labSheen), 0.045, 1.0);
      }`);
  };
  mat.customProgramCacheKey = () => 'lab-surface';
  mat.needsUpdate = true;
  return mat;
}

/** [pieces that cast shadows, pieces too small to]: see `shadowOnly` in models/detail.js. */
function byShadow(mesh, g) {
  const n = mesh.userData.shadowVerts, all = g.attributes.position.count;
  if (n === undefined) return tiny(g) ? [null, g] : [g, null];
  if (n <= 0 || n >= all) return n > 0 ? [g, null] : [null, g];
  const cut = (a, b) => { const o = new THREE.BufferGeometry(); for (const k of KEEP) { const t = g.attributes[k]; o.setAttribute(k, new THREE.BufferAttribute(t.array.slice(a * t.itemSize, b * t.itemSize), t.itemSize)); } return o; };
  return [cut(0, n), cut(n, all)];
}

// ---- shared vertices ------------------------------------------------------------
// Merged shapes list three vertices per triangle. Giving equal ones an index lets the GPU compute each corner
// once instead of up to six times; the picture is the same. Triangle order is kept, so draw ranges stay valid.
const MAPS = ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'emissiveMap', 'aoMap', 'lightMap', 'displacementMap'];
const textured = mat => MAPS.some(k => mat[k]);
export function indexed(g, useUv = true) {
  const P = g.attributes.position, N = g.attributes.normal, T = useUv ? g.attributes.uv : null, n = P?.count || 0;
  if (g.index || n < 300 || !N || !(P.array instanceof Float32Array) || !(N.array instanceof Float32Array) || Object.keys(g.attributes).some(k => !KEEP.includes(k))) return g;
  const p = P.array, q = N.array, t = T?.array;
  let size = 1024; while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1), first = new Uint32Array(n), index = new Uint32Array(n), key = new Int32Array(n * 5);
  let used = 0;
  for (let i = 0; i < n; i++) {
    const a = i * 3, k = used * 5;                 // 0.1 um, about 0.1 degree, 1/16000 of a texture
    key[k] = Math.round(p[a] * 1e7); key[k + 1] = Math.round(p[a + 1] * 1e7); key[k + 2] = Math.round(p[a + 2] * 1e7);
    key[k + 3] = (Math.round(q[a] * 500) + 512) << 20 | (Math.round(q[a + 1] * 500) + 512) << 10 | (Math.round(q[a + 2] * 500) + 512);
    key[k + 4] = t ? Math.imul(Math.round(t[i * 2] * 16384), 65599) + Math.round(t[i * 2 + 1] * 16384) : 0;
    let h = Math.imul(key[k], 73856093) ^ Math.imul(key[k + 1], 19349663) ^ Math.imul(key[k + 2], 83492791) ^ Math.imul(key[k + 3], 1640531527) ^ key[k + 4];
    h = (h ^ h >>> 15) & size - 1;
    for (;; h = h + 1 & size - 1) {
      const e = table[h];
      if (e < 0) { table[h] = used; first[used] = i; index[i] = used++; break; }
      const o = e * 5;
      if (key[o] === key[k] && key[o + 1] === key[k + 1] && key[o + 2] === key[k + 2] && key[o + 3] === key[k + 3] && key[o + 4] === key[k + 4]) { index[i] = e; break; }
    }
  }
  if (used > n * 0.9) return g;
  const out = new THREE.BufferGeometry();
  for (const name of KEEP) {
    const src = g.attributes[name]; if (!src) continue;
    const z = src.itemSize, from = src.array, to = new Float32Array(used * z);
    for (let i = 0; i < used; i++) for (let c = 0, f = first[i] * z; c < z; c++) to[i * z + c] = from[f + c];
    out.setAttribute(name, new THREE.BufferAttribute(to, z));
  }
  out.setIndex(new THREE.BufferAttribute(used < 65536 ? new Uint16Array(index) : index, 1));
  return out;
}
const lone = new WeakMap();                         // geometry drawn as it is -> its indexed copy (models share geometries)

function prepared(mesh, toRoot) {
  const src = softened(mesh);
  if (!(src.attributes.position?.array instanceof Float32Array) || src.attributes.position.isInterleavedBufferAttribute) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const name of Object.keys(g.attributes)) if (!KEEP.includes(name)) g.deleteAttribute(name);
  g.morphAttributes = {}; g.clearGroups();
  for (const name of KEEP) { const a = g.attributes[name]; if (a && (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array) || a.normalized)) return null; }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const m = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld);
  g.applyMatrix4(m);
  if (m.determinant() < 0) {                       // mirrored part: restore the winding
    for (const name of KEEP) {
      const a = g.attributes[name], n = a.itemSize, arr = a.array;
      for (let i = 0; i + 3 * n <= arr.length; i += 3 * n) for (let k = 0; k < n; k++) { const t = arr[i + n + k]; arr[i + n + k] = arr[i + 2 * n + k]; arr[i + 2 * n + k] = t; }
    }
  }
  return g;
}

/**
 * Merge the static meshes under `root` by material. Objects named in
 * root.userData (screen, led, horn ...) are changed while the lab runs and stay as they are.
 */
export function batch(root) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const live = new Set();
  for (const v of Object.values(root.userData)) if (v?.isObject3D) v.traverse(o => live.add(o));
  const buckets = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.userData.proxy || live.has(o)) return;
    const mat = o.material;
    if (!mat || Array.isArray(mat) || mat.visible === false || mat.vertexColors || !o.geometry?.attributes.position) return;
    if (o.morphTargetInfluences?.length || o.renderOrder || o.layers.mask !== 1) return;
    for (let p = o; p; p = p.parent) { if (!p.visible) return; if (p === root) break; }
    const key = `${mat.uuid}|${+(o.castShadow || o.userData.shadowVerts === 0)}${+o.receiveShadow}`;
    let b = buckets.get(key); if (!b) buckets.set(key, b = []);
    b.push(o);
  });
  let saved = 0;
  const solo = [...live].filter(o => o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !o.morphTargetInfluences?.length && !Array.isArray(o.material));
  const solid = [];                                // everything opaque, for the occlusion pass
  for (const meshes of buckets.values()) {
    try {
      const geos = [], used = [];
      for (const m of meshes) { const g = prepared(m, toRoot); if (g) { geos.push(g); used.push(m); } else m.layers.enable(AO_LAYER); }
      if (!geos.length) continue;
      const mat = surfaced(used[0].material);
      const casts = used.some(m => m.castShadow), split = casts && geos.length > 1 ? geos.map((g, i) => byShadow(used[i], g)) : null;
      const big = split?.map(s => s[0]).filter(Boolean), small = split?.map(s => s[1]).filter(Boolean);
      const merged = geos.length > 1 ? mergeGeometries(split ? [...big, ...small] : geos, false) : geos[0];
      if (!merged) { used.forEach(m => m.layers.enable(AO_LAYER)); continue; }
      if (!mat.transparent && mat.depthWrite !== false) solid.push(merged);
      if (geos.length < 2 && softened(used[0]) === used[0].geometry) { solo.push(used[0]); continue; }      // a lone part is drawn as it is, unless its edges were softened
      geos.forEach(g => g.dispose());
      const proxy = new THREE.Mesh(indexed(merged, textured(mat)), mat);
      proxy.castShadow = casts; proxy.receiveShadow = used[0].receiveShadow;
      if (small?.length) shadowOnly(proxy, big.reduce((a, g) => a + g.attributes.position.count, 0));
      proxy.userData.proxy = true; proxy.raycast = () => {};
      root.add(proxy);
      for (const m of used) m.layers.set(PICK_LAYER);
      saved += used.length - 1;
    } catch (err) { console.warn('batch skipped', root.name, err); }
  }
  for (const m of solo) {
    const g = m.geometry; if (g.index || g.groups.length || g.drawRange.start || g.drawRange.count !== Infinity) continue;
    let i = lone.get(g); if (!i) lone.set(g, i = indexed(g));
    m.geometry = i;
  }
  // One mesh per model for the occlusion pass, which only needs shape, not materials.
  try {
    const all = solid.length > 1 ? mergeGeometries(solid, false) : solid[0];
    if (all) {
      const shape = new THREE.Mesh(indexed(all, false), shapeMat);
      shape.layers.set(AO_LAYER); shape.userData.proxy = true; shape.raycast = () => {};
      root.add(shape);
    }
  } catch (err) { console.warn('occlusion shape skipped', root.name, err); }
  for (const o of live) if (o.isMesh) o.layers.enable(AO_LAYER);
  return saved;
}
