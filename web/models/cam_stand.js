// An overhead camera: a small USB camera on a boom stand, looking straight
// down at the desk. It watches the area in front of a robot arm so a program
// on the board can find the blocks in its picture.
// Object frame: Y up, the pole stands at the origin, the boom reaches toward +Z.
// Units: metres. The lens position and view angle are the same numbers the
// server uses to draw this camera's picture (server/lab.js, CAM_STAND).
import * as THREE from 'three';
import { Kit, mm, rrect, extrude, slab, lathe, latheZ, cbox, box, wire, frame, screw, prints, silkText } from './detail.js';

const LENS = [0, 0.62, 0.3];
const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const mk = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
function part(id, name, desc) { const g = new THREE.Group(); g.name = id; g.userData.part = { id, name, desc }; return g; }

export function build() {
  const root = new THREE.Group();
  root.name = 'cam_stand';
  const black = std(0x1b1c1f, 0.55, 0.2), steel = std(0x9aa0a8, 0.35, 0.85), glass = std(0x0a0d14, 0.08, 0.6), rubber = std(0x0d0d0e, 0.95);

  const stand = part('stand', '거치대', '무거운 받침과 기둥, 가로대로 된 카메라 거치대입니다. 렌즈를 책상 위 62 cm 높이에 붙잡아 둡니다.');
  {
    const k = new Kit(), V = (...a) => new THREE.Vector3(...a);
    k.add(rubber, lathe([[0, 0], [76 * mm, 0], [77 * mm, 1 * mm], [77 * mm, 3 * mm]], 56));
    k.add(black, lathe([[80 * mm, 2.4 * mm], [80 * mm, 5 * mm], [78.6 * mm, 8 * mm], [74 * mm, 12.5 * mm], [68 * mm, 15.2 * mm], [60 * mm, 16 * mm], [20 * mm, 16 * mm], [19 * mm, 17 * mm], [19 * mm, 25 * mm], [17.6 * mm, 26.5 * mm], [11.4 * mm, 26.5 * mm]], 56));
    k.add(steel, lathe([[11 * mm, 16 * mm], [11 * mm, 655.4 * mm], [10.4 * mm, 656 * mm]], 28)); k.add(rubber, lathe([[10.6 * mm, 655 * mm], [10.6 * mm, 668 * mm], [9 * mm, 670 * mm], [0, 670 * mm]], 24));
    // clamp joining pole and boom: split block with two bolts and a knurled knob
    k.add(black, slab(rrect(36 * mm, 36 * mm, 5 * mm), 38 * mm, 1.5 * mm, 4, 631 * mm)); k.add(rubber, box(36.1 * mm, 38 * mm, 1.2 * mm), 0, 650 * mm, -6 * mm);
    k.at(frame([-18 * mm, 0, 0], [-1, 0, 0], [0, 1, 0])); for (const y of [639, 661]) screw(k, steel, rubber, 3.2 * mm, 2 * mm, 'hex', 0, y * mm, 0, y);
    const s = new THREE.Shape(); for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2, r = (i % 2 ? 12 : 11.2) * mm; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    k.at(frame([18 * mm, 650 * mm, 0], [1, 0, 0], [0, 1, 0])); k.add(steel, new THREE.CylinderGeometry(4 * mm, 4 * mm, 5 * mm, 16), 0, 0, 2 * mm, Math.PI / 2); k.add(black, extrude(s, 16 * mm, 1.2 * mm, 1, 4 * mm)); k.add(steel, latheZ([[0, 0], [5 * mm, 0], [5 * mm, 0.3 * mm], [0, 0.4 * mm]], 20), 0, 0, 19.8 * mm);
    k.at(frame([0, 652 * mm, -10 * mm], [0, 0, 1], [0, 1, 0])); k.add(steel, latheZ([[0, 0], [7.4 * mm, 0], [8 * mm, 0.6 * mm], [8 * mm, 329 * mm]], 24)); k.add(rubber, latheZ([[8.4 * mm, 318 * mm], [8.4 * mm, 329 * mm], [7 * mm, 331 * mm], [0, 331 * mm]], 24));
    k.add(steel, latheZ([[8.2 * mm, 27.8 * mm], [11 * mm, 27.8 * mm], [11 * mm, 34 * mm], [8.2 * mm, 34 * mm]], 24));
    // the camera's own lead: along the boom, down the back of the pole, out at the foot
    k.at(); k.add(rubber, wire([V(0, 645 * mm, 280 * mm), V(0, 642.5 * mm, 262 * mm), V(1 * mm, 642.4 * mm, 160 * mm), V(9 * mm, 642.4 * mm, 40 * mm), V(20 * mm, 632 * mm, 14 * mm), V(14 * mm, 610 * mm, -4 * mm), V(3 * mm, 580 * mm, -13.2 * mm), V(0, 400 * mm, -13.2 * mm), V(0, 200 * mm, -13.2 * mm), V(0, 60 * mm, -13.2 * mm), V(0, 34 * mm, -13.2 * mm)], 1.7 * mm, 70, 8));
    for (const y of [70, 240, 410, 560]) k.add(black, lathe([[11 * mm, -3 * mm], [12 * mm, -3 * mm], [12 * mm, 3 * mm], [11 * mm, 3 * mm]], 24), 0, y * mm, 0); for (const y of [70, 240, 410, 560]) k.add(black, cbox(5 * mm, 6 * mm, 5 * mm, 0.8 * mm), 0, y * mm, -13 * mm);
    for (const z of [90, 210]) k.add(black, cbox(5 * mm, 14 * mm, 6 * mm, 0.8 * mm), 3 * mm, 647 * mm, z * mm);
    k.at(frame([0, 30 * mm, -10.5 * mm], [0, 0, -1], [0, 1, 0])); k.add(black, cbox(10 * mm, 10 * mm, 8 * mm, 1.4 * mm), 0, 0, 1 * mm);
    k.into(stand);
  }
  root.add(stand);

  const head = part('camera', '카메라', 'USB 카메라(UVC)입니다. 렌즈가 정확히 아래를 향해 책상 위 약 74 × 56 cm 를 봅니다. 보드에서는 /dev/video 장치로 인식됩니다.');
  {
    const k = new Kit(), y = LENS[1]; k.at(new THREE.Matrix4().setPosition(LENS[0], y, LENS[2]));
    k.add(black, slab(rrect(60 * mm, 44 * mm, 7 * mm), 13.6 * mm, 2.4 * mm, 4, 6 * mm)); k.add(black, slab(rrect(60 * mm, 44 * mm, 7 * mm), 14.2 * mm, 2.4 * mm, 4, 19.8 * mm));       // two shells, joint between them
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.add(rubber, box(0.05 * mm, 1.1 * mm, 22 * mm), s * 30.02 * mm, (23 + i * 2) * mm - 1 * mm, 0);
    k.add(black, cbox(22 * mm, 8 * mm, 26 * mm, 1.5 * mm), 0, 34.5 * mm, 0);                                                                                          // saddle gripping the boom
    k.at(frame([LENS[0], y, LENS[2]], [0, -1, 0], [0, 0, -1])); const L = p => latheZ(p.map(([r, h]) => [r * mm, h * mm]), 40);
    k.add(black, L([[16.4, -7], [16.4, -4], [15.6, -3.4], [15.6, -2], [15.9, -1.6], [15.9, 0], [14.6, 1.6], [12.4, 1.6], [11.6, 0.6], [10.6, 0.4], [10.6, -0.2], [9.6, -0.4]]));   // lens barrel with focus ring
    for (let i = 0; i < 36; i++) k.add(black, box(0.7 * mm, 1.2 * mm, 2.4 * mm), Math.cos(i / 18 * Math.PI) * 16.3 * mm, Math.sin(i / 18 * Math.PI) * 16.3 * mm, -5.4 * mm, 0, 0, i / 18 * Math.PI);
    k.add(glass, L([[9.8, -0.3], [7.6, 1.2], [4.6, 2.3], [0, 2.8]])); k.add(rubber, L([[3.4, 2.56], [2, 2.75], [0, 2.86]]));
    k.into(head);
    const p = prints([{ w: 0.04, d: 0.006, m: frame([0, y + 13 * mm, LENS[2] + 22.05 * mm], [0, 0, 1], [0, 1, 0]), draw: g => { g.fillStyle = '#b9bdc2'; silkText(g, 'OVERHEAD CAM  62°', 0, 0, 2.6); } }], 30);
    if (p) head.add(p);
  }
  const led = mk(new THREE.SphereGeometry(0.0022, 12, 8), std(0x10240f, 0.4, 0, { emissive: 0x4dff6a, emissiveIntensity: 0 }), LENS[0] + 0.02, LENS[1] + 0.006, LENS[2] + 0.012);
  led.castShadow = false;
  head.add(led);
  root.add(head);

  Object.assign(root.userData, {
    kind: 'peripheral', peripheralType: 'cam_stand', title: '오버헤드 카메라 (거치대)',
    desc: '로봇팔 앞 책상을 위에서 내려다보는 USB 카메라입니다. USB 플러그를 보드에 꽂으면 /dev/video 장치가 됩니다. 보드의 프로그램이 이 영상에서 블록을 찾아 팔을 움직입니다. 영상은 서버가 그려 보내므로(책상·블록·놓는 자리·로봇팔, 그 밖의 물건은 상자 모양) 화면을 닫아도 계속 나옵니다.',
    size: { x: 0.16, y: 0.67, z: 0.16 }, ports: [],
    camera: { pos: LENS, dir: [0, -1, 0.0001], up: [0, 0, -1], fovDeg: 62 },
    led, leds: [led],
    cables: [{ id: 'usb', plugType: 'usb-a', origin: [0, 0.03, -0.011], dir: [0, 0, -1], length: 1.8 }],
  });
  root.userData.part = { id: 'cam_stand', name: root.userData.title, desc: root.userData.desc };
  return root;
}
