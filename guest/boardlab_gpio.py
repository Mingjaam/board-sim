"""GPIO library for the lab's boards, with the same calls as Jetson.GPIO,
RPi.GPIO and Hobot.GPIO and the real 40-pin header numbering.

    import Jetson.GPIO as GPIO        # or: import Hobot.GPIO as GPIO / import RPi.GPIO as GPIO
    GPIO.setmode(GPIO.BOARD)
    GPIO.setup(7, GPIO.OUT); GPIO.output(7, GPIO.HIGH)

What is wired to which pin comes from the lab (/run/boardlab/pins.json, kept
up to date by the board's agent):
  * LED, buzzer, relay, button, PIR  -> real GPIO lines of the board's gpiochip
  * HC-SR04 ultrasonic sensor        -> the echo pulse is produced here, as long
                                        as the distance set in the lab requires
  * servo                            -> the PWM duty cycle is reported to the lab,
                                        which turns the servo horn on the bench
Run as root (sudo), like the vendor libraries.
"""
import json, os, threading, time

BOARD, BCM, TEGRA_SOC, CVM = 10, 11, 1000, 1001
OUT, IN = 0, 1
HIGH, LOW = 1, 0
PUD_OFF, PUD_DOWN, PUD_UP = 20, 21, 22
RISING, FALLING, BOTH = 31, 32, 33
VERSION = '2.1.7-boardlab'
JETSON_INFO = {'P1_REVISION': 1, 'TYPE': 'boardlab', 'MANUFACTURER': 'boardlab', 'PROCESSOR': 'emulated'}
RPI_INFO = JETSON_INFO
model = 'BOARDLAB'

# Broadcom numbers used in BCM mode -> physical pins of the 40-pin header.
_BCM = {2: 3, 3: 5, 4: 7, 17: 11, 27: 13, 22: 15, 10: 19, 9: 21, 11: 23, 5: 29, 6: 31, 13: 33, 19: 35, 26: 37,
        14: 8, 15: 10, 18: 12, 23: 16, 24: 18, 25: 22, 8: 24, 7: 26, 12: 32, 16: 36, 20: 38, 21: 40}
_PINS = '/run/boardlab/pins.json'
_PWM_DIR = '/run/boardlab/pwm'
_SOUND = 34300.0          # speed of sound, cm/s

_mode = None
_warn = True
_cfg = {'mtime': 0, 'lines': {}, 'base': None, 'sonar': [], 'servo': []}
_state = {}               # pin -> {'dir', 'value', 'fd'}
_trig = {}                # trig pin -> time of its last falling edge
_events = {}              # pin -> {'edge', 'cbs', 'fired', 'last'}
_lock = threading.Lock()
_poller = None


def _load():
    try:
        m = os.stat(_PINS).st_mtime
    except OSError:
        return
    if m == _cfg['mtime']:
        return
    try:
        with open(_PINS) as f:
            d = json.load(f)
    except Exception:
        return
    _cfg.update(mtime=m, lines={int(k): v for k, v in d.get('lines', {}).items()}, base=d.get('base'),
                sonar=d.get('sonar', []), servo=d.get('servo', []))


def _pin(ch):
    if _mode is None:
        raise RuntimeError('Please set pin numbering mode using GPIO.setmode(GPIO.BOARD) or GPIO.setmode(GPIO.BCM)')
    p = _BCM.get(ch) if _mode == BCM else ch
    if not isinstance(p, int) or not 1 <= p <= 40:
        raise ValueError('Channel %s is invalid' % (ch,))
    return p


def _chs(ch):
    return list(ch) if isinstance(ch, (list, tuple)) else [ch]


def setmode(mode):
    global _mode
    if mode not in (BOARD, BCM):
        raise ValueError('An invalid mode was passed to setmode()! (use GPIO.BOARD or GPIO.BCM)')
    _mode = mode


def getmode():
    return _mode


def setwarnings(flag):
    global _warn
    _warn = bool(flag)


def _sysfs(pin):
    """Kernel GPIO number behind a header pin, or None if nothing real is wired there."""
    _load()
    line = _cfg['lines'].get(pin)
    return None if line is None or _cfg['base'] is None else _cfg['base'] + line


def _w(path, text):
    with open(path, 'w') as f:
        f.write(text)


def setup(channels, direction, pull_up_down=PUD_OFF, initial=None):
    if direction not in (OUT, IN):
        raise ValueError('An invalid direction was passed to setup()')
    for ch in _chs(channels):
        pin = _pin(ch)
        st = _state.setdefault(pin, {'dir': None, 'value': 0, 'fd': None})
        n = _sysfs(pin)
        if n is not None:
            d = '/sys/class/gpio/gpio%d' % n
            if not os.path.isdir(d):
                _w('/sys/class/gpio/export', str(n))
            for _ in range(50):                    # udev needs a moment
                if os.access(d + '/direction', os.W_OK):
                    break
                time.sleep(0.01)
            _w(d + '/direction', 'out' if direction == OUT else 'in')
            if st['fd'] is not None:
                os.close(st['fd'])
            st['fd'] = os.open(d + '/value', os.O_RDWR)
        st['dir'] = direction
        if direction == OUT and initial is not None:
            output(ch, initial)


def gpio_function(ch):
    st = _state.get(_pin(ch))
    return -1 if not st or st['dir'] is None else st['dir']


