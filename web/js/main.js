// Page wiring: floating info card, parts menu, console/packet drawer, chat, and
// "sit at this monitor" control mode. The 3D work is in bench.js.
import { Terminal } from '/node_modules/@xterm/xterm/lib/xterm.mjs';
import { FitAddon } from '/node_modules/@xterm/addon-fit/lib/addon-fit.mjs';
import * as net from './net.js';
import { isViewer, initViewer } from './mobile.js';
import { Bench, PIN_OF_LINE, placeObject } from './bench.js';
import { Displays, keyEvent, pointerEvents, buttonEvent, wheelEvents } from './display.js';
const pointerAt = pointerEvents;
import { CameraFeeds } from './camera.js';
import { PartsShelf } from './parts.js';
import { initWorkstation } from './workstation.js';
import { initChat } from './chat.js';
import { initPrint } from './print.js';
import { clampToDesk } from '/models/room.js';
import * as THREE from 'three';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

const catalog = await (await fetch('/api/catalog')).json();

// ---------------------------------------------------------------- feedback
function toast(msg, bad = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), bad ? 6000 : 3500);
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
  const add = (label, fn, key = '') => items.push({ label, fn, key });
  if (e) {
    if (!bench.sel.has(e)) bench.select(e);
    const role = e.per?.role;
    if (h.plug && bench.conns[h.plug.key]) add('뽑기', () => net.send('disconnect', { plug: h.plug.key }).catch(fail), '더블클릭');
    if (h.line && bench.viaOf(h.line.owner.kind === 'cable' ? h.line.owner.plugs[0] : h.line).length) add('선 원래대로 펴기', () => bench.setVia(h.line, []), '더블클릭');
    if (e.board) {
      add('콘솔 열기', () => openConsole(e.id), '더블클릭');
      add('전원 버튼 누르기', () => act('power', e));
      if (liveInfo[e.id]) add(e.obj.props.gui ? '데스크톱 화면 끄기 (텍스트 콘솔)' : '데스크톱 화면 켜기 (GUI)', () => act('gui', e));
      add('이 실험 가이드 인쇄', () => print.openPicker(null, e.id));
      add('성능 측정', () => ws.openBench(e.id));
    }
    if (role === 'printer') add('가이드 인쇄…', () => print.openPicker(e.id), '더블클릭');
    if (role === 'paper') { add('들고 읽기', () => print.read(e), '더블클릭'); add('PDF로 저장', () => { location.href = `/api/doc/${e.obj.props.doc}.pdf?save=1`; }); }
    if (role === 'display') { add(ws.pcOf(e) ? 'PC 화면 열기' : '이 화면 앞에 앉기', () => bench.api.onActivate(e), '더블클릭'); if (!ws.pcOf(e)) add('큰 창으로 보기', () => act('popout', e)); }
    if (role === 'pc') add('PC 화면 열기', () => ws.openPC(e), '더블클릭');
    if (role === 'power-strip') add(e.obj.props.on === false ? '스위치 켜기' : '스위치 끄기', () => act('switch', e), '더블클릭');
    if (isCamera(e)) add('보드 모니터에 영상 띄우기', () => act('camview', e));
    if (e.kind !== 'cable' && e.kind !== 'selfplug') add('90° 돌리기', () => bench.rotateSelected(90), 'R');
    add('가까이 보기', () => bench.focus(e), 'F');
    add('복제', duplicate, 'Ctrl+D');
    add(bench.sel.size > 1 ? `${bench.sel.size}개 치우기` : '치우기', () => act('remove', e), 'Del');
  } else {
    const p = bench.deskPoint({ clientX: x, clientY: y });
    add('부품 추가…', () => setShelf(true, true), 'Tab');
    add(bench.tidy ? '선 정리 끄기' : '선 정리 켜기', () => setTidy(!bench.tidy), 'G');
    if (p) add('여기를 화면 가운데로', () => bench.flyTo(bench.camera.position.clone().add(p.clone().sub(bench.controls.target)), p, 400));
    add('되돌리기', () => $('#btn-undo').click(), 'Ctrl+Z');
  }
  menu.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}">${esc(it.label)}<kbd>${esc(it.key)}</kbd></button>`).join('');
  menu.hidden = false; tooltip.hidden = true;
  menu.style.left = Math.min(x, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.min(y, innerHeight - menu.offsetHeight - 8) + 'px';
  menu.querySelectorAll('button').forEach(b => { b.onclick = () => { menu.hidden = true; items[b.dataset.i].fn(); }; });
}
addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; }, true);
menu.addEventListener('contextmenu', e => e.preventDefault());

