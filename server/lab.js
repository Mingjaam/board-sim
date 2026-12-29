// The lab bench: which objects exist, what is plugged into what, and what that
// means for the running VMs. The browser only edits this description; this
// module turns each change into its real effect (boot, hot-plug, link up...).
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { BOARDS, PERIPHERALS, EXPERIMENTS, PIN_OF_LINE, FREE_PINS, DESKS, DESK_EDGES, SIZES } from './catalog.js';
import { Piper, fk, toBench, toBase, rotToBench, rot, MARKER, MARKER_R } from './piper.js';
import { BenchPhysics, initPhysics, LINK_SHAPES, FLOOR_Y } from './physics.js';
import { render as renderCamera } from './camrender.js';
import { IMAGES, VMS, ROOT, PORT_BASE, PYTHON, QEMU, QEMU_ENV, QEMU_DATA } from './config.js';
import { BoardVM, createOverlay, slotPorts, macFor } from './vm.js';
import { NetSim } from './netsim.js';
import { UsbipServer, UvcCamera } from './usbip.js';
import { cleanCustom } from './custom.js';
import { CONNECTORS } from './connectors.js';

/** Everyday names of the connector types, for error messages. */
const CONNECTOR_KO = { 'usb-a': 'USB', 'usb-c': 'USB-C', 'usb-micro-b': 'Micro USB', hdmi: 'HDMI', dp: 'DP', rj45: '랜', 'dc-barrel': '전원 잭', ac: '전원 코드', dupont: '리드선', csi: '카메라 띠선', microsd: 'SD 카드', gpio40: '40핀 헤더', can: 'CAN', audio35: '오디오', fan4: '팬 헤더', 'm2-e': 'M.2' };
const ko = t => (CONNECTOR_KO[t] ? `${CONNECTOR_KO[t]}(${t})` : t);
/**
 * Why plug `plug` of `src` cannot go into port `port` of `dst`, or null when it can. Names come from the catalog and
 * from server/connectors.js (made from the 3D models); types are compared only when both are known, the same rule
 * as the web page (web/js/bench.js _candidates): the same connector, or jumper leads on the 40-pin header.
 */
/** A position from a command: [x, y, z] of finite numbers (y may be left out), else an error. NaN would be saved as null. */
function cleanPos(pos, what = '위치') {
  // null and '' count as missing (Number() would make them 0): a NaN typed into a command arrives here as null.
  const num = v => (v === null || v === undefined || v === '' ? NaN : Number(v));
  const p = Array.isArray(pos) ? [num(pos[0]), pos[1] === undefined || pos[1] === null ? 0 : num(pos[1]), num(pos[2])] : [];
  if (p.length !== 3 || !p.every(Number.isFinite)) throw new Error(`${what}가 숫자가 아닙니다: ${JSON.stringify(pos)}`);
  return p;
}
const cleanRot = r => { if (r === undefined || r === null) return r; const n = r === '' ? NaN : Number(r); if (!Number.isFinite(n)) throw new Error(`방향이 숫자가 아닙니다: ${JSON.stringify(r)}`); return n; };

function misfit(src, plug, dst, port) {
  const sd = BOARDS[src.type] || PERIPHERALS[src.type], dd = BOARDS[dst.type] || PERIPHERALS[dst.type];
  const sc = CONNECTORS[src.type], dc = CONNECTORS[dst.type];
  const plugs = new Set([...(sd?.plugs || []), ...Object.keys(sc?.plugs || {})]);
  const board = BOARDS[dst.type] ? [...(dd.powerPorts || []), dd.bootMedia, ...(dd.usbPorts || []), ...(dd.displayPorts || []), dd.ethPort, 'gpio'] : [];
  const ports = new Set([...(dd?.ports || []), ...Object.keys(dc?.ports || {}), ...board].filter(Boolean));
  if (plugs.size && !plugs.has(plug)) return `${src.id}에는 '${plug}' 플러그가 없습니다 (있는 플러그: ${[...plugs].join(', ')})`;
  if (!plugs.size) return `${src.id}에는 꽂을 플러그가 없습니다`;
  if (!ports.size) return `${dst.id}에는 꽂을 포트가 없습니다`;
  if (!ports.has(port)) return `${dst.id}에는 '${port}' 포트가 없습니다 (있는 포트: ${[...ports].join(', ')})`;
  const a = sc?.plugs?.[plug], b = dc?.ports?.[port];
  if (a && b && a !== b && !(b === 'gpio40' && a === 'dupont')) return `${src.id}:${plug}는 ${ko(a)} 플러그라 ${dst.id}:${port}(${ko(b)} 포트)에 꽂을 수 없습니다`;
  return null;
}

const STATE_FILE = path.join(VMS, 'lab.json');
const LAYOUTS = path.join(VMS, 'layouts');
const LAN_PORTS = ['lan1', 'lan2', 'lan3', 'lan4'];
const SIZES_FILE = path.join(VMS, 'sizes.json');
// The lens of an overhead camera, in its stand's own frame: 0.62 m above the desk, out on the boom, looking straight down.
const CAM_STAND = { pos: [0, 0.62, 0.3], dir: [0, -1, 0], up: [0, 0, -1], hfov: 62 * Math.PI / 180 };
const roleOf = o => PERIPHERALS[o?.type]?.role;

export class Lab extends EventEmitter {
  constructor() {
    super();
    this.objects = {};       // id -> { id, type, pos:[x,y,z], rotY, props:{} }
    this.conns = {};         // plugKey "obj:cable" -> { obj, port }
    this.vms = new Map();    // board id -> BoardVM
    this.status = {};        // board id -> { state, msg }
    this.halted = new Set(); // boards whose OS shut itself down; stay off until power-cycled
    this.net = new NetSim();
    this.net.on('traffic', t => this.emit('traffic', t));
    this.net.on('error', e => console.error('[net]', e.message));
    this.usbip = new UsbipServer();   // virtual USB devices (webcams) that guests attach over USB/IP
    this.cameras = new Map();         // camera object id -> UvcCamera
    this.serialEnds = new Map();      // "cable:end" -> { server, sock, ready } for USB serial cables
    this.buttons = new Set();         // push-button modules currently held down
    this.history = []; this.future = [];   // undo / redo snapshots
    this.btPort = null;               // TCP port of the virtual Bluetooth radio, when it is running
    this._queue = Promise.resolve();
    this.gateways = new Map();        // router id -> { proc, ports } NAT gateway behind its WAN port
    this.accelPort = null;            // TCP port of the inference accelerator service, when it is running
    this.arms = new Map();            // robot arm object id -> Piper (its simulated controller)
    this.phys = null;                 // rigid-body world of the bench (blocks, arm links, fingers), once the engine has loaded
    this.sizes = {};                  // object type -> outer size, as reported by the browser's models
    try { this.sizes = JSON.parse(fs.readFileSync(SIZES_FILE, 'utf8')); } catch { /* none yet */ }
    initPhysics().then(() => { this.phys = new BenchPhysics(DESKS); }).catch(e => console.error('[physics]', e.message));
    this._load();
    this._armTimer = setInterval(() => this._armTick(), 20); this._armTimer.unref?.();
    setTimeout(() => this._reconcileAll(), 2500).unref?.();      // boot what is powered
    this._startBtRadio();
    this._startAccel();
  }

  // --- persistence -------------------------------------------------------
  _load() {
    try {
      const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      this.objects = s.objects || {};
      this.conns = s.conns || {};
      // Power strips keep their switch position over a restart of this server, so whatever was
      // running boots again by itself (experiments included) and the lab is alive whenever someone looks in.
      for (const o of this._routers()) this._routerDefaults(o);
      this._migratePower();
    } catch { /* first run */ }
    for (const o of Object.values(this.objects)) this._registerNet(o);
    this._syncCables();
    for (const o of Object.values(this.objects)) if (BOARDS[o.type]) this._setStatus(o.id, this._idleStatus(o.id));
  }

  // Labs saved before power strips existed: give them one and plug the adapters in,
  // so what was powered stays powered (once the strip is switched on).
  _migratePower() {
    const adapters = Object.values(this.objects).filter(o => PERIPHERALS[o.type]?.role === 'power');
    if (!adapters.length || Object.values(this.objects).some(o => PERIPHERALS[o.type]?.role === 'power-strip')) return;
    const strip = { id: 'powerstrip1', type: 'power_strip', pos: [-0.8, 0, -0.4], rotY: 0, props: { on: false } };
    this.objects[strip.id] = strip;
    adapters.slice(0, 4).forEach((a, i) => { delete a.props.on; this.conns[`${a.id}:ac`] = { obj: strip.id, port: `o${i + 1}` }; });
  }

