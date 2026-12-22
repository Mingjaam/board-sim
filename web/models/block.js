// A small wooden cube for the robot arm to pick up. Origin: centre of its bottom face.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const COLORS = { red: 0xd9423a, blue: 0x2f6fd0, green: 0x3a9a4c, yellow: 0xe8b522 };

export function build(opts = {}) {
  const p = opts.props || {}, s = p.size || 0.03;
  const root = new THREE.Group();
  root.name = 'block';
  const m = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 3, s * 0.08), new THREE.MeshStandardMaterial({ color: COLORS[p.color] ?? 0xd9423a, roughness: 0.6 }));
  m.position.y = s / 2; m.castShadow = true; m.receiveShadow = true;
  root.add(m);
  Object.assign(root.userData, {
    kind: 'peripheral', title: '집기용 블록', size: { x: s, y: s, z: s }, ports: [], cables: [],
    desc: '로봇팔이 집어 옮기는 3 cm 나무 블록입니다(약 16 g). 밀리고, 넘어지고, 쌓이고, 책상 밖으로 밀면 바닥에 떨어집니다.',
  });
  root.userData.part = { id: 'block', name: root.userData.title, desc: root.userData.desc };
  return root;
}
