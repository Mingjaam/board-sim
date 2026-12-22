#!/usr/bin/env node
// Upload this project's code to the machine the lab server runs on (over ssh).
//   node tools/sync.mjs             copy server/ web/ guest/ tools scripts, CLAUDE.md, package.json
//   node tools/sync.mjs --restart   ...then restart the lab server there (every board powers off!)
//   node tools/sync.mjs --status    is the server running there?
// Target comes from tools/remote.json: { "ssh": "<ssh host>", "dir": "<folder in home>", "url": "..." }
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let remote;
try { remote = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'remote.json'), 'utf8')); }
catch { console.error('오류: tools/remote.json 이 없습니다. 이 실험실은 이 PC에서 돌고 있어 올릴 곳이 없습니다.'); process.exit(1); }
const ssh = cmd => spawnSync('ssh', ['-o', 'BatchMode=yes', remote.ssh, cmd], { encoding: 'utf8' });
const arg = process.argv[2];

if (arg === '--status') {
  const r = ssh('systemctl --user is-active boardsim; systemctl --user show boardsim -p ActiveEnterTimestamp --value');
  console.log((r.stdout || r.stderr).trim());
  process.exit(0);
}

const tools = fs.readdirSync(path.join(ROOT, 'tools')).filter(f => /\.(mjs|py|sh)$/.test(f)).map(f => `tools/${f}`);
const tar = spawn('tar', ['-cf', '-', 'server', 'web', 'guest', 'CLAUDE.md', 'package.json', ...tools], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
const up = spawn('ssh', ['-o', 'BatchMode=yes', remote.ssh, `mkdir -p ${remote.dir} && tar -xf - -C ${remote.dir}`], { stdio: ['pipe', 'inherit', 'inherit'] });
tar.stdout.pipe(up.stdin);
up.on('close', code => {
  if (code) { console.error('오류: 올리지 못했습니다'); process.exit(1); }
  console.log(`올렸습니다 → ${remote.ssh}:~/${remote.dir}`);
  if (arg === '--restart') {
    const r = ssh('systemctl --user restart boardsim && sleep 2 && systemctl --user is-active boardsim');
    console.log('서버 재시작:', (r.stdout || r.stderr).trim(), '(보드는 모두 꺼졌다가, 멀티탭이 켜져 있던 것은 스스로 다시 부팅합니다)');
  }
});
