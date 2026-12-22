// The room: an L-shaped pair of desks in a small, warm study. The main desk
// (with the work mat) runs left-right; an empty second desk joins its right end
// and runs toward the viewer. Both tops are at y = 0, so everything placed in
// the lab sits on them.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as X from './detail.js';

export const DESK = { thickness: 0.035, height: 0.74 };
/** Desk tops as rectangles in the XZ plane (metres). */
export const DESKS = [
  { id: 'main', minX: -1.3, maxX: 1.3, minZ: -0.65, maxZ: 0.65 },
  { id: 'side', minX: 1.3, maxX: 2.4, minZ: -0.65, maxZ: 1.75 },
  { id: 'left', minX: -2.4, maxX: -1.3, minZ: -0.65, maxZ: 1.75 },      // robot arm desk (server/catalog.js has the same list)
];
/** Bounding box of both desks, for anything that only needs rough limits. */
export const WORK_AREA = { minX: -2.4, maxX: 2.4, minZ: -0.65, maxZ: 1.75 };

/** Nearest point that is on a desk top, keeping `margin` from the edges. */
export function clampToDesk(x, z, margin = 0.04) {
  let best = null, bestD = Infinity;
  for (const d of DESKS) {
    // The edge the two desks share is not an edge of the surface.
    const maxX = d.id === 'side' ? d.maxX - margin : d.maxX, minX = d.id === 'left' ? d.minX + margin : d.minX;
    const cx = Math.min(Math.max(x, minX), maxX), cz = Math.min(Math.max(z, d.minZ + margin), d.maxZ - margin);
    const dist = (cx - x) ** 2 + (cz - z) ** 2;
    if (dist < bestD) { bestD = dist; best = [cx, cz]; }
  }
  return best;
}

function canvasTexture(w, h, draw, repeat) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

// Photographed surfaces (web/models/tex/*.jpg). They arrive after the room is built; `roomReady()` resolves when all are in.
const TEX = new URL('./tex/', import.meta.url).href;
const pending = [];
export const roomReady = () => Promise.all(pending);
/**
 * { map, normalMap } for a material, from a photograph. Tiles are mirrored at their edges, which hides the seam of
 * a picture that was not made to repeat. `bump`: also derive surface relief from the picture's light and dark.
 */
function photo(name, repeat, { bump = 0, mirror = true } = {}) {
  if (typeof document === 'undefined') return {};
  const set = t => { if (repeat) { t.wrapS = t.wrapT = mirror ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping; t.repeat.set(...repeat); } t.anisotropy = 8; return t; };
  const map = set(new THREE.Texture()); map.colorSpace = THREE.SRGBColorSpace;
  const relief = bump ? set(new THREE.Texture()) : null;
  pending.push(new Promise(done => {
    const img = new Image();
    img.onload = () => {
      map.image = img; map.needsUpdate = true;
      if (relief) { relief.image = normalMap(512, 512, (g, w, h) => g.drawImage(img, 0, 0, w, h), bump).image; relief.needsUpdate = true; }
      done();
    };
    img.onerror = done;
    img.src = `${TEX}${name}.jpg`;
  }));
  return relief ? { map, normalMap: relief } : { map };
}

/** Repeatable pseudo-random numbers, so the room looks the same on every load. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * Tangent-space normal map from a greyscale height drawing (white = high).
 * The drawing wraps around, so the map tiles.
 */
