#!/usr/bin/env python3
"""boardsim guest agent. Runs inside each board's OS and talks to the lab
server over a virtio-serial port (no network needed). Works on Python 3.6+.

Sends one JSON line every few seconds with what the board currently looks like
from the inside (addresses, load, memory), and executes simple requests.
"""
import base64, collections, ctypes, fcntl, glob, json, math, os, random, re, select, socket, struct, subprocess, sys, threading, time

PORT = '/dev/virtio-ports/boardsim.agent'


def sh(cmd):
    try:
        return subprocess.check_output(cmd, shell=True, stderr=subprocess.DEVNULL, timeout=5).decode(errors='replace')
    except Exception:
        return ''


def info():
    ifaces = {}
    for line in sh('ip -o -4 addr show').splitlines():
        p = line.split()
        if len(p) > 3 and p[1] != 'lo':
            ifaces.setdefault(p[1], []).append(p[3])
    links = {}
    for line in sh('ip -o link show').splitlines():
        p = line.split()
        if len(p) > 2 and p[1].rstrip(':') != 'lo':
            links[p[1].rstrip(':')] = 'LOWER_UP' in p[2]
    mem = {}
    with open('/proc/meminfo') as f:
        for line in f:
            k, v = line.split(':')
            mem[k] = int(v.split()[0])
    with open('/proc/loadavg') as f:
        load = float(f.read().split()[0])
    with open('/proc/stat') as f:
        cpu = [int(x) for x in f.readline().split()[1:8]]
    return {
        't': 'info', 'hostname': socket.gethostname(), 'ifaces': ifaces, 'links': links,
        'load': load, 'cpu': cpu, 'ncpu': os.cpu_count(),
        'memTotalMB': mem.get('MemTotal', 0) // 1024, 'memAvailMB': mem.get('MemAvailable', 0) // 1024,
        'usb': [l.split(' ', 6)[-1] for l in sh('lsusb').splitlines() if 'root hub' not in l],
        'uptime': float(open('/proc/uptime').read().split()[0]),
        'cfgv': CFG.get('v', 0), 'wifi': wifi_status(), 'bt': bt_status(), 'i2c': list(HW.get('addrs', [])),
        'gui': gui_status(), 'guiAvailable': os.path.exists(GUI_MARK),
        'started': STARTED,
        'inet': any('sim0' not in l for l in sh('ip route show default').splitlines()),      # a way out through the bench network
        'accel': os.path.exists(ACCEL_FILE),
    }


FD = None
LOCK = threading.Lock()
STARTED = int(time.time())      # tells the lab when this agent (and whatever it had started) was restarted

# ===========================================================================
# Simulated hardware. The lab server says what is attached to this board
# ("config"); the pieces below make the matching Linux devices appear:
#   Wi-Fi      mac80211_hwsim radio wlan0 + a hidden access point per router
#   I2C parts  i2c-stub bus with the chips' registers kept up to date
#   GPIO parts an MCP23008 expander on that bus -> a real gpiochip
#   Bluetooth  /dev/vhci controller bridged to the lab's virtual radio
# ===========================================================================
CFG = {}
CFG_EVENT = threading.Event()
HW = {'wifi': None, 'addrs': (), 'bus': None, 'fd': None, 'sensors': [], 'bt': None, 'gpio': None, 'pwm': None, 'pins': None, 'oled': None}
NS = 'bsim-ap'
RUN = '/run/bsim'


LAB = '/run/boardlab'
ACCEL_FILE = LAB + '/accel'
HOST = 'http://10.0.2.2:8088/guest'


def net_guard():
    """sim0 is the lab's service link (agent files, this server). It is not the
    board's internet: that has to come through the bench network (router + uplink)."""
    # The OS's background updater would hold the package lock for a long time on an emulated board.
    run('systemctl disable --now apt-daily.timer apt-daily-upgrade.timer unattended-upgrades 2>/dev/null')
    for ipt in ('iptables', 'ip6tables'):
        rule = '-o sim0 %s -j REJECT' % ('! -d 10.0.2.0/24' if ipt == 'iptables' else '')
        run('%s -C OUTPUT %s 2>/dev/null || %s -I OUTPUT %s' % (ipt, rule, ipt, rule))


def install_gpio_lib():
    """Jetson.GPIO / Hobot.GPIO / RPi.GPIO with the real header pin numbers (see boardlab_gpio.py)."""
    d = '/usr/local/lib/python3.%d/dist-packages' % sys.version_info[1]
    run('mkdir -p %s %s/pwm && curl -fsS --max-time 10 %s/boardlab_gpio.py -o %s/boardlab_gpio.py' % (d, LAB, HOST, d))
    for pkg in ('Jetson', 'Hobot', 'RPi'):
        if os.path.exists('%s/%s/GPIO.py' % (d, pkg)) or run("python3 -c 'import %s.GPIO'" % pkg) == 0:
            continue                                   # the vendor's own package is installed: leave it
        os.makedirs('%s/%s' % (d, pkg), exist_ok=True)
        open('%s/%s/__init__.py' % (d, pkg), 'w').close()
        with open('%s/%s/GPIO.py' % (d, pkg), 'w') as f:
            f.write('from boardlab_gpio import *\nfrom boardlab_gpio import PWM\n')


