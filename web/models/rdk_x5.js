// D-Robotics RDK X5. Geometry is the manufacturer's own PCB STEP export
// (RDK_X5_LPDDR4_4266MHz_V1P0_pcb.stp, archive.d-robotics.cc), converted by
// tools/build_rdk_x5.py, so outline, heights and every connector position are
// the real ones. Colours are assigned by us (the STEP has none). Port and part
// descriptions follow the official datasheet (V1.1, 2025-05) interface table.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Kit, mm, HAS_DOM, std, rrect, hole, extrude, slab, latheZ, cbox, box, frame, usbA, rj45Inside, rj45Pts, pcbTex, silkText, prints, lines, shadowIslands } from './detail.js';

// CAD millimetres (x: 85 mm side, y: 56 mm side, z up, PCB top = 0) -> model metres.
const P = (x, y, z) => [-(y - 28) / 1000, (z + 4.5) / 1000, -(x - 42.5) / 1000];
const D = (dx, dy, dz) => [-dy || 0, dz || 0, -dx || 0];

const PARTS = {
  pcb: ['메인 PCB', '85 x 56 mm 다층 기판. 라즈베리 파이와 같은 크기·나사 구멍 배치여서 같은 케이스와 HAT 보드를 쓸 수 있습니다.'],
  soc: ['Sunrise 5 SoC', '보드의 두뇌. Cortex-A55 8코어 CPU(1.5 GHz), 10 TOPS BPU(신경망 가속기), 32 GFLOPS GPU가 한 칩에 들어 있습니다.'],
  ram: ['LPDDR4 메모리', '4 GB 또는 8 GB 주 기억장치. 실행 중인 프로그램과 모델 가중치가 올라갑니다.'],
  wifi_module: ['Wi-Fi 6 / Bluetooth 5.4 모듈', '2.4/5 GHz 무선랜과 블루투스를 담당하는 무선 모듈. 금속 캔은 전파 간섭을 막는 차폐입니다.'],
  wifi_antenna: ['온보드 안테나', 'Wi-Fi·블루투스 전파를 송수신하는 칩 안테나. 옆의 IPEX 단자로 외부 안테나를 달 수도 있습니다.'],
  usb_stack_a: ['USB 3.0 Type-A (2단)', '키보드·마우스·웹캠·USB 메모리 등을 꽂는 호스트 포트 2개.'],
  usb_stack_b: ['USB 3.0 Type-A (2단)', '키보드·마우스·웹캠·USB 메모리 등을 꽂는 호스트 포트 2개.'],
  rj45: ['기가비트 이더넷 (RJ45)', '유선랜 포트. 10/100/1000 Mbps를 지원하고 PoE 모듈을 달면 랜선으로 전원도 받습니다.'],
  hdmi: ['HDMI Type-A', '모니터 연결용 영상 출력. 최대 1080p 60fps.'],
  audio: ['3.5mm 오디오 잭', '이어폰·마이크 겸용 4극 단자. 음성 입출력에 씁니다.'],
  usbc_power: ['전원 입력 (USB Type-C)', '5V 5A 전원을 받는 단자. 여기에 어댑터를 꽂아야 보드가 켜집니다.'],
  usbc_device: ['USB 2.0 Type-C (디바이스)', 'PC에 연결해 이미지 플래싱(fastboot)이나 ADB에 쓰는 디바이스 포트. 전원 입력용이 아닙니다.'],
  micro_usb: ['디버그 UART (Micro-USB)', 'PC에 연결하면 시리얼 콘솔이 됩니다. 화면이 없어도 부팅 로그를 보고 로그인할 수 있습니다.'],
  csi0: ['MIPI CSI 카메라 커넥터 1', '4-lane MIPI CSI-2 카메라 모듈을 리본 케이블로 연결합니다.'],
  csi1: ['MIPI CSI 카메라 커넥터 2', '두 번째 카메라용. 두 개를 함께 쓰면 스테레오 카메라가 됩니다.'],
  dsi: ['MIPI DSI 디스플레이 커넥터', '기판 아랫면에 있는 LCD 패널용 4-lane 커넥터.'],
  microsd: ['microSD 슬롯', '기판 아랫면. OS가 담긴 microSD 카드를 꽂는 곳으로, 카드가 없으면 부팅되지 않습니다.'],
  header40: ['40핀 확장 헤더', 'GPIO 28개와 I2C·SPI·UART·PWM·I2S, 3.3V/5V 전원 핀. 센서와 모터 드라이버를 연결합니다.'],
  can: ['CAN FD 커넥터', '차량·로봇용 CAN 버스 연결 단자.'],
  can_term_jumper: ['CAN 종단저항 점퍼', '점퍼를 꽂으면 CAN 버스 끝단용 120Ω 종단저항이 연결됩니다.'],
  poe_header: ['PoE 헤더', 'PoE 모듈을 얹는 4핀 헤더. 랜선으로 들어온 전원을 보드로 넘겨줍니다.'],
  rtc_conn: ['RTC 배터리 커넥터', '전원이 꺼져도 시계가 가도록 코인 배터리를 연결합니다.'],
  misc_ic: ['IC 칩', '전원 관리(PMIC), 이더넷 PHY, USB 허브, 오디오 코덱 등 주변 회로용 반도체.'],
  misc_mlcc: ['적층 세라믹 콘덴서', '전원 잡음을 걸러 각 칩에 안정된 전압을 공급합니다.'],
  misc_chip_r: ['칩 저항', '전류 제한, 풀업/풀다운 등 신호 레벨을 맞춥니다.'],
  misc_inductor: ['인덕터·수정 발진자', '전압 변환 회로의 코일과 기준 클럭을 만드는 부품.'],
};

