// 24-inch (23.8") 16:9 desktop monitor. Units: metres, Y up, front (screen) toward +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, mm, std, rrect, hole, extrude, slab, lathe, cbox, box as brick, frame, screw, hdmi, sleeve, prints, silkText } from './detail.js';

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
  const mDark = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.9 }); mDark.userData.noShadow = true;      // vents and recesses
  const mMetal = new THREE.MeshStandardMaterial({ color: 0xc6c9ce, roughness: 0.3, metalness: 0.9 });
  const mBlue = new THREE.MeshStandardMaterial({ color: 0x1c4fa8, roughness: 0.6 });
  const mLed = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xdfeaff, emissiveIntensity: 1.4, roughness: 0.4 });
  const mScreen = new THREE.MeshBasicMaterial({ color: 0x05070a });

  const panelCY = PANEL_BOTTOM + OUT_H / 2;                 // 0.25
  const screenCY = PANEL_BOTTOM + CHIN + ACTIVE_H / 2;      // 0.256

  // --- panel housing -------------------------------------------------------
  const gPanel = part(inner, 'panel', 'LCD 패널 하우징',
    '23.8인치 IPS LCD 패널과 백라이트를 감싸는 얇은 케이스입니다. 테두리(베젤)는 좌우·상단 약 6 mm, 하단 약 18 mm입니다.');
  {
    const k = new Kit(), rim = rrect(OUT_W, OUT_H, 3.5 * mm, 0, panelCY); rim.holes.push(hole(ACTIVE_W + 0.6 * mm, ACTIVE_H + 0.6 * mm, 0.5 * mm, 0, screenCY));
    k.add(mShell, extrude(rrect(OUT_W, OUT_H, 3.5 * mm, 0, panelCY), PANEL_T - 0.5 * mm, 1.5 * mm, 3, FRONT_Z - PANEL_T));      // back tray
    k.add(mShell, extrude(rim, 1.3 * mm, 0.4 * mm, 2, FRONT_Z - 0.4 * mm));                                                      // front frame, the glass sits 0.5 mm behind it
    k.add(mChin, brick(OUT_W - 8 * mm, 0.3 * mm, 0.05 * mm), 0, PANEL_BOTTOM + CHIN - 1.6 * mm, FRONT_Z + 0.9 * mm);
    k.add(mDark, brick(ACTIVE_W + 1 * mm, ACTIVE_H + 1 * mm, 0.1 * mm), 0, screenCY, FRONT_Z + 0.2 * mm);
    k.into(gPanel);
    const p = prints([{ w: 0.05, d: 0.008, m: frame([0, PANEL_BOTTOM + 0.0075, FRONT_Z + 0.00095], [0, 0, 1], [0, 1, 0]), draw: g => { g.fillStyle = '#8d9197'; silkText(g, 'BOARDLAB', 0, 0, 4.2); } },
      { w: 0.075, d: 0.032, m: frame([-0.13, panelCY - 0.055, -0.0286], [0, 0, -1], [0, 1, 0]), draw: g => { g.fillStyle = '#c9cbc9'; g.fillRect(-37, -15.5, 74, 31); g.fillStyle = '#222'; silkText(g, 'LCD MONITOR  BL-24F1', -34, -11, 3.6, { align: 'left' }); ['100-240V~ 50/60Hz 0.8A', '1920 x 1080 @ 60Hz', 'Made for the lab'].forEach((t, i) => silkText(g, t, -34, -4.5 + i * 4.4, 2.7, { align: 'left', bold: false })); for (let i = 0; i < 40; i++) if ((i * 11) % 7 > 2) g.fillRect(-34 + i * 0.9, 8.5, 0.55, 5); } }], 12);
    if (p) gPanel.add(p);
  }

  // rear bulge (electronics + backlight driver)
  const gRear = part(inner, 'rear-cover', '후면 커버',
    '전원부와 영상 처리 보드(스케일러)가 들어 있는 뒤쪽 볼록한 부분입니다. 아래쪽에 영상 입력 단자와 전원 단자가 있습니다.');
  const bayY = panelCY - 0.092, rearZ = -0.028, BAY = 0.0065;
  {
    const k = new Kit(), out = frame([0, 0, rearZ], [0, 0, -1], [0, 1, 0]), c = rrect(0.40, 0.24, 16 * mm, 0, panelCY);
    c.holes.push(hole(0.146, 0.024, 2 * mm, -0.105, bayY), hole(0.032, 0.024, 2 * mm, 0.105, bayY));
    k.at(out); k.add(mBack, extrude(c, 8 * mm, 2.4 * mm, 3, -8 * mm)); k.add(mBack, extrude(rrect(0.40, 0.24, 16 * mm, 0, panelCY), 22 * mm, 0, 6, -30 * mm));
    k.add(mBack, extrude(rrect(0.436, 0.272, 24 * mm, 0, panelCY), 5 * mm, 3 * mm, 3, -31.5 * mm));                              // step where the bulge meets the tray
    // honeycomb-like staggered vent slots
    for (const s of [-1, 1]) for (let r = 0; r < 6; r++) for (let i = 0; i < 9; i++) k.add(mDark, extrude(rrect(9 * mm, 1.7 * mm, 0.8 * mm), 0.05 * mm, 0, 3), s * (0.080 + i * 0.0115 + (r % 2) * 0.0055), panelCY + 0.107 - r * 0.0045, 0);
    for (const x of [-0.185, 0.185]) for (const y of [-0.108, 0.108]) { k.add(mDark, lathe([[0, 0], [4 * mm, 0]], 16), x, panelCY + y, 0.03 * mm, Math.PI / 2); screw(k, mMetal, mDark, 2.6 * mm, 0.4 * mm, 'ph', x, panelCY + y, 0.03 * mm, x); }
    k.into(gRear);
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
  const led = mk(cbox(0.005, 0.0014, 0.0008, 0.0002), mLed, 0.245, PANEL_BOTTOM + 0.006, FRONT_Z + 0.0009);
  led.castShadow = false;
  gLed.add(led);

  const gBtn = part(inner, 'osd-buttons', 'OSD 버튼',
    '밝기·명암·입력 소스를 바꾸는 화면 메뉴(OSD) 조작 버튼과 전원 버튼입니다.');
  const btnGeo = new RoundedBoxGeometry(0.009, 0.003, 0.005, 2, 0.001);
  for (let i = 0; i < 5; i++) gBtn.add(mk(btnGeo, i === 4 ? mMetal : mChin, 0.170 + i * 0.019, PANEL_BOTTOM - 0.0008, FRONT_Z - 0.006));

  // --- rear port bay --------------------------------------------------------
  const gPorts = part(inner, 'port-bay', '입력 단자부',
    'HDMI, DisplayPort, VGA 영상 입력과 AC 전원 입력이 모여 있는 곳입니다. 이 모델에서는 HDMI 케이블이 여기서 나와 보드의 HDMI 포트에 꽂힙니다.');
  const hdmiX = 0.055, socket = x => frame([x, bayY, rearZ + BAY - 0.6 * mm], [0, 0, -1], [0, 1, 0]);
  {
    const k = new Kit(), M = { metal: mMetal, dark: mDark, plastic: mShell, gold: std(0xd9b24a, 0.3, 1) };
    const ring = (w, h, r, d = 0.9 * mm) => { const s = rrect(w, h, r); s.holes.push(hole(w - 1 * mm, h - 1 * mm, Math.max(0.1 * mm, r - 0.4 * mm))); return extrude(s, d, 0.1 * mm, 3, -0.3 * mm); };
    k.add(mDark, brick(0.152, 0.030, 1 * mm), 0.105, bayY, rearZ + BAY + 0.5 * mm);
    // HDMI with the captive cable's moulded plug seated in it
    k.at(socket(hdmiX)); hdmi(k, M, { depth: 1.5 * mm });
    k.add(mShell, extrude(rrect(18.5 * mm, 9 * mm, 1.6 * mm), 7 * mm, 0.8 * mm, 3, 0.4 * mm)); k.add(mShell, sleeve(3 * mm, 2.4 * mm, 6 * mm, 3), 0, 0, 7 * mm);
    k.at(socket(0.085)); k.add(mMetal, ring(17 * mm, 6 * mm, 0.5 * mm)); k.add(M.plastic, brick(12.6 * mm, 1.1 * mm, 1 * mm), 0, 0.5 * mm, 0);      // DisplayPort
    for (let i = 0; i < 10; i++) k.add(M.gold, brick(0.5 * mm, 0.1 * mm, 0.9 * mm), (i - 4.5) * 1.1 * mm, -0.1 * mm, 0.05 * mm);
    k.at(socket(0.123));                                                                                                       // VGA: D-shell, fifteen holes, hex posts
    k.add(mMetal, extrude(rrect(31 * mm, 12.5 * mm, 1 * mm), 0.8 * mm, 0.2 * mm, 2, -0.4 * mm));
    const dsub = f => { const s = new THREE.Shape(); [[-8.6 + f, 4.1 - f], [-7 + f, -4.1 + f], [7 - f, -4.1 + f], [8.6 - f, 4.1 - f]].forEach(([x, y], i) => s[i ? 'lineTo' : 'moveTo'](x * mm, y * mm)); return s; };
    k.add(mMetal, extrude(dsub(0), 4 * mm, 0.3 * mm, 2)); k.add(mBlue, extrude(dsub(0.7), 4.25 * mm, 0.1 * mm, 2));
    for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) k.add(mDark, new THREE.CircleGeometry(0.5 * mm, 8), ((i - 2) * 2.3 + (r === 1 ? 0.7 : 0)) * mm, (1 - r) * 2 * mm, 4.28 * mm);
    for (const s of [-1, 1]) { k.add(mMetal, new THREE.CylinderGeometry(2.4 * mm, 2.4 * mm, 4.4 * mm, 6), s * 12.5 * mm, 0, 2.2 * mm, Math.PI / 2); k.add(mDark, new THREE.CircleGeometry(1.3 * mm, 12), s * 12.5 * mm, 0, 4.42 * mm); }
    k.at(socket(0.162)); k.add(mMetal, ring(12 * mm, 11 * mm, 1.2 * mm)); k.add(M.plastic, cbox(5.6 * mm, 3.2 * mm, 1.4 * mm, 0.2 * mm), 0, 0, 0.2 * mm);  // USB-B
    k.into(gPorts);
  }
  // AC inlet (IEC C14) on the other side
  const gAc = part(inner, 'ac-inlet', 'AC 전원 입력 (IEC C14)',
    '220 V 전원 코드를 꽂는 단자입니다. 모니터 내부 전원부가 패널과 백라이트에 필요한 전압으로 바꿔 줍니다.');
  {
    const k = new Kit(), s = rrect(31 * mm, 23.5 * mm, 1.2 * mm), c = new THREE.Path();
    [[-12, 8.5], [-12, -4], [-7.5, -8.5], [7.5, -8.5], [12, -4], [12, 8.5]].forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * mm, y * mm)); s.holes.push(c);
    k.at(socket(-0.105)); k.add(mShell, extrude(s, 5.4 * mm, 0.4 * mm, 3, 0)); k.add(mDark, brick(0.036, 0.028, 1 * mm), 0, 0, -0.5 * mm);
    for (const x of [-1, 0, 1]) k.add(mMetal, cbox(2 * mm, 4 * mm, 5 * mm, 0.4 * mm), x * 7 * mm, x ? 1.5 * mm : -2.5 * mm, 2.2 * mm);
    k.into(gAc);
  }

  // --- stand -----------------------------------------------------------------
  const gStand = part(inner, 'stand', '스탠드',
    '패널을 책상 위에 세워 주는 기둥과 받침대입니다. 뒷면의 VESA 100 × 100 mm 마운트에 고정되어 있습니다.');
  {
    const k = new Kit(), neck = rrect(0.056, 0.305, 5 * mm, 0, 0.1605); neck.holes.push(hole(0.030, 0.044, 0.015, 0, 0.115));
    k.add(mStand, slab(rrect(0.245, 0.17, 12 * mm), 7.5 * mm, 1.6 * mm, 4, 2.5 * mm)); k.add(mDark, slab(rrect(0.236, 0.161, 10 * mm), 2.8 * mm, 0, 4));
    k.at(frame([0, 0, -0.053], [0, 0, 1], [0, 1, 0])); k.add(mStand, extrude(neck, 14 * mm, 1.6 * mm, 4));
    const lip = rrect(0.033, 0.047, 0.0165, 0, 0.115); lip.holes.push(hole(0.029, 0.043, 0.0145, 0, 0.115)); k.add(mDark, extrude(lip, 14.8 * mm, 0.3 * mm, 5, -0.4 * mm));   // cable pass-through grommet
    k.add(mDark, extrude(rrect(5 * mm, 0.12, 2.4 * mm, 0, 0.235), 0.1 * mm, 0, 5, 13.96 * mm));                                 // height rail
    k.at(); k.add(mStand, lathe([[45 * mm, 9.6 * mm], [45 * mm, 11.6 * mm], [44 * mm, 12.6 * mm], [40 * mm, 14 * mm], [0, 14 * mm]], 40), 0, 0, -0.046);
    k.into(gStand);
  }

  const gVesa = part(inner, 'vesa-mount', 'VESA 마운트',
    '100 × 100 mm 간격의 나사 구멍 4개로 스탠드나 모니터 암을 고정하는 표준 마운트입니다.');
  {
    const k = new Kit(); k.at(frame([0, panelCY, rearZ], [0, 0, -1], [0, 1, 0]));
    k.add(mBack, extrude(rrect(0.118, 0.118, 8 * mm), 7 * mm, 1.2 * mm, 3)); k.add(mStand, cbox(0.05, 0.062, 11.4 * mm, 2 * mm), 0, 0, 5.6 * mm);
    for (const x of [-1, 1]) for (const y of [-1, 1]) screw(k, mMetal, mDark, 3.6 * mm, 1 * mm, 'ph', x * 0.05, y * 0.05, 7 * mm, x * 0.5 + y);
    for (const s of [-1, 1]) k.add(mMetal, new THREE.CylinderGeometry(5 * mm, 5 * mm, 3 * mm, 20), s * 26 * mm, 0, 9 * mm, 0, 0, Math.PI / 2);
    k.into(gVesa);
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