def yolo_refresh():
    """Keep the YOLO demo's code on this SD card in step with the lab's copy (the model file stays)."""
    d = '/opt/boardlab/yolo'
    if os.path.isdir(d):
        for f in ('yolo_common.py', 'yolo_cam.py', 'yolo_bench.py'):
            run('curl -fsS --max-time 10 %s/yolo/%s -o %s/.%s && mv %s/.%s %s/%s' % (HOST, f, d, f, d, f, d, f))


def accel_apply(a):
    """Inference accelerator (the board's GPU / BPU): the lab runs the network on the host instead."""
    os.makedirs(LAB, exist_ok=True)
    if a:
        with open(ACCEL_FILE, 'w') as f:
            json.dump({'url': 'http://10.0.2.2:%d' % a['port'], 'name': a.get('name', 'accelerator')}, f)
    elif os.path.exists(ACCEL_FILE):
        os.remove(ACCEL_FILE)


def run(cmd, timeout=30):
    try:
        return subprocess.call(cmd, shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=timeout)
    except Exception:
        return -1


def hide_backhaul():
    """The radio backhaul NIC is plumbing, not a board feature: keep it out of sight."""
    run('mkdir -p %s; ip netns add %s' % (RUN, NS))
    for p in glob.glob('/sys/bus/pci/devices/0000:00:08.0/virtio*/net/*'):
        n = os.path.basename(p)
        run('ip link set %s down; ip link set %s netns %s; ip -n %s link set %s name bh0' % (n, n, NS, NS, n))
    run('ip -n %s link set lo up; ip -n %s link set bh0 up' % (NS, NS))
    run('ip -n %s link add br0 type bridge 2>/dev/null; ip -n %s link set bh0 master br0; ip -n %s link set br0 up' % (NS, NS, NS))


WIFI_CONNECT = r"""#!/bin/sh
# wifi-connect SSID [PASSWORD]   join a Wi-Fi network on wlan0 and get an address
if [ -z "$1" ]; then
  echo "usage: wifi-connect SSID [PASSWORD]"; echo "networks in range:"
  ip link set wlan0 up; iw dev wlan0 scan | grep 'SSID:' | sed 's/^\s*SSID: /  /'; exit 1
fi
pkill -f 'wpa_supplicant.*wlan0' 2>/dev/null; dhclient -r wlan0 2>/dev/null; sleep 0.5
ip link set wlan0 up
if [ -n "$2" ]; then wpa_passphrase "$1" "$2" > /run/wifi-wlan0.conf || { cat /run/wifi-wlan0.conf; exit 1; }
else printf 'network={\n ssid="%s"\n key_mgmt=NONE\n}\n' "$1" > /run/wifi-wlan0.conf; fi
wpa_supplicant -B -i wlan0 -C /run/wpa_supplicant -c /run/wifi-wlan0.conf >/dev/null || exit 1
for i in $(seq 25); do wpa_cli -i wlan0 status 2>/dev/null | grep -q 'wpa_state=COMPLETED' && break; sleep 1; done
wpa_cli -i wlan0 status 2>/dev/null | grep -q 'wpa_state=COMPLETED' || { echo "connection failed (check SSID and password)"; pkill -f 'wpa_supplicant.*wlan0'; exit 2; }
dhclient wlan0 2>/dev/null
iw dev wlan0 link | head -3; ip -4 -o addr show wlan0 | awk '{print "address: " $4}'
"""


def wifi_apply(w):
    key = json.dumps(w, sort_keys=True) if w else ''
    if key == HW['wifi']:
        return
    HW['wifi'] = key
    run('ip netns pids %s | xargs -r kill; sleep 0.3' % NS)
    if not w:
        run("pkill -f 'wpa_supplicant.*wlan0'; dhclient -r wlan0; rmmod mac80211_hwsim")
        return
    if not os.path.isdir('/sys/module/mac80211_hwsim'):
        run('modprobe mac80211_hwsim radios=2')
        time.sleep(1.5)
        phys = sorted(os.listdir('/sys/class/ieee80211'))
        if len(phys) < 2:
            return
        sta = os.listdir('/sys/class/ieee80211/%s/device/net' % phys[0])[0]
        run('ip link set %s down; ip link set %s name wlan0; ip link set wlan0 address %s' % (sta, sta, w['mac']))
        ap = os.listdir('/sys/class/ieee80211/%s/device/net' % phys[1])[0]
        run("ip netns exec %s sleep 4 & sleep 0.4; iw phy %s set netns $(ip netns pids %s | head -1)" % (NS, phys[1], NS))
        run('ip -n %s link set %s name ap0' % (NS, ap))
    with open('/usr/local/bin/wifi-connect', 'w') as f:
        f.write(WIFI_CONNECT)
    os.chmod('/usr/local/bin/wifi-connect', 0o755)
    if not w.get('aps'):
        return
    conf = ['driver=nl80211', 'ctrl_interface=%s/hostapd' % RUN, 'hw_mode=g', 'channel=6']
    for i, ap in enumerate(w['aps']):
        conf += ['interface=ap0' if i == 0 else 'bss=ap0_%d' % i, 'bssid=02:00:00:00:01:%02x' % i, 'bridge=br0', 'ssid=%s' % ap['ssid']]
        if ap.get('psk'):
            conf += ['wpa=2', 'wpa_key_mgmt=WPA-PSK', 'rsn_pairwise=CCMP', 'wpa_passphrase=%s' % ap['psk']]
    with open(RUN + '/hostapd.conf', 'w') as f:
        f.write('\n'.join(conf) + '\n')
    run('ip netns exec %s hostapd -B %s/hostapd.conf' % (NS, RUN))


