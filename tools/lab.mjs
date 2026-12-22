#!/usr/bin/env node
// Command-line control of the running board lab (the same things a person does
// with the mouse). Talks to the lab server on this machine.
//
//   node tools/lab.mjs state                       everything on the bench, as JSON
//   node tools/lab.mjs types                       object types that can be added
//   node tools/lab.mjs add <type> [x z] [rotDeg] [--image jetson-nano|rdk-x5]
//   node tools/lab.mjs kit list | <set> [x z]        experiment sets: a whole experiment, wired up and running
//   node tools/lab.mjs make <spec.json | '{...}'> [x z] [rotDeg]   a thing the catalog does not have, from simple shapes
//   node tools/lab.mjs guides                        experiments a guide can be printed for, and the printers
//   node tools/lab.mjs print <board> [extra.json | '{...}']        print the build guide for that board's experiment
//   node tools/lab.mjs move <id> <x> <z> [rotDeg]
//   node tools/lab.mjs remove <id>
//   node tools/lab.mjs connect <object>:<plug> <object>:<port>
//   node tools/lab.mjs disconnect <object>:<plug>
//   node tools/lab.mjs switch <power-strip-id> on|off
//   node tools/lab.mjs power-button <board>        clean shutdown / boot again after shutdown
//   node tools/lab.mjs wait <board> [state=running] [timeoutSec=180]
//   node tools/lab.mjs exec <board> <shell command...>     runs as root inside the board
//   node tools/lab.mjs serial <board> [bytes=4000]         recent debug-UART text
//   node tools/lab.mjs screen <board> [out.png] [2]        save the board's video output (2: the second monitor)
//   node tools/lab.mjs cable <cable-id> <latencyMs> <lossPct>
//   node tools/lab.mjs camview <camera-id> on|off           show the camera picture on its board's screen
//   node tools/lab.mjs undo | redo                          step back / forward through bench changes
//   node tools/lab.mjs layout list | save <name> | load <name> | delete <name>
//   node tools/lab.mjs wifi <board> <ssid> [password]       join a router's Wi-Fi from that board
//   node tools/lab.mjs press <button-id> [ms=500]           press a push-button module
//   node tools/lab.mjs set <id> <prop> <value>              e.g. set sensorbme2801 temp 31.5 / set router1 ssid MyLab
//   node tools/lab.mjs arm <arm-id> <install|status|home|disable|teach|look|calib|expert|run>   run an arm program on the board the arm is wired to
//   node tools/lab.mjs accel <board> on|off                 inference accelerator (stands in for the board's GPU / BPU)
//   node tools/lab.mjs gui <board> on|off                   desktop (GUI) or text console on the board's screen
//   node tools/lab.mjs exp <board> <yolo|circuit|robot|piper|net-server|net-client|off> [peer-hostname]   experiment the board runs by itself
//   node tools/lab.mjs bench <board>                        measure the board's speed (CPU, memory, disk, float, YOLO)
//   node tools/lab.mjs bench list                           earlier results
//   node tools/lab.mjs time <board> <shell command...>      time one command inside the board
import fs from 'node:fs';

// The lab server: this machine, unless tools/remote.json (or BOARDSIM_URL) names another one.
let remote = null;
try { remote = JSON.parse(fs.readFileSync(new URL('./remote.json', import.meta.url), 'utf8')); } catch { /* local lab */ }
const BASE = process.env.BOARDSIM_URL || remote?.url || `http://127.0.0.1:${process.env.BOARDSIM_PORT || 8088}`;
const [cmd, ...a] = process.argv.slice(2);

async function call(path, body) {
  let res;
  try { res = await fetch(BASE + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined); }
  catch { fail(`실험실 서버(${BASE})에 연결할 수 없습니다. 서버가 켜져 있는지 확인하세요 (start.bat).`); }
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('json')) return res;
  const j = await res.json();
  if (j.ok === false) fail(j.error);
  return j;
}
function fail(msg) { console.error('오류: ' + msg); process.exit(1); }
const op = (name, args) => call('/api/op', { op: name, ...args });
const spec = s => { try { return JSON.parse((s || '').trim().startsWith('{') ? s : fs.readFileSync(s, 'utf8')); } catch (e) { return fail(`설명을 읽지 못했습니다: ${e.message}`); } };
const deg = d => (Number(d) || 0) * Math.PI / 180;
const split = (s, what) => { const i = (s || '').indexOf(':'); if (i < 1) fail(`${what}은(는) "<물체id>:<이름>" 형식이어야 합니다 (받은 값: ${s})`); return [s.slice(0, i), s.slice(i + 1)]; };

