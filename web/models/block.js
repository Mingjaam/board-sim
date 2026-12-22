// A small wooden cube for the robot arm to pick up. Origin: centre of its bottom face.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const COLORS = { red: 0xd9423a, blue: 0x2f6fd0, green: 0x3a9a4c, yellow: 0xe8b522 };

// Faint grain of painted beech, shared by every block. Kept within a few percent of white so the block's colour stays what the cameras expect.
let grain;
function woodGrain() {
  if (grain !== undefined || typeof document === 'undefined') return grain;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  let n = 7; const R = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) { const y = R() * 256, a = 2 + R() * 5, w = 0.6 + R() * 2.2; g.strokeStyle = `rgba(90,60,40,${0.03 + R() * 0.07})`; g.lineWidth = w; g.beginPath(); for (let x = -4; x <= 260; x += 12) g.lineTo(x, y + Math.sin(x / 60 + i) * a); g.stroke(); }
  grain = new THREE.CanvasTexture(c); grain.colorSpace = THREE.SRGBColorSpace; grain.anisotropy = 4;
  return grain;
}

export function build(opts = {}) {
  const p = opts.props || {}, s = p.size || 0.03;
  const root = new THREE.Group();
  root.name = 'block';
  const m = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 4, s * 0.08), new THREE.MeshStandardMaterial({ color: COLORS[p.color] ?? 0xd9423a, roughness: 0.58, map: woodGrain() || null, bumpMap: woodGrain() || null, bumpScale: 0.6 }));
  m.position.y = s / 2; m.castShadow = true; m.receiveShadow = true;
  root.add(m);
  Object.assign(root.userData, {
    kind: 'peripheral', title: '집기용 블록', size: { x: s, y: s, z: s }, ports: [], cables: [],
    desc: '로봇팔이 집어 옮기는 3 cm 나무 블록입니다(약 16 g). 밀리고, 넘어지고, 쌓이고, 책상 밖으로 밀면 바닥에 떨어집니다.',
  });
  root.userData.part = { id: 'block', name: root.userData.title, desc: root.userData.desc };
  return root;
}
