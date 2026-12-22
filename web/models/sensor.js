// Header modules (sensors, LED, button...) as bench objects. The detailed models
// live in sensors.js; this adds the jumper lead that goes to a board's 40-pin
// header, and a few simple one-line GPIO modules (buzzer, relay, PIR sensor).
import * as THREE from 'three';
import { buildSensor } from './sensors.js';

const mm = 0.001;
const std = (color, roughness = 0.6, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const mk = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };

/** Small PCB with a 3-pin header at one end; `add(root, y)` puts the part on top. */
function module(w, d, color, title, desc, add) {
  const root = new THREE.Group();
  const pcb = mk(new THREE.BoxGeometry(w, 1.6 * mm, d), std(color, 0.7), 0, 0.8 * mm + 1 * mm, 0);
  pcb.userData.part = { id: 'pcb', name: title, desc };
  root.add(pcb);
  const gold = std(0xd9a520, 0.3, 1), black = std(0x141416, 0.7);
  root.add(mk(new THREE.BoxGeometry(7.62 * mm, 2.5 * mm, 2.5 * mm), black, 0, 3.85 * mm, d / 2 - 2.5 * mm));
  for (let i = -1; i <= 1; i++) root.add(mk(new THREE.BoxGeometry(0.64 * mm, 8 * mm, 0.64 * mm), gold, i * 2.54 * mm, 6.6 * mm, d / 2 - 2.5 * mm));
  add(root, 2.6 * mm);
  Object.assign(root.userData, {
    kind: 'peripheral', title, desc, size: { x: w, y: 0.02, z: d },
    cables: [{ id: 'lead', plugType: 'dupont', origin: [0, 10 * mm, d / 2 - 2.5 * mm], dir: [0, 1, 0], length: 0.25 }],
  });
  root.userData.part = { id: 'module', name: title, desc };
  return root;
}

const EXTRA = {
  buzzer: () => module(19 * mm, 32 * mm, 0x1f5f9e, '부저 모듈', '신호선이 1이 되면 소리를 내는 능동 부저입니다. GPIO 출력 한 줄로 켜고 끕니다.', (root, y) => {
    const can = mk(new THREE.CylinderGeometry(6 * mm, 6 * mm, 9.5 * mm, 28), std(0x111214, 0.5), 0, y + 4.75 * mm, -5 * mm);
    const top = mk(new THREE.CylinderGeometry(1.2 * mm, 1.2 * mm, 0.4 * mm, 12), std(0x2a2020, 0.5, 0, { emissive: 0xffb020, emissiveIntensity: 0 }), 0, y + 9.6 * mm, -5 * mm);
    top.userData.onColor = 0xffb020;
    root.add(can, top); root.userData.led = top;
  }),
  relay: () => module(26 * mm, 50 * mm, 0x1f5f9e, '릴레이 모듈 (1채널)', '작은 GPIO 신호로 큰 전류의 회로를 여닫는 스위치입니다. 신호선이 1이 되면 접점이 붙고 표시등이 켜집니다.', (root, y) => {
    root.add(mk(new THREE.BoxGeometry(15 * mm, 15.5 * mm, 19 * mm), std(0x2a62c8, 0.45), 0, y + 7.75 * mm, -6 * mm));
    root.add(mk(new THREE.BoxGeometry(15 * mm, 10 * mm, 7.5 * mm), std(0x2f7a3a, 0.6), 0, y + 5 * mm, -21 * mm));
    const lamp = mk(new THREE.BoxGeometry(2 * mm, 1 * mm, 1.2 * mm), std(0x301010, 0.4, 0, { emissive: 0xff2a1a, emissiveIntensity: 0 }), 9 * mm, y + 0.5 * mm, 8 * mm);
    lamp.userData.onColor = 0xff2a1a;
    root.add(lamp); root.userData.led = lamp;
  }),
  pir: () => module(32 * mm, 24 * mm, 0x1d6b3a, 'PIR 동작 감지 센서 (HC-SR501)', '사람의 움직임(적외선 변화)을 감지하면 신호선이 1이 됩니다. GPIO 입력 한 줄로 읽습니다. 카드의 버튼으로 움직임을 흉내 냅니다.', (root, y) => {
    const dome = mk(new THREE.SphereGeometry(11.5 * mm, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0xf4f4f0, roughness: 0.35, transmission: 0.3, thickness: 0.002 }), 0, y + 2 * mm, -1 * mm);
    root.add(mk(new THREE.BoxGeometry(23 * mm, 2 * mm, 23 * mm), std(0xf0f0ec, 0.6), 0, y + 1 * mm, -1 * mm), dome);
    root.userData.button = dome;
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
