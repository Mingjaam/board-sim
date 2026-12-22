// Header modules (sensors, LED, button...) as bench objects. The detailed models
// live in sensors.js; this adds the jumper lead that goes to a board's 40-pin
// header, and a few simple one-line GPIO modules (buzzer, relay, PIR sensor).
import * as THREE from 'three';
import { buildSensor } from './sensors.js';
import { Kit, std, part, mesh, mm, rrect, hole, circle, poly, extrude, slab, lathe, latheZ, box, cbox, frame, screw, chip, smd, ecap, header, pcbTex, silkText, board, canvasTex, decal } from './detail.js';

const Y0 = 1 * mm, TOP = 2.6 * mm;       // board stands on its solder joints
const mats = () => ({
  gold: std(0xd9b04c, 0.3, 1), tin: std(0xc9cdd1, 0.34, 0.95), black: std(0x151618, 0.6), ic: std(0x1b1c1f, 0.45), mark: std(0x6a6d72, 0.6),
  cap: std(0xb18c5c, 0.6), dark: std(0x050506, 0.9), solder: std(0xb9bdc2, 0.28, 0.9),
});

/** Small PCB with a 3-pin header at one end; `add(root, k, M)` puts the parts on top. */
function module(w, d, look, title, desc, add) {
  const root = new THREE.Group(), M = mats(), k = new Kit();
  const pcb = part('pcb', title, desc), hz = d / 2 - 2.5 * mm;
  board(pcb, rrect(w, d, 0.8 * mm), w, d, 1.6 * mm, { y0: Y0, edge: look.edge, holes: look.holes, tin: M.tin, tex: pcbTex(w, d, { mask: look.mask, copper: look.copper, px: 30, seed: look.seed, density: 0.8, silk: look.silk }) });
  for (let i = -1; i <= 1; i++) k.add(M.solder, lathe([[0, 0], [0.5 * mm, 0], [0.95 * mm, 0.95 * mm], [0, 0.95 * mm]], 8), i * 2.54 * mm, 0.05 * mm, hz);
  k.into(pcb); root.add(pcb);
  const hd = part('header', '핀 헤더 (3핀)', '점퍼선을 꽂는 2.54 mm 간격의 핀입니다.');
  header(k, M, 3, 0, TOP, hz, { above: 5.46 * mm }); k.into(hd); root.add(hd);
  add(root, k, M);
  Object.assign(root.userData, {
    kind: 'peripheral', title, desc, size: { x: w, y: 0.02, z: d },
    cables: [{ id: 'lead', plugType: 'dupont', origin: [0, 10 * mm, d / 2 - 2.5 * mm], dir: [0, 1, 0], length: 0.25 }],
  });
  root.userData.part = { id: 'module', name: title, desc };
  return root;
}
const pinNames = (g, names, y) => names.forEach((t, i) => silkText(g, t, (i - 1) * 2.54, y, 1.05));
const outline = (g, x, y, w, h) => g.strokeRect(x - w / 2, y - h / 2, w, h);

