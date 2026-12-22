// AgileX PiPER: a 6-axis desktop arm (reach about 0.63 m) with a parallel
// gripper, fixed to a desk edge with a clamp. The link frames follow the
// arm's own kinematic (DH) parameters, the same ones piper_sdk uses, so the
// joint angles the arm reports can be applied directly.
// Object frame: Y up, the arm faces +Z, the clamped desk edge is behind it (-Z).
// Units: metres.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
/** Cylinder between two points. */
function rod(a, b, r, mat, seg = 28) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), len = va.distanceTo(vb);
  const m = mk(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.sub(va).normalize());
  return m;
}
/** Rounded bar between two points (a capsule): the look of the arm's cast links. */
function bar(a, b, r, mat) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), len = va.distanceTo(vb);
  const m = mk(new THREE.CapsuleGeometry(r, len, 6, 24), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.sub(va).normalize());
  return m;
}

function label(text, w, h, color = '#e9ecef', bg = null) {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.fillStyle = color; g.font = `italic bold ${Math.round(c.height * 0.7)}px "Segoe UI", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: !bg, roughness: 0.6 }));
  return m;
}

export function build() {
  const root = new THREE.Group();
  root.name = 'piper';
  const body = std(0x1d1f23, 0.55, 0.15), joint = std(0x2b2e34, 0.45, 0.25), cap = std(0xaeb3ba, 0.35, 0.85), steel = std(0x8d939b, 0.4, 0.9);
  const rubber = std(0x0c0c0d, 0.95), accent = std(0xff6a13, 0.5, 0.1), plateMat = std(0x33363b, 0.5, 0.7);

  // ---- mounting plate and the clamps that hold it to the desk edge ----------------
  const mount = part('mount', '고정 플레이트와 클램프', '로봇팔 받침을 책상 모서리에 물려 고정하는 G형 클램프 두 개입니다. 팔이 움직일 때 받침이 들리지 않도록 단단히 조입니다.');
  mount.add(mk(new RoundedBoxGeometry(0.17, BASE_H, 0.17, 2, 0.003), plateMat, 0, BASE_H / 2, 0));
  for (const sx of [-1, 1]) {
    const x = sx * 0.06, zE = -EDGE;
    mount.add(mk(new RoundedBoxGeometry(0.03, 0.012, 0.075, 2, 0.003), steel, x, BASE_H + 0.006, zE + 0.025));           // upper jaw, on the plate
    mount.add(mk(new RoundedBoxGeometry(0.03, DESK_T + BASE_H + 0.07, 0.014, 2, 0.003), steel, x, (BASE_H + 0.012 - DESK_T - 0.058) / 2, zE - 0.012));   // spine, outside the edge
    mount.add(mk(new RoundedBoxGeometry(0.03, 0.012, 0.075, 2, 0.003), steel, x, -DESK_T - 0.052, zE + 0.025));           // lower jaw, under the desk
    mount.add(rod([x, -DESK_T - 0.075, zE + 0.04], [x, -DESK_T - 0.004, zE + 0.04], 0.005, cap, 14));                      // screw
    mount.add(mk(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 20), rubber, x, -DESK_T - 0.002, zE + 0.04));              // pad pressing on the underside
    mount.add(rod([x - 0.022, -DESK_T - 0.078, zE + 0.04], [x + 0.022, -DESK_T - 0.078, zE + 0.04], 0.0035, cap, 10));      // tommy bar
  }
  for (const [x, z] of [[-0.07, 0.07], [0.07, 0.07], [-0.07, -0.03], [0.07, -0.03]]) mount.add(mk(new THREE.CylinderGeometry(0.005, 0.005, 0.003, 12), cap, x, BASE_H + 0.0015, z));
  root.add(mount);

  // ---- base (does not turn): housing with the connector panel at the back ----------
  const base = part('base', '베이스', '로봇팔의 받침입니다. 안에 제어기가 있고 뒤쪽에 전원(24V)과 CAN 단자가 있습니다. 1번 관절이 이 위에서 좌우로 돕니다.');
  base.add(mk(new THREE.CylinderGeometry(0.052, 0.058, 0.058, 48), body, 0, BASE_H + 0.029, 0));
  base.add(mk(new THREE.CylinderGeometry(0.0535, 0.0535, 0.004, 48), accent, 0, BASE_H + 0.006, 0));
  base.add(mk(new RoundedBoxGeometry(0.07, 0.036, 0.02, 2, 0.003), joint, 0, BASE_H + 0.026, -0.05));
  const led = mk(new THREE.CylinderGeometry(0.0035, 0.0035, 0.002, 16), std(0x1a2a1c, 0.4, 0, { emissive: 0x39ff6a, emissiveIntensity: 0 }), 0, BASE_H + 0.03, 0.0535);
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
  l1.add(rod([0, 0, -0.063], [0, 0, -0.012], 0.046, body, 40));
  l1.add(rod([0, 0, -0.03], [0, 0, 0.03], 0.04, body, 36));
  l1.add(rod([0, -0.05, 0], [0, 0.05, 0], 0.04, joint, 36));
  for (const s of [-1, 1]) l1.add(rod([0, s * 0.05, 0], [0, s * 0.054, 0], 0.033, cap, 32));

  // Link 2: upper arm, from the shoulder to the elbow along its x.
  const l2 = P(F2, 'joint2', '2번 관절 (어깨) · 위팔', '위팔을 앞뒤로 들어 올립니다. 범위 0~180°. 위팔 길이 285 mm.');
  l2.add(bar([0.02, 0, 0], [A[2] - 0.02, 0, 0], 0.03, body));
  l2.add(rod([A[2], 0, -0.045], [A[2], 0, 0.045], 0.036, joint, 36));
  for (const s of [-1, 1]) l2.add(rod([A[2], 0, s * 0.045], [A[2], 0, s * 0.049], 0.03, cap, 32));
  const logo = label('PIPER', 0.12, 0.03); logo.position.set(A[2] / 2, 0, 0.0305); l2.add(logo);
  const logo2 = label('AgileX', 0.09, 0.022, '#ff8a3d'); logo2.position.set(A[2] / 2, 0, -0.0305); logo2.rotation.y = Math.PI; l2.add(logo2);

  // Link 3: elbow housing and the first half of the forearm (holds the roll joint).
  const l3 = P(F3, 'joint3', '3번 관절 (팔꿈치)', '아래팔을 굽혔다 폅니다. 범위 −170~0°.');
  l3.add(bar([A[3], -0.02, 0], [A[3], -0.105, 0], 0.031, body));
  l3.add(rod([A[3], -0.105, 0], [A[3], -0.112, 0], 0.033, cap, 32));

  // Link 4: the rest of the forearm, turning about its own axis, ending in the wrist fork.
  const l4 = P(F4, 'joint4', '4번 관절 (아래팔 회전)', '아래팔을 축 방향으로 비틉니다. 범위 ±100°. 아래팔 길이 251 mm.');
  l4.add(bar([0, 0, -0.132], [0, 0, -0.03], 0.027, body));
  l4.add(rod([0, -0.036, 0], [0, 0.036, 0], 0.03, joint, 32));
  for (const s of [-1, 1]) l4.add(rod([0, s * 0.036, 0], [0, s * 0.04, 0], 0.024, cap, 28));

  // Link 5: wrist pitch.
  const l5 = P(F5, 'joint5', '5번 관절 (손목 굽힘)', '손목을 위아래로 꺾습니다. 범위 ±70°. 그리퍼를 책상 쪽으로 향하게 할 때 주로 쓰입니다.');
  l5.add(rod([0, -0.02, 0], [0, -0.078, 0], 0.026, body, 32));

  // Link 6: flange and gripper. The tool axis is its z; the fingers slide along its y.
  const l6 = P(F6, 'joint6', '6번 관절 (손목 회전) · 플랜지', '그리퍼를 축 방향으로 돌립니다. 범위 ±120°.');
  l6.add(rod([0, 0, -0.013], [0, 0, 0.004], 0.027, cap, 32));
  const grip = P(F6, 'gripper', '평행 그리퍼', '두 손가락이 나란히 벌어졌다 오므라지는 전동 그리퍼입니다. 벌림 폭 0~70 mm. 정해진 힘까지만 조이므로 물체를 잡으면 그 폭에서 멈추고, 물체는 고무 패드의 마찰로 들립니다.');
  grip.add(mk(new RoundedBoxGeometry(0.05, 0.094, 0.056, 3, 0.006), body, 0, 0, 0.032));
  grip.add(mk(new RoundedBoxGeometry(0.03, 0.1, 0.012, 2, 0.003), joint, 0, 0, 0.064));          // rail the fingers run on
  grip.add(mk(new RoundedBoxGeometry(0.0505, 0.03, 0.02, 2, 0.003), accent, 0, 0, 0.02));
  // Calibration mark: a green dot on the side of the gripper body that faces up when the gripper points forward. A camera finds it to learn where the arm is in its picture.
  const dot = mk(new THREE.CylinderGeometry(0.011, 0.011, 0.0012, 28), new THREE.MeshStandardMaterial({ color: 0x1eeb5a, roughness: 0.6, emissive: 0x0a5a22, emissiveIntensity: 0.6 }), -0.0256, 0, 0.032);
  dot.rotation.z = Math.PI / 2; dot.castShadow = false;
  dot.userData.part = { id: 'marker', name: '보정용 초록 점', desc: '카메라 보정에 쓰는 표식입니다. 팔이 이 점을 위로 향하게 한 채 여러 위치로 옮기면, 카메라가 점을 찾아 "영상의 이 픽셀이 팔 기준 어디인지"를 계산합니다.' };
  grip.add(dot);
  const fingers = [];
  for (const s of [-1, 1]) {
    const f = new THREE.Group();
    f.add(mk(new RoundedBoxGeometry(0.022, 0.012, 0.022, 2, 0.003), joint, 0, s * 0.006, 0.075));
    f.add(mk(new RoundedBoxGeometry(0.02, 0.008, 0.072, 2, 0.002), cap, 0, s * 0.004, 0.111));
    f.add(mk(new RoundedBoxGeometry(0.018, 0.002, 0.034, 2, 0.0008), rubber, 0, s * -0.0008, 0.129));    // pad on the inner face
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
