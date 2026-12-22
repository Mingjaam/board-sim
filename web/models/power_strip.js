// 4-way power strip (Korean type-F sockets, 250 V 16 A class) with a lit rocker
// switch. Power adapters plug into its sockets; the strip itself is assumed to
// be on the wall supply. Dimensions follow common 4-gang strips: sockets on a
// 55 mm pitch, body about 290 x 62 x 38 mm.
import * as THREE from 'three';
import { Kit, std, mesh, mm, rrect, hole, circle, slab, lathe, latheZ, box, cbox, frame, screw, sleeve, canvasTex, decal } from './detail.js';

const Wd = 62 * mm, H = 38 * mm, PITCH = 55 * mm;

export function build(opts = {}) {
  const N = opts.outlets || 4, L = (290 + (N - 4) * 55) * mm;
  const g = new THREE.Group();
  const white = std(0xf1f1ee, 0.42), insert = std(0xe3e3de, 0.5), dark = std(0x0a0a0b, 0.85), brass = std(0xc9a44a, 0.32, 1), grey = std(0x8d9095, 0.6), steel = std(0xc3c7cb, 0.35, 0.95);
  const WELL = 19.6 * mm, DEEP = 11 * mm, x0 = -L / 2 + 62 * mm, SW = -L / 2 + 22 * mm;
  const body = { id: 'strip_body', name: '멀티탭', desc: '벽 콘센트의 전기를 여러 기기에 나눠 주는 멀티탭입니다. 전원 어댑터를 여기에 꽂아야 보드에 전기가 들어갑니다.' };
  const bg = new THREE.Group(); bg.userData.part = body;
  let k = new Kit();
  // lower tray and upper cover meet at a parting line; the cover has real openings
  k.add(white, slab(rrect(L, Wd, 9 * mm), 20 * mm, 1.6 * mm, 7, 0.6 * mm));
  k.add(grey, slab(rrect(L - 1.2 * mm, Wd - 1.2 * mm, 8.4 * mm), 1 * mm, 0, 7, 20 * mm));
  const cover = rrect(L, Wd, 9 * mm);
  for (let i = 0; i < N; i++) cover.holes.push(circle(WELL + 1.4 * mm, x0 + i * PITCH, 0));
  cover.holes.push(hole(24 * mm, 16 * mm, 1.5 * mm, SW, 0));
  k.add(white, slab(cover, H - 20.8 * mm, 1.8 * mm, 14, 20.8 * mm));
  k.add(dark, box(24 * mm, 1 * mm, 16 * mm), SW, H - 6 * mm, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(dark, slab(rrect(16 * mm, 6 * mm, 2.9 * mm), 1 * mm, 0, 5), sx * (L / 2 - 22 * mm), 0, sz * (Wd / 2 - 9 * mm));
  k.into(bg); g.add(bg);

  const ports = [];
  for (let i = 0; i < N; i++) {
    const x = x0 + i * PITCH;
    const well = new THREE.Group(); well.userData.part = { id: `outlet${i + 1}`, name: `콘센트 ${i + 1}`, desc: '220V 콘센트. 전원 어댑터 본체를 끌어다 놓으면 꽂힙니다.' };
    k = new Kit();
    // recessed cup with a raised lip, floor with two pin holes
    k.add(insert, lathe([[WELL, -DEEP], [WELL, 0.2 * mm], [WELL + 0.5 * mm, 0.7 * mm], [WELL + 1.7 * mm, 0.6 * mm], [WELL + 1.9 * mm, 0], [WELL + 1.9 * mm, -1 * mm]].reverse(), 40), x, H, 0);
    const floor = circle(WELL, 0, 0, THREE.Shape); for (const s of [-1, 1]) floor.holes.push(circle(2.7 * mm, 0, s * 9.5 * mm)); floor.holes.push(circle(1.6 * mm));
    k.add(insert, slab(floor, 2 * mm, 0, 12, H - DEEP - 2 * mm), x, 0, 0);
    k.add(dark, box(9 * mm, 0.5 * mm, 27 * mm), x, H - DEEP - 2 * mm, 0);
    k.at(frame([x, H - DEEP - 1.8 * mm, 0], [0, 1, 0], [0, 0, -1])); screw(k, steel, dark, 1.5 * mm, 1 * mm); k.at();
    for (const s of [-1, 1]) {
      k.add(insert, cbox(3 * mm, DEEP - 1 * mm, 7 * mm, 0.6 * mm), x + s * 18.6 * mm, H - DEEP / 2 - 0.6 * mm, 0);          // side keys that carry the earth springs
      k.add(brass, box(0.6 * mm, DEEP - 3 * mm, 3.6 * mm), x + s * 16.9 * mm, H - DEEP / 2 - 0.8 * mm, 0, 0, 0, s * 0.08);
      k.add(brass, box(2.6 * mm, 0.6 * mm, 3.6 * mm), x + s * 18.1 * mm, H - 0.7 * mm, 0);
    }
    k.into(well); g.add(well);
    ports.push({
      id: `o${i + 1}`, type: 'ac', label: `콘센트 ${i + 1}`, desc: '220V 콘센트. 전원 어댑터를 꽂습니다.',
      pos: [x, H, 0], dir: [0, 1, 0], up: [1, 0, 0],
    });
  }
  const print = decal(9 * mm, 40 * mm, canvasTex(144, 640, (c, w, h) => {
    c.translate(w / 2, h / 2); c.rotate(-Math.PI / 2); c.fillStyle = '#7b7f85'; c.textAlign = 'center';
    c.font = 'bold 44px Arial'; c.fillText('KC   250V~ 16A', 0, -14); c.font = '32px "Malgun Gothic", Arial'; c.fillText('최대 4,000W · 접지형', 0, 40);
  }), { clear: true });
  if (print.material.map) { print.rotation.x = -Math.PI / 2; print.position.set(L / 2 - 9.5 * mm, H + 0.05 * mm, 0); bg.add(print); }

  // Rocker switch with indicator; double-click the strip to toggle.
  const prof = new THREE.Shape(); prof.moveTo(-10.8 * mm, -5 * mm); prof.lineTo(10.8 * mm, -5 * mm); prof.lineTo(10.8 * mm, 2.6 * mm); prof.quadraticCurveTo(0, -1.6 * mm, -10.8 * mm, 4.4 * mm); prof.closePath();
  const rg = new THREE.ExtrudeGeometry(prof, { depth: 13 * mm, bevelEnabled: true, bevelSize: 0.5 * mm, bevelThickness: 0.5 * mm, bevelOffset: -0.5 * mm, bevelSegments: 2, curveSegments: 10 }); rg.translate(0, 0, -6.5 * mm);
  const rocker = mesh(rg, std(0xc8281c, 0.3, 0, { emissive: 0xff2a10, emissiveIntensity: 0 }), SW, H, 0);
  rocker.userData.part = { id: 'strip_switch', name: '멀티탭 스위치', desc: '멀티탭 전체 전원 스위치. 멀티탭을 더블클릭하면 켜고 끕니다. 켜지면 불이 들어옵니다.' };
  g.add(rocker);
  k = new Kit();
  const bez = rrect(26 * mm, 18 * mm, 2.4 * mm); bez.holes.push(hole(23 * mm, 15 * mm, 1.2 * mm)); k.add(insert, slab(bez, 1.4 * mm, 0.4 * mm, 5, H - 0.5 * mm), SW, 0, 0);
  // mains lead: moulded strain relief, then the cord running off the back of the desk
  const cy = H / 2;
  k.at(frame([-L / 2 + 1 * mm, cy, 0], [-1, 0, 0])); k.add(white, sleeve(6 * mm, 4.2 * mm, 24 * mm, 5, 16)); k.at();
  k.add(white, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(-L / 2, cy, 0), new THREE.Vector3(-L / 2 - 0.022, cy, 0), new THREE.Vector3(-L / 2 - 0.06, 0.005, -0.012),
    new THREE.Vector3(-L / 2 - 0.12, 0.0035, -0.09), new THREE.Vector3(-L / 2 - 0.14, 0.0035, -0.22),
  ]), 40, 3.4 * mm, 10));
  k.into(g);

  g.userData = {
    kind: 'peripheral', peripheralType: 'power_strip', title: '멀티탭',
    desc: `전원 어댑터를 꽂는 ${N}구 멀티탭입니다. 더블클릭으로 스위치를 켜고 끕니다.`,
    size: { x: L, y: H, z: Wd }, ports, led: rocker, cables: [],
  };
  return g;
}
