// Wired-network simulator. Every board NIC is a QEMU "dgram" netdev: each
// Ethernet frame the guest sends arrives here as one UDP datagram, and whatever
// we send back appears on the guest's eth0. Cables, switches and the router are
// modelled here, so real packets only flow where the user has plugged a cable.
import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';

const mac = (b, o) => [...b.subarray(o, o + 6)].map(x => x.toString(16).padStart(2, '0')).join(':');
const ip4 = (b, o) => `${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`;

function csum(buf, start, end, init = 0) {
  let s = init;
  for (let i = start; i + 1 < end; i += 2) s += buf.readUInt16BE(i);
  if ((end - start) & 1) s += buf[end - 1] << 8;
  while (s >> 16) s = (s & 0xffff) + (s >> 16);
  return (~s) & 0xffff;
}

/** One-line human summary of a frame, for the traffic view. */
export function describeFrame(f) {
  if (f.length < 14) return null;
  const d = { dst: mac(f, 0), src: mac(f, 6), len: f.length, proto: 'ETH', info: '' };
  const et = f.readUInt16BE(12);
  if (et === 0x0806 && f.length >= 42) {
    d.proto = 'ARP';
    d.info = f.readUInt16BE(20) === 1 ? `${ip4(f, 38)} 은(는) 누구? (${ip4(f, 28)} 가 물음)` : `${ip4(f, 28)} 은(는) ${mac(f, 22)}`;
  } else if (et === 0x0800 && f.length >= 34) {
    const ihl = (f[14] & 15) * 4, p = f[23], o = 14 + ihl;
    d.sip = ip4(f, 26); d.dip = ip4(f, 30);
    if (p === 1) {
      d.proto = 'ICMP';
      d.info = f[o] === 8 ? 'ping 요청' : f[o] === 0 ? 'ping 응답' : `type ${f[o]}`;
    } else if (p === 6 && f.length >= o + 14) {
      d.proto = 'TCP'; d.sport = f.readUInt16BE(o); d.dport = f.readUInt16BE(o + 2);
      const fl = f[o + 13];
      d.info = [fl & 2 && 'SYN', fl & 16 && 'ACK', fl & 1 && 'FIN', fl & 4 && 'RST', fl & 8 && 'PSH'].filter(Boolean).join(' ');
      const port = Math.min(d.sport, d.dport);
      const app = { 22: 'SSH', 80: 'HTTP', 443: 'HTTPS', 5201: 'iperf3', 1883: 'MQTT', 11311: 'ROS' }[d.sport] || { 22: 'SSH', 80: 'HTTP', 443: 'HTTPS', 5201: 'iperf3', 1883: 'MQTT', 11311: 'ROS' }[d.dport];
      if (app) d.proto = app; else if (port >= 7400 && port < 7500) d.proto = 'DDS';
    } else if (p === 17 && f.length >= o + 8) {
      d.proto = 'UDP'; d.sport = f.readUInt16BE(o); d.dport = f.readUInt16BE(o + 2);
      if (d.dport === 67 || d.dport === 68) d.proto = 'DHCP';
      else if (d.dport === 5353 || d.sport === 5353) d.proto = 'mDNS';
      else if (d.dport === 53 || d.sport === 53) d.proto = 'DNS';
      else if (d.dport >= 7400 && d.dport < 7500) d.proto = 'DDS';
    } else d.proto = `IP/${p}`;
  } else if (et === 0x86dd) { d.proto = 'IPv6'; }
  return d;
}

/** DHCP server + pingable gateway address living inside a router's LAN. */
class RouterService {
  constructor(id, subnet = 0) {
    this.net = [192, 168, subnet, 0];
    this.ip = Buffer.from([192, 168, subnet, 1]);
    this.mac = Buffer.from([0x02, 0x52, 0x54, 0x00, subnet, 0x01]);
    this.leases = new Map();      // client mac -> last octet
    this.next = 100;
    this.uplink = false;          // WAN cabled to an internet socket: DHCP then hands out a gateway and DNS
    this.subnet = subnet;
  }

  leaseFor(m) {
    if (!this.leases.has(m)) this.leases.set(m, this.next++);
    return Buffer.from([this.net[0], this.net[1], this.net[2], this.leases.get(m)]);
  }

