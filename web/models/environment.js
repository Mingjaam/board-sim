// Lab workbench environment + lights.
// Units: metres, Y up, user sits at +Z. The anti-static mat's top surface is exactly y = 0 (the work
// surface everything sits on); the wooden desk top is 2 mm below it (userData.deskY).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const HAS_DOM = typeof document !== 'undefined';

const DESK = { w: 1.6, d: 0.8, t: 0.03 };
const MAT = { w: 1.2, d: 0.6, t: 0.002, cz: 0.06 };
const DESK_Y = -MAT.t;                 // desk top surface
const FLOOR_Y = -0.73;
const WALL_Z = -DESK.d / 2 - 0.04;
const LAMP_HEAD = [-0.50, 0.44, -0.20];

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
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function canvasTex(w, h, draw, repeat) {
  if (!HAS_DOM) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function cylBetween(a, b, r, mat, seg = 12) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const m = mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  return m;
}
function tube(points, r, mat, seg = 24) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return mesh(new THREE.TubeGeometry(curve, seg, r, 6, false), mat);
}
function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2;
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x1, y1 - r); s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  s.lineTo(x0 + r, y1); s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + r); s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
function textPlane(text, w, h, { color = '#111', bg = null, weight = '700', fill = 0.7 } = {}) {
  if (!HAS_DOM) return null;
  const tex = canvasTex(Math.max(16, Math.round(128 * w / h)), 128, (g, cw, ch) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, cw, ch); }
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = ch * fill; g.font = `${weight} ${px}px Arial, Helvetica, sans-serif`;
    const tw = g.measureText(text).width;
    if (tw > cw * 0.92) { px *= cw * 0.92 / tw; g.font = `${weight} ${px}px Arial, Helvetica, sans-serif`; }
    g.fillText(text, cw / 2, ch / 2 + px * 0.05);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: !bg, roughness: 0.6, depthWrite: !!bg }));
  m.receiveShadow = false; m.castShadow = false;
  return m;
}