  _save() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      fs.mkdirSync(VMS, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify({ objects: this.objects, conns: this.conns }, null, 1));
    }, 300);
  }

  snapshot() {
    const gpio = {};
    for (const [id, vm] of this.vms) if (vm.gpio) gpio[id] = { out: vm.gpio.out, dir: vm.gpio.dir };
    const pwm = {}, oled = {};
    for (const [id, vm] of this.vms) { if (vm.pwm) pwm[id] = vm.pwm; if (vm.oled) oled[id] = vm.oled; }
    return { objects: this.objects, conns: this.conns, status: this.status, gpio, pwm, oled, arms: this._armViews(), inet: this._uplinks().map(r => r.id), pcs: this.pcState(), wifi: this._cables().filter(c => c.wifi).map(c => ({ board: c.board, router: c.router })) };
  }

  // --- editing -----------------------------------------------------------
  _newId(type) {
    const base = type.replace(/[^a-z0-9]/g, '');
    // A card or USB drive taken off the desk leaves its disk in vms/<id> (undo needs it): a new one must not be given that number.
    for (let n = 1; ; n++) if (!this.objects[`${base}${n}`] && !fs.existsSync(path.join(VMS, `${base}${n}`))) return `${base}${n}`;
  }

  addObject(type, pos = [0, 0, 0], props = {}, rotY = 0) {
    if (!BOARDS[type] && !PERIPHERALS[type]) throw new Error(`알 수 없는 종류: ${type}`);
    // Everything that can refuse the new object is checked before the undo step, so a refused add leaves none.
    if (type === 'custom') props = { ...props, ...cleanCustom(props) };
    if (PERIPHERALS[type]?.role === 'bootdisk' && !BOARDS[props.image]) throw new Error('microSD에 담을 OS(보드 종류)를 지정해야 합니다');
    pos = cleanPos(pos); rotY = cleanRot(rotY);
    this._mark();
    const id = this._newId(type);
    const o = { id, type, pos, rotY: rotY || 0, props: { ...props } };
    if (roleOf(o) === 'router') this._routerDefaults(o);
    if (PERIPHERALS[type]?.role === 'power-strip') o.props.on ??= true;
    if (type === 'piper_arm') Object.assign(o, this._clampSpot(pos));
    if (type === 'block') { o.props.color ??= ['red', 'blue', 'green', 'yellow'][Object.values(this.objects).filter(x => x.type === 'block').length % 4]; o.props.size ??= 0.03; }
    if (PERIPHERALS[type]?.role === 'bootdisk') {
      const b = BOARDS[o.props.image];
      const n = Object.values(this.objects).filter(x => x.type === 'microsd' && x.props.image === o.props.image).length + 1;
      o.props.hostname = `${b.hostnamePrefix}-${n}`;
    }
    this.objects[id] = o;
    this._registerNet(o);
    if (BOARDS[type]) this._setStatus(id, this._idleStatus(id));
    this._changed();
    return o;
  }

  /** `quat`: full orientation, for paper leaning on or stuck to something. */
  moveObject(id, pos, rotY, quat) {
    const o = this.objects[id];
    if (!o) throw new Error(`없는 물체입니다: ${id}`);
    if (pos) pos = cleanPos(pos);
    rotY = cleanRot(rotY);
    this._mark(`move:${id}`);
    if (pos) o.pos = pos;
    if (rotY !== undefined) o.rotY = rotY;
    if (o.type === 'piper_arm') Object.assign(o, this._clampSpot(o.pos));
    if (roleOf(o) === 'paper') {
      delete o.props.at; delete o.props.slot; delete o.quat;          // taken out of the printer
      if (Array.isArray(quat) && quat.length === 4 && quat.every(Number.isFinite)) o.quat = quat;
    }
    this._save();
    this.emit('moved', { id, pos: o.pos, rotY: o.rotY, ...(o.quat && roleOf(o) === 'paper' ? { quat: o.quat } : {}) });
    if (roleOf(o) === 'printer') this.onPrinterMoved?.(o);
  }

  /** Move several objects as one undo step: [{ id, pos, rotY }]. */
  moveMany(list) {
    // Check the whole list first: a bad entry moves nothing and leaves no undo step.
    const moves = (list || []).map(m => ({ id: m.id, pos: m.pos ? cleanPos(m.pos, `${m.id} 위치`) : null, rotY: cleanRot(m.rotY) }));
    this._mark();
    for (const m of moves) {
      const o = this.objects[m.id];
      if (!o) continue;
      if (m.pos) o.pos = m.pos;
      if (m.rotY !== undefined) o.rotY = m.rotY;
      if (o.type === 'piper_arm') Object.assign(o, this._clampSpot(o.pos));
      this.emit('moved', { id: o.id, pos: o.pos, rotY: o.rotY });
      if (roleOf(o) === 'printer') this.onPrinterMoved?.(o);
    }
    this._save();
    return true;
  }

  setProp(id, key, value) {
    const o = this.objects[id];
    if (!o) return;
    this._mark(`prop:${id}:${key}`);
    if (o.type === 'custom' && ['name', 'desc', 'parts'].includes(key)) Object.assign(o.props, cleanCustom({ ...o.props, [key]: value }));
    else o.props[key] = value;
    if (key === 'exp' && value && BOARDS[o.type] && o.props.gui === undefined) o.props.gui = true;     // experiments show themselves on the desktop
    this._changed();
  }

  removeObject(id) {
    const o = this.objects[id];
    if (!o) return;
    this._mark();
    for (const [k, c] of Object.entries(this.conns)) {
      if (k.startsWith(id + ':') || c.obj === id) delete this.conns[k];
    }
    delete this.objects[id];
    delete this.status[id];
    // Sheets left in the tray of a printer that is taken away end up on the desk.
    if (roleOf(o) === 'printer') for (const p of Object.values(this.objects)) if (p.props.at === id) { p.pos = [p.pos[0], 0, p.pos[2]]; delete p.props.at; delete p.props.slot; }
    this.net.removeDevice(id);
    if (BOARDS[o.type]) {
      this.vms.get(id)?.kill();
      this.net.removeNic(`nic:${id}`);
      this.net.removeNic(`wl:${id}`);
    }
    this._changed();
  }

  /** Insert plug `plugKey` ("obj:cable") into `port` of object `obj`. */
  connect(plugKey, obj, port) {
    const [src, plug] = plugKey.split(':');
    if (!this.objects[src] || !this.objects[obj]) throw new Error(`없는 물체입니다: ${!this.objects[src] ? src : obj}`);
    const why = misfit(this.objects[src], plug, this.objects[obj], port);
    if (why) throw new Error(why);
    // The 40-pin header takes several jumper leads; every other port takes one plug.
    const shared = BOARDS[this.objects[obj].type] && port === 'gpio';
    for (const [k, c] of Object.entries(this.conns)) {
      if (!shared && k !== plugKey && c.obj === obj && c.port === port) throw new Error('이미 다른 플러그가 꽂혀 있습니다');
    }
    this._mark();
    this.conns[plugKey] = { obj, port };
    // LEDs and buttons each get a GPIO line of their own on that board.
    const so = this.objects[src];
    if (shared && PERIPHERALS[so.type]?.gpio) {
      const taken = new Set(this._plugsInto(obj).filter(p => p.src !== so && p.port === 'gpio').map(p => p.src.props.line));
      if (so.props.line === undefined || taken.has(so.props.line)) { let n = 0; while (taken.has(n)) n++; so.props.line = n; }
      so.props.pin = PIN_OF_LINE[so.props.line];
    }
    // Library-driven parts get header pins of their own: a servo one (PWM), an ultrasonic sensor two (trigger, echo).
    const part = PERIPHERALS[so.type]?.kind;
    if (shared && (part === 'servo_sg90' || part === 'hcsr04')) {
      const used = new Set();
      for (const p of this._plugsInto(obj)) if (p.src !== so && p.port === 'gpio') for (const n of [p.src.props.pin, ...Object.values(p.src.props.pins || {})]) used.add(n);
      const take = () => { const n = FREE_PINS.find(x => !used.has(x)); used.add(n); return n; };
      if (part === 'servo_sg90') { if (!so.props.pin || used.has(so.props.pin)) so.props.pin = take(); }
      else if (!so.props.pins || Object.values(so.props.pins).some(n => used.has(n))) { so.props.pins = { trig: FREE_PINS.slice(2).find(x => !used.has(x)) }; used.add(so.props.pins.trig); so.props.pins.echo = FREE_PINS.slice(2).find(x => !used.has(x)); }
    }
    this._changed();
  }

  disconnect(plugKey) {
    if (!this.conns[plugKey]) return;
    this._mark();
    delete this.conns[plugKey];
    this._changed();
  }

  /** Run several edits as one: one undo step, one update to the pages, one round of starting boards. */
  batch(fn) {
    this._mark();
    const mark = this._mark, before = JSON.stringify({ objects: this.objects, conns: this.conns });
    this._mark = () => {}; this._held = true;
    try { return fn(); }
    catch (e) { this.history.pop(); const s = JSON.parse(before); for (const id of Object.keys(this.objects)) if (!s.objects[id]) { delete this.objects[id]; delete this.status[id]; this.net.removeDevice(id); } this.conns = s.conns; throw e; }
    finally { this._mark = mark; this._held = false; this._changed(); }
  }

  _changed() {
    if (this._held) return;
    this._save();
    this._syncCables();
    this.emit('state');
    this._reconcileAll();
  }

  /**
   * Bluetooth: one helper process is the shared radio. Each board's controller
   * (hci0) connects to it, so boards can find and connect to each other.
   */
  _startBtRadio() {
    const py = PYTHON;
    if (!fs.existsSync(py) || !fs.existsSync(path.join(ROOT, 'tools', 'bt_radio.py'))) return;
    const port = PORT_BASE - 10;
    const p = this.bt = spawn(py, ['tools/bt_radio.py', String(port)], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', d => { if (String(d).includes('listening')) { this.btPort = port; this._reconcileAll(); } });
    p.stderr.on('data', d => console.error('[bt]', String(d).trim().split('\n').pop()));
    p.on('exit', () => { if (this.bt === p) { this.bt = null; this.btPort = null; if (!this.stopping) setTimeout(() => this._startBtRadio(), 3000); } });
    p.on('error', () => {});
  }

  /**
   * Inference accelerator: stands in for the boards' GPU / BPU. A helper process
   * on this machine runs the neural network (on its GPU when it has one) for
   * boards whose `accel` setting is on.
   */
  _startAccel() {
    if (!fs.existsSync(PYTHON) || !fs.existsSync(path.join(ROOT, 'tools', 'accel.py'))) return;
    const port = PORT_BASE - 11;
    const p = this.accel = spawn(PYTHON, ['tools/accel.py', String(port)], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', d => { const m = /listening.*\((.*)\)/.exec(String(d)); if (m) { this.accelPort = port; this.accelDevice = m[1]; this._reconcileAll(); } });
    p.stderr.on('data', d => console.error('[accel]', String(d).trim().split('\n').pop()));
    p.on('exit', () => { if (this.accel === p) { this.accel = null; this.accelPort = null; if (!this.stopping) setTimeout(() => this._startAccel(), 5000); } });
    p.on('error', () => {});
  }

  // --- undo, redo, saved layouts -----------------------------------------
  /** Remember the bench as it is now, before a change. Changes with the same tag in quick succession are one step. */
  _mark(tag) {
    const now = Date.now();
    if (tag && tag === this._lastTag && now - this._lastMark < 1500) { this._lastMark = now; return; }
    this._lastTag = tag; this._lastMark = now;
    this.history.push(JSON.stringify({ objects: this.objects, conns: this.conns }));
    if (this.history.length > 60) this.history.shift();
    this.future.length = 0;
  }
  undo() { return this._step(this.history, this.future); }
  redo() { return this._step(this.future, this.history); }
  _step(from, to) {
    const s = from.pop();
    if (!s) return false;
    to.push(JSON.stringify({ objects: this.objects, conns: this.conns }));
    this._lastTag = null;
    this._restore(JSON.parse(s));
    return true;
  }

  /** Make the bench match a saved description; boards follow (power off, boot...) as if rearranged by hand. */
  _restore(s) {
    for (const o of Object.values(this.objects)) {
      if (s.objects[o.id]?.type === o.type) continue;
      delete this.status[o.id];
      this.net.removeDevice(o.id);
      if (BOARDS[o.type]) { this.vms.get(o.id)?.kill(); this.net.removeNic(`nic:${o.id}`); this.net.removeNic(`wl:${o.id}`); }
    }
    this.objects = s.objects; this.conns = s.conns;
    for (const o of Object.values(this.objects)) {
      this._registerNet(o);
      if (BOARDS[o.type] && !this.status[o.id]) this._setStatus(o.id, this._idleStatus(o.id));
    }
    this._changed();
  }

  _layoutFile(name) {
    const n = String(name || '').trim().replace(/[\\/:*?"<>|.\x00-\x1f]/g, '').slice(0, 40);
    if (!n) throw new Error('배치 이름을 입력하세요');
    return path.join(LAYOUTS, n + '.json');
  }
  layoutList() {
    try { return fs.readdirSync(LAYOUTS).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)); } catch { return []; }
  }
  layoutSave(name) {
    fs.mkdirSync(LAYOUTS, { recursive: true });
    fs.writeFileSync(this._layoutFile(name), JSON.stringify({ objects: this.objects, conns: this.conns }, null, 1));
    return this.layoutList();
  }
  layoutLoad(name) {
    let s;
    try { s = JSON.parse(fs.readFileSync(this._layoutFile(name), 'utf8')); } catch { throw new Error(`저장된 배치가 없습니다: ${name}`); }
    this._mark();
    this._restore(s);
    return true;
  }
  layoutDelete(name) { fs.rmSync(this._layoutFile(name), { force: true }); return this.layoutList(); }

  // --- network topology --------------------------------------------------
  _routers() { return Object.values(this.objects).filter(o => roleOf(o) === 'router'); }
  _routerDefaults(o) {
    const n = this._routers().filter(r => r !== o && r.props.ssid).length;
    o.props.ssid ??= n ? `BoardLab-${n + 1}` : 'BoardLab';
    o.props.psk ??= 'boardlab1234';
  }
  _registerNet(o) {
    const role = PERIPHERALS[o.type]?.role;
    if (role === 'router') this.net.setDevice(o.id, LAN_PORTS.map(p => `sw:${o.id}:${p}`), { router: true });
    if (role === 'switch') this.net.setDevice(o.id, ['p1', 'p2', 'p3', 'p4', 'p5'].map(p => `sw:${o.id}:${p}`));
  }

  /** Network endpoint behind a port, or null if that port carries no Ethernet. */
  _endpoint(c) {
    const o = this.objects[c.obj];
    if (!o) return null;
    if (BOARDS[o.type]) return c.port === BOARDS[o.type].ethPort ? `nic:${o.id}` : null;
    const role = PERIPHERALS[o.type]?.role;
    if (role === 'switch' || (role === 'router' && c.port.startsWith('lan'))) return `sw:${o.id}:${c.port}`;
    return null;
  }

  /** Cables whose two ends are both plugged into Ethernet ports. */
  _cables() {
    const out = [];
    for (const o of Object.values(this.objects)) {
      if (PERIPHERALS[o.type]?.role !== 'eth-cable') continue;
      const a = this.conns[`${o.id}:a`], b = this.conns[`${o.id}:b`];
      const ea = a && this._endpoint(a), eb = b && this._endpoint(b);
      if (ea && eb) out.push({ id: o.id, a: ea, b: eb });
    }
    // A board whose Wi-Fi has joined a router's network is on that router's LAN, by radio.
    for (const [id, vm] of this.vms) {
      const ssid = vm.info?.wifi?.ssid;
      const r = ssid && this._routers().find(o => o.props.ssid === ssid);
      if (r && this.objects[id]) out.push({ id: `wifi:${id}`, a: `wl:${id}`, b: `sw:${r.id}:w-${id}`, wifi: true, router: r.id, board: id });
    }
    return out;
  }

  /** Routers whose WAN port is cabled to an internet socket. */
  _uplinks() {
    const isWan = c => c && roleOf(this.objects[c.obj]) === 'router' && c.port === 'wan';
    const isJack = c => c && roleOf(this.objects[c.obj]) === 'isp';
    const out = [];
    for (const o of Object.values(this.objects)) {
      if (roleOf(o) !== 'eth-cable') continue;
      const a = this.conns[`${o.id}:a`], b = this.conns[`${o.id}:b`];
      if (isWan(a) && isJack(b)) out.push(this.objects[a.obj]);
      if (isWan(b) && isJack(a)) out.push(this.objects[b.obj]);
    }
    return out;
  }

  /**
   * The internet behind a router's WAN port: a NAT gateway (QEMU's user-mode
   * network stack, run without a machine) joined to the router's LAN as
   * 192.168.<n>.254. Started when the WAN is cabled to an internet socket.
   */
  _syncUplinks() {
    const want = new Set(this._uplinks().map(r => r.id));
    let changed = false;
    for (const [id, g] of this.gateways) {
      if (want.has(id)) continue;
      g.proc.kill(); this.gateways.delete(id); this.net.removeNic(`wan:${id}`); this.net.setUplink(id, false); changed = true;
    }
    for (const id of want) {
      if (this.gateways.has(id)) continue;
      const n = this.net.setUplink(id, true);
      if (n === undefined) continue;
      const k = [...Array(8).keys()].find(i => ![...this.gateways.values()].some(g => g.k === i));
      const host = PORT_BASE - 40 - k * 2, qemu = host + 1, lo = '127.0.0.1', net = `192.168.${n}`;
      const proc = spawn(QEMU, [...QEMU_DATA, '-M', 'none', '-display', 'none', '-monitor', 'none', '-serial', 'none',
        '-netdev', `user,id=u,net=${net}.0/24,host=${net}.254,dns=${net}.253,dhcpstart=${net}.240`,
        '-netdev', `dgram,id=d,local.type=inet,local.host=${lo},local.port=${qemu},remote.type=inet,remote.host=${lo},remote.port=${host}`,
        '-netdev', 'hubport,id=h1,hubid=0,netdev=u', '-netdev', 'hubport,id=h2,hubid=0,netdev=d'], { cwd: ROOT, env: QEMU_ENV, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      proc.stderr.on('data', d => console.error(`[wan ${id}]`, String(d).trim().split('\n').pop()));
      proc.on('error', e => console.error(`[wan ${id}]`, e.message));
      proc.on('exit', () => { if (this.gateways.get(id)?.proc === proc) { this.gateways.delete(id); this.net.removeNic(`wan:${id}`); this.net.setUplink(id, false); } });
      this.gateways.set(id, { proc, k });
      this.net.addNic(`wan:${id}`, host, qemu);
      changed = true;
    }
    // Boards learn about a gateway (or its loss) when they ask for their address again.
    if (changed) for (const vm of this.vms.values()) if (vm.info) vm.agentSend({ cmd: 'sh', run: 'sleep 1; ip link set eth0 down; sleep 0.5; ip link set eth0 up; if ip -4 addr show wlan0 2>/dev/null | grep -q inet; then dhclient -r wlan0; dhclient wlan0; fi' });
  }

  _syncCables() {
    this._syncUplinks();
    const cables = this._cables();
    for (const [id] of this.gateways) cables.push({ id: `wan:${id}`, a: `wan:${id}`, b: `sw:${id}:uplink`, router: id, uplink: true });
    for (const r of this._routers()) this.net.setDevice(r.id, [...LAN_PORTS.map(p => `sw:${r.id}:${p}`), ...cables.filter(c => c.router === r.id).map(c => c.b)], { router: true });
    this.net.setCables(cables);
    for (const c of cables) {
      if (c.uplink) continue;
      if (c.wifi) {
        // Radio link: a little air time, and packet loss once the board is far from the router.
        const a = this.objects[c.board].pos, b = this.objects[c.router].pos, dist = Math.hypot(a[0] - b[0], a[2] - b[2]);
        this.net.setShaping(c.id, { latencyMs: 2, lossPct: Math.max(0, Math.round((dist - 2.5) * 8)) });
        continue;
      }
      const p = this.objects[c.id].props;
      this.net.setShaping(c.id, { latencyMs: p.latencyMs || 0, lossPct: p.lossPct || 0 });
    }
  }

  // --- what each board should be doing -----------------------------------
  _plugsInto(boardId) {
    const out = [];
    for (const [k, c] of Object.entries(this.conns)) {
      if (c.obj !== boardId) continue;
      const [src, cable] = k.split(':');
      const so = this.objects[src];
      if (so) out.push({ key: k, src: so, cable, port: c.port, role: PERIPHERALS[so.type]?.role });
    }
    return out;
  }

  _desired(boardId) {
    const o = this.objects[boardId], b = BOARDS[o.type];
    const plugs = this._plugsInto(boardId);
    const power = plugs.find(p => p.role === 'power' && p.cable !== 'ac' && b.powerPorts.includes(p.port) && this._adapterLive(p.src));
    const sd = plugs.find(p => p.role === 'bootdisk' && p.port === 'microsd');
    const usb = this._usbTree(boardId);
    const leaves = [...usb.values()];
    const cams = [...leaves.filter(p => p.role === 'usb-camera'), ...plugs.filter(p => p.role === 'csi-camera' && p.port.startsWith('csi'))].map(p => p.src.id);
    const sensors = plugs.filter(p => p.role === 'sensor' && p.port === 'gpio').map(p => p.src);
    const linkUp = this._cables().some(c => c.a === `nic:${boardId}` || c.b === `nic:${boardId}`);
    return {
      board: b, power: !!power, sd: sd?.src || null, usb, linkUp, cams, sensors,
      screens: Math.max(1, Math.min(2, this._screensOf(boardId).length)),
      cans: [...usb.keys()].sort().filter(k => usb.get(k).role === 'usb-can').map(k => usb.get(k).src.id).slice(0, 2),      // can0, can1 in port order (the board has two CAN buses)
      wifi: b.wifi || leaves.some(p => p.role === 'usb-wifi'),          // onboard radio, or a dongle
      bt: b.bluetooth || leaves.some(p => p.role === 'usb-bt'),
    };
  }

  /** Every USB device reachable from a board, keyed by port path ("2", or "2.3" behind a hub). */
  _usbTree(boardId) {
    const out = new Map();
    const walk = (objId, ports, prefix, depth) => {
      for (const [k, c] of Object.entries(this.conns)) {
        const n = c.obj === objId ? ports.indexOf(c.port) : -1;
        if (n < 0) continue;
        const [src, cable] = k.split(':');
        const so = this.objects[src], role = roleOf(so);
        if (!role || !(role.startsWith('usb-') || role === 'serial-cable')) continue;
        const at = prefix + (n + 1);
        out.set(at, { key: k, src: so, cable, port: c.port, role });
        if (role === 'usb-hub' && depth < 3) walk(so.id, PERIPHERALS[so.type].ports, at + '.', depth + 1);
      }
    };
    walk(boardId, BOARDS[this.objects[boardId].type].usbPorts, '', 0);
    return out;
  }

  /** Monitors on a board's video outputs, in output order: its own display ports first, then USB display adapters. */
  _screensOf(boardId) {
    const b = BOARDS[this.objects[boardId].type], out = [];
    const mons = Object.entries(this.conns).filter(([k]) => roleOf(this.objects[k.split(':')[0]]) === 'display');
    for (const port of b.displayPorts) for (const [k, c] of mons) if (c.obj === boardId && c.port === port) out.push(k.split(':')[0]);
    for (const [k, c] of mons) if (roleOf(this.objects[c.obj]) === 'usb-display' && this._boardOf(c.obj)?.id === boardId) out.push(k.split(':')[0]);
    return out;
  }

  /** Board an object is (directly, or through USB hubs) plugged into. */
  _boardOf(objId, depth = 0) {
    for (const [k, c] of Object.entries(this.conns)) {
      if (!k.startsWith(objId + ':') || k.endsWith(':ac')) continue;
      const host = this.objects[c.obj];
      if (!host) continue;
      if (BOARDS[host.type]) return host;
      if (roleOf(host) === 'usb-hub' && depth < 4) { const b = this._boardOf(host.id, depth + 1); if (b) return b; }
    }
    return null;
  }

  /** An adapter delivers power only if it is in a socket of a strip that is switched on. */
  _adapterLive(adapter) {
    const ac = this.conns[`${adapter.id}:ac`];
    const strip = ac && this.objects[ac.obj];
    return !!strip && PERIPHERALS[strip.type]?.role === 'power-strip' && strip.props.on !== false;
  }

  /** Why a board has no power, in the user's terms. */
  _powerProblem(boardId) {
    const b = BOARDS[this.objects[boardId].type];
    const p = this._plugsInto(boardId).find(x => x.role === 'power' && x.cable !== 'ac' && b.powerPorts.includes(x.port));
    if (!p) return ['전원 어댑터가 보드에 꽂혀 있지 않습니다', '전원 어댑터 없음'];
    const ac = this.conns[`${p.src.id}:ac`];
    if (!ac) return ['전원 어댑터가 멀티탭에 꽂혀 있지 않습니다', '어댑터가 멀티탭에 안 꽂힘'];
    return ['멀티탭 스위치가 꺼져 있습니다', '멀티탭 꺼짐'];
  }

  _idleStatus(boardId) {
    const d = this._desired(boardId);
    // `why`: short labels of everything still missing, shown above the board.
    const why = [];
    if (!d.power) why.push(this._powerProblem(boardId)[1]);
    if (!d.sd) why.push('microSD 없음');
    if (!d.power) return { state: 'off', msg: this._powerProblem(boardId)[0], why };
    if (!d.sd) return { state: 'nosd', msg: '전원은 들어왔지만 microSD 카드가 없어 부팅할 수 없습니다', why };
    return { state: 'off', msg: '' };
  }

  _setStatus(id, s) {
    const prev = this.status[id];
    const vm = this.vms.get(id);
    const next = { ...s, ssh: vm ? vm.ports.ssh : null, mac: macFor(id, 'eth') };
    if (JSON.stringify(prev) === JSON.stringify(next)) return;
    this.status[id] = next;
    this.emit('status', id, next);
  }

  _reconcileAll() {
    // Serialise: plug events can arrive faster than QEMU answers.
    this._queue = this._queue.then(async () => {
      for (const o of Object.values(this.objects)) {
        if (!BOARDS[o.type]) continue;
        try { await this._reconcile(o.id); }
        catch (e) { console.error(`[${o.id}]`, e.message); this._setStatus(o.id, { state: 'error', msg: e.message }); }
      }
    });
    return this._queue;
  }

  async _reconcile(id) {
    if (!this.objects[id]) return;
    const d = this._desired(id);
    let vm = this.vms.get(id);
    const shouldRun = d.power && d.sd;

    if (vm?.proc && (!shouldRun || vm.sdId !== d.sd.id)) {
      vm.kill();
      await vm.waitExit();
      vm = null;
    }
    if (!shouldRun) { this.halted.delete(id); this._setStatus(id, this._idleStatus(id)); return; }
    if (this.halted.has(id) && !vm?.proc) return;

    if (!vm?.proc) {
      if (d.sd.props.image !== this.objects[id].type) {
        this._setStatus(id, { state: 'error', msg: `이 microSD에는 ${BOARDS[d.sd.props.image]?.short || '다른 보드'}용 OS가 들어 있어 이 보드에서 부팅되지 않습니다` });
        return;
      }
      const golden = path.join(IMAGES, d.board.golden);
      if (!fs.existsSync(golden)) {
        this._setStatus(id, { state: 'error', msg: `${d.board.short} OS 이미지가 아직 준비되지 않았습니다 (node server/provision.js ${this.objects[id].type})` });
        return;
      }
      const disk = path.join(VMS, d.sd.id, 'disk.qcow2');
      if (!fs.existsSync(disk)) createOverlay(disk, golden);
      const slot = this._freeSlot();
      vm = new BoardVM({
        id, slot, board: d.board, disk,
        serialTag: `boardsim;sd=${d.sd.id};host=${d.sd.props.hostname}`,
        memMB: this.objects[id].props.memMB,
      });
      vm.sdId = d.sd.id;
      this.vms.set(id, vm);
      this.net.addNic(`nic:${id}`, vm.ports.ethHost, vm.ports.ethQemu);
      this.net.addNic(`wl:${id}`, vm.ports.wlanHost, vm.ports.wlanQemu);
      vm.on('state', st => {
        if (st === 'off') return;
        if (st === 'running') this.stuck?.delete(id);
        this._setStatus(id, { state: st, msg: st === 'running' ? '' : 'OS 부팅 중' });
      });
      vm.on('serial', data => this.emit('serial', id, data));
      vm.on('stuck', () => {
        // Power-cycle a board whose boot froze; give up after two tries in a row.
        this.stuck ??= new Map();
        const n = (this.stuck.get(id) || 0) + 1;
        this.stuck.set(id, n);
        console.error(`[${id}] boot made no progress for 2 minutes (try ${n})`);
        vm.kill();
        if (n <= 2) vm.once('exit', () => setTimeout(() => this._reconcileAll(), 1000));
      });
      vm.on('agent', msg => {
        if (msg.t === 'gpio') { vm.gpio = msg; this.emit('gpio', id, msg); return; }
        if (msg.t === 'pwm') { vm.pwm = msg.pins; this.emit('pwm', id, msg.pins); return; }
        if (msg.t === 'oled') { vm.oled = msg.fb; this.emit('oled', id, msg.fb); return; }
        if (msg.t === 'can') { this._armFrames(vm, msg); return; }
        if (msg.t === 'arm-req') { this._armRequest(vm, msg); return; }
        if (msg.t !== 'info') { if (msg.t === 'log') console.error(`[${id}] agent:`, msg.msg); return; }
        const was = vm.info?.wifi?.ssid;
        vm.info = msg; this.emit('info', id, msg); this._attachCameras(vm);
        if (was !== msg.wifi?.ssid) { this._syncCables(); this.emit('state'); }      // joined or left a Wi-Fi network
        if (this.objects[id]) this._pushConfig(vm, this._desired(id));
        // The desktop is asked for but this SD card does not have it yet: install it (ten minutes or so), once per boot.
        if (this.objects[id]?.props.gui && msg.guiAvailable === false && !vm.guiInstall) {
          vm.guiInstall = true;
          const mode = this.objects[id].props.exp === 'yolo' ? 'full' : 'lite';
          vm.agentSend({ cmd: 'sh', run: `curl -fsS http://10.0.2.2:8088/guest/gui-setup.sh -o /run/gui-setup.sh && bash /run/gui-setup.sh ${mode} > /var/log/boardlab-gui.log 2>&1` });
        }
        // A restarted agent took its experiment down with it: start it again.
        if (msg.started !== vm.agentStarted) { if (vm.agentStarted !== undefined) vm.expKey = null; vm.agentStarted = msg.started; }
        this._runExperiment(vm);
      });
      vm.on('exit', (code, err) => {
        if (this.vms.get(id) === vm) this.vms.delete(id);
        for (const cid of vm.cams || []) this._dropCamera(cid);
        if (this.objects[id]) {
          const idle = this._idleStatus(id);
          // The guest shut itself down (or QEMU died) while power is still applied.
          if (idle.state === 'off' && !idle.msg && !vm.killed) {
            this.halted.add(id);
            idle.state = 'halted';
            idle.msg = err?.trim() ? `정지됨: ${err.trim().split('\n').pop()}` : '시스템이 종료되었습니다. 전원 버튼을 누르거나 전원을 다시 꽂으면 부팅합니다';
          }
          this._setStatus(id, idle);
        }
        this.emit('vm-exit', id);
      });
      this._setStatus(id, { state: 'starting', msg: '전원 인가' });
      await vm.start();
    }

    // Hot-plug state follows the bench.
    await vm.setLink('nic-eth', d.linkUp);
    vm.usbKey ??= new Map(); vm.usbUndo ??= new Map();
    // Unplug devices behind a hub before the hub; plug hubs in before what hangs off them.
    for (const port of [...vm.usb.keys()].sort((a, b) => b.length - a.length)) {
      const want = d.usb.get(port);
      if (want && vm.usbKey.get(port) === want.key) continue;
      await vm.usbDetach(port);
      await vm.usbUndo.get(port)?.().catch(() => {});
      vm.usbUndo.delete(port);
    }
    for (const [port, p] of [...d.usb].sort((a, b) => a[0].length - b[0].length)) {
      if (vm.usb.has(port)) continue;
      if (port.includes('.') && !vm.usb.has(port.slice(0, port.lastIndexOf('.')))) continue;
      const dev = await this._usbDevice(vm, p);
      if (!dev) continue;
      await vm.usbAttach(port, dev.driver, dev.props);
      vm.usbKey.set(port, p.key);
      if (dev.undo) vm.usbUndo.set(port, dev.undo);
    }
    vm.roles = new Set([...d.usb.values()].map(p => p.role));

    // Webcams are not QEMU devices: the guest attaches them over USB/IP.
    const cams = d.cams;
    vm.cams ??= new Set();
    for (const cid of [...vm.cams]) if (!cams.includes(cid)) { this._dropCamera(cid); vm.cams.delete(cid); }
    for (const cid of cams) {
      vm.cams.add(cid);
      if (!this.cameras.has(cid)) {
        const used = new Set([...this.cameras.values()].map(c => c.busid));
        let n = 1; while (used.has(`1-${n}`)) n++;
        const cam = new UvcCamera(`1-${n}`, cid);
        cam.on('mode', m => this.emit('camera-mode', cid, m));
        this.cameras.set(cid, cam);
        this.usbip.add(cam);
      }
    }
    this._attachCameras(vm);
    vm.cans = d.cans;
    this._pushConfig(vm, d);
    this._runExperiment(vm);
  }

  /** Tell the board's OS which simulated hardware it has (radio, header modules). */
  _pushConfig(vm, d) {
    if (!vm.info) return;
    const id = vm.id;
    const cfg = JSON.stringify({
      can: d.cans.length,                          // USB-CAN adapters: can0 ... on the board
      gui: !!this.objects[id]?.props.gui,          // desktop session on the board's display, or the text console
      screens: d.screens,                          // monitors on its video outputs: the desktop spans two when there are two
      accel: this.objects[id]?.props.accel && this.accelPort ? { port: this.accelPort, name: BOARDS[this.objects[id].type].accelName } : null,
      wifi: d.wifi ? { mac: macFor(id, 'wlan'), aps: this._routers().map(r => ({ ssid: r.props.ssid, psk: r.props.psk || '' })) } : null,
      bt: d.bt && this.btPort ? { addr: macFor(id, 'bt'), port: this.btPort } : null,
      sensors: d.sensors.map(s => {
        const p = PERIPHERALS[s.type], v = s.props;
        // To the board every output module is an LED and every input module a button: one GPIO line each.
        return { id: s.id, kind: p.gpio === 'out' ? 'led' : p.gpio === 'in' ? 'button' : p.kind, part: p.kind, addr: p.addr, line: v.line, pin: v.pin ?? (v.line !== undefined ? PIN_OF_LINE[v.line] : undefined), pins: v.pins, down: this.buttons.has(s.id), v: { temp: v.temp ?? 24.5, hum: v.hum ?? 45, pres: v.pres ?? 1013.2, tilt: v.tilt ?? 0, dist: v.dist ?? 30 } };
      }),
    });
    const stale = vm.info.cfgv !== vm.cfgV && Date.now() - (vm.cfgAt || 0) > 10000;     // agent restarted, or the message was lost
    if (cfg === vm.cfg && !stale) return;
    vm.cfg = cfg; vm.cfgV = (vm.cfgV || 0) + 1; vm.cfgAt = Date.now();
    vm.agentSend({ cmd: 'config', v: vm.cfgV, ...JSON.parse(cfg) });
  }

  // --- experiments -----------------------------------------------------------
  /**
   * Start the experiment a board is set to run (its `exp` setting), once per
   * boot and again whenever the setting or the wiring it depends on changes.
   */
  _runExperiment(vm) {
    const o = this.objects[vm.id];
    if (!o || !vm.info) return;
    const exp = EXPERIMENTS[o.props.exp] ? o.props.exp : '';
    let args = '';
    if (exp === 'circuit') {
      // Which GPIO line each module on the header got.
      args = this._plugsInto(vm.id).filter(p => p.port === 'gpio' && PERIPHERALS[p.src.type]?.gpio).map(p => `${PERIPHERALS[p.src.type].kind}=${p.src.props.line}`).sort().join(' ');
    } else if (exp === 'robot') {
      // Header pins of the ultrasonic sensor and the servo wired to this board.
      for (const p of this._plugsInto(vm.id)) {
        const part = PERIPHERALS[p.src.type]?.kind;
        if (p.port === 'gpio' && part === 'hcsr04' && p.src.props.pins) args += `trig=${p.src.props.pins.trig} echo=${p.src.props.pins.echo} `;
        if (p.port === 'gpio' && part === 'servo_sg90' && p.src.props.pin) args += `servo=${p.src.props.pin} `;
      }
      args = args.trim();
    } else if (exp === 'net-client') args = String(o.props.expPeer || '').replace(/[^a-zA-Z0-9.-]/g, '');
    const gui = o.props.gui ? 1 : 0, screens = this._screensOf(vm.id).length >= 2 ? 2 : 1;
    const key = `${exp}|${args}|${gui}|${screens}`;
    if (vm.expKey === key || (!exp && vm.expKey === undefined)) { vm.expKey ??= key; return; }
    vm.expKey = key;
    // (its windows on the desktop are started in sessions of their own and carry this name on their command lines)
    const stop = "[ -f /run/exp.pid ] && pkill -g $(cat /run/exp.pid) 2>/dev/null; rm -f /run/exp.pid /run/exp.rc; pkill -f '[E]XPWIN'";
    if (!exp) { vm.agentSend({ cmd: 'sh', run: `${stop}; printf '\\033[2J\\033[H' > /dev/tty1` }); return; }
    const base = 'http://10.0.2.2:8088/guest/exp';
    vm.agentSend({ cmd: 'sh', run: `${stop}; curl -fsS ${base}/common.sh -o /run/exp-common.sh && curl -fsS ${base}/${exp}.sh -o /run/exp.sh && EXP_ARGS='${args}' EXP_GUI=${gui} EXP_SCREENS=${screens} setsid bash -c 'echo $$ > /run/exp.pid; bash /run/exp.sh; echo $? > /run/exp.rc' >> /var/log/boardlab-exp.log 2>&1 &` });      // exp.rc: how it ended, for the card
  }

  // --- robot arms ------------------------------------------------------------
  /** Where an arm ends up when put at `pos`: on the nearest free desk edge, facing the desk. */
  _clampSpot(pos) {
    let best = null;
    for (const [x0, z0, x1, z1, nx, nz] of DESK_EDGES) {
      const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len;
      const t = Math.min(len - 0.12, Math.max(0.12, (pos[0] - x0) * ux + (pos[2] - z0) * uz));
      const ex = x0 + ux * t, ez = z0 + uz * t, d = Math.hypot(pos[0] - ex, pos[2] - ez);
      if (!best || d < best.d) best = { d, pos: [ex + nx * 0.085, 0, ez + nz * 0.085], rotY: Math.atan2(nx, nz) };
    }
    return { pos: best.pos, rotY: best.rotY };
  }

  _armOn(o) { return this._adapterLive(o); }
  /**
   * The arm whose USB-CAN adapter a given arm's bus ends at. An arm whose `bus` setting names
   * another arm has its CAN lines joined to that arm's (one bus, as in a master-slave pair).
   */
  _busRoot(o, depth = 0) {
    const up = o.props.bus && this.objects[o.props.bus];
    return up && up !== o && up.type === 'piper_arm' && depth < 4 ? this._busRoot(up, depth + 1) : o;
  }
  /** Board (and CAN interface number there) an arm's bus reaches. */
  _armHost(o) {
    const root = this._busRoot(o), b = this._boardOf(root.id), vm = b && this.vms.get(b.id);
    const n = vm?.cans ? vm.cans.indexOf(root.id) : -1;
    return vm && n >= 0 && vm.info ? { vm, n } : null;
  }

  _armViews() {
    const out = {};
    for (const [id, a] of this.arms) { const o = this.objects[id]; if (o) out[id] = { ...a.view(), on: this._armOn(o), link: !!this._armHost(o) }; }
    return out;
  }

  /** How an object takes part in the physics: a loose block, something solid standing on the desk, or nothing. */
  _shapeOf(o) {
    if (o.type === 'block') return { kind: 'block', size: o.props.size || 0.03 };
    if (o.type === 'drop_zone') return { kind: 'static', size: [0.09, 0.003, 0.09] };
    if (o.type === 'piper_arm') return { kind: 'static', size: [0.11, 0.07, 0.11], soft: true };       // its base; the arm itself is handled by its own model
    if (o.type === 'cam_stand') return { kind: 'static', size: [0.05, 0.64, 0.05] };                   // the pole
    const role = roleOf(o);
    if (o.type === 'custom') return o.props.box ? { kind: 'static', size: o.props.box } : null;
    if (!BOARDS[o.type] && (!role || ['paper', 'bootdisk', 'usb-storage', 'usb-wifi', 'usb-bt', 'eth-cable', 'serial-cable', 'isp'].includes(role))) return null;
    const size = this.sizes[o.type] || SIZES[o.type];
    return size ? { kind: 'static', size } : null;
  }

  /** The browser reports how big the models it built are: { type: [x, y, z] }. */
  setSizes(sizes) {
    let changed = false;
    for (const [type, s] of Object.entries(sizes || {})) {
      if (!(BOARDS[type] || PERIPHERALS[type]) || type === 'custom' || type === 'paper' || !Array.isArray(s) || s.length !== 3 || !s.every(v => v > 0 && v < 3)) continue;
      const r = s.map(v => +(+v).toFixed(4));
      if (JSON.stringify(this.sizes[type]) !== JSON.stringify(r)) { this.sizes[type] = r; changed = true; }
    }
    if (changed) fs.writeFile(SIZES_FILE, JSON.stringify(this.sizes), () => {});
  }

  _armTick() {
    if (!this.phys) return;
    const now = Date.now(), dt = Math.min(0.1, (now - (this._armAt || now)) / 1000);
    this._armAt = now; this._armN = (this._armN || 0) + 1;
    const all = Object.values(this.objects), armObjs = all.filter(o => o.type === 'piper_arm');
    // Arms exist exactly as long as their objects do.
    for (const o of armObjs) if (!this.arms.has(o.id)) this.arms.set(o.id, new Piper(o.id));
    for (const id of [...this.arms.keys()]) if (!this.objects[id]) { this.phys.detach(id); this.arms.delete(id); }
    if (!armObjs.length && !all.some(o => o.type === 'block')) return;

    this.phys.sync(this.objects, o => this._shapeOf(o));
    const hosts = new Map(), roots = new Map();
    for (const o of armObjs) {
      const arm = this.arms.get(o.id);
      this.phys.attach(o.id, o, arm);
      const on = this._armOn(o), host = on ? this._armHost(o) : null;
      if (on !== arm.on || !!host !== arm.link) arm.dirty = true;
      if (!on && arm.on !== false) arm.powerOff();        // power lost: the motors let go and the arm sinks under its own weight
      arm.on = on; arm.link = !!host;
      hosts.set(o.id, host); roots.set(o.id, this._busRoot(o).id);
      if (arm.hand && now - arm.handAt > 500) { arm.hand = null; arm.dirty = true; }       // the hand let go
    }
    this.phys.step(dt);

    // CAN: what an arm sends reaches the board on its bus and every other arm on that bus.
    for (const o of armObjs) {
      const arm = this.arms.get(o.id);
      if (arm.on) {
        const fb = arm.feedback(), host = hosts.get(o.id);
        if (host) host.vm.agentSend({ cmd: 'can', n: host.n, f: fb.toString('hex') });
        for (const p of armObjs) {
          const peer = this.arms.get(p.id);
          if (p === o || !peer.on || roots.get(p.id) !== roots.get(o.id)) continue;
          for (let i = 0; i + 10 <= fb.length; i += 10) { const id = fb.readUInt16BE(i); if ((id >= 0x150 && id <= 0x17F) || id === 0x471) peer.onFrame(id, fb.subarray(i + 2, i + 10)); }
        }
      }
      if (arm.dirty && this._armN % 2 === 0) { arm.dirty = false; this.emit('arm', o.id, { ...arm.view(), on: arm.on, link: arm.link, hand: !!arm.hand }); }
    }
    // Blocks that moved: tell the browsers now, write the bench file once they lie still.
    const moved = this.phys.moved(this.objects);
    if (moved.length) { this.emit('phys', moved); this._physAt = now; }
    else if (this._physAt && now - this._physAt > 1500) { this._physAt = 0; this._save(); }
    this._camTick(now);
  }

  /** Run one of the arm programs on the board the arm is wired to (what the buttons on its card do). */
  async armRun(id, action) {
    const o = this.objects[id];
    if (!o || o.type !== 'piper_arm') throw new Error('로봇팔이 아닙니다');
    if (!this._armOn(o)) throw new Error('로봇팔 전원 코드가 켜진 멀티탭에 꽂혀 있지 않습니다');
    const host = this._armHost(o);
    if (!host) throw new Error('로봇팔의 CAN-USB 케이블이 켜진 보드에 꽂혀 있지 않습니다');
    const can = `--can can${host.n}`;
    const cmds = {
      install: ['curl -fsS http://10.0.2.2:8088/guest/piper/setup.sh | bash 2>&1 | tail -4', 900],
      status: [`piper-ctl ${can} status`, 40],
      home: [`piper-ctl ${can} home`, 60],
      disable: [`piper-ctl ${can} disable`, 30],
      teach: [`piper-ctl ${can} teach`, 30],
      look: [`piper-pick ${can} look 2>&1 | tail -8`, 90],
      calib: [`piper-pick ${can} calibrate 2>&1 | tail -4`, 400],
      expert: [`piper-pick ${can} expert 1 2>&1 | tail -3`, 240],
      run: [`piper-pick ${can} run 1 2>&1 | tail -3`, 240],
    };
    const c = cmds[action];
    if (!c) throw new Error('알 수 없는 동작');
    const r = await this.exec(host.vm.id, c[0], c[1]);
    if (/not found/.test(r.out) && action !== 'install') throw new Error('보드에 로봇팔 프로그램이 없습니다. 먼저 "프로그램 설치"를 누르세요');
    return { code: r.code, out: r.out.trim().split('\n').slice(-8).join('\n'), board: host.vm.id };
  }

  /** A person takes hold of the gripper and pulls it toward `point` (bench coordinates); null lets go. */
  armHand(id, point) {
    const o = this.objects[id], arm = this.arms.get(id);
    if (!o || !arm) return false;
    if (!Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite)) { arm.hand = null; arm.dirty = true; return true; }
    arm.hand = { p: toBase(o, point) }; arm.handAt = Date.now(); arm.dirty = true;
    return true;
  }

  /** Command frames a board wrote to one of its CAN interfaces: every powered arm on that bus hears them. */
  _armFrames(vm, msg) {
    const root = vm.cans?.[msg.n];
    if (!root) return;
    const buf = Buffer.from(msg.f || '', 'hex');
    for (const [id, arm] of this.arms) {
      const o = this.objects[id];
      if (!o || !arm.on || this._busRoot(o).id !== root) continue;
      for (let i = 0; i + 10 <= buf.length; i += 10) arm.onFrame(buf.readUInt16BE(i), buf.subarray(i + 2, i + 10));
    }
  }

  /** A program on the board asks for the blocks to be put somewhere else (as a person would between tries). */
  _armRequest(vm, msg) {
    const id = vm.cans?.[msg.n ?? 0], o = this.objects[id], arm = this.arms.get(id), req = msg.req || {};
    if (!o || req.op !== 'shuffle') return;
    const props = Object.values(this.objects).filter(x => PERIPHERALS[x.type]?.role === 'prop');
    const mine = props.filter(x => x.type === 'block' && (Math.hypot(x.pos[0] - o.pos[0], x.pos[2] - o.pos[2]) < 0.9 || (x.pos[1] || 0) < -0.1) && (!req.id || x.id === req.id) && (!req.color || x.props.color === req.color) && arm?.held !== x.id);
    const rMin = Math.max(0.15, +req.rmin || 0.2), rMax = Math.min(0.5, +req.rmax || 0.4), spread = Math.min(1.4, +req.spread || 1.0);
    for (const b of mine) {
      for (let tries = 0; tries < 80; tries++) {
        const r = rMin + Math.random() * (rMax - rMin), a = (Math.random() - 0.5) * 2 * spread;
        const w = toBench(o, [r * Math.cos(a), r * Math.sin(a), 0]);
        if (!DESKS.some(d => w[0] > d.minX + 0.04 && w[0] < d.maxX - 0.04 && w[2] > d.minZ + 0.04 && w[2] < d.maxZ - 0.04)) continue;
        if (props.some(x => x !== b && Math.hypot(x.pos[0] - w[0], x.pos[2] - w[2]) < (x.type === 'drop_zone' ? 0.11 : 0.07))) continue;
        b.pos = [+w[0].toFixed(4), 0, +w[2].toFixed(4)]; b.rotY = +(Math.random() * Math.PI / 2).toFixed(3); delete b.quat;
        this.emit('moved', { id: b.id, pos: b.pos, rotY: b.rotY });
        break;
      }
    }
    this._save();
  }

  // --- cameras drawn by the server ------------------------------------------------
  /** Everything a bench camera can see, as boxes and flat patches (see camrender.js). */
  _camScene() {
    const rects = DESKS.map(d => ({ y: 0, cx: (d.minX + d.maxX) / 2, cz: (d.minZ + d.maxZ) / 2, hx: (d.maxX - d.minX) / 2, hz: (d.maxZ - d.minZ) / 2, yaw: 0, color: [196, 158, 112], tex: 'wood' }));
    const boxes = [], discs = [];
    const Ry = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
    const ofQuat = ([x, y, z, w]) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
    const COLORS = { red: [217, 66, 58], blue: [47, 111, 208], green: [58, 154, 76], yellow: [232, 181, 34] };
    for (const o of Object.values(this.objects)) {
      const y = o.pos[1] || 0;
      if (o.type === 'drop_zone') rects.push({ y: y + 0.003, cx: o.pos[0], cz: o.pos[2], hx: 0.045, hz: 0.045, yaw: o.rotY || 0, color: [243, 241, 234], tex: 'zone' });
      else if (o.type === 'block') { const s = (o.props.size || 0.03) / 2; boxes.push({ c: [o.pos[0], y + s, o.pos[2]], h: [s, s, s], R: o.quat ? ofQuat(o.quat) : Ry(o.rotY || 0), color: COLORS[o.props.color] || COLORS.red }); }
      else if (o.type === 'piper_arm') {
        const arm = this.arms.get(o.id);
        if (!arm) continue;
        const dark = [38, 40, 46], F = fk(arm.q, true);
        boxes.push({ c: [o.pos[0], 0.065, o.pos[2]], h: [0.052, 0.065, 0.052], R: Ry(o.rotY || 0), color: dark });
        for (const s of LINK_SHAPES) {
          const k = s[0], R = rotToBench(o, F[k].R), c = toBench(o, rot(F[k].R, s[2]).map((v, i) => v + F[k].p[i]));
          const h = s[1] === 'box' ? s[3] : s[1] === 'ball' ? [s[3], s[3], s[3]] : !s[5] ? [s[4], s[3] + s[4], s[4]] : s[5].z ? [s[3] + s[4], s[4], s[4]] : [s[4], s[4], s[3] + s[4]];
          boxes.push({ c, h, R, color: dark });
        }
        const R6 = rotToBench(o, F[5].R), at = l => toBench(o, rot(F[5].R, l).map((v, i) => v + F[5].p[i]));
        for (const sg of [-1, 1]) boxes.push({ c: at([0, sg * (arm.g / 2 + 0.004), 0.111]), h: [0.009, 0.004, 0.036], R: R6, color: [168, 173, 180] });
        // The green dot on the gripper, which the camera calibration looks for.
        discs.push({ c: at([MARKER[0] - 0.0006, MARKER[1], MARKER[2]]), n: [-R6[0], -R6[3], -R6[6]], r: MARKER_R, color: [30, 235, 90], flat: true });
      } else if (o.type !== 'cam_stand') {
        const sh = this._shapeOf(o);
        if (sh?.kind === 'static') boxes.push({ c: [o.pos[0], y + sh.size[1] / 2, o.pos[2]], h: sh.size.map(v => v / 2), R: Ry(o.rotY || 0), color: BOARDS[o.type] ? [34, 96, 62] : [74, 77, 84] });
      }
    }
    return { rects, boxes, discs, floorY: FLOOR_Y };
  }

  /** What a server-drawn camera sees right now, as a JPEG (base64), whether or not a board is reading it. */
  camShot(cid, w = 640, h = 480) {
    const o = this.objects[cid];
    if (!o || PERIPHERALS[o.type]?.view !== 'server') throw new Error('서버가 그리는 카메라가 아닙니다');
    const c = Math.cos(o.rotY || 0), s = Math.sin(o.rotY || 0), L = CAM_STAND, wv = l => [l[0] * c + l[2] * s, l[1], -l[0] * s + l[2] * c];
    return { jpeg: Buffer.from(renderCamera({ pos: wv(L.pos).map((v, i) => v + o.pos[i]), dir: wv(L.dir), up: wv(L.up), hfov: L.hfov }, this._camScene(), w, h)).toString('base64') };
  }

  /** Send a fresh picture to every server-drawn camera a board is reading from. */
  _camTick(now) {
    if (now - (this._camAt || 0) < 125) return;        // 8 pictures a second, like a camera the browser draws (one costs about 20 ms here)
    this._camAt = now;
    let scene = null, sig = null;
    for (const [cid, cam] of this.cameras) {
      const o = this.objects[cid];
      if (!o || PERIPHERALS[o.type]?.view !== 'server' || !cam.streaming) continue;
      scene ??= this._camScene(); sig ??= JSON.stringify(scene);
      const m = cam.mode(), key = `${m.w}x${m.h}|${o.pos}|${o.rotY}|${sig}`;
      // Nothing moved: the last picture is still right (send it again now and then so the stream never stalls).
      if (cam.viewKey === key && cam.viewJpeg) { if (now - cam.viewAt > 400) { cam.viewAt = now; cam.pushFrame(cam.viewJpeg); } continue; }
      const c = Math.cos(o.rotY || 0), s = Math.sin(o.rotY || 0), L = CAM_STAND;
      const w = l => [l[0] * c + l[2] * s, l[1], -l[0] * s + l[2] * c];
      scene.seed = now & 0xffff;
      cam.viewJpeg = renderCamera({ pos: w(L.pos).map((v, i) => v + o.pos[i]), dir: w(L.dir), up: w(L.up), hfov: L.hfov }, scene, m.w, m.h);
      cam.viewKey = key; cam.viewAt = now;
      cam.pushFrame(cam.viewJpeg);
    }
  }

  // --- workstation PC ------------------------------------------------------
  _pcs() { return Object.values(this.objects).filter(o => roleOf(o) === 'pc'); }
  _pcOn(pc) {
    const ac = this.conns[`${pc.id}:ac`], strip = ac && this.objects[ac.obj];
    return !!strip && roleOf(strip) === 'power-strip' && strip.props.on !== false;
  }

  /**
   * Boards a PC can reach over the bench network: follow its LAN cable through
   * switches, routers and Wi-Fi links. Returns [{ board, iface }].
   */
  _pcReach(pcId) {
    const ends = c => { const o = this.objects[c.obj]; return roleOf(o) === 'pc' ? (c.port === 'eth' ? `pc:${o.id}` : null) : this._endpoint(c); };
    const adj = new Map();
    const link = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, new Set()); adj.get(x).add(y); } };
    for (const o of Object.values(this.objects)) {
      if (roleOf(o) !== 'eth-cable') continue;
      const a = this.conns[`${o.id}:a`], b = this.conns[`${o.id}:b`], ea = a && ends(a), eb = b && ends(b);
      if (ea && eb) link(ea, eb);
    }
    for (const c of this._cables()) if (c.wifi) link(c.a, c.b);
    const seen = new Set([`pc:${pcId}`]), todo = [`pc:${pcId}`], out = [];
    while (todo.length) {
      const ep = todo.pop();
      const next = [...(adj.get(ep) || [])];
      // Every port of a switch or router leads to all its other ports.
      const m = /^sw:([^:]+):/.exec(ep);
      if (m) for (const k of adj.keys()) if (k.startsWith(`sw:${m[1]}:`)) next.push(k);
      for (const n of next) {
        if (seen.has(n)) continue;
        seen.add(n); todo.push(n);
        const b = /^(nic|wl):(.+)$/.exec(n);
        if (b && this.objects[b[2]]) out.push({ board: b[2], iface: b[1] === 'nic' ? 'eth0' : 'wlan0' });
      }
    }
    // One entry per board, the wired path first.
    return out.filter(r => r.iface === 'eth0' || !out.some(x => x.board === r.board && x.iface === 'eth0'));
  }

  /** What each PC is connected to, for the UI: power, reachable boards, serial cables. */
  pcState() {
    const out = {};
    for (const pc of this._pcs()) {
      const serial = [];
      for (const [k, c] of Object.entries(this.conns)) {
        if (c.obj !== pc.id) continue;
        const [src, end] = k.split(':');
        if (roleOf(this.objects[src]) !== 'serial-cable') continue;
        const far = this.conns[`${src}:${end === 'a' ? 'b' : 'a'}`];
        serial.push({ cable: src, end, board: far && BOARDS[this.objects[far.obj]?.type] ? far.obj : null });
      }
      out[pc.id] = { on: this._pcOn(pc), boards: this._pcReach(pc.id), serial };
    }
    return out;
  }

  /** SSH endpoint of a board for a PC that can reach it over the bench network. */
  pcSshTarget(pcId, boardId) {
    const pc = this.objects[pcId], vm = this.vms.get(boardId);
    if (!pc || roleOf(pc) !== 'pc') throw new Error('없는 PC입니다');
    if (!this._pcOn(pc)) throw new Error('PC 전원이 꺼져 있습니다 (전원 코드를 켜진 멀티탭에 꽂으세요)');
    if (!this._pcReach(pcId).some(r => r.board === boardId)) throw new Error('이 PC에서 그 보드까지 네트워크가 이어져 있지 않습니다 (랜 케이블·공유기 확인)');
    if (!vm?.proc || !vm.info) throw new Error('보드가 아직 켜지지 않았습니다');
    const b = BOARDS[this.objects[boardId].type];
    return { port: vm.ports.ssh, user: b.user, password: b.password };
  }

  /** Attach a browser terminal as the PC end of a USB serial cable; returns a function to send bytes. */
  pcSerialOpen(cableId, end, onData) {
    const key = `${cableId}:${end}`, other = `${cableId}:${end === 'a' ? 'b' : 'a'}`;
    const s = { pc: true, sock: { writable: true, write: onData, destroy() {} } };
    this.serialEnds.get(key)?.server?.close();
    this.serialEnds.set(key, s);
    return {
      write: d => { const o = this.serialEnds.get(other); if (o?.sock?.writable) o.sock.write(d); },
      close: () => { if (this.serialEnds.get(key) === s) this.serialEnds.delete(key); },
    };
  }

  // --- performance measurement ---------------------------------------------
  benchList() { try { return JSON.parse(fs.readFileSync(path.join(VMS, 'bench.json'), 'utf8')); } catch { return []; } }
  benchClear() { fs.rmSync(path.join(VMS, 'bench.json'), { force: true }); return []; }

  /**
   * Run the standard measurements inside a board and keep the result. Each step
   * is reported through the 'bench' event so the UI can show progress.
   * Numbers are for the emulated board on this host, not the physical board.
   */
  async benchRun(boardId) {
    const o = this.objects[boardId];
    if (!o || !BOARDS[o.type]) throw new Error('없는 보드입니다');
    if (this.benching?.has(boardId)) throw new Error('이 보드는 이미 측정 중입니다');
    (this.benching ??= new Set()).add(boardId);
    const num = s => { const m = /-?\d+(\.\d+)?/.exec(String(s).trim().split('\n').pop() || ''); return m ? Number(m[0]) : null; };
    const steps = [
      ['prep', '준비 (sysbench 확인)', "command -v sysbench >/dev/null || { export DEBIAN_FRONTEND=noninteractive; apt-get update -q >/dev/null 2>&1; apt-get install -y -q sysbench >/dev/null 2>&1; }; command -v sysbench >/dev/null && echo 1 || echo 0", 600],
      ['cpu1', 'CPU 1코어', "sysbench cpu --cpu-max-prime=10000 --threads=1 --time=6 run | awk '/events per second/{print $4}'", 60],
      ['cpuN', 'CPU 전체 코어', "sysbench cpu --cpu-max-prime=10000 --threads=$(nproc) --time=6 run | awk '/events per second/{print $4}'", 60],
      ['mem', '메모리 쓰기', "sysbench memory --memory-block-size=1M --memory-total-size=100G --time=5 run | grep -o '[0-9.]* MiB/sec' | cut -d' ' -f1", 60],
      ['disk', 'microSD 쓰기', "dd if=/dev/zero of=/var/tmp/.bench bs=1M count=96 conv=fdatasync 2>&1 | tail -1 | awk '{print $(NF-1)}'; rm -f /var/tmp/.bench", 120],
      ['pyMs', '실수 연산 (Python)', "python3 -c \"import time,math\nt=time.time();s=0.0\nfor i in range(400000): s+=math.sin(i)*math.sqrt(i+1.0)\nprint(round((time.time()-t)*1000))\"", 180],
      ['yolo', 'YOLO 추론 (CPU)', "[ -f /opt/boardlab/yolo/yolo_bench.py ] && BOARDLAB_NO_ACCEL=1 python3 /opt/boardlab/yolo/yolo_bench.py 2>/dev/null | tail -1 || echo none", 600],
      ['yoloAccel', 'YOLO 추론 (가속기)', "[ -f /run/boardlab/accel ] && [ -f /opt/boardlab/yolo/yolo_bench.py ] && python3 /opt/boardlab/yolo/yolo_bench.py -n 20 2>/dev/null | tail -1 || echo none", 300],
    ];
    const rec = { t: Date.now(), board: boardId, type: o.type, host: this.vms.get(boardId)?.info?.hostname || boardId, ncpu: this.vms.get(boardId)?.info?.ncpu };
    try {
      for (let i = 0; i < steps.length; i++) {
        const [key, label, run, to] = steps[i];
        this.emit('bench', { board: boardId, step: i + 1, of: steps.length, label });
        const r = await this.exec(boardId, run, to);
        if (key === 'prep') { if (num(r.out) !== 1) throw new Error('sysbench를 설치하지 못했습니다 (보드의 인터넷 연결 확인)'); continue; }
        if (key === 'yoloAccel') {
          try { const j = JSON.parse(r.out.trim().split('\n').pop()); if (j.accel) { rec.accelMs = j.ms; rec.accelFps = j.fps; rec.accelDevice = this.accelDevice; } } catch { /* accelerator off */ }
          continue;
        }
        if (key === 'yolo') {
          // Say why there is no number, so a missing row reads as "not on this board" rather than a failed run.
          try { const j = JSON.parse(r.out.trim().split('\n').pop()); rec.yoloMs = j.ms; rec.yoloFps = j.fps; rec.yoloModel = `${j.model} ${j.size}px`; }
          catch { rec.yoloNote = /^none$/m.test(r.out) ? '이 보드에는 YOLO 앱이 없습니다 (exp yolo로 설정하면 설치됨)' : 'YOLO 측정이 실패했습니다'; }
          continue;
        }
        rec[key] = num(r.out);
      }
      const all = this.benchList();
      all.push(rec);
      fs.writeFileSync(path.join(VMS, 'bench.json'), JSON.stringify(all.slice(-200), null, 1));
      this.emit('bench', { board: boardId, done: true, rec });
      return rec;
    } catch (e) {
      this.emit('bench', { board: boardId, done: true, error: e.message });
      throw e;
    } finally { this.benching.delete(boardId); }
  }

  /** Time one command inside a board: wall-clock, CPU seconds and peak memory. */
  async benchCmd(boardId, run) {
    if (!String(run || '').trim()) throw new Error('측정할 명령을 입력하세요');
    const q = `'${String(run).replaceAll("'", "'\\''")}'`;
    const r = await this.exec(boardId, `s=$(date +%s.%N); /usr/bin/time -f 'TIMES %U %S %M' bash -c ${q} > /tmp/.benchcmd.out 2>/tmp/.benchcmd.err; code=$?; e=$(date +%s.%N); tail -c 1500 /tmp/.benchcmd.out; grep -v '^TIMES' /tmp/.benchcmd.err | tail -c 600; echo; echo "WALL $(echo "$e - $s" | bc 2>/dev/null || python3 -c "print($e-$s)") $code"; grep '^TIMES' /tmp/.benchcmd.err`, 900);
    const wall = /WALL ([\d.]+) (\d+)/.exec(r.out), times = /TIMES ([\d.]+) ([\d.]+) (\d+)/.exec(r.out);
    return { out: r.out.replace(/\n?WALL .*\n?(TIMES .*\n?)?$/s, '').trim().slice(-1500), wall: wall ? Number(wall[1]) : null, code: wall ? Number(wall[2]) : r.code, user: times ? Number(times[1]) : null, sys: times ? Number(times[2]) : null, maxKB: times ? Number(times[3]) : null };
  }

  /** A push-button module on the bench is pressed or released. */
  sensorInput(id, down) {
    if (down) this.buttons.add(id); else this.buttons.delete(id);
    const board = this._boardOf(id), vm = board && this.vms.get(board.id);
    if (vm?.proc) this._pushConfig(vm, this._desired(board.id));
  }

  /** Join a Wi-Fi network from a board (same as running wifi-connect inside it). */
  async wifiJoin(boardId, ssid, psk) {
    const q = s => `'${String(s ?? '').replaceAll("'", "'\\''")}'`;
    const r = await this.exec(boardId, `for i in 1 2 3 4 5 6 7 8 9 10; do [ -x /usr/local/bin/wifi-connect ] && break; sleep 1; done; wifi-connect ${q(ssid)} ${psk ? q(psk) : ''}`, 90);
    if (r.code !== 0) throw new Error(r.out.trim().split('\n').pop() || 'Wi-Fi 연결 실패');
    return r.out.trim();
  }

  /** TCP port that one end of a USB serial cable talks to; bytes are passed to the other end. */
  _serialEnd(cableId, end) {
    const key = `${cableId}:${end}`;
    let s = this.serialEnds.get(key);
    if (s?.ready) return s.ready;
    s = { sock: null };
    s.server = net.createServer(sock => {
      s.sock?.destroy(); s.sock = sock;
      sock.on('data', d => { const o = this.serialEnds.get(`${cableId}:${end === 'a' ? 'b' : 'a'}`); if (o?.sock?.writable) o.sock.write(d); });      // the other end: a board, or a PC terminal
      sock.on('close', () => { if (s.sock === sock) s.sock = null; });
      sock.on('error', () => {});
    });
    s.ready = new Promise(r => s.server.listen(0, '127.0.0.1', () => r(s.server.address().port)));
    this.serialEnds.set(key, s);
    return s.ready;
  }

  /** Tell the guest to import any camera it should have but has not attached yet. */
  _attachCameras(vm) {
    for (const cid of vm.cams || []) {
      const cam = this.cameras.get(cid);
      if (!cam || this.usbip.attached(cam.busid) || Date.now() - (cam.lastTry || 0) < 8000) continue;
      // One at a time: two attaches started together fight over the same virtual port.
      if (Date.now() - (vm.camTry || 0) < 4000) return;
      cam.lastTry = vm.camTry = Date.now();
      vm.agentSend({ cmd: 'sh', run: `modprobe vhci-hcd; usbip attach -r 10.0.2.2 -b ${cam.busid}` });
      return;
    }
  }

  _dropCamera(cid) {
    const cam = this.cameras.get(cid);
    if (!cam) return;
    this.usbip.remove(cam.busid);      // closing the session is what the guest sees as "unplugged"
    this.cameras.delete(cid);
    this.emit('camera-mode', cid, { streaming: false });
  }

  async _usbDevice(vm, p) {
    switch (p.role) {
      case 'usb-hub': return { driver: 'usb-hub' };
      case 'serial-cable': {
        // An FTDI adapter at each end, wired to each other: /dev/ttyUSB0 on both boards.
        const port = await this._serialEnd(p.src.id, p.cable);
        const cid = `ser-${p.src.id}-${p.cable}`;
        await vm.qmp.cmd('chardev-remove', { id: cid }).catch(() => {});
        await vm.qmp.cmd('chardev-add', { id: cid, backend: { type: 'socket', data: { addr: { type: 'inet', data: { host: '127.0.0.1', port: String(port) } }, server: false } } });
        return { driver: 'usb-serial', props: { chardev: cid }, undo: () => vm.qmp.cmd('chardev-remove', { id: cid }) };
      }
      case 'usb-kbd': return { driver: 'usb-kbd' };
      case 'usb-mouse': return { driver: 'usb-tablet' };
      case 'usb-storage': {
        const file = path.join(VMS, p.src.id, 'drive.img');
        if (!fs.existsSync(file)) {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.closeSync(fs.openSync(file, 'w'));
          fs.truncateSync(file, (p.src.props.sizeMB || 256) * 1024 * 1024);
        }
        const node = `drv-${p.src.id}`;
        const relFile = path.relative(path.join(VMS, '..'), file).replaceAll('\\', '/');
        await vm.qmp.cmd('blockdev-add', { driver: 'raw', 'node-name': node, file: { driver: 'file', filename: relFile } }).catch(() => {});
        return { driver: 'usb-storage', props: { drive: node, removable: true } };
      }
      default: return null;      // e.g. usb-camera: handled by the camera bridge
    }
  }

  _freeSlot() {
    const used = new Set([...this.vms.values()].map(v => v.slot));
    for (let s = 0; s < 30; s++) if (!used.has(s)) return s;
    throw new Error('동시에 켤 수 있는 보드 수를 넘었습니다');
  }

  // --- runtime access ----------------------------------------------------
  vm(id) { return this.vms.get(id); }

  /** Everything a remote operator needs to see: objects, connections, board state, guest reports. */
  describe() {
    const objects = Object.values(this.objects).map(o => {
      const b = BOARDS[o.type], p = PERIPHERALS[o.type];
      const out = { id: o.id, type: o.type, title: b?.short || p?.title, pos: o.pos.map(n => +n.toFixed(3)), rotDeg: Math.round((o.rotY || 0) * 180 / Math.PI), props: o.props };
      if (b) {
        out.ports = ['microsd', ...b.powerPorts, ...b.usbPorts, ...b.displayPorts, b.ethPort, 'csi0', 'csi1', 'gpio'];
        if (this.vms.get(o.id)?.gpio) out.gpio = this.vms.get(o.id).gpio;
        out.status = this.status[o.id];
        out.guest = this.vms.get(o.id)?.info || null;
        out.login = { user: b.user, password: b.password };
      } else {
        if (p.ports) out.ports = p.ports;
        if (p.role === 'pc') out.pc = this.pcState()[o.id];
        if (p.role === 'router') out.internet = this.gateways.has(o.id);
        if (p.plugs) out.plugs = Object.fromEntries(p.plugs.map(c => { const k = this.conns[`${o.id}:${c}`]; return [c, k ? `${k.obj}:${k.port}` : null]; }));
      }
      return out;
    });
    return { objects, cables: this._cables(), layouts: this.layoutList(), desks: DESKS.map(d => ({ name: d.name, x: [d.minX + 0.04, d.maxX - 0.04], z: [d.minZ + 0.04, d.maxZ - 0.04] })), arms: this._armViews() };
  }

  /**
   * Is the board's experiment still running, how did it end, and its last log lines (for the board's card).
   * Read from the board on request, at most every 3 s per board however many pages ask.
   */
  async expStatus(id) {
    const exp = this.objects[id]?.props.exp;
    if (!EXPERIMENTS[exp]) return null;
    const vm = this.vms.get(id);
    if (!vm?.proc || !vm.info) return null;
    const c = vm.expStat;
    if (c && c.exp === exp && Date.now() - c.at < 3000) return c.p;
    const p = this.exec(id, [
      'p=$(cat /run/exp.pid 2>/dev/null); if [ -n "$p" ] && kill -0 "$p" 2>/dev/null; then echo "alive $(ps -o etimes= -p "$p" | tr -d " ")"; else echo "dead $(cat /run/exp.rc 2>/dev/null)"; fi',
      // the last 3 lines that have text: a log can end in blank lines (OpenCV puts two after each message)
      'tail -n 40 /var/log/boardlab-exp.log 2>/dev/null | tr -d "\\r" | sed "s/\\x1b\\[[0-9;?]*[A-Za-z]//g" | grep -v "^[[:space:]]*$" | tail -n 3 | cut -c1-160',
    ].join('; '), 8).then(r => {
      const [head = '', ...log] = String(r.out ?? "").split('\n');
      const [st, n] = head.trim().split(/\s+/);
      return { exp, running: st === 'alive', secs: st === 'alive' ? Number(n) || 0 : null, rc: st === 'dead' && n !== undefined && n !== '' ? Number(n) : null, log: log.filter(l => l.trim()).slice(-3) };
    });
    vm.expStat = { exp, at: Date.now(), p };
    p.catch(() => { if (vm.expStat?.p === p) vm.expStat = null; });
    return p;
  }

  /** Run a shell command inside a board's OS (as root, via the guest agent). */
  exec(id, run, timeoutSec = 60) {
    const vm = this.vms.get(id);
    if (!vm?.proc) return Promise.reject(new Error(BOARDS[this.objects[id]?.type] ? `${id}: 보드가 꺼져 있습니다` : `${id}: 그런 보드가 없습니다`));
    if (!vm.info) return Promise.reject(new Error(`${id}: 아직 부팅 중입니다 (게스트 에이전트 미연결)`));
    return vm.agentExec(run, timeoutSec);
  }

  /**
   * Show a webcam's picture on the screen of the board it is plugged into
   * (ffmpeg reads /dev/video0 and draws straight to the board's framebuffer),
   * or stop showing it.
   */
  async camView(camId, on = true) {
    const board = this._boardOf(camId);
    if (!board) throw new Error('카메라가 보드에 꽂혀 있지 않습니다');
    const stop = "pkill -x ffmpeg; sleep 0.3";
    if (!on) { await this.exec(board.id, `${stop}; printf '\\033[2J\\033[H\\033[?25h' > /dev/tty1; true`); return { board: board.id, on: false }; }
    const r = await this.exec(board.id, [
      stop,
      "command -v ffmpeg >/dev/null || { export DEBIAN_FRONTEND=noninteractive; apt-get update -q >/dev/null 2>&1; apt-get install -y -q --no-install-recommends ffmpeg >/dev/null 2>&1; }",
      "command -v ffmpeg >/dev/null || { echo 'ffmpeg 설치 실패 (인터넷 연결 확인)'; exit 3; }",
      "for i in 1 2 3 4 5 6 7 8; do [ -e /dev/video0 ] && break; sleep 1; done",
      "[ -e /dev/video0 ] || { echo '보드가 아직 웹캠을 인식하지 못했습니다 (/dev/video0 없음)'; exit 4; }",
      "printf '\\033[2J\\033[H\\033[?25l' > /dev/tty1",
      // Centre a 640x480 picture on the 1280x800 console framebuffer.
      "setsid ffmpeg -loglevel error -f v4l2 -input_format mjpeg -video_size 640x480 -framerate 15 -i /dev/video0 -pix_fmt bgra -f fbdev -xoffset 320 -yoffset 160 /dev/fb0 </dev/null >/tmp/camview.log 2>&1 &",
      "sleep 4; pgrep -x ffmpeg >/dev/null && echo STARTED || { cat /tmp/camview.log; exit 5; }",
    ].join('\n'), 900);
    if (r.code !== 0) throw new Error(r.out.trim().split('\n').pop() || '카메라 영상을 띄우지 못했습니다');
    return { board: board.id, on: true };
  }

  /** Resolve when the board reaches `state`, or reject after timeoutSec. */
  waitState(id, state = 'running', timeoutSec = 180) {
    return new Promise((resolve, reject) => {
      const check = () => {
        const st = this.status[id];
        if (!st) { done(); reject(new Error(`${id}: 없는 보드입니다`)); return true; }
        const ready = st.state === state && (state !== 'running' || this.vms.get(id)?.info);
        if (ready) { done(); resolve(st); return true; }
        if (st.state === 'error') { done(); reject(new Error(st.msg)); return true; }
        return false;
      };
      const iv = setInterval(check, 500);
      const to = setTimeout(() => { done(); reject(new Error(`${id}: ${timeoutSec}초 안에 ${state} 상태가 되지 않았습니다 (현재 ${this.status[id]?.state}: ${this.status[id]?.msg || ''})`)); }, timeoutSec * 1000);
      const done = () => { clearInterval(iv); clearTimeout(to); };
      check();
    });
  }

  input(id, events) {
    const vm = this.vms.get(id);
    if (!vm?.roles) return;
    const ok = events.filter(e => (e.type === 'key' ? vm.roles.has('usb-kbd') : vm.roles.has('usb-mouse')));
    vm.sendInput(ok);
  }

  /** Power button: clean shutdown when running, boot again when halted. */
  powerButton(id) {
    const vm = this.vms.get(id);
    if (vm?.proc) return vm.powerButton();
    if (this.halted.delete(id)) return this._reconcileAll();
  }

  async shutdown() {
    this.stopping = true;
    this.bt?.kill(); this.accel?.kill();
    for (const g of this.gateways.values()) g.proc.kill();
    for (const vm of this.vms.values()) vm.kill();
    await Promise.all([...this.vms.values()].map(v => v.waitExit()));
  }
}

export { slotPorts };
