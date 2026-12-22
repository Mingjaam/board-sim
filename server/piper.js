// AgileX PiPER arm (6 axes + gripper), simulated at the level of its CAN bus.
// The board talks to it with the vendor's own SDK (piper_sdk) over can0; this
// file is the arm's controller: it decodes the SDK's command frames, moves the
// joints, and sends back the feedback frames the SDK expects.
// Frame layouts and the kinematic (DH) parameters are those of piper_sdk 0.6.2.

const D2R = Math.PI / 180;
// Modified DH parameters, metres / radians (piper_sdk kinematics/piper_fk.py, with the 2 degree offset).
const A = [0, 0, 0.28503, -0.02198, 0, 0];
const ALPHA = [0, -Math.PI / 2, 0, Math.PI / 2, -Math.PI / 2, Math.PI / 2];
const THETA = [0, -172.22 * D2R, -102.78 * D2R, 0, 0, 0];
const D = [0.123, 0, 0, 0.25075, 0, 0.091];
export const DH = { A, ALPHA, THETA, D };
export const LIMITS = [[-2.6179, 2.6179], [0, 3.14], [-2.967, 0], [-1.745, 1.745], [-1.22, 1.22], [-2.09439, 2.09439]];
const MAX_SPEED = [180, 195, 180, 225, 225, 225].map(d => d * D2R);      // rad/s at 100 %
export const GRIPPER_MAX = 0.07;        // opening between the fingers, m
const GRIPPER_SPEED = 0.09;             // m/s
export const TOOL = 0.135;              // flange -> point between the fingertips, along the tool axis
const TIP = 0.012;                      // fingertips reach this far past that point
export const BASE_H = 0.012;            // the base frame sits this far above the desk (mounting plate)
// A green dot on the gripper body (link 6 frame, on its -x face: the side that faces up when the gripper points forward), for camera calibration.
export const MARKER = [-0.0256, 0, 0.032], MARKER_R = 0.011;

// ---- small matrix helpers: a pose is { R: 9 numbers row-major, p: [x, y, z] } -------------
const mulR = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const rot = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const tr = R => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
const mul = (a, b) => { const p = rot(a.R, b.p); return { R: mulR(a.R, b.R), p: [p[0] + a.p[0], p[1] + a.p[1], p[2] + a.p[2]] }; };

function link(i, q) {
  const ca = Math.cos(ALPHA[i]), sa = Math.sin(ALPHA[i]), th = q + THETA[i], ct = Math.cos(th), st = Math.sin(th);
  return { R: [ct, -st, 0, st * ca, ct * ca, -sa, st * sa, ct * sa, ca], p: [A[i], -sa * D[i], ca * D[i]] };
}

/** Pose of the flange (joint 6 frame) in the base frame. `all` returns every joint frame. */
export function fk(q, all = false) {
  let T = link(0, q[0]);
  const frames = [T];
  for (let i = 1; i < 6; i++) { T = mul(T, link(i, q[i])); frames.push(T); }
  return all ? frames : T;
}

/** Roll, pitch, yaw (R = Rz(yaw) Ry(pitch) Rx(roll)), radians: the SDK's convention for RX, RY, RZ. */
export function rpyOf(R) {
  if (R[6] < -1 + 1e-4) return [Math.atan2(R[1], R[4]), Math.PI / 2, 0];
  if (R[6] > 1 - 1e-4) return [-Math.atan2(R[1], R[4]), -Math.PI / 2, 0];
  const pitch = Math.atan2(-R[6], Math.hypot(R[0], R[3])), c = Math.cos(pitch);
  return [Math.atan2(R[7] / c, R[8] / c), pitch, Math.atan2(R[3] / c, R[0] / c)];
}
export function rotOf([rx, ry, rz]) {
  const cr = Math.cos(rx), sr = Math.sin(rx), cp = Math.cos(ry), sp = Math.sin(ry), cy = Math.cos(rz), sy = Math.sin(rz);
  return [cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr, sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr, -sp, cp * sr, cp * cr];
}

/** Rotation that takes Ra to Rb, as a rotation vector in the base frame. */
function rotErr(Ra, Rb) {
  const E = mulR(Rb, tr(Ra));
  const c = Math.min(1, Math.max(-1, (E[0] + E[4] + E[8] - 1) / 2)), ang = Math.acos(c);
  if (ang < 1e-9) return [0, 0, 0];
  const v = [E[7] - E[5], E[2] - E[6], E[3] - E[1]];
  if (Math.PI - ang < 1e-3) {
    // Half a turn: the antisymmetric part vanishes, take the axis from the diagonal.
    const ax = [Math.sqrt(Math.max(0, (E[0] + 1) / 2)), Math.sqrt(Math.max(0, (E[4] + 1) / 2)), Math.sqrt(Math.max(0, (E[8] + 1) / 2))];
    if (E[1] + E[3] < 0) ax[1] = -ax[1];
    if (E[2] + E[6] < 0) ax[2] = -ax[2];
    return ax.map(a => a * ang);
  }
  const k = ang / (2 * Math.sin(ang));
  return v.map(x => x * k);
}

function solve(M, b, n) {
  // Gaussian elimination with partial pivoting; M is n x n (array of rows), destroyed.
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k < n; k++) M[r][k] -= f * M[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}

const clampQ = q => q.map((v, i) => Math.min(LIMITS[i][1], Math.max(LIMITS[i][0], v)));