def wifi_status():
    if not HW['wifi']:
        return None
    out = sh('iw dev wlan0 link')
    ssid = None
    for line in out.splitlines():
        if line.strip().startswith('SSID:'):
            ssid = line.split(':', 1)[1].strip()
    return {'ssid': ssid}


# ------------------------------------------------------------------ I2C
I2C_SLAVE_FORCE, I2C_SMBUS = 0x0706, 0x0720


class _Data(ctypes.Union):
    _fields_ = [('byte', ctypes.c_uint8), ('word', ctypes.c_uint16), ('block', ctypes.c_uint8 * 34)]


class _Msg(ctypes.Structure):
    _fields_ = [('rw', ctypes.c_uint8), ('command', ctypes.c_uint8), ('size', ctypes.c_uint32), ('data', ctypes.POINTER(_Data))]


def i2c_rw(addr, reg, val=None):
    fd = HW['fd']
    fcntl.ioctl(fd, I2C_SLAVE_FORCE, addr)
    d = _Data()
    if val is not None:
        d.byte = val & 0xff
    fcntl.ioctl(fd, I2C_SMBUS, _Msg(0 if val is not None else 1, reg, 2, ctypes.pointer(d)))
    return d.byte


def i2c_put(addr, reg, data):
    for i, b in enumerate(data):
        i2c_rw(addr, reg + i, b)


# BME280: calibration constants, the datasheet's compensation formulas, and
# their inverse (bisection), so user code that reads the raw registers and
# compensates them gets the temperature, pressure and humidity set in the lab.
BME = dict(T1=27504, T2=26435, T3=-1000, P1=36477, P2=-10685, P3=3024, P4=2855, P5=140, P6=-7, P7=15500, P8=-14600, P9=6000, H1=75, H2=370, H3=0, H4=313, H5=50, H6=30)


def bme_t(adc):
    c = BME
    v1 = (adc / 16384.0 - c['T1'] / 1024.0) * c['T2']
    v2 = (adc / 131072.0 - c['T1'] / 8192.0) ** 2 * c['T3']
    return v1 + v2


def bme_p(adc, tf):
    c = BME
    v1 = tf / 2.0 - 64000.0
    v2 = v1 * v1 * c['P6'] / 32768.0
    v2 = v2 + v1 * c['P5'] * 2.0
    v2 = v2 / 4.0 + c['P4'] * 65536.0
    v1 = (c['P3'] * v1 * v1 / 524288.0 + c['P2'] * v1) / 524288.0
    v1 = (1.0 + v1 / 32768.0) * c['P1']
    p = 1048576.0 - adc
    p = (p - v2 / 4096.0) * 6250.0 / v1
    v1 = c['P9'] * p * p / 2147483648.0
    v2 = p * c['P8'] / 32768.0
    return p + (v1 + v2 + c['P7']) / 16.0


def bme_h(adc, tf):
    c = BME
    h = tf - 76800.0
    h = (adc - (c['H4'] * 64.0 + c['H5'] / 16384.0 * h)) * (c['H2'] / 65536.0 * (1.0 + c['H6'] / 67108864.0 * h * (1.0 + c['H3'] / 67108864.0 * h)))
    return h * (1.0 - c['H1'] * h / 524288.0)


def bisect(fn, target, hi, rising=True):
    lo = 0
    while lo < hi:
        mid = (lo + hi) // 2
        if (fn(mid) < target) == rising:
            lo = mid + 1
        else:
            hi = mid
    return lo


def bme_init(addr):
    c = BME
    i2c_rw(addr, 0xD0, 0x60)
    i2c_put(addr, 0x88, struct.pack('<HhhHhhhhhhhh', c['T1'], c['T2'], c['T3'], c['P1'], c['P2'], c['P3'], c['P4'], c['P5'], c['P6'], c['P7'], c['P8'], c['P9']))
    i2c_rw(addr, 0xA1, c['H1'])
    i2c_put(addr, 0xE1, struct.pack('<hB', c['H2'], c['H3']) + bytes([c['H4'] >> 4, (c['H4'] & 15) | ((c['H5'] & 15) << 4), c['H5'] >> 4, c['H6'] & 0xff]))


