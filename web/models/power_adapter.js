// Wall-wart power adapter (5 V). build({ plug: 'dc-barrel' | 'usb-c' })
//   dc-barrel -> 5 V 4 A (Jetson Nano J25),  usb-c -> 5 V 5 A (RDK X5)
// Lies on its side on the bench: AC pins (Korean type C/F, dia 4.8 mm, 19 mm apart, 19 mm long) toward -Z,
// DC lead leaves the +Z end. Lowest point y = 0, origin at the footprint centre.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, extrude, latheZ, rrect, cbox, sleeve } from './detail.js';

const mm = 1e-3;
const _mats = {};
function std(key, color, roughness = 0.6, metalness = 0, extra = {}) {
  return _mats[key] || (_mats[key] = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
}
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
// cylinder/cone along Z from z0 to z0+len (radius rNear at z0, rFar at the far end)
function cylZ(rNear, rFar, len, mat, z0, seg = 20, open = false) {
  const g = new THREE.CylinderGeometry(rFar, rNear, len, seg, 1, open);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, z0 + len / 2);
  return sh(new THREE.Mesh(g, mat));
}
function part(id, name, desc, ...children) {
  const g = new THREE.Group();
  g.userData.part = { id, name, desc };
  for (const c of children) g.add(c);
  return g;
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
// flat label facing +Y; text reads upright for a viewer at +Z (text top toward -Z)
function labelTop(w, d, tex, fallback, x, y, z) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial(tex ? { map: tex, roughness: 0.6 } : { color: fallback, roughness: 0.6 }));
  m.receiveShadow = true;
  m.position.set(x, y, z);
  return m;
}

const VARIANTS = {
  'dc-barrel': { amps: 4, watts: 20, model: 'ADP-0540B', out: 'DC 배럴 잭 (5.5 × 2.1 mm)', board: 'Jetson Nano' },
  'usb-c': { amps: 5, watts: 25, model: 'ADP-0550C', out: 'USB Type-C', board: 'RDK X5' },
};

