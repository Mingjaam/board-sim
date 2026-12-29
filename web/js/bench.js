// The 3D workbench: builds a model for every lab object, draws cables, and
// turns pointer gestures into "move", "rotate", "plug in" and "unplug" requests.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Assembly } from './assemble.js';
import { input, wheelStepper } from './wheel.js';
import { batch, PICK_LAYER, AO_LAYER } from './batch.js';
import { buildRoom, buildLights, buildMemo, clampToDesk, DESKS, roomReady } from '/models/room.js';

export const PIN_OF_LINE = [7, 11, 12, 13, 15, 16, 18, 22];      // header pin of each GPIO line (same table as the server)
const SNAP_PX = 52;          // how close (on screen) a dragged plug must be to a port
const DRAG_LIFT = 0.025;     // plugs are carried this high above the desk
const CABLE_COLORS = { 'eth-cable': 0x2f6fd0, default: 0x17181b };
const v3 = (a = [0, 0, 0]) => new THREE.Vector3(a[0], a[1], a[2]);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Put a model where its object says. A block that has tipped over carries its full orientation (`quat`); its centre is half its size above `pos`. */
const _pq = new THREE.Quaternion(), _pv = new THREE.Vector3();
export function placeObject(group, o) {
  if (o.type === 'paper') {
    // In the printer's tray it lies on the tray's slope; stuck to something upright it carries its full orientation.
    group.position.set(o.pos[0], o.pos[1] || 0, o.pos[2]);
    if (o.quat) group.quaternion.set(...o.quat); else group.rotation.set(o.props?.at ? -0.0964 : 0, o.rotY || 0, 0, 'YXZ');
    return;
  }
  if (o.quat) {
    const h = (o.props?.size || 0.03) / 2;
    group.quaternion.copy(_pq.set(...o.quat));
    group.position.set(o.pos[0], (o.pos[1] || 0) + h, o.pos[2]).sub(_pv.set(0, h, 0).applyQuaternion(_pq));
  } else { group.position.set(o.pos[0], o.pos[1] || 0, o.pos[2]); group.rotation.set(0, o.rotY || 0, 0); }
}

/** What a made-up thing or a name plate is drawn from: when it changes, the object is built again. */
const madeOf = o => JSON.stringify(o.type === 'placard' ? [o.props.text, o.props.sub] : o.props.parts);

