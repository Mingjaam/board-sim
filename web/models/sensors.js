// Small sensor / actuator breakout boards that wire to a 40-pin GPIO header with Dupont jumpers.
// Units: metres, Y up. Boards lie flat (PCB bottom at y = 0), header pins point up (+Y) so a female
// Dupont housing plugs on from above; userData.pins[].pos is the tip of each pin.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const HAS_DOM = typeof document !== 'undefined';
const mm = 0.001;
const PITCH = 2.54 * mm;
const PCB_T = 1.6 * mm;
const PIN_ABOVE = 6.0 * mm;       // exposed pin length above the plastic strip
const PIN_W = 0.64 * mm;

export const SENSOR_TYPES = ['bme280', 'mpu6050', 'hcsr04', 'led', 'button', 'servo_sg90', 'oled_ssd1306'];

// ---------------------------------------------------------------- helpers
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function partGroup(id, name, desc) {
  const g = new THREE.Group();
  g.name = id;
  g.userData.part = { id, name, desc };
  return g;
}
function std(color, roughness = 0.6, metalness = 0, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}
function mats() {
  return {
    gold: std(0xd8b04a, 0.3, 1),
    tin: std(0xc9cdd1, 0.35, 1),
    black: std(0x151618, 0.6),
    chip: std(0x1c1d20, 0.45),
    cap: std(0xb08a5a, 0.6),
    res: std(0x1a1a1c, 0.5),
    white: std(0xf0f0ee, 0.6),
  };
}
// PCB lying flat, top at y = PCB_T. holes: [{x, z, r}] (real through-holes).
function flatPcb(w, d, color, holes = [], M) {
  const s = new THREE.Shape();
  const r = 0.6 * mm, x0 = -w / 2, x1 = w / 2, y0 = -d / 2, y1 = d / 2;
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, y1 - r); s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, y1); s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + r); s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  for (const h of holes) { const p = new THREE.Path(); p.absarc(h.x, -h.z, h.r, 0, Math.PI * 2, true); s.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: PCB_T, bevelEnabled: false, curveSegments: 5 });
  geo.rotateX(-Math.PI / 2);
  const g = new THREE.Group();
  g.add(mesh(geo, std(color, 0.55, 0.05)));
  for (const h of holes) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(h.r, h.r + 0.55 * mm, 20), M.tin);
    ring.rotation.x = -Math.PI / 2; ring.position.set(h.x, PCB_T + 0.00002, h.z); ring.receiveShadow = true;
    g.add(ring);
  }
  return g;
}
// Silkscreen: transparent plane; draw(ctx) works in mm with origin at the plane centre, +x right, +y down.
function silkPlane(w, d, draw, pxPerMm = 24) {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.width = Math.round(w / mm * pxPerMm); c.height = Math.round(d / mm * pxPerMm);
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2); g.scale(pxPerMm, pxPerMm);
  g.fillStyle = '#f4f4f0'; g.strokeStyle = '#f4f4f0'; g.lineWidth = 0.15;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  draw(g);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.8, depthWrite: false }));
  m.castShadow = false; m.receiveShadow = false;
  return m;
}
function text(g, t, x, y, size, weight = 'bold') {
  g.font = `${weight} ${size}px Arial, Helvetica, sans-serif`;
  g.fillText(t, x, y);
}
function addFlatSilk(parent, w, d, y, draw) {
  const p = silkPlane(w, d, draw);
  if (!p) return;
  p.rotation.x = -Math.PI / 2; p.position.y = y + 0.00004;   // canvas top -> -Z, right -> +X
  parent.add(p);
}
// Straight male header along X on a flat PCB. Returns pin tip positions.
function header(parent, n, cx, cz, M, baseY = PCB_T) {
  const strip = mesh(new THREE.BoxGeometry(n * PITCH, PITCH, 2.5 * mm), M.black, cx, baseY + PITCH / 2, cz);
  parent.add(strip);
  const pinGeo = new THREE.BoxGeometry(PIN_W, PITCH + PIN_ABOVE, PIN_W);
  const tips = [];
  for (let i = 0; i < n; i++) {
    const x = cx + (i - (n - 1) / 2) * PITCH;
    parent.add(mesh(pinGeo, M.gold, x, baseY + (PITCH + PIN_ABOVE) / 2, cz));
    tips.push([x, baseY + PITCH + PIN_ABOVE, cz]);
  }
  return tips;
}
const r5 = v => +v.toFixed(5);
function pinList(names, tips, descs) {
  return names.map((name, i) => ({ name, pos: tips[i].map(r5), desc: descs[name] }));
}
function finish(root, type, meta) {
  root.name = 'sensor_' + type;
  root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(root);
  const sz = bb.getSize(new THREE.Vector3());
  Object.assign(root.userData, {
    kind: 'sensor', sensorType: type,
    size: { x: r5(sz.x), y: r5(sz.y), z: r5(sz.z) },
    i2cAddr: null,
    ...meta,
  });
  root.userData.part = { id: type, name: meta.title, desc: meta.desc };
  return root;
}
const PIN_DESC = {
  VCC33: '전원 입력(3.3V)입니다. 보드의 3V3 핀에 연결합니다.',
  VCC5: '전원 입력(5V)입니다. 보드의 5V 핀에 연결합니다.',
  GND: '접지(0V)입니다. 보드의 GND 핀 아무 곳에나 연결합니다.',
  SCL: 'I2C 클럭 선입니다. 보드가 내보내는 클럭에 맞춰 데이터를 주고받습니다.',
  SDA: 'I2C 데이터 선입니다. 주소와 측정값이 이 선으로 오갑니다.',
};

