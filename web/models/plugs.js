// Cable-end plugs for the virtual lab.
//
// Convention (all plug types):
//   * origin  = centre of the mating plane (flush with the port's outer face when fully inserted)
//   * -Z      = into the port (the part that disappears inside is `userData.insertDepth` long)
//   * +Z      = moulded grip / boot / cable
//   * +Y      = "up" of the connector (RJ45 latch, USB-A hollow side, FFC stiffener, card label side)
// Female housings that slide over header pins (`fan4`, `dupont`) follow the same rule: the port
// position is assumed to be at the pin tips, and the housing mouth sits `insertDepth` below it.
//
// Units are meters. Dimensions come from the connector standards (see PLUG_DIMENSIONS).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, cbox, extrude, slab, latheZ, lathe, sleeve, rrect, hole, poly, circle, crease, decal } from './detail.js';

const mm = 1e-3;

export const PLUG_TYPES = [
  'usb-a', 'usb-c', 'usb-micro-b', 'hdmi', 'dp', 'rj45', 'dc-barrel', 'csi',
  'microsd', 'audio35', 'fan4', 'dupont', 'm2-e', 'ac',
];

export const PLUG_INFO = {
  'usb-a': {
    name: 'USB Type-A 플러그',
    desc: '가장 흔한 직사각형 USB 커넥터입니다. 금속 쉘 안의 접점 4개(USB 2.0)로 5V 전원과 데이터(D+/D-)를 전달하며, 키보드·마우스·웹캠·USB 메모리 등을 호스트에 연결합니다.',
  },
  'usb-c': {
    name: 'USB Type-C 플러그',
    desc: '위아래 구분 없이 꽂을 수 있는 24핀 타원형 커넥터입니다. 전원(USB PD), USB 데이터, 영상(Alt Mode)을 한 케이블로 전달하며 RDK X5의 5V 전원 입력에 사용됩니다.',
  },
  'usb-micro-b': {
    name: 'USB Micro-B 플러그',
    desc: '사다리꼴 모양의 소형 5핀 USB 2.0 커넥터입니다. Jetson Nano에서는 디바이스 모드(USB 가상 이더넷·시리얼, 플래싱)와 5V 2A 전원 입력에 쓰입니다.',
  },
  hdmi: {
    name: 'HDMI Type-A 플러그',
    desc: '19핀 디지털 영상·음성 커넥터입니다. TMDS 신호로 압축되지 않은 영상과 오디오, 그리고 모니터 정보(EDID/DDC)를 한 케이블로 전달합니다.',
  },
  dp: {
    name: 'DisplayPort 플러그',
    desc: '20핀 디지털 디스플레이 커넥터로 한쪽 모서리가 깎여 있어 방향이 정해져 있습니다. 패킷 방식으로 고해상도 영상과 음성을 전달하며, 상단 걸쇠가 빠짐을 막아 줍니다.',
  },
  rj45: {
    name: 'RJ45 (8P8C) 이더넷 플러그',
    desc: '투명한 몸체에 8개의 금색 접점과 걸쇠 탭이 달린 랜 케이블 커넥터입니다. 꼬임쌍선 4쌍으로 10/100/1000 Mbps 이더넷 신호를 전달합니다.',
  },
  'dc-barrel': {
    name: 'DC 배럴 플러그 (5.5 × 2.1 mm)',
    desc: '원통형 전원 커넥터로 안쪽 핀이 +, 바깥 슬리브가 −(센터 포지티브)입니다. Jetson Nano의 5V 4A 전원 입력(J25)에 꽂습니다.',
  },
  csi: {
    name: 'CSI 카메라 리본 (15핀 FFC)',
    desc: '1 mm 피치 15핀 플랫 케이블의 보강판 끝단입니다. MIPI CSI-2 차동 신호와 I2C 제어선, 3.3V 전원을 카메라 모듈과 보드 사이에 전달하며, 커넥터 걸쇠를 올리고 끼운 뒤 눌러 고정합니다.',
  },
  microsd: {
    name: 'microSD 카드',
    desc: '11 × 15 × 1 mm 크기의 플래시 메모리 카드입니다. 보드의 운영체제 이미지와 사용자 데이터를 담는 부팅 디스크 역할을 합니다.',
  },
  audio35: {
    name: '3.5 mm 오디오 플러그 (TRS)',
    desc: '팁·링·슬리브 3극으로 된 아날로그 스테레오 오디오 커넥터입니다. 좌/우 채널 신호와 접지를 헤드폰이나 스피커로 전달합니다.',
  },
  fan4: {
    name: '4핀 PWM 팬 커넥터',
    desc: '2.54 mm 피치 4핀 팬 하우징입니다. 접지, 전원(5V), 회전수 신호(TACH), 속도 제어(PWM) 선으로 구성되어 보드가 냉각 팬 속도를 조절할 수 있습니다.',
  },
  dupont: {
    name: '듀폰 점퍼 (암)',
    desc: '2.54 mm 핀 헤더에 한 가닥씩 꽂는 점퍼선 하우징입니다. 40핀 GPIO 헤더와 센서 모듈의 전원·신호 핀을 하나씩 연결할 때 사용합니다.',
  },
  ac: {
    name: '220V 전원 플러그',
    desc: '둥근 핀 두 개가 달린 220V 전원 플러그입니다. 멀티탭 콘센트에 꽂으면 기기에 전기가 들어갑니다.',
  },
  'm2-e': {
    name: 'M.2 2230 Key E 무선 카드',
    desc: '폭 22 mm, 길이 30 mm의 M.2 Key E 규격 Wi-Fi/블루투스 카드입니다. PCIe(Wi-Fi)와 USB(블루투스) 신호를 사용하며, 슬롯에 비스듬히 끼운 뒤 나사로 고정하고 안테나를 U.FL 단자에 연결합니다.',
  },
};