export class Bench {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} catalog  /api/catalog
   * @param {object} api      { send, post, toast, onSelect, onHover, onHint, onActivate }
   */
  constructor(canvas, catalog, api) {
    this.asm = new Assembly(this);
    this._news = { n: 0, of: new Map() };
    this.canvas = canvas; this.catalog = catalog; this.api = api;
    this.entities = new Map();
    this.plugs = new Map();
    this.conns = {};
    this.status = {};
    this.selected = null;
    this.sel = new Set();          // every selected entity; `selected` is the one the card and ring belong to
    this.wifi = []; this.wifiCurves = new Map();
    this.drag = null;
    this.pulses = [];
    this.frameHooks = [];
    this._applying = Promise.resolve();
    this._initScene();
    this._initInput();
  }

  // ----------------------------------------------------------------- scene
  _initScene() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    // Resolution is adapted to what the GPU can draw smoothly (see _pace).
    // Graphics quality: 'high' adds ambient occlusion, glow and supersampling; 'low' draws the scene
    // directly; 'auto' starts high and steps down when the GPU cannot keep up.
    this.gfx = localStorage.getItem('lab.gfx') || 'auto';
    this.fx = this.gfx !== 'low';
    this._setRatioLimits();
    r.setPixelRatio(this.ratio);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    // Nothing on the desk moves by itself, so shadows are redrawn only when the layout changes.
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.92;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd8cdbd);
    this.scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.005, 40);
    this.camera.position.set(0, 0.85, 1.05);
    const c = this.controls = new OrbitControls(this.camera, this.canvas);
    c.target.set(0, 0.04, 0);
    c.enableDamping = true; c.dampingFactor = 0.14;
    c.minDistance = 0.03; c.maxDistance = 4.2;
    c.maxPolarAngle = Math.PI / 2 - 0.01;        // never look up from under the desk
    c.enableZoom = false;                        // zoom is eased here instead (see _zoom)
    // Left drag orbits; right or middle drag (or Shift+left) pans. A right click without dragging opens a menu.
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    this.raycaster = new THREE.Raycaster();
    this.raycaster.layers.enable(PICK_LAYER);          // the per-part meshes live there (see batch.js)
    this.markers = new THREE.Group(); this.scene.add(this.markers);
    const room = this.room = buildRoom(); batch(room);
    this.scene.add(room, buildLights());

    // Sticky note with the login for each board's OS image.
    const lines = [];
    for (const b of Object.values(this.catalog.boards)) lines.push({ text: b.short, bold: true, size: 34, gap: 4 }, { text: `${b.user} / ${b.password}`, mono: true, size: 38, gap: 26 });
    const memo = buildMemo('로그인 계정', lines);
    memo.position.set(-0.3, 0, 0.5); memo.rotation.y = 0.12;
    // The note can be dragged anywhere on the desks; each browser remembers where it was left.
    try { const at = JSON.parse(localStorage.getItem('lab.memo')); if (at?.length === 2 && at.every(Number.isFinite)) { const [x, z] = clampToDesk(at[0], at[1], 0.06); memo.position.set(x, 0, z); } } catch { /* keep the default spot */ }
    this.scene.add(memo);
    this.memo = memo;

    // Rotation handle shown around the selected object.
    const ring = this.ring = new THREE.Group();
    const torus = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 72), new THREE.MeshBasicMaterial({ color: 0x4cc2ff, transparent: true, opacity: 0.55, depthTest: false }));
    torus.rotation.x = Math.PI / 2;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 20, 14), new THREE.MeshBasicMaterial({ color: 0x4cc2ff, depthTest: false }));
    knob.position.set(0, 0, 1);
    ring.add(torus, knob); ring.renderOrder = 10; ring.visible = false;
    ring.userData.pick = { kind: 'rotate' };
    this.scene.add(ring);

    // Marks: rings under extra selected objects, dots at the ends of a highlighted cable, radio links.
    this.selMarks = new THREE.Group(); this.hlMarks = new THREE.Group(); this.wifiLines = new THREE.Group();
    this.hoverMark = new THREE.Mesh(selGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthTest: false }));
    this.hoverMark.rotation.x = Math.PI / 2; this.hoverMark.renderOrder = 8; this.hoverMark.visible = false;
    this.scene.add(this.selMarks, this.hlMarks, this.wifiLines, this.hoverMark);
    this.boxEl = Object.assign(document.createElement('div'), { id: 'selbox', hidden: true });
    document.body.appendChild(this.boxEl);

    // Tidy mode: cables run in straight lanes with square corners, objects snap to a grid.
    this.grid = buildGrid(); this.grid.visible = false; this.scene.add(this.grid);
    this.tidy = false;

    // Post-processing chain: scene (4x MSAA, half-float) -> ambient occlusion -> glow -> tone mapping.
    const composer = this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(this.scene, this.camera));
    const ao = this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
    ao.updateGtaoMaterial({ radius: 0.07, distanceExponent: 1.6, thickness: 1.2, scale: 1.25, samples: 8, distanceFallOff: 1, screenSpaceRadius: false });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1.5, rings: 2, samples: 8 });
    ao.blendIntensity = 0.85;
    // The occlusion pass draws the merged shapes instead of every material group (see batch.js).
    const drawShapes = ao._renderOverride.bind(ao);
    ao._renderOverride = (...args) => { const mask = this.camera.layers.mask; this.camera.layers.set(AO_LAYER); try { drawShapes(...args); } finally { this.camera.layers.mask = mask; } };
    composer.addPass(ao);
    composer.addPass(this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.45, 2.6));
    composer.addPass(new OutputPass());

    const resize = this._resize = () => {
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      r.setPixelRatio(this.ratio);
      r.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      if (this.fx) {
        composer.setPixelRatio(this.ratio); composer.setSize(w, h);
        // Occlusion is soft by nature: computing it at reduced resolution costs a fraction and looks the same.
        const k = this.ratio * (this.gfx === 'high' ? 0.75 : 0.5);
        ao.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
      }
    };
    addEventListener('resize', resize); resize();
    r.setAnimationLoop(t => this._frame(t));
  }

  _frame(t) {
    this._pace(t);
    this._fly(t);
    this._zoom();
    this.controls.update();
    // Depth precision follows the viewing distance: seen from across the room, the near limit moves out,
    // so thin things lying on one another (the mat on the desk) stay apart instead of flickering.
    const near = clamp(this.camera.position.distanceTo(this.controls.target) * 0.03, 0.005, 0.06);
    if (Math.abs(near - this.camera.near) > this.camera.near * 0.1) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    // Things that move by themselves (blocks an arm pushes) re-route the cables a few times a second, not on every report.
    if (this._layoutWant && t - (this._layoutAt || 0) > 300) { this._layoutWant = false; this.dirty = true; }
    const now = performance.now();
    this.asm.before(now);
    this._layout();
    this.asm.after(now);
    this._animatePulses(t);
    for (const fn of this.frameHooks) fn(t);
    this._placeRing();
    // Things that move by themselves (an arm at work) redraw the shadows a dozen times a second, not every frame.
    if (this._shadowWant && (this.drag || t - (this._shadowAt || 0) > 80)) { this._shadowWant = false; this._shadowAt = t; this.renderer.shadowMap.needsUpdate = true; }
    if (this.fx) {
      // Helper marks are drawn without depth; keep them out of the occlusion pass.
      this.composer.render();
    } else this.renderer.render(this.scene, this.camera);
  }

  /**
   * Reflections come from the room itself: a picture of it taken from above the desk, in every direction.
   * Shiny things then mirror the real window, lamp and walls instead of a stand-in studio.
   */
  _reflect() {
    try {
      const helpers = [this.markers, this.ring, this.grid, this.selMarks, this.hlMarks, this.wifiLines, this.hoverMark].filter(o => o?.visible);
      helpers.forEach(o => { o.visible = false; });
      const pm = new THREE.PMREMGenerator(this.renderer);
      const env = pm.fromScene(this.scene, 0.03, 0.05, 30, { size: 256, position: new THREE.Vector3(0, 0.75, 0.9) }).texture;
      helpers.forEach(o => { o.visible = true; });
      pm.dispose();
      this.scene.environment = env; this.scene.environmentIntensity = 0.9;
      this.renderer.shadowMap.needsUpdate = true;
    } catch (err) { console.warn('room reflections skipped', err); }
  }

  /** Something moved: redraw the shadows soon. */
  shadowSoon() { this._shadowWant = true; }
  /** Something moved by itself: lay the cables out again soon. */
  layoutSoon() { this._layoutWant = true; }

  _setRatioLimits() {
    const dpr = devicePixelRatio || 1;
    // With effects on, ordinary displays are supersampled so edges and small print stay crisp.
    this.maxRatio = this.fx ? Math.min(Math.max(dpr, 1.5), 2) : Math.min(dpr, 2);
    this.ratio = Math.min(this.maxRatio, this.fx ? Math.max(dpr, 1.25) : 1.25);
    this._ceil = this.maxRatio; this._since = 0; this._avg = 0;
  }

  /** 'auto' | 'high' | 'low' */
  setGraphics(mode) {
    this.gfx = mode; localStorage.setItem('lab.gfx', mode);
    this.fx = mode !== 'low'; this.bloom.enabled = true;
    this._setRatioLimits(); this._resize();
  }

  /**
   * Keep motion smooth: if frames take too long, draw at a lower resolution;
   * when there is headroom, raise it again (up to the display's own).
   */
  _pace(t) {
    const dt = t - (this._lastT || t);
    this._lastT = t;
    if (dt <= 0 || dt > 250) return;             // first frame, or the window was hidden
    // While the bench is still being built (models loading, textures uploading) frames are slow for
    // reasons that pass; judging then would switch the effects off on machines that can run them.
    this._warm = this._warm ?? t;
    if (t - this._warm < 8000 || dt > 120) return;
    this._avg = this._avg ? this._avg * 0.9 + dt * 0.1 : dt;
    this._since = (this._since || 0) + 1;
    if (this._since < 30) return;
    let next = this.ratio;
    const floor = this.gfx === 'high' ? 0.8 : 0.6;
    if (this._avg > 24) {
      // Too slow: lower the resolution, and remember not to climb back to the level that failed.
      const low = this.fx && this.gfx === 'auto' ? 1 : floor;      // in auto, effects are dropped before sharpness
      if (this.ratio > low) { this._ceil = Math.max(low, this.ratio - 0.1); next = Math.max(low, this.ratio - 0.2); }
      else if (this.fx && this.gfx === 'auto') {
        // Effects go in two steps: first the glow, then occlusion and supersampling.
        if (this.bloom.enabled) this.bloom.enabled = false; else this.fx = false;
        this._setRatioLimits(); this._resize(); return;
      }
      else if (this.ratio > floor) next = Math.max(floor, this.ratio - 0.2);
    } else if (this._avg < 18.5 && this.ratio < this._ceil && this._since > 180) next = Math.min(this._ceil, this.ratio + 0.1);
    if (next !== this.ratio) { this.ratio = next; this._since = 0; this._avg = 0; this._resize(); }
    else if (this._since > 600) this._since = 180;
  }

  /** Wheel zoom, eased over a few frames and centred on the point under the pointer. */
  _zoom() {
    const z = this.zoom;
    if (!z || Math.abs(z.pending) < 0.0005) { this.zoom = null; return; }
    const step = z.pending * 0.22;
    z.pending -= step;
    const f = Math.exp(step), cam = this.camera, tgt = this.controls.target;
    const dist = cam.position.distanceTo(tgt) * f;
    if (dist < this.controls.minDistance || dist > this.controls.maxDistance) { this.zoom = null; return; }
    cam.position.sub(z.pivot).multiplyScalar(f).add(z.pivot);
    tgt.sub(z.pivot).multiplyScalar(f).add(z.pivot);
    if (cam.position.y < 0.02) cam.position.y = 0.02;
    tgt.y = Math.max(0, tgt.y);
  }

  /** Smoothly move the camera. */
  flyTo(position, target, ms = 550) {
    this.fly = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: position, t1: target, start: performance.now(), ms };
  }

  _fly() {
    const f = this.fly;
    if (!f) return;
    const k = clamp((performance.now() - f.start) / f.ms, 0, 1), e = k * k * (3 - 2 * k);
    this.camera.position.lerpVectors(f.p0, f.p1, e);
    this.controls.target.lerpVectors(f.t0, f.t1, e);
    if (k >= 1) this.fly = null;
  }

  /** Preset viewpoints: 'top' | 'front' | 'home'. */
  view(name) {
    const t = new THREE.Vector3(0, 0.04, 0);
    if (name === 'top') this.flyTo(new THREE.Vector3(0, 1.9, 0.02), t);
    else if (name === 'front') this.flyTo(new THREE.Vector3(0, 0.25, 1.6), t);
    else this.flyTo(new THREE.Vector3(0, 0.85, 1.05), t);
  }

  /** Frame one object, keeping the current viewing direction. */
  focus(e) {
    if (!e?.group) return;
    const box = new THREE.Box3().setFromObject(e.group), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const d = Math.max(s.x, s.y, s.z) * 1.9 + 0.08;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.flyTo(c.clone().addScaledVector(dir, d), c);
  }

  /** Put the camera square in front of a screen so it fills the view. */
  faceScreen(e) {
    const screen = e.group?.userData.screen;
    if (!screen) { this.focus(e); return; }
    screen.updateMatrixWorld();
    const c = screen.getWorldPosition(new THREE.Vector3());
    const n = new THREE.Vector3(0, 0, 1).transformDirection(screen.matrixWorld);
    const s = new THREE.Box3().setFromObject(screen).getSize(new THREE.Vector3());
    const h = Math.max(s.y, Math.hypot(s.x, s.z) / this.camera.aspect);
    const d = (h / 2) / Math.tan(this.camera.fov * Math.PI / 360) * 1.12;
    this.flyTo(c.clone().addScaledVector(n, d), c);
  }

  // -------------------------------------------------------------- entities
  /** Server state -> scene. Calls are serialised because model loading is async. */
  applyState(state) {
    const since = this._news.n;      // reports that come while this state is still being built are newer than it
    this._applying = this._applying.then(() => this._apply(state, since)).catch(e => console.error(e));
    return this._applying;
  }

  async _apply(state, since = 0) {
    const fresh = Object.values(state.objects).filter(o => !this.entities.has(o.id));
    if (fresh.length > 1) {
      // Fetch every model's code (and the scanned board model) together, not one after another as each is first needed.
      const models = new Set(fresh.map(o => (this.catalog.boards[o.type] || this.catalog.peripherals[o.type])?.model).filter(Boolean));
      await Promise.all([import('/models/plugs.js'), ...[...models].map(m => import(`/models/${m}.js`).then(mod => mod.preload?.()))].map(p => p.catch(() => {})));
    }
    let built = 0, breath = performance.now();
    const stepwise = this.asm.wants(fresh.length);
    for (const [id, o] of Object.entries(state.objects)) {
      if (!this.entities.has(id)) {
        await this._create(o);
        if (stepwise) this.asm.hide(this.entities.get(id));
        this.api.onProgress?.(++built, fresh.length);
        // Building is heavy work: let the page draw and answer the pointer between objects.
        // (Behind the loading screen nobody sees those frames, so there only often enough to move the progress bar.)
        if (performance.now() - breath > (this.ready ? 24 : 250)) { await new Promise(r => setTimeout(r)); breath = performance.now(); }
      }
      let e = this.entities.get(id);
      if (e.madeOf !== undefined && e.madeOf !== madeOf(o)) { const sel = this.selected === e; this._dispose(e); await this._create(o); e = this.entities.get(id); if (sel) this.select(e); }      // a made-up thing was changed
      e.obj = o;
      if (e.group && this.drag?.entity !== e && this.drag?.rotate !== e) placeObject(e.group, o);
      const led = e.per?.role === 'power-strip' && e.group?.userData.led;
      if (led) led.material.emissiveIntensity = o.props.on === false ? 0 : 1.6;
    }
    for (const [id, e] of [...this.entities]) if (!state.objects[id]) this._dispose(e);
    const moved = this.asm.changed(state.conns);
    this.conns = state.conns;
    this.asm.plan(moved);
    this.status = { ...(state.status || this.status) };
    for (const [id, x] of this._news.of) if (x.n > since && this.entities.has(id)) this.status[id] = x.status;
    for (const id of Object.keys(this.status)) this.setStatus(id, this.status[id]);
    this.dirty = true;
    if (!this.ready) {
      // First picture: prepare the shaders without freezing the page, then say the bench can be shown.
      this.ready = true;
      this._layout();
      await Promise.race([roomReady(), new Promise(r => setTimeout(r, 8000))]);
      this._reflect();
      try { await Promise.race([this.renderer.compileAsync(this.scene, this.camera), new Promise(r => setTimeout(r, 6000))]); } catch { /* drawn the slow way instead */ }
      this.api.onReady?.();
    }
    if (this.selected && !this.entities.has(this.selected.id)) this.select(null);
    else if (this.selected) this.api.onSelect(this.selected);
  }

  async _create(o) {
    const board = this.catalog.boards[o.type], per = this.catalog.peripherals[o.type];
    const e = { id: o.id, type: o.type, obj: o, board, per, group: null, ports: [], plugs: [], kind: board ? 'board' : 'peripheral' };
    if (o.type === 'custom' || o.type === 'placard') e.madeOf = madeOf(o);
    const { buildPlug } = await import('/models/plugs.js').catch(() => ({ buildPlug: fallbackPlug }));
    let selfPlug = per?.selfPlug;
    try {
      if (board) e.group = await (await import(`/models/${board.model}.js`)).build();
      else if (per.model) e.group = await (await import(`/models/${per.model}.js`)).build({ ...(per.opts || {}), props: o.props });
    } catch (err) {
      console.error(`model for ${o.type} failed`, err);
      e.group = placeholder(o.type);
    }
    if (e.group?.userData.selfPlug) selfPlug = e.group.userData.selfPlug;
    if (e.group && !selfPlug) e.foot = footprint(e.group);      // what it covers on the desk, for cable routing

    if (selfPlug) {
      // The object is itself a plug (microSD card, USB stick).
      const mesh = e.group || buildPlug(selfPlug);
      e.group = mesh; e.kind = 'selfplug';
      this._addPlug(e, 'self', selfPlug, mesh, null);
    } else if (per?.cable) {
      e.kind = 'cable';
      for (const end of ['a', 'b']) this._addPlug(e, end, per.cable.plug, buildPlug(per.cable.plug), null);
    } else {
      e.ports = e.group.userData.ports || [];
      (e.group.userData.cables || []).forEach(c => this._addPlug(e, c.id, c.plugType, buildPlug(c.plugType), c));
      // A wall-wart adapter: its body is the mains plug.
      const ac = e.group.userData.acPlug;
      if (ac) { e.bodyPlug = { key: `${e.id}:ac`, owner: e, cable: 'ac', type: 'ac', body: true, pos: v3(ac.pos), dir: v3(ac.dir).normalize() }; this.plugs.set(e.bodyPlug.key, e.bodyPlug); }
    }
    if (e.group) {
      e.group.userData.pick = e.kind === 'selfplug' ? { kind: 'plug', key: `${e.id}:self` } : { kind: 'obj', id: e.id };
      placeObject(e.group, o);
      const s = new THREE.Box3().setFromObject(e.group).getSize(new THREE.Vector3());
      e.radius = Math.hypot(s.x, s.z) / 2;
      batch(e.group);
      this.scene.add(e.group);
    }
    this.entities.set(e.id, e);
  }

  _addPlug(e, cable, type, mesh, spec) {
    const key = `${e.id}:${cable}`;
    const box = new THREE.Box3().setFromObject(mesh);
    const p = {
      key, owner: e, cable, type, mesh, spec,
      lift: -box.min.y,
      exit: mesh.userData.cableExit ? v3(mesh.userData.cableExit) : null,
      radius: mesh.userData.cableRadius || 0.002,
      flat: mesh.userData.flat || null,
      cableMesh: null, cableKey: '', curve: null,
    };
    mesh.userData.pick = { kind: 'plug', key };
    // Plugs are a few millimetres across: give them an invisible, finger-sized grab area.
    const grab = new THREE.Mesh(grabGeo, grabMat);
    grab.position.z = 0.008; grab.userData.grab = true;
    mesh.add(grab);
    if (mesh !== e.group) { batch(mesh); this.scene.add(mesh); }
    e.plugs.push(p);
    this.plugs.set(key, p);
  }

  _dispose(e) {
    if (this.hl && e.plugs.includes(this.hl)) this._highlight(null);
    this.sel.delete(e);
    for (const p of e.plugs) {
      this.scene.remove(p.mesh);
      if (p.cableMesh) { this.scene.remove(p.cableMesh); p.cableMesh.geometry.dispose(); }
      this.plugs.delete(p.key);
    }
    if (e.bodyPlug) this.plugs.delete(e.bodyPlug.key);
    if (e.group) this.scene.remove(e.group);
    this.entities.delete(e.id);
  }

  /** A report from the server about one board. */
  statusNews(id, status) { this._news.of.set(id, { n: ++this._news.n, status }); this.setStatus(id, status); }
  setStatus(id, status) {
    this.status[id] = status;
    const e = this.entities.get(id);
    const led = e?.group?.userData.led;
    if (led?.material) led.material.emissiveIntensity = status.state !== 'off' ? 2.5 : 0;
    if (this.selected?.id === id) this.api.onSelect(this.selected);
  }

  // ---------------------------------------------------------------- layout
  /** World pose of a port. For the shared 40-pin header, `key` (a plug) picks that plug's own place along it. */
  portPose(e, port, key) {
    e.group.updateMatrixWorld();
    const m = e.group.matrixWorld;
    const pose = {
      pos: v3(port.pos).applyMatrix4(m),
      dir: v3(port.dir).transformDirection(m),
      up: v3(port.up || [0, 1, 0]).transformDirection(m),
    };
    if (key && port.type === 'gpio40') {
      // Each lead sits at its own header pin (20 columns on a 2.54 mm pitch); leads without a pin spread out.
      const pr = this.plugs.get(key)?.owner.obj.props || {};
      const pin = pr.pin ?? pr.pins?.trig ?? (pr.line !== undefined ? PIN_OF_LINE[pr.line] : null);
      let off;
      if (pin) off = (((pin - 1) >> 1) - 9.5) * 0.00254;
      else {
        const all = Object.keys(this.conns).filter(k => this.conns[k].obj === e.id && this.conns[k].port === port.id);
        if (!all.includes(key)) all.push(key);
        off = (all.sort().indexOf(key) - 3.5) * 0.00508;
      }
      pose.pos.addScaledVector(new THREE.Vector3().crossVectors(pose.up, pose.dir).normalize(), off);
    }
    return pose;
  }

  occupant(objId, portId) {
    for (const [k, c] of Object.entries(this.conns)) if (c.obj === objId && c.port === portId) return k;
    return null;
  }

  setTidy(on) {
    this.tidy = !!on;
    this.grid.visible = this.tidy;
    for (const p of this.plugs.values()) p.cableKey = null;
    this.dirty = true;
  }

  /**
   * Turn boards, hubs, switches and routers (in quarter turns) so their connectors
   * face what they are wired to: fewer cables then have to double back or cross.
   * Returns [{ id, pos, rotY, from }] for what should turn; nothing is moved here.
   */
  planOrient() {
    const out = [];
    for (const e of this.entities.values()) {
      const role = e.per?.role;
      if (!e.group || !(e.board || role === 'usb-hub' || role === 'usb-display' || role === 'switch' || role === 'router')) continue;
      // Every connector in use: its outward direction (local) and where its cable goes.
      const links = [];
      for (const [k, c] of Object.entries(this.conns)) {
        if (c.obj !== e.id) continue;
        const port = e.ports.find(x => x.id === c.port), plug = this.plugs.get(k);
        if (!port || !plug || Math.hypot(port.dir[0], port.dir[2]) < 0.5) continue;
        const o = plug.owner;
        const peer = o.kind === 'cable' ? o.plugs.find(x => x !== plug).mesh.position : o.kind === 'selfplug' ? null : o.group?.position;
        if (peer) links.push({ dir: port.dir, pos: port.pos, peer });
      }
      for (const pl of e.plugs) {
        const h = pl.spec && this.hostOf(pl.key);
        if (h) links.push({ dir: pl.spec.dir || [pl.spec.origin[0], 0, pl.spec.origin[2]], pos: pl.spec.origin, peer: this.portPose(h.host, h.port, pl.key).pos });
      }
      if (!links.length) continue;
      const cur = e.obj.rotY || 0, at = e.group.position;
      const cost = yaw => {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        let sum = 0;
        for (const l of links) {
          const dx = l.dir[0] * c + l.dir[2] * s, dz = -l.dir[0] * s + l.dir[2] * c, n = Math.hypot(dx, dz) || 1;
          const px = at.x + l.pos[0] * c + l.pos[2] * s, pz = at.z - l.pos[0] * s + l.pos[2] * c;
          const tx = l.peer.x - px, tz = l.peer.z - pz, tn = Math.hypot(tx, tz) || 1;
          sum += 1 - (dx * tx + dz * tz) / (n * tn);        // 0 facing its peer, 2 facing away
        }
        return sum;
      };
      let best = cur, bestCost = cost(cur) - 0.25;         // only turn when it clearly helps
      const base = Math.round(cur / (Math.PI / 2)) * (Math.PI / 2);
      for (let q = 0; q < 4; q++) { const yaw = (base + q * Math.PI / 2) % (Math.PI * 2), c = cost(yaw); if (c < bestCost - 1e-6) { bestCost = c; best = yaw; } }
      if (Math.abs(best - cur) > 0.01) out.push({ id: e.id, pos: e.obj.pos, rotY: best, from: cur });
    }
    return out;
  }

  /** Port a plug is currently in: { host, port } or null. */
  hostOf(key) {
    const c = this.conns[key];
    const host = c && this.entities.get(c.obj);
    const port = host?.ports.find(x => x.id === c.port);
    return port ? { host, port } : null;
  }

  /** Where an unplugged plug lies on the desk: [x, z, yaw]. */
  restOf(p) {
    const o = p.owner.obj;
    if (p.cable === 'self') return [o.pos[0], o.pos[2], o.rotY || 0];
    const saved = o.props.rest?.[p.cable];
    if (saved) return p.owner.kind === 'cable' ? this._reach(p, saved) : saved;
    if (p.owner.kind === 'cable') return this._reach(p, [o.pos[0] + (p.cable === 'a' ? -0.1 : 0.1), o.pos[2], p.cable === 'a' ? Math.PI / 2 : -Math.PI / 2]);
    const { pos, dir } = this._cableOrigin(p);
    const i = p.owner.plugs.indexOf(p);
    const flat = new THREE.Vector3(dir.x, 0, dir.z);
    if (flat.lengthSq() < 0.01) flat.set(0, 0, 1);
    flat.normalize();
    const side = new THREE.Vector3(-flat.z, 0, flat.x);
    const at = pos.clone().addScaledVector(flat, 0.13).addScaledVector(side, (i - (p.owner.plugs.length - 1) / 2) * 0.04);
    return [...clampToDesk(at.x, at.z), Math.atan2(-flat.x, -flat.z)];
  }

  /** A loose cable end cannot lie further from the other end than the cable is long. */
  _reach(p, rest) {
    const q = p.owner.plugs.find(x => x !== p), hq = this.hostOf(q.key), o = p.owner.obj;
    let ax, az;
    if (hq) { const at = this.portPose(hq.host, hq.port, q.key).pos; ax = at.x; az = at.z; }
    else if (p.cable === 'b') [ax, az] = o.props.rest?.a || [o.pos[0] - 0.1, o.pos[2]];
    else return rest;
    const max = (p.owner.per.cable.length || 1) * 0.9, dx = rest[0] - ax, dz = rest[1] - az, d = Math.hypot(dx, dz);
    if (d <= max) return rest;
    return [...clampToDesk(ax + dx / d * max, az + dz / d * max, 0.01), rest[2]];
  }

  /** World position where a captive cable leaves its device, and the outward direction. */
  _cableOrigin(p) {
    const g = p.owner.group;
    g.updateMatrixWorld();
    const local = v3(p.spec.origin);
    const pos = local.clone().applyMatrix4(g.matrixWorld);
    const out = p.spec.dir ? v3(p.spec.dir) : new THREE.Vector3(local.x, 0, local.z);
    if (out.lengthSq() < 1e-8) out.set(0, 0, -1);
    out.normalize().transformDirection(g.matrixWorld);
    return { pos, dir: out };
  }

  /** Pose of an adapter body seated in a mains socket. */
  _seatBody(e, pose) {
    const b = e.bodyPlug;
    const zL = b.dir.clone().negate();
    const yL = Math.abs(zL.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const xL = new THREE.Vector3().crossVectors(yL, zL).normalize(); yL.crossVectors(zL, xL);
    const zW = pose.dir.clone().normalize();
    const xW = new THREE.Vector3().crossVectors(pose.up, zW).normalize();
    const yW = new THREE.Vector3().crossVectors(zW, xW);
    const R = new THREE.Matrix4().makeBasis(xW, yW, zW).multiply(new THREE.Matrix4().makeBasis(xL, yL, zL).transpose());
    e.group.quaternion.setFromRotationMatrix(R);
    e.group.position.copy(pose.pos).sub(b.pos.clone().applyMatrix4(R));
  }

  /** Put a plug (or an adapter's body) where it is when it is in nothing. */
  loosePose(p) {
    if (p.body) { const e = p.owner; e.group.position.set(e.obj.pos[0], 0, e.obj.pos[2]); e.group.rotation.set(0, e.obj.rotY || 0, 0); return; }
    const [x, z, yaw] = this.restOf(p);
    p.mesh.position.set(x, p.lift, z);
    p.mesh.rotation.set(0, yaw, 0);
  }

  _placePlug(p) {
    if (p.body) {
      const h = this.hostOf(p.key), e = p.owner;
      if (this.drag?.entity === e) return;
      if (h) this._seatBody(e, this.portPose(h.host, h.port)); else this.loosePose(p);
      this.asm.tween(p);
      return;
    }
    if (this.drag?.plug === p) return;            // being carried: the drag handler places it
    const h = this.hostOf(p.key);
    if (h) {
      const { pos, dir, up } = this.portPose(h.host, h.port, p.key);
      poseAt(p.mesh, pos, dir, up);
    } else this.loosePose(p);
    this.asm.tween(p);
  }

  _layout() {
    if (!this.dirty && !this.drag) return;
    this.dirty = false; this._layoutAt = performance.now();
    this.shadowSoon();
    // Bodies first: a seated adapter moves the origin of its own cable.
    for (const p of this.plugs.values()) if (p.body) this._placePlug(p);
    for (const p of this.plugs.values()) if (!p.body) this._placePlug(p);
    const obs = this._obstacles();
    const runs = [];
    for (const p of this.plugs.values()) { if (p.body) continue; const run = this._cableEnds(p, obs); if (run) runs.push(run); }
    if (this.tidy) planTidy(runs);
    for (const run of runs) this._drawCable(run);
    this._drawWifi();
  }

  /** Footprints of everything standing on the desk, as polygons a cable must go around. */
  _obstacles() {
    const out = [];
    for (const e of this.entities.values()) {
      if (!e.foot || !e.group || e.kind === 'selfplug' || e.kind === 'cable') continue;
      if (e.obj.type === 'block' || e.obj.type === 'paper') continue;                                // small things an arm carries about: cables do not dodge them
      if (e.bodyPlug && this.hostOf(e.bodyPlug.key)) continue;             // an adapter standing in the strip
      const f = e.foot, g = e.group.position, c = Math.cos(e.group.rotation.y), s = Math.sin(e.group.rotation.y);
      const poly = m => [[f.minX - m, f.minZ - m], [f.maxX + m, f.minZ - m], [f.maxX + m, f.maxZ + m], [f.minX - m, f.maxZ + m]]
        .map(([x, z]) => ({ x: g.x + x * c + z * s, z: g.z - x * s + z * c }));
      out.push({ id: e.id, poly: poly(0.008), outer: poly(0.016), cx: g.x, cz: g.z });
    }
    return out;
  }

  /** Waypoints the user has pinned this cable to: [[x, z], ...]. */
  viaOf(p) { return p.owner.obj.props.via?.[p.cable] || []; }

  /** Both ends of the cable that plug `p` draws, where each lands on the desk, and what is in its way. */
  _cableEnds(p, obs) {
    let A, dA, B, dB, length;
    p.mesh.updateMatrixWorld();
    const skip = new Set();
    if (p.owner.kind === 'cable') {
      if (p.cable !== 'a') return null;                // one cable, drawn from end a to end b
      const q = p.owner.plugs[1]; q.mesh.updateMatrixWorld();
      A = p.exit.clone().applyMatrix4(p.mesh.matrixWorld); dA = new THREE.Vector3(0, 0, 1).transformDirection(p.mesh.matrixWorld);
      B = q.exit.clone().applyMatrix4(q.mesh.matrixWorld); dB = new THREE.Vector3(0, 0, 1).transformDirection(q.mesh.matrixWorld);
      length = p.owner.per.cable.length || 1.0;
    } else if (p.spec && p.exit) {
      ({ pos: A, dir: dA } = this._cableOrigin(p));
      B = p.exit.clone().applyMatrix4(p.mesh.matrixWorld); dB = new THREE.Vector3(0, 0, 1).transformDirection(p.mesh.matrixWorld);
      length = p.spec.length;
    } else return null;
    const radius = p.flat ? 0.0004 : p.radius, floor = radius + 0.0006;
    // An adapter standing in a power strip: its lead must drop beside the strip, not through it.
    const seat = p.owner.bodyPlug && this.hostOf(p.owner.bodyPlug.key);
    const avoid = seat ? { centre: seat.host.group.position, axis: new THREE.Vector3(1, 0, 0).applyQuaternion(seat.host.group.quaternion), half: (seat.host.group.userData.size?.z || 0.06) / 2 } : null;
    if (seat) skip.add(seat.host.id);
    const run = { p, A, dA, B, dB, length, radius, floor, avoid, sign: hashSign(p.key), ...cableLandings(A, dA, B, dB, floor, avoid) };
    // A cable cannot avoid something one of its ends is inside of (or lies on top of).
    run.obs = obs.filter(o => !skip.has(o.id) && !inPoly(run.a2, o.poly) && !inPoly(run.b2, o.poly));
    const via = this.drag?.via === p ? this.drag.list : this.viaOf(p);
    run.via = via.length ? via.map(([x, z]) => new THREE.Vector3(x, floor, z)) : null;
    // Pinned points that the cable can no longer reach (an end was moved away) are ignored.
    if (run.via && pathLength([A, run.a2, ...run.via, run.b2, B]) > length * 1.12 && this.drag?.via !== p) run.via = null;
    return run;
  }

  _drawCable(run) {
    const p = run.p;
    if (!run.mids) {
      if (run.via) run.mids = run.via;
      else {
        // Finding a way round obstacles is the costly part; it is found again only when an end or something within the cable's reach has moved.
        const wk = wayKey(run);
        if (p.wayKey !== wk) { p.way = detour(run.a2, run.b2, run.obs).map(c => new THREE.Vector3(c.x, run.floor, c.z)); p.wayKey = wk; }
        run.mids = p.way;
      }
    }
    const key = [run.A, run.dA, run.B, run.dB, ...run.mids].map(v => v.toArray().map(n => n.toFixed(4)).join()).join('|') + (this.tidy ? '|tidy' : '');
    if (key === p.cableKey) return;
    p.cableKey = key;
    const curve = p.curve = cableCurve(run, this.tidy);
    const geo = p.flat ? ribbonGeometry(curve, p.flat.width) : new THREE.TubeGeometry(curve, this.tidy ? 220 : 120, p.radius, 8, false);
    if (!p.cableMesh) {
      const color = p.flat ? 0xd8d2c4 : p.owner.per?.cable?.color ?? (CABLE_COLORS[p.owner.per?.role] || CABLE_COLORS.default);
      p.cableMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.65, side: p.flat ? THREE.DoubleSide : THREE.FrontSide }));
      p.cableMesh.layers.enable(AO_LAYER);
      p.cableMesh.castShadow = true; p.cableMesh.receiveShadow = true;
      p.cableMesh.userData.pick = { kind: 'cable', key: p.key };
      this.scene.add(p.cableMesh);
    } else { p.cableMesh.geometry.dispose(); p.cableMesh.geometry = geo; }
    if (this.hl === p) this._markCable(p);
  }

  /** Radio links: a dashed arc from each board to the router whose Wi-Fi it has joined. */
  setWifi(list) { this.wifi = list || []; this.dirty = true; }

  _drawWifi() {
    for (const l of this.wifiLines.children) l.geometry.dispose();
    this.wifiLines.clear(); this.wifiCurves.clear();
    for (const w of this.wifi) {
      const a = this.entities.get(w.board)?.group, b = this.entities.get(w.router)?.group;
      if (!a || !b) continue;
      const A = a.position.clone().setY(0.03), B = b.position.clone().setY(0.05);
      const mid = A.clone().lerp(B, 0.5); mid.y = 0.1 + A.distanceTo(B) * 0.22;
      const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)), wifiMat);
      line.computeLineDistances();
      this.wifiLines.add(line); this.wifiCurves.set(w.board, curve);
    }
  }

  /** Light up one cable (and mark both of its ends), or none. */
  _highlight(p) {
    if (p && p.owner.kind === 'cable') p = p.owner.plugs[0];
    if (p && !p.cableMesh) p = null;
    if (this.hl === p) return;
    if (this.hl?.cableMesh) this.hl.cableMesh.material.emissive.setHex(0);
    this.hl = p || null;
    this.hlMarks.clear();
    if (!p) return;
    p.cableMesh.material.emissive.setHex(0x1e90ff); p.cableMesh.material.emissiveIntensity = 0.9;
    this._markCable(p);
  }

  /** Dots at both ends of the highlighted cable and at each point it is pinned to. */
  _markCable(p) {
    this.hlMarks.clear();
    const dot = (pos, size) => { const s = new THREE.Sprite(markerMaterial()); s.material.opacity = 0.95; s.position.copy(pos); s.scale.setScalar(size); this.hlMarks.add(s); };
    for (const t of [0, 1]) dot(p.curve.getPointAt(t), 0.028);
    const via = this.drag?.via === p ? this.drag.list : this.viaOf(p);
    for (const [x, z] of via) dot(new THREE.Vector3(x, 0.004, z), 0.02);
  }

  _placeRing() {
    // Thin rings under everything selected besides the main object.
    const extra = [...this.sel].filter(x => x !== this.selected && x.group);
    while (this.selMarks.children.length > extra.length) this.selMarks.remove(this.selMarks.children[0]);
    while (this.selMarks.children.length < extra.length) { const m = new THREE.Mesh(selGeo, selMat); m.rotation.x = Math.PI / 2; m.renderOrder = 9; this.selMarks.add(m); }
    extra.forEach((x, i) => { const m = this.selMarks.children[i]; m.position.set(x.group.position.x, 0.004, x.group.position.z); m.scale.setScalar((x.radius || 0.02) + 0.02); });
    const hv = this.hoverEnt;
    this.hoverMark.visible = !!(hv?.group && !this.drag && !this.sel.has(hv) && hv.kind !== 'cable' && this.entities.has(hv.id));
    if (this.hoverMark.visible) { this.hoverMark.position.set(hv.group.position.x, 0.003, hv.group.position.z); this.hoverMark.scale.setScalar((hv.radius || 0.02) + 0.014); }
    const e = this.selected;
    const show = e?.group && e.kind !== 'selfplug' && e.kind !== 'cable' && !this.hostOf(`${e.id}:ac`) && !this.drag?.plug;
    this.ring.visible = !!show && !(e?.type === 'paper' && (e.obj.quat || e.obj.props.at));
    if (!show) return;
    const r = e.radius + 0.025;
    this.ring.position.set(e.group.position.x, 0.004, e.group.position.z);
    this.ring.rotation.y = e.group.rotation.y;
    this.ring.scale.setScalar(r);
    // Keep the handle a comfortable thickness on screen whatever the zoom.
    const k = clamp(this.camera.position.distanceTo(this.ring.position) * 0.16 / r, 0.35, 3);
    this.ring.children[0].scale.set(1, 1, k); this.ring.children[1].scale.setScalar(k);
    this.ring.userData.pick.id = e.id;
  }

  // ----------------------------------------------------------------- input
  _initInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => this._down(e));
    c.addEventListener('pointermove', e => this._move(e));
    c.addEventListener('pointerup', e => this._up(e));
    c.addEventListener('pointerleave', () => { this.hoverEnt = null; this.api.onHover(null); });
    c.addEventListener('dblclick', e => this._dblclick(e));
    c.addEventListener('contextmenu', e => e.preventDefault());
    // While carrying an object, the wheel turns it instead of zooming (a touchpad: one step per 50 px of swipe).
    const turnSteps = wheelStepper(50, 'any');
    c.addEventListener('wheel', e => {
      const en = this.drag?.entity;
      if (!en) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const n = turnSteps(e);
      if (n) this._setRot(en, (en.obj.rotY || 0) + n * (e.shiftKey ? 1 : 7.5) * Math.PI / 180);
    }, { capture: true, passive: false });
    // Mouse wheel: zoom. Touchpad: a pinch (Chrome sends it as Ctrl+wheel) zooms, a two-finger swipe slides the view.
    c.addEventListener('wheel', e => {
      e.preventDefault();
      this.fly = null;
      const pad = input.pad(e);
      if (pad && !e.ctrlKey) { this.panBy(e.deltaX, e.deltaY); return; }
      const pivot = this.deskPoint(e) || this.controls.target.clone();
      if (pivot.distanceTo(this.controls.target) > 3) pivot.copy(this.controls.target);
      // A pinch moves 55-115 px in all, a wheel notch about 100 px at a time: the pinch needs a bigger factor.
      const amount = e.ctrlKey ? clamp(e.deltaY, -40, 40) * 0.007 : clamp(e.deltaY, -240, 240) * 0.0016;
      this.zoom = { pivot, pending: (this.zoom?.pending || 0) + amount };
    }, { passive: false });
  }

  /** Slide the view across the room by a touchpad swipe (screen px), keeping the viewing angle; the desk follows the fingers. */
  panBy(dx, dy) {
    const cam = this.camera, tgt = this.controls.target, dist = cam.position.distanceTo(tgt);
    const k = 2 * dist * Math.tan(cam.fov * Math.PI / 360) / (this.canvas.clientHeight || 1);   // metres per px at the target
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0); right.y = 0;
    if (right.lengthSq() < 1e-8) return;
    right.normalize();
    const fwd = new THREE.Vector3(0, 1, 0).cross(right);                 // into the screen, along the floor
    const tilt = Math.max(0.35, (cam.position.y - tgt.y) / (dist || 1));  // a screen px covers more floor when looking across it
    const step = right.multiplyScalar(dx * k).addScaledVector(fwd, -dy * k / tilt);
    // Stay over the room, as WASD does (main.js).
    const nx = clamp(tgt.x + step.x, -2.2, 2.8), nz = clamp(tgt.z + step.z, -1.0, 2.6);
    step.set(nx - tgt.x, 0, nz - tgt.z);
    this.zoom = null;
    cam.position.add(step); tgt.add(step);
  }

  _dblclick(e) {
    const h = this._pick(e);
    this._disarm();
    if (!h?.entity) {
      // Empty desk: bring that spot to the centre of the view.
      const p = this.deskPoint(e);
      if (p && p.distanceTo(this.controls.target) < 5) this.flyTo(this.camera.position.clone().add(p.clone().sub(this.controls.target)), p, 400);
      return;
    }
    if (h.rotate) return;
    if (h.line) { this.setVia(h.line, []); return; }      // a cable: let it lie naturally again
    // A plug that is in a port (or an adapter in a socket): pull it out.
    const key = h.plug ? h.plug.key : h.entity.bodyPlug?.key;
    if (key && this.conns[key] && (h.plug || h.entity.per?.role === 'power')) {
      (async () => {
        if (this.api.okToUnplug && !await this.api.okToUnplug(key)) return;      // it would switch a running board off
        const c = { ...this.conns }; delete c[key]; this.conns = c; this.dirty = true;
        await this.api.send('disconnect', { plug: key });
      })().catch(err => this.api.toast(err.message, true));
      return;
    }
    this.api.onActivate(h.entity, h);
  }

  /** After a plain click on a plug: show where it fits and let the next click pick a port. */
  _arm(plug) {
    if (!plug) return;
    const candidates = this._candidates(plug);
    if (!candidates.length) return;
    this.armed = { plug, candidates };
    this._showMarkers(candidates, true);
    for (const m of this.markers.children) m.material.opacity = 0.9;
    this.api.onHint('꽂을 곳(파란 원)을 클릭하세요 · 끌어서 꽂아도 됩니다 · Esc 취소');
  }

  _disarm() {
    if (!this.armed) return;
    this.armed = null;
    this.markers.clear();
    this.api.onHint('');
  }

  _ray(e) {
    const r = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    return this.raycaster;
  }

  /** What is under the pointer: { entity, plug, rotate, part, point, object, uv }. */
  _pick(e) {
    const roots = [this.memo];
    if (this.ring.visible) roots.push(this.ring);
    for (const en of this.entities.values()) if (en.group) roots.push(en.group);
    for (const p of this.plugs.values()) { if (p.mesh && p.mesh !== p.owner.group) roots.push(p.mesh); if (p.cableMesh) roots.push(p.cableMesh); }
    const hits = this._ray(e).intersectObjects(roots, true);
    const onRing = h => { for (let o = h.object; o; o = o.parent) if (o === this.ring) return true; return false; };
    const hit = hits.find(onRing) || hits[0];      // the rotation handle wins over whatever is behind it
    if (!hit) return null;
    let pick = null, part = null;
    for (let o = hit.object; o; o = o.parent) {
      if (!part && o.userData.part) part = o.userData.part;
      if (o.userData.pick) { pick = o.userData.pick; break; }
    }
    if (!pick) return part ? { part, point: hit.point } : null;
    if (pick.kind === 'rotate') return { entity: this.entities.get(pick.id), rotate: true, point: hit.point };
    if (pick.kind === 'cable') { const line = this.plugs.get(pick.key); return line ? this._endInstead(line, hit.point, hits, e) || { entity: line.owner, line, point: hit.point } : null; }
    const plug = pick.kind === 'plug' ? this._whichPlug(hits, e) || this.plugs.get(pick.key) : null;
    const entity = plug ? plug.owner : this.entities.get(pick.id);
    return { entity, plug, part, point: hit.point, object: hit.object, uv: hit.uv };
  }

  /** The connector meant, cables aside: the grab areas of neighbours overlap, so the one that is seen there wins, then the one nearest to the pointer. */
  _whichPlug(hits, e) {
    const near = new Set();
    for (const h of hits) {
      let o = h.object; while (o && !o.userData.pick) o = o.parent;
      const pick = o?.userData.pick;
      if (pick?.kind === 'cable') continue;
      const plug = pick?.kind === 'plug' && this.plugs.get(pick.key);
      if (!plug) break;                                // something solid: what is behind it is out of reach
      if (!h.object.userData.grab) return plug;
      near.add(plug);
    }
    let best = null, bd = Infinity;
    for (const p of near) { const d = this._pxTo(p.mesh.localToWorld(new THREE.Vector3(0, 0, 0.008)), e); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  /** Screen distance from the pointer to a point in the room, in pixels. */
  _pxTo(v, e) {
    const s = v.clone().project(this.camera), r = this.canvas.getBoundingClientRect();
    return Math.hypot((s.x + 1) / 2 * r.width + r.left - e.clientX, (1 - s.y) / 2 * r.height + r.top - e.clientY);
  }

  /**
   * The pointer is on a cable. A connector is small and cables lie over it, so it wins over the cable when it is
   * right behind it, or when the cable was hit close to its own end. Null: it is the cable that is meant.
   */
  _endInstead(line, point, hits, e) {
    const first = line.owner.kind === 'cable' ? line.owner.plugs[0] : line;
    if (this.viaOf(first).some(([x, z]) => Math.hypot(x - point.x, z - point.z) < 0.015)) return null;      // a spot it is pinned to: that is what gets dragged
    const under = this._whichPlug(hits, e);
    if (under) return { entity: under.owner, plug: under, point };
    const own = line.owner, ends = (own.kind === 'cable' ? own.plugs : [line]).map(plug => ({ hit: { entity: own, plug, point }, at: plug.mesh.localToWorld(new THREE.Vector3(0, 0, 0.008)) }));
    // An adapter in a socket is pulled out by its body: the start of its lead counts as that.
    if (own.kind !== 'cable' && own.bodyPlug && this.hostOf(own.bodyPlug.key) && line.curve) ends.push({ hit: { entity: own, point }, at: line.curve.getPointAt(0) });
    const length = (own.kind === 'cable' ? own.per.cable.length : line.spec?.length) || 1;
    let best = null, bd = Infinity;
    for (const end of ends) {
      const d = end.at.distanceTo(point), px = this._pxTo(end.at, e);
      if ((d < END_NEAR || px < END_PX && d < Math.min(0.12, length * 0.2)) && d < bd) { bd = d; best = end.hit; }
    }
    return best;
  }

  /** Point on the desk surface (or a plane `y` above it) under a screen position. */
  deskPoint(e, y = 0) {
    const out = new THREE.Vector3();
    return this._ray(e).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), out) ? out : null;
  }

  _down(e) {
    if (e.button === 2) { this.rightAt = [e.clientX, e.clientY]; return; }
    if (e.button !== 0) return;
    if (e.ctrlKey || e.metaKey) {                  // Ctrl+drag (or Cmd+drag on a Mac): rubber-band selection
      this.box = [e.clientX, e.clientY]; this.downAt = [e.clientX, e.clientY];
      this.controls.enabled = false; this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (e.shiftKey) {                              // Shift+click adds to / removes from the selection; Shift+drag on the desk pans
      const h = this._pick(e);
      if (h?.entity && !h.rotate) { this.select(h.entity, true); this.controls.enabled = false; }
      this.downAt = null; this.pendingDeselect = false;
      return;
    }
    if (this.armed) {
      const a = this.armed, t = this._nearest(a.candidates, e, 70);
      this._disarm();
      if (t) {
        this.conns = { ...this.conns, [a.plug.key]: { obj: t.entity.id, port: t.port.id } }; this.dirty = true;
        this.api.send('connect', { plug: a.plug.key, obj: t.entity.id, port: t.port.id }).catch(err => this.api.toast(err.message, true));
        this.downAt = null; this.pendingDeselect = false;
        return;
      }
    }
    const h = this._pick(e);
    this.downAt = [e.clientX, e.clientY];
    if (!h?.entity && h?.part?.id === 'memo') {        // the login note: slide it across the desk
      const p = this.deskPoint(e);
      this.memoDrag = { offset: p ? this.memo.position.clone().sub(p) : new THREE.Vector3() };
      this.pendingDeselect = false; this.controls.enabled = false; this.fly = null;
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (!h?.entity) { this.pendingDeselect = true; return; }
    this.pendingDeselect = false;
    this._highlight(null);
    this.controls.enabled = false;
    this.fly = null;
    this.canvas.setPointerCapture(e.pointerId);
    this.api.onHover(null);
    if (h.line) {
      // A cable grabbed along its length: dragging pins that spot of the cable to the desk.
      const line = h.line.owner.kind === 'cable' ? h.line.owner.plugs[0] : h.line;
      this.select(h.entity);
      this.drag = { via: line, list: this.viaOf(line).map(v => [...v]), idx: -1, grab: h.point.clone(), moved: false };
    } else if (h.rotate) {
      const en = h.entity, p = this.deskPoint(e) || h.point;
      this.drag = { rotate: en, moved: false, a0: Math.atan2(p.x - en.group.position.x, p.z - en.group.position.z), r0: en.obj.rotY || 0 };
    } else if (h.plug) {
      this.select(h.entity);
      this.drag = { plug: h.plug, moved: false, target: null, wasConnected: !!this.conns[h.plug.key] };
    } else {
      const p = h.entity.type === 'paper' ? null : this.deskPoint(e);
      const en = h.entity, seated = en.bodyPlug && this.hostOf(en.bodyPlug.key);
      // Dragging one of several selected objects moves them all.
      const loose = x => x.group && x.kind !== 'cable' && !(x.bodyPlug && this.hostOf(x.bodyPlug.key)) && !this.conns[`${x.id}:self`];
      const group = this.sel.has(en) && this.sel.size > 1 && !seated ? [...this.sel].filter(x => x !== en && loose(x)).map(x => ({ en: x, start: x.group.position.clone() })) : [];
      if (!group.length) this.select(en);
      this.drag = { entity: en, moved: false, wasConnected: !!seated, group, start: en.group.position.clone(), offset: p && !seated ? en.group.position.clone().sub(p) : new THREE.Vector3() };
    }
  }

  /** Where a sheet of paper would go under the pointer: flat on whatever is there (desk, floor, a box), or stuck to an upright face. */
  _paperSpot(e, en) {
    const roots = [];
    for (const x of this.entities.values()) if (x.group && x !== en && !this.drag?.group.some(g => g.en === x)) roots.push(x.group);
    roots.push(this.room);
    const ray = this._ray(e), hit = ray.intersectObjects(roots, true).find(h => h.face && h.object.visible && !h.object.material?.transparent || h.object.isMesh && h.face && h.object.material?.opacity > 0.2);
    if (!hit) return null;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(ray.ray.direction) > 0) n.negate();
    if (n.y > 0.75) return { pos: hit.point.clone().setY(hit.point.y + 0.0008), up: true };
    // The edge of something low (a keyboard, a board) is not a wall: the sheet goes on top of it (see _settle).
    let own = hit.object; while (own && !own.userData.pick && own !== this.room) own = own.parent;
    if (own && own !== this.room && (own.userData.size?.y ?? 1) < 0.15) return { pos: hit.point.clone().setY(Math.max(0, own.position.y)) };
    if (Math.abs(n.y) > 0.6) return null;
    n.y = 0; n.normalize();
    const x = new THREE.Vector3(0, 1, 0).cross(n);                                 // the sheet's +Y looks out of the wall, the head of the page (-Z) up
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, n, new THREE.Vector3(0, -1, 0)));
    return { pos: hit.point.clone().addScaledVector(n, 0.002), quat: q.toArray() };
  }
  /** Let a dropped sheet rest on the highest thing under it, not in it. */
  _settle(en) {
    if (en.obj.quat) return;
    const c = Math.cos(en.obj.rotY || 0), s = Math.sin(en.obj.rotY || 0), roots = [], down = new THREE.Vector3(0, -1, 0), from = new THREE.Vector3(), y0 = en.obj.pos[1];
    for (const x of this.entities.values()) if (x.group && x !== en && x.group.position.distanceTo(en.group.position) < 0.8) roots.push(x.group);
    let top = y0;
    for (const a of [-0.09, -0.03, 0.03, 0.09]) for (const b of [-0.13, -0.065, 0, 0.065, 0.13]) {
      this.raycaster.set(from.set(en.obj.pos[0] + a * c + b * s, y0 + 0.05, en.obj.pos[2] - a * s + b * c), down);
      const hit = this.raycaster.intersectObjects(roots, true)[0];
      if (hit && hit.point.y > top) top = hit.point.y;
    }
    en.obj.pos[1] = +(top + (top > y0 ? 0.0006 : 0)).toFixed(5);
    en.group.position.y = en.obj.pos[1];
  }

  _setRot(en, rot) {
    if (en.obj.quat && en.type === 'paper') return;          // hanging on a wall: it stays upright
    en.obj.rotY = ((rot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    en.group.rotation.set(0, en.obj.rotY, 0);
    this.dirty = true;
    this._throttledMove(en);
  }

  _move(e) {
    if (this.memoDrag) {
      const p = this.deskPoint(e);
      if (p) { const [x, z] = clampToDesk(p.x + this.memoDrag.offset.x, p.z + this.memoDrag.offset.z, 0.06); this.memo.position.set(x, 0, z); this.shadowSoon(); }
      return;
    }
    if (this.box) {
      const [x0, y0] = this.box, s = this.boxEl.style;
      s.left = Math.min(x0, e.clientX) + 'px'; s.top = Math.min(y0, e.clientY) + 'px';
      s.width = Math.abs(e.clientX - x0) + 'px'; s.height = Math.abs(e.clientY - y0) + 'px';
      this.boxEl.hidden = false;
      return;
    }
    const d = this.drag;
    if (!d) { if (!e.buttons) this._hover(e); return; }
    if (!d.moved && Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) < 4) return;
    d.moved = true;
    if (d.via) {
      const p = this.deskPoint(e);
      if (!p) return;
      const line = d.via, [x, z] = clampToDesk(p.x, p.z, 0.012);
      if (d.idx < 0) {
        // Take hold of a pin that is already near the grab point, or add one in the right place along the cable.
        d.idx = d.list.findIndex(v => Math.hypot(v[0] - d.grab.x, v[1] - d.grab.z) < 0.03);
        if (d.idx < 0) {
          const at = v => nearestT(line.curve, new THREE.Vector3(v[0], 0, v[1]));
          const t = nearestT(line.curve, d.grab);
          d.idx = d.list.filter(v => at(v) < t).length;
          d.list.splice(d.idx, 0, [x, z]);
        }
      }
      const prev = d.list[d.idx];
      d.list[d.idx] = this.tidy ? [Math.round(x / GRID) * GRID, Math.round(z / GRID) * GRID] : [x, z];
      const run = this._cableEnds(line, []);
      const tooLong = run && pathLength([run.A, run.a2, ...run.via, run.b2, run.B]) > run.length;
      if (tooLong) d.list[d.idx] = prev;
      this.api.onHint(tooLong ? '케이블 길이가 모자라 더 당길 수 없습니다' : '놓으면 선이 그 자리를 지나갑니다 · 선을 더블클릭하면 원래대로');
      return;
    }
    if (d.rotate) {
      const en = d.rotate, p = this.deskPoint(e);
      if (!p) return;
      let rot = d.r0 + Math.atan2(p.x - en.group.position.x, p.z - en.group.position.z) - d.a0;
      if (e.shiftKey) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12);
      this._setRot(en, rot);
      this.api.onHint(`${Math.round(en.obj.rotY * 180 / Math.PI)}°  (Shift: 15° 단위)`);
      return;
    }
    if (d.entity) {
      const en = d.entity;
      if (en.type === 'paper') {
        const s = this._paperSpot(e, en);
        if (!s) return;
        delete en.obj.props.at; delete en.obj.quat;
        en.obj.pos = s.pos.toArray(); if (s.quat) en.obj.quat = s.quat;
        placeObject(en.group, en.obj); en.group.translateY(0.012);          // carried a little above it
        this.api.onHint(s.quat ? '놓으면 여기에 붙습니다' : '놓으면 여기에 놓입니다 · 휠: 돌리기 · 벽이나 모니터 옆면에도 붙일 수 있습니다');
        this._throttledMove(en); this.shadowSoon();
        return;
      }
      // An adapter body looks for a mains socket the same way a plug looks for a port.
      if (en.bodyPlug) {
        if (!d.candidates) { d.candidates = this._candidates(en.bodyPlug); this._showMarkers(d.candidates, true); }
        d.target = this._nearest(d.candidates, e);
        for (const m of this.markers.children) m.material.opacity = m.userData.cnd === d.target ? 1 : 0.45;
        if (d.target) {
          this._seatBody(en, { ...d.target.pose, pos: d.target.pose.pos.clone().addScaledVector(d.target.pose.dir, 0.02) });
          this.api.onHint('놓으면 멀티탭에 꽂힙니다');
          return;
        }
        en.group.rotation.set(0, en.obj.rotY || 0, 0);
        this.api.onHint(d.candidates.length ? '멀티탭 콘센트(파란 원) 가까이에 놓으면 꽂힙니다' : '');
      }
      const p = this.deskPoint(e);
      if (!p) return;
      p.add(d.offset);
      if (this.tidy) { p.x = Math.round(p.x / GRID) * GRID; p.z = Math.round(p.z / GRID) * GRID; }
      // A device cannot be pulled further from a port than its own plugged-in cable reaches.
      for (const pl of en.plugs) {
        const h = pl.spec && this.hostOf(pl.key);
        if (!h) continue;
        const at = this.portPose(h.host, h.port, pl.key).pos, max = pl.spec.length * 0.95;
        const dx = p.x - at.x, dz = p.z - at.z, dd = Math.hypot(dx, dz);
        if (dd > max) { p.x = at.x + dx / dd * max; p.z = at.z + dz / dd * max; }
      }
      { const [x, z] = clampToDesk(p.x, p.z); p.set(x, 0, z); }
      en.group.position.copy(p);
      en.obj.pos = [p.x, 0, p.z];
      for (const g of d.group) {
        const [x, z] = clampToDesk(g.start.x + p.x - d.start.x, g.start.z + p.z - d.start.z);
        g.en.group.position.set(x, g.en.group.position.y, z); g.en.obj.pos = [x, 0, z];
      }
      if (!d.wasConnected) this._throttledMove(en);
      return;
    }
    // Carrying a plug.
    const plug = d.plug;
    if (!d.candidates) { d.candidates = this._candidates(plug); this._showMarkers(d.candidates); }
    const best = d.target = this._nearest(d.candidates, e);
    for (const m of this.markers.children) m.material.opacity = m.userData.cnd === best ? 1 : 0.45;
    if (best) {
      // Hover just outside the port so the user sees what will happen.
      poseAt(plug.mesh, best.pose.pos.clone().addScaledVector(best.pose.dir, 0.012), best.pose.dir, best.pose.up);
    } else {
      const p = this.deskPoint(e, DRAG_LIFT);
      if (!p) return;
      if (plug.spec) {                                  // a captive cable only reaches so far
        const o = this._cableOrigin(plug).pos; o.y = p.y;
        const off = p.clone().sub(o), max = plug.spec.length * 0.92;
        if (off.length() > max) p.copy(o).addScaledVector(off.normalize(), max);
      }
      if (plug.owner.kind === 'cable') {                // ...and so does a loose cable, from its other end
        const o = plug.owner.plugs.find(x => x !== plug).mesh.position, max = (plug.owner.per.cable.length || 1) * 0.92;
        const dx = p.x - o.x, dz = p.z - o.z, dd = Math.hypot(dx, dz);
        if (dd > max) { p.x = o.x + dx / dd * max; p.z = o.z + dz / dd * max; }
      }
      [p.x, p.z] = clampToDesk(p.x, p.z, 0.01);
      plug.mesh.position.copy(p);
      const owner = plug.spec ? this._cableOrigin(plug).pos : plug.owner.kind === 'cable' ? plug.owner.plugs.find(x => x !== plug).mesh.position : null;
      plug.mesh.rotation.set(0, owner ? Math.atan2(owner.x - p.x, owner.z - p.z) : plug.mesh.rotation.y, 0);
      d.rest = [p.x, p.z, plug.mesh.rotation.y];
    }
    this.api.onHint(best ? `놓으면 ${best.entity.board?.short || best.entity.per?.title || ''}의 ${best.port.label}에 꽂힙니다` : d.candidates.length ? '맞는 포트(파란 원) 가까이에 놓으면 꽂힙니다' : '이 플러그가 맞는 빈 포트가 없습니다');
  }

  _nearest(cands, e, within = SNAP_PX) {
    let best = null, bestPx = within;
    const r = this.canvas.getBoundingClientRect();
    for (const cnd of cands) {
      const s = cnd.pose.pos.clone().project(this.camera);
      if (s.z > 1) continue;
      const px = Math.hypot((s.x + 1) / 2 * r.width + r.left - e.clientX, (1 - s.y) / 2 * r.height + r.top - e.clientY);
      if (px < bestPx) { bestPx = px; best = cnd; }
    }
    return best;
  }

  async _up(e) {
    if (this.memoDrag) {
      this.memoDrag = null; this.controls.enabled = true;
      localStorage.setItem('lab.memo', JSON.stringify([this.memo.position.x, this.memo.position.z]));
      return;
    }
    this.controls.enabled = true;
    if (e.button === 2) {
      const at = this.rightAt; this.rightAt = null;
      if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 5) this.api.onContext?.(this._pick(e), e.clientX, e.clientY);
      return;
    }
    if (this.box) {
      const [x0, y0] = this.box, r = this.canvas.getBoundingClientRect();
      const L = Math.min(x0, e.clientX), R = Math.max(x0, e.clientX), T = Math.min(y0, e.clientY), B = Math.max(y0, e.clientY);
      this.box = null; this.boxEl.hidden = true;
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
      if (R - L < 5 && B - T < 5) return;
      const inside = [];
      for (const en of this.entities.values()) {
        if (!en.group) continue;
        const s = en.group.position.clone().project(this.camera);
        const x = (s.x + 1) / 2 * r.width + r.left, y = (1 - s.y) / 2 * r.height + r.top;
        if (s.z < 1 && x >= L && x <= R && y >= T && y <= B) inside.push(en);
      }
      this.sel = new Set(inside);
      this.selected = inside[0] || null;
      this.api.onSelect(this.selected);
      return;
    }
    const d = this.drag;
    if (!d) { if (this.pendingDeselect && this.downAt && Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) < 4) this.select(null); return; }
    this.drag = null;
    this.dirty = true;
    this.markers.clear();
    this.api.onHint('');
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (!d.moved) {
      // A click, not a drag: offer click-to-connect for a loose plug or a loose adapter.
      if (d.via) return;
      if (d.plug && !d.wasConnected) this._arm(d.plug);
      else if (d.entity?.bodyPlug && !d.wasConnected) this._arm(d.entity.bodyPlug);
      return;
    }
    const move = en => this.api.send('move', { id: en.id, pos: en.obj.pos, rotY: en.obj.rotY || 0, ...(en.obj.quat && en.type === 'paper' ? { quat: en.obj.quat } : {}) });
    if (d.entity?.type === 'paper') { this._settle(d.entity); placeObject(d.entity.group, d.entity.obj); this.shadowSoon(); }
    try {
      // Pulling out (or moving elsewhere) a plug that feeds a running board: ask first. Nothing has gone to the
      // server yet, so saying no only has to draw the plug back in its port.
      const out = !d.via && !d.rotate && d.wasConnected && (d.entity ? d.entity.bodyPlug?.key : d.plug?.key);
      const back = out && d.target && this.conns[out]?.obj === d.target.entity.id && this.conns[out]?.port === d.target.port.id;
      if (out && !back && this.api.okToUnplug && !await this.api.okToUnplug(out)) {
        for (const [en, at] of d.entity ? [[d.entity, d.start], ...d.group.map(g => [g.en, g.start])] : []) { en.group.position.copy(at); en.obj.pos = [at.x, 0, at.z]; }
        this.dirty = true; this.shadowSoon();
        return;
      }
      if (d.via) await this.setVia(d.via, d.list);
      else if (d.rotate) await move(d.rotate);
      else if (d.entity) {
        const en = d.entity, key = en.bodyPlug?.key;
        if (d.target) {
          this.conns = { ...this.conns, [key]: { obj: d.target.entity.id, port: d.target.port.id } };
          await this.api.send('connect', { plug: key, obj: d.target.entity.id, port: d.target.port.id });
        } else {
          await move(en);
          for (const g of d.group) await move(g.en);
          if (d.wasConnected) { const c = { ...this.conns }; delete c[key]; this.conns = c; await this.api.send('disconnect', { plug: key }); }
        }
      } else if (d.target) {
        this.conns = { ...this.conns, [d.plug.key]: { obj: d.target.entity.id, port: d.target.port.id } };   // optimistic
        await this.api.send('connect', { plug: d.plug.key, obj: d.target.entity.id, port: d.target.port.id });
      } else {
        if (d.rest) await this._saveRest(d.plug, d.rest);
        if (d.wasConnected) await this.api.send('disconnect', { plug: d.plug.key });
      }
    } catch (err) { this.api.toast(err.message, true); }
  }

  /** Pin a cable to these desk points ([[x, z], ...]); an empty list lets it lie naturally. */
  setVia(plug, list) {
    if (plug.owner.kind === 'cable') plug = plug.owner.plugs[0];
    const o = plug.owner.obj, via = { ...(o.props.via || {}) };
    if (list.length) via[plug.cable] = list.map(v => [+v[0].toFixed(4), +v[1].toFixed(4)]); else delete via[plug.cable];
    if (!list.length && !o.props.via?.[plug.cable]) return Promise.resolve();
    o.props.via = via; plug.cableKey = null; this.dirty = true;
    return this.api.send('prop', { id: o.id, key: 'via', value: via });
  }

  _saveRest(plug, rest) {
    const o = plug.owner.obj;
    if (plug.cable === 'self') { o.pos = [rest[0], 0, rest[1]]; o.rotY = rest[2]; return this.api.send('move', { id: o.id, pos: o.pos, rotY: o.rotY }); }
    o.props.rest = { ...(o.props.rest || {}), [plug.cable]: rest };
    return this.api.send('prop', { id: o.id, key: 'rest', value: o.props.rest });
  }

  _throttledMove(entity) {
    const now = performance.now();
    if (now - (this._lastMove || 0) < 80) return;
    this._lastMove = now;
    this.api.post('move', { id: entity.id, pos: entity.obj.pos, rotY: entity.obj.rotY || 0, ...(entity.obj.quat ? { quat: entity.obj.quat } : {}) });
  }

  /** Free ports this plug fits, with their world poses. */
  _candidates(plug) {
    const out = [];
    // The far end of a loose cable is held where it is plugged in.
    let other = null, reach = 0;
    if (plug.owner.kind === 'cable') {
      const q = plug.owner.plugs.find(x => x !== plug), hq = this.hostOf(q.key);
      if (hq) { other = this.portPose(hq.host, hq.port, q.key).pos; reach = (plug.owner.per.cable.length || 1) * 0.97; }
    }
    for (const en of this.entities.values()) {
      if (en === plug.owner) continue;
      for (const port of en.ports) {
        const shared = port.type === 'gpio40';             // the pin header takes several jumper leads
        if (port.type !== plug.type && !(shared && plug.type === 'dupont')) continue;
        const occ = this.occupant(en.id, port.id);
        if (occ && occ !== plug.key && !shared) continue;
        const pose = this.portPose(en, port, plug.key);
        if (other && pose.pos.distanceTo(other) > reach) continue;      // the cable does not reach that far
        out.push({ entity: en, port, pose });
      }
    }
    return out;
  }

  _showMarkers(cands, quiet = false) {
    this.markers.clear();
    for (const cnd of cands) {
      const s = new THREE.Sprite(markerMaterial());
      s.position.copy(cnd.pose.pos).addScaledVector(cnd.pose.dir, 0.004);
      s.scale.setScalar(0.035);
      s.userData.cnd = cnd;
      this.markers.add(s);
    }
    if (!cands.length && !quiet) this.api.toast('이 플러그가 맞는 빈 포트가 책상 위에 없습니다');
  }

  _hover(e) {
    const h = this._pick(e);
    this._highlight(h?.line || (h?.plug && h.plug.mesh !== h.entity.group ? h.plug : null));
    this.hoverEnt = h?.entity && !h.line && !h.rotate ? h.entity : null;
    if (!h) { this.api.onHover(null); this.canvas.style.cursor = ''; return; }
    if (h.line) {
      const ends = (h.entity.kind === 'cable' ? h.entity.plugs : [h.line]).map(p => { const c = this.hostOf(p.key); return c ? `${c.host.board?.short || c.host.per?.title} · ${c.port.label}` : '안 꽂힘'; });
      this.canvas.style.cursor = 'pointer';
      this.api.onHover({ title: h.entity.per?.title || h.entity.id, desc: h.entity.kind === 'cable' ? `${ends[0]}  ↔  ${ends[1]}` : `→ ${ends[0]}`, extra: '선을 끌면 지나가는 자리를 옮깁니다' }, e.clientX, e.clientY);
      return;
    }
    if (!h.entity) { this.canvas.style.cursor = ''; this.api.onHover({ title: h.part.name, desc: h.part.desc }, e.clientX, e.clientY); return; }
    this.canvas.style.cursor = 'grab';
    if (h.rotate) { this.api.onHover({ title: '회전 손잡이', desc: '끌어서 자유롭게 돌립니다. Shift를 누르면 15° 단위로 맞춰집니다.' }, e.clientX, e.clientY); return; }
    const en = h.entity;
    let info;
    if (!h.plug && en.ports.length) {
      // Pointing at (or right next to) a connector opening?
      let near = null, best = 0.007;
      for (const port of en.ports) { const dist = this.portPose(en, port).pos.distanceTo(h.point); if (dist < best) { best = dist; near = port; } }
      if (near) {
        const occ = this.occupant(en.id, near.id);
        const who = occ && this.plugs.get(occ)?.owner;
        info = { title: `${near.label} 포트`, desc: near.desc, extra: who ? `꽂혀 있음: ${who.per?.title || who.id}` : '비어 있음' };
      }
    }
    if (!info && h.plug && h.plug.mesh !== en.group) {
      const c = this.conns[h.plug.key];
      info = { title: `${en.per?.title || en.id} 플러그 (${h.plug.type})`, desc: this.plugInfo?.[h.plug.type]?.desc || '', extra: c ? '끌어내면 뽑힙니다' : '끌어서 맞는 포트에 꽂으세요' };
    }
    if (!info && h.part) info = { title: h.part.name, desc: h.part.desc, extra: en.board?.short || en.per?.title };
    if (!info) info = { title: en.board?.title || en.per?.title || en.id, desc: en.group?.userData.desc || '' };
    this.api.onHover(info, e.clientX, e.clientY);
  }

  /** Select one object, or with `add` put it in / take it out of the current selection. */
  select(entity, add = false) {
    if (!entity) this._disarm();
    if (!add) this.sel.clear();
    if (entity) {
      if (add && this.sel.has(entity)) { this.sel.delete(entity); entity = [...this.sel].pop() || null; }
      else this.sel.add(entity);
    }
    this.selected = entity;
    this.api.onSelect(entity);
  }

  /** Turn the selected object by `deg` degrees. */
  rotateSelected(deg = 90) {
    const e = this.selected;
    if (!e || !e.group || e.kind === 'selfplug' || e.kind === 'cable' || this.hostOf(`${e.id}:ac`)) return;
    this._setRot(e, (e.obj.rotY || 0) + deg * Math.PI / 180);
    this.api.post('move', { id: e.id, pos: e.obj.pos, rotY: e.obj.rotY });
  }

  // --------------------------------------------------------------- traffic
  /** Show packets travelling along an Ethernet cable. */
  pulse(cableId, ab, ba) {
    const e = this.entities.get(cableId);
    const curve = cableId.startsWith('wifi:') ? this.wifiCurves.get(cableId.slice(5)) : e?.plugs[0]?.curve;
    if (!curve) return;
    const spawn = (dir, n) => {
      for (let i = 0; i < Math.min(n, 3); i++) {
        const m = new THREE.Mesh(pulseGeo, dir > 0 ? pulseMatA : pulseMatB);
        m.userData = { curve, dir, t0: performance.now() + i * 90 };
        this.scene.add(m); this.pulses.push(m);
      }
    };
    if (ab) spawn(1, ab);
    if (ba) spawn(-1, ba);
  }

  _animatePulses() {
    const now = performance.now();
    this.pulses = this.pulses.filter(m => {
      const t = (now - m.userData.t0) / 600;
      if (t >= 1) { this.scene.remove(m); return false; }
      m.visible = t >= 0;
      if (t >= 0) m.position.copy(m.userData.curve.getPointAt(m.userData.dir > 0 ? t : 1 - t));
      return true;
    });
  }
}