// ---------------------------------------------------------------- BME280 (GY-BME280, 13 x 10.5 mm)
function buildBme280() {
  const M = mats(); const root = new THREE.Group();
  const W = 10.5 * mm, D = 13 * mm, HZ = -D / 2 + 1.6 * mm;
  const board = partGroup('pcb', 'GY-BME280 기판', 'BME280 센서와 전원·풀업 부품을 얹은 작은 브레이크아웃 기판입니다. 점퍼선으로 바로 연결할 수 있게 핀 헤더가 달려 있습니다.');
  board.add(flatPcb(W, D, 0x5b2a86, [{ x: -2.3 * mm, z: 3.6 * mm, r: 1.4 * mm }], M));
  // passives
  for (const [x, z, m] of [[-3.2, -1.2, M.cap], [-1.2, -1.2, M.res], [0.8, -1.2, M.res], [3.2, -1.0, M.cap]])
    board.add(mesh(new THREE.BoxGeometry(0.9 * mm, 0.45 * mm, 1.6 * mm), m, x * mm, PCB_T + 0.22 * mm, z * mm));
  addFlatSilk(board, W, D, PCB_T, g => {
    ['VIN', 'GND', 'SCL', 'SDA'].forEach((t, i) => text(g, t, (i - 1.5) * 2.54, -6.5 + 1.6 + 2.2, 0.95));
    text(g, 'BME280', 2.2, 5.6, 1.0);
  });
  root.add(board);

  const chip = partGroup('sensor', 'BME280 센서 칩', '보쉬의 2.5mm 금속 캔 센서로 온도·습도·기압을 한 번에 잽니다. 위쪽 작은 구멍으로 공기가 드나들며 내부 MEMS 소자가 값을 측정합니다.');
  chip.add(mesh(new THREE.BoxGeometry(2.5 * mm, 0.93 * mm, 2.5 * mm), M.tin, 2.4 * mm, PCB_T + 0.465 * mm, 2.4 * mm));
  const vent = mesh(new THREE.CylinderGeometry(0.22 * mm, 0.22 * mm, 0.05 * mm, 10), M.black, 1.75 * mm, PCB_T + 0.94 * mm, 1.75 * mm);
  vent.castShadow = false; chip.add(vent);
  root.add(chip);

  const hdr = partGroup('header', '핀 헤더 (4핀)', '2.54mm 간격의 수 핀 헤더입니다. 암-암 듀폰 점퍼선을 위에서 꽂아 보드의 GPIO 헤더와 연결합니다.');
  const tips = header(hdr, 4, 0, HZ, M); root.add(hdr);

  return finish(root, 'bme280', {
    title: 'BME280 온습도·기압 센서',
    desc: '온도, 습도, 기압을 측정하는 I2C 환경 센서 모듈입니다. 보드의 I2C 핀에 연결하면 주소 0x76으로 보이며, i2cdetect나 파이썬 라이브러리로 값을 읽을 수 있습니다.',
    bus: 'i2c', i2cAddr: 0x76,
    pins: pinList(['VIN', 'GND', 'SCL', 'SDA'], tips, { VIN: PIN_DESC.VCC33, GND: PIN_DESC.GND, SCL: PIN_DESC.SCL, SDA: PIN_DESC.SDA }),
    defaultWiring: { VIN: 1, GND: 9, SCL: 5, SDA: 3 },
  });
}