// Reference dimensions (mm) used by the builders, for documentation / tests.
export const PLUG_DIMENSIONS = {
  'usb-a': { shell: [12.0, 4.5], insert: 11.75 },
  'usb-c': { shell: [8.34, 2.56], insert: 6.65 },
  'usb-micro-b': { shell: [6.85, 1.8], insert: 5.6 },
  hdmi: { shell: [13.9, 4.45], insert: 10.5 },
  dp: { shell: [16.1, 4.76], insert: 9.0 },
  rj45: { body: [11.68, 8.3, 21.5], insert: 13.5 },
  'dc-barrel': { od: 5.5, id: 2.1, insert: 9.5 },
  csi: { width: 16.0, pitch: 1.0, pins: 15, insert: 4.0 },
  microsd: { body: [11.0, 15.0, 1.0], insert: 12.5 },
  audio35: { od: 3.5, insert: 14.0 },
  fan4: { housing: [10.3, 5.6, 12.3], pitch: 2.54, insert: 6.0 },
  dupont: { housing: [2.54, 2.54, 14.0], insert: 6.0 },
  'm2-e': { card: [22.0, 30.0, 0.8], insert: 3.5 },
};

// ---------------------------------------------------------------- helpers
const _mats = {};
function std(key, color, roughness = 0.6, metalness = 0, extra = {}) {
  return _mats[key] || (_mats[key] = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
}
const M = {
  get nickel() { return std('nickel', 0xb4b9c0, 0.34, 1); },
  get nickelIn() { return std('nickelIn', 0xb4b9c0, 0.38, 1, { side: THREE.DoubleSide }); },
  get gold() { return std('gold', 0xdaa520, 0.3, 1); },
  get black() { return std('black', 0x18181a, 0.55); },
  get rubber() { return std('rubber', 0x101012, 0.85); },
  get dark() { return std('dark', 0x050506, 0.9); },
  get white() { return std('white', 0xe9e9e6, 0.5); },
  get clear() {
    return _mats.clear || (_mats.clear = new THREE.MeshPhysicalMaterial({
      color: 0xeaf2f6, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.38, clearcoat: 0.6, depthWrite: false,
    }));
  },
  get boot() { return std('boot', 0x9aa3ab, 0.6); },
  get pcb() { return std('pcb', 0x14532d, 0.5); },
  get ffc() { return std('ffc', 0xeeeeea, 0.45); },
  get ffcBlue() { return std('ffcBlue', 0x2a5fd0, 0.5); },
};

function sh(m) { m.castShadow = true; m.receiveShadow = true; return m; }
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = sh(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
  m.position.set(x, y, z);
  return m;
}
function rbox(w, h, d, r, mat, x = 0, y = 0, z = 0) {
  const m = sh(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat));
  m.position.set(x, y, z);
  return m;
}
// cylinder/cone along Z, from z0 to z0+len, radius rNear at z0 and rFar at the far end
function cylZ(rNear, rFar, len, mat, z0, seg = 20, open = false) {
  const g = new THREE.CylinderGeometry(rFar, rNear, len, seg, 1, open);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, z0 + len / 2);
  return sh(new THREE.Mesh(g, mat));
}
// hollow prismatic shell from a polygon (points in XY), wall t, spanning z0..z1
function hollow(pts, t, z0, z1, mat) {
  let w = 0, h = 0;
  for (const [x, y] of pts) { w = Math.max(w, Math.abs(x) * 2); h = Math.max(h, Math.abs(y) * 2); }
  const sx = (w - 2 * t) / w, sy = (h - 2 * t) / h;
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  shape.holes.push(new THREE.Path(pts.map(([x, y]) => new THREE.Vector2(x * sx, y * sy)).reverse()));
  const g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
  g.translate(0, 0, z0);
  return sh(new THREE.Mesh(g, mat));
}
function prism(pts, z0, z1, mat) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false });
  g.translate(0, 0, z0);
  return sh(new THREE.Mesh(g, mat));
}
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
// ribbed strain relief from z0, tapering r0 -> r1; returns end z
function strain(g, r0, r1, len, z0, mat = M.rubber) {
  const m = sh(new THREE.Mesh(sleeve(r0, r1, len, 4, 18), mat));
  m.position.z = z0; g.add(m);
  return z0 + len;
}
/** Moulded grip: section w x h along Z from z0, waisted for the fingers, corner radius r. */
function grip(g, w, h, z0, len, r, mat, { waist = 0.94, tail = 0.8 } = {}) {
  const st = [[0, 0.93], [0.035, 1], [0.3, 1], [0.5, waist], [0.72, 1], [0.86, 0.97], [0.965, tail + 0.06], [1, tail]], n = 5, P = [];
  const ring = ([t, k]) => {
    const X = w * k / 2, Y = h * (1 - (1 - k) * 0.7) / 2, q = Math.min(r * k, X, Y), out = [];
    for (let c = 0; c < 4; c++) for (let i = 0; i <= n; i++) { const a = (c + i / n) * Math.PI / 2; out.push([(c === 0 || c === 3 ? 1 : -1) * (X - q) + Math.cos(a) * q, (c < 2 ? 1 : -1) * (Y - q) + Math.sin(a) * q, z0 + len * t]); }
    return out;
  };
  const R = st.map(ring), N = R[0].length;
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < N; j++) { const q = (j + 1) % N, a = R[i][j], b = R[i][q], c = R[i + 1][q], d = R[i + 1][j]; P.push(...a, ...b, ...c, ...a, ...c, ...d); }
  for (const [k, f] of [[0, 1], [R.length - 1, 0]]) for (let j = 1; j < N - 1; j++) P.push(...R[k][0], ...(f ? R[k][j + 1] : R[k][j]), ...(f ? R[k][j] : R[k][j + 1]));
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2));
  g.add(sh(new THREE.Mesh(crease(geo, 46), mat)));
}
/** Raised finger ribs across the top and bottom of a grip. */
function ribs(g, w, h, z, n, mat = M.rubber, gap = 1.3 * mm) {
  const k = new Kit();
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) k.add(mat, cbox(w, 0.5 * mm, 0.6 * mm, 0.2 * mm), 0, s * (h / 2 - 0.1 * mm), z + i * gap);
  k.into(g);
}
const marks = {};
/** Moulded-in symbol on the top of a plug. */
function emblem(g, kind, w, d, y, z) {
  if (typeof document === 'undefined') return;
  marks[kind] ||= canvasTex(256, 256, (c, W) => {
    c.strokeStyle = c.fillStyle = '#6c7076'; c.lineWidth = 12; c.lineCap = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (kind === 'usb') {
      c.beginPath(); c.moveTo(128, 226); c.lineTo(128, 40); c.moveTo(128, 176); c.lineTo(78, 136); c.lineTo(78, 104); c.moveTo(128, 146); c.lineTo(178, 108); c.lineTo(178, 82); c.stroke();
      c.beginPath(); c.arc(128, 222, 22, 0, 7); c.arc(78, 96, 15, 0, 7); c.fill(); c.fillRect(163, 58, 30, 30); c.beginPath(); c.moveTo(128, 8); c.lineTo(104, 48); c.lineTo(152, 48); c.fill();
    } else { c.font = `bold ${kind.length > 3 ? 74 : 104}px Arial`; c.fillText(kind, W / 2, W / 2); }
  });
  const m = decal(w, d, marks[kind], { clear: true }); m.rotation.x = -Math.PI / 2; m.position.set(0, y, z); g.add(m);
}
function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
// flat label facing +Y, text top toward -Z
function labelTop(w, d, tex, fallback, x, y, z) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial(tex ? { map: tex, roughness: 0.55 } : { color: fallback, roughness: 0.55 });
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.position.set(x, y, z);
  return m;
}
function part(id, name, desc, ...children) {
  const g = new THREE.Group();
  g.userData.part = { id, name, desc };
  for (const c of children) g.add(c);
  return g;
}

