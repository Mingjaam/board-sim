// Shared building blocks for the detailed models: real recesses instead of dark stickers.
// Everything is in metres. `Kit` collects geometry per material so a part made of a hundred
// pieces still ends up as one mesh per material (hovering works per part group as before).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const mm = 0.001;
export const HAS_DOM = typeof document !== 'undefined';
export const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
export function part(id, name, desc) { const g = new THREE.Group(); g.name = id; g.userData.part = { id, name, desc }; return g; }
export function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------- shapes
export function rrect(w, h, r, cx = 0, cy = 0, Cls = THREE.Shape) {
  const s = new Cls(), x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  r = Math.min(r, w / 2 - 1e-7, h / 2 - 1e-7);
  if (r <= 0) { s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0, y1); s.closePath(); return s; }
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, y1 - r); s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, y1); s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + r); s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
export const hole = (w, h, r = 0, cx = 0, cy = 0) => rrect(w, h, r, cx, cy, THREE.Path);
export function circle(r, cx = 0, cy = 0, Cls = THREE.Path) { const p = new Cls(); p.absarc(cx, cy, r, 0, Math.PI * 2, false); return p; }
export function poly(pts, Cls = THREE.Shape) { const s = new Cls(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; }

/**
 * Normals weighted by face area, smooth across turns below `deg`. Big flat faces keep their own
 * normal and a narrow one-step bevel then shades like a rounded edge, which saves triangles.
 */
export function crease(geo, deg = 50, caps = false) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position.array, n = p.length / 9, F = new Float32Array(n * 3), U = new Float32Array(n * 3), at = new Map(), cos = Math.cos(deg * Math.PI / 180);
  const key = i => `${Math.round(p[i] * 1e7)},${Math.round(p[i + 1] * 1e7)},${Math.round(p[i + 2] * 1e7)}`, keys = new Array(n * 3);
  for (let f = 0; f < n; f++) {
    const i = f * 9, ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1;
    const q = caps && Math.abs(z) > 0.999 * l ? 1e5 : 1;      // end caps stay perfectly flat
    F.set([x * q, y * q, z * q], f * 3); U.set([x / l, y / l, z / l], f * 3);
    for (let v = 0; v < 3; v++) { const k = keys[f * 3 + v] = key(i + v * 3); const a = at.get(k); if (a) a.push(f); else at.set(k, [f]); }
  }
  const N = new Float32Array(p.length);
  for (let f = 0; f < n; f++) for (let v = 0; v < 3; v++) {
    let x = 0, y = 0, z = 0; const a = f * 3;
    for (const o of at.get(keys[a + v])) { const b = o * 3; if (U[a] * U[b] + U[a + 1] * U[b + 1] + U[a + 2] * U[b + 2] > cos) { x += F[b]; y += F[b + 1]; z += F[b + 2]; } }
    const l = Math.hypot(x, y, z); N.set(l ? [x / l, y / l, z / l] : [U[a], U[a + 1], U[a + 2]], f * 9 + v * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return g;
}

/** Shape in XY pushed along +Z from z0, front and back edges broken by `bevel` (outline keeps its size). */
export function extrude(shape, depth, bevel = 0, seg = 8, z0 = 0) {
  const b = Math.min(bevel, depth / 2 - 1e-7);
  const g = new THREE.ExtrudeGeometry(shape, b > 0
    ? { depth: depth - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: seg }
    : { depth, bevelEnabled: false, curveSegments: seg });
  g.translate(0, 0, z0 + Math.max(b, 0));
  return crease(g, 50, true);
}
/** Like extrude, but the shape lies flat (shape x -> x, shape y -> -z) and grows upward from y0. */
export function slab(shape, height, bevel = 0, seg = 8, y0 = 0) { const g = extrude(shape, height, bevel, seg); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); return g; }
/** Turned part: profile [[radius, y] ...] about the Y axis. */
export function lathe(pts, seg = 24, deg = 50) { return crease(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(p[0], 0), p[1])), seg), deg); }
/** Same, with the profile running along +Z. */
export function latheZ(pts, seg = 24, deg = 50) { const g = lathe(pts, seg, deg); g.rotateX(Math.PI / 2); return g; }
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const cyl = (r0, r1, h, seg = 20) => new THREE.CylinderGeometry(r1, r0, h, seg);

