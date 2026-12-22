// USB to HDMI display adapter: 62 x 24 x 11 mm body, one HDMI socket at one end
// and a captive 0.3 m USB cable from the other. Gives a board a second video output. Units: metres, Y up.
import * as THREE from 'three';
import { Kit, std, part, mm, rrect, hole, poly, extrude, slab, box, frame, hdmi, sleeve, canvasTex, decal } from './detail.js';

const L = 62 * mm, D = 24 * mm, H = 11 * mm;
const HDMI_DESC = '모니터의 HDMI 케이블을 꽂습니다. 이 모니터는 보드의 두 번째 화면이 됩니다(바탕화면이 오른쪽으로 이어짐).';


export function build() {
  const root = new THREE.Group();
  root.name = 'usb_display';
  const shell = std(0xc3c7cd, 0.36, 0.75), cap = std(0x23262b, 0.5), dark = std(0x08090a, 0.9), grey = std(0x3a3f47, 0.6);
  const M = { metal: std(0xd2d5d9, 0.3, 1), dark, inner: std(0x55585d, 0.5, 0.8), plastic: std(0x17181a, 0.6), gold: std(0xd9b04c, 0.3, 1) };
  const k = new Kit();

  const body = part('body', '어댑터 본체', 'USB로 영상을 내보내는 어댑터입니다. HDMI 포트가 하나뿐인 보드에 모니터를 한 대 더 답니다.');
  // extruded aluminium sleeve between two moulded end caps
  k.at(frame([0, H / 2, 0], [1, 0, 0]));
  k.add(shell, extrude(rrect(D, H, 3 * mm), L - 13 * mm, 0.3 * mm, 6), 0, 0, -L / 2 + 6 * mm);
  k.add(cap, extrude(rrect(D - 0.5 * mm, H - 0.5 * mm, 2.8 * mm), 6.3 * mm, 1 * mm, 6), 0, 0, -L / 2);
  const end = rrect(D - 0.5 * mm, H - 0.5 * mm, 2.8 * mm); end.holes.push(hole(15.2 * mm, 5.9 * mm, 0.6 * mm, 0, 0.2 * mm));
  k.add(cap, extrude(end, 7.3 * mm, 0.6 * mm, 6), 0, 0, L / 2 - 7.3 * mm);
  k.at(); k.into(body);
  const print = decal(34 * mm, 13 * mm, canvasTex(680, 260, (c, w, h) => {
    c.fillStyle = '#30343a'; c.textAlign = 'center'; c.font = 'bold 74px Arial'; c.fillText('USB > HDMI', w / 2, 112); c.font = '36px Arial'; c.fillText('Display Adapter  1080p60', w / 2, 178);
  }), { clear: true });
  if (print.material.map) { print.rotation.x = -Math.PI / 2; print.position.set(1.5 * mm, H + 0.05 * mm, 0); body.add(print); }
  root.add(body);

  const p = part('hdmi', 'HDMI 출력', HDMI_DESC);
  k.at(frame([L / 2 + 0.1 * mm, H / 2, 0], [1, 0, 0])); hdmi(k, M, { depth: 7 * mm }); k.at(); k.into(p);
  root.add(p);

  const led = new THREE.Mesh(new THREE.CylinderGeometry(1.0 * mm, 1.0 * mm, 0.4 * mm, 12), std(0x1b3a5c, 0.4, 0, { emissive: 0x3aa0ff, emissiveIntensity: 1.2 }));
  led.position.set(-L / 2 + 10 * mm, H + 0.05 * mm, 0);
  led.userData.part = { id: 'led', name: '동작 표시등', desc: '보드에 꽂혀 있으면 켜집니다.' };
  root.add(led);

  const relief = new THREE.Group(); k.at(frame([-L / 2 + 0.4 * mm, H / 2, 0], [-1, 0, 0])); k.add(cap, sleeve(3.4 * mm, 2.1 * mm, 8.9 * mm, 3, 14)); k.into(relief);
  relief.userData.part = { id: 'cable', name: 'USB 케이블', desc: '보드의 USB 포트에 꽂는 케이블입니다.' };
  root.add(relief);

  Object.assign(root.userData, {
    kind: 'peripheral', peripheralType: 'usb_display', title: 'USB-HDMI 어댑터 (보조 모니터)',
    desc: 'HDMI 포트가 하나뿐인 보드에 두 번째 모니터를 다는 USB 영상 어댑터입니다. 케이블을 보드 USB에, 모니터의 HDMI 케이블을 어댑터에 꽂으면 데스크톱이 두 화면으로 넓어집니다.',
    size: { x: L, y: H, z: D },
    ports: [{ id: 'hdmi', type: 'hdmi', label: 'HDMI 출력', desc: HDMI_DESC, pos: [L / 2 + 0.4 * mm, H / 2, 0], dir: [1, 0, 0], up: [0, 1, 0] }],
    cables: [{ id: 'usb', plugType: 'usb-a', origin: [-L / 2 - 8.5 * mm, H / 2, 0], dir: [-1, 0, 0], length: 0.3 }],
  });
  root.userData.part = { id: 'usb_display', name: root.userData.title, desc: root.userData.desc };
  return root;
}
export default build;
