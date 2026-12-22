// Virtual USB devices served over the USB/IP protocol. A guest attaches with
// the kernel's own client (vhci-hcd + `usbip attach`), after which the device is
// indistinguishable from real USB hardware: it shows up in lsusb and is bound by
// the normal class driver. This file implements the protocol plus one device:
// a UVC webcam (MJPEG over a bulk endpoint) whose frames come from the 3D scene.
import net from 'node:net';
import { EventEmitter } from 'node:events';

const USBIP_VERSION = 0x0111;
const OP_REQ_DEVLIST = 0x8005, OP_REP_DEVLIST = 0x0005, OP_REQ_IMPORT = 0x8003, OP_REP_IMPORT = 0x0003;
const CMD_SUBMIT = 1, CMD_UNLINK = 2, RET_SUBMIT = 3, RET_UNLINK = 4;
const EPIPE = -32, ECONNRESET = -104;

const u16 = n => [n & 0xff, (n >> 8) & 0xff];
const u32 = n => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const strDesc = s => { const b = Buffer.from(s, 'utf16le'); return Buffer.concat([Buffer.from([b.length + 2, 3]), b]); };

// ------------------------------------------------------------------ UVC camera
export const CAMERA_MODES = [
  { w: 640, h: 480, fps: [30, 15] },
  { w: 1280, h: 720, fps: [30, 15] },
  { w: 320, h: 240, fps: [30, 15] },
];
const MAX_FRAME = 2 * 1024 * 1024;
const VS_PROBE = 1, VS_COMMIT = 2;

function cameraDescriptors() {
  const device = Buffer.from([
    18, 1, ...u16(0x0200), 0xEF, 0x02, 0x01, 64,       // misc class + IAD
    ...u16(0x1209), ...u16(0x0001), ...u16(0x0100),     // pid.codes test VID/PID (no vendor quirks apply)
    1, 2, 3, 1,
  ]);
  const frames = CAMERA_MODES.map((m, i) => Buffer.from([
    26 + 4 * m.fps.length, 0x24, 0x07, i + 1, 0,
    ...u16(m.w), ...u16(m.h),
    ...u32(m.w * m.h * 2), ...u32(m.w * m.h * 8 * m.fps[0]),
    ...u32(MAX_FRAME), ...u32(Math.round(1e7 / m.fps[0])),
    m.fps.length, ...m.fps.flatMap(f => u32(Math.round(1e7 / f))),
  ]));
  const format = Buffer.from([11, 0x24, 0x06, 1, frames.length, 1, 1, 0, 0, 0, 0]);
  const color = Buffer.from([6, 0x24, 0x0D, 1, 1, 4]);
  const vsBody = Buffer.concat([format, ...frames, color]);
  const vsHeader = Buffer.from([14, 0x24, 0x01, 1, ...u16(14 + vsBody.length), 0x81, 0, 2, 0, 0, 0, 1, 0]);
  const cameraTerminal = Buffer.from([17, 0x24, 0x02, 1, ...u16(0x0201), 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0]);
  const outputTerminal = Buffer.from([9, 0x24, 0x03, 2, ...u16(0x0101), 0, 1, 0]);
  const vcHeader = Buffer.from([13, 0x24, 0x01, ...u16(0x0100), ...u16(13 + cameraTerminal.length + outputTerminal.length), ...u32(48000000), 1, 1]);
  const body = Buffer.concat([
    Buffer.from([8, 11, 0, 2, 0x0E, 0x03, 0x00, 2]),               // interface association: video
    Buffer.from([9, 4, 0, 0, 0, 0x0E, 0x01, 0x00, 2]),             // VideoControl interface
    vcHeader, cameraTerminal, outputTerminal,
    Buffer.from([9, 4, 1, 0, 1, 0x0E, 0x02, 0x00, 0]),             // VideoStreaming interface
    vsHeader, vsBody,
    Buffer.from([7, 5, 0x81, 0x02, ...u16(512), 0]),               // bulk IN, high speed
  ]);
  const config = Buffer.concat([Buffer.from([9, 2, ...u16(9 + body.length), 2, 1, 0, 0x80, 250]), body]);
  return { device, config };
}

