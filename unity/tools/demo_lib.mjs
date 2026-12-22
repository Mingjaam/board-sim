// Records the web lab with headless Chrome: scripted camera moves, real clicks, captions. Frames come from the
// browser's own screencast and are put together with ffmpeg (see demo_run.mjs).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const W = 1600, H = 900;

export async function open(url = 'http://100.126.218.43:8088/') {
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', `--window-size=${W},${H}`, '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'], defaultViewport: { width: W, height: H } });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => { localStorage.setItem('lab.seenHelp', '1'); localStorage.setItem('lab.parts', '0'); localStorage.setItem('lab.chat.min', '1'); localStorage.setItem('lab.gfx', 'high'); });
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.lab && window.lab.bench', { timeout: 180000 });
  await page.waitForFunction(() => { const b = window.lab.bench; const all = [...b.entities.values()]; return all.length > 20 && all.filter(e => e.group).length >= all.length - 12; }, { timeout: 180000 }).catch(() => {});
  await sleep(20000);
  await page.addStyleTag({ content: `
    #hint { display: none !important; }
    #demo-cap { position: fixed; left: 44px; bottom: 92px; z-index: 99999; max-width: 900px; padding: 16px 22px 18px; border-radius: 14px; background: rgba(10,13,18,.78); border: 1px solid rgba(255,255,255,.12); color: #fff; font-family: 'Malgun Gothic', sans-serif; opacity: 0; transform: translateY(10px); transition: opacity .5s, transform .5s; pointer-events: none; }
    #demo-cap.on { opacity: 1; transform: none; }
    #demo-cap b { display: block; font-size: 30px; letter-spacing: -.5px; }
    #demo-cap span { display: block; margin-top: 6px; font-size: 18px; color: #b9c6d6; line-height: 1.45; }
    #demo-cap i { display: inline-block; margin-bottom: 8px; padding: 2px 10px; border-radius: 20px; background: #2f7fd6; font-style: normal; font-size: 14px; font-weight: 700; }
    #demo-card { position: fixed; inset: 0; z-index: 99998; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(8,11,16,.9); color: #fff; font-family: 'Malgun Gothic', sans-serif; opacity: 0; transition: opacity .7s; pointer-events: none; text-align: center; }
    #demo-card.on { opacity: 1; }
    #demo-card.clear { background: rgba(8,11,16,.45); }
    #demo-card h1 { font-size: 68px; margin: 0; letter-spacing: -2px; }
    #demo-card h2 { font-size: 26px; margin: 18px 0 0; font-weight: 400; color: #b9c6d6; }
    #demo-card p { font-size: 20px; margin: 10px 0 0; color: #8fa0b4; line-height: 1.6; }
    #demo-card img { max-width: 78%; max-height: 62%; border-radius: 12px; box-shadow: 0 20px 60px rgba(0,0,0,.6); margin-bottom: 22px; }
    #demo-cur { position: fixed; z-index: 100000; width: 22px; height: 22px; margin: -3px 0 0 -3px; pointer-events: none; opacity: 0; transition: opacity .3s; filter: drop-shadow(0 2px 3px rgba(0,0,0,.6)); }
    #demo-cur.on { opacity: 1; }
    #demo-cur.down::after { content: ''; position: absolute; left: -9px; top: -9px; width: 30px; height: 30px; border-radius: 50%; border: 3px solid #4cc2ff; }
  ` });
  await page.evaluate(() => {
    const mk = (id, html = '') => { const d = document.createElement('div'); d.id = id; d.innerHTML = html; document.body.appendChild(d); return d; };
    mk('demo-cap'); mk('demo-card');
    const cur = mk('demo-cur', '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2 L3 18 L7.5 14 L10.5 20.5 L13 19.3 L10 13 L16 13 Z" fill="#fff" stroke="#111" stroke-width="1.3"/></svg>');
    addEventListener('mousemove', e => { cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => cur.classList.add('down'), true); addEventListener('mouseup', () => setTimeout(() => cur.classList.remove('down'), 250), true);
    const B = window.lab.bench;
    // Camera path: keys [{ p: [x,y,z], t: [x,y,z] }], smooth through all of them, eased at both ends.
    window.demoCam = (keys, sec, ease = true) => new Promise(done => {
      B.fly = null;
      const cur = { p: B.camera.position.toArray(), t: B.controls.target.toArray() };
      const K = [cur, ...keys], n = K.length - 1, t0 = performance.now();
      const cr = (a, b, c, d, u) => a.map((_, i) => 0.5 * ((2 * b[i]) + (-a[i] + c[i]) * u + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * u * u + (-a[i] + 3 * b[i] - 3 * c[i] + d[i]) * u * u * u));
      const at = (f, k) => { const s = Math.min(n - 1e-9, Math.max(0, k * n)), i = Math.floor(s), u = s - i; const g = j => K[Math.min(n, Math.max(0, j))][f]; return cr(g(i - 1), g(i), g(i + 1), g(i + 2), u); };
      const step = () => {
        let k = Math.min(1, (performance.now() - t0) / (sec * 1000));
        const e = ease ? k * k * k * (k * (k * 6 - 15) + 10) : k;
        B.fly = null; B.camera.position.fromArray(at('p', e)); B.controls.target.fromArray(at('t', e));
        if (k < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    window.demoCap = (tag, title, sub) => { const c = document.getElementById('demo-cap'); if (!title) { c.classList.remove('on'); return; } c.classList.remove('on'); setTimeout(() => { c.innerHTML = (tag ? `<i>${tag}</i>` : '') + `<b>${title}</b>` + (sub ? `<span>${sub}</span>` : ''); c.classList.add('on'); }, 350); };
    window.demoCard = (html, clear) => { const c = document.getElementById('demo-card'); if (!html) { c.classList.remove('on'); return; } c.innerHTML = html; c.classList.toggle('clear', !!clear); c.classList.add('on'); };
    window.demoCursor = on => document.getElementById('demo-cur').classList.toggle('on', on);
  });
  return { browser, page };
}

/** One recorded stretch: frames with their times, written as a constant-rate clip (optionally sped up). */
export class Clip {
  constructor(page, dir, name) { this.page = page; this.dir = path.join(dir, name); this.name = name; this.frames = []; fs.rmSync(this.dir, { recursive: true, force: true }); fs.mkdirSync(this.dir, { recursive: true }); }
  async start() {
    this.cdp = await this.page.createCDPSession();
    this.cdp.on('Page.screencastFrame', f => { const file = path.join(this.dir, `f${String(this.frames.length).padStart(5, '0')}.jpg`); fs.writeFileSync(file, Buffer.from(f.data, 'base64')); this.frames.push({ file, t: f.metadata.timestamp }); this.cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  }
  async stop(speed = 1) {
    await sleep(150); await this.cdp.send('Page.stopScreencast'); await this.cdp.detach();
    const fr = this.frames; if (fr.length < 2) return null;
    const list = fr.map((f, i) => `file '${f.file.replace(/\\/g, '/')}'\nduration ${Math.max(0.001, ((fr[i + 1]?.t ?? f.t + 0.04) - f.t) / speed).toFixed(4)}`).join('\n') + `\nfile '${fr[fr.length - 1].file.replace(/\\/g, '/')}'\n`;
    const txt = path.join(this.dir, 'list.txt'); fs.writeFileSync(txt, list);
    const out = path.join(path.dirname(this.dir), this.name + '.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', txt, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', out]);
    const secs = (fr[fr.length - 1].t - fr[0].t); console.log(`${this.name}: ${fr.length} frames, ${secs.toFixed(1)} s (${(fr.length / secs).toFixed(1)} fps)${speed !== 1 ? ` x${speed}` : ''}`);
    return out;
  }
}