def bme_update(addr, v):
    t = v.get('temp', 24.5) + random.uniform(-0.03, 0.03)
    at = bisect(bme_t, t * 5120.0, 1 << 20)
    tf = bme_t(at)
    ap = bisect(lambda a: bme_p(a, tf), (v.get('pres', 1013.2) + random.uniform(-0.03, 0.03)) * 100.0, 1 << 20, rising=False)
    ah = min(65535, bisect(lambda a: bme_h(a, tf), v.get('hum', 45.0) + random.uniform(-0.1, 0.1), 1 << 16))
    i2c_put(addr, 0xF7, [ap >> 12, (ap >> 4) & 255, (ap & 15) << 4, at >> 12, (at >> 4) & 255, (at & 15) << 4, ah >> 8, ah & 255])


def mpu_update(addr, v):
    tilt = math.radians(v.get('tilt', 0.0))
    n = lambda k: int(random.uniform(-k, k))
    vals = [int(16384 * math.sin(tilt)) + n(60), n(60), int(16384 * math.cos(tilt)) + n(60), int((v.get('temp', 26.0) - 36.53) * 340), n(25), n(25), n(25)]
    i2c_put(addr, 0x3B, struct.pack('>7h', *[max(-32768, min(32767, x)) for x in vals]))


def stub_bus():
    for d in glob.glob('/sys/bus/i2c/devices/i2c-*'):
        try:
            if 'stub' in open(d + '/name').read().lower():
                return int(d.rsplit('-', 1)[1])
        except Exception:
            pass
    return None


def gpio_base():
    for d in glob.glob('/sys/class/gpio/gpiochip*'):
        try:
            if 'mcp23008' in open(d + '/label').read():
                return int(open(d + '/base').read())
        except Exception:
            pass
    return None


def write_pins(lst):
    """Tell the GPIO library what is wired to which header pin."""
    pins = {'lines': {}, 'base': gpio_base(), 'sonar': [], 'servo': []}
    for s in lst:
        if s.get('pin') is not None and s.get('line') is not None:
            pins['lines'][str(s['pin'])] = s['line']
        if s.get('part') == 'hcsr04' and s.get('pins'):
            pins['sonar'].append({'trig': s['pins'].get('trig'), 'echo': s['pins'].get('echo'), 'dist': s.get('v', {}).get('dist', 100.0)})
        if s.get('part') == 'servo_sg90' and s.get('pin') is not None:
            pins['servo'].append({'pin': s['pin'], 'id': s['id']})
    key = json.dumps(pins, sort_keys=True)
    if key == HW['pins']:
        return
    HW['pins'] = key
    os.makedirs(LAB, exist_ok=True)
    with open(LAB + '/pins.json.tmp', 'w') as f:
        f.write(key)
    os.rename(LAB + '/pins.json.tmp', LAB + '/pins.json')


# SSD1306 OLED: the bus stub only remembers register values, so the display's
# command/data stream is followed through the kernel's I2C trace events instead,
# and the resulting picture (128x64, one bit per pixel) is sent to the lab.
OLED_ARGS = {0x81: 1, 0xA8: 1, 0xD3: 1, 0xD5: 1, 0xD9: 1, 0xDA: 1, 0xDB: 1, 0x8D: 1, 0x20: 1, 0x21: 2, 0x22: 2, 0xA3: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2A: 5}


class Oled(object):
    def __init__(self):
        self.fb = bytearray(1024)
        self.on, self.mode, self.col, self.page = False, 0, 0, 0
        self.c0, self.c1, self.p0, self.p1 = 0, 127, 0, 7
        self.cmd, self.args, self.sent, self.dirty = None, [], None, False

    def command(self, b):
        if self.cmd is not None:
            self.args.append(b)
            if len(self.args) < OLED_ARGS[self.cmd]:
                return
            c, a = self.cmd, self.args
            self.cmd, self.args = None, []
            if c == 0x20:
                self.mode = a[0] & 3
            elif c == 0x21:
                self.c0, self.c1, self.col = a[0] & 127, a[1] & 127, a[0] & 127
            elif c == 0x22:
                self.p0, self.p1, self.page = a[0] & 7, a[1] & 7, a[0] & 7
            return
        if b in OLED_ARGS:
            self.cmd = b
        elif b in (0xAE, 0xAF):
            self.on = b == 0xAF
            self.dirty = True
        elif 0xB0 <= b <= 0xB7:
            self.page = b & 7
        elif b <= 0x0F:
            self.col = (self.col & 0xF0) | b
        elif 0x10 <= b <= 0x1F:
            self.col = (self.col & 0x0F) | ((b & 7) << 4)

    def data(self, b):
        self.fb[self.page * 128 + (self.col & 127)] = b
        self.dirty = True
        self.col += 1
        if self.mode == 2:                       # page addressing: stay on the page
            self.col &= 127
        elif self.col > self.c1:
            self.col = self.c0
            self.page = self.p0 if self.page >= self.p1 else self.page + 1