const EXTRA = {
  buzzer: () => module(19 * mm, 32 * mm, {
    mask: '#143f73', copper: '#1b4d88', edge: 0x9a8f66, seed: 3, holes: [{ x: -6.8 * mm, z: 6 * mm, r: 1.5 * mm }, { x: 6.8 * mm, z: 6 * mm, r: 1.5 * mm }],
    silk: g => { pinNames(g, ['GND', 'VCC', 'I/O'], 10.6); g.lineWidth = 0.2; g.beginPath(); g.arc(0, -5, 6.6, 0, 7); g.stroke(); silkText(g, '+', -7.6, -10, 2); silkText(g, 'BUZZER', 0, 3.2, 1.2); silkText(g, 'Q1', -2.9, 5.4, 0.8); silkText(g, 'R1', 2.6, 5.4, 0.8); },
  }, '부저 모듈', '신호선이 1이 되면 소리를 내는 능동 부저입니다. GPIO 출력 한 줄로 켜고 끕니다.', (root, k, M) => {
    const g = part('buzzer', '능동 부저', '전압이 걸리면 안의 발진 회로가 진동판을 울려 약 2.3 kHz 소리를 냅니다. 위쪽 구멍으로 소리가 나옵니다.');
    k.add(M.ic, lathe([[0, 0], [5.9 * mm, 0], [5.9 * mm, 0.6 * mm], [6 * mm, 0.7 * mm], [6 * mm, 8.9 * mm], [5.4 * mm, 9.5 * mm], [1.55 * mm, 9.5 * mm], [1.3 * mm, 9.3 * mm], [1.3 * mm, 6 * mm], [0, 6 * mm]], 36), 0, TOP, -5 * mm);
    k.into(g);
    const st = decal(5.6 * mm, 3 * mm, canvasTex(224, 120, (c, w, h) => { c.fillStyle = '#e8e8e4'; c.textAlign = 'center'; c.font = 'bold 46px Arial'; c.fillText('TMB12A05', w / 2, 52); c.font = '40px Arial'; c.fillText('+', w / 2, 104); }), { clear: true });
    if (st.material.map) { st.rotation.x = -Math.PI / 2; st.position.set(0, TOP + 9.52 * mm, -8.1 * mm); g.add(st); }
    root.add(g);
    chip(k, M, 1.4 * mm, 2.9 * mm, 1.1 * mm, -2.8 * mm, TOP, 7.6 * mm, { sides: 2, pitch: 0.95 * mm, lead: 0.7 * mm, dot: false });
    smd(k, M, M.ic, 1.6 * mm, 0.8 * mm, 0.5 * mm, 2.6 * mm, TOP, 7.2 * mm); smd(k, M, M.cap, 1.6 * mm, 0.8 * mm, 0.7 * mm, 2.6 * mm, TOP, 8.7 * mm);
    k.into(root);
    const top = mesh(new THREE.CylinderGeometry(1.25 * mm, 1.25 * mm, 0.4 * mm, 16), std(0x2a2020, 0.5, 0, { emissive: 0xffb020, emissiveIntensity: 0 }), 0, TOP + 8.6 * mm, -5 * mm);
    top.userData.onColor = 0xffb020;
    root.add(top); root.userData.led = top;
  }),
  relay: () => module(26 * mm, 50 * mm, {
    mask: '#143f73', copper: '#1b4d88', edge: 0x9a8f66, seed: 8, holes: [[-10.8, 22.6], [10.8, 22.6], [-11, 3.6], [11, 3.6]].map(([x, z]) => ({ x: x * mm, z: z * mm, r: 1.5 * mm })),
    silk: g => { pinNames(g, ['GND', 'IN', 'VCC'], 20.2); silkText(g, 'NO   COM   NC', 0, -15.8, 1.3); silkText(g, 'PWR', -9, 10.6, 0.9); silkText(g, 'RLY', 9, 10.6, 0.9); silkText(g, '1 Relay Module', 0, 18.2, 1.1); outline(g, 0, -6, 15.8, 19.8); silkText(g, 'Q1', 3.4, 14.8, 0.8); silkText(g, 'D1', -4.8, 6.4, 0.8); },
  }, '릴레이 모듈 (1채널)', '작은 GPIO 신호로 큰 전류의 회로를 여닫는 스위치입니다. 신호선이 1이 되면 접점이 붙고 표시등이 켜집니다.', (root, k, M) => {
    const blue = std(0x1f58c4, 0.38), green = std(0x2c8a43, 0.5);
    const r = part('relay', '전자석 릴레이', '코일에 전류가 흐르면 전자석이 접점을 끌어당겨 COM과 NO를 잇습니다. 접점은 10 A 250 V까지 견딥니다.');
    k.add(blue, slab(rrect(15 * mm, 19 * mm, 0.8 * mm), 15.1 * mm, 0.5 * mm, 4, TOP + 0.4 * mm), 0, 0, -6 * mm);
    for (const [x, z] of [[-6, -14], [6, -14], [-6, 2], [6, 2]]) k.add(blue, box(1.4 * mm, 0.5 * mm, 1.4 * mm), x * mm, TOP + 0.25 * mm, z * mm);
    k.into(r);
    const t = decal(13.4 * mm, 17 * mm, canvasTex(402, 510, (c, w, h) => {
      c.fillStyle = '#eef2f8'; c.textAlign = 'center'; c.font = 'bold 66px Arial'; c.fillText('SONGLE', w / 2, 84); c.font = '32px Arial';
      ['SRD-05VDC-SL-C', '10A 250VAC 10A 125VAC', '10A 30VDC 10A 28VDC'].forEach((s, i) => { c.font = `${i ? 27 : 40}px Arial`; c.fillText(s, w / 2, 150 + i * 46); });
      c.lineWidth = 5; c.strokeStyle = '#eef2f8'; c.strokeRect(120, 320, 60, 70); c.beginPath(); c.moveTo(150, 290); c.lineTo(150, 320); c.moveTo(150, 390); c.lineTo(150, 430); c.moveTo(250, 430); c.lineTo(250, 370); c.lineTo(292, 316); c.moveTo(220, 310); c.lineTo(234, 310); c.moveTo(292, 310); c.lineTo(320, 310); c.stroke();
    }), { clear: true });
    if (t.material.map) { t.rotation.x = -Math.PI / 2; t.position.set(0, TOP + 15.52 * mm, -6 * mm); r.add(t); }
    root.add(r);
    // screw terminal: three wire entries on the outer face, three clamp screws from above
    const s = part('terminal', '나사 단자 (NO · COM · NC)', '여닫을 회로의 전선을 끼우고 나사로 조이는 단자입니다. 평소에는 COM과 NC가, 릴레이가 켜지면 COM과 NO가 이어집니다.');
    const face = rrect(15 * mm, 10 * mm, 0.4 * mm, 0, 5 * mm); for (let i = -1; i <= 1; i++) face.holes.push(hole(3.6 * mm, 3.8 * mm, 0.4 * mm, i * 5 * mm, 3.3 * mm));
    k.at(frame([0, TOP, -24.75 * mm], [0, 0, -1])); k.add(green, extrude(face, 1.4 * mm, 0.25 * mm, 3), 0, 0, -1.4 * mm);
    for (let i = -1; i <= 1; i++) { k.add(M.dark, box(3.6 * mm, 3.8 * mm, 0.1 * mm), i * 5 * mm, 3.3 * mm, -1.3 * mm); k.add(M.tin, box(3.2 * mm, 0.5 * mm, 0.6 * mm), i * 5 * mm, 1.9 * mm, -0.9 * mm); }
    k.at();
    const lid = rrect(15 * mm, 6.1 * mm, 0.3 * mm); for (let i = -1; i <= 1; i++) lid.holes.push(circle(2 * mm, i * 5 * mm, 0));
    k.add(green, slab(rrect(15 * mm, 6.1 * mm, 0.3 * mm), 7.6 * mm, 0, 2, TOP), 0, 0, -20.3 * mm); k.add(green, slab(lid, 2.4 * mm, 0.25 * mm, 7, TOP + 7.6 * mm), 0, 0, -20.3 * mm);
    for (let i = -1; i <= 1; i++) { k.at(frame([i * 5 * mm, TOP + 7.7 * mm, -20.3 * mm], [0, 1, 0], [0, 0, -1])); screw(k, M.tin, M.dark, 1.85 * mm, 1.3 * mm, 'ph', 0, 0, 0, i * 0.7 + 0.3); }
    k.at(); k.into(s); root.add(s);
    // driver: transistor, flyback diode, resistors, power LED
    chip(k, M, 1.4 * mm, 2.9 * mm, 1.1 * mm, 3.4 * mm, TOP, 12.4 * mm, { sides: 2, pitch: 0.95 * mm, lead: 0.7 * mm, dot: false });
    k.add(M.ic, latheZ([[0, 0], [1.2 * mm, 0], [1.2 * mm, 3.6 * mm], [0, 3.6 * mm]], 14), -4.6 * mm, TOP + 1.2 * mm, 6.8 * mm); k.add(M.tin, latheZ([[1.22 * mm, 0], [1.22 * mm, 0.6 * mm]], 14), -4.6 * mm, TOP + 1.2 * mm, 7.1 * mm);
    smd(k, M, M.ic, 1.6 * mm, 0.8 * mm, 0.5 * mm, -1 * mm, TOP, 12 * mm); smd(k, M, M.ic, 1.6 * mm, 0.8 * mm, 0.5 * mm, -1 * mm, TOP, 13.8 * mm); smd(k, M, M.ic, 1.6 * mm, 0.8 * mm, 0.5 * mm, -5 * mm, TOP, 13 * mm, true);
    k.add(std(0x3aa35a, 0.35), box(1.4 * mm, 0.9 * mm, 1.1 * mm), -9 * mm, TOP + 0.45 * mm, 8 * mm);
    k.into(root);
    const lamp = mesh(cbox(2 * mm, 1 * mm, 1.2 * mm, 0.2 * mm), std(0x301010, 0.4, 0, { emissive: 0xff2a1a, emissiveIntensity: 0 }), 9 * mm, TOP + 0.5 * mm, 8 * mm);
    lamp.userData.onColor = 0xff2a1a;
    root.add(lamp); root.userData.led = lamp;
  }),
  pir: () => module(32 * mm, 24 * mm, {
    mask: '#17592f', copper: '#1f6d3b', edge: 0x9a8f66, seed: 12, holes: [{ x: -14 * mm, z: 0, r: 1 * mm }, { x: 14 * mm, z: 0, r: 1 * mm }],
    silk: g => { silkText(g, 'HC-SR501', -10.5, 10.9, 1.1); silkText(g, '-  OUT  +', 7.6, 10.4, 1.1); },
  }, 'PIR 동작 감지 센서 (HC-SR501)', '사람의 움직임(적외선 변화)을 감지하면 신호선이 1이 됩니다. GPIO 입력 한 줄로 읽습니다. 카드의 버튼으로 움직임을 흉내 냅니다.', (root, k, M) => {
    const cz = -1 * mm, y = TOP, amber = std(0xd9792a, 0.5), wh = std(0xf0f0ea, 0.5);
    const base = rrect(23 * mm, 23 * mm, 1 * mm); base.holes.push(hole(8.4 * mm, 5.2 * mm, 0.4 * mm, 0, -9.4 * mm));
    k.add(wh, slab(base, 2 * mm, 0.4 * mm, 5, y), 0, 0, cz);
    k.add(wh, lathe([[11.5 * mm, 0], [11.5 * mm, 0.6 * mm], [10.6 * mm, 0.9 * mm], [10.6 * mm, 0]], 36), 0, y + 2 * mm, cz);
    for (const s of [-1, 1]) {                       // sensitivity and hold-time trimmers beside the lens
      k.add(amber, cbox(3.6 * mm, 3.4 * mm, 5.4 * mm, 0.3 * mm), s * 13.9 * mm, y + 1.7 * mm, 6.6 * mm);
      k.add(wh, lathe([[0, 0], [1.4 * mm, 0], [1.4 * mm, 0.5 * mm], [0, 0.5 * mm]], 14), s * 13.9 * mm, y + 3.3 * mm, 6.6 * mm);
      k.add(M.dark, box(2.1 * mm, 0.1 * mm, 0.45 * mm), s * 13.9 * mm, y + 3.8 * mm, 6.6 * mm, 0, s * 0.6);
      ecap(k, M, 1.5 * mm, 4 * mm, s * 13.8 * mm, y, -7 * mm);
    }
    k.into(root);
    // Fresnel lens: hexagonal facets, each one a small flat window
    const g0 = new THREE.SphereGeometry(10.8 * mm, 20, 7, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed(); g0.computeVertexNormals();
    const dome = mesh(g0, new THREE.MeshPhysicalMaterial({ color: 0xf4f4ef, roughness: 0.32, clearcoat: 0.35, clearcoatRoughness: 0.3 }), 0, y + 2 * mm, cz);
    dome.scale.y = 10.5 / 10.8;
    dome.userData.part = { id: 'lens', name: '프레넬 렌즈', desc: '여러 조각의 렌즈가 넓은 범위의 적외선을 안쪽 센서로 모읍니다.' };
    root.add(dome); root.userData.button = dome;
  }),
};
export const EXTRA_KINDS = Object.keys(EXTRA);

export function build(opts = {}) {
  if (EXTRA[opts.kind]) return EXTRA[opts.kind]();
  const g = buildSensor(opts.kind);
  if (!g.userData.cables?.length) {
    const pins = g.userData.pins || [];
    const c = [0, 0, 0];
    for (const p of pins) for (let i = 0; i < 3; i++) c[i] += p.pos[i] / pins.length;
    g.userData.cables = [{ id: 'lead', plugType: 'dupont', origin: pins.length ? c : [0, 0.004, 0], dir: [0, 1, 0], length: 0.25 }];
  }
  return g;
}
export default build;
