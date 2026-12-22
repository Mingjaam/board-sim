// Full-size ANSI 104-key USB keyboard. Units: metres, Y up, spacebar edge toward +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, mm, crease, cbox, box as brick, slab, rrect, frame, prints, silkText } from './detail.js';

const U = 0.01905;                 // key pitch (standard 19.05 mm = 0.75")
const COLS = 22.5, ROWS = 6.5;     // layout extent in key units
const CASE_W = 0.441, CASE_D = 0.136;
const FRONT_H = 0.010, REAR_H = 0.024;   // case top height at front / rear edge
const KEY_H = 0.0085;              // keycap height
const KEY_SUNK = 0.0015;           // how far the cap base sits below the case top
const KEY_GAP = 0.00105;           // gap between neighbouring caps (18.0 mm cap on 19.05 pitch)
const TAPER_SIDE = 0.0028, TAPER_TOP = 0.0034;  // inset of shoulder ring / top face per side
const SHOULDER_Y = KEY_H - 0.0006;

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

// ---- layout: [code, label, x, y, w, h] in key units, origin top-left ---------
function layout() {
  const K = [];
  const add = (code, label, x, y, w = 1, h = 1) => K.push({ code, label, x, y, w, h });
  const row = (y, x0, list) => { let x = x0; for (const [code, label, w = 1] of list) { add(code, label, x, y, w); x += w; } };

  // function row
  add('Escape', 'Esc', 0, 0);
  ['F1', 'F2', 'F3', 'F4'].forEach((f, i) => add(f, f, 2 + i, 0));
  ['F5', 'F6', 'F7', 'F8'].forEach((f, i) => add(f, f, 6.5 + i, 0));
  ['F9', 'F10', 'F11', 'F12'].forEach((f, i) => add(f, f, 11 + i, 0));
  row(0, 15.25, [['PrintScreen', 'PrtSc'], ['ScrollLock', 'ScrLk'], ['Pause', 'Pause']]);

  row(1.5, 0, [['Backquote', '~\n`'], ['Digit1', '!\n1'], ['Digit2', '@\n2'], ['Digit3', '#\n3'], ['Digit4', '$\n4'], ['Digit5', '%\n5'],
    ['Digit6', '^\n6'], ['Digit7', '&\n7'], ['Digit8', '*\n8'], ['Digit9', '(\n9'], ['Digit0', ')\n0'], ['Minus', '_\n-'], ['Equal', '+\n='],
    ['Backspace', 'Backspace', 2]]);
  row(2.5, 0, [['Tab', 'Tab', 1.5], ...'QWERTYUIOP'.split('').map(c => ['Key' + c, c]), ['BracketLeft', '{\n['], ['BracketRight', '}\n]'], ['Backslash', '|\n\\', 1.5]]);
  row(3.5, 0, [['CapsLock', 'Caps Lock', 1.75], ...'ASDFGHJKL'.split('').map(c => ['Key' + c, c]), ['Semicolon', ':\n;'], ['Quote', '"\n\''], ['Enter', 'Enter', 2.25]]);
  row(4.5, 0, [['ShiftLeft', 'Shift', 2.25], ...'ZXCVBNM'.split('').map(c => ['Key' + c, c]), ['Comma', '<\n,'], ['Period', '>\n.'], ['Slash', '?\n/'], ['ShiftRight', 'Shift', 2.75]]);
  row(5.5, 0, [['ControlLeft', 'Ctrl', 1.25], ['MetaLeft', 'Win', 1.25], ['AltLeft', 'Alt', 1.25], ['Space', '', 6.25],
    ['AltRight', 'Alt', 1.25], ['MetaRight', 'Win', 1.25], ['ContextMenu', 'Menu', 1.25], ['ControlRight', 'Ctrl', 1.25]]);

  // navigation cluster
  row(1.5, 15.25, [['Insert', 'Ins'], ['Home', 'Home'], ['PageUp', 'PgUp']]);
  row(2.5, 15.25, [['Delete', 'Del'], ['End', 'End'], ['PageDown', 'PgDn']]);
  add('ArrowUp', '\u2191', 16.25, 4.5);
  row(5.5, 15.25, [['ArrowLeft', '\u2190'], ['ArrowDown', '\u2193'], ['ArrowRight', '\u2192']]);

  // numpad
  row(1.5, 18.5, [['NumLock', 'Num'], ['NumpadDivide', '/'], ['NumpadMultiply', '*'], ['NumpadSubtract', '-']]);
  row(2.5, 18.5, [['Numpad7', '7'], ['Numpad8', '8'], ['Numpad9', '9']]);
  add('NumpadAdd', '+', 21.5, 2.5, 1, 2);
  row(3.5, 18.5, [['Numpad4', '4'], ['Numpad5', '5'], ['Numpad6', '6']]);
  row(4.5, 18.5, [['Numpad1', '1'], ['Numpad2', '2'], ['Numpad3', '3']]);
  add('NumpadEnter', 'Enter', 21.5, 4.5, 1, 2);
  row(5.5, 18.5, [['Numpad0', '0', 2], ['NumpadDecimal', '.']]);
  return K;
}

