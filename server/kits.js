// Experiment sets: a whole experiment put on the bench in one go (parts, wiring, the program the board runs).
// Used by the parts shelf, the chat (`node tools/lab.mjs kit ...`) and the printed guides.
import { BOARDS, PERIPHERALS, DESKS, SIZES } from './catalog.js';

// items: key -> [type, dx, dz, rotation in degrees, props] around the middle of the set (metres; +z is towards the user).
// wires: [plug, port], each "key:name". `size` is the desk area the set needs.
const jetson = (x, z, props = {}) => ({ board: ['jetson-nano', x, z, 0, props], sd: ['microsd', x, z + 0.1, 0, { image: 'jetson-nano' }], ad: ['power_barrel', x, z - 0.15, 0] });
const jetsonWires = [['sd:self', 'board:microsd'], ['ad:dc', 'board:dc'], ['ad:ac', 'strip:o1']];
const rdk = (x, z, props = {}, rot = 0) => ({ board: ['rdk-x5', x, z, rot, props], sd: ['microsd', x, z + 0.1, 0, { image: 'rdk-x5' }], ad: ['power_usbc', x, z - 0.15, 0] });
const rdkWires = [['sd:self', 'board:microsd'], ['ad:dc', 'board:power'], ['ad:ac', 'strip:o1']];

export const KITS = {
  button: {
    title: '버튼으로 LED·부저 켜기', sub: 'Jetson Nano · GPIO 첫 실험', level: '입문', minutes: 30, size: [0.6, 0.5],
    goal: '버튼을 누르면 LED가 켜지고 부저가 울립니다. 40핀 헤더에 신호를 내보내고 읽는 법을 익히는 첫 실험입니다.',
    items: { ...jetson(0.06, 0, { gui: true, exp: 'circuit' }), strip: ['power_strip', 0.06, -0.21, 0], screen: ['monitor_small', -0.17, -0.08, 0],
      button: ['sensor_button', -0.06, 0.14, 0], led: ['sensor_led', 0.06, 0.15, 0], buzzer: ['sensor_buzzer', 0.17, 0.14, 0] },
    wires: [...jetsonWires, ['screen:hdmi', 'board:hdmi'], ['led:lead', 'board:gpio'], ['button:lead', 'board:gpio'], ['buzzer:lead', 'board:gpio']],
  },
  climate: {
    title: '온습도·기울기 측정', sub: 'RDK X5 · I2C 센서 2개', level: '입문', minutes: 30, size: [0.6, 0.5],
    goal: 'BME280으로 온도·습도·기압을, MPU6050으로 기울기를 읽어 화면에 표시합니다. 선 두 가닥에 센서를 여러 개 다는 I2C를 익힙니다.',
    items: { ...rdk(0.06, 0, { gui: true, exp: 'circuit' }), strip: ['power_strip', 0.06, -0.21, 0], screen: ['monitor_small', -0.17, -0.08, 0],
      bme: ['sensor_bme280', 0, 0.14, 0], imu: ['sensor_mpu6050', 0.12, 0.14, 0] },
    wires: [...rdkWires, ['screen:hdmi', 'board:hdmi'], ['bme:lead', 'board:gpio'], ['imu:lead', 'board:gpio']],
  },
  distance: {
    title: '초음파 센서로 서보모터 제어', sub: 'Jetson Nano · 초음파 · 서보 · OLED', level: '초급', minutes: 45, size: [0.6, 0.5],
    goal: '초음파 센서로 거리를 재서 서보모터의 각도를 바꾸고, 거리를 OLED 화면에 표시합니다.',
    items: { ...jetson(0.06, 0, { gui: true, exp: 'robot' }), strip: ['power_strip', 0.06, -0.21, 0], screen: ['monitor_small', -0.17, -0.08, 0],
      sonar: ['sensor_hcsr04', -0.06, 0.15, 0], servo: ['sensor_servo', 0.07, 0.15, 0], oled: ['sensor_oled', 0.18, 0.14, 0] },
    wires: [...jetsonWires, ['screen:hdmi', 'board:hdmi'], ['sonar:lead', 'board:gpio'], ['servo:lead', 'board:gpio'], ['oled:lead', 'board:gpio']],
  },
  vision: {
    title: '웹캠 물체 인식 (YOLO)', sub: 'RDK X5 · 웹캠 · 모니터', level: '중급', minutes: 60, size: [1.0, 0.66],
    goal: '웹캠에 비친 물건을 보드가 스스로 찾아 이름과 위치를 화면에 표시합니다.',
    items: { ...rdk(0.32, 0.02, { gui: true, exp: 'yolo', accel: true }), strip: ['power_strip', 0.3, -0.28, 0], screen: ['monitor', -0.12, -0.16, 0],
      kb: ['keyboard', -0.14, 0.17, 0], mouse: ['mouse', 0.16, 0.17, 0], cam: ['usb_camera', 0.42, 0.2, 0] },
    wires: [...rdkWires, ['screen:hdmi', 'board:hdmi'], ['kb:usb', 'board:usb1'], ['mouse:usb', 'board:usb2'], ['cam:usb', 'board:usb3']],
  },
  network: {
    title: '보드 두 대 네트워크 연결', sub: 'Jetson Nano ↔ RDK X5 · 스위칭 허브', level: '초급', minutes: 40, size: [0.86, 0.5],
    goal: '두 보드를 스위칭 허브로 잇고, 서로 찾는지와 실제 전송 속도를 잽니다.',
    items: { ...jetson(-0.28, 0.02, { gui: true, exp: 'net-server' }), strip: ['power_strip', 0, -0.21, 0],
      board2: ['rdk-x5', 0.28, 0.02, 0, { gui: true, exp: 'net-client' }], sd2: ['microsd', 0.28, 0.12, 0, { image: 'rdk-x5' }], ad2: ['power_usbc', 0.28, -0.15, 0],
      hub: ['ethernet_switch', 0, 0.02, 180], lan1: ['eth_cable', -0.1, 0.12, 0], lan2: ['eth_cable', 0.1, 0.12, 0], screen: ['monitor_small', 0.28, 0.19, 0] },
    wires: [...jetsonWires, ['sd2:self', 'board2:microsd'], ['ad2:dc', 'board2:power'], ['ad2:ac', 'strip:o2'], ['lan1:a', 'board:eth'], ['lan1:b', 'hub:p1'], ['lan2:a', 'board2:eth'], ['lan2:b', 'hub:p2'], ['screen:hdmi', 'board2:hdmi']],
    peer: ['board2', 'sd'],        // board2's experiment talks to the computer whose SD card is `sd`
  },
  iot: {
    title: 'IoT 온습도 센서', sub: 'RDK X5 · 공유기 · 온습도 센서', level: '초급', minutes: 45, size: [0.86, 0.56],
    goal: '보드를 공유기로 인터넷에 연결하고, 센서 값을 읽어 외부 서비스로 보낼 준비를 합니다.',
    items: { ...rdk(-0.1, 0.03), strip: ['power_strip', -0.12, -0.23, 0], router: ['router', 0.24, 0.02, 0], jack: ['wall_jack', 0.36, -0.22, 0],
      wan: ['eth_cable', 0.36, -0.1, 0], lan: ['eth_cable', 0.05, 0.14, 0], bme: ['sensor_bme280', -0.1, 0.18, 0], screen: ['monitor_small', -0.32, -0.06, 0] },
    wires: [...rdkWires, ['wan:a', 'router:wan'], ['wan:b', 'jack:net'], ['lan:a', 'board:eth'], ['lan:b', 'router:lan1'], ['bme:lead', 'board:gpio'], ['screen:hdmi', 'board:hdmi']],
  },
};

