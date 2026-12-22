// An overhead camera: a small USB camera on a boom stand, looking straight
// down at the desk. It watches the area in front of a robot arm so a program
// on the board can find the blocks in its picture.
// Object frame: Y up, the pole stands at the origin, the boom reaches toward +Z.
// Units: metres. The lens position and view angle are the same numbers the
// server uses to draw this camera's picture (server/lab.js, CAM_STAND).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const LENS = [0, 0.62, 0.3];
const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const mk = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
function part(id, name, desc) { const g = new THREE.Group(); g.name = id; g.userData.part = { id, name, desc }; return g; }

export function build() {
  const root = new THREE.Group();
  root.name = 'cam_stand';
  const black = std(0x1b1c1f, 0.55, 0.2), steel = std(0x9aa0a8, 0.35, 0.85), glass = std(0x0a0d14, 0.08, 0.6), rubber = std(0x0d0d0e, 0.95);

  const stand = part('stand', '거치대', '무거운 받침과 기둥, 가로대로 된 카메라 거치대입니다. 렌즈를 책상 위 62 cm 높이에 붙잡아 둡니다.');
  stand.add(mk(new THREE.CylinderGeometry(0.075, 0.08, 0.016, 48), black, 0, 0.008, 0));
  stand.add(mk(new THREE.CylinderGeometry(0.077, 0.077, 0.003, 48), rubber, 0, 0.0015, 0));
  stand.add(mk(new THREE.CylinderGeometry(0.011, 0.011, 0.64, 24), steel, 0, 0.016 + 0.32, 0));
  stand.add(mk(new RoundedBoxGeometry(0.036, 0.04, 0.036, 2, 0.004), black, 0, 0.65, 0));                 // clamp block joining pole and boom
  const boom = mk(new THREE.CylinderGeometry(0.008, 0.008, 0.33, 20), steel, 0, 0.652, 0.155);
  boom.rotation.x = Math.PI / 2;
  stand.add(boom);
  const knob = mk(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 16), black, 0.028, 0.65, 0);
  knob.rotation.z = Math.PI / 2;
  stand.add(knob);
  root.add(stand);

  const head = part('camera', '카메라', 'USB 카메라(UVC)입니다. 렌즈가 정확히 아래를 향해 책상 위 약 74 × 56 cm 를 봅니다. 보드에서는 /dev/video 장치로 인식됩니다.');
  head.add(mk(new RoundedBoxGeometry(0.06, 0.028, 0.044, 3, 0.005), black, LENS[0], LENS[1] + 0.02, LENS[2]));
  head.add(mk(new THREE.CylinderGeometry(0.014, 0.016, 0.012, 32), black, LENS[0], LENS[1] + 0.004, LENS[2]));
  head.add(mk(new THREE.CylinderGeometry(0.0095, 0.0095, 0.002, 32), glass, LENS[0], LENS[1] - 0.002, LENS[2]));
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