export class UvcCamera extends EventEmitter {
  constructor(busid, serial) {
    super();
    this.busid = busid;
    this.usb = { idVendor: 0x1209, idProduct: 0x0001, bcdDevice: 0x0100, cls: 0xEF, sub: 2, proto: 1, interfaces: [[0x0E, 1, 0], [0x0E, 2, 0]] };
    const d = cameraDescriptors();
    this.deviceDesc = d.device; this.configDesc = d.config;
    this.strings = ['', 'boardsim', 'Virtual USB Camera', serial];
    this.probe = this._ctrl(1, 1, Math.round(1e7 / 30));
    this.commit = Buffer.from(this.probe);
    this.streaming = false;
    this.fid = 0;
    this.pending = [];        // IN requests waiting for video data: { seq, len, reply }
    this.current = null;      // payload being sent: { buf, off }
    this.next = null;         // newest frame not yet started
  }

  _ctrl(format, frame, interval) {
    const b = Buffer.alloc(26);
    b.writeUInt16LE(0, 0); b[2] = format; b[3] = frame; b.writeUInt32LE(interval, 4);
    b.writeUInt32LE(MAX_FRAME, 18); b.writeUInt32LE(MAX_FRAME, 22);
    return b;
  }

  /** Mode the guest has selected: what the frame source should produce. */
  mode() {
    const m = CAMERA_MODES[this.commit[3] - 1] || CAMERA_MODES[0];
    return { w: m.w, h: m.h, fps: Math.round(1e7 / this.commit.readUInt32LE(4)), streaming: this.streaming };
  }

  /** setup: 8-byte SETUP packet, data: OUT payload. Returns Buffer (IN data), true (OK) or null (STALL). */
  control(setup, data) {
    const type = setup[0], req = setup[1], value = setup.readUInt16LE(2), index = setup.readUInt16LE(4), length = setup.readUInt16LE(6);
    if ((type & 0x60) === 0) {                                     // standard request
      if (req === 6) {                                              // GET_DESCRIPTOR
        const kind = value >> 8, idx = value & 0xff;
        if (kind === 1) return this.deviceDesc;
        if (kind === 2) return this.configDesc;
        if (kind === 3) return idx === 0 ? Buffer.from([4, 3, 0x09, 0x04]) : this.strings[idx] ? strDesc(this.strings[idx]) : null;
        return null;                                                // qualifier, BOS...: not supported
      }
      if (req === 0) return Buffer.alloc(2);                        // GET_STATUS
      if (req === 8) return Buffer.from([1]);                       // GET_CONFIGURATION
      if (req === 10) return Buffer.from([0]);                      // GET_INTERFACE
      if (req === 1 && (type & 0x1f) === 2) { this._stop(); return true; }   // CLEAR_FEATURE(endpoint halt): stream stopped
      return true;                                                  // SET_CONFIGURATION, SET_INTERFACE...
    }
    if ((type & 0x60) === 0x20 && (index & 0xff) === 1) {           // class request -> VideoStreaming interface
      const sel = value >> 8;
      if (sel !== VS_PROBE && sel !== VS_COMMIT) return null;
      if (req === 0x01) {                                           // SET_CUR
        if (!data || data.length < 8) return null;
        const fmt = 1, frame = Math.min(CAMERA_MODES.length, Math.max(1, data[3]));
        const want = data.readUInt32LE(4), list = CAMERA_MODES[frame - 1].fps.map(f => Math.round(1e7 / f));
        const interval = list.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
        this.probe = this._ctrl(fmt, frame, interval);
        if (sel === VS_COMMIT) { this.commit = Buffer.from(this.probe); this.streaming = true; this.emit('mode', this.mode()); }
        return true;
      }
      if (req === 0x81 || req === 0x87) return (req === 0x81 && sel === VS_COMMIT ? this.commit : req === 0x87 ? this._ctrl(1, 1, Math.round(1e7 / 30)) : this.probe).subarray(0, length);
      if (req === 0x82) return this._ctrl(1, 1, Math.round(1e7 / 30)).subarray(0, length);                     // GET_MIN
      if (req === 0x83) return this._ctrl(1, CAMERA_MODES.length, Math.round(1e7 / 15)).subarray(0, length);   // GET_MAX
      if (req === 0x84) return this._ctrl(0, 0, 0).subarray(0, length);                                        // GET_RES
      if (req === 0x85) return Buffer.from(u16(26));                                                           // GET_LEN
      if (req === 0x86) return Buffer.from([3]);                                                               // GET_INFO: get+set
    }
    return null;
  }

