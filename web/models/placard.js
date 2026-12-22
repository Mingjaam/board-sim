// A small desk sign naming an experiment bench. Its text is the object's `text` setting.
import * as THREE from 'three';

export function build(opts = {}) {
  const root = new THREE.Group();
  const text = String(opts.props?.text || '실험'), sub = String(opts.props?.sub || '');
  const W = 0.2, H = 0.07;
  const c = document.createElement('canvas'); c.width = 800; c.height = 280;
  const g = c.getContext('2d');
  g.fillStyle = '#16324f'; g.fillRect(0, 0, 800, 280);
  g.fillStyle = '#4cc2ff'; g.fillRect(0, 0, 14, 280);
  g.fillStyle = '#fff'; g.font = 'bold 92px "Malgun Gothic", sans-serif'; g.textBaseline = 'middle';
  g.fillText(text, 44, sub ? 104 : 140, 730);
  if (sub) { g.fillStyle = '#bcd6ea'; g.font = '46px "Malgun Gothic", sans-serif'; g.fillText(sub, 46, 206, 730); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
  const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.006, H + 0.006, 0.004), new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.6 }));
  const tiltG = new THREE.Group(); tiltG.rotation.x = -0.35; tiltG.position.set(0, H / 2 + 0.006, 0);
  face.position.z = 0.0022; back.castShadow = true;
  tiltG.add(back, face);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(W * 0.6, 0.006, 0.05), new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.6 }));
  foot.position.set(0, 0.003, -0.012); foot.castShadow = true;
  root.add(tiltG, foot);
  Object.assign(root.userData, { kind: 'peripheral', title: '실험 이름표', desc: `${text}${sub ? ' — ' + sub : ''}`, size: { x: W, y: H, z: 0.05 }, ports: [], cables: [] });
  root.userData.part = { id: 'placard', name: '실험 이름표', desc: root.userData.desc };
  return root;
}
