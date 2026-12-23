#!/bin/bash
# Pin-library experiment: an HC-SR04 ultrasonic sensor measures a distance, a
# servo turns in proportion to it, and an SSD1306 OLED shows the reading.
# Written the way it would be on the real board: Jetson.GPIO / Hobot.GPIO with
# BOARD pin numbers, and SMBus writes to the display at 0x3C.
# EXP_ARGS: "trig=29 echo=31 servo=33"
EXP_NAME=robot; . /run/exp-common.sh
banner "PIN LIBRARY LAB: HC-SR04 distance -> servo angle + OLED"
for kv in $EXP_ARGS; do eval "P_${kv%%=*}=${kv#*=}"; done
python3 -c 'import PIL, smbus' 2>/dev/null || apt_install python3-pil python3-smbus
# On the desktop: distance and servo angle as tiles and graphs, over a terminal with the log.
gui_standard tiles,plots "Pin library lab" && export EXP_VIEW=1
python3 -u - "${P_trig:-0}" "${P_echo:-0}" "${P_servo:-0}" <<'PY'
import sys, time, os, json
VIEW = os.environ.get('EXP_VIEW') == '1'
def publish(d):
    """What the status window on the desktop shows (guest/exp/expview.py)."""
    if not VIEW: return
    try:
        with open('/run/exp/view.json.tmp', 'w') as f: json.dump(d, f)
        os.rename('/run/exp/view.json.tmp', '/run/exp/view.json')
    except OSError: pass
try:
    import Jetson.GPIO as GPIO
except ImportError:
    import Hobot.GPIO as GPIO
TRIG, ECHO, SERVO = [int(x) for x in sys.argv[1:4]]

def tty(s):
    if not VIEW:
        with open('/dev/tty1', 'w') as t: t.write(s)
    with open('/var/log/boardlab-exp.log', 'a') as f: f.write(s.replace('\r', '\n').replace('\033[K', ''))

GPIO.setmode(GPIO.BOARD)
GPIO.setwarnings(False)
if TRIG and ECHO:
    GPIO.setup(TRIG, GPIO.OUT, initial=GPIO.LOW)
    GPIO.setup(ECHO, GPIO.IN)
pwm = None
if SERVO:
    GPIO.setup(SERVO, GPIO.OUT)
    pwm = GPIO.PWM(SERVO, 50)          # 50 Hz servo signal
    pwm.start(7.5)

def distance_cm():
    """Standard HC-SR04 read: 10 us trigger pulse, then time how long ECHO stays high."""
    GPIO.output(TRIG, GPIO.HIGH); time.sleep(0.00001); GPIO.output(TRIG, GPIO.LOW)
    t0 = time.time(); start = end = t0
    while GPIO.input(ECHO) == 0:
        start = time.time()
        if start - t0 > 0.1: return None
    while GPIO.input(ECHO) == 1:
        end = time.time()
        if end - start > 0.1: break
    if end <= start: return None                 # the pulse was over before it could be timed
    return (end - start) * 34300 / 2

# --- SSD1306 over SMBus -------------------------------------------------------
oled = None
try:
    import smbus
    bus = smbus.SMBus(1)
    def cmd(*c):
        for b in c: bus.write_byte_data(0x3C, 0x00, b)
    cmd(0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40, 0x8D, 0x14, 0x20, 0x00, 0xA1, 0xC8, 0xDA, 0x12, 0x81, 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0xAF)
    oled = bus
except Exception as e:
    tty('OLED not found (%s)\n' % e)

def show(lines, bar):
    """Draw text lines and a bar (0..1) and send the 128x64 picture to the display."""
    from PIL import Image, ImageDraw
    img = Image.new('1', (128, 64), 0)
    d = ImageDraw.Draw(img)
    for i, l in enumerate(lines): d.text((2, 2 + i * 14), l, fill=1)
    d.rectangle((2, 50, 125, 61), outline=1)
    d.rectangle((4, 52, 4 + int(119 * max(0, min(1, bar))), 59), fill=1)
    px = img.load()
    buf = [sum((1 << b) for b in range(8) if px[x, page * 8 + b]) for page in range(8) for x in range(128)]
    cmd(0x21, 0, 127, 0x22, 0, 7)
    for i in range(0, 1024, 32): oled.write_i2c_block_data(0x3C, 0x40, buf[i:i + 32])

shown = None      # did the last picture reach the display?
while True:
    d = distance_cm() if TRIG and ECHO else None
    angle = None
    if d is not None and pwm:
        angle = max(0.0, min(180.0, (d - 5) / 95.0 * 180.0))        # 5 cm -> 0 deg, 100 cm -> 180 deg
        pwm.ChangeDutyCycle(2.5 + angle / 180.0 * 10.0)              # 0.5 ms .. 2.5 ms pulse
    publish({'title': '핀 라이브러리 실험  ·  %s' % GPIO.__name__, 'sub': 'HC-SR04로 잰 거리(5~100 cm)에 비례해 서보가 0~180°로 돌고, OLED에 값을 그립니다. 핀 번호는 BOARD 방식입니다.',
             'tiles': [['HC-SR04 거리 (TRIG %d, ECHO %d)' % (TRIG, ECHO), '%.1f cm' % d if d is not None else '응답 없음', '' if d is not None else 'bad'],
                       ['SG90 서보 (핀 %d, 50 Hz)' % SERVO, '%.0f °' % angle if angle is not None else '-', 'on' if angle is not None else 'off'],
                       ['PWM 듀티', '%.1f %%' % (2.5 + angle / 180.0 * 10.0) if angle is not None else '-', ''],
                       ['OLED SSD1306 (I2C 0x3C)', '없음' if not oled else '표시 중' if shown is None else shown, 'ok' if oled and shown is None else 'bad']],
             'series': dict(([('거리 (cm)', round(d, 1))] if d is not None else []) + ([('서보 각도 (°)', round(angle, 1))] if angle is not None else []))})
    tty('\r\033[KHC-SR04 %s | servo %s' % ('%.1f cm' % d if d is not None else 'no echo', '%.0f deg' % angle if angle is not None else 'n/a'))
    if oled:
        try: show(['Distance', '%.1f cm' % d if d is not None else '-- cm', 'Servo %.0f deg' % angle if angle is not None else ''], (d or 0) / 100.0); shown = None
        except Exception as e: shown = '그리기 오류'; tty(' (OLED: %s)' % e)
    time.sleep(0.5)
PY