// ---------------------------------------------------------------- MPU6050 (GY-521, 21 x 16 mm)
function buildMpu6050() {
  const M = mats(); const root = new THREE.Group();
  const W = 21 * mm, D = 16 * mm, HZ = -D / 2 + 1.6 * mm;
  const names = ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT'];
  const board = partGroup('pcb', 'GY-521 기판', 'MPU-6050 칩과 3.3V 레귤레이터, 풀업 저항을 얹은 브레이크아웃 기판입니다. 실크 인쇄의 X·Y 화살표가 측정 축 방향을 알려 줍니다.');
  board.add(flatPcb(W, D, 0x1f4fa8, [{ x: -7.6 * mm, z: 5.4 * mm, r: 1.5 * mm }, { x: 7.6 * mm, z: 5.4 * mm, r: 1.5 * mm }], M));
  board.add(mesh(new THREE.BoxGeometry(2.9 * mm, 1.1 * mm, 1.5 * mm), M.chip, -6.2 * mm, PCB_T + 0.55 * mm, -1.6 * mm)); // regulator
  for (const [x, z, m] of [[-3.6, -2.6, M.cap], [3.6, -2.6, M.cap], [5.4, -1.2, M.res], [5.4, 0.6, M.res], [-3.8, 3.2, M.cap], [3.8, 3.2, M.res]])
    board.add(mesh(new THREE.BoxGeometry(1.6 * mm, 0.5 * mm, 0.85 * mm), m, x * mm, PCB_T + 0.25 * mm, z * mm));
  board.add(mesh(new THREE.BoxGeometry(1.6 * mm, 0.6 * mm, 0.8 * mm), std(0x9be36a, 0.3, 0, { transparent: true, opacity: 0.85 }), 8.2 * mm, PCB_T + 0.3 * mm, -2.8 * mm)); // power LED
  addFlatSilk(board, W, D, PCB_T, g => {
    names.forEach((t, i) => text(g, t, (i - 3.5) * 2.54, -8 + 1.6 + 2.2, 0.9));
    text(g, 'GY-521', 0, 6.6, 1.3);
    // axis arrows
    g.lineWidth = 0.2;
    g.beginPath(); g.moveTo(-9.4, 1.6); g.lineTo(-6.8, 1.6); g.moveTo(-7.5, 1.1); g.lineTo(-6.8, 1.6); g.lineTo(-7.5, 2.1); g.stroke();
    g.beginPath(); g.moveTo(-9.4, 1.6); g.lineTo(-9.4, -1.0); g.moveTo(-9.9, -0.3); g.lineTo(-9.4, -1.0); g.lineTo(-8.9, -0.3); g.stroke();
    text(g, 'X', -6.2, 1.65, 0.9); text(g, 'Y', -9.4, -1.6, 0.9);
  });
  root.add(board);

  const chip = partGroup('sensor', 'MPU-6050 칩', '3축 가속도계와 3축 자이로스코프가 한 칩에 들어 있는 6축 관성 센서(IMU)입니다. 기울기와 회전 속도를 재서 로봇의 자세를 계산하는 데 씁니다.');
  chip.add(mesh(new THREE.BoxGeometry(4 * mm, 0.9 * mm, 4 * mm), M.chip, 0, PCB_T + 0.45 * mm, 0.6 * mm));
  const dot = mesh(new THREE.CylinderGeometry(0.25 * mm, 0.25 * mm, 0.04 * mm, 10), M.white, -1.5 * mm, PCB_T + 0.91 * mm, -0.9 * mm);
  dot.castShadow = false; chip.add(dot);
  root.add(chip);

  const hdr = partGroup('header', '핀 헤더 (8핀)', '2.54mm 간격의 수 핀 헤더입니다. 보통 VCC, GND, SCL, SDA 네 핀만 연결하면 됩니다.');
  const tips = header(hdr, 8, 0, HZ, M); root.add(hdr);

  return finish(root, 'mpu6050', {
    title: 'MPU6050 6축 IMU 센서',
    desc: '가속도와 각속도를 측정하는 I2C 관성 센서 모듈(GY-521)입니다. 보드의 I2C 핀에 연결하면 주소 0x68로 보이며, 기울기·흔들림·회전을 읽어 자세 추정에 쓸 수 있습니다.',
    bus: 'i2c', i2cAddr: 0x68,
    pins: pinList(names, tips, {
      VCC: '전원 입력입니다. 모듈에 레귤레이터가 있어 3.3V~5V를 받습니다.',
      GND: PIN_DESC.GND, SCL: PIN_DESC.SCL, SDA: PIN_DESC.SDA,
      XDA: '보조 I2C 데이터 선입니다. 외부 지자기 센서를 달 때만 쓰며 보통 비워 둡니다.',
      XCL: '보조 I2C 클럭 선입니다. 외부 지자기 센서를 달 때만 쓰며 보통 비워 둡니다.',
      AD0: 'I2C 주소 선택 핀입니다. 비워 두거나 GND면 0x68, 3.3V에 연결하면 0x69가 됩니다.',
      INT: '인터럽트 출력입니다. 새 측정값이 준비되면 신호를 내보냅니다.',
    }),
    defaultWiring: { VCC: 17, GND: 20, SCL: 5, SDA: 3 },
  });
}