export const kitList = () => Object.entries(KITS).map(([id, k]) => ({ id, title: k.title, sub: k.sub, level: k.level, minutes: k.minutes, goal: k.goal, boards: Object.values(k.items).filter(i => BOARDS[i[0]]).map(i => i[0]) }));

/** Desk rectangles already taken: [x0, z0, x1, z1] of everything standing on a desk. */
function taken(lab) {
  const out = [];
  for (const o of Object.values(lab.objects)) {
    const p = PERIPHERALS[o.type];
    if ((p?.selfPlug || p?.role === 'usb-storage' || p?.role === 'usb-wifi' || p?.role === 'usb-bt') && lab.conns[`${o.id}:self`]) continue;
    if (p?.cable || (p?.role === 'power' && lab.conns[`${o.id}:ac`])) continue;             // cables, adapters standing in a strip
    if ((o.pos[1] || 0) > 0.02 || (o.pos[1] || 0) < -0.1) continue;                         // on top of something, or on the floor
    const s = o.props.box || lab.sizes[o.type] || SIZES[o.type] || [0.04, 0.02, 0.04];
    const c = Math.abs(Math.cos(o.rotY || 0)), n = Math.abs(Math.sin(o.rotY || 0)), hx = (s[0] * c + s[2] * n) / 2, hz = (s[0] * n + s[2] * c) / 2;
    out.push([o.pos[0] - hx, o.pos[2] - hz, o.pos[0] + hx, o.pos[2] + hz]);
  }
  return out;
}

