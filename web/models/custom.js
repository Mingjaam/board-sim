// An object described by its props instead of code: a list of simple shapes (checked by server/custom.js).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function geometry(s, [x, y, z]) {
  switch (s) {
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 40).scale(x, y, z);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 40).scale(x, y, z);
    case 'sphere': return new THREE.SphereGeometry(0.5, 36, 24).scale(x, y, z);
    case 'torus': { const r = Math.min(y, x) / 2; return new THREE.TorusGeometry(Math.max(0.0005, x / 2 - r), r, 18, 48).rotateX(Math.PI / 2).scale(1, 1, z / x); }      // lies flat; y is its thickness
    case 'capsule': { const r = Math.min(x, z) / 2; return new THREE.CapsuleGeometry(r, Math.max(0.0001, y - 2 * r), 10, 28); }
    default: return new RoundedBoxGeometry(x, y, z, 3, Math.min(x, y, z) * 0.12);
  }
}
/** Lettering on a thin plate facing +Z (turn it with `rot`). */
function lettering(p) {
  const h = 128, w = Math.max(32, Math.min(1024, Math.round(h * p.size[0] / p.size[1]))), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = p.color; g.font = `700 ${h * 0.78}px "Malgun Gothic", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.text || '', w / 2, h / 2 + 4, w - 8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(p.size[0], p.size[1]), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
}

export function build(opts = {}) {
  const p = opts.props || {}, root = new THREE.Group(), R = Math.PI / 180; root.name = 'custom';
  const parts = p.parts?.length ? p.parts : [{ shape: 'box', size: [0.06, 0.04, 0.06], pos: [0, 0.02, 0], color: '#5aa9e6' }];
  for (const s of parts) {
    let m;
    if (s.shape === 'text') { if (typeof document === 'undefined') continue; m = lettering(s); }
    else {
      const o = { color: s.color, roughness: s.rough ?? 0.55, metalness: s.metal ?? 0 };
      if (s.glow) Object.assign(o, { emissive: s.color, emissiveIntensity: s.glow });
      if (s.clear) Object.assign(o, { transparent: true, opacity: 1 - s.clear * 0.9 });
      m = new THREE.Mesh(geometry(s.shape, s.size), new THREE.MeshStandardMaterial(o));
      m.castShadow = !s.clear; m.receiveShadow = true;
    }
    m.position.set(...s.pos); if (s.rot) m.rotation.set(s.rot[0] * R, s.rot[1] * R, s.rot[2] * R);
    root.add(m);
  }
  const b = p.box || [0.06, 0.04, 0.06];
  Object.assign(root.userData, { kind: 'peripheral', title: p.name || '직접 만든 물건', desc: p.desc || 'Claude가 말로 받은 설명대로 만든 물건입니다.', size: { x: b[0], y: b[1], z: b[2] }, ports: [], cables: [] });
  root.userData.part = { id: 'custom', name: root.userData.title, desc: root.userData.desc };
  return root;
}
