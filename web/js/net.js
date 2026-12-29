// Control channel to the lab server: JSON over one WebSocket, auto-reconnecting.
const handlers = new Map();
const pending = new Map();
let ws, rid = 0, viewer = false;
const READ_ONLY = new Set(['viewer', 'layoutList', 'benchList', 'sizes', 'camshot', 'expStatus']);

/** This page only looks (phone view): it sends no changes, and tells the server so. */
export function setViewer() { viewer = true; }

export function on(type, fn) {
  if (!handlers.has(type)) handlers.set(type, []);
  handlers.get(type).push(fn);
}

function emit(type, msg) { for (const fn of handlers.get(type) || []) fn(msg); }

export function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { if (viewer) ws.send(JSON.stringify({ op: 'viewer' })); emit('open'); };
  ws.onclose = () => {
    const waiting = [...pending.values()]; pending.clear();          // their answers can no longer arrive
    for (const p of waiting) p.reject(new Error('서버 연결이 끊겨 답을 받지 못했습니다'));
    emit('close'); setTimeout(connect, 1500);
  };
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.t === 'reply') {
      const p = pending.get(m.rid);
      if (p) { pending.delete(m.rid); m.ok ? p.resolve(m.result) : p.reject(new Error(m.error)); }
      else if (!m.ok) emit('error', m);
      return;
    }
    emit(m.t, m);
  };
}

/** Send a command and wait for the server's answer. */
export function send(op, args = {}) {
  return new Promise((resolve, reject) => {
    if (viewer && !READ_ONLY.has(op)) { reject(new Error('휴대폰에서는 보기만 할 수 있습니다')); return; }
    if (ws?.readyState !== 1) { reject(new Error('서버에 연결되어 있지 않습니다')); return; }
    const id = ++rid;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ op, rid: id, ...args }));
  });
}

/** Fire-and-forget (high-rate messages such as input and drags). */
export function post(op, args = {}) {
  if (ws?.readyState === 1 && (!viewer || READ_ONLY.has(op))) ws.send(JSON.stringify({ op, ...args }));
}
