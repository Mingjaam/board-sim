#!/bin/bash
# Circuit experiment on the 40-pin header:
#   button (input)  -> LED and buzzer follow it
#   PIR sensor      -> relay switches while motion is seen
#   BME280 / MPU6050 over I2C -> read and shown every second
# Which GPIO line is which comes from the lab (EXP_ARGS: "led=0 buzzer=2 ...").
EXP_NAME=circuit; . /run/exp-common.sh
need gpioset gpiod || { say "could not install gpiod"; exit 1; }
banner "CIRCUIT LAB: button -> LED + buzzer, PIR -> relay, I2C sensors"
for kv in $EXP_ARGS; do eval "L_${kv%%=*}=${kv#*=}"; done
# On the desktop: a status window (each module as a tile, sensor values as graphs) over a terminal with the log.
gui_standard tiles,plots "Circuit lab" && export EXP_VIEW=1
python3 - "$L_led" "$L_buzzer" "$L_relay" "$L_button" "$L_pir" <<'PY'
import sys, time, subprocess, struct, os, json
VIEW = os.environ.get('EXP_VIEW') == '1'
def publish(d):
    """What the status window on the desktop shows (guest/exp/expview.py)."""
    if not VIEW: return
    try:
        with open('/run/exp/view.json.tmp', 'w') as f: json.dump(d, f)
        os.rename('/run/exp/view.json.tmp', '/run/exp/view.json')
    except OSError: pass
led, buzzer, relay, button, pir = [int(x) if x not in ('', 'None') else None for x in (sys.argv[1:] + [''] * 5)[:5]]
def chip():
    for l in subprocess.check_output(['gpiodetect']).decode().splitlines():
        if 'mcp23008' in l: return l.split()[0]
def out(s):
    if not VIEW:
        with open('/dev/tty1', 'w') as t: t.write(s)
    with open('/var/log/boardlab-exp.log', 'a') as f: f.write(s.replace('\r', '\n').replace('\033[K', ''))
def get(c, n): return int(subprocess.check_output(['gpioget', c, str(n)]).strip() or 0) if n is not None else 0
def put(c, n, v):
    if n is not None: subprocess.call(['gpioset', c, '%d=%d' % (n, v)])
def reg(bus, addr, r, n):
    # the simulated bus speaks SMBus only, so read byte by byte
    try: return bytes(int(subprocess.check_output(['i2cget', '-y', '1', hex(addr), hex(r + i), 'b'], stderr=subprocess.DEVNULL), 16) for i in range(n))
    except Exception: return None
def bme(bus):
    cal = reg(bus, 0x76, 0x88, 6); raw = reg(bus, 0x76, 0xFA, 3)
    if not cal or not raw: return None
    t1, t2, t3 = struct.unpack('<Hhh', cal); adc = (raw[0] << 12) | (raw[1] << 4) | (raw[2] >> 4)
    v1 = (adc / 16384.0 - t1 / 1024.0) * t2; v2 = ((adc / 131072.0 - t1 / 8192.0) ** 2) * t3
    return (v1 + v2) / 5120.0
def tilt(bus):
    raw = reg(bus, 0x68, 0x3B, 6)
    if not raw: return None
    import math
    ax, ay, az = struct.unpack('>hhh', raw)
    return math.degrees(math.atan2(ax, az))
c = None
while not c: c = chip(); time.sleep(1)
bus = 1 if os.path.exists('/dev/i2c-1') else None
n = 0; last = (None, None)
while True:
    b, m = get(c, button), get(c, pir)
    if (b, m) != last:
        put(c, led, b); put(c, buzzer, b); put(c, relay, m); last = (b, m)
    n += 1
    if n % 5 == 0:
        t = bme(bus) if bus is not None else None; a = tilt(bus) if bus is not None else None
        publish({'title': '회로 실험  ·  40핀 헤더', 'sub': '버튼을 누르면 LED와 부저가 켜지고, PIR이 움직임을 보면 릴레이가 붙습니다. I2C 센서 값은 1초마다 읽습니다.',
                 'tiles': [['버튼 (입력, 줄 %s)' % button, '눌림' if b else '뗌', 'on' if b else 'off'], ['LED (출력, 줄 %s)' % led, '켜짐' if b else '꺼짐', 'on' if b else 'off'],
                           ['부저 (출력, 줄 %s)' % buzzer, '울림' if b else '조용', 'warn' if b else 'off'], ['PIR 동작 감지 (입력, 줄 %s)' % pir, '움직임' if m else '없음', 'on' if m else 'off'],
                           ['릴레이 (출력, 줄 %s)' % relay, '붙음' if m else '떨어짐', 'on' if m else 'off'],
                           ['BME280 온도 (I2C 0x76)', '%.1f °C' % t if t is not None else '없음', '' if t is not None else 'bad'],
                           ['MPU6050 기울기 (I2C 0x68)', '%.0f °' % a if a is not None else '없음', '' if a is not None else 'bad']],
                 'series': dict(([('온도 (°C)', round(t, 2))] if t is not None else []) + ([('기울기 (°)', round(a, 1))] if a is not None else []) + [('버튼', b), ('PIR', m)])})
        out('\r\033[KBUTTON %s  LED+BUZZER %s | PIR %s  RELAY %s | BME280 %s | MPU6050 tilt %s' % (
            'DOWN' if b else 'up  ', 'ON ' if b else 'off', 'MOTION' if m else 'quiet ', 'ON ' if m else 'off',
            '%.1f C' % t if t is not None else 'n/a', '%.0f deg' % a if a is not None else 'n/a'))
    time.sleep(0.2)
PY
