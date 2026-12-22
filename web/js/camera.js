// Webcam feeds. For every camera plugged into a running board, take a picture
// (the bench rendered from that camera's lens, or the user's real webcam when
// the camera's `real` setting is on) and send JPEG frames to the server, where
// they leave a virtual UVC device and arrive in the guest as /dev/video0.
import * as THREE from 'three';

const MAX_FPS = 15;       // encoding budget on the browser side (the user's real webcam)
const DRAWN_FPS = 8;      // a drawn picture costs a whole extra render of the room: fewer of those
const SHARE = 0.12;       // ...and never more than this share of the browser's time
const SRGB = new Uint8ClampedArray(256);
for (let i = 0; i < 256; i++) { const c = i / 255; SRGB[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)); }

export class CameraFeeds {
  constructor(bench) {
    this.bench = bench;
    this.feeds = new Map();     // camera object id -> feed
    this.cam = new THREE.PerspectiveCamera(60, 4 / 3, 0.03, 30);
    // A timer, not the render loop: browsers slow requestAnimationFrame to ~1 Hz
    // when the window is covered, but a board's camera must keep delivering frames.
    // The timer runs in a worker: a minimized window's own timers are throttled to
    // once a minute, while worker timers and their messages keep their pace.
    const tick = () => { if (bench.renderer) this.update(performance.now()); };
    const ms = 1000 / MAX_FPS / 2;
    try {
      const src = `setInterval(() => postMessage(0), ${ms});`;
      const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = tick;
    } catch {
      setInterval(tick, ms);
    }
  }

  /** Board this camera is plugged into, if it is up. */
  _host(e, depth = 0) {
    for (const p of e.plugs) {
      const c = this.bench.conns[p.key];
      const host = c && this.bench.entities.get(c.obj);
      if (host?.board && this.bench.status[host.id]?.state === 'running') return host;
      if (host?.per?.role === 'usb-hub' && depth < 4) { const b = this._host(host, depth + 1); if (b) return b; }      // through a USB hub
    }
    return null;
  }

  update(t) {
    const live = new Set();
    for (const e of this.bench.entities.values()) {
      if (!['usb-camera', 'csi-camera'].includes(e.per?.role) || e.per.view === 'server' || !e.group?.userData.camera || !this._host(e)) continue;      // 'server': that camera's picture is drawn by the server
      live.add(e.id);
      let f = this.feeds.get(e.id);
      if (!f) { f = { mode: { streaming: false }, last: 0, busy: false, ws: null }; this.feeds.set(e.id, f); this._open(e.id, f); }
      const m = f.mode;
      if (!m.streaming || f.busy || f.ws?.readyState !== 1 || f.ws.bufferedAmount > 1e6) continue;
      const drawn = !(e.obj.props.real && this.video?.readyState >= 2);
      const gap = Math.max(1000 / Math.min(drawn ? DRAWN_FPS : MAX_FPS, m.fps || MAX_FPS), drawn ? (f.cost || 0) / SHARE : 0);
      if (t - f.last < gap) continue;
      f.last = t;
      this._capture(e, f).catch(() => {}).finally(() => { f.busy = false; });
    }
    for (const [id, f] of this.feeds) if (!live.has(id)) { f.closed = true; f.ws?.close(); f.rt?.dispose(); this.feeds.delete(id); }
  }

