// Home Wi-Fi router (AC1200-class, 4 external antennas).
// Units: metres, Y up, front (LED side) toward +Z, ports on the rear (-Z). Lowest point y = 0.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const HAS_DOM = typeof document !== 'undefined';
const mm = 0.001;

// ---- dimensions -----------------------------------------------------------
const W = 0.240, D = 0.150, H = 0.035;     // body incl. feet
const FOOT = 0.002;
const BODY_H = H - FOOT;
const BODY_CY = FOOT + BODY_H / 2;
const REAR_Z = -D / 2;
const CORNER_R = 0.006;
const JACK_DEPTH = 0.013;                  // RJ45 cavity depth
const PORT_CY = 0.0155;                    // centre of the RJ45 main opening
// RJ45 (8P8C) jack opening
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
// outer rectangle of one RJ45 jack housing: {cx, cy, w, h}
function rj45Housing(cx, cy) {
  const hTot = RJ.h + RJ.n1h + RJ.n2h + 1.0 * mm + 0.9 * mm;
  const y0 = cy - RJ.h / 2 - 1.0 * mm;
  return { cx, cy: y0 + hTot / 2, w: RJ.w + 2 * RJ.wall, h: hTot };
}
// text label on a transparent plane (skipped in Node)
function label(text, w, h, { color = '#30343a', weight = '600', fill = 0.72 } = {}) {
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
function addRearLabel(parent, text, x, y, w, h, opts) {
  const l = label(text, w, h, opts);
  if (!l) return;
  l.rotation.y = Math.PI; l.position.set(x, y, REAR_Z - 0.00012);
  parent.add(l);
}
function addTopLabel(parent, text, x, z, w, h, opts) {
  const l = label(text, w, h, opts);
  if (!l) return;
  l.rotation.x = -Math.PI / 2; l.position.set(x, H + 0.00075, z);
  parent.add(l);
}

export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'router';

  const M = {
    shell: new THREE.MeshStandardMaterial({ color: 0xeceef0, roughness: 0.55, metalness: 0.0 }),
    gloss: new THREE.MeshPhysicalMaterial({ color: 0x0b0c0e, roughness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.1 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.7 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.95 }),
    lan: new THREE.MeshStandardMaterial({ color: 0xe9b90c, roughness: 0.5 }),
    wan: new THREE.MeshStandardMaterial({ color: 0x1d6fd6, roughness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9b24a, roughness: 0.3, metalness: 1.0 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.3, metalness: 1.0 }),
    antenna: new THREE.MeshStandardMaterial({ color: 0xe6e8ea, roughness: 0.6 }),
    vent: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.9 }),
  };

  // ---- port layout on the rear face (x positions; seen from behind, +x is on the left) ----
  const portDefs = [
    { id: 'wan', x: 0.026, mat: M.wan, text: 'WAN', label: 'WAN (인터넷)', name: 'WAN 포트',
      desc: '통신사 모뎀이나 벽면 랜 단자에서 오는 인터넷 회선을 꽂는 RJ45 포트입니다. 공유기는 이 회선 하나를 LAN 포트와 Wi-Fi로 나눠 줍니다.' },
    ...[1, 2, 3, 4].map(n => ({
      id: 'lan' + n, x: 0.006 - (n - 1) * 0.016, mat: M.lan, text: 'LAN' + n, label: 'LAN ' + n, name: `LAN ${n} 포트`,
      desc: `보드나 PC를 유선으로 연결하는 기가비트 이더넷(RJ45) 포트 ${n}번입니다. 여기에 꽂은 기기는 DHCP로 IP 주소를 받아 같은 내부망에 들어옵니다.`,
    })),
  ];
  const DC_X = 0.062, DC_SIZE = 9 * mm, DC_DEPTH = 0.010;

  // ---- shell ----
  const shell = partGroup('shell', '공유기 본체', '무선 공유기의 플라스틱 케이스입니다. 안에는 CPU, 이더넷 스위치 칩, 2.4GHz/5GHz 무선 칩이 들어 있어 유선·무선 기기를 하나의 네트워크로 묶어 줍니다.');
  root.add(shell);
  const bodyBackZ = REAR_Z + JACK_DEPTH;
  const bodyDepth = D / 2 - bodyBackZ;
  shell.add(mesh(new RoundedBoxGeometry(W, BODY_H, bodyDepth, 4, CORNER_R), M.shell, 0, BODY_CY, bodyBackZ + bodyDepth / 2));

  // rear collar with real cut-outs for the jacks
  const collarShape = roundedRectShape(W + 0.0003, BODY_H + 0.0003, CORNER_R, 0, BODY_CY);
  for (const p of portDefs) { const h = rj45Housing(p.x, PORT_CY); collarShape.holes.push(rectPath(h.cx, h.cy, h.w, h.h)); }
  collarShape.holes.push(rectPath(DC_X, PORT_CY, DC_SIZE, DC_SIZE));
  const collar = mesh(new THREE.ExtrudeGeometry(collarShape, { depth: 0.025, bevelEnabled: false, curveSegments: 6 }), M.shell, 0, 0, REAR_Z);
  shell.add(collar);

  // vent slots on the top (rear half)
  const ventGeo = new THREE.BoxGeometry(0.030, 0.0004, 0.0016);
  for (let c = 0; c < 2; c++) for (let i = 0; i < 9; i++) {
    const v = mesh(ventGeo, M.vent, (c ? 1 : -1) * 0.060, H + 0.0001, -0.045 + i * 0.006);
    v.castShadow = false; shell.add(v);
  }
  // rubber feet
  const footGeo = new THREE.CylinderGeometry(0.006, 0.006, FOOT + 0.0005, 16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) shell.add(mesh(footGeo, M.rubber, sx * 0.098, (FOOT + 0.0005) / 2, sz * 0.055));
  addTopLabel(shell, 'NETLAB', -0.0, 0.0, 0.060, 0.012, { color: '#9aa0a6', weight: '700' });
  addTopLabel(shell, 'AC1200 Dual Band Wi-Fi Router', 0.0, 0.011, 0.070, 0.0045, { color: '#a4a9ae', weight: '400' });

  // ---- LED strip (top, front edge) ----
  const strip = partGroup('led-strip', '상태 표시창', '공유기의 동작 상태를 알려 주는 LED들이 모여 있는 창입니다. 전원, 인터넷, 무선, 각 LAN 포트의 연결 여부를 한눈에 볼 수 있습니다.');
  root.add(strip);
  const STRIP_Z = 0.054;
  strip.add(mesh(new RoundedBoxGeometry(0.130, 0.0012, 0.015, 2, 0.0005), M.gloss, 0, H + 0.00005, STRIP_Z));
  const ledDefs = [
    { id: 'power', text: 'PWR', name: '전원 LED', desc: '어댑터에서 전원이 들어오면 켜지는 표시등입니다.' },
    { id: 'internet', text: 'WAN', name: '인터넷 LED', desc: 'WAN 포트로 인터넷 회선이 연결되어 있으면 켜지고, 데이터가 오갈 때 깜빡입니다.' },
    { id: 'wifi24', text: '2.4G', name: '2.4GHz Wi-Fi LED', desc: '2.4GHz 무선랜이 켜져 있음을 나타냅니다. 속도는 느리지만 벽을 잘 통과하고 멀리 갑니다.' },
    { id: 'wifi5', text: '5G', name: '5GHz Wi-Fi LED', desc: '5GHz 무선랜이 켜져 있음을 나타냅니다. 빠르지만 도달 거리가 짧습니다.' },
    ...[1, 2, 3, 4].map(n => ({ id: 'lan' + n, text: String(n), name: `LAN ${n} LED`, desc: `LAN ${n}번 포트에 기기가 연결되면 켜지고, 통신 중에는 깜빡입니다.` })),
  ];
  const leds = [];
  const ledGeo = new THREE.BoxGeometry(0.005, 0.0006, 0.0016);
  ledDefs.forEach((d, i) => {
    const g = partGroup('led-' + d.id, d.name, d.desc);
    const x = (i - (ledDefs.length - 1) / 2) * 0.015;
    const mat = new THREE.MeshStandardMaterial({ color: 0x24402c, roughness: 0.35, emissive: 0x35ff6a, emissiveIntensity: 0 });
    const led = mesh(ledGeo, mat, x, H + 0.0006, STRIP_Z + 0.0032);
    led.castShadow = false;
    led.userData.ledId = d.id; led.userData.onColor = 0x35ff6a;
    g.add(led);
    const l = label(d.text, 0.011, 0.0042, { color: '#cfd4d8', weight: '600' });
    if (l) { l.rotation.x = -Math.PI / 2; l.position.set(x, H + 0.00075, STRIP_Z - 0.0022); g.add(l); }
    strip.add(g); leds.push(led);
  });

  // ---- RJ45 jacks ----
  const ports = [];
  const contactGeo = new THREE.BoxGeometry(0.45 * mm, 0.3 * mm, 9 * mm);
  const contacts = new THREE.InstancedMesh(contactGeo, M.gold, portDefs.length * 8);
  contacts.castShadow = false; contacts.receiveShadow = true;
  const tmp = new THREE.Matrix4();
  portDefs.forEach((p, pi) => {
    const g = partGroup('port-' + p.id, p.name, p.desc);
    const h = rj45Housing(p.x, PORT_CY);
    const shp = rectPath(h.cx, h.cy, h.w, h.h, THREE.Shape);
    shp.holes.push(rj45Path(p.x, PORT_CY));
    // black jack body with a colour-coded front bezel
    g.add(mesh(new THREE.ExtrudeGeometry(shp, { depth: JACK_DEPTH - 0.0005, bevelEnabled: false }), M.dark, 0, 0, REAR_Z + 0.0002));
    g.add(mesh(new THREE.ExtrudeGeometry(shp, { depth: 0.0005, bevelEnabled: false }), p.mat, 0, 0, REAR_Z - 0.0003));
    g.add(mesh(new THREE.BoxGeometry(h.w, h.h, 0.0006), M.dark, h.cx, h.cy, REAR_Z + JACK_DEPTH - 0.0003));
    for (let i = 0; i < 8; i++) {
      tmp.makeTranslation(p.x + (i - 3.5) * 1.02 * mm, PORT_CY - RJ.h / 2 + 0.5 * mm, REAR_Z + 0.003 + 4.5 * mm);
      contacts.setMatrixAt(pi * 8 + i, tmp);
    }
    addRearLabel(g, p.text, p.x, 0.0266, 0.012, 0.0030, { color: p.id === 'wan' ? '#1d5fb8' : '#4a4f55', weight: '700' });
    root.add(g);
    ports.push({ id: p.id, type: 'rj45', label: p.label, desc: p.desc, pos: [p.x, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
  });
  contacts.instanceMatrix.needsUpdate = true;
  root.add(contacts);

  // ---- DC jack ----
  {
    const desc = '전원 어댑터의 5.5/2.1mm 배럴 플러그를 꽂는 DC 입력 잭입니다. 보통 12V 1A 정도의 전원을 받아 공유기를 구동합니다.';
    const g = partGroup('port-dc', 'DC 전원 잭', desc);
    const shp = rectPath(DC_X, PORT_CY, DC_SIZE, DC_SIZE, THREE.Shape);
    const hole = new THREE.Path(); hole.absarc(DC_X, PORT_CY, 3.2 * mm, 0, Math.PI * 2, true);
    shp.holes.push(hole);
    g.add(mesh(new THREE.ExtrudeGeometry(shp, { depth: DC_DEPTH, bevelEnabled: false, curveSegments: 10 }), M.dark, 0, 0, REAR_Z - 0.0003));
    g.add(mesh(new THREE.BoxGeometry(DC_SIZE, DC_SIZE, 0.0006), M.dark, DC_X, PORT_CY, REAR_Z + DC_DEPTH - 0.0003));
    const pin = mesh(new THREE.CylinderGeometry(1.0 * mm, 1.0 * mm, 8.5 * mm, 10), M.steel, DC_X, PORT_CY, REAR_Z + DC_DEPTH - 0.0003 - 4.25 * mm);
    pin.rotation.x = Math.PI / 2; g.add(pin);
    addRearLabel(g, 'DC 12V', DC_X, 0.0266, 0.012, 0.0030, { color: '#4a4f55', weight: '700' });
    root.add(g);
    ports.push({ id: 'dc', type: 'dc-barrel', label: 'DC 12V 전원', desc, pos: [DC_X, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
  }

  // ---- rear buttons ----
  {
    const g = partGroup('power-button', '전원 버튼', '공유기 전원을 켜고 끄는 누름 스위치입니다.');
    const b = mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.003, 20), M.dark, 0.0445, PORT_CY, REAR_Z - 0.001);
    b.rotation.x = Math.PI / 2; g.add(b);
    addRearLabel(g, 'ON/OFF', 0.0445, 0.0266, 0.011, 0.0026, { color: '#4a4f55', weight: '700' });
    root.add(g);
  }
  {
    const g = partGroup('reset-button', 'WPS / 초기화 버튼', '짧게 누르면 비밀번호 없이 무선 기기를 연결하는 WPS가 시작되고, 10초쯤 길게 누르면 공유기 설정이 공장 초기값으로 돌아갑니다.');
    g.add(mesh(new RoundedBoxGeometry(0.009, 0.004, 0.003, 2, 0.001), M.dark, -0.064, PORT_CY, REAR_Z - 0.0008));
    addRearLabel(g, 'WPS/RESET', -0.064, 0.0266, 0.015, 0.0026, { color: '#4a4f55', weight: '700' });
    root.add(g);
  }

  // ---- antennas ----
  const antDesc = '2.4GHz/5GHz 전파를 내보내고 받는 외장 다이폴 안테나입니다. 세워 두면 수평 방향으로 전파가 고르게 퍼지며, 여러 개를 함께 써서(MIMO) 속도와 도달 거리를 높입니다.';
  const blade = new THREE.CylinderGeometry(0.0032, 0.0052, 0.158, 14);
  blade.translate(0, 0.012 + 0.079, 0);
  const sleeve = new THREE.CylinderGeometry(0.0058, 0.0058, 0.014, 14); sleeve.translate(0, 0.007, 0);
  const tip = new THREE.SphereGeometry(0.0032, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); tip.translate(0, 0.170, 0);
  const baseGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.010, 14); baseGeo.rotateX(Math.PI / 2); baseGeo.translate(0, 0, -0.005);
  const knuckle = new THREE.SphereGeometry(0.0062, 14, 10);
  const antTops = [];
  function addAntenna(n, x, z, yaw, tilt) {
    const g = partGroup('antenna' + n, `Wi-Fi 안테나 ${n}`, antDesc);
    g.position.set(x, BODY_CY, z); g.rotation.y = yaw;         // local -Z points away from the body
    g.add(mesh(baseGeo, M.antenna));
    const piv = new THREE.Group(); piv.position.z = -0.0115; piv.rotation.x = -tilt; g.add(piv);
    piv.add(mesh(knuckle, M.antenna));
    piv.add(mesh(sleeve, M.antenna));
    const b = mesh(blade, M.antenna); b.scale.z = 0.62; piv.add(b);
    const t = mesh(tip, M.antenna); t.scale.z = 0.62; piv.add(t);
    root.add(g);
    g.updateMatrixWorld(true);
    antTops.push(new THREE.Vector3(0, 0.091, 0).applyMatrix4(piv.matrixWorld));
  }
  addAntenna(1, -0.098, REAR_Z, 0, 0.06);
  addAntenna(2, 0.098, REAR_Z, 0, 0.06);
  addAntenna(3, -W / 2, -0.030, -Math.PI / 2, 0.2);
  addAntenna(4, W / 2, -0.030, Math.PI / 2, 0.2);
  const ac = antTops.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / antTops.length);

  // ---- metadata ----
  const bb = new THREE.Box3().setFromObject(root);
  const sz = bb.getSize(new THREE.Vector3());
  Object.assign(root.userData, {
    kind: 'peripheral',
    peripheralType: 'router',
    title: 'Wi-Fi 공유기',
    desc: '가정용 듀얼밴드 무선 공유기입니다. WAN 포트로 들어온 인터넷을 LAN 포트 4개와 Wi-Fi로 나눠 주고, 연결된 보드에 DHCP로 IP 주소를 자동 할당합니다. 보드를 LAN 포트에 꽂거나 Wi-Fi로 접속하면 네트워크에 연결됩니다.',
    part: { id: 'router', name: 'Wi-Fi 공유기', desc: '인터넷 회선을 여러 기기가 유선(LAN)·무선(Wi-Fi)으로 함께 쓰도록 나눠 주는 장치입니다. 연결된 기기에 IP 주소를 자동으로 나눠 줍니다.' },
    size: { x: W, y: H, z: D },
    sizeWithAntennas: { x: +sz.x.toFixed(4), y: +sz.y.toFixed(4), z: +sz.z.toFixed(4) },
    cables: [],
    ports,
    leds,
    antenna: [+ac.x.toFixed(4), +ac.y.toFixed(4), +ac.z.toFixed(4)],
  });
  return root;
}

export default build;
