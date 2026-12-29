// Page wiring: floating info card, parts menu, console/packet drawer, chat, and
// "sit at this monitor" control mode. The 3D work is in bench.js.
import { Terminal } from '/node_modules/@xterm/xterm/lib/xterm.mjs';
import { FitAddon } from '/node_modules/@xterm/addon-fit/lib/addon-fit.mjs';
import * as net from './net.js';
import { isViewer, initViewer } from './mobile.js';
import { Bench, PIN_OF_LINE, placeObject } from './bench.js';
import { Displays, keyEvent, pointerEvents, buttonEvent, wheelEvents } from './display.js';
const pointerAt = pointerEvents;
const wheelSteps = n => Array.from({ length: Math.min(10, Math.abs(n)) }, () => wheelEvents(n)).flat();
import { CameraFeeds } from './camera.js';
import { PartsShelf } from './parts.js';
import { initWorkstation } from './workstation.js';
import { initChat } from './chat.js';
import { initPrint } from './print.js';
import { input, wheelStepper } from './wheel.js';
import { describe, STATE_LABEL, alertBox, PLUG_KO, acts, btn, facts, dot, toggle, select, fold, code, expBox, note as hint } from './card.js';
import { icon, face } from './icons.js';
import { ask } from './ask.js';
import { clampToDesk } from '/models/room.js';
import * as THREE from 'three';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const catalog = await (await fetch('/api/catalog')).json();

// ---------------------------------------------------------------- feedback
function toast(msg, bad = false, action = null) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = msg;
  if (action) { const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label; b.onclick = () => { el.remove(); action.fn(); }; el.appendChild(b); }
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), action ? 8000 : bad ? 6000 : 3500);
}
const tooltip = $('#tooltip');
function showHover(info, x, y) {
  if (!info || !$('#ctx').hidden) { tooltip.hidden = true; return; }
  tooltip.innerHTML = `<b>${esc(info.title)}</b>${esc(info.desc)}${info.extra ? `<i>${esc(info.extra)}</i>` : ''}`;
  tooltip.hidden = false;
  const w = tooltip.offsetWidth, h = tooltip.offsetHeight;
  tooltip.style.left = Math.min(innerWidth - w - 8, x + 16) + 'px';
  tooltip.style.top = Math.min(innerHeight - h - 8, y + 16) + 'px';
}

/** Let a floating panel be dragged by its header; its place is remembered. */
function makeDraggable(el, handle, key) {
  const place = (x, y) => {
    el.style.left = clamp(x, 0, innerWidth - 60) + 'px'; el.style.top = clamp(y, 0, innerHeight - 40) + 'px';
    el.style.right = 'auto'; el.style.bottom = 'auto';
  };
  try { const s = JSON.parse(localStorage.getItem(`lab.pos.${key}`)); if (s) place(s[0], s[1]); } catch { /* default position */ }
  // Keep a moved panel on the page: when the window shrinks, and when the panel itself grows.
  const keep = () => {
    if (!el.isConnected) { removeEventListener('resize', keep); size.disconnect(); return; }
    if (el.hidden || el.style.left === '' || el.style.left === 'auto') return;
    const r = el.getBoundingClientRect(), x = clamp(r.left, 0, Math.max(0, innerWidth - r.width)), y = clamp(r.top, 0, Math.max(0, innerHeight - r.height - 64));          // and clear of the tool bar
    if (Math.abs(x - r.left) > 1 || Math.abs(y - r.top) > 1) place(x, y);
  };
  const size = new ResizeObserver(keep); size.observe(el);
  addEventListener('resize', keep);
  handle.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    handle.setPointerCapture(e.pointerId);
    const move = ev => place(ev.clientX - dx, ev.clientY - dy);
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up);
      const b = el.getBoundingClientRect(); localStorage.setItem(`lab.pos.${key}`, JSON.stringify([b.left, b.top]));
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up);
  });
}

const fail = err => toast(err.message, true);
// The cover over the page while the bench is being built (it is in the page from the first paint).
function loaded() { const el = $('#loading'); if (!el || el.classList.contains('done')) return; el.classList.add('done'); setTimeout(() => el.remove(), 600); }
setTimeout(loaded, 20000);          // never leave the page covered, whatever went wrong
const view = $('#view');
// On a phone the lab is for looking only: walk around with a thumb stick, nothing can be changed (see mobile.js).
const VIEWER = isViewer();
if (VIEWER) net.setViewer();
const bench = new Bench(view, catalog, {
  send: net.send, post: net.post, toast,
  okToUnplug: key => okToUnplug(key),
  onSelect: renderCard,
  onHover: showHover,
  onHint: t => setHint(t),
  onContext: (h, x, y) => openMenu(h, x, y),
  onProgress: (n, of) => { if (!$('#loading')) return; $('#loading-text').textContent = `부품 놓는 중 ${n} / ${of}`; $('#loading-bar').style.width = `${Math.round(10 + 85 * n / of)}%`; },
  onReady: () => loaded(),
  onActivate: e => {
    if (e.per?.role === 'printer') print.openPicker(e.id);
    else if (e.per?.role === 'paper') print.read(e);
    else if (e.per?.role === 'pc') ws.openPC(e);
    else if (e.per?.role === 'display' && ws.pcOf(e)) ws.openPC(ws.pcOf(e));
    else if (e.per?.role === 'display') enterControl(e);
    else if (e.per?.role === 'power-strip') act('switch', e);
    else if (e.per?.gpio === 'in') { net.post('sensorInput', { id: e.id, down: true }); setTimeout(() => net.post('sensorInput', { id: e.id, down: false }), 500); toast(e.per.kind === 'pir' ? '움직임을 감지시켰습니다' : '버튼을 눌렀다 뗐습니다'); }
    else if (e.board) openConsole(e.id);
    else bench.focus(e);
  },
});
const DEFAULT_HINT = '끌기: 옮기기 · 더블클릭: 사용/뽑기 · 우클릭: 메뉴 · 빈 곳 끌기: 시점 회전 · 우클릭 끌기: 시점 이동';
function setHint(t) { $('#hint').textContent = t || DEFAULT_HINT; $('#hint').classList.toggle('idle', !t); }
setHint('');
const displays = new Displays(bench, $('#vnc-pool'));
const cameras = new CameraFeeds(bench);
const liveInfo = {};      // board id -> latest report from its guest agent
const print = initPrint({ bench, net, toast, catalog, viewer: VIEWER });
const ws = initWorkstation({ bench, net, toast, makeDraggable, liveInfo, print });
displays.pcHook = ws;
import('/models/plugs.js').then(m => { bench.plugInfo = m.PLUG_INFO; }).catch(() => {});

// --------------------------------------------------------------- parts menu
/** A free spot on the desk near (x, z): steps aside until nothing else is there. */
function freeSpot(x, z, r = 0.07) {
  const taken = (px, pz) => [...bench.entities.values()].some(e => e.group && Math.hypot(e.group.position.x - px, e.group.position.z - pz) < r + (e.radius || 0.03) * 0.8);
  for (let i = 0; i < 40; i++) {
    const a = i * 2.4, d = 0.05 * Math.sqrt(i);
    const [px, pz] = clampToDesk(x + Math.cos(a) * d * 2, z + Math.sin(a) * d * 2, 0.07);
    if (!taken(px, pz)) return [px, pz];
  }
  return clampToDesk(x, z, 0.07);
}
const addAt = async (type, x, z, props, rotY = 0) => { const [px, pz] = clampToDesk(x, z, 0.05); return net.send('add', { type, pos: [px, 0, pz], props, rotY }); };
const plugIn = (plug, obj, port) => net.send('connect', { plug, obj, port });

/** A mains socket that is free: on an existing strip, or on a new one. */
async function freeOutlet(x, z) {
  for (const e of bench.entities.values()) {
    if (e.per?.role !== 'power-strip') continue;
    const port = e.ports.find(p => !bench.occupant(e.id, p.id) && !reserved.has(`${e.id}:${p.id}`));
    if (port) { reserved.add(`${e.id}:${port.id}`); return [e.id, port.id]; }
  }
  const s = await addAt('power_strip', x, Math.min(z, -0.45), {});
  reserved.add(`${s.id}:o1`);
  return [s.id, 'o1'];
}
const reserved = new Set();

