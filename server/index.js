// HTTP + WebSocket front door.
//   /                    the 3D lab (web/)
//   /api/catalog         board and peripheral definitions
//   /api/state           whole bench as JSON (objects, plugs, board status, guest reports)
//   /api/op              POST one lab command (same commands the UI sends)
//   /api/exec            POST { board, run } -> run a shell command inside that board
//   /api/doc/<id>/<n>.jpg | <id>.pdf | <id>.json   a printed guide: one page, all of it, its contents
//   /api/wait            POST { board, state } -> block until the board reaches a state
//   /api/serial/<board>  recent debug-UART text
//   /api/screen/<board>  PNG of the board's video output
//   /guest/*             files fetched by guests (agent etc.)
//   ws /ws               lab state + commands (JSON)
//   ws /vnc/<board>      that board's display (raw RFB, for noVNC)
//   ws /serial/<board>   that board's debug UART
//   ws /cam/<camera>     webcam frames from the browser
//   ws /pc/<pc>?board=   SSH from a workstation PC to a board it can reach; ?serial=<cable>:<end> for its serial cable
//   ws /chat             assistant chat (runs the local Claude CLI)
import http from 'node:http';
import https from 'node:https';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { ROOT, WEB, GUEST, VMS, HTTP_PORT, HTTPS_PORT, IMAGES, BIND, EXTRA_HOSTS, CHAT_MODE, CHAT_TOKEN } from './config.js';
import { BOARDS, PERIPHERALS, EXPERIMENTS } from './catalog.js';
import { Lab } from './lab.js';
import { attachChat, attachChatRelay } from './chat.js';
import { sendStatic } from './static.js';
import { PrintShop } from './print.js';
import { kitList, setupKit } from './kits.js';

const lab = new Lab();

// This server can start VMs and (through the chat) edit code, so it only answers
// its own page: the Host must be this machine, and a browser request must come
// from a page this server served. Local tools (no Origin header) are allowed.
const HOSTS = new Set([`localhost:${HTTP_PORT}`, ...BIND.map(a => `${a}:${HTTP_PORT}`), ...EXTRA_HOSTS]);
for (const h of [...HOSTS]) HOSTS.add(h.replace(/:\d+$/, `:${HTTPS_PORT}`));      // the same names on the TLS port
function trusted(req) {
  // Boards reach this machine as 10.0.2.2 and only ever fetch their agent files.
  if (req.headers.host === `10.0.2.2:${HTTP_PORT}` && req.url.startsWith('/guest/') && !req.headers.origin) return true;
  if (!HOSTS.has(req.headers.host)) return false;
  const o = req.headers.origin;
  return !o || HOSTS.has(o.replace(/^https?:\/\//, ''));
}

// Only these roots are reachable, and never outside them.
function resolveStatic(urlPath) {
  const roots = [['/node_modules/', path.join(ROOT, 'node_modules')], ['/guest/', GUEST], ['/', WEB]];
  for (const [prefix, dir] of roots) {
    if (!urlPath.startsWith(prefix)) continue;
    const file = path.normalize(path.join(dir, decodeURIComponent(urlPath.slice(prefix.length)) || 'index.html'));
    return file.startsWith(dir) ? file : null;
  }
  return null;
}

const ops = {
  add: m => lab.addObject(m.type, m.pos, m.props, m.rotY),
  undo: () => lab.undo(),
  redo: () => lab.redo(),
  layoutList: () => lab.layoutList(),
  layoutSave: m => lab.layoutSave(m.name),
  layoutLoad: m => lab.layoutLoad(m.name),
  layoutDelete: m => lab.layoutDelete(m.name),
  sensorInput: m => lab.sensorInput(m.id, !!m.down),
  wifi: m => lab.wifiJoin(m.board, m.ssid, m.psk),
  remove: m => lab.removeObject(m.id),
  move: m => lab.moveObject(m.id, m.pos, m.rotY, m.quat),
  kits: () => kitList(),
  kit: m => setupKit(lab, m.kit, m.at, m.near),
  guides: () => shop.list(),
  print: (m, ws) => shop.print(m, ws),
  moveMany: m => lab.moveMany(m.list),
  benchRun: m => lab.benchRun(m.board),
  benchCmd: m => lab.benchCmd(m.board, m.run),
  armRun: m => lab.armRun(m.id, m.action),
  armHand: m => lab.armHand(m.id, m.point),
  sizes: m => lab.setSizes(m.sizes),
  camshot: m => lab.camShot(m.camera),
  benchList: () => lab.benchList(),
  expStatus: m => lab.expStatus(m.id),
  benchClear: () => lab.benchClear(),
  prop: m => lab.setProp(m.id, m.key, m.value),
  connect: m => lab.connect(m.plug, m.obj, m.port),
  disconnect: m => lab.disconnect(m.plug),
  input: m => lab.input(m.board, m.events),
  powerButton: m => lab.powerButton(m.board),
  camview: m => lab.camView(m.camera, m.on !== false),
};

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise((resolve, reject) => {
  let s = '';
  req.on('data', d => { s += d; if (s.length > 1e6) req.destroy(); });
  req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
});
const stripAnsi = s => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][A-Z0-9]|\x1b[=>]|\r/g, '');

