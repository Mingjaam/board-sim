// AgileX PiPER: a 6-axis desktop arm (reach about 0.63 m) with a parallel
// gripper, fixed to a desk edge with a clamp. The link frames follow the
// arm's own kinematic (DH) parameters, the same ones piper_sdk uses, so the
// joint angles the arm reports can be applied directly.
// Object frame: Y up, the arm faces +Z, the clamped desk edge is behind it (-Z).
// Units: metres.
import * as THREE from 'three';
import { Kit, mm, rrect, hole, circle, extrude, slab, latheZ, cbox, box, frame, screw, sleeve, prints } from './detail.js';

const D2R = Math.PI / 180;
// Modified DH: link i is  Tx(a) Rx(alpha) Rz(theta + q) Tz(d)
const A = [0, 0, 0.28503, -0.02198, 0, 0];
const ALPHA = [0, -Math.PI / 2, 0, Math.PI / 2, -Math.PI / 2, Math.PI / 2];
const THETA = [0, -172.22 * D2R, -102.78 * D2R, 0, 0, 0];
const D = [0.123, 0, 0, 0.25075, 0, 0.091];
export const BASE_H = 0.012;      // mounting plate under the base
const EDGE = 0.085;               // the desk edge is this far behind the base axis
const DESK_T = 0.035;