def output(channels, values):
    chs = _chs(channels)
    vals = list(values) if isinstance(values, (list, tuple)) else [values] * len(chs)
    for ch, v in zip(chs, vals):
        pin = _pin(ch)
        st = _state.get(pin)
        if not st or st['dir'] != OUT:
            raise RuntimeError('The GPIO channel has not been set up as an OUTPUT')
        v = 1 if v else 0
        if st['fd'] is not None:
            os.pwrite(st['fd'], b'1' if v else b'0', 0)
        elif st['value'] and not v:
            _trig[pin] = time.time()               # falling edge: an HC-SR04 fires now
        st['value'] = v


def _echo(pin, now):
    """Level of an HC-SR04 echo pin: high for the sound's round trip after the trigger pulse."""
    _load()
    for s in _cfg['sonar']:
        if s.get('echo') != pin:
            continue
        t0 = _trig.get(s.get('trig'))
        if t0 is None:
            return 0
        start = t0 + 0.0006
        return 1 if start <= now < start + 2.0 * float(s.get('dist', 100.0)) / _SOUND else 0
    return None


def input(ch):
    pin = _pin(ch)
    st = _state.get(pin)
    if not st or st['dir'] is None:
        raise RuntimeError('You must setup() the GPIO channel first')
    if st['fd'] is not None:
        return 1 if os.pread(st['fd'], 2, 0)[:1] == b'1' else 0
    if st['dir'] == OUT:
        return st['value']
    e = _echo(pin, time.time())
    return 0 if e is None else e


def cleanup(channels=None):
    pins = list(_state) if channels is None else [_pin(c) for c in _chs(channels)]
    for pin in pins:
        st = _state.pop(pin, None)
        _events.pop(pin, None)
        if not st:
            continue
        if st['fd'] is not None:
            os.close(st['fd'])
            n = _sysfs(pin)
            try:
                _w('/sys/class/gpio/gpio%d/direction' % n, 'in')
                _w('/sys/class/gpio/unexport', str(n))
            except Exception:
                pass
        try:
            os.remove('%s/%d' % (_PWM_DIR, pin))
        except OSError:
            pass
    global _mode
    if channels is None:
        _mode = None


# ----------------------------------------------------------------- events
def _poll():
    while True:
        time.sleep(0.01)
        for pin, ev in list(_events.items()):
            try:
                v = input(pin if _mode == BOARD else next(k for k, p in _BCM.items() if p == pin))
            except Exception:
                continue
            if v == ev['last']:
                continue
            rising = v == 1
            ev['last'] = v
            if ev['edge'] == BOTH or (ev['edge'] == RISING) == rising:
                ev['fired'] = True
                for cb in list(ev['cbs']):
                    try:
                        cb(pin if _mode == BOARD else next(k for k, p in _BCM.items() if p == pin))
                    except Exception:
                        pass


def add_event_detect(ch, edge, callback=None, bouncetime=None):
    global _poller
    pin = _pin(ch)
    _events[pin] = {'edge': edge, 'cbs': [callback] if callback else [], 'fired': False, 'last': input(ch)}
    if _poller is None:
        _poller = threading.Thread(target=_poll, daemon=True)
        _poller.start()


def add_event_callback(ch, callback):
    _events[_pin(ch)]['cbs'].append(callback)


def remove_event_detect(ch):
    _events.pop(_pin(ch), None)


def event_detected(ch):
    ev = _events.get(_pin(ch))
    if ev and ev['fired']:
        ev['fired'] = False
        return True
    return False


def wait_for_edge(ch, edge, bouncetime=None, timeout=None):
    last, t0 = input(ch), time.time()
    while timeout is None or (time.time() - t0) * 1000 < timeout:
        v = input(ch)
        if v != last and (edge == BOTH or (edge == RISING) == (v == 1)):
            return ch
        last = v
        time.sleep(0.005)
    return None


# -------------------------------------------------------------------- PWM
class PWM(object):
    """Software PWM. On a servo's signal pin the duty cycle is what turns the horn in the lab."""

    def __init__(self, channel, frequency_hz):
        if frequency_hz <= 0:
            raise ValueError('Invalid frequency')
        self._ch, self._pin, self._freq, self._dc, self._on = channel, _pin(channel), float(frequency_hz), 0.0, False
        if _state.get(self._pin, {}).get('dir') != OUT:
            raise RuntimeError('You must setup() the GPIO channel as an output first')

    def _report(self):
        os.makedirs(_PWM_DIR, exist_ok=True)
        tmp = '%s/.%d' % (_PWM_DIR, self._pin)
        _w(tmp, '%g %g' % (self._freq, self._dc if self._on else 0))
        os.rename(tmp, '%s/%d' % (_PWM_DIR, self._pin))
        st = _state[self._pin]
        if st['fd'] is not None:                   # a real line (LED...): on whenever there is any duty
            os.pwrite(st['fd'], b'1' if self._on and self._dc > 0 else b'0', 0)

    def start(self, duty_cycle_percent):
        self._on = True
        self.ChangeDutyCycle(duty_cycle_percent)

    def ChangeDutyCycle(self, duty_cycle_percent):
        if not 0 <= duty_cycle_percent <= 100:
            raise ValueError('Invalid duty cycle (0.0 - 100.0)')
        self._dc = float(duty_cycle_percent)
        self._report()

    def ChangeFrequency(self, frequency_hz):
        self._freq = float(frequency_hz)
        self._report()

    def stop(self):
        self._on = False
        self._report()
