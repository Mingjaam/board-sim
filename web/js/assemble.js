// Things that arrive on the bench are put there one after another: each part comes down onto the desk,
// then its plugs travel to their ports and go in. The server's state is already final; this is only how it is shown.
// Used by bench.js: hide() for a part just built, plan() once the new state is known, before()/tween()/after() every frame.
import * as THREE from 'three';

const DROP = 440, PLUG = 820, NEXT_PART = 300, NEXT_PLUG = 480;      // ms
const MOST = 26;                                                     // more than this at once is a saved layout being opened: shown at once
const clamp01 = x => Math.min(1, Math.max(0, x)), soft = x => x * x * (3 - 2 * x);
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export class Assembly {
  constructor(bench) {
    this.b = bench; this.parts = new Map(); this.plugs = new Map(); this.cursor = 0; this.rings = [];
    this.off = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  get active() { return this.parts.size > 0 || this.plugs.size > 0; }
  wants(n) { return !this.off && this.b.ready && n > 0 && n <= MOST && !document.hidden; }

  hide(e) { if (e.type !== 'block' && e.type !== 'paper') this.parts.set(e.id, { e, t0: Infinity }); }

  /** Plugs whose connection is about to change, with where they are now. Call before the new connections are taken over. */
  changed(conns) {
    const out = [], b = this.b;
    if (!b.ready || this.off || document.hidden) return out;
    for (const [key, p] of b.plugs) {
      const was = b.conns[key], is = conns[key];
      if (was?.obj === is?.obj && was?.port === is?.port) continue;
      const o = p.body ? p.owner.group : p.mesh, fresh = this.parts.has(p.owner.id);
      if (fresh && !is) continue;
      out.push({ p, from: fresh ? null : { pos: o.position.clone(), quat: o.quaternion.clone() } });
    }
    return out.length > MOST * 2 ? [] : out;
  }

  plan(changed) {
    const now = performance.now(), fresh = [...this.parts.values()].filter(x => x.t0 === Infinity), waiting = new Set(fresh.map(x => x.e.id));
    if (!fresh.length && !changed.length) return;
    let t = Math.max(now + 60, this.cursor), left = changed.slice();
    const total = fresh.length * NEXT_PART + left.length * NEXT_PLUG, k = Math.min(1, 11000 / Math.max(1, total));
    const connect = () => {
      left = left.filter(c => {
        const host = this.b.conns[c.p.key]?.obj;
        if (waiting.has(c.p.owner.id) || (host && waiting.has(host))) return true;
        this.plugs.set(c.p.key, { ...c, t0: t + 140 * k, len: PLUG * Math.max(0.6, k) }); t += NEXT_PLUG * k;
        return false;
      });
    };
    connect();
    for (const f of fresh) { f.t0 = t; t += NEXT_PART * k; waiting.delete(f.e.id); connect(); }
    this.cursor = t;
    if (fresh.length > 1) this._watch(fresh.map(f => f.e));
  }

  /** Bring the place into view if it is not (or is too far away to see what happens). */
  _watch(list) {
    const b = this.b, at = list.filter(e => e.group || e.obj.pos).map(e => new THREE.Vector3(e.obj.pos[0], 0, e.obj.pos[2]));
    if (!at.length || b.drag || !b.controls.enabled) return;
    const box = new THREE.Box3().setFromPoints(at), c = box.getCenter(new THREE.Vector3()), r = Math.max(0.22, box.getSize(new THREE.Vector3()).length() / 2);
    const s = c.clone().project(b.camera), far = b.camera.position.distanceTo(c);
    if (Math.abs(s.x) < 0.6 && Math.abs(s.y) < 0.6 && s.z < 1 && far < r * 5 + 0.6) return;
    b.flyTo(c.clone().add(new THREE.Vector3(0, r * 1.5 + 0.28, r * 1.9 + 0.36)), c, 800);
  }

  finish() { this.cursor = 0; for (const x of this.parts.values()) if (x.t0 !== Infinity) x.t0 = -1e9; for (const x of this.plugs.values()) x.t0 = -1e9; }

  /** Start of a frame: parts on their way down. */
  before(now) {
    this._rings(now);
    if (!this.active) return;
    if (this.b.drag) this.finish();
    this.now = now; this.b.dirty = true;
    for (const [id, x] of this.parts) {
      if (this.b.entities.get(id) !== x.e) { this.parts.delete(id); continue; }
      const { e } = x, u = now - x.t0;
      x.y = u < 0 ? 0 : u < DROP ? 0.17 * (1 - (u / DROP) ** 2) : 0.012 * Math.max(0, Math.sin((u - DROP) / 150 * Math.PI)) * (u < DROP + 150 ? 1 : 0);
      if (u >= DROP && !x.landed) { x.landed = true; if (e.group && u < 2000 && e.kind !== 'selfplug') this._ring(e.group.position.clone().setY(0.0015 + (e.obj.pos[1] || 0)), Y, Math.min(0.085, Math.max(0.03, (e.radius || 0.03) * 1.05)), now); }
      if (e.group && !e.bodyPlug && e.kind !== 'selfplug') e.group.position.y = (e.obj.pos[1] || 0) + x.y;
    }
  }

  /** `p` has just been put where it belongs: if it is still on its way there, move it back along its path. */
  tween(p) {
    const drop = this.parts.get(p.owner.id), x = this.plugs.get(p.key), o = p.body ? p.owner.group : p.mesh;
    if (x) {
      const u = clamp01((this.now - x.t0) / x.len), host = this.b.hostOf(p.key);
      const end = o.position.clone(), endQ = o.quaternion.clone();
      if (!x.from) { this.b.loosePose(p); x.from = { pos: o.position.clone(), quat: o.quaternion.clone() }; }
      const { pos, quat } = x.from;
      // Already there (put in by hand): nothing to show.
      if (pos.distanceTo(end) < 0.05 && !drop) { this.plugs.delete(p.key); o.position.copy(end); o.quaternion.copy(endQ); return; }
      const dir = host ? this.b.portPose(host.host, host.port, p.key).dir.clone().normalize() : Y.clone(), near = end.clone().addScaledVector(dir, host ? 0.034 : 0.02);
      const a = soft(clamp01(u / 0.74)), z = clamp01((u - 0.74) / 0.26);
      if (z > 0) o.position.lerpVectors(near, end, z * z);
      else { o.position.lerpVectors(pos, near, a); o.position.y += Math.sin(a * Math.PI) * (0.03 + pos.distanceTo(near) * 0.22); }
      o.quaternion.slerpQuaternions(quat, endQ, soft(clamp01(u / 0.6)));
      if (u >= 1) { this.plugs.delete(p.key); if (host && this.now - x.t0 < 3000) this._ring(end.clone().addScaledVector(dir, 0.004), dir, 0.02, this.now, true); }
    }
    if (drop?.y) o.position.y += drop.y;
  }

  /** After the cables are drawn: what has not come yet is not seen. */
  after(now) {
    for (const [id, x] of this.parts) {
      const { e } = x, on = now >= x.t0;
      if (e.group) e.group.visible = on;
      for (const p of e.plugs) {
        // A sensor's thin lead is brought when it is its turn, instead of trailing after the sensor.
        const w = this.plugs.get(p.key), show = on && !(p.spec?.length < 0.5 && w && now < w.t0);
        p.mesh.visible = show; if (p.cableMesh) p.cableMesh.visible = show;
      }
      if (now > x.t0 + DROP + 160 && !e.plugs.some(p => now < (this.plugs.get(p.key)?.t0 ?? 0))) { this.parts.delete(id); this.b.dirty = true; if (e.group && !e.bodyPlug && e.kind !== 'selfplug') e.group.position.y = e.obj.pos[1] || 0; }
    }
  }

  _ring(at, dir, size, now, top = false) {
    const m = new THREE.Mesh(new THREE.RingGeometry(top ? 0.86 : 0.94, 1, 64), new THREE.MeshBasicMaterial({ color: top ? 0x7fe3ff : 0x4cc2ff, transparent: true, opacity: 0.9, depthWrite: false, depthTest: !top, side: THREE.DoubleSide, toneMapped: false }));
    m.position.copy(at); m.quaternion.setFromUnitVectors(Z, dir); m.renderOrder = 5; m.scale.setScalar(size * 0.4);
    this.b.scene.add(m); this.rings.push({ m, size, t0: now });
  }
  _rings(now) {
    this.rings = this.rings.filter(r => {
      const u = (now - r.t0) / 520;
      if (u >= 1) { this.b.scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); return false; }
      r.m.scale.setScalar(r.size * (0.4 + 0.9 * (1 - (1 - u) ** 3))); r.m.material.opacity = 0.9 * (1 - u) ** 1.5;
      return true;
    });
  }
}
