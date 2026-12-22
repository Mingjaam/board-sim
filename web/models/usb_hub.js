// 4-port USB 2.0 hub (bus powered): 88 x 30 x 12 mm body, four Type-A sockets
// along one long side and a captive 0.5 m cable from one end. Units: metres, Y up.
import * as THREE from 'three';
import { Kit, std, part, mesh, mm, rrect, hole, extrude, slab, cbox, box, circle, frame, usbA, sleeve, canvasTex, decal } from './detail.js';

const L = 88 * mm, D = 30 * mm, H = 12 * mm;
const PITCH = 19 * mm;
const USB_DESC = 'USB 장치를 꽂는 Type-A 포트입니다. 허브에 꽂은 장치는 허브가 꽂힌 보드에 연결됩니다.';


export function build() {
  const root = new THREE.Group();
  root.name = 'usb_hub';
  const shell = std(0x24272c, 0.5), lid = std(0x2d3137, 0.36, 0.25), dark = std(0x08090a, 0.9), w = L / 2, d = D / 2;
  const M = { metal: std(0xc8ccd0, 0.32, 1), dark, inner: std(0x55585d, 0.5, 0.8), plastic: std(0xf0f0ee, 0.5), gold: std(0xd9b04c, 0.3, 1) };

  const body = part('body', '허브 본체', '보드의 USB 포트 하나를 네 개로 늘려 주는 USB 2.0 허브입니다. 전원은 보드에서 받습니다(버스 파워).');
  const k = new Kit(), OUT = 0.6 * mm;                      // outer skin sits 0.6 mm outside the nominal box, as before
  const wall = rrect(L + 2 * OUT, H + 2 * OUT, 2.2 * mm, 0, H / 2);
  for (let i = 0; i < 4; i++) wall.holes.push(hole(13.3 * mm, 6 * mm, 0.5 * mm, (i - 1.5) * PITCH, H / 2));
  k.add(shell, extrude(wall, 3 * mm, 0.7 * mm, 4), 0, 0, d + OUT - 3 * mm);                       // port face with real openings
  k.add(shell, extrude(rrect(L + 2 * OUT, H + 2 * OUT, 2.2 * mm, 0, H / 2), D + 2 * OUT - 12.6 * mm, 0.7 * mm, 4), 0, 0, -d - OUT);
  const tube = rrect(L + 2 * OUT - 0.5 * mm, H + 2 * OUT - 0.5 * mm, 2 * mm, 0, H / 2); tube.holes.push(hole(L - 1.4 * mm, H - 1.4 * mm, 1 * mm, 0, H / 2));
  k.add(shell, extrude(tube, 10 * mm, 0, 4), 0, 0, d + OUT - 12.8 * mm);
  k.add(lid, slab(rrect(L - 8 * mm, D - 8 * mm, 2.5 * mm), 0.5 * mm, 0.2 * mm, 5, H + 0.35 * mm));                                   // brushed inlay on top
  for (const sx of [-1, 1]) k.add(dark, slab(rrect(8 * mm, 18 * mm, 2 * mm), 0.5 * mm, 0, 4, -0.6 * mm), sx * (w - 9 * mm), 0, 0);
  k.into(body);
  const print = decal(50 * mm, 12 * mm, canvasTex(800, 192, (c, W, h) => {
    c.strokeStyle = c.fillStyle = '#c9ced5'; c.lineWidth = 6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(30, 96); c.lineTo(170, 96); c.moveTo(62, 96); c.lineTo(92, 56); c.lineTo(126, 56); c.moveTo(80, 96); c.lineTo(110, 136); c.lineTo(136, 136); c.stroke();      // trident
    c.beginPath(); c.arc(30, 96, 15, 0, 7); c.arc(132, 56, 9, 0, 7); c.fill(); c.fillRect(134, 126, 20, 20); c.beginPath(); c.moveTo(196, 96); c.lineTo(166, 80); c.lineTo(166, 112); c.fill();
    c.font = 'bold 62px Arial'; c.textBaseline = 'middle'; c.fillText('4-PORT HUB', 232, 82); c.font = '34px Arial'; c.fillText('USB 2.0 High Speed', 234, 134);
  }), { clear: true });
  if (print.material.map) { print.rotation.x = -Math.PI / 2; print.position.set(-10 * mm, H + 0.88 * mm, 0); body.add(print); }
  root.add(body);

  const ports = [];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * PITCH, y = H / 2;
    const p = part(`h${i + 1}`, `USB 포트 ${i + 1}`, USB_DESC);
    k.at(frame([x, y, d + 0.45 * mm])); usbA(k, M, { depth: 10 * mm }); k.at(); k.into(p);
    root.add(p);
    ports.push({ id: `h${i + 1}`, type: 'usb-a', label: `허브 포트 ${i + 1}`, desc: USB_DESC, pos: [x, y, d + 0.4 * mm], dir: [0, 0, 1], up: [0, 1, 0] });
  }

  const led = new THREE.Mesh(new THREE.CylinderGeometry(1.1 * mm, 1.1 * mm, 0.4 * mm, 12), std(0x1b3a5c, 0.4, 0, { emissive: 0x3aa0ff, emissiveIntensity: 1.2 }));
  led.position.set(w - 8 * mm, H + 0.8 * mm, 0);
  led.userData.part = { id: 'led', name: '전원 표시등', desc: '허브에 전원이 들어오면 켜집니다.' };
  root.add(led);

  const relief = new THREE.Group(); k.at(frame([-w - 0.2 * mm, H / 2, 0], [-1, 0, 0])); k.add(shell, sleeve(3.2 * mm, 2.1 * mm, 8.3 * mm, 3, 14)); k.into(relief);
  relief.userData.part = { id: 'cable', name: '연결 케이블', desc: '보드의 USB 포트에 꽂는 케이블입니다.' };
  root.add(relief);

  Object.assign(root.userData, {
    kind: 'peripheral', peripheralType: 'usb_hub', title: 'USB 허브 (4포트)',
    desc: '보드의 USB 포트가 모자랄 때 쓰는 4포트 USB 2.0 허브입니다. 케이블을 보드에 꽂고, 키보드·마우스·메모리·웹캠을 허브에 꽂습니다.',
    size: { x: L, y: H, z: D },
    ports,
    cables: [{ id: 'usb', plugType: 'usb-a', origin: [-w - 8.5 * mm, H / 2, 0], dir: [-1, 0, 0], length: 0.5 }],
  });
  root.userData.part = { id: 'usb_hub', name: root.userData.title, desc: root.userData.desc };
  return root;
}
export default build;