// ------------------------------------------------------------------ helpers
/** Orient a plug (insertion along -Z, up +Y) so it sits in a port. */
function poseAt(mesh, pos, dir, up) {
  const z = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  mesh.position.copy(pos);
}

function hashSign(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h & 1 ? 1 : -1; }

/** Where each end of a cable comes down onto the desk, and the points it passes on the way there. */
function cableLandings(A, dA, B, dB, floor, avoid) {
  const end = (P, d, other) => {
    const stub = P.clone().addScaledVector(d, 0.018);
    let flat = new THREE.Vector3(d.x, 0, d.z);
    let reach = 0.03 + clamp((P.y - floor) * 1.1, 0, 0.09);        // higher connectors land further out
    if (flat.lengthSq() < 0.05) {
      // The cable leaves straight up or down (e.g. an adapter standing in a power
      // strip): let it fall towards where it is going, clear of what it stands on.
      flat = new THREE.Vector3(other.x - P.x, 0, other.z - P.z);
      reach += 0.05;
    }
    const land = P.clone().addScaledVector(flat.lengthSq() > 1e-6 ? flat.normalize() : flat, reach);
    [land.x, land.z] = clampToDesk(land.x, land.z, 0.008);
    land.y = floor;
    return [stub, land];
  };
  let [a1, a2] = end(A, dA, B);
  const [b1, b2] = end(B, dB, A);
  const pre = [];
  if (avoid) {
    // Leave over whichever long side of the strip faces the destination.
    const side = new THREE.Vector3(-avoid.axis.z, 0, avoid.axis.x);
    if (side.dot(B.clone().sub(avoid.centre)) < 0) side.negate();
    const onAxis = avoid.centre.clone().addScaledVector(avoid.axis, A.clone().sub(avoid.centre).dot(avoid.axis));
    const over = onAxis.clone().addScaledVector(side, avoid.half + 0.018); over.y = Math.max(floor, A.y * 0.55);
    a2 = onAxis.clone().addScaledVector(side, avoid.half + 0.055); a2.y = floor;
    pre.push(over);
  }
  return { a1, a2, b1, b2, pre, fa: flatDir(dA, B, A).normalize(), fb: flatDir(dB, A, B).normalize() };
}

