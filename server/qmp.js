// Minimal QMP (QEMU Machine Protocol) client: newline-delimited JSON over TCP.
import net from 'node:net';
import { EventEmitter } from 'node:events';

export class Qmp extends EventEmitter {
  constructor(port) {
    super();
    this.port = port;
    this.sock = null;
    this.buf = '';
    this.seq = 0;
    this.pending = new Map();
    this.ready = false;
  }

  // QEMU opens the socket a moment after the process starts, so retry.
  async connect(timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      try { await this._connectOnce(); return; }
      catch (e) {
        if (Date.now() > deadline) throw new Error(`QMP connect failed on port ${this.port}: ${e.message}`);
        await new Promise(r => setTimeout(r, 200));
      }
    }
  }

  _connectOnce() {
    return new Promise((resolve, reject) => {
      const sock = net.connect(this.port, '127.0.0.1');
      let settled = false;
      const fail = e => { if (!settled) { settled = true; sock.destroy(); reject(e); } };
      sock.once('error', fail);
      sock.setEncoding('utf8');
      sock.on('data', chunk => {
        this.buf += chunk;
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) {
          const line = this.buf.slice(0, i).trim();
          this.buf = this.buf.slice(i + 1);
          if (!line) continue;
          let msg;
          try { msg = JSON.parse(line); } catch { continue; }
          if (msg.QMP && !settled) {
            // Greeting received: negotiate, then we are usable.
            this.sock = sock;
            this._send('qmp_capabilities').then(() => {
              settled = true; this.ready = true; resolve();
            }, fail);
          } else if (msg.event) {
            this.emit('event', msg.event, msg.data || {});
          } else if (msg.id !== undefined && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(`${p.name}: ${msg.error.desc}`));
            else p.resolve(msg.return);
          }
        }
      });
      sock.on('close', () => {
        this.ready = false;
        for (const p of this.pending.values()) p.reject(new Error('QMP connection closed'));
        this.pending.clear();
        this.emit('close');
        fail(new Error('closed before greeting'));
      });
    });
  }

  _send(execute, args) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject, name: execute });
      const msg = { execute, id };
      if (args) msg.arguments = args;
      this.sock.write(JSON.stringify(msg) + '\n');
    });
  }

  cmd(execute, args) {
    if (!this.ready) return Promise.reject(new Error(`QMP not connected (${execute})`));
    return this._send(execute, args);
  }

  close() { try { this.sock?.destroy(); } catch { /* already gone */ } }
}
