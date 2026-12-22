// USB optical mouse, 115 x 62 x 38 mm. Units: metres, Y up.
// Palm end toward +Z (the user), buttons / wheel / cable toward -Z.
import * as THREE from 'three';

const LEN = 0.115, WID = 0.062, HGT = 0.038;
const BASE_Y = 0.0008;       // glide-pad thickness
const SKIRT_Y = 0.0065;      // height of the vertical side skirt
const PLAN_N = 3.1;          // superellipse exponent of the plan outline
const SEC_N = 2.35;          // superellipse exponent of the cross-section

function mk(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function part(parent, id, name, desc) {
  const g = new THREE.Group();
  g.name = id;
  g.userData.part = { id, name, desc };
  parent.add(g);
  return g;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);

// plan half-width at u (0 = front tip, 1 = palm end), un-normalised
function planRaw(u) {
  const t = Math.abs(2 * u - 1);
  return Math.pow(Math.max(0, 1 - Math.pow(t, PLAN_N)), 1 / PLAN_N) * (0.91 + 0.09 * smooth(0, 0.7, u));
}
let PLAN_MAX = 0;
for (let i = 0; i <= 400; i++) PLAN_MAX = Math.max(PLAN_MAX, planRaw(i / 400));
const halfW = (u) => (WID / 2) * planRaw(u) / PLAN_MAX;
// crown height above the skirt at u
function crown(u) {
  const hump = Math.sin(Math.PI * Math.pow(u, 1.38));
  const base = 0.36 - 0.14 * u;
  return (HGT - SKIRT_Y) * (base + (1 - base) * hump) / 1.0;
}
// surface point: phi 0..PI across (0 = +X side, PI = -X side)
function surf(u, phi, off = 0) {
  const w = halfW(u) + off, h = crown(u) + off;
  const x = w * spow(Math.cos(phi), 2 / SEC_N);
  const y = SKIRT_Y + h * Math.pow(Math.max(0, Math.sin(phi)), 2 / SEC_N);
  const z = (u - 0.5) * LEN;
  return [x, y, z];
}
function patch(u0, u1, p0, p1, nu, np, off, flip = false) {
  const pos = [], idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= np; j++) {
    pos.push(...surf(u0 + (u1 - u0) * i / nu, p0 + (p1 - p0) * j / np, off));
  }
  const W = np + 1;
  for (let i = 0; i < nu; i++) for (let j = 0; j < np; j++) {
    const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
    if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'mouse';
  const inner = new THREE.Group();
  root.add(inner);

  const mBody = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.62, metalness: 0.05, side: THREE.DoubleSide });
  const mButton = new THREE.MeshStandardMaterial({ color: 0x222327, roughness: 0.32, metalness: 0.1, side: THREE.DoubleSide });
  const mSeam = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9, side: THREE.DoubleSide });
  const mRubber = new THREE.MeshStandardMaterial({ color: 0x2c2d31, roughness: 0.95 });
  const mPad = new THREE.MeshStandardMaterial({ color: 0xd8d8d4, roughness: 0.4 });
  const mBottom = new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.8 });
  const mGlow = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a10, emissiveIntensity: 1.8 });

  const NU = 44, NP = 26;

  // --- shell ---------------------------------------------------------------------
  const gShell = part(inner, 'shell', '마우스 본체',
    '손바닥을 받치는 유선형 플라스틱 케이스입니다. 안에는 광학 센서와 버튼 스위치, USB 컨트롤러 기판이 들어 있습니다.');
  gShell.add(mk(patch(0, 1, 0, Math.PI, NU, NP, 0), mBody));
  // vertical skirt + bottom plate following the plan outline
  {
    const pos = [], idx = [];
    const ring = [];
    for (let i = 0; i <= NU; i++) ring.push([halfW(i / NU), (i / NU - 0.5) * LEN]);
    const outline = [...ring.map(([w, z]) => [w, z]), ...ring.slice(1, -1).reverse().map(([w, z]) => [-w, z])];
    const n = outline.length;
    for (const [x, z] of outline) pos.push(x, SKIRT_Y, z, x, BASE_Y, z);
    for (let i = 0; i < n; i++) { const a = i * 2, b = ((i + 1) % n) * 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    gShell.add(mk(g, mBody));
    const shp = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
    const bg = new THREE.ShapeGeometry(shp);
    bg.rotateX(Math.PI / 2);            // (x, y=z) -> (x, 0, z), faces down
    gShell.add(mk(bg, mBottom, 0, BASE_Y, 0));
  }

  // --- buttons (offset copies of the front of the shell) -----------------------------
  const U0 = 0.035, U1 = 0.47, UM = 0.335, GAP = 0.03, GAPW = 0.105, EDGE = 0.42, OFF = 0.00045;
  const gL = part(inner, 'button-left', '왼쪽 버튼',
    '기본 클릭 버튼입니다. 아래의 마이크로 스위치가 눌리면 USB HID 리포트의 버튼 비트 0이 켜집니다.');
  gL.add(mk(patch(U0, UM, Math.PI / 2 + GAPW, Math.PI - EDGE, 12, 12, OFF), mButton));
  gL.add(mk(patch(UM, U1, Math.PI / 2 + GAP, Math.PI - EDGE, 6, 12, OFF), mButton));
  const gR = part(inner, 'button-right', '오른쪽 버튼',
    '보조(컨텍스트 메뉴) 버튼입니다. USB HID 리포트의 버튼 비트 1로 전달됩니다.');
  gR.add(mk(patch(U0, UM, EDGE, Math.PI / 2 - GAPW, 12, 12, OFF), mButton));
  gR.add(mk(patch(UM, U1, EDGE, Math.PI / 2 - GAP, 6, 12, OFF), mButton));
  // dark seam strip between the buttons and across their rear edge
  gShell.add(mk(patch(U0 - 0.005, UM + 0.006, Math.PI / 2 - GAPW - 0.02, Math.PI / 2 + GAPW + 0.02, 14, 4, 0.00012), mSeam));
  gShell.add(mk(patch(UM, U1 + 0.012, Math.PI / 2 - GAP - 0.012, Math.PI / 2 + GAP + 0.012, 6, 2, 0.00012), mSeam));
  gShell.add(mk(patch(U1, U1 + 0.012, EDGE - 0.03, Math.PI - EDGE + 0.03, 2, 24, 0.00012), mSeam));

  // --- wheel ------------------------------------------------------------------------
  const uw = 0.21;
  const top = surf(uw, Math.PI / 2);
  const WR = 0.0095;
  const gWheel = part(inner, 'wheel', '스크롤 휠',
    '위아래로 굴려 화면을 스크롤하는 휠입니다. 회전은 엔코더가 읽어 HID 휠 값으로 보내고, 누르면 가운데 버튼(버튼 2)으로 동작합니다.');
  const wheel = mk(new THREE.CylinderGeometry(WR, WR, 0.0068, 28), mRubber, 0, top[1] - WR + 0.0034, top[2]);
  wheel.rotation.z = Math.PI / 2;
  gWheel.add(wheel);
  const ridge = new THREE.BoxGeometry(0.0070, 0.0006, 0.0009);
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2;
    const r = mk(ridge, mSeam, 0, wheel.position.y + Math.sin(a) * WR, wheel.position.z + Math.cos(a) * WR);
    r.rotation.x = -a + Math.PI / 2; r.castShadow = false;
    gWheel.add(r);
  }

  // --- underside ---------------------------------------------------------------------
  const gFeet = part(inner, 'feet', '글라이드 패드',
    '마우스가 책상 위에서 매끄럽게 미끄러지도록 바닥에 붙인 PTFE(테플론) 패드입니다.');
  const padGeo = new THREE.CylinderGeometry(0.5, 0.5, BASE_Y, 20);
  for (const [x, z, sx, sz] of [[-0.012, -0.043, 0.014, 0.006], [0.012, -0.043, 0.014, 0.006], [0, 0.045, 0.028, 0.007]]) {
    const p = mk(padGeo, mPad, x, BASE_Y / 2, z);
    p.scale.set(sx, 1, sz);
    gFeet.add(p);
  }
  const gSensor = part(inner, 'sensor', '광학 센서',
    '바닥을 LED로 비추고 초당 수천 장의 작은 이미지를 찍어 이동량(Δx, Δy)을 계산하는 센서입니다. 이 값이 USB HID 마우스 리포트로 보드에 전달됩니다.');
  const win = mk(new THREE.BoxGeometry(0.011, 0.0006, 0.016), mSeam, 0, BASE_Y - 0.0001, -0.004);
  win.castShadow = false;
  gSensor.add(win);
  const glow = mk(new THREE.CylinderGeometry(0.0022, 0.0022, 0.0007, 14), mGlow, 0, BASE_Y - 0.0002, -0.006);
  glow.castShadow = false;
  gSensor.add(glow);

  // --- cable strain relief at the front tip ---------------------------------------------
  const gCable = part(inner, 'cable-exit', 'USB 케이블 인입부',
    '본체에 고정된 USB 케이블이 나오는 곳입니다. 끝의 USB-A 플러그를 보드에 꽂으면 HID 마우스로 인식됩니다.');
  const cableY = SKIRT_Y + 0.003;
  const relief = mk(new THREE.CylinderGeometry(0.0028, 0.0022, 0.008, 12), mRubber, 0, cableY, -LEN / 2);
  relief.rotation.x = Math.PI / 2;
  gCable.add(relief);

  // --- finalise ---------------------------------------------------------------
  const box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  root.updateMatrixWorld(true);
  const size = box.getSize(new THREE.Vector3());

  root.userData.kind = 'peripheral';
  root.userData.peripheralType = 'mouse';
  root.userData.title = 'USB 마우스';
  root.userData.desc = '버튼 2개와 스크롤 휠이 있는 USB 광학 마우스입니다. USB-A 플러그를 보드에 꽂으면 HID 마우스로 인식되어 가상 머신의 포인터를 움직일 수 있습니다.';
  root.userData.part = { id: 'mouse', name: 'USB 마우스', desc: root.userData.desc };
  root.userData.size = { x: size.x, y: size.y, z: size.z };
  root.userData.wheel = wheel;
  root.userData.cables = [
    { id: 'usb', plugType: 'usb-a', origin: [-c.x, cableY - box.min.y, -LEN / 2 - 0.004 - c.z], length: 1.5 },
  ];
  return root;
}
