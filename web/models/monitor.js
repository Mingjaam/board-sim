// 24-inch (23.8") 16:9 desktop monitor. Units: metres, Y up, front (screen) toward +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const ACTIVE_W = 0.527, ACTIVE_H = 0.296;      // active area (given)
const BORDER = 0.006, CHIN = 0.018;            // side/top border, bottom chin
const OUT_W = ACTIVE_W + BORDER * 2;           // 0.539
const OUT_H = ACTIVE_H + BORDER + CHIN;        // 0.320
const PANEL_T = 0.012;                         // edge thickness
const PANEL_BOTTOM = 0.090;                    // panel bottom above desk
const FRONT_Z = 0.012;                         // z of the front glass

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
  root.name = 'monitor';
  const inner = new THREE.Group();
  root.add(inner);

  const mShell = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.55, metalness: 0.1 });
  const mBack = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.8, metalness: 0.05 });
  const mChin = new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.45, metalness: 0.2 });
  const mStand = new THREE.MeshStandardMaterial({ color: 0x9a9da3, roughness: 0.38, metalness: 0.75 });
  const mDark = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.9 });
  const mMetal = new THREE.MeshStandardMaterial({ color: 0xc6c9ce, roughness: 0.3, metalness: 0.9 });
  const mBlue = new THREE.MeshStandardMaterial({ color: 0x1c4fa8, roughness: 0.6 });
  const mLed = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdfeaff, emissiveIntensity: 1.4, roughness: 0.4 });
  const mScreen = new THREE.MeshBasicMaterial({ color: 0x05070a });

  const panelCY = PANEL_BOTTOM + OUT_H / 2;                 // 0.25
  const screenCY = PANEL_BOTTOM + CHIN + ACTIVE_H / 2;      // 0.256

  // --- panel housing -------------------------------------------------------
  const gPanel = part(inner, 'panel', 'LCD 패널 하우징',
    '23.8인치 IPS LCD 패널과 백라이트를 감싸는 얇은 케이스입니다. 테두리(베젤)는 좌우·상단 약 6 mm, 하단 약 18 mm입니다.');
  gPanel.add(mk(new RoundedBoxGeometry(OUT_W, OUT_H, PANEL_T, 3, 0.003), mShell, 0, panelCY, FRONT_Z - PANEL_T / 2));
  gPanel.add(mk(new RoundedBoxGeometry(OUT_W - 0.001, CHIN - 0.001, 0.0018, 2, 0.0008), mChin, 0, PANEL_BOTTOM + CHIN / 2, FRONT_Z));

  // rear bulge (electronics + backlight driver)
  const gRear = part(inner, 'rear-cover', '후면 커버',
    '전원부와 영상 처리 보드(스케일러)가 들어 있는 뒤쪽 볼록한 부분입니다. 아래쪽에 영상 입력 단자와 전원 단자가 있습니다.');
  gRear.add(mk(new RoundedBoxGeometry(0.40, 0.24, 0.030, 4, 0.012), mBack, 0, panelCY, -0.013));
  // vent slots
  const ventGeo = new THREE.BoxGeometry(0.012, 0.0016, 0.0006);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 9; j++) for (let k = 0; k < 4; k++) {
    gRear.add(mk(ventGeo, mDark, (i ? 1 : -1) * (0.085 + j * 0.0105), panelCY + 0.105 - k * 0.006, -0.0281 + 0.0002));
  }

  // --- screen ---------------------------------------------------------------
  const gScreen = part(inner, 'screen', '화면 (액티브 영역)',
    '보드의 HDMI 출력이 실제로 표시되는 영역입니다. 대각선 23.8인치, 16:9 비율(527 × 296 mm)이며 보드가 켜지면 부팅 화면과 데스크톱이 여기에 나타납니다.');
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(ACTIVE_W, ACTIVE_H), mScreen);
  screen.position.set(0, screenCY, FRONT_Z + 0.0004);
  screen.name = 'screen';
  gScreen.add(screen);

  // --- power LED + OSD buttons ---------------------------------------------
  const gLed = part(inner, 'power-led', '전원 LED',
    '모니터 전원 상태를 알려 주는 표시등입니다. 영상 신호가 들어오면 흰색으로 켜지고, 신호가 없으면 절전 상태로 깜빡입니다.');
  const led = mk(new THREE.BoxGeometry(0.005, 0.0014, 0.0008), mLed, 0.245, PANEL_BOTTOM + 0.006, FRONT_Z + 0.0009);
  led.castShadow = false;
  gLed.add(led);

  const gBtn = part(inner, 'osd-buttons', 'OSD 버튼',
    '밝기·명암·입력 소스를 바꾸는 화면 메뉴(OSD) 조작 버튼과 전원 버튼입니다.');
  const btnGeo = new RoundedBoxGeometry(0.009, 0.003, 0.005, 2, 0.001);
  for (let i = 0; i < 5; i++) gBtn.add(mk(btnGeo, i === 4 ? mMetal : mChin, 0.170 + i * 0.019, PANEL_BOTTOM - 0.0008, FRONT_Z - 0.006));

  // --- rear port bay --------------------------------------------------------
  const rearZ = -0.028;
  const bayY = panelCY - 0.092;
  const gPorts = part(inner, 'port-bay', '입력 단자부',
    'HDMI, DisplayPort, VGA 영상 입력과 AC 전원 입력이 모여 있는 곳입니다. 이 모델에서는 HDMI 케이블이 여기서 나와 보드의 HDMI 포트에 꽂힙니다.');
  gPorts.add(mk(new RoundedBoxGeometry(0.15, 0.028, 0.002, 2, 0.001), mDark, 0.105, bayY, rearZ + 0.0004));
  // HDMI (captive cable leaves here)
  const hdmiX = 0.055;
  gPorts.add(mk(new THREE.BoxGeometry(0.0155, 0.006, 0.003), mMetal, hdmiX, bayY, rearZ - 0.0008));
  gPorts.add(mk(new THREE.BoxGeometry(0.0135, 0.004, 0.0032), mDark, hdmiX, bayY, rearZ - 0.0009));
  // DisplayPort
  gPorts.add(mk(new THREE.BoxGeometry(0.017, 0.0055, 0.003), mMetal, 0.085, bayY, rearZ - 0.0008));
  gPorts.add(mk(new THREE.BoxGeometry(0.0155, 0.0038, 0.0032), mDark, 0.085, bayY, rearZ - 0.0009));
  // VGA (DE-15)
  gPorts.add(mk(new THREE.BoxGeometry(0.031, 0.0125, 0.004), mMetal, 0.125, bayY, rearZ - 0.001));
  gPorts.add(mk(new THREE.BoxGeometry(0.018, 0.0085, 0.0045), mBlue, 0.125, bayY, rearZ - 0.001));
  const nut = new THREE.CylinderGeometry(0.0025, 0.0025, 0.005, 6);
  for (const s of [-1, 1]) { const n = mk(nut, mMetal, 0.125 + s * 0.0125, bayY, rearZ - 0.002); n.rotation.x = Math.PI / 2; gPorts.add(n); }
  // USB upstream (type B)
  gPorts.add(mk(new THREE.BoxGeometry(0.012, 0.011, 0.003), mMetal, 0.160, bayY, rearZ - 0.0008));
  gPorts.add(mk(new THREE.BoxGeometry(0.009, 0.008, 0.0032), mDark, 0.160, bayY, rearZ - 0.0009));
  // AC inlet (IEC C14) on the other side
  const gAc = part(inner, 'ac-inlet', 'AC 전원 입력 (IEC C14)',
    '220 V 전원 코드를 꽂는 단자입니다. 모니터 내부 전원부가 패널과 백라이트에 필요한 전압으로 바꿔 줍니다.');
  gAc.add(mk(new RoundedBoxGeometry(0.034, 0.026, 0.002, 2, 0.001), mDark, -0.105, bayY, rearZ + 0.0004));
  gAc.add(mk(new THREE.BoxGeometry(0.027, 0.019, 0.003), mShell, -0.105, bayY, rearZ - 0.0006));
  for (let i = -1; i <= 1; i++) gAc.add(mk(new THREE.BoxGeometry(0.002, 0.006, 0.004), mMetal, -0.105 + i * 0.007, bayY + (i === 0 ? 0.002 : -0.002), rearZ - 0.0002));

  // --- stand -----------------------------------------------------------------
  const gStand = part(inner, 'stand', '스탠드',
    '패널을 책상 위에 세워 주는 기둥과 받침대입니다. 뒷면의 VESA 100 × 100 mm 마운트에 고정되어 있습니다.');
  gStand.add(mk(new RoundedBoxGeometry(0.245, 0.010, 0.17, 3, 0.004), mStand, 0, 0.005, 0));
  gStand.add(mk(new RoundedBoxGeometry(0.056, 0.305, 0.014, 3, 0.004), mStand, 0, 0.008 + 0.1525, -0.046));
  gStand.add(mk(new THREE.CylinderGeometry(0.04, 0.045, 0.004, 32), mStand, 0, 0.012, -0.046));
  // cable pass-through hole in the neck
  const hole = mk(new THREE.CylinderGeometry(0.016, 0.016, 0.0145, 24), mDark, 0, 0.115, -0.046);
  hole.rotation.x = Math.PI / 2; hole.scale.set(1, 1, 1.5);
  gStand.add(hole);

  const gVesa = part(inner, 'vesa-mount', 'VESA 마운트',
    '100 × 100 mm 간격의 나사 구멍 4개로 스탠드나 모니터 암을 고정하는 표준 마운트입니다.');
  gVesa.add(mk(new RoundedBoxGeometry(0.118, 0.118, 0.011, 2, 0.003), mBack, 0, panelCY, -0.0335));
  const screwGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 0.002, 12);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const s = mk(screwGeo, mMetal, sx * 0.05, panelCY + sy * 0.05, -0.0395);
    s.rotation.x = Math.PI / 2;
    gVesa.add(s);
  }

  // --- finalise ---------------------------------------------------------------
  const box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  root.updateMatrixWorld(true);
  const size = box.getSize(new THREE.Vector3());
  const off = inner.position;

  root.userData.kind = 'peripheral';
  root.userData.peripheralType = 'monitor';
  root.userData.title = '24인치 모니터';
  root.userData.desc = '23.8인치 풀HD(1920×1080) 데스크톱 모니터입니다. HDMI 케이블을 보드의 HDMI 포트에 꽂으면 가상 머신의 실제 화면 출력이 이 화면에 표시됩니다.';
  root.userData.part = { id: 'monitor', name: '24인치 모니터', desc: root.userData.desc };
  root.userData.size = { x: size.x, y: size.y, z: size.z };
  root.userData.screen = screen;
  root.userData.screenSize = { width: ACTIVE_W, height: ACTIVE_H, pixels: [1920, 1080] };
  root.userData.led = led;
  root.userData.cables = [
    { id: 'hdmi', plugType: 'hdmi', origin: [hdmiX + off.x, bayY + off.y, rearZ - 0.002 + off.z], dir: [0, 0, -1], length: 1.5 },      // straight out of the back, clear of the stand
  ];
  return root;
}