/**
 * A cable lying on the desk between two ends. Each end leaves its connector
 * straight and droops to the desk. Between the two touch-down points the cable
 * either passes through `run.mids` (pinned points, a way round an obstacle, or
 * the square lanes of tidy mode) or bows gently to one side. The curve is
 * finally clamped so no part of it can dip below the desk surface.
 */
function cableCurve(run, tidy) {
  const { A, B, a1, a2, b1, b2, pre, floor, mids, length, sign } = run;
  const pts = [A.clone(), a1, ...pre];
  if (tidy) return roundedPath([...pts, a2, ...mids, b2, b1, B.clone()], 0.014, floor);
  const span = a2.distanceTo(b2);
  if (mids.length) pts.push(a2, ...mids, b2);
  else if (span > 0.02) {
    const used = A.distanceTo(a2) + B.distanceTo(b2);
    const ratio = clamp((length - used) / span, 1, 1.18);
    let bow = span * Math.sqrt(0.375 * (ratio - 1)) * sign;
    const side = new THREE.Vector3(b2.z - a2.z, 0, a2.x - b2.x).normalize().negate();
    // Slack bows to one side; if something stands there, bow the other way or lie straight.
    const mid = k => a2.clone().lerp(b2, 0.5).addScaledVector(side, bow * k);
    const blocked = k => run.obs.some(o => clipSeg(a2, mid(k), o.poly) || clipSeg(mid(k), b2, o.poly));
    if (blocked(1)) bow = blocked(-1) ? 0 : -bow;
    pts.push(a2);
    for (const t of [0.25, 0.5, 0.75]) pts.push(a2.clone().lerp(b2, t).addScaledVector(side, bow * 4 * t * (1 - t)));
    pts.push(b2);
  } else {
    const mid = a1.clone().lerp(b1, 0.5); mid.y = Math.max(floor, mid.y - 0.01); pts.push(mid);
  }
  pts.push(b1, B.clone());
  // Splines overshoot where the cable meets the desk; resample and keep it on top.
  const samples = new THREE.CatmullRomCurve3(pts, false, 'centripetal').getSpacedPoints(96);
  for (const p of samples) p.y = Math.max(floor, p.y);
  return new THREE.CatmullRomCurve3(samples, false, 'catmullrom', 0.5);
}