  /** Returns frames to send back out (possibly none). */
  handle(f) {
    if (f.length < 42) return [];
    const et = f.readUInt16BE(12);
    if (et === 0x0806) {                                   // ARP who-has <router ip>
      if (f.readUInt16BE(20) !== 1 || !f.subarray(38, 42).equals(this.ip)) return [];
      const r = Buffer.alloc(42);
      f.copy(r, 0, 6, 12); this.mac.copy(r, 6); r.writeUInt16BE(0x0806, 12);
      r.writeUInt16BE(1, 14); r.writeUInt16BE(0x0800, 16); r[18] = 6; r[19] = 4; r.writeUInt16BE(2, 20);
      this.mac.copy(r, 22); this.ip.copy(r, 28); f.copy(r, 32, 22, 28); f.copy(r, 38, 28, 32);
      return [r];
    }
    if (et !== 0x0800) return [];
    const ihl = (f[14] & 15) * 4, o = 14 + ihl, proto = f[23];
    if (proto === 1 && f.subarray(30, 34).equals(this.ip) && f[o] === 8) {      // ping the router
      const r = Buffer.from(f);
      f.copy(r, 0, 6, 12); this.mac.copy(r, 6);
      f.copy(r, 26, 30, 34); f.copy(r, 30, 26, 30);
      r.writeUInt16BE(0, 24); r.writeUInt16BE(csum(r, 14, o), 24);
      r[o] = 0; r.writeUInt16BE(0, o + 2); r.writeUInt16BE(csum(r, o, r.length), o + 2);
      return [r];
    }
    if (proto === 17 && f.readUInt16BE(o + 2) === 67) return this.dhcp(f, o + 8);
    return [];
  }

  dhcp(f, b) {
    if (f.length < b + 240 || f[b] !== 1) return [];
    const chaddr = f.subarray(b + 28, b + 34), xid = f.subarray(b + 4, b + 8);
    let type = 0;
    for (let i = b + 240; i < f.length && f[i] !== 255;) {
      if (f[i] === 0) { i++; continue; }
      if (f[i] === 53) type = f[i + 2];
      i += 2 + f[i + 1];
    }
    if (type !== 1 && type !== 3) return [];
    const yi = this.leaseFor(mac(chaddr, 0));
    // Gateway and DNS only while there is an uplink (they are the NAT gateway's
    // addresses): without one, guests must not install a default route through this LAN.
    const up = this.uplink ? [3, 4, this.net[0], this.net[1], this.net[2], 254, 6, 4, this.net[0], this.net[1], this.net[2], 253] : [];
    const opts = Buffer.from([
      53, 1, type === 1 ? 2 : 5,
      ...up,
      54, 4, ...this.ip,
      51, 4, 0, 0, 0x02, 0x58,          // 10-minute leases, so a change of uplink reaches every client soon
      1, 4, 255, 255, 255, 0,
      28, 4, this.net[0], this.net[1], this.net[2], 255,
      255,
    ]);
    const bootp = Buffer.alloc(240);
    bootp[0] = 2; bootp[1] = 1; bootp[2] = 6;
    xid.copy(bootp, 4); f.copy(bootp, 10, b + 10, b + 12);
    yi.copy(bootp, 16); this.ip.copy(bootp, 20); chaddr.copy(bootp, 28);
    bootp.writeUInt32BE(0x63825363, 236);
    const payload = Buffer.concat([bootp, opts]);
    const r = Buffer.alloc(14 + 20 + 8 + payload.length);
    r.fill(0xff, 0, 6); this.mac.copy(r, 6); r.writeUInt16BE(0x0800, 12);
    r[14] = 0x45; r.writeUInt16BE(20 + 8 + payload.length, 16); r[22] = 64; r[23] = 17;
    this.ip.copy(r, 26); r.fill(0xff, 30, 34);
    r.writeUInt16BE(csum(r, 14, 34), 24);
    r.writeUInt16BE(67, 34); r.writeUInt16BE(68, 36); r.writeUInt16BE(8 + payload.length, 38);
    payload.copy(r, 42);
    return [r];
  }
}

export class NetSim extends EventEmitter {
  constructor() {
    super();
    this.nics = new Map();       // endpoint id -> { sock, qemuPort }
    this.devices = new Map();    // device id -> { ports: [endpoint id], router }
    this.portDev = new Map();    // endpoint id -> device id
    this.links = new Map();      // endpoint id -> { peer, cable }  (both directions)
    this.stats = new Map();      // cable id -> { frames, bytes, recent: [] }
    this.shaping = new Map();    // cable id -> { latencyMs, lossPct }
    setInterval(() => this._flush(), 250).unref();
  }

  addNic(ep, hostPort, qemuPort) {
    const old = this.nics.get(ep);
    if (old?.hostPort === hostPort) { old.qemuPort = qemuPort; return; }   // same port block: keep the socket
    if (old) this.removeNic(ep);
    const sock = dgram.createSocket('udp4');
    sock.on('message', frame => this._ingress(ep, frame));
    sock.on('error', e => this.emit('error', e));
    sock.bind(hostPort, '127.0.0.1');
    this.nics.set(ep, { sock, qemuPort, hostPort });
  }

