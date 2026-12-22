// Phone view: the lab as something to walk around in and look at, not to edit.
//   left thumb   a stick: walk forward / back / sideways (relative to where you look)
//   right thumb  drag anywhere on the picture: look around
//   two fingers  pinch: move forward / back
//   ▲ ▼          rise / sink
//   tap          select a thing and read its card
// Nothing can be moved, plugged or switched from here: the editing tools are
// hidden, touches never reach the bench's drag handlers, and the server is told
// this connection is a viewer so it refuses changes as well.
import * as THREE from 'three';

/** Phones and small tablets (touch as the main pointer, small screen). `?viewer=1` forces it, `?viewer=0` turns it off. */
export function isViewer() {
  const q = new URLSearchParams(location.search).get('viewer');
  if (q !== null) return q !== '0';
  return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
}

const WALK = 1.1, RISE = 0.7, LOOK = 0.0052;          // m/s, m/s, radians per pixel
const ROOM = { x: [-3.1, 2.9], y: [-0.6, 2.2], z: [-0.95, 3.5] };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function initViewer(bench, { views = [], onSelect } = {}) {
  document.documentElement.classList.add('viewer');
  const c = bench.controls, cam = bench.camera;
  c.enabled = false;                       // the orbit controls only keep the camera aimed at the point we give them
  c.enableDamping = false;
  c.maxPolarAngle = Math.PI * 0.8;         // looking up is allowed here
  c.minDistance = 0.01; c.maxDistance = 50;

  // ---- on-screen controls -------------------------------------------------------
  const ui = document.createElement('div');
  ui.id = 'pad';
  ui.innerHTML = `
    <div id="pad-views">${views.map(v => `<button type="button" data-v="${v.id}">${v.label}</button>`).join('')}</div>
    <div id="stick"><i></i></div>
    <div id="lift"><button type="button" data-lift="1" aria-label="위로">▲</button><button type="button" data-lift="-1" aria-label="아래로">▼</button></div>
    <div id="pad-tip">왼쪽 스틱: 이동 · 화면 끌기: 둘러보기 · 두 손가락: 앞뒤 · 누르기: 정보</div>`;
  document.body.appendChild(ui);
  setTimeout(() => ui.querySelector('#pad-tip')?.remove(), 9000);

  const move = { x: 0, y: 0, lift: 0, dolly: 0 };
  const stick = ui.querySelector('#stick'), knob = stick.firstElementChild;
  let stickId = null;
  const stickAt = e => {
    const r = stick.getBoundingClientRect(), R = r.width / 2;
    let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
    const d = Math.hypot(dx, dy), m = R * 0.62;
    if (d > m) { dx *= m / d; dy *= m / d; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    move.x = dx / m; move.y = -dy / m;
  };
  stick.addEventListener('pointerdown', e => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); stickAt(e); e.preventDefault(); });
  stick.addEventListener('pointermove', e => { if (e.pointerId === stickId) stickAt(e); });
  const stickEnd = e => { if (e.pointerId !== stickId) return; stickId = null; move.x = move.y = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerup', stickEnd); stick.addEventListener('pointercancel', stickEnd);
  for (const b of ui.querySelectorAll('[data-lift]')) {
    b.addEventListener('pointerdown', e => { move.lift = +b.dataset.lift; b.setPointerCapture(e.pointerId); e.preventDefault(); });
    for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => { move.lift = 0; });
  }
  for (const b of ui.querySelectorAll('[data-v]')) b.onclick = () => views.find(v => v.id === b.dataset.v)?.go();

  // ---- touches on the picture: look, pinch, tap ---------------------------------------
  const touches = new Map();     // pointer id -> { x, y, x0, y0, t0 }
  let look = { yaw: 0, pitch: 0 }, pinch = 0;
  const onCanvas = e => e.target === bench.canvas;
  const swallow = e => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
  addEventListener('pointerdown', e => {
    if (!onCanvas(e)) return;
    swallow(e);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    bench.fly = null;
  }, true);
  addEventListener('pointermove', e => {
    if (!onCanvas(e) && !touches.has(e.pointerId)) return;
    swallow(e);
    const t = touches.get(e.pointerId);
    if (!t) return;
    if (touches.size === 1) { look.yaw -= (e.clientX - t.x) * LOOK; look.pitch -= (e.clientY - t.y) * LOOK; }
    t.x = e.clientX; t.y = e.clientY;
    if (touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y); move.dolly += (d - pinch) * 0.004; pinch = d; }
  }, true);
  const end = e => {
    const t = touches.get(e.pointerId);
    if (!t && !onCanvas(e)) return;
    swallow(e);
    touches.delete(e.pointerId);
    // A short touch that did not travel is a tap: show what was touched.
    if (t && e.type === 'pointerup' && performance.now() - t.t0 < 350 && Math.hypot(e.clientX - t.x0, e.clientY - t.y0) < 9) {
      const hit = bench._pick(e);
      bench.select(hit?.entity || null);
      onSelect?.(hit?.entity || null);
    }
  };
  addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
  for (const t of ['dblclick', 'contextmenu', 'wheel']) addEventListener(t, e => { if (onCanvas(e)) swallow(e); }, { capture: true, passive: false });

  // ---- moving the eye ---------------------------------------------------------------------
  const dir = new THREE.Vector3(), right = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let last = performance.now();
  bench.frameHooks.push(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const moving = move.x || move.y || move.lift || move.dolly || look.yaw || look.pitch;
    if (!moving || bench.fly) { look.yaw = look.pitch = 0; move.dolly = 0; return; }
    dir.subVectors(c.target, cam.position).normalize();
    // Turn the view direction.
    let yaw = Math.atan2(dir.x, dir.z) + look.yaw, pitch = clamp(Math.asin(clamp(dir.y, -1, 1)) + look.pitch, -1.45, 0.9);
    look.yaw = look.pitch = 0;
    dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    // Walk: forward is where you look, flattened to the floor plane.
    right.crossVectors(dir, UP).normalize();
    const fx = Math.sin(yaw), fz = Math.cos(yaw), p = cam.position;
    p.x += (fx * move.y + right.x * move.x) * WALK * dt + dir.x * move.dolly;
    p.z += (fz * move.y + right.z * move.x) * WALK * dt + dir.z * move.dolly;
    p.y += move.lift * RISE * dt + dir.y * move.dolly;
    move.dolly = 0;
    p.x = clamp(p.x, ...ROOM.x); p.y = clamp(p.y, ...ROOM.y); p.z = clamp(p.z, ...ROOM.z);
    c.target.copy(p).addScaledVector(dir, 0.6);
    cam.lookAt(c.target);
    bench.dirty = true;
  });
}