/** Box with its 12 edges broken: 44 triangles that shade like rounded edges. */
export function cbox(w, h, d, c = 0.0003) {
  const X = w / 2, Y = h / 2, Z = d / 2, k = Math.min(c, X * 0.9, Y * 0.9, Z * 0.9), P = [], N = [];
  const V = (sx, sy, sz, a) => { const v = [sx * (X - (a === 0 ? 0 : k)), sy * (Y - (a === 1 ? 0 : k)), sz * (Z - (a === 2 ? 0 : k))]; v.n = [a === 0 ? sx : 0, a === 1 ? sy : 0, a === 2 ? sz : 0]; return v; };
  const tri = (a, b, e) => {
    const n = (b[1] - a[1]) * (e[2] - a[2]) - (b[2] - a[2]) * (e[1] - a[1]), m = (b[2] - a[2]) * (e[0] - a[0]) - (b[0] - a[0]) * (e[2] - a[2]), o = (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]);
    const out = n * (a[0] + b[0] + e[0]) + m * (a[1] + b[1] + e[1]) + o * (a[2] + b[2] + e[2]) > 0;
    for (const v of [a, out ? b : e, out ? e : b]) { P.push(...v); N.push(...v.n); }
  };
  const quad = (a, b, e, f) => { tri(a, b, e); tri(a, e, f); };
  for (const s of [-1, 1]) {
    quad(V(s, -1, -1, 0), V(s, 1, -1, 0), V(s, 1, 1, 0), V(s, -1, 1, 0));
    quad(V(-1, s, -1, 1), V(1, s, -1, 1), V(1, s, 1, 1), V(-1, s, 1, 1));
    quad(V(-1, -1, s, 2), V(1, -1, s, 2), V(1, 1, s, 2), V(-1, 1, s, 2));
    for (const t of [-1, 1]) {
      quad(V(s, t, -1, 0), V(s, t, 1, 0), V(s, t, 1, 1), V(s, t, -1, 1));
      quad(V(s, -1, t, 0), V(s, 1, t, 0), V(s, 1, t, 2), V(s, -1, t, 2));
      quad(V(-1, s, t, 1), V(1, s, t, 1), V(1, s, t, 2), V(-1, s, t, 2));
      for (const u of [-1, 1]) tri(V(s, t, u, 0), V(s, t, u, 1), V(s, t, u, 2));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return g;
}
/** The inside of a box whose front (+Z) is open at z = 0. */
export function cavity(w, h, d) {
  const X = w / 2, Y = h / 2, P = [];
  const quad = (a, b, c, e) => P.push(...a, ...b, ...c, ...a, ...c, ...e);
  quad([-X, -Y, -d], [X, -Y, -d], [X, Y, -d], [-X, Y, -d]);
  quad([-X, -Y, 0], [X, -Y, 0], [X, -Y, -d], [-X, -Y, -d]);
  quad([-X, Y, -d], [X, Y, -d], [X, Y, 0], [-X, Y, 0]);
  quad([-X, -Y, 0], [-X, -Y, -d], [-X, Y, -d], [-X, Y, 0]);
  quad([X, -Y, -d], [X, -Y, 0], [X, Y, 0], [X, Y, -d]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}
/** Round tube / wire along points. */
export const wire = (pts, r, seg = 24, rad = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r, rad);

// ---------------------------------------------------------------- collecting pieces
/** Placement whose +Z points along `dir` and +Y along `up`. */
export function frame(pos, dir = [0, 0, 1], up = [0, 1, 0]) {
  const z = new THREE.Vector3(...dir).normalize(), x = new THREE.Vector3(...up).cross(z).normalize(), y = z.clone().cross(x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(...pos);
}
const E = new THREE.Euler(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), VP = new THREE.Vector3();
/** Too small (under 6 mm) to leave a shadow of its own. */
export const tiny = g => { if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; return Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) < 0.006; };
/** Only the first `n` vertices of an unindexed mesh cast shadows. js/batch.js keeps this when it merges. */
export function shadowOnly(m, n) {
  m.userData.shadowVerts = n;
  if (!n) { m.castShadow = false; return m; }
  m.onBeforeShadow = (r, o, c, sc, g) => g.setDrawRange(0, n);
  m.onAfterShadow = (r, o, c, sc, g) => g.setDrawRange(0, Infinity);
  return m;
}

/** Mark a material whose parts lie flush on or inside others: their shadows would never be seen. */
export const noShadow = mat => { mat.userData.noShadow = true; return mat; };
/** For an imported mesh that holds many separate solids: puts the small ones last and keeps them out of the shadow map. */
export function shadowIslands(m, size = 0.006) {
  const g = m.geometry, p = g.attributes.position, idx = g.index ? g.index.array : Uint32Array.from({ length: p.count }, (_, i) => i);
  const seen = new Map(), up = [], id = new Uint32Array(p.count), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 1e6)},${Math.round(p.getY(i) * 1e6)},${Math.round(p.getZ(i) * 1e6)}`; let j = seen.get(k); if (j === undefined) { seen.set(k, j = up.length); up.push(j); } id[i] = j; }
  for (let i = 0; i < idx.length; i += 3) { const a = find(id[idx[i]]); up[find(id[idx[i + 1]])] = a; up[find(id[idx[i + 2]])] = a; }
  const boxes = new Map(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { const r = find(id[i]); let b = boxes.get(r); if (!b) boxes.set(r, b = new THREE.Box3()); b.expandByPoint(v.fromBufferAttribute(p, i)); }
  const s = m.getWorldScale(new THREE.Vector3()).x, big = [], small = [];
  for (let i = 0; i < idx.length; i += 3) { boxes.get(find(id[idx[i]])).getSize(v); (Math.max(v.x, v.y, v.z) * s < size ? small : big).push(idx[i], idx[i + 1], idx[i + 2]); }
  if (!small.length) return;
  const n = big.length; for (const i of small) big.push(i);
  g.setIndex(big); shadowOnly(m, n);
}

export class Kit {
  constructor() { this.by = new Map(); this.base = null; }
  /** Later pieces are placed in this frame (null: the group's own). */
  at(m) { this.base = m || null; return this; }
  add(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const m = new THREE.Matrix4().compose(VP.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), ONE);
    g.applyMatrix4(this.base ? new THREE.Matrix4().multiplyMatrices(this.base, m) : m);
    let a = this.by.get(mat); if (!a) this.by.set(mat, a = []);
    a.push(g);
    return this;
  }
  /** Make one mesh per material under `group`. */
  into(group) {
    for (const [mat, list] of this.by) {
      // Large pieces first: screws, contacts and the like are drawn but left out of the shadow map, whose texels are about their size.
      const big = list.filter(g => !tiny(g)), n = big.reduce((a, g) => a + g.attributes.position.count, 0);
      const all = big.length === list.length ? list : [...big, ...list.filter(g => !big.includes(g))];
      const m = mesh(all.length > 1 ? mergeGeometries(all, false) : all[0], mat);
      if (mat.userData.noShadow) m.castShadow = false; else if (big.length < list.length) shadowOnly(m, n);
      group.add(m);
    }
    this.by.clear(); this.base = null;
    return group;
  }
}

// ---------------------------------------------------------------- hardware
/** Screw head on the XY plane facing +Z with a real recess. kind: 'ph' cross, 'hex' socket. */
export function screw(k, metal, dark, r, h, kind = 'ph', x = 0, y = 0, z = 0, rot = 0.4) {
  const s = circle(r, 0, 0, THREE.Shape);
  if (kind === 'hex') s.holes.push(poly(Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3) * r * 0.52, Math.sin(i * Math.PI / 3) * r * 0.52]), THREE.Path));
  else { const a = r * 0.6, b = r * 0.15; s.holes.push(poly([[a, -b], [a, b], [b, b], [b, a], [-b, a], [-b, b], [-a, b], [-a, -b], [-b, -b], [-b, -a], [b, -a], [b, -b]], THREE.Path)); }
  k.add(metal, extrude(s, h, Math.min(h * 0.3, r * 0.1), r < 2.3 * mm ? 3 : 5), x, y, z, 0, 0, rot);
  k.add(dark, new THREE.CircleGeometry(r * 0.72, 12), x, y, z + h * 0.35);
}
/** Ribbed cable sleeve along +Z from z = 0, with real grooves. */
export function sleeve(r0, r1, len, ribs = 5, seg = 16) {
  const p = [[0, 0], [r0, 0]], n = ribs * 2 + 1;
  for (let i = 0; i < n; i++) {
    const a = i / n, b = (i + 1) / n, ra = r0 + (r1 - r0) * a, rb = r0 + (r1 - r0) * b, k = i % 2 ? 0.8 : 1;
    p.push([ra * k, a * len], [rb * k, b * len]);
  }
  p.push([0, len]);
  return latheZ(p, seg);
}

// ---------------------------------------------------------------- sockets (mouth at z = 0 facing +Z, cavity behind it)
// M: { metal, dark, gold, plastic, inner? }
export function usbA(k, M, { usb3 = false, depth = 9 * mm, w = 13.2 * mm, h = 5.9 * mm, blue } = {}) {
  const iw = 12.4 * mm, ih = 5.1 * mm, rim = rrect(w, h, 0.5 * mm);
  rim.holes.push(hole(iw, ih, 0.2 * mm));
  k.add(M.metal, extrude(rim, 0.8 * mm, 0.12 * mm, 3), 0, 0, -0.5 * mm);
  k.add(M.inner || M.dark, cavity(iw, ih, depth));
  k.add(usb3 ? blue : M.plastic, cbox(10.9 * mm, 1.75 * mm, depth - 1.1 * mm, 0.2 * mm), 0, 0.95 * mm, -(depth + 1.1 * mm) / 2);
  for (const x of [-3.5, -1, 1, 3.5]) k.add(M.gold, box(0.95 * mm, 0.12 * mm, 5.5 * mm), x * mm, 0.04 * mm, -4.6 * mm);
  for (const x of [-2.9, 2.9]) for (const s of [-1, 1]) k.add(M.metal, box(1.5 * mm, 0.3 * mm, 3 * mm), x * mm, s * 2.42 * mm, -3 * mm, s * 0.09);     // retention springs
}
export function hdmi(k, M, { depth = 9 * mm } = {}) {
  const o = f => [[-7.45 + f, 2.95 - f], [7.45 - f, 2.95 - f], [7.45 - f, -0.35 + f * 0.6], [5.7 - f * 0.6, -2.55 + f], [-5.7 + f * 0.6, -2.55 + f], [-7.45 + f, -0.35 + f * 0.6]].map(p => p.map(v => v * mm)).reverse();
  const s = poly(o(0)); s.holes.push(poly(o(0.45), THREE.Path));
  k.add(M.metal, extrude(s, 0.9 * mm, 0.1 * mm, 2), 0, 0, -0.6 * mm);
  k.add(M.inner || M.dark, cavity(14 * mm, 5 * mm, depth), 0, 0.2 * mm, -0.55 * mm);
  k.add(M.plastic, cbox(10.8 * mm, 1.0 * mm, depth - 1.4 * mm, 0.15 * mm), 0, 0.5 * mm, -(depth + 1.4 * mm) / 2);
  for (let i = 0; i < 10; i++) k.add(M.gold, box(0.42 * mm, 0.08 * mm, 4.5 * mm), (i - 4.5) * mm, 1.03 * mm, -4.2 * mm);
}
export function microB(k, M, depth = 5 * mm) {
  const o = f => [[-3.9 + f, 1.5 - f], [3.9 - f, 1.5 - f], [3.9 - f, -0.2], [2.9 - f * 0.5, -1.4 + f], [-2.9 + f * 0.5, -1.4 + f], [-3.9 + f, -0.2]].map(p => p.map(v => v * mm)).reverse();
  const s = poly(o(0)); s.holes.push(poly(o(0.32), THREE.Path));
  k.add(M.metal, extrude(s, 0.7 * mm, 0.08 * mm, 2), 0, 0, -0.5 * mm);
  k.add(M.inner || M.dark, cavity(7.1 * mm, 2.3 * mm, depth), 0, 0, -0.45 * mm);
  k.add(M.plastic, box(3.6 * mm, 0.5 * mm, depth - 1 * mm), 0, 0.25 * mm, -(depth + 1 * mm) / 2);
}
export function usbC(k, M, depth = 6 * mm) {
  const s = rrect(9 * mm, 3.3 * mm, 1.6 * mm); s.holes.push(hole(8.3 * mm, 2.6 * mm, 1.29 * mm));
  k.add(M.metal, extrude(s, 0.9 * mm, 0.1 * mm, 6), 0, 0, -0.6 * mm);
  k.add(M.inner || M.dark, cavity(8.2 * mm, 2.5 * mm, depth), 0, 0, -0.55 * mm);
  k.add(M.plastic, box(6.6 * mm, 0.7 * mm, depth - 0.9 * mm), 0, 0, -(depth + 0.9 * mm) / 2);
}
/** 8P8C opening outline, latch notch toward +Y; origin at the centre of the main rectangle. */
export const rj45Pts = [[-5.95, -4.25], [5.95, -4.25], [5.95, 4.25], [3.2, 4.25], [3.2, 5.95], [1.8, 5.95], [1.8, 7.35], [-1.8, 7.35], [-1.8, 5.95], [-3.2, 5.95], [-3.2, 4.25], [-5.95, 4.25]].map(p => p.map(v => v * mm));
export const rj45Path = (x = 0, y = 0) => poly(rj45Pts.map(([a, b]) => [a + x, b + y]), THREE.Path);
/** What is inside an RJ45 opening: stepped walls, eight sprung contacts. The face itself is drawn by the caller. */
export function rj45Inside(k, M, depth = 13 * mm) {
  const wall = poly(rj45Pts), g = new THREE.ExtrudeGeometry(wall, { depth, bevelEnabled: false });
  // turn the solid inside out and drop the front cap
  const p = g.attributes.position.array, P = [];
  for (let i = 0; i < p.length; i += 9) { if (p[i + 2] > depth - 1e-6 && p[i + 5] > depth - 1e-6 && p[i + 8] > depth - 1e-6) continue; P.push(p[i], p[i + 1], p[i + 2] - depth, p[i + 6], p[i + 7], p[i + 8] - depth, p[i + 3], p[i + 4], p[i + 5] - depth); }
  const inner = new THREE.BufferGeometry(); inner.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); inner.computeVertexNormals();
  k.add(M.dark, inner);
  k.add(M.plastic, box(11.6 * mm, 1.0 * mm, 4.5 * mm), 0, -3.7 * mm, -depth + 2.4 * mm);
  for (let i = 0; i < 8; i++) k.add(M.gold, box(0.42 * mm, 0.3 * mm, 8.2 * mm), (i - 3.5) * 1.02 * mm, -2.35 * mm, -depth + 6.3 * mm, 0.26);
}
export function barrel(k, M, { size = 9 * mm, r = 3.1 * mm, depth = 9.5 * mm } = {}) {
  const s = rrect(size, size, 0.6 * mm); s.holes.push(circle(r));
  k.add(M.plastic, extrude(s, 1 * mm, 0.2 * mm, 12), 0, 0, -0.7 * mm);
  const tube = new THREE.CylinderGeometry(r, r, depth, 24, 1, true).toNonIndexed(), a = tube.attributes.position.array;
  for (let i = 0; i < a.length; i += 9) for (let j = 0; j < 3; j++) { const t = a[i + 3 + j]; a[i + 3 + j] = a[i + 6 + j]; a[i + 6 + j] = t; }
  tube.deleteAttribute('normal'); tube.computeVertexNormals();
  k.add(M.dark, tube, 0, 0, -depth / 2, Math.PI / 2);
  k.add(M.dark, new THREE.CircleGeometry(r, 20), 0, 0, -depth + 0.05 * mm);
  k.add(M.metal, latheZ([[0, 0], [1 * mm, 0], [1 * mm, depth - 2 * mm], [0.6 * mm, depth - 1.4 * mm], [0, depth - 1.3 * mm]], 12), 0, 0, -depth);
}

// ---------------------------------------------------------------- board-level parts (flat on XZ, standing on y = 0 of the frame)
/** Moulded IC: broken edges, pin-1 dimple, bent leads on two or four sides. */
export function chip(k, M, w, d, h, x, y, z, { sides = 0, pitch = 0.65 * mm, lead = 0.9 * mm, dot = true } = {}) {
  const lift = sides ? 0.12 * mm : 0;
  k.add(M.ic, cbox(w, h - lift, d, Math.min(0.18 * mm, h * 0.2)), x, y + lift + (h - lift) / 2, z);
  if (dot && w > 1.8 * mm) k.add(M.mark, new THREE.CircleGeometry(Math.min(0.28 * mm, w * 0.07), 10), x - w * 0.36, y + h + 0.012 * mm, z + d * 0.36, -Math.PI / 2);
  if (!sides) return;
  const t = 0.14 * mm, b = pitch * 0.45, top = h * 0.5;
  const pin = (px, pz, ry) => {                       // out, down, foot: a gull wing
    const c = Math.cos(ry), s = Math.sin(ry), put = (geo, u, v) => k.add(M.tin, geo, px + u * c, y + v, pz - u * s, 0, ry);
    put(box(lead * 0.4, t, b), lead * 0.2, top); put(box(t, top, b), lead * 0.42, top / 2 + t / 2); put(box(lead * 0.6, t, b), lead * 0.7, t / 2);
  };
  const n = Math.floor((d - 0.5 * mm) / pitch), o = i => (i - (n - 1) / 2) * pitch;
  for (let i = 0; i < n; i++) { pin(x + w / 2, z + o(i), 0); pin(x - w / 2, z + o(i), Math.PI); }
  if (sides === 4) { const m = Math.floor((w - 0.5 * mm) / pitch); for (let i = 0; i < m; i++) { const q = (i - (m - 1) / 2) * pitch; pin(x + q, z + d / 2, -Math.PI / 2); pin(x + q, z - d / 2, Math.PI / 2); } }
}
/** Ceramic capacitor / resistor with soldered metal ends. len along x unless `turn`. */
export function smd(k, M, body, len, wid, h, x, y, z, turn = false) {
  const e = len * 0.22, r = turn ? Math.PI / 2 : 0, c = Math.cos(r), s = Math.sin(r);
  k.add(body, box(len - 2 * e, h, wid * 0.96), x, y + h / 2, z, 0, r);
  for (const q of [-1, 1]) k.add(M.tin, box(e, h * 1.04, wid), x + q * (len - e) / 2 * c, y + h * 0.52, z - q * (len - e) / 2 * s, 0, r);
}
/** Aluminium electrolytic can with its crimp and polarity mark. */
export function ecap(k, M, r, h, x, y, z) {
  k.add(M.black, cbox(r * 2.1, 0.5 * mm, r * 2.1, 0.2 * mm), x, y + 0.25 * mm, z);
  k.add(M.tin, lathe([[0, 0], [r, 0], [r, h * 0.2], [r * 0.93, h * 0.25], [r, h * 0.3], [r, h - r * 0.12], [r * 0.88, h], [0, h]], 20), x, y + 0.4 * mm, z);
  k.add(M.ic, new THREE.CircleGeometry(r * 0.86, 14, 0.6, 1.9), x, y + h + 0.42 * mm, z, -Math.PI / 2);
}
/** Straight pin header along X with chamfered pins and notched strip. Returns pin tip y. */
export function header(k, M, n, x, y, z, { pitch = 2.54 * mm, above = 6 * mm, rows = 1, plastic, tail = 0 } = {}) {
  const P = plastic || M.black, a = 0.64 * mm, top = y + 2.54 * mm + above;
  for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
    const px = x + (i - (n - 1) / 2) * pitch, pz = z + (r - (rows - 1) / 2) * pitch;
    k.add(P, cbox(pitch, 2.5 * mm, pitch, 0.42 * mm), px, y + 1.25 * mm, pz);
    const len = 2.54 * mm + above + tail;
    k.add(M.gold, box(a, len - 0.5 * mm, a), px, top - 0.5 * mm - (len - 0.5 * mm) / 2, pz);
    const tip = new THREE.CylinderGeometry(a * 0.35, a * 0.7071, 0.5 * mm, 4, 1); tip.rotateY(Math.PI / 4);
    k.add(M.gold, crease(tip, 20), px, top - 0.25 * mm, pz);
  }
  return top;
}

// ---------------------------------------------------------------- drawn surfaces
export function canvasTex(w, h, draw, aniso = 8) {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
  draw(c.getContext('2d'), c.width, c.height);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return t;
}
export function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
/**
 * Solder mask with copper under it: pours, 45 degree traces and vias, then `silk(g)` on top.
 * Drawing units are millimetres, origin at the centre, +x right, +y toward +Z.
 */
export function pcbTex(w, d, { mask = '#0d3b22', copper = '#14522f', via = '#9c8a4e', px = 20, seed = 1, density = 1, silk } = {}) {
  const W = w / mm, D = d / mm;
  return canvasTex(W * px, D * px, g => {
    const R = rng(seed);
    g.fillStyle = mask; g.fillRect(0, 0, W * px, D * px);
    g.scale(px, px); g.translate(W / 2, D / 2);
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = copper;
    const n = Math.round(W * D / 26 * density);
    const vias = [];
    for (let i = 0; i < n; i++) {                      // small buses of parallel traces
      let x = (R() - 0.5) * W, y = (R() - 0.5) * D, a = Math.floor(R() * 8) * Math.PI / 4;
      const lanes = 1 + Math.floor(R() * 4), pts = [[x, y]];
      for (let j = 0; j < 3; j++) { const l = 1.2 + R() * Math.min(W, D) * 0.22; x += Math.cos(a) * l; y += Math.sin(a) * l; pts.push([x, y]); a += (R() < 0.5 ? -1 : 1) * Math.PI / 4; }
      g.lineWidth = 0.13 + (R() < 0.12 ? 0.35 : 0);
      for (let q = 0; q < lanes; q++) { const o = q * 0.34; g.beginPath(); pts.forEach(([u, v], j) => (j ? g.lineTo(u + o, v - o) : g.moveTo(u + o, v - o))); g.stroke(); vias.push([pts[0][0] + o, pts[0][1] - o], [x + o, y - o]); }
    }
    for (const [x, y] of vias) { g.fillStyle = via; g.beginPath(); g.arc(x, y, 0.24, 0, 7); g.fill(); g.fillStyle = '#0a0a0a'; g.beginPath(); g.arc(x, y, 0.11, 0, 7); g.fill(); }
    g.fillStyle = g.strokeStyle = '#eef0ea'; g.lineWidth = 0.14; g.textAlign = 'center'; g.textBaseline = 'middle';
    silk?.(g);
  });
}
export function silkText(g, t, x, y, size, { bold = true, rot = 0, align = 'center' } = {}) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(0.1, 0.1); g.textAlign = align;
  g.font = `${bold ? 'bold ' : ''}${size * 10}px Arial, Helvetica, sans-serif`; g.fillText(t, 0, 0); g.restore();
}
/**
 * A bare board lying flat, bottom at y0: drilled outline, drawn top face, plated rings.
 * outline is a Shape in metres (x, -z); holes: [{ x, z, r }].
 */
export function board(group, outline, w, d, t, { edge = 0x2a3a20, tex, holes = [], ring = 0.5 * mm, tin, y0 = 0, rough = 0.42 } = {}) {
  for (const h of holes) outline.holes.push(circle(h.r, h.x, -h.z));
  group.add(mesh(slab(outline, t, 0, 8, y0), std(edge, 0.6, 0)));
  if (tex) {
    const f = new THREE.ShapeGeometry(outline, 8), p = f.attributes.position, uv = f.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / d + 0.5);
    f.rotateX(-Math.PI / 2);
    const m = mesh(f, std(0xffffff, rough, 0.05, { map: tex }), 0, y0 + t + 0.02 * mm, 0); m.castShadow = false;
    group.add(m);
  }
  if (tin && holes.length) {
    const k = new Kit();
    for (const h of holes) {
      k.add(tin, new THREE.RingGeometry(h.r - 0.06 * mm, h.r + ring, 24), h.x, y0 + t + 0.04 * mm, h.z, -Math.PI / 2);
      k.add(tin, new THREE.RingGeometry(h.r - 0.06 * mm, h.r + ring, 24), h.x, y0 - 0.02 * mm, h.z, Math.PI / 2);
      const c = new THREE.CylinderGeometry(h.r - 0.06 * mm, h.r - 0.06 * mm, t + 0.04 * mm, 20, 1, true); c.scale(-1, 1, 1);     // mirrored: seen from inside
      const q = crease(c.toNonIndexed());
      k.add(tin, q, h.x, y0 + t / 2, h.z);
    }
    k.into(group);
  }
}
/** Printed label on a plane; facing +Z until turned. */
export function decal(w, h, tex, { rough = 0.6, clear = false, metal = 0 } = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std(0xffffff, rough, metal, { map: tex, transparent: clear, depthWrite: !clear, ...(clear ? { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 } : {}) }));
  m.receiveShadow = true;
  return m;
}
/** Repeating perforation picture: round holes in a hexagonal grid. */
export function perfTex(sheet, holeColor, cols, rows, r = 0.34) {
  const t = canvasTex(128, 222, (g, w, h) => {
    g.fillStyle = sheet; g.fillRect(0, 0, w, h);
    const put = (x, y) => { g.fillStyle = holeColor; g.beginPath(); g.arc(x, y, r * 128, 0, 7); g.fill(); g.strokeStyle = '#ffffff22'; g.lineWidth = 5; g.beginPath(); g.arc(x, y, r * 128, 0.5, 2.6); g.stroke(); };
    put(64, 55); put(0, 166); put(128, 166);
  });
  if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(cols, rows); }
  return t;
}
/** Axial fan facing +Z: frame, hub, curved blades. size = outer square. */
export function fan(k, M, size, depth, blades = 9) {
  const R = size * 0.46, fr = rrect(size, size, size * 0.06); fr.holes.push(circle(R));
  const c = size * 0.44; for (const a of [-1, 1]) for (const b of [-1, 1]) fr.holes.push(circle(size * 0.018, a * c, b * c));
  k.add(M.black, extrude(fr, depth, 0.4 * mm, 12), 0, 0, -depth);
  k.add(M.black, latheZ([[0, -depth * 0.8], [R * 0.36, -depth * 0.8], [R * 0.36, -1.6 * mm], [R * 0.32, -1 * mm], [0, -1 * mm]], 18));
  if (!blades) return;
  const P = [], n = 4;
  for (let b = 0; b < blades; b++) {
    const a0 = b / blades * Math.PI * 2, pt = (i, j) => { const u = i / n, rr = R * (0.34 + 0.62 * u), th = a0 + u * u * 0.5 + (j - 0.5) * (0.62 - 0.1 * u); return [Math.cos(th) * rr, Math.sin(th) * rr, -depth * (0.2 + 0.5 * j + 0.05 * u)]; };
    for (let i = 0; i < n; i++) { const p = [pt(i, 0), pt(i + 1, 0), pt(i + 1, 1), pt(i, 1)]; for (const f of [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]]) for (const q of f) P.push(...p[q]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
  k.add(M.blade || M.black, g);
}
/**
 * Small prints on parts lying flat (chip markings, labels), packed into one picture so they cost one draw call.
 * items: { w, d, x, y, z, ry?, draw(ctx) } or { w, d, m: frame matrix, draw } for any other face, with ctx in millimetres, origin at the label's centre.
 */
export function prints(items, px = 40, opt = {}) {
  if (!HAS_DOM || !items.length) return null;
  const pad = 2, W = 1024; let x = pad, y = pad, row = 0;
  const at = items.map(i => { const w = Math.min(W - 2 * pad, Math.ceil(i.w / mm * px)), h = Math.ceil(i.d / mm * px); if (x + w + pad > W) { x = pad; y += row + pad; row = 0; } const r = [x, y, w, h]; x += w + pad; row = Math.max(row, h); return r; });
  const H = Math.min(2048, 2 ** Math.ceil(Math.log2(y + row + pad)));
  const tex = canvasTex(W, H, g => items.forEach((it, i) => {
    const [ox, oy, w, h] = at[i]; g.save(); g.beginPath(); g.rect(ox, oy, w, h); g.clip(); g.translate(ox + w / 2, oy + h / 2); g.scale(w / (it.w / mm), h / (it.d / mm));
    g.fillStyle = g.strokeStyle = '#b9bdc2'; g.lineWidth = 0.12; g.textAlign = 'center'; g.textBaseline = 'middle'; it.draw(g); g.restore();
  }));
  const geos = items.map((it, i) => {
    const [ox, oy, w, h] = at[i], g = new THREE.PlaneGeometry(it.w, it.d), uv = g.attributes.uv;
    for (let k = 0; k < 4; k++) uv.setXY(k, (ox + uv.getX(k) * w) / W, 1 - (oy + (1 - uv.getY(k)) * h) / H);
    if (it.m) return g.applyMatrix4(it.m);
    g.rotateX(-Math.PI / 2); g.rotateY(it.ry || 0); g.translate(it.x, it.y, it.z); return g;
  });
  const m = new THREE.Mesh(mergeGeometries(geos), std(0xffffff, 0.6, 0, { map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, ...opt }));
  m.receiveShadow = true; m.raycast = () => {};
  return m;
}
/** Marking of a chip: lines of text with the first one larger. */
export const lines = (list, size = 0.9, color = '#b4b8bd') => g => { g.fillStyle = color; const n = list.length; list.forEach((t, i) => silkText(g, t, 0, (i - (n - 1) / 2) * size * 1.35, i ? size * 0.8 : size, { bold: !i })); };
