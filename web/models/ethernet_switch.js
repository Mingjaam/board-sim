// 5-port unmanaged gigabit desktop switch (TP-Link TL-SG105 class metal case).
// Units: metres, Y up, LED side toward +Z, ports on the rear (-Z). Lowest point y = 0.
import * as THREE from 'three';
import { Kit, mm, std, mesh, rrect, hole, extrude, lathe, cbox, box, frame, screw, barrel, rj45Inside, rj45Path, prints, silkText } from './detail.js';

const W = 0.100, D = 0.098, H = 0.025;     // TL-SG105: 99.8 x 98 x 25 mm
const FOOT = 0.0015;
const BODY_H = H - FOOT;
const BODY_CY = FOOT + BODY_H / 2;
const REAR_Z = -D / 2, FRONT_Z = D / 2;
const PORT_CY = 0.0112;
const PITCH = 0.014;                       // ganged RJ45 pitch

function partGroup(id, name, desc) {
  const g = new THREE.Group();
  g.name = id;
  g.userData.part = { id, name, desc };
  return g;
}
const rear = (x, y, z = REAR_Z) => frame([x, y, z], [0, 0, -1], [0, 1, 0]);
const front = (x, y) => frame([x, y, FRONT_Z + 0.0001], [0, 0, 1], [0, 1, 0]);
const word = (t, size, color = '#dfe6ee', bold = true) => g => { g.fillStyle = color; silkText(g, t, 0, 0, size, { bold }); };