// ---------------------------------------------------------------- HC-SR04 (45 x 20 mm, upright)
function buildHcsr04() {
  const M = mats(); const root = new THREE.Group();
  const W = 45 * mm, HT = 20 * mm, Y0 = 2 * mm, CY = Y0 + HT / 2, TOP = Y0 + HT;
  const names = ['VCC', 'TRIG', 'ECHO', 'GND'];

  const stand = partGroup('stand', '아크릴 받침대', '센서 기판을 책상 위에 똑바로 세워 두는 받침대입니다. 초음파가 정면(+Z)으로 나가도록 방향을 잡아 줍니다.');
  const acrylic = new THREE.MeshPhysicalMaterial({ color: 0x9fd3ff, roughness: 0.12, transparent: true, opacity: 0.45, transmission: 0.0 });
  stand.add(mesh(new THREE.BoxGeometry(50 * mm, 3 * mm, 26 * mm), acrylic, 0, 1.5 * mm, 2 * mm));
  for (const sx of [-1, 1]) stand.add(mesh(new THREE.BoxGeometry(3 * mm, 12 * mm, 7 * mm), acrylic, sx * 19 * mm, 3 * mm + 6 * mm, -1.6 * mm - 3.5 * mm));
  root.add(stand);

  const board = partGroup('pcb', 'HC-SR04 기판', '초음파 송신기·수신기와 구동 회로가 올라간 45x20mm 기판입니다. 뒷면의 칩들이 40kHz 펄스를 만들고 돌아온 반사음을 증폭합니다.');
  {
    const s = new THREE.Shape();
    s.moveTo(-W / 2, Y0); s.lineTo(W / 2, Y0); s.lineTo(W / 2, TOP); s.lineTo(-W / 2, TOP); s.closePath();
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { const p = new THREE.Path(); p.absarc(sx * 21 * mm, CY + sy * 8.5 * mm, 0.9 * mm, 0, Math.PI * 2, true); s.holes.push(p); }
    board.add(mesh(new THREE.ExtrudeGeometry(s, { depth: PCB_T, bevelEnabled: false, curveSegments: 5 }), std(0x1f4fa8, 0.55, 0.05), 0, 0, -PCB_T));
    // crystal between the cans
    const xt = mesh(new RoundedBoxGeometry(10 * mm, 3.6 * mm, 3.2 * mm, 2, 1.4 * mm), M.tin, 0, Y0 + 3.4 * mm, 1.6 * mm);
    board.add(xt);
    // back side ICs
    for (const x of [-12, 0, 12]) board.add(mesh(new THREE.BoxGeometry(8.6 * mm, 3.9 * mm, 1.5 * mm), M.chip, x * mm, CY, -PCB_T - 0.75 * mm));
    const sp = silkPlane(W, HT, g => {
      text(g, 'HC-SR04', 0, 2.2, 1.9);
      text(g, 'T', -21.2, 0, 1.8); text(g, 'R', 21.2, 0, 1.8);
      ['Vcc', 'Trig', 'Echo', 'Gnd'].forEach((t, i) => { g.save(); g.translate((i - 1.5) * 2.54, -4.2); g.rotate(-Math.PI / 2); text(g, t, 0, 0, 1.05); g.restore(); });
    });
    if (sp) { sp.position.set(0, CY, 0.00004); board.add(sp); }
  }
  root.add(board);

  // transducer cans
  const canGeo = new THREE.CylinderGeometry(8 * mm, 8 * mm, 12 * mm, 28); canGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.TorusGeometry(7.2 * mm, 0.8 * mm, 8, 28);
  const meshGeo = new THREE.CircleGeometry(6.6 * mm, 24);
  const meshMat = std(0x3a3b3e, 0.85, 0.4);
  if (HAS_DOM) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.fillStyle = '#17181a'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#8d9093'; g.lineWidth = 1.6;
    for (let i = -128; i < 256; i += 9) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; meshMat.map = t; meshMat.color.set(0xffffff);
  }
  const canDefs = [
    { id: 'tx', x: -13 * mm, name: '초음파 송신기 (T)', desc: '40kHz 초음파를 내보내는 압전 스피커입니다. TRIG 핀에 10µs 펄스를 주면 초음파 8발을 쏩니다.' },
    { id: 'rx', x: 13 * mm, name: '초음파 수신기 (R)', desc: '물체에 맞고 돌아온 초음파를 듣는 압전 마이크입니다. 돌아오기까지 걸린 시간만큼 ECHO 핀이 HIGH로 유지됩니다.' },
  ];
  for (const d of canDefs) {
    const g = partGroup(d.id, d.name, d.desc);
    g.add(mesh(canGeo, M.tin, d.x, CY, 6 * mm));
    g.add(mesh(rimGeo, M.tin, d.x, CY, 12 * mm - 0.3 * mm));
    const f = mesh(meshGeo, meshMat, d.x, CY, 12 * mm + 0.05 * mm); f.castShadow = false; g.add(f);
    root.add(g);
  }

  // right-angle header at the top edge, pins bent upward
  const hdr = partGroup('header', '핀 헤더 (4핀)', 'VCC, TRIG, ECHO, GND 네 핀입니다. 암-암 듀폰 점퍼선을 위에서 꽂아 연결합니다.');
  const HY = TOP - 2.0 * mm, BEND_Z = 4.2 * mm, TIP_Y = HY + 7.5 * mm;
  hdr.add(mesh(new THREE.BoxGeometry(4 * PITCH, PITCH, PITCH), M.black, 0, HY, PITCH / 2));
  const tips = [];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * PITCH;
    hdr.add(mesh(new THREE.BoxGeometry(PIN_W, PIN_W, BEND_Z + PCB_T + 1.2 * mm), M.gold, x, HY, (BEND_Z - PCB_T - 1.2 * mm) / 2));
    hdr.add(mesh(new THREE.BoxGeometry(PIN_W, TIP_Y - HY + PIN_W / 2, PIN_W), M.gold, x, (TIP_Y + HY - PIN_W / 2) / 2, BEND_Z));
    tips.push([x, TIP_Y, BEND_Z]);
  }
  root.add(hdr);

  return finish(root, 'hcsr04', {
    title: 'HC-SR04 초음파 거리 센서',
    desc: '초음파를 쏘고 반사되어 돌아오는 시간을 재서 2cm~4m 거리를 측정하는 센서입니다. TRIG에 짧은 펄스를 주고 ECHO가 HIGH인 시간을 재면 거리(cm) = 시간(µs) / 58 로 계산됩니다.',
    bus: 'gpio',
    pins: pinList(names, tips, {
      VCC: PIN_DESC.VCC5,
      TRIG: '측정 시작 입력입니다. 10µs 이상 HIGH 펄스를 주면 초음파를 발사합니다.',
      ECHO: '측정 결과 출력입니다. 초음파가 돌아올 때까지 HIGH로 유지됩니다. 5V 신호이므로 3.3V 보드에는 분압 저항을 거쳐 연결해야 합니다.',
      GND: PIN_DESC.GND,
    }),
    defaultWiring: { VCC: 2, TRIG: 16, ECHO: 18, GND: 6 },
    sensorOrigin: [0, r5(CY), r5(12 * mm)],
    sensorDir: [0, 0, 1],
  });
}