/** Sets: several parts at once, already plugged together. */
async function addKit(kit, x, z) {
  reserved.clear();
  if (kit.startsWith('set:') || kit === 'printer') {
    const r = await net.send('kit', { kit: kit.replace('set:', ''), near: [x, z] });
    toast(r.note || (kit === 'printer' ? '프린터를 PC 옆에 놓고 연결했습니다. 더블클릭하면 가이드를 인쇄합니다' : `"${r.title}" 세트를 놓았습니다. 보드가 켜지면 실험이 저절로 시작됩니다`));
    const w = kit === 'printer' ? 0.7 : 0.95;
    bench.flyTo(new THREE.Vector3(r.at[0], w * 0.95, r.at[1] + w), new THREE.Vector3(r.at[0], 0.05, r.at[1]), 800);
    return;
  }
  if (kit === 'jetson' || kit === 'rdk') {
    const type = kit === 'jetson' ? 'jetson-nano' : 'rdk-x5';
    const board = await addAt(type, x, z);
    const sd = await addAt('microsd', x - 0.12, z + 0.05, { image: type });
    const ad = await addAt(kit === 'jetson' ? 'power_barrel' : 'power_usbc', x - 0.05, z - 0.2);
    await plugIn(`${sd.id}:self`, board.id, 'microsd');
    await plugIn(`${ad.id}:dc`, board.id, kit === 'jetson' ? 'dc' : 'power');
    const [strip, outlet] = await freeOutlet(x - 0.25, z - 0.3);
    await plugIn(`${ad.id}:ac`, strip, outlet);
    toast('보드 세트를 놓았습니다. 멀티탭 스위치가 켜져 있으면 바로 부팅합니다');
    return;
  }
  if (kit === 'arm') {
    // The arm goes to the nearest desk edge (the server decides where its clamp fits); blocks and the drop zone in front of it.
    const board = bench.selected?.board ? bench.selected : null;
    const arm = await net.send('add', { type: 'piper_arm', pos: [x, 0, z], props: {} });
    const c = Math.cos(arm.rotY || 0), s = Math.sin(arm.rotY || 0);
    const front = (fwd, left) => [arm.pos[0] + left * c + fwd * s, arm.pos[2] - left * s + fwd * c];
    for (const [t, f, l, props] of [['block', 0.27, 0.09, { color: 'red' }], ['block', 0.22, 0.0, { color: 'blue' }], ['drop_zone', 0.28, -0.12, {}]]) { const [px, pz] = front(f, l); await net.send('add', { type: t, pos: [px, 0, pz], props }); }
    const [strip, outlet] = await freeOutlet(arm.pos[0], arm.pos[2]);
    await plugIn(`${arm.id}:ac`, strip, outlet);
    const usb = board && (board.ports || []).find(p => /^usb\d/.test(p.id) && !bench.occupant(board.id, p.id));
    if (usb) await plugIn(`${arm.id}:can`, board.id, usb.id);
    // The camera stands beside the work area, its boom reaching over it (lens above a point 0.3 m in front of the arm).
    const [cx, cz] = front(0.3, 0.3);
    const cam = await net.send('add', { type: 'cam_stand', pos: [cx, 0, cz], props: {}, rotY: (arm.rotY || 0) - Math.PI / 2 });
    const usb2 = board && (board.ports || []).find(p => /^usb\d/.test(p.id) && p.id !== usb?.id && !bench.occupant(board.id, p.id));
    if (usb2) await plugIn(`${cam.id}:usb`, board.id, usb2.id);
    toast(usb ? '로봇팔을 보드에 연결했습니다. 팔을 선택해 "프로그램 설치"를 누르세요' : '로봇팔을 놓았습니다. CAN-USB 케이블을 보드의 USB에 꽂으세요 (보드를 선택하고 추가하면 자동 연결)');
    return;
  }
  // Screen, keyboard and mouse: wired to the selected board or PC when there is one.
  let host = kit === 'desk' ? bench.selected : null;
  if (kit === 'pc') {
    host = await addAt('pc_tower', x + 0.45, z - 0.15);
    const [strip, outlet] = await freeOutlet(x + 0.3, z - 0.4);
    await plugIn(`${host.id}:ac`, strip, outlet);
    host = { id: host.id, per: { role: 'pc' }, ports: [{ id: 'usb3' }, { id: 'usb4' }, { id: 'usb1' }, { id: 'usb2' }] };
  }
  const mon = await addAt('monitor', x, z - 0.25), kb = await addAt('keyboard', x, z + 0.12), ms = await addAt('mouse', x + 0.32, z + 0.12);
  if (host?.board || host?.per?.role === 'pc') {
    const usb = (host.ports || []).filter(p => /^usb\d/.test(p.id) && !bench.occupant(host.id, p.id)).map(p => p.id);
    const video = host.board ? host.board.displayPorts.find(p => !bench.occupant(host.id, p)) : 'hdmi';
    if (video === 'hdmi') await plugIn(`${mon.id}:hdmi`, host.id, 'hdmi');
    if (usb[0]) await plugIn(`${kb.id}:usb`, host.id, usb[0]);
    if (usb[1]) await plugIn(`${ms.id}:usb`, host.id, usb[1]);
    toast(kit === 'pc' ? 'PC 세트를 놓았습니다. 모니터를 더블클릭하면 PC 화면이 열립니다' : '모니터·키보드·마우스를 연결했습니다');
  } else toast('모니터·키보드·마우스를 놓았습니다. 보드를 먼저 선택하고 추가하면 자동으로 연결됩니다');
}

// --------------------------------------------------------------- parts shelf
const shelf = new PartsShelf($('#parts'), catalog, (item, cx, cy) => {
  // Dropped on the bench: there. Clicked: the middle of the view.
  const at = cx == null ? { clientX: innerWidth / 2 + ($('#parts').hidden ? 0 : 120), clientY: innerHeight * 0.55 } : { clientX: cx, clientY: cy };
  const p = bench.deskPoint(at) || bench.controls.target;
  let [x, z] = clampToDesk(p.x, p.z, 0.07);
  if (cx == null) [x, z] = freeSpot(x, z);
  if (item.kit) { addKit(item.kit, x, z).catch(fail); return; }
  net.send('add', { type: item.type, pos: [x, 0, z], props: item.props }).then(o => { const e = bench.entities.get(o.id); if (e) bench.select(e); }).catch(fail);
});
function setShelf(on, focus) { shelf.show(on, focus); $('#btn-parts').classList.toggle('on', on); localStorage.setItem('lab.parts', on ? '1' : '0'); }
$('#btn-parts').onclick = () => setShelf($('#parts').hidden, true);
$('#parts-close').onclick = () => setShelf(false);
setShelf(localStorage.getItem('lab.parts') !== '0');

// ------------------------------------------------------------- context menu
const menu = $('#ctx');
function openMenu(h, x, y) {
  const e = h?.entity, items = [];
  const add = (label, fn, key = '', ic = '', cls = '') => items.push({ label, fn, key, ic, cls });
  if (e) {
    if (!bench.sel.has(e)) bench.select(e);
    const role = e.per?.role;
    if (h.plug && bench.conns[h.plug.key]) add('뽑기', async () => { if (await okToUnplug(h.plug.key)) net.send('disconnect', { plug: h.plug.key }).catch(fail); }, '더블클릭', 'unplug');
    if (h.line && bench.viaOf(h.line.owner.kind === 'cable' ? h.line.owner.plugs[0] : h.line).length) add('선 원래대로 펴기', () => bench.setVia(h.line, []), '더블클릭', 'link');
    if (e.board) {
      add('콘솔 열기', () => openConsole(e.id), '더블클릭', 'terminal');
      if (bench.status[e.id]?.state === 'running') add('화면 보기', () => openScreen(e), '', 'screen');
      if (boardOn(e) || bench.status[e.id]?.state === 'halted') add(boardOn(e) ? '전원 끄기' : '다시 켜기', () => act('power', e), '', 'power');
      if (liveInfo[e.id]) add(e.obj.props.gui ? '데스크톱 화면 끄기' : '데스크톱 화면 켜기', () => act('gui', e), '', 'layout');
      add('이 실험 가이드 인쇄', () => print.openPicker(null, e.id), '', 'print');
      add('성능 측정', () => ws.openBench(e.id), '', 'gauge');
    }
    if (role === 'printer') add('가이드 인쇄…', () => print.openPicker(e.id), '더블클릭', 'print');
    if (role === 'paper') { add('들고 읽기', () => print.read(e), '더블클릭', 'paper'); add('PDF로 저장', () => { location.href = `/api/doc/${e.obj.props.doc}.pdf?save=1`; }, '', 'download'); }
    if (role === 'display') { add(ws.pcOf(e) ? 'PC 화면 열기' : '이 화면 조작하기', () => bench.api.onActivate(e), '더블클릭', 'screen'); if (!ws.pcOf(e)) add('큰 창으로 보기', () => act('popout', e), '', 'focus'); }
    if (role === 'pc') add('PC 화면 열기', () => ws.openPC(e), '더블클릭', 'pc');
    if (role === 'power-strip') add(e.obj.props.on === false ? '스위치 켜기' : '스위치 끄기', () => act('switch', e), '더블클릭', 'power');
    if (isCamera(e)) add('보드 모니터에 영상 띄우기', () => act('camview', e), '', 'screen');
    if (e.kind !== 'cable' && e.kind !== 'selfplug') add('90° 돌리기', () => bench.rotateSelected(90), 'R', 'rotate');
    add('가까이 보기', () => bench.focus(e), 'F', 'focus');
    add('복제', duplicate, 'Ctrl+D', 'copy');
    add(bench.sel.size > 1 ? `${bench.sel.size}개 치우기` : '치우기', () => act('remove', e), 'Del', 'trash', 'danger');
  } else {
    const p = bench.deskPoint({ clientX: x, clientY: y });
    add('부품 추가…', () => setShelf(true, true), 'Tab', 'plus');
    add(bench.tidy ? '선 정리 끄기' : '선 정리 켜기', () => setTidy(!bench.tidy), 'G', 'tidy');
    if (p) add('여기를 화면 가운데로', () => bench.flyTo(bench.camera.position.clone().add(p.clone().sub(bench.controls.target)), p, 400), '', 'focus');
    add('되돌리기', () => $('#btn-undo').click(), 'Ctrl+Z', 'undo');
  }
  menu.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}" class="${it.cls}">${icon(it.ic || 'cube')}<span>${esc(it.label)}</span><kbd>${esc(it.key)}</kbd></button>`).join('');
  menu.hidden = false; tooltip.hidden = true;
  menu.style.left = Math.min(x, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.min(y, innerHeight - menu.offsetHeight - 8) + 'px';
  menu.querySelectorAll('button').forEach(b => { b.onclick = () => { menu.hidden = true; items[b.dataset.i].fn(); }; });
}
addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; }, true);
menu.addEventListener('contextmenu', e => e.preventDefault());

// ---------------------------------------------------------------- info card
const nameOf = e => e.board?.short ? `${e.board.short} (${e.id})` : `${e.per?.title || e.type}`;
const gpio = {};
const pwm = {};           // board id -> { pin: [frequency, duty %] } reported by the GPIO library
const oled = {};          // board id -> picture of its SSD1306 display (base64, 1 bit per pixel)
let inet = [];            // routers that have an internet uplink          // board id -> { out, dir } of its header GPIO lines
const isCamera = e => ['usb-camera', 'csi-camera'].includes(e?.per?.role);
makeDraggable($('#card'), $('#card header'), 'card');
// Live picture in a webcam's card.
setInterval(() => {
  const img = $('#cam-preview'), e = bench.selected;
  if (img && isCamera(e) && !$('#card').hidden) { const url = cameras.preview(e); if (url) img.src = url; }
}, 400);
$('#card-close').onclick = () => bench.select(null);