const USB_DESC = 'USB 3.0 호스트 포트. 키보드, 마우스, 웹캠, USB 메모리 등을 꽂습니다.';
const PORTS = [
  { id: 'usb1', type: 'usb-a', label: 'USB 3.0 ①', desc: USB_DESC, pos: P(87.94, 29.21, 12.65), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'usb2', type: 'usb-a', label: 'USB 3.0 ②', desc: USB_DESC, pos: P(87.94, 29.21, 4.15), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'usb3', type: 'usb-a', label: 'USB 3.0 ③', desc: USB_DESC, pos: P(87.94, 47.17, 12.65), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'usb4', type: 'usb-a', label: 'USB 3.0 ④', desc: USB_DESC, pos: P(87.94, 47.17, 4.15), dir: D(1, 0, 0), up: D(0, 0, 1) },
  { id: 'eth', type: 'rj45', label: '이더넷', desc: '기가비트 유선랜. 랜 케이블로 공유기·스위치·다른 보드와 연결합니다.', pos: P(88.22, 10.19, 5.8), dir: D(1, 0, 0), up: D(0, 0, -1) },
  { id: 'hdmi', type: 'hdmi', label: 'HDMI', desc: '모니터로 화면을 내보냅니다 (최대 1080p60).', pos: P(-2.27, 41.5, 3.3), dir: D(-1, 0, 0), up: D(0, 0, 1) },
  { id: 'audio', type: 'audio35', label: '오디오', desc: '3.5mm 이어폰/마이크 단자.', pos: P(-2.12, 27.69, 2.4), dir: D(-1, 0, 0), up: D(0, 0, 1) },
  { id: 'power', type: 'usb-c', label: '전원 (5V 5A)', desc: '전원 어댑터를 꽂는 USB-C 단자. 꽂으면 보드가 켜집니다.', pos: P(11.18, -1.19, 1.6), dir: D(0, -1, 0), up: D(0, 0, 1) },
  { id: 'usbc_device', type: 'usb-c', label: 'USB-C (디바이스)', desc: 'PC와 연결하는 USB 2.0 디바이스 포트. 전원 입력은 안 됩니다.', pos: P(25.78, -1.19, 1.6), dir: D(0, -1, 0), up: D(0, 0, 1) },
  { id: 'micro_usb', type: 'usb-micro-b', label: '디버그 UART', desc: 'PC에 연결하면 시리얼 콘솔로 쓸 수 있습니다.', pos: P(38.46, -1.22, 1.25), dir: D(0, -1, 0), up: D(0, 0, 1) },
  { id: 'csi0', type: 'csi', label: '카메라 1', desc: 'MIPI CSI-2 카메라 리본 케이블을 꽂습니다.', pos: P(48.77, 8.38, 4.5), dir: D(0, 0, 1), up: D(1, 0, 0) },
  { id: 'csi1', type: 'csi', label: '카메라 2', desc: 'MIPI CSI-2 카메라 리본 케이블을 꽂습니다.', pos: P(55.12, 8.38, 4.5), dir: D(0, 0, 1), up: D(1, 0, 0) },
  { id: 'microsd', type: 'microsd', label: 'microSD', desc: 'OS가 담긴 microSD 카드를 꽂습니다. 없으면 부팅되지 않습니다.', pos: P(2.03, 26.16, -2.35), dir: D(-1, 0, 0), up: D(0, 0, -1) },
  { id: 'gpio', type: 'gpio40', label: '40핀 헤더', desc: 'GPIO·I2C·SPI·UART·PWM 확장 핀.', pos: P(32.5, 52.48, 10.6), dir: D(0, 0, 1), up: D(0, 1, 0) },
  { id: 'can', type: 'can', label: 'CAN FD', desc: 'CAN 버스 연결 단자.', pos: P(67.36, 53.64, 4.4), dir: D(0, 0, 1), up: D(0, 1, 0) },
];

