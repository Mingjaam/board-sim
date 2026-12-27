// Build guides: reads what is really on the bench (an experiment's parts and wiring) and writes down how to
// set the same thing up with real hardware: what to buy, what goes where, in which order, how to check it.
// The result is plain data; web/js/docpages.js lays it out on A4 pages.
import { BOARDS, PERIPHERALS, EXPERIMENTS } from './catalog.js';
import { KITS } from './kits.js';

// What to get for each kind of part, and what to watch out for. `need`: small things that come with using it.
const REAL = {
  'jetson-nano': ['NVIDIA Jetson Nano Developer Kit (B01)', '4 GB, 40핀 헤더'],
  'rdk-x5': ['D-Robotics RDK X5', '4 GB 또는 8 GB'],
  microsd: ['microSD 카드', '32 GB 이상, UHS-I (A1 이상)', 'PC에서 OS 이미지를 써 넣을 카드 리더기도 필요'],
  power_barrel: ['5V 4A 전원 어댑터 (배럴잭)', '5.5 × 2.1 mm, 가운데 +'],
  power_usbc: ['5V 5A USB-C 전원 어댑터', '5V에서 5A를 내는 제품'],
  power_strip: ['멀티탭 4구', '스위치 달린 것'], power_strip6: ['멀티탭 6구', '스위치 달린 것'],
  monitor: ['HDMI 모니터', '24인치, HDMI 케이블 포함'], monitor_small: ['7인치 HDMI 디스플레이', 'HDMI 케이블, USB 전원'],
  keyboard: ['USB 키보드', ''], mouse: ['USB 마우스', ''], usb_camera: ['USB 웹캠', 'UVC 방식 (드라이버 불필요)'], csi_camera: ['CSI 카메라 (IMX219)', '15핀 또는 22핀 케이블을 보드에 맞게'],
  usb_drive: ['USB 메모리', ''], usb_hub: ['USB 허브 4포트', '장치가 많으면 전원 있는 것'], usb_display: ['USB-HDMI 어댑터', '리눅스 ARM 드라이버 지원 확인'],
  wifi_dongle: ['USB Wi-Fi 동글', '리눅스 지원 칩셋 확인'], bt_dongle: ['USB 블루투스 동글', '리눅스 지원 칩셋 확인'], serial_cable: ['USB-UART 케이블 한 쌍', '3.3V 신호, TX와 RX를 엇갈려 연결'],
  eth_cable: ['랜 케이블 1 m', 'CAT5e 이상'], eth_cable_short: ['랜 케이블 0.3 m', 'CAT5e 이상'], eth_cable_long: ['랜 케이블 2 m', 'CAT5e 이상'],
  ethernet_switch: ['5포트 스위칭 허브', '기가비트'], router: ['Wi-Fi 공유기', ''], wall_jack: ['인터넷 회선', '벽면 랜 단자'],
  sensor_bme280: ['BME280 모듈', 'I2C, 3.3V'], sensor_mpu6050: ['MPU6050 모듈 (GY-521)', 'I2C, 3.3V'], sensor_led: ['LED 모듈', '저항 내장. 없으면 LED + 330Ω'], sensor_button: ['푸시 버튼 모듈', '풀업·풀다운 저항 내장'],
  sensor_buzzer: ['능동 부저 모듈', '3.3V로 구동되는 것'], sensor_relay: ['1채널 릴레이 모듈', '3.3V 신호로 동작하는 것'], sensor_hcsr04: ['HC-SR04 초음파 센서', '5V'], sensor_servo: ['SG90 서보 모터', '5V'],
  sensor_oled: ['0.96인치 OLED (SSD1306)', 'I2C, 128 × 64, 3.3V'], sensor_pir: ['PIR 동작 감지 센서 (HC-SR501)', '5V 전원, 3.3V 신호'],
  piper_arm: ['AgileX PiPER 로봇팔', '6축 + 그리퍼, 24V 전원과 USB-CAN 포함'], cam_stand: ['USB 웹캠 + 수직 거치대', '렌즈가 책상 위 약 62 cm'], block: ['나무 블록 3 cm', ''], drop_zone: ['놓는 자리 표시', '9 cm 정사각형으로 출력해 붙임'],
  pc_tower: ['작업용 PC', 'SSH 접속과 SD 카드 굽기용'], printer: ['프린터', ''],
};
// Module pins: [name on the module, what it goes to]. SIG / TRIG / ECHO become the header pin chosen on the bench.
const V3 = ['3.3V', '1번 또는 17번', '#e3342f'], V5 = ['5V', '2번 또는 4번', '#e3342f'], GND = ['GND', '6·9·14·20번 등', '#20242a'], SDA = ['SDA', '3번', '#1f6feb'], SCL = ['SCL', '5번', '#e0a100'];
const PINS = {
  bme280: [['VIN', V3], ['GND', GND], ['SDA', SDA], ['SCL', SCL]], mpu6050: [['VCC', V3], ['GND', GND], ['SDA', SDA], ['SCL', SCL]], oled_ssd1306: [['VCC', V3], ['GND', GND], ['SDA', SDA], ['SCL', SCL]],
  led: [['S', 'SIG'], ['VCC', V3], ['GND', GND]], button: [['S', 'SIG'], ['VCC', V3], ['GND', GND]], buzzer: [['S', 'SIG'], ['VCC', V3], ['GND', GND]], relay: [['IN', 'SIG'], ['VCC', V5], ['GND', GND]], pir: [['OUT', 'SIG'], ['VCC', V5], ['GND', GND]],
  servo_sg90: [['주황 (신호)', 'SIG'], ['빨강 (+)', ['외부 5V', '5V 전원 어댑터 +', '#e3342f']], ['갈색 (−)', ['GND', '보드 GND와 함께', '#20242a']]],
  hcsr04: [['VCC', V5], ['TRIG', 'TRIG'], ['ECHO', 'ECHO'], ['GND', GND]],
};
// The right particle after a word: josa('서보', '을', '를').
const josa = (w, a, b) => { const c = w.replace(/[^가-힣A-Za-z0-9]/g, '').slice(-1), n = c.charCodeAt(0); return w + ((n >= 0xac00 ? (n - 0xac00) % 28 : /[013678LMNRlmnr]/.test(c)) ? a : b); };
const roleOf = o => PERIPHERALS[o?.type]?.role;
const PORT = { dc: 'DC 전원잭', power: 'USB-C 전원', microsd: 'microSD 슬롯', hdmi: 'HDMI', dp: 'DisplayPort', eth: '랜 포트', gpio: '40핀 헤더', csi0: 'CSI 카메라 0', csi1: 'CSI 카메라 1', wan: 'WAN', net: '랜 단자' };
const portName = p => PORT[p] || p.replace(/^usb(\d)$/, 'USB $1').replace(/^lan(\d)$/, 'LAN $1').replace(/^p(\d)$/, '$1번 포트').replace(/^o(\d)$/, '빈 콘센트').replace(/^h(\d)$/, '허브 $1번');

