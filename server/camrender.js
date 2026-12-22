// A camera on the bench, rendered here on the server: a small software
// rasteriser that draws the desks, the blocks, the drop zones, the arms and
// plain boxes for everything else, as seen through a pinhole lens.
// The browser's own renderer is not used for these cameras, so a board keeps
// getting pictures when nobody has the lab open.
import jpeg from 'jpeg-js';

const LIGHT = (() => { const v = [-0.35, 0.85, -0.4], n = Math.hypot(...v); return v.map(x => x / n); })();
const AMBIENT = 0.46, DIFFUSE = 0.58;
const BG = { key: null, rgb: null, depth: null };
const norm = v => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Surface patterns: (u, v) in metres on the rectangle, centred -> colour multiplier or colour.
export const TEX = {
  wood: (c, u, v) => { const k = 0.955 + 0.03 * Math.sin(v * 260 + 1.2 * Math.sin(u * 7) + 0.6 * Math.sin(u * 23 + v * 3)) + 0.015 * Math.sin(u * 3.1 + v * 47); return [c[0] * k, c[1] * k, c[2] * k]; },
  zone: (c, u, v) => { const r = Math.hypot(u, v) / 0.045; return Math.abs(r - 0.75) < 0.045 || Math.abs(r - 0.4) < 0.03 || (Math.abs(u) < 0.0008 && Math.abs(v) < 0.01) || (Math.abs(v) < 0.0008 && Math.abs(u) < 0.01) ? [52, 58, 68] : c; },
};

/**
 * @param cam   { pos, dir, up, hfov }  bench frame, hfov in radians
 * @param scene { rects: [{ y, cx, cz, hx, hz, yaw, color, tex? }], boxes: [{ c, h, R, color }], discs: [{ c, n, r, color }], floorY, floor }
 * @returns JPEG bytes
 */