// 2x20, 2.54 mm pitch. Numbering follows the Raspberry Pi layout the board is
// compatible with: pin 1 at the end away from the USB ports, odd pins on the
// inner row. (Position of pin 1 is taken from that convention, not from CAD.)
function gpioPins() {
  const pins = {};
  for (let n = 1; n <= 40; n++) {
    const col = Math.floor((n - 1) / 2);
    pins[n] = P(8.37 + col * 2.54, n % 2 ? 51.21 : 53.75, 10.6);
  }
  return pins;
}

// ---------------------------------------------------------------------------------------------
// The STEP gives true shapes and places but no colours, prints, contacts or solder. Those are added once, here,
// on top of the converted geometry. Text positions and part markings are ours, not from the CAD.
const up = (x, y, z, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x * mm, y * mm, z * mm);
/** Bounding boxes (mm) of the separate solids inside one mesh. */
function solids(geo) {
  const p = geo.attributes.position, ix = geo.index, n = p.count, U = Array.from({ length: n }, (_, i) => i), seen = new Map();
  const f = i => { while (U[i] !== i) i = U[i] = U[U[i]]; return i; };
  for (let i = 0; i < n; i++) { const k = `${Math.round(p.getX(i) * 1e6)},${Math.round(p.getY(i) * 1e6)},${Math.round(p.getZ(i) * 1e6)}`; seen.has(k) ? U[f(i)] = f(seen.get(k)) : seen.set(k, i); }
  for (let i = 0; i < ix.count; i += 3) { U[f(ix.getX(i))] = f(ix.getX(i + 1)); U[f(ix.getX(i + 1))] = f(ix.getX(i + 2)); }
  const B = new Map();
  for (let i = 0; i < n; i++) { const r = f(i); let b = B.get(r); if (!b) B.set(r, b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); [p.getX(i), p.getY(i), p.getZ(i)].forEach((v, a) => { v /= mm; b[a] = Math.min(b[a], v); b[a + 3] = Math.max(b[a + 3], v); }); }
  return [...B.values()].map(b => ({ x: (b[0] + b[3]) / 2, z: (b[2] + b[5]) / 2, y0: b[1], y1: b[4], w: b[3] - b[0], d: b[5] - b[2] }));
}
/** Keep only the triangles for which test(centroid in mm, normal y) holds. */
function keep(geo, test) {
  const p = geo.attributes.position, ix = geo.index, out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < ix.count; i += 3) {
    const t = [0, 1, 2].map(k => ix.getX(i + k)); a.fromBufferAttribute(p, t[0]); b.fromBufferAttribute(p, t[1]); c.fromBufferAttribute(p, t[2]);
    n.subVectors(b, a).cross(c.clone().sub(a)).normalize(); a.add(b).add(c).divideScalar(3 * mm);
    if (test(a, n.y)) out.push(...t);
  }
  const g = geo.clone(); g.setIndex(out); return g;
}