// ---------------------------------------------------------------- info card
const STATE_LABEL = { off: '꺼짐', nosd: 'SD 카드 없음', starting: '전원 켜는 중', booting: '부팅 중', running: '실행 중', halted: '종료됨', error: '오류' };
const nameOf = e => e.board?.short ? `${e.board.short} (${e.id})` : `${e.per?.title || e.type}`;
const gpio = {};
const pwm = {};           // board id -> { pin: [frequency, duty %] } reported by the GPIO library
const oled = {};          // board id -> picture of its SSD1306 display (base64, 1 bit per pixel)
let inet = [];            // routers that have an internet uplink          // board id -> { out, dir } of its header GPIO lines
const isCamera = e => ['usb-camera', 'csi-camera'].includes(e?.per?.role);
const slider = (prop, min, max, step, value, unit) => `<input data-prop="${prop}" data-unit="${unit}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"> <span>${value} ${unit}</span>`;
makeDraggable($('#card'), $('#card header'), 'card');
// Live picture in a webcam's card.
setInterval(() => {
  const img = $('#cam-preview'), e = bench.selected;
  if (img && isCamera(e) && !$('#card').hidden) { const url = cameras.preview(e); if (url) img.src = url; }
}, 400);
$('#card-close').onclick = () => bench.select(null);

/** Where each of this object's plugs is, and what is in each of its ports. */
function connectionRows(e) {
  const rows = [];
  for (const p of [...e.plugs, ...(e.bodyPlug ? [e.bodyPlug] : [])]) {
    const h = bench.hostOf(p.key);
    const label = p.body ? '콘센트' : e.kind === 'cable' ? `끝 ${p.cable.toUpperCase()}` : e.kind === 'selfplug' ? '꽂힌 곳' : `${p.type}`;
    if (h) rows.push([label, `${esc(nameOf(h.host))} · ${esc(h.port.label)} <button class="mini" data-unplug="${esc(p.key)}">뽑기</button>`]);
    else {
      // Not plugged in: offer every port it fits, so it can be connected without dragging.
      const c = bench._candidates(p);
      rows.push([label, c.length ? `<select data-plug="${esc(p.key)}"><option value="">꽂을 곳 선택…</option>${c.map(x => `<option value="${esc(x.entity.id)}|${esc(x.port.id)}">${esc(nameOf(x.entity))} · ${esc(x.port.label)}</option>`).join('')}</select>` : '안 꽂힘 (맞는 빈 포트 없음)']);
    }
  }
  for (const port of e.ports) {
    const who = bench.plugs.get(bench.occupant(e.id, port.id))?.owner;
    if (who) rows.push([port.label, esc(who.per?.title || who.id)]);
  }
  return rows;
}
const table = rows => `<table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</table>`;

