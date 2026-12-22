// A flat target pad: where the robot arm puts the block down. Origin: centre, on the desk.
import * as THREE from 'three';
import { mm, rrect, slab } from './detail.js';

export function build() {
  const root = new THREE.Group();
  root.name = 'drop_zone';
  const S = 0.09, T = 0.003;
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d'); g.scale(4, 4);
  g.fillStyle = '#f3f1ea'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#343a44'; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 96, 0, 7); g.stroke();
  g.lineWidth = 6; g.beginPath(); g.arc(128, 128, 52, 0, 7); g.stroke();
  g.lineWidth = 4; g.beginPath(); g.moveTo(128, 100); g.lineTo(128, 156); g.moveTo(100, 128); g.lineTo(156, 128); g.stroke();
  g.lineWidth = 1; for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, r = i % 6 ? 107 : 110; g.beginPath(); g.moveTo(128 + Math.cos(a) * 103, 128 + Math.sin(a) * 103); g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); g.stroke(); }      // fine degree ticks, too thin to matter to a camera
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const side = new THREE.MeshStandardMaterial({ color: 0xe6e3da, roughness: 0.8 }), top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
  const m = new THREE.Mesh(slab(rrect(S, S, 4 * mm), T - 0.05 * mm, 0.6 * mm, 5), side); m.castShadow = m.receiveShadow = true;
  const f = new THREE.ShapeGeometry(rrect(S - 1.4 * mm, S - 1.4 * mm, 3.4 * mm), 6), q = f.attributes.position, uv = f.attributes.uv;
  for (let i = 0; i < q.count; i++) uv.setXY(i, q.getX(i) / S + 0.5, q.getY(i) / S + 0.5);
  f.rotateX(-Math.PI / 2); const print = new THREE.Mesh(f, top); print.position.y = T; print.receiveShadow = true;
  root.add(m, print);
  Object.assign(root.userData, {
    kind: 'peripheral', title: '놓는 자리 표시', size: { x: S, y: T, z: S }, ports: [], cables: [],
    desc: '로봇팔이 블록을 내려놓을 목표 위치입니다. 카메라에 보이고 팔이 닿는 곳(팔 앞 약 20~40 cm)에 둡니다.',
  });
  root.userData.part = { id: 'drop_zone', name: root.userData.title, desc: root.userData.desc };
  return root;
}
