// Lays a build guide (server/guide.js) out on A4 pages, as canvases.
//   drawPages(doc, { photo, pics }) -> [canvas, ...]
// photo: { canvas, marks: [{ n, x, y }] } picture of the setup with a mark for each numbered part (0..1 coordinates)
// pics:  { type: canvas } small picture of each kind of part
const W = 1654, H = 2339, MX = 118, TOP = 150, BOTTOM = H - 130, CW = W - 2 * MX;      // 200 dpi
const INK = '#16202b', SOFT = '#5b6876', LINE = '#d9dfe5', NAVY = '#12324d', ACC = '#0b7fc2', PALE = '#eef5fa', WARN = '#b45309', WARNBG = '#fff6e5';
const SANS = '"Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif', MONO = 'Consolas, "D2Coding", monospace';
const KIND = { power: ['전원', '#e0483e'], sd: ['저장', '#7c5cd6'], video: ['화면', '#0b7fc2'], usb: ['USB', '#3f8f5f'], lan: ['랜', '#d08a00'], gpio: ['신호', '#17a34a'] };
// What each of the 40 header pins is (same on Jetson Nano and RDK X5 for power, ground and I2C).
const P3 = [1, 17], P5 = [2, 4], G = [6, 9, 14, 20, 25, 30, 34, 39];

