// USB to HDMI display adapter: 62 x 24 x 11 mm body, one HDMI socket at one end
// and a captive 0.3 m USB cable from the other. Gives a board a second video output. Units: metres, Y up.
import * as THREE from 'three';

const mm = 0.001;
const L = 62 * mm, D = 24 * mm, H = 11 * mm;
const HDMI_DESC = '모니터의 HDMI 케이블을 꽂습니다. 이 모니터는 보드의 두 번째 화면이 됩니다(바탕화면이 오른쪽으로 이어짐).';

function part(id, name, desc) { const g = new THREE.Group(); g.name = id; g.userData.part = { id, name, desc }; return g; }
const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export function build() {
  const root = new THREE.Group();
  root.name = 'usb_display';
  const shell = std(0xd9dce1, 0.45), steel = std(0xc8ccd0, 0.35, 1), dark = std(0x08090a, 0.9), grey = std(0x3a3f47, 0.6);

  const body = part('body', '어댑터 본체', 'USB로 영상을 내보내는 어댑터입니다. HDMI 포트가 하나뿐인 보드에 모니터를 한 대 더 답니다.');
  const bm = new THREE.Mesh(new THREE.BoxGeometry(L, H, D), shell); bm.position.y = H / 2; bm.castShadow = true; bm.receiveShadow = true;
  const band = new THREE.Mesh(new THREE.BoxGeometry(L * 0.5, 0.4 * mm, D * 0.6), grey); band.position.set(0, H + 0.1 * mm, 0);
  body.add(bm, band);
  root.add(body);

  const p = part('hdmi', 'HDMI 출력', HDMI_DESC);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.2 * mm, 6 * mm, 15.5 * mm), steel); frame.position.set(L / 2 - 0.3 * mm, H / 2, 0);
  const hole = new THREE.Mesh(new THREE.BoxGeometry(1.3 * mm, 4.4 * mm, 13.8 * mm), dark); hole.position.set(L / 2 - 0.2 * mm, H / 2, 0);
  p.add(frame, hole);
  root.add(p);

  const led = new THREE.Mesh(new THREE.CylinderGeometry(1.0 * mm, 1.0 * mm, 0.4 * mm, 12), std(0x1b3a5c, 0.4, 0, { emissive: 0x3aa0ff, emissiveIntensity: 1.2 }));
  led.position.set(-L / 2 + 8 * mm, H + 0.3 * mm, 0);
  led.userData.part = { id: 'led', name: '동작 표시등', desc: '보드에 꽂혀 있으면 켜집니다.' };
  root.add(led);

  const relief = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * mm, 2.0 * mm, 9 * mm, 12), grey);
  relief.rotation.z = Math.PI / 2; relief.position.set(-L / 2 - 4 * mm, H / 2, 0);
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
