// Nano USB Bluetooth dongle (TP-Link UB400 class: 14.8 x 6.8 x 18.9 mm overall). Self-plug convention like usb_drive.js.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const mm = 1e-3;
const _mats = {};
function std(key, color, roughness = 0.6, metalness = 0, extra = {}) {
  return _mats[key] || (_mats[key] = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
}
function sh(m) { m.castShadow = true; m.receiveShadow = true; return m; }
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = sh(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat));
  m.position.set(x, y, z);
  return m;
}
function rbox(w, h, d, r, mat, x = 0, y = 0, z = 0) {
  const m = sh(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat));
  m.position.set(x, y, z);
  return m;
}
// cylinder/cone along Z from z0 to z0+len (radius rNear at z0, rFar at the far end)
function cylZ(rNear, rFar, len, mat, z0, seg = 20, open = false) {
  const g = new THREE.CylinderGeometry(rFar, rNear, len, seg, 1, open);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, z0 + len / 2);
  return sh(new THREE.Mesh(g, mat));
}
function part(id, name, desc, ...children) {
  const g = new THREE.Group();
  g.userData.part = { id, name, desc };
  for (const c of children) g.add(c);
  return g;
}
function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
// flat label facing +Y; text reads upright for a viewer at +Z (text top toward -Z)
function labelTop(w, d, tex, fallback, x, y, z) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial(tex ? { map: tex, roughness: 0.6 } : { color: fallback, roughness: 0.6 }));
  m.receiveShadow = true;
  m.position.set(x, y, z);
  return m;
}
// USB Type-A plug metal, same convention and dimensions as plugs.js `usb-a`:
// mating plane at z = 0, 12.0 x 4.5 mm shell reaching 11.75 mm into the port (-Z), hollow side up (+Y).
const USB_A_INSERT = 11.75 * mm;
function usbAMetal(tongueColor = 0xe9e9e6) {
  const depth = USB_A_INSERT, back = 0.8 * mm, t = 0.3 * mm, W = 12 * mm, H = 4.5 * mm;
  const nickel = std('nickel', 0xb4b9c0, 0.36, 1, { side: THREE.DoubleSide });
  const gold = std('gold', 0xdaa520, 0.3, 1);
  const dark = std('dark', 0x050506, 0.9);
  const shape = new THREE.Shape([[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]].map(([x, y]) => new THREE.Vector2(x, y)));
  const a = W / 2 - t, b = H / 2 - t;
  shape.holes.push(new THREE.Path([[-a, b], [a, b], [a, -b], [-a, -b]].map(([x, y]) => new THREE.Vector2(x, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth + back, bevelEnabled: false });
  geo.translate(0, 0, -depth);
  const g = part('usb-a-plug', 'USB Type-A 플러그',
    '보드의 USB 포트에 직접 꽂는 금속 커넥터입니다. 접점 4개로 5V 전원과 데이터(D+/D−)를 주고받습니다.');
  g.add(sh(new THREE.Mesh(geo, nickel)));
  g.add(box(11.2 * mm, 1.85 * mm, depth - 0.6 * mm, std('tongue' + tongueColor, tongueColor, 0.5), 0, -0.98 * mm, -(depth - 0.6 * mm) / 2));
  for (const [x, l] of [[-3.5, 7.4], [-1.0, 6.4], [1.0, 6.4], [3.5, 7.4]]) {
    g.add(box(1.0 * mm, 0.06 * mm, l * mm, gold, x * mm, -0.03 * mm, -depth + 1.2 * mm + (l * mm) / 2));
  }
  for (const sy of [1, -1]) for (const sx of [1, -1]) {
    g.add(box(2.5 * mm, 0.04 * mm, 2.0 * mm, dark, sx * 2.9 * mm, sy * 2.26 * mm, -depth + 5.2 * mm));
  }
  g.add(box(11.4 * mm, 3.9 * mm, 0.4 * mm, dark, 0, 0, back - 0.3 * mm));
  return g;
}
function finishSelfPlug(g, type, title, desc) {
  const b = new THREE.Box3().setFromObject(g);
  const s = b.getSize(new THREE.Vector3());
  Object.assign(g.userData, {
    kind: 'peripheral', peripheralType: type, title, desc,
    selfPlug: 'usb-a', plugType: 'usb-a', insertDepth: USB_A_INSERT, cableExit: null, cables: [],
    size: { x: +s.x.toFixed(5), y: +s.y.toFixed(5), z: +s.z.toFixed(5) },
    part: { id: type, name: title, desc },
  });
  g.name = type;
  return g;
}

export function build() {
  const g = new THREE.Group();
  const black = std('gloss', 0x141518, 0.25);
  const z0 = 0.8 * mm, L = 6.4 * mm, W = 14.8 * mm, H = 6.8 * mm;
  g.add(usbAMetal());

  const cap = part('bt-cap', '블루투스 모듈 캡',
    '블루투스 컨트롤러 칩과 2.4 GHz 칩 안테나가 이 작은 캡 안에 들어 있습니다. 포트에서 6 mm 정도만 튀어나와 꽂아 둔 채로 써도 걸리적거리지 않습니다.');
  cap.add(rbox(W, H, L, 1.6 * mm, black, 0, 0, z0 + L / 2));
  for (const s of [1, -1]) cap.add(box(0.5 * mm, H * 0.7, L * 0.6, std('grip', 0x26282c, 0.7), s * (W / 2), 0, z0 + L / 2)); // finger grips
  const tex = canvasTex(256, 112, (c, w, h) => {
    c.fillStyle = '#141518'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#3c8dff'; c.lineWidth = 7; c.lineJoin = 'round'; c.lineCap = 'round';
    const x = 46, y = h / 2;
    c.beginPath(); c.moveTo(x - 18, y - 18); c.lineTo(x + 18, y + 18); c.lineTo(x, y + 36); c.lineTo(x, y - 36); c.lineTo(x + 18, y - 18); c.lineTo(x - 18, y + 18); c.stroke();
    c.fillStyle = '#cfd4da'; c.font = 'bold 40px Arial'; c.textAlign = 'left'; c.fillText('BT 5.0', 90, y + 14);
  });
  cap.add(labelTop(12 * mm, 5.2 * mm, tex, 0x141518, 0, H / 2 + 0.02 * mm, z0 + L / 2));
  g.add(cap);

  const ledMat = new THREE.MeshStandardMaterial({ color: 0x0c1830, emissive: 0x2a7bff, emissiveIntensity: 0.2, roughness: 0.4 });
  const led = sh(new THREE.Mesh(new THREE.BoxGeometry(1.6 * mm, 0.6 * mm, 0.2 * mm), ledMat));
  led.position.set(0, 0, z0 + L);
  g.add(part('bt-led', '상태 LED', '어댑터가 전원을 받고 동작 중일 때 파랗게 켜지고, 통신 중에는 깜빡입니다.', led));

  g.userData.led = led;
  g.userData.antenna = [0, 0, z0 + L / 2];
  g.userData.radio = { kind: 'bluetooth', version: '5.0', rangeM: 10 };
  return finishSelfPlug(g, 'usb_bt_dongle', 'USB 블루투스 동글',
    '초소형 USB 블루투스 어댑터입니다. 꽂으면 VM에 hci0 블루투스 컨트롤러가 생겨 무선 키보드·센서·스피커 등과 페어링할 수 있습니다.');
}