/** Every object that belongs to the same experiment as board `id`. */
export function cluster(lab, id) {
  const o0 = lab.objects[id], set = new Set();
  if (!o0) throw new Error(`없는 물체입니다: ${id}`);
  // A set put down in one go stays one experiment, plus whatever was plugged into it later.
  if (o0.props.kit) for (const o of Object.values(lab.objects)) if (o.props.kit === o0.props.kit) set.add(o.id);
  const boards = BOARDS[o0.type] ? [id] : [];
  const peer = o0.props.expPeer && Object.values(lab.objects).find(o => o.type === 'microsd' && o.props.hostname === o0.props.expPeer);
  if (peer && lab.conns[`${peer.id}:self`]) boards.push(lab.conns[`${peer.id}:self`].obj);
  const mine = Object.values(lab.objects).find(o => o.type === 'microsd' && lab.conns[`${o.id}:self`]?.obj === id)?.props.hostname;
  if (mine) for (const o of Object.values(lab.objects)) if (BOARDS[o.type] && o.props.expPeer === mine) boards.push(o.id);
  const todo = [...new Set([id, ...boards, ...set])];
  const together = new Set(todo.filter(x => BOARDS[lab.objects[x].type]));
  for (const x of todo) set.add(x);
  const shared = new Set(['power-strip', 'switch', 'router', 'isp', 'pc']);       // used by several experiments: taken along, but not followed further
  const near = new Set();
  while (todo.length) {
    const x = todo.pop(), o = lab.objects[x];
    const hub = shared.has(roleOf(o)) && !set.has(x + '!');
    for (const [k, c] of Object.entries(lab.conns)) {
      const src = k.split(':')[0];
      if (c.obj !== x && src !== x) continue;
      const other = c.obj === x ? src : c.obj;
      if (set.has(other) || !lab.objects[other]) continue;
      if (BOARDS[lab.objects[other].type] && !together.has(other)) continue;
      if (hub && x !== id) { near.add(other); continue; }
      set.add(other); todo.push(other);
    }
  }
  // A cable that hangs on a shared device belongs here when its other end does too (or when it brings the internet in).
  for (const n of near) {
    const o = lab.objects[n];
    if (roleOf(o) !== 'eth-cable') continue;
    const a = lab.conns[`${n}:a`]?.obj, b = lab.conns[`${n}:b`]?.obj;
    if (!a || !b) continue;
    const up = [a, b].some(e => ['isp', 'router'].includes(roleOf(lab.objects[e])) && [a, b].every(q => shared.has(roleOf(lab.objects[q])) && roleOf(lab.objects[q]) !== 'pc'));
    if ((set.has(a) && set.has(b)) || up) { set.add(n); set.add(a); set.add(b); }
  }
  // Lan cables left with one end outside (to another experiment) are not part of this one.
  for (const n of [...set]) if (roleOf(lab.objects[n]) === 'eth-cable') for (const e of ['a', 'b']) { const c = lab.conns[`${n}:${e}`]; if (c && !set.has(c.obj)) { set.delete(n); break; } }
  // The arm's work pieces, and the name plate standing by.
  const all = Object.values(lab.objects), d = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]);
  const arms = [...set].map(x => lab.objects[x]).filter(o => o.type === 'piper_arm');
  if (arms.length) for (const o of all) if (roleOf(o) === 'prop' && ['block', 'drop_zone'].includes(o.type) && arms.some(a => d(a, o) < 0.6)) set.add(o.id);
  const signs = all.filter(o => o.type === 'placard' && (o.props.kit ? o.props.kit === o0.props.kit : !o0.props.kit)).sort((a, b) => d(a, o0) - d(b, o0));
  const others = all.filter(o => BOARDS[o.type] && !together.has(o.id));
  const sign = signs.find(s => set.has(s.id)) || signs.find(s => d(s, o0) < 0.95 && !others.some(b => d(s, b) < d(s, o0)));
  if (sign) set.add(sign.id);
  return { ids: [...set], boards: [...together], sign };
}

