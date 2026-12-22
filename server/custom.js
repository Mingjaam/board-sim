// Things made up on the spot: an object of type `custom` is a list of simple shapes. The chat makes these
// for anything the catalog does not have, without new code and without restarting the server.
export const SHAPES = ['box', 'cylinder', 'cone', 'sphere', 'torus', 'capsule', 'text'];
const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const vec = (a, n, lo, hi, d) => Array.from({ length: n }, (_, i) => num(Array.isArray(a) ? a[i] : a, lo, hi, d));

/** Check and tidy a description: { name, desc, parts: [{ shape, size, pos, rot, color, metal, rough, glow, clear, text }] } (metres, degrees). */
export function cleanCustom(m) {
  if (!m || !Array.isArray(m.parts) || !m.parts.length) throw new Error('parts(도형 목록)가 필요합니다');
  if (m.parts.length > 160) throw new Error('도형은 160개까지 쓸 수 있습니다');
  const lo = [9, 0, 9], hi = [-9, 0.005, -9];
  const parts = m.parts.map((p, i) => {
    if (!SHAPES.includes(p.shape)) throw new Error(`${i + 1}번째 도형의 shape이 잘못되었습니다: ${p.shape} (가능: ${SHAPES.join(', ')})`);
    const q = { shape: p.shape, size: vec(p.size, 3, 0.0005, 1.5, 0.02), pos: vec(p.pos, 3, -1.5, 1.5, 0), color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#9aa1a9' };
    if (p.rot) q.rot = vec(p.rot, 3, -360, 360, 0);
    for (const [k, d] of [['metal', 0], ['rough', 0.55], ['glow', 0], ['clear', 0]]) if (p[k] !== undefined) q[k] = num(p[k], 0, k === 'glow' ? 8 : 1, d);
    if (p.text !== undefined) q.text = String(p.text).slice(0, 60);
    const r = q.rot ? Math.hypot(...q.size) / 2 : 0;
    for (let k = 0; k < 3; k++) { const h = r || q.size[k] / 2; lo[k] = Math.min(lo[k], q.pos[k] - h); hi[k] = Math.max(hi[k], q.pos[k] + h); }
    return q;
  });
  return {
    name: String(m.name || '직접 만든 물건').slice(0, 30), desc: String(m.desc || '').slice(0, 200), parts,
    // Outer size around the origin, for the physics and for finding free places on the desk.
    box: [0, 1, 2].map(k => +(k === 1 ? hi[1] : 2 * Math.max(-lo[k], hi[k])).toFixed(4)),
  };
}