export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'ethernet_switch';

  const M = {
    shell: std(0x2c4a66, 0.42, 0.75), dark: std(0x08080a, 0.85), plastic: std(0x16171a, 0.55), rubber: std(0x1b1b1c, 0.95),
    metal: std(0xbfc4c9, 0.33, 1), gold: std(0xd9b24a, 0.3, 1), off: std(0x31372a, 0.4),
  };
  const text = [];

  // rear layout (seen from behind: p1 on the left = +x ... p5, then DC on the right)
  const portX = n => 0.036 - (n - 1) * PITCH;
  const gangCx = (portX(1) + portX(5)) / 2;
  const gangW = 4 * PITCH + 14.5 * mm;
  const gangH = 13.7 * mm;
  const gangCy = PORT_CY - 5.25 * mm + gangH / 2;
  const DC_X = -0.0395, DC_SIZE = 9 * mm, DC_DEPTH = 0.010;

  // ---- case ----
  const shell = partGroup('case', '금속 케이스', '스위치 기판을 감싸는 강철 케이스입니다. 열을 밖으로 내보내고 전자파 간섭을 막아 주며, 팬이 없어 소음이 없습니다.');
  root.add(shell);
  {
    const k = new Kit();
    // folded steel sleeve, open for the jacks at the rear, with a front plate set into it
    const c = rrect(W, BODY_H, 1.5 * mm, 0, BODY_CY); c.holes.push(hole(gangW, gangH, 0.3 * mm, -gangCx, gangCy), hole(DC_SIZE, DC_SIZE, 0.3 * mm, -DC_X, PORT_CY));
    k.at(rear(0, 0)); k.add(M.shell, extrude(c, D - 2.6 * mm, 0.35 * mm, 4, -(D - 2.6 * mm)));
    k.at(); k.add(M.shell, extrude(rrect(W - 0.5 * mm, BODY_H - 0.5 * mm, 1.4 * mm, 0, BODY_CY), 2.4 * mm, 0.5 * mm, 4, FRONT_Z - 2.4 * mm));
    for (const s of [-1, 1]) {                                // cover seam, vent slots and case screws on both flanks
      k.at(frame([s * W / 2, 0, 0], [s, 0, 0], [0, 1, 0]));
      k.add(M.dark, box(D - 3 * mm, 0.25 * mm, 0.04 * mm), s * 1.2 * mm, 4.2 * mm, 0);
      for (let i = 0; i < 12; i++) for (const y of [12, 18]) k.add(M.dark, extrude(rrect(1.7 * mm, 4.6 * mm, 0.8 * mm), 0.04 * mm, 0, 5), (i - 5.5) * 4.2 * mm, y * mm, 0);
      for (const z of [-36, 36]) screw(k, M.metal, M.dark, 2 * mm, 0.15 * mm, 'ph', z * mm, 15 * mm, 0, z);
    }
    k.at();
    for (const x of [-38, 38]) for (const z of [-37, 37]) k.add(M.rubber, lathe([[0, 0], [3.7 * mm, 0], [4 * mm, 0.4 * mm], [4 * mm, 2 * mm]], 18), x * mm, 0, z * mm);
    k.into(shell);
    text.push({ w: 0.066, d: 0.006, x: 0, y: H + 0.0001, z: 0.030, draw: word('5-Port Gigabit Desktop Switch', 3.8, '#c9d6e2', false) }, { w: 0.032, d: 0.009, x: -0.028, y: H + 0.0001, z: -0.030, draw: word('NETLAB', 6.6) });
  }

  // ---- front LEDs ----
  const leds = [];
  const ledGeo = lathe([[1.1 * mm, -0.6 * mm], [1.1 * mm, 0.3 * mm], [0.7 * mm, 0.6 * mm], [0, 0.7 * mm]], 14); ledGeo.rotateX(Math.PI / 2);
  const LED_Y = 0.0145;
  const ledDefs = [
    { id: 'power', x: -0.036, text: 'Power', name: '전원 LED', desc: '어댑터 전원이 들어오면 켜지는 표시등입니다.' },
    ...[1, 2, 3, 4, 5].map(n => ({ id: 'p' + n, x: 0.002 + (n - 1) * 0.008, text: String(n), name: `포트 ${n} 링크 LED`,
      desc: `${n}번 포트에 기기가 연결되면 켜지고, 데이터가 오갈 때 깜빡입니다.` })),
  ];
  for (const d of ledDefs) {
    const g = partGroup('led-' + d.id, d.name, d.desc);
    const mat = new THREE.MeshStandardMaterial({ color: 0x24402c, roughness: 0.35, emissive: 0x35ff6a, emissiveIntensity: 0 });
    const led = mesh(ledGeo, mat, d.x, LED_Y, FRONT_Z + 0.0003);
    led.castShadow = false; led.userData.ledId = d.id; led.userData.onColor = 0x35ff6a;
    g.add(led);
    text.push({ w: 0.011, d: 0.0034, m: front(d.x, LED_Y - 0.0042), draw: word(d.text, 2.5) });
    root.add(g); leds.push(led);
  }
  text.push({ w: 0.013, d: 0.0034, m: front(0.018, LED_Y + 0.0042), draw: word('Link/Act', 2.3, '#b9c7d4', false) });

  // ---- ganged RJ45 jacks ----
  const ports = [];
  {
    const f = rrect(gangW - 0.2 * mm, gangH - 0.2 * mm, 0.3 * mm, -gangCx, gangCy), k = new Kit();
    for (let n = 1; n <= 5; n++) f.holes.push(rj45Path(-portX(n), PORT_CY));
    k.at(rear(0, 0)); k.add(M.metal, extrude(f, 0.6 * mm, 0.1 * mm, 2, -0.3 * mm));
    for (let n = 1; n < 5; n++) k.add(M.dark, box(0.12 * mm, gangH - 0.4 * mm, 0.02 * mm), -(portX(n) + portX(n + 1)) / 2, gangCy, 0.3 * mm);
    for (let n = 1; n <= 5; n++) for (const s of [-1, 1]) k.add(M.off, cbox(1.9 * mm, 1.2 * mm, 0.25 * mm, 0.08 * mm), -portX(n) + s * 4.9 * mm, PORT_CY + 5.9 * mm, 0.3 * mm);
    const gangPart = partGroup('rj45-block', 'RJ45 5포트 블록', '기가비트 이더넷 잭 5개가 한 덩어리로 묶인 금속 차폐 커넥터입니다. 어느 포트에 꽂아도 동일하게 동작합니다.');
    k.into(gangPart); root.add(gangPart);
    for (let n = 1; n <= 5; n++) {
      const x = portX(n);
      const desc = `기가비트 이더넷(RJ45) 포트 ${n}번입니다. 랜 케이블로 보드, PC, 공유기를 연결하면 스위치가 MAC 주소를 학습해 목적지 포트로만 프레임을 전달합니다.`;
      const g = partGroup('port-p' + n, `이더넷 포트 ${n}`, desc), q = new Kit();
      q.at(rear(x, PORT_CY)); rj45Inside(q, M, 13 * mm); q.into(g);
      text.push({ w: 0.005, d: 0.003, m: rear(x, 0.0222, REAR_Z - 0.0001), draw: word(String(n), 2.5) });
      root.add(g);
      ports.push({ id: 'p' + n, type: 'rj45', label: '포트 ' + n, desc, pos: [x, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
    }
  }

  // ---- DC jack ----
  {
    const desc = '전원 어댑터의 배럴 플러그를 꽂는 DC 입력 잭입니다. 5V 0.6A 정도의 작은 전력으로 동작합니다.';
    const g = partGroup('port-dc', 'DC 전원 잭', desc), k = new Kit();
    k.at(rear(DC_X, PORT_CY)); barrel(k, M, { size: DC_SIZE - 0.2 * mm, depth: DC_DEPTH }); k.into(g);
    text.push({ w: 0.011, d: 0.0032, m: rear(DC_X, 0.0222, REAR_Z - 0.0001), draw: word('DC 5V', 2.5) });
    root.add(g);
    ports.push({ id: 'dc', type: 'dc-barrel', label: 'DC 5V 전원', desc, pos: [DC_X, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
  }
  const print = prints(text, 24); if (print) root.add(print);

  Object.assign(root.userData, {
    kind: 'peripheral',
    peripheralType: 'ethernet_switch',
    title: '5포트 기가비트 스위치',
    desc: '설정 없이 꽂기만 하면 되는 5포트 기가비트 이더넷 스위치입니다. 랜 포트가 모자랄 때 여러 보드와 PC, 공유기를 한 네트워크로 묶어 주며, 공유기에 연결하면 그 아래의 모든 기기가 같은 내부망을 씁니다.',
    part: { id: 'ethernet_switch', name: '이더넷 스위치', desc: '여러 유선 기기를 하나의 네트워크로 이어 주는 장치입니다. 받은 프레임을 목적지 기기가 연결된 포트로만 전달합니다.' },
    size: { x: W, y: H, z: D },
    cables: [],
    ports,
    leds,
  });
  return root;
}

export default build;