/** The experiments on the bench a guide can be printed for: one per board (or group of boards working together). */
export function targets(lab) {
  const seen = new Set(), out = [];
  for (const o of Object.values(lab.objects)) {
    if (!BOARDS[o.type] || seen.has(o.id)) continue;
    const c = cluster(lab, o.id);
    c.boards.forEach(b => seen.add(b));
    out.push({ id: o.id, title: titleOf(lab, o, c), sub: c.boards.map(b => BOARDS[lab.objects[b].type].short).join(' + ') + ` · 부품 ${c.ids.length}개`, boards: c.boards, ids: c.ids });
  }
  return out;
}
function kitOf(o) { return KITS[String(o.props.kit || '').split('-')[0]]; }
function titleOf(lab, o, c) {
  const t = c.sign?.props.text?.replace(/^[①-⑳\s]+/, '').trim();
  if (kitOf(o)) return kitOf(o).title;
  if (t && t.length > 1) return t;
  return (EXPERIMENTS[o.props.exp] || `${BOARDS[o.type].short} 실험`).split(':')[0].trim();
}

/** What the program part of the guide says, by experiment and by what is wired up. */
function program(lab, boards, has) {
  const o = lab.objects[boards[0]], jet = o.type === 'jetson-nano', lib = jet ? 'Jetson.GPIO' : 'Hobot.GPIO', exp = boards.map(b => lab.objects[b].props.exp).filter(Boolean);
  const pin = kind => has(kind)?.props.pin, run = [], check = [], trouble = [];
  const i2c = [has('bme280') && ['0x76', 'BME280'], has('mpu6050') && ['0x68', 'MPU6050'], has('oled_ssd1306') && ['0x3c', 'OLED']].filter(Boolean);
  if (i2c.length) {
    run.push({ t: 'I2C 센서가 보이는지 확인', code: 'sudo apt install -y i2c-tools\ni2cdetect -l            # 버스 번호 확인\nsudo i2cdetect -y -r 1   # 1 자리에 확인한 번호' });
    check.push(`i2cdetect 표에 ${i2c.map(([a, n]) => `${a} (${n})`).join(', ')} 가 나온다`);
    trouble.push(['i2cdetect에 아무것도 안 나온다', 'SDA(3번)와 SCL(5번)이 바뀌지 않았는지, GND가 이어졌는지 봅니다. 버스 번호는 보드마다 다릅니다.']);
    if (has('bme280')) trouble.push(['BME280이 0x77로 나온다', '모듈의 SDO 핀 연결에 따라 주소가 0x76 또는 0x77입니다. 코드의 주소를 맞추면 됩니다.']);
    // Plain SMBus reads with the datasheet's formulas, no sensor library: run as-is on the lab's boards (agent.py gives the
    // same registers). Not tried on a real module.
    if (has('bme280') || has('mpu6050')) run.push({ t: '센서 값 읽기 준비', code: 'sudo apt install -y python3-smbus' });
    if (has('bme280')) {
      run.push({ t: '온도·습도·기압 읽기 (bme280.py, 실행: sudo python3 bme280.py)', code: `import smbus, struct, time
BUS, ADDR = 1, 0x76    # BUS: 위에서 확인한 번호, 0x77로 나오면 ADDR = 0x77
s8 = lambda v: v - 256 if v > 127 else v
b = smbus.SMBus(BUS)
if b.read_byte_data(ADDR, 0xD0) != 0x60:
    raise SystemExit('BME280이 아닙니다 (칩 ID 0x60이 아님)')
cal = bytes(b.read_i2c_block_data(ADDR, 0x88, 24))
T1, T2, T3, P1, P2, P3, P4, P5, P6, P7, P8, P9 = struct.unpack('<HhhHhhhhhhhh', cal)
H1 = b.read_byte_data(ADDR, 0xA1)
e = b.read_i2c_block_data(ADDR, 0xE1, 7)
H2, H3 = struct.unpack('<h', bytes(e[0:2]))[0], e[2]
H4 = (s8(e[3]) << 4) | (e[4] & 15)
H5 = (s8(e[5]) << 4) | (e[4] >> 4)
H6 = s8(e[6])
b.write_byte_data(ADDR, 0xF2, 0x01)   # 습도 측정 켜기
b.write_byte_data(ADDR, 0xF4, 0x27)   # 온도·기압 측정, 연속 모드
time.sleep(0.1)
while True:
    d = b.read_i2c_block_data(ADDR, 0xF7, 8)
    ap = (d[0] << 12) | (d[1] << 4) | (d[2] >> 4)
    at = (d[3] << 12) | (d[4] << 4) | (d[5] >> 4)
    ah = (d[6] << 8) | d[7]
    # 데이터시트의 보정 공식 (부동소수점판)
    tf = (at / 16384 - T1 / 1024) * T2 + (at / 131072 - T1 / 8192) ** 2 * T3
    v1 = tf / 2 - 64000
    v2 = (v1 * v1 * P6 / 32768 + v1 * P5 * 2) / 4 + P4 * 65536
    v1 = (1 + (P3 * v1 * v1 / 524288 + P2 * v1) / 524288 / 32768) * P1
    p = (1048576 - ap - v2 / 4096) * 6250 / v1
    p += (P9 * p * p / 2147483648 + P8 * p / 32768 + P7) / 16
    x = tf - 76800
    h = (ah - (H4 * 64 + H5 / 16384 * x))
    h *= H2 / 65536 * (1 + H6 / 67108864 * x * (1 + H3 / 67108864 * x))
    h = max(0.0, min(100.0, h * (1 - H1 * h / 524288)))
    print('%.1f C  %.1f %%  %.1f hPa' % (tf / 5120, h, p / 100))
    time.sleep(1)` });
      check.push('bme280.py가 1초마다 온도·습도·기압을 출력한다 (값이 0이나 터무니없는 수면 주소·배선 확인)');
    }
    if (has('mpu6050')) {
      run.push({ t: '기울기 읽기 (mpu6050.py, 실행: sudo python3 mpu6050.py)', code: `import smbus, struct, math, time
BUS, ADDR = 1, 0x68    # BUS: 위에서 확인한 번호
b = smbus.SMBus(BUS)
b.write_byte_data(ADDR, 0x6B, 0)    # 잠자기 해제 (전원을 넣으면 잠든 채 시작)
while True:
    raw = bytes(b.read_i2c_block_data(ADDR, 0x3B, 14))
    ax, ay, az, tr, gx, gy, gz = struct.unpack('>7h', raw)
    tilt = math.degrees(math.atan2(ax, az))    # 앞뒤(x축) 기울기
    g = (ax / 16384, ay / 16384, az / 16384)
    print('%.2f %.2f %.2f g  tilt %.1f deg  %.1f C' % (g + (tilt, tr / 340 + 36.53)))
    time.sleep(0.5)` });
      check.push('mpu6050.py를 실행하고 센서를 기울이면 tilt 값이 바뀐다 (평평하면 0° 부근, z 가속도 약 1 g)');
    }
  }
  if (has('button') && has('led')) {
    const bz = has('buzzer');
    run.push({ t: '버튼을 누르면 LED 켜기 (button.py)', code: `import ${lib} as GPIO, time\nBTN, LED${bz ? ', BUZ' : ''} = ${pin('button')}, ${pin('led')}${bz ? `, ${pin('buzzer')}` : ''}      # 보드 핀 번호\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(BTN, GPIO.IN)\nGPIO.setup(LED, GPIO.OUT)${bz ? '\nGPIO.setup(BUZ, GPIO.OUT)' : ''}\nwhile True:\n    on = GPIO.input(BTN)\n    GPIO.output(LED, on)${bz ? '\n    GPIO.output(BUZ, on)' : ''}\n    time.sleep(0.02)` });
    check.push(`버튼을 누르는 동안 LED가 켜진다${bz ? '(부저도 울린다)' : ''}`);
    trouble.push(['반대로 동작한다 (안 눌렀을 때 켜짐)', '누르면 0이 나오는 모듈입니다. on = not GPIO.input(BTN) 으로 바꿉니다.']);
  }
  if (has('pir') && has('relay')) { check.push('센서 앞에서 움직이면 릴레이가 "딸깍" 하고 붙는다'); trouble.push(['PIR이 처음에 제멋대로 반응한다', '전원을 넣고 약 1분은 안정화 시간입니다. 기다린 뒤 시험합니다.']); }
  if (has('hcsr04')) {
    const p = has('hcsr04').props.pins || {};
    run.push({ t: '거리 재기 (distance.py)', code: `import ${lib} as GPIO, time\nTRIG, ECHO = ${p.trig}, ${p.echo}\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(TRIG, GPIO.OUT, initial=GPIO.LOW)\nGPIO.setup(ECHO, GPIO.IN)\nwhile True:\n    GPIO.output(TRIG, 1); time.sleep(0.00001); GPIO.output(TRIG, 0)\n    t0 = a = b = time.time()\n    while GPIO.input(ECHO) == 0 and a - t0 < 0.1: a = time.time()\n    while GPIO.input(ECHO) == 1 and b - a < 0.1: b = time.time()\n    print(round((b - a) * 17150, 1), "cm")\n    time.sleep(0.2)` });
    check.push('손을 가까이 대면 숫자가 줄고, 멀리하면 늘어난다'); trouble.push(['거리가 0이거나 멈춰 있다', 'TRIG와 ECHO가 바뀌지 않았는지, 센서에 5V가 들어가는지 봅니다.']);
  }
  if (has('servo_sg90')) {
    run.push({ t: '서보 돌리기 (servo.py)', code: `import ${lib} as GPIO, time\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(${pin('servo_sg90')}, GPIO.OUT)\npwm = GPIO.PWM(${pin('servo_sg90')}, 50)      # 50 Hz\npwm.start(7.5)                # 가운데 (90도)\ntime.sleep(1)\npwm.ChangeDutyCycle(5.0)      # 45도 쪽\ntime.sleep(1)\npwm.stop(); GPIO.cleanup()` });
    check.push('서보 날개가 가운데로 갔다가 한쪽으로 돈다'); trouble.push(['서보가 떨리거나 보드가 꺼진다', '전류가 모자랍니다. 서보 전원을 보드가 아닌 별도 5V 어댑터에서 주고, GND는 보드와 잇습니다.']);
    if (jet) run.push({ t: 'Jetson Nano에서 PWM 핀 켜기 (한 번만)', code: 'sudo /opt/nvidia/jetson-io/jetson-io.py   # pwm0 / pwm2 선택 후 재부팅' });
  }
  if (exp.includes('yolo')) {
    run.push({ t: '웹캠이 잡히는지 확인', code: 'ls /dev/video*\nsudo apt install -y v4l-utils\nv4l2-ctl --list-devices' });
    run.push({ t: '물체 인식 실행', d: jet ? 'NVIDIA의 jetson-inference 예제(detectnet)나 Python에서 쓰는 YOLO 모델을 실행합니다. 설치 방법은 해당 프로젝트의 공식 문서를 따르세요.' : 'D-Robotics가 제공하는 RDK X5용 YOLO 예제를 실행합니다. 모델은 BPU용으로 변환된 것을 씁니다. 설치 방법은 RDK 공식 문서를 따르세요.' });
    check.push('화면에 카메라 영상이 나오고, 물건 둘레에 네모와 이름이 뜬다'); trouble.push(['/dev/video0이 없다', '웹캠을 USB 허브 없이 보드에 직접 꽂고 다시 봅니다.'], ['인식이 느리다', 'CPU로 돌고 있을 수 있습니다. 보드의 가속기(GPU·BPU)를 쓰는 모델인지 확인합니다.']);
  }
  if (exp.some(e => e.startsWith('net-'))) {
    const host = b => Object.values(lab.objects).find(s => s.type === 'microsd' && lab.conns[`${s.id}:self`]?.obj === b)?.props.hostname || b;
    const srv = boards.find(b => lab.objects[b].props.exp === 'net-server') || boards[0];
    run.push({ t: '두 보드 모두: 도구 설치', code: 'sudo apt install -y iperf3 avahi-daemon' }, { t: `받는 쪽 (${host(srv)})`, code: 'iperf3 -s' }, { t: '보내는 쪽', code: `ping -c 4 ${host(srv)}.local\niperf3 -c ${host(srv)}.local -t 10` });
    check.push('ping 응답이 1 ms 안팎으로 돌아온다', 'iperf3 결과가 수백 Mbit/s로 나온다 (기가비트 기준)'); trouble.push(['.local 이름을 못 찾는다', '두 보드에서 hostname -I 로 주소를 확인해 숫자 주소로 시도합니다.']);
  }
  if (exp.includes('piper')) {
    run.push({ t: '로봇팔 통신 켜기', code: 'sudo ip link set can0 up type can bitrate 1000000\npip3 install piper_sdk python-can' }, { t: '관절 값 읽기 (arm.py)', code: 'from piper_sdk import C_PiperInterface_V2\nimport time\narm = C_PiperInterface_V2("can0")\narm.ConnectPort()\ntime.sleep(1)\nprint(arm.GetArmJointMsgs())' });
    check.push('손으로 팔을 움직이면 읽은 관절 값이 바뀐다'); trouble.push(['can0이 안 보인다', 'USB-CAN 어댑터를 다시 꽂고 ip link 로 이름을 확인합니다.']);
  }
  if (!run.length) { run.push({ t: '보드 정보 확인', code: 'uname -a\nhostname -I\nfree -h' }); check.push('보드에 로그인되고 명령이 실행된다'); }
  return { run, check, trouble };
}