// ------------------------------------------------- routing round obstacles
const pathLength = pts => { let n = 0; for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i].x - pts[i - 1].x, (pts[i].y || 0) - (pts[i - 1].y || 0), pts[i].z - pts[i - 1].z); return n; };

/** What a model covers on the desk (parts that reach down to it), in its own coordinates. */
function footprint(group) {
  group.updateMatrixWorld(true);
  const all = new THREE.Box3(), b = new THREE.Box3();
  group.traverse(m => {
    if (!m.isMesh || !m.geometry) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
    if (b.min.y < 0.03) all.union(b);
  });
  return all.isEmpty() ? null : { minX: all.min.x, maxX: all.max.x, minZ: all.min.z, maxZ: all.max.z };
}

function inPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Part of segment a-b that lies inside a convex polygon: [t0, t1], or null if it misses. */
function clipSeg(a, b, poly) {
  let cx = 0, cz = 0;
  for (const p of poly) { cx += p.x / poly.length; cz += p.z / poly.length; }
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dz = b.z - a.z;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    let nx = q.z - p.z, nz = p.x - q.x;
    if (nx * (cx - p.x) + nz * (cz - p.z) > 0) { nx = -nx; nz = -nz; }      // make the normal point outwards
    const num = nx * (a.x - p.x) + nz * (a.z - p.z), den = nx * dx + nz * dz;
    if (Math.abs(den) < 1e-12) { if (num > 0) return null; continue; }
    const t = -num / den;
    if (den < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return t1 - t0 > 1e-4 ? [t0, t1] : null;
}

/** Corner points that take a straight run from a to b round whatever stands in between. */
/** The part of the desk a cable's route can pass through: [x0, x1, z0, z1]. */
function reachOf(run, m, via = false) {
  const pts = [run.a2, run.b2, ...(via && run.via || [])];
  return [Math.min(...pts.map(p => p.x)) - m, Math.max(...pts.map(p => p.x)) + m, Math.min(...pts.map(p => p.z)) - m, Math.max(...pts.map(p => p.z)) + m];
}

/** A text that changes when the ends of a cable, or any obstacle it could reach, move. */
function wayKey(run, reach = reachOf(run, run.length), tidy = false) {
  const a = run.a2, b = run.b2, r = v => Math.round(v * 10000);
  const [x0, x1, z0, z1] = reach;
  const out = [r(a.x), r(a.z), r(b.x), r(b.z), r(run.floor)];
  if (tidy) { out.push(r(run.fa.x), r(run.fa.z), r(run.fb.x), r(run.fb.z), run.via ? run.via.length : -1); for (const v of run.via || []) out.push(r(v.x), r(v.z)); }
  for (const o of run.obs) {
    let ox0 = Infinity, ox1 = -Infinity, oz0 = Infinity, oz1 = -Infinity;
    for (const q of o.poly) { ox0 = Math.min(ox0, q.x); ox1 = Math.max(ox1, q.x); oz0 = Math.min(oz0, q.z); oz1 = Math.max(oz1, q.z); }
    if (ox1 < x0 || ox0 > x1 || oz1 < z0 || oz0 > z1) continue;
    for (const q of o.poly) out.push(r(q.x), r(q.z));
  }
  return out.join();
}

function detour(a, b, obs, depth = 0) {
  let hit = null, ht = Infinity;
  for (const o of obs) { const c = clipSeg(a, b, o.poly); if (c && c[0] < ht) { ht = c[0]; hit = o; } }
  if (!hit || depth > 3) return [];
  const dx = b.x - a.x, dz = b.z - a.z, rest = obs.filter(o => o !== hit);
  const sides = [[], []];
  for (const c of hit.outer) sides[dx * (c.z - a.z) - dz * (c.x - a.x) > 0 ? 0 : 1].push(c);
  let best = [], bestLen = Infinity;
  for (const corners of sides) {
    if (!corners.length) continue;
    corners.sort((p, q) => (p.x - q.x) * dx + (p.z - q.z) * dz);
    let path = [], prev = a, len = 0;
    for (const c of [...corners, b]) {
      path.push(...detour(prev, c, rest, depth + 1));
      if (c !== b) { path.push(c); const [x, z] = clampToDesk(c.x, c.z, 0.008); if (Math.hypot(x - c.x, z - c.z) > 1e-3) len += 10; }   // would hang off the desk
      prev = c;
    }
    // Drop corners the cable does not need to touch.
    for (let i = 0; i < path.length; i++) {
      const p = i ? path[i - 1] : a, q = i + 1 < path.length ? path[i + 1] : b;
      if (!obs.some(o => clipSeg(p, q, o.poly))) { path.splice(i, 1); i--; }
    }
    len += pathLength([a, ...path, b]);
    if (len < bestLen) { bestLen = len; best = path; }
  }
  return best;
}

/** Parameter (0..1) of the point on a curve nearest to `p`, looking along the desk. */
function nearestT(curve, p) {
  let best = 0, bd = Infinity;
  for (let i = 0; i <= 80; i++) { const q = curve.getPointAt(i / 80), d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (d < bd) { bd = d; best = i / 80; } }
  return best;
}

// ------------------------------------------------------------- tidy mode
const GRID = 0.025;
const snapG = v => Math.round(v / GRID) * GRID;

/** Horizontal direction a cable end faces; falls back to "towards the other end". */
function flatDir(d, other, P) {
  const f = new THREE.Vector3(d.x, 0, d.z);
  if (f.lengthSq() < 0.05) f.set(other.x - P.x, 0, other.z - P.z);
  if (f.lengthSq() < 1e-8) f.set(1, 0, 0);
  return f;
}

/**
 * Tidy mode: lay every cable in straight lanes with square corners. Cables are
 * placed shortest first; each tries a straight run, both L shapes and a set of
 * Z shapes, and takes the one with the fewest bends that does not double back
 * on its connector, pass through an object, or cross and overlap cables
 * already placed. Result: run.mids for every run.
 */
let tidyOrder = '';
function planTidy(runs) {
  const routed = [];
  const order = [...runs].sort((r, q) => (Math.abs(r.a2.x - r.b2.x) + Math.abs(r.a2.z - r.b2.z)) - (Math.abs(q.a2.x - q.b2.x) + Math.abs(q.a2.z - q.b2.z)));
  // Planning every cable is slow, and most of the time nearly nothing has moved. A cable keeps the route it had
  // unless its own ends or the obstacles in its reach changed, or a cable placed before it now lies elsewhere within that reach.
  const names = order.map(r => r.p.key).join('\n'), all = names !== tidyOrder; tidyOrder = names;
  const changed = [];
  const mark = segs => { for (const [p, q] of segs || []) changed.push([Math.min(p.x, q.x), Math.max(p.x, q.x), Math.min(p.z, q.z), Math.max(p.z, q.z)]); };
  const flat = segs => segs.map(([p, q]) => [p.x, p.z, q.x, q.z].map(n => n.toFixed(5)).join()).join('|');
  for (const run of order) {
    const pl = run.p, reach = reachOf(run, 0.45, true), tk = wayKey(run, reach, true);
    const redo = all || !pl.tidy || pl.tidyKey !== tk || changed.some(c => !(c[1] < reach[0] || c[0] > reach[1] || c[3] < reach[2] || c[2] > reach[3]));
    if (!redo) { run.mids = pl.tidy.map(p => new THREE.Vector3(p.x, run.floor, p.z)); routed.push(...pl.tidySegs); continue; }
    const cands = run.via ? [orthoThrough(run)] : tidyCandidates(run);
    let best = cands[0], bestCost = Infinity;
    for (const c of cands) { const cost = tidyCost(run, c, routed); if (cost < bestCost) { bestCost = cost; best = c; } }
    // Two corners: the lane between them can slide sideways to lie next to, not on, another cable.
    if (!run.via && best.length === 2) {
      const ax = Math.abs(best[0].x - best[1].x) < 1e-6 ? 'x' : 'z';
      for (const k of [1, -1, 2, -2, 3, -3]) {
        if (!segsOf(run, best).some(s => routed.some(r => overlaps(s, r)))) break;
        const moved = best.map(p => ({ ...p, [ax]: p[ax] + k * 0.009 }));
        const cost = tidyCost(run, moved, routed);
        if (cost < bestCost) { bestCost = cost; best = moved; }
      }
    }
    run.mids = best.map(p => new THREE.Vector3(p.x, run.floor, p.z));
    const segs = segsOf(run, best);
    if (!pl.tidySegs || flat(pl.tidySegs) !== flat(segs)) { mark(pl.tidySegs); mark(segs); }
    pl.tidy = best; pl.tidySegs = segs; pl.tidyKey = tk;
    routed.push(...segs);
  }
}

const segsOf = (run, mids) => {
  const pts = [run.a2, ...mids, run.b2], out = [];
  for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) > 1e-4) out.push([pts[i - 1], pts[i]]);
  return out;
};

