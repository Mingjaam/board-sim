// A printed guide: a few A4 sheets, page 1 on top. Lies flat with the head of the page toward -Z; origin under its middle.
// Its picture is page 1 as the printer stored it (/api/doc/<id>/1.jpg).
import * as THREE from 'three';

export const A4 = [0.21, 0.297];
const paperMat = (map = null) => new THREE.MeshStandardMaterial({ color: map ? 0xffffff : 0xf6f6f3, roughness: 0.86, map, side: THREE.DoubleSide });

/** One sheet with a slight natural curl at its corners. */
export function sheetGeometry(curl = 0.0022) {
  const g = new THREE.PlaneGeometry(A4[0], A4[1], 14, 20); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (A4[0] / 2), z = p.getZ(i) / (A4[1] / 2);
    p.setY(i, curl * (Math.max(0, x) ** 3 * Math.max(0, z) ** 3 * 2.4 + 0.35 * x ** 4 * z ** 4));
  }
  g.computeVertexNormals();
  return g;
}

const textures = new Map();
/** Page `n` of document `doc` as a texture (shared). */
export function pageTexture(doc, n = 1) {
  const key = `${doc}/${n}`;
  if (!textures.has(key)) {
    const t = new THREE.TextureLoader().load(`/api/doc/${key}.jpg`, () => pageTexture.onload?.());
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
    textures.set(key, t);
  }
  return textures.get(key);
}

export function build(opts = {}) {
  const p = opts.props || {}, n = Math.max(1, Math.min(12, p.pages || 1)), root = new THREE.Group(); root.name = 'paper';
  const under = new THREE.Group();
  const blank = paperMat();
  for (let i = 0; i < Math.min(n - 1, 5); i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(A4[0], 0.00012, A4[1]), blank);
    m.position.set(Math.sin(i * 2.3) * 0.0007, 0.0001 + i * 0.00016, Math.cos(i * 1.7) * 0.0008); m.rotation.y = Math.sin(i * 3.1) * 0.004; m.castShadow = i === 0; m.receiveShadow = true; under.add(m);
  }
  const y = 0.0003 + Math.min(n - 1, 5) * 0.00016;
  const sheet = new THREE.Mesh(sheetGeometry(), paperMat(p.doc && typeof document !== 'undefined' ? pageTexture(p.doc) : null));
  sheet.position.y = y; sheet.castShadow = sheet.receiveShadow = true;
  root.add(under, sheet);
  Object.assign(root.userData, {
    kind: 'peripheral', title: '인쇄된 가이드', size: { x: A4[0], y: y + 0.001, z: A4[1] }, sheet, ports: [], cables: [],
    desc: `${p.title || '실험'} 설치 가이드 · A4 ${n}장. 더블클릭하면 들고 읽습니다.`,
  });
  root.userData.part = { id: 'paper', name: p.title ? `가이드: ${p.title}` : '인쇄된 가이드', desc: root.userData.desc };
  return root;
}