// ---------------------------------------------------------------- builders
// Each returns { exit: z | null, radius, depth, color }.

export function usbAMetal(g, depth = 11.75 * mm, back = 0.8 * mm, tongue = M.white) {
  // 12.0 x 4.5 mm shell, 0.3 mm sheet with a rolled edge; plastic tongue fills the lower half
  const W = 12 * mm, H = 4.5 * mm, t = 0.3 * mm, k = new Kit();
  const s = rrect(W, H, 0.45 * mm); s.holes.push(hole(W - 2 * t, H - 2 * t, 0.2 * mm));
  k.add(M.nickelIn, extrude(s, depth + back, 0.08 * mm, 3, -depth));
  k.add(tongue, cbox(11.2 * mm, 1.85 * mm, depth - 0.6 * mm, 0.15 * mm), 0, -0.98 * mm, -(depth - 0.6 * mm) / 2);
  for (const sy of [1, -1]) for (const sx of [1, -1]) k.add(M.dark, new THREE.PlaneGeometry(2.5 * mm, 2.0 * mm), sx * 2.9 * mm, sy * (H / 2 + 0.012 * mm), -depth + 5.2 * mm, -sy * Math.PI / 2);
  k.add(M.dark, new THREE.PlaneGeometry(0.12 * mm, depth - 0.6 * mm), 0, -H / 2 - 0.012 * mm, -depth / 2, Math.PI / 2);        // folded seam on the underside
  for (const sx of [1, -1]) k.add(M.nickelIn, cbox(1.4 * mm, 0.1 * mm, 1.3 * mm, 0.04 * mm), sx * 2.9 * mm, H / 2 - 0.02 * mm, -1.7 * mm);
  k.add(M.dark, new THREE.PlaneGeometry(11.4 * mm, 3.9 * mm), 0, 0, back - 0.5 * mm, 0, Math.PI);
  k.into(g);
  const contacts = part('usb-a-contacts', 'USB 접점 (VBUS · D− · D+ · GND)',
    '바깥쪽 긴 두 접점이 5V 전원과 접지, 안쪽 짧은 두 접점이 데이터 선입니다. 전원 접점이 더 길어서 꽂을 때 전원이 먼저 연결됩니다.');
  for (const [x, l] of [[-3.5, 7.4], [-1.0, 6.4], [1.0, 6.4], [3.5, 7.4]]) k.add(M.gold, new THREE.BoxGeometry(1.0 * mm, 0.06 * mm, l * mm), x * mm, -0.03 * mm, -depth + 1.2 * mm + (l * mm) / 2);
  k.into(contacts);
  g.add(contacts);
}

function usbA(g) {
  const depth = 11.75 * mm;
  usbAMetal(g, depth);
  grip(g, 16 * mm, 8 * mm, 0.6 * mm, 22 * mm, 2 * mm, M.black, { tail: 0.72 });
  ribs(g, 10 * mm, 7.7 * mm, 11.4 * mm, 4);
  emblem(g, 'usb', 5.4 * mm, 5.4 * mm, 4.03 * mm, 5.6 * mm);
  const z = strain(g, 3.3 * mm, 2.4 * mm, 11.2 * mm, 22.2 * mm);
  return { exit: z, radius: 2.0 * mm, depth, color: 0x18181a };
}

function usbC(g) {
  const depth = 6.65 * mm, w = 8.34 * mm, h = 2.56 * mm;
  const stadium = (ww, hh) => {
    const s = new THREE.Shape();
    const r = hh / 2, a = ww / 2 - r;
    s.absarc(a, 0, r, -Math.PI / 2, Math.PI / 2, false);
    s.absarc(-a, 0, r, Math.PI / 2, Math.PI * 1.5, false);
    s.closePath();
    return s;
  };
  const outer = stadium(w, h);
  outer.holes.push(new THREE.Path(stadium(w - 0.5 * mm, h - 0.5 * mm).getPoints(8).reverse()));
  const geo = extrude(outer, depth + 0.8 * mm, 0.08 * mm, 10, -depth);
  g.add(sh(new THREE.Mesh(geo, M.nickelIn)));
  // contact carrier inside (two rows of 12 spring contacts around a slot)
  g.add(box(7.0 * mm, 1.9 * mm, depth - 1.0 * mm, M.dark, 0, 0, -(depth - 1.0 * mm) / 2));
  { const k = new Kit(); for (const sy of [1, -1]) for (let i = 0; i < 12; i++) k.add(M.gold, new THREE.BoxGeometry(0.26 * mm, 0.16 * mm, 2.2 * mm), (i - 5.5) * 0.5 * mm, sy * 0.92 * mm, -depth + 2 * mm); k.into(g); }
  { const lip = sh(new THREE.Mesh(extrude(rrect(9.4 * mm, 3.7 * mm, 1.8 * mm), 0.6 * mm, 0.2 * mm, 6), M.rubber)); lip.position.z = 0.4 * mm; g.add(lip); }
  grip(g, 12.2 * mm, 6.4 * mm, 0.8 * mm, 19 * mm, 2.6 * mm, M.black, { tail: 0.7 });
  ribs(g, 7 * mm, 6.15 * mm, 9.2 * mm, 4, M.rubber, 1.2 * mm);
  emblem(g, 'usb', 4.4 * mm, 4.4 * mm, 3.23 * mm, 4.8 * mm);
  const z = strain(g, 2.7 * mm, 2.1 * mm, 10 * mm, 19.6 * mm);
  return { exit: z, radius: 1.8 * mm, depth, color: 0x18181a };
}

