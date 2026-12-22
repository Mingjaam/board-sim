// 5-port unmanaged gigabit desktop switch (TP-Link TL-SG105 class metal case).
// Units: metres, Y up, LED side toward +Z, ports on the rear (-Z). Lowest point y = 0.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const HAS_DOM = typeof document !== 'undefined';
const mm = 0.001;

const W = 0.100, D = 0.098, H = 0.025;     // TL-SG105: 99.8 x 98 x 25 mm
const FOOT = 0.0015;
const BODY_H = H - FOOT;
const BODY_CY = FOOT + BODY_H / 2;
const REAR_Z = -D / 2, FRONT_Z = D / 2;
const CORNER_R = 0.0015;
const JACK_DEPTH = 0.013;
const PORT_CY = 0.0112;
const PITCH = 0.014;                       // ganged RJ45 pitch
const RJ = { w: 11.9 * mm, h: 8.5 * mm, n1w: 6.4 * mm, n1h: 1.7 * mm, n2w: 3.6 * mm, n2h: 1.4 * mm, wall: 1.3 * mm };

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
function roundedRectShape(w, h, r, cx = 0, cy = 0) {
  const s = new THREE.Shape();
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, y1 - r); s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, y1); s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + r); s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
function rectPath(cx, cy, w, h, Cls = THREE.Path) {
  const p = new Cls();
  p.moveTo(cx - w / 2, cy - h / 2); p.lineTo(cx + w / 2, cy - h / 2);
  p.lineTo(cx + w / 2, cy + h / 2); p.lineTo(cx - w / 2, cy + h / 2); p.closePath();
  return p;
}
// T-shaped RJ45 opening, latch notch toward +Y. (cx, cy) = centre of the main rectangle.
function rj45Path(cx, cy) {
  const p = new THREE.Path();
  const a = RJ.w / 2, b = RJ.h / 2, n1 = RJ.n1w / 2, n2 = RJ.n2w / 2;
  p.moveTo(cx - a, cy - b); p.lineTo(cx + a, cy - b); p.lineTo(cx + a, cy + b);
  p.lineTo(cx + n1, cy + b); p.lineTo(cx + n1, cy + b + RJ.n1h);
  p.lineTo(cx + n2, cy + b + RJ.n1h); p.lineTo(cx + n2, cy + b + RJ.n1h + RJ.n2h);
  p.lineTo(cx - n2, cy + b + RJ.n1h + RJ.n2h); p.lineTo(cx - n2, cy + b + RJ.n1h);
  p.lineTo(cx - n1, cy + b + RJ.n1h); p.lineTo(cx - n1, cy + b); p.lineTo(cx - a, cy + b);
  p.closePath();
  return p;
}
function label(text, w, h, { color = '#dfe6ee', weight = '600', fill = 0.72 } = {}) {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas');
  c.height = 96; c.width = Math.max(8, Math.round(96 * w / h));
  const g = c.getContext('2d');
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  let px = c.height * fill;
  g.font = `${weight} ${px}px Arial, Helvetica, sans-serif`;
  const tw = g.measureText(text).width;
  if (tw > c.width * 0.96) { px *= c.width * 0.96 / tw; g.font = `${weight} ${px}px Arial, Helvetica, sans-serif`; }
  g.fillText(text, c.width / 2, c.height / 2 + px * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.8, depthWrite: false }));
  m.receiveShadow = false; m.castShadow = false;
  return m;
}

