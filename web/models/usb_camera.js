// USB (UVC) webcam, Logitech C920-style bar body on a mini tripod.
// Units: metres, Y up, lens toward +Z.
import * as THREE from 'three';
import { Kit, mm, rrect, extrude, latheZ, lathe, cbox, frame, sleeve, prints, silkText } from './detail.js';

const BODY_W = 0.094, BODY_H = 0.029, BODY_D = 0.024;   // C920 head: 94 x 29 x 24 mm
const LENS_Y = 0.125;                                   // optical centre height above desk

function mk(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function part(parent, id, name, desc) {
  const g = new THREE.Group();
  g.name = id;
  g.userData.part = { id, name, desc };
  parent.add(g);
  return g;
}
export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'usb_camera';
  const inner = new THREE.Group();
  root.add(inner);

  const mBody = new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.7, metalness: 0.05 });
  const mFace = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.15, metalness: 0.4 });
  const mRing = new THREE.MeshStandardMaterial({ color: 0x3a3c41, roughness: 0.35, metalness: 0.85 });
  const mGlass = new THREE.MeshPhysicalMaterial({ color: 0x0a1020, roughness: 0.05, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03 });
  const mIris = new THREE.MeshStandardMaterial({ color: 0x1b2a55, roughness: 0.2, metalness: 0.6 });
  const mBlack = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9 });
  const mMic = new THREE.MeshStandardMaterial({ color: 0x232428, roughness: 0.85 });
  const mLed = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x39a8ff, emissiveIntensity: 1.6 });
  const mMetal = new THREE.MeshStandardMaterial({ color: 0x8d9096, roughness: 0.35, metalness: 0.85 });
  const mRubber = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.95 });

  const frontZ = BODY_D / 2;

  // --- head -----------------------------------------------------------------------
  const gBody = part(inner, 'body', '웹캠 본체',
    '이미지 센서와 USB 영상(UVC) 컨트롤러가 들어 있는 본체입니다. 촬영한 영상을 MJPEG/YUY2로 압축해 USB로 내보냅니다.');
  {
    const k = new Kit(), pill = i => rrect(BODY_W - 2 * i, BODY_H - 2 * i, 13 * mm - i, 0, LENS_Y);
    k.add(mBody, extrude(pill(0), BODY_D - 5 * mm, 5 * mm, 5, -frontZ)); k.add(mBody, extrude(pill(0), 5.4 * mm, 1.2 * mm, 3, frontZ - 5.2 * mm));   // rear shell, front frame; the joint shows between them
    k.add(mFace, extrude(pill(2 * mm), 1 * mm, 0.3 * mm, 2, frontZ - 0.5 * mm));
    k.at(frame([0, LENS_Y, -frontZ], [0, 0, -1], [0, 1, 0])); for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.add(mBlack, extrude(rrect(1.2 * mm, 9 * mm, 0.6 * mm), 0.05 * mm, 0, 4), s * (18 + i * 2.6) * mm, 0, 0);
    k.into(gBody);
  }

  const gLens = part(inner, 'lens', '렌즈',
    '빛을 모아 이미지 센서에 상을 맺는 유리 렌즈입니다. 화각은 약 60°이며, 가상 머신에는 이 렌즈 위치에서 본 장면이 /dev/video 장치로 들어갑니다.');
  {
    const k = new Kit(), z = frontZ, f = pts => latheZ(pts.map(([r, h]) => [r * mm, z + h * mm]), 40);
    k.at(new THREE.Matrix4().setPosition(0, LENS_Y, 0));
    k.add(mRing, f([[13, 0], [13, 1.9], [12.4, 2.7], [11.2, 2.7], [10.8, 2.3]]));                          // machined ring
    k.add(mBlack, f([[10.8, 2.5], [9.6, 1.8], [9.6, 1.4], [8.6, 1.2], [8.6, 0.9], [7.6, 0.7]]));           // stepped baffles
    k.add(mGlass, f([[7.8, 0.8], [6.4, 1.7], [4.6, 2.35], [2.4, 2.75], [0, 2.9]]));                         // front element
    k.add(mIris, f([[4.1, 2.44], [3.2, 2.66], [2.1, 2.84]])); k.add(mBlack, f([[2.1, 2.86], [1, 2.95], [0, 2.98]]));
    k.into(gLens);
  }
  const face = [];

  const gMic = part(inner, 'microphones', '스테레오 마이크',
    '렌즈 양옆 그릴 뒤에 있는 마이크 2개입니다. USB 오디오 장치로도 함께 인식됩니다.');
  {
    const k = new Kit();
    for (const s of [-1, 1]) {
      k.add(mMic, extrude(rrect(17 * mm, 14 * mm, 5 * mm, s * 30 * mm, LENS_Y), 0.6 * mm, 0.2 * mm, 5, frontZ + 0.3 * mm));
      face.push({ w: 0.016, d: 0.013, m: frame([s * 30 * mm, LENS_Y, frontZ + 0.93 * mm], [0, 0, 1], [0, 1, 0]), draw: g => { g.fillStyle = '#030304'; for (let y = -5; y <= 5; y++) for (let x = -7; x <= 7; x++) { const X = x + (y & 1 ? 0.5 : 0), Y = y * 1.05; if (Math.hypot(Math.max(0, Math.abs(X) - 3), Math.max(0, Math.abs(Y) - 1.8)) < 4) { g.beginPath(); g.arc(X, Y, 0.3, 0, 7); g.fill(); } } } });
    }
    k.into(gMic);
  }
  face.push({ w: 0.03, d: 0.005, m: frame([0, LENS_Y + BODY_H / 2 + 0.02 * mm, 0], [0, 1, 0], [0, 0, -1]), draw: g => { g.fillStyle = '#8b8f94'; silkText(g, 'HD 1080p', 0, 0, 3.2); } });
  const p = prints(face, 40); if (p) gMic.add(p);

  const gLed = part(inner, 'activity-led', '동작 표시 LED',
    '카메라가 영상을 스트리밍하는 동안 켜지는 표시등입니다.');
  const led = mk(cbox(0.0012, 0.007, 0.0008, 0.0003), mLed, 0.0168, LENS_Y, frontZ + 0.0007);
  led.castShadow = false;
  gLed.add(led);
  const led2 = mk(led.geometry, mLed, -0.0168, LENS_Y, frontZ + 0.0007);
  led2.castShadow = false;
  gLed.add(led2);

  // --- mini tripod -----------------------------------------------------------------
  const gTri = part(inner, 'tripod', '미니 삼각대',
    '카메라를 책상 위에 세우고 방향을 조절하는 삼각대입니다. 1/4인치 나사와 볼 헤드로 본체와 연결됩니다.');
  const bodyBottom = LENS_Y - BODY_H / 2;
  const hubY = bodyBottom - 0.030, k = new Kit();
  k.add(mBlack, lathe([[0, -3 * mm], [10.4 * mm, -3 * mm], [11 * mm, -2.4 * mm], [11 * mm, 0], [0, 0.4 * mm]], 28), 0, bodyBottom, 0);                       // mount plate
  k.add(mRubber, lathe([[9.8 * mm, 0], [9.8 * mm, 0.3 * mm], [0, 0.3 * mm]], 28), 0, bodyBottom, 0);
  k.add(mMetal, lathe([[4.6 * mm, -5.6 * mm], [4.6 * mm, -3 * mm]], 6), 0, bodyBottom, 0); k.add(mMetal, new THREE.CylinderGeometry(3 * mm, 3 * mm, 6 * mm, 16), 0, bodyBottom - 6 * mm, 0);
  k.add(mMetal, new THREE.SphereGeometry(7.5 * mm, 26, 18), 0, bodyBottom - 14 * mm, 0);                                                                     // ball head
  k.add(mBlack, lathe([[0, -10 * mm], [10 * mm, -10 * mm], [11 * mm, -9 * mm], [10.6 * mm, 4 * mm], [9.6 * mm, 4.6 * mm], [9.6 * mm, 5.6 * mm], [9.9 * mm, 6 * mm], [9.6 * mm, 12.4 * mm], [8.4 * mm, 13.2 * mm], [7.2 * mm, 12.6 * mm]], 30), 0, hubY, 0);   // socket collar
  {                                                                                                                                                           // knurled lock knob
    const s = new THREE.Shape(); for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, r = (i % 2 ? 4.6 : 4.1) * mm; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
    k.at(frame([9 * mm, hubY + 3 * mm, 0], [1, 0, 0], [0, 1, 0])); k.add(mMetal, new THREE.CylinderGeometry(1.6 * mm, 1.6 * mm, 5 * mm, 12), 0, 0, 2.5 * mm, Math.PI / 2); k.add(mBlack, extrude(s, 7 * mm, 0.6 * mm, 1, 4 * mm)); k.at();
  }
  const legTop = new THREE.Vector3(0, hubY - 0.006, 0);
  const FOOT_R = 0.058, FOOT_BALL = 0.0048;
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const deg of [90, 210, 330]) {
    const a = THREE.MathUtils.degToRad(deg);
    const dirXZ = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const a0 = legTop.clone().addScaledVector(dirXZ, 0.007);
    const b0 = new THREE.Vector3(dirXZ.x * FOOT_R, FOOT_BALL, dirXZ.z * FOOT_R);
    const d = b0.clone().sub(a0);
    const dir = d.clone().normalize(), L = d.length();
    k.at(frame(a0.toArray(), dir.toArray(), [0, 1, 0]));
    k.add(mBlack, latheZ([[0, -3 * mm], [4.2 * mm, -3 * mm], [4.3 * mm, 0], [4.1 * mm, L * 0.45], [3.7 * mm, L * 0.46], [3.5 * mm, L * 0.86]], 16));
    k.add(mRubber, latheZ([[3.5 * mm, L * 0.85], [4.3 * mm, L * 0.86], [4.3 * mm, L * 0.92], [3.9 * mm, L * 0.93], [4.4 * mm, L * 0.95], [4 * mm, L]], 16));
    k.at(); k.add(mRubber, new THREE.SphereGeometry(FOOT_BALL, 16, 12), b0.x, b0.y, b0.z);
    k.at(frame([dirXZ.x * 9.6 * mm, hubY - 6 * mm, dirXZ.z * 9.6 * mm], [dirXZ.z, 0, -dirXZ.x], [0, 1, 0])); k.add(mMetal, new THREE.CylinderGeometry(1.4 * mm, 1.4 * mm, 9.6 * mm, 12), 0, 0, 0, Math.PI / 2); k.at();       // hinge pin
  }
  k.into(gTri);

  // --- cable strain relief (rear) ------------------------------------------------------
  const gCable = part(inner, 'cable-exit', 'USB 케이블 인입부',
    '본체 뒤에서 나오는 고정식 USB 케이블입니다. 끝의 USB-A 플러그를 보드에 꽂으면 UVC 카메라로 인식됩니다.');
  const relief = mk(new THREE.CylinderGeometry(0.003, 0.0024, 0.008, 12), mRubber, 0, LENS_Y, -BODY_D / 2 - 0.003);
  relief.rotation.x = Math.PI / 2;
  gCable.add(relief);
  { const c = new Kit(); c.at(frame([0, LENS_Y, -BODY_D / 2 + 0.5 * mm], [0, 0, -1], [0, 1, 0])); c.add(mRubber, sleeve(3.2 * mm, 2.4 * mm, 7.5 * mm, 4)); c.into(gCable); }

  const lensMark = new THREE.Object3D(); lensMark.position.set(0, LENS_Y, frontZ + 0.0032); inner.add(lensMark);
  const cableMark = new THREE.Object3D(); cableMark.position.set(0, LENS_Y, -BODY_D / 2 - 0.007); inner.add(cableMark);

  // --- finalise ---------------------------------------------------------------
  const box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  root.updateMatrixWorld(true);
  const size = box.getSize(new THREE.Vector3());
  const lp = lensMark.getWorldPosition(new THREE.Vector3());
  const cp = cableMark.getWorldPosition(new THREE.Vector3());

  root.userData.kind = 'peripheral';
  root.userData.peripheralType = 'usb_camera';
  root.userData.title = 'USB 웹캠';
  root.userData.desc = '미니 삼각대에 올린 USB 웹캠(UVC)입니다. USB-A 플러그를 보드에 꽂으면 /dev/video 장치로 인식되고, 렌즈가 바라보는 실험실 장면이 실제 영상으로 가상 머신에 전달됩니다.';
  root.userData.part = { id: 'usb_camera', name: 'USB 웹캠', desc: root.userData.desc };
  root.userData.size = { x: size.x, y: size.y, z: size.z };
  root.userData.camera = { pos: [lp.x, lp.y, lp.z], dir: [0, 0, 1], up: [0, 1, 0], fovDeg: 60 };
  root.userData.led = led;
  root.userData.leds = [led, led2];
  root.userData.cables = [
    { id: 'usb', plugType: 'usb-a', origin: [cp.x, cp.y, cp.z], length: 1.5 },
  ];
  return root;
}
