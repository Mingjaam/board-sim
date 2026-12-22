// USB Wi-Fi dongle with a hinged external antenna (TP-Link Archer T2U Plus class). Self-plug convention like usb_drive.js.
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
  const black = std('black', 0x17181b, 0.45);
  const rubber = std('rubber', 0x0f0f11, 0.8);
  const z0 = 0.8 * mm, L = 34 * mm, W = 18 * mm, H = 9 * mm;
  g.add(usbAMetal(0x1f5fd0));

  const body = part('wifi-body', '무선랜 어댑터 본체',
    'Wi-Fi 칩셋(802.11ac, 2.4/5 GHz)과 RF 프런트엔드가 들어 있습니다. 꽂으면 VM에 wlan0 무선 인터페이스가 생깁니다.');
  body.add(rbox(W, H, L, 2.4 * mm, black, 0, 0, z0 + L / 2));
  const tex = canvasTex(256, 384, (c, w, h) => {
    c.fillStyle = '#17181b'; c.fillRect(0, 0, w, h);
    c.save(); c.translate(w / 2, h / 2); c.rotate(-Math.PI / 2);
    c.fillStyle = '#d7dbe0'; c.textAlign = 'center';
    c.font = 'bold 58px Arial'; c.fillText('AC600', 0, -8);
    c.font = '30px Arial'; c.fillText('Dual Band Wi-Fi', 0, 36);
    c.strokeStyle = '#49c2ff'; c.lineWidth = 6;
    for (let i = 1; i <= 3; i++) { c.beginPath(); c.arc(0, -64, i * 12, Math.PI * 1.25, Math.PI * 1.75); c.stroke(); }
    c.restore();
  });
  body.add(labelTop(13 * mm, 22 * mm, tex, 0x17181b, 0, H / 2 + 0.02 * mm, z0 + 14 * mm));
  g.add(body);

  const ledMat = new THREE.MeshStandardMaterial({ color: 0x0c2414, emissive: 0x30ff70, emissiveIntensity: 0.2, roughness: 0.4 });
  const led = sh(new THREE.Mesh(new THREE.SphereGeometry(0.8 * mm, 12, 8), ledMat));
  led.position.set(5.5 * mm, H / 2 - 0.25 * mm, z0 + 28 * mm);
  g.add(part('wifi-led', '링크 LED', '공유기에 연결되면 켜지고, 데이터를 주고받는 동안 깜빡입니다.', led));
  const wps = part('wifi-wps', 'WPS 버튼', '공유기의 WPS 버튼과 함께 누르면 비밀번호 입력 없이 무선 연결을 맺습니다.',
    rbox(3.2 * mm, 1.2 * mm, 6 * mm, 0.5 * mm, std('btn', 0x2c2e33, 0.5), -W / 2, 0, z0 + 24 * mm));
  g.add(wps);

  // SMA joint + hinge at the far end, antenna standing up (+Y)
  const zH = z0 + L + 7.5 * mm;
  const ant = part('wifi-antenna', '외장 안테나 (5 dBi)',
    '2.4/5 GHz 전파를 송수신하는 다이폴 안테나입니다. 관절을 꺾어 세울 수 있으며, 공유기 안테나와 같은 방향(수직)으로 세우면 수신 감도가 좋아집니다.');
  ant.add(cylZ(3.2 * mm, 3.2 * mm, 3.5 * mm, std('gold', 0xdaa520, 0.3, 1), z0 + L - 0.2 * mm, 6)); // SMA nut
  const knuckle = sh(new THREE.Mesh(new THREE.CylinderGeometry(4.6 * mm, 4.6 * mm, 9.5 * mm, 20), rubber));
  knuckle.rotation.z = Math.PI / 2;
  knuckle.position.set(0, 0, zH);
  ant.add(knuckle);
  ant.add(box(8.6 * mm, 8 * mm, 5 * mm, rubber, 0, 0, zH - 4.2 * mm));
  const antLen = 105 * mm;
  const pole = sh(new THREE.Mesh(new THREE.CylinderGeometry(3.4 * mm, 4.4 * mm, antLen, 20), rubber));
  pole.position.set(0, 3 * mm + antLen / 2, zH);
  ant.add(pole);
  const tip = sh(new THREE.Mesh(new THREE.SphereGeometry(3.4 * mm, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), rubber));
  tip.position.set(0, 3 * mm + antLen, zH);
  ant.add(tip);
  g.add(ant);

  g.userData.led = led;
  g.userData.antenna = [0, 3 * mm + antLen * 0.5, zH];
  g.userData.radio = { kind: 'wifi', standard: '802.11ac', bands: ['2.4GHz', '5GHz'] };
  return finishSelfPlug(g, 'usb_wifi_dongle', 'USB 무선랜 동글 (안테나형)',
    '외장 안테나가 달린 USB Wi-Fi 어댑터입니다. 보드의 USB-A 포트에 꽂으면 VM에 무선랜 인터페이스가 추가되어 공유기에 무선으로 접속할 수 있습니다.');
}
