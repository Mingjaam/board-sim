// 4-port USB 2.0 hub (bus powered): 88 x 30 x 12 mm body, four Type-A sockets
// along one long side and a captive 0.5 m cable from one end. Units: metres, Y up.
import * as THREE from 'three';

const mm = 0.001;
const L = 88 * mm, D = 30 * mm, H = 12 * mm;
const PORT_W = 13.1 * mm, PORT_H = 5.6 * mm, PITCH = 19 * mm;
const USB_DESC = 'USB 장치를 꽂는 Type-A 포트입니다. 허브에 꽂은 장치는 허브가 꽂힌 보드에 연결됩니다.';

function part(id, name, desc) { const g = new THREE.Group(); g.name = id; g.userData.part = { id, name, desc }; return g; }
const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export function build() {
  const root = new THREE.Group();
  root.name = 'usb_hub';
  const shell = std(0x24272c, 0.55), steel = std(0xc8ccd0, 0.35, 1), dark = std(0x08090a, 0.9), tongue = std(0xf2f2f0, 0.5);

  const body = part('body', '허브 본체', '보드의 USB 포트 하나를 네 개로 늘려 주는 USB 2.0 허브입니다. 전원은 보드에서 받습니다(버스 파워).');
  const shape = new THREE.Shape();
  const r = 3 * mm, w = L / 2, d = D / 2;
  shape.moveTo(-w + r, -d); shape.lineTo(w - r, -d); shape.absarc(w - r, -d + r, r, -Math.PI / 2, 0); shape.lineTo(w, d - r);
  shape.absarc(w - r, d - r, r, 0, Math.PI / 2); shape.lineTo(-w + r, d); shape.absarc(-w + r, d - r, r, Math.PI / 2, Math.PI);
  shape.lineTo(-w, -d + r); shape.absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: H, bevelEnabled: true, bevelSize: 0.6 * mm, bevelThickness: 0.6 * mm, bevelSegments: 2, curveSegments: 6 });
  geo.rotateX(-Math.PI / 2);
  const bm = new THREE.Mesh(geo, shell); bm.castShadow = true; bm.receiveShadow = true;
  body.add(bm);
  root.add(body);

  const ports = [];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * PITCH, y = H / 2;
    const p = part(`h${i + 1}`, `USB 포트 ${i + 1}`, USB_DESC);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(PORT_W, PORT_H, 1.2 * mm), steel); frame.position.set(x, y, d - 0.3 * mm);
    const hole = new THREE.Mesh(new THREE.BoxGeometry(PORT_W - 1.0 * mm, PORT_H - 1.0 * mm, 1.3 * mm), dark); hole.position.set(x, y, d - 0.2 * mm);
    const tg = new THREE.Mesh(new THREE.BoxGeometry(PORT_W - 2.4 * mm, 1.7 * mm, 1.3 * mm), tongue); tg.position.set(x, y + 0.9 * mm, d - 0.15 * mm);
    p.add(frame, hole, tg);
    root.add(p);
    ports.push({ id: `h${i + 1}`, type: 'usb-a', label: `허브 포트 ${i + 1}`, desc: USB_DESC, pos: [x, y, d + 0.4 * mm], dir: [0, 0, 1], up: [0, 1, 0] });
  }

  const led = new THREE.Mesh(new THREE.CylinderGeometry(1.1 * mm, 1.1 * mm, 0.4 * mm, 12), std(0x1b3a5c, 0.4, 0, { emissive: 0x3aa0ff, emissiveIntensity: 1.2 }));
  led.position.set(w - 8 * mm, H + 0.7 * mm, 0);
  led.userData.part = { id: 'led', name: '전원 표시등', desc: '허브에 전원이 들어오면 켜집니다.' };
  root.add(led);

  const relief = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * mm, 2.0 * mm, 9 * mm, 12), shell);
  relief.rotation.z = Math.PI / 2; relief.position.set(-w - 4 * mm, H / 2, 0);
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