export function drawPages(doc, { photo, pics = {} } = {}) {
  const pages = [];
  let c, g, y;
  const font = (px, w = 400, f = SANS) => { g.font = `${w} ${px}px ${f}`; };
  const round = (x, yy, w, h, r) => { g.beginPath(); g.roundRect(x, yy, w, h, r); };
  function page() {
    c = document.createElement('canvas'); c.width = W; c.height = H; g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.textBaseline = 'alphabetic'; pages.push(c);
    if (pages.length > 1) { font(26, 600); g.fillStyle = SOFT; g.fillText(doc.title, MX, 92); g.fillStyle = LINE; g.fillRect(MX, 112, CW, 2); }
    y = TOP + (pages.length > 1 ? 20 : 0);
  }
  const need = h => { if (y + h > BOTTOM) page(); };
  /** Break text into lines no wider than `w`: between words, inside one only when it is too long by itself. */
  function wrap(text, w) {
    const out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const word of para.split(/(?<=\s)/)) {
        if (g.measureText(line + word.trimEnd()).width <= w) { line += word; continue; }
        if (line) out.push(line.trimEnd()); line = '';
        for (const ch of word) { if (g.measureText(line + ch).width > w) { out.push(line); line = ''; } line += ch; }
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  const text = (t, x, w, px, lh, color = INK, weight = 400) => { font(px, weight); const l = wrap(t, w); g.fillStyle = color; for (const s of l) { g.fillText(s, x, y + px); y += lh; } return l.length; };
  const height = (t, w, px, lh, weight = 400) => { font(px, weight); return wrap(t, w).length * lh; };
  const heading = (t, sub = '', keep = 170) => {
    need(keep); y += 26;
    g.fillStyle = ACC; g.fillRect(MX, y + 4, 9, 42); font(42, 800); g.fillStyle = NAVY; g.fillText(t, MX + 28, y + 41);
    if (sub) { const w = g.measureText(t).width; font(25); g.fillStyle = SOFT; g.fillText(sub, MX + 28 + w + 22, y + 39); }
    y += 74;
  };
  const tick = (x, yy, s = 30) => { g.strokeStyle = '#8a97a5'; g.lineWidth = 3; round(x, yy, s, s, 6); g.stroke(); };
  const badge = (n, x, yy, r = 21, bg = ACC) => { g.fillStyle = bg; g.beginPath(); g.arc(x, yy, r, 0, 7); g.fill(); font(r * 1.15, 700); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(n, x, yy + r * 0.42); g.textAlign = 'left'; };

  // ------------------------------------------------------------ cover
  page();
  const bar = g.createLinearGradient(0, 0, W, 0); bar.addColorStop(0, '#0f2d46'); bar.addColorStop(1, '#0b6ea8'); g.fillStyle = bar; g.fillRect(0, 0, W, 470);
  g.strokeStyle = '#ffffff1c'; g.lineWidth = 3;
  for (let i = 0; i < 9; i++) { const x = 1010 + i * 62, b = 90 + i * 34; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, b); g.lineTo(x + 60, b + 60); g.lineTo(W, b + 60); g.stroke(); g.fillStyle = '#ffffff2e'; g.beginPath(); g.arc(x, b, 8, 0, 7); g.fill(); }
  font(28, 600); g.fillStyle = '#9fd6f7'; g.fillText('보드 실험실 · 실물 설치 가이드', MX, 118);
  font(84, 800); g.fillStyle = '#fff'; { const px = Math.min(84, 84 * (CW - 120) / g.measureText(doc.title).width); font(px, 800); g.fillText(doc.title, MX - 3, 236); }
  font(34); g.fillStyle = '#d5ebf8'; g.fillText(doc.sub || '', MX, 300, CW);
  let cx = MX;
  for (const t of [doc.level && `난이도  ${doc.level}`, `예상 시간  약 ${doc.minutes}분`, `보드  ${[...new Set(doc.boards)].join(', ')}`].filter(Boolean)) {
    font(27, 600); const w = g.measureText(t).width + 48; g.fillStyle = '#ffffff24'; round(cx, 352, w, 56, 28); g.fill(); g.fillStyle = '#fff'; g.fillText(t, cx + 24, 389); cx += w + 16;
  }
  y = 516; text(doc.goal, MX, CW, 34, 54, INK, 500); y += 18;
  if (photo) {
    const h = Math.round(CW * photo.canvas.height / photo.canvas.width);
    g.save(); round(MX, y, CW, h, 18); g.clip(); g.drawImage(photo.canvas, MX, y, CW, h); g.restore(); g.strokeStyle = LINE; g.lineWidth = 2; round(MX, y, CW, h, 18); g.stroke();
    for (const m of photo.marks) { const x = MX + m.x * CW, yy = y + m.y * h, px = MX + m.px * CW, py = y + m.py * h; for (const [lw, col] of [[7, '#fff'], [3.5, NAVY]]) { g.strokeStyle = g.fillStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(x, yy); g.lineTo(px, py); g.stroke(); g.beginPath(); g.arc(px, py, lw + 1.5, 0, 7); g.fill(); } }
    for (const m of photo.marks) { const x = MX + m.x * CW, yy = y + m.y * h; g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); g.arc(x, yy, 23, 0, 7); g.stroke(); badge(m.n, x, yy, 23, NAVY); }
    y += h + 34; font(24); g.fillStyle = SOFT; g.fillText('번호는 다음 준비물 표의 번호와 같습니다.', MX, y); y += 18;
  }
  if (doc.cautions.length) {
    font(29); const hs = doc.cautions.map(t => height(t, CW - 110, 29, 44)), h = hs.reduce((a, b) => a + b, 0) + 92 + 10 * hs.length;
    need(h + 20); y += 20; g.fillStyle = WARNBG; round(MX, y, CW, h, 16); g.fill(); g.fillStyle = '#f0a020'; g.fillRect(MX, y + 16, 8, h - 32);
    font(31, 800); g.fillStyle = WARN; g.fillText('시작하기 전에', MX + 40, y + 54); y += 74;
    for (const t of doc.cautions) { g.fillStyle = WARN; g.beginPath(); g.arc(MX + 50, y + 19, 6, 0, 7); g.fill(); text(t, MX + 72, CW - 110, 29, 44); y += 10; }
    y += 18;
  }

  // ------------------------------------------------------------ parts
  if (y > H * 0.55) page();
  heading('준비물', `${doc.parts.length}가지 · 챙기면서 네모에 표시하세요`, 420);
  doc.parts.forEach((p, i) => {
    const pic = pics[p.obj || p.type], tx = MX + 256, tw = CW - 256 - 150;
    const nh = height(p.name, tw, 32, 46, 700), sh = p.spec ? height(p.spec, tw, 26, 38) : 0, oh = p.note ? height(p.note, tw, 24, 35) : 0, h = Math.max(112, nh + sh + oh + 26);
    need(h); const y0 = y;
    if (i % 2 === 0) { g.fillStyle = '#f6f9fb'; round(MX, y0, CW, h, 10); g.fill(); }
    tick(MX + 20, y0 + h / 2 - 16, 32); badge(i + 1, MX + 90, y0 + h / 2, 20, NAVY);
    if (pic) { const s = Math.min(100, h - 8); g.drawImage(pic, MX + 132, y0 + (h - s) / 2, s, s); }
    y = y0 + (h - nh - sh - oh) / 2 - 2; text(p.name, tx, tw, 32, 46, INK, 700); if (p.spec) text(p.spec, tx, tw, 26, 38, SOFT); if (p.note) text(p.note, tx, tw, 24, 35, ACC);
    font(34, 700); g.fillStyle = INK; g.textAlign = 'right'; g.fillText(`${p.qty}${p.unit || '개'}`, W - MX - 26, y0 + h / 2 + 12); g.textAlign = 'left';
    y = y0 + h;
  });
  y += 20;

  // ------------------------------------------------------------ header wiring
  if (doc.pins.length) {
    const col = 560, rowH = 47, hh = 20 * rowH + 96;
    heading('센서 배선', '40핀 헤더를 위에서 본 모습 · 1번 핀은 네모난 납땜 자리', hh + 90);
    const y0 = y, used = new Map();
    const use = (n, color, label) => { if (!used.has(n)) used.set(n, { color, labels: [] }); const u = used.get(n); if (!u.labels.includes(label)) u.labels.push(label); };
    let v3 = 0, v5 = 0, gnd = 0;
    for (const m of doc.pins) for (const r of m.rows) {
      const n = r.to === '3.3V' ? P3[v3++ % 2] : r.to === '5V' ? P5[v5++ % 2] : r.to === 'GND' && /번/.test(r.at) ? G[gnd++ % G.length] : /^(\d+)번$/.test(r.at) ? parseInt(r.at, 10) : 0;
      if (!n) continue;
      r.pinNo = n; use(n, r.color, r.key ? r.pin.replace(/ \(.*/, '') : r.to);
    }
    g.fillStyle = '#10161d'; round(MX + 178, y0, 204, 20 * rowH + 28, 16); g.fill();
    for (let n = 1; n <= 40; n++) {
      const left = n % 2 === 1, r = Math.floor((n - 1) / 2), px = MX + 178 + (left ? 62 : 142), py = y0 + 14 + rowH * (r + 0.5), u = used.get(n);
      g.fillStyle = u ? u.color : '#3a4652'; if (n === 1) { round(px - 19, py - 19, 38, 38, 5); g.fill(); } else { g.beginPath(); g.arc(px, py, 19, 0, 7); g.fill(); }
      font(20, 700); g.fillStyle = u ? '#fff' : '#9fb0c0'; g.textAlign = 'center'; g.fillText(n, px, py + 7); g.textAlign = 'left';
      if (u) {
        const t = u.labels.join(', '), ex = left ? MX + 164 : MX + 396; g.strokeStyle = u.color; g.lineWidth = 5; g.beginPath(); g.moveTo(px + (left ? -21 : 21), py); g.lineTo(ex, py); g.stroke();
        font(25, 700); g.fillStyle = INK; g.textAlign = left ? 'right' : 'left'; g.fillText(t, left ? ex - 8 : ex + 8, py + 9, 156); g.textAlign = 'left';
      }
    }
    // Beside it: every module with its own pins.
    const x = MX + col + 60, w = CW - col - 60; let bottom = y0 + 20 * rowH + 28; y = y0;
    let mx = x, mw = w;
    for (const m of doc.pins) {
      const h = 62 + m.rows.length * 44 + 26;
      if (y + h > BOTTOM) { page(); heading('센서 배선', '이어서'); mx = MX; mw = CW; bottom = 0; }
      const yy = y; g.fillStyle = PALE; round(mx, yy, mw, h - 14, 14); g.fill();
      font(29, 800); g.fillStyle = NAVY; g.fillText(m.part, mx + 24, yy + 44, mw - 48);
      m.rows.forEach((r, i) => {
        const ry = yy + 62 + i * 44; g.fillStyle = r.color; g.beginPath(); g.arc(mx + 36, ry + 19, 10, 0, 7); g.fill();
        font(27, 600); g.fillStyle = INK; g.fillText(r.pin, mx + 60, ry + 28, 190); g.fillStyle = '#8a97a5'; g.fillText('→', mx + 262, ry + 28);
        font(27, r.key ? 700 : 400); g.fillStyle = INK; g.fillText(r.pinNo ? `${r.pinNo}번 핀 · ${r.to}` : `${r.to} · ${r.at}`, mx + 304, ry + 28, mw - 320);
      });
      y = yy + h;
    }
    y = Math.max(y, bottom) + 24;
    font(24); g.fillStyle = SOFT; need(40); text('전원(3.3V·5V)과 GND는 같은 종류의 다른 핀을 써도 됩니다. 핀이 모자라면 브레드보드에서 나눠 씁니다.', MX, CW, 24, 36, SOFT);
  }

  // ------------------------------------------------------------ connections
  const wires = doc.wires.filter(w => w.kind !== 'gpio');
  if (wires.length) {
    heading('케이블 연결', '', 300);
    for (const w of wires) {
      need(62); const [n, color] = KIND[w.kind] || KIND.usb, by = y + 8;
      tick(MX + 8, by + 7, 30); g.fillStyle = color; round(MX + 62, by, 92, 44, 22); g.fill(); font(24, 700); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(n, MX + 108, by + 31); g.textAlign = 'left';
      font(29, 600); g.fillStyle = INK; g.fillText([w.an, w.ap].filter(Boolean).join(' · '), MX + 182, by + 32, 520); g.fillStyle = '#8a97a5'; g.fillText('→', MX + 720, by + 32);
      g.fillStyle = INK; g.fillText(`${w.bn} · ${w.bp}`, MX + 780, by + 32, w.via ? 420 : 620);
      if (w.via) { font(25); g.fillStyle = SOFT; g.textAlign = 'right'; g.fillText(w.via, W - MX - 8, by + 31, 220); g.textAlign = 'left'; }
      y += 60; g.fillStyle = LINE; g.fillRect(MX, y, CW, 1.5);
    }
    y += 22;
  }

  // ------------------------------------------------------------ steps
  heading('설치 순서', '', 320);
  doc.steps.forEach((s, i) => {
    const w = CW - 92, h = 52 + height(s.d, w, 29, 45) + (s.warn ? height(s.warn, w - 60, 27, 41) + 36 : 0) + 26;
    need(h); const y0 = y; badge(i + 1, MX + 28, y0 + 26, 27);
    if (i < doc.steps.length - 1 && y0 + h < BOTTOM - 60) { g.fillStyle = '#cfe3f0'; g.fillRect(MX + 26, y0 + 62, 4, h - 72); }
    text(s.t, MX + 80, w, 33, 52, NAVY, 800); if (s.d) text(s.d, MX + 80, w, 29, 45);
    if (s.warn) { const wh = height(s.warn, w - 60, 27, 41) + 22; y += 6; g.fillStyle = WARNBG; round(MX + 80, y, w, wh, 10); g.fill(); y += 9; text(s.warn, MX + 110, w - 60, 27, 41, WARN, 600); y += 13; }
    y = y0 + h;
  });

  // ------------------------------------------------------------ programs
  if (doc.run.length) {
    heading('프로그램', '보드의 터미널에서 실행합니다', 300);
    for (const r of doc.run) {
      font(25, 400, MONO); const code = r.code ? r.code.split('\n').flatMap(l => { font(25, 400, MONO); return wrapCode(l, CW - 60); }) : [];
      const dh = r.d ? height(r.d, CW, 28, 43) : 0;
      need(56 + dh + Math.min(code.length, 12) * 35 + 50); text(r.t, MX, CW, 30, 50, INK, 700); if (r.d) text(r.d, MX, CW, 28, 43);
      for (let i = 0; i < code.length;) {
        const fit = Math.max(1, Math.min(code.length - i, Math.floor((BOTTOM - y - 44) / 35))), h = fit * 35 + 36;
        g.fillStyle = '#101820'; round(MX, y, CW, h, 12); g.fill();
        for (let j = 0; j < fit; j++) { font(25, 400, MONO); g.fillStyle = '#dbe7f1'; const s = code[i + j], k = s.search(/(^|\s)# /); if (k >= 0) { g.fillText(s.slice(0, k + 1), MX + 30, y + 44 + j * 35); g.fillStyle = '#7fa3bd'; g.fillText(s.slice(k + 1), MX + 30 + g.measureText(s.slice(0, k + 1)).width, y + 44 + j * 35); } else g.fillText(s, MX + 30, y + 44 + j * 35); }
        i += fit; y += h; if (i < code.length) page();
      }
      y += 26;
    }
  }
  function wrapCode(l, w) { const out = []; while (g.measureText(l).width > w) { let n = l.length; while (g.measureText(l.slice(0, n)).width > w) n--; out.push(l.slice(0, n)); l = '    ' + l.slice(n); } out.push(l); return out; }

  // ------------------------------------------------------------ checks, trouble
  heading('확인하기', '모두 표시되면 성공입니다', 110 + doc.check.reduce((a, t) => a + height(t, CW - 70, 30, 46) + 14, 0));      // kept on one page
  for (const t of doc.check) { const h = height(t, CW - 70, 30, 46) + 14; need(h); tick(MX + 8, y + 5); text(t, MX + 64, CW - 70, 30, 46); y += 14; }
  heading('잘 안 될 때', '', 260);
  for (const [q, a] of doc.trouble) {
    const h = 48 + height(a, CW - 56, 28, 43) + 34; need(h); const y0 = y; g.fillStyle = '#f6f8fa'; round(MX, y0, CW, h - 14, 12); g.fill();
    y = y0 + 12; text(q, MX + 28, CW - 56, 30, 48, NAVY, 700); text(a, MX + 28, CW - 56, 28, 43); y = y0 + h;
  }

  const date = new Date(doc.made).toLocaleDateString('ko-KR');
  pages.forEach((p, i) => { g = p.getContext('2d'); font(23); g.fillStyle = '#8693a0'; g.fillText(`보드 실험실에서 인쇄 · ${date}`, MX, H - 66); g.textAlign = 'right'; g.fillText(`${i + 1} / ${pages.length}`, W - MX, H - 66); });
  return pages;
}