export function build(opts = {}) {
  const plug = opts.plug === 'usb-c' ? 'usb-c' : 'dc-barrel';
  const v = VARIANTS[plug];
  const W = 46 * mm, H = 30 * mm, L = 72 * mm; // estimated from typical 20-25 W wall adapters
  const g = new THREE.Group();
  const inner = new THREE.Group();
  g.add(inner);
  const shell = std('shell', 0x1a1b1e, 0.5);
  const rubber = std('rubber', 0x0f0f11, 0.85);
  const brass = std('brass', 0xc9b27a, 0.3, 1);

  const body = part('psu-body', 'SMPS 본체',
    `교류 220V를 직류 5V로 바꾸는 스위칭 전원 회로(정류기·변압기·제어 IC)가 들어 있습니다. 최대 ${v.amps}A(${v.watts}W)까지 공급합니다.`);
  {
    // two ultrasonically welded halves with a groove between them, grip ribs along the sides
    const k = new Kit(), sec = (d, r) => rrect(W - d, H - d, r, 0, H / 2);
    k.add(shell, extrude(sec(0, 4 * mm), L * 0.34, 1.1 * mm, 7, -L / 2)); k.add(shell, extrude(sec(0, 4 * mm), L * 0.66 - 0.5 * mm, 2 * mm, 7, -L * 0.16 + 0.5 * mm));
    k.add(rubber, extrude(sec(1 * mm, 3.6 * mm), 3 * mm, 0, 7, -L * 0.16 - 1.2 * mm));
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) k.add(shell, cbox(0.7 * mm, 14 * mm, 1 * mm, 0.3 * mm), s * (W / 2 - 0.2 * mm), H / 2, (-4 + i * 2.6) * mm);
    k.into(body);
  }
  const tex = canvasTex(512, 640, (c, w, h) => {
    c.fillStyle = '#1a1b1e'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#9aa0a8'; c.lineWidth = 3; c.strokeRect(14, 14, w - 28, h - 28);
    c.fillStyle = '#d5d9de'; c.textAlign = 'left';
    c.font = 'bold 40px Arial'; c.fillText('AC/DC ADAPTER', 36, 76);
    c.font = '28px Arial';
    c.fillText(`MODEL: ${v.model}`, 36, 128);
    c.fillText('INPUT: 100-240V~ 50/60Hz 0.8A', 36, 186);
    c.font = 'bold 31px Arial';
    c.fillText(`OUTPUT: 5.0V ⎓ ${v.amps}.0A  ${v.watts}.0W`, 36, 246);
    c.font = '24px Arial';
    c.fillText('직류전원장치 / 실내 전용', 36, 300);
    c.fillText('Efficiency Level VI', 36, 336);
    // polarity / connector pictogram
    c.lineWidth = 4; c.strokeStyle = '#d5d9de';
    if (plug === 'dc-barrel') {
      c.beginPath(); c.arc(256, 420, 26, Math.PI * 0.25, Math.PI * 1.75); c.stroke();
      c.beginPath(); c.arc(256, 420, 8, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(264, 420); c.lineTo(350, 420); c.moveTo(230, 420); c.lineTo(160, 420); c.stroke();
      c.font = 'bold 36px Arial'; c.fillText('+', 362, 432); c.fillText('−', 124, 432);
    } else {
      c.strokeRect(196, 396, 120, 48); c.font = 'bold 30px Arial'; c.textAlign = 'center'; c.fillText('USB-C', 256, 431); c.textAlign = 'left';
    }
    c.font = 'bold 38px Arial'; c.fillText('KC', 36, 540); c.fillText('CE', 130, 540);
    c.strokeRect(226, 506, 40, 40); c.strokeRect(236, 516, 20, 20); // class II symbol
    c.font = '22px Arial'; c.fillText('주의: 감전 위험. 분해하지 마십시오.', 36, 592);
  });
  body.add(labelTop(38 * mm, 47.5 * mm, tex, 0x1a1b1e, 0, H + 0.02 * mm, 2 * mm));
  inner.add(body);

  const ac = part('psu-ac-pins', 'AC 플러그 핀 (220V)',
    '멀티탭이나 벽 콘센트에 꽂는 둥근 두 핀입니다. 지름 4.8 mm, 간격 19 mm의 한국·유럽형 규격입니다.');
  { const k = new Kit(); k.add(shell, extrude(rrect(37 * mm, 24 * mm, 9 * mm, 0, H / 2), 6 * mm, 0.8 * mm, 10, -L / 2 - 5 * mm)); k.into(ac); }
  const zFace = -L / 2 - 5 * mm;
  for (const s of [1, -1]) {
    const k = new Kit(); k.add(brass, latheZ([[0, -19], [1.2, -19], [2.1, -18.3], [2.4, -17.2], [2.4, 0]].map(q => q.map(v => v * mm)), 20), s * 9.5 * mm, H / 2, zFace);
    k.add(shell, latheZ([[2.43 * mm, -9.5 * mm], [2.43 * mm, 0], [3.4 * mm, 0]], 20), s * 9.5 * mm, H / 2, zFace + 0.02 * mm); k.into(ac);
  }
  inner.add(ac);

  const ledMat = new THREE.MeshStandardMaterial({ color: 0x0c2414, emissive: 0x30ff70, emissiveIntensity: 0.25, roughness: 0.4 });
  const led = sh(new THREE.Mesh(new THREE.CylinderGeometry(1.2 * mm, 1.2 * mm, 0.6 * mm, 12), ledMat));
  led.position.set(15 * mm, H, L / 2 - 7 * mm);
  inner.add(part('psu-led', '전원 표시 LED', '어댑터가 콘센트에 꽂혀 5V를 출력하고 있으면 초록색으로 켜집니다.', led));

  const lead = part('psu-lead', 'DC 출력선',
    `본체에 고정된 1.5 m 출력 케이블입니다. 끝의 ${v.out} 플러그를 ${v.board} 전원 입력에 꽂습니다.`);
  const yC = 11 * mm, zs = L / 2 - 0.5 * mm, sl = 13 * mm;
  { const m = sh(new THREE.Mesh(sleeve(3.7 * mm, 2.2 * mm, sl, 4, 18), rubber)); m.position.set(0, yC, zs); lead.add(m); }
  inner.add(lead);

  // recentre the footprint on the origin
  const b0 = new THREE.Box3().setFromObject(inner);
  const c = b0.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -b0.min.y, -c.z);
  const s = b0.getSize(new THREE.Vector3());
  const at = (x, y, z) => [+(x - c.x).toFixed(5), +(y - b0.min.y).toFixed(5), +(z - c.z).toFixed(5)];

  const title = plug === 'usb-c' ? '5V 5A USB-C 전원 어댑터' : '5V 4A DC 전원 어댑터';
  const desc = plug === 'usb-c'
    ? 'RDK X5용 5V 5A(25W) USB Type-C 전원 어댑터입니다. 플러그를 보드의 USB-C 전원 포트에 꽂으면 보드에 전원이 들어가 VM이 부팅됩니다.'
    : 'Jetson Nano용 5V 4A(20W) DC 배럴 잭 전원 어댑터입니다. 플러그를 J25 전원 잭에 꽂으면(J48 점퍼 장착 상태) 보드에 전원이 들어가 VM이 부팅됩니다.';
  Object.assign(g.userData, {
    kind: 'peripheral', peripheralType: 'power_adapter', title, desc,
    size: { x: +s.x.toFixed(5), y: +s.y.toFixed(5), z: +s.z.toFixed(5) },
    cables: [{ id: 'dc', plugType: plug, origin: at(0, yC, zs + sl), length: 1.5 }],
    output: { volts: 5, amps: v.amps },
    plug,
    acPlug: { pos: at(0, H / 2, zFace), dir: [0, 0, -1], pinSpacing: 19 * mm, pinLength: 19 * mm },
    led,
    part: { id: 'power_adapter', name: title, desc },
  });
  g.name = 'power_adapter';
  return g;
}
