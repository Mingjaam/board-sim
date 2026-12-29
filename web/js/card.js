// What the information card of an object says: its parts as HTML. main.js puts it on the page and wires the buttons.
// The Unity app builds the same card in unity/Assets/Scripts/MainCard.cs: keep the two alike.
import { icon } from './icons.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const STATE_LABEL = { off: '꺼짐', nosd: 'SD 카드 없음', starting: '전원 켜는 중', booting: '부팅 중', running: '실행 중', halted: '종료됨', error: '오류' };
/** Everyday names of the plugs (the catalog's own names are the connector standards). */
export const PLUG_KO = { 'usb-a': 'USB', 'usb-c': 'USB-C', 'usb-micro-b': 'Micro USB', hdmi: 'HDMI', dp: 'DP', rj45: '랜', 'dc-barrel': '전원 잭', ac: '전원 코드', dupont: '리드선', csi: '카메라 띠선', microsd: 'SD 카드' };

export const pill = (cls, text) => `<span class="state ${cls}"><i></i>${esc(text)}</span>`;
export const note = html => `<p class="note">${html}</p>`;
export const alertBox = (html, kind = 'warn') => `<div class="alert ${kind}">${icon('warn')}<div>${html}</div></div>`;
/** A button with an icon. `attr` is what main.js looks for (data-act="…" and the like). */
export const btn = (attr, ic, label, cls = '') => `<button type="button" ${attr} class="ab ${cls}">${icon(ic)}<span>${esc(label)}</span></button>`;
export const acts = (...b) => `<div class="acts n${b.filter(Boolean).length}">${b.filter(Boolean).join('')}</div>`;
export const copyable = (text, shown = text) => `<button type="button" class="copy" data-copy="${esc(text)}" title="눌러서 복사"><code>${esc(shown)}</code>${icon('copy')}</button>`;
/** Label and value lines. A row is [label, html]. */
export const facts = rows => (rows.length ? `<dl>${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '');
export const dot = (on, text) => `<span class="dotted ${on ? 'on' : ''}">${text}</span>`;
export const meter = (label, part, text) => `<div class="meter ${part > .9 ? 'hot' : part > .7 ? 'warm' : ''}"><span>${esc(label)}</span><b>${esc(text)}</b><i><u style="width:${Math.round(Math.min(1, Math.max(0.02, part)) * 100)}%"></u></i></div>`;
/** An on/off setting with one line saying what it does. */
export const toggle = (act, on, label, desc = '') => `<button type="button" class="tog ${on ? 'on' : ''}" role="switch" aria-checked="${!!on}" data-act="${act}"><span><b>${esc(label)}</b>${desc ? `<small>${desc}</small>` : ''}</span><i></i></button>`;
export const slider = (prop, label, min, max, step, value, unit) => `<label class="slide"><span>${esc(label)}</span><output>${value} ${unit}</output><input data-prop="${prop}" data-unit="${unit}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" style="--p:${(value - min) / (max - min) * 100}%"></label>`;
export const field = (label, attr, value, max) => `<label class="fieldrow"><span>${esc(label)}</span><input ${attr} value="${esc(value)}" maxlength="${max}"></label>`;
export const select = (label, attr, options) => `<label class="fieldrow"><span>${esc(label)}</span><select ${attr}>${options.map(([v, t, on]) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
/** A part that stays folded until asked for; main.js remembers which ones are open. */
export const fold = (key, title, html, count = '') => (html ? `<details data-fold="${key}"><summary>${esc(title)}${count !== '' ? `<em>${count}</em>` : ''}</summary><div>${html}</div></details>` : '');
export const code = text => `<div class="snip"><pre>${esc(text)}</pre><button type="button" class="mini" data-copy="${esc(text)}">복사</button></div>`;

/**
 * @param {object} e      the bench entity
 * @param {object} c      { bench, catalog, liveInfo, inet, pc(e), pcOf(e), camError, conn: [{ label, html, on }], armHtml(e) -> { html, how } }
 * @returns {{ title, sub, state: [cls, text]|null, html }}
 */
export function describe(e, c) {
  const { bench, catalog, liveInfo } = c, props = e.obj.props;
  const conn = c.conn.length ? `<ul class="conn">${c.conn.map(r => `<li class="${r.on ? 'on' : ''}"><span>${esc(r.label)}</span><div>${r.html}</div></li>`).join('')}</ul>` : '';
  if (e.board) return boardCard(e, c, conn);
  const p = e.per, lead = bench.hostOf(`${e.id}:lead`), lib = lead?.host.type === 'rdk-x5' ? 'Hobot.GPIO' : 'Jetson.GPIO';
  const onHeader = html => (lead ? html : alertBox('<b>아직 연결 안 됨</b>리드선을 보드의 40핀 헤더에 꽂으세요.'));
  // `how`: folded instructions, shown after the connections.
  let state = null, h = '', how = '';
  if (p.role === 'bootdisk') h += facts([['담긴 OS', esc(catalog.boards[props.image]?.osName)], ['맞는 보드', esc(catalog.boards[props.image]?.short)], ['호스트 이름', copyable(props.hostname)]]);
  if (p.role === 'power-strip') { const on = props.on !== false; state = on ? ['running', '켜짐'] : ['off', '꺼짐']; h += acts(btn('data-act="switch"', 'power', on ? '스위치 끄기' : '스위치 켜기', on ? '' : 'primary')) + note(on ? '끄면 여기에 꽂힌 보드가 모두 꺼집니다.' : '켜면 여기에 꽂힌 보드가 부팅합니다.'); }
  if (p.role === 'printer') h += acts(btn('data-act="guide"', 'print', '가이드 인쇄', 'primary')) + note('책상 위 실험을 실물로 만들기 위한 준비물·배선·설치 순서를 A4로 뽑습니다. 켜진 PC에 USB로 연결되어 있어야 합니다.');
  if (p.role === 'paper') h += `<p><b>${esc(props.title)}</b> <span class="muted">A4 ${props.pages}장</span></p>` + acts(btn('data-act="read"', 'paper', '들고 읽기', 'primary'), `<a class="ab" href="/api/doc/${esc(props.doc)}.pdf?save=1">${icon('download')}<span>PDF로 저장</span></a>`) + note('끌어서 아무 데나 놓거나 벽에 붙일 수 있습니다.');
  if (e.type === 'custom') h += `<p><b>${esc(props.name)}</b></p>${props.desc ? note(esc(props.desc)) : ''}${note('Claude에게 "색을 바꿔 줘"처럼 말하면 고칠 수 있습니다.')}`;
  if (p.role === 'power' && !bench.hostOf(`${e.id}:ac`)) h += alertBox('<b>멀티탭에 안 꽂힘</b>본체를 멀티탭에 끌어다 꽂아야 전기가 들어옵니다.');
  if (p.role === 'display') {
    const src = c.pcOf(e) || c.sourceOf(e);
    if (!src) h += alertBox('<b>영상 신호 없음</b>HDMI 케이블을 보드나 PC에 꽂으세요.');
    else h += c.pcOf(e) ? acts(btn('data-act="pc"', 'pc', 'PC 화면 열기', 'primary')) : acts(btn('data-act="control"', 'screen', '이 화면 조작하기', 'primary'), btn('data-act="popout"', 'focus', '큰 창으로 보기'));
  }
  if (p.role === 'pc') {
    const s = c.pc(e) || { on: false, boards: [], serial: [] }; state = s.on ? ['running', '켜짐'] : ['off', '꺼짐'];
    if (!s.on) h += alertBox('<b>전원이 꺼져 있음</b>전원 코드를 켜진 멀티탭에 꽂으세요.');
    const names = [...new Set(s.boards.map(r => liveInfo[r.board]?.hostname || r.board))];
    h += acts(btn('data-act="pc"', 'pc', 'PC 화면 열기', 'primary')) + facts([['접속할 보드', names.length ? esc(names.join(', ')) : dot(false, '없음')], ['시리얼', s.serial.length ? `케이블 ${s.serial.length}개` : dot(false, '없음')]]);
    h += (how = fold('how', '사용법', note('모니터 HDMI는 PC 뒤쪽에, 랜 케이블은 공유기·스위치·보드에 연결합니다. 실제 Windows가 아니라 터미널(SSH)·시리얼 모니터·성능 측정 앱이 있는 가상 PC입니다.')), '');
  }
  if (['usb-camera', 'csi-camera'].includes(p.role)) {
    h += '<img id="cam-preview" alt="">' + acts(btn('data-act="camview"', 'screen', '보드 모니터에 띄우기', 'primary'), btn('data-act="camstop"', 'stop', '그만 띄우기'));
    if (p.view !== 'server') h += toggle('realcam', props.real, '내 실제 웹캠 쓰기', props.real ? '이 컴퓨터의 웹캠 영상이 보드로 갑니다' : '지금은 3D 책상을 비춥니다');
    if (props.real && c.camError) h += alertBox(esc(c.camError));
    h += (how = fold('how', '보드에서 쓰는 법', note('보드에는 일반 웹캠처럼 이 장치로 보입니다.') + code('/dev/video0')), '');
  }
  if (p.role === 'eth-cable') h += slider('latencyMs', '지연', 0, 300, 5, props.latencyMs || 0, 'ms') + slider('lossPct', '손실률', 0, 50, 1, props.lossPct || 0, '%') + note('느리거나 끊기는 네트워크를 흉내 낼 때 올립니다.');
  if (p.role === 'router') {
    const up = c.inet.includes(e.id); state = up ? ['running', '인터넷 연결됨'] : ['off', '인터넷 없음'];
    if (!up) h += alertBox('<b>인터넷 없음</b>WAN 포트를 인터넷 단자에 랜 케이블로 연결하세요.');
    h += field('Wi-Fi 이름', 'data-text="ssid"', props.ssid, 32) + field('비밀번호', 'data-text="psk"', props.psk, 63);
    h += (how = fold('how', '보드에서 접속하는 법', note('보드 카드의 "Wi-Fi 연결"을 누르거나 콘솔에 아래처럼 입력합니다. 주소는 192.168.x.100부터 자동으로 받습니다.') + code(`wifi-connect ${props.ssid} ${props.psk}`)), '');
  }
  if (p.role === 'label') h += field('제목', 'data-text="text"', props.text || '', 20) + field('설명', 'data-text="sub"', props.sub || '', 30);
  if (p.role === 'usb-can') { const a = c.arm(e); state = a.on ? ['running', '전원 켜짐'] : ['off', '전원 꺼짐']; const r = c.armHtml(e); h += r.html; how = r.how; }
  if (p.kind === 'block') h += note('로봇팔이 집는 블록입니다. 팔 앞 20~33 cm 안에 두세요.');
  if (p.kind === 'zone') h += note('로봇팔이 블록을 내려놓는 자리입니다. 팔 앞 20~33 cm 안에 두세요.');
  const plain = {
    'usb-display': '보드의 두 번째 화면을 만듭니다. 케이블을 보드 USB에, 모니터의 HDMI를 이 어댑터에 꽂으세요. 데스크톱이 켜져 있어야 나옵니다.',
    'usb-hub': '케이블을 보드에 꽂고, USB 장치를 허브 포트에 꽂습니다.',
    'usb-wifi': '보드에 꽂으면 Wi-Fi(<code>wlan0</code>)가 생깁니다.',
    'usb-bt': '보드에 꽂으면 블루투스(<code>hci0</code>)가 생깁니다. <code>bluetoothctl</code>로 다른 보드를 찾고 연결합니다.',
    'serial-cable': '양 끝을 두 보드의 USB에 꽂으면 양쪽에 <code>/dev/ttyUSB0</code>이 생기고 서로 통신합니다.',
    isp: '공유기의 <b>WAN</b> 포트를 랜 케이블로 여기에 연결하면, 그 공유기에 연결된 보드들이 인터넷을 씁니다.',
  }[p.role];
  if (plain) h += note(plain);
  if (p.kind === 'bme280') h += onHeader('') + slider('temp', '온도', -10, 60, 0.5, props.temp ?? 24.5, '°C') + slider('hum', '습도', 0, 100, 1, props.hum ?? 45, '%') + slider('pres', '기압', 900, 1100, 1, props.pres ?? 1013, 'hPa') + note('여기서 바꾼 값을 보드가 그대로 읽습니다.') + (how = fold('how', '코드에서 쓰는 법', facts([['연결', 'I2C 버스 1'], ['주소', copyable('0x76')]])), '');
  if (p.kind === 'mpu6050') h += onHeader('') + slider('tilt', '기울기', -90, 90, 1, props.tilt ?? 0, '°') + note('기울이면 보드가 읽는 가속도 X·Z 값이 바뀝니다.') + (how = fold('how', '코드에서 쓰는 법', facts([['연결', 'I2C 버스 1'], ['주소', copyable('0x68')]])), '');
  if (p.kind === 'hcsr04') h += onHeader('') + slider('dist', '앞 물체까지 거리', 2, 400, 1, props.dist ?? 30, 'cm') + (lead ? facts([['TRIG 핀', `<code>${props.pins?.trig}</code>`], ['ECHO 핀', `<code>${props.pins?.echo}</code>`]]) + (how = fold('how', '코드에서 쓰는 법', note('TRIG에 10µs 펄스를 주고 ECHO가 HIGH인 시간을 재면 거리가 나옵니다. 핀은 BOARD 번호입니다.') + code(`import ${lib} as GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(${props.pins?.trig}, GPIO.OUT)\nGPIO.setup(${props.pins?.echo}, GPIO.IN)`)), '') : '');
  if (p.kind === 'servo_sg90') h += onHeader(facts([['신호 핀', `<code>${props.pin}</code>`]]) + (how = fold('how', '코드에서 쓰는 법', note('듀티 2.5 %가 0°, 12.5 %가 180°입니다. 핀은 BOARD 번호입니다.') + code(`import ${lib} as GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(${props.pin}, GPIO.OUT)\npwm = GPIO.PWM(${props.pin}, 50)\npwm.start(7.5)`)), ''));
  if (p.kind === 'oled_ssd1306') h += onHeader(note('보드가 보낸 그림이 이 화면(128×64)에 그대로 나옵니다.') + (how = fold('how', '코드에서 쓰는 법', facts([['연결', 'I2C 버스 1'], ['주소', copyable('0x3C')]]) + note('SMBus 블록 쓰기 방식만 됩니다.')), ''));
  if (p.gpio) {
    const line = props.line, pin = props.pin ?? c.pinOfLine[line], out = p.gpio === 'out';
    if (!out && lead) h += acts(btn('id="btn-press"', p.kind === 'pir' ? 'sensor' : 'hand', p.kind === 'pir' ? '누르는 동안 움직임 감지' : '누르고 있기', 'primary'));
    h += onHeader(facts([['헤더 핀', `<code>${pin}</code>`], ['GPIO 줄', `<code>${line}</code>`]]) + (how = fold('how', '코드에서 쓰는 법', note('파이썬 (핀은 BOARD 번호)') + code(`import ${lib} as GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(${pin}, GPIO.${out ? 'OUT' : 'IN'})\n${out ? `GPIO.output(${pin}, GPIO.HIGH)` : `print(GPIO.input(${pin}))`}`) + note('터미널') + code(`${out ? 'gpioset' : 'gpioget'} $(gpiodetect | grep mcp23008 | cut -d' ' -f1) ${line}${out ? '=1' : ''}`)), ''));
  }
  if (conn) h += `<h4>연결</h4>${conn}`;
  h += how;
  return { title: p.title || e.type, sub: e.id, state, html: h };
}

/** The board's experiment: running or stopped, and its last log lines (read from the board while the card is open). */
export function expBox(s) {
  if (!s) return '<div class="expstat"><p class="muted">실험 상태를 읽는 중…</p></div>';
  const t = s.secs ?? 0, age = t < 60 ? '방금 시작' : t < 3600 ? `${Math.floor(t / 60)}분째` : `${Math.floor(t / 3600)}시간 ${Math.floor(t % 3600 / 60)}분째`;
  const [cls, text] = s.running ? ['on', `실행 중 · ${age}`] : s.rc === 0 ? ['', '끝남'] : s.rc != null ? ['bad', `멈춤 · 오류로 끝남 (코드 ${s.rc})`] : ['bad', '멈춤'];
  return `<div class="expstat ${cls}"><div><span class="dotted ${s.running ? 'on' : ''}">${esc(text)}</span><small>최근 기록</small></div>`
    + (s.log.length ? `<pre>${s.log.map(esc).join('\n')}</pre>` : '<p class="muted">아직 기록이 없습니다</p>')
    + (!s.running && s.rc !== 0 ? '<p class="why">멈춘 이유는 위 기록에 있습니다. 실험을 "없음"으로 했다가 다시 고르면 다시 시작합니다</p>' : '') + '</div>';
}

function boardCard(e, c, conn) {
  const b = e.board, props = e.obj.props, st = c.bench.status[e.id] || { state: 'off', msg: '' }, i = st.state === 'running' ? c.liveInfo[e.id] : null, on = st.state === 'running';
  let h = '';
  if (st.why?.length) h += alertBox(`<b>켜려면</b>${st.why.map(w => `<span>${esc(w)}</span>`).join('')}`);
  else if (st.state === 'error') h += alertBox(esc(st.msg), 'bad');
  else if (st.msg && !on) h += note(esc(st.msg));
  if (!b.imageReady && st.state !== 'error') h += alertBox('이 보드의 OS 이미지가 아직 없습니다.');
  h += acts(on && btn('data-act="screen"', 'screen', '화면 보기', 'primary'), btn('data-act="console"', 'terminal', '콘솔'), (on || ['halted', 'booting', 'starting'].includes(st.state)) && btn('data-act="power"', 'power', st.state === 'halted' ? '다시 켜기' : '전원 끄기'), on && btn('data-act="bench"', 'gauge', '성능 측정'), btn('data-act="guide"', 'print', '가이드 인쇄'), btn('data-act="focus"', 'focus', '가까이 보기'));
  if (i) {
    const used = i.memTotalMB - i.memAvailMB;
    h += meter('CPU', i.load / i.ncpu, `${i.load.toFixed(1)} / ${i.ncpu}코어`) + meter('메모리', used / i.memTotalMB, `${(used / 1024).toFixed(1)} / ${(i.memTotalMB / 1024).toFixed(1)} GB`);
    // A routed address is the useful one; the link-local one only matters when there is nothing else.
    const ips = l => { const a = (l || []).map(x => x.split('/')[0]), r = a.filter(x => !x.startsWith('169.254.')); return (r.length ? r : a).map(x => copyable(x)).join(' '); };
    const near = i.wifi && [...c.bench.entities.values()].filter(r => r.per?.role === 'router' && r.obj.props.ssid !== i.wifi.ssid);
    h += facts([['유선 주소', ips(i.ifaces.eth0) || dot(false, i.links?.eth0 ? '주소 없음' : '케이블 없음')],
      ...(i.wifi ? [['Wi-Fi', (i.wifi.ssid ? `${dot(true, esc(i.wifi.ssid))} ${ips(i.ifaces.wlan0)}` : dot(false, '연결 안 됨')) + near.map(r => ` <button type="button" class="mini" data-wifi="${esc(r.id)}">${esc(r.obj.props.ssid)} 연결</button>`).join('')]] : []),
      ['인터넷', i.inet ? dot(true, '연결됨') : dot(false, '없음 — 공유기 WAN을 인터넷 단자에')], ...(i.bt ? [['블루투스', dot(true, '사용 가능 <code>hci0</code>')]] : []),
      ...(i.i2c?.length ? [['I2C 센서', i.i2c.map(a => `<code>0x${a.toString(16)}</code>`).join(' ')]] : [])]);
  }
  h += facts([['로그인', `${copyable(b.user)} / ${copyable(b.password)}`]]);
  if (i) h += toggle('gui', props.gui, '데스크톱 화면', !i.guiAvailable ? (props.gui ? '설치하는 중입니다 (10~20분). 끝나면 저절로 바뀝니다' : '아직 설치 안 됨. 켜면 먼저 설치합니다 (10~20분)') : props.gui ? '모니터에 바탕화면이 나옵니다' : '끄면 글자만 나오는 콘솔 화면입니다');
  h += toggle('accel', props.accel, 'AI 가속', `YOLO 등을 서버 GPU가 대신 계산합니다 (실물의 ${esc(b.accelName)} 자리)`);
  h += select('자동 실험', 'data-exp', [['', '없음', !props.exp], ...Object.entries(c.catalog.experiments || {}).map(([k, v]) => [k, v, props.exp === k])]);
  if (on && props.exp && c.expStat) { const x = c.expStat(e); h += expBox(x?.exp === props.exp ? x : null); }
  h += fold('conn', '연결', conn, c.conn.length);
  h += fold('more', '자세히', `${st.ssh ? `<h4>SSH (서버 컴퓨터 안에서)</h4>${code(`ssh -p ${st.ssh} ${b.user}@127.0.0.1`)}` : ''}${i?.usb.length ? `<h4>인식된 USB 장치</h4><p class="note">${i.usb.map(esc).join('<br>')}</p>` : ''}<h4>실제 보드 사양</h4>${facts(b.specs.map(([k, v]) => [k, esc(v)]))}<h4>이 시뮬레이터에서의 재현</h4>${facts(b.emulation.map(([k, v]) => [k, esc(v)]))}`);
  return { title: b.short, sub: i ? `${i.hostname} · ${e.id}` : e.id, state: [st.state, STATE_LABEL[st.state] || st.state], html: h };
}
