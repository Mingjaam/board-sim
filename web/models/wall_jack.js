// Internet socket (the building's network outlet) as a small desk-standing
// box with one RJ45 port on the front. Units: metres, Y up, port toward +Z.
import * as THREE from 'three';

export function build() {
  const root = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.9 });
  const W = 0.086, H = 0.086, D = 0.034;
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), white);
  body.position.y = H / 2; body.castShadow = body.receiveShadow = true;
  body.userData.part = { id: 'plate', name: '인터넷 단자', desc: '건물의 인터넷 회선(ISP)이 들어오는 랜 단자입니다. 공유기의 WAN 포트를 랜 케이블로 여기에 연결하면 그 공유기에 물린 보드들이 인터넷을 쓸 수 있습니다.' };
  const hole = new THREE.Mesh(new THREE.BoxGeometry(0.0125, 0.0105, 0.004), dark);
  hole.position.set(0, 0.04, D / 2 - 0.001);
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#2f6fd0'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText('INTERNET', 128, 44);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.015), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  label.position.set(0, 0.066, D / 2 + 0.0003);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.002, 0.001), new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x39ff6a, emissiveIntensity: 1.6 }));
  led.position.set(0.012, 0.04, D / 2);
  root.add(body, hole, label, led);
  Object.assign(root.userData, {
    kind: 'peripheral', title: '인터넷 단자 (ISP 회선)', size: { x: W, y: H, z: D },
    desc: '인터넷이 들어오는 랜 단자입니다. 공유기의 WAN 포트를 여기에 연결하세요.',
    ports: [{ id: 'net', type: 'rj45', label: '인터넷', desc: '공유기의 WAN 포트와 랜 케이블로 연결합니다.', pos: [0, 0.04, D / 2 + 0.001], dir: [0, 0, 1], up: [0, 1, 0] }],
    cables: [],
  });
  root.userData.part = { id: 'wall_jack', name: root.userData.title, desc: root.userData.desc };
  return root;
}
