// USB (UVC) webcam, Logitech C920-style bar body on a mini tripod.
// Units: metres, Y up, lens toward +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
function micTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#2b2c30'; g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#07070a';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) {
    g.beginPath(); g.arc(4 + x * 8 + (y % 2 ? 4 : 0), 4 + y * 8, 2.3, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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
  const micTex = micTexture();
  const mMic = new THREE.MeshStandardMaterial({ color: micTex ? 0xffffff : 0x232428, map: micTex, roughness: 0.85 });
  const mLed = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x39a8ff, emissiveIntensity: 1.6 });
  const mMetal = new THREE.MeshStandardMaterial({ color: 0x8d9096, roughness: 0.35, metalness: 0.85 });
  const mRubber = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.95 });

  const frontZ = BODY_D / 2;

  // --- head -----------------------------------------------------------------------
  const gBody = part(inner, 'body', '웹캠 본체',
    '이미지 센서와 USB 영상(UVC) 컨트롤러가 들어 있는 본체입니다. 촬영한 영상을 MJPEG/YUY2로 압축해 USB로 내보냅니다.');
  gBody.add(mk(new RoundedBoxGeometry(BODY_W, BODY_H, BODY_D, 5, 0.0095), mBody, 0, LENS_Y, 0));
  gBody.add(mk(new RoundedBoxGeometry(BODY_W - 0.006, BODY_H - 0.006, 0.002, 3, 0.001), mFace, 0, LENS_Y, frontZ - 0.0006));

  const gLens = part(inner, 'lens', '렌즈',
    '빛을 모아 이미지 센서에 상을 맺는 유리 렌즈입니다. 화각은 약 60°이며, 가상 머신에는 이 렌즈 위치에서 본 장면이 /dev/video 장치로 들어갑니다.');
  const cyl = (r, h, mat, z, seg = 32) => { const m = mk(new THREE.CylinderGeometry(r, r, h, seg), mat, 0, LENS_Y, z); m.rotation.x = Math.PI / 2; return m; };
  gLens.add(cyl(0.0125, 0.003, mRing, frontZ + 0.0012));
  gLens.add(cyl(0.0105, 0.0032, mBlack, frontZ + 0.0013));
  gLens.add(cyl(0.0078, 0.0034, mGlass, frontZ + 0.0014));
  gLens.add(cyl(0.0042, 0.0036, mIris, frontZ + 0.0014));
  gLens.add(cyl(0.0018, 0.0038, mBlack, frontZ + 0.0014));

  const gMic = part(inner, 'microphones', '스테레오 마이크',
    '렌즈 양옆 그릴 뒤에 있는 마이크 2개입니다. USB 오디오 장치로도 함께 인식됩니다.');
  for (const s of [-1, 1]) gMic.add(mk(new RoundedBoxGeometry(0.019, 0.013, 0.0012, 2, 0.0005), mMic, s * 0.030, LENS_Y, frontZ + 0.0004));

  const gLed = part(inner, 'activity-led', '동작 표시 LED',
    '카메라가 영상을 스트리밍하는 동안 켜지는 표시등입니다.');
  const led = mk(new RoundedBoxGeometry(0.0012, 0.009, 0.0008, 1, 0.0003), mLed, 0.0158, LENS_Y, frontZ + 0.0007);
  led.castShadow = false;
  gLed.add(led);
  const led2 = mk(led.geometry, mLed, -0.0158, LENS_Y, frontZ + 0.0007);
  led2.castShadow = false;
  gLed.add(led2);

  // --- mini tripod -----------------------------------------------------------------
  const gTri = part(inner, 'tripod', '미니 삼각대',
    '카메라를 책상 위에 세우고 방향을 조절하는 삼각대입니다. 1/4인치 나사와 볼 헤드로 본체와 연결됩니다.');
  const bodyBottom = LENS_Y - BODY_H / 2;
  gTri.add(mk(new THREE.CylinderGeometry(0.011, 0.011, 0.003, 20), mBlack, 0, bodyBottom - 0.0015, 0));      // mount plate
  gTri.add(mk(new THREE.CylinderGeometry(0.003, 0.003, 0.006, 10), mMetal, 0, bodyBottom - 0.006, 0));      // 1/4" stud
  gTri.add(mk(new THREE.SphereGeometry(0.0075, 20, 14), mMetal, 0, bodyBottom - 0.014, 0));                 // ball head
  const hubY = bodyBottom - 0.030;
  gTri.add(mk(new THREE.CylinderGeometry(0.0095, 0.011, 0.020, 20), mBlack, 0, hubY, 0));                   // hub / socket
  const knob = mk(new THREE.CylinderGeometry(0.004, 0.004, 0.012, 12), mBlack, 0.014, hubY + 0.003, 0);
  knob.rotation.z = Math.PI / 2;
  gTri.add(knob);
  const legTop = new THREE.Vector3(0, hubY - 0.006, 0);
  const FOOT_R = 0.058, FOOT_BALL = 0.0048;
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const deg of [90, 210, 330]) {
    const a = THREE.MathUtils.degToRad(deg);
    const dirXZ = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const a0 = legTop.clone().addScaledVector(dirXZ, 0.007);
    const b0 = new THREE.Vector3(dirXZ.x * FOOT_R, FOOT_BALL, dirXZ.z * FOOT_R);
    const d = b0.clone().sub(a0);
    const leg = mk(new THREE.CylinderGeometry(0.0042, 0.0034, d.length(), 12), mBlack);
    leg.position.copy(a0).add(b0).multiplyScalar(0.5);
    leg.quaternion.setFromUnitVectors(yAxis, d.clone().normalize().negate());   // thick end at the hub
    gTri.add(leg);
    gTri.add(mk(new THREE.SphereGeometry(FOOT_BALL, 12, 10), mRubber, b0.x, b0.y, b0.z));
  }

  // --- cable strain relief (rear) ------------------------------------------------------
  const gCable = part(inner, 'cable-exit', 'USB 케이블 인입부',
    '본체 뒤에서 나오는 고정식 USB 케이블입니다. 끝의 USB-A 플러그를 보드에 꽂으면 UVC 카메라로 인식됩니다.');
  const relief = mk(new THREE.CylinderGeometry(0.003, 0.0024, 0.008, 12), mRubber, 0, LENS_Y, -BODY_D / 2 - 0.003);
  relief.rotation.x = Math.PI / 2;
  gCable.add(relief);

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
