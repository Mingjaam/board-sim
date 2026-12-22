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

export function initChat(makeDraggable) {
  const box = document.createElement('section');
  box.id = 'chat'; box.className = 'float';
  box.innerHTML = `
    <header><span class="dot"></span><b>Claude</b><span class="grow"></span>
      <button type="button" data-a="reset" title="대화를 지우고 새로 시작">새 대화</button>
      <button type="button" data-a="min" title="접기">—</button></header>
    <div class="log"><p class="muted">배치나 실험을 말로 시키면 대신 해 줍니다. 예) "RDK X5 두 대를 허브로 연결하고 서로 ping 해 봐", "모니터를 오른쪽으로 옮겨 줘". 앱 코드 수정도 가능합니다.</p></div>
    <form><textarea rows="2" placeholder="무엇을 할까요? (Enter 전송, Shift+Enter 줄바꿈)"></textarea>
      <button type="submit" class="primary">보내기</button></form>`;
  document.body.appendChild(box);
  const bubble = document.createElement('button');
  bubble.id = 'chat-bubble'; bubble.type = 'button'; bubble.textContent = 'Claude'; bubble.hidden = true;
  document.body.appendChild(bubble);

  const log = box.querySelector('.log'), ta = box.querySelector('textarea'), submit = box.querySelector('[type=submit]');
  makeDraggable(box, box.querySelector('header'), 'chat');
  let ws, busy = false, tools = null;

  const setMin = min => { box.hidden = min; bubble.hidden = !min; localStorage.setItem('lab.chat.min', min ? '1' : ''); };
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
    busy = b; tools = null;
    box.classList.toggle('busy', b); bubble.classList.toggle('busy', b);
    submit.textContent = b ? '중지' : '보내기';
    submit.classList.toggle('primary', !b);
  }

  function onMessage(m) {
    if (m.t === 'user') add('user', esc(m.text).replace(/\n/g, '<br>'));
    if (m.t === 'text') { tools = null; add('bot', format(m.text)); }
    if (m.t === 'tool') {
      // Consecutive actions collapse into one quiet block.
      if (!tools) tools = add('tools', '');
      const line = document.createElement('div'); line.textContent = m.text; tools.appendChild(line);
      log.scrollTop = log.scrollHeight;
    }
    if (m.t === 'error') add('err', esc(m.text));
    if (m.t === 'edited') {
      const el = add('note', `코드를 고쳤습니다: ${m.files.map(esc).join(', ')}<br>${m.restart ? '서버 코드가 바뀌어 <b>start.bat을 다시 실행</b>해야 반영됩니다 (켜진 보드는 꺼집니다).' : ''}${m.reload ? ' 화면 코드는 새로고침하면 반영됩니다. <button type="button">새로고침</button>' : ''}`);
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
    if (busy) { ws.send(JSON.stringify({ t: 'stop' })); return; }
    const text = ta.value.trim();
    if (!text || ws?.readyState !== 1) return;
    ws.send(JSON.stringify({ t: 'say', text }));
    ta.value = '';
  };
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); box.querySelector('form').requestSubmit(); } });
}