/** Where each of this object's plugs is, and what is in each of its ports. */
function connectionRows(e) {
  const rows = [], plugName = t => PLUG_KO[t] || t;
  for (const p of [...e.plugs, ...(e.bodyPlug ? [e.bodyPlug] : [])]) {
    const h = bench.hostOf(p.key);
    const label = p.body ? '콘센트' : e.kind === 'cable' ? `한쪽 끝 ${p.cable.toUpperCase()}` : e.kind === 'selfplug' ? '꽂힌 곳' : plugName(p.type);
    if (h) rows.push({ label, on: true, html: `<span>${esc(nameOf(h.host))}<small>${esc(h.port.label)}</small></span><button type="button" class="mini" data-unplug="${esc(p.key)}">뽑기</button>` });
    else {
      // Not plugged in: offer every port it fits, so it can be connected without dragging.
      const c = bench._candidates(p);
      rows.push({ label, on: false, html: c.length ? `<select data-plug="${esc(p.key)}"><option value="">꽂을 곳 선택…</option>${c.map(x => `<option value="${esc(x.entity.id)}|${esc(x.port.id)}">${esc(nameOf(x.entity))} · ${esc(x.port.label)}</option>`).join('')}</select>` : '<span class="muted">꽂을 수 있는 빈 단자가 없습니다</span>' });
    }
  }
  for (const port of e.ports) {
    const who = bench.plugs.get(bench.occupant(e.id, port.id))?.owner;
    if (who) rows.push({ label: port.label, on: true, html: `<span>${esc(who.per?.title || who.id)}</span>` });
  }
  return rows;
}

const openFolds = new Set();      // folded parts the user has opened; they stay open for the next object too
let cardStale = false, cardHtml = '';
const cardBusy = () => { const c = $('#card'), a = document.activeElement; return c.matches(':hover') || (c.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName)); };
const cardRest = () => setTimeout(() => { if (cardStale && bench.selected && !cardBusy()) renderCard(bench.selected); }, 60);
$('#card').addEventListener('pointerleave', cardRest);
$('#card').addEventListener('focusout', cardRest);
// The selected board's experiment status, read from the board every 4 s while its card is open.
const expStat = {};
let expAsk = { id: null, at: 0, busy: false };
setInterval(() => {
  const e = bench.selected;
  if (!cardContext.expStat || document.hidden || $('#card').hidden || bench.sel.size > 1 || !e?.board || !e.obj.props.exp || bench.status[e.id]?.state !== 'running' || expAsk.busy) return;
  if (expAsk.id === e.id && Date.now() - expAsk.at < 4000) return;
  expAsk = { id: e.id, at: Date.now(), busy: true };
  net.send('expStatus', { id: e.id }).then(r => { expStat[e.id] = r; if (bench.selected === e) { renderCard(e); if (cardStale) redrawExp(e); } })
    .catch(err => { if (/unknown op/.test(err.message)) { cardContext.expStat = null; renderCard(bench.selected); } })      // a server from before this: no status box
    .finally(() => { expAsk.busy = false; });
}, 500);
/** Redraw only the status box: it holds nothing to click or type in, so this is safe while the pointer is on the card. */
function redrawExp(e) {
  const old = $('#card-body .expstat'), s = expStat[e.id];
  if (!old || $('#card').dataset.id !== e.id || s?.exp !== e.obj.props.exp) return;
  const t = document.createElement('template'); t.innerHTML = expBox(s);
  if (!old.isEqualNode(t.content.firstElementChild)) { old.replaceWith(t.content); cardHtml = ''; }
}
const cardContext = { bench, catalog, liveInfo, expStat: e => expStat[e.id], pinOfLine: PIN_OF_LINE, pc: e => ws.state(e.id), pcOf: e => ws.pcOf(e), sourceOf: e => displays.sourceOf(e), arm: e => arms[e.id] || {}, armHtml: e => armCard(e) };
function renderCard(e) {
  const card = $('#card');
  if (!e) { card.hidden = true; cardStale = false; return; }
  const head = (ic, color, title, sub, state) => {
    $('#card-face').innerHTML = icon(ic); card.style.setProperty('--tone', color);
    $('#card-title').textContent = title; $('#card-sub').textContent = sub;
    const st = $('#card-state'); st.hidden = !state; if (state) { st.className = `state ${state[0]}`; st.lastElementChild.textContent = state[1]; }
  };
  if (bench.sel.size > 1) {
    card.hidden = false; card.dataset.id = ''; cardStale = false; cardHtml = '';
    head('cube', '#7dd3fc', `${bench.sel.size}개 선택됨`, '하나를 끌면 함께 움직입니다', null);
    $('#card-body').innerHTML = acts(btn('data-act="dup"', 'copy', '모두 복제'), btn('data-act="remove"', 'trash', '모두 치우기', 'danger')) + '<p></p>';
    $('#card-body').querySelectorAll('[data-act]').forEach(b => { b.onclick = () => act(b.dataset.act, e); });
    return;
  }
  // Do not rebuild under the pointer or while something is being typed or picked: it is redrawn right after.
  const same = !card.hidden && card.dataset.id === e.id;
  if (same && cardBusy()) { cardStale = true; return; }
  cardStale = false;
  const [ic, color] = face(e), d = describe(e, { ...cardContext, inet, camError: cameras.realError, conn: connectionRows(e) });
  $('#pad-tip')?.remove();          // the phone view's opening tip sits where the card goes
  card.hidden = false; head(ic, color, d.title, d.sub, d.state);
  const html = d.html + `<footer>${btn('data-act="dup"', 'copy', '복제')}${btn('data-act="remove"', 'trash', '치우기', 'danger')}</footer>`;
  if (same && html === cardHtml) return;
  const scroll = same || card.dataset.id === '' && card.dataset.last === e.id ? $('#card-body').scrollTop : 0;
  card.dataset.id = card.dataset.last = e.id; cardHtml = html;
  const body = $('#card-body');
  body.innerHTML = html;
  body.querySelectorAll('[data-fold]').forEach(f => { f.open = openFolds.has(f.dataset.fold); f.ontoggle = () => { f.open ? openFolds.add(f.dataset.fold) : openFolds.delete(f.dataset.fold); }; });
  body.scrollTop = scroll;
  body.querySelectorAll('[data-copy]').forEach(b => { b.onclick = () => copyText(b.dataset.copy); });
  if (arms[e.id]) arms[e.id].fresh = true;          // fill in the live values on the next frame
  body.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => act(b.dataset.act, e); });
  body.querySelectorAll('[data-prop]').forEach(inp => {
    inp.oninput = () => { inp.previousElementSibling.textContent = `${inp.value} ${inp.dataset.unit}`; inp.style.setProperty('--p', `${(inp.value - inp.min) / (inp.max - inp.min) * 100}%`); };
    inp.onchange = () => net.send('prop', { id: e.id, key: inp.dataset.prop, value: Number(inp.value) });
  });
  body.querySelectorAll('[data-unplug]').forEach(b => { b.onclick = async () => { if (!await okToUnplug(b.dataset.unplug)) return; card.dataset.id = ''; net.send('disconnect', { plug: b.dataset.unplug }).catch(fail); }; });
  body.querySelectorAll('[data-plug]').forEach(s => { s.onchange = () => { if (!s.value) return; const [obj, port] = s.value.split('|'); card.dataset.id = ''; net.send('connect', { plug: s.dataset.plug, obj, port }).catch(fail); }; });
  body.querySelectorAll('[data-exp]').forEach(s => { s.onchange = async () => { if (!await okToChangeExp(e, s.value)) { s.value = e.obj.props.exp || ''; return; } card.dataset.id = ''; net.send('prop', { id: e.id, key: 'exp', value: s.value }).then(() => toast(s.value ? '실험을 시작합니다. 결과는 보드 화면에 나옵니다' : '실험을 멈췄습니다')).catch(fail); }; });
  body.querySelectorAll('[data-text]').forEach(inp => { inp.onchange = () => net.send('prop', { id: e.id, key: inp.dataset.text, value: inp.value.trim() }).catch(fail); });
  body.querySelectorAll('[data-wifi]').forEach(b => {
    b.onclick = () => {
      const r = bench.entities.get(b.dataset.wifi)?.obj.props;
      toast(`${r.ssid} 에 연결하는 중입니다…`);
      net.send('wifi', { board: e.id, ssid: r.ssid, psk: r.psk }).then(() => toast(`${r.ssid} 에 연결했습니다`)).catch(fail);
    };
  });
  body.querySelectorAll('[data-armhand]').forEach(b => { b.onclick = () => { if (handArm === e.id) { net.send('armHand', { id: e.id, point: null }).catch(() => {}); handArm = null; } else { handArm = e.id; toast('그리퍼를 잡았습니다. 화면을 누른 채 끌면 그 방향으로 당깁니다'); } handDrag = null; card.dataset.id = ''; renderCard(e); }; });
  body.querySelectorAll('[data-armbus]').forEach(sel => { sel.onchange = () => net.send('prop', { id: e.id, key: 'bus', value: sel.value }).then(() => toast(sel.value ? `${sel.value} 와 CAN 선을 병렬로 이었습니다 (같은 버스)` : 'CAN 버스를 분리했습니다')).catch(fail); });
  body.querySelectorAll('[data-arm]').forEach(b => {
    b.onclick = () => {
      const a = b.dataset.arm;
      toast({ install: '보드에 piper_sdk 와 영상 라이브러리를 설치하는 중입니다 (몇 분 걸릴 수 있음)…', home: '원점으로 이동합니다…', expert: '카메라로 블록을 찾아 옮깁니다 (시연)…', run: '학습한 신경망이 영상을 보고 블록을 옮깁니다…', status: '상태를 읽는 중…', disable: '모터를 끕니다. 팔이 내려앉습니다…', teach: '손 교시 모드를 바꿉니다…', look: '카메라 영상에서 블록을 찾는 중…', calib: '카메라 보정: 팔이 초록 점을 여러 위치로 옮깁니다 (2~3분)…' }[a]);
      b.disabled = true;
      net.send('armRun', { id: e.id, action: a }).then(r => { b.disabled = false; const out = $('#arm-out'); if (out) { out.hidden = !r.out; out.textContent = r.out; } toast(r.code === 0 ? '완료' : '실패: 아래 출력을 확인하세요', r.code !== 0); }).catch(err => { b.disabled = false; fail(err); });
    };
  });
  const press = body.querySelector('#btn-press');
  if (press) {
    press.onpointerdown = () => net.post('sensorInput', { id: e.id, down: true });
    press.onpointerup = press.onpointerleave = () => net.post('sensorInput', { id: e.id, down: false });
  }
}