// ---------------------------------------------------------------- LED + resistor on a 170-point mini breadboard
function buildLed() {
  const M = mats(); const root = new THREE.Group();
  const W = 45.7 * mm, D = 34.3 * mm, H = 9.4 * mm;
  const colX = i => (i - 8) * PITCH;
  const rowZ = [-13.97, -11.43, -8.89, -6.35, -3.81, 3.81, 6.35, 8.89, 11.43, 13.97].map(v => v * mm);

  const bb = partGroup('breadboard', '미니 브레드보드 (170홀)', '납땜 없이 부품을 꽂아 회로를 만드는 판입니다. 세로로 늘어선 구멍 5개가 안에서 서로 연결되어 있고, 가운데 홈을 경계로 위아래가 분리됩니다.');
  bb.add(mesh(new RoundedBoxGeometry(W, H, D, 2, 0.8 * mm), M.white, 0, H / 2, 0));
  const sp = silkPlane(W, D, g => {
    g.fillStyle = '#d9d9d4'; g.fillRect(-21.5, -1.5, 43, 3);            // centre channel
    g.fillStyle = '#2a2a2c';
    for (let i = 0; i < 17; i++) for (const z of rowZ) g.fillRect(colX(i) / mm - 0.55, z / mm - 0.55, 1.1, 1.1);
  }, 16);
  if (sp) { sp.rotation.x = -Math.PI / 2; sp.position.y = H + 0.00004; bb.add(sp); }
  root.add(bb);

  const SIG_COL = 4, MID_COL = 8, GND_COL = 9;
  // resistor
  const res = partGroup('resistor', '전류 제한 저항 (220Ω)', 'LED에 흐르는 전류를 약 5mA로 제한해 LED와 GPIO 핀을 보호합니다. 색띠(빨강-빨강-갈색)가 저항값 220Ω을 나타냅니다.');
  {
    const z = rowZ[2], x0 = colX(SIG_COL), x1 = colX(MID_COL), y = H + 2.0 * mm;
    const lead = mesh(new THREE.CylinderGeometry(0.28 * mm, 0.28 * mm, x1 - x0, 6), M.tin, (x0 + x1) / 2, y, z); lead.rotation.z = Math.PI / 2; res.add(lead);
    for (const x of [x0, x1]) res.add(mesh(new THREE.CylinderGeometry(0.28 * mm, 0.28 * mm, 2.0 * mm, 6), M.tin, x, H + 1.0 * mm, z));
    const body = mesh(new THREE.CapsuleGeometry(1.15 * mm, 4.0 * mm, 4, 12), std(0xd8c39a, 0.5), (x0 + x1) / 2, y, z); body.rotation.z = Math.PI / 2; res.add(body);
    const bands = [[-1.9, 0xc0392b], [-0.9, 0xc0392b], [0.1, 0x6b3e1d], [1.7, 0xc9a23a]];
    for (const [dx, col] of bands) { const b = mesh(new THREE.CylinderGeometry(1.2 * mm, 1.2 * mm, 0.55 * mm, 12), std(col, 0.5), (x0 + x1) / 2 + dx * mm, y, z); b.rotation.z = Math.PI / 2; b.castShadow = false; res.add(b); }
  }
  root.add(res);

  // 5 mm LED
  const ledPart = partGroup('led', '5mm 빨간색 LED', '전류가 흐르면 빛을 내는 발광 다이오드입니다. 긴 다리(+, 애노드)에서 짧은 다리(-, 캐소드) 방향으로만 전류가 흐르므로 방향을 맞춰 꽂아야 합니다.');
  const zL = rowZ[3], xA = colX(MID_COL), xK = colX(GND_COL), ledBase = H + 4.0 * mm;
  for (const x of [xA, xK]) ledPart.add(mesh(new THREE.BoxGeometry(0.5 * mm, 4.4 * mm, 0.5 * mm), M.tin, x, H + 2.2 * mm, zL));
  const prof = [[0, 0], [2.9, 0], [2.9, 1.0], [2.5, 1.0], [2.5, 6.1]];
  for (let i = 1; i <= 6; i++) { const a = i / 6 * Math.PI / 2; prof.push([2.5 * Math.cos(a), 6.1 + 2.5 * Math.sin(a)]); }
  const ledMat = new THREE.MeshPhysicalMaterial({ color: 0xd61f1f, roughness: 0.18, transparent: true, opacity: 0.82, emissive: 0xff2a1a, emissiveIntensity: 0 });
  const dome = mesh(new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0] * mm, p[1] * mm)), 20), ledMat, (xA + xK) / 2, ledBase, zL);
  dome.userData.onColor = 0xff2a1a;
  ledPart.add(dome);
  root.add(ledPart);

  // jumper posts (male pins stuck into the breadboard so a female Dupont plugs on from above)
  const posts = partGroup('posts', '점퍼 연결 핀', '브레드보드 구멍에 꽂아 둔 수 핀입니다. 듀폰 점퍼선을 위에서 꽂아 보드의 GPIO와 GND에 연결합니다.');
  const tips = [];
  for (const col of [SIG_COL, GND_COL]) {
    const x = colX(col), z = rowZ[0];
    posts.add(mesh(new THREE.BoxGeometry(PITCH, PITCH, PITCH), M.black, x, H + PITCH / 2, z));
    posts.add(mesh(new THREE.BoxGeometry(PIN_W, PITCH + PIN_ABOVE, PIN_W), M.gold, x, H + (PITCH + PIN_ABOVE) / 2, z));
    tips.push([x, H + PITCH + PIN_ABOVE, z]);
  }
  root.add(posts);

  const out = finish(root, 'led', {
    title: 'LED (브레드보드 회로)',
    desc: '미니 브레드보드에 빨간 LED와 220Ω 저항을 직렬로 꽂은 기본 출력 회로입니다. SIG를 GPIO 핀에, GND를 접지에 연결하고 GPIO를 HIGH로 만들면 LED가 켜집니다.',
    bus: 'gpio',
    pins: pinList(['SIG', 'GND'], tips, {
      SIG: '신호 입력입니다. 저항을 거쳐 LED의 +극으로 이어지며, GPIO 출력이 HIGH(3.3V)가 되면 LED가 켜집니다.',
      GND: PIN_DESC.GND,
    }),
    defaultWiring: { SIG: 11, GND: 14 },
  });
  out.userData.led = dome;
  return out;
}