export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'ethernet_switch';

  const M = {
    shell: new THREE.MeshStandardMaterial({ color: 0x2c4a66, roughness: 0.42, metalness: 0.75 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.7 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.95 }),
    shield: new THREE.MeshStandardMaterial({ color: 0xbfc4c9, roughness: 0.35, metalness: 1.0 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9b24a, roughness: 0.3, metalness: 1.0 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.3, metalness: 1.0 }),
  };

  // rear layout (seen from behind: p1 on the left = +x ... p5, then DC on the right)
  const portX = n => 0.036 - (n - 1) * PITCH;
  const gangCx = (portX(1) + portX(5)) / 2;
  const gangW = 4 * PITCH + RJ.w + 2 * RJ.wall;
  const gangH = RJ.h + RJ.n1h + RJ.n2h + 1.9 * mm;
  const gangCy = PORT_CY - RJ.h / 2 - 1.0 * mm + gangH / 2;
  const DC_X = -0.0395, DC_SIZE = 9 * mm, DC_DEPTH = 0.010;

  // ---- case ----
  const shell = partGroup('case', '금속 케이스', '스위치 기판을 감싸는 강철 케이스입니다. 열을 밖으로 내보내고 전자파 간섭을 막아 주며, 팬이 없어 소음이 없습니다.');
  root.add(shell);
  const bodyBackZ = REAR_Z + JACK_DEPTH;
  const bodyDepth = FRONT_Z - bodyBackZ;
  shell.add(mesh(new RoundedBoxGeometry(W, BODY_H, bodyDepth, 2, CORNER_R), M.shell, 0, BODY_CY, bodyBackZ + bodyDepth / 2));
  const collarShape = roundedRectShape(W + 0.0002, BODY_H + 0.0002, CORNER_R, 0, BODY_CY);
  collarShape.holes.push(rectPath(gangCx, gangCy, gangW, gangH));
  collarShape.holes.push(rectPath(DC_X, PORT_CY, DC_SIZE, DC_SIZE));
  shell.add(mesh(new THREE.ExtrudeGeometry(collarShape, { depth: 0.020, bevelEnabled: false, curveSegments: 4 }), M.shell, 0, 0, REAR_Z));
  const footGeo = new THREE.CylinderGeometry(0.004, 0.004, FOOT + 0.0004, 14);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) shell.add(mesh(footGeo, M.rubber, sx * 0.038, (FOOT + 0.0004) / 2, sz * 0.037));
  // top marking
  const topL = label('5-Port Gigabit Desktop Switch', 0.060, 0.0045, { color: '#c9d6e2', weight: '500' });
  if (topL) { topL.rotation.x = -Math.PI / 2; topL.position.set(0, H + 0.0001, 0.030); shell.add(topL); }
  const logo = label('NETLAB', 0.030, 0.007, { color: '#dbe6f0', weight: '700' });
  if (logo) { logo.rotation.x = -Math.PI / 2; logo.position.set(-0.028, H + 0.0001, -0.030); shell.add(logo); }

  // ---- front LEDs ----
  const leds = [];
  const ledGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 0.0012, 12); ledGeo.rotateX(Math.PI / 2);
  const LED_Y = 0.0145;
  const ledDefs = [
    { id: 'power', x: -0.036, text: 'Power', name: '전원 LED', desc: '어댑터 전원이 들어오면 켜지는 표시등입니다.' },
    ...[1, 2, 3, 4, 5].map(n => ({ id: 'p' + n, x: 0.002 + (n - 1) * 0.008, text: String(n), name: `포트 ${n} 링크 LED`,
      desc: `${n}번 포트에 기기가 연결되면 켜지고, 데이터가 오갈 때 깜빡입니다.` })),
  ];
  for (const d of ledDefs) {
    const g = partGroup('led-' + d.id, d.name, d.desc);
    const mat = new THREE.MeshStandardMaterial({ color: 0x24402c, roughness: 0.35, emissive: 0x35ff6a, emissiveIntensity: 0 });
    const led = mesh(ledGeo, mat, d.x, LED_Y, FRONT_Z + 0.0003);
    led.castShadow = false; led.userData.ledId = d.id; led.userData.onColor = 0x35ff6a;
    g.add(led);
    const l = label(d.text, d.id === 'power' ? 0.010 : 0.005, 0.0032);
    if (l) { l.position.set(d.x, LED_Y - 0.0042, FRONT_Z + 0.0001); g.add(l); }
    root.add(g); leds.push(led);
  }
  const la = label('Link/Act', 0.012, 0.0030, { color: '#b9c7d4', weight: '500' });
  if (la) { la.position.set(0.018, LED_Y + 0.0042, FRONT_Z + 0.0001); root.add(la); }

  // ---- ganged RJ45 jacks ----
  const ports = [];
  {
    const shp = rectPath(gangCx, gangCy, gangW, gangH, THREE.Shape);
    for (let n = 1; n <= 5; n++) shp.holes.push(rj45Path(portX(n), PORT_CY));
    // black plastic jack body with a thin metal shield face
    const gang = mesh(new THREE.ExtrudeGeometry(shp, { depth: JACK_DEPTH - 0.0004, bevelEnabled: false }), M.dark, 0, 0, REAR_Z + 0.0001);
    const face = mesh(new THREE.ExtrudeGeometry(shp, { depth: 0.0004, bevelEnabled: false }), M.shield, 0, 0, REAR_Z - 0.0003);
    const back = mesh(new THREE.BoxGeometry(gangW, gangH, 0.0006), M.dark, gangCx, gangCy, REAR_Z + JACK_DEPTH - 0.0003);
    const gangPart = partGroup('rj45-block', 'RJ45 5포트 블록', '기가비트 이더넷 잭 5개가 한 덩어리로 묶인 금속 차폐 커넥터입니다. 어느 포트에 꽂아도 동일하게 동작합니다.');
    gangPart.add(gang, face, back); root.add(gangPart);
    const contacts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45 * mm, 0.3 * mm, 9 * mm), M.gold, 40);
    contacts.castShadow = false; contacts.receiveShadow = true;
    const tmp = new THREE.Matrix4();
    for (let n = 1; n <= 5; n++) {
      const x = portX(n);
      const desc = `기가비트 이더넷(RJ45) 포트 ${n}번입니다. 랜 케이블로 보드, PC, 공유기를 연결하면 스위치가 MAC 주소를 학습해 목적지 포트로만 프레임을 전달합니다.`;
      for (let i = 0; i < 8; i++) {
        tmp.makeTranslation(x + (i - 3.5) * 1.02 * mm, PORT_CY - RJ.h / 2 + 0.5 * mm, REAR_Z + 0.003 + 4.5 * mm);
        contacts.setMatrixAt((n - 1) * 8 + i, tmp);
      }
      // invisible-ish hover target for the individual port (thin dark plate at the cavity back)
      const g = partGroup('port-p' + n, `이더넷 포트 ${n}`, desc);
      g.add(mesh(new THREE.BoxGeometry(RJ.w, RJ.h, 0.0004), M.dark, x, PORT_CY, REAR_Z + JACK_DEPTH - 0.0008));
      const l = label(String(n), 0.004, 0.0026, { color: '#dfe6ee', weight: '700' });
      if (l) { l.rotation.y = Math.PI; l.position.set(x, 0.0222, REAR_Z - 0.0001); g.add(l); }
      root.add(g);
      ports.push({ id: 'p' + n, type: 'rj45', label: '포트 ' + n, desc, pos: [x, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
    }
    contacts.instanceMatrix.needsUpdate = true;
    gangPart.add(contacts);
  }

  // ---- DC jack ----
  {
    const desc = '전원 어댑터의 배럴 플러그를 꽂는 DC 입력 잭입니다. 5V 0.6A 정도의 작은 전력으로 동작합니다.';
    const g = partGroup('port-dc', 'DC 전원 잭', desc);
    const shp = rectPath(DC_X, PORT_CY, DC_SIZE, DC_SIZE, THREE.Shape);
    const hole = new THREE.Path(); hole.absarc(DC_X, PORT_CY, 3.2 * mm, 0, Math.PI * 2, true);
    shp.holes.push(hole);
    g.add(mesh(new THREE.ExtrudeGeometry(shp, { depth: DC_DEPTH, bevelEnabled: false, curveSegments: 10 }), M.dark, 0, 0, REAR_Z - 0.0003));
    g.add(mesh(new THREE.BoxGeometry(DC_SIZE, DC_SIZE, 0.0006), M.dark, DC_X, PORT_CY, REAR_Z + DC_DEPTH - 0.0003));
    const pin = mesh(new THREE.CylinderGeometry(1.0 * mm, 1.0 * mm, 8.5 * mm, 10), M.steel, DC_X, PORT_CY, REAR_Z + DC_DEPTH - 0.0003 - 4.25 * mm);
    pin.rotation.x = Math.PI / 2; g.add(pin);
    const l = label('DC 5V', 0.009, 0.0026, { color: '#dfe6ee', weight: '700' });
    if (l) { l.rotation.y = Math.PI; l.position.set(DC_X, 0.0222, REAR_Z - 0.0001); g.add(l); }
    root.add(g);
    ports.push({ id: 'dc', type: 'dc-barrel', label: 'DC 5V 전원', desc, pos: [DC_X, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
  }

  Object.assign(root.userData, {
    kind: 'peripheral',
    peripheralType: 'ethernet_switch',
    title: '5포트 기가비트 스위치',
    desc: '설정 없이 꽂기만 하면 되는 5포트 기가비트 이더넷 스위치입니다. 랜 포트가 모자랄 때 여러 보드와 PC, 공유기를 한 네트워크로 묶어 주며, 공유기에 연결하면 그 아래의 모든 기기가 같은 내부망을 씁니다.',
    part: { id: 'ethernet_switch', name: '이더넷 스위치', desc: '여러 유선 기기를 하나의 네트워크로 이어 주는 장치입니다. 받은 프레임을 목적지 기기가 연결된 포트로만 전달합니다.' },
    size: { x: W, y: H, z: D },
    cables: [],
    ports,
    leds,
  });
  return root;
}

export default build;
