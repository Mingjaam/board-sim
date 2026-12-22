// Desktop workstation PC (mid tower, 200 x 420 x 400 mm) standing on the desk.
// Front faces +Z. Front panel: power button, two USB ports. Back: two USB ports,
// HDMI out, Ethernet, and the captive mains cord. Units: metres, Y up.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const W = 0.2, H = 0.42, D = 0.4;
const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
function part(id, name, desc) { const g = new THREE.Group(); g.name = id; g.userData.part = { id, name, desc }; return g; }
const mk = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };

export function build() {
  const root = new THREE.Group();
  root.name = 'pc_tower';
  const shell = std(0x1a1c20, 0.6, 0.3), panel = std(0x101114, 0.35, 0.4), steel = std(0xb9bdc3, 0.4, 0.9), dark = std(0x050506, 0.9);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1118, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.55 });

  const body = part('case', 'PC 본체 (미들 타워)', '개발용 워크스테이션 PC입니다. 보드와 같은 네트워크에 연결해 SSH로 접속하거나, USB 시리얼 케이블로 보드의 콘솔을 봅니다.');
  body.add(mk(new RoundedBoxGeometry(W, H - 0.012, D, 3, 0.006), shell, 0, 0.012 + (H - 0.012) / 2, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.add(mk(new THREE.BoxGeometry(0.03, 0.012, 0.05), dark, sx * (W / 2 - 0.03), 0.006, sz * (D / 2 - 0.05)));
  root.add(body);

  // Tempered-glass side with the fans glowing behind it.
  const side = part('side-glass', '강화유리 옆판', '내부가 보이는 강화유리 패널입니다. 전원이 들어오면 안쪽 팬 조명이 켜집니다.');
  side.add(mk(new THREE.BoxGeometry(0.003, H - 0.06, D - 0.05), glass, -W / 2 - 0.0016, 0.012 + (H - 0.012) / 2, 0));
  const glowMat = std(0x12202c, 0.4, 0, { emissive: 0x38c8ff, emissiveIntensity: 0 });
  for (const [y, z] of [[0.31, 0.11], [0.31, -0.02], [0.14, 0.11]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.004, 8, 40), glowMat);
    ring.rotation.y = Math.PI / 2; ring.position.set(-W / 2 + 0.004, y, z);
    side.add(ring);
  }
  root.add(side);

  // Front panel.
  const front = part('front-panel', '전면 패널', '전원 버튼과 USB 포트 두 개가 있습니다.');
  front.add(mk(new RoundedBoxGeometry(W - 0.012, H - 0.04, 0.006, 2, 0.002), panel, 0, 0.012 + (H - 0.012) / 2, D / 2 + 0.002));
  for (let i = 0; i < 16; i++) front.add(mk(new THREE.BoxGeometry(W - 0.06, 0.0025, 0.002), dark, 0, 0.06 + i * 0.014, D / 2 + 0.0055));
  const led = mk(new THREE.CylinderGeometry(0.007, 0.007, 0.003, 24), std(0x20262c, 0.3, 0, { emissive: 0x7ad7ff, emissiveIntensity: 0 }), 0.06, H - 0.04, D / 2 + 0.006);
  led.rotation.x = Math.PI / 2; led.castShadow = false;
  led.userData.part = { id: 'power-button', name: '전원 버튼', desc: '전원 코드가 켜진 멀티탭에 꽂혀 있으면 불이 들어옵니다.' };
  front.add(led);
  root.add(front);

  const USB = 'USB 포트. 키보드·마우스나 USB 시리얼 케이블을 꽂습니다.';
  const ports = [];
  const usb = (id, label, x, y, z, dz) => {
    const p = part(id, label, USB);
    p.add(mk(new THREE.BoxGeometry(0.0135, 0.0058, 0.002), steel, x, y, z), mk(new THREE.BoxGeometry(0.012, 0.0042, 0.0022), dark, x, y, z + dz * 0.0002));
    root.add(p);
    ports.push({ id, type: 'usb-a', label, desc: USB, pos: [x, y, z + dz * 0.001], dir: [0, 0, dz], up: [0, 1, 0] });
  };
  usb('usb1', '앞 USB ①', -0.045, H - 0.04, D / 2 + 0.005, 1);
  usb('usb2', '앞 USB ②', -0.02, H - 0.04, D / 2 + 0.005, 1);

  // Back: I/O plate, graphics output, power supply.
  const back = part('rear-io', '후면 입출력', '메인보드의 USB·랜 단자와 그래픽 출력(HDMI)이 있습니다.');
  back.add(mk(new THREE.BoxGeometry(0.045, 0.16, 0.002), steel, -0.06, 0.3, -D / 2 - 0.001));
  back.add(mk(new THREE.BoxGeometry(0.15, 0.085, 0.002), dark, 0, 0.065, -D / 2 - 0.001));
  for (let i = 0; i < 7; i++) back.add(mk(new THREE.BoxGeometry(0.11, 0.012, 0.002), steel, 0.02, 0.13 + i * 0.02, -D / 2 - 0.001));
  root.add(back);
  usb('usb3', '뒤 USB ①', -0.06, 0.35, -D / 2 - 0.002, -1);
  usb('usb4', '뒤 USB ②', -0.06, 0.335, -D / 2 - 0.002, -1);
  const eth = part('eth', '이더넷 (RJ45)', '랜 케이블로 공유기·스위치·보드와 연결합니다.');
  eth.add(mk(new THREE.BoxGeometry(0.016, 0.0135, 0.002), steel, -0.06, 0.31, -D / 2 - 0.002), mk(new THREE.BoxGeometry(0.0118, 0.009, 0.0022), dark, -0.06, 0.31, -D / 2 - 0.0022));
  root.add(eth);
  ports.push({ id: 'eth', type: 'rj45', label: '이더넷', desc: '랜 케이블로 공유기·스위치·보드와 연결합니다. 같은 네트워크의 보드에 SSH로 접속할 수 있습니다.', pos: [-0.06, 0.31, -D / 2 - 0.003], dir: [0, 0, -1], up: [0, 1, 0] });
  const hd = part('hdmi', 'HDMI 출력', '모니터의 HDMI 케이블을 꽂으면 PC 화면이 나옵니다.');
  hd.add(mk(new THREE.BoxGeometry(0.0155, 0.006, 0.002), steel, 0.02, 0.21, -D / 2 - 0.002), mk(new THREE.BoxGeometry(0.0135, 0.004, 0.0022), dark, 0.02, 0.21, -D / 2 - 0.0022));
  root.add(hd);
  ports.push({ id: 'hdmi', type: 'hdmi', label: 'HDMI 출력', desc: '모니터의 HDMI 케이블을 꽂으면 PC 화면이 나옵니다.', pos: [0.02, 0.21, -D / 2 - 0.003], dir: [0, 0, -1], up: [0, 1, 0] });

  Object.assign(root.userData, {
    kind: 'peripheral', peripheralType: 'pc_tower', title: '워크스테이션 PC',
    desc: '개발용 데스크톱 PC입니다. 모니터를 연결하고 더블클릭하면 PC 화면이 열립니다. 랜으로 이어진 보드에 SSH 접속, USB 시리얼 콘솔, 성능 측정을 할 수 있습니다.',
    size: { x: W, y: H, z: D }, ports, led, glow: glowMat,
    cables: [{ id: 'ac', plugType: 'ac', origin: [0.05, 0.06, -D / 2 - 0.002], dir: [0, 0, -1], length: 1.8 }],
  });
  root.userData.part = { id: 'pc_tower', name: root.userData.title, desc: root.userData.desc };
  return root;
}