function renderCard(e) {
  const card = $('#card');
  if (!e) { card.hidden = true; return; }
  if (bench.sel.size > 1) {
    card.hidden = false; card.dataset.id = '';
    $('#card-title').textContent = `${bench.sel.size}개 선택됨`;
    $('#card-body').innerHTML = '<p class="muted">하나를 끌면 함께 움직입니다.</p><div class="row"><button data-act="dup">복제</button><button data-act="remove">모두 치우기</button></div>';
    $('#card-body').querySelectorAll('[data-act]').forEach(b => { b.onclick = () => act(b.dataset.act, e); });
    return;
  }
  // Do not rebuild under the pointer: it would eat clicks and reset sliders.
  if (!card.hidden && card.dataset.id === e.id && card.matches(':hover')) return;
  card.hidden = false; card.dataset.id = e.id;
  $('#card-title').textContent = e.board?.short || e.per?.title || e.type;
  const conn = connectionRows(e);
  let html = '';
  if (e.board) {
    const b = e.board, st = bench.status[e.id] || { state: 'off', msg: '' }, o0 = e.obj;
    const i = st.state === 'running' ? liveInfo[e.id] : null;
    html += `<p><span class="state ${st.state}">${STATE_LABEL[st.state] || st.state}</span> <span class="muted">${esc(e.id)}</span></p>`;
    if (st.why?.length) html += `<p class="muted">켜려면: ${esc(st.why.join(', '))}</p>`;
    else if (st.msg) html += `<p class="muted">${esc(st.msg)}</p>`;
    if (!b.imageReady) html += '<p class="muted">이 보드의 OS 이미지가 아직 없습니다.</p>';
    const rows = [['계정', `<code>${esc(b.user)}</code> / <code>${esc(b.password)}</code>`]];
    if (i) rows.unshift(['이름', `<code>${esc(i.hostname)}</code>`], ['eth0', esc((i.ifaces.eth0 || []).join(', ') || (i.links?.eth0 ? '주소 없음' : '케이블 없음'))], ['부하', `${i.load.toFixed(2)} / ${i.ncpu}코어 · 메모리 ${i.memTotalMB - i.memAvailMB}/${i.memTotalMB} MB`]);
    if (i?.wifi) rows.push(['Wi-Fi', i.wifi.ssid ? `${esc(i.wifi.ssid)} · ${esc((i.ifaces.wlan0 || []).join(', ') || '주소 없음')}` : '연결 안 됨 (wlan0)']);
    if (i?.bt) rows.push(['블루투스', '<code>hci0</code> 사용 가능']);
    if (i) rows.push(['인터넷', i.inet ? '연결됨 (공유기 경유)' : '없음 — 공유기 WAN을 인터넷 단자에 연결해야 함']);
    if (i?.i2c?.length) rows.push(['I2C', i.i2c.map(a => '<code>0x' + a.toString(16) + '</code>').join(' ') + ' (버스 1)']);
    html += table(rows);
    if (i?.wifi) for (const r of bench.entities.values()) if (r.per?.role === 'router' && r.obj.props.ssid !== i.wifi.ssid) html += `<div class="row"><button data-wifi="${esc(r.id)}">Wi-Fi 연결: ${esc(r.obj.props.ssid)}</button></div>`;
    html += `<div class="row"><button data-act="power">전원 버튼</button><button data-act="console">콘솔</button><button data-act="bench">성능 측정</button><button data-act="guide">가이드 인쇄</button><button data-act="focus">가까이</button></div>`;
    // Text console or desktop on the board's screen.
    if (i) html += `<div class="row"><button data-act="gui" class="${o0.props.gui ? '' : 'primary'}">${o0.props.gui ? '데스크톱 끄기 (텍스트 콘솔로)' : '데스크톱 화면 켜기 (GUI)'}</button></div>${o0.props.gui ? '<p class="muted">모니터에 데스크톱이 나옵니다. 바탕화면의 <b>YOLO Detect</b> 를 더블클릭하면 웹캠 물체 인식이 시작됩니다 (웹캠을 보드에 꽂아 두세요).</p>' : ''}`;
    if (i && !i.guiAvailable) html += `<p class="muted">${o0.props.gui ? '이 SD 카드에 데스크톱을 설치하는 중입니다. 10~20분 걸리고, 끝나면 화면이 저절로 바뀝니다.' : '이 SD 카드에는 데스크톱(GUI)이 아직 없습니다. 켜면 먼저 설치합니다(10~20분).'}</p>`;
    if (o0.props.gui && o0.props.exp) html += '<p class="muted">실험 화면(상태판·그래프·로그 터미널)이 데스크톱에 뜹니다. 모니터를 두 대 달면(Jetson은 HDMI와 DP, RDK X5는 USB-HDMI 어댑터) 화면이 둘로 나뉩니다.</p>';
    html += `<div class="row"><button data-act="accel" class="${o0.props.accel ? '' : 'primary'}">${o0.props.accel ? `${esc(b.accelName)} 가속 끄기` : `${esc(b.accelName)} 가속 켜기`}</button></div>${o0.props.accel ? `<p class="muted">YOLO 등 추론을 서버의 가속기가 대신 수행합니다 (실물의 ${esc(b.accelName)} 자리). 끄면 보드 CPU로 느리게 실행됩니다.</p>` : ''}`;
    // The experiment this board starts by itself after booting.
    html += table([['자동 실험', `<select data-exp><option value="">없음</option>${Object.entries(catalog.experiments || {}).map(([k, v]) => `<option value="${esc(k)}" ${o0.props.exp === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`]]);
    html += `<details><summary>자세히</summary>
      ${st.ssh ? `<h4>SSH</h4><code>ssh -p ${st.ssh} ${esc(b.user)}@127.0.0.1</code>` : ''}
      ${i?.usb.length ? `<h4>인식된 USB 장치</h4>${i.usb.map(esc).join('<br>')}` : ''}
      ${conn.length ? `<h4>연결</h4>${table(conn)}` : ''}
      <h4>실제 보드 사양</h4>${table(b.specs.map(([k, v]) => [k, esc(v)]))}
      <h4>이 시뮬레이터에서의 재현</h4>${table(b.emulation.map(([k, v]) => [k, esc(v)]))}
    </details>`;
  } else {
    const p = e.per, o = e.obj;
    if (p.role === 'bootdisk') html += table([['담긴 OS', esc(catalog.boards[o.props.image]?.osName)], ['대상 보드', esc(catalog.boards[o.props.image]?.short)], ['호스트 이름', `<code>${esc(o.props.hostname)}</code>`]]);
    if (p.role === 'power-strip') html += `<p><span class="state ${o.props.on === false ? 'off' : 'running'}">${o.props.on === false ? '스위치 꺼짐' : '스위치 켜짐'}</span></p><div class="row"><button data-act="switch" class="primary">${o.props.on === false ? '켜기' : '끄기'}</button></div>`;
    if (p.role === 'printer') html += '<p class="muted">책상 위 실험을 실물로 만들기 위한 준비물·배선·설치 순서를 A4로 인쇄합니다. 켜진 PC에 USB로 연결되어 있어야 합니다.</p><div class="row"><button data-act="guide" class="primary">가이드 인쇄…</button></div>';
    if (p.role === 'paper') html += `<p><b>${esc(o.props.title)}</b> <span class="muted">A4 ${o.props.pages}장</span></p><p class="muted">끌어서 아무 데나 놓거나 벽에 붙일 수 있습니다.</p><div class="row"><button data-act="read" class="primary">들고 읽기</button><a class="btn" href="/api/doc/${esc(o.props.doc)}.pdf?save=1">PDF로 저장</a></div>`;
    if (o.type === 'custom') html += `<p><b>${esc(o.props.name)}</b></p><p class="muted">${esc(o.props.desc || '')}</p><p class="muted">Claude에게 "색을 바꿔 줘"처럼 말하면 고칠 수 있습니다.</p>`;
    if (p.role === 'power') html += `<p class="muted">본체를 멀티탭에 끌어다 꽂아야 전기가 들어옵니다.</p>`;
    if (p.role === 'display') html += ws.pcOf(e) ? `<div class="row"><button data-act="pc" class="primary">PC 화면 열기</button></div>` : `<div class="row"><button data-act="control" class="primary">이 화면 앞에 앉기</button><button data-act="popout">큰 창으로 보기</button></div>`;
    if (p.role === 'pc') {
      const s = ws.state(e.id) || { on: false, boards: [], serial: [] };
      html += `<p><span class="state ${s.on ? 'running' : 'off'}">${s.on ? '켜짐' : '꺼짐'}</span></p>` + table([['네트워크', s.boards.length ? s.boards.map(r => esc(liveInfo[r.board]?.hostname || r.board)).join(', ') + ' 에 닿음' : '연결된 보드 없음'], ['시리얼', s.serial.length ? `${s.serial.length}개 케이블` : '없음']]);
      html += `<div class="row"><button data-act="pc" class="primary">PC 화면 열기</button></div><p class="muted">전원 코드는 멀티탭에, 모니터 HDMI는 PC 뒤쪽에, 랜 케이블은 공유기·스위치·보드에 연결합니다. 실제 Windows가 아니라 터미널(SSH)·시리얼 모니터·성능 측정 앱이 있는 가상 PC입니다.</p>`;
    }
    if (isCamera(e)) html += `<img id="cam-preview" alt="카메라가 보는 장면"><p class="muted">${o.props.real ? '내 실제 웹캠 영상입니다.' : '카메라가 지금 보고 있는 장면(3D 책상)입니다.'} 보드에서는 <code>/dev/video0</code> 으로 들어옵니다.</p><div class="row"><button data-act="realcam" class="${o.props.real ? '' : 'primary'}">${o.props.real ? '3D 장면으로 되돌리기' : '내 실제 웹캠 영상 쓰기'}</button></div>${o.props.real && cameras.realError ? `<p class="muted" style="color:var(--warn)">${esc(cameras.realError)}${location.protocol === 'https:' ? '' : ` <a href="https://${location.hostname}:8443/" style="color:var(--accent)">https://${location.hostname}:8443</a> (처음 한 번 인증서 경고에서 "고급 → 계속")`}</p>` : ''}<div class="row"><button data-act="camview" class="primary">보드 모니터에 띄우기</button><button data-act="camstop">끄기</button></div>`;
    if (p.role === 'eth-cable') html += table([
      ['지연', `<input data-prop="latencyMs" type="range" min="0" max="300" step="5" value="${o.props.latencyMs || 0}"> <span>${o.props.latencyMs || 0} ms</span>`],
      ['손실률', `<input data-prop="lossPct" type="range" min="0" max="50" step="1" value="${o.props.lossPct || 0}"> <span>${o.props.lossPct || 0} %</span>`]]);
    if (p.role === 'router') html += table([
      ['Wi-Fi 이름', `<input data-text="ssid" value="${esc(o.props.ssid)}" maxlength="32">`],
      ['비밀번호', `<input data-text="psk" value="${esc(o.props.psk)}" maxlength="63">`]]) + `<p class="muted">LAN 포트와 Wi-Fi가 한 네트워크이고 DHCP로 192.168.x.100부터 주소를 줍니다. 보드에서는 <code>wifi-connect 이름 비밀번호</code>.</p><p><span class="state ${inet.includes(e.id) ? 'running' : 'off'}">${inet.includes(e.id) ? '인터넷 연결됨' : '인터넷 없음'}</span> <span class="muted">${inet.includes(e.id) ? '' : 'WAN 포트를 인터넷 단자에 연결하세요'}</span></p>`;
    if (p.role === 'label') html += table([['제목', `<input data-text="text" value="${esc(o.props.text || '')}" maxlength="20">`], ['설명', `<input data-text="sub" value="${esc(o.props.sub || '')}" maxlength="30">`]]) + '<p class="muted">글자를 바꾼 뒤 새로고침하면 이름표에 반영됩니다.</p>';
    if (p.role === 'usb-can') html += armCard(e);
    if (p.role === 'prop' && o.type !== 'custom') html += `<p class="muted">${p.kind === 'block' ? '로봇팔이 집는 블록입니다. 팔 앞 20~33 cm 안에 두세요.' : '로봇팔이 블록을 내려놓는 자리입니다. 팔 앞 20~33 cm 안에 두세요.'}</p>`;
    if (p.role === 'usb-display') html += '<p class="muted">케이블을 보드 USB에, 모니터의 HDMI 케이블을 이 어댑터에 꽂으면 그 모니터가 보드의 두 번째 화면이 됩니다(데스크톱이 켜져 있을 때).</p>';
    if (p.role === 'usb-hub') html += '<p class="muted">케이블을 보드에 꽂고, USB 장치를 허브 포트에 꽂습니다.</p>';
    if (p.role === 'usb-wifi') html += '<p class="muted">보드에 꽂으면 <code>wlan0</code> 이 생깁니다. 공유기의 Wi-Fi 이름이 검색됩니다.</p>';
    if (p.role === 'usb-bt') html += '<p class="muted">보드에 꽂으면 <code>hci0</code> 이 생깁니다. <code>bluetoothctl</code> 로 다른 보드를 찾고 연결합니다.</p>';
    if (p.role === 'serial-cable') html += '<p class="muted">양 끝을 두 보드의 USB에 꽂으면 양쪽에 <code>/dev/ttyUSB0</code> 이 생기고 서로 시리얼 통신합니다.</p>';
    if (p.kind === 'bme280') html += table([['온도', slider('temp', -10, 60, 0.5, o.props.temp ?? 24.5, '°C')], ['습도', slider('hum', 0, 100, 1, o.props.hum ?? 45, '%')], ['기압', slider('pres', 900, 1100, 1, o.props.pres ?? 1013, 'hPa')]]) + '<p class="muted">40핀 헤더에 꽂으면 I2C 버스 1의 주소 <code>0x76</code> 에서 읽힙니다.</p>';
    if (p.kind === 'mpu6050') html += table([['기울기', slider('tilt', -90, 90, 1, o.props.tilt ?? 0, '°')]]) + '<p class="muted">I2C 버스 1의 주소 <code>0x68</code>. 기울이면 가속도 X·Z 값이 바뀝니다.</p>';
    const lib = h0 => (h0?.host.type === 'rdk-x5' ? 'Hobot.GPIO' : 'Jetson.GPIO');
    if (p.kind === 'hcsr04') { const h = bench.hostOf(`${e.id}:lead`); html += table([['거리', slider('dist', 2, 400, 1, o.props.dist ?? 30, 'cm')]]) + (h ? `<p>TRIG 핀 <code>${o.props.pins?.trig}</code> · ECHO 핀 <code>${o.props.pins?.echo}</code> (BOARD 번호)</p><p class="muted"><code>import ${lib(h)} as GPIO</code> 로 TRIG에 10µs 펄스를 주고 ECHO가 HIGH인 시간을 재면 위 거리가 나옵니다.</p>` : '<p class="muted">리드선을 보드의 40핀 헤더에 꽂으세요.</p>'); }
    if (p.kind === 'servo_sg90') { const h = bench.hostOf(`${e.id}:lead`); html += h ? `<p>신호 핀 <code>${o.props.pin}</code> (BOARD 번호)</p><p class="muted"><code>pwm = GPIO.PWM(${o.props.pin}, 50); pwm.start(7.5)</code> — 듀티 2.5 %(0°) ~ 12.5 %(180°)에 따라 날개가 돕니다.</p>` : '<p class="muted">리드선을 보드의 40핀 헤더에 꽂으세요.</p>'; }
    if (p.kind === 'oled_ssd1306') html += '<p class="muted">I2C 버스 1의 주소 <code>0x3C</code>. 보드에서 SMBus로 보낸 명령·화면 데이터가 이 화면에 그대로 나옵니다 (128×64). SMBus 블록 쓰기 방식만 지원합니다.</p>';
    if (p.role === 'isp') html += '<p class="muted">공유기의 <b>WAN</b> 포트를 랜 케이블로 이 단자에 연결하면, 그 공유기에 연결된 보드들이 인터넷을 쓸 수 있습니다.</p>';
    if (p.gpio) {
      const h = bench.hostOf(`${e.id}:lead`), line = o.props.line;
      html += h ? `<p>헤더 핀 <code>${o.props.pin ?? PIN_OF_LINE[line]}</code> (BOARD 번호) · GPIO 줄 <code>${line}</code> (칩 <code>mcp23008</code>)</p><p class="muted">라이브러리: <code>import ${lib(h)} as GPIO; GPIO.setmode(GPIO.BOARD); GPIO.setup(${o.props.pin ?? PIN_OF_LINE[line]}, GPIO.${p.gpio === 'out' ? 'OUT' : 'IN'})</code></p><p class="muted">${p.gpio === 'out' ? `켜기: <code>gpioset $(gpiodetect | grep mcp23008 | cut -d' ' -f1) ${line}=1</code>` : `읽기: <code>gpioget $(gpiodetect | grep mcp23008 | cut -d' ' -f1) ${line}</code>`}</p>` : '<p class="muted">리드선을 보드의 40핀 헤더에 꽂으세요.</p>';
      if (p.gpio === 'in') html += `<div class="row"><button id="btn-press" class="primary">${p.kind === 'pir' ? '누르고 있는 동안 움직임 감지' : '누르고 있는 동안 눌림'}</button></div>`;
    }
    if (conn.length) html += table(conn);
  }
  html += `<div class="row"><button data-act="dup">복제</button><button data-act="remove">치우기</button></div>`;
  const body = $('#card-body');
  body.innerHTML = html;
  body.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => act(b.dataset.act, e); });
  body.querySelectorAll('[data-prop]').forEach(inp => {
    inp.oninput = () => { inp.nextElementSibling.textContent = `${inp.value} ${inp.dataset.unit || (inp.dataset.prop === 'lossPct' ? '%' : 'ms')}`; };
    inp.onchange = () => net.send('prop', { id: e.id, key: inp.dataset.prop, value: Number(inp.value) });
  });
  body.querySelectorAll('[data-unplug]').forEach(b => { b.onclick = () => { card.dataset.id = ''; net.send('disconnect', { plug: b.dataset.unplug }).catch(fail); }; });
  body.querySelectorAll('[data-plug]').forEach(s => { s.onchange = () => { if (!s.value) return; const [obj, port] = s.value.split('|'); card.dataset.id = ''; net.send('connect', { plug: s.dataset.plug, obj, port }).catch(fail); }; });
  body.querySelectorAll('[data-exp]').forEach(s => { s.onchange = () => { card.dataset.id = ''; net.send('prop', { id: e.id, key: 'exp', value: s.value }).then(() => toast(s.value ? '실험을 시작합니다. 결과는 보드 화면에 나옵니다' : '실험을 멈췄습니다')).catch(fail); }; });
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
      if (a === 'exp') { const h = armBoard(e); if (h) net.send('prop', { id: h.id, key: 'exp', value: h.obj.props.exp === 'piper' ? '' : 'piper' }).then(() => { card.dataset.id = ''; renderCard(e); toast(h.obj.props.exp === 'piper' ? '자동 실험을 껐습니다' : '카메라 보정 → 시연 수집 → 학습 → 반복 실행을 시작합니다. 진행 상황은 보드 화면에 나옵니다'); }).catch(fail); return; }
      toast({ install: '보드에 piper_sdk 와 영상 라이브러리를 설치하는 중입니다 (몇 분 걸릴 수 있음)…', home: '원점으로 이동합니다…', expert: '카메라로 블록을 찾아 옮깁니다 (시연)…', run: '학습한 신경망이 영상을 보고 블록을 옮깁니다…', status: '상태를 읽는 중…', disable: '모터를 끕니다. 팔이 내려앉습니다…', teach: '손 교시 모드를 바꿉니다…', look: '카메라 영상에서 블록을 찾는 중…', calib: '카메라 보정: 팔이 초록 점을 여러 위치로 옮깁니다 (2~3분)…' }[a]);
      b.disabled = true;
      net.send('armRun', { id: e.id, action: a }).then(r => { b.disabled = false; const out = $('#arm-out'); if (out) out.textContent = r.out; toast(r.code === 0 ? '완료' : '실패: 아래 출력을 확인하세요', r.code !== 0); }).catch(err => { b.disabled = false; fail(err); });
    };
  });
  const press = body.querySelector('#btn-press');
  if (press) {
    press.onpointerdown = () => net.post('sensorInput', { id: e.id, down: true });
    press.onpointerup = press.onpointerleave = () => net.post('sensorInput', { id: e.id, down: false });
  }
}