function tidyCandidates(run) {
  const a = run.a2, b = run.b2, out = [];
  if (Math.abs(a.x - b.x) < 0.004 || Math.abs(a.z - b.z) < 0.004) out.push([]);
  out.push([{ x: b.x, z: a.z }], [{ x: a.x, z: b.z }]);
  const lanes = ax => {
    const lo = Math.min(a[ax], b[ax]), hi = Math.max(a[ax], b[ax]);
    const set = new Set([snapG((lo + hi) / 2), snapG(lo - 0.04), snapG(hi + 0.04)]);
    for (const o of run.obs) {
      const v = o.poly.map(p => p[ax]), mn = Math.min(...v) - 0.015, mx = Math.max(...v) + 0.015;
      for (const m of [mn, mx]) if (m > lo - 0.4 && m < hi + 0.4) set.add(Math.round(m * 1000) / 1000);
    }
    return set;
  };
  for (const x of lanes('x')) out.push([{ x, z: a.z }, { x, z: b.z }]);
  for (const z of lanes('z')) out.push([{ x: a.x, z }, { x: b.x, z }]);
  return out;
}

/** Square-cornered path through the points a cable is pinned to. */
function orthoThrough(run) {
  const pts = [run.a2, ...run.via, run.b2], out = [];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    if (Math.abs(p.x - q.x) > 0.004 && Math.abs(p.z - q.z) > 0.004) {
      const c1 = { x: q.x, z: p.z }, c2 = { x: p.x, z: q.z };
      const hits = c => run.obs.filter(o => clipSeg(p, c, o.poly) || clipSeg(c, q, o.poly)).length;
      out.push(hits(c2) < hits(c1) ? c2 : c1);
    }
    if (i < pts.length - 1) out.push({ x: q.x, z: q.z });
  }
  return out;
}