function refine(model) {
  const by = {}; model.updateMatrixWorld(true);
  model.traverse(o => { if (o.isMesh) (by[o.name] ||= []).push(o); });
  const one = id => by[id]?.[0];
  const M = {
    metal: std(0xb9bcbf, 0.3, 0.95), inner: std(0x4b4e52, 0.5, 0.8), tin: std(0xc3c6c9, 0.38, 0.85), gold: std(0xd9b04a, 0.28, 1), dark: std(0x060606, 0.95), black: std(0x161617, 0.6), plastic: std(0x18191b, 0.55),
    blue: std(0x1b56c9, 0.45), cream: std(0xe9e4d2, 0.55), brown: std(0x3a2b22, 0.55), ic: std(0x1b1c1f, 0.5), can: std(0xb4b7ba, 0.38, 0.9), mark: std(0x8a8d92, 0.6), ferrite: std(0x3b3d41, 0.75, 0.2), led: std(0xb9c7a0, 0.35), steel: std(0xa9acb0, 0.42, 0.9),
  };
  const put = (id, fn) => { const g = new THREE.Group(), k = new Kit(); fn(k); k.into(g); g.name = `${id}__detail`; g.traverse(o => { if (o.isMesh) o.name = `${id}__detail`; }); model.add(g); };
  const swap = (id, fn) => { for (const o of by[id] || []) o.parent.remove(o); put(id, fn); };
  const paint = (id, mat) => { for (const o of by[id] || []) o.material = mat; };
  const mouth = id => { const p = PORTS.find(q => q.id === id); return (inset = 0, flip = 1) => frame(p.pos.map((v, i) => v - p.dir[i] * inset * mm), p.dir, p.up.map(v => v * flip)); };

  // bare board: drawn solder mask, traces and lettering on the CAD's own top and bottom faces
  const pcb = one('pcb');
  if (pcb && HAS_DOM) for (const [side, sign] of [['top', 1], ['bottom', -1]]) {
    const g = keep(pcb.geometry, (c, ny) => sign * ny > 0.9 && (sign > 0 ? c.y > 4.4 : c.y < 3.1)), p = g.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = sign * p.getX(i) / 0.056 + 0.5; uv[i * 2 + 1] = 0.5 - p.getZ(i) / 0.085; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const tex = pcbTex(0.056, 0.085, { mask: '#0c0e11', copper: '#1a1e24', via: '#7b704b', px: 20, seed: sign > 0 ? 21 : 22, density: 1.25, silk: s => {
      const ring = (x, z) => { s.fillStyle = '#c9a544'; s.beginPath(); s.arc(x, z, 2.9, 0, 7); s.fill(); s.fillStyle = '#eef0ea'; };
      for (const x of [-24.5, 24.5]) for (const z of [39, -19]) ring(x * sign, z);
      if (sign > 0) {
        silkText(s, 'D-Robotics', 0.6, 12.2, 1.9); silkText(s, 'RDK X5  V1.0', -14.5, 13.3, 1.5);
        silkText(s, '1', -20.6, 34.2, 1.2); silkText(s, '40', -20.4, -14.4, 1.1); silkText(s, 'CAN', -21.8, -29.2, 1.2); silkText(s, '120R', -17.6, -26.6, 0.9);
        silkText(s, 'PWR', 19.4, 31.4, 1.1, { rot: -Math.PI / 2 }); silkText(s, 'USB', 20, 16.6, 1, { rot: -Math.PI / 2 }); silkText(s, 'UART', 22.8, 4, 1, { rot: -Math.PI / 2 }); silkText(s, 'RTC', 22.6, 20.8, 0.9);
        silkText(s, 'CAM1', 19.6, -9.6, 1); silkText(s, 'CAM2', 19.6, -15.6, 1); silkText(s, 'POE', 18.6, -22.5, 1); silkText(s, 'HDMI', -13.5, 31.4, 1.1); silkText(s, 'AUDIO', 0.5, 29.6, 1);
        s.strokeRect(-7.1, -7.4, 17.2, 17.2); s.strokeRect(-20.9, -6.8, 11, 15.5); s.strokeRect(-27.4, -15.8, 5.9, 51.6);
      } else { silkText(s, 'D-Robotics  RDK X5', 6, 37, 2); silkText(s, 'MIPI DSI', -24.8, 2, 1.2); silkText(s, 'microSD', -1.8, 28, 1.2); silkText(s, 'CE  FC  RoHS', 12, 33, 1.5); }
    } });
    const m = new THREE.Mesh(g, std(0xffffff, 0.42, 0.05, { map: tex, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); m.name = 'pcb__face'; model.add(m);
  }

  // USB and network jacks: the CAD shells keep their folded sheet metal; what is inside gets contacts and colour
  const shell = (name, boxes) => { for (const o of by[name] || []) { o.geometry = keep(o.geometry, c => !boxes.some(b => c.x > b[0] && c.x < b[3] && c.y > b[1] && c.y < b[4] && c.z > b[2] && c.z < b[5])); o.material = M.metal; } };
  for (const [name, ids] of [['usb_stack_a', ['usb1', 'usb2']], ['usb_stack_b', ['usb3', 'usb4']]]) {
    const xs = ids.map(i => PORTS.find(p => p.id === i).pos.map(v => v / mm));
    const mine = [name, name === 'usb_stack_a' ? 'usb_stack_b' : 'usb_stack_a'].find(n => { const o = one(n); if (!o) return; o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox; return b.min.x / mm < xs[0][0] && b.max.x / mm > xs[0][0]; });
    shell(mine, xs.map(p => [p[0] - 6.3, p[1] - 2.65, p[2] + 0.6, p[0] + 6.3, p[1] + 2.65, p[2] + 12]));
    put(mine, k => { for (const i of ids) { k.at(mouth(i)(0.55)); usbA(k, { ...M, plastic: M.blue }, { usb3: true, blue: M.blue, w: 13 * mm, h: 5.7 * mm, depth: 9.5 * mm }); } });
  }
  const e = PORTS.find(p => p.id === 'eth').pos.map(v => v / mm);
  shell('rj45', [[10.2, 1, -45.9, 25.4, 17.6, -30]]);
  put('rj45', k => {
    const cy = 10.6 - e[1], f = rrect(16.1 * mm, 13.4 * mm, 0.4 * mm, 0, (cy + 0.55) * mm), t = rj45Pts.map(([a, b]) => new THREE.Vector2(a, -b).multiplyScalar(0.97));
    const at = frame([17.8 * mm, e[1] * mm, -45.55 * mm], [0, 0, -1], [0, 1, 0]); k.at(at);
    f.holes.push(new THREE.Path(t.map(v => v.clone().add(new THREE.Vector2(0, 2.4 * mm)))));
    k.add(M.metal, extrude(f, 0.5 * mm, 0.12 * mm, 2), 0, 0, -0.4 * mm);
    for (const s of [-1, 1]) k.add(M.led, cbox(3 * mm, 1.8 * mm, 0.3 * mm, 0.1 * mm), s * 5.6 * mm, -3.6 * mm, 0.05 * mm);
    k.at(frame([17.8 * mm, (e[1] + 2.4) * mm, -45.5 * mm], [0, 0, -1], [0, -1, 0])); rj45Inside(k, M, 13 * mm);
  });
  paint('hdmi', M.metal); paint('usbc_power', M.metal); paint('usbc_device', M.metal); paint('micro_usb', M.metal); paint('microsd', M.steel);
  put('hdmi', k => { k.at(mouth('hdmi')(0.5)); k.add(M.dark, box(13.6 * mm, 4.4 * mm, 0.1 * mm), 0, 0.2 * mm, -8.6 * mm); k.add(M.plastic, cbox(10.8 * mm, 1.1 * mm, 7.6 * mm, 0.15 * mm), 0, 0.5 * mm, -4.9 * mm); for (let i = 0; i < 10; i++) k.add(M.gold, box(0.42 * mm, 0.08 * mm, 4.5 * mm), (i - 4.5) * mm, 1.07 * mm, -4 * mm); });
  for (const [id, part] of [['power', 'usbc_power'], ['usbc_device', 'usbc_device']]) put(part, k => { k.at(mouth(id)(0.4)); k.add(M.dark, box(8 * mm, 2.4 * mm, 0.1 * mm), 0, 0, -5.4 * mm); k.add(M.plastic, box(6.7 * mm, 0.78 * mm, 4.6 * mm), 0, 0, -3.1 * mm); for (let i = 0; i < 12; i++) for (const q of [-1, 1]) k.add(M.gold, box(0.26 * mm, 0.03 * mm, 3 * mm), (i - 5.5) * 0.5 * mm, q * 0.4 * mm, -2.6 * mm); });
  put('micro_usb', k => { k.at(mouth('micro_usb')(0.4)); k.add(M.dark, box(6.6 * mm, 1.9 * mm, 0.1 * mm), 0, 0, -4.4 * mm); k.add(M.plastic, box(3.7 * mm, 0.6 * mm, 3.4 * mm), 0, 0.25 * mm, -2.6 * mm); for (let i = 0; i < 5; i++) k.add(M.gold, box(0.35 * mm, 0.05 * mm, 2.6 * mm), (i - 2) * 0.65 * mm, -0.08 * mm, -2.4 * mm); });
  put('audio', k => { k.at(mouth('audio')(-0.05)); k.add(M.gold, latheZ([[1.8 * mm, -1.5 * mm], [1.8 * mm, 0], [2.3 * mm, 0.05 * mm], [2.5 * mm, 0]], 24)); });

  // ribbon connectors: slotted housing, sprung contacts, lift-up bar with end grips
  const ffc = (id, x, z, y) => swap(id, k => {
    k.at(up(x, y, z)); const h = 3.6 * mm, s = rrect(16.6 * mm, 3.5 * mm, 0.2 * mm); s.holes.push(hole(12.6 * mm, 0.6 * mm, 0.05 * mm, 0, 0.5 * mm));
    k.add(M.cream, slab(s, h, 0.12 * mm, 3)); k.add(M.dark, box(12.8 * mm, 0.1 * mm, 0.8 * mm), 0, 1 * mm, -0.5 * mm);
    for (let i = 0; i < 22; i++) { k.add(M.gold, box(0.22 * mm, 2.4 * mm, 0.1 * mm), (i - 10.5) * 0.5 * mm, 2.3 * mm, -0.26 * mm); k.add(M.tin, box(0.24 * mm, 0.16 * mm, 0.9 * mm), (i - 10.5) * 0.5 * mm, 0.08 * mm, 1.3 * mm + 0.4 * mm); }
    const a = rrect(15.4 * mm, 3.4 * mm, 0.2 * mm); a.holes.push(hole(12.8 * mm, 0.9 * mm, 0.05 * mm, 0, 0.5 * mm)); k.add(M.brown, slab(a, 0.9 * mm, 0.15 * mm, 3, h));
    for (const q of [-1, 1]) k.add(M.brown, cbox(1.1 * mm, 2.4 * mm, 3 * mm, 0.2 * mm), q * 7.7 * mm, 3.2 * mm, 0);
  });
  ffc('csi0', 19.6, -6.25, 4.5); ffc('csi1', 19.6, -12.65, 4.5);
  swap('dsi', k => {
    k.at(up(24.85, 1, -8.2, Math.PI / 2)); k.add(M.cream, cbox(15.4 * mm, 1.96 * mm, 4.2 * mm, 0.15 * mm), 0, 1 * mm, -0.9 * mm); k.add(M.brown, cbox(14.8 * mm, 1.3 * mm, 1.7 * mm, 0.15 * mm), 0, 0.72 * mm, 2.15 * mm);
    k.add(M.dark, box(12.4 * mm, 0.35 * mm, 0.05 * mm), 0, 1.55 * mm, 3.02 * mm); for (let i = 0; i < 22; i++) k.add(M.tin, box(0.24 * mm, 0.16 * mm, 0.5 * mm), (i - 10.5) * 0.5 * mm, 1.9 * mm, -3 * mm + 0.2 * mm);
  });
  swap('rtc_conn', k => { k.at(up(22.65, 4.5, 24)); const s = rrect(3.7 * mm, 4.4 * mm, 0.2 * mm); s.holes.push(hole(2.6 * mm, 3.4 * mm, 0.1 * mm)); k.add(M.cream, slab(s, 3.7 * mm, 0.12 * mm, 2)); k.add(M.cream, box(3 * mm, 0.8 * mm, 3.8 * mm), 0, 0.4 * mm, 0); for (const q of [-0.62, 0.62]) k.add(M.tin, cbox(0.4 * mm, 2.4 * mm, 0.4 * mm, 0.08 * mm), 0, 1.9 * mm, q * mm); });
  put('can', k => { k.at(up(-25.65, 4.5, -24.85)); for (const q of [-0.62, 0.62]) k.add(M.tin, cbox(0.4 * mm, 3 * mm, 0.4 * mm, 0.08 * mm), 0, 1.8 * mm, q * mm); });

  // big packages
  swap('soc', k => { k.at(up(1.5, 4.5, 1.2)); k.add(M.ferrite, cbox(16 * mm, 0.5 * mm, 16 * mm, 0.05 * mm), 0, 0.25 * mm, 0); k.add(M.can, slab(rrect(14.6 * mm, 14.6 * mm, 0.7 * mm), 0.7 * mm, 0.15 * mm, 3, 0.5 * mm)); k.add(M.gold, new THREE.CircleGeometry(0.3 * mm, 3), -7.6 * mm, 0.52 * mm, 7.6 * mm, -Math.PI / 2); });
  swap('ram', k => { k.at(up(-15.4, 4.5, 0.95)); k.add(M.ic, cbox(10 * mm, 1.02 * mm, 14.5 * mm, 0.12 * mm), 0, 0.59 * mm, 0); k.add(M.mark, new THREE.CircleGeometry(0.35 * mm, 12), -4.1 * mm, 1.11 * mm, 6.3 * mm, -Math.PI / 2); });
  swap('wifi_module', k => { k.at(up(4.9, 4.5, 22.8)); k.add(std(0x15402c, 0.5), box(12 * mm, 0.6 * mm, 12 * mm), 0, 0.3 * mm, 0); k.add(M.can, slab(rrect(11 * mm, 11 * mm, 0.5 * mm), 1.6 * mm, 0.18 * mm, 3, 0.6 * mm)); for (let i = 0; i < 11; i++) for (const q of [-1, 1]) { k.add(M.gold, box(0.5 * mm, 0.62 * mm, 0.5 * mm), (i - 5) * 0.95 * mm, 0.3 * mm, q * 5.8 * mm); k.add(M.gold, box(0.5 * mm, 0.62 * mm, 0.5 * mm), q * 5.8 * mm, 0.3 * mm, (i - 5) * 0.95 * mm); } k.add(M.dark, new THREE.CircleGeometry(0.3 * mm, 12), -4.6 * mm, 2.21 * mm, 4.6 * mm, -Math.PI / 2); });
  swap('wifi_antenna', k => { k.at(up(14.6, 4.5, 38.85)); k.add(M.cream, cbox(8 * mm, 1.5 * mm, 6.3 * mm, 0.1 * mm), 0, 0.75 * mm, 0); for (let i = 0; i < 6; i++) { k.add(M.gold, box(6.6 * mm, 0.03 * mm, 0.4 * mm), 0, 1.51 * mm, (i - 2.5) * 0.95 * mm); if (i < 5) k.add(M.gold, box(0.4 * mm, 0.03 * mm, 0.95 * mm), (i % 2 ? -3.1 : 3.1) * mm, 1.51 * mm, (i - 2) * 0.95 * mm); } for (const q of [-1, 1]) k.add(M.tin, box(0.5 * mm, 0.5 * mm, 5 * mm), q * 4 * mm, 0.25 * mm, 0); });

  // solder on the small parts
  const top = b => b.y0 > 4.3, seat = b => (top(b) ? 0.03 : -0.03);
  put('misc_mlcc', k => { for (const o of by.misc_mlcc || []) for (const b of solids(o.geometry)) { const L = Math.max(b.w, b.d), W = Math.min(b.w, b.d), h = b.y1 - b.y0, e = L * 0.24, along = b.w >= b.d; for (const q of [-1, 1]) k.at(up(b.x + (along ? q * (L - e) / 2 : 0), (b.y0 + b.y1) / 2 + seat(b), b.z + (along ? 0 : q * (L - e) / 2))).add(M.tin, box((along ? e : W + 0.04) * mm, h * mm, (along ? W + 0.04 : e) * mm)); } });
  const tags = ['5411', 'A1K', 'PG', '6208', 'T3F', '0Q9', 'LDO', 'B2N', '74A', 'X8'];
  const marks = [];
  const label = (b, list, size, ry = 0, color) => marks.push({ w: (ry ? b.d : b.w) * 0.92 * mm, d: (ry ? b.w : b.d) * 0.92 * mm, x: b.x * mm, y: (b.y1 + 0.03) * mm, z: b.z * mm, ry, draw: lines(list, size, color) });
  put('misc_ic', k => { let n = 0; for (const o of by.misc_ic || []) { o.material = M.ic; for (const b of solids(o.geometry)) { if (!top(b)) continue; const m = Math.max(2, Math.min(10, Math.floor(Math.max(b.w, b.d) / 0.75))), big = Math.min(b.w, b.d) > 3; for (let i = 0; i < m; i++) { const u = (i - (m - 1) / 2) / m; if (big || b.w >= b.d) k.at(up(b.x + u * b.w, 4.54, b.z)).add(M.tin, box(0.3 * mm, 0.1 * mm, (b.d + 0.5) * mm)); if (big || b.d > b.w) k.at(up(b.x, 4.54, b.z + u * b.d)).add(M.tin, box((b.w + 0.5) * mm, 0.1 * mm, 0.3 * mm)); }
    if (big && b.w < 9) { n++; label(b, [['YT8531', 'PHY'], ['ES8326', 'CODEC'], ['VL817', 'USB3 HUB'], ['PMIC', 'X5M']][n % 4], Math.min(1.1, b.w * 0.17)); } else if (Math.min(b.w, b.d) > 1.5) label(b, [tags[Math.round(b.x * 7 + b.z * 3 + 900) % 10]], Math.min(b.w, b.d) * 0.36, b.d > b.w ? Math.PI / 2 : 0); } } });
  for (const o of by.misc_inductor || []) { o.material = M.ferrite; for (const b of solids(o.geometry)) if (top(b)) label(b, [b.d > 4.5 ? '25.000' : '1R0'], Math.min(b.w, b.d) * 0.32, b.d > b.w ? Math.PI / 2 : 0); }
  label({ x: 1.5, z: 1.2, w: 14.6, d: 14.6, y1: 5.7 }, ['SUNRISE 5', 'X5H  10 TOPS', 'D-Robotics', '2419 TW'], 1.55, 0, '#2a2c30');
  label({ x: -15.4, z: 0.95, w: 10, d: 14.5, y1: 5.6 }, ['LPDDR4', '32Gb 4266', 'K4UBE3D4', 'CN 24'], 1.4, Math.PI / 2);
  label({ x: 4.9, z: 22.8, w: 11, d: 11, y1: 6.7 }, ['AIC8800D', 'Wi-Fi 6 BT5.4', 'MAC 48:B0:2D'], 1.15, 0, '#33363a');
  const m = prints(marks, 40); if (m) { m.name = 'prints'; model.add(m); }
}

let template, loading;

/** Start fetching the scanned model (called as soon as a bench is known to contain this board). */
export function preload() {
  return loading ||= new GLTFLoader().loadAsync(new URL('./glb/rdk_x5.glb', import.meta.url).href).then(gltf => {
    template = gltf.scene;
    refine(template);
    template.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      if (o.userData.shadowVerts === undefined) shadowIslands(o);
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    });
  }, err => { loading = null; throw err; });
}

export async function build() {
  if (!template) await preload();
  const group = new THREE.Group();
  const model = template.clone(true);
  group.add(model);
  model.traverse(o => {
    const id = (o.name || '').split('__')[0];
    if (o.name === 'prints') o.raycast = () => {};
    if (PARTS[id]) o.userData.part = { id, name: PARTS[id][0], desc: PARTS[id][1] };
  });

  // Power LED (not in the CAD export): small indicator next to the power input.
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.0010, 0.0005, 0.0016),
    new THREE.MeshStandardMaterial({ color: 0x113311, emissive: 0x00ff44, emissiveIntensity: 0 }),
  );
  led.position.set(...P(18.5, 9.6, 0.25));
  led.userData.part = { id: 'power_led', name: '전원 LED', desc: '전원이 들어오면 켜집니다.' };
  group.add(led);

  group.userData = {
    kind: 'board', boardType: 'rdk-x5',
    size: { x: 0.0572, y: 0.0207, z: 0.0905 },
    ports: PORTS.map(p => ({ ...p })),
    gpioPins: gpioPins(),
    led,
  };
  return group;
}