const LOCK_LEDS = [
  { id: 'num', label: 'Num', x: 19.25 }, { id: 'caps', label: 'Caps', x: 20.25 }, { id: 'scroll', label: 'Scroll', x: 21.25 },
];

const DISH = 0.00045;             // depth of the finger scoop
const dish = (x, w) => -DISH * Math.max(0, 1 - (2 * x / w) ** 2);
// One moulded keycap: rounded corners, sloped skirt, softened shoulder and a scooped top.
function keycap(sx, sz, cx, cz) {
  const N = 2, ringAt = (inset, y, r) => { const X = sx / 2 - inset, Z = sz / 2 - inset, o = []; for (let c = 0; c < 4; c++) for (let i = 0; i <= N; i++) { const a = (c + i / N) * Math.PI / 2; o.push([(c === 0 || c === 3 ? 1 : -1) * (X - r) + Math.cos(a) * r, y, (c < 2 ? 1 : -1) * (Z - r) + Math.sin(a) * r]); } return o; };
  const R = [ringAt(0, 0, 0.0007), ringAt(TAPER_SIDE, SHOULDER_Y, 0.0016), ringAt(TAPER_TOP, KEY_H, 0.0018)], P = [], tri = (a, b, c) => P.push(...a, ...b, ...c), n = R[0].length;
  for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(R[k][i], R[k + 1][i], R[k][j]); tri(R[k][j], R[k + 1][i], R[k + 1][j]); }
  // scooped top: strips across the width between the straight front and rear edges
  const w = sx - 2 * TAPER_TOP, d = sz - 2 * TAPER_TOP, S = 6, zAt = x => { const e = Math.abs(x) - (w / 2 - 0.0018); return d / 2 - (e > 0 ? 0.0018 - Math.sqrt(Math.max(0, 0.0018 ** 2 - e * e)) : 0); };
  for (let i = 0; i < S; i++) {
    const xa = -w / 2 + w * i / S, xb = -w / 2 + w * (i + 1) / S, ya = KEY_H + dish(xa, w), yb = KEY_H + dish(xb, w), za = zAt(xa), zb = zAt(xb);
    tri([xa, ya, -za], [xa, ya, za], [xb, yb, zb]); tri([xa, ya, -za], [xb, yb, zb], [xb, yb, -zb]);
    for (const s of [-1, 1]) { const a = [xa, KEY_H, s * za], b = [xb, KEY_H, s * zb], c = [xb, yb, s * zb], e = [xa, ya, s * za]; s > 0 ? (tri(a, b, c), tri(a, c, e)) : (tri(b, a, e), tri(b, e, c)); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.translate(cx, -KEY_SUNK, cz);
  return g;
}

function legendTexture(keys) {
  if (typeof document === 'undefined') return null;
  const PX = 128;                                   // pixels per key unit
  const cv = document.createElement('canvas');
  cv.width = COLS * PX; cv.height = ROWS * PX;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#e9e9ea';
  g.textBaseline = 'middle';
  const font = (px, bold = true) => { g.font = `${bold ? '600 ' : ''}${px}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`; };
  for (const k of keys) {
    if (!k.label) continue;
    const x0 = k.x * PX, y0 = k.y * PX, w = k.w * PX, h = k.h * PX;
    const inset = PX * 0.27;                        // legends live on the (smaller) top face
    const lines = k.label.split('\n');
    if (lines.length === 2) {
      g.textAlign = 'left'; font(PX * 0.25);
      g.fillText(lines[0], x0 + inset, y0 + h * 0.36);
      g.fillText(lines[1], x0 + inset, y0 + h * 0.64);
    } else if (k.label.length === 1) {
      const isLetter = /[A-Z]/.test(k.label);
      if (isLetter) { g.textAlign = 'left'; font(PX * 0.30); g.fillText(k.label, x0 + inset, y0 + h * 0.40); }
      else { g.textAlign = 'center'; font(PX * 0.32); g.fillText(k.label, x0 + w / 2, y0 + h / 2); }
    } else {
      const fs = k.label.length > 6 ? 0.155 : (k.w < 1.2 ? 0.17 : 0.19);
      font(PX * fs, false);
      if (k.w >= 1.5) { g.textAlign = 'left'; g.fillText(k.label, x0 + inset, y0 + h / 2); }
      else { g.textAlign = 'center'; g.fillText(k.label, x0 + w / 2, y0 + h / 2); }
    }
  }
  // homing bars on F and J
  for (const k of keys) if (k.code === 'KeyF' || k.code === 'KeyJ') g.fillRect((k.x + 0.42) * PX, (k.y + 0.71) * PX, 0.16 * PX, 0.022 * PX);
  // lock LED captions
  g.textAlign = 'center'; font(PX * 0.15, false);
  for (const l of LOCK_LEDS) g.fillText(l.label, l.x * PX, 0.78 * PX);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'keyboard';
  const inner = new THREE.Group();
  root.add(inner);

  const mCase = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.75, metalness: 0.02 });
  const mPlate = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.9 });
  const mRubber = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.98 });
  const mKey = new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.6 });

  const keys = layout();
  const tiltAng = Math.atan2(REAR_H - FRONT_H, CASE_D);
  const FOOT = 0.0008;

  // --- case: wedge extruded along X ------------------------------------------------
  const gCase = part(inner, 'case', '키보드 케이스',
    '키 스위치와 컨트롤러 기판을 담는 플라스틱 본체입니다. 뒤쪽이 높은 쐐기 모양(약 6° 경사)이라 손목이 편합니다.');
  const sh = new THREE.Shape();           // profile in (x = -z, y)
  const hd = CASE_D / 2, r = 0.003;
  sh.moveTo(-hd + r, FOOT);
  sh.lineTo(hd - r, FOOT);
  sh.quadraticCurveTo(hd, FOOT, hd, FOOT + r);
  sh.lineTo(hd, REAR_H - r);
  sh.quadraticCurveTo(hd, REAR_H, hd - r, REAR_H - r * Math.tan(tiltAng));
  sh.lineTo(-hd + r, FRONT_H + r * Math.tan(tiltAng));
  sh.quadraticCurveTo(-hd, FRONT_H, -hd, FRONT_H - r);
  sh.lineTo(-hd, FOOT + r);
  sh.quadraticCurveTo(-hd, FOOT, -hd + r, FOOT);
  const caseGeo = new THREE.ExtrudeGeometry(sh, { depth: CASE_W - 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 4 });
  caseGeo.translate(0, 0, -(CASE_W - 0.004) / 2);
  caseGeo.rotateY(Math.PI / 2);           // shape x -> -z, extrusion -> x
  // bevelSize grows the profile by 2 mm; shrink back to the nominal footprint/height
  caseGeo.computeBoundingBox();
  {
    const bb = caseGeo.boundingBox;
    caseGeo.translate(0, -bb.min.y, 0);
    caseGeo.scale(1, REAR_H / (bb.max.y - bb.min.y) * 1.0, CASE_D / (bb.max.z - bb.min.z));
    caseGeo.translate(0, FOOT, 0);
  }
  gCase.add(mk(caseGeo, mCase));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    gCase.add(mk(slab(rrect(0.030, 0.008, 0.003), FOOT + 0.0004, 0.0002, 4), mRubber, sx * 0.19, 0, sz * 0.056));
  }
  {
    const k = new Kit();
    // joint between the two case halves
    for (const s of [-1, 1]) k.add(mPlate, brick(0.04 * mm, 0.35 * mm, CASE_D - 0.008), s * CASE_W / 2, 6.2 * mm, 0);
    k.add(mPlate, brick(CASE_W - 0.008, 0.35 * mm, 0.04 * mm), 0, 6.2 * mm, -CASE_D / 2); k.add(mPlate, brick(CASE_W - 0.008, 0.35 * mm, 0.04 * mm), 0, 5 * mm, CASE_D / 2);
    // folding feet, closed
    for (const s of [-1, 1]) k.add(mPlate, cbox(0.024, 0.5 * mm, 0.014, 0.2 * mm), s * 0.15, FOOT - 0.1 * mm, -0.05);
    k.into(gCase);
    const p = prints([{ w: 0.09, d: 0.045, m: frame([0, FOOT - 0.05 * mm, 0], [0, -1, 0], [0, 0, 1]), draw: g => { g.fillStyle = '#c9cbc9'; g.fillRect(-45, -22, 90, 44); g.fillStyle = '#222'; silkText(g, 'USB KEYBOARD', -40, -14, 6, { align: 'left' }); ['Model: BL-K104', 'Rating: 5V DC 100mA', 'HID Compliant'].forEach((t, i) => silkText(g, t, -40, -4 + i * 6, 4, { align: 'left', bold: false })); } }], 10);
    if (p) gCase.add(p);
  }

  // --- tilted deck: everything that sits on the sloped top surface -----------------
  const deck = new THREE.Group();
  deck.position.set(0, (FRONT_H + REAR_H) / 2 + FOOT, 0);
  deck.rotation.x = tiltAng;
  inner.add(deck);
  const ux = (x) => (x - COLS / 2) * U;
  const uz = (y) => (y - ROWS / 2) * U;

  // dark wells under the key clusters
  const wells = [[0, 0, 15, 1], [15.25, 0, 3, 1], [0, 1.5, 15, 5], [15.25, 1.5, 3, 2], [15.25, 4.5, 3, 2], [18.5, 1.5, 4, 5]];
  const gWell = part(deck, 'plate', '보강판',
    '키 스위치가 고정되는 판입니다. 아래에는 눌린 키의 위치를 읽어 내는 멤브레인 회로(키 매트릭스)가 깔려 있습니다.');
  for (const [x, y, w, h] of wells) {
    const m = mk(slab(rrect(w * U + 0.0022, h * U + 0.0022, 0.0015), 0.0006, 0, 3, -0.0003), mPlate, ux(x + w / 2), 0.0003, uz(y + h / 2));
    m.castShadow = false;
    gWell.add(m);
  }

  // keys
  const gKeys = part(deck, 'keys', '키캡 (104키)',
    '표준 ANSI 104키 배열입니다. 키를 누르면 컨트롤러가 USB HID 키보드 리포트로 보드에 전달하고, 리눅스에서는 /dev/input 이벤트로 읽힙니다.');
  const caps = [];
  const legendPos = [], legendUv = [], legendIdx = [];
  const topY = KEY_H - KEY_SUNK;
  const addQuad = (cx, cz, hw, hz, u0, v0, u1, v1) => {            // follows the scoop of the cap
    const n = legendPos.length / 3, S = 6;
    for (let i = 0; i <= S; i++) { const t = i / S, x = (2 * t - 1) * hw, y = topY + dish(x, 2 * hw) + 0.00006; legendPos.push(cx + x, y, cz - hz, cx + x, y, cz + hz); legendUv.push(u0 + (u1 - u0) * t, v0, u0 + (u1 - u0) * t, v1); }
    for (let i = 0; i < S; i++) { const a = n + i * 2; legendIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  };
  const keyInfo = [];
  keys.forEach((k, i) => {
    const sx = k.w * U - KEY_GAP, sz = k.h * U - KEY_GAP;
    const cx = ux(k.x + k.w / 2), cz = uz(k.y + k.h / 2);
    caps.push(keycap(sx, sz, cx, cz));
    // legend quad covering the top face; atlas is a top view of the layout
    const hw = sx / 2 - TAPER_TOP, hz = sz / 2 - TAPER_TOP;
    const uc = (k.x + k.w / 2) / COLS, vc = (k.y + k.h / 2) / ROWS;
    const du = hw / U / COLS, dv = hz / U / ROWS;
    addQuad(cx, cz, hw, hz, uc - du, 1 - (vc - dv), uc + du, 1 - (vc + dv));
    keyInfo.push({ code: k.code, label: k.label.replace('\n', ' '), instanceId: i, w: k.w, h: k.h, pos: [cx, cz] });
  });
  const keyMesh = mk(crease(mergeGeometries(caps), 38), mKey);
  keyMesh.name = 'keycaps'; keyMesh.castShadow = false;      // the case throws the same shadow on the desk
  gKeys.add(keyMesh);

  // lock LEDs above the numpad
  const gLeds = part(deck, 'lock-leds', '잠금 표시 LED',
    'Num Lock, Caps Lock, Scroll Lock 상태를 보여 주는 LED입니다. 운영체제가 USB HID 출력 리포트로 켜고 끕니다.');
  const lockLeds = {};
  for (const l of LOCK_LEDS) {
    const mLed = new THREE.MeshStandardMaterial({ color: 0x1d3b22, emissive: 0x22ff55, emissiveIntensity: l.id === 'num' ? 1.6 : 0.0, roughness: 0.4 });
    const led = mk(cbox(0.004, 0.0008, 0.0016, 0.0002), mLed, ux(l.x), 0.0004, uz(0.36));
    led.castShadow = false;
    gLeds.add(led);
    lockLeds[l.id] = led;
    // caption quad
    const hw = 0.5 * U, hz = 0.2 * U, uc = l.x / COLS, vc = 0.78 / ROWS;
    const n = legendPos.length / 3, y = 0.00012, cx = ux(l.x), cz = uz(0.78);
    legendPos.push(cx - hw, y, cz - hz, cx + hw, y, cz - hz, cx + hw, y, cz + hz, cx - hw, y, cz + hz);
    legendUv.push(uc - 0.5 / COLS, 1 - (vc - 0.2 / ROWS), uc + 0.5 / COLS, 1 - (vc - 0.2 / ROWS), uc + 0.5 / COLS, 1 - (vc + 0.2 / ROWS), uc - 0.5 / COLS, 1 - (vc + 0.2 / ROWS));
    legendIdx.push(n, n + 2, n + 1, n, n + 3, n + 2);
  }

  // legends (single merged mesh, single canvas atlas)
  const tex = legendTexture(keys);
  let legendMesh = null;
  if (tex) {
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(legendPos, 3));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute(legendUv, 2));
    lg.setIndex(legendIdx);
    lg.computeVertexNormals();
    const mLegend = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    legendMesh = new THREE.Mesh(lg, mLegend);
    legendMesh.name = 'legends';
    legendMesh.receiveShadow = true;
    legendMesh.raycast = () => {};          // let picks fall through to the keycaps
    gKeys.add(legendMesh);
  }

  // cable strain relief at the rear centre
  const gCable = part(inner, 'cable-exit', 'USB 케이블 인입부',
    '본체에 고정된 USB 케이블이 나오는 곳입니다. 끝의 USB-A 플러그를 보드의 USB 포트에 꽂으면 키보드로 인식됩니다.');
  const relief = mk(new THREE.CylinderGeometry(0.0032, 0.0026, 0.010, 12), mRubber, 0, 0.013, -CASE_D / 2 - 0.004);
  relief.rotation.x = Math.PI / 2;
  gCable.add(relief);
  { const k = new Kit(); for (let i = 0; i < 4; i++) k.add(mRubber, new THREE.TorusGeometry(0.0026 + i * 0.00015, 0.0005, 6, 18), 0, 0.013, -CASE_D / 2 - 0.008 + i * 0.0018); k.into(gCable); }

  // --- finalise ---------------------------------------------------------------
  const box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  root.updateMatrixWorld(true);
  const size = box.getSize(new THREE.Vector3());

  root.userData.kind = 'peripheral';
  root.userData.peripheralType = 'keyboard';
  root.userData.title = 'USB 키보드';
  root.userData.desc = '풀사이즈 104키 USB 키보드입니다. USB-A 플러그를 보드에 꽂으면 HID 키보드로 인식되어 가상 머신에 키 입력을 보낼 수 있습니다.';
  root.userData.part = { id: 'keyboard', name: 'USB 키보드', desc: root.userData.desc };
  root.userData.size = { x: size.x, y: size.y, z: size.z };
  root.userData.keys = keyInfo;
  root.userData.keyMesh = keyMesh;
  root.userData.legendMesh = legendMesh;
  root.userData.lockLeds = lockLeds;
  root.userData.cables = [
    { id: 'usb', plugType: 'usb-a', origin: [-c.x, 0.013 - box.min.y, -CASE_D / 2 - 0.009 - c.z], length: 1.5 },
  ];
  return root;
}
