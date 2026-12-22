// The printer: turns an experiment on the bench into a paper guide.
//   1. guide.js writes the guide from the live bench,
//   2. one open web page draws its A4 pages and sends them here (this server has no graphics library),
//   3. a `paper` object comes out of the printer; it can be picked up, read, put anywhere, saved as PDF or pictures.
// Pages are kept in vms/docs/<id>/ so every client (web, Unity) and every later day sees the same sheets.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { VMS } from './config.js';
import { PERIPHERALS } from './catalog.js';
import { buildGuide, targets } from './guide.js';

const DOCS = path.join(VMS, 'docs');
const ID = /^[a-z0-9]{6,24}$/;
/** Where a sheet lies in the output tray, in the printer's own frame: its middle, and the tray's slope. */
export const TRAY = { pos: [0, 0.2125, 0.024], tilt: -0.0964, sheet: 0.0009 };
const MAX_PAGES = 12, MAX_JPEG = 3e6;

export class PrintShop {
  constructor(lab, broadcast) {
    this.lab = lab; this.broadcast = broadcast;
    this.renderers = new Set();          // open web pages that can draw pages
    this.waiting = new Map();            // doc id -> { of, got:Set, done, fail }
    this.busy = new Map();               // printer id -> promise of its last job
  }

  dir(id) { if (!ID.test(id || '')) throw new Error('잘못된 문서 번호입니다'); return path.join(DOCS, id); }
  doc(id) { return JSON.parse(fs.readFileSync(path.join(this.dir(id), 'doc.json'), 'utf8')); }
  page(id, n) { return path.join(this.dir(id), `${Math.max(1, Math.min(MAX_PAGES, n | 0))}.jpg`); }

  /** Why a printer cannot print, or null. Same rules as the real thing: mains, and a cable to a PC that is on. */
  problem(o) {
    const ac = this.lab.conns[`${o.id}:ac`], strip = ac && this.lab.objects[ac.obj];
    if (!strip || strip.props.on === false) return '프린터 전원 코드를 켜진 멀티탭에 꽂으세요';
    const usb = this.lab.conns[`${o.id}:usb`], pc = usb && this.lab.objects[usb.obj];
    if (!pc || PERIPHERALS[pc.type]?.role !== 'pc') return '프린터의 USB 케이블을 워크스테이션 PC에 꽂으세요';
    if (!this.lab._pcOn(pc)) return '워크스테이션 PC가 꺼져 있습니다 (PC 전원 코드를 켜진 멀티탭에 꽂으세요)';
    return null;
  }
  printers() { return Object.values(this.lab.objects).filter(o => PERIPHERALS[o.type]?.role === 'printer').map(o => ({ id: o.id, problem: this.problem(o), busy: this.busy.has(o.id) })); }
  list() { return { targets: targets(this.lab), printers: this.printers() }; }

  /** Print the guide for the experiment around `board`. Resolves when the sheets start coming out. */
  print({ board, printer, extra }, from) {
    const all = this.printers();
    if (!all.length) throw new Error('프린터가 없습니다. 부품 선반의 "프린터"를 추가하세요');
    const pick = printer ? all.find(p => p.id === printer) : all.find(p => !p.problem) || all[0];
    if (!pick) throw new Error(`없는 프린터입니다: ${printer}`);
    if (pick.problem) throw new Error(pick.problem);
    const id = Date.now().toString(36) + randomBytes(3).toString('hex');
    const doc = { id, ...buildGuide(this.lab, board, extra && typeof extra === 'object' ? extra : {}) };
    const before = this.busy.get(pick.id) || Promise.resolve();
    const job = before.catch(() => {}).then(() => this._run(doc, pick.id, from));
    const tail = job.then(r => new Promise(ok => setTimeout(ok, r.ms))).catch(() => {}).then(() => { if (this.busy.get(pick.id) === tail) this.busy.delete(pick.id); });
    this.busy.set(pick.id, tail);
    return job;
  }

  async _run(doc, printer, from) {
    fs.mkdirSync(this.dir(doc.id), { recursive: true });
    fs.writeFileSync(path.join(this.dir(doc.id), 'doc.json'), JSON.stringify(doc));
    this.broadcast({ t: 'print', printer, phase: 'spool', title: doc.title });
    try {
      const pages = await this._draw(doc, from), o = this.lab.objects[printer];
      if (!o || this.problem(o)) throw new Error(o ? this.problem(o) : '프린터가 치워졌습니다');
      const ms = 1200 + pages * 1500, n = Object.values(this.lab.objects).filter(p => p.props.at === printer).length;
      const paper = this.lab.addObject('paper', ...this._tray(o, { doc: doc.id, title: doc.title, pages, at: printer, slot: n, born: Date.now() }));
      this.broadcast({ t: 'print', printer, phase: 'print', paper: paper.id, doc: doc.id, title: doc.title, pages, ms });
      return { paper: paper.id, doc: doc.id, title: doc.title, pages, ms };
    } catch (e) {
      this.broadcast({ t: 'print', printer, phase: 'error', error: e.message });
      throw e;
    }
  }