// ---------------------------------------------------------------- pieces
function buildRoom(M) {
  const g = new THREE.Group(); g.name = 'room';
  const floorTex = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#8b8f94'; c.fillRect(0, 0, w, h);
    const r = rng(7);
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.04})`; c.fillRect(r() * w, r() * h, 2 + r() * 3, 2 + r() * 3); }
    c.strokeStyle = 'rgba(40,44,50,0.55)'; c.lineWidth = 2; c.strokeRect(0, 0, w, h);
  }, [10, 10]);
  const floor = mesh(new THREE.PlaneGeometry(6, 6), std(floorTex ? 0xffffff : 0x8b8f94, 0.85, 0, { map: floorTex }), 0, FLOOR_Y, 1.2);
  floor.rotation.x = -Math.PI / 2; floor.castShadow = false; floor.name = 'floor';
  g.add(floor);
  const wall = mesh(new THREE.PlaneGeometry(6, 2.9), std(0xdfe3e2, 0.95), 0, FLOOR_Y + 1.45, WALL_Z);
  wall.castShadow = false; wall.name = 'wall';
  g.add(wall);
  g.add(mesh(new THREE.BoxGeometry(6, 0.08, 0.012), std(0xc7cbcc, 0.8), 0, FLOOR_Y + 0.04, WALL_Z + 0.006));
  return g;
}

function buildDesk(M) {
  const g = partGroup('desk', '실험 작업대', '보드와 주변기기를 올려놓고 작업하는 1.6m x 0.8m 작업대입니다. 튼튼한 철제 프레임 위에 원목 무늬 상판이 얹혀 있습니다.');
  const woodTex = canvasTex(1024, 512, (c, w, h) => {
    c.fillStyle = '#c8a070'; c.fillRect(0, 0, w, h);
    const r = rng(42);
    for (let i = 0; i < 9; i++) { c.fillStyle = `rgba(${150 + r() * 60 | 0},${110 + r() * 40 | 0},${60 + r() * 30 | 0},0.18)`; c.fillRect(0, i * h / 9, w, h / 9); }
    for (let i = 0; i < 420; i++) {
      const y = r() * h, x = r() * w, len = 80 + r() * 500;
      c.strokeStyle = `rgba(${r() < 0.5 ? '90,58,28' : '235,205,160'},${0.05 + r() * 0.12})`; c.lineWidth = 0.6 + r() * 1.6;
      c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + len / 3, y + (r() - 0.5) * 6, x + len * 2 / 3, y + (r() - 0.5) * 6, x + len, y + (r() - 0.5) * 4); c.stroke();
    }
  });
  const wood = std(woodTex ? 0xffffff : 0xc8a070, 0.55, 0, { map: woodTex });
  g.add(mesh(new RoundedBoxGeometry(DESK.w, DESK.t, DESK.d, 2, 0.004), wood, 0, DESK_Y - DESK.t / 2, 0));
  // steel frame
  const steel = M.frame;
  const legH = DESK_Y - DESK.t - FLOOR_Y, legY = FLOOR_Y + legH / 2, lx = DESK.w / 2 - 0.06, lz = DESK.d / 2 - 0.06;
  const legGeo = new THREE.BoxGeometry(0.045, legH, 0.045);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(mesh(legGeo, steel, sx * lx, legY, sz * lz));
  const apronY = DESK_Y - DESK.t - 0.03;
  for (const sz of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(2 * lx, 0.06, 0.025), steel, 0, apronY, sz * lz));
  for (const sx of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.025, 0.06, 2 * lz), steel, sx * lx, apronY, 0));
    g.add(mesh(new THREE.BoxGeometry(0.03, 0.03, 2 * lz), steel, sx * lx, FLOOR_Y + 0.15, 0));
  }
  g.add(mesh(new THREE.BoxGeometry(2 * lx, 0.03, 0.03), steel, 0, FLOOR_Y + 0.15, -lz));
  const footGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.012, 12);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(mesh(footGeo, M.rubber, sx * lx, FLOOR_Y + 0.006, sz * lz));
  return g;
}

function buildMat(M) {
  const g = partGroup('esd-mat', '정전기 방지 매트', '몸이나 공구에 쌓인 정전기를 천천히 접지로 흘려보내 보드의 반도체가 정전기 방전(ESD)으로 망가지는 것을 막아 줍니다. 모서리의 금속 스냅에 접지선이나 손목 스트랩을 연결합니다.');
  const geo = new THREE.ExtrudeGeometry(roundedRectShape(MAT.w, MAT.d, 0.012), { depth: MAT.t, bevelEnabled: false, curveSegments: 6 });
  geo.rotateX(-Math.PI / 2);
  const m = mesh(geo, std(0x2a6592, 0.9), 0, -MAT.t, MAT.cz);
  m.castShadow = false;
  g.add(m);
  // grounding snap + cord at the back-left corner
  const sx = -MAT.w / 2 + 0.03, sz = MAT.cz - MAT.d / 2 + 0.03;
  g.add(mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.003, 16), M.steel, sx, 0.0015, sz));
  g.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.006, 12), M.steel, sx, 0.003, sz));
  g.add(tube([[sx, 0.004, sz], [sx - 0.02, 0.002 + DESK_Y + 0.002, sz - 0.03], [sx - 0.06, DESK_Y + 0.002, sz - 0.07], [sx - 0.10, DESK_Y + 0.002, -0.37], [sx - 0.10, -0.06, -0.42]], 0.0018, M.cordGreen, 20));
  const l = textPlane('ESD SAFE WORK AREA', 0.16, 0.014, { color: '#cfe4f2', weight: '700' });
  if (l) { l.rotation.x = -Math.PI / 2; l.position.set(MAT.w / 2 - 0.11, 0.0002, MAT.cz + MAT.d / 2 - 0.02); g.add(l); }
  return g;
}

function buildPegboard(M) {
  const g = partGroup('pegboard', '타공판', '벽에 걸어 둔 구멍 뚫린 판입니다. 고리를 끼워 드라이버, 니퍼, 케이블 같은 공구를 걸어 정리합니다.');
  const PW = 1.0, PH = 0.62, cx = -0.26, cy = 0.50, z = WALL_Z + 0.022;
  const tex = canvasTex(64, 64, (c) => {
    c.fillStyle = '#e9e4d6'; c.fillRect(0, 0, 64, 64);
    c.fillStyle = '#4a4638'; c.beginPath(); c.arc(32, 32, 8, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.18)'; c.beginPath(); c.arc(32, 34, 8, 0, Math.PI); c.fill();
  }, [Math.round(PW / 0.0254), Math.round(PH / 0.0254)]);
  const boardMat = std(tex ? 0xffffff : 0xe9e4d6, 0.8, 0, { map: tex });
  const sideMat = std(0xd9d3c3, 0.8);
  g.add(mesh(new THREE.BoxGeometry(PW, PH, 0.006), [sideMat, sideMat, sideMat, sideMat, boardMat, sideMat], cx, cy, z));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.03, 0.03, 0.02), M.frame, cx + sx * (PW / 2 - 0.03), cy + sy * (PH / 2 - 0.03), WALL_Z + 0.01));
  const zf = z + 0.003;
  const hook = (x, y, len = 0.04) => { const h = cylBetween([x, y, zf], [x, y + 0.004, zf + len], 0.002, M.steel, 6); g.add(h); };

  // screwdrivers
  const drivers = partGroup('screwdrivers', '드라이버', '나사를 조이고 푸는 공구입니다. 보드를 케이스나 스탠드오프에 고정할 때 씁니다.');
  [[0.0, 0xd23c2a], [0.06, 0xe8b21e], [0.12, 0x2b6fd0]].forEach(([dx, col], i) => {
    const x = cx - 0.36 + dx, y = cy + 0.14;
    hook(x - 0.012, y - 0.02, 0.03); hook(x + 0.012, y - 0.02, 0.03);
    const hlen = 0.085 - i * 0.006;
    drivers.add(mesh(new THREE.CylinderGeometry(0.012, 0.010, hlen, 10), std(col, 0.45), x, y + hlen / 2 - 0.016, zf + 0.018));
    drivers.add(mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.11 - i * 0.01, 8), M.steel, x, y - 0.016 - (0.11 - i * 0.01) / 2, zf + 0.018));
  });
  g.add(drivers);

  // pliers
  const pliers = partGroup('pliers', '니퍼 / 롱노즈 플라이어', '전선을 자르거나 작은 부품을 집는 공구입니다. 점퍼선을 다듬거나 케이블 타이를 자를 때 씁니다.');
  {
    const x = cx - 0.10, y = cy + 0.12, zc = zf + 0.01;
    hook(x, y + 0.02, 0.03);
    for (const s of [-1, 1]) {
      const h = mesh(new RoundedBoxGeometry(0.014, 0.10, 0.012, 2, 0.004), std(0x1f8a4c, 0.6), x + s * 0.016, y - 0.045, zc); h.rotation.z = s * 0.16; pliers.add(h);
      const j = mesh(new THREE.BoxGeometry(0.008, 0.05, 0.007), M.steel, x + s * 0.003, y + 0.04, zc); j.rotation.z = -s * 0.05; pliers.add(j);
    }
    const pv = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 12), M.steel, x, y + 0.012, zc); pv.rotation.x = Math.PI / 2; pliers.add(pv);
  }
  g.add(pliers);

  // solder spool
  const spool = partGroup('solder-spool', '실납', '전자 부품을 기판에 붙일 때 녹여 쓰는 납 합금 선입니다. 핀 헤더를 납땜할 때 필요합니다.');
  {
    const x = cx + 0.08, y = cy + 0.13, zc = zf + 0.03;
    const core = mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 20), std(0xb9bdc2, 0.3, 0.9), x, y, zc); core.rotation.x = Math.PI / 2; spool.add(core);
    for (const dz of [-0.016, 0.016]) { const f = mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.003, 20), std(0x2a6fd0, 0.5), x, y, zc + dz); f.rotation.x = Math.PI / 2; spool.add(f); }
    g.add(cylBetween([x, y, zf], [x, y + 0.004, zf + 0.055], 0.003, M.steel, 6));
  }
  g.add(spool);

  // coiled cables
  const coil = partGroup('cable-coil', '여분 케이블', '둥글게 말아 걸어 둔 여분의 USB·랜 케이블입니다.');
  [[0.24, 0x1b1c1e, 0.055], [0.38, 0x2d66c9, 0.048]].forEach(([dx, col, r]) => {
    const x = cx + dx, y = cy + 0.10;
    hook(x, y + r, 0.035);
    for (let i = 0; i < 3; i++) { const t = mesh(new THREE.TorusGeometry(r - i * 0.002, 0.0035, 6, 28), std(col, 0.6), x + (i - 1) * 0.002, y, zf + 0.008 + i * 0.006); coil.add(t); }
  });
  g.add(coil);

  // tape + small tools lower row
  const tape = partGroup('tape', '절연 테이프', '노출된 전선을 감아 합선을 막는 비닐 테이프입니다.');
  {
    const x = cx + 0.30, y = cy - 0.15;
    hook(x, y + 0.02, 0.03);
    const t = mesh(new THREE.TorusGeometry(0.022, 0.009, 8, 24), std(0x18191b, 0.5), x, y, zf + 0.012); tape.add(t);
  }
  g.add(tape);
  const tweezers = partGroup('tweezers', '핀셋', '점퍼 캡이나 작은 나사처럼 손으로 집기 어려운 부품을 다룰 때 씁니다.');
  {
    const x = cx - 0.30, y = cy - 0.14;
    hook(x, y + 0.06, 0.02);
    for (const s of [-1, 1]) { const b = mesh(new THREE.BoxGeometry(0.006, 0.12, 0.0015), M.steel, x + s * 0.004, y, zf + 0.006); b.rotation.z = s * 0.06; tweezers.add(b); }
  }
  g.add(tweezers);
  return g;
}

function buildShelf(M) {
  const g = partGroup('parts-shelf', '부품 보관함 선반', '저항, 점퍼선, 나사, 센서 모듈 같은 작은 부품을 종류별로 담아 두는 선반과 부품통입니다.');
  const cx = 0.52, y = 0.34, z0 = WALL_Z;
  g.add(mesh(new THREE.BoxGeometry(0.50, 0.018, 0.15), M.shelf, cx, y, z0 + 0.075));
  for (const sx of [-1, 1]) {
    const b = mesh(new THREE.BoxGeometry(0.012, 0.10, 0.012), M.frame, cx + sx * 0.2, y - 0.055, z0 + 0.006); g.add(b);
    g.add(cylBetween([cx + sx * 0.2, y - 0.10, z0 + 0.01], [cx + sx * 0.2, y - 0.012, z0 + 0.12], 0.005, M.frame, 6));
  }
  const cols = [0xd23c2a, 0x2b6fd0, 0xe8b21e, 0x2b6fd0];
  cols.forEach((col, i) => {
    const bx = cx - 0.18 + i * 0.12, by = y + 0.009, bw = 0.105, bh = 0.07, bd = 0.13;
    const mat = std(col, 0.5);
    g.add(mesh(new THREE.BoxGeometry(bw, 0.004, bd), mat, bx, by + 0.002, z0 + 0.08));
    for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.004, bh, bd), mat, bx + s * (bw / 2 - 0.002), by + bh / 2, z0 + 0.08));
    g.add(mesh(new THREE.BoxGeometry(bw, bh, 0.004), mat, bx, by + bh / 2, z0 + 0.08 - bd / 2 + 0.002));
    const lip = mesh(new THREE.BoxGeometry(bw, bh * 0.45, 0.004), mat, bx, by + bh * 0.225, z0 + 0.08 + bd / 2 - 0.002); g.add(lip);
    g.add(mesh(new THREE.BoxGeometry(bw - 0.01, 0.02, bd - 0.01), std(i % 2 ? 0x3a3c40 : 0xcfc7a8, 0.9), bx, by + 0.014, z0 + 0.08));   // contents
  });
  return g;
}

function buildLamp(M) {
  const g = partGroup('desk-lamp', '작업등', '작업 영역을 밝게 비추는 관절식 LED 스탠드입니다. 작은 커넥터나 핀 번호를 볼 때 그림자가 지지 않도록 비춥니다.');
  const p0 = [-0.70, DESK_Y + 0.018, -0.31], p1 = [-0.735, 0.30, -0.335], p2 = LAMP_HEAD;
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.018, 28), M.lampBody, p0[0], DESK_Y + 0.009, p0[2]));
  g.add(cylBetween(p0, p1, 0.007, M.steel, 10));
  g.add(cylBetween(p1, [p2[0] - 0.02, p2[1] + 0.035, p2[2] - 0.012], 0.007, M.steel, 10));
  g.add(mesh(new THREE.SphereGeometry(0.013, 12, 8), M.lampBody, ...p1));
  // head: cone aimed at the centre of the mat
  const head = new THREE.Group(); head.position.set(...p2);
  const aim = new THREE.Vector3(0, 0, 0.05).sub(head.position).normalize();
  head.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aim);
  head.add(mesh(new THREE.CylinderGeometry(0.028, 0.062, 0.085, 24, 1, true), M.lampBody, 0, 0.0, 0));
  head.add(mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.004, 24), M.lampBody, 0, 0.0425, 0));
  const glow = mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.003, 24), new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xffe2a8, emissiveIntensity: 1.6, roughness: 0.4 }), 0, -0.036, 0);
  glow.castShadow = false; head.add(glow);
  head.children[0].material = M.lampShade;
  g.add(head);
  g.userData.lightPos = [p2[0] + aim.x * 0.05, p2[1] + aim.y * 0.05, p2[2] + aim.z * 0.05];
  return g;
}

function buildSolderStation(M) {
  const g = partGroup('soldering-station', '온도 조절 인두기', '설정한 온도로 인두 팁을 가열해 납땜을 하는 장비입니다. 핀 헤더가 없는 센서 모듈에 헤더를 납땜할 때 씁니다.');
  const x = 0.715, z = -0.315, w = 0.10, h = 0.105, d = 0.12, y0 = DESK_Y;
  g.add(mesh(new RoundedBoxGeometry(w, h, d, 2, 0.008), std(0x25507a, 0.5), x, y0 + h / 2, z));
  g.add(mesh(new THREE.BoxGeometry(w - 0.014, h - 0.03, 0.004), M.black, x, y0 + h / 2 + 0.004, z + d / 2));
  const disp = textPlane('350°C', 0.046, 0.022, { color: '#ff5a3a', bg: '#1a0705', weight: '700', fill: 0.72 });
  if (disp) { disp.material.emissive = new THREE.Color(0xffffff); disp.material.emissiveMap = disp.material.map; disp.material.emissiveIntensity = 0.9; disp.position.set(x - 0.012, y0 + h / 2 + 0.018, z + d / 2 + 0.0023); g.add(disp); }
  const knob = mesh(new THREE.CylinderGeometry(0.012, 0.013, 0.012, 20), M.dark, x + 0.026, y0 + h / 2 - 0.016, z + d / 2 + 0.008); knob.rotation.x = Math.PI / 2; g.add(knob);
  const sw = mesh(new THREE.BoxGeometry(0.012, 0.018, 0.004), std(0xc0392b, 0.4), x - 0.026, y0 + h / 2 - 0.016, z + d / 2 + 0.003); g.add(sw);

  // iron stand
  const sx = 0.715, sz = -0.12;
  g.add(mesh(new RoundedBoxGeometry(0.075, 0.016, 0.12, 2, 0.004), M.dark, sx, y0 + 0.008, sz));
  g.add(mesh(new THREE.BoxGeometry(0.045, 0.008, 0.03), std(0xe1c44a, 0.95), sx, y0 + 0.018, sz + 0.04));           // sponge
  const a = [sx, y0 + 0.03, sz + 0.005], b = [sx, y0 + 0.085, sz - 0.065];
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  for (let i = 0; i < 7; i++) {
    const t = i / 6, ring = mesh(new THREE.TorusGeometry(0.011, 0.0012, 5, 16), M.steel, a[0] + dir.x * t, a[1] + dir.y * t, a[2] + dir.z * t);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize()); g.add(ring);
  }
  g.add(cylBetween([sx, y0 + 0.016, sz - 0.02], [a[0] + dir.x * 0.5, a[1] + dir.y * 0.5 - 0.011, a[2] + dir.z * 0.5], 0.002, M.steel, 6));
  // iron resting in the stand: tip down at a, handle beyond b
  const n = dir.clone().normalize();
  const at = (s) => [a[0] + n.x * s, a[1] + n.y * s, a[2] + n.z * s];
  g.add(cylBetween(at(-0.012), at(0.05), 0.0022, M.steel, 8));                                   // tip + barrel
  g.add(cylBetween(at(0.05), at(0.085), 0.0045, M.steel, 10));
  g.add(cylBetween(at(0.085), at(0.19), 0.0095, std(0x1f6fb5, 0.6), 12));                        // handle
  g.add(cylBetween(at(0.105), at(0.15), 0.0105, M.dark, 12));                                    // grip
  const end = at(0.19);
  g.add(tube([end, [end[0] + 0.01, end[1] + 0.02, end[2] - 0.04], [x + 0.03, y0 + 0.13, z + 0.10], [x + 0.03, y0 + 0.03, z + d / 2 + 0.004]], 0.0025, M.dark, 20));
  return g;
}

function buildMultimeter(M) {
  const g = partGroup('multimeter', '디지털 멀티미터', '전압, 전류, 저항, 도통을 재는 계측기입니다. 보드의 5V·3.3V 핀 전압을 확인하거나 배선이 끊겼는지 점검할 때 씁니다.');
  const piv = new THREE.Group(); piv.position.set(-0.715, DESK_Y, 0.02); piv.rotation.y = 0.12; g.add(piv);
  const w = 0.078, h = 0.036, d = 0.155;
  piv.add(mesh(new RoundedBoxGeometry(w, h, d, 3, 0.009), std(0xe8a317, 0.7), 0, h / 2, 0));
  piv.add(mesh(new RoundedBoxGeometry(w - 0.012, 0.004, d - 0.014, 2, 0.0015), M.dark, 0, h + 0.0005, 0));
  const lcd = textPlane('5.02 V', 0.05, 0.024, { color: '#1c241c', bg: '#aab7a2', weight: '700', fill: 0.7 });
  if (lcd) { lcd.rotation.x = -Math.PI / 2; lcd.position.set(0, h + 0.0027, -0.045); piv.add(lcd); }
  else piv.add(mesh(new THREE.BoxGeometry(0.05, 0.0006, 0.024), std(0xaab7a2, 0.4), 0, h + 0.0027, -0.045));
  piv.add(mesh(new THREE.CylinderGeometry(0.021, 0.022, 0.007, 24), M.black, 0, h + 0.006, 0.008));
  const ptr = mesh(new THREE.BoxGeometry(0.006, 0.004, 0.036), std(0x3a3c40, 0.5), 0, h + 0.011, 0.008); ptr.rotation.y = 0.6; piv.add(ptr);
  [[-0.022, 0xc0392b], [0, 0x111214], [0.022, 0xc0392b]].forEach(([dx, col]) => {
    piv.add(mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 14), std(col, 0.5), dx, h + 0.003, 0.055));
    const hole = mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.0032, 10), M.black, dx, h + 0.0032, 0.055); hole.castShadow = false; piv.add(hole);
  });
  return g;
}

function buildPowerStrip(M, outlets) {
  const g = partGroup('power-strip', '멀티탭 (220V)', '전원 어댑터를 꽂는 4구 멀티탭입니다. 한국에서 쓰는 둥근 2핀 접지형(F형) 콘센트이며, 끝의 스위치로 전체 전원을 켜고 끕니다.');
  const N = 4, PITCHX = 0.07, L = 0.37, Wd = 0.058, Hh = 0.042, REC = 0.017, R = 0.0195;
  const cx = 0.13, cz = -0.345, y0 = DESK_Y;
  const ox = i => cx - L / 2 + 0.085 + i * PITCHX;
  const shape = roundedRectShape(L, Wd, 0.008);
  for (let i = 0; i < N; i++) { const p = new THREE.Path(); p.absarc(ox(i) - cx, 0, R, 0, Math.PI * 2, true); shape.holes.push(p); }
  const top = new THREE.ExtrudeGeometry(shape, { depth: REC, bevelEnabled: false, curveSegments: 10 }); top.rotateX(-Math.PI / 2);
  const base = new THREE.ExtrudeGeometry(roundedRectShape(L, Wd, 0.008), { depth: Hh - REC, bevelEnabled: false, curveSegments: 6 }); base.rotateX(-Math.PI / 2);
  g.add(mesh(base, M.stripWhite, cx, y0, cz));
  g.add(mesh(top, M.stripWhite, cx, y0 + Hh - REC, cz));
  const floorGeo = new THREE.CylinderGeometry(R, R, 0.0006, 24);
  const holeGeo = new THREE.CylinderGeometry(0.0026, 0.0026, 0.0012, 10);
  const clipGeo = new THREE.BoxGeometry(0.006, REC * 0.8, 0.0012);
  for (let i = 0; i < N; i++) {
    const x = ox(i), fy = y0 + Hh - REC;
    const o = partGroup('outlet' + (i + 1), `콘센트 ${i + 1}`, '220V 교류가 나오는 F형(슈코) 콘센트입니다. 두 구멍은 전원, 위아래 금속 클립은 접지이며 전원 어댑터를 여기에 꽂습니다.');
    const f = mesh(floorGeo, M.stripGrey, x, fy + 0.0003, cz); f.castShadow = false; o.add(f);
    for (const s of [-1, 1]) { const hh = mesh(holeGeo, M.black, x + s * 0.0095, fy + 0.0006, cz); hh.castShadow = false; o.add(hh); }
    for (const s of [-1, 1]) o.add(mesh(clipGeo, M.steel, x, fy + REC * 0.4, cz + s * (R - 0.0008)));
    g.add(o);
    outlets.push({ id: 'outlet' + (i + 1), pos: [+x.toFixed(4), +(y0 + Hh).toFixed(4), cz], dir: [0, 1, 0], up: [0, 0, -1], depth: REC });
  }
  // rocker switch
  const sw = mesh(new THREE.BoxGeometry(0.022, 0.006, 0.014), new THREE.MeshStandardMaterial({ color: 0xd8442e, emissive: 0xff3a1a, emissiveIntensity: 0.5, roughness: 0.4, transparent: true, opacity: 0.92 }), cx - L / 2 + 0.028, y0 + Hh + 0.002, cz);
  sw.rotation.z = 0.12; g.add(sw);
  g.add(mesh(new THREE.BoxGeometry(0.028, 0.002, 0.019), M.dark, cx - L / 2 + 0.028, y0 + Hh + 0.0005, cz));
  // mains cord leaving the left end and dropping behind the desk
  const ex = cx - L / 2;
  g.add(tube([[ex, y0 + 0.02, cz], [ex - 0.04, y0 + 0.012, cz], [ex - 0.09, y0 + 0.006, cz - 0.02], [ex - 0.12, y0 + 0.004, -0.39], [ex - 0.13, y0 - 0.05, -0.42], [ex - 0.13, y0 - 0.30, -0.425]], 0.004, M.stripWhite, 28));
  return g;
}

// ---------------------------------------------------------------- public API
// opts.only (or a plain string): comma-separated part ids to build in isolation (for previews/debugging),
// e.g. buildEnvironment('power-strip') or buildEnvironment({ only: 'desk-lamp,multimeter' }).
export function buildEnvironment(opts = {}) {
  const only = typeof opts === 'string' ? opts : opts && opts.only;
  const root = new THREE.Group();
  root.name = 'environment';
  const M = {
    frame: std(0x3b3f45, 0.5, 0.6),
    steel: std(0xc3c7cb, 0.3, 1.0),
    rubber: std(0x1a1a1b, 0.95),
    black: std(0x0e0f10, 0.6),
    dark: std(0x232427, 0.6),
    shelf: std(0xd9c9a8, 0.7),
    cordGreen: std(0x2e8b4a, 0.7),
    lampBody: std(0x2a2c30, 0.45, 0.3),
    lampShade: std(0x2a2c30, 0.45, 0.3, { side: THREE.DoubleSide }),
    stripWhite: std(0xf1f1ee, 0.5),
    stripGrey: std(0xb9bab6, 0.6),
  };
  const outlets = [];
  const lamp = buildLamp(M);
  root.add(buildRoom(M), buildDesk(M), buildMat(M), buildPegboard(M), buildShelf(M), lamp,
    buildSolderStation(M), buildMultimeter(M), buildPowerStrip(M, outlets));

  if (only) {
    const keep = new Set(String(only).split(','));
    for (const c of [...root.children]) if (!keep.has(c.name)) root.remove(c);
  }

  Object.assign(root.userData, {
    kind: 'environment',
    title: '실험 작업대',
    desc: '보드와 주변기기를 올려놓고 연결해 보는 전자 실험 작업대입니다.',
    workArea: { minX: -MAT.w / 2 + 0.02, maxX: MAT.w / 2 - 0.02, minZ: MAT.cz - MAT.d / 2 + 0.02, maxZ: MAT.cz + MAT.d / 2 - 0.02 },
    surfaceY: 0,
    deskY: DESK_Y,
    floorY: FLOOR_Y,
    wallZ: WALL_Z,
    desk: { width: DESK.w, depth: DESK.d, minX: -DESK.w / 2, maxX: DESK.w / 2, minZ: -DESK.d / 2, maxZ: DESK.d / 2 },
    mat: { minX: -MAT.w / 2, maxX: MAT.w / 2, minZ: MAT.cz - MAT.d / 2, maxZ: MAT.cz + MAT.d / 2 },
    outlets,
    lampLight: lamp.userData.lightPos,
  });
  return root;
}

export function buildLights() {
  const g = new THREE.Group();
  g.name = 'lights';

  const hemi = new THREE.HemisphereLight(0xf4f7ff, 0x8d877c, 0.75);
  hemi.name = 'hemi';

  // key: soft daylight from the upper front-right, the only shadow caster
  const key = new THREE.DirectionalLight(0xfff6ea, 2.2);
  key.name = 'key';
  key.position.set(0.9, 1.9, 1.3);
  key.target.position.set(0, 0, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const sc = key.shadow.camera;
  sc.left = -1.3; sc.right = 1.3; sc.top = 1.3; sc.bottom = -1.3; sc.near = 0.3; sc.far = 6;
  sc.updateProjectionMatrix();
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.0012;
  key.shadow.radius = 3;

  // fill: cool, from the left, no shadows
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.6);
  fill.name = 'fill';
  fill.position.set(-1.4, 1.0, 0.6);
  fill.target.position.set(0, 0, 0);

  // warm pool of light from the desk lamp
  const lamp = new THREE.SpotLight(0xffe2b0, 0.3, 1.6, 0.75, 0.7, 2);
  lamp.name = 'lamp';
  lamp.position.set(LAMP_HEAD[0] + 0.03, LAMP_HEAD[1] - 0.03, LAMP_HEAD[2] + 0.02);
  lamp.target.position.set(0, 0, 0.05);

  g.add(hemi, key, key.target, fill, fill.target, lamp, lamp.target);
  g.userData = { hemi, key, fill, lamp };
  return g;
}