def oled_worker(stop):
    t = '/sys/kernel/debug/tracing/instances/boardlab'
    run('mount -t debugfs none /sys/kernel/debug 2>/dev/null; mkdir -p %s' % t)
    run("echo 'addr == 0x3c' > %s/events/smbus/smbus_write/filter; echo 1 > %s/events/smbus/smbus_write/enable" % (t, t))
    o = Oled()
    pat = re.compile(r'c=([0-9a-f]+) (\S+) l=(\d+) \[([0-9a-f-]*)\]')
    last = 0
    try:
        fd = os.open(t + '/trace_pipe', os.O_RDONLY | os.O_NONBLOCK)
    except OSError:
        return
    buf = b''
    while not stop.is_set():
        r, _, _ = select.select([fd], [], [], 0.2)
        if r:
            try:
                buf += os.read(fd, 65536)
            except OSError:
                pass
            while b'\n' in buf:
                line, buf = buf.split(b'\n', 1)
                m = pat.search(line.decode(errors='replace'))
                if not m:
                    continue
                data = [int(x, 16) for x in m.group(4).split('-') if x]
                if 'BLOCK' in m.group(2):
                    data = data[1:]                  # first byte is the length
                for b in data:
                    (o.command if int(m.group(1), 16) == 0x00 else o.data)(b)
        if o.dirty and time.time() - last > 0.2:
            o.dirty, last = False, time.time()
            fb = bytes(o.fb) if o.on else bytes(1024)
            if fb != o.sent:
                o.sent = fb
                send({'t': 'oled', 'fb': base64.b64encode(fb).decode()})
    os.close(fd)
    run('echo 0 > %s/events/smbus/smbus_write/enable' % t)


def oled_apply(on):
    cur = HW['oled']
    if bool(cur) == bool(on):
        return
    if cur:
        cur[0].set()
        HW['oled'] = None
    else:
        stop = threading.Event()
        threading.Thread(target=oled_worker, args=(stop,), daemon=True).start()
        HW['oled'] = (stop,)


def sensors_apply(lst):
    try:
        _sensors_apply(lst)
    finally:
        write_pins(lst)
        oled_apply(0x3c in HW['addrs'])


def _sensors_apply(lst):
    addrs = set()
    for s in lst:
        if s.get('addr'):
            addrs.add(s['addr'])
        if s['kind'] in ('led', 'button'):
            addrs.add(0x20)
    addrs = tuple(sorted(addrs))
    HW['sensors'] = lst
    if addrs == HW['addrs']:
        return
    # The set of chips on the bus changed: rebuild the bus.
    if HW['fd'] is not None:
        os.close(HW['fd'])
        HW['fd'] = None
    if HW['bus'] is not None:
        run('echo 0x20 > /sys/bus/i2c/devices/i2c-%d/delete_device' % HW['bus'])
    run('rmmod i2c-stub')
    HW['addrs'], HW['bus'], HW['gpio'] = (), None, None
    if not addrs:
        return
    run('modprobe i2c-dev; modprobe i2c-stub chip_addr=%s' % ','.join('0x%02x' % a for a in addrs))
    for _ in range(20):
        bus = stub_bus()
        if bus is not None and os.path.exists('/dev/i2c-%d' % bus):
            break
        time.sleep(0.2)
    else:
        return
    HW['bus'] = bus
    HW['fd'] = os.open('/dev/i2c-%d' % bus, os.O_RDWR)
    # Vendor examples use bus 1 on the 40-pin header.
    if bus != 1 and not os.path.exists('/dev/i2c-1'):
        run('ln -s /dev/i2c-%d /dev/i2c-1' % bus)
    if 0x76 in addrs:
        bme_init(0x76)
    if 0x68 in addrs:
        i2c_rw(0x68, 0x75, 0x68)
        i2c_rw(0x68, 0x6B, 0x40)
    if 0x20 in addrs:
        i2c_rw(0x20, 0x00, 0xff)          # IODIR: all inputs after reset
        run('modprobe pinctrl-mcp23s08; modprobe pinctrl-mcp23s08_i2c; echo mcp23008 0x20 > /sys/bus/i2c/devices/i2c-%d/new_device' % bus)
    HW['addrs'] = addrs


def hw_tick(n):
    try:
        if HW['fd'] is not None and 0x20 in HW['addrs']:
            iodir, olat = i2c_rw(0x20, 0x00), i2c_rw(0x20, 0x0A)
            btn = 0
            for s in HW['sensors']:
                if s['kind'] == 'button' and s.get('down') and s.get('line') is not None:
                    btn |= 1 << s['line']
            i2c_rw(0x20, 0x09, (olat & ~iodir & 0xff) | (btn & iodir))
            g = (olat & ~iodir & 0xff, iodir)
            if g != HW['gpio']:
                HW['gpio'] = g
                send({'t': 'gpio', 'out': g[0], 'dir': g[1]})
        if n % 2 == 0:
            # Duty cycles the GPIO library reports for PWM pins (servos).
            pwm = {}
            for f in glob.glob(LAB + '/pwm/[0-9]*'):
                try:
                    freq, dc = open(f).read().split()
                    pwm[os.path.basename(f)] = [float(freq), float(dc)]
                except Exception:
                    pass
            if pwm != HW['pwm']:
                HW['pwm'] = pwm
                send({'t': 'pwm', 'pins': pwm})
        if n % 4 == 0 and HW['fd'] is not None:
            for s in HW['sensors']:
                if s['kind'] == 'bme280':
                    bme_update(s['addr'], s.get('v', {}))
                elif s['kind'] == 'mpu6050':
                    mpu_update(s['addr'], s.get('v', {}))
    except Exception:
        pass