function act(name, e) {
  if (name === 'power') net.send('powerButton', { board: e.id }).catch(fail);
  if (name === 'console') openConsole(e.id);
  if (name === 'focus') bench.focus(e);
  if (name === 'bench') ws.openBench(e.id);
  if (name === 'guide') print.openPicker(e.board ? null : e.id, e.board ? e.id : null);
  if (name === 'read') print.read(e);
  if (name === 'accel') { $('#card').dataset.id = ''; net.send('prop', { id: e.id, key: 'accel', value: !e.obj.props.accel }).catch(fail); }
  if (name === 'realcam') { $('#card').dataset.id = ''; cameras.realTried = false; net.send('prop', { id: e.id, key: 'real', value: !e.obj.props.real }).then(() => setTimeout(() => { $('#card').dataset.id = ''; renderCard(e); }, 1500)).catch(fail); }
  if (name === 'pc') ws.openPC(e.per.role === 'pc' ? e : ws.pcOf(e));
  if (name === 'gui') { const on = !e.obj.props.gui; $('#card').dataset.id = ''; net.send('prop', { id: e.id, key: 'gui', value: on }).then(() => toast(on ? '데스크톱을 켜는 중입니다. 화면이 나오기까지 1분쯤 걸립니다' : '텍스트 콘솔로 돌아갑니다')).catch(fail); }
  if (name === 'switch') { $('#card').dataset.id = ''; net.send('prop', { id: e.id, key: 'on', value: e.obj.props.on === false }).catch(fail); }
  if (name === 'control') enterControl(e);
  if (name === 'camview') { toast('보드에서 카메라 영상을 띄우는 중입니다…'); net.send('camview', { camera: e.id, on: true }).then(() => toast('보드 모니터에 웹캠 영상이 나옵니다')).catch(fail); }
  if (name === 'camstop') net.send('camview', { camera: e.id, on: false }).then(() => toast('카메라 영상을 껐습니다')).catch(fail);
  if (name === 'remove') { const all = bench.sel.size ? [...bench.sel] : [e]; bench.select(null); for (const x of all) net.send('remove', { id: x.id }).catch(fail); }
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
  canvas.addEventListener('keydown', ev => { const k = keyEvent(ev.code, true); if (k) send([k]); ev.preventDefault(); ev.stopPropagation(); });
  canvas.addEventListener('keyup', ev => { const k = keyEvent(ev.code, false); if (k) send([k]); ev.preventDefault(); ev.stopPropagation(); });
  canvas.addEventListener('pointermove', ev => send(pointerEvents(uv(ev))));
  canvas.addEventListener('pointerdown', ev => { canvas.focus(); send([...pointerEvents(uv(ev)), buttonEvent(ev.button, true)]); ev.preventDefault(); });
  canvas.addEventListener('pointerup', ev => send([buttonEvent(ev.button, false)]));
  canvas.addEventListener('wheel', ev => { send(wheelEvents(ev.deltaY)); ev.preventDefault(); }, { passive: false });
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
  const a = arms[e.id] || {}, h = armBoard(e), bus = e.obj.props.bus && bench.entities.get(e.obj.props.bus);
  a.fresh = true;          // fill in the live values on the next frame
  const others = [...bench.entities.values()].filter(x => x.obj.type === 'piper_arm' && x.id !== e.id);
  let html = table([
    ['전원', a.on ? '<span class="state running">켜짐</span>' : '<span class="state off">꺼짐</span> 전원 코드를 켜진 멀티탭에'],
    ['CAN', bus ? `${esc(bus.id)} 의 CAN 버스에 병렬 연결` : h ? `${esc(h.id)} 의 <code>can</code> 인터페이스${a.link ? '' : ' (보드가 꺼져 있음)'}` : '미연결 — CAN-USB 케이블을 보드 USB에'],
    ['모터', '<span id="arm-en"></span>'],
    ['관절 (°)', '<code id="arm-q"></code>'],
    ['그리퍼', '<span id="arm-g"></span>'],
    ...(others.length ? [['버스 공유', `<select data-armbus><option value="">단독 (자기 CAN-USB)</option>${others.map(x => `<option value="${esc(x.id)}" ${e.obj.props.bus === x.id ? 'selected' : ''}>${esc(x.id)} 와 같은 버스</option>`).join('')}</select>`]] : []),
  ]);
  html += '<div class="row"><button data-arm="install">프로그램 설치</button><button data-arm="status">상태</button><button data-arm="home">원점</button><button data-arm="disable">모터 끄기</button></div>';
  html += '<div class="row"><button data-arm="look">카메라로 찾기</button><button data-arm="calib">카메라 보정</button><button data-arm="expert">시연 1회</button><button data-arm="run" class="primary">학습 정책 1회</button></div>';
  html += `<div class="row"><button data-arm="exp">${h?.obj.props.exp === 'piper' ? '자동 실험 끄기' : '자동 실험: 보정 → 수집 → 학습 → 반복'}</button><button data-arm="teach">손 교시 모드</button><button data-armhand class="${handArm === e.id ? 'primary' : ''}">${handArm === e.id ? '손 놓기' : '손으로 잡기'}</button></div>`;
  html += '<pre id="arm-out" class="muted" style="white-space:pre-wrap;max-height:9em;overflow:auto;margin:6px 0 0"></pre>';
  html += '<p class="muted">보드에서 제조사 프로그램 <code>piper_sdk</code> 가 <code>can0</code> 으로 팔을 제어합니다. 팔은 중력·관성·모터 토크 한계가 있는 모델이라, 모터를 끄면 내려앉고 책상에 닿으면 멈춥니다. "손으로 잡기"를 켜고 화면을 끌면 그리퍼를 손으로 당기는 힘이 걸립니다(모터가 꺼져 있거나 "손 교시 모드"일 때 잘 움직입니다). 셸 명령: <code>piper-ctl status | home | joint … | pose … | line … | arc … | grip mm | mit … | teach | master | slave</code>, 영상·학습: <code>piper-pick look | calibrate | collect | train | run</code>. 자동 실험이 도는 동안에는 버튼 동작과 겹치니 끄고 쓰세요.</p>';
  return html;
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
        $('#arm-q').textContent = a.q.map(v => (v * 180 / Math.PI).toFixed(1)).join('  ');
        $('#arm-g').textContent = `${(a.g * 1000).toFixed(1)} mm${a.held ? ` · ${a.held} 잡음` : ''}`;
        $('#arm-en').textContent = (a.en ? '켜짐 (enable)' : '꺼짐 — 제 무게로 내려앉음') + (ARM_MODE[a.mode] ? ` · ${ARM_MODE[a.mode]}` : '') + (a.st ? ` · 상태 코드 ${a.st}` : '');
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
  drawer.hidden = !open;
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

function openConsole(id) {
  setDrawer(true, 'console');
  const e = bench.entities.get(id);
  $('#drawer-title').textContent = `${e?.board?.short || id} (${id}) 디버그 UART`;
  if (consoleBoard === id && serial?.readyState === 1) { term.focus(); return; }
  serial?.close();
  consoleBoard = id;
  term.reset();
  const ws = serial = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/serial/${id}`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = ev => term.write(new Uint8Array(ev.data));
  ws.onopen = () => { if (!bench.status[id] || bench.status[id].state === 'off') term.write('\x1b[90m(보드가 꺼져 있습니다. 전원을 연결하면 여기에 나옵니다)\x1b[0m\r\n'); };
  term.focus();
}

const PROTO_COLOR = { ARP: '#fbbf24', ICMP: '#4ade80', TCP: '#93c5fd', UDP: '#c4b5fd', SSH: '#67e8f9', DHCP: '#fdba74', mDNS: '#a3a3a3', DNS: '#f9a8d4', HTTP: '#86efac', iperf3: '#fca5a5', DDS: '#d8b4fe', ROS: '#d8b4fe' };
function macName(mac) {
  for (const [id, st] of Object.entries(bench.status)) if (st.mac === mac) return liveInfo[id]?.hostname || id;
  if (mac === 'ff:ff:ff:ff:ff:ff') return '모두(브로드캐스트)';
  if (mac.startsWith('01:00:5e') || mac.startsWith('33:33')) return '멀티캐스트';
  if (mac.startsWith('02:52:54')) return '공유기';
  return mac;
}
function addPackets(links) {
  const body = $('#packets tbody');
  const time = new Date().toLocaleTimeString('ko-KR', { hour12: false });
  for (const l of links) {
    bench.pulse(l.cable, l.ab, l.ba);
    for (const p of l.recent) {
      const tr = document.createElement('tr');
      const ends = [p.sip ? `${macName(p.src)} ${p.sip}${p.sport ? ':' + p.sport : ''}` : macName(p.src), p.dip ? `${macName(p.dst)} ${p.dip}${p.dport ? ':' + p.dport : ''}` : macName(p.dst)];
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
function exitControl() { control = null; $('#control-bar').hidden = true; bench.controls.enabled = true; }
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
view.addEventListener('wheel', e => {
  if (!screenHit(e)) return;
  sendInput(wheelEvents(e.deltaY)); e.stopImmediatePropagation(); e.preventDefault();
}, { capture: true, passive: false });

addEventListener('keydown', e => {
  if (control) {
    if (e.ctrlKey && e.altKey && e.code === 'KeyQ') { exitControl(); e.preventDefault(); return; }
    const ev = keyEvent(e.code, true);
    if (ev) sendInput([ev]);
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
  if (e.code === 'Escape') { bench.select(null); menu.hidden = true; }
  if (e.code === 'Delete' && bench.selected) act('remove', bench.selected);
}, true);
addEventListener('keyup', e => {
  if (!control) return;
  const ev = keyEvent(e.code, false);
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
const showGfx = () => { $('#btn-gfx').textContent = `화질: ${GFX[bench.gfx]}`; };
$('#btn-gfx').onclick = () => { const order = ['auto', 'high', 'low']; bench.setGraphics(order[(order.indexOf(bench.gfx) + 1) % 3]); showGfx(); };
showGfx();
$('#btn-help').onclick = () => $('#help').showModal();
$('#btn-undo').onclick = () => net.send('undo').then(ok => { if (!ok) toast('더 되돌릴 것이 없습니다'); }).catch(fail);
$('#btn-redo').onclick = () => net.send('redo').then(ok => { if (!ok) toast('다시 실행할 것이 없습니다'); }).catch(fail);

// Saved layouts: the whole bench (objects and connections) under a name.
const layouts = $('#layouts');
makeDraggable(layouts, layouts.querySelector('header'), 'layouts');
function renderLayouts(list) {
  $('#layout-list').innerHTML = list.length ? list.map(n => `<li><span>${esc(n)}</span><button data-load="${esc(n)}">불러오기</button><button data-del="${esc(n)}" title="삭제">×</button></li>`).join('') : '<li class="muted">저장된 배치가 없습니다</li>';
  $('#layout-list').querySelectorAll('[data-load]').forEach(b => { b.onclick = () => net.send('layoutLoad', { name: b.dataset.load }).then(() => toast(`"${b.dataset.load}" 배치를 불러왔습니다 (Ctrl+Z로 되돌리기)`)).catch(fail); });
  $('#layout-list').querySelectorAll('[data-del]').forEach(b => { b.onclick = () => net.send('layoutDelete', { name: b.dataset.del }).then(renderLayouts).catch(fail); });
}
$('#btn-layout').onclick = () => { layouts.hidden = !layouts.hidden; if (!layouts.hidden) net.send('layoutList').then(renderLayouts).catch(fail); };
$('#layouts-close').onclick = () => { layouts.hidden = true; };
$('#layout-save').onsubmit = ev => {
  ev.preventDefault();
  const name = $('#layout-name').value.trim();
  if (!name) return;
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
  if (!localStorage.getItem('lab.seenHelp')) { localStorage.setItem('lab.seenHelp', '1'); $('#help').showModal(); }
}

// ------------------------------------------------------------------ network
net.on('open', () => { $('#offline').hidden = true; });
net.on('close', () => { $('#offline').hidden = false; });
net.on('pwm', m => { pwm[m.id] = m.pins; });
net.on('arm', m => { arms[m.id] = m; m.fresh = true; });
net.on('oled', m => { oled[m.id] = m.fb; });
net.on('state', m => { for (const k of Object.keys(gpio)) delete gpio[k]; Object.assign(gpio, m.gpio || {}); Object.assign(pwm, m.pwm || {}); Object.assign(oled, m.oled || {}); for (const [k, v] of Object.entries(m.arms || {})) arms[k] = { ...v, fresh: true }; inet = m.inet || []; ws.setState(m.pcs); bench.setWifi(m.wifi); bench.applyState(m); });
net.on('gpio', m => { gpio[m.id] = m; });
net.on('status', m => {
  bench.statusNews(m.id, m.status);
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
