// Internet socket (the building's network outlet) as a small desk-standing
// box with one RJ45 port on the front. Units: metres, Y up, port toward +Z.
import * as THREE from 'three';
import { Kit, std, part, mesh, mm, rrect, hole, extrude, box, frame, screw, rj45Path, rj45Inside, canvasTex, decal } from './detail.js';

export function build() {
  const root = new THREE.Group();
  const W = 0.086, H = 0.086, D = 0.034, JY = 0.04;
  const white = std(0xf0eee8, 0.45), mod = std(0xe2e0d9, 0.5), line = std(0x9a9890, 0.7), dark = std(0x060607, 0.9), steel = std(0xc3c7cb, 0.35, 0.95), rubber = std(0x55585c, 0.9);
  const M = { dark, plastic: std(0x1b1c1f, 0.6), gold: std(0xd9b04c, 0.3, 1) };
  const plate = part('plate', '인터넷 단자', '건물의 인터넷 회선(ISP)이 들어오는 랜 단자입니다. 공유기의 WAN 포트를 랜 케이블로 여기에 연결하면 그 공유기에 물린 보드들이 인터넷을 쓸 수 있습니다.');
  const k = new Kit(), cy = H / 2, zf = D / 2;
  k.add(white, extrude(rrect(W - 2 * mm, H - 1 * mm, 5 * mm, 0, cy), D - 8.5 * mm, 1.5 * mm, 6), 0, 0, -D / 2);              // back box
  k.add(line, extrude(rrect(W - 3.4 * mm, H - 2.4 * mm, 4.4 * mm, 0, cy), 1 * mm, 0, 6), 0, 0, zf - 8.7 * mm);
  const face = rrect(W, H, 6 * mm, 0, cy); face.holes.push(hole(34 * mm, 44 * mm, 2 * mm, 0, cy));
  k.add(white, extrude(face, 7.7 * mm, 2 * mm, 8), 0, 0, zf - 7.7 * mm);                                                     // face plate
  // keystone module with its opening, dust-shutter frame and label window
  const m = rrect(33.4 * mm, 43.4 * mm, 1.8 * mm, 0, cy); m.holes.push(hole(17 * mm, 17.2 * mm, 0.8 * mm, 0, JY + 1.5 * mm));
  k.add(mod, extrude(m, 5.4 * mm, 0.5 * mm, 5), 0, 0, zf - 6.6 * mm);
  const key = rrect(16.8 * mm, 17 * mm, 0.7 * mm, 0, JY + 1.5 * mm); key.holes.push(rj45Path(0, JY));
  k.add(white, extrude(key, 1.6 * mm, 0.3 * mm, 4), 0, 0, zf - 1.8 * mm);
  k.at(frame([0, JY, zf - 0.5 * mm])); rj45Inside(k, M, 12 * mm); k.at();
  for (const y of [7.5 * mm, H - 7.5 * mm]) screw(k, steel, dark, 2.6 * mm, 0.9 * mm, 'ph', 0, y, zf - 0.6 * mm, y * 30);
  for (const s of [-1, 1]) for (const z of [-1, 1]) k.add(rubber, box(12 * mm, 0.6 * mm, 5 * mm), s * 28 * mm, 0.3 * mm, z * 8 * mm - 2 * mm);
  k.into(plate);
  const label = decal(27 * mm, 7 * mm, canvasTex(432, 112, (g, w, h) => {
    g.fillStyle = '#f7f6f1'; g.fillRect(0, 0, w, h); g.strokeStyle = '#b9b7ae'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
    g.strokeStyle = g.fillStyle = '#2f6fd0'; g.lineWidth = 6; g.beginPath(); g.arc(54, 56, 30, 0, 7); g.moveTo(24, 56); g.lineTo(84, 56); g.moveTo(66, 56); g.ellipse(54, 56, 13, 30, 0, 0, 7); g.stroke();
    g.font = 'bold 52px Arial'; g.textBaseline = 'middle'; g.fillText('INTERNET', 106, 60);
  }));
  label.position.set(0, 0.0585, zf - 1.12 * mm); plate.add(label);
  root.add(plate);
  const led = mesh(box(2.6 * mm, 1.6 * mm, 0.8 * mm), std(0x103018, 0.4, 0, { emissive: 0x39ff6a, emissiveIntensity: 1.6 }), 12.4 * mm, JY + 5 * mm, zf - 1.1 * mm);
  led.userData.part = { id: 'link', name: '연결 표시등', desc: '회선에 신호가 있으면 켜집니다.' };
  root.add(led);
  Object.assign(root.userData, {
    kind: 'peripheral', title: '인터넷 단자 (ISP 회선)', size: { x: W, y: H, z: D },
    desc: '인터넷이 들어오는 랜 단자입니다. 공유기의 WAN 포트를 여기에 연결하세요.',
    ports: [{ id: 'net', type: 'rj45', label: '인터넷', desc: '공유기의 WAN 포트와 랜 케이블로 연결합니다.', pos: [0, 0.04, D / 2 + 0.001], dir: [0, 0, 1], up: [0, 1, 0] }],
    cables: [],
  });
  root.userData.part = { id: 'wall_jack', name: root.userData.title, desc: root.userData.desc };
  return root;
}