switch (cmd) {
  case 'state': console.log(JSON.stringify(await call('/api/state'), null, 1)); break;
  case 'types': {
    const c = await call('/api/catalog');
    for (const [k, b] of Object.entries(c.boards)) console.log(`${k.padEnd(16)} 보드   ${b.title}${b.imageReady ? '' : '  (OS 이미지 없음)'}`);
    for (const [k, p] of Object.entries(c.peripherals)) console.log(`${k.padEnd(16)} ${String(p.role).padEnd(12)} ${p.title}${p.plugs ? '  플러그: ' + p.plugs.join(',') : ''}${p.ports ? '  포트: ' + p.ports.join(',') : ''}`);
    break;
  }
  case 'add': {
    const i = a.indexOf('--image');
    const props = i >= 0 ? { image: a[i + 1] } : {};
    const t = a.indexOf('--text');
    if (t >= 0) { props.text = a[t + 1]; if (a[t + 2] && !a[t + 2].startsWith('--')) props.sub = a[t + 2]; a.splice(t); }
    const rest = i >= 0 ? a.filter((_, n) => n !== i && n !== i + 1) : a;
    const r = await op('add', { type: rest[0], pos: [Number(rest[1]) || 0, 0, Number(rest[2]) || 0], props });
    if (rest[3]) await op('move', { id: r.result.id, pos: r.result.pos, rotY: deg(rest[3]) });
    console.log(r.result.id);
    break;
  }
  case 'kit': {
    if (!a[0] || a[0] === 'list') { for (const k of (await op('kits', {})).result) console.log(`${k.id.padEnd(10)} ${k.title} — ${k.sub}`); break; }
    const r = (await op('kit', { kit: a[0], ...(a[2] !== undefined ? { at: [Number(a[1]), Number(a[2])] } : {}) })).result;
    console.log(JSON.stringify(r)); break;
  }
  case 'make': {
    const m = spec(a[0]), r = (await op('add', { type: 'custom', pos: [Number(a[1]) || 0, 0, Number(a[2]) || 0], rotY: deg(a[3]), props: m })).result;
    console.log(r.id); break;
  }
  case 'guides': console.log(JSON.stringify((await op('guides', {})).result, null, 1)); break;
  case 'print': { const r = (await op('print', { board: a[0], ...(a[1] ? { extra: spec(a[1]) } : {}) })).result; console.log(`${r.paper} "${r.title}" ${r.pages}쪽`); break; }
  case 'move': await op('move', { id: a[0], pos: [Number(a[1]), 0, Number(a[2])], ...(a[3] !== undefined ? { rotY: deg(a[3]) } : {}) }); console.log('ok'); break;
  case 'remove': await op('remove', { id: a[0] }); console.log('ok'); break;
  case 'connect': { const [obj, port] = split(a[1], '포트'); split(a[0], '플러그'); await op('connect', { plug: a[0], obj, port }); console.log('ok'); break; }
  case 'disconnect': split(a[0], '플러그'); await op('disconnect', { plug: a[0] }); console.log('ok'); break;
  case 'switch': await op('prop', { id: a[0], key: 'on', value: a[1] !== 'off' }); console.log('ok'); break;
  case 'power-button': await op('powerButton', { board: a[0] }); console.log('ok'); break;
  case 'cable': await op('prop', { id: a[0], key: 'latencyMs', value: Number(a[1]) || 0 }); await op('prop', { id: a[0], key: 'lossPct', value: Number(a[2]) || 0 }); console.log('ok'); break;
  case 'camview': await op('camview', { camera: a[0], on: a[1] !== 'off' }); console.log('ok'); break;
  case 'undo': case 'redo': console.log((await op(cmd, {})).result ? 'ok' : '더 없음'); break;
  case 'layout': {
    const name = a.slice(1).join(' ');
    if (a[0] === 'save') console.log((await op('layoutSave', { name })).result.join('\n'));
    else if (a[0] === 'load') { await op('layoutLoad', { name }); console.log('ok'); }
    else if (a[0] === 'delete') console.log((await op('layoutDelete', { name })).result.join('\n'));
    else console.log((await op('layoutList', {})).result.join('\n'));
    break;
  }
  case 'wifi': console.log((await op('wifi', { board: a[0], ssid: a[1], psk: a[2] })).result); break;
  case 'press': await op('sensorInput', { id: a[0], down: true }); await new Promise(r => setTimeout(r, Number(a[1]) || 500)); await op('sensorInput', { id: a[0], down: false }); console.log('ok'); break;
  case 'set': { const v = a.slice(2).join(' '); await op('prop', { id: a[0], key: a[1], value: a[1] === 'parts' ? JSON.parse(v) : v !== '' && !isNaN(Number(v)) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v }); console.log('ok'); break; }
  case 'exp': if (a[2]) await op('prop', { id: a[0], key: 'expPeer', value: a[2] }); await op('prop', { id: a[0], key: 'exp', value: a[1] === 'off' ? '' : a[1] }); console.log('ok'); break;
  case 'arm': { const r = (await op('armRun', { id: a[0], action: a[1] || 'status' })).result; console.log(r.out); process.exitCode = r.code; break; }
  case 'accel': await op('prop', { id: a[0], key: 'accel', value: a[1] !== 'off' }); console.log('ok'); break;
  case 'gui': await op('prop', { id: a[0], key: 'gui', value: a[1] !== 'off' }); console.log('ok'); break;
  case 'bench': console.log(JSON.stringify(a[0] === 'list' ? (await op('benchList', {})).result : (await op('benchRun', { board: a[0] })).result, null, 1)); break;
  case 'time': console.log(JSON.stringify((await op('benchCmd', { board: a[0], run: a.slice(1).join(' ') })).result, null, 1)); break;
  case 'wait': { const r = await call('/api/wait', { board: a[0], state: a[1] || 'running', timeout: Number(a[2]) || 180 }); console.log(r.status.state); break; }
  case 'exec': {
    const r = await call('/api/exec', { board: a[0], run: a.slice(1).join(' '), timeout: Number(process.env.LAB_TIMEOUT) || 120 });
    process.stdout.write(r.out);
    process.exit(r.code);
  }
  // eslint-disable-next-line no-fallthrough
  case 'serial': console.log(await (await call(`/api/serial/${a[0]}?bytes=${Number(a[1]) || 4000}`)).text()); break;
  case 'screen': {
    const res = await call(`/api/screen/${a[0]}${a[2] === '2' ? '?head=1' : ''}`);
    const out = a[1] || `${a[0]}-screen.png`;
    fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
    console.log(out);
    break;
  }
  default:
    console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//   ')).map(l => l.slice(5)).join('\n'));
}
