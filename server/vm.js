// One running board = one QEMU aarch64 process. This module builds the command
// line, owns the control (QMP) and serial-console connections, and exposes the
// hot-plug operations the lab needs.
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { ROOT, QEMU, QEMU_IMG, QEMU_ENV, QEMU_DATA, UEFI_CODE, PORT_BASE } from './config.js';
import { Qmp } from './qmp.js';

export function slotPorts(slot) {
  const b = PORT_BASE + slot * 10;
  return {
    qmp: b, serial: b + 1, ssh: b + 2,
    ethQemu: b + 3, ethHost: b + 4,     // wired NIC: QEMU side / our side (UDP)
    agent: b + 5,
    wlanQemu: b + 6, wlanHost: b + 7,   // radio backhaul NIC (hidden inside the guest, see agent.py)
    vncDisplay: 100 + slot, vnc: 5900 + 100 + slot,
    vncDisplay2: 300 + slot, vnc2: 5900 + 300 + slot,     // second video output
  };
}

// Stable, locally-administered MAC derived from a board id.
export function macFor(id, nic) {
  let h = 2166136261;
  for (const c of `${id}:${nic}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const b = [0x52, 0x54, 0x00, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff];
  return b.map(x => x.toString(16).padStart(2, '0')).join(':');
}

// QEMU's Windows build cannot open absolute paths containing non-ASCII
// characters, so every file is passed relative to the project root (the cwd of
// each QEMU process) and backing files relative to their overlay.
const rel = p => path.relative(ROOT, p).replaceAll('\\', '/');

export function createOverlay(file, backing, sizeGB = 32) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const back = path.relative(path.dirname(file), backing).replaceAll('\\', '/');
  execFileSync(QEMU_IMG, ['create', '-q', '-f', 'qcow2', '-b', back, '-F', 'qcow2', rel(file), `${sizeGB}G`], { cwd: ROOT, env: QEMU_ENV });
}

const SCROLLBACK = 256 * 1024;
let execSeq = 0;

export class BoardVM extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.id        board id (also used for MAC addresses)
   * @param {number} o.slot      port block index
   * @param {object} o.board     entry from catalog BOARDS
   * @param {string} o.disk      qcow2 file used as the boot medium
   * @param {string} o.serialTag value exposed as the DMI serial number (identity / cloud-init seed)
   * @param {number} [o.memMB]
   */
  constructor(o) {
    super();
    Object.assign(this, o);
    this.ports = slotPorts(o.slot);
    this.proc = null;
    this.qmp = null;
    this.state = 'off';            // off | starting | booting | running
    this.serialBuf = Buffer.alloc(0);
    this.serialSock = null;
    this.usb = new Map();          // port number -> device id
    this.stderr = '';
  }

  args() {
    const p = this.ports, b = this.board;
    const lo = '127.0.0.1';
    return [
      ...QEMU_DATA,
      '-name', this.id,
      '-M', 'virt,gic-version=3',
      '-cpu', b.cpu,
      '-smp', String(b.cores),
      '-m', String(this.memMB || b.memMB),
      '-accel', 'tcg,thread=multi,tb-size=512',
      '-bios', rel(UEFI_CODE),
      '-smbios', `type=1,manufacturer=boardsim,product=${b.dmiProduct},serial=${this.serialTag}`,
      '-display', 'none',
      '-vnc', `${lo}:${p.vncDisplay}`,
      '-vnc', `${lo}:${p.vncDisplay2},display=gpu0,head=1`,      // the second video output (a second monitor)
      '-qmp', `tcp:${lo}:${p.qmp},server=on,wait=off`,
      '-chardev', `socket,id=ser0,host=${lo},port=${p.serial},server=on,wait=off`,
      '-serial', 'chardev:ser0',
      '-monitor', 'none',
      // Fixed PCI slots so guest interface names never depend on probe order.
      '-device', 'virtio-gpu-pci,id=gpu0,max_outputs=2,addr=0x1',
      '-drive', `if=none,id=sd,file=${rel(this.disk)},format=qcow2,discard=unmap`,
      '-device', `virtio-blk-pci,drive=sd,addr=0x2,serial=${this.id}`,
      // sim0: simulator service link (provisioning, guest agent). Not a board feature.
      '-netdev', `user,id=sim,hostfwd=tcp:${lo}:${p.ssh}-:22`,
      '-device', `virtio-net-pci,netdev=sim,addr=0x3,mac=${macFor(this.id, 'sim')}`,
      // eth0: the board's RJ45 port. Each frame travels as one UDP datagram to the lab's cable simulator.
      '-netdev', `dgram,id=eth,local.type=inet,local.host=${lo},local.port=${p.ethQemu},remote.type=inet,remote.host=${lo},remote.port=${p.ethHost}`,
      '-device', `virtio-net-pci,netdev=eth,id=nic-eth,addr=0x4,mac=${macFor(this.id, 'eth')}`,
      // Radio backhaul: what the guest's simulated access point bridges Wi-Fi traffic onto.
      '-netdev', `dgram,id=wl,local.type=inet,local.host=${lo},local.port=${p.wlanQemu},remote.type=inet,remote.host=${lo},remote.port=${p.wlanHost}`,
      '-device', `virtio-net-pci,netdev=wl,id=nic-wl,addr=0x8,mac=${macFor(this.id, 'wlbh')}`,
      '-device', 'qemu-xhci,id=xhci,addr=0x5,p2=8,p3=8',
      '-device', 'virtio-serial-pci,id=vser,addr=0x6',
      '-chardev', `socket,id=agent,host=${lo},port=${p.agent},server=on,wait=off`,
      '-device', 'virtserialport,chardev=agent,name=boardsim.agent',
      '-device', 'virtio-rng-pci,addr=0x7',
      // Two CAN buses, each with the board's USB-CAN adapter (can0 / can1) and the lab's end of the cable
      // (see guest/agent.py): real SJA1000 controllers, so bitrate and link state behave as on hardware.
      '-object', 'can-bus,id=canbus0', '-device', 'kvaser_pci,canbus=canbus0,addr=0x10', '-device', 'kvaser_pci,canbus=canbus0,addr=0x11',
      '-object', 'can-bus,id=canbus1', '-device', 'kvaser_pci,canbus=canbus1,addr=0x12', '-device', 'kvaser_pci,canbus=canbus1,addr=0x13',
    ];
  }

  async start() {
    if (this.proc) return;
    this.state = 'starting';
    this.emit('state', this.state);
    this.serialBuf = Buffer.alloc(0);
    this.stderr = '';
    this.usb.clear();
    const proc = spawn(QEMU, this.args(), { cwd: ROOT, env: QEMU_ENV, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    this.proc = proc;
    proc.stderr.on('data', d => { this.stderr = (this.stderr + d).slice(-4000); });
    proc.on('exit', code => {
      this.proc = null;
      this.qmp?.close(); this.qmp = null;
      this.serialSock?.destroy(); this.serialSock = null;
      this.agentSock?.destroy(); this.agentSock = null;
      this.state = 'off';
      this.emit('state', this.state);
      this.emit('exit', code, this.stderr);
    });
    try {
      this.qmp = new Qmp(this.ports.qmp);
      await this.qmp.connect();
      this.qmp.on('event', (ev, data) => this.emit('qmp-event', ev, data));
      // The cable starts unplugged; the lab raises the link when one is connected.
      await this.setLink('nic-eth', false);
      await this._connectSerial();
      this._connectAgent();
    } catch (e) {
      const detail = this.stderr.trim();
      this.kill();
      throw new Error(detail ? `${e.message}\n${detail}` : e.message);
    }
    this.state = 'booting';
    this.emit('state', this.state);
    // Watchdog: a boot that prints nothing for two minutes is stuck (seen once in the firmware).
    this.lastSerial = Date.now();
    const dog = setInterval(() => {
      if (this.proc !== proc || this.state !== 'booting') { clearInterval(dog); return; }
      if (Date.now() - this.lastSerial > 120000) { clearInterval(dog); this.emit('stuck'); }
    }, 10000);
    dog.unref();
  }

  _connectSerial() {
    return new Promise((resolve, reject) => {
      const s = net.connect(this.ports.serial, '127.0.0.1');
      s.once('connect', () => { this.serialSock = s; resolve(); });
      s.once('error', reject);
      s.on('data', d => {
        this.lastSerial = Date.now();
        this.serialBuf = Buffer.concat([this.serialBuf, d]);
        if (this.serialBuf.length > SCROLLBACK) this.serialBuf = this.serialBuf.subarray(this.serialBuf.length - SCROLLBACK);
        this.emit('serial', d);
        if (this.state === 'booting' && this.serialBuf.subarray(-400).includes('login:')) {
          this.state = 'running';
          this.emit('state', this.state);
        }
      });
    });
  }

  writeSerial(data) { this.serialSock?.write(data); }

  // The guest agent reports over a virtio-serial port; it only starts once the
  // OS is up, so keep trying while the VM lives.
  _connectAgent() {
    if (!this.proc) return;
    const s = net.connect(this.ports.agent, '127.0.0.1');
    let buf = '';
    s.setEncoding('utf8');
    s.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.t === 'exec') { const p = this.execs?.get(msg.id); if (p) { this.execs.delete(msg.id); p(msg); } }
        else this.emit('agent', msg);
      }
    });
    s.on('error', () => {});
    s.on('close', () => { if (this.proc) setTimeout(() => this._connectAgent(), 2000); });
    this.agentSock = s;
  }

  /** Run a shell command in the guest and return { code, out }. */
  agentExec(run, timeoutSec = 60) {
    this.execs ??= new Map();
    const id = `x${++execSeq}`;
    return new Promise((resolve, reject) => {
      const to = setTimeout(() => { this.execs.delete(id); reject(new Error('게스트 명령이 시간 안에 끝나지 않았습니다')); }, (timeoutSec + 5) * 1000);
      this.execs.set(id, msg => { clearTimeout(to); resolve({ code: msg.code, out: msg.out }); });
      this.agentSend({ cmd: 'exec', id, run, timeout: timeoutSec });
    });
  }

  /** PNG of what the board is putting on its video output. */
  async screenshot(file, head = 0) {
    await this.qmp.cmd('screendump', { filename: rel(file), format: 'png', device: 'gpu0', head });
  }

  /** Ask the guest agent to do something (see guest/agent.py). */
  agentSend(req) {
    if (this.agentSock?.writable) this.agentSock.write(JSON.stringify(req) + '\n');
  }

  // --- power -------------------------------------------------------------
  /** Ask the guest to shut down cleanly (ACPI power button). */
  async powerButton() { await this.qmp?.cmd('system_powerdown'); }

  /** Pull the plug. */
  kill() {
    if (!this.proc) return;
    const proc = this.proc;
    this.killed = true;
    if (this.qmp?.ready) this.qmp.cmd('quit').catch(() => {});
    setTimeout(() => { try { proc.kill(); } catch { /* already exited */ } }, 1500);
    // A wedged emulator ignores polite requests, and would keep the SD card image locked.
    setTimeout(() => { if (proc.exitCode === null && proc.signalCode === null) { try { proc.kill('SIGKILL'); } catch { /* gone */ } } }, 5000);
  }

  waitExit() {
    return new Promise(r => { if (!this.proc) r(); else this.once('exit', r); });
  }

  // --- hot plug ----------------------------------------------------------
  setLink(name, up) { return this.qmp.cmd('set_link', { name, up }); }

  /** Plug a QEMU USB device model into port `port`: "2", or "2.3" for port 3 of the hub in port 2. */
  async usbAttach(port, driver, props = {}) {
    port = String(port);
    if (this.usb.has(port)) await this.usbDetach(port);
    const id = `usb${port.replaceAll('.', '_')}`;
    await this.qmp.cmd('device_add', { driver, id, bus: 'xhci.0', port: String(port), ...props });
    this.usb.set(port, id);
    return id;
  }

  async usbDetach(port) {
    const id = this.usb.get(port);
    if (!id) return;
    this.usb.delete(port);
    await this.qmp.cmd('device_del', { id }).catch(() => {});
  }

  // --- input -------------------------------------------------------------
  /** events: QMP InputEvent objects (key / btn / abs). */
  sendInput(events) {
    if (!this.qmp?.ready || !events.length) return Promise.resolve();
    return this.qmp.cmd('input-send-event', { events }).catch(() => {});
  }
}