HW_LOCK = threading.Lock()


def hw_worker():
    n = 0
    while True:
        time.sleep(0.12)
        n += 1
        with HW_LOCK:
            hw_tick(n)


# ------------------------------------------------------------- Bluetooth
def h4_len(buf):
    """Length of the first complete H4 packet in buf, or 0."""
    if len(buf) < 4:
        return 0
    t = buf[0]
    if t == 1:
        n = 4 + buf[3]
    elif t == 2:
        n = 5 + (buf[3] | (buf[4] << 8)) if len(buf) >= 5 else 0
    elif t == 3:
        n = 4 + buf[3]
    elif t == 4:
        n = 3 + buf[2]
    elif t == 5:
        n = 5 + ((buf[3] | (buf[4] << 8)) & 0x3fff) if len(buf) >= 5 else 0
    else:
        return -1
    return n if n and len(buf) >= n else 0


def bt_bridge(cfg, stop):
    """Controller side of hci0: every HCI packet goes to the lab's virtual radio and back."""
    while not stop.is_set():
        vh = sock = None
        try:
            sock = socket.create_connection(('10.0.2.2', cfg['port']), timeout=5)
            sock.settimeout(None)
            sock.sendall(('ADDR %s\n' % cfg['addr']).encode())
            run('modprobe hci_vhci')
            vh = os.open('/dev/vhci', os.O_RDWR)
            buf = b''
            while not stop.is_set():
                r, _, _ = select.select([vh, sock], [], [], 1.0)
                if vh in r:
                    pkt = os.read(vh, 4096)
                    if pkt and pkt[0] != 0xff:          # 0xff: vendor packet announcing the hci index
                        sock.sendall(pkt)
                if sock in r:
                    data = sock.recv(4096)
                    if not data:
                        break
                    buf += data
                    while True:
                        n = h4_len(buf)
                        if n < 0:
                            buf = b''
                        if n <= 0:
                            break
                        os.write(vh, buf[:n])
                        buf = buf[n:]
        except Exception:
            pass
        finally:
            if vh is not None:
                os.close(vh)               # closing /dev/vhci removes hci0
            if sock is not None:
                sock.close()
        stop.wait(3)


def bt_apply(b):
    key = json.dumps(b, sort_keys=True) if b else ''
    cur = HW['bt']
    if cur and cur[0] == key:
        return
    if cur:
        cur[1].set()
        cur[2].join(5)
    HW['bt'] = None
    if b:
        stop = threading.Event()
        t = threading.Thread(target=bt_bridge, args=(b, stop), daemon=True)
        t.start()
        HW['bt'] = (key, stop, t)


def bt_status():
    return bool(HW['bt']) and os.path.isdir('/sys/class/bluetooth/hci0')


# --- desktop GUI -----------------------------------------------------------
# guest/gui-setup.sh installs LXDE + lightdm (autologin) but leaves it disabled.
# The lab's "gui" setting starts or stops it; off means the text console.
GUI_MARK = '/opt/boardlab/gui-installed'


def gui_status():
    return sh('systemctl is-active lightdm').strip() == 'active'


def gui_apply(on):
    if on is None or not os.path.exists(GUI_MARK) or bool(on) == gui_status():
        return
    if on:
        # the text-console camera preview (camview) would keep the camera busy
        # behind the desktop, where it cannot be seen anyway
        # (not through a shell: `pkill -f` would match and kill the shell that runs it)
        subprocess.call(['pkill', '-f', 'ffmpeg .*-f fbdev'])
        subprocess.call(['systemctl', 'start', 'lightdm'], timeout=60)
    else:
        subprocess.call('systemctl stop lightdm; chvt 1', shell=True, timeout=60)


def screens_apply(n):
    """A second monitor extends the desktop to the right of the first (the second video output is Virtual-2)."""
    if not n or not os.path.exists(GUI_MARK) or not gui_status():
        return
    try:
        user = sh('id -un 1000').strip()
        xr = lambda a: subprocess.run('su %s -c "DISPLAY=:0 xrandr %s"' % (user, a), shell=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20).stdout.decode(errors='replace')
        now = xr('--query')
        if 'Virtual-1' not in now:
            return                                  # the desktop is not up yet
        on = re.search(r'Virtual-2 \w+ (primary )?\d+x\d+\+', now) is not None
        if n >= 2 and not on:
            xr('--addmode Virtual-2 1280x800')
            xr('--output Virtual-1 --primary --mode 1280x800 --pos 0x0 --output Virtual-2 --mode 1280x800 --right-of Virtual-1')
        elif n < 2 and on:
            xr('--output Virtual-2 --off')
    except Exception as e:
        send({'t': 'log', 'msg': 'screens: %r' % (e,)})


