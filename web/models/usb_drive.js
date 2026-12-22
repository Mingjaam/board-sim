// USB flash drive. It is its own plug: origin at the USB-A mating plane, metal toward -Z, body toward +Z, +Y up.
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

export function build(opts = {}) {
  const g = new THREE.Group();
  const black = std('black', 0x1b1c1f, 0.5);
  const accent = std('accent', opts.color ?? 0xc0262d, 0.45);
  const z0 = 0.8 * mm, L = 40 * mm, W = 17.6 * mm, H = 7.6 * mm;
  g.add(usbAMetal(0x1f5fd0)); // blue tongue = USB 3.x

  const body = part('usb-drive-body', '메모리 본체',
    '낸드 플래시 메모리와 USB 컨트롤러 칩이 들어 있는 케이스입니다. 꽂으면 VM에서 USB 대용량 저장장치(/dev/sdX)로 인식됩니다.');
  body.add(rbox(W, H, L, 2.2 * mm, black, 0, 0, z0 + L / 2));
  body.add(rbox(W + 0.3 * mm, H + 0.3 * mm, 9 * mm, 2.2 * mm, accent, 0, 0, z0 + L - 8 * mm));
  const tex = canvasTex(256, 384, (c, w, h) => {
    c.fillStyle = '#c9ccd0'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#15161a'; c.textAlign = 'center';
    c.save(); c.translate(w / 2, h / 2); c.rotate(-Math.PI / 2);
    c.font = 'bold 86px Arial'; c.fillText('32GB', 0, 4);
    c.font = 'bold 40px Arial'; c.fillText('USB 3.0 FLASH', 0, 62);
    c.font = '30px Arial'; c.fillText('SuperSpeed', 0, -84);
    c.restore();
  });
  body.add(labelTop(11.5 * mm, 19 * mm, tex, 0xc9ccd0, 0, H / 2 + 0.02 * mm, z0 + 13.5 * mm));
  g.add(body);

  const ledMat = new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x22ff66, emissiveIntensity: 0.15, roughness: 0.4 });
  const led = sh(new THREE.Mesh(new THREE.SphereGeometry(0.9 * mm, 12, 8), ledMat));
  led.position.set(0, H / 2 - 0.3 * mm, z0 + 26.5 * mm);
  g.add(part('usb-drive-led', '동작 표시 LED', '데이터를 읽거나 쓰는 동안 깜빡입니다. 깜빡일 때 뽑으면 파일 시스템이 손상될 수 있습니다.', led));

  const loop = sh(new THREE.Mesh(new THREE.TorusGeometry(4.2 * mm, 1.3 * mm, 8, 20, Math.PI), black));
  loop.rotation.x = Math.PI / 2;
  loop.position.set(0, 0, z0 + L - 0.6 * mm);
  g.add(part('usb-drive-loop', '고리 구멍', '열쇠고리나 스트랩을 걸 수 있는 고리입니다.', loop));

  g.userData.led = led;
  return finishSelfPlug(g, 'usb_drive', 'USB 메모리 (32GB)',
    'USB 3.0 플래시 드라이브입니다. 보드의 USB-A 포트에 꽂으면 VM에 USB 저장장치로 연결되어 파일을 옮기거나 부팅 이미지를 담을 수 있습니다.');
}
