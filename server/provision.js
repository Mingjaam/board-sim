// Build a board type's "golden" OS image: boot the stock Ubuntu cloud image
// once, let cloud-init install everything the simulator needs, power off, and
// keep the result. Every SD card in the lab is a thin overlay on a golden image.
//
//   node server/provision.js <board-type> [--force]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { BOARDS } from './catalog.js';
import { IMAGES, GUEST, HOST_FROM_GUEST } from './config.js';
import { BoardVM, createOverlay } from './vm.js';

const type = process.argv[2];
const board = BOARDS[type];
if (!board) { console.error(`usage: node server/provision.js <${Object.keys(BOARDS).join('|')}> [--force]`); process.exit(2); }
const golden = path.join(IMAGES, board.golden);
if (fs.existsSync(golden) && !process.argv.includes('--force')) { console.log(`${board.golden} already exists (use --force to rebuild)`); process.exit(0); }

const slot = 40 + Object.keys(BOARDS).indexOf(type);   // port block away from lab VMs
const port = 8090 + 1 + Object.keys(BOARDS).indexOf(type);
const base = `http://${HOST_FROM_GUEST}:${port}`;

const userData = `#cloud-config
hostname: ${board.hostnamePrefix}
manage_etc_hosts: true
users:
  - name: ${board.user}
    gecos: ${board.short}
    plain_text_passwd: ${board.password}
    lock_passwd: false
    shell: /bin/bash
    sudo: "ALL=(ALL) NOPASSWD:ALL"
    groups: [adm, sudo, video, audio, dialout, plugdev]
ssh_pwauth: true
runcmd:
  - "curl -fsS ${base}/guest/provision.sh -o /root/provision.sh"
  - "bash /root/provision.sh ${type} ${base} > /var/log/boardsim-provision.log 2>&1; tail -n 3 /var/log/boardsim-provision.log > /dev/ttyAMA0"
power_state:
  mode: poweroff
  delay: now
  timeout: 1800
  condition: true
`;

const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/ci/user-data') return res.end(userData);
  if (u === '/ci/meta-data') return res.end(`instance-id: golden-${type}\nlocal-hostname: ${board.hostnamePrefix}\n`);
  if (u === '/ci/vendor-data' || u === '/ci/network-config') { res.statusCode = 404; return res.end(); }
  if (u.startsWith('/guest/')) {
    const f = path.join(GUEST, path.basename(u));
    if (fs.existsSync(f)) return res.end(fs.readFileSync(f));
  }
  res.statusCode = 404; res.end();
});
await new Promise(r => server.listen(port, '127.0.0.1', r));

const tmp = golden + '.building';
fs.rmSync(tmp, { force: true });
createOverlay(tmp, path.join(IMAGES, board.baseImage));
const logFile = golden + '.log';
const log = fs.createWriteStream(logFile);

const vm = new BoardVM({ id: `golden-${type}`, slot, board, disk: tmp, serialTag: `ds=nocloud-net;s=${base}/ci/` });
vm.on('serial', d => log.write(d));
const t0 = Date.now();
console.log(`[${type}] building ${board.golden} from ${board.baseImage} (serial log: ${logFile})`);
await vm.start();
const tick = setInterval(() => console.log(`[${type}] ${Math.round((Date.now() - t0) / 1000)}s state=${vm.state}`), 60000);
await vm.waitExit();
clearInterval(tick);
server.close();
log.end();

const ok = vm.serialBuf.includes('BOARDSIM-PROVISION-DONE') || fs.readFileSync(logFile).includes('BOARDSIM-PROVISION-DONE');
if (!ok) { console.error(`[${type}] FAILED: guest powered off without finishing provisioning. See ${logFile}`); process.exit(1); }
fs.rmSync(golden, { force: true });
fs.renameSync(tmp, golden);
console.log(`[${type}] done in ${Math.round((Date.now() - t0) / 1000)}s -> ${golden}`);