def gui_keeper():
    """The desktop may be installed, or come up, long after the lab asked for it: keep it and its monitors as asked."""
    while True:
        time.sleep(10)
        try:
            gui_apply(CFG.get('gui'))
            if CFG.get('gui'):
                screens_apply(CFG.get('screens'))
        except Exception as e:
            send({'t': 'log', 'msg': 'gui: %r' % (e,)})


# ---------------------------------------------------------------------------
# CAN: each USB-CAN adapter on the bench is a CAN interface here (can0, can1).
# They are real CAN controllers (SJA1000 on a Kvaser PCI card, emulated by
# QEMU), so `ip link set can0 up type can bitrate 1000000` is needed and
# reported exactly as with a real adapter. Each one shares its bus with a
# second controller, labcanN, where this agent stands in for the far end of the
# cable: frames a program sends go to the lab, where the robot arms on that bus
# answer; their frames come back the same way. An adapter that is not plugged
# in is unbound from its driver, so its interface does not exist.
# ---------------------------------------------------------------------------
CAN = {}                    # index -> socket on labcanN
CAN_Q = {}                  # index -> frames waiting to go out
CAN_FMT = '<IB3x8s'         # struct can_frame
CAN_USER = ['0000:00:10.0', '0000:00:12.0']      # the adapters (can0, can1)
CAN_LAB = ['0000:00:11.0', '0000:00:13.0']       # the lab's end of each bus
CAN_OK = {}                 # index -> the adapter is up at the arm's bitrate (1 Mbit/s)
CAN_READY = []
PIPER_DIR = LAB + '/piper'
KVASER = '/sys/bus/pci/drivers/kvaser_pci/'


def can_iface(addr):
    try:
        return os.listdir('/sys/bus/pci/devices/%s/net' % addr)[0]
    except (OSError, IndexError):
        return None


def can_bind(addr, on):
    bound = os.path.exists(KVASER + addr)
    if bound == on:
        return
    try:
        with open(KVASER + ('bind' if on else 'unbind'), 'w') as f:
            f.write(addr)
    except OSError:
        pass


def can_setup():
    """Once per boot: hide every adapter, name the lab's ends labcanN and bring them up."""
    if CAN_READY:
        return True
    for n in range(4):
        run('ip link del can%dlab' % n)            # virtual pairs of earlier versions
    run('modprobe can_raw; modprobe kvaser_pci')
    if not os.path.isdir(KVASER) or not os.path.exists('/sys/bus/pci/devices/' + CAN_LAB[0]):
        return False                               # this machine has no CAN cards
    for addr in CAN_USER:
        can_bind(addr, False)
    for n, addr in enumerate(CAN_LAB):
        can_bind(addr, True)
        name = can_iface(addr)
        if name and name != 'labcan%d' % n:
            run('ip link set %s down; ip link set %s name labcan%d' % (name, name, n))
        run('ip link set labcan%d down; ip link set labcan%d type can bitrate 1000000 restart-ms 100; ip link set labcan%d txqueuelen 1000; ip link set labcan%d up' % (n, n, n, n))
    CAN_READY.append(1)
    threading.Thread(target=can_watch, daemon=True).start()
    return True


def can_watch():
    """A real arm only hears a bus running at 1 Mbit/s: note whether each adapter is set up that way."""
    while True:
        for n in list(CAN):
            try:
                out = subprocess.run(['ip', '-d', 'link', 'show', 'can%d' % n], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5).stdout.decode()
            except Exception:
                out = ''
            CAN_OK[n] = 'LOWER_UP' in out and 'bitrate 1000000' in out
        time.sleep(1)


def can_reader(n, sock):
    """Collect what programs send and pass it on every 20 ms."""
    pending, last = [], time.time()
    while CAN.get(n) is sock:
        r, _, _ = select.select([sock], [], [], 0.02)
        if r:
            try:
                data = sock.recv(16)
            except OSError:
                break
            cid, dlc, payload = struct.unpack(CAN_FMT, data)
            if CAN_OK.get(n) and not cid & 0xE0000000:
                pending.append(struct.pack('>H8s', cid & 0x7FF, payload))
        if pending and (time.time() - last >= 0.02 or len(pending) >= 64):
            send({'t': 'can', 'n': n, 'f': b''.join(pending).hex()})
            pending, last = [], time.time()


def can_writer(n, sock):
    """Send the arms' frames one after another, as a bus does (a burst would overrun the controller's small buffer)."""
    q = CAN_Q[n]
    while CAN.get(n) is sock:
        try:
            frame = q.popleft()
        except IndexError:
            time.sleep(0.002)
            continue
        if not CAN_OK.get(n):
            q.clear()
            continue
        try:
            sock.send(frame)
        except OSError:
            time.sleep(0.001)
        time.sleep(0.00012)