function usbMicroB(g) {
  const depth = 5.6 * mm;
  const pts = [[-3.425, 0.9], [3.425, 0.9], [3.425, -0.15], [2.7, -0.9], [-2.7, -0.9], [-3.425, -0.15]].map(([x, y]) => [x * mm, y * mm]);
  g.add(hollow(pts, 0.22 * mm, -depth, 0.6 * mm, M.nickelIn));
  g.add(box(5.0 * mm, 0.6 * mm, depth - 0.8 * mm, M.black, 0, -0.35 * mm, -(depth - 0.8 * mm) / 2));
  for (let i = 0; i < 5; i++) g.add(box(0.3 * mm, 0.05 * mm, 3 * mm, M.gold, (i - 2) * 0.65 * mm, -0.03 * mm, -depth + 2.4 * mm));
  for (const sx of [1, -1]) g.add(box(0.7 * mm, 0.25 * mm, 0.9 * mm, M.nickel, sx * 1.6 * mm, 0.95 * mm, -depth + 2.2 * mm)); // latch hooks
  grip(g, 10.6 * mm, 7.0 * mm, 0.6 * mm, 18 * mm, 2 * mm, M.black, { tail: 0.72 });
  ribs(g, 6 * mm, 6.75 * mm, 9 * mm, 4, M.rubber, 1.2 * mm);
  emblem(g, 'usb', 4.4 * mm, 4.4 * mm, 3.53 * mm, 4.6 * mm);
  const z = strain(g, 2.7 * mm, 2.0 * mm, 9 * mm, 18.4 * mm);
  return { exit: z, radius: 1.6 * mm, depth, color: 0x18181a };
}

function hdmi(g) {
  const depth = 10.5 * mm;
  const pts = [[-6.95, 2.225], [6.95, 2.225], [6.95, -0.55], [5.55, -2.225], [-5.55, -2.225], [-6.95, -0.55]].map(([x, y]) => [x * mm, y * mm]);
  g.add(hollow(pts, 0.3 * mm, -depth, 1.0 * mm, M.nickelIn));
  g.add(box(10.6 * mm, 1.3 * mm, depth - 1.5 * mm, M.black, 0, 0.1 * mm, -(depth - 1.5 * mm) / 2));
  const contacts = part('hdmi-contacts', 'HDMI 접점 (19핀)',
    'TMDS 영상 데이터 3쌍과 클럭 1쌍, DDC(모니터 정보), CEC, 5V, 핫플러그 감지 신호가 위아래 두 줄로 배열되어 있습니다.');
  for (let i = 0; i < 10; i++) contacts.add(box(0.45 * mm, 0.05 * mm, 5.5 * mm, M.gold, (i - 4.5) * 1.0 * mm, 0.78 * mm, -depth + 4.2 * mm));
  for (let i = 0; i < 9; i++) contacts.add(box(0.45 * mm, 0.05 * mm, 5.5 * mm, M.gold, (i - 4) * 1.0 * mm, -0.58 * mm, -depth + 4.2 * mm));
  g.add(contacts);
  for (const sx of [1, -1]) g.add(box(2.2 * mm, 0.04 * mm, 1.6 * mm, M.dark, sx * 3.6 * mm, 2.24 * mm, -depth + 4.8 * mm));
  g.add(box(13.2 * mm, 3.8 * mm, 0.4 * mm, M.dark, 0, 0, 0.7 * mm));
  grip(g, 20.5 * mm, 10.5 * mm, 1 * mm, 26 * mm, 2.6 * mm, M.black, { tail: 0.74, waist: 0.95 });
  grip(g, 14.6 * mm, 9 * mm, 26 * mm, 6.4 * mm, 2.6 * mm, M.black, { waist: 1, tail: 0.76 });
  ribs(g, 12 * mm, 10.15 * mm, 13.4 * mm, 4, M.rubber, 1.6 * mm);
  emblem(g, 'HDMI', 10 * mm, 10 * mm, 5.28 * mm, 7 * mm);
  const z = strain(g, 4.4 * mm, 3.4 * mm, 12.6 * mm, 31.4 * mm);
  return { exit: z, radius: 3.0 * mm, depth, color: 0x18181a };
}

