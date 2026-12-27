const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Ask before something that is hard to take back or that everyone at this desk would notice. */
export function ask({ title, text, ok = '확인', danger = false }) {
  const d = document.createElement('dialog');
  d.className = 'ask';
  d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><form method="dialog"><button value="">취소</button><button value="ok" class="${danger ? 'danger' : 'primary'}">${esc(ok)}</button></form>`;
  document.body.appendChild(d);
  d.showModal(); d.querySelector('button').focus();
  return new Promise(r => { d.onclose = () => { d.remove(); r(d.returnValue === 'ok'); }; });
}