/** The free desk area of w x d metres nearest to (x, z), or null. */
export function freeArea(lab, w, d, x = 0, z = 0) {
  const busy = taken(lab);
  let best = null;
  for (const k of DESKS) {
    for (let cx = k.minX + w / 2 + 0.03; cx <= k.maxX - w / 2 - 0.03 + 1e-9; cx += 0.04) {
      for (let cz = k.minZ + d / 2 + 0.03; cz <= k.maxZ - d / 2 - 0.03 + 1e-9; cz += 0.04) {
        const far = Math.hypot(cx - x, cz - z);
        if (best && far >= best[2]) continue;
        if (busy.some(b => b[0] < cx + w / 2 && b[2] > cx - w / 2 && b[1] < cz + d / 2 && b[3] > cz - d / 2)) continue;
        best = [cx, cz, far];
      }
    }
  }
  return best && best.slice(0, 2);
}

/** A printer next to a workstation PC, plugged into it and into a free socket. */
export function addPrinter(lab, near) {
  const all = Object.values(lab.objects), role = o => PERIPHERALS[o.type]?.role, d = (a, b) => Math.hypot(a.pos[0] - b[0], a.pos[2] - b[2]);
  const pc = all.filter(o => role(o) === 'pc').sort((a, b) => d(a, near || [0, 0, 0]) - d(b, near || [0, 0, 0]))[0];
  if (!pc) throw new Error('워크스테이션 PC가 없습니다. 부품 선반의 "워크스테이션 PC 세트"를 먼저 놓으세요');
  const usb = PERIPHERALS[pc.type].ports.filter(p => /^usb/.test(p)).reverse().find(p => !Object.values(lab.conns).some(c => c.obj === pc.id && c.port === p));
  if (!usb) throw new Error('PC에 빈 USB 포트가 없습니다. 하나를 비우고 다시 해 보세요');
  const at = freeArea(lab, 0.44, 0.46, pc.pos[0], pc.pos[2]);
  if (!at || d(pc, [at[0], 0, at[1]]) > 1.3) throw new Error('PC 가까이에 프린터(40 × 41 cm)를 놓을 빈 자리가 없습니다. 자리를 비우고 다시 해 보세요');
  // The nearest strip with a free socket within reach of the mains cord.
  let socket = null;
  for (const s of all.filter(o => role(o) === 'power-strip').sort((a, b) => d(a, [at[0], 0, at[1]]) - d(b, [at[0], 0, at[1]]))) {
    const port = PERIPHERALS[s.type].ports.find(p => !Object.values(lab.conns).some(c => c.obj === s.id && c.port === p));
    if (port && d(s, [at[0], 0, at[1]]) < 1.6) { socket = [s.id, port]; break; }
  }
  let o;
  lab.batch(() => {
    o = lab.addObject('printer', [at[0], 0, at[1]], {}, 0);
    lab.connect(`${o.id}:usb`, pc.id, usb);
    if (socket) lab.connect(`${o.id}:ac`, ...socket);
  });
  return { kit: 'printer', ids: { printer: o.id }, at, note: socket ? '' : '빈 콘센트가 없어 전원 코드는 꽂지 못했습니다' };
}

/** Put set `id` on the bench. With `at` ([x, z]) exactly there, otherwise in the nearest free area. */
export function setupKit(lab, id, at, near) {
  if (id === 'printer') return addPrinter(lab, near && [near[0], 0, near[1]]);
  const k = KITS[id];
  if (!k) throw new Error(`없는 실험 세트입니다: ${id} (있는 것: ${Object.keys(KITS).join(', ')}, printer)`);
  const c = at || freeArea(lab, k.size[0], k.size[1], ...(near || [0, 0]));
  if (!c) throw new Error(`책상에 빈 자리가 없습니다 (${k.size[0]} × ${k.size[1]} m 필요). 물건을 치우거나 "배치"에서 저장한 뒤 비우고 다시 해 보세요`);
  const ids = {}, group = `${id}-${Date.now().toString(36)}`;
  lab.batch(() => {
    for (const [key, [type, dx, dz, rot, props]] of Object.entries(k.items)) {
      ids[key] = lab.addObject(type, [+(c[0] + dx).toFixed(4), 0, +(c[1] + dz).toFixed(4)], { ...props, kit: group }, (rot || 0) * Math.PI / 180).id;
    }
    ids.sign = lab.addObject('placard', [+(c[0] - k.size[0] / 2 + 0.04).toFixed(4), 0, +(c[1] + k.size[1] / 2 - 0.05).toFixed(4)], { text: k.title.slice(0, 20), sub: k.sub.slice(0, 30), kit: group }).id;
    if (k.peer) lab.objects[ids[k.peer[0]]].props.expPeer = lab.objects[ids[k.peer[1]]].props.hostname;
    for (const [a, b] of k.wires) { const [s, plug] = a.split(':'), [t, port] = b.split(':'); lab.connect(`${ids[s]}:${plug}`, ids[t], port); }
  });
  return { kit: id, group, title: k.title, ids, at: c };
}