  _open(id, f) {
    const ws = f.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/cam/${id}`);
    ws.onmessage = ev => { if (typeof ev.data === 'string') f.mode = JSON.parse(ev.data); };
    ws.onclose = () => { if (!f.closed) setTimeout(() => this._open(id, f), 1500); };
  }

  /**
   * The user's real webcam, opened the first time a camera on the bench is set
   * to use it. Browsers allow this only on https (or localhost) pages.
   */
  realVideo() {
    if (this.video?.readyState >= 2) return this.video;
    if (this.realTried) return null;
    this.realTried = true;
    if (!navigator.mediaDevices?.getUserMedia) { this.realError = '이 주소(http)에서는 브라우저가 웹캠을 허용하지 않습니다. https 주소로 접속하세요.'; return null; }
    navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false }).then(stream => {
      const v = this.video = document.createElement('video');
      v.muted = true; v.playsInline = true; v.srcObject = stream;
      v.play().catch(() => {});
      this.realError = null;
    }).catch(err => { this.realError = `웹캠을 열 수 없습니다: ${err.message}`; setTimeout(() => { this.realTried = false; }, 5000); });
    return null;
  }

  /**
   * Render the camera's view into f.canvas (size from f.mode) and return that canvas.
   * With `wait`, the picture is fetched from the GPU without stopping the page for it (returns a promise).
   */
  _render(e, f, wait = false) {
    const { w, h } = f.mode, b = this.bench, spec = e.group.userData.camera;
    const real = e.obj.props.real ? this.realVideo() : null;
    if (real) {
      // The real webcam's picture, cropped to fill the frame the board asked for.
      if (!f.vcanvas || f.vcanvas.width !== w || f.vcanvas.height !== h) { f.vcanvas = Object.assign(document.createElement('canvas'), { width: w, height: h }); f.vctx = f.vcanvas.getContext('2d'); }
      const vw = real.videoWidth, vh = real.videoHeight, k = Math.max(w / vw, h / vh);
      f.vctx.drawImage(real, (vw - w / k) / 2, (vh - h / k) / 2, w / k, h / k, 0, 0, w, h);
      return f.out = f.vcanvas;
    }
    f.out = null;
    if (!f.rt || f.rt.width !== w || f.rt.height !== h) {
      f.rt?.dispose();
      f.rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
      f.pixels = new Uint8Array(w * h * 4);
      f.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      f.ctx = f.canvas.getContext('2d');
      f.image = f.ctx.createImageData(w, h);
    }
    e.group.updateMatrixWorld();
    const pos = new THREE.Vector3(...spec.pos).applyMatrix4(e.group.matrixWorld);
    const dir = new THREE.Vector3(...spec.dir).transformDirection(e.group.matrixWorld);
    this.cam.fov = spec.fovDeg ? 2 * Math.atan(Math.tan(spec.fovDeg * Math.PI / 360) / (w / h)) * 180 / Math.PI : 45;   // fovDeg is horizontal
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.cam.position.copy(pos); this.cam.up.set(0, 1, 0); this.cam.lookAt(pos.clone().add(dir));

    // Editor-only helpers must not appear in the picture.
    const hidden = [b.markers, b.ring, b.grid, b.selMarks, b.hlMarks, b.wifiLines].filter(o => o?.visible);
    hidden.forEach(o => { o.visible = false; });
    const r = b.renderer;
    r.setRenderTarget(f.rt); r.render(b.scene, this.cam); r.setRenderTarget(null);
    hidden.forEach(o => { o.visible = true; });
    if (wait) return r.readRenderTargetPixelsAsync(f.rt, 0, 0, w, h, f.pixels).then(() => this._develop(f, w, h));
    r.readRenderTargetPixels(f.rt, 0, 0, w, h, f.pixels);
    return this._develop(f, w, h);
  }

  _develop(f, w, h) {
    if (f.image.width !== w || f.image.height !== h) return f.out = f.canvas;      // the board asked for another size meanwhile
    // Render targets hold linear light, bottom row first: encode to sRGB and flip.
    const src = f.pixels, dst = f.image.data, row = w * 4;
    for (let y = 0; y < h; y++) {
      let s = (h - 1 - y) * row, d = y * row;
      for (let x = 0; x < w; x++, s += 4, d += 4) { dst[d] = SRGB[src[s]]; dst[d + 1] = SRGB[src[s + 1]]; dst[d + 2] = SRGB[src[s + 2]]; dst[d + 3] = 255; }
    }
    f.ctx.putImageData(f.image, 0, 0);
    return f.out = f.canvas;
  }

  /** What this camera sees right now, as a small JPEG data URL (for the info card). */
  preview(e, w = 320, h = 240) {
    if (!e.group?.userData.camera) return null;
    this._pv ??= {};
    this._pv.mode = { w, h };
    return this._render(e, this._pv).toDataURL('image/jpeg', 0.7);
  }

  async _capture(e, f) {
    f.busy = true;
    const t0 = performance.now();
    // A covered window's timers crawl, and waiting for the GPU relies on them; nothing is being watched then, so just block.
    const made = this._render(e, f, !document.hidden);
    f.cost = f.cost ? f.cost * 0.8 + (performance.now() - t0) * 0.2 : performance.now() - t0;
    const canvas = await made;
    if (f.closed || f.ws?.readyState !== 1) return;
    // Synchronous encode on purpose: toBlob/convertToBlob are scheduled as idle
    // work and take ~1 s per frame whenever the window is covered.
    const url = canvas.toDataURL('image/jpeg', 0.75);
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    f.ws.send(bytes);
  }
}