  _stop() {
    if (!this.streaming) return;
    this.streaming = false; this.current = null; this.next = null;
    this.emit('mode', this.mode());
  }

  /** Guest asks for up to `len` bytes of video. */
  bulkIn(seq, len, reply) {
    this.pending.push({ seq, len, reply });
    this._pump();
  }

  unlink(seq) {
    const i = this.pending.findIndex(p => p.seq === seq);
    if (i < 0) return false;
    this.pending.splice(i, 1);
    return true;
  }

  /** One JPEG image from the scene. */
  pushFrame(jpeg) {
    if (!this.streaming || jpeg.length + 2 > MAX_FRAME) return;
    this.next = jpeg;
    this._pump();
  }

  _pump() {
    while (this.pending.length) {
      if (!this.current) {
        if (!this.next) return;
        const jpeg = this.next; this.next = null;
        this.fid ^= 1;
        // One payload per frame: 2-byte header (end-of-header | end-of-frame | frame id) + image.
        let buf = Buffer.concat([Buffer.from([2, 0x80 | 0x02 | this.fid]), jpeg]);
        // The driver recognises the end of a payload by a short transfer.
        if (buf.length % this.pending[0].len === 0) buf = Buffer.concat([buf, Buffer.alloc(1)]);
        this.current = { buf, off: 0 };
      }
      const p = this.pending.shift(), c = this.current;
      const chunk = c.buf.subarray(c.off, c.off + p.len);
      c.off += chunk.length;
      if (c.off >= c.buf.length) this.current = null;
      p.reply(0, chunk);
    }
  }

  reset() { this.pending = []; this.current = null; this.next = null; this.streaming = false; this.emit('mode', this.mode()); }
}

// ------------------------------------------------------------ USB/IP server
export class UsbipServer {
  constructor(port = 3240) {
    this.devices = new Map();      // busid -> device
    this.sessions = new Map();     // busid -> socket currently importing it
    this.server = net.createServer(sock => this._conn(sock));
    this.server.on('error', e => console.error('[usbip]', e.message));
    this.server.listen(port, '127.0.0.1');
  }

  add(dev) { this.devices.set(dev.busid, dev); }

  /** Unplug: drop the device and the guest's connection to it. */
  remove(busid) {
    this.devices.delete(busid);
    this.sessions.get(busid)?.destroy();
    this.sessions.delete(busid);
  }

  attached(busid) { return this.sessions.has(busid); }

  _devInfo(dev, n) {
    const b = Buffer.alloc(312);
    b.write(`/sys/devices/boardsim/usb1/${dev.busid}`, 0, 'ascii');
    b.write(dev.busid, 256, 'ascii');
    b.writeUInt32BE(1, 288); b.writeUInt32BE(n + 2, 292); b.writeUInt32BE(3, 296);     // bus 1, dev n, high speed
    b.writeUInt16BE(dev.usb.idVendor, 300); b.writeUInt16BE(dev.usb.idProduct, 302); b.writeUInt16BE(dev.usb.bcdDevice, 304);
    b[306] = dev.usb.cls; b[307] = dev.usb.sub; b[308] = dev.usb.proto; b[309] = 1; b[310] = 1; b[311] = dev.usb.interfaces.length;
    return b;
  }

