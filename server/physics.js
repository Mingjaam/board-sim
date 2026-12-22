// Rigid-body physics of the bench (Rapier): the blocks fall, slide, tip over and
// stack; the arms' links and fingers push them; a block is carried only by the
// friction of the two finger pads squeezing it. The arms themselves are
// integrated in piper.js (their own joint dynamics) and appear here as moving
// bodies, so a block never stops an arm, but the desk and the things standing
// on it do (piper.js asks `env()` below).
import RAPIER from '@dimforge/rapier3d-compat';
import { fk, toBench, rotToBench, BASE_H } from './piper.js';

let loaded = false;
export async function initPhysics() { if (!loaded) { await RAPIER.init(); loaded = true; } }

const STEP = 0.004;                     // one physics step, s
export const FLOOR_Y = -0.75;           // the room's floor below the desk tops
const DESK_T = 0.04;
// Arm parts do not collide with each other, nor with an arm's base (the arm model keeps its own links apart from it).
const WORLD = (0x0001 << 16) | 0x0007, ARM = (0x0002 << 16) | 0x0001, BASE = (0x0004 << 16) | 0x0001;
const FINGER_K = 4000, FINGER_TRAVEL = 0.0355, FINGER_SPEED = 0.045;      // N/m, m (each finger), m/s
const BLOCK_DENSITY = 600;              // kg/m^3 (wood)

const quatOf = R => {
  const t = R[0] + R[4] + R[8];
  let x, y, z, w;
  if (t > 0) { const k = Math.sqrt(t + 1) * 2; w = k / 4; x = (R[7] - R[5]) / k; y = (R[2] - R[6]) / k; z = (R[3] - R[1]) / k; }
  else if (R[0] > R[4] && R[0] > R[8]) { const k = Math.sqrt(1 + R[0] - R[4] - R[8]) * 2; w = (R[7] - R[5]) / k; x = k / 4; y = (R[1] + R[3]) / k; z = (R[2] + R[6]) / k; }
  else if (R[4] > R[8]) { const k = Math.sqrt(1 + R[4] - R[0] - R[8]) * 2; w = (R[2] - R[6]) / k; x = (R[1] + R[3]) / k; y = k / 4; z = (R[5] + R[7]) / k; }
  else { const k = Math.sqrt(1 + R[8] - R[0] - R[4]) * 2; w = (R[3] - R[1]) / k; x = (R[2] + R[6]) / k; y = (R[5] + R[7]) / k; z = k / 4; }
  return { x, y, z, w };
};
const yawQuat = a => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
const V = (x, y, z) => ({ x, y, z });
const QX = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }, QZ = { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 };

// Shapes of the arm's links, in each link's own frame (see web/models/piper.js): [frame, kind, ...]
export const LINK_SHAPES = [
  [1, 'capsule', [0.1425, 0, 0], 0.1225, 0.03, QZ], [1, 'ball', [0.28503, 0, 0], 0.038],
  [2, 'capsule', [-0.022, -0.0625, 0], 0.0425, 0.031, null],
  [3, 'capsule', [0, 0, -0.081], 0.051, 0.027, QX], [3, 'ball', [0, 0, 0], 0.032],
  [4, 'capsule', [0, -0.049, 0], 0.029, 0.026, null],
  [5, 'box', [0, 0, 0.032], [0.025, 0.047, 0.028]], [5, 'box', [0, 0, 0.064], [0.015, 0.05, 0.006]],
];