/** Copy to the clipboard; pages opened over plain http have no clipboard API, so fall back to a selection. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = Object.assign(document.createElement('textarea'), { value: text }); t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); if (!ok) { toast('복사하지 못했습니다', true); return; }
  }
  toast(`복사했습니다: ${text.split('\n')[0]}`);
}
const boardOn = e => e.board && ['running', 'booting', 'starting'].includes(bench.status[e.id]?.state);

/** The running board that goes dark if this plug comes out: an adapter's either end, or the board's SD card. */
function boardsCutBy(key) {
  const [id, plug] = key.split(':'), role = bench.entities.get(id)?.per?.role;
  const b = role === 'power' && (plug === 'dc' || plug === 'ac') ? bench.hostOf(`${id}:dc`)?.host
    : role === 'bootdisk' && plug === 'self' ? bench.hostOf(key)?.host : null;
  return b && boardOn(b) ? [b] : [];
}
/** The running boards a power strip feeds. */
const boardsOnStrip = strip => Object.entries(bench.conns).filter(([, c]) => c.obj === strip.id).flatMap(([k]) => boardsCutBy(k));
/** The running boards that go off when this thing is taken off the bench: itself, or what its power adapter, SD card or power strip keeps running. */
function boardsGoneWith(x) {
  if (boardOn(x)) return [x];
  const role = x.per?.role;
  if (role === 'power') return boardsCutBy(`${x.id}:dc`);
  if (role === 'bootdisk') return boardsCutBy(`${x.id}:self`);
  if (role === 'power-strip') return boardsOnStrip(x);
  return [];
}
/** Ask before pulling a plug that would switch a running board off (everyone at this bench sees it go dark). */
async function okToUnplug(key) {
  const [b] = boardsCutBy(key);
  if (!b) return true;
  const sd = bench.entities.get(key.split(':')[0])?.per?.role === 'bootdisk';
  return ask({ title: `${nameOf(b)}의 ${sd ? 'SD 카드를' : '전원을'} 뽑을까요?`, text: `켜져 있는 보드가 바로 꺼지고 실행 중인 실험이 멈춥니다. 같은 실험실을 보는 다른 사람에게도 꺼집니다.`, ok: '뽑기', danger: true });
}
/** Ask before stopping or swapping the experiment a running board is in the middle of. */
async function okToChangeExp(b, next) {
  const now = b.obj.props.exp || '';
  if (!now || now === next || !boardOn(b)) return true;
  const label = k => catalog.experiments?.[k] || k;
  return ask({ title: next ? `${nameOf(b)}의 실험을 바꿀까요?` : `${nameOf(b)}의 실험을 멈출까요?`, text: `지금 돌고 있는 "${label(now)}"이(가) 멈춥니다${next ? `. 대신 "${label(next)}"이(가) 처음부터 시작합니다` : ''}. 같은 실험실을 보는 다른 사람의 화면에서도 멈춥니다.`, ok: next ? '바꾸기' : '멈추기', danger: true });
}

async function act(name, e) {
  if (name === 'power') {
    if (boardOn(e) && !await ask({ title: `${nameOf(e)} 전원을 끌까요?`, text: '실행 중인 프로그램과 실험이 멈춥니다. 같은 실험실을 보는 다른 사람에게도 꺼집니다.', ok: '전원 끄기', danger: true })) return;
    net.send('powerButton', { board: e.id }).then(() => toast('전원 버튼을 눌렀습니다')).catch(fail);
  }
  if (name === 'screen') openScreen(e);
  if (name === 'console') openConsole(e.id);
  if (name === 'focus') bench.focus(e);
  if (name === 'bench') ws.openBench(e.id);
  if (name === 'guide') print.openPicker(e.board ? null : e.id, e.board ? e.id : null);
  if (name === 'read') print.read(e);
  if (name === 'accel') { $('#card').dataset.id = ''; net.send('prop', { id: e.id, key: 'accel', value: !e.obj.props.accel }).catch(fail); }
  if (name === 'realcam') { $('#card').dataset.id = ''; cameras.realTried = false; net.send('prop', { id: e.id, key: 'real', value: !e.obj.props.real }).then(() => setTimeout(() => { $('#card').dataset.id = ''; renderCard(e); }, 1500)).catch(fail); }
  if (name === 'pc') ws.openPC(e.per.role === 'pc' ? e : ws.pcOf(e));
  if (name === 'armexp') { const h = armBoard(e), on = h?.obj.props.exp !== 'piper'; if (h && !on && !await okToChangeExp(h, '')) return; if (h) { $('#card').dataset.id = ''; net.send('prop', { id: h.id, key: 'exp', value: on ? 'piper' : '' }).then(() => { $('#card').dataset.id = ''; renderCard(e); toast(on ? '카메라 보정 → 시연 모으기 → 학습 → 반복을 시작합니다. 진행 상황은 보드 화면에 나옵니다' : '자동 실험을 껐습니다'); }).catch(fail); } }
  if (name === 'gui') { const on = !e.obj.props.gui; $('#card').dataset.id = ''; net.send('prop', { id: e.id, key: 'gui', value: on }).then(() => toast(on ? '데스크톱을 켜는 중입니다. 화면이 나오기까지 1분쯤 걸립니다' : '텍스트 콘솔로 돌아갑니다')).catch(fail); }
  if (name === 'switch') {
    const on = e.obj.props.on !== false, cut = on ? boardsOnStrip(e) : [];
    if (cut.length && !await ask({ title: `멀티탭을 끌까요?`, text: `켜져 있는 보드 ${cut.length}대(${cut.map(nameOf).join(', ')})가 한꺼번에 꺼지고 실험이 멈춥니다. 같은 실험실을 보는 다른 사람에게도 꺼집니다.`, ok: '스위치 끄기', danger: true })) return;
    $('#card').dataset.id = ''; net.send('prop', { id: e.id, key: 'on', value: e.obj.props.on === false }).catch(fail); }
  if (name === 'control') enterControl(e);
  if (name === 'camview') { toast('보드에서 카메라 영상을 띄우는 중입니다…'); net.send('camview', { camera: e.id, on: true }).then(() => toast('보드 모니터에 웹캠 영상이 나옵니다')).catch(fail); }
  if (name === 'camstop') net.send('camview', { camera: e.id, on: false }).then(() => toast('카메라 영상을 껐습니다')).catch(fail);
  if (name === 'remove') {
    const all = bench.sel.size ? [...bench.sel] : [e], on = [...new Set(all.flatMap(boardsGoneWith))];
    const self = on.length && on.every(b => all.includes(b));
    if (on.length && !await ask({ title: self ? `켜져 있는 보드${on.length > 1 ? ` ${on.length}대` : ''}를 치울까요?` : `${all.length > 1 ? `${all.length}개를` : `${nameOf(all[0])}을(를)`} 치울까요?`, text: `${on.map(nameOf).join(', ')}의 전원이 꺼지고 실험이 멈춥니다.`, ok: '치우기', danger: true })) return;
    bench.select(null);
    Promise.all(all.map(x => net.send('remove', { id: x.id }))).then(() => toast(all.length > 1 ? `${all.length}개를 치웠습니다` : `${all[0].board?.short || all[0].per?.title || all[0].type}을(를) 치웠습니다`, false, { label: '되돌리기', fn: async () => { for (const _ of all) await net.send('undo').catch(fail); } })).catch(fail);
  }
  if (name === 'dup') duplicate();
  if (name === 'popout') { const b = displays.sourceOf(e); if (b) openScreen(b, spanOf(e)); else toast('이 모니터의 HDMI 케이블이 보드에 꽂혀 있지 않습니다', true); }
}

/** Put a copy of every selected object next to the original. */
function duplicate() {
  for (const e of bench.sel) {
    const { rest, hostname, line, at, slot, kit, ...props } = e.obj.props;
    const [x, z] = clampToDesk(e.obj.pos[0] + 0.08, e.obj.pos[2] + 0.08, 0.04);
    net.send('add', { type: e.type, pos: [x, 0, z], rotY: e.obj.rotY || 0, props }).catch(fail);
  }
}