  removeNic(ep) {
    const n = this.nics.get(ep);
    if (!n) return;
    try { n.sock.close(); } catch { /* not bound */ }
    this.nics.delete(ep);
  }

  /** A switch or the LAN side of a router: frames entering one port leave all others. */
  setDevice(id, ports, { router = false } = {}) {
    const old = this.devices.get(id);
    if (old) { for (const p of old.ports) this.portDev.delete(p); old.ports = ports; }      // same device, new port list
    else this.devices.set(id, { ports, router: router ? new RouterService(id, this._subnet()) : null });
    for (const p of ports) this.portDev.set(p, id);
  }

  _subnet() { let n = 0; for (const d of this.devices.values()) if (d.router) n++; return n; }

  removeDevice(id) {
    const d = this.devices.get(id);
    if (!d) return;
    for (const p of d.ports) this.portDev.delete(p);
    this.devices.delete(id);
  }

  /** Replace the whole cable list: [{ id, a, b }] with endpoint ids. */
  setCables(cables) {
    this.links.clear();
    for (const c of cables) {
      this.links.set(c.a, { peer: c.b, cable: c.id, dir: 'ab' });
      this.links.set(c.b, { peer: c.a, cable: c.id, dir: 'ba' });
    }
    for (const id of this.stats.keys()) if (!cables.some(c => c.id === id)) this.stats.delete(id);
  }

  setShaping(cable, s) { this.shaping.set(cable, s); }

  /** Mark a router as having (or not having) an internet uplink; returns its subnet number. */
  setUplink(id, on) { const r = this.devices.get(id)?.router; if (r) r.uplink = !!on; return r?.subnet; }

  routerInfo(id) {
    const r = this.devices.get(id)?.router;
    return r ? { ip: ip4(r.ip, 0), leases: [...r.leases].map(([m, o]) => ({ mac: m, ip: `${r.net[0]}.${r.net[1]}.${r.net[2]}.${o}` })) } : null;
  }

  // Frame left endpoint `ep` (a NIC or a device port) onto whatever cable is plugged in there.
  _ingress(ep, frame, seen = new Set()) {
    const link = this.links.get(ep);
    if (!link) return;
    // The NAT gateway on a router's WAN side has a DHCP server of its own: the router's is the one in charge.
    if (ep.startsWith('wan:') && frame.length > 36 && frame.readUInt16BE(12) === 0x0800 && frame[23] === 17 && frame.readUInt16BE(14 + (frame[14] & 15) * 4) === 67) return;
    const sh = this.shaping.get(link.cable);
    if (sh?.lossPct && Math.random() * 100 < sh.lossPct) return;
    this._count(link.cable, frame, link.dir);
    const go = () => this._arrive(link.peer, frame, seen);
    if (sh?.latencyMs) setTimeout(go, sh.latencyMs); else go();
  }

  // Frame arrives at endpoint `ep`.
  _arrive(ep, frame, seen) {
    const nic = this.nics.get(ep);
    if (nic) {
      // The NAT gateway answers for every address it sees, so (unlike a board's NIC, which
      // ignores frames for others) it must only be handed frames sent to it, plus ARP questions.
      if (ep.startsWith('wan:') && !(frame[0] === 0x52 && frame[1] === 0x55) && !((frame[0] & 1) && frame.readUInt16BE(12) === 0x0806)) return;
      nic.sock.send(frame, nic.qemuPort, '127.0.0.1');
      return;
    }
    const devId = this.portDev.get(ep);
    if (!devId || seen.has(devId)) return;       // seen: break cabling loops
    seen.add(devId);
    const dev = this.devices.get(devId);
    if (dev.router) {
      for (const reply of dev.router.handle(frame)) {
        for (const p of dev.ports) this._ingress(p, reply, new Set([devId]));
      }
    }
    for (const p of dev.ports) if (p !== ep) this._ingress(p, frame, seen);
  }

  _count(cable, frame, dir) {
    let s = this.stats.get(cable);
    if (!s) this.stats.set(cable, s = { frames: 0, bytes: 0, total: 0, ab: 0, ba: 0, recent: [] });
    s.frames++; s.bytes += frame.length; s.total += frame.length; s[dir]++;
    if (s.recent.length < 6) { const d = describeFrame(frame); if (d) s.recent.push(d); }
  }

  _flush() {
    const out = [];
    for (const [cable, s] of this.stats) {
      if (!s.frames) continue;
      out.push({ cable, frames: s.frames, bytes: s.bytes, total: s.total, ab: s.ab, ba: s.ba, recent: s.recent });
      s.frames = 0; s.bytes = 0; s.ab = 0; s.ba = 0; s.recent = [];
    }
    if (out.length) this.emit('traffic', out);
  }
}