/** Pages of a printed guide: read by every client, written by the page that draws them. */
async function docFile(req, res, u) {
  const m = /^\/api\/doc\/([a-z0-9]+)(?:\/(\d+)\.jpg|\.(pdf|json))$/.exec(u.pathname);
  if (!m) return json(res, 404, { ok: false, error: 'not found' });
  if (req.method === 'POST' && m[2]) {
    const chunks = []; let n = 0;
    for await (const d of req) { n += d.length; if (n > 3e6) { req.destroy(); return undefined; } chunks.push(d); }
    await shop.store(m[1], Number(m[2]), Number(u.searchParams.get('of')), Buffer.concat(chunks));
    return json(res, 200, { ok: true });
  }
  const send = (type, data, name) => {
    res.writeHead(200, { 'content-type': type, 'cache-control': 'private, max-age=31536000, immutable', ...(name ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` } : {}) });
    res.end(data);
  };
  try {
    if (m[2]) return send('image/jpeg', await fs.promises.readFile(shop.page(m[1], Number(m[2]))), u.searchParams.has('save') ? `${shop.doc(m[1]).title} ${m[2]}쪽.jpg` : '');
    if (m[3] === 'json') return json(res, 200, shop.doc(m[1]));
    const pdf = shop.pdf(m[1]);
    return send('application/pdf', pdf.data, u.searchParams.has('save') ? pdf.name : '');
  } catch (e) { if (e.code === 'ENOENT') return json(res, 404, { ok: false, error: '없는 문서입니다' }); throw e; }
}

async function api(req, res, u) {
  const [, , name, arg] = u.pathname.split('/');
  if (name === 'catalog') {
    const boards = {};
    for (const [k, b] of Object.entries(BOARDS)) boards[k] = { ...b, imageReady: fs.existsSync(path.join(IMAGES, b.golden)) };
    return json(res, 200, { boards, peripherals: PERIPHERALS, experiments: EXPERIMENTS, kits: kitList() });
  }
  if (name === 'state') return json(res, 200, lab.describe());
  if (name === 'serial') {
    const vm = lab.vm(arg);
    const n = Number(u.searchParams.get('bytes')) || 4000;
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end(vm ? stripAnsi(vm.serialBuf.subarray(-n).toString('utf8')) : '');
  }
  if (name === 'screen') {
    const vm = lab.vm(arg);
    if (!vm?.proc) return json(res, 409, { ok: false, error: '보드가 꺼져 있습니다' });
    const head = u.searchParams.get('head') === '1' ? 1 : 0;
    const file = path.join(VMS, `${arg}-screen${head || ''}.png`);
    await vm.screenshot(file, head);
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
    return res.end(await fs.promises.readFile(file));
  }
  if (name === 'doc') return docFile(req, res, u);
  if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST 요청이어야 합니다' });
  const m = await readBody(req);
  if (name === 'op') {
    if (!ops[m.op]) return json(res, 400, { ok: false, error: `알 수 없는 명령: ${m.op}` });
    return json(res, 200, { ok: true, result: (await ops[m.op](m)) ?? null });
  }
  if (name === 'exec') return json(res, 200, { ok: true, ...(await lab.exec(m.board, m.run, m.timeout)) });
  if (name === 'wait') return json(res, 200, { ok: true, status: await lab.waitState(m.board, m.state, m.timeout) });
  return json(res, 404, { ok: false, error: 'not found' });
}

// The lab's own software installs on a board (desktop, its viewer programs) fetch Ubuntu packages through here,
// so they work on a board with no route to the internet. Only boards (they arrive over the loopback) and only the Ubuntu archives.
const APT_HOSTS = new Set(['ports.ubuntu.com', 'archive.ubuntu.com', 'security.ubuntu.com']);
function aptProxy(req, res) {
  let u;
  try { u = new URL(req.url); } catch { res.writeHead(400); res.end(); return; }
  const from = req.socket.remoteAddress || '';
  if (!APT_HOSTS.has(u.hostname) || req.method !== 'GET' || !(from === '127.0.0.1' || from === '::ffff:127.0.0.1' || from === '::1')) { res.writeHead(403); res.end('forbidden'); return; }
  const headers = { ...req.headers, host: u.host }; delete headers['proxy-connection'];
  const up = http.request({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: 'GET', headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  res.on('close', () => up.destroy());
  up.end();
}

const handle = (req, res) => {
  if (req.url.startsWith('http://')) { aptProxy(req, res); return; }
  if (!trusted(req)) { res.writeHead(403); res.end('forbidden'); return; }
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) {
    api(req, res, u).catch(e => { if (!res.headersSent) json(res, 500, { ok: false, error: e.message }); else res.end(); });
    return;
  }
  const file = resolveStatic(u.pathname === '/' ? '/index.html' : u.pathname);
  if (!file) { res.writeHead(403); res.end(); return; }
  sendStatic(req, res, file).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
};

// --- control channel -----------------------------------------------------
const wss = new WebSocketServer({ noServer: true });
const VIEWER_OPS = new Set(['layoutList', 'benchList', 'sizes', 'camshot', 'expStatus']);
const clients = new Set();
const broadcast = msg => { const s = JSON.stringify(msg); for (const c of clients) if (c.readyState === 1) c.send(s); };

const shop = new PrintShop(lab, broadcast);
lab.onPrinterMoved = o => shop.follow(o);

lab.on('state', () => broadcast({ t: 'state', ...lab.snapshot() }));
lab.on('status', (id, status) => broadcast({ t: 'status', id, status }));
lab.on('moved', m => broadcast({ t: 'moved', ...m }));
lab.on('phys', list => broadcast({ t: 'phys', list }));
lab.on('traffic', links => broadcast({ t: 'traffic', links }));
lab.on('info', (id, info) => broadcast({ t: 'info', id, info }));
lab.on('gpio', (id, g) => broadcast({ t: 'gpio', id, out: g.out, dir: g.dir }));
lab.on('bench', m => broadcast({ t: 'bench', ...m }));
lab.on('pwm', (id, pins) => broadcast({ t: 'pwm', id, pins }));
lab.on('oled', (id, fb) => broadcast({ t: 'oled', id, fb }));
lab.on('arm', (id, v) => broadcast({ t: 'arm', id, ...v }));


wss.on('connection', ws => {
  clients.add(ws);
  ws.send(JSON.stringify({ t: 'state', ...lab.snapshot() }));
  ws.on('message', async raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    try {
      // A phone opens the lab as a viewer: from then on that connection may only read.
      if (m.op === 'viewer') { ws.viewer = true; return; }
      // A web page that can draw the pages of a guide says so.
      if (m.op === 'renderer') { shop.renderers.add(ws); return; }
      if (m.op === 'renderFailed') { shop.failed(m.doc, m.error); return; }
      if (ws.viewer && !VIEWER_OPS.has(m.op)) throw new Error('보기 전용 연결입니다');
      const fn = ops[m.op];
      if (!fn) throw new Error(`unknown op ${m.op}`);
      const r = await fn(m, ws);
      if (m.rid) ws.send(JSON.stringify({ t: 'reply', rid: m.rid, ok: true, result: r ?? null }));
    } catch (e) {
      ws.send(JSON.stringify({ t: 'reply', rid: m.rid, ok: false, error: e.message }));
    }
  });
  ws.on('close', () => { clients.delete(ws); shop.renderers.delete(ws); });
});

// --- display: websocket <-> QEMU VNC ---------------------------------------
const vncWss = new WebSocketServer({ noServer: true });
vncWss.on('connection', (ws, req, id) => {
  const vm = lab.vm(id);
  if (!vm?.proc) { ws.close(4404, 'board is off'); return; }
  const sock = net.connect(new URL(req.url, 'http://x').searchParams.get('head') === '1' ? vm.ports.vnc2 : vm.ports.vnc, '127.0.0.1');
  sock.on('data', d => { if (ws.readyState === 1) ws.send(d); });
  sock.on('close', () => ws.close());
  sock.on('error', () => ws.close());
  ws.on('message', d => sock.write(d));
  ws.on('close', () => sock.destroy());
});

// --- debug UART ------------------------------------------------------------
const serialWss = new WebSocketServer({ noServer: true });
const serialClients = new Map();   // board id -> Set<ws>
lab.on('serial', (id, data) => { for (const ws of serialClients.get(id) || []) if (ws.readyState === 1) ws.send(data); });
serialWss.on('connection', (ws, req, id) => {
  if (!serialClients.has(id)) serialClients.set(id, new Set());
  serialClients.get(id).add(ws);
  const vm = lab.vm(id);
  if (vm?.serialBuf.length) ws.send(vm.serialBuf);
  ws.on('message', d => lab.vm(id)?.writeSerial(d));
  ws.on('close', () => serialClients.get(id)?.delete(ws));
});

// --- webcam frames: the browser renders each camera's view and sends JPEGs ---
const camWss = new WebSocketServer({ noServer: true });
const camClients = new Map();      // camera object id -> Set<ws>
// Every open page could draw the same camera; only one does (the others are told the camera is idle).
// If that page stops delivering (a phone put away, a laptop asleep), the next one takes over.
const camSender = new Map();       // camera object id -> { ws, at }
const camSay = id => {
  const mode = lab.cameras.get(id)?.mode() || { streaming: false }, set = camClients.get(id) || new Set();
  let s = camSender.get(id);
  if (!s || !set.has(s.ws)) { const ws = [...set][0]; s = ws ? { ws, at: Date.now() } : null; if (s) camSender.set(id, s); else camSender.delete(id); }
  for (const ws of set) if (ws.readyState === 1) ws.send(JSON.stringify(ws === s?.ws ? mode : { ...mode, streaming: false }));
};
lab.on('camera-mode', id => { const s = camSender.get(id); if (s) s.at = Date.now(); camSay(id); });
setInterval(() => {
  for (const [id, s] of camSender) {
    const set = camClients.get(id);
    if (!set || set.size < 2 || !lab.cameras.get(id)?.mode().streaming || Date.now() - s.at < 4000) continue;
    const list = [...set];
    camSender.set(id, { ws: list[(list.indexOf(s.ws) + 1) % list.length], at: Date.now() });
    camSay(id);
  }
}, 2000).unref();
camWss.on('connection', (ws, req, id) => {
  if (!camClients.has(id)) camClients.set(id, new Set());
  camClients.get(id).add(ws);
  camSay(id);
  ws.on('message', (d, isBinary) => {
    if (!isBinary) return;
    const s = camSender.get(id);
    if (s?.ws === ws) s.at = Date.now();
    lab.cameras.get(id)?.pushFrame(d);
  });
  ws.on('close', () => { camClients.get(id)?.delete(ws); camSay(id); });
});

// --- workstation PC: SSH to a board it can reach, and its end of a USB serial cable ---
const pcWss = new WebSocketServer({ noServer: true });
pcWss.on('connection', async (ws, req, id) => {
  const u = new URL(req.url, 'http://x');
  const say = t => { if (ws.readyState === 1) ws.send(Buffer.from(t)); };
  try {
    if (u.searchParams.get('serial')) {
      const [cable, end] = u.searchParams.get('serial').split(':');
      const link = lab.pcSerialOpen(cable, end, d => { if (ws.readyState === 1) ws.send(d); });
      ws.on('message', (d, isBinary) => { if (isBinary) link.write(d); });
      ws.on('close', link.close);
      return;
    }
    const t = lab.pcSshTarget(id, u.searchParams.get('board'));
    const { Client } = await import('ssh2');
    const conn = new Client();
    ws.on('close', () => conn.end());
    conn.on('ready', () => {
      conn.shell({ term: 'xterm-256color', cols: Number(u.searchParams.get('cols')) || 100, rows: Number(u.searchParams.get('rows')) || 28 }, (err, stream) => {
        if (err) { say(`\r\n${err.message}\r\n`); ws.close(); return; }
        stream.on('data', d => { if (ws.readyState === 1) ws.send(d); });
        stream.on('close', () => { conn.end(); ws.close(); });
        ws.on('message', (d, isBinary) => {
          if (isBinary) { stream.write(d); return; }
          try { const m = JSON.parse(d); if (m.cols) stream.setWindow(m.rows, m.cols, 0, 0); } catch { /* not a resize message */ }
        });
      });
    });
    conn.on('error', e => { say(`\r\nssh: ${e.message}\r\n`); ws.close(); });
    conn.connect({ host: '127.0.0.1', port: t.port, username: t.user, password: t.password, readyTimeout: 60000, hostVerifier: () => true });
  } catch (e) { say(`\r\n${e.message}\r\n`); ws.close(); }
});

const chatWss = new WebSocketServer({ noServer: true });
const agentWss = new WebSocketServer({ noServer: true });
if (CHAT_MODE === 'relay') attachChatRelay(chatWss, agentWss); else attachChat(chatWss);

const upgrade = (req, sock, head) => {
  if (!trusted(req)) { sock.destroy(); return; }
  const u = new URL(req.url, 'http://x');
  const [, kind, id] = u.pathname.split('/');
  // Only the chat agent that knows the token may take over the chat.
  if (kind === 'chatagent' && (CHAT_MODE !== 'relay' || !CHAT_TOKEN || u.searchParams.get('token') !== CHAT_TOKEN)) { sock.destroy(); return; }
  const target = { ws: wss, vnc: vncWss, serial: serialWss, cam: camWss, pc: pcWss, chat: chatWss, chatagent: agentWss }[kind] || null;
  if (!target) { sock.destroy(); return; }
  target.handleUpgrade(req, sock, head, ws => target.emit('connection', ws, req, id));
};

for (const addr of BIND) {
  const server = http.createServer(handle);
  server.on('upgrade', upgrade);
  server.listen(HTTP_PORT, addr, () => console.log(`board-sim: http://${addr}:${HTTP_PORT}`));
}

// The same site over https with a self-signed certificate (made once with
// openssl). Needed only for the real webcam; skipped when openssl is missing.
function tlsOptions() {
  const dir = path.join(VMS, 'tls'), key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    fs.mkdirSync(dir, { recursive: true });
    const names = [...new Set([...HOSTS].map(h => h.replace(/:\d+$/, '')))].map(n => (/^[\d.]+$/.test(n) ? `IP:${n}` : `DNS:${n}`)).join(',');
    const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=board-lab', '-addext', `subjectAltName=${names}`, '-keyout', 'key.pem', '-out', 'cert.pem'], { cwd: dir, stdio: 'ignore' });
    if (r.status !== 0) return null;
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}
const tls = tlsOptions();
if (tls) for (const addr of BIND) {
  const server = https.createServer(tls, handle);
  server.on('upgrade', upgrade);
  server.on('error', e => console.error('[https]', e.message));
  server.listen(HTTPS_PORT, addr, () => console.log(`board-sim: https://${addr}:${HTTPS_PORT}`));
}

async function stop() {
  console.log('stopping VMs...');
  await lab.shutdown();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
