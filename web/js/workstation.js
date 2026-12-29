// The workstation PC's screen (a small desktop with a few apps) and the
// performance-measurement panel. The PC is not a real operating system: its
// terminal is a real SSH session to a board the PC can reach over the bench
// network, its serial monitor is the PC end of a USB serial cable, and the
// measurement app runs benchmarks inside the boards.
import * as THREE from 'three';
import { Terminal } from '/node_modules/@xterm/xterm/lib/xterm.mjs';
import { FitAddon } from '/node_modules/@xterm/addon-fit/lib/addon-fit.mjs';
import { ask } from './ask.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (n, d = 0) => (n == null ? '–' : Number(n).toLocaleString('ko-KR', { maximumFractionDigits: d }));

export function initWorkstation({ bench, net, toast, makeDraggable, liveInfo, print }) {
  let pcs = {};                      // pc id -> { on, boards: [{ board, iface }], serial: [...] }
  const wins = new Map();            // pc id -> window element
  const boardName = id => { const e = bench.entities.get(id); return `${e?.board?.short || id} (${liveInfo[id]?.hostname || id})`; };
  // The address a board has on an interface; a routed address is preferred over a link-local one.
  const ipOf = (id, iface) => { const a = (liveInfo[id]?.ifaces?.[iface] || []).map(x => x.split('/')[0]); return a.find(x => !x.startsWith('169.254.')) || a[0] || null; };
  // One row per board (the server may list both its wired and its Wi-Fi path).
  const reach = st => (st?.boards || []).filter((r, i, all) => r.iface === 'eth0' || !all.some(x => x.board === r.board && x.iface === 'eth0'));

  // ---------------------------------------------------- picture on the 3D monitor
  let deskTex = null;
  function desktopTexture() {
    if (deskTex) return deskTex;
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 1280, 720); grad.addColorStop(0, '#16324f'); grad.addColorStop(1, '#3a7ca5');
    g.fillStyle = grad; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#ffffff18'; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(900 + i * 60, 420 - i * 30, 260 - i * 30, 0, 7); g.fill(); }
    g.fillStyle = '#0d1117e6'; g.fillRect(0, 680, 1280, 40);
    g.fillStyle = '#4cc2ff'; g.fillRect(14, 690, 20, 20);
    g.fillStyle = '#e4e9f0'; g.font = '16px "Malgun Gothic", sans-serif';
    ['터미널', '시리얼', '성능 측정', '네트워크', '가이드 인쇄'].forEach((t, i) => { g.fillStyle = '#ffffff22'; g.fillRect(30, 30 + i * 96, 56, 56); g.fillStyle = '#e4e9f0'; g.fillText(t, 24, 108 + i * 96); });
    g.textAlign = 'right'; g.fillText('Workstation', 1262, 706);
    deskTex = new THREE.CanvasTexture(c); deskTex.colorSpace = THREE.SRGBColorSpace;
    return deskTex;
  }
  /** The PC a monitor's cable is plugged into, if any. */
  function pcOf(monitor) {
    for (const p of monitor.plugs || []) {
      const host = bench.entities.get(bench.conns[p.key]?.obj);
      if (host?.per?.role === 'pc' && bench.conns[p.key].port === 'hdmi') return host;
    }
    return null;
  }
  const monitorOf = pc => [...bench.entities.values()].find(e => e.per?.role === 'display' && pcOf(e) === pc);

  // Front LED and fan glow follow the PC's power.
  bench.frameHooks.push(() => {
    for (const e of bench.entities.values()) {
      if (e.per?.role !== 'pc' || !e.group) continue;
      const on = !!pcs[e.id]?.on;
      if (e.pcOn === on) continue;
      e.pcOn = on;
      const u = e.group.userData;
      if (u.led?.material) u.led.material.emissiveIntensity = on ? 2.4 : 0;
      if (u.glow) u.glow.emissiveIntensity = on ? 1.8 : 0;
    }
  });

  // --------------------------------------------------------------- PC window
  function openPC(pc) {
    if (!pc) return;
    if (!monitorOf(pc)) { toast('PC에 모니터가 연결되어 있지 않습니다. 모니터의 HDMI 케이블을 PC 뒤쪽 HDMI에 꽂으세요', true); return; }
    if (!pcs[pc.id]?.on) { toast('PC 전원이 꺼져 있습니다. 전원 코드를 켜진 멀티탭에 꽂으세요', true); return; }
    if (wins.has(pc.id)) { wins.get(pc.id).style.zIndex = 8; return; }
    const el = document.createElement('section');
    el.className = 'float pcwin';
    el.innerHTML = `<header><b>워크스테이션 PC (${esc(pc.id)})</b><span class="grow"></span><button type="button" title="닫기">×</button></header>
      <div class="pc-desk">
        <div class="pc-icons">
          <button type="button" data-app="term"><i>›_</i>터미널 (SSH)</button>
          <button type="button" data-app="serial"><i>⇄</i>시리얼 모니터</button>
          <button type="button" data-app="bench"><i>◔</i>성능 측정</button>
          <button type="button" data-app="net"><i>⌘</i>네트워크</button>
          <button type="button" data-app="guide"><i>⎙</i>실험 가이드 인쇄</button>
        </div>
        <div class="pc-apps"></div>
        <div class="pc-task"><span class="pc-start"></span><span class="pc-tasks"></span><span class="grow"></span><span class="pc-clock"></span></div>
      </div>`;
    document.body.appendChild(el);
    makeDraggable(el, el.querySelector('header'), 'pc');
    const apps = el.querySelector('.pc-apps'), tasks = el.querySelector('.pc-tasks');
    const clock = el.querySelector('.pc-clock');
    const tick = setInterval(() => { clock.textContent = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }); }, 1000);
    const cleanup = [() => clearInterval(tick)];
    el.querySelector('header button').onclick = () => { for (const f of cleanup) f(); wins.delete(pc.id); el.remove(); };
    wins.set(pc.id, el);
    let z = 1, n = 0;

    /** One app window inside the PC desktop. */
    function appWindow(title, w, h) {
      const win = document.createElement('div');
      win.className = 'pc-app';
      win.style.cssText = `left:${90 + (n % 5) * 26}px;top:${14 + (n % 5) * 22}px;width:${w}px;height:${h}px;z-index:${++z}`; n++;
      win.innerHTML = `<div class="pc-app-bar"><b>${esc(title)}</b><span class="grow"></span><button type="button">×</button></div><div class="pc-app-body"></div>`;
      apps.appendChild(win);
      const task = document.createElement('button'); task.type = 'button'; task.textContent = title; tasks.appendChild(task);
      const front = () => { win.style.zIndex = ++z; };
      task.onclick = front; win.addEventListener('pointerdown', front);
      const closers = [];
      const close = () => { for (const f of closers) f(); win.remove(); task.remove(); };
      win.querySelector('button').onclick = close;
      cleanup.push(close);
      const bar = win.querySelector('.pc-app-bar');
      bar.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const dx = e.clientX - win.offsetLeft, dy = e.clientY - win.offsetTop;
        bar.setPointerCapture(e.pointerId);
        const mv = ev => { win.style.left = Math.max(0, ev.clientX - dx) + 'px'; win.style.top = Math.max(0, ev.clientY - dy) + 'px'; };
        const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); };
        bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
      });
      return { body: win.querySelector('.pc-app-body'), setTitle: t => { win.querySelector('b').textContent = t; task.textContent = t; }, onClose: f => closers.push(f) };
    }

    /** A terminal wired to a WebSocket (SSH session or serial cable). */
    function terminal(w, query, banner) {
      w.body.innerHTML = '<div class="pc-term"></div>';
      const term = new Terminal({ fontFamily: 'Consolas, "D2Coding", monospace', fontSize: 13, scrollback: 4000, theme: { background: '#0c0e12' } });
      const fit = new FitAddon(); term.loadAddon(fit);
      term.open(w.body.firstChild);
      try { fit.fit(); } catch { /* not laid out yet */ }
      if (banner) term.write(banner);
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/pc/${pc.id}?${query}&cols=${term.cols}&rows=${term.rows}`);
      ws.binaryType = 'arraybuffer';
      ws.onmessage = ev => term.write(new Uint8Array(ev.data));
      ws.onclose = () => term.write('\r\n\x1b[90m(연결이 닫혔습니다)\x1b[0m\r\n');
      term.onData(d => { if (ws.readyState === 1) ws.send(new TextEncoder().encode(d)); });
      const ro = new ResizeObserver(() => { try { fit.fit(); if (ws.readyState === 1) ws.send(JSON.stringify({ cols: term.cols, rows: term.rows })); } catch { /* hidden */ } });
      ro.observe(w.body);
      w.onClose(() => { ro.disconnect(); ws.close(); term.dispose(); });
      term.focus();
    }

    const launch = {
      term() {
        const w = appWindow('터미널', 640, 380);
        const list = () => {
          const st = pcs[pc.id] || { boards: [] };
          const rows = reach(st).map(r => {
            const ip = ipOf(r.board, r.iface), b = bench.entities.get(r.board)?.board, up = bench.status[r.board]?.state === 'running' && liveInfo[r.board];
            return `<li><button type="button" data-b="${esc(r.board)}" ${up ? '' : 'disabled'}>ssh ${esc(b?.user)}@${esc(ip || liveInfo[r.board]?.hostname || r.board)}</button><span>${esc(boardName(r.board))} · ${r.iface === 'wlan0' ? 'Wi-Fi' : '유선'}${up ? (ip ? '' : ' · IP 없음(직결: 링크로컬)') : ' · 꺼져 있음'}</span></li>`;
          });
          w.body.innerHTML = `<div class="pc-pad"><p>이 PC와 같은 네트워크에 있는 보드입니다. 눌러서 접속하세요.</p><ul class="pc-list">${rows.join('') || '<li class="muted">연결된 보드가 없습니다. PC 뒤쪽 이더넷을 랜 케이블로 공유기·스위치·보드에 연결하세요.</li>'}</ul><p class="muted">비밀번호는 자동으로 입력됩니다 (책상 위 메모의 계정).</p><div class="row"><button type="button" data-refresh>새로 고침</button></div></div>`;
          w.body.querySelector('[data-refresh]').onclick = list;
          w.body.querySelectorAll('[data-b]').forEach(b => { b.onclick = () => { w.setTitle(b.textContent); terminal(w, `board=${encodeURIComponent(b.dataset.b)}`, `\x1b[90m$ ${b.textContent}\x1b[0m\r\n`); }; });
        };
        list();
      },
      serial() {
        const w = appWindow('시리얼 모니터', 600, 340);
        const st = pcs[pc.id] || { serial: [] };
        const rows = st.serial.map(s => `<li><button type="button" data-s="${esc(s.cable)}:${esc(s.end)}">COM${s.end === 'a' ? 3 : 4} 열기</button><span>${esc(s.cable)} → ${s.board ? esc(boardName(s.board)) + ' 의 /dev/ttyUSB0' : '반대쪽이 보드에 안 꽂힘'}</span></li>`);
        w.body.innerHTML = `<div class="pc-pad"><p>USB 시리얼 케이블로 보드와 직접 통신합니다 (네트워크 불필요).</p><ul class="pc-list">${rows.join('') || '<li class="muted">시리얼 케이블이 없습니다. "시리얼 케이블"의 한쪽을 이 PC의 USB에, 다른 쪽을 보드의 USB에 꽂으세요.</li>'}</ul><p class="muted">보드 쪽에서 <code>echo hello &gt; /dev/ttyUSB0</code> 을 실행하면 여기에 보이고, 여기서 치는 글자는 보드에서 <code>cat /dev/ttyUSB0</code> 으로 읽힙니다.</p></div>`;
        w.body.querySelectorAll('[data-s]').forEach(b => { b.onclick = () => { w.setTitle(`시리얼 ${b.dataset.s}`); terminal(w, `serial=${encodeURIComponent(b.dataset.s)}`, '\x1b[90m(시리얼 포트를 열었습니다)\x1b[0m\r\n'); }; });
      },
      bench() { const w = appWindow('성능 측정', 660, 420); w.onClose(mountBench(w.body)); },
      guide() { const w = appWindow('실험 가이드 인쇄', 460, 420); print.mount(w.body); },
      net() {
        const w = appWindow('네트워크', 440, 300);
        const draw = () => {
          const st = pcs[pc.id] || { boards: [] }, eth = bench.occupant(pc.id, 'eth');
          w.body.innerHTML = `<div class="pc-pad"><table class="pc-table"><tr><td>이더넷</td><td>${eth ? '케이블 연결됨' : '케이블 없음'}</td></tr>${reach(st).map(r => `<tr><td>${esc(boardName(r.board))}</td><td>${esc(ipOf(r.board, r.iface) || '주소 없음')} · ${r.iface === 'wlan0' ? 'Wi-Fi 경유' : '유선'}</td></tr>`).join('')}</table><p class="muted">같은 네트워크의 보드만 보입니다. 접속은 실제 SSH지만, 패킷은 가상 케이블이 아니라 관리용 통로로 흐릅니다 (지연·손실 설정이 적용되지 않음).</p></div>`;
        };
        draw(); const iv = setInterval(draw, 2000); w.onClose(() => clearInterval(iv));
      },
    };
    el.querySelectorAll('[data-app]').forEach(b => { b.onclick = () => launch[b.dataset.app](); });
  }

  // ------------------------------------------------------ performance panel
  const benchViews = new Set();
  let history = [];
  const progress = {};               // board id -> text while a run is in progress
  const METRICS = [
    ['cpu1', 'CPU 1코어', 'events/s', 0, 1], ['cpuN', 'CPU 전체', 'events/s', 0, 1], ['mem', '메모리', 'MiB/s', 0, 1],
    ['disk', '저장장치 쓰기', 'MB/s', 0, 1], ['pyMs', '실수 연산', 'ms', 0, -1], ['yoloMs', 'YOLO 추론', 'ms', 0, -1], ['yoloFps', 'YOLO', 'FPS', 2, 1],
  ];
  function mountBench(host) {
    host.innerHTML = `<div class="bench">
      <div class="bench-boards"></div>
      <div class="row"><button type="button" class="primary" data-run>선택한 보드 측정</button><button type="button" data-clear>기록 지우기</button><span class="bench-status muted"></span></div>
      <div class="bench-result"></div>
      <form class="bench-cmd"><select></select><input placeholder="직접 측정할 명령 (예: python3 my_test.py)"><button>시간 재기</button></form>
      <pre class="bench-out" hidden></pre>
      <p class="muted">이 수치는 서버 PC가 흉내 내는 보드의 속도입니다. 정수 연산은 실물과 비슷한 수준이지만 실수·벡터 연산(영상·AI)은 실물보다 느리고, GPU·BPU 가속은 없습니다. 보드끼리의 상대 비교와 코드 수정 전후 비교에 쓰세요.</p>
    </div>`;
    const view = { host, picked: new Set() };
    const draw = () => {
      const boards = [...bench.entities.values()].filter(e => e.board);
      host.querySelector('.bench-boards').innerHTML = boards.map(e => {
        const up = bench.status[e.id]?.state === 'running' && liveInfo[e.id];
        return `<label class="${up ? '' : 'off'}"><input type="checkbox" value="${esc(e.id)}" ${up ? '' : 'disabled'} ${view.picked.has(e.id) && up ? 'checked' : ''}> ${esc(boardName(e.id))}${up ? '' : ' · 꺼짐'}</label>`;
      }).join('') || '<span class="muted">책상 위에 보드가 없습니다.</span>';
      host.querySelectorAll('.bench-boards input').forEach(i => { i.onchange = () => { i.checked ? view.picked.add(i.value) : view.picked.delete(i.value); }; });
      const sel = host.querySelector('.bench-cmd select'), keep = sel.value;
      sel.innerHTML = boards.filter(e => bench.status[e.id]?.state === 'running').map(e => `<option value="${esc(e.id)}">${esc(boardName(e.id))}</option>`).join('');
      if (keep) sel.value = keep;
      host.querySelector('.bench-status').textContent = Object.entries(progress).map(([id, t]) => `${id}: ${t}`).join(' · ');
      // Latest result of each board side by side; the better value in each row is bold.
      const latest = new Map();
      for (const r of history) latest.set(r.board, r);
      const cols = [...latest.values()];
      if (!cols.length) { host.querySelector('.bench-result').innerHTML = '<p class="muted">아직 측정한 기록이 없습니다.</p>'; return; }
      const head = `<tr><th></th>${cols.map(r => `<th>${esc(r.host)}<small>${esc(bench.catalog.boards[r.type]?.short || r.type)} · ${new Date(r.t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</small></th>`).join('')}</tr>`;
      const rows = METRICS.map(([k, label, unit, d, dir]) => {
        const vals = cols.map(r => r[k]).filter(v => v != null), why = r => k.startsWith('yolo') && r[k] == null && r.yoloNote;
        if (!vals.length && !cols.some(why)) return '';
        const best = dir > 0 ? Math.max(...vals) : Math.min(...vals);
        return `<tr><td>${label} <small>${unit}${dir < 0 ? ' (낮을수록 빠름)' : ''}</small></td>${cols.map(r => why(r) ? `<td title="${esc(r.yoloNote)}"><small>${r.yoloNote.startsWith('이 보드') ? '앱 없음' : '실패'}</small></td>` : `<td class="${r[k] === best && vals.length > 1 ? 'best' : ''}">${fmt(r[k], d)}</td>`).join('')}</tr>`;
      }).join('');
      const prev = cols.map(r => history.filter(h => h.board === r.board).slice(-2, -1)[0]);
      const delta = prev.some(Boolean) ? `<tr><td>이전 측정 대비 <small>CPU 1코어</small></td>${cols.map((r, i) => `<td>${prev[i]?.cpu1 && r.cpu1 ? (r.cpu1 / prev[i].cpu1 * 100 - 100).toFixed(1) + ' %' : '–'}</td>`).join('')}</tr>` : '';
      host.querySelector('.bench-result').innerHTML = `<table class="bench-table">${head}${rows}${delta}</table>`;
    };
    view.draw = draw;
    benchViews.add(view);
    host.querySelector('[data-run]').onclick = () => {
      if (!view.picked.size) { toast('측정할 보드를 선택하세요 (켜져 있는 보드만 가능)'); return; }
      for (const id of view.picked) net.send('benchRun', { board: id }).catch(e => toast(`${id}: ${e.message}`, true));
    };
    host.querySelector('[data-clear]').onclick = async () => await ask({ title: '측정 기록을 모두 지울까요?', text: '같은 실험실을 쓰는 사람 모두의 기록이 지워지고, 되돌릴 수 없습니다.', ok: '지우기', danger: true }) && net.send('benchClear').then(h => { history = h; redraw(); });
    host.querySelector('.bench-cmd').onsubmit = ev => {
      ev.preventDefault();
      const board = host.querySelector('.bench-cmd select').value, run = host.querySelector('.bench-cmd input').value.trim(), out = host.querySelector('.bench-out');
      if (!board || !run) return;
      out.hidden = false; out.textContent = '실행 중…';
      net.send('benchCmd', { board, run }).then(r => {
        out.textContent = `걸린 시간 ${fmt(r.wall, 3)} 초 · CPU 사용 ${fmt((r.user || 0) + (r.sys || 0), 2)} 초 · 최대 메모리 ${fmt((r.maxKB || 0) / 1024, 1)} MB · 종료 코드 ${r.code}\n${r.out}`;
      }).catch(e => { out.textContent = '오류: ' + e.message; });
    };
    net.send('benchList').then(h => { history = h; redraw(); }).catch(() => {});
    draw();
    return () => benchViews.delete(view);
  }
  const redraw = () => { for (const v of benchViews) v.draw(); };
  net.on('bench', m => {
    if (m.done) { delete progress[m.board]; if (m.rec) history.push(m.rec); if (m.error) toast(`${m.board} 측정 실패: ${m.error}`, true); else toast(`${m.board} 측정이 끝났습니다`); }
    else progress[m.board] = `${m.step}/${m.of} ${m.label}`;
    redraw();
  });

  let panel = null;
  function openBench(pick) {
    if (!panel) {
      panel = document.createElement('section');
      panel.className = 'float benchwin';
      panel.innerHTML = '<header><b>성능 측정</b><span class="grow"></span><button type="button" title="닫기">×</button></header><div class="benchwin-body"></div>';
      document.body.appendChild(panel);
      makeDraggable(panel, panel.querySelector('header'), 'bench');
      panel.querySelector('header button').onclick = () => { panel.hidden = true; };
      mountBench(panel.querySelector('.benchwin-body'));
    }
    panel.hidden = false;
    if (pick) { for (const v of benchViews) v.picked.add(pick); redraw(); }
  }

  return {
    openPC, openBench, pcOf, desktopTexture, redraw,
    setState(s) { pcs = s || {}; },
    state: id => pcs[id],
  };
}