function dp(g) {
  const depth = 9.0 * mm;
  const pts = [[-8.05, 2.38], [8.05, 2.38], [8.05, -2.38], [-6.3, -2.38], [-8.05, -0.7]].map(([x, y]) => [x * mm, y * mm]);
  g.add(hollow(pts, 0.3 * mm, -depth, 1.0 * mm, M.nickelIn));
  g.add(box(12.6 * mm, 1.3 * mm, depth - 1.5 * mm, M.black, 0.4 * mm, 0, -(depth - 1.5 * mm) / 2));
  for (let i = 0; i < 10; i++) g.add(box(0.45 * mm, 0.05 * mm, 4.5 * mm, M.gold, (i - 4.5) * 1.0 * mm + 0.4 * mm, 0.68 * mm, -depth + 3.8 * mm));
  for (let i = 0; i < 10; i++) g.add(box(0.45 * mm, 0.05 * mm, 4.5 * mm, M.gold, (i - 4.5) * 1.0 * mm + 0.9 * mm, -0.68 * mm, -depth + 3.8 * mm));
  const latch = part('dp-latch', 'DisplayPort 걸쇠',
    '포트 안쪽 홈에 걸려 케이블이 저절로 빠지지 않게 하는 금속 갈고리입니다. 플러그 윗면 버튼을 누르면 풀립니다.');
  for (const sx of [1, -1]) latch.add(box(1.4 * mm, 0.35 * mm, 1.2 * mm, M.nickel, sx * 4.2 * mm, 2.5 * mm, -depth + 3.2 * mm));
  latch.add(rbox(9 * mm, 1.2 * mm, 7 * mm, 0.5 * mm, std('dpBtn', 0x2c2c30, 0.5), 0, 5.6 * mm, 9 * mm));
  { const k = new Kit(); for (let i = 0; i < 4; i++) k.add(M.rubber, cbox(7 * mm, 0.3 * mm, 0.5 * mm, 0.12 * mm), 0, 6.2 * mm - 0.12 * mm, (7.2 + i * 1.2) * mm); k.into(latch); }
  g.add(latch);
  g.add(box(15.4 * mm, 4.1 * mm, 0.4 * mm, M.dark, 0, 0, 0.7 * mm));
  grip(g, 19.5 * mm, 11 * mm, 1 * mm, 26 * mm, 2.4 * mm, M.black, { tail: 0.74, waist: 0.96 });
  grip(g, 14 * mm, 9 * mm, 26 * mm, 6.4 * mm, 2.6 * mm, M.black, { waist: 1, tail: 0.76 });
  emblem(g, 'DP', 7 * mm, 7 * mm, 5.53 * mm, 18 * mm);
  const z = strain(g, 4.4 * mm, 3.4 * mm, 12.6 * mm, 31.4 * mm);
  return { exit: z, radius: 3.0 * mm, depth, color: 0x18181a };
}

function rj45(g) {
  // 8P8C plug: 11.68 wide, 8.30 high (latch on top, contacts at the bottom front), 21.5 long
  const depth = 13.5 * mm, W = 11.68 * mm, H = 8.3 * mm, L = 21.5 * mm;
  const zF = -depth, zB = zF + L;
  const bk = new Kit(), half = extrude(rrect(W, H, 0.4 * mm), L, 0.35 * mm, 2, zF);
  bk.add(M.clear, half); bk.add(M.clear, cbox(W - 1.2 * mm, 0.5 * mm, 1.2 * mm, 0.1 * mm), 0, H / 2 - 1.2 * mm, zB - 6 * mm); bk.add(M.clear, cbox(W - 1.2 * mm, 1.6 * mm, 1.5 * mm, 0.2 * mm), 0, 2.6 * mm, zB - 8.5 * mm);
  const body = bk.into(new THREE.Group()).children[0];
  body.renderOrder = 2;
  const contacts = part('rj45-contacts', 'RJ45 접점 (8개)',
    '금도금된 8개의 칼날 접점이 케이블 심선을 찔러 연결(IDC)하고 잭의 스프링 핀과 맞닿습니다. 기가비트 이더넷은 4쌍 8가닥을 모두 사용합니다.');
  for (let i = 0; i < 8; i++) {
    contacts.add(box(0.36 * mm, 3.4 * mm, 5.6 * mm, M.gold, (i - 3.5) * 1.02 * mm, -H / 2 + 1.75 * mm, zF + 0.5 * mm + 2.8 * mm));
  }
  g.add(contacts);
  // T568B conductors seen through the clear body
  const cols = [0xf3d9b8, 0xe8791a, 0xcfe8cf, 0x2a55c8, 0xc9d6f5, 0x2f9a48, 0xe6d6c6, 0x7a4a26];
  const wires = part('rj45-wires', '꼬임쌍선 심선 (T568B 배열)',
    '주황·녹색·파랑·갈색 4쌍의 구리선이 T568B 순서로 나란히 정렬되어 접점 아래로 들어갑니다. 쌍마다 꼬여 있어 잡음을 상쇄합니다.');
  cols.forEach((c, i) => {
    wires.add(box(0.85 * mm, 0.85 * mm, 13.5 * mm, std('w' + c, c, 0.6), (i - 3.5) * 1.02 * mm, -H / 2 + 2.3 * mm, zF + 6.2 * mm + 6.75 * mm));
  });
  g.add(wires);
  g.add(box(6.5 * mm, 5.2 * mm, 5 * mm, M.boot, 0, 0.6 * mm, zB - 2.6 * mm)); // cable jacket crimped inside
  g.add(body);
  // latch: hinged at the front top, rising toward the rear, narrow lever at the end
  const latch = part('rj45-latch', '걸쇠 탭',
    '잭 안쪽 턱에 걸려 플러그를 고정하는 탄성 플라스틱 레버입니다. 뺄 때는 탭을 몸체 쪽으로 눌러 걸림을 풀어야 합니다.');
  const seg = (w, len, z0, y0, z1, y1) => {
    const d = Math.hypot(z1 - z0, y1 - y0);
    const m = box(w, 0.8 * mm, d, M.clear, 0, (y0 + y1) / 2, (z0 + z1) / 2);
    m.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
    m.renderOrder = 3;
    return m;
  };
  const yT = H / 2;
  latch.add(seg(6.2 * mm, 0, zF + 1.0 * mm, yT + 0.3 * mm, zF + 12.5 * mm, yT + 2.4 * mm));
  latch.add(seg(4.0 * mm, 0, zF + 12.5 * mm, yT + 2.4 * mm, zB + 1.5 * mm, yT + 3.6 * mm));
  latch.add(box(6.2 * mm, 1.2 * mm, 1.2 * mm, M.clear, 0, yT + 2.3 * mm, zF + 12.0 * mm)); // locking shoulders
  g.add(latch);
  // snagless boot + strain relief
  grip(g, 12.4 * mm, 9.0 * mm, zB - 1 * mm, 9.2 * mm, 1.7 * mm, M.boot, { waist: 0.97, tail: 0.72 });
  ribs(g, 7 * mm, 8.75 * mm, zB + 1.6 * mm, 3, M.boot, 1.5 * mm);
  const z = strain(g, 4.1 * mm, 3.1 * mm, 13.5 * mm, zB + 8 * mm, M.boot);
  return { exit: z, radius: 2.75 * mm, depth, color: 0x9aa3ab };
}