/** The guide for the experiment around board `id`. `extra` (from the chat) may add or replace text. */
export function buildGuide(lab, id, extra = {}) {
  const c = cluster(lab, id);
  if (!c.boards.length) throw new Error('보드가 있는 실험을 골라야 합니다');
  const objs = c.ids.map(i => lab.objects[i]), first = lab.objects[c.boards[0]], kit = kitOf(first), inSet = new Set(c.ids);
  const has = kind => objs.find(o => PERIPHERALS[o.type]?.kind === kind);
  const title = String(extra.title || titleOf(lab, lab.objects[id], c)).slice(0, 40);

  // Things to get. Same things are one row with a count.
  const rows = new Map(), add = (type, name, spec, note = '') => { const k = name + spec; if (rows.has(k)) rows.get(k).qty++; else rows.set(k, { type, name, spec, note, qty: 1 }); };
  for (const o of objs) {
    if (['placard', 'paper'].includes(o.type)) continue;
    if (o.type === 'custom') { add(o.type, o.props.name || '직접 만든 물건', o.props.desc || ''); rows.get((o.props.name || '직접 만든 물건') + (o.props.desc || '')).obj = o.id; continue; }
    const r = REAL[o.type] || [PERIPHERALS[o.type]?.title || o.type, ''];
    add(o.type, r[0], r[1], r[2]);
  }
  const mods = objs.filter(o => PERIPHERALS[o.type]?.role === 'sensor' && inSet.has(lab.conns[`${o.id}:lead`]?.obj));
  if (mods.length) { rows.set('jw', { type: '', name: '점퍼선 (암-암, 암-수)', spec: '20 cm, 색깔별', note: '', qty: 1, unit: '묶음' }); if (mods.length > 1) rows.set('bb', { type: '', name: '브레드보드', spec: '400홀 이상', note: '전원과 GND를 나눠 쓰는 용도', qty: 1 }); }
  if (has('hcsr04')) rows.set('rs', { type: '', name: '저항 1kΩ, 2kΩ', spec: '각 1개', note: 'ECHO 5V를 3.3V로 낮추는 용도', qty: 1, unit: '조' });
  if (has('servo_sg90')) rows.set('ps', { type: '', name: '5V 전원 어댑터 (서보용)', spec: '1A 이상', note: '보드와 별도로 공급', qty: 1 });

  // What is plugged where.
  const label = o => BOARDS[o.type]?.short || (o.type === 'custom' ? o.props.name : PERIPHERALS[o.type]?.title.replace(/ \(.*\)$/, ''));
  const wires = [], seenLan = new Set();
  for (const [k, w] of Object.entries(lab.conns)) {
    const [s, plug] = k.split(':'), so = lab.objects[s], to = lab.objects[w.obj];
    if (!inSet.has(s) || !inSet.has(w.obj)) continue;
    const kind = roleOf(so) === 'eth-cable' ? 'lan' : plug === 'ac' || roleOf(so) === 'power' ? 'power' : roleOf(so) === 'sensor' ? 'gpio' : plug === 'hdmi' ? 'video' : so.type === 'microsd' ? 'sd' : 'usb';
    if (kind === 'lan' || roleOf(so) === 'serial-cable') {
      if (seenLan.has(s)) continue;
      seenLan.add(s);
      const o2 = lab.conns[`${s}:${plug === 'a' ? 'b' : 'a'}`];
      if (o2 && inSet.has(o2.obj)) wires.push({ kind: kind === 'lan' ? 'lan' : 'usb', a: w.obj, an: label(to), ap: portName(w.port), b: o2.obj, bn: label(lab.objects[o2.obj]), bp: portName(o2.port), via: label(so) });
      continue;
    }
    wires.push({ kind, a: s, an: label(so), ap: plug === 'ac' ? '전원 코드' : '', b: w.obj, bn: label(to), bp: portName(w.port) });
  }
  const pins = mods.map(o => ({
    id: o.id, part: label(o), board: label(lab.objects[lab.conns[`${o.id}:lead`].obj]),
    rows: (PINS[PERIPHERALS[o.type].kind] || []).map(([n, t]) => {
      if (Array.isArray(t)) return { pin: n, to: t[0], at: t[1], color: t[2] };
      const num = t === 'SIG' ? o.props.pin : t === 'TRIG' ? o.props.pins?.trig : o.props.pins?.echo;
      return { pin: n, to: t === 'ECHO' ? 'GPIO (저항으로 낮춰서)' : 'GPIO', at: `${num}번`, color: t === 'ECHO' ? '#8b5cf6' : '#17a34a', key: true };
    }),
  }));

  // Order of work.
  const types = [...new Set(c.boards.map(b => lab.objects[b].type))], steps = [], step = (t, d, warn) => steps.push({ t, d, warn });
  const uses = k => wires.some(w => w.kind === k), names = f => [...new Set(objs.filter(f).map(label))].join(', ');
  step('OS를 microSD에 써 넣기', types.map(t => (t === 'jetson-nano' ? 'Jetson Nano: NVIDIA가 배포하는 Jetson Nano용 SD 카드 이미지를 받습니다.' : 'RDK X5: D-Robotics가 배포하는 RDK OS 이미지를 받습니다.')).join(' ') + ' PC에서 balenaEtcher로 카드에 쓰고, 보드의 microSD 슬롯에 넣습니다.');
  if (mods.length) step('전원을 뺀 채로 센서 배선하기', `${josa(names(o => mods.includes(o)), '을', '를')} "센서 배선"의 핀 표대로 연결합니다. 핀 번호는 헤더의 1번 표시(네모난 납땜 자리)부터 셉니다.`, '전원이 켜진 채로 꽂거나 빼면 보드가 고장 날 수 있습니다.');
  if (objs.some(o => o.type === 'csi_camera')) step('CSI 카메라 끼우기', '커넥터의 잠금쇠를 들어 올리고 케이블을 끝까지 넣은 뒤 다시 누릅니다. 금속 접점의 방향을 보드 설명서와 맞춥니다.');
  if (has('piper')) step('로봇팔 고정하기', '클램프로 책상 모서리에 단단히 조이고, 팔이 닿는 범위(약 60 cm) 안을 비웁니다. 카메라는 작업 자리를 수직으로 내려다보게 세웁니다.', '처음 움직일 때는 비상 정지 방법을 먼저 확인하고, 팔 범위 밖에 섭니다.');
  if (uses('video') || uses('usb')) step('화면과 USB 장치 연결하기', [names(o => roleOf(o) === 'display') && `${josa(names(o => roleOf(o) === 'display'), '은', '는')} HDMI로`, names(o => ['usb-kbd', 'usb-mouse', 'usb-camera', 'usb-hub', 'usb-wifi', 'usb-bt', 'usb-storage', 'usb-can', 'usb-display'].includes(roleOf(o))) && `${josa(names(o => ['usb-kbd', 'usb-mouse', 'usb-camera', 'usb-hub', 'usb-wifi', 'usb-bt', 'usb-storage', 'usb-can', 'usb-display'].includes(roleOf(o))), '은', '는')} USB로`].filter(Boolean).join(', ') + ' 연결합니다.');
  if (uses('lan')) step('랜 케이블 연결하기', '연결 표대로 "딸깍" 소리가 날 때까지 꽂습니다. 포트의 불이 켜지면 연결된 것입니다.');
  step('마지막으로 전원 넣기', [types.includes('jetson-nano') && objs.some(o => o.type === 'power_barrel') && 'Jetson Nano는 배럴잭을 쓰려면 보드의 J48 핀에 점퍼 캡을 씌워야 합니다.', '어댑터를 보드와 멀티탭에 꽂고 멀티탭 스위치를 켭니다.', '보드의 전원 LED가 켜지는지 봅니다.'].filter(Boolean).join(' '));
  step('첫 부팅과 로그인', types.map(t => (t === 'jetson-nano' ? 'Jetson Nano는 처음 켤 때 화면에서 사용자 이름과 비밀번호를 정합니다.' : 'RDK X5의 기본 계정은 sunrise / sunrise 입니다. 로그인한 뒤 passwd 로 바꾸세요.')).join(' '));
  for (const s of extra.steps || []) step(String(s.t || s).slice(0, 60), String(s.d || '').slice(0, 400), s.warn && String(s.warn).slice(0, 200));

  const p = program(lab, c.boards, has);
  if (extra.code) p.run.push(...[].concat(extra.code).map(x => ({ t: String(x.t || '프로그램').slice(0, 60), code: String(x.code || x).slice(0, 2400) })));
  const cautions = ['40핀 헤더의 신호는 3.3V입니다. 5V를 신호 핀에 직접 넣지 않습니다.'].filter(() => mods.length);
  if (has('hcsr04')) cautions.push('HC-SR04의 ECHO는 5V로 나옵니다. 1kΩ과 2kΩ으로 나눠 3.3V로 낮춘 뒤 보드에 연결합니다.');
  if (has('relay')) cautions.push('릴레이에 220V 가전을 연결하는 작업은 이 가이드에 포함되지 않습니다. 저전압 부하로만 시험하세요.');
  cautions.push('전원은 항상 맨 마지막에 넣고, 배선을 바꿀 때는 먼저 끕니다.', ...(extra.cautions || []).map(x => String(x).slice(0, 200)));
  return {
    v: 1, made: new Date().toISOString(), title, sub: String(extra.sub || kit?.sub || c.sign?.props.sub || c.boards.map(b => BOARDS[lab.objects[b].type].short).join(' + ')).slice(0, 60),
    goal: String(extra.goal || kit?.goal || goalOf(first) || `${label(first)}에 ${josa(names(o => o !== first && !['bootdisk', 'power', 'power-strip', 'label'].includes(roleOf(o))) || '주변기기', '을', '를')} 연결해 씁니다.`).slice(0, 300),
    level: kit?.level || '', minutes: kit?.minutes || Math.min(180, 20 + steps.length * 5 + mods.length * 5), boards: c.boards.map(b => label(lab.objects[b])), ids: c.ids, boardIds: c.boards,
    parts: [...rows.values()], wires, pins, steps, run: p.run, check: [...p.check, ...(extra.checks || []).map(x => String(x).slice(0, 200))], trouble: [...p.trouble, ['보드가 켜지지 않는다', '어댑터의 전압·전류(5V, 4~5A)와 멀티탭 스위치, microSD가 끝까지 들어갔는지 봅니다.']], cautions,
  };
}
const goalOf = o => ({
  yolo: '웹캠에 비친 물건을 보드가 스스로 찾아 이름과 위치를 화면에 표시합니다.', circuit: '버튼과 센서의 신호를 읽어 LED·부저·릴레이를 움직이고, I2C 센서 값을 화면에 표시합니다.',
  robot: '초음파 센서로 잰 거리에 맞춰 서보 모터가 돌고, 작은 OLED 화면에 거리가 나옵니다.', piper: '카메라로 블록을 찾아 로봇팔이 집어 옮깁니다. 시연을 모아 신경망을 학습시키는 과정까지 다룹니다.',
  'net-server': '보드끼리 네트워크로 잇고, 서로 찾는지와 실제 전송 속도를 잽니다.', 'net-client': '보드끼리 네트워크로 잇고, 서로 찾는지와 실제 전송 속도를 잽니다.',
}[o.props.exp]);