// ------------------------------------------------ board screen in a 2D window
/** How a monitor sits in its board's desktop: which of the screens it is, when the desktop (GUI) spans two. */
function spanOf(monitor) {
  const s = displays.headOf(monitor), board = displays.sourceOf(monitor);
  return { head: s.head, of: board?.obj.props.gui ? s.of : 1 };
}
const wins = new Map();      // video output ("<board id>" or "<board id>#1") -> { el, canvas, ctx }
function openScreen(board, span = { head: 0, of: 1 }) {
  const id = board.id + (span.head ? '#1' : '');
  if (wins.has(id)) { wins.get(id).canvas.focus(); return; }
  const el = document.createElement('section');
  el.className = 'float screenwin';
  el.innerHTML = `<header><b>${esc(board.board.short)} (${esc(board.id)}) 화면${span.head ? ' 2' : ''}</b><span class="grow"></span><button type="button" title="닫기">×</button></header><canvas tabindex="0" width="1280" height="800"></canvas><p class="muted">화면을 클릭하면 키보드·마우스 입력이 이 보드로 갑니다. 다른 곳을 클릭하면 풀립니다. 오른쪽 아래 모서리로 크기 조절.</p>`;
  document.body.appendChild(el);
  makeDraggable(el, el.querySelector('header'), 'screen');
  const canvas = el.querySelector('canvas'), ctx = canvas.getContext('2d');
  const send = events => net.post('input', { board: board.id, events });
  const pointerEvents = p => pointerAt(p, span);
  const uv = ev => { const r = canvas.getBoundingClientRect(); return { x: (ev.clientX - r.left) / r.width, y: 1 - (ev.clientY - r.top) / r.height }; };
  const down = new Set();          // let go of held keys when the window loses the keyboard (Alt+Tab)
  canvas.addEventListener('blur', () => { const up = [...down].map(c => keyEvent(c, false)).filter(Boolean); down.clear(); if (up.length) send(up); });
  canvas.addEventListener('keydown', ev => { const k = keyEvent(ev.code, true); if (k) { down.add(ev.code); send([k]); } ev.preventDefault(); ev.stopPropagation(); });
  canvas.addEventListener('keyup', ev => { const k = keyEvent(ev.code, false); down.delete(ev.code); if (k) send([k]); ev.preventDefault(); ev.stopPropagation(); });
  canvas.addEventListener('pointermove', ev => send(pointerEvents(uv(ev))));
  canvas.addEventListener('pointerdown', ev => { canvas.focus(); send([...pointerEvents(uv(ev)), buttonEvent(ev.button, true)]); ev.preventDefault(); });
  canvas.addEventListener('pointerup', ev => send([buttonEvent(ev.button, false)]));
  const scroll = wheelStepper(50);           // a touchpad swipe: one wheel click per 50 px, not one per event
  canvas.addEventListener('wheel', ev => { const n = scroll(ev); if (n) send(wheelSteps(n)); ev.preventDefault(); }, { passive: false });
  canvas.addEventListener('contextmenu', ev => ev.preventDefault());
  el.querySelector('header button').onclick = () => { displays.pinned.delete(id); wins.delete(id); el.remove(); };
  displays.pinned.add(id);
  wins.set(id, { el, canvas, ctx, last: 0 });
  canvas.focus();
}
bench.frameHooks.push(t => {
  for (const [id, w] of wins) {
    if (t - w.last < 50) continue;
    w.last = t;
    const src = displays.canvasOf(id);
    if (!src) { w.ctx.fillStyle = '#05070a'; w.ctx.fillRect(0, 0, w.canvas.width, w.canvas.height); continue; }
    if (w.canvas.width !== src.width || w.canvas.height !== src.height) { w.canvas.width = src.width; w.canvas.height = src.height; }
    w.ctx.drawImage(src, 0, 0);
  }
});

// LEDs on the bench follow the GPIO lines of the board they are wired to.
bench.frameHooks.push(() => {
  for (const e of bench.entities.values()) {
    const led = e.per?.gpio === 'out' && e.group?.userData.led;
    if (!led) continue;
    const h = bench.hostOf(`${e.id}:lead`);
    const g = h?.host.board && bench.status[h.host.id]?.state === 'running' ? gpio[h.host.id] : null;
    const on = !!g && e.obj.props.line !== undefined && ((g.out >> e.obj.props.line) & 1) === 1;
    if (e.ledOn === on) continue;
    const was = e.ledOn;
    e.ledOn = on;
    if (!e.ledMat) led.material = e.ledMat = led.material.clone();
    e.ledMat.emissive?.setHex(on ? (led.userData.onColor || 0xff2a1a) : 0x000000);
    e.ledMat.emissiveIntensity = on ? 3.2 : 0;
    if (e.per.kind === 'buzzer' && (on || was)) buzz(e, on);
    if (e.per.kind === 'relay' && was !== undefined) click();
  }
});

// Robot arms follow the joint angles their (simulated) controller reports; a block in the gripper rides along.
const arms = {};          // arm id -> { q, g, en, held, hp, hq, hs, on, link, st }
const armBoard = e => { let h = bench.hostOf(`${e.id}:can`)?.host; for (let i = 0; h && !h.board && i < 4; i++) h = bench.hostOf(`${h.id}:usb`)?.host; return h?.board ? h : null; };
function armCard(e) {
  const a = arms[e.id] || {}, h = armBoard(e), bus = e.obj.props.bus && bench.entities.get(e.obj.props.bus), hand = handArm === e.id;
  const others = [...bench.entities.values()].filter(x => x.obj.type === 'piper_arm' && x.id !== e.id);
  let html = a.on ? '' : alertBox('<b>전원이 꺼져 있음</b>전원 코드를 켜진 멀티탭에 꽂으세요.');
  if (!bus && !h) html += alertBox('<b>보드에 연결 안 됨</b>CAN-USB 케이블을 보드 USB에 꽂으세요.');
  const arm = (action, ic, label, cls) => btn(`data-arm="${action}"`, ic, label, cls);
  html += acts(arm('run', 'play', '스스로 집기 1회', 'primary'), arm('expert', 'focus', '시연 1회'), arm('home', 'home', '원점으로'), arm('disable', 'power', '모터 끄기'), btn('data-armhand', 'hand', hand ? '손 놓기' : '손으로 잡기', hand ? 'primary' : ''), arm('status', 'gauge', '상태 읽기'));
  html += '<pre id="arm-out" class="out" hidden></pre>';
  html += `<h4>관절 각도</h4><div class="joints" id="arm-q">${'<span></span>'.repeat(6)}</div>`;
  html += facts([['모터', '<span id="arm-en"></span>'], ['그리퍼', '<span id="arm-g"></span>'], ['조종하는 보드', bus ? `${esc(bus.id)}와 같은 선` : h ? `${dot(a.link, esc(nameOf(h)))}${a.link ? '' : ' <small class="muted">꺼져 있음</small>'}` : dot(false, '없음')]]);
  if (h) html += toggle('armexp', h.obj.props.exp === 'piper', '자동 실험', '카메라 보정 → 시연 모으기 → 학습 → 계속 반복');
  if (others.length) html += select('CAN 선 공유', 'data-armbus', [['', '혼자 쓰기', !e.obj.props.bus], ...others.map(x => [x.id, `${x.id}와 같이 쓰기`, e.obj.props.bus === x.id])]);
  html += fold('prep', '준비 · 점검', acts(arm('install', 'download', '프로그램 설치'), arm('calib', 'camera', '카메라 보정'), arm('look', 'front', '카메라로 찾기'), arm('teach', 'hand', '손 교시 모드')));
  const how = fold('how', '사용법', hint('보드에서 제조사 프로그램 <code>piper_sdk</code>가 <code>can0</code>으로 팔을 움직입니다. 모터를 끄면 제 무게로 내려앉고, 책상에 닿으면 멈춥니다. "손으로 잡기"를 켜고 화면을 끌면 그리퍼를 당깁니다(모터가 꺼졌거나 손 교시 모드일 때 잘 움직임).') + code('piper-ctl status | home | joint … | pose … | line … | arc … | grip mm | mit … | teach | master | slave') + code('piper-pick look | calibrate | collect | train | run') + hint('자동 실험이 도는 동안에는 위 버튼 동작이 끼어들어 실패할 수 있습니다.'));
  return { html, how };
}
const ARM_MODE = { master: '교시 입력(마스터) — 손으로 움직이면 같은 버스의 팔이 따라 함', teach: '손 교시 — 중력만 받쳐 줌', estop: '급정지', mit: 'MIT 토크 제어' };
bench.frameHooks.push(() => {
  for (const [id, a] of Object.entries(arms)) {
    const e = bench.entities.get(id), u = e?.group?.userData;
    if (!u?.setPose) continue;
    if (a.fresh || !e.armShown) {
      a.fresh = false; e.armShown = true;
      u.setPose(a.q, a.g);
      u.led.material.emissive.setHex(a.en ? 0x39ff6a : 0x3aa0ff); u.led.material.emissiveIntensity = a.on ? 2.4 : 0;
      bench.shadowSoon();          // the joints carry no cable: nothing to lay out again
      if ($('#card').dataset.id === id && $('#arm-q')) {
        a.q.forEach((v, i) => { const s = $('#arm-q').children[i]; if (s) s.textContent = `${(v * 180 / Math.PI).toFixed(1)}°`; });
        $('#arm-g').textContent = `${(a.g * 1000).toFixed(1)} mm${a.held ? ` · ${a.held} 잡음` : ''}`;
        $('#arm-en').textContent = (a.en ? '켜짐' : '꺼짐 — 제 무게로 내려앉음') + (ARM_MODE[a.mode] ? ` · ${ARM_MODE[a.mode]}` : '') + (a.st ? ` · 상태 코드 ${a.st}` : '');
      }
    }
  }
});

// Taking the gripper in hand: with "손으로 잡기" on, dragging on the picture pulls the gripper toward the pointer
// (a spring force on the arm, as a hand would apply). The point moves in the plane facing the viewer.
let handArm = null, handDrag = null;
const toolPoint = e => { const f = e.group.userData.fingers?.[0]?.parent; return f ? f.localToWorld(new THREE.Vector3(0, 0, 0.135)) : null; };
function handEvent(ev) {
  const e = handArm && bench.entities.get(handArm);
  if (!e?.group || ev.target !== bench.canvas || ev.button > 0) return;
  if (ev.type === 'pointerdown') {
    const p = toolPoint(e);
    if (!p) return;
    handDrag = { plane: new THREE.Plane().setFromNormalAndCoplanarPoint(bench.camera.getWorldDirection(new THREE.Vector3()).negate(), p), last: 0 };
  }
  if (!handDrag) return;
  ev.stopImmediatePropagation(); ev.preventDefault();
  if (ev.type === 'pointerup' || ev.type === 'pointercancel') { handDrag = null; net.send('armHand', { id: handArm, point: null }).catch(() => {}); return; }
  const hit = bench._ray(ev).ray.intersectPlane(handDrag.plane, new THREE.Vector3());
  if (hit) handDrag.point = [hit.x, Math.max(0.01, hit.y), hit.z];
}
for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) window.addEventListener(t, handEvent, true);
setInterval(() => { if (handDrag?.point && handArm) net.send('armHand', { id: handArm, point: handDrag.point }).catch(() => {}); }, 80);

