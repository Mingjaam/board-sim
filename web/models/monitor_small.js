// 7-inch 1024x600 HDMI bench display (SBC-style), leaning back on a kickstand.
// Units: metres, Y up, screen toward +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const ACTIVE_W = 0.1542, ACTIVE_H = 0.0859;   // 7" 1024x600 active area (datasheet)
const BODY_W = 0.165, BODY_H = 0.105, BODY_T = 0.012;
const TILT = THREE.MathUtils.degToRad(10);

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
  root.name = 'monitor_small';
  const inner = new THREE.Group();
  root.add(inner);

  const mShell = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.6, metalness: 0.05 });
  const mGlass = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.12, metalness: 0.3 });
  const mDark = new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.9 });
  const mMetal = new THREE.MeshStandardMaterial({ color: 0xc6c9ce, roughness: 0.3, metalness: 0.9 });
  const mLed = new THREE.MeshStandardMaterial({ color: 0x66ff88, emissive: 0x22ff55, emissiveIntensity: 1.5 });
  const mRubber = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.95 });
  const mScreen = new THREE.MeshBasicMaterial({ color: 0x05070a });

  // Tilted body: pivot at bottom centre of the case, y 0..BODY_H, z -T/2..T/2
  const tilt = new THREE.Group();
  tilt.rotation.x = -TILT;
  inner.add(tilt);

  const gBody = part(tilt, 'case', '디스플레이 케이스',
    '7인치 IPS LCD 패널과 HDMI 구동 보드를 감싸는 플라스틱 케이스입니다. 싱글보드 컴퓨터 옆에 두고 쓰는 소형 벤치 디스플레이입니다.');
  gBody.add(mk(new RoundedBoxGeometry(BODY_W, BODY_H, BODY_T, 3, 0.003), mShell, 0, BODY_H / 2, 0));
  gBody.add(mk(new RoundedBoxGeometry(BODY_W - 0.004, BODY_H - 0.004, 0.001, 2, 0.0005), mGlass, 0, BODY_H / 2, BODY_T / 2));
  // rubber feet on the bottom edge
  for (const s of [-1, 1]) gBody.add(mk(new RoundedBoxGeometry(0.018, 0.002, 0.010, 2, 0.0008), mRubber, s * 0.06, -0.0006, 0));

  const screenCY = BODY_H / 2 + 0.002;
  const gScreen = part(tilt, 'screen', '화면 (액티브 영역)',
    '1024 × 600 해상도의 7인치 LCD 표시 영역(154.2 × 85.9 mm)입니다. 보드의 HDMI 출력이 그대로 표시됩니다.');
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(ACTIVE_W, ACTIVE_H), mScreen);
  screen.position.set(0, screenCY, BODY_T / 2 + 0.0008);
  screen.name = 'screen';
  gScreen.add(screen);

  const gLed = part(tilt, 'power-led', '전원 LED',
    'USB 전원이 들어오고 백라이트가 켜져 있으면 녹색으로 빛나는 표시등입니다.');
  const led = mk(new THREE.CylinderGeometry(0.0009, 0.0009, 0.0006, 12), mLed, BODY_W / 2 - 0.012, 0.0052, BODY_T / 2 + 0.0006);
  led.rotation.x = Math.PI / 2; led.castShadow = false;
  gLed.add(led);

  // rear driver-board housing
  const backZ = -BODY_T / 2;
  const gDrv = part(tilt, 'driver-board', 'HDMI 구동 보드 커버',
    'HDMI 신호를 LCD 패널용 신호(LVDS/TTL)로 바꿔 주는 컨트롤러 보드가 들어 있습니다. 백라이트 전원도 여기서 만듭니다.');
  gDrv.add(mk(new RoundedBoxGeometry(0.100, 0.062, 0.009, 3, 0.003), mShell, 0, 0.056, backZ - 0.004));
  const vent = new THREE.BoxGeometry(0.03, 0.0012, 0.0005);
  for (let i = 0; i < 5; i++) gDrv.add(mk(vent, mDark, 0, 0.066 + i * 0.004, backZ - 0.0086));

  // ports on the left side (viewer's right from behind) of the housing: HDMI + micro-USB power
  const sideX = -0.050;
  const gHdmi = part(tilt, 'hdmi-in', 'HDMI 입력',
    '보드에서 오는 영상 신호가 들어오는 HDMI 단자입니다. 여기서 나온 짧은 HDMI 케이블을 보드에 꽂습니다.');
  gHdmi.add(mk(new THREE.BoxGeometry(0.003, 0.0155, 0.0062), mMetal, sideX - 0.0006, 0.064, backZ - 0.0045));
  gHdmi.add(mk(new THREE.BoxGeometry(0.0032, 0.0135, 0.0042), mDark, sideX - 0.0007, 0.064, backZ - 0.0045));
  const hdmiMark = new THREE.Object3D();
  hdmiMark.position.set(sideX - 0.002, 0.064, backZ - 0.0045);
  tilt.add(hdmiMark);

  const gUsb = part(tilt, 'usb-power', 'Micro-USB 전원/터치 단자',
    '디스플레이에 5 V 전원을 공급하는 Micro-USB 단자입니다. 터치 모델에서는 터치 입력 신호도 이 선으로 전달됩니다.');
  gUsb.add(mk(new THREE.BoxGeometry(0.003, 0.0078, 0.003), mMetal, sideX - 0.0006, 0.042, backZ - 0.004));
  gUsb.add(mk(new THREE.BoxGeometry(0.0032, 0.0064, 0.0018), mDark, sideX - 0.0007, 0.042, backZ - 0.004));

  const gBtn = part(tilt, 'osd-buttons', '밝기/메뉴 버튼',
    '백라이트 밝기와 화면 설정을 바꾸는 버튼입니다.');
  for (let i = 0; i < 4; i++) {
    const b = mk(new THREE.CylinderGeometry(0.0022, 0.0022, 0.0015, 12), mDark, 0.050 + 0.0005, 0.040 + i * 0.009, backZ - 0.0045);
    b.rotation.z = Math.PI / 2;
    gBtn.add(b);
  }

  // kickstand (built in un-tilted space so it reaches the desk exactly)
  inner.updateMatrixWorld(true);
  const ground = new THREE.Vector3(0, -0.0016, -0.005).applyEuler(tilt.rotation).y;   // lowest point of body
  const hinge = new THREE.Vector3(0, 0.080, backZ - 0.0105).applyEuler(tilt.rotation);
  const L = 0.088;
  const drop = hinge.y - ground - 0.0018;
  const ang = Math.acos(drop / L);
  const tip = new THREE.Vector3(0, ground + 0.0018, hinge.z - L * Math.sin(ang));
  const gStand = part(inner, 'kickstand', '킥스탠드',
    '뒤로 펼쳐 디스플레이를 약 10° 기울여 세우는 접이식 받침대입니다.');
  const stand = mk(new RoundedBoxGeometry(0.060, L, 0.003, 2, 0.0012), mShell);
  stand.position.copy(hinge).add(tip).multiplyScalar(0.5);
  stand.rotation.x = ang;      // top toward +Z (hinge), bottom toward -Z (tip)
  gStand.add(stand);
  const hingeBar = mk(new THREE.CylinderGeometry(0.002, 0.002, 0.064, 12), mMetal, 0, hinge.y, hinge.z);
  hingeBar.rotation.z = Math.PI / 2;
  gStand.add(hingeBar);
  const foot = mk(new THREE.CylinderGeometry(0.0018, 0.0018, 0.060, 10), mRubber, 0, tip.y, tip.z);
  foot.rotation.z = Math.PI / 2;
  gStand.add(foot);

  // --- finalise ---------------------------------------------------------------
  const box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  root.updateMatrixWorld(true);
  const size = box.getSize(new THREE.Vector3());
  const hp = hdmiMark.getWorldPosition(new THREE.Vector3());

  root.userData.kind = 'peripheral';
  root.userData.peripheralType = 'monitor_small';
  root.userData.title = '7인치 HDMI 디스플레이';
  root.userData.desc = '싱글보드 컴퓨터용 7인치 1024×600 HDMI 벤치 디스플레이입니다. 짧은 HDMI 케이블을 보드에 꽂으면 가상 머신의 화면이 표시됩니다.';
  root.userData.part = { id: 'monitor_small', name: '7인치 HDMI 디스플레이', desc: root.userData.desc };
  root.userData.size = { x: size.x, y: size.y, z: size.z };
  root.userData.screen = screen;
  root.userData.screenSize = { width: ACTIVE_W, height: ACTIVE_H, pixels: [1024, 600] };
  root.userData.led = led;
  root.userData.cables = [
    { id: 'hdmi', plugType: 'hdmi', origin: [hp.x, hp.y, hp.z], dir: [0, 0, -1], length: 0.5 },
  ];
  return root;
}
