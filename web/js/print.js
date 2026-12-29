// Printed guides in the lab: draws the pages the server asks for, animates the printer, lets a sheet be
// picked up and read, and saves it as a file. The server side is server/print.js.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { drawPages } from './docpages.js';
import { A4, sheetGeometry, pageTexture } from '/models/paper.js';
import { TRAY } from '/models/printer.js';
import { AO_LAYER } from './batch.js';
import { input } from './wheel.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nap = ms => new Promise(r => setTimeout(r, ms));

export function initPrint({ bench, net, toast, catalog, viewer }) {
  const PAGE_MS = 1500, WARM = 1200;       // same rhythm as server/print.js
  const jobs = new Map();                  // printer id -> { phase, title, pages, paper, doc, t0, sheet }
  const fail = err => toast(err.message, true);
  pageTexture.onload = () => bench.shadowSoon();

  // ------------------------------------------------------------ drawing pages
  /** A picture of just these objects and their cables, on the desk, seen from their front; with where each one is in it. */
  function photo(doc) {
    const ids = new Set(doc.ids), ents = doc.ids.map(i => bench.entities.get(i)).filter(e => e?.group && e.kind !== 'cable');
    if (!ents.length) return null;
    const w = 1600, h = 1150, cam = new THREE.PerspectiveCamera(32, w / h, 0.02, 20), box = new THREE.Box3(), b = new THREE.Box3();
    // Shared infrastructure far away (a router on the other desk) would make everything else tiny.
    const near = ents.filter(e => doc.boardIds.some(x => { const q = bench.entities.get(x); return q?.group && q.group.position.distanceTo(e.group.position) < 0.55; }) && e.type !== 'power_strip' && e.type !== 'power_strip6' && !(e.per?.role === 'power'));
    if (!near.length) near.push(...ents);
    for (const e of near) { b.setFromObject(e.group); box.union(b); }
    const c = box.getCenter(new THREE.Vector3()), sign = ents.find(e => e.type === 'placard'), yaw = (sign || ents[0]).obj.rotY || 0, front = sign ? yaw : 0;
    const dir = new THREE.Vector3(Math.sin(front) * 0.6, 0.95, Math.cos(front) * 0.6).normalize();
    // Step back until every corner of the box is inside the picture.
    let d = 0.4; const p = new THREE.Vector3(), fits = () => {
      cam.position.copy(c).addScaledVector(dir, d); cam.lookAt(c); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      for (let i = 0; i < 8; i++) { p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam); if (Math.abs(p.x) > 0.93 || Math.abs(p.y) > 0.9) return false; }
      return true;
    };
    while (!fits() && d < 6) d *= 1.06;
    const hidden = [], hide = o => { if (o?.visible) { o.visible = false; hidden.push(o); } };
    for (const e of bench.entities.values()) if (!ids.has(e.id)) hide(e.group);
    for (const q of bench.plugs.values()) if (!ids.has(q.owner.id)) { hide(q.mesh); hide(q.cableMesh); }
    for (const o of [bench.memo, bench.markers, bench.ring, bench.grid, bench.selMarks, bench.hlMarks, bench.wifiLines, bench.hoverMark]) hide(o);
    const r = bench.renderer, out = document.createElement('canvas'); out.width = w; out.height = h;
    try {
      r.setPixelRatio(1); r.setSize(w * 1.5, h * 1.5, false); r.shadowMap.needsUpdate = true; r.render(bench.scene, cam);
      out.getContext('2d').drawImage(r.domElement, 0, 0, w, h);
    } finally {
      hidden.forEach(o => { o.visible = true; }); r.shadowMap.needsUpdate = true; bench._resize();
      if (bench.fx) bench.composer.render(); else r.render(bench.scene, bench.camera);      // the page never shows the other picture
    }
    // One mark per row of the parts list, at the first object of that kind: the number stands beside the part, a line leads to it.
    const marks = [];
    doc.parts.forEach((row, i) => {
      const e = ents.find(x => (row.obj ? x.id === row.obj : x.type === row.type && x.type !== 'custom')); if (!e) return;
      b.setFromObject(e.group); b.getCenter(p); p.y = b.max.y; p.project(cam);
      const px = (p.x + 1) / 2, py = (1 - p.y) / 2; if (px < 0.02 || px > 0.98 || py < 0.03 || py > 0.97) return;
      const a = Math.atan2((py - 0.5) * h / w, px - 0.5); marks.push({ n: i + 1, px, py, x: px + Math.cos(a) * 0.06, y: py + Math.sin(a) * 0.06 * w / h });
    });
    for (let k = 0; k < 60; k++) for (const a of marks) for (const q of marks) {
      if (a === q) continue; let dx = a.x - q.x, dy = (a.y - q.y) * h / w; const l = Math.hypot(dx, dy); if (l > 0.05) continue;
      if (l < 1e-4) { dx = 0.01 * (a.n - q.n); dy = 0.004; } const s = (0.051 - l) / 2 / Math.max(l, 0.004); a.x += dx * s; a.y += dy * s * w / h; q.x -= dx * s; q.y -= dy * s * w / h;
    }
    for (const m of marks) { m.x = Math.min(0.975, Math.max(0.025, m.x)); m.y = Math.min(0.96, Math.max(0.04, m.y)); }
    return { canvas: out, marks };
  }

  /** Small pictures of the parts, one per kind. */
  async function pictures(doc) {
    const pics = {}, rows = doc.parts.filter(p => p.type);
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(240, 240); r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(0.4, 1, 0.6); scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.001, 20), { buildPlug } = await import('/models/plugs.js');
    for (const row of rows) {
      try {
        const bd = catalog.boards[row.type], p = catalog.peripherals[row.type], props = row.obj ? bench.entities.get(row.obj)?.obj.props : undefined;
        const o = bd ? await (await import(`/models/${bd.model}.js`)).build() : p?.model ? await (await import(`/models/${p.model}.js`)).build({ ...(p.opts || {}), props }) : buildPlug(p?.cable?.plug || p?.selfPlug || 'microsd');
        scene.add(o); const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
        cam.position.copy(c).add(new THREE.Vector3(0.55, 0.62, 0.75).normalize().multiplyScalar(Math.max(s.x, s.y, s.z) * 2.3)); cam.lookAt(c); r.render(scene, cam);
        const cv = document.createElement('canvas'); cv.width = cv.height = 240; cv.getContext('2d').drawImage(r.domElement, 0, 0); pics[row.obj || row.type] = cv; scene.remove(o);
      } catch (err) { console.warn('picture failed', row.type, err); }
      await nap(0);
    }
    pm.dispose(); r.dispose(); r.forceContextLoss();
    return pics;
  }

  async function render(doc) {
    // The bench may still be drawing what was just added.
    await bench._applying; for (let i = 0; i < 40 && !bench.ready; i++) await nap(250);
    await document.fonts?.ready;
    const pics = await pictures(doc).catch(() => ({})), ph = photo(doc), pages = drawPages(doc, { photo: ph, pics });
    for (let i = 0; i < pages.length; i++) {
      const blob = await new Promise(ok => pages[i].toBlob(ok, 'image/jpeg', 0.9));
      const res = await fetch(`/api/doc/${doc.id}/${i + 1}.jpg?of=${pages.length}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `업로드 실패 (${res.status})`);
    }
  }
  if (!viewer) {
    net.on('open', () => net.post('renderer'));
    net.on('render', m => render(m.doc).catch(err => { console.error(err); net.post('renderFailed', { doc: m.doc.id, error: err.message }); }));
  }

  // ------------------------------------------------------------ the printer at work
  net.on('print', m => {
    const old = jobs.get(m.printer);
    if (m.phase === 'print') { old?.sheet?.removeFromParent(); jobs.set(m.printer, { ...m, t0: performance.now(), done: 0 }); motor(m.ms); for (let i = 1; i <= m.pages; i++) pageTexture(m.doc, i); }
    else if (m.phase === 'spool') { if (!old || old.phase !== 'print') jobs.set(m.printer, { ...m, t0: performance.now() }); }
    else { jobs.set(m.printer, { ...m, t0: performance.now() }); toast(m.error, true); }
  });
  const powered = e => { const s = bench.entities.get(bench.conns[`${e.id}:ac`]?.obj); return !!s && s.obj.props.on !== false; };
  const linked = e => bench.entities.get(bench.conns[`${e.id}:usb`]?.obj)?.per?.role === 'pc';

  bench.frameHooks.push(() => {
    const now = performance.now();
    for (const e of bench.entities.values()) {
      if (e.per?.role !== 'printer' || !e.group?.userData.show) continue;
      const u = e.group.userData, j = jobs.get(e.id), on = powered(e);
      let led = on ? 1.6 : 0;
      if (!on) u.show({ on: false });
      else if (!j) u.show(linked(e) ? {} : { title: 'PC 연결 안 됨', sub: 'USB 케이블을 확인하세요' });
      else if (j.phase === 'error') { u.show({ title: '인쇄 실패', sub: '다시 시도하세요' }); if (now - j.t0 > 7000) jobs.delete(e.id); }
      else if (j.phase === 'spool') { u.show({ title: '문서 받는 중', sub: j.title }); led = 1.2 + Math.sin(now / 140) * 1.2; if (now - j.t0 > 130000) jobs.delete(e.id); }
      else led = printing(e, j, now) ? 1.2 + Math.sin(now / 90) * 1.2 : led;
      if (Math.abs(u.led.material.emissiveIntensity - led) > 0.05) u.led.material.emissiveIntensity = led;
    }
  });

  /** One frame of sheets coming out: the last page first, so page 1 ends up on top. */
  function printing(e, j, now) {
    const paper = bench.entities.get(j.paper), t = now - j.t0 - WARM, n = j.pages, i = Math.floor(t / PAGE_MS);
    if (t < 0) { if (paper?.group) paper.group.visible = false; e.group.userData.show({ title: '예열 중', sub: j.title, k: 0 }); return true; }
    if (i >= n || (paper && !paper.obj.props.at)) {
      if (paper?.group) paper.group.visible = true;
      j.sheet?.removeFromParent(); jobs.delete(e.id); bench.shadowSoon();
      toast(`"${j.title}" 가이드가 나왔습니다. 종이를 더블클릭하면 읽고, 끌면 옮길 수 있습니다`);
      return false;
    }
    if (paper?.group) paper.group.visible = false;
    if (!j.sheet) {
      j.sheet = new THREE.Group(); e.group.add(j.sheet); j.sheet.position.set(...TRAY.pos); j.sheet.rotation.x = TRAY.tilt; j.lying = 0;
      j.move = new THREE.Mesh(sheetGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.86, side: THREE.DoubleSide })); j.move.layers.enable(AO_LAYER); j.move.castShadow = j.move.receiveShadow = true; j.sheet.add(j.move);
    }
    while (j.lying < i) {                                 // sheets that are already out stay in the tray
      const m = new THREE.Mesh(sheetGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.86, map: pageTexture(j.doc, n - j.lying) })); m.position.y = j.lying * 0.0003; m.rotation.y = Math.sin(j.lying * 3) * 0.004; m.receiveShadow = true; m.layers.enable(AO_LAYER); j.sheet.add(m); j.lying++;
    }
    const base = pageTexture(j.doc, n - i);
    if (j.page !== i && base.image?.complete) { j.page = i; j.map?.dispose(); j.map = base.clone(); j.map.needsUpdate = true; j.move.material.map = j.map; j.move.material.needsUpdate = true; }
    // Only the part that has left the slot is drawn: the sheet grows out of it, foot of the page first.
    const p = (t % PAGE_MS) / PAGE_MS, k = Math.max(0.012, Math.min(1, p / 0.8)), drop = Math.max(0, (p - 0.8) / 0.2), free = -TRAY.pos[2] + TRAY.slotZ + 0.004;
    j.map?.repeat.set(1, k);
    j.move.scale.z = k; j.move.position.z = (1 - drop) * (free + A4[1] * k / 2) + drop * 0;
    const lift = 0.03 * k * (1 - drop) ** 2; j.move.rotation.x = -lift; j.move.position.y = 0.0004 + j.lying * 0.0003 + (1 - drop) * 0.004 + Math.sin(lift) * A4[1] * k / 2;
    e.group.userData.show({ title: `인쇄 중 ${i + 1}/${n}`, sub: j.title, k: (i + Math.min(1, p / 0.8)) / n });
    bench.shadowSoon();
    return true;
  }

  // A quiet motor and the rustle of each sheet.
  let audio = null;
  function motor(ms) {
    try {
      audio ||= new AudioContext(); if (audio.state !== 'running') return;
      const t = audio.currentTime, len = ms / 1000, buf = audio.createBuffer(1, audio.sampleRate, audio.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(), o = audio.createOscillator(), og = audio.createGain(); src.buffer = buf; src.loop = true; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.012, t + 0.5);
      for (let i = 0; i * PAGE_MS / 1000 + WARM / 1000 < len; i++) { const a = t + WARM / 1000 + i * PAGE_MS / 1000; g.gain.setValueAtTime(0.012, a); g.gain.linearRampToValueAtTime(0.04, a + 0.15); g.gain.linearRampToValueAtTime(0.012, a + 1.2); }
      g.gain.linearRampToValueAtTime(0, t + len + 0.3); o.type = 'triangle'; o.frequency.value = 118; og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.008, t + 0.6); og.gain.setValueAtTime(0.008, t + len - 0.2); og.gain.linearRampToValueAtTime(0, t + len + 0.2);
      src.connect(f).connect(g).connect(audio.destination); o.connect(og).connect(audio.destination); src.start(t); o.start(t); src.stop(t + len + 0.4); o.stop(t + len + 0.4);
    } catch { /* no sound is fine */ }
  }

  // ------------------------------------------------------------ reading a sheet
  let reader = null;
  /** Pick the paper up: it flies from where it lies to the middle of the screen, and back when closed. */
  function read(e) {
    if (reader) reader.close(true);
    const { doc, pages: n = 1, title } = e.obj.props;
    const el = document.createElement('section'); el.className = 'reader'; el.tabIndex = -1;
    el.innerHTML = `<div class="reader-stage"><div class="reader-paper"><img alt="" draggable="false"></div></div>
      <header><b>${esc(title || '가이드')}</b><span class="reader-n"></span><span class="grow"></span>
        <button type="button" data-a="pdf" class="primary">PDF로 저장</button><button type="button" data-a="jpg">이 쪽만 그림으로</button><button type="button" data-a="real" title="내 컴퓨터에 연결된 프린터로 인쇄">실제 프린터로</button><button type="button" data-a="close">내려놓기</button></header>
      <button type="button" class="reader-turn prev" data-a="prev" title="이전 쪽 (←)">‹</button><button type="button" class="reader-turn next" data-a="next" title="다음 쪽 (→)">›</button>
      <nav>${Array.from({ length: n }, (_, i) => `<button type="button" data-p="${i + 1}"><img src="/api/doc/${doc}/${i + 1}.jpg" alt="${i + 1}쪽" draggable="false"></button>`).join('')}</nav>`;
    document.body.appendChild(el);
    const stage = el.querySelector('.reader-stage'), paper = el.querySelector('.reader-paper'), img = paper.querySelector('img');
    let page = 0, zoom = 1, pan = [0, 0];
    const place = () => { paper.style.transform = `translate(${pan[0]}px, ${pan[1]}px) scale(${zoom})`; stage.classList.toggle('zoomed', zoom > 1); };
    const go = (p, side = 1) => {
      p = Math.min(n, Math.max(1, p)); if (p === page) return;
      const first = !page; page = p; const old = first ? null : img.cloneNode(); img.src = `/api/doc/${doc}/${p}.jpg`;
      if (old) { old.className = `leaving ${side > 0 ? 'l' : 'r'}`; paper.appendChild(old); old.addEventListener('animationend', () => old.remove()); }
      el.querySelector('.reader-n').textContent = `${p} / ${n}`; el.querySelectorAll('nav button').forEach((b, i) => b.classList.toggle('on', i + 1 === p));
      el.querySelector('.prev').disabled = p === 1; el.querySelector('.next').disabled = p === n; pan = zoom > 1 ? [0, (zoom - 1) * paper.offsetHeight / 2] : [0, 0]; place();
    };
    /** The CSS transform that puts the page exactly over the sheet as seen in the 3D view. */
    const lying = () => {
      if (!e.group) return null;
      e.group.updateMatrixWorld(true);
      const r = paper.getBoundingClientRect(), v = bench.canvas.getBoundingClientRect(), w = r.width, h = r.height;
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = new THREE.Vector3(a * A4[0] / 2, 0, b * A4[1] / 2).applyMatrix4(e.group.matrixWorld).project(bench.camera); return p.z < 1 ? [(p.x + 1) / 2 * v.width + v.left - r.left, (1 - p.y) / 2 * v.height + v.top - r.top] : null; });
      return q.every(Boolean) ? quad(w, h, q) : null;
    };
    const fly = async (from, to) => { if (from && paper.animate) await paper.animate([{ transform: from }, { transform: to }], { duration: 420, easing: 'cubic-bezier(.3,.7,.2,1)' }).finished.catch(() => {}); };
    const close = async now => {
      if (reader !== me) return; reader = null; removeEventListener('keydown', keys, true); el.classList.add('closing');
      zoom = 1; pan = [0, 0]; place();
      if (!now) { const m = lying(); if (m) await fly('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)', m); }
      if (e.group) e.group.visible = true; el.remove();
    };
    const save = url => { const a = document.createElement('a'); a.href = url; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); };
    const acts = {
      close: () => close(), prev: () => go(page - 1, -1), next: () => go(page + 1, 1),
      pdf: () => { save(`/api/doc/${doc}.pdf?save=1`); toast('PDF 파일로 저장했습니다 (다운로드 폴더)'); }, jpg: () => { save(`/api/doc/${doc}/${page}.jpg?save=1`); toast(`${page}쪽을 그림으로 저장했습니다 (다운로드 폴더)`); },
      real: () => open(`/api/doc/${doc}.pdf`, '_blank'),
    };
    el.addEventListener('click', ev => { const a = ev.target.closest('[data-a]')?.dataset.a, p = ev.target.closest('[data-p]')?.dataset.p; if (a) acts[a](); else if (p) go(+p, +p - page); else if (ev.target === stage && !moved) close(); });
    const keys = ev => {
      const f = { Escape: acts.close, ArrowLeft: acts.prev, ArrowRight: acts.next, PageUp: acts.prev, PageDown: acts.next }[ev.code];
      if (f) { f(); ev.preventDefault(); ev.stopImmediatePropagation(); }
    };
    addEventListener('keydown', keys, true);
    stage.addEventListener('wheel', ev => {
      ev.preventDefault();
      // Touchpad: a two-finger swipe slides the zoomed page, a pinch (Ctrl+wheel) zooms with a bigger factor.
      if (input.pad(ev) && !ev.ctrlKey) { if (zoom > 1) { pan = [pan[0] - ev.deltaX, pan[1] - ev.deltaY]; place(); } return; }
      const r = stage.getBoundingClientRect(), x = ev.clientX - r.left - r.width / 2, y = ev.clientY - r.top - r.height / 2, z = Math.min(5, Math.max(1, zoom * Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0016))));
      pan = z === 1 ? [0, 0] : [x - (x - pan[0]) * z / zoom, y - (y - pan[1]) * z / zoom]; zoom = z; place();
    }, { passive: false });
    let moved = false;
    stage.addEventListener('pointerdown', ev => {
      moved = false; if (zoom <= 1) return; const x = ev.clientX - pan[0], y = ev.clientY - pan[1]; stage.setPointerCapture(ev.pointerId);
      const mv = q => { moved = true; pan = [q.clientX - x, q.clientY - y]; place(); }, up = () => { stage.removeEventListener('pointermove', mv); stage.removeEventListener('pointerup', up); }; stage.addEventListener('pointermove', mv); stage.addEventListener('pointerup', up);
    });
    paper.addEventListener('dblclick', () => { zoom = zoom > 1 ? 1 : 2; pan = zoom > 1 ? [0, paper.offsetHeight / 2] : [0, 0]; place(); });
    const me = reader = { close, go, id: e.id };
    go(1); el.focus();
    const m = lying(); if (e.group) e.group.visible = false;
    fly(m, 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)');
  }

  // ------------------------------------------------------------ choosing what to print
  /** The "실험 가이드 인쇄" list, used in the PC app and in a window of its own. */
  function mount(host, printer, picked) {
    const draw = async () => {
      let r; try { r = await net.send('guides'); } catch (err) { host.innerHTML = `<div class="pc-pad"><p>${esc(err.message)}</p></div>`; return; }
      if (!host.isConnected) return;
      const pr = r.printers.find(p => p.id === printer) || r.printers.find(p => !p.problem) || r.printers[0];
      host.innerHTML = `<div class="pc-pad guide-app"><p>책상 위 실험을 <b>실물로 똑같이 만들기</b> 위한 준비물·배선·설치 순서를 A4로 인쇄합니다.</p>
        <div class="guide-list">${r.targets.map(t => `<button type="button" data-t="${esc(t.id)}" class="${t.boards.includes(picked) ? 'on' : ''}"><b>${esc(t.title)}</b><small>${esc(t.sub)}</small><i>인쇄</i></button>`).join('') || '<p class="muted">책상에 보드가 없습니다. 부품 선반의 "실험 세트"를 먼저 놓으세요.</p>'}</div>
        <p class="guide-pr ${!pr || pr.problem ? 'bad' : ''}">${!pr ? '프린터가 없습니다. <button type="button" data-add>프린터 놓기</button>' : pr.problem ? esc(pr.problem) : `프린터 ${pr.busy ? '인쇄 중 (이어서 인쇄됩니다)' : '준비됨'}`}</p></div>`;
      host.querySelectorAll('[data-t]').forEach(b => {
        b.onclick = async () => {
          if (b.disabled) return; b.disabled = true; b.querySelector('i').textContent = '만드는 중…';
          try { await net.send('print', { board: b.dataset.t, printer: pr?.id }); b.querySelector('i').textContent = '나오는 중'; lookAt(pr.id); } catch (err) { fail(err); b.querySelector('i').textContent = '인쇄'; }
          b.disabled = false; setTimeout(draw, 1500);
        };
        b.onpointerenter = () => { const t = r.targets.find(x => x.id === b.dataset.t); bench.sel = new Set(t.ids.map(i => bench.entities.get(i)).filter(e => e?.group)); };      // show which things are meant
        b.onpointerleave = () => { bench.sel = new Set(bench.selected ? [bench.selected] : []); };
      });
      const add = host.querySelector('[data-add]'); if (add) add.onclick = () => net.send('kit', { kit: 'printer' }).then(() => setTimeout(draw, 400)).catch(fail);
    };
    draw();
    return draw;
  }
  let win = null;
  function openPicker(printer, picked) {
    win?.remove(); win = document.createElement('section'); win.className = 'float guidewin';
    win.innerHTML = '<header><b>실험 가이드 인쇄</b><span class="grow"></span><button type="button" title="닫기">×</button></header><div></div>';
    document.body.appendChild(win); win.querySelector('header button').onclick = () => { win.remove(); win = null; }; mount(win.lastElementChild, printer, picked);
  }
  /** Bring the printer's tray into view. */
  function lookAt(id) {
    const e = bench.entities.get(id); if (!e?.group) return;
    const c = new THREE.Vector3(0, 0.2, 0.02).applyMatrix4(e.group.matrixWorld), a = e.obj.rotY || 0;
    bench.flyTo(c.clone().add(new THREE.Vector3(Math.sin(a) * 0.62 - Math.cos(a) * 0.2, 0.52, Math.cos(a) * 0.62 + Math.sin(a) * 0.2)), c, 900);
  }
  return { read, openPicker, mount, lookAt, jobs, render, drawPages, photo, pictures };
}

/** matrix3d(...) that maps a w x h box (origin at its centre, as CSS does it) onto the four points q (relative to its top left corner). */
function quad(w, h, q) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q.map(([x, y]) => [x - w / 2, y - h / 2]);
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-6) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / det, k = (dx1 * dy3 - dx3 * dy1) / det;
  // unit square -> quad, preceded by box -> unit square (u = x / w + 1/2, v = y / h + 1/2)
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
  const A = [a / w, b / h, a / 2 + b / 2 + x0, d / w, e / h, d / 2 + e / 2 + y0, g / w, k / h, g / 2 + k / 2 + 1], s = 1 / A[8];
  const [m0, m1, m2, m3, m4, m5, m6, m7] = A.map(v => v * s);
  return `matrix3d(${[m0, m3, 0, m6, m1, m4, 0, m7, 0, 0, 1, 0, m2, m5, 0, 1].map(v => +v.toFixed(8)).join(',')})`;
}