function tidyCost(run, mids, routed) {
  const segs = segsOf(run, mids);
  if (!segs.length) return 0;
  let cost = 0.05 * (segs.length - 1);
  const dir = ([p, q]) => { const n = Math.hypot(q.x - p.x, q.z - p.z); return [(q.x - p.x) / n, (q.z - p.z) / n]; };
  // Setting off against the way the connector faces (or arriving that way) folds the cable back on itself.
  const fold = d => (d < -0.5 ? 0.8 : d < 0.5 ? 0.03 : 0);
  const f = dir(segs[0]), l = dir(segs[segs.length - 1]);
  cost += fold(f[0] * run.fa.x + f[1] * run.fa.z) + fold(-(l[0] * run.fb.x + l[1] * run.fb.z));
  for (const m of mids) { const [x, z] = clampToDesk(m.x, m.z, 0.008); if (Math.hypot(x - m.x, z - m.z) > 1e-3) cost += 5; }
  for (const s of segs) {
    cost += Math.hypot(s[1].x - s[0].x, s[1].z - s[0].z);
    for (const o of run.obs) if (clipSeg(s[0], s[1], o.poly)) cost += 3;
    for (const r of routed) cost += crosses(s, r) ? 0.12 : overlaps(s, r) ? 0.25 : 0;
  }
  return cost;
}