/** Joint angles that put the flange at `target` ({R, p}), starting the search from `seed`. Null if out of reach. */
export function ik(target, seed, iters = 80) {
  const tries = [seed, [0, 1.2, -1.0, 0, 0.9, 0], [0, 1.9, -1.4, 0, 1.0, 0], [0, 0.7, -0.7, 0, 0.6, 0]];
  for (const start of tries) {
    let q = clampQ(start);
    for (let it = 0; it < iters; it++) {
      const T = fk(q);
      const e = [target.p[0] - T.p[0], target.p[1] - T.p[1], target.p[2] - T.p[2], ...rotErr(T.R, target.R)];
      if (Math.hypot(e[0], e[1], e[2]) < 1e-4 && Math.hypot(e[3], e[4], e[5]) < 1e-3) return q;
      // Numeric Jacobian.
      const J = Array.from({ length: 6 }, () => new Array(6));
      for (let j = 0; j < 6; j++) {
        const h = 1e-5, q2 = q.slice(); q2[j] += h;
        const T2 = fk(q2), re = rotErr(T.R, T2.R);
        for (let k = 0; k < 3; k++) { J[k][j] = (T2.p[k] - T.p[k]) / h; J[k + 3][j] = re[k] / h; }
      }
      // Damped least squares: dq = J^T (J J^T + l^2 I)^-1 e
      const M = Array.from({ length: 6 }, (_, r) => Array.from({ length: 6 }, (_, c) => { let s = r === c ? 1e-4 : 0; for (let k = 0; k < 6; k++) s += J[r][k] * J[c][k]; return s; }));
      const y = solve(M, e.slice(), 6);
      if (!y) break;
      let big = 0;
      const dq = Array.from({ length: 6 }, (_, j) => { let s = 0; for (let k = 0; k < 6; k++) s += J[k][j] * y[k]; big = Math.max(big, Math.abs(s)); return s; });
      const sc = big > 0.4 ? 0.4 / big : 1;
      q = clampQ(q.map((v, j) => v + dq[j] * sc));
    }
  }
  return null;
}

// ---- rigid-body model ---------------------------------------------------------------
// The arm is simulated as six rigid links driven by torque-limited motors: gravity,
// inertia, joint friction, the end stops and contact with the desk all act on it.
// Masses follow the published URDF roughly (arm about 4 kg with the gripper); centres
// of mass and inertias are estimates from the link shapes.
const GRAV = 9.81;
const LINKS = [
  { m: 0.71, c: [0, 0, -0.02], I: [0.0009, 0.0009, 0.0007] },
  { m: 1.17, c: [0.14, 0, 0], I: [0.0007, 0.0082, 0.0082] },
  { m: 0.50, c: [-0.02, -0.06, 0], I: [0.0008, 0.0003, 0.0008] },
  { m: 0.38, c: [0, 0, -0.07], I: [0.0006, 0.0006, 0.0002] },
  { m: 0.383, c: [0, -0.045, 0], I: [0.0003, 0.0002, 0.0003] },
  { m: 0.52, c: [0, 0, 0.045], I: [0.0006, 0.0005, 0.0003] },
];
const ARMATURE = [0.15, 0.15, 0.15, 0.03, 0.03, 0.02];     // rotor inertia seen through the gears, kg m^2
const VISCOUS = [4, 4, 4, 1, 1, 0.5];                      // N m s/rad
const COULOMB = [0.5, 0.5, 0.5, 0.15, 0.15, 0.1];          // N m
const TAU_MAX = [35, 35, 35, 10, 10, 6];                   // peak motor torque at the joint, N m
const KP = [900, 900, 900, 250, 250, 120], KD = [46, 46, 38, 9, 8, 4.6];   // the joint position loops
const ACC_MAX = [5, 5, 5, 8, 8, 8];                        // rad/s^2
const TORQUE_COEF = [1.18125, 1.18125, 1.18125, 0.95844, 0.95844, 0.95844];   // N m per A (the SDK's constants)
const SUB = 0.001;                                         // integration step, s
// Spheres standing in for the links when they touch the desk or things on it: [link, x, y, z, radius] (link frame).
const SPHERES = [
  [1, 0.07, 0, 0, 0.032], [1, 0.14, 0, 0, 0.032], [1, 0.21, 0, 0, 0.032], [1, 0.285, 0, 0, 0.04],
  [2, -0.022, -0.06, 0, 0.033], [2, -0.022, -0.105, 0, 0.033],
  [3, 0, 0, -0.08, 0.03], [3, 0, 0, 0, 0.034],
  [4, 0, -0.05, 0, 0.03],
  [5, 0, 0.028, 0.035, 0.03], [5, 0, -0.028, 0.035, 0.03],
];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Joint torques that produce accelerations `qdd` at state (q, qd) under gravity g (recursive Newton-Euler). */
function rnea(q, qd, qdd, g) {
  const L = new Array(6);
  let w = [0, 0, 0], wd = [0, 0, 0], vd = [0, 0, g];
  for (let i = 0; i < 6; i++) {
    const T = link(i, q[i]), Rt = tr(T.R), p = T.p, { m, c, I } = LINKS[i];
    const wp = rot(Rt, w), wdp = rot(Rt, wd);
    const wn = [wp[0], wp[1], wp[2] + qd[i]];
    const wdn = [wdp[0] + wp[1] * qd[i], wdp[1] - wp[0] * qd[i], wdp[2] + qdd[i]];
    const t1 = cross(wd, p), t2 = cross(w, cross(w, p));
    const vdn = rot(Rt, [t1[0] + t2[0] + vd[0], t1[1] + t2[1] + vd[1], t1[2] + t2[2] + vd[2]]);
    const a1 = cross(wdn, c), a2 = cross(wn, cross(wn, c));
    const F = [m * (a1[0] + a2[0] + vdn[0]), m * (a1[1] + a2[1] + vdn[1]), m * (a1[2] + a2[2] + vdn[2])];
    const wIw = cross(wn, [I[0] * wn[0], I[1] * wn[1], I[2] * wn[2]]);
    const N = [I[0] * wdn[0] + wIw[0], I[1] * wdn[1] + wIw[1], I[2] * wdn[2] + wIw[2]];
    L[i] = { R: T.R, p, F, N };
    w = wn; wd = wdn; vd = vdn;
  }
  const tau = new Array(6);
  let f = [0, 0, 0], n = [0, 0, 0];
  for (let i = 5; i >= 0; i--) {
    const { F, N } = L[i], c = LINKS[i].c, cf = cross(c, F);
    let fi = F, ni = [N[0] + cf[0], N[1] + cf[1], N[2] + cf[2]];
    if (i < 5) {
      const Rn = L[i + 1].R, rf = rot(Rn, f), rn = rot(Rn, n), pf = cross(L[i + 1].p, rf);
      fi = [rf[0] + F[0], rf[1] + F[1], rf[2] + F[2]];
      ni = [ni[0] + rn[0] + pf[0], ni[1] + rn[1] + pf[1], ni[2] + rn[2] + pf[2]];
    }
    tau[i] = ni[2]; f = fi; n = ni;
  }
  return tau;
}
const ZERO6 = [0, 0, 0, 0, 0, 0];
/** Torques that hold the arm still against gravity at q. */
export const gravityTorque = q => rnea(q, ZERO6, ZERO6, GRAV);
function massMatrix(q) {
  const M = Array.from({ length: 6 }, () => new Array(6));
  for (let j = 0; j < 6; j++) {
    const e = [0, 0, 0, 0, 0, 0]; e[j] = 1;
    const col = rnea(q, ZERO6, e, 0);
    for (let i = 0; i < 6; i++) M[i][j] = col[i];
  }
  for (let i = 0; i < 6; i++) M[i][i] += ARMATURE[i];
  return M;
}