const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const mk = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
function part(id, name, desc) { const g = new THREE.Group(); g.name = id; g.userData.part = { id, name, desc }; return g; }
// ---- pieces the links are made of; every link collects them in a Kit, so it costs one mesh per material ----
const V = a => new THREE.Vector3(...a), upFor = d => (Math.abs(d.y) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
/** Frame at `a` whose +Z points to `b`; returns the length. */
function aim(k, a, b) { const d = V(b).sub(V(a)), L = d.length(); d.normalize(); k.at(frame(a, d.toArray(), upFor(d))); return L; }
/** Turned cylinder between two points with broken edges and optional grooves (fractions of its length). */
function rod(k, a, b, r, mat, { seg = 40, c = 1.2 * mm, grooves = [] } = {}) {
  const L = aim(k, a, b), g = 0.7 * mm; c = Math.min(c, L * 0.3);
  const p = [[0, 0], [r - c, 0], [r, c]]; for (const t of grooves) { const z = L * t; p.push([r, z - g], [r - g, z - g * 0.6], [r - g, z + g * 0.6], [r, z + g]); }
  k.add(mat, latheZ([...p, [r, L - c], [r - c, L], [0, L]], seg));
}
/** Cast link: a tube with domed ends and a parting groove near each. */
function bar(k, a, b, r, mat) {
  const L = aim(k, a, b), p = []; for (let i = 0; i <= 7; i++) { const t = i / 7 * Math.PI / 2; p.push([Math.sin(t) * r, -Math.cos(t) * r]); }
  for (let i = 7; i >= 0; i--) { const t = i / 7 * Math.PI / 2; p.push([Math.sin(t) * r, L + Math.cos(t) * r]); }
  k.add(mat, latheZ(p, 36));
}
/** Joint cover: chamfered metal disc with a recessed centre and a ring of socket screws. Total height h. */
function cover(k, at, dir, r, h, metal, dark, inner, n = 6) {
  k.at(frame(at, dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  k.add(metal, latheZ([[r + 0.8 * mm, 0], [r + 0.8 * mm, h * 0.3], [r, h * 0.45], [r, h - 0.8 * mm], [r - 0.8 * mm, h], [r * 0.58, h], [r * 0.56, h - 1 * mm]], 44));
  k.add(inner, latheZ([[r * 0.57, h - 1 * mm], [r * 0.2, h - 1 * mm], [r * 0.18, h - 0.4 * mm], [0, h - 0.4 * mm]], 32));
  for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI * 2; screw(k, metal, dark, 2 * mm, 0.9 * mm, 'hex', Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78, h - 0.6 * mm, a); }
}
const word = (text, w, h, m, color, italic = true) => ({ w, d: h, m, draw: g => { g.fillStyle = color; g.scale(0.1, 0.1); g.font = `${italic ? 'italic ' : ''}bold ${h / mm * 7}px "Segoe UI", Arial, sans-serif`; g.fillText(text, 0, 0); } });

export function build() {
  const root = new THREE.Group();
  root.name = 'piper';
  const body = std(0x1d1f23, 0.55, 0.15), joint = std(0x2b2e34, 0.45, 0.25), cap = std(0xaeb3ba, 0.35, 0.85), steel = std(0x8d939b, 0.4, 0.9);
  const rubber = std(0x0c0c0d, 0.95), accent = std(0xff6a13, 0.5, 0.1), plateMat = std(0x33363b, 0.5, 0.7);

  // ---- mounting plate and the clamps that hold it to the desk edge ----------------
  const mount = part('mount', '고정 플레이트와 클램프', '로봇팔 받침을 책상 모서리에 물려 고정하는 G형 클램프 두 개입니다. 팔이 움직일 때 받침이 들리지 않도록 단단히 조입니다.');
  {
    const k = new Kit(), plate = rrect(0.17, 0.17, 9 * mm); for (const [x, z] of [[-0.07, 0.07], [0.07, 0.07]]) plate.holes.push(circle(3.4 * mm, x * 0.62, -z)); for (const s of [-1, 1]) plate.holes.push(hole(7 * mm, 26 * mm, 3.5 * mm, s * 0.077, -0.02));
    k.add(plateMat, slab(plate, BASE_H, 1.2 * mm, 3));
    for (const sx of [-1, 1]) {
      const x = sx * 0.06, zE = -EDGE, yT = BASE_H + 0.012, yB = -DESK_T - 0.058;
      // one forged C-frame (profile in z/y), 30 mm wide, with a rib down its spine
      const c = new THREE.Shape(), q = [[-0.019, yB + 6 * mm], [-0.013, yB], [0.058, yB], [0.0625, yB + 3 * mm], [0.0625, yB + 12 * mm], [0, yB + 13 * mm], [-0.005, yB + 18 * mm], [-0.005, BASE_H - 5 * mm], [0, BASE_H], [0.0625, BASE_H], [0.0625, yT - 4 * mm], [0.057, yT], [-0.013, yT], [-0.019, yT - 6 * mm]];
      q.forEach(([z, y], i) => c[i ? 'lineTo' : 'moveTo'](z, y));
      k.at(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)).setPosition(x, 0, zE)); k.add(steel, extrude(c, 0.03, 1.4 * mm, 2, -0.015));
      k.at(); k.add(steel, cbox(8 * mm, yT - yB - 26 * mm, 3 * mm, 1 * mm), x, (yT + yB) / 2, zE - 20 * mm);
      // screw with a visible thread, swivel pad and tommy bar
      const y0 = -DESK_T - 0.075, y1 = -DESK_T - 0.004, th = [[0, y0]]; for (let y = y0; y < y1; y += 1.75 * mm) th.push([5 * mm, y], [5 * mm, y + 0.5 * mm], [4.2 * mm, y + 1.1 * mm]); th.push([4.2 * mm, y1]);
      k.add(cap, new THREE.LatheGeometry(th.map(p => new THREE.Vector2(...p)), 16), x, 0, zE + 0.04);
      k.add(steel, latheZ([[0, 0], [9 * mm, 0], [9 * mm, 9 * mm], [5 * mm, 10 * mm]], 6), x, yB + 1 * mm, zE + 0.04, Math.PI / 2);
      k.add(rubber, new THREE.CylinderGeometry(14 * mm, 14 * mm, 2.4 * mm, 28), x, -DESK_T - 1.2 * mm, zE + 0.04); k.add(cap, new THREE.CylinderGeometry(14 * mm, 9 * mm, 3 * mm, 28), x, -DESK_T - 3.8 * mm, zE + 0.04);
      rod(k, [x - 0.022, -DESK_T - 0.078, zE + 0.04], [x + 0.022, -DESK_T - 0.078, zE + 0.04], 0.0032, cap, { seg: 14 }); for (const e of [-1, 1]) { k.at(); k.add(cap, new THREE.SphereGeometry(0.0045, 14, 10), x + e * 0.021, -DESK_T - 0.078, zE + 0.04); }
    }
    for (const [x, z] of [[-0.07, 0.07], [0.07, 0.07], [-0.07, -0.03], [0.07, -0.03]]) { k.at(frame([x, BASE_H, z], [0, 1, 0], [0, 0, -1])); k.add(cap, latheZ([[0, 0], [7.5 * mm, 0], [7.5 * mm, 0.8 * mm], [0, 0.8 * mm]], 24)); screw(k, cap, rubber, 5 * mm, 3 * mm, 'hex', 0, 0, 0.8 * mm, x + z); }
    k.into(mount);
  }
  root.add(mount);

  // ---- base (does not turn): housing with the connector panel at the back ----------
  const base = part('base', '베이스', '로봇팔의 받침입니다. 안에 제어기가 있고 뒤쪽에 전원(24V)과 CAN 단자가 있습니다. 1번 관절이 이 위에서 좌우로 돕니다.');
  {
    const k = new Kit(), y = BASE_H; k.at(frame([0, y, 0], [0, 1, 0], [0, 0, -1]));
    k.add(body, latheZ([[66 * mm, 0], [66 * mm, 3.4 * mm], [65 * mm, 4.4 * mm], [58.5 * mm, 4.4 * mm], [57.4 * mm, 6 * mm], [57 * mm, 8 * mm]], 64));                     // bolted foot flange
    k.add(accent, latheZ([[56.4 * mm, 8 * mm], [56.8 * mm, 8.4 * mm], [56.5 * mm, 10.8 * mm], [56 * mm, 11.2 * mm]], 64));
    k.add(body, latheZ([[56.4 * mm, 11.2 * mm], [53.6 * mm, 46 * mm], [52.6 * mm, 46.6 * mm], [52.6 * mm, 47.6 * mm], [53.4 * mm, 48.2 * mm], [52.4 * mm, 56 * mm], [50 * mm, 58 * mm], [0, 58 * mm]], 64));
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; if (Math.sin(a) < 0.95) screw(k, cap, rubber, 2.4 * mm, 1.8 * mm, 'hex', Math.cos(a) * 61.6 * mm, Math.sin(a) * 61.6 * mm, 4.4 * mm, a); }
    // connector box: power and CAN sockets, vents, label
    k.at(frame([0, y + 26 * mm, -60 * mm], [0, 0, -1], [0, 1, 0])); k.add(joint, extrude(rrect(70 * mm, 36 * mm, 4 * mm), 20 * mm, 1.4 * mm, 3, -20 * mm));
    k.add(rubber, extrude(rrect(62 * mm, 28 * mm, 2.5 * mm), 0.5 * mm, 0.2 * mm, 3, -0.1 * mm));
    for (const x of [-30, 30]) for (const v of [-13, 13]) screw(k, cap, rubber, 1.6 * mm, 0.7 * mm, 'ph', x * mm * 0.93, v * mm * 0.84, 0.3 * mm, x + v);
    for (const s of [-1, 1]) {                                                                                                                                       // flanged round sockets, seen from behind
      k.add(cap, latheZ([[10 * mm, 0.3 * mm], [10 * mm, 1.2 * mm], [7.6 * mm, 1.6 * mm], [7.6 * mm, 3 * mm], [6.8 * mm, 3 * mm], [6.8 * mm, 0.6 * mm]], 30), s * 15 * mm, 0, 0); k.add(rubber, latheZ([[6.8 * mm, 0.7 * mm], [0, 0.7 * mm]], 24), s * 15 * mm, 0, 0);
      for (let i = 0; i < (s > 0 ? 2 : 4); i++) { const a = i / (s > 0 ? 2 : 4) * Math.PI * 2 + 0.8; k.add(accent, new THREE.CylinderGeometry(0.8 * mm, 0.8 * mm, 1.4 * mm, 8), s * 15 * mm + Math.cos(a) * 3 * mm, Math.sin(a) * 3 * mm, 1.3 * mm, Math.PI / 2); }
    }
    for (const s of [-1, 1]) { k.at(frame([s * 35 * mm, y + 26 * mm, -50 * mm], [s, 0, 0], [0, 1, 0])); for (let i = 0; i < 5; i++) k.add(rubber, box(10 * mm, 1.2 * mm, 0.05 * mm), 0, (i - 2) * 3 * mm, 0); k.add(joint, sleeve(3.6 * mm, 2.8 * mm, 1.6 * mm, 1), -8 * mm, 0, 0); }
    k.at(frame([0, y + 30 * mm, 54.4 * mm], [0, 0, 1], [0, 1, 0])); k.add(cap, latheZ([[5.4 * mm, 0], [5.4 * mm, 1.8 * mm], [3.9 * mm, 1.8 * mm]], 24));                        // bezel of the status lamp
    k.into(base);
  }
  const led = mk(new THREE.CylinderGeometry(0.0035, 0.0038, 0.002, 24), std(0x1a2a1c, 0.4, 0, { emissive: 0x39ff6a, emissiveIntensity: 0 }), 0, BASE_H + 0.03, 0.0557);
  led.rotation.x = Math.PI / 2; led.castShadow = false;
  led.userData.part = { id: 'status-led', name: '상태 표시등', desc: '전원이 들어오면 파랗게, 모터가 켜지면(enable) 초록색으로 빛납니다.' };
  base.add(led);
  root.add(base);

  // ---- the moving chain -------------------------------------------------------
  // `arm` holds the base frame (x forward, y left, z up) expressed in the object's axes (z, x, y).
  const arm = new THREE.Group();
  arm.matrixAutoUpdate = false;
  arm.matrix.makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).setPosition(0, BASE_H, 0);
  root.add(arm);
  const joints = [], frames = [];
  let parent = arm;
  for (let i = 0; i < 6; i++) {
    const fixed = new THREE.Group(); fixed.position.x = A[i]; fixed.rotation.x = ALPHA[i];
    const j = new THREE.Group(); j.rotation.z = THETA[i];
    const f = new THREE.Group(); f.position.z = D[i];
    parent.add(fixed); fixed.add(j); j.add(f);
    joints.push(j); frames.push(f); parent = f;
  }
  const [F1, F2, F3, F4, F5, F6] = frames;
  const P = (frame, id, name, desc) => { const g = part(id, name, desc); frame.add(g); return g; };

  // Link 1: turret on the base, carrying the shoulder joint (axis along its y).
  const l1 = P(F1, 'joint1', '1번 관절 (허리 회전)', '받침 위에서 팔 전체를 좌우로 돌립니다. 범위 ±150°.');
  {
    const k = new Kit();
    rod(k, [0, 0, -0.063], [0, 0, -0.012], 0.046, body, { seg: 56, grooves: [0.12, 0.62], c: 2.4 * mm }); rod(k, [0, 0, -0.03], [0, 0, 0.03], 0.0395, body, { seg: 48, c: 4 * mm });
    rod(k, [0, -0.05, 0], [0, 0.05, 0], 0.04, joint, { seg: 56, grooves: [0.14, 0.86], c: 1.6 * mm });
    for (const s of [-1, 1]) cover(k, [0, s * 0.05, 0], [0, s, 0], 0.033, 4 * mm, cap, rubber, steel, 8);
    for (let i = 0; i < 5; i++) { const a = Math.PI + (i - 2) * 0.16; k.at(frame([Math.cos(a) * 0.0459, Math.sin(a) * 0.0459, -0.024], [Math.cos(a), Math.sin(a), 0], [0, 0, 1])); k.add(rubber, box(3 * mm, 12 * mm, 0.5 * mm)); }   // cooling slots at the back of the turret
    k.into(l1);
  }

  // Link 2: upper arm, from the shoulder to the elbow along its x.
  const l2 = P(F2, 'joint2', '2번 관절 (어깨) · 위팔', '위팔을 앞뒤로 들어 올립니다. 범위 0~180°. 위팔 길이 285 mm.');
  {
    const k = new Kit(), L = A[2];
    bar(k, [0.02, 0, 0], [L - 0.02, 0, 0], 0.0295, body);
    rod(k, [0.043, 0, 0], [0.052, 0, 0], 0.0308, joint, { seg: 48 }); rod(k, [L - 0.053, 0, 0], [L - 0.044, 0, 0], 0.0308, joint, { seg: 48 });
    for (const s of [-1, 1]) {                                                     // screwed-on side plates that carry the names
      k.at(frame([L / 2, 0, s * 0.0265], [0, 0, s], [0, 1, 0])); k.add(joint, extrude(rrect(0.158, 0.034, 6 * mm), 3.8 * mm, 1 * mm, 3)); for (const x of [-1, 1]) for (const y of [-1, 1]) screw(k, cap, rubber, 1.7 * mm, 0.8 * mm, 'hex', x * 0.0735, y * 0.0115, 3.7 * mm, x);
    }
    rod(k, [L, 0, -0.045], [L, 0, 0.045], 0.036, joint, { seg: 52, grooves: [0.16, 0.84], c: 1.6 * mm });
    for (const s of [-1, 1]) cover(k, [L, 0, s * 0.045], [0, 0, s], 0.03, 4 * mm, cap, rubber, steel, 6);
    k.into(l2);
    const p = prints([word('PIPER', 0.1, 0.028, frame([L / 2, 0, 0.0304], [0, 0, 1], [0, 1, 0]), '#e9ecef'), word('AgileX', 0.085, 0.022, frame([L / 2, 0, -0.0304], [0, 0, -1], [0, 1, 0]), '#ff8a3d')], 9); if (p) l2.add(p);
  }

  // Link 3: elbow housing and the first half of the forearm (holds the roll joint).
  const l3 = P(F3, 'joint3', '3번 관절 (팔꿈치)', '아래팔을 굽혔다 폅니다. 범위 −170~0°.');
  {
    const k = new Kit(), x = A[3];
    bar(k, [x, -0.02, 0], [x, -0.105, 0], 0.031, body); rod(k, [x, -0.05, 0], [x, -0.057, 0], 0.0318, joint, { seg: 44 });
    rod(k, [x, -0.1, 0], [x, -0.112, 0], 0.0335, cap, { seg: 48, grooves: [0.5] });
    for (const s of [-1, 1]) { k.at(frame([x, -0.078, s * 0.0302], [0, 0, s], [0, 1, 0])); k.add(joint, extrude(rrect(0.018, 0.026, 3 * mm), 1.6 * mm, 0.5 * mm, 2)); for (const v of [-1, 1]) screw(k, cap, rubber, 1.4 * mm, 0.6 * mm, 'hex', 0, v * 0.0095, 1.5 * mm, 0); }
    k.into(l3);
  }

  // Link 4: the rest of the forearm, turning about its own axis, ending in the wrist fork.
  const l4 = P(F4, 'joint4', '4번 관절 (아래팔 회전)', '아래팔을 축 방향으로 비틉니다. 범위 ±100°. 아래팔 길이 251 mm.');
  {
    const k = new Kit();
    bar(k, [0, 0, -0.132], [0, 0, -0.03], 0.027, body); rod(k, [0, 0, -0.128], [0, 0, -0.119], 0.0285, joint, { seg: 44 }); rod(k, [0, 0, -0.052], [0, 0, -0.045], 0.0278, joint, { seg: 44 });
    rod(k, [0, -0.036, 0], [0, 0.036, 0], 0.03, joint, { seg: 48, grooves: [0.16, 0.84] });
    for (const s of [-1, 1]) cover(k, [0, s * 0.036, 0], [0, s, 0], 0.024, 4 * mm, cap, rubber, steel, 6);
    for (const s of [-1, 1]) { k.at(frame([0, s * 0.0262, -0.085], [0, s, 0], [0, 0, 1])); k.add(joint, extrude(rrect(0.014, 0.04, 3 * mm), 1.7 * mm, 0.5 * mm, 2)); for (const v of [-1, 1]) screw(k, cap, rubber, 1.3 * mm, 0.6 * mm, 'hex', 0, v * 0.0165, 1.6 * mm, 0); }
    k.into(l4);
  }

  // Link 5: wrist pitch.
  const l5 = P(F5, 'joint5', '5번 관절 (손목 굽힘)', '손목을 위아래로 꺾습니다. 범위 ±70°. 그리퍼를 책상 쪽으로 향하게 할 때 주로 쓰입니다.');
  { const k = new Kit(); rod(k, [0, -0.02, 0], [0, -0.078, 0], 0.026, body, { seg: 44, grooves: [0.45], c: 2 * mm }); rod(k, [0, -0.066, 0], [0, -0.073, 0], 0.0268, joint, { seg: 44 }); k.into(l5); }

  // Link 6: flange and gripper. The tool axis is its z; the fingers slide along its y.
  const l6 = P(F6, 'joint6', '6번 관절 (손목 회전) · 플랜지', '그리퍼를 축 방향으로 돌립니다. 범위 ±120°.');
  {
    const k = new Kit(); rod(k, [0, 0, -0.013], [0, 0, 0.004], 0.027, cap, { seg: 48, grooves: [0.4], c: 1.4 * mm });
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; k.at(frame([Math.cos(a) * 0.0268, Math.sin(a) * 0.0268, -0.001], [Math.cos(a), Math.sin(a), 0], [0, 0, 1])); k.add(rubber, latheZ([[1.5 * mm, 0], [1.5 * mm, 0.35 * mm], [0, 0.35 * mm]], 12)); }
    k.into(l6);
  }
  const grip = P(F6, 'gripper', '평행 그리퍼', '두 손가락이 나란히 벌어졌다 오므라지는 전동 그리퍼입니다. 벌림 폭 0~70 mm. 정해진 힘까지만 조이므로 물체를 잡으면 그 폭에서 멈추고, 물체는 고무 패드의 마찰로 들립니다.');
  {
    const k = new Kit();
    k.add(body, extrude(rrect(0.05, 0.094, 7 * mm), 0.0555, 2 * mm, 4, 0.0042));
    k.add(accent, extrude(rrect(0.0505, 0.0945, 7.2 * mm), 3 * mm, 0.4 * mm, 4, 0.0095)); k.add(rubber, extrude(rrect(0.0502, 0.0942, 7 * mm), 0.8 * mm, 0, 4, 0.0465));
    for (const s of [-1, 1]) {                                                                                    // end plates with screws, cooling fins on the sides
      k.at(frame([0, s * 0.047, 0.032], [0, s, 0], [0, 0, 1])); k.add(joint, extrude(rrect(0.034, 0.026, 3 * mm), 1.4 * mm, 0.4 * mm, 3, -0.2 * mm)); for (const x of [-1, 1]) for (const v of [-1, 1]) screw(k, cap, rubber, 1.5 * mm, 0.6 * mm, 'hex', x * 0.0135, v * 0.0095, 1.1 * mm, x);
      for (const e of [-1, 1]) { k.at(frame([s * 0.025, e * 0.031, 0.031], [s, 0, 0], [0, 1, 0])); for (let i = 0; i < 4; i++) k.add(rubber, extrude(rrect(1.4 * mm, 15 * mm, 0.6 * mm), 0.06 * mm, 0, 3), (i - 1.5) * 4 * mm * 1, 0, 0); }
    }
    k.at(); k.add(joint, cbox(0.03, 0.1, 0.012, 1.6 * mm), 0, 0, 0.064);                                            // rail block with two ground guide rods and a drive slot
    for (const s of [-1, 1]) k.add(cap, new THREE.CylinderGeometry(2 * mm, 2 * mm, 0.0985, 16), s * 0.0095, 0, 0.0696); k.add(rubber, box(7 * mm, 0.092, 0.2 * mm), 0, 0, 0.0701);
    k.into(grip);
  }
  // Calibration mark: a green dot on the side of the gripper body that faces up when the gripper points forward. A camera finds it to learn where the arm is in its picture.
  const dot = mk(new THREE.CylinderGeometry(0.011, 0.011, 0.0012, 28), new THREE.MeshStandardMaterial({ color: 0x1eeb5a, roughness: 0.6, emissive: 0x0a5a22, emissiveIntensity: 0.6 }), -0.0256, 0, 0.032);
  dot.rotation.z = Math.PI / 2; dot.castShadow = false;
  dot.userData.part = { id: 'marker', name: '보정용 초록 점', desc: '카메라 보정에 쓰는 표식입니다. 팔이 이 점을 위로 향하게 한 채 여러 위치로 옮기면, 카메라가 점을 찾아 "영상의 이 픽셀이 팔 기준 어디인지"를 계산합니다.' };
  grip.add(dot);
  const fingers = [];
  for (const s of [-1, 1]) {
    const f = new THREE.Group();
    const k = new Kit(); k.at(new THREE.Matrix4());
    k.add(joint, cbox(0.026, 0.012, 0.016, 1.4 * mm), 0, s * 0.006, 0.078);                                          // carriage
    for (const x of [-1, 1]) { k.at(frame([x * 0.0082, s * 0.012, 0.078], [0, s, 0], [0, 0, 1])); screw(k, cap, rubber, 1.6 * mm, 0.7 * mm, 'hex', 0, 0, -0.1 * mm, x); }
    // machined finger: inner face straight, back tapering to the tip, lightening slot through it
    const prof = new THREE.Shape(); [[0, 0.075], [0, 0.147], [0.0045, 0.147], [0.008, 0.12], [0.008, 0.075]].forEach(([y, z], n) => prof[n ? 'lineTo' : 'moveTo'](s * y, z));
    k.at(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))); k.add(cap, extrude(prof, 0.02, 0.7 * mm, 2, -0.01));
    k.at(frame([0, s * 0.008, 0.103], [0, s, 0], [0, 0, 1])); k.add(rubber, extrude(rrect(7 * mm, 22 * mm, 3.4 * mm), 0.06 * mm, 0, 5)); for (const v of [-1, 1]) screw(k, cap, rubber, 1.4 * mm, 0.6 * mm, 'hex', 0, v * 0.0145, 0, v);
    k.at(); k.add(rubber, cbox(0.018, 0.002, 0.034, 0.5 * mm), 0, s * -0.0008, 0.129);                                // pad on the inner face, same place and size as the physics model
    k.into(f);
    f.userData.sign = s;
    grip.add(f); fingers.push(f);
  }

  /** Apply joint angles (radians) and the gripper opening (metres). */
  const setPose = (q, g) => {
    for (let i = 0; i < 6; i++) joints[i].rotation.z = THETA[i] + (q[i] || 0);
    for (const f of fingers) f.position.y = f.userData.sign * (g || 0) / 2;
  };
  setPose([0, 0, 0, 0, 0, 0], 0);

  Object.assign(root.userData, {
    kind: 'peripheral', peripheralType: 'piper_arm', title: 'AgileX PiPER 로봇팔',
    desc: '6축 로봇팔과 그리퍼입니다. 책상 모서리에 클램프로 고정됩니다. 전원 코드를 멀티탭에, CAN-USB 케이블을 보드의 USB에 꽂으면 보드에 can0 이 생기고, 제조사 프로그램(piper_sdk)으로 제어합니다. 모터가 꺼지면(전원 차단·disable) 실물처럼 제 무게로 내려앉습니다.',
    size: { x: 0.17, y: 0.2, z: 0.2 }, ports: [],
    // Everything that moves or changes while the lab runs (kept out of the merged draw batches).
    arm, led, joints, fingers, setPose,
    cables: [
      { id: 'can', plugType: 'usb-a', origin: [0.03, BASE_H + 0.026, -0.058], dir: [1, 0, 0], length: 1.5 },
      { id: 'ac', plugType: 'ac', origin: [-0.03, BASE_H + 0.026, -0.058], dir: [-1, 0, 0], length: 1.8 },
    ],
  });
  root.userData.part = { id: 'piper_arm', name: root.userData.title, desc: root.userData.desc };
  return root;
}