  /** addObject arguments (position, props, yaw) for a sheet in the tray of printer `o`. */
  _tray(o, props) {
    const c = Math.cos(o.rotY || 0), s = Math.sin(o.rotY || 0), [x, y, z] = TRAY.pos;
    return [[o.pos[0] + x * c + z * s, (o.pos[1] || 0) + y + (props.slot || 0) * TRAY.sheet, o.pos[2] - x * s + z * c], props, o.rotY || 0];
  }
  /** Sheets still lying in the tray go where their printer goes. */
  follow(printer) {
    for (const p of Object.values(this.lab.objects)) {
      if (p.props.at !== printer.id) continue;
      p.pos = this._tray(printer, p.props)[0]; p.rotY = printer.rotY || 0;
      this.lab.emit('moved', { id: p.id, pos: p.pos, rotY: p.rotY, tray: true });
    }
  }

  async _draw(doc, from) {
    // The page that asked draws it; if it does not answer (closed, asleep), the next one is asked.
    const order = [...new Set([from, ...this.renderers])].filter(ws => ws && this.renderers.has(ws) && ws.readyState === 1).slice(0, 3);
    if (!order.length) throw new Error('문서를 그릴 웹 화면이 열려 있지 않습니다. 브라우저에서 보드 실험실을 하나 열어 두고 다시 인쇄하세요');
    for (const ws of order) {
      try {
        return await new Promise((ok, no) => {
          const timer = setTimeout(() => no(new Error('문서를 그리는 데 너무 오래 걸립니다')), 40000);
          this.waiting.set(doc.id, { got: new Set(), done: n => { clearTimeout(timer); ok(n); }, fail: e => { clearTimeout(timer); no(e); } });
          ws.send(JSON.stringify({ t: 'render', doc }));
        });
      } catch (e) { if (ws === order.at(-1)) throw e; } finally { this.waiting.delete(doc.id); }
    }
  }
  /** A drawn page arrives. */
  async store(id, n, of, buf) {
    const w = this.waiting.get(id);
    if (!w) throw new Error('기다리는 문서가 아닙니다');
    if (!(n >= 1 && n <= of && of <= MAX_PAGES)) throw new Error('쪽 번호가 잘못되었습니다');
    if (buf.length > MAX_JPEG || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('JPEG 그림이 아닙니다');
    await fs.promises.writeFile(this.page(id, n), buf);
    w.got.add(n);
    if (w.got.size === of) { const d = this.doc(id); d.pages = of; await fs.promises.writeFile(path.join(this.dir(id), 'doc.json'), JSON.stringify(d)); w.done(of); }
  }
  failed(id, error) { this.waiting.get(id)?.fail(new Error(`문서를 그리지 못했습니다: ${String(error).slice(0, 200)}`)); }

  /** The pages as one PDF (A4, one picture per page). */
  pdf(id) {
    const doc = this.doc(id), n = doc.pages || 0, parts = [], at = [0];
    let len = 0;
    const put = x => { const b = Buffer.isBuffer(x) ? x : Buffer.from(x, 'latin1'); parts.push(b); len += b.length; };
    const obj = (i, ...body) => { at[i] = len; put(`${i} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };
    if (!n) throw new Error('아직 인쇄되지 않은 문서입니다');
    put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const title = Buffer.from('\ufeff' + doc.title, 'utf16le').swap16().toString('hex');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${n} /Kids [${Array.from({ length: n }, (_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
    obj(3, `<< /Title <${title}> /Creator (Board Lab) >>`);
    for (let i = 0; i < n; i++) {
      const jpg = fs.readFileSync(this.page(id, i + 1)), [w, h] = jpegSize(jpg), b = 4 + i * 3, draw = 'q 595.28 0 0 841.89 0 0 cm /P Do Q';
      obj(b, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /P ${b + 1} 0 R >> >> /Contents ${b + 2} 0 R >>`);
      obj(b + 1, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream');
      obj(b + 2, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    }
    const start = len, count = 4 + n * 3;
    put(`xref\n0 ${count}\n0000000000 65535 f \n` + at.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join(''));
    put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return { name: `${doc.title} 가이드.pdf`, data: Buffer.concat(parts) };
  }
}

function jpegSize(b) {
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('JPEG 크기를 읽지 못했습니다');
}