export class BenchPhysics {
  /** @param desks [{ minX, maxX, minZ, maxZ }] desk tops, at y = 0 */
  constructor(desks) {
    const w = this.world = new RAPIER.World(V(0, -9.81, 0));
    const ip = w.integrationParameters;
    ip.dt = STEP; ip.lengthUnit = 0.05; ip.numSolverIterations = 8; ip.contact_natural_frequency = 200;
    this.desks = desks.map(d => ({ c: [(d.minX + d.maxX) / 2, -DESK_T / 2, (d.minZ + d.maxZ) / 2], h: [(d.maxX - d.minX) / 2, DESK_T / 2, (d.maxZ - d.minZ) / 2], yaw: 0 }));
    for (const d of this.desks) w.createCollider(RAPIER.ColliderDesc.cuboid(...d.h).setTranslation(...d.c).setFriction(0.5).setCollisionGroups(WORLD));
    w.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.05, 20).setTranslation(0, FLOOR_Y - 0.05, 0).setFriction(0.6).setCollisionGroups(WORLD));
    this.things = new Map();      // object id -> { kind: 'block' | 'static', body, collider, key, size, last }
    this.arms = new Map();        // arm object id -> { arm, o, links, fingers, hand }
    this.boxes = [];              // static boxes the arms can run into (bench frame)
    this.acc = 0;
  }

  /**
   * Make the physics world match the bench.
   * @param objects   lab objects (id -> { type, pos, rotY, props, quat? })
   * @param shapeOf   object -> { kind: 'block', size } | { kind: 'static', size: [x, y, z] } | null
   */
  sync(objects, shapeOf) {
    const seen = new Set();
    for (const o of Object.values(objects)) {
      const sh = shapeOf(o);
      if (!sh) continue;
      seen.add(o.id);
      let t = this.things.get(o.id);
      const pose = JSON.stringify([o.pos, o.rotY || 0, o.quat || null]);
      if (sh.kind === 'block') {
        const s = sh.size;
        if (t && (t.kind !== 'block' || t.size !== s)) { this._drop(o.id); t = null; }
        const at = () => ({ p: V(o.pos[0], (o.pos[1] || 0) + s / 2, o.pos[2]), q: o.quat ? { x: o.quat[0], y: o.quat[1], z: o.quat[2], w: o.quat[3] } : yawQuat(o.rotY || 0) });
        if (!t) {
          const { p, q } = at();
          const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.3));
          const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(s / 2, s / 2, s / 2).setMass(BLOCK_DENSITY * s ** 3).setFriction(0.5).setRestitution(0.05).setCollisionGroups(WORLD), body);
          this.things.set(o.id, t = { kind: 'block', body, collider, size: s, last: pose });
        } else if (t.last !== pose) {
          // Someone moved it (the user, or a program asking for a new layout): put it there, at rest.
          const { p, q } = at();
          t.body.setTranslation(p, true); t.body.setRotation(q, true); t.body.setLinvel(V(0, 0, 0), true); t.body.setAngvel(V(0, 0, 0), true);
          t.last = pose;
        }
      } else {
        const key = pose + JSON.stringify(sh.size);
        if (t && t.key !== key) { this._drop(o.id); t = null; }
        if (!t) {
          const [x, y, z] = sh.size, c = [o.pos[0], (o.pos[1] || 0) + y / 2, o.pos[2]];
          const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(x / 2, y / 2, z / 2).setTranslation(...c).setRotation(yawQuat(o.rotY || 0)).setFriction(0.5).setCollisionGroups(sh.soft ? BASE : WORLD));
          this.things.set(o.id, { kind: 'static', collider, key, box: { c, h: [x / 2, y / 2, z / 2], yaw: o.rotY || 0, soft: !!sh.soft } });
        }
      }
    }
    for (const id of [...this.things.keys()]) if (!seen.has(id)) this._drop(id);
    this.boxes = [...this.desks, ...[...this.things.values()].filter(t => t.kind === 'static' && !t.box.soft).map(t => t.box)];
    for (const rec of this.arms.values()) this._env(rec);
  }
  _drop(id) {
    const t = this.things.get(id);
    if (!t) return;
    if (t.body) this.world.removeRigidBody(t.body); else this.world.removeCollider(t.collider, true);
    this.things.delete(id);
  }

  // ---- arms ---------------------------------------------------------------------
  /** Put an arm's links and fingers into the world (again, if the arm was moved). */
  attach(id, o, arm) {
    const key = JSON.stringify([o.pos, o.rotY || 0]);
    let rec = this.arms.get(id);
    if (rec && rec.key === key && rec.arm === arm) return;
    if (rec) this.detach(id);
    rec = { arm, o: { pos: o.pos.slice(), rotY: o.rotY || 0 }, key, links: [], fingers: [], quat: [] };
    const F = fk(arm.q, true), w = this.world;
    const poseOf = k => { const p = toBench(rec.o, F[k].p); return { p: V(p[0], p[1], p[2]), q: quatOf(rotToBench(rec.o, F[k].R)) }; };
    for (let k = 1; k <= 5; k++) {
      const { p, q } = poseOf(k);
      const body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z).setRotation(q));
      rec.quat[k] = q;
      for (const s of LINK_SHAPES.filter(s => s[0] === k)) {
        const d = s[1] === 'capsule' ? RAPIER.ColliderDesc.capsule(s[3], s[4]) : s[1] === 'ball' ? RAPIER.ColliderDesc.ball(s[3]) : RAPIER.ColliderDesc.cuboid(...s[3]);
        d.setTranslation(...s[2]).setFriction(0.4).setCollisionGroups(ARM);
        if (s[1] === 'capsule' && s[5]) d.setRotation(s[5]);
        w.createCollider(d, body);
      }
      rec.links[k] = body;
    }
    rec.hand = rec.links[5];
    // Fingers: free bodies on a rail across the hand (its y axis), each pulled by a force-limited motor.
    const R5 = rotToBench(rec.o, F[5].R), hp = toBench(rec.o, F[5].p), hq = quatOf(R5);
    for (const s of [-1, 1]) {
      const off = s * arm.g / 2, p = [hp[0] + R5[1] * off, hp[1] + R5[4] * off, hp[2] + R5[7] * off];
      const body = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...p).setRotation(hq).setGravityScale(0).setCcdEnabled(true));
      const collider = w.createCollider(RAPIER.ColliderDesc.cuboid(0.009, 0.004, 0.036).setTranslation(0, s * 0.004, 0.111).setMass(0.03).setFriction(0.9)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Max).setCollisionGroups(ARM), body);
      const joint = w.createImpulseJoint(RAPIER.JointData.prismatic(V(0, 0, 0), V(0, 0, 0), V(0, s, 0)), rec.hand, body, true);
      joint.setLimits(0, FINGER_TRAVEL); joint.configureMotorModel(RAPIER.MotorModel.ForceBased);
      rec.fingers.push({ s, body, collider, joint });
    }
    this.arms.set(id, rec);
    this._env(rec);
  }
  detach(id) {
    const rec = this.arms.get(id);
    if (!rec) return;
    for (const f of rec.fingers) this.world.removeRigidBody(f.body);
    for (const b of rec.links) if (b) this.world.removeRigidBody(b);
    rec.arm.env = null;
    this.arms.delete(id);
  }

  /** What an arm can run into: the desks and the things standing on them, as seen from its base frame. */
  _env(rec) {
    const o = rec.o, c = Math.cos(o.rotY), s = Math.sin(o.rotY);
    const near = this.boxes.filter(b => Math.abs(b.c[0] - o.pos[0]) < b.h[0] + b.h[2] + 0.9 && Math.abs(b.c[2] - o.pos[2]) < b.h[0] + b.h[2] + 0.9 && !(Math.hypot(b.c[0] - o.pos[0], b.c[2] - o.pos[2]) < 0.02))
      .map(b => ({ ...b, cy: Math.cos(b.yaw), sy: Math.sin(b.yaw) }));
    rec.arm.env = (p, r) => {
      // base (x forward, y left, z up) -> bench
      const wx = p[1] * c + p[0] * s + o.pos[0], wy = p[2] + BASE_H, wz = -p[1] * s + p[0] * c + o.pos[2];
      let best = null;
      if (wy - r < FLOOR_Y) best = [FLOOR_Y - (wy - r), 0, 1, 0];
      for (const b of near) {
        const dx = wx - b.c[0], dy = wy - b.c[1], dz = wz - b.c[2];
        const lx = dx * b.cy - dz * b.sy, lz = dx * b.sy + dz * b.cy;
        const qx = Math.max(-b.h[0], Math.min(b.h[0], lx)), qy = Math.max(-b.h[1], Math.min(b.h[1], dy)), qz = Math.max(-b.h[2], Math.min(b.h[2], lz));
        let ex = lx - qx, ey = dy - qy, ez = lz - qz, depth;
        const dist = Math.hypot(ex, ey, ez);
        if (dist > r) continue;
        if (dist > 1e-9) { depth = r - dist; ex /= dist; ey /= dist; ez /= dist; }
        else {
          // Centre inside the box: out through the nearest face.
          const px = b.h[0] - Math.abs(lx), py = b.h[1] - Math.abs(dy), pz = b.h[2] - Math.abs(lz);
          ex = ey = ez = 0;
          if (py <= px && py <= pz) { ey = dy >= 0 ? 1 : -1; depth = r + py; } else if (px <= pz) { ex = lx >= 0 ? 1 : -1; depth = r + px; } else { ez = lz >= 0 ? 1 : -1; depth = r + pz; }
        }
        if (!best || depth > best[0]) best = [depth, ex * b.cy + ez * b.sy, ey, -ex * b.sy + ez * b.cy];
      }
      if (!best) return null;
      // bench normal -> base frame
      const nx = best[1], nz = best[3], lx = nx * c - nz * s, lz = nx * s + nz * c;
      return [Math.min(best[0], 0.03), lz, lx, best[2]];
    };
  }

  /** Advance the world by dt seconds of real time. Returns how many physics steps were taken. */
  step(dt) {
    this.acc = Math.min(this.acc + dt, 0.1);
    let n = 0;
    while (this.acc >= STEP) {
      this.acc -= STEP; n++;
      for (const rec of this.arms.values()) {
        const arm = rec.arm;
        // An arm lying still with its motors off needs no integration.
        const idle = !arm.enabled.some(Boolean) && !arm.hand && arm.qd.every(v => Math.abs(v) < 2e-4);
        rec.still = idle ? (rec.still || 0) + 1 : 0;
        if (rec.still < 250) arm.tick(STEP); else arm.moving = false;
        const F = fk(arm.q, true);
        for (let k = 1; k <= 5; k++) {
          const p = toBench(rec.o, F[k].p);
          rec.links[k].setNextKinematicTranslation(V(p[0], p[1], p[2]));
          // q and -q are the same rotation, but a sign flip between steps would read as a full turn.
          const q = quatOf(rotToBench(rec.o, F[k].R)), was = rec.quat[k];
          if (was && q.x * was.x + q.y * was.y + q.z * was.z + q.w * was.w < 0) { q.x = -q.x; q.y = -q.y; q.z = -q.z; q.w = -q.w; }
          rec.quat[k] = q;
          rec.links[k].setNextKinematicRotation(q);
        }
        this._grip(rec);
      }
      this.world.step();
    }
    if (n) for (const rec of this.arms.values()) this._gripState(rec);
    return n;
  }

  /** Finger motors: both fingers follow one screw, which pushes with a limited force. */
  _grip(rec) {
    const arm = rec.arm, x = rec.fingers.map(f => this._travel(rec, f)), mean = (x[0] + x[1]) / 2;
    const fmax = Math.max(1.5, Math.min(30, arm.effort / 1000 * 8)), d = fmax / FINGER_K;
    rec.mean = mean;
    // An unpowered screw does not turn back: the fingers stay where they were left.
    if (!arm.gripOn) { rec.hold ??= mean; for (const f of rec.fingers) f.joint.configureMotorPosition(rec.hold, FINGER_K * 4, 400); rec.push = 0; return; }
    rec.hold = null;
    const want = Math.min(FINGER_TRAVEL, arm.tg / 2), target = Math.min(mean + d, Math.max(mean - d, want));
    for (const f of rec.fingers) f.joint.configureMotorPosition(target, FINGER_K, fmax / FINGER_SPEED);
    rec.push = (mean - target) * FINGER_K;        // + when closing
  }
  _travel(rec, f) {
    const a = f.body.translation(), b = rec.hand.translation(), q = rec.hand.rotation();
    // the hand's y axis in the world
    const yx = 2 * (q.x * q.y - q.w * q.z), yy = 1 - 2 * (q.x * q.x + q.z * q.z), yz = 2 * (q.y * q.z + q.w * q.x);
    return f.s * ((a.x - b.x) * yx + (a.y - b.y) * yy + (a.z - b.z) * yz);
  }
  _gripState(rec) {
    const arm = rec.arm, x = rec.fingers.map(f => this._travel(rec, f));
    const g = Math.max(0, x[0] + x[1]);
    if (Math.abs(g - arm.g) > 2e-5) arm.dirty = true;
    arm.g = g;
    // What each pad is pressing on.
    const hit = rec.fingers.map(f => {
      const ids = new Set();
      this.world.contactPairsWith(f.collider, other => {
        const body = other.parent();
        if (!body || !body.isDynamic()) return;
        this.world.contactPair(f.collider, other, m => { for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.0008) ids.add(body.handle); });
      });
      return ids;
    });
    let held = null;
    for (const [id, t] of this.things) if (t.body && hit[0].has(t.body.handle) && hit[1].has(t.body.handle)) held = id;
    if (held !== arm.held) { arm.held = held; arm.dirty = true; }
    // The screw's load, as the gripper reports it (N m): only while something resists.
    const stalled = arm.gripOn && Math.abs(arm.tg - g) > 0.0015 && Math.abs(rec.fingers[0].body.linvel().x) + Math.abs(rec.fingers[0].body.linvel().y) + Math.abs(rec.fingers[0].body.linvel().z) < 0.4;
    arm.gripLoad = held || stalled ? Math.max(-5, Math.min(5, (rec.push || 0) / 8)) : 0;
  }

  /** Blocks that moved since the last call: [{ id, pos (bottom centre... see below), quat }]. Also writes the pose back into the lab object. */
  moved(objects) {
    const out = [];
    for (const [id, t] of this.things) {
      if (t.kind !== 'block') continue;
      const o = objects[id];
      if (!o) continue;
      const p = t.body.translation(), q = t.body.rotation();
      const sig = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)},${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)}`;
      if (sig === t.sig) continue;
      t.sig = sig;
      // Fell out of the room somehow: back onto the floor under the desk.
      if (p.y < FLOOR_Y - 1 || Math.abs(p.x) > 15 || Math.abs(p.z) > 15) { t.body.setTranslation(V(0, FLOOR_Y + 0.05, 0.3), true); t.body.setLinvel(V(0, 0, 0), true); continue; }
      const upright = Math.abs(q.x) < 0.002 && Math.abs(q.z) < 0.002;
      o.pos = [+p.x.toFixed(4), +(p.y - t.size / 2).toFixed(4), +p.z.toFixed(4)];
      o.rotY = +(2 * Math.atan2(q.y, q.w)).toFixed(4);
      if (upright) delete o.quat; else o.quat = [q.x, q.y, q.z, q.w].map(v => +v.toFixed(4));
      t.last = JSON.stringify([o.pos, o.rotY || 0, o.quat || null]);
      out.push({ id, c: [+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4)], q: [q.x, q.y, q.z, q.w].map(v => +v.toFixed(4)), s: t.size });
    }
    return out;
  }
  /** True while any block is still moving. */
  get busy() { for (const t of this.things.values()) if (t.body && !t.body.isSleeping()) return true; return false; }
}