function dcBarrel(g) {
  const depth = 9.5 * mm, ro = 2.75 * mm, ri = 1.05 * mm;
  const sleeve = part('dc-sleeve', '바깥 슬리브 (−)',
    '외경 5.5 mm 금속 통으로 전원의 접지(−) 쪽입니다. 안쪽 2.1 mm 구멍에 잭의 중심 핀(+5V)이 들어갑니다.');
  sleeve.add(cylZ(ro, ro, depth + 1 * mm, M.nickel, -depth, 24, true));
  for (const [a, b, m] of [[1.7 * mm, ro, M.nickel], [ri, 1.7 * mm, M.black]]) {
    const tip = new THREE.RingGeometry(a, b, 24);
    tip.rotateY(Math.PI);
    tip.translate(0, 0, -depth);
    sleeve.add(sh(new THREE.Mesh(tip, m)));
  }
  const bore = new THREE.CylinderGeometry(ri, ri, 8 * mm, 16, 1, true);
  bore.rotateX(Math.PI / 2); bore.translate(0, 0, -depth + 4 * mm);
  sleeve.add(new THREE.Mesh(bore, std('bore', 0xb8a060, 0.4, 1, { side: THREE.BackSide })));
  g.add(sleeve);
  {
    const k = new Kit(), p = [[0, 0.3], [4.2, 0.3], [4.6, 0.7], [4.6, 3.6]];
    for (let i = 0; i < 5; i++) { const z = 4 + i * 1.5; p.push([4.6, z], [4.2, z + 0.25], [4.2, z + 0.75], [4.6, z + 1]); }
    p.push([4.5, 12.5], [3.6, 18.6], [3.1, 19.3], [0, 19.3]);
    k.add(M.black, latheZ(p.map(q => q.map(v => v * mm)), 28));
    k.into(g);
  }
  const z = strain(g, 3.0 * mm, 2.2 * mm, 10 * mm, 19.3 * mm);
  return { exit: z, radius: 1.8 * mm, depth, color: 0x18181a };
}

function acPlug(g) {
  // Round two-pin mains plug (type F outline): 4.8 mm pins on a 19 mm pitch.
  const depth = 19 * mm;
  for (const s of [-1, 1]) {
    const k = new Kit(); k.add(M.nickel, latheZ([[0, -19], [1.2, -19], [2.1, -18.3], [2.4, -17.2], [2.4, 0]].map(q => q.map(v => v * mm)), 20), s * 9.5 * mm); k.add(M.black, latheZ([[2.4, -9.5], [2.42, -9.5], [2.42, 0]].map(q => q.map(v => v * mm)), 20), s * 9.5 * mm); k.into(g);
  }
  // moulded body: flat contact face, earth-clip slots at the sides, finger grooves, tapering neck
  const k = new Kit(), prof = [[17.5, 1.2], [17.5, 4.6], [17, 5], [17, 5.8], [17.5, 6.2], [17.5, 7.6], [17, 8], [17, 8.8], [17.5, 9.2], [17.5, 12.6], [16.6, 15.4], [13.6, 20.6], [9.4, 25.4], [7.4, 28.4], [0, 28.4]];
  k.add(M.black, latheZ([[0, 0], [16.6, 0], [17.5, 0.9], ...prof].map(q => q.map(v => v * mm)), 44));
  for (const sy of [-1, 1]) { k.add(M.dark, cbox(6 * mm, 1.1 * mm, 9 * mm, 0.2 * mm), 0, sy * 17.0 * mm, 4.6 * mm); k.add(M.gold, cbox(4.2 * mm, 0.5 * mm, 8 * mm, 0.1 * mm), 0, sy * 17.24 * mm, 4.2 * mm); }
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) k.add(M.rubber, cbox(0.8 * mm, 9 * mm, 1 * mm, 0.3 * mm), sx * (15.7 - i * 1.55) * mm, 0, (16.4 + i * 2.1) * mm, 0, sx * -0.5);
  k.into(g);
  const z = strain(g, 5 * mm, 3.6 * mm, 16 * mm, 28 * mm);
  return { exit: z, radius: 3.2 * mm, depth, color: 0x18181a };
}

function csi(g) {
  // 15-pin, 1.0 mm pitch FFC: 16.0 mm wide; contacts on -Y, blue stiffener on +Y
  const depth = 4.0 * mm, W = 16 * mm, zEnd = 10 * mm;
  g.add(box(W, 0.12 * mm, zEnd + depth, M.ffc, 0, 0, (zEnd - depth) / 2));
  const stiff = part('csi-stiffener', '보강판 (파란 면)',
    '얇은 리본 끝을 단단하게 받쳐 ZIF 커넥터에 밀어 넣을 수 있게 하는 보강 필름입니다. 파란 면의 반대쪽에 접점이 있으므로 방향을 맞춰 끼워야 합니다.');
  stiff.add(box(W, 0.2 * mm, 7.5 * mm, M.ffcBlue, 0, 0.16 * mm, -depth + 3.75 * mm));
  g.add(stiff);
  const contacts = part('csi-contacts', 'FFC 접점 (15핀)',
    'MIPI CSI-2 데이터 2레인과 클럭의 차동 쌍, 카메라 제어용 I2C, GPIO, 3.3V 전원이 1 mm 간격으로 배열된 도금 패드입니다.');
  for (let i = 0; i < 15; i++) contacts.add(box(0.6 * mm, 0.04 * mm, 3.6 * mm, M.gold, (i - 7) * 1.0 * mm, -0.08 * mm, -depth + 1.9 * mm));
  g.add(contacts);
  return { exit: zEnd, radius: 0, depth, color: 0xeeeeea, flat: { width: W, thickness: 0.12 * mm } };
}

