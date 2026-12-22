// A small desk sign naming an experiment bench. Its text is the object's `text` setting.
import * as THREE from 'three';
import { Kit, mm, std, rrect, hole, extrude, slab, cbox, frame, screw } from './detail.js';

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
  const dark = std(0x20262e, 0.55), edge = std(0x9aa1a9, 0.35, 0.85), black = std(0x08090a, 0.9);
  const tiltG = new THREE.Group(); tiltG.rotation.x = -0.35; tiltG.position.set(0, H / 2 + 0.006, 0);
  face.position.z = 0.0022;
  {
    const k = new Kit(), rim = rrect(W + 6 * mm, H + 6 * mm, 3 * mm); rim.holes.push(hole(W - 0.6 * mm, H - 0.6 * mm, 1.4 * mm));
    k.add(dark, extrude(rrect(W + 6 * mm, H + 6 * mm, 3 * mm), 3.9 * mm, 0.7 * mm, 4, -2 * mm)); k.add(edge, extrude(rim, 1 * mm, 0.3 * mm, 4, 1.8 * mm));            // back plate, metal frame round the printed card
    k.at(frame([0, 0, -2 * mm], [0, 0, -1], [0, 1, 0])); for (const x of [-1, 1]) for (const y of [-1, 1]) screw(k, edge, black, 2 * mm, 0.7 * mm, 'ph', x * 94 * mm, y * 29 * mm, 0, x + y);
    k.into(tiltG);
  }
  tiltG.add(face);
  const foot = new THREE.Group(); foot.position.set(0, 0, -0.012);
  {
    const k = new Kit(); k.add(dark, slab(rrect(W * 0.6, 0.05, 5 * mm), 6 * mm, 1.2 * mm, 3, 0.3 * mm)); k.add(black, slab(rrect(W * 0.58, 0.046, 4 * mm), 0.6 * mm, 0, 3));
    for (const s of [-1, 1]) k.add(dark, cbox(7 * mm, 20 * mm, 8 * mm, 1.4 * mm), s * 0.04, 13 * mm, 8 * mm, -0.35);                                                      // struts from the foot to the plate
    k.into(foot);
  }
  root.add(tiltG, foot);
  Object.assign(root.userData, { kind: 'peripheral', title: '실험 이름표', desc: `${text}${sub ? ' — ' + sub : ''}`, size: { x: W, y: H, z: 0.05 }, ports: [], cables: [] });
  root.userData.part = { id: 'placard', name: '실험 이름표', desc: root.userData.desc };
  return root;
}