// Servo horns follow the PWM duty their board's GPIO library reports; OLEDs show what the board drew.
const oledTex = new Map();     // entity id -> { canvas, ctx, tex, fb }
bench.frameHooks.push(() => {
  for (const e of bench.entities.values()) {
    const kind = e.per?.kind;
    if (kind !== 'servo_sg90' && kind !== 'oled_ssd1306') continue;
    const h = bench.hostOf(`${e.id}:lead`);
    const live = h?.host.board && bench.status[h.host.id]?.state === 'running';
    if (kind === 'servo_sg90') {
      const horn = e.group?.userData.horn, d = live ? pwm[h.host.id]?.[e.obj.props.pin] : null;
      if (!horn) continue;
      // 50 Hz signal: a 0.5 ms pulse is 0 degrees, 2.5 ms is 180.
      const target = d && d[1] > 0 ? Math.min(180, Math.max(0, (d[1] / 100 * 1000 / d[0] - 0.5) / 2 * 180)) : 90;
      e.angle = e.angle === undefined ? target : e.angle + (target - e.angle) * 0.15;
      horn.rotation.y = Math.PI + (e.angle - 90) * Math.PI / 180;      // the model's rest pose is the middle (90 degrees)
      continue;
    }
    const screen = e.group?.userData.screen, fb = live ? oled[h.host.id] : null;
    if (!screen) continue;
    let t = oledTex.get(e.id);
    if (!t) {
      const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 64 });
      t = { canvas, ctx: canvas.getContext('2d'), fb: undefined };
      oledTex.set(e.id, t);
    }
    if (t.fb === fb) continue;
    t.fb = fb;
    const img = t.ctx.createImageData(128, 64), bin = fb ? atob(fb) : '';
    for (let page = 0; page < 8; page++) for (let x = 0; x < 128; x++) {
      const byte = bin ? bin.charCodeAt(page * 128 + x) : 0;
      for (let bit = 0; bit < 8; bit++) {
        const i = ((page * 8 + bit) * 128 + x) * 4, on = (byte >> bit) & 1;
        img.data[i] = on ? 150 : 4; img.data[i + 1] = on ? 225 : 6; img.data[i + 2] = on ? 255 : 10; img.data[i + 3] = 255;
      }
    }
    t.ctx.putImageData(img, 0, 0);
    if (!t.tex) {
      t.tex = new THREE.CanvasTexture(t.canvas);
      t.tex.magFilter = THREE.NearestFilter; t.tex.colorSpace = THREE.SRGBColorSpace;
      screen.material = new THREE.MeshBasicMaterial({ map: t.tex, toneMapped: false });
    }
    t.tex.needsUpdate = true;
  }
});

// Sound: a buzzer module beeps while its line is high; a relay clicks when it switches.
let audio = null;
const tones = new Map();
bench.frameHooks.push(() => { for (const [id, o] of tones) if (!bench.entities.has(id)) { o.stop(); tones.delete(id); } });          // its module was taken away while beeping
function buzz(e, on) {
  try {
    audio ??= new AudioContext();
    tones.get(e.id)?.stop(); tones.delete(e.id);
    if (!on) return;
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = 'square'; osc.frequency.value = 2300; gain.gain.value = 0.03;
    osc.connect(gain).connect(audio.destination); osc.start();
    tones.set(e.id, osc);
  } catch { /* no audio device */ }
}
function click() {
  try {
    audio ??= new AudioContext();
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.frequency.value = 900; gain.gain.setValueAtTime(0.08, audio.currentTime); gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.04);
    osc.connect(gain).connect(audio.destination); osc.start(); osc.stop(audio.currentTime + 0.05);
  } catch { /* no audio device */ }
}

// ------------------------------------------------------------------- drawer
const drawer = $('#drawer');
const term = new Terminal({ fontFamily: 'Consolas, "D2Coding", monospace', fontSize: 13, scrollback: 5000, theme: { background: '#0e1014' }, convertEol: false });
const fit = new FitAddon();
term.loadAddon(fit);
term.open($('#term'));
let serial = null, consoleBoard = null;
term.onData(d => { if (serial?.readyState === 1) serial.send(new TextEncoder().encode(d)); });