// ---------------------------------------------------------------- push button module
function buildButton() {
  const M = mats(); const root = new THREE.Group();
  const W = 16 * mm, D = 26 * mm, HZ = -D / 2 + 1.6 * mm, SZ = 5.0 * mm;
  const names = ['VCC', 'OUT', 'GND'];
  const board = partGroup('pcb', '버튼 모듈 기판', '택트 스위치와 10kΩ 풀다운 저항이 올라간 기판입니다. 버튼을 누르지 않으면 OUT이 LOW, 누르면 HIGH가 되도록 배선되어 있습니다.');
  board.add(flatPcb(W, D, 0x8f1d1d, [{ x: -5.2 * mm, z: -6.6 * mm, r: 1.4 * mm }, { x: 5.2 * mm, z: -6.6 * mm, r: 1.4 * mm }], M));
  board.add(mesh(new THREE.BoxGeometry(1.6 * mm, 0.5 * mm, 0.85 * mm), M.res, 0, PCB_T + 0.25 * mm, -6.4 * mm));
  addFlatSilk(board, W, D, PCB_T, g => {
    names.forEach((t, i) => text(g, t, (i - 1) * 2.54 * 1.0, -13 + 1.6 + 2.3, 0.85));
    text(g, '10K', 0, -5.2, 0.8, 'normal');
    text(g, 'BUTTON', 0, 12.0, 1.1);
  });
  root.add(board);

  const sw = partGroup('switch', '택트 스위치 (12mm)', '누르고 있는 동안에만 접점이 붙는 푸시 버튼입니다. 누르면 VCC와 OUT이 이어져 GPIO 입력이 HIGH로 읽힙니다.');
  sw.add(mesh(new THREE.BoxGeometry(12 * mm, 3.4 * mm, 12 * mm), M.black, 0, PCB_T + 1.7 * mm, SZ));
  sw.add(mesh(new THREE.BoxGeometry(11.6 * mm, 0.3 * mm, 11.6 * mm), M.tin, 0, PCB_T + 3.5 * mm, SZ));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) sw.add(mesh(new THREE.BoxGeometry(0.4 * mm, 2.2 * mm, 1.0 * mm), M.tin, sx * 6.2 * mm, PCB_T + 1.1 * mm, SZ + sz * 2.5 * mm));
  sw.add(mesh(new THREE.CylinderGeometry(3.4 * mm, 3.4 * mm, 1.2 * mm, 20), M.black, 0, PCB_T + 4.2 * mm, SZ));
  const capGeo = new THREE.CylinderGeometry(5.6 * mm, 5.9 * mm, 4.4 * mm, 28);
  const cap = mesh(capGeo, std(0x2f7fe0, 0.45), 0, PCB_T + 4.6 * mm + 2.2 * mm, SZ);
  cap.userData.restY = cap.position.y; cap.userData.travel = 0.0006;
  sw.add(cap);
  root.add(sw);

  const hdr = partGroup('header', '핀 헤더 (3핀)', 'VCC, OUT, GND 세 핀입니다. 암-암 듀폰 점퍼선을 위에서 꽂아 연결합니다.');
  const tips = header(hdr, 3, 0, HZ, M); root.add(hdr);

  const out = finish(root, 'button', {
    title: '푸시 버튼 모듈',
    desc: '누르면 HIGH 신호를 내보내는 입력용 버튼 모듈입니다. OUT을 GPIO 입력 핀에 연결하면 프로그램에서 버튼이 눌렸는지 읽거나 인터럽트로 감지할 수 있습니다.',
    bus: 'gpio',
    pins: pinList(names, tips, {
      VCC: PIN_DESC.VCC33,
      OUT: '버튼 상태 출력입니다. 누르면 HIGH(3.3V), 떼면 풀다운 저항 때문에 LOW가 됩니다.',
      GND: PIN_DESC.GND,
    }),
    defaultWiring: { VCC: 17, OUT: 13, GND: 25 },
  });
  out.userData.button = cap;
  return out;
}