function crosses([a, b], [c, d]) {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Two lanes lying on top of each other for more than a centimetre. */
function overlaps([a, b], [c, d]) {
  for (const [u, v] of [['x', 'z'], ['z', 'x']]) {
    if (Math.abs(a[v] - b[v]) > 1e-4 || Math.abs(c[v] - d[v]) > 1e-4 || Math.abs(a[v] - c[v]) > 0.006) continue;
    return Math.min(Math.max(a[u], b[u]), Math.max(c[u], d[u])) - Math.max(Math.min(a[u], b[u]), Math.min(c[u], d[u])) > 0.01;
  }
  return false;
}

/** A polyline with its corners rounded off, as a curve that stays above `floor`. */
function roundedPath(pts, r, floor) {
  const P = pts.filter((p, i) => i === 0 || p.distanceTo(pts[i - 1]) > 1e-4);
  const out = [P[0].clone()];
  const line = (from, to) => { const n = Math.max(1, Math.round(from.distanceTo(to) / 0.006)); for (let i = 1; i <= n; i++) out.push(from.clone().lerp(to, i / n)); };
  let prev = P[0];
  for (let i = 1; i < P.length - 1; i++) {
    const c = P[i], k = Math.min(r, c.distanceTo(P[i - 1]) / 2, c.distanceTo(P[i + 1]) / 2);
    const inP = c.clone().add(P[i - 1].clone().sub(c).setLength(k)), outP = c.clone().add(P[i + 1].clone().sub(c).setLength(k));
    line(prev, inP);
    for (let j = 1; j <= 6; j++) { const t = j / 6, u = 1 - t; out.push(inP.clone().multiplyScalar(u * u).addScaledVector(c, 2 * u * t).addScaledVector(outP, t * t)); }
    prev = outP;
  }
  line(prev, P[P.length - 1]);
  for (const p of out) p.y = Math.max(floor, p.y);
  return new THREE.CatmullRomCurve3(out, false, 'catmullrom', 0.5);
}

/** Faint grid over the desk tops, shown in tidy mode. */
function buildGrid() {
  const v = [], step = GRID * 2;
  for (const d of DESKS) {
    for (let x = Math.ceil(d.minX / step) * step; x <= d.maxX + 1e-6; x += step) v.push(x, 0.0012, d.minZ, x, 0.0012, d.maxZ);
    for (let z = Math.ceil(d.minZ / step) * step; z <= d.maxZ + 1e-6; z += step) v.push(d.minX, 0.0012, z, d.maxX, 0.0012, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x4cc2ff, transparent: true, opacity: 0.16, depthWrite: false }));
}

/** Flat flex cable following a curve. */
function ribbonGeometry(curve, width) {
  const n = 64, pos = [], idx = [];
  let side = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n);
    const s = new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0));
    if (s.lengthSq() > 0.05) { s.normalize(); if (s.dot(side) < 0) s.negate(); side = s; }
    pos.push(...p.clone().addScaledVector(side, width / 2).toArray(), ...p.clone().addScaledVector(side, -width / 2).toArray());
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

let _marker;
function markerMaterial() {
  if (!_marker) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#4cc2ff'; g.lineWidth = 7; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#4cc2ff55'; g.fill();
    _marker = new THREE.CanvasTexture(c);
  }
  return new THREE.SpriteMaterial({ map: _marker, depthTest: false, transparent: true, sizeAttenuation: false, opacity: 0.45 });
}

const END_NEAR = 0.03, END_PX = 22;      // this close to its end (metres, or screen pixels when zoomed out) a cable is held by its connector
const grabGeo = new THREE.SphereGeometry(0.015, 10, 8);
const grabMat = new THREE.MeshBasicMaterial({ visible: false });
const wifiMat = new THREE.LineDashedMaterial({ color: 0x4cc2ff, dashSize: 0.02, gapSize: 0.014, transparent: true, opacity: 0.85 });
const selGeo = new THREE.TorusGeometry(1, 0.03, 6, 48);
const selMat = new THREE.MeshBasicMaterial({ color: 0x4cc2ff, transparent: true, opacity: 0.5, depthTest: false });
const pulseGeo = new THREE.SphereGeometry(0.0045, 10, 8);
const pulseMatA = new THREE.MeshBasicMaterial({ color: 0x7dffb0 });
const pulseMatB = new THREE.MeshBasicMaterial({ color: 0xffd166 });

function placeholder(type) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.06), new THREE.MeshStandardMaterial({ color: 0x556070 }));
  m.position.y = 0.01;
  const g = new THREE.Group(); g.add(m);
  g.userData = { desc: `${type} 모델을 불러오지 못했습니다`, ports: [], cables: [] };
  return g;
}

function fallbackPlug() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.006, 0.03), new THREE.MeshStandardMaterial({ color: 0x222222 }));
  m.position.z = 0.005; g.add(m);
  g.userData = { cableExit: [0, 0, 0.02], cableRadius: 0.002 };
  return g;
}
