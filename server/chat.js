// Assistant chat: each message from the floating chat window is handed to the
// local Claude Code CLI running non-interactively in this project folder. It
// drives the lab through tools/lab.mjs and may edit the app's code. One
// conversation is kept across messages (and restarts) by resuming its session.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, VMS } from './config.js';

const SESSION_FILE = path.join(VMS, 'chat-session.json');
const local = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
const CLAUDE = fs.existsSync(local) ? local : 'claude';

// What the assistant may do without anyone approving each step: read and edit
// files in this project, and run the lab control tool and syntax checks.
const ALLOWED = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash(node tools/lab.mjs:*)', 'Bash(node --check:*)', 'Bash(node tools/sync.mjs:*)'];

const loadSession = () => { try { return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')).id; } catch { return null; } };
const saveSession = id => { fs.mkdirSync(VMS, { recursive: true }); fs.writeFileSync(SESSION_FILE, JSON.stringify({ id })); };

/** One-line description of a tool call, for the chat transcript. */
function describeTool(name, input = {}) {
  if (name === 'Bash') return input.command || '';
  if (name === 'Edit' || name === 'Write' || name === 'Read') return `${name} ${path.relative(ROOT, input.file_path || '') || input.file_path || ''}`;
  if (name === 'Grep') return `검색 "${input.pattern}"`;
  if (name === 'Glob') return `파일 찾기 ${input.pattern}`;
  return name;
}

/**
 * The chat itself, independent of how messages travel. `send(msg)` goes to every
 * open chat window; `handle(m, reply)` takes one message from a window.
 */
export function chatCore(send) {
  let proc = null;

  function run(text) {
    const session = loadSession();
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--allowedTools', ...ALLOWED];
    if (session) args.push('--resume', session);
    send({ t: 'user', text });
    send({ t: 'busy', busy: true });
    proc = spawn(CLAUDE, args, { cwd: ROOT, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    proc.stdin.end(text);
    let buf = '', err = '', edited = new Set();
    proc.stderr.on('data', d => { err = (err + d).slice(-2000); });
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.session_id && m.type === 'system' && m.subtype === 'init') saveSession(m.session_id);
        if (m.type === 'assistant') {
          for (const c of m.message?.content || []) {
            if (c.type === 'text' && c.text.trim()) send({ t: 'text', text: c.text });
            if (c.type === 'tool_use') {
              send({ t: 'tool', text: describeTool(c.name, c.input) });
              if ((c.name === 'Edit' || c.name === 'Write') && c.input?.file_path) edited.add(path.relative(ROOT, c.input.file_path).replaceAll('\\', '/'));
            }
          }
        }
        if (m.type === 'result' && m.is_error) send({ t: 'error', text: String(m.result || '실패했습니다') });
      }
    });
    proc.on('error', e => send({ t: 'error', text: `Claude CLI를 실행하지 못했습니다: ${e.message}` }));
    proc.on('close', code => {
      proc = null;
      if (code && err.trim()) send({ t: 'error', text: err.trim().split('\n').pop() });
      // Page code is served fresh on reload; server code only changes on restart.
      const files = [...edited];
      if (files.length) send({ t: 'edited', files, reload: files.some(f => f.startsWith('web/')), restart: files.some(f => f.startsWith('server/')) });
      send({ t: 'busy', busy: false });
    });
  }

  return {
    busy: () => !!proc,
    handle(m, reply) {
      if (m.t === 'say' && typeof m.text === 'string' && m.text.trim()) {
        if (proc) { reply({ t: 'error', text: '이전 요청을 처리하는 중입니다. 끝난 뒤 다시 보내 주세요.' }); return; }
        run(m.text.trim().slice(0, 8000));
      }
      if (m.t === 'stop' && proc) proc.kill();
      if (m.t === 'reset' && !proc) { fs.rmSync(SESSION_FILE, { force: true }); send({ t: 'reset' }); }
    },
  };
}

/** Chat windows on `wss`, with the transcript replayed to a page that (re)connects. */
function chatRoom(wss, onMessage, isBusy) {
  const history = [];
  const broadcast = msg => {
    if (msg.t === 'reset') history.length = 0;
    else if (msg.t !== 'busy') { history.push(msg); if (history.length > 400) history.shift(); }
    const s = JSON.stringify(msg);
    for (const c of wss.clients) if (c.readyState === 1) c.send(s);
  };
  wss.on('connection', ws => {
    for (const m of history) ws.send(JSON.stringify(m));
    ws.send(JSON.stringify({ t: 'busy', busy: isBusy() }));
    ws.on('message', raw => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      onMessage(m, msg => ws.send(JSON.stringify(msg)));
    });
  });
  return broadcast;
}

/** Chat handled by the Claude CLI on this machine. */
export function attachChat(wss) {
  let core;
  const broadcast = chatRoom(wss, (m, reply) => core.handle(m, reply), () => core.busy());
  core = chatCore(broadcast);
}

/**
 * Chat handled on another PC: its chat agent (tools/chat-agent.mjs) connects to
 * `agentWss`; messages from chat windows go to it, and what it sends goes to them.
 */
export function attachChatRelay(wss, agentWss) {
  let agent = null, busy = false;
  const broadcast = chatRoom(wss, (m, reply) => {
    if (agent?.readyState === 1) agent.send(JSON.stringify(m));
    else reply({ t: 'error', text: '채팅을 처리하는 PC가 연결되어 있지 않습니다. 그 PC에서 start-chat-agent.bat 을 실행하세요.' });
  }, () => busy);
  agentWss.on('connection', ws => {
    // One agent at a time: a second one waits its turn instead of pushing the first out.
    if (agent?.readyState === 1) { ws.close(4409, 'another chat agent is connected'); return; }
    agent = ws;
    ws.on('message', raw => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'busy') busy = !!m.busy;
      broadcast(m);
    });
    ws.on('close', () => { if (agent === ws) { agent = null; if (busy) { busy = false; broadcast({ t: 'busy', busy: false }); } } });
  });
}