  _conn(sock) {
    let buf = Buffer.alloc(0), dev = null;
    sock.setNoDelay(true);
    sock.on('error', () => {});
    sock.on('close', () => { if (dev && this.sessions.get(dev.busid) === sock) { this.sessions.delete(dev.busid); dev.reset(); } });
    const reply = (seq, status, data, isIn) => {
      const h = Buffer.alloc(48);
      h.writeUInt32BE(RET_SUBMIT, 0); h.writeUInt32BE(seq, 4);
      h.writeInt32BE(status, 20); h.writeUInt32BE(data ? data.length : 0, 24);
      sock.write(isIn && data?.length ? Buffer.concat([h, data]) : h);
    };
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (!dev) {                                          // negotiation phase
          if (buf.length < 8) return;
          const code = buf.readUInt16BE(2);
          if (code === OP_REQ_DEVLIST) {
            buf = buf.subarray(8);
            const list = [...this.devices.values()];
            const head = Buffer.alloc(12);
            head.writeUInt16BE(USBIP_VERSION, 0); head.writeUInt16BE(OP_REP_DEVLIST, 2); head.writeUInt32BE(list.length, 8);
            sock.write(Buffer.concat([head, ...list.flatMap((d, i) => [this._devInfo(d, i), ...d.usb.interfaces.map(x => Buffer.from([...x, 0]))])]));
            continue;
          }
          if (code === OP_REQ_IMPORT) {
            if (buf.length < 40) return;
            const busid = buf.subarray(8, 40).toString('ascii').replace(/\0.*$/, '');
            buf = buf.subarray(40);
            const d = this.devices.get(busid);
            const head = Buffer.alloc(8);
            head.writeUInt16BE(USBIP_VERSION, 0); head.writeUInt16BE(OP_REP_IMPORT, 2);
            if (!d || this.sessions.has(busid)) { head.writeUInt32BE(1, 4); sock.write(head); sock.end(); return; }
            sock.write(Buffer.concat([head, this._devInfo(d, [...this.devices.keys()].indexOf(busid))]));
            dev = d; this.sessions.set(busid, sock);
            continue;
          }
          sock.destroy(); return;
        }
        if (buf.length < 48) return;                         // URB phase
        const cmd = buf.readUInt32BE(0), seq = buf.readUInt32BE(4), dirIn = buf.readUInt32BE(12) === 1, ep = buf.readUInt32BE(16);
        if (cmd === CMD_UNLINK) {
          const victim = buf.readUInt32BE(20);
          buf = buf.subarray(48);
          const h = Buffer.alloc(48);
          h.writeUInt32BE(RET_UNLINK, 0); h.writeUInt32BE(seq, 4);
          h.writeInt32BE(dev.unlink(victim) ? ECONNRESET : 0, 20);
          sock.write(h);
          continue;
        }
        if (cmd !== CMD_SUBMIT) { sock.destroy(); return; }
        const len = buf.readUInt32BE(24);
        const total = 48 + (dirIn ? 0 : len);
        if (buf.length < total) return;
        const setup = Buffer.from(buf.subarray(40, 48)), out = dirIn ? null : Buffer.from(buf.subarray(48, total));
        buf = buf.subarray(total);
        if (ep === 0) {
          const r = dev.control(setup, out);
          if (r === null) reply(seq, EPIPE, null, dirIn);
          else if (r === true) reply(seq, 0, dirIn ? Buffer.alloc(0) : out, false);
          else reply(seq, 0, r.subarray(0, len), true);
        } else if (dirIn) {
          dev.bulkIn(seq, len, (status, data) => reply(seq, status, data, true));
        } else reply(seq, 0, out, false);
      }
    });
  }
}
