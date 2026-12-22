#!/usr/bin/env node
// Chat agent: run this on the PC whose Claude Code should answer the lab's chat
// window when the lab server itself runs on another machine. It connects out to
// that server (tools/remote.json), receives what people type in the chat, and
// runs the local Claude CLI in this project folder. Claude drives the remote lab
// with tools/lab.mjs and uploads code changes with tools/sync.mjs (ssh).
import fs from 'node:fs';
import { WebSocket } from 'ws';
import { chatCore } from '../server/chat.js';

let remote;
try { remote = JSON.parse(fs.readFileSync(new URL('./remote.json', import.meta.url), 'utf8')); }
catch { console.error('tools/remote.json 이 없습니다 (원격 실험실 설정).'); process.exit(1); }

let ws = null;
const core = chatCore(msg => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); });

function connect() {
  const url = remote.url.replace(/^http/, 'ws') + '/chatagent?token=' + encodeURIComponent(remote.token);
  const s = ws = new WebSocket(url);
  s.on('open', () => { console.log('채팅 에이전트 연결됨:', remote.url); s.send(JSON.stringify({ t: 'busy', busy: core.busy() })); });
  s.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    core.handle(m, msg => { if (s.readyState === 1) s.send(JSON.stringify(msg)); });
  });
  s.on('error', () => {});
  s.on('close', code => {
    if (ws === s) ws = null;
    if (code === 4409) console.log('다른 채팅 에이전트가 이미 연결되어 있습니다. 30초 뒤 다시 확인합니다.');
    setTimeout(connect, code === 4409 ? 30000 : 5000);
  });
}
connect();