// ---------------------------------------------------------------- SG90 micro servo
function buildServo() {
  const M = mats(); const root = new THREE.Group();
  const L = 22.2 * mm, Wd = 11.8 * mm, HB = 22.7 * mm;       // body
  const SHAFT_X = L / 2 - Wd / 2;                            // output shaft axis
  const blue = new THREE.MeshPhysicalMaterial({ color: 0x1f5fd0, roughness: 0.25, transparent: true, opacity: 0.9 });

  const body = partGroup('body', '서보 본체', 'DC 모터, 감속 기어, 위치 센서(가변저항), 제어 회로가 들어 있는 케이스입니다. 양쪽 날개의 구멍에 나사를 박아 고정합니다.');
  body.add(mesh(new RoundedBoxGeometry(L, HB, Wd, 2, 0.6 * mm), blue, 0, HB / 2, 0));
  {
    const s = new THREE.Shape();
    const a = 16.1 * mm, b = Wd / 2;
    s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
    for (const sx of [-1, 1]) { const p = new THREE.Path(); p.absarc(sx * 13.9 * mm, 0, 1.1 * mm, 0, Math.PI * 2, true); s.holes.push(p); }
    const fg = new THREE.ExtrudeGeometry(s, { depth: 2.5 * mm, bevelEnabled: false, curveSegments: 6 });
    fg.rotateX(-Math.PI / 2);
    body.add(mesh(fg, blue, 0, 15.9 * mm, 0));
  }
  body.add(mesh(new THREE.CylinderGeometry(Wd / 2, Wd / 2, 4.0 * mm, 24), blue, SHAFT_X, HB + 2.0 * mm, 0));
  body.add(mesh(new THREE.CylinderGeometry(2.8 * mm, 2.8 * mm, 4.0 * mm, 16), blue, SHAFT_X - 7.2 * mm, HB + 2.0 * mm, 0));
  const sticker = silkPlane(18 * mm, 10 * mm, g => {
    g.fillStyle = '#f2f2f2'; g.fillRect(-9, -5, 18, 10);
    g.fillStyle = '#1a3f9a'; text(g, 'SG90', 0, -1.6, 3.6);
    g.fillStyle = '#333'; text(g, 'Micro Servo 9g', 0, 2.4, 1.7, 'normal');
  });
  if (sticker) { sticker.material.transparent = false; sticker.material.depthWrite = true; sticker.position.set(0, 8.2 * mm, Wd / 2 + 0.00005); body.add(sticker); }
  root.add(body);

  const shaft = partGroup('shaft', '출력축', '기어로 감속된 회전이 나오는 톱니 모양 축입니다. 약 180도 범위에서 명령받은 각도로 돌아가 그 자리를 유지합니다.');
  shaft.add(mesh(new THREE.CylinderGeometry(2.35 * mm, 2.35 * mm, 3.2 * mm, 16), M.white, SHAFT_X, HB + 4.0 * mm + 1.6 * mm, 0));
  root.add(shaft);

  // horn: rotates about Y at the shaft axis
  const horn = partGroup('horn', '서보 혼', '출력축에 끼우는 팔입니다. 구멍에 링크나 부품을 연결해 서보의 회전을 기구로 전달합니다.');
  horn.position.set(SHAFT_X, HB + 4.0 * mm + 1.2 * mm, 0);
  const hornMat = M.white;
  horn.add(mesh(new THREE.CylinderGeometry(3.5 * mm, 3.5 * mm, 3.6 * mm, 20), hornMat, 0, 1.8 * mm, 0));
  {
    const s = new THREE.Shape();
    const len = 14.5 * mm, w0 = 2.9 * mm, w1 = 1.9 * mm;
    s.moveTo(0, -w0); s.lineTo(len, -w1); s.absarc(len, 0, w1, -Math.PI / 2, Math.PI / 2, false); s.lineTo(0, w0); s.closePath();
    for (let i = 0; i < 5; i++) { const p = new THREE.Path(); p.absarc(5.2 * mm + i * 2.2 * mm, 0, 0.5 * mm, 0, Math.PI * 2, true); s.holes.push(p); }
    const ag = new THREE.ExtrudeGeometry(s, { depth: 1.4 * mm, bevelEnabled: false, curveSegments: 6 });
    ag.rotateX(-Math.PI / 2);
    horn.add(mesh(ag, hornMat, 0, 2.2 * mm, 0));
  }
  horn.add(mesh(new THREE.CylinderGeometry(1.3 * mm, 1.3 * mm, 0.6 * mm, 12), M.tin, 0, 3.6 * mm + 0.3 * mm, 0));
  horn.rotation.y = Math.PI;        // arm rests pointing back over the body
  root.add(horn);

  // lead stub (3 wires) — the app draws the rest of the cable
  const lead = partGroup('lead', '서보 리드선 (3선)', '갈색은 GND, 빨간색은 5V 전원, 주황색은 PWM 신호선입니다. 끝에 3핀 듀폰 커넥터가 달려 있습니다.');
  const EXIT_X = L / 2, EXIT_Y = 2.4 * mm, STUB = 4 * mm;
  const wireDefs = [['GND', 0x6b3e1d, -1.27], ['VCC', 0xd02020, 0], ['SIG', 0xf08a1c, 1.27]];
  const tips = [];
  for (const [, col, dz] of wireDefs) {
    const w = mesh(new THREE.CylinderGeometry(0.55 * mm, 0.55 * mm, STUB, 8), std(col, 0.6), EXIT_X + STUB / 2, EXIT_Y, dz * mm);
    w.rotation.z = Math.PI / 2; lead.add(w);
    tips.push([EXIT_X + STUB, EXIT_Y, dz * mm]);
  }
  root.add(lead);

  const out = finish(root, 'servo_sg90', {
    title: 'SG90 마이크로 서보',
    desc: 'PWM 신호의 펄스 폭(약 0.5~2.5ms, 50Hz)에 따라 0~180도 사이의 각도로 움직이는 소형 서보 모터입니다. 신호선을 PWM 핀에 연결하고 듀티를 바꾸면 혼이 해당 각도로 돌아갑니다.',
    bus: 'pwm',
    pins: pinList(['GND', 'VCC', 'SIG'], tips, {
      GND: '갈색 선, 접지입니다. 보드의 GND 핀에 연결합니다.',
      VCC: '빨간색 선, 모터 전원(5V)입니다. 보드의 5V 핀에 연결합니다.',
      SIG: '주황색 선, PWM 제어 신호입니다. 50Hz 주기에서 펄스 폭이 목표 각도를 정합니다.',
    }),
    defaultWiring: { VCC: 4, GND: 34, SIG: 32 },
    cables: [{ id: 'lead', plugType: 'dupont', origin: [r5(EXIT_X + STUB), r5(EXIT_Y), 0], length: 0.25 }],
  });
  out.userData.horn = horn;
  out.userData.hornAxis = [0, 1, 0];
  return out;
}