export function render(cam, scene, w, h, quality = 80) {
  const f = norm(cam.dir), r = norm(cross(f, cam.up)), u = cross(r, f);
  const tx = Math.tan(cam.hfov / 2), ty = tx * h / w;
  let rgb = new Uint8ClampedArray(w * h * 4), depth = new Float32Array(w * h).fill(1e9);
  const P = cam.pos;
  // View space: x right, y down the image, z forward. Screen: pixel centres.
  const view = p => { const d = [p[0] - P[0], p[1] - P[1], p[2] - P[2]]; return [dot(d, r), -dot(d, u), dot(d, f)]; };
  const sx = v => (v[0] / (v[2] * tx) + 1) * w / 2, sy = v => (v[1] / (v[2] * ty) + 1) * h / 2;

  // ---- horizontal rectangles (desk tops, pads): per-pixel ray against the plane -----
  // The desks and pads rarely change: their layer is drawn once and reused until they do.
  const bgKey = JSON.stringify([cam, scene.rects, scene.floorY, w, h]);
  if (BG.key === bgKey) { rgb.set(BG.rgb); depth.set(BG.depth); }
  else {
    const rects = [{ y: scene.floorY, cx: 0, cz: 0, hx: 50, hz: 50, yaw: 0, color: scene.floor || [58, 52, 48] }, ...scene.rects];
    for (const q of rects) {
      let x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1;
      const c = Math.cos(q.yaw || 0), s = Math.sin(q.yaw || 0);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => view([q.cx + a * q.hx * c + b * q.hz * s, q.y, q.cz - a * q.hx * s + b * q.hz * c]));
      if (corners.every(v => v[2] > 0.05)) {
        x0 = Math.max(0, Math.floor(Math.min(...corners.map(sx)))); x1 = Math.min(w - 1, Math.ceil(Math.max(...corners.map(sx))));
        y0 = Math.max(0, Math.floor(Math.min(...corners.map(sy)))); y1 = Math.min(h - 1, Math.ceil(Math.max(...corners.map(sy))));
      }
      const shade = AMBIENT + DIFFUSE * Math.max(0, LIGHT[1]);
      for (let j = y0; j <= y1; j++) {
        const b = ((j + 0.5) / h * 2 - 1) * ty;
        for (let i = x0; i <= x1; i++) {
          const a = ((i + 0.5) / w * 2 - 1) * tx;
          const dy = f[1] + a * r[1] - b * u[1];
          if (dy > -1e-6) continue;
          const t = (q.y - P[1]) / dy, k = j * w + i;
          if (t <= 0 || t >= depth[k]) continue;
          const wx = P[0] + t * (f[0] + a * r[0] - b * u[0]) - q.cx, wz = P[2] + t * (f[2] + a * r[2] - b * u[2]) - q.cz;
          const lu = wx * c - wz * s, lv = wx * s + wz * c;
          if (Math.abs(lu) > q.hx || Math.abs(lv) > q.hz) continue;
          const col = q.tex ? TEX[q.tex](q.color, lu, lv) : q.color;
          depth[k] = t; const o = k * 4;
          rgb[o] = col[0] * shade; rgb[o + 1] = col[1] * shade; rgb[o + 2] = col[2] * shade;
        }
      }
    }
    BG.key = bgKey; BG.rgb = rgb.slice(); BG.depth = depth.slice();
  }

  // ---- triangles -----------------------------------------------------------------------
  const tri = (a, b, c, col) => {
    if (a[2] < 0.03 || b[2] < 0.03 || c[2] < 0.03) return;
    const ax = sx(a), ay = sy(a), bx = sx(b), by = sy(b), cx = sx(c), cy = sy(c);
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
    const ia = 1 / a[2], ib = 1 / b[2], ic = 1 / c[2];
    for (let j = y0; j <= y1; j++) {
      const py = j + 0.5;
      for (let i = x0; i <= x1; i++) {
        const px = i + 0.5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area, w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = 1 / (w0 * ia + w1 * ib + w2 * ic), k = j * w + i;
        if (z >= depth[k]) continue;
        depth[k] = z; const o = k * 4;
        rgb[o] = col[0]; rgb[o + 1] = col[1]; rgb[o + 2] = col[2];
      }
    }
  };
  const lit = (col, n) => { const k = AMBIENT + DIFFUSE * Math.max(0, dot(n, LIGHT)); return [col[0] * k, col[1] * k, col[2] * k]; };

  for (const b of scene.boxes) {
    const R = b.R, ax = [[R[0], R[3], R[6]], [R[1], R[4], R[7]], [R[2], R[5], R[8]]];      // the box's axes in the bench frame
    const corner = (i, j, k) => [0, 1, 2].map(m => b.c[m] + i * b.h[0] * ax[0][m] + j * b.h[1] * ax[1][m] + k * b.h[2] * ax[2][m]);
    for (let d = 0; d < 3; d++) for (const sgn of [-1, 1]) {
      const n = ax[d].map(v => v * sgn), ctr = [0, 1, 2].map(m => b.c[m] + n[m] * b.h[d]);
      if (dot(n, [P[0] - ctr[0], P[1] - ctr[1], P[2] - ctr[2]]) <= 0) continue;        // faces away
      const e1 = (d + 1) % 3, e2 = (d + 2) % 3, q = [];
      for (const [s1, s2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const ijk = [0, 0, 0]; ijk[d] = sgn; ijk[e1] = s1; ijk[e2] = s2; q.push(view(corner(...ijk))); }
      const col = lit(b.color, n);
      tri(q[0], q[1], q[2], col); tri(q[0], q[2], q[3], col);
    }
  }
  for (const d of scene.discs || []) {
    if (dot(d.n, [P[0] - d.c[0], P[1] - d.c[1], P[2] - d.c[2]]) <= 0) continue;
    const e1 = norm(cross(d.n, Math.abs(d.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), e2 = cross(d.n, e1), N = 14, col = d.flat ? d.color : lit(d.color, d.n);
    const c = view(d.c), ring = Array.from({ length: N }, (_, i) => { const a = i / N * 2 * Math.PI; return view([0, 1, 2].map(m => d.c[m] + d.r * (Math.cos(a) * e1[m] + Math.sin(a) * e2[m]))); });
    for (let i = 0; i < N; i++) tri(c, ring[i], ring[(i + 1) % N], col);
  }

  // ---- sensor noise, then JPEG ----------------------------------------------------------
  let seed = (scene.seed || 1) >>> 0;
  for (let k = 0; k < w * h * 4; k += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const n = ((seed >>> 16) & 7) - 3.5;
    rgb[k] += n; rgb[k + 1] += n; rgb[k + 2] += n; rgb[k + 3] = 255;
  }
  return jpeg.encode({ data: rgb, width: w, height: h }, quality).data;
}