function microsd(g) {
  // 11 x 15 x 1.0 mm (0.7 mm body + 0.3 mm grip lip); s = distance from the inserted end
  const depth = 12.5 * mm;
  const o = [[-5.5, 0.5], [-5.0, 0], [4.2, 0], [4.2, 4.4], [5.5, 5.9], [5.5, 7.5], [4.7, 7.9], [4.7, 9.0], [5.5, 9.6], [5.5, 14.5], [5.0, 15], [-5.0, 15], [-5.5, 14.5]];
  const shape = new THREE.Shape(o.map(([x, s]) => new THREE.Vector2(x * mm, s * mm)));
  const geo = extrude(shape, 0.7 * mm, 0.09 * mm, 2);
  geo.rotateX(Math.PI / 2); // s -> +Z, thickness -> -Y
  geo.translate(0, 0.35 * mm, -depth);
  g.add(sh(new THREE.Mesh(geo, M.black)));
  g.add(box(10 * mm, 0.3 * mm, 1.0 * mm, M.black, 0, 0.5 * mm, -depth + 14.3 * mm)); // grip lip
  const tex = canvasTex(256, 320, (c, w, h) => {
    c.fillStyle = '#16171a'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c8202a'; c.fillRect(0, 150, w, 110);
    c.fillStyle = '#fff'; c.textAlign = 'center';
    c.font = 'bold 74px Arial'; c.fillText('64', w / 2 - 28, 232); c.font = 'bold 34px Arial'; c.fillText('GB', w / 2 + 56, 232);
    c.font = 'bold 30px Arial'; c.fillText('microSD XC', w / 2, 120);
    c.font = '22px Arial'; c.fillText('U1  A1  Class 10', w / 2, 292);
  });
  g.add(labelTop(8.2 * mm, 10.2 * mm, tex, 0xc8202a, -0.6 * mm, 0.355 * mm, -depth + 8.3 * mm));
  const contacts = part('microsd-contacts', 'microSD 접점 (8핀)',
    '데이터 4선(DAT0–3), 명령(CMD), 클럭(CLK), 3.3V 전원, 접지로 이루어진 금도금 패드입니다. 카드 뒷면 앞쪽 끝에 있습니다.');
  for (let i = 0; i < 8; i++) contacts.add(box(0.8 * mm, 0.03 * mm, 2.9 * mm, M.gold, (-4.5 + i * 1.1) * mm, -0.36 * mm, -depth + 2.4 * mm));
  g.add(contacts);
  return { exit: null, radius: 0, depth, color: null };
}

function audio35(g) {
  const depth = 14 * mm, r = 1.75 * mm;
  const pin = part('audio-trs', 'TRS 접점 (팁 · 링 · 슬리브)',
    '끝의 팁이 왼쪽 채널, 가운데 링이 오른쪽 채널, 뿌리 쪽 슬리브가 접지입니다. 검은 띠는 각 극을 나누는 절연체입니다.');
  pin.add(cylZ(r, r, 8.6 * mm, M.gold, -8.6 * mm, 20));
  pin.add(cylZ(r * 0.97, r * 0.97, 0.6 * mm, M.black, -9.2 * mm, 20));
  pin.add(cylZ(r, r, 2.3 * mm, M.gold, -11.5 * mm, 20));
  pin.add(cylZ(r * 0.97, r * 0.97, 0.6 * mm, M.black, -12.1 * mm, 20));
  pin.add(cylZ(1.2 * mm, r, 0.5 * mm, M.gold, -12.6 * mm, 20));
  pin.add(cylZ(r, 1.2 * mm, 0.5 * mm, M.gold, -13.1 * mm, 20));
  pin.add(cylZ(0.6 * mm, r, 0.9 * mm, M.gold, -14 * mm, 20));
  g.add(pin);
  g.add(cylZ(3.0 * mm, 3.6 * mm, 3 * mm, M.black, 0.2 * mm, 20));
  g.add(cylZ(3.6 * mm, 3.0 * mm, 13 * mm, M.black, 3.2 * mm, 20));
  const z = strain(g, 2.4 * mm, 1.8 * mm, 9 * mm, 16.2 * mm);
  return { exit: z, radius: 1.4 * mm, depth, color: 0x18181a };
}

function headerHousing(g, n, W, T, L, depth) {
  // female crimp housing; mouth at z = -depth, wires leave at z = L - depth
  const z0 = -depth, zc = z0 + L / 2;
  { const m = sh(new THREE.Mesh(cbox(W, T, L, 0.25 * mm), M.black)); m.position.z = zc; g.add(m); }
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 2.54 * mm;
    g.add(box(1.5 * mm, 1.5 * mm, 0.06 * mm, M.rubber, x, 0, z0)); g.add(box(1.0 * mm, 1.0 * mm, 0.1 * mm, M.dark, x, 0, z0 - 0.03 * mm));       // pin entry
    g.add(box(1.7 * mm, 0.04 * mm, 3 * mm, M.dark, x, T / 2, z0 + 3.4 * mm));
    g.add(box(1.3 * mm, 0.08 * mm, 2.4 * mm, M.nickel, x, T / 2, z0 + 3.4 * mm)); // crimp latch window
  }
  return z0 + L;
}

function fan4(g) {
  const depth = 6 * mm, W = 10.3 * mm, T = 5.6 * mm, L = 12.3 * mm;
  const zB = headerHousing(g, 4, W, T, L, depth);
  // polarising ribs (they ride on the header's plastic guide tab)
  for (const x of [-2.9, 0.4]) g.add(box(0.8 * mm, 0.9 * mm, L * 0.8, M.black, x * mm, -T / 2 - 0.4 * mm, -depth + L * 0.4));
  const cols = [0x111111, 0xe0c11c, 0x2c9a43, 0x2456c9]; // GND, +5V, TACH, PWM
  const wires = part('fan-wires', '팬 전선 (GND · 5V · TACH · PWM)',
    '검정은 접지, 노랑은 전원, 초록은 회전수 펄스 출력, 파랑은 PWM 속도 제어 입력입니다.');
  cols.forEach((c, i) => {
    const w = cylZ(0.65 * mm, 0.65 * mm, 4 * mm, std('fw' + c, c, 0.6), zB - 0.2 * mm, 8);
    w.position.x = (i - 1.5) * 2.54 * mm;
    wires.add(w);
  });
  g.add(wires);
  return { exit: zB + 3.8 * mm, radius: 1.6 * mm, depth, color: 0x111111, wires: cols };
}

function dupont(g) {
  const depth = 6 * mm, L = 14 * mm;
  const zB = headerHousing(g, 1, 2.54 * mm, 2.54 * mm, L, depth);
  g.add(cylZ(0.75 * mm, 0.6 * mm, 2.5 * mm, M.rubber, zB - 0.1 * mm, 10));
  return { exit: zB + 2.4 * mm, radius: 0.6 * mm, depth, color: 0xd03030 };
}