// ---------------------------------------------------------------- 0.96" SSD1306 OLED
function buildOled() {
  const M = mats(); const root = new THREE.Group();
  const W = 27.3 * mm, D = 27.8 * mm, HZ = -D / 2 + 1.5 * mm;
  const GW = 26.7 * mm, GD = 19.3 * mm, GT = 1.45 * mm, GZ = 0.7 * mm;       // glass
  const AW = 21.74 * mm, AD = 10.86 * mm, AZ = GZ - 2.1 * mm;               // active area
  const names = ['GND', 'VCC', 'SCL', 'SDA'];
  const holes = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) holes.push({ x: sx * 11.6 * mm, z: sz * 11.9 * mm, r: 1.0 * mm });

  const board = partGroup('pcb', 'OLED 모듈 기판', '디스플레이 유리와 SSD1306 구동에 필요한 승압 회로, I2C 풀업 저항이 올라간 기판입니다.');
  board.add(flatPcb(W, D, 0x1b3f8f, holes, M));
  // flex tail folding under the glass at the front edge
  board.add(mesh(new THREE.BoxGeometry(12 * mm, 0.15 * mm, 3.2 * mm), std(0xb7772a, 0.45, 0.2), 0, PCB_T + 0.08 * mm, GZ + GD / 2 + 1.5 * mm));
  addFlatSilk(board, W, D, PCB_T, g => {
    names.forEach((t, i) => text(g, t, (i - 1.5) * 2.54, -13.9 + 1.5 + 2.15, 0.85));
  });
  root.add(board);

  const disp = partGroup('display', 'OLED 디스플레이 (128x64)', '화소 하나하나가 스스로 빛을 내는 0.96인치 단색 OLED 패널입니다. 유리 안쪽의 SSD1306 컨트롤러가 I2C로 받은 화면 데이터를 128x64 화소에 표시합니다.');
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x08090b, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });
  disp.add(mesh(new THREE.BoxGeometry(GW, GT, GD), glassMat, 0, PCB_T + GT / 2, GZ));
  const screenGeo = new THREE.PlaneGeometry(AW, AD);
  screenGeo.rotateX(-Math.PI / 2);                       // faces +Y, texture top toward -Z
  const screen = new THREE.Mesh(screenGeo, new THREE.MeshBasicMaterial({ color: 0x05070a }));
  screen.position.set(0, PCB_T + GT + 0.00003, AZ);
  screen.name = 'screen';
  disp.add(screen);
  root.add(disp);

  const hdr = partGroup('header', '핀 헤더 (4핀)', 'GND, VCC, SCL, SDA 네 핀입니다. 암-암 듀폰 점퍼선을 위에서 꽂아 보드의 I2C 핀과 연결합니다.');
  const tips = header(hdr, 4, 0, HZ, M); root.add(hdr);

  const out = finish(root, 'oled_ssd1306', {
    title: '0.96인치 OLED (SSD1306)',
    desc: '128x64 화소의 작은 I2C 단색 디스플레이입니다. 보드의 I2C 핀에 연결하면 주소 0x3C로 보이며, 프로그램에서 글자나 그림을 그려 센서 값이나 상태를 표시할 수 있습니다.',
    bus: 'i2c', i2cAddr: 0x3C,
    pins: pinList(names, tips, { GND: PIN_DESC.GND, VCC: PIN_DESC.VCC33, SCL: PIN_DESC.SCL, SDA: PIN_DESC.SDA }),
    defaultWiring: { VCC: 1, GND: 6, SCL: 28, SDA: 27 },
    resolution: { w: 128, h: 64 },
  });
  out.userData.screen = screen;
  return out;
}

const BUILDERS = {
  bme280: buildBme280,
  mpu6050: buildMpu6050,
  hcsr04: buildHcsr04,
  led: buildLed,
  button: buildButton,
  servo_sg90: buildServo,
  oled_ssd1306: buildOled,
};

export function buildSensor(type) {
  const fn = BUILDERS[type];
  if (!fn) throw new Error(`unknown sensor type: ${type} (expected one of ${SENSOR_TYPES.join(', ')})`);
  return fn();
}

// Korean display info per type without building geometry.
export const SENSOR_INFO = {
  bme280: { name: 'BME280 온습도·기압 센서', bus: 'i2c' },
  mpu6050: { name: 'MPU6050 6축 IMU 센서', bus: 'i2c' },
  hcsr04: { name: 'HC-SR04 초음파 거리 센서', bus: 'gpio' },
  led: { name: 'LED (브레드보드 회로)', bus: 'gpio' },
  button: { name: '푸시 버튼 모듈', bus: 'gpio' },
  servo_sg90: { name: 'SG90 마이크로 서보', bus: 'pwm' },
  oled_ssd1306: { name: '0.96인치 OLED (SSD1306)', bus: 'i2c' },
};
