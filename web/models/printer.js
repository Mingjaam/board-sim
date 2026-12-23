// Desktop laser printer (A4, 400 x 260 x 410 mm). Paper cassette in the front, output tray on top:
// sheets leave the slot at the back of the tray and slide toward the user (+Z).
// Lowest point y = 0, origin at the footprint centre. The tray's place and slope are also in server/print.js (TRAY).
import * as THREE from 'three';
import { Kit, std, part, mesh, mm, rrect, hole, extrude, slab, latheZ, box, cbox, frame, screw, canvasTex, HAS_DOM } from './detail.js';

const W = 0.4, D = 0.41, H = 0.26;
/** Middle of a sheet in the tray, the slope, and where the slot is (local z). */
export const TRAY = { pos: [0, 0.2125, 0.024], tilt: -0.0964, slotZ: -0.1245 };
const LCD = [0.062, 0.03];

export function build() {
  const root = new THREE.Group(); root.name = 'printer';
  const white = std(0xe9ebec, 0.42), pale = std(0xd6d9dc, 0.48), dark = std(0x23262b, 0.5), black = std(0x0b0c0e, 0.85), trayM = std(0x2b2f35, 0.62), metal = std(0xb9bdc2, 0.32, 0.9), rubber = std(0x15171a, 0.95), blue = std(0x2a7fc4, 0.45);
  const profile = pts => { const s = new THREE.Shape(); pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y))); s.closePath(); return s; };
  // A shape in the (z, y) plane swept across x from x0 over width w.
  const across = (pts, x0, w, b = 0.0012) => { const g = extrude(profile(pts), w - 2 * b, b, 4); g.rotateY(-Math.PI / 2); g.translate(x0 + w - b, 0, 0); return g; };

  const body = part('case', '레이저 프린터', '실험 구성의 준비물과 설치 방법을 A4 가이드로 인쇄합니다. 전원과, 켜진 PC에 꽂힌 USB 케이블이 필요합니다.');
  let k = new Kit();
  const zB = -D / 2, zF = D / 2, sl = Math.tan(-TRAY.tilt), trayY = z => TRAY.pos[1] - 0.004 + (z - TRAY.pos[2]) * sl;
  // Side walls stand higher than the tray between them; the rear housing holds the fuser and the exit slot.
  for (const s of [-1, 1]) {
    const w = 0.082, x0 = s < 0 ? -W / 2 : W / 2 - w;
    k.add(white, across([[zB + 0.012, 0.012], [zF - 0.006, 0.012], [zF - 0.001, 0.02], [zF - 0.001, 0.206], [zF - 0.016, 0.231], [zB + 0.075, H - 0.001], [zB + 0.02, H - 0.001], [zB + 0.002, 0.242], [zB + 0.002, 0.024]], x0, w, 0.003));
  }
  const inX = -W / 2 + 0.08, inW = W - 0.16;
  k.add(white, across([[zB + 0.012, 0.012], [zF - 0.008, 0.012], [zF - 0.008, trayY(zF - 0.008) - 0.003], [zB + 0.06, trayY(zB + 0.06) - 0.003], [zB + 0.004, 0.19], [zB + 0.004, 0.024]], inX, inW, 0.0008));
  k.add(white, across([[zB + 0.004, 0.17], [zB + 0.06, 0.17], [TRAY.slotZ - 0.02, 0.2145], [TRAY.slotZ + 0.004, 0.2175], [TRAY.slotZ - 0.004, 0.2335], [zB + 0.055, H - 0.002], [zB + 0.02, H - 0.002], [zB + 0.004, 0.242]], inX, inW, 0.001));
  k.add(trayM, across([[TRAY.slotZ - 0.018, trayY(TRAY.slotZ - 0.018)], [zF - 0.022, trayY(zF - 0.022)], [zF - 0.022, trayY(zF - 0.022) - 0.0032], [TRAY.slotZ - 0.018, trayY(TRAY.slotZ - 0.018) - 0.0032]], inX + 0.002, inW - 0.004, 0.0006));
  for (let i = -4; i <= 4; i++) { const z0 = TRAY.slotZ + 0.012, z1 = zF - 0.05; k.add(trayM, across([[z0, trayY(z0) + 0.0012], [z1, trayY(z1) + 0.0012], [z1, trayY(z1) - 0.001], [z0, trayY(z0) - 0.001]], i * 0.024 - 0.0011, 0.0022, 0.0003)); }
  k.add(trayM, cbox(0.07, 0.013, 0.003, 0.0008), 0, trayY(zF - 0.028) + 0.006, zF - 0.026, -0.35);                    // paper stop
  k.add(black, box(inW - 0.012, 0.0112, 0.002), 0, 0.207, TRAY.slotZ - 0.0135);                                       // the dark of the slot
  for (const x of [-0.075, -0.025, 0.025, 0.075]) k.add(rubber, new THREE.CylinderGeometry(0.0042, 0.0042, 0.014, 18).rotateZ(Math.PI / 2), x, 0.2125, TRAY.slotZ - 0.008);
  k.add(metal, new THREE.CylinderGeometry(0.0016, 0.0016, inW - 0.012, 10).rotateZ(Math.PI / 2), 0, 0.2125, TRAY.slotZ - 0.008);
  // Front: cassette, its handle, the fold-down door above it.
  const face = zF - 0.0015;
  k.add(pale, extrude(rrect(W - 0.028, 0.078, 0.006), 0.006, 0.0016, 5), 0, 0.057, face - 0.0025);
  k.add(black, box(W - 0.03, 0.0016, 0.003), 0, 0.0982, face); k.add(black, box(W - 0.03, 0.0012, 0.003), 0, 0.0165, face);
  const grip = rrect(0.12, 0.024, 0.008); k.add(black, extrude(grip, 0.0014, 0.0003, 6), 0, 0.071, face + 0.0052);
  k.add(pale, cbox(0.112, 0.006, 0.007, 0.0018), 0, 0.0795, face + 0.0055);
  k.add(blue, cbox(0.0065, 0.022, 0.0022, 0.0007), W / 2 - 0.036, 0.057, face + 0.0052); k.add(dark, box(0.0035, 0.03, 0.001), W / 2 - 0.036, 0.057, face + 0.0052);      // paper level
  k.add(white, extrude(rrect(W - 0.028, 0.088, 0.005), 0.004, 0.0014, 5), 0, 0.1475, face - 0.0022);
  k.add(black, extrude(rrect(0.05, 0.007, 0.003), 0.0008, 0.0002, 5), 0, 0.186, face + 0.0032);
  // Sides: vents and hand holds. Back: rating plate, vents, screws.
  for (const s of [-1, 1]) {
    k.at(frame([s * (W / 2 + 0.0002), 0, 0], [s, 0, 0]));
    for (let i = 0; i < 13; i++) k.add(black, extrude(rrect(0.0032, 0.042, 0.0015), 0.0006, 0, 3), s * 0.075 + (i - 6) * 0.0068, 0.17, -0.0004);
    k.add(black, extrude(rrect(0.09, 0.018, 0.007), 0.0006, 0, 5), 0, 0.035, -0.0004);
  }
  k.at(frame([0, 0, zB + 0.0018], [0, 0, -1]));
  k.add(pale, extrude(rrect(W - 0.07, 0.15, 0.005), 0.003, 0.001, 5), 0, 0.13, -0.001);
  for (let i = 0; i < 10; i++) k.add(black, extrude(rrect(0.0032, 0.03, 0.0015), 0.0006, 0, 3), -0.13 + i * 0.0068, 0.17, 0.0024);
  for (const x of [-0.15, 0.15]) for (const y of [0.066, 0.194]) screw(k, metal, black, 0.0032, 0.0014, 'ph', x, y, 0.0022, x + y);
  k.add(black, extrude(rrect(0.03, 0.022, 0.003), 0.0012, 0.0003, 4), 0.12, 0.034, 0.0002);                          // mains inlet
  k.add(metal, extrude(rrect(0.0135, 0.0125, 0.001), 0.0016, 0.0003, 3), -0.12, 0.034, 0.0002); k.add(black, box(0.0085, 0.0078, 0.001), -0.12, 0.034, 0.0016);     // USB-B
  k.at(null);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.add(rubber, slab(rrect(0.034, 0.03, 0.008), 0.0125, 0.0015, 5), x * (W / 2 - 0.045), 0, z * (D / 2 - 0.05));
  k.into(body);
  root.add(body);

  // Control panel on the right shoulder, tilted toward the user.
  const panel = part('panel', '조작부', '상태 표시창과 버튼입니다. 인쇄 중에는 진행 쪽수가 나옵니다.');
  const top = new THREE.Group(); top.position.set(W / 2 - 0.041, 0.2437, 0.095); top.rotation.x = 0.0958 + 0.03; panel.add(top);
  k = new Kit();
  k.add(dark, slab(rrect(0.072, 0.108, 0.006), 0.005, 0.0012, 5), 0, -0.003, 0);
  for (const [x, z] of [[-0.022, 0.024], [0, 0.024], [0.022, 0.024]]) k.add(pale, slab(rrect(0.013, 0.008, 0.003), 0.0016, 0.0005, 5), x, 0.002, z);
  k.add(metal, slab(rrect(0.022, 0.012, 0.005), 0.0018, 0.0006, 6), 0.012, 0.002, 0.041);
  k.into(top);
  let tex = null, ctx = null;
  if (HAS_DOM) { tex = canvasTex(496, 240, g => { ctx = g; }); }
  const lcd = mesh(new THREE.PlaneGeometry(...LCD), new THREE.MeshStandardMaterial({ color: tex ? 0xffffff : 0x0b1a26, roughness: 0.25, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: tex ? 0.9 : 0 }), 0, 0.0024, -0.026);
  lcd.rotation.x = -Math.PI / 2; lcd.castShadow = false; top.add(lcd);
  const led = mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.0012, 16), new THREE.MeshStandardMaterial({ color: 0x1c3a28, emissive: 0x3dff8a, emissiveIntensity: 0, roughness: 0.3 }), -0.02, 0.0026, 0.041); top.add(led);
  root.add(panel);

  /** What the little screen says: { on, title, sub, k } with k = progress 0..1. */
  let shown = '';
  const show = ({ on = true, title = '준비됨', sub = 'A4 · 프린터', k: p } = {}) => {
    const key = `${on}|${title}|${sub}|${p === undefined ? '' : Math.round(p * 60)}`;
    if (!ctx || key === shown) return; shown = key;
    ctx.fillStyle = on ? '#0d2536' : '#07090b'; ctx.fillRect(0, 0, 496, 240);
    if (on) {
      ctx.fillStyle = '#eaf6ff'; ctx.font = '700 62px "Malgun Gothic", sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(title, 30, 80, 436);
      ctx.fillStyle = '#7ccbf5'; ctx.font = '36px "Malgun Gothic", sans-serif'; ctx.fillText(sub, 30, 146, 436);
      if (p !== undefined) { ctx.fillStyle = '#1d4259'; ctx.fillRect(30, 188, 436, 16); ctx.fillStyle = '#4cc2ff'; ctx.fillRect(30, 188, 436 * Math.min(1, p), 16); }
    }
    tex.needsUpdate = true;
  };
  show({ on: true });
  Object.assign(root.userData, {
    kind: 'peripheral', title: '레이저 프린터 (A4)', size: { x: W, y: H, z: D }, led, lcd, show,
    desc: '보드 실험의 준비물·배선·설치 순서를 적은 가이드를 인쇄합니다. 더블클릭하면 인쇄할 실험을 고릅니다.',
    ports: [],
    cables: [
      { id: 'usb', plugType: 'usb-a', origin: [0.12, 0.034, zB - 0.001], dir: [0, 0, -1], length: 1.8 },
      { id: 'ac', plugType: 'ac', origin: [-0.12, 0.034, zB - 0.001], dir: [0, 0, -1], length: 1.8 },
    ],
  });
  root.userData.part = { id: 'printer', name: root.userData.title, desc: root.userData.desc };
  return root;
}
