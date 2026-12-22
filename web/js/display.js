// Board video output -> 3D monitor screens, and keyboard/mouse -> board.
// Each powered board's framebuffer arrives over VNC (noVNC decodes it into a
// canvas); that canvas is used as the texture of whichever monitor's HDMI plug
// is in that board.
import * as THREE from 'three';
import RFB from '/node_modules/@novnc/novnc/core/rfb.js';

const LIVE = new Set(['starting', 'booting', 'running']);
const frustum = new THREE.Frustum(), view = new THREE.Matrix4(), ball = new THREE.Sphere();

function labelTexture(text, sub = '') {
  const c = document.createElement('canvas'); c.width = 640; c.height = 360;
  const g = c.getContext('2d');
  g.fillStyle = '#05070a'; g.fillRect(0, 0, 640, 360);
  g.fillStyle = '#8b96a6'; g.textAlign = 'center';
  g.font = '28px "Malgun Gothic", sans-serif'; g.fillText(text, 320, 175);
  g.font = '16px "Malgun Gothic", sans-serif'; g.fillText(sub, 320, 208);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Displays {
  constructor(bench, pool) {
    this.bench = bench; this.pool = pool;
    this.feeds = new Map();          // board id -> { rfb, div, tex, w, h, connected }
    this.noSignal = labelTexture('신호 없음', 'HDMI 케이블과 보드 전원을 확인하세요');
    this.unplugged = labelTexture('입력 없음', 'HDMI 케이블이 연결되지 않았습니다');
    this.materials = new WeakMap();
    this.pinned = new Set();         // boards whose picture is also shown in a 2D window
    bench.frameHooks.push(() => this.update());
  }

  // A feed is one video output of a board: "<board id>" is the first, "<board id>#1" the second.
  _feed(id) {
    let f = this.feeds.get(id);
    if (f) return f;
    const div = document.createElement('div');
    div.style.cssText = 'width:1280px;height:800px';
    this.pool.appendChild(div);
    f = { div, rfb: null, tex: null, connected: false, retry: 0 };
    this.feeds.set(id, f);
    this._open(id, f);
    return f;
  }

  _open(id, f) {
    const rfb = f.rfb = new RFB(f.div, `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/vnc/${id.replace('#1', '?head=1')}`);
    rfb.viewOnly = true;             // input goes through the lab server, not VNC
    rfb.scaleViewport = false; rfb.clipViewport = false; rfb.background = '#000';
    rfb.addEventListener('connect', () => { f.connected = true; f.changed = true; });
    // Notice when the picture really changes, so an idle screen is not sent to the GPU over and over.
    const d = rfb._display;
    if (d?.flip && d._damageBounds && d._renderQ) {
      const flip = d.flip.bind(d);
      d.flip = queued => { const b = d._damageBounds; if ((queued || !d._renderQ.length) && b.right > b.left && b.bottom > b.top) f.changed = true; flip(queued); };
      f.tracked = true;
    }
    rfb.addEventListener('disconnect', () => {
      f.connected = false; f.rfb = null;
      if (this.feeds.get(id) === f) f.retry = performance.now() + 1500;
    });
  }

  _drop(id) {
    const f = this.feeds.get(id);
    if (!f) return;
    this.feeds.delete(id);
    try { f.rfb?.disconnect(); } catch { /* already closed */ }
    f.tex?.dispose();
    f.div.remove();
  }

  /**
   * Texture currently showing board `id`, or null if it has no picture yet.
   * `gap`: least time between uploads (ms) for the monitor asking; a screen out of view asks rarely.
   */
  _texture(id, gap = 66) {
    const f = this._feed(id);
    if (!f.rfb && performance.now() > f.retry) this._open(id, f);
    const canvas = f.div.querySelector('canvas');
    if (!f.connected || !canvas || canvas.width < 16) return null;
    if (!f.tex || f.w !== canvas.width || f.h !== canvas.height) {
      f.tex?.dispose();
      f.tex = new THREE.CanvasTexture(canvas);
      // Mipmaps + anisotropic filtering: without them small or tilted screens
      // shimmer and text breaks up when the picture is shown smaller than its pixels.
      f.tex.colorSpace = THREE.SRGBColorSpace; f.tex.generateMipmaps = true; f.tex.minFilter = THREE.LinearMipmapLinearFilter;
      f.tex.anisotropy = this.bench.renderer.capabilities.getMaxAnisotropy();
      f.w = canvas.width; f.h = canvas.height;
      f.uploaded = performance.now(); f.changed = false;
      return f.tex;
    }
    // Uploading a full screen is expensive: only when its picture changed, and 15 times a second at most.
    const now = performance.now();
    if ((f.changed || !f.tracked) && now - (f.uploaded || 0) > gap) { f.uploaded = now; f.changed = false; f.tex.needsUpdate = true; }
    return f.tex;
  }

  /** Board whose video output this monitor's cable is plugged into (directly, or through a USB display adapter). */
  sourceOf(monitor) {
    for (const p of monitor.plugs) {
      const c = this.bench.conns[p.key];
      let host = c && this.bench.entities.get(c.obj);
      if (host?.board?.displayPorts.includes(c.port)) return host;
      if (host?.per?.role !== 'usb-display') continue;
      for (let depth = 0; host && !host.board && depth < 5; depth++) {          // the adapter's USB lead, perhaps through hubs
        const up = host.plugs.map(q => this.bench.conns[q.key]).find(Boolean);
        host = up && this.bench.entities.get(up.obj);
      }
      if (host?.board) return host;
    }
    return null;
  }

  /** Monitors on a board's video outputs, in output order (the server counts the same way): display ports, then adapters. */
  screensOf(board) {
    const direct = [], via = [];
    for (const e of this.bench.entities.values()) {
      if (e.per?.role !== 'display' || this.sourceOf(e) !== board) continue;
      const c = e.plugs.map(q => this.bench.conns[q.key]).find(Boolean);
      const n = c.obj === board.id ? board.board.displayPorts.indexOf(c.port) : -1;
      if (n >= 0) direct.push([n, e]); else via.push(e);
    }
    return [...direct.sort((a, b) => a[0] - b[0]).map(x => x[1]), ...via];
  }

  /** Which video output of its board a monitor shows (0 or 1), and how many screens that board's desktop spans. */
  headOf(monitor) {
    const board = this.sourceOf(monitor);
    if (!board) return { head: 0, of: 1 };
    const list = this.screensOf(board);
    return { head: Math.min(1, Math.max(0, list.indexOf(monitor))), of: Math.min(2, list.length) };
  }

  update() {
    const needed = new Set();
    const cam = this.bench.camera;
    frustum.setFromProjectionMatrix(view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const e of this.bench.entities.values()) {
      const screen = e.group?.userData.screen;
      if (!screen || e.per?.role !== 'display') continue;
      const src = this.sourceOf(e);
      let tex = this.unplugged;
      const pc = !src && this.pcHook?.pcOf(e);            // a workstation PC instead of a board
      if (pc) tex = this.pcHook.state(pc.id)?.on ? this.pcHook.desktopTexture() : this.noSignal;
      if (src) {
        tex = this.noSignal;
        const fid = src.id + (this.headOf(e).head ? '#1' : '');
        if (LIVE.has(this.bench.status[src.id]?.state)) {
          needed.add(fid);
          // In view and close: 15 a second. Far away: 5. Out of view: once a second (a webcam on the bench may still be watching it).
          ball.center.setFromMatrixPosition(screen.matrixWorld); ball.radius = 0.4;
          const gap = !frustum.intersectsSphere(ball) ? 1000 : ball.center.distanceTo(cam.position) > 2.4 ? 200 : 66;
          tex = this._texture(fid, gap) || this.noSignal;
        }
      }
      let m = this.materials.get(screen);
      if (!m) { m = new THREE.MeshBasicMaterial({ toneMapped: false }); this.materials.set(screen, m); screen.material = m; }
      if (m.map !== tex) { m.map = tex; m.needsUpdate = true; }
      const led = e.group.userData.led;
      if (led?.material?.emissive) led.material.emissiveIntensity = tex === this.unplugged || tex === this.noSignal ? 0.4 : 2;
    }
    for (const id of this.pinned) if (LIVE.has(this.bench.status[id.replace('#1', '')]?.state)) needed.add(id);
    for (const id of [...this.feeds.keys()]) if (!needed.has(id)) this._drop(id);
  }

  /** The decoded picture of board `id` as a canvas, or null while there is none. */
  canvasOf(id) {
    if (!LIVE.has(this.bench.status[id.replace('#1', '')]?.state)) return null;
    const f = this._feed(id);
    if (!f.rfb && performance.now() > f.retry) this._open(id, f);
    const c = f.div.querySelector('canvas');
    return f.connected && c && c.width >= 16 ? c : null;
  }

  /** Framebuffer size of a board, for absolute pointer mapping. */
  size(id) { const f = this.feeds.get(id); return f?.w ? [f.w, f.h] : null; }
}

// --- keyboard / mouse -> QEMU input events -----------------------------------
const QCODE = {
  Enter: 'ret', Space: 'spc', Backspace: 'backspace', Tab: 'tab', Escape: 'esc', Minus: 'minus', Equal: 'equal',
  BracketLeft: 'bracket_left', BracketRight: 'bracket_right', Backslash: 'backslash', Semicolon: 'semicolon',
  Quote: 'apostrophe', Backquote: 'grave_accent', Comma: 'comma', Period: 'dot', Slash: 'slash',
  ShiftLeft: 'shift', ShiftRight: 'shift_r', ControlLeft: 'ctrl', ControlRight: 'ctrl_r', AltLeft: 'alt', AltRight: 'alt_r',
  MetaLeft: 'meta_l', MetaRight: 'meta_r', CapsLock: 'caps_lock', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left',
  ArrowRight: 'right', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end', PageUp: 'pgup', PageDown: 'pgdn',
  PrintScreen: 'print', ScrollLock: 'scroll_lock', Pause: 'pause', NumLock: 'num_lock', ContextMenu: 'menu',
  NumpadEnter: 'kp_enter', NumpadAdd: 'kp_add', NumpadSubtract: 'kp_subtract', NumpadMultiply: 'kp_multiply',
  NumpadDivide: 'kp_divide', NumpadDecimal: 'kp_decimal',
};

export function qcodeOf(code) {
  if (QCODE[code]) return QCODE[code];
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1].toLowerCase();
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^F(\d{1,2})$/.exec(code))) return 'f' + m[1];
  if ((m = /^Numpad(\d)$/.exec(code))) return 'kp_' + m[1];
  return null;
}

export const keyEvent = (code, down) => {
  const q = qcodeOf(code);
  return q ? { type: 'key', data: { down, key: { type: 'qcode', data: q } } } : null;
};

/**
 * uv: 0..1 across the screen, origin bottom-left (three.js convention).
 * span: { head, of } when the board's desktop spans `of` monitors side by side and this is monitor `head`.
 */
export const pointerEvents = (uv, span) => [
  { type: 'abs', data: { axis: 'x', value: Math.round((Math.min(1, Math.max(0, uv.x)) + (span?.head || 0)) / (span?.of || 1) * 32767) } },
  { type: 'abs', data: { axis: 'y', value: Math.round(Math.min(1, Math.max(0, 1 - uv.y)) * 32767) } },
];

export const buttonEvent = (button, down) => ({ type: 'btn', data: { down, button: ['left', 'middle', 'right'][button] || 'left' } });
export const wheelEvents = dy => { const b = dy < 0 ? 'wheel-up' : 'wheel-down'; return [{ type: 'btn', data: { down: true, button: b } }, { type: 'btn', data: { down: false, button: b } }]; };