function axisRot([x, y, z], a) {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
/** Rotation a fraction f of the way from Ra to Rb. */
function slerpR(Ra, Rb, f) {
  const re = rotErr(Ra, Rb), ang = Math.hypot(...re);
  return ang < 1e-9 ? Ra : mulR(axisRot(re.map(v => v / ang), ang * f), Ra);
}

/** Circle through three points: centre, the two in-plane axes at p1, and the angle swept from p1 through p2 to p3. */
function arcOf(p1, p2, p3) {
  const a = p2.map((v, i) => v - p1[i]), b = p3.map((v, i) => v - p1[i]), n = cross(a, b), nn = dot(n, n);
  if (nn < 1e-12) return null;                                  // the points lie on a line
  const aa = dot(a, a), bb = dot(b, b), t1 = cross(n, a), t2 = cross(b, n);
  const c = p1.map((v, i) => v + (bb * t1[i] + aa * t2[i]) / (2 * nn));
  const u = p1.map((v, i) => v - c[i]), r = Math.hypot(...u), nz = n.map(v => v / Math.sqrt(nn)), ux = u.map(v => v / r), uy = cross(nz, ux);
  const angOf = p => { const d = p.map((v, i) => v - c[i]); let t = Math.atan2(dot(d, uy), dot(d, ux)); if (t < 0) t += 2 * Math.PI; return t; };
  const th2 = angOf(p2), th3 = angOf(p3);
  return { c, r, ux, uy, sweep: th3 > th2 ? th3 : th3 + 2 * Math.PI };
}

// ---- CAN frames ----------------------------------------------------------------
const i32 = (b, o) => b.readInt32BE(o);
function frame(id, fill) { const b = Buffer.alloc(10); b.writeUInt16BE(id, 0); fill(b.subarray(2)); return b; }
const unscale = (v, bits, lo, hi) => v / ((1 << bits) - 1) * (hi - lo) + lo;

export class Piper {
  constructor(id) {
    this.id = id;
    this.q = [0, 0, 0, 0, 0, 0]; this.qd = [0, 0, 0, 0, 0, 0];
    this.qr = this.q.slice(); this.vr = [0, 0, 0, 0, 0, 0];        // where the position loops are told to be right now
    this.tq = this.q.slice(); this.cap = MAX_SPEED.slice();        // joint target and the speed each joint may use to get there
    this.path = null;                                              // Cartesian path being followed (MOVE L / MOVE C)
    this.g = 0; this.tg = 0; this.effort = 1000; this.gripOn = false; this.gripLoad = 0;
    this.enabled = [false, false, false, false, false, false];
    this.ctrlMode = 0; this.moveMode = 1; this.rate = 50; this.mit = false;
    this.mitCmd = Array.from({ length: 6 }, () => ({ p: 0, v: 0, kp: 10, kd: 0.8, t: 0 }));
    this.status = 0; this.estop = false; this.moving = false;
    this.teach = 0; this.rec = []; this.play = null;               // drag teaching: 1 recording, 3 replaying
    this.master = false; this.fbOff = 0; this.ctrlOff = 0; this.linkOff = 0;
    this.cart = [0, 0, 0, 0, 0, 0]; this.jcmd = [0, 0, 0, 0, 0, 0]; this.arc = [null, null, null];
    this.limits = LIMITS.map(l => l.slice()); this.vmax = MAX_SPEED.slice(); this.amax = ACC_MAX.slice();
    this.crash = [0, 0, 0, 0, 0, 0];
    this.hand = null;                   // { p: [x, y, z] } a person pulling the gripper toward this point (base frame)
    this.env = null;                    // (point, radius) -> [depth, nx, ny, nz] | null : what the arm can run into
    this.held = null;                   // id of the block between the fingers, set by the bench physics
    this.tauM = [0, 0, 0, 0, 0, 0]; this.tauExt = [0, 0, 0, 0, 0, 0];
    this.out = [];                      // frames answered outside the regular feedback (firmware text, limits)
    this.n = 0; this.dirty = true; this.M = null; this.grav = null; this.k = 0;
  }

  get allOn() { return this.enabled.every(Boolean); }
  get ready() { return this.allOn && this.ctrlMode === 1 && !this.estop && !this.master && !this.teach; }
  /** The motors only balance gravity, so the arm can be moved by hand (drag teaching, or a teaching-input arm). */
  get free() { return this.master || this.teach === 1; }
  /** Pose of the point between the fingertips, base frame. */
  tool(q = this.q) { const T = fk(q); const z = rot(T.R, [0, 0, TOOL]); return { R: T.R, p: [T.p[0] + z[0], T.p[1] + z[1], T.p[2] + z[2]] }; }
  clamp(q) { return q.map((v, i) => Math.min(this.limits[i][1], Math.max(this.limits[i][0], v))); }

  hold() { this.tq = this.q.slice(); this.qr = this.q.slice(); this.vr.fill(0); this.path = null; this.play = null; }
  /** New joint target: every joint arrives at the same moment. */
  goto(target) {
    this.path = null; this.tq = target;
    let T = 0;
    const d = target.map((v, i) => Math.abs(v - this.qr[i]));
    for (let i = 0; i < 6; i++) T = Math.max(T, d[i] / (this.vmax[i] * this.rate / 100));
    this.cap = d.map((v, i) => T > 1e-6 ? Math.max(0.02, v / T) : this.vmax[i] * this.rate / 100);
  }

  /** One command frame from the board (or from a teaching-input arm on the same bus). */
  onFrame(id, d) {
    if (id >= 0x150 + this.ctrlOff && id <= 0x15F + this.ctrlOff) id -= this.ctrlOff;
    else if (id >= 0x150 && id <= 0x17F) return;                         // addressed to an arm with another offset
    if (this.master && id >= 0x151 && id <= 0x15F) return;               // a teaching-input arm takes no motion commands
    switch (id) {
      case 0x150:
        if (d[0] === 1) { this.estop = true; this.status = 1; this.hold(); }
        else if (d[0] === 2) { this.estop = false; this.status = 0; this.hold(); }
        if (d[1] === 1 && this.path) this.path.paused = true;
        if (d[1] === 2 && this.path) this.path.paused = false;
        if (d[1] === 3 || d[1] === 4 || d[1] === 6) this.hold();
        switch (d[2]) {
          case 1: this.teach = 1; this.rec = []; this.status = 0x0B; break;                       // start recording: the arm goes limp against gravity only
          case 2: if (this.teach === 1) { this.teach = 0; this.status = 0; this.hold(); } break;
          case 3: if (this.rec.length && this.allOn) { this.teach = 3; this.play = { i: 0 }; this.status = 0x0C; } break;
          case 4: if (this.play) this.play.paused = true; this.status = 0x0D; break;
          case 5: if (this.play) this.play.paused = false; this.status = 0x0C; break;
          case 6: this.teach = 0; this.status = 0; this.hold(); break;
          case 7: if (this.rec.length && this.allOn) { this.teach = 0; this.rate = 30; this.goto(this.rec[0].q.slice()); } break;
        }
        break;
      case 0x151: {
        this.ctrlMode = d[0]; this.moveMode = d[1]; this.rate = Math.min(100, d[2]);
        const mit = d[3] === 0xAD || d[1] === 4;
        if (mit && !this.mit) this.mitCmd.forEach((c, i) => { c.p = this.q[i]; c.v = 0; c.kp = 10; c.kd = 0.8; c.t = 0; });
        if (!mit && this.mit) this.hold();
        this.mit = mit;
        if (this.ctrlMode !== 1) this.hold();
        break;
      }
      case 0x152: this.cart[0] = i32(d, 0); this.cart[1] = i32(d, 4); break;
      case 0x153: this.cart[2] = i32(d, 0); this.cart[3] = i32(d, 4); break;
      case 0x154: {
        this.cart[4] = i32(d, 0); this.cart[5] = i32(d, 4);
        if (!this.ready || this.mit || (this.moveMode !== 0 && this.moveMode !== 2)) break;
        const target = this.cartPose();
        if (this.moveMode === 2) { const T = fk(this.qr); this.startPath([{ kind: 'line', p0: T.p, R0: T.R, p1: target.p, R1: target.R }]); break; }
        const sol = ik(target, this.qr);
        if (!sol) { this.status = 2; break; }           // no solution
        this.status = 0; this.goto(sol);
        break;
      }
      case 0x155: this.jcmd[0] = i32(d, 0); this.jcmd[1] = i32(d, 4); break;
      case 0x156: this.jcmd[2] = i32(d, 0); this.jcmd[3] = i32(d, 4); break;
      case 0x157: {
        this.jcmd[4] = i32(d, 0); this.jcmd[5] = i32(d, 4);
        if (!this.ready || this.mit || this.moveMode !== 1) break;
        const want = this.jcmd.map(v => v * 1e-3 * D2R), lim = this.clamp(want);
        this.status = want.some((v, i) => Math.abs(v - lim[i]) > 1e-6) ? 4 : 0;        // target exceeds a joint limit
        if (lim.some((v, i) => Math.abs(v - this.tq[i]) > 1e-7) || this.path) this.goto(lim);
        break;
      }
      case 0x158: {
        // MOVE C: the pose just sent is the start (1), a point on the way (2) or the end (3) of an arc.
        const n = d[0];
        if (n < 1 || n > 3) break;
        this.arc[n - 1] = this.cartPose();
        if (n === 3 && this.ready && !this.mit && this.moveMode === 3 && this.arc[0] && this.arc[1]) {
          const [a, b, c] = this.arc, circ = arcOf(a.p, b.p, c.p), T = fk(this.qr);
          this.arc = [null, null, null];
          if (!circ) { this.status = 2; break; }
          this.startPath([{ kind: 'line', p0: T.p, R0: T.R, p1: a.p, R1: a.R }, { kind: 'arc', ...circ, R0: a.R, R1: c.R }]);
        }
        break;
      }
      case 0x159: {
        const code = d[6];
        this.gripOn = code === 1 || code === 3;
        this.effort = d.readUInt16BE(4);
        if (this.gripOn) this.tg = Math.min(GRIPPER_MAX, Math.max(0, i32(d, 0) * 1e-6));
        break;
      }
      case 0x15A: case 0x15B: case 0x15C: case 0x15D: case 0x15E: case 0x15F: {
        // MIT control of one motor: torque = kp (p - q) + kd (v - qd) + t
        if (!this.mit) break;
        const c = this.mitCmd[id - 0x15A];
        c.p = unscale(d.readUInt16BE(0), 16, -12.5, 12.5);
        c.v = unscale((d[2] << 4) | (d[3] >> 4), 12, -45, 45);
        c.kp = unscale(((d[3] & 0x0F) << 8) | d[4], 12, 0, 500);
        c.kd = unscale((d[5] << 4) | (d[6] >> 4), 12, -5, 5);
        c.t = unscale(((d[6] & 0x0F) << 4) | (d[7] >> 4), 8, -8, 8);            // the SDK packs the torque over -8 .. 8 N m (its comment says 18)
        break;
      }
      case 0x470: {
        // Linkage: 0xFA makes this a teaching-input arm (it is moved by hand and sends what it does as commands), 0xFC a motion-output arm.
        if (d[0] === 0xFA) { this.master = true; this.ctrlMode = 6; this.mit = false; this.teach = 0; this.hold(); }
        else if (d[0] === 0xFC) { this.master = false; this.ctrlMode = 0; this.hold(); }
        this.fbOff = d[1] & 0x30; this.ctrlOff = d[2] & 0x30; this.linkOff = d[3] & 0x30;
        this.out.push(frame(0x476, b => { b[0] = 0x70; }));
        this.dirty = true;
        break;
      }
      case 0x471: {
        const on = d[1] === 2, n = d[0];
        const set = i => { if (on && !this.enabled[i]) { this.qr[i] = this.tq[i] = this.q[i]; this.vr[i] = 0; } this.enabled[i] = on; };
        if (n === 0xFF || n === 7) { for (let i = 0; i < 6; i++) set(i); this.gripOn = on; }      // the SDK's EnablePiper() sends 7 for "every motor"
        else if (n >= 1 && n <= 6) set(n - 1);
        if (!this.allOn) { this.path = null; this.play = null; }
        this.dirty = true;
        break;
      }
      case 0x472: {
        const n = d[0];
        if (n < 1 || n > 6) break;
        if (d[1] === 2) this.out.push(frame(0x47C, b => { b[0] = n; b.writeUInt16BE(Math.round(this.amax[n - 1] * 100), 1); }));
        else this.out.push(frame(0x473, b => { b[0] = n; b.writeInt16BE(Math.round(this.limits[n - 1][1] / D2R * 10), 1); b.writeInt16BE(Math.round(this.limits[n - 1][0] / D2R * 10), 3); b.writeUInt16BE(Math.round(this.vmax[n - 1] * 1000), 5); }));
        break;
      }
      case 0x474: {
        // Angle limits (0.1 degree) and top speed (0.001 rad/s) of one joint; 0x7FFF leaves a value as it is.
        const n = d[0];
        if (n < 1 || n > 6) break;
        const hi = d.readInt16BE(1), lo = d.readInt16BE(3), v = d.readUInt16BE(5);
        if (hi !== 0x7FFF) this.limits[n - 1][1] = Math.min(LIMITS[n - 1][1], hi / 10 * D2R);
        if (lo !== 0x7FFF) this.limits[n - 1][0] = Math.max(LIMITS[n - 1][0], lo / 10 * D2R);
        if (v !== 0x7FFF && v > 0) this.vmax[n - 1] = Math.min(MAX_SPEED[n - 1], v / 1000);
        this.out.push(frame(0x476, b => { b[0] = 0x74; }));
        break;
      }
      case 0x475: {
        const n = d[0], each = f => { if (n === 7) for (let i = 0; i < 6; i++) f(i); else if (n >= 1 && n <= 6) f(n - 1); };
        if (d[2] === 0xAE) { const a = d.readUInt16BE(3); if (a > 0 && a !== 0x7FFF) each(i => { this.amax[i] = Math.min(ACC_MAX[i], a / 100); }); }
        if (d[5] === 0xAE && this.status !== 1) this.status = 0;
        this.out.push(frame(0x476, b => { b[0] = 0x75; b[1] = d[1] === 0xAE ? 1 : 0; }));
        break;
      }
      case 0x477:
        if (d[0] === 1) this.out.push(frame(0x478, b => { b.writeUInt16BE(500, 0); b.writeUInt16BE(2000, 2); b.writeUInt16BE(1500, 4); b.writeUInt16BE(6000, 6); }));
        if (d[0] === 2) this.out.push(frame(0x47B, b => { for (let i = 0; i < 6; i++) b[i] = this.crash[i]; }));
        if (d[0] === 4) this.out.push(frame(0x47E, b => { b[0] = 100; b[1] = 70; b[2] = 1; }));
        if (d[1] === 2) { this.limits = LIMITS.map(l => l.slice()); this.vmax = MAX_SPEED.slice(); this.amax = ACC_MAX.slice(); this.out.push(frame(0x476, b => { b[0] = 0x77; })); }
        break;
      case 0x47A:
        for (let i = 0; i < 6; i++) this.crash[i] = Math.min(8, d[i]);
        this.out.push(frame(0x476, b => { b[0] = 0x7A; }));
        break;
      case 0x4AF:
        if (d[0] === 0x01) {
          const text = Buffer.from('BoardLab PiPER simulator\r\nH-V1.2-1\r\nS-V1.6-3\r\n'.padEnd(56, ' '));
          for (let o = 0; o < text.length; o += 8) this.out.push(frame(0x4AF, b => text.copy(b, 0, o, o + 8)));
        }
        break;
    }
  }
  /** The pose last sent with 0x152..0x154: position in 0.001 mm, angles in 0.001 degree. */
  cartPose() { return { p: this.cart.slice(0, 3).map(v => v * 1e-6), R: rotOf(this.cart.slice(3).map(v => v * 1e-3 * D2R)) }; }

  startPath(segs) {
    for (const s of segs) {
      const turn = Math.hypot(...rotErr(s.R0, s.R1));
      s.len = Math.max(s.kind === 'line' ? Math.hypot(...s.p1.map((v, i) => v - s.p0[i])) : s.r * s.sweep, turn * 0.15);
    }
    this.path = { segs: segs.filter(s => s.len > 1e-6), i: 0, s: 0, v: 0, paused: false };
    this.status = 0;
    if (!this.path.segs.length) this.path = null;
  }
  /** Move the reference along the Cartesian path for `dt` seconds; returns the joint angles for the new point. */
  followPath(dt) {
    const P = this.path, seg = P.segs[P.i];
    const vmax = P.paused ? 0 : 0.5 * this.rate / 100, acc = 1.5;
    let left = seg.len - P.s;
    for (let k = P.i + 1; k < P.segs.length; k++) left += P.segs[k].len;
    const want = Math.min(vmax, Math.sqrt(2 * acc * Math.max(0, left)));
    P.v += Math.max(-acc * dt, Math.min(acc * dt, want - P.v));
    P.s += Math.max(P.v, left < 1e-4 ? 0.01 : 0) * dt;
    let cur = seg;
    while (P.s >= cur.len && P.i < P.segs.length - 1) { P.s -= cur.len; P.i++; cur = P.segs[P.i]; }
    const f = Math.min(1, P.s / cur.len), done = f >= 1 && P.i === P.segs.length - 1;
    let p;
    if (cur.kind === 'line') p = cur.p0.map((v, i) => v + (cur.p1[i] - v) * f);
    else { const a = cur.sweep * f, c = Math.cos(a) * cur.r, s = Math.sin(a) * cur.r; p = cur.c.map((v, i) => v + cur.ux[i] * c + cur.uy[i] * s); }
    const sol = ik({ p, R: slerpR(cur.R0, cur.R1, f) }, this.qr, 16);
    if (!sol) { this.status = 2; this.path = null; this.vr.fill(0); this.tq = this.qr.slice(); return null; }
    if (done) { this.path = null; this.tq = sol.slice(); }
    return sol;
  }

  /**
   * Advance by dt seconds of real time.
   * `this.env(point, radius)` (base frame) tells whether a sphere of the arm touches something solid.
   */
  tick(dt) {
    const steps = Math.max(1, Math.min(100, Math.round(dt / SUB))), h = dt / steps;
    const q0 = this.q.slice();
    // References that are planned once per tick: Cartesian paths and replayed teaching.
    let lin = null;
    const active = this.ready && !this.mit;
    if (active && this.path) {
      const sol = this.followPath(dt);
      if (sol) lin = sol.map((v, i) => (v - this.qr[i]) / steps);
    } else if (this.teach === 3 && this.play && this.allOn && !this.estop) {
      if (!this.play.paused) this.play.i += dt / 0.02;
      const i = Math.min(this.rec.length - 1, Math.floor(this.play.i)), r = this.rec[i];
      lin = r.q.map((v, k) => (v - this.qr[k]) / steps);
      this.tg = r.g;
      if (i >= this.rec.length - 1) { this.teach = 0; this.play = null; this.status = 0; this.tq = r.q.slice(); }
    }
    if (this.teach === 1) { this.recT = (this.recT || 0) + dt; while (this.recT >= 0.02) { this.recT -= 0.02; if (this.rec.length < 30000) this.rec.push({ q: this.q.slice(), g: this.g }); } }

    for (let s = 0; s < steps; s++) {
      // -- where the position loops should be
      if (lin) { for (let i = 0; i < 6; i++) { this.qr[i] += lin[i]; this.vr[i] = lin[i] / h; } }
      else if (active) {
        for (let i = 0; i < 6; i++) {
          const e = this.tq[i] - this.qr[i], a = this.amax[i];
          const want = Math.sign(e) * Math.min(this.cap[i], Math.sqrt(2 * a * Math.abs(e)));
          this.vr[i] += Math.max(-a * h, Math.min(a * h, want - this.vr[i]));
          if (Math.abs(e) < 2e-5 && Math.abs(this.vr[i]) < 2 * a * h) { this.qr[i] = this.tq[i]; this.vr[i] = 0; }
          else this.qr[i] += this.vr[i] * h;
        }
      } else this.vr.fill(0);
      if (this.free || this.mit) { for (let i = 0; i < 6; i++) { this.qr[i] = this.tq[i] = this.q[i]; } }

      // -- forces
      if (this.k++ % 4 === 0 || !this.M) { this.M = massMatrix(this.q); this.grav = rnea(this.q, ZERO6, ZERO6, GRAV); }
      const bias = rnea(this.q, this.qd, ZERO6, GRAV);
      const ext = this.external();
      const A = this.M.map(r => r.slice()), b = new Array(6);
      for (let i = 0; i < 6; i++) {
        const q = this.q[i], v = this.qd[i];
        let kp = 0, kd = 0, ff = 0, pr = q, vrf = 0;
        if (this.enabled[i]) {
          if (this.estop) { kd = KD[i]; ff = this.grav[i] * 0.85; }                    // quick stop: brake, then sink slowly
          else if (this.mit) { const c = this.mitCmd[i]; kp = c.kp; kd = c.kd; ff = c.t; pr = c.p; vrf = c.v; }
          else if (this.free) { ff = this.grav[i]; kd = KD[i] * 0.03; }
          else { kp = KP[i]; kd = KD[i]; ff = this.grav[i]; pr = this.qr[i]; vrf = this.vr[i]; }
        }
        let tau = kp * (pr - q) + kd * (vrf - v) + ff;
        if (Math.abs(tau) > TAU_MAX[i]) { tau = Math.sign(tau) * TAU_MAX[i]; kp = 0; kd = 0; b[i] = tau; }       // saturated: a constant torque
        else { b[i] = kp * (pr - q - h * v) + kd * (vrf - v) + ff; A[i][i] += h * kd + h * h * kp; }
        this.tauM[i] = tau;
        // Friction and the end stops.
        A[i][i] += h * VISCOUS[i];
        b[i] += -VISCOUS[i] * v - COULOMB[i] * Math.tanh(v / 0.05) + ext[i] - bias[i];
        const lo = LIMITS[i][0] - 0.01, hi = LIMITS[i][1] + 0.01;
        if (q < lo) b[i] += 3000 * (lo - q) - 30 * v; else if (q > hi) b[i] += 3000 * (hi - q) - 30 * v;
      }
      const acc = solve(A, b, 6) || ZERO6;
      for (let i = 0; i < 6; i++) { this.qd[i] += acc[i] * h; this.q[i] += this.qd[i] * h; }
      this.tauExt = ext;
    }
    // A collision the arm notices (only when a protection level is set): stop where it is.
    if (active && this.crash.some((l, i) => l > 0 && Math.abs(this.tauExt[i]) > (9 - l) * (i < 3 ? 1.5 : 0.5))) { this.status = 7; this.hold(); }
    this.moving = this.q.some((v, i) => Math.abs(v - q0[i]) > 2e-6);
    if (this.moving) this.dirty = true;
  }

  /** Joint torques from everything outside the arm: contact with solid things, and a hand on the gripper. */
  external() {
    const tau = [0, 0, 0, 0, 0, 0];
    if (!this.env && !this.hand) return tau;
    const F = fk(this.q, true);
    const push = (k, p, f) => {
      for (let i = 0; i <= k; i++) {
        const R = F[i].R, o = F[i].p, z = [R[2], R[5], R[8]];
        tau[i] += dot(cross(z, [p[0] - o[0], p[1] - o[1], p[2] - o[2]]), f);
      }
    };
    const velOf = (k, p) => {
      const v = [0, 0, 0];
      for (let i = 0; i <= k; i++) {
        const R = F[i].R, o = F[i].p, c = cross([R[2], R[5], R[8]], [p[0] - o[0], p[1] - o[1], p[2] - o[2]]);
        v[0] += c[0] * this.qd[i]; v[1] += c[1] * this.qd[i]; v[2] += c[2] * this.qd[i];
      }
      return v;
    };
    const at = (k, l) => { const p = rot(F[k].R, l); return [p[0] + F[k].p[0], p[1] + F[k].p[1], p[2] + F[k].p[2]]; };
    if (this.env) {
      const touch = (k, l, r) => {
        const p = at(k, l), hit = this.env(p, r);
        if (!hit) return;
        const n = [hit[1], hit[2], hit[3]], v = velOf(k, p), vn = dot(v, n);
        const fn = Math.max(0, 60000 * hit[0] - 400 * vn);
        const vt = [v[0] - vn * n[0], v[1] - vn * n[1], v[2] - vn * n[2]], sp = Math.hypot(...vt), mu = 0.4 * fn / Math.max(sp, 0.02);
        push(k, p, [fn * n[0] - mu * vt[0], fn * n[1] - mu * vt[1], fn * n[2] - mu * vt[2]]);
      };
      for (const s of SPHERES) touch(s[0], [s[1], s[2], s[3]], s[4]);
      // The fingers: the tips are stopped 1.5 mm early, so the pads themselves (bodies in the bench physics) never dig into the desk.
      for (const sg of [-1, 1]) { const y = sg * (this.g / 2 + 0.004); touch(5, [0, y, 0.11], 0.0105); for (const x of [-0.007, 0.007]) touch(5, [x, y, TOOL + TIP - 0.006], 0.0075); }
    }
    if (this.hand) {
      const p = at(5, [0, 0, TOOL]), v = velOf(5, p);
      let f = [0, 1, 2].map(i => 150 * (this.hand.p[i] - p[i]) - 25 * v[i]);
      const mag = Math.hypot(...f);
      if (mag > 25) f = f.map(x => x * 25 / mag);
      push(5, p, f);
    }
    return tau;
  }

  /** Frames this arm puts on the bus this tick. */
  feedback() {
    const f = this.out.splice(0), o = this.fbOff;
    const T = fk(this.q), rpy = rpyOf(T.R), pose = [...T.p.map(v => Math.round(v * 1e6)), ...rpy.map(v => Math.round(v / D2R * 1000))];
    const deg = this.q.map(v => Math.round(v / D2R * 1000));
    const reached = !this.path && !this.play && this.tq.every((v, i) => Math.abs(v - this.q[i]) < 4e-3) && this.qd.every(v => Math.abs(v) < 0.02);
    f.push(frame(0x2A1 + o, b => { b[0] = this.master ? 6 : this.teach ? 2 : this.ctrlMode; b[1] = this.status; b[2] = this.mit ? 4 : this.moveMode; b[3] = this.teach; b[4] = reached ? 0 : 1; b[5] = 0; }));
    if (this.master) {
      // A teaching-input arm reports nothing about itself; it sends what it is doing as commands for the arm that follows it.
      const c = this.linkOff;
      if (this.n % 25 === 0) f.push(frame(0x471, b => { b[0] = 7; b[1] = 2; }));
      f.push(frame(0x151 + c, b => { b[0] = 1; b[1] = 1; b[2] = 100; b[3] = 0; }));
      for (let i = 0; i < 3; i++) f.push(frame(0x155 + c + i, b => { b.writeInt32BE(deg[i * 2], 0); b.writeInt32BE(deg[i * 2 + 1], 4); }));
      f.push(frame(0x159 + c, b => { b.writeInt32BE(Math.round(this.g * 1e6), 0); b.writeUInt16BE(1000, 4); b[6] = 1; }));
      this.n++;
      return Buffer.concat(f);
    }
    for (let i = 0; i < 3; i++) {
      f.push(frame(0x2A2 + o + i, b => { b.writeInt32BE(pose[i * 2], 0); b.writeInt32BE(pose[i * 2 + 1], 4); }));
      f.push(frame(0x2A5 + o + i, b => { b.writeInt32BE(deg[i * 2], 0); b.writeInt32BE(deg[i * 2 + 1], 4); }));
    }
    f.push(frame(0x2A8 + o, b => { b.writeInt32BE(Math.round(this.g * 1e6), 0); b.writeInt16BE(Math.max(-5000, Math.min(5000, Math.round(this.gripLoad * 1000))), 4); b[6] = this.gripOn ? 0x40 : 0; }));
    const i16 = v => Math.max(-32768, Math.min(32767, Math.round(v)));
    for (let i = 0; i < 6; i++) f.push(frame(0x251 + i, b => { b.writeInt16BE(i16(this.qd[i] * 1000), 0); b.writeInt16BE(i16(this.tauM[i] / TORQUE_COEF[i] * 1000), 2); b.writeInt32BE(Math.round(this.q[i] * 1000), 4); }));
    if (this.n++ % 10 === 0) for (let i = 0; i < 6; i++) f.push(frame(0x261 + i, b => { b.writeUInt16BE(240, 0); b.writeInt16BE(36, 2); b[4] = 34; b[5] = this.enabled[i] ? 0x40 : 0; b.writeUInt16BE(Math.min(65535, Math.round(Math.abs(this.tauM[i] / TORQUE_COEF[i]) * 1000)), 6); }));
    return Buffer.concat(f);
  }

  /** Power lost: every motor lets go. */
  powerOff() {
    if (this.enabled.some(Boolean) || this.ctrlMode || this.master) this.dirty = true;
    this.enabled.fill(false); this.gripOn = false; this.ctrlMode = 0; this.mit = false; this.estop = false; this.teach = 0; this.master = false; this.status = 0;
    this.path = null; this.play = null; this.fbOff = this.ctrlOff = this.linkOff = 0;
  }

  /** What the 3D view needs. */
  view() {
    const mode = this.master ? 'master' : this.teach === 1 ? 'teach' : this.estop ? 'estop' : this.mit ? 'mit' : '';
    return { q: this.q.map(v => +v.toFixed(4)), g: +this.g.toFixed(4), en: this.allOn, held: this.held || null, st: this.status, mode };
  }
}

// ---- where the arm stands on the bench ---------------------------------------------
// Bench coordinates: x right, y up, z toward the viewer. The arm's base frame: x forward, y left, z up.
// The model faces +z of its own object frame, so base (x, y, z) = object (z, x, y).

/** Base-frame point -> bench point, for an arm object at pos/rotY. */
export function toBench(o, p) {
  const lx = p[1], ly = p[2] + BASE_H, lz = p[0], c = Math.cos(o.rotY || 0), s = Math.sin(o.rotY || 0);
  return [lx * c + lz * s + o.pos[0], ly, -lx * s + lz * c + o.pos[2]];
}
export function toBase(o, w) {
  const dx = w[0] - o.pos[0], dz = w[2] - o.pos[2], c = Math.cos(o.rotY || 0), s = Math.sin(o.rotY || 0);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return [lz, lx, (w[1] || 0) - BASE_H];
}
/** Base-frame rotation (row-major) -> bench-frame rotation. */
export function rotToBench(o, R) {
  const L = [R[3], R[4], R[5], R[6], R[7], R[8], R[0], R[1], R[2]];          // rows y, z, x of the base become x, y, z of the object
  const c = Math.cos(o.rotY || 0), s = Math.sin(o.rotY || 0);
  return mulR([c, 0, s, 0, 1, 0, -s, 0, c], L);
}
export { rot, mulR, tr, TIP, SPHERES };