def can_apply(count):
    count = min(int(count or 0), len(CAN_USER))
    if not count and not CAN_READY:
        return
    if not can_setup():
        if count:
            send({'t': 'log', 'msg': 'can: no CAN controller in this machine'})
        return
    for n in list(CAN):
        if n >= count:
            sock = CAN.pop(n)
            try: sock.close()
            except OSError: pass
            CAN_OK.pop(n, None)
            can_bind(CAN_USER[n], False)                  # adapter unplugged: its interface disappears
    for n in range(count):
        if n in CAN:
            continue
        can_bind(CAN_USER[n], True)
        time.sleep(0.3)
        name = can_iface(CAN_USER[n])
        if name and name != 'can%d' % n:
            run('ip link set %s down; ip link set %s name can%d' % (name, name, n))
        try:
            sock = socket.socket(socket.PF_CAN, socket.SOCK_RAW, socket.CAN_RAW)
            sock.bind(('labcan%d' % n,))
        except OSError as e:
            send({'t': 'log', 'msg': 'can%d: %r' % (n, e)})
            continue
        CAN[n] = sock
        CAN_Q[n] = collections.deque(maxlen=400)
        threading.Thread(target=can_reader, args=(n, sock), daemon=True).start()
        threading.Thread(target=can_writer, args=(n, sock), daemon=True).start()


def can_write(n, hexframes):
    q = CAN_Q.get(n)
    if q is None or n not in CAN:
        return
    raw = bytes.fromhex(hexframes)
    for i in range(0, len(raw) - 9, 10):
        cid, payload = struct.unpack('>H8s', raw[i:i + 10])
        q.append(struct.pack(CAN_FMT, cid, 8, payload))


def piper_requests():
    """Programs ask the bench for things (e.g. to put the blocks somewhere new) by writing request-<can>."""
    while True:
        time.sleep(0.1)
        for path in glob.glob(PIPER_DIR + '/request-can*'):
            try:
                with open(path) as f:
                    req = json.load(f)
                os.unlink(path)
                send({'t': 'arm-req', 'n': int(path.rsplit('can', 1)[1]), 'req': req})
            except (OSError, ValueError):
                pass


def config_worker():
    hide_backhaul()
    net_guard()
    install_gpio_lib()
    yolo_refresh()
    while True:
        CFG_EVENT.wait()
        CFG_EVENT.clear()
        cfg = dict(CFG)
        try:
            with HW_LOCK:
                sensors_apply(cfg.get('sensors') or [])
            wifi_apply(cfg.get('wifi'))
            bt_apply(cfg.get('bt'))
            gui_apply(cfg.get('gui'))
            accel_apply(cfg.get('accel'))
            can_apply(cfg.get('can'))
        except Exception as e:
            send({'t': 'log', 'msg': 'config: %r' % (e,)})




def send(obj):
    data = (json.dumps(obj) + '\n').encode()
    with LOCK:
        try:
            while data:
                n = os.write(FD, data)
                data = data[n:]
        except OSError:
            pass                # nobody listening on the host side right now


def handle(line):
    """Requests from the lab server, one JSON object per line."""
    try:
        req = json.loads(line)
    except ValueError:
        return
    if req.get('cmd') == 'exec':
        # Run to completion in a thread and send the output back.
        def work():
            try:
                p = subprocess.run(req['run'], shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=req.get('timeout', 60))
                code, out = p.returncode, p.stdout.decode(errors='replace')
            except subprocess.TimeoutExpired as e:
                code, out = 124, (e.stdout or b'').decode(errors='replace') + '\n[timeout]'
            send({'t': 'exec', 'id': req['id'], 'code': code, 'out': out[-60000:]})
        threading.Thread(target=work, daemon=True).start()
        return
    if req.get('cmd') == 'can':
        can_write(req.get('n', 0), req.get('f', ''))
        return
    if req.get('cmd') == 'config':
        CFG.clear(); CFG.update(req); CFG_EVENT.set()
        return
    if req.get('cmd') == 'sh':
        # Fire and forget: used for hot-plug actions such as attaching a USB/IP device.
        subprocess.Popen(req['run'], shell=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    while not os.path.exists(PORT):
        time.sleep(1)
    threading.Thread(target=config_worker, daemon=True).start()
    threading.Thread(target=hw_worker, daemon=True).start()
    threading.Thread(target=piper_requests, daemon=True).start()
    threading.Thread(target=gui_keeper, daemon=True).start()
    global FD
    fd = FD = os.open(PORT, os.O_RDWR)
    buf = b''
    last = 0
    while True:
        r, _, _ = select.select([fd], [], [], 1.0)
        if r:
            try:
                data = os.read(fd, 4096)
            except OSError:
                data = b''
            if not data:
                time.sleep(1)       # host side not connected
            buf += data
            while b'\n' in buf:
                line, buf = buf.split(b'\n', 1)
                handle(line.decode(errors='replace'))
        if time.time() - last >= 3:
            last = time.time()
            send(info())


main()