function setDrawer(open, tab) {
  drawer.hidden = !open; document.body.classList.toggle('drawer-open', open);
  if (open) consoleBoards();
  else if (drawer.contains(document.activeElement)) document.activeElement.blur();          // or the keys would still go to the closed console
  if (tab) {
    document.querySelectorAll('#drawer-tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('#tab-console').hidden = tab !== 'console'; $('#tab-packets').hidden = tab !== 'packets';
  }
}
$('#btn-drawer').onclick = () => setDrawer(drawer.hidden);
$('#drawer-close').onclick = () => setDrawer(false);
document.querySelectorAll('#drawer-tabs [data-tab]').forEach(b => { b.onclick = () => setDrawer(true, b.dataset.tab); });
// The terminal must be re-fitted whenever its box changes.
new ResizeObserver(() => { if ($('#term').clientHeight > 30) { try { fit.fit(); } catch { /* not laid out yet */ } } }).observe($('#term'));

/** Which board the console shows: one button per board. */
function consoleBoards() {
  const list = [...bench.entities.values()].filter(e => e.board);
  $('#console-boards').innerHTML = list.map(e => `<button type="button" data-b="${esc(e.id)}" class="${consoleBoard === e.id ? 'on' : ''}"><i class="${bench.status[e.id]?.state || 'off'}"></i>${esc(bench.status[e.id]?.state === 'running' && liveInfo[e.id]?.hostname || nameOf(e))}</button>`).join('');
  $('#console-boards').querySelectorAll('button').forEach(b => { b.onclick = () => openConsole(b.dataset.b); });
  $('#console-empty').hidden = !!consoleBoard;
  $('#console-empty').textContent = list.length ? '위에서 보드를 고르면 그 보드의 콘솔이 열립니다. 책상 위 보드를 더블클릭해도 됩니다.' : '책상 위에 보드가 없습니다. 왼쪽 부품 선반에서 보드 세트를 놓으세요.';
}
function openConsole(id, again = false) {
  setDrawer(true, 'console');
  const e = bench.entities.get(id);
  $('#drawer-title').textContent = `${e?.board?.short || id} (${id})`;
  if (!again && consoleBoard === id && serial?.readyState === 1) { term.focus(); return; }
  serial?.close();
  consoleBoard = id; consoleBoards();
  term.reset();
  const ws = serial = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/serial/${id}`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = ev => term.write(new Uint8Array(ev.data));
  ws.onclose = () => { if (serial === ws) term.write('\r\n\x1b[90m(연결이 끊겼습니다. 서버에 다시 연결되면 이어집니다)\x1b[0m\r\n'); };
  ws.onopen = () => { if (!bench.status[id] || bench.status[id].state === 'off') term.write('\x1b[90m(보드가 꺼져 있습니다. 전원을 연결하면 여기에 나옵니다)\x1b[0m\r\n'); };
  term.focus();
}

const PROTO_COLOR = { ARP: '#fbbf24', ICMP: '#4ade80', TCP: '#93c5fd', UDP: '#c4b5fd', SSH: '#67e8f9', DHCP: '#fdba74', mDNS: '#a3a3a3', DNS: '#f9a8d4', HTTP: '#86efac', iperf3: '#fca5a5', DDS: '#d8b4fe', ROS: '#d8b4fe' };
function macName(mac, ip) {
  if (ip) for (const [id, i] of Object.entries(liveInfo)) for (const list of Object.values(i.ifaces || {})) if (list.some(a => a.split('/')[0] === ip)) return i.hostname || id;
  for (const [id, st] of Object.entries(bench.status)) if (st.mac === mac) return liveInfo[id]?.hostname || id;
  if (mac === 'ff:ff:ff:ff:ff:ff') return '모두(브로드캐스트)';
  if (mac.startsWith('01:00:5e') || mac.startsWith('33:33')) return '멀티캐스트';
  if (mac.startsWith('02:52:54')) return '공유기';
  if (mac.startsWith('52:55:')) return '인터넷 쪽 게이트웨이';
  return mac;
}
function addPackets(links) {
  const body = $('#packets tbody');
  const time = new Date().toLocaleTimeString('ko-KR', { hour12: false });
  for (const l of links) {
    bench.pulse(l.cable, l.ab, l.ba);
    for (const p of l.recent) {
      const tr = document.createElement('tr');
      const ends = [p.sip ? `${macName(p.src, p.sip)} ${p.sip}${p.sport ? ':' + p.sport : ''}` : macName(p.src), p.dip ? `${macName(p.dst, p.dip)} ${p.dip}${p.dport ? ':' + p.dport : ''}` : macName(p.dst)];
      tr.innerHTML = `<td>${time}</td><td>${esc(l.cable)}</td><td><span class="proto" style="background:${PROTO_COLOR[p.proto] || '#cbd5e1'}">${esc(p.proto)}</span></td><td>${esc(ends[0])}</td><td>${esc(ends[1])}</td><td>${p.len}</td><td>${esc(p.info)}</td>`;
      body.prepend(tr);
    }
  }
  while (body.children.length > 300) body.lastChild.remove();
}

// ------------------------------------------------------------- control mode
let control = null;      // { monitor, board }
function enterControl(monitor) {
  const board = displays.sourceOf(monitor);
  if (!board) { toast('이 모니터의 HDMI 케이블이 보드에 꽂혀 있지 않습니다', true); return; }
  control = { monitor, board, span: spanOf(monitor) };
  $('#control-text').textContent = `${board.board.short} 조작 중 — 키보드·마우스 입력이 보드로 갑니다`;
  $('#control-bar').hidden = false;
  document.activeElement?.blur();
  bench.select(null);
  bench.faceScreen(monitor);        // fill the view with the screen so text is readable
  const roles = Object.entries(bench.conns).filter(([, c]) => c.obj === board.id).map(([k]) => bench.plugs.get(k)?.owner.per?.role);
  if (!roles.includes('usb-kbd')) toast('이 보드에는 키보드가 꽂혀 있지 않아 키 입력이 전달되지 않습니다');
}
// Keys that went down on the board and have not come up yet. Leaving with Ctrl+Alt+Q (or switching windows) must
// let go of them, or the board keeps Ctrl and Alt pressed.
const downKeys = new Set();
function releaseKeys(board = control?.board) { if (board) { const up = [...downKeys].map(c => keyEvent(c, false)).filter(Boolean); if (up.length) net.post('input', { board: board.id, events: up }); } downKeys.clear(); }
addEventListener('blur', () => releaseKeys());
bench.frameHooks.push(() => { if (control && (!bench.entities.has(control.monitor.id) || displays.sourceOf(control.monitor) !== control.board)) { exitControl(); toast('모니터 연결이 바뀌어 조작을 끝냈습니다'); } });
function exitControl() { releaseKeys(); control = null; $('#control-bar').hidden = true; bench.controls.enabled = true; }
$('#control-exit').onclick = exitControl;

function screenHit(e) {
  if (!control) return null;
  const h = bench._pick(e);
  return h && h.object === control.monitor.group.userData.screen && h.uv ? h.uv : null;
}
const sendInput = events => net.post('input', { board: control.board.id, events });
view.addEventListener('pointermove', e => {
  if (!control || bench.drag) return;
  const uv = screenHit(e);
  bench.controls.enabled = !uv;
  if (uv) { view.style.cursor = 'crosshair'; sendInput(pointerEvents(uv, control.span)); e.stopImmediatePropagation(); }
}, true);
for (const [type, down] of [['pointerdown', true], ['pointerup', false]]) {
  view.addEventListener(type, e => {
    const uv = screenHit(e);
    if (!uv) return;
    sendInput([...pointerEvents(uv, control.span), buttonEvent(e.button, down)]);
    e.stopImmediatePropagation(); e.preventDefault();
  }, true);
}
const screenScroll = wheelStepper(50);
view.addEventListener('wheel', e => {
  if (!screenHit(e)) return;
  const n = screenScroll(e);
  if (n) sendInput(wheelSteps(n));
  e.stopImmediatePropagation(); e.preventDefault();
}, { capture: true, passive: false });

addEventListener('keydown', e => {
  if (control) {
    if (e.ctrlKey && e.altKey && e.code === 'KeyQ') { exitControl(); e.preventDefault(); return; }
    const ev = keyEvent(e.code, true);
    if (ev) { downKeys.add(e.code); sendInput([ev]); }
    e.preventDefault();
    return;
  }
  if (e.target.closest?.('#drawer, #chat, .screenwin, .pcwin, .benchwin, .reader, .guidewin, input, textarea, select, dialog')) return;
  if (e.code === 'Tab') { setShelf($('#parts').hidden, true); e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey) {
    const step = name => net.send(name).then(ok => { if (!ok) toast(name === 'undo' ? '더 되돌릴 것이 없습니다' : '다시 실행할 것이 없습니다'); }).catch(fail);
    if (e.code === 'KeyZ') { step(e.shiftKey ? 'redo' : 'undo'); e.preventDefault(); }
    if (e.code === 'KeyY') { step('redo'); e.preventDefault(); }
    if (e.code === 'KeyD') { duplicate(); e.preventDefault(); }
    return;
  }
  const step = e.shiftKey ? 5 : 15;
  if (e.code === 'KeyQ') bench.rotateSelected(step);
  if (e.code === 'KeyE') bench.rotateSelected(-step);
  if (e.code === 'KeyR') bench.rotateSelected(90);
  if (e.code === 'KeyF') bench.focus(bench.selected);
  if (e.code === 'KeyG') setTidy(!bench.tidy);
  if (e.code === 'Digit1') bench.view('home');
  if (e.code === 'Digit2') bench.view('top');
  if (e.code === 'Digit3') bench.view('front');
  if (e.code === 'Escape') { if (!menu.hidden) menu.hidden = true; else if (bench.selected) bench.select(null); else setDrawer(false); }
  if (e.code === 'Delete' && bench.selected) act('remove', bench.selected);
}, true);
addEventListener('keyup', e => {
  if (!control) return;
  const ev = keyEvent(e.code, false);
  downKeys.delete(e.code);
  if (ev) sendInput([ev]);
  e.preventDefault();
}, true);

// ------------------------------------------------------ WASD camera movement
// W/S move forward/back and A/D sideways across the desk, keeping the viewing
// angle. Speed scales with zoom so it feels the same near and far; Shift is faster.
const held = new Set();
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const typing = e => !!e.target.closest?.('#drawer, #chat, .screenwin, .pcwin, .benchwin, .reader, .guidewin, input, textarea, select, dialog');
addEventListener('keydown', e => { if (MOVE_KEYS.includes(e.code) && !control && !typing(e) && !e.ctrlKey && !e.metaKey && !e.altKey) held.add(e.code); });
addEventListener('keyup', e => held.delete(e.code));
addEventListener('blur', () => held.clear());
let lastMoveT = performance.now();
const vel = bench.camera.position.clone().set(0, 0, 0);     // current camera velocity (m/s)
bench.frameHooks.push(() => {
  const now = performance.now(), dt = Math.min(0.1, (now - lastMoveT) / 1000);
  lastMoveT = now;
  if (control) { held.clear(); vel.set(0, 0, 0); return; }
  const cam = bench.camera, target = bench.controls.target;
  const fwd = target.clone().sub(cam.position); fwd.y = 0;
  if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, -1);                     // looking straight down
  fwd.normalize();
  const right = fwd.clone().set(-fwd.z, 0, fwd.x);
  const step = fwd.multiplyScalar((held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0))
    .add(right.multiplyScalar((held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0)));
  const speed = clamp(cam.position.distanceTo(target), 0.15, 3) * (held.has('ShiftLeft') || held.has('ShiftRight') ? 2.4 : 0.9);
  if (step.lengthSq()) step.normalize().multiplyScalar(speed);
  // Ease in and out instead of starting and stopping dead.
  vel.lerp(step, 1 - Math.exp(-dt * 9));
  if (vel.lengthSq() < 1e-6) { vel.set(0, 0, 0); return; }
  step.copy(vel).multiplyScalar(dt);
  // Stay over the room: the look-at point may not leave the area around the desk.
  const nx = clamp(target.x + step.x, -2.2, 2.8), nz = clamp(target.z + step.z, -1.0, 2.6);
  step.set(nx - target.x, 0, nz - target.z);
  bench.fly = null;
  cam.position.add(step); target.add(step);
});
addEventListener('keydown', e => { if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') held.add(e.code); });

// --------------------------------------------------- labels above each board
const labelEls = new Map(), labelAt = new THREE.Vector3();
bench.frameHooks.push(() => {
  const host = $('#labels'), w = innerWidth, h = innerHeight;
  for (const [id, el] of labelEls) if (!bench.entities.has(id)) { el.remove(); labelEls.delete(id); }
  for (const e of bench.entities.values()) {
    if (!e.board || !e.group) continue;
    let el = labelEls.get(e.id);
    if (!el) { el = document.createElement('div'); host.appendChild(el); labelEls.set(e.id, el); }
    const st = bench.status[e.id] || { state: 'off' }, info = st.state === 'running' ? liveInfo[e.id] : null;
    const text = `<span class="dot"></span>${esc(info?.hostname || e.board.short)}<small>${esc([...(info?.ifaces?.eth0 || []), ...(info?.ifaces?.wlan0 || [])].sort((a, b) => a.startsWith('169.254.') - b.startsWith('169.254.'))[0] || st.why?.join(' · ') || STATE_LABEL[st.state] || '')}</small>`;
    if (el.dataset.text !== text) { el.dataset.text = text; el.innerHTML = text; el.className = `board-label ${st.state}`; }
    const p = labelAt.copy(e.group.position); p.y += (e.group.userData.size?.y || 0.03) + 0.02;
    p.project(bench.camera);
    // Written only when it changes, and moved by the compositor (transform) rather than by laying the page out again.
    const show = p.z < 1 && !control && e.group.visible && Math.abs(p.x) < 1.2 && Math.abs(p.y) < 1.2;
    const place = show ? `${((p.x + 1) / 2 * w).toFixed(1)}px ${((1 - p.y) / 2 * h).toFixed(1)}px` : '';
    if (el._show !== show) { el._show = show; el.style.display = show ? '' : 'none'; }
    if (show && el._place !== place) { el._place = place; el.style.translate = place; }
  }
});

// ------------------------------------------------------------- dock + chat
document.querySelectorAll('#dock [data-view]').forEach(b => { b.onclick = () => bench.view(b.dataset.view); });
/**
 * Cable-tidy mode. Turning it on also turns boards, hubs, switches and routers
 * so their connectors face what they are wired to; turning it off turns back
 * the ones that have not been touched since.
 */
function setTidy(on, orient = true) {
  bench.setTidy(on);
  $('#btn-tidy').classList.toggle('on', on);
  localStorage.setItem('lab.tidy', on ? '1' : '');
  if (!orient) return;
  if (on) {
    const plan = bench.planOrient();
    localStorage.setItem('lab.tidyTurned', JSON.stringify(plan.map(m => ({ id: m.id, from: m.from, to: m.rotY }))));
    if (plan.length) net.send('moveMany', { list: plan.map(({ id, pos, rotY }) => ({ id, pos, rotY })) }).then(() => toast(`선이 덜 꺾이도록 ${plan.length}개의 방향을 돌렸습니다 (선 정리를 끄면 되돌아갑니다)`)).catch(fail);
  } else {
    let turned = [];
    try { turned = JSON.parse(localStorage.getItem('lab.tidyTurned')) || []; } catch { /* nothing remembered */ }
    localStorage.removeItem('lab.tidyTurned');
    const back = turned.map(t => ({ t, e: bench.entities.get(t.id) })).filter(x => x.e && Math.abs((x.e.obj.rotY || 0) - t2pi(x.t.to)) < 0.02).map(x => ({ id: x.t.id, pos: x.e.obj.pos, rotY: x.t.from }));
    if (back.length) net.send('moveMany', { list: back }).catch(fail);
  }
}
const t2pi = a => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
$('#btn-tidy').onclick = () => setTidy(!bench.tidy);
setTidy(!!localStorage.getItem('lab.tidy'), false);
$('#btn-bench').onclick = () => ws.openBench();
const GFX = { auto: '자동', high: '높음', low: '낮음' };
const showGfx = () => { $('#btn-gfx span').textContent = `화질: ${GFX[bench.gfx]}`; };
$('#btn-gfx').onclick = () => { const order = ['auto', 'high', 'low']; bench.setGraphics(order[(order.indexOf(bench.gfx) + 1) % 3]); showGfx(); };
showGfx();
document.querySelectorAll('[data-ic]').forEach(b => b.insertAdjacentHTML('afterbegin', icon(b.dataset.ic)));
const showHelp = () => { const d = $('#help'); d.showModal(); d.querySelector('.help-body').scrollTop = 0; };
$('#btn-help').onclick = showHelp;
// Touchpad or mouse wheel (web/js/wheel.js); 'auto' decides from the gestures it sees.
$('#input-mode').value = input.mode;
$('#input-mode').onchange = e => input.set(e.target.value);
$('#btn-undo').onclick = () => net.send('undo').then(ok => { if (!ok) toast('더 되돌릴 것이 없습니다'); }).catch(fail);
$('#btn-redo').onclick = () => net.send('redo').then(ok => { if (!ok) toast('다시 실행할 것이 없습니다'); }).catch(fail);

// Saved layouts: the whole bench (objects and connections) under a name.
const layouts = $('#layouts');
makeDraggable(layouts, layouts.querySelector('header'), 'layouts');
function renderLayouts(list) {
  $('#layout-list').innerHTML = list.length ? list.map(n => `<li><span title="${esc(n)}">${esc(n)}</span><button type="button" data-load="${esc(n)}">불러오기</button><button type="button" class="flat" data-del="${esc(n)}" title="삭제" aria-label="${esc(n)} 삭제">${icon('trash')}</button></li>`).join('') : '<li class="muted">저장된 배치가 없습니다</li>';
  $('#layout-list').querySelectorAll('[data-load]').forEach(b => { b.onclick = async () => {
    const n = b.dataset.load, on = [...bench.entities.values()].filter(boardOn).length;
    if (!await ask({ title: `"${n}" 배치를 불러올까요?`, text: `지금 책상 위 물건이 모두 이 배치로 바뀝니다. 같은 실험실을 보는 다른 사람의 화면도 바뀝니다.${on ? ` 켜져 있는 보드 ${on}대 중 이 배치에 없는 것은 꺼집니다.` : ''}`, ok: '불러오기' })) return;
    net.send('layoutLoad', { name: n }).then(() => toast(`"${n}" 배치를 불러왔습니다`, false, { label: '되돌리기', fn: () => net.send('undo').catch(fail) })).catch(fail);
  }; });
  $('#layout-list').querySelectorAll('[data-del]').forEach(b => { b.onclick = async () => { if (await ask({ title: `"${b.dataset.del}" 배치를 삭제할까요?`, text: '삭제한 배치는 되돌릴 수 없습니다.', ok: '삭제', danger: true })) net.send('layoutDelete', { name: b.dataset.del }).then(renderLayouts).catch(fail); }; });
}
$('#btn-layout').onclick = () => { layouts.hidden = !layouts.hidden; if (!layouts.hidden) net.send('layoutList').then(renderLayouts).catch(fail); };
$('#layouts-close').onclick = () => { layouts.hidden = true; };
$('#layout-save').onsubmit = async ev => {
  ev.preventDefault();
  const name = $('#layout-name').value.trim();
  if (!name) { toast('배치 이름을 적어 주세요'); $('#layout-name').focus(); return; }
  if ($('#layout-list').querySelector(`[data-load="${CSS.escape(name)}"]`) && !await ask({ title: `"${name}"에 덮어쓸까요?`, text: '같은 이름으로 저장된 배치가 지금 배치로 바뀝니다.', ok: '덮어쓰기' })) return;
  net.send('layoutSave', { name }).then(list => { renderLayouts(list); $('#layout-name').value = ''; toast(`"${name}" 으로 저장했습니다`); }).catch(fail);
};
if (VIEWER) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  initViewer(bench, { views: [
    { id: 'arm', label: '로봇팔', go: () => bench.flyTo(V(-0.95, 0.8, 2.55), V(-1.9, 0.08, 1.4)) },
    { id: 'main', label: '가운데', go: () => bench.flyTo(V(0, 0.95, 1.5), V(0, 0.04, 0)) },
    { id: 'right', label: '오른쪽', go: () => bench.flyTo(V(0.85, 0.85, 2.3), V(1.9, 0.05, 0.6)) },
    { id: 'all', label: '전체', go: () => bench.flyTo(V(0, 2.0, 3.45), V(0, 0, 0.5)) },
  ] });
  bench.flyTo(new THREE.Vector3(-0.95, 0.8, 2.55), new THREE.Vector3(-1.9, 0.08, 1.4), 0);
} else {
  initChat(makeDraggable);
  if (!localStorage.getItem('lab.seenHelp')) { localStorage.setItem('lab.seenHelp', '1'); showHelp(); }
  keepDockClear();
}

/**
 * Keep the tool bar clear of the windows at the bottom of the page (the chat and its bubble, the parts shelf).
 * It sits in the middle of the page when that is free, else in the middle of the widest free stretch; without
 * labels if they do not fit; and if even the icons do not fit beside the chat, the chat moves up above it.
 */
function keepDockClear() {
  const dock = $('#dock'), body = document.body, PAD = 12, GAP = 10;
  const shown = el => el && !el.hidden && el.getClientRects().length > 0;      // (offsetParent is always null for these fixed panels)
  const around = () => ['#chat', '#chat-bubble', '#parts'].map(s => $(s)).filter(shown);
  const place = () => {
    if (!shown(dock)) return;
    body.classList.remove('dock-lift');
    for (const compact of [false, true]) {
      dock.classList.toggle('compact', compact);
      const w = dock.offsetWidth, top = innerHeight - PAD - dock.offsetHeight;
      // The stretches of the bottom edge that no window covers at the tool bar's height.
      let free = [[PAD, innerWidth - PAD]];
      for (const r of around().map(el => el.getBoundingClientRect())) {
        if (r.bottom <= top || r.top >= innerHeight) continue;
        const a = r.left - GAP, b = r.right + GAP;
        free = free.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(y, a)], [Math.max(x, b), y]].filter(([p, q]) => q > p)));
      }
      const fits = free.filter(([x, y]) => y - x >= w);
      if (!fits.length) continue;
      const mid = innerWidth / 2, [x, y] = fits.find(([p, q]) => p <= mid - w / 2 && q >= mid + w / 2) || fits.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0];
      dock.style.left = `${Math.min(Math.max(mid, x + w / 2), y - w / 2)}px`;
      return;
    }
    // Not even the icons fit beside the chat: lift the chat (when it is in its own corner) and centre the bar.
    body.classList.add('dock-lift');
    dock.style.left = '';
  };
  let queued = false;
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; place(); }); } };
  addEventListener('resize', soon);
  const watch = new MutationObserver(soon);
  for (const el of [$('#chat'), $('#chat-bubble'), $('#parts')]) if (el) watch.observe(el, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
  new ResizeObserver(soon).observe(dock);
  soon();
}

// ------------------------------------------------------------------ network
net.on('open', () => { $('#offline').hidden = true; if (consoleBoard && serial?.readyState > 1) openConsole2(); });
function openConsole2() { const was = drawer.hidden; openConsole(consoleBoard, true); if (was) setDrawer(false); }
net.on('close', () => { $('#offline').hidden = false; });
net.on('pwm', m => { pwm[m.id] = m.pins; });
net.on('arm', m => { arms[m.id] = m; m.fresh = true; });
net.on('oled', m => { oled[m.id] = m.fb; });
net.on('state', m => { for (const k of Object.keys(gpio)) delete gpio[k]; Object.assign(gpio, m.gpio || {}); Object.assign(pwm, m.pwm || {}); Object.assign(oled, m.oled || {}); for (const [k, v] of Object.entries(m.arms || {})) arms[k] = { ...v, fresh: true }; inet = m.inet || []; ws.setState(m.pcs); bench.setWifi(m.wifi); bench.applyState(m); });
net.on('gpio', m => { gpio[m.id] = m; });
net.on('status', m => {
  bench.statusNews(m.id, m.status);
  if (!drawer.hidden) consoleBoards();
  if (m.status.state === 'error') toast(`${m.id}: ${m.status.msg}`, true);
});
net.on('moved', m => {
  const e = bench.entities.get(m.id);
  if (!e || bench.drag?.entity === e || bench.drag?.rotate === e) return;
  e.obj.pos = m.pos; e.obj.rotY = m.rotY;
  if (e.type === 'paper') { if (m.quat) e.obj.quat = m.quat; else delete e.obj.quat; if (!m.tray) { delete e.obj.props.at; } if (e.group) placeObject(e.group, e.obj); bench.shadowSoon(); return; }
  if (e.group && !bench.hostOf(`${e.id}:ac`)) { e.group.position.set(m.pos[0], 0, m.pos[2]); e.group.rotation.set(0, m.rotY || 0, 0); }
  bench.dirty = true;
});
// Blocks pushed, dropped or carried by an arm: the server's physics reports where each one is.
net.on('phys', m => {
  for (const b of m.list || []) {
    const e = bench.entities.get(b.id);
    if (!e || bench.drag?.entity === e) continue;
    e.obj.pos = [b.c[0], b.c[1] - b.s / 2, b.c[2]]; e.obj.quat = b.q;
    if (e.group) placeObject(e.group, e.obj);
  }
  bench.shadowSoon();          // blocks carry no cable and are not in a cable's way: nothing to lay out again
});
// The server's physics needs to know how big each kind of thing is; the models built here know.
let sizesSent = '';
setInterval(() => {
  const sizes = {};
  for (const e of bench.entities.values()) { const z = e.group?.userData.size; if (z && e.obj?.type && e.type !== 'custom' && e.type !== 'paper') sizes[e.obj.type] = [z.x, z.y, z.z]; }
  const key = JSON.stringify(sizes);
  if (key !== sizesSent && Object.keys(sizes).length) { sizesSent = key; net.send('sizes', { sizes }).catch(() => { sizesSent = ''; }); }
}, 5000);
net.on('traffic', m => addPackets(m.links));
net.on('info', m => {
  liveInfo[m.id] = m.info;
  if (bench.selected?.id === m.id) renderCard(bench.selected);
});
net.on('error', m => toast(m.error, true));
net.connect();
window.lab = { bench, displays, cameras, net, ws, shelf, print };     // for debugging from the browser console