function m2e(g) {
  // M.2 2230, Key E (notch at pins 24-31). Card plane XZ, components on +Y, edge fingers toward -Z.
  const depth = 3.5 * mm, W = 22 * mm, L = 30 * mm, T = 0.8 * mm;
  const s = new THREE.Shape();
  const hw = W / 2, nx = 2.5 * mm, nw = 0.6 * mm;
  s.moveTo(-hw, 0); s.lineTo(nx - nw, 0); s.lineTo(nx - nw, 3.0 * mm);
  s.absarc(nx, 3.0 * mm, nw, Math.PI, 0, true);
  s.lineTo(nx + nw, 0); s.lineTo(hw, 0); s.lineTo(hw, L);
  s.lineTo(1.75 * mm, L); s.absarc(0, L, 1.75 * mm, 0, Math.PI, true); s.lineTo(-hw, L);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false, curveSegments: 6 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, T / 2, -depth);
  g.add(sh(new THREE.Mesh(geo, M.pcb)));
  const fingers = part('m2-fingers', 'M.2 엣지 접점 (Key E)',
    '0.5 mm 간격 금도금 접점으로 PCIe, USB 2.0, SDIO, UART 신호와 3.3V 전원이 지나갑니다. 가운데 홈(Key E)이 소켓의 돌기와 맞아야만 끼워집니다.');
  for (let i = 0; i < 37; i++) {
    const x = (-9.0 + i * 0.5) * mm;
    if (Math.abs(x - nx) < 1.0 * mm) continue;
    fingers.add(box(0.3 * mm, 0.03 * mm, 2.2 * mm, M.gold, x, T / 2 + 0.01 * mm, -depth + 1.3 * mm));
  }
  for (const [x0, x1] of [[-9.2, 1.5], [3.5, 9.2]]) {
    fingers.add(box((x1 - x0) * mm, 0.03 * mm, 2.2 * mm, M.gold, ((x0 + x1) / 2) * mm, -T / 2 - 0.01 * mm, -depth + 1.3 * mm));
  }
  g.add(fingers);
  const tex = canvasTex(256, 224, (c, w, h) => {
    c.fillStyle = '#d9dcdf'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#111'; c.textAlign = 'center';
    c.font = 'bold 30px Arial'; c.fillText('Wi-Fi 5 + BT 4.2', w / 2, 48);
    c.font = '22px Arial'; c.fillText('M.2 2230  Key E', w / 2, 84);
    c.fillText('802.11ac 2x2 Dual Band', w / 2, 116);
    c.font = '16px Arial'; c.fillText('MAC: 48:B0:2D:3A:5C:10', w / 2, 150); c.fillText('3.3V ⎓ 1.2A   KC  CE  FCC', w / 2, 176);
    c.fillStyle = '#000'; for (let i = 0; i < 40; i++) if ((i * 7) % 3) c.fillRect(30 + i * 5, 190, 3, 24);
  });
  const shield = part('m2-shield', 'RF 실드 캔',
    '무선 칩셋과 RF 회로를 덮어 전자파 간섭을 막는 금속 덮개입니다. 위에 모델·인증 정보 라벨이 붙어 있습니다.');
  { const m = sh(new THREE.Mesh(cbox(17 * mm, 1.4 * mm, 15 * mm, 0.25 * mm), M.nickel)); m.position.set(-1.2 * mm, T / 2 + 0.7 * mm, 9.5 * mm); shield.add(m); }
  shield.add(labelTop(16 * mm, 14 * mm, tex, 0xd9dcdf, -1.2 * mm, T / 2 + 1.41 * mm, 9.5 * mm));
  g.add(shield);
  const ufl = part('m2-ufl', 'U.FL 안테나 단자 (MAIN · AUX)',
    '지름 2 mm의 초소형 동축 커넥터로 Wi-Fi/블루투스 안테나 케이블을 눌러 끼웁니다. 안테나를 연결하지 않으면 수신 감도가 크게 떨어집니다.');
  for (const x of [-7.5, 7.5]) {
    ufl.add(box(2.6 * mm, 0.4 * mm, 2.6 * mm, M.white, x * mm, T / 2 + 0.2 * mm, 22.5 * mm));
    const c = cylZ(1.0 * mm, 1.0 * mm, 1.0 * mm, M.gold, 0, 16);
    c.rotation.x = -Math.PI / 2; c.position.set(x * mm, T / 2 + 0.4 * mm, 22.5 * mm);
    ufl.add(c);
  }
  g.add(ufl);
  g.add(box(4 * mm, 0.9 * mm, 4 * mm, M.black, 7.0 * mm, T / 2 + 0.45 * mm, 4.5 * mm));
  g.add(box(2 * mm, 0.6 * mm, 1.6 * mm, M.nickel, 8.6 * mm, T / 2 + 0.3 * mm, 11 * mm));
  for (let i = 0; i < 5; i++) g.add(box(1.0 * mm, 0.5 * mm, 0.5 * mm, std('smd', 0x9a7b4f, 0.6), (-8 + i * 1.6) * mm, T / 2 + 0.25 * mm, 19.2 * mm));
  return { exit: null, radius: 0, depth, color: null };
}

const BUILDERS = {
  'usb-a': usbA, 'usb-c': usbC, 'usb-micro-b': usbMicroB, hdmi, dp, rj45, 'dc-barrel': dcBarrel, csi,
  microsd, audio35, fan4, dupont, 'm2-e': m2e, ac: acPlug,
};

export function buildPlug(type) {
  const fn = BUILDERS[type];
  if (!fn) throw new Error(`buildPlug: unknown plug type "${type}" (known: ${PLUG_TYPES.join(', ')})`);
  const g = new THREE.Group();
  g.name = `plug:${type}`;
  const r = fn(g);
  const info = PLUG_INFO[type];
  g.userData.plugType = type;
  g.userData.part = { id: `plug-${type}`, name: info.name, desc: info.desc };
  g.userData.cableExit = r.exit == null ? null : [0, 0, r.exit];
  g.userData.cableRadius = r.radius;
  g.userData.insertDepth = r.depth;
  g.userData.cableColor = r.color;
  if (r.flat) g.userData.flat = r.flat;
  if (r.wires) g.userData.wireColors = r.wires;
  return g;
}
