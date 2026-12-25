// Floating chat with the assistant. Messages go to the lab server, which runs
// the local Claude CLI in this project; it can rearrange the bench, run things
// on the boards and edit the app's code. What it does is shown as it happens.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Minimal formatting for assistant text: code spans, bold, line breaks. */
function format(text) {
  return esc(text)
    .replace(/```[a-z]*\n?([\s\S]*?)```/g, (_, code) => `<pre>${code.trim()}</pre>`)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/\n/g, '<br>');
}

// The assistant's mark: a burst of rounded rays, every other one shorter.
const MARK = `<svg class="mark" viewBox="-50 -50 100 100" aria-hidden="true"><g stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6 - Math.PI / 2, r = i % 2 ? 27 : 38; return `<line x1="${(Math.cos(a) * 9).toFixed(1)}" y1="${(Math.sin(a) * 9).toFixed(1)}" x2="${(Math.cos(a) * r).toFixed(1)}" y2="${(Math.sin(a) * r).toFixed(1)}" stroke-width="${i % 2 ? 6.5 : 8}"/>`; }).join('')}</g></svg>`;
// Shown next to the closed button while it works: what kind of thing it is doing.
const doing = t => /lab\.mjs (kit|add|make|connect|move)/.test(t) ? '실험을 차리는 중' : /lab\.mjs print/.test(t) ? '가이드를 인쇄하는 중' : /lab\.mjs/.test(t) ? '보드를 살펴보는 중' : /^(Edit|Write)/.test(t) ? '코드를 고치는 중' : '생각하는 중';

export function initChat(makeDraggable) {
  const box = document.createElement('section');
  box.id = 'chat'; box.className = 'float';
  box.innerHTML = `
    <header><span class="ava">${MARK}</span><b>Claude</b><small class="now"></small><span class="grow"></span>
      <button type="button" data-a="reset" title="대화를 지우고 새로 시작">새 대화</button>
      <button type="button" data-a="min" title="접기">—</button></header>
    <div class="log"><p class="muted">말로 시키면 대신 해 줍니다. 예) "초음파 센서로 서보모터 제어 실험 차려 줘", "그 실험 준비물 가이드 뽑아 줘", "책상에 화분 하나 놔 줘", "RDK X5 두 대를 허브로 연결하고 ping 해 봐". 앱 코드 수정도 가능합니다.</p></div>
    <form><textarea rows="2" placeholder="무엇을 할까요? (Enter 전송, Shift+Enter 줄바꿈)"></textarea>
      <button type="submit" class="primary">보내기</button></form>`;
  document.body.appendChild(box);
  const bubble = document.createElement('button');
  bubble.id = 'chat-bubble'; bubble.type = 'button'; bubble.hidden = true; bubble.setAttribute('aria-label', 'Claude와 채팅 열기');
  bubble.innerHTML = `<span class="say">Claude에게 시키기</span><span class="face"><i class="spin"></i>${MARK}</span><span class="new" hidden></span>`;
  document.body.appendChild(bubble);

  const log = box.querySelector('.log'), ta = box.querySelector('textarea'), submit = box.querySelector('[type=submit]');
  makeDraggable(box, box.querySelector('header'), 'chat');
  let ws, busy = false, tools = null;

  const say = bubble.querySelector('.say'), badge = bubble.querySelector('.new'), now = box.querySelector('.now');
  let unread = 0;
  const setUnread = n => { unread = n; badge.hidden = !n; badge.textContent = n > 9 ? '9+' : n; };
  const setNow = t => { say.textContent = t || 'Claude에게 시키기'; now.textContent = t || ''; };
  const setMin = min => { if (!min) setUnread(0); box.hidden = min; bubble.hidden = !min; localStorage.setItem('lab.chat.min', min ? '1' : ''); };
  setMin(localStorage.getItem('lab.chat.min') === '1');
  bubble.onclick = () => { setMin(false); ta.focus(); };
  box.querySelector('[data-a=min]').onclick = () => setMin(true);
  box.querySelector('[data-a=reset]').onclick = () => { if (!busy) ws?.send(JSON.stringify({ t: 'reset' })); };

  function add(cls, html) {
    const el = document.createElement('div');
    el.className = `msg ${cls}`; el.innerHTML = html;
    log.appendChild(el); log.scrollTop = log.scrollHeight;
    return el;
  }

  function setBusy(b) {
    busy = b; tools = null; setNow(b ? '생각하는 중' : '');
    box.classList.toggle('busy', b); bubble.classList.toggle('busy', b);
    submit.textContent = b ? '중지' : '보내기';
    submit.classList.toggle('primary', !b);
  }

  function onMessage(m) {
    if (m.t === 'user') add('user', esc(m.text).replace(/\n/g, '<br>'));
    if (m.t === 'text') { if (box.hidden && busy) setUnread(unread + 1); tools = null; add('bot', format(m.text)); }
    if (m.t === 'tool') {
      if (busy) setNow(doing(m.text));
      // Consecutive actions collapse into one quiet block.
      if (!tools) tools = add('tools', '');
      const line = document.createElement('div'); line.textContent = m.text; tools.appendChild(line);
      log.scrollTop = log.scrollHeight;
    }
    if (m.t === 'error') add('err', esc(m.text));
    if (m.t === 'edited') {
      const el = add('note', `코드를 고쳤습니다: ${m.files.map(esc).join(', ')}<br>${m.restart ? '서버 코드가 바뀌어 <b>서버를 다시 시작</b>해야 반영됩니다 (켜진 보드는 꺼집니다).' : ''}${m.reload ? ' 화면 코드는 새로고침하면 반영됩니다. <button type="button">새로고침</button>' : ''}`);
      el.querySelector('button')?.addEventListener('click', () => location.reload());
    }
    if (m.t === 'busy') setBusy(m.busy);
    if (m.t === 'reset') { log.innerHTML = '<p class="muted">새 대화를 시작합니다.</p>'; }
  }

  function connect() {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/chat`);
    let first = true;
    ws.onmessage = ev => { if (first) { first = false; log.querySelectorAll('.msg').forEach(e => e.remove()); } onMessage(JSON.parse(ev.data)); };
    ws.onclose = () => setTimeout(connect, 2000);
  }
  connect();

  box.querySelector('form').onsubmit = e => {
    e.preventDefault();
    if (busy && ws?.readyState === 1) { ws.send(JSON.stringify({ t: 'stop' })); return; }
    const text = ta.value.trim();
    if (!text) return;
    if (ws?.readyState !== 1) { add('err', '서버와 연결이 끊겨 보내지 못했습니다. 다시 연결되면 보내 주세요.'); return; }
    ws.send(JSON.stringify({ t: 'say', text }));
    ta.value = '';
  };
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); box.querySelector('form').requestSubmit(); } });
}