function normalMap(w, h, draw, strength = 2, repeat) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  draw(g, w, h);
  const src = g.getImageData(0, 0, w, h).data, out = g.createImageData(w, h), o = out.data;
  const H = (x, y) => src[(((y + h) % h) * w + (x + w) % w) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x - 1, y) - H(x + 1, y)) * strength, dy = (H(x, y - 1) - H(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    o[i] = (dx / l * 0.5 + 0.5) * 255; o[i + 1] = (-dy / l * 0.5 + 0.5) * 255; o[i + 2] = (1 / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

/** Fine speckle: used for fabric, plaster and paint so flat colours stop looking flat. */
const speckle = (base, amount, seed = 1, size = 1) => (g, w, h) => {
  const r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h / (size * size) * 0.6; i++) {
    const v = r() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${r() * amount})`;
    g.fillRect(r() * w, r() * h, size, size);
  }
};

/** Woven cloth: two sets of threads crossing. */
const weave = (base, seed = 3) => (g, w, h) => {
  speckle(base, 0.1, seed)(g, w, h);
  const r = rng(seed + 1);
  for (let y = 0; y < h; y += 4) { g.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.04})`; g.fillRect(0, y, w, 2); }
  for (let x = 0; x < w; x += 4) { g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.05})`; g.fillRect(x, 0, 2, h); }
};

const grain = (base, dark, light, seed = 7) => (g, w, h) => {
  const R = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // Broad bands of slightly different tone, then the fine lines of the grain.
  for (let i = 0; i < 26; i++) { const y = R() * h, t = 10 + R() * 60; g.fillStyle = `rgba(${R() < 0.5 ? dark : light},${0.03 + R() * 0.05})`; g.fillRect(0, y, w, t); if (y + t > h) g.fillRect(0, y - h, w, t); }
  for (let i = 0; i < 2600; i++) {
    const y = R() * h, l = 80 + R() * 500, x = R() * w;
    g.strokeStyle = `rgba(${R() < 0.5 ? dark : light},${0.04 + R() * 0.07})`;
    g.lineWidth = 0.4 + R() * 1.3;
    g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + l / 3, y + (R() - 0.5) * 5, x + 2 * l / 3, y + (R() - 0.5) * 5, x + l, y); g.stroke();
  }
};

/** Floorboards. `seams` only draws the gaps (for the bump map). */
const plankLayout = (() => { const R = rng(21), rows = []; for (let r = 0; r < 8; r++) { const xs = []; for (let x = (r % 2) * 0.25 + R() * 0.06; x < 1; x += 1 / 2.2) xs.push(x); rows.push({ xs, tones: xs.map(() => R()).concat(R()) }); } return rows; })();
function planks(g, w, h) {
  grain('#9c7049', '70,45,24', '205,160,115', 11)(g, w, h);
  plankLayout.forEach((row, r) => {
    const y = r * h / 8, edges = [0, ...row.xs.map(x => x * w), w];
    for (let i = 0; i < edges.length - 1; i++) { const t = row.tones[i]; g.fillStyle = t < 0.5 ? `rgba(40,22,8,${(0.5 - t) * 0.36})` : `rgba(255,225,180,${(t - 0.5) * 0.3})`; g.fillRect(edges[i], y, edges[i + 1] - edges[i], h / 8); }
  });
  plankSeams(g, w, h, 'rgba(38,22,10,0.7)', 2);
}
function plankSeams(g, w, h, style, lw) {
  g.strokeStyle = style; g.lineWidth = lw;
  plankLayout.forEach((row, r) => {
    const y = r * h / 8;
    g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    for (const x of row.xs) { g.beginPath(); g.moveTo(x * w, y); g.lineTo(x * w, y + h / 8); g.stroke(); }
  });
}

const box = (w, h, d, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.castShadow = true; m.receiveShadow = true; return m; };
/** Box with softened edges: real furniture never has knife-sharp corners, and the edge catches the light. */
const rbox = (w, h, d, mat, r = 0.006) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat); m.castShadow = true; m.receiveShadow = true; return m; };
/** Flat slab with rounded corners lying in the XZ plane (top at y = t). UVs are in metres. */
function slab(w, d, r, t, mat, hole = 0) {
  const path = (W, D, R, s) => { s.moveTo(-W / 2 + R, -D / 2); s.lineTo(W / 2 - R, -D / 2); s.absarc(W / 2 - R, -D / 2 + R, R, -Math.PI / 2, 0); s.lineTo(W / 2, D / 2 - R); s.absarc(W / 2 - R, D / 2 - R, R, 0, Math.PI / 2); s.lineTo(-W / 2 + R, D / 2); s.absarc(-W / 2 + R, D / 2 - R, R, Math.PI / 2, Math.PI); s.lineTo(-W / 2, -D / 2 + R); s.absarc(-W / 2 + R, -D / 2 + R, R, Math.PI, Math.PI * 1.5); return s; };
  const shape = path(w, d, r, new THREE.Shape());
  if (hole) shape.holes.push(path(w - hole * 2, d - hole * 2, Math.max(r - hole, 0.001), new THREE.Path()));
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 10 }), mat);
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  return m;
}

export function buildRoom() {
  const room = new THREE.Group();
  room.name = 'room';
  const { thickness: T, height: H } = DESK;
  const FLOOR = -H;
  const M = (color, rough = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });

  // ---- desks ---------------------------------------------------------------
  const wood = new THREE.MeshPhysicalMaterial({
    color: 0xe6cba6, ...photo('desk', [1.3, 3.4], { bump: 3 }), roughness: 0.5, normalScale: new THREE.Vector2(0.3, 0.3),
    clearcoat: 0.3, clearcoatRoughness: 0.4,
    polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4,
  });
  const metal = M(0x26292d, 0.42, { metalness: 0.75 });
  const foot = M(0x101113, 0.9), bolt = X.noShadow(M(0xb9bec4, 0.35, { metalness: 0.9 }));
  for (const d of DESKS) {
    const w = d.maxX - d.minX, dp = d.maxZ - d.minZ, cx = (d.minX + d.maxX) / 2, cz = (d.minZ + d.maxZ) / 2;
    // Tops cast shadows too: otherwise things on the desk would shadow the floor straight through it.
    const top = rbox(w, T, dp, wood, 0.005); top.position.set(cx, -T / 2, cz); room.add(top);
    // Steel underframe: legs with levelling feet and top plates, rails between them, a stretcher along the back.
    const k = new X.Kit(), lx = w / 2 - 0.07, lz = dp / 2 - 0.07, y1 = -T, h = H - T;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = cx + sx * lx, z = cz + sz * lz;
      k.add(metal, X.slab(X.rrect(0.05, 0.05, 0.006), h - 0.016, 0.0012, 3, -H + 0.016), x, 0, z);
      k.add(foot, X.lathe([[0, 0], [0.02, 0], [0.021, 0.003], [0.019, 0.008], [0.008, 0.01], [0.006, 0.018]], 20), x, -H, z);
      k.add(metal, X.slab(X.rrect(0.11, 0.11, 0.012), 0.004, 0.0006, 3, y1 - 0.004), x - sx * 0.02, 0, z - sz * 0.02);
      for (const [a, b] of [[-1, 1], [1, -1], [-1, -1]]) X.screw(k.at(X.frame([x - sx * 0.02 + a * sx * 0.043, y1 - 0.004, z - sz * 0.02 + b * sz * 0.043], [0, -1, 0], [0, 0, 1])), bolt, foot, 0.0045, 0.002, 'ph', 0, 0, 0, a + b); k.at();
    }
    for (const sz of [-1, 1]) k.add(metal, X.cbox(w - 0.19, 0.04, 0.025, 0.002), cx, y1 - 0.024, cz + sz * lz);
    for (const sx of [-1, 1]) k.add(metal, X.cbox(0.025, 0.04, dp - 0.19, 0.002), cx + sx * lx, y1 - 0.024, cz);
    if (d.id === 'main') {                                    // wire tray hanging under the rear edge
      const tz = d.minZ + 0.2, tw = w - 0.7, ty = y1 - 0.13;
      for (let i = 0; i <= 5; i++) { const a = i / 5; k.add(metal, new THREE.CylinderGeometry(0.0022, 0.0022, tw, 6), cx, ty, tz - 0.06 + a * 0.12, 0, 0, Math.PI / 2); }
      for (const [y, z] of [[0.035, -0.06], [0.07, -0.06], [0.035, 0.06], [0.07, 0.06]]) k.add(metal, new THREE.CylinderGeometry(0.0022, 0.0022, tw, 6), cx, ty + y, tz + z, 0, 0, Math.PI / 2);
      for (let i = 0; i <= 12; i++) { const x = cx - tw / 2 + tw * i / 12, V = (y, z) => new THREE.Vector3(x, y, z); k.add(metal, X.wire(i % 4 ? [V(ty + 0.07, tz - 0.06), V(ty, tz - 0.06), V(ty, tz + 0.06), V(ty + 0.07, tz + 0.06)] : [V(y1, tz - 0.06), V(ty, tz - 0.06), V(ty, tz + 0.06), V(y1, tz + 0.06)], 0.0022, 12, 5)); }
    }
    k.into(room);
  }
  const m0 = DESKS[0];
  // Work mat: woven cloth with rounded corners and a stitched border.
  const mw = m0.maxX - m0.minX - 0.24, md = m0.maxZ - m0.minZ - 0.2;
  const cloth0 = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.97, ...photo('felt', [10, 10], { bump: 4 }), normalScale: new THREE.Vector2(0.35, 0.35),
    // The mat lies a fraction of a millimetre above the desk: from across the room that is less than the depth
    // buffer can tell apart. The desk under it is drawn as if slightly farther (see `wood`), the mat a little less so;
    // nothing is pulled forward, or the mat would show through cables and notes lying on it.
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
  });
  const mat = slab(mw, md, 0.03, 0.0018, cloth0); mat.position.y = -0.0016;
  const stitch = slab(mw - 0.016, md - 0.016, 0.024, 0.0003, M(0x55665f, 0.9), 0.0016); stitch.position.y = 0.00005;
  room.add(mat, stitch);

  // ---- shell ---------------------------------------------------------------
  const X0 = -3.2, X1 = 3.0, Z0 = -1.05, Z1 = 3.6, TOP = 2.5 - H;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0), new THREE.MeshPhysicalMaterial({
    color: 0xffffff, ...photo('floor', [2, 1.5], { bump: 4 }), roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.3, normalScale: new THREE.Vector2(0.45, 0.45),
  }));
  floor.rotation.x = -Math.PI / 2; floor.position.set((X0 + X1) / 2, FLOOR, (Z0 + Z1) / 2); floor.receiveShadow = true;
  room.add(floor);
  const plaster = normalMap(256, 256, speckle('#808080', 0.5, 5, 2), 1.2, [8, 4]);
  const wallMat = M(0xeae0d0, 0.93, { normalMap: plaster, normalScale: new THREE.Vector2(0.25, 0.25) }), wallH = TOP - FLOOR;
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0), M(0xf4efe6, 0.95));
  ceil.rotation.x = Math.PI / 2; ceil.position.set((X0 + X1) / 2, TOP, (Z0 + Z1) / 2); room.add(ceil);
  const wall = (w, x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, wallH), wallMat); m.position.set(x, FLOOR + wallH / 2, z); m.rotation.y = ry; m.receiveShadow = true; room.add(m); return m; };
  // The back wall has a real opening for the window, so the view outside shifts as you move.
  const WX = -1.9, WY = 0.75, WW = 1.1, WH = 1.2;
  {
    const sh = new THREE.Shape(); sh.moveTo(X0, FLOOR); sh.lineTo(X1, FLOOR); sh.lineTo(X1, TOP); sh.lineTo(X0, TOP); sh.closePath();
    const hole = new THREE.Path(); hole.moveTo(WX - WW / 2, WY - WH / 2); hole.lineTo(WX - WW / 2, WY + WH / 2); hole.lineTo(WX + WW / 2, WY + WH / 2); hole.lineTo(WX + WW / 2, WY - WH / 2); hole.closePath();
    sh.holes.push(hole);
    const geo = new THREE.ShapeGeometry(sh), uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - X0) / (X1 - X0), (pos.getY(i) - FLOOR) / wallH);
    const m = new THREE.Mesh(geo, wallMat); m.position.z = Z0; m.receiveShadow = true; room.add(m);
  }
  wall(Z1 - Z0, X0, (Z0 + Z1) / 2, Math.PI / 2);
  wall(Z1 - Z0, X1, (Z0 + Z1) / 2, -Math.PI / 2);
  const skirt = M(0xf6f1e8, 0.7);
  {
    // Skirting with a moulded top edge, run along three walls; the profile is (away from the wall, up).
    const prof = L => { const p = new THREE.Shape([[0, 0], [0.016, 0], [0.016, 0.066], [0.013, 0.07], [0.013, 0.076], [0.008, 0.086], [0.005, 0.09], [0, 0.09]].map(a => new THREE.Vector2(...a))); return X.extrude(p, L, 0, 1); }, k = new X.Kit();
    const run = (x, z, dir, L) => k.at(X.frame([x, FLOOR, z], dir, [0, 1, 0])).add(skirt, prof(L));
    run(X1, Z0, [-1, 0, 0], X1 - X0); k.at(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)).setPosition(X0, FLOOR, Z0)).add(skirt, prof(Z1 - Z0));
    run(X1, Z1, [0, 0, -1], Z1 - Z0);
    // Wall sockets and a light switch: plate, recessed wells with contacts, rocker.
    const plate = X.noShadow(M(0xf7f5f0, 0.4)), dark = X.noShadow(M(0x1c1c1e, 0.8));
    const socket = (x, y, z, n) => { k.at(X.frame([x, y, z], z === Z0 ? [0, 0, 1] : [x < 0 ? 1 : -1, 0, 0], [0, 1, 0])); const s = X.rrect(0.075 * n + 0.008, 0.086, 0.006); for (let i = 0; i < n; i++) s.holes.push(X.circle(0.0205, (i - (n - 1) / 2) * 0.075)); k.add(plate, X.extrude(s, 0.009, 0.0015, 12)); for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2) * 0.075; k.add(plate, new THREE.CircleGeometry(0.0206, 28), u, 0, 0.0004); for (const q of [-1, 1]) { k.add(dark, new THREE.CircleGeometry(0.0026, 14), u + q * 0.0095, 0, 0.0006); k.add(bolt, X.cbox(0.004, 0.003, 0.006, 0.0005), u, q * 0.0192, 0.004); } } };
    socket(-0.75, FLOOR + 0.3, Z0, 2); socket(1.45, FLOOR + 0.3, Z0, 2); socket(X1, FLOOR + 0.3, 2.2, 2); socket(X0, FLOOR + 0.3, 2.75, 1);
    k.at(X.frame([X0, FLOOR + 1.2, 3.2], [1, 0, 0], [0, 1, 0])).add(plate, X.extrude(X.rrect(0.072, 0.12, 0.006), 0.008, 0.0015, 3)); for (const q of [-1, 1]) k.add(plate, X.cbox(0.026, 0.05, 0.007, 0.0015), q * 0.0145, 0, 0.0085, q * 0.06);
    k.into(room);
  }

  // Rug in front of the desks.
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.7), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, ...photo('rug') }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0.1, FLOOR + 0.004, 1.65); rug.receiveShadow = true;
  room.add(rug);

  // ---- window with curtains (back wall, left of centre) ----------------------
  const win = new THREE.Group(); win.position.set(WX, WY, Z0);
  const frame = M(0xf8f4ec, 0.45);
  const DEPTH = 0.16;          // wall thickness seen in the opening
  // Outside: a photograph well behind the wall, and plain sky beyond its edges for the steepest angles.
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 5.13), new THREE.MeshBasicMaterial({ ...photo('outside'), fog: false }));
  outside.material.color.setScalar(1.55);          // daylight is far brighter than the room
  outside.position.set(0, 0.55, -2.6);
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), new THREE.MeshBasicMaterial({ color: 0xa9cdf2 })); sky.material.color.multiplyScalar(1.5);
  sky.position.set(0, 1.2, -2.7);
  win.add(outside, sky);
  // The sides of the opening, the sash and its bars, and the glass.
  for (const [w, h, x, y] of [[WW + 0.02, 0.012, 0, WH / 2], [WW + 0.02, 0.012, 0, -WH / 2], [0.012, WH, -WW / 2, 0], [0.012, WH, WW / 2, 0]]) { const b = box(w, h, DEPTH, frame); b.position.set(x, y, -DEPTH / 2); b.castShadow = false; win.add(b); }
  for (const [w, h, x, y] of [[WW, 0.045, 0, WH / 2 - 0.022], [WW, 0.055, 0, -WH / 2 + 0.027], [0.045, WH, -WW / 2 + 0.022, 0], [0.045, WH, WW / 2 - 0.022, 0], [0.04, WH, 0, 0], [WW, 0.026, 0, 0.08]]) { const b = rbox(w, h, 0.045, frame, 0.004); b.position.set(x, y, -0.09); b.castShadow = false; win.add(b); }
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(WW, WH), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, roughness: 0.03, metalness: 0, depthWrite: false, envMapIntensity: 1.6 }));
  glass.position.z = -0.09; win.add(glass);
  // Architrave around the opening on the room side, and the sill.
  for (const [w, h, x, y] of [[WW + 0.16, 0.07, 0, WH / 2 + 0.035], [0.07, WH + 0.02, -WW / 2 - 0.035, 0], [0.07, WH + 0.02, WW / 2 + 0.035, 0]]) { const b = rbox(w, h, 0.022, frame, 0.005); b.position.set(x, y, 0.011); b.castShadow = false; win.add(b); }
  { const k = new X.Kit(); k.add(bolt, X.cbox(0.05, 0.016, 0.012, 0.003), 0, 0.08, -0.062); k.add(bolt, X.cbox(0.012, 0.012, 0.03, 0.003), 0.012, 0.09, -0.05); k.into(win); }
  const sill = rbox(WW + 0.22, 0.03, 0.17, frame, 0.008); sill.position.set(0, -WH / 2 - 0.015, 0.045); win.add(sill);
  // Curtains: cloth hanging in folds from rings on a rod, drawn to the sides.
  const cloth = new THREE.MeshStandardMaterial({ color: 0xf2e6da, roughness: 0.95, side: THREE.DoubleSide, ...photo('linen', [2.2, 5], { bump: 5 }), normalScale: new THREE.Vector2(0.5, 0.5) });
  for (const s of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(0.36, 1.62, 72, 8), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 0.36 + 0.5, v = p.getY(i) / 1.62 + 0.5;          // 0..1 across and up
      const open = 0.75 + 0.25 * (1 - v);                                    // the hem hangs a little wider than the gathered top
      p.setX(i, (u - 0.5) * 0.36 * open);
      p.setZ(i, Math.sin(u * Math.PI * 11) * 0.02 * (0.7 + 0.3 * Math.sin(u * 5 + v * 2)) + Math.sin(v * 3 + u * 9) * 0.004);
    }
    geo.computeVertexNormals();
    const c = new THREE.Mesh(geo, cloth); c.position.set(s * (WW / 2 + 0.2), -0.1, 0.075); c.castShadow = true; c.receiveShadow = true; win.add(c);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), metal); knob.position.set(s * 0.99, 0.74, 0.075); win.add(knob);
    for (let i = 0; i < 6; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.003, 6, 16), metal); ring.position.set(s * (WW / 2 + 0.07 + i * 0.052), 0.727, 0.075); ring.rotation.y = Math.PI / 2; win.add(ring); }
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.96, 14), metal); rod.rotation.z = Math.PI / 2; rod.position.set(0, 0.74, 0.075); win.add(rod);
  room.add(win);

  // ---- wall shelf with books and a plant (back wall, behind the main desk) ---
  const shelf = new THREE.Group(); shelf.position.set(0.55, 0.78, Z0 + 0.11);
  const board = rbox(1.5, 0.03, 0.2, wood, 0.004); shelf.add(board);
  const covers = [0x2f4a63, 0x8a4a55, 0xc9ab72, 0x55766b, 0x6e4a3f, 0x26394a, 0xa8694f, 0x5a5478];
  const pages = X.noShadow(M(0xefe6d2, 0.95)), gilt = X.noShadow(M(0xd8c79a, 0.5, { metalness: 0.4 }));
  let bx = -0.68;
  for (let i = 0; i < 13; i++) {
    const w = 0.022 + (i * 7 % 5) * 0.006, h = 0.17 + (i * 5 % 4) * 0.02;
    const book = new THREE.Group(); book.position.set(bx + w / 2, 0.015 + h / 2, 0); if (i === 12) book.rotation.z = -0.22;
    {
      // Case binding: two boards and a rounded spine around a block of pages that sits back from the edges.
      const k = new X.Kit(), cover = M(covers[i % covers.length], 0.8), b = 0.0022, sp = new THREE.Shape();
      sp.moveTo(-w / 2, 0); sp.quadraticCurveTo(0, 0.008, w / 2, 0); sp.lineTo(w / 2, -0.002); sp.quadraticCurveTo(0, 0.0055, -w / 2, -0.002);
      for (const q of [-1, 1]) k.add(cover, X.cbox(b, h, 0.138, 0.0006), q * (w / 2 - b / 2), 0, -0.002);
      k.at(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)).setPosition(0, h / 2, 0.067)).add(cover, X.extrude(sp, h, 0, 8));
      k.at().add(pages, X.box(w - 2 * b, h - 0.008, 0.13), 0, 0, -0.003);
      const band = (y, t) => k.at(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)).setPosition(0, y + t / 2, 0.0673)).add(gilt, X.extrude(sp, t, 0, 8));
      band(h * 0.24, 0.016); band(h * 0.24 + 0.014, 0.0015); band(h * 0.24 - 0.014, 0.0015); if (i % 2) band(-h * 0.36, 0.006);
      k.into(book);
    }
    shelf.add(book); bx += w + 0.003;
  }
  const pot = (x, y, z, s = 1) => {
    const g = new THREE.Group(); g.position.set(x, y, z);
    // Terracotta pot turned on a wheel: flared wall, rolled rim, and a saucer under it.
    const prof = [[0.0, 0], [0.04, 0], [0.042, 0.004], [0.052, 0.078], [0.058, 0.08], [0.06, 0.09], [0.056, 0.092], [0.05, 0.088], [0.048, 0.02]].map(([r, y]) => new THREE.Vector2(r * s, y * s));
    const clay = M(0xc27f58, 0.82);
    const p = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), clay); p.castShadow = true; p.receiveShadow = true; g.add(p);
    const saucer = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.058, 0], [0.066, 0.012], [0.062, 0.012], [0.055, 0.004], [0, 0.004]].map(([r, y]) => new THREE.Vector2(r * s, y * s)), 40), clay); saucer.castShadow = true; g.add(saucer);
    { const k = new X.Kit(), peb = [M(0x5a4433, 1), M(0x8d8072, 0.95)]; for (let i = 0; i < 34; i++) { const a = i * 2.4, d = Math.sqrt((i + 0.5) / 34) * 0.045 * s; k.add(peb[i % 2], new THREE.DodecahedronGeometry((0.0025 + (i % 5) * 0.0006) * s, 0), Math.cos(a) * d, 0.0868 * s, Math.sin(a) * d, i, i * 2, 0); } k.into(g); }
    const soil = new THREE.Mesh(new THREE.CircleGeometry(0.05 * s, 20), M(0x3b2a1e, 1)); soil.rotation.x = -Math.PI / 2; soil.position.y = 0.086 * s; g.add(soil);
    // Leaves: long blades that rise from the pot and arch outward, each a little different.
    const R = rng(Math.round(x * 100 + s * 7));
    const leaves = [M(0x3f7a4a, 0.6, { side: THREE.DoubleSide }), M(0x55914f, 0.6, { side: THREE.DoubleSide }), M(0x2f6a43, 0.65, { side: THREE.DoubleSide })];
    for (let i = 0; i < 24; i++) {
      const len = (0.14 + R() * 0.12) * s, wid = (0.02 + R() * 0.014) * s, lean = i < 8 ? 0.15 + R() * 0.35 : 0.6 + R() * 0.95;
      const geo = new THREE.PlaneGeometry(wid, len, 4, 14), p = geo.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const t = p.getY(k) / len + 0.5, across = p.getX(k) / wid;                       // 0 at the stem .. 1 at the tip
        const taper = Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.15)) ** 0.7;
        p.setXYZ(k, across * wid * taper, t * len * Math.cos(t * lean), t * len * Math.sin(t * lean) * 0.9 + Math.abs(across) * wid * 0.5);   // arch over, and fold along the midrib
      }
      geo.computeVertexNormals();
      const l = new THREE.Mesh(geo, leaves[i % 3]); l.position.set(0, 0.085 * s, 0); l.rotation.y = i * 2.4 + R(); l.castShadow = true; l.receiveShadow = true;
      g.add(l);
    }
    return g;
  };
  shelf.add(pot(0.52, 0.015, 0));
  {
    // Pressed-steel brackets: wall leg, shelf leg and a curved brace, screwed on.
    const k = new X.Kit(), V = (y, z) => new THREE.Vector3(0, y, z);
    for (const x of [-0.6, 0.6]) {
      k.at(new THREE.Matrix4().setPosition(x, 0, 0)); k.add(metal, X.cbox(0.022, 0.15, 0.004, 0.001), 0, -0.09, -0.107); k.add(metal, X.cbox(0.022, 0.004, 0.17, 0.001), 0, -0.017, -0.024);
      k.add(metal, X.wire([V(-0.15, -0.105), V(-0.12, -0.06), V(-0.06, 0.01), V(-0.019, 0.045)], 0.004, 16, 8));
      for (const y of [-0.045, -0.14]) X.screw(k.at(X.frame([x, y, -0.105], [0, 0, 1], [0, 1, 0])), bolt, foot, 0.0042, 0.002, 'ph', 0, 0, 0, y * 30);
    }
    k.into(shelf);
  }
  room.add(shelf);

  // ---- framed prints (right wall, above the side desk) -----------------------
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, roughness: 0.02, depthWrite: false, envMapIntensity: 1.4 });
  const print = (z, y, w, h, name, wood2) => {
    const g = new THREE.Group(); g.position.set(X1 - 0.004, y, z); g.rotation.y = -Math.PI / 2;
    const fm = M(wood2, 0.45), bw = 0.022, mw = 0.05;            // frame moulding, then a white mount around the picture
    const W = w + mw * 2, Hh = h + mw * 2;
    for (const [fw, fh, x, yy] of [[W + bw * 2, bw, 0, Hh / 2 + bw / 2], [W + bw * 2, bw, 0, -Hh / 2 - bw / 2], [bw, Hh, -W / 2 - bw / 2, 0], [bw, Hh, W / 2 + bw / 2, 0]]) { const b = rbox(fw, fh, 0.03, fm, 0.004); b.position.set(x, yy, 0.015); g.add(b); }
    const mount = new THREE.Mesh(new THREE.PlaneGeometry(W, Hh), M(0xf6f3ec, 0.95)); mount.position.z = 0.012; g.add(mount);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ roughness: 0.85, ...photo(name) })); art.position.z = 0.0135; g.add(art);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, Hh), glassMat); glass.position.z = 0.02; g.add(glass);
    room.add(g);
  };
  print(0.2, 0.95, 0.36, 0.48, 'art1', 0x2a2420);
  print(0.95, 0.9, 0.3, 0.3, 'art2', 0xb08a5c);

  // ---- floor lamp (left) and a big plant (right corner) -----------------------
  const lamp = new THREE.Group(); lamp.position.set(-2.85, FLOOR, 2.35);
  const plasticL = M(0x1a1b1e, 0.6);
  const brass = M(0xb08d57, 0.32, { metalness: 0.9 });
  const base = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.17, 0], [0.172, 0.01], [0.15, 0.024], [0.03, 0.03], [0.014, 0.05], [0, 0.05]].map(([r, y]) => new THREE.Vector2(r, y)), 48), metal); base.castShadow = true;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.5, 20), brass); pole.position.y = 0.78; pole.castShadow = true;
  // Linen shade, lit from inside: brighter where the bulb is close.
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 0.3, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0xfff3dc, emissive: 0xffc98a, emissiveIntensity: 1.25, roughness: 0.95, side: THREE.DoubleSide, ...photo('linen', [6, 1.5]) }));
  shade.material.emissiveMap = shade.material.map;
  shade.position.y = 1.6;
  for (const y of [1.45, 1.75]) { const hoop = new THREE.Mesh(new THREE.TorusGeometry(y < 1.5 ? 0.22 : 0.15, 0.003, 6, 48), brass); hoop.rotation.x = Math.PI / 2; hoop.position.y = y; lamp.add(hoop); }
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff0d0 })); bulb.material.color.multiplyScalar(2.5); bulb.position.y = 1.56; lamp.add(bulb);
  lamp.add(base, pole, shade);
  {
    const k = new X.Kit(), V = (...a) => new THREE.Vector3(...a);
    k.add(brass, X.lathe([[0.011, 1.5], [0.02, 1.502], [0.02, 1.508], [0.016, 1.512], [0.016, 1.53], [0.012, 1.535]], 24)); k.add(brass, X.lathe([[0.013, 0.05], [0.02, 0.053], [0.018, 0.062], [0.012, 0.068]], 24)); k.add(brass, X.lathe([[0.0112, 0.79], [0.0135, 0.792], [0.0135, 0.806], [0.0112, 0.808]], 20));
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2, c = Math.cos(a), n = Math.sin(a); k.add(brass, X.wire([V(c * 0.014, 1.53, n * 0.014), V(c * 0.08, 1.62, n * 0.08), V(c * 0.15, 1.748, n * 0.15)], 0.0018, 14, 6)); }
    k.add(plasticL, X.wire([V(0.05, 0.02, 0.1), V(0.02, 0.004, 0.24), V(-0.1, 0.004, 0.34), V(-0.24, 0.004, 0.37), V(-0.325, 0.03, 0.39), V(-0.335, 0.2, 0.4), V(-0.318, 0.3, 0.4)], 0.003, 50, 7));   // flex to the wall socket
    k.add(plasticL, X.lathe([[0, 0], [0.021, 0], [0.021, 0.012], [0.017, 0.022], [0.006, 0.026], [0, 0.026]], 24), -0.342, 0.3, 0.4, 0, 0, -Math.PI / 2);
    k.add(plasticL, X.cbox(0.03, 0.018, 0.075, 0.005), -0.1, 0.009, 0.34, 0, 1.2); k.add(brass, X.cbox(0.012, 0.004, 0.02, 0.001), -0.1, 0.0195, 0.34, 0, 1.2);
    k.into(lamp);
  }
  const glow = new THREE.PointLight(0xffc27a, 2.2, 5, 1.6); glow.position.y = 1.55; lamp.add(glow);
  room.add(lamp);
  room.add(pot(2.6, FLOOR, 3.0, 4.2));

  // ---- lower wall panelling: a darker band up to desk height ----------------
  const dado = M(0xb9a58c, 0.9);
  const band = (w, x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H + 0.12), dado); m.position.set(x, FLOOR + (H + 0.12) / 2, z); m.rotation.y = ry; m.receiveShadow = true; room.add(m); };
  band(X1 - X0, (X0 + X1) / 2, Z0 + 0.004, 0);
  band(Z1 - Z0, X0 + 0.004, (Z0 + Z1) / 2, Math.PI / 2);
  band(Z1 - Z0, X1 - 0.004, (Z0 + Z1) / 2, -Math.PI / 2);
  const rail = box(X1 - X0, 0.025, 0.02, skirt); rail.position.set((X0 + X1) / 2, FLOOR + H + 0.12, Z0 + 0.012); rail.castShadow = false; room.add(rail);

  // ---- warm light strip under the wall shelf ---------------------------------
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.008, 0.012), new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffd9a0, emissiveIntensity: 2.2 }));
  strip.position.set(0.55, 0.76, Z0 + 0.17); room.add(strip);
  const wash = new THREE.PointLight(0xffd9a8, 0.9, 2.2, 1.8); wash.position.set(0.55, 0.7, Z0 + 0.25); room.add(wash);

  // ---- pegboard with tools (back wall, right) --------------------------------
  const peg = new THREE.Group(); peg.position.set(2.0, 0.62, Z0 + 0.02);
  const pegTex = canvasTexture(256, 256, (g, w, h) => { g.fillStyle = '#e9e3d6'; g.fillRect(0, 0, w, h); g.fillStyle = '#b9b0a0'; for (let x = 16; x < w; x += 32) for (let y = 16; y < h; y += 32) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); } }, [3, 2]);
  const pb = box(0.9, 0.6, 0.012, new THREE.MeshStandardMaterial({ color: 0xffffff, map: pegTex, roughness: 0.85 })); pb.castShadow = false; peg.add(pb);
  const steel = M(0xc4c8cd, 0.3, { metalness: 0.95 });
  const put = (o, x, y, z = 0.012, rz = 0) => { o.position.set(x, y, z); o.rotation.z = rz; o.traverse(m => { if (m.isMesh) m.castShadow = true; }); peg.add(o); return o; };
  const hook = (x, y) => { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.03, 8), steel); h.rotation.x = Math.PI / 2; put(h, x, y, 0.02); };
  // Screwdrivers: moulded handle with a flared end, steel shaft.
  const driver = (x, color, len) => {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.011, 0.002], [0.014, 0.012], [0.012, 0.045], [0.013, 0.075], [0.009, 0.092], [0.005, 0.1], [0, 0.1]].map(([r, y]) => new THREE.Vector2(r, y)), 20), M(color, 0.45));
    handle.position.y = 0; g.add(handle);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, len, 10), steel); shaft.position.y = -len / 2; g.add(shaft);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.0055, 0.008, 0.0012), steel); tip.position.y = -len - 0.003; g.add(tip);
    put(g, x, 0.06, 0.026); hook(x - 0.012, 0.075); hook(x + 0.012, 0.075);
  };
  driver(-0.34, 0xc9382e, 0.13); driver(-0.27, 0x2a62b8, 0.1); driver(-0.2, 0xd9a520, 0.07);
  // Pliers: two crossing steel halves with dipped grips.
  for (const s2 of [-1, 1]) {
    const g = new THREE.Group();
    const k = new X.Kit(), jaw = X.poly([[-0.0005, 0.004], [0.009, 0.006], [0.0105, 0.018], [0.0075, 0.045], [0.0035, 0.076], [-0.0005, 0.078]].map(([x, y]) => [x * s2, y]));
    k.add(steel, X.extrude(jaw, 0.008, 0.0008, 1, -0.004)); for (let i = 0; i < 9; i++) k.add(M(0x33363b, 0.6), X.box(0.0008, 0.0012, 0.0082), s2 * 0.0002, 0.042 + i * 0.0036, 0);
    k.add(steel, X.lathe([[0, -0.003], [0.0125, -0.003], [0.0125, 0.003], [0, 0.003]], 24), 0, 0.006, 0, Math.PI / 2);
    k.add(M(0xb7322b, 0.6), X.wire([new THREE.Vector3(s2 * -0.004, -0.008, 0), new THREE.Vector3(s2 * -0.013, -0.045, 0), new THREE.Vector3(s2 * -0.012, -0.09, 0), new THREE.Vector3(s2 * -0.005, -0.122, 0)], 0.0055, 20, 10)); k.into(g);
    put(g, -0.06, 0.02, 0.016 + (s2 > 0 ? 0.006 : 0), s2 * 0.1);
  }
  const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.016, 14), steel); pivot.rotation.x = Math.PI / 2; put(pivot, -0.06, 0.035, 0.02); hook(-0.06, 0.075);
  // Tape measure: rounded case, belt clip, the tab of the tape sticking out.
  const tape = new THREE.Group();
  tape.add(rbox(0.075, 0.07, 0.036, M(0xe2b21c, 0.5), 0.014));
  const clip = rbox(0.03, 0.045, 0.004, steel, 0.0015); clip.position.set(0, 0, 0.02); tape.add(clip);
  const tab = rbox(0.012, 0.016, 0.02, steel, 0.001); tab.position.set(0.043, -0.026, 0); tape.add(tab);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.003, 24), M(0x1d1f22, 0.5)); dial.rotation.x = Math.PI / 2; dial.position.z = -0.019; tape.add(dial);
  put(tape, 0.12, 0.13, 0.034); hook(0.12, 0.17);
  // Steel rule with engraved marks.
  const rule = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.026, 0.0012), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.9, map: canvasTexture(1024, 96, (g, w, h) => {
    g.fillStyle = '#c9cdd2'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c1c1c'; g.font = '22px Arial'; g.textAlign = 'center';
    for (let i = 0; i <= 300; i++) { const x = 6 + i * (w - 12) / 300, len = i % 10 === 0 ? 34 : i % 5 === 0 ? 24 : 15; g.fillRect(x, 0, i % 10 === 0 ? 2 : 1, len); if (i % 10 === 0 && i > 0 && i < 300) g.fillText(String(i / 10), x, 62); }
  }) }));
  put(rule, 0.2, 0.02, 0.014); hook(0.07, 0.02); hook(0.33, 0.02);
  // Spools of hook-up wire: flanges with the winding between them.
  [0xc93a30, 0x2a62b8, 0x2c7a3c].forEach((c, i) => {
    const g = new THREE.Group();
    const wound = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.03, 28), M(c, 0.55)); wound.rotation.z = Math.PI / 2; g.add(wound);
    for (const z of [-0.017, 0.017]) { const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.004, 28), M(0x202225, 0.5)); fl.rotation.z = Math.PI / 2; fl.position.x = z; g.add(fl); }
    put(g, 0.1 + i * 0.1, -0.17, 0.05); hook(0.1 + i * 0.1, -0.17);
  });
  const rim2 = M(0xd9d2c3, 0.7);
  for (const [w, h, x, y] of [[0.93, 0.016, 0, 0.308], [0.93, 0.016, 0, -0.308], [0.016, 0.6, -0.457, 0], [0.016, 0.6, 0.457, 0]]) { const b = rbox(w, h, 0.022, rim2, 0.004); b.position.set(x, y, 0.005); peg.add(b); }
  room.add(peg);

  // ---- wall clock (left wall) ------------------------------------------------
  const clock = new THREE.Group(); clock.position.set(X0 + 0.02, 0.95, 0.6); clock.rotation.y = Math.PI / 2;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.16, 56), new THREE.MeshStandardMaterial({ roughness: 0.8, map: canvasTexture(768, 768, (g, w) => {
    g.scale(3, 3); g.fillStyle = '#f7f3ea'; g.fillRect(0, 0, 256, 256); g.fillStyle = g.strokeStyle = '#2a2a2a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 24px Georgia, serif';
    for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2, r = i % 5 ? 117 : 112; g.lineWidth = i % 5 ? 1.2 : 3.2; g.beginPath(); g.moveTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.lineTo(128 + Math.cos(a) * 121, 128 + Math.sin(a) * 121); g.stroke(); }
    for (let i = 1; i <= 12; i++) { const a = i / 12 * Math.PI * 2 - Math.PI / 2; g.fillText(String(i), 128 + Math.cos(a) * 94, 129 + Math.sin(a) * 94); }
    g.font = '9px Georgia, serif'; g.fillText('BOARD LAB', 128, 82); g.fillText('QUARTZ', 128, 176);
  }) }));
  {
    const k = new X.Kit(), ink = M(0x17181a, 0.4), red = M(0xb3261e, 0.45), hand = (L, w, a, z, mat) => k.at(new THREE.Matrix4().makeRotationZ(-a).setPosition(0, 0, z)).add(mat, X.extrude(X.poly([[-w * 0.6, -L * 0.18], [w * 0.6, -L * 0.18], [w, 0], [w * 0.35, L], [-w * 0.35, L], [-w, 0]]), 0.0012, 0.0002, 1));
    hand(0.072, 0.0052, 10.17 / 12 * Math.PI * 2, 0.0128, ink); hand(0.112, 0.004, 10 / 60 * Math.PI * 2, 0.0145, ink); hand(0.122, 0.0011, 37 / 60 * Math.PI * 2, 0.0162, red);
    k.at().add(red, X.lathe([[0, 0], [0.005, 0], [0.005, 0.004], [0, 0.0045]], 18), 0, 0, 0.0145, Math.PI / 2); k.into(clock);
  }
  face.position.z = 0.012;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.02, 40), M(0x3a2c22, 0.6)); rim.rotation.x = Math.PI / 2;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.165, 40), glassMat); lens.position.z = 0.02;
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.008, 12, 56), M(0x2c2622, 0.4)); bezel.position.z = 0.012; bezel.castShadow = true;
  clock.add(rim, face, lens, bezel); room.add(clock);

  // ---- office chair in front of the main desk --------------------------------
  const chair = new THREE.Group(); chair.position.set(-0.15, FLOOR, 1.25); chair.rotation.y = 0.35;
  const fabric = M(0x39424e, 0.95, { normalMap: normalMap(128, 128, weave('#808080', 9), 2, [10, 10]) }), plastic = M(0x1b1d21, 0.6);
  const piping = X.noShadow(M(0x222831, 0.8));
  const chrome = M(0xd5d8dc, 0.18, { metalness: 1 });
  // Upholstered seat with a waterfall front edge, and a backrest curved to the sitter's back.
  const shape = (w, h, d, r, bend) => { const g = new RoundedBoxGeometry(w, h, d, 6, r), p = g.attributes.position; for (let i = 0; i < p.count; i++) bend(p, i); g.computeVertexNormals(); const m = new THREE.Mesh(g, fabric); m.castShadow = true; m.receiveShadow = true; return m; };
  const seat = shape(0.5, 0.085, 0.48, 0.04, (p, i) => { const x = p.getX(i) / 0.25, z = p.getZ(i) / 0.24; p.setY(i, p.getY(i) - 0.012 * x * x + (z < -0.4 ? -0.03 * (z + 0.4) ** 2 / 0.36 : 0) + (p.getY(i) > 0 ? 0.008 * (1 - x * x) * (1 - z * z) : 0)); });
  seat.position.y = 0.47; chair.add(seat);
  const pan = rbox(0.4, 0.03, 0.38, plastic, 0.012); pan.position.y = 0.42; chair.add(pan);
  const backrest = shape(0.46, 0.6, 0.06, 0.03, (p, i) => { const x = p.getX(i) / 0.23, y = p.getY(i) / 0.3; p.setZ(i, p.getZ(i) - 0.045 * x * x + 0.02 * Math.cos(y * 1.6) * (p.getZ(i) < 0 ? 1 : 0.4)); p.setX(i, p.getX(i) * (1 - 0.08 * Math.max(0, y))); });
  backrest.position.set(0, 0.86, 0.25); backrest.rotation.x = 0.12; chair.add(backrest);
  {
    const k = new X.Kit(), V = (...a) => new THREE.Vector3(...a);
    // Piped seams around the seat and the backrest.
    const loop = (pts, r, seg) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'centripetal'), seg, r, 6);
    const seatPts = [], backPts = [], sup = (a, e) => Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e, sur = (a, e) => Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e;
    for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, x = sup(a, 0.34), z = sur(a, 0.34); seatPts.push(V(x * 0.2505, 0.47 - 0.012 * x * x + (z < -0.4 ? -0.03 * (z + 0.4) ** 2 / 0.36 : 0) + 0.004, z * 0.2405)); }
    for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, x = sup(a, 0.34), y = sur(a, 0.34); backPts.push(V(x * 0.2305 * (1 - 0.08 * Math.max(0, y)), y * 0.3005, -0.045 * x * x + 0.012 * Math.cos(y * 1.6))); }
    k.add(piping, loop(seatPts, 0.0032, 120)); k.at(new THREE.Matrix4().makeRotationX(0.12).setPosition(0, 0.86, 0.25)).add(piping, loop(backPts, 0.0032, 120));
    // Hard shell behind the cushion with a bolted boss for the spine.
    k.add(plastic, X.extrude(X.rrect(0.15, 0.2, 0.03), 0.016, 0.005, 5), 0, -0.09, 0.038); for (const x of [-1, 1]) for (const y of [-1, 1]) X.screw(k, bolt, foot, 0.006, 0.003, 'hex', x * 0.052, -0.09 + y * 0.075, 0.0535, x);
    k.at();
    // Tilt mechanism, its tension knob, and the two levers under the seat.
    k.add(plastic, X.cbox(0.13, 0.05, 0.2, 0.01), 0, 0.4, 0.02); const kn = new THREE.Shape(); for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, r = i % 2 ? 0.026 : 0.0235; kn[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    k.add(plastic, X.extrude(kn, 0.035, 0.004, 2), 0, 0.395, -0.125);
    for (const q of [-1, 1]) { k.add(chrome, X.wire([V(q * 0.06, 0.4, 0.04 * q), V(q * 0.16, 0.398, 0.045 * q), V(q * 0.235, 0.392, 0.05 * q)], 0.0042, 16, 8)); k.add(plastic, X.cbox(0.06, 0.009, 0.024, 0.003), q * 0.255, 0.391, 0.052 * q); }
    k.into(chair);
  }
  const spine = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.41, 0.08), new THREE.Vector3(0, 0.4, 0.26), new THREE.Vector3(0, 0.5, 0.31), new THREE.Vector3(0, 0.78, 0.3)]), 24, 0.018, 10), plastic); spine.castShadow = true; chair.add(spine);
  // Gas lift (chrome piston in a black sleeve), five-star base with twin-wheel casters.
  const sleeve = new THREE.Mesh(X.lathe([[0.0335, -0.1], [0.032, -0.02], [0.031, -0.018], [0.031, -0.014], [0.0315, -0.012], [0.028, 0.094], [0.0265, 0.1], [0.018, 0.1]], 28), plastic); sleeve.position.y = 0.19; sleeve.castShadow = true; chair.add(sleeve);
  const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 20), chrome); piston.position.y = 0.34; chair.add(piston);
  const hub = new THREE.Mesh(X.lathe([[0.03, -0.026], [0.05, -0.024], [0.05, 0.004], [0.046, 0.018], [0.034, 0.026]], 30), plastic); hub.position.y = 0.085; chair.add(hub);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2, leg = new THREE.Group(); leg.rotation.y = -a; chair.add(leg);
    const spoke = shape(0.29, 0.032, 0.046, 0.012, (p, k) => { const t = p.getX(k) / 0.29 + 0.5; p.setY(k, p.getY(k) * (1 - 0.35 * t) - 0.028 * t); p.setZ(k, p.getZ(k) * (1 - 0.3 * t)); });
    spoke.material = plastic; spoke.position.set(0.17, 0.085, 0); leg.add(spoke);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8), chrome); stem.position.set(0.3, 0.048, 0); leg.add(stem);
    for (const s2 of [-1, 1]) { const wheel = new THREE.Mesh(X.lathe([[0, -0.009], [0.008, -0.009], [0.009, -0.0065], [0.019, -0.0065], [0.021, -0.009], [0.0255, -0.0085], [0.027, -0.006], [0.027, 0.006], [0.0255, 0.0085], [0.021, 0.009], [0.019, 0.0065], [0.009, 0.0065], [0.008, 0.009], [0, 0.009]], 26), plastic); wheel.rotation.x = Math.PI / 2; wheel.position.set(0.3, 0.027, s2 * 0.013); wheel.castShadow = true; leg.add(wheel); }
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), plastic); hood.scale.set(1, 0.9, 1.1); hood.position.set(0.3, 0.03, 0); leg.add(hood);
  }
  // Armrests: a steel-cored upright from under the seat and a padded top.
  for (const s of [-1, 1]) {
    const up = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.19, 0.42, 0.02), new THREE.Vector3(s * 0.28, 0.43, 0.02), new THREE.Vector3(s * 0.29, 0.52, 0.03), new THREE.Vector3(s * 0.285, 0.655, 0.04)]), 20, 0.014, 10), plastic); up.castShadow = true; chair.add(up);
    { const k = new X.Kit(); k.add(plastic, X.cbox(0.04, 0.16, 0.055, 0.008), s * 0.288, 0.56, 0.035); k.add(foot, X.cbox(0.0412, 0.003, 0.0562, 0.001), s * 0.288, 0.6, 0.035); k.add(chrome, X.cbox(0.006, 0.02, 0.014, 0.002), s * 0.31, 0.625, 0.035); k.into(chair); }
    const pad = rbox(0.075, 0.028, 0.27, plastic, 0.013); pad.position.set(s * 0.285, 0.672, 0.03); chair.add(pad);
  }
  room.add(chair);

  // ---- drawer unit under the side desk, and a waste bin ------------------------
  const drawers = new THREE.Group(); drawers.position.set(1.95, FLOOR, 1.35);
  const lacquer = new THREE.MeshPhysicalMaterial({ color: 0xece8e0, roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const unit = rbox(0.42, 0.56, 0.5, lacquer, 0.006); unit.position.y = 0.34; drawers.add(unit);
  for (let i = 0; i < 3; i++) {
    const f = rbox(0.018, 0.176, 0.488, lacquer, 0.004); f.position.set(-0.217, 0.155 + i * 0.184, 0); drawers.add(f);          // 8 mm shadow gaps between fronts
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.16, 12), metal); bar.rotation.x = Math.PI / 2; bar.position.set(-0.246, 0.2 + i * 0.184, 0); bar.castShadow = true; drawers.add(bar);
    for (const z of [-0.06, 0.06]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.02, 8), metal); post.rotation.z = Math.PI / 2; post.position.set(-0.236, 0.2 + i * 0.184, z); drawers.add(post); }
  }
  for (const x of [-0.16, 0.16]) for (const z of [-0.2, 0.2]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 16), plastic); w.rotation.x = Math.PI / 2; w.position.set(x, 0.027, z); w.castShadow = true; drawers.add(w); }
  {
    const k = new X.Kit(); k.add(lacquer, X.slab(X.rrect(0.436, 0.512, 0.006), 0.014, 0.002, 3, 0.617)); k.add(foot, X.box(0.004, 0.54, 0.482), -0.2105, 0.34, 0);
    k.at(X.frame([-0.226, 0.59, 0.2], [-1, 0, 0], [0, 1, 0])).add(bolt, X.latheZ([[0.008, 0], [0.008, 0.002], [0.007, 0.003], [0, 0.003]], 24)).add(foot, X.box(0.0014, 0.007, 0.0002), 0, 0, 0.00315); k.at();
    for (const x of [-0.16, 0.16]) for (const z of [-0.2, 0.2]) { k.add(metal, X.cbox(0.05, 0.004, 0.05, 0.001), x, 0.058, z); k.add(metal, X.cbox(0.03, 0.034, 0.0036, 0.001), x, 0.042, z - 0.013); k.add(metal, X.cbox(0.03, 0.034, 0.0036, 0.001), x, 0.042, z + 0.013); k.add(bolt, new THREE.CylinderGeometry(0.0035, 0.0035, 0.032, 10), x, 0.027, z, Math.PI / 2); }
    k.into(drawers);
  }
  room.add(drawers);
  // Spun-metal bin: wall with two pressed beads, rolled rim, and a floor.
  const bin = new THREE.Mesh(X.lathe([[0, -0.144], [0.104, -0.144], [0.106, -0.15], [0.11, -0.15], [0.1125, -0.12], [0.1145, -0.115], [0.1135, -0.11], [0.133, 0.09], [0.1355, 0.095], [0.1345, 0.1], [0.139, 0.142], [0.143, 0.146], [0.143, 0.15], [0.139, 0.151], [0.136, 0.147], [0.108, -0.142], [0, -0.142]], 48), M(0x4a4f57, 0.55, { metalness: 0.35 }));
  bin.position.set(-2.85, FLOOR + 0.15, -0.7); bin.castShadow = true; room.add(bin);

  // ---- afternoon sun through the window, falling on the left wall ---------------
  // Painted light, not a second shadow-casting lamp: the four panes, soft at the edges.
  const sun = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.25), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: true, map: canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.filter = 'blur(5px)';
    g.setTransform(1, 0, -0.32, 1, 70, 0);                               // the patch leans, as low sun does
    for (const [x, y, pw, ph] of [[30, 36, 74, 104], [112, 36, 74, 104], [30, 148, 74, 78], [112, 148, 74, 78]]) { const gr = g.createLinearGradient(0, y, 0, y + ph); gr.addColorStop(0, 'rgb(255,214,150)'); gr.addColorStop(1, 'rgb(255,190,120)'); g.fillStyle = gr; g.fillRect(x, y, pw, ph); }
  }) }));
  sun.material.color.setScalar(0.5);
  sun.rotation.y = Math.PI / 2; sun.position.set(X0 + 0.006, 0.95, -0.28); sun.renderOrder = 1; room.add(sun);

  room.userData.workArea = WORK_AREA;
  return room;
}

export function buildLights() {
  const g = new THREE.Group();
  g.add(new THREE.HemisphereLight(0xfff4e4, 0x7a6450, 0.5));
  // Daylight comes from the window side (back left), so shadows fall toward the viewer and
  // every object is visibly anchored to the desk.
  const key = new THREE.DirectionalLight(0xfff0dc, 1.75);
  key.position.set(-1.5, 3.0, -1.1);
  key.target.position.set(0.55, 0, 0.45);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);        // shadows are redrawn only when the layout changes
  const c = key.shadow.camera; c.left = -2.6; c.right = 2.6; c.top = 2.2; c.bottom = -2.2; c.near = 0.2; c.far = 9;
  key.shadow.bias = -0.0002; key.shadow.normalBias = 0.0025; key.shadow.radius = 2.5;
  g.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.4);
  fill.position.set(2.4, 2.4, 1.6);
  g.add(fill);
  return g;
}

/** A sticky note lying on the desk. lines: [{ text, bold, mono, size, gap }] */
export function buildMemo(title, lines) {
  const size = 0.1;
  const tex = canvasTexture(512, 512, g => {
    g.fillStyle = '#ffe76a'; g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#00000012'; g.fillRect(0, 0, 512, 46);
    g.fillStyle = '#2a2410'; g.textBaseline = 'top';
    g.font = 'bold 40px "Malgun Gothic", sans-serif'; g.fillText(title, 30, 64);
    let y = 132;
    for (const l of lines) {
      g.font = `${l.bold ? 'bold ' : ''}${l.size || 32}px ${l.mono ? 'Consolas, monospace' : '"Malgun Gothic", sans-serif'}`;
      g.fillText(l.text, 30, y); y += (l.size || 32) + (l.gap ?? 12);
    }
  });
  const note = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  note.rotation.x = -Math.PI / 2; note.position.y = 0.0022; note.receiveShadow = true;
  const grp = new THREE.Group(); grp.add(note);
  grp.userData.part = { id: 'memo', name: '계정 메모', desc: lines.map(l => l.text).join(' / ') };
  return grp;
}
