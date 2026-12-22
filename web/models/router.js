// Home Wi-Fi router (AC1200-class, 4 external antennas).
// Units: metres, Y up, front (LED side) toward +Z, ports on the rear (-Z). Lowest point y = 0.
import * as THREE from 'three';
import { Kit, mm, std, mesh, rrect, hole, extrude, slab, lathe, cbox, box, frame, barrel, rj45Inside, rj45Path, prints, silkText } from './detail.js';

// ---- dimensions -----------------------------------------------------------
const W = 0.240, D = 0.150, H = 0.035;     // body incl. feet
const FOOT = 0.002;
const BODY_CY = FOOT + (H - FOOT) / 2;
const REAR_Z = -D / 2;
const PORT_CY = 0.0155;                    // centre of the RJ45 main opening
const BAY = 0.156, BAY_D = 0.0145;         // recess behind the rear panel
const Y1 = 0.0055, Y2 = 0.0288;            // floor / wall / lid joints

function partGroup(id, name, desc) {
  const g = new THREE.Group();
  g.name = id;
  g.userData.part = { id, name, desc };
  return g;
}
const rear = (x, y, z = REAR_Z) => frame([x, y, z], [0, 0, -1], [0, 1, 0]);
const word = (t, size, color, bold = true) => g => { g.fillStyle = color; silkText(g, t, 0, 0, size, { bold }); };

export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'router';

  const M = {
    shell: std(0xeceef0, 0.5), under: std(0xdcdfe2, 0.6), gloss: new THREE.MeshPhysicalMaterial({ color: 0x0b0c0e, roughness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.1 }),
    dark: std(0x0a0a0b, 0.85), plastic: std(0x18191c, 0.55), rubber: std(0x1b1b1c, 0.95), lan: std(0xe9b90c, 0.5), wan: std(0x1d6fd6, 0.5),
    gold: std(0xd9b24a, 0.3, 1), metal: std(0xc8ccd0, 0.3, 1),
  };
  const text = [];                         // every print on the case shares one picture

  // ---- port layout on the rear face (x positions; seen from behind, +x is on the left) ----
  const portDefs = [
    { id: 'wan', x: 0.026, mat: M.wan, text: 'WAN', label: 'WAN (인터넷)', name: 'WAN 포트',
      desc: '통신사 모뎀이나 벽면 랜 단자에서 오는 인터넷 회선을 꽂는 RJ45 포트입니다. 공유기는 이 회선 하나를 LAN 포트와 Wi-Fi로 나눠 줍니다.' },
    ...[1, 2, 3, 4].map(n => ({
      id: 'lan' + n, x: 0.006 - (n - 1) * 0.016, mat: M.lan, text: 'LAN' + n, label: 'LAN ' + n, name: `LAN ${n} 포트`,
      desc: `보드나 PC를 유선으로 연결하는 기가비트 이더넷(RJ45) 포트 ${n}번입니다. 여기에 꽂은 기기는 DHCP로 IP 주소를 받아 같은 내부망에 들어옵니다.`,
    })),
  ];
  const DC_X = 0.062, DC_SIZE = 9 * mm, DC_DEPTH = 0.010;

  // ---- shell: floor tray, walls with a bay for the jacks, lid ----
  const shell = partGroup('shell', '공유기 본체', '무선 공유기의 플라스틱 케이스입니다. 안에는 CPU, 이더넷 스위치 칩, 2.4GHz/5GHz 무선 칩이 들어 있어 유선·무선 기기를 하나의 네트워크로 묶어 줍니다.');
  root.add(shell);
  {
    const k = new Kit(), R = 14 * mm, plan = (i = 0) => rrect(W - 2 * i, D - 2 * i, R - i);
    k.add(M.under, slab(plan(), Y1 - FOOT, 1.2 * mm, 3, FOOT));
    // outline with the bay cut into the rear edge (shape y = -z, so the rear is +y)
    const a = W / 2 - 0.3 * mm, b = D / 2 - 0.3 * mm, r = R, w = new THREE.Shape(), q = BAY / 2;
    w.moveTo(-a + r, -b); w.lineTo(a - r, -b); w.absarc(a - r, -b + r, r, -Math.PI / 2, 0); w.lineTo(a, b - r); w.absarc(a - r, b - r, r, 0, Math.PI / 2);
    w.lineTo(q, b); w.lineTo(q, b - BAY_D); w.lineTo(-q, b - BAY_D); w.lineTo(-q, b); w.lineTo(-a + r, b); w.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI); w.lineTo(-a, -b + r); w.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5);
    k.add(M.shell, slab(w, Y2 - Y1, 0, 8, Y1));
    k.add(M.shell, slab(plan(), H - 0.7 * mm - Y2, 2.6 * mm, 4, Y2));
    // raised top panel with real vent slots over a dark grille
    const top = rrect(W - 24 * mm, D - 24 * mm, 8 * mm);
    for (const s of [-1, 1]) for (let i = 0; i < 11; i++) top.holes.push(hole((i % 2 ? 26 : 32) * mm, 1.7 * mm, 0.8 * mm, s * 60 * mm, (47 - i * 5) * mm));
    k.add(M.shell, slab(top, 0.9 * mm, 0.25 * mm, 2, H - 0.9 * mm));
    for (const s of [-1, 1]) k.add(M.dark, box(36 * mm, 0.05 * mm, 54 * mm), s * 60 * mm, H - 0.66 * mm, -22 * mm);
    // rear panel
    const face = rrect(BAY, Y2 - Y1, 0.2 * mm, 0, (Y1 + Y2) / 2);
    for (const p of portDefs) face.holes.push(rj45Path(-p.x, PORT_CY));
    face.holes.push(hole(DC_SIZE, DC_SIZE, 0.4 * mm, -DC_X, PORT_CY));
    k.at(rear(0, 0)).add(M.shell, extrude(face, 1.2 * mm, 0, 6, -1.4 * mm));
    k.at();
    for (const x of [-98, 98]) for (const z of [-55, 55]) k.add(M.rubber, lathe([[0, 0], [5.4 * mm, 0], [6 * mm, 0.5 * mm], [6 * mm, 2.5 * mm]], 20), x * mm, 0, z * mm);
    k.into(shell);
    text.push({ w: 0.08, d: 0.022, x: 0, y: H + 0.05 * mm, z: 0.004, draw: g => { word('NETLAB', 11, '#9aa0a6')(g); g.fillStyle = '#a4a9ae'; silkText(g, 'AC1200 Dual Band Wi-Fi Router', 0, 8, 3.4, { bold: false }); } });
  }

  // ---- LED strip (top, front edge) ----
  const strip = partGroup('led-strip', '상태 표시창', '공유기의 동작 상태를 알려 주는 LED들이 모여 있는 창입니다. 전원, 인터넷, 무선, 각 LAN 포트의 연결 여부를 한눈에 볼 수 있습니다.');
  root.add(strip);
  const STRIP_Z = 0.054;
  strip.add(mesh(slab(rrect(0.130, 0.015, 0.0035), 0.0012, 0.0003, 4, H - 0.00055), M.gloss, 0, 0, STRIP_Z));
  const ledDefs = [
    { id: 'power', text: 'PWR', name: '전원 LED', desc: '어댑터에서 전원이 들어오면 켜지는 표시등입니다.' },
    { id: 'internet', text: 'WAN', name: '인터넷 LED', desc: 'WAN 포트로 인터넷 회선이 연결되어 있으면 켜지고, 데이터가 오갈 때 깜빡입니다.' },
    { id: 'wifi24', text: '2.4G', name: '2.4GHz Wi-Fi LED', desc: '2.4GHz 무선랜이 켜져 있음을 나타냅니다. 속도는 느리지만 벽을 잘 통과하고 멀리 갑니다.' },
    { id: 'wifi5', text: '5G', name: '5GHz Wi-Fi LED', desc: '5GHz 무선랜이 켜져 있음을 나타냅니다. 빠르지만 도달 거리가 짧습니다.' },
    ...[1, 2, 3, 4].map(n => ({ id: 'lan' + n, text: String(n), name: `LAN ${n} LED`, desc: `LAN ${n}번 포트에 기기가 연결되면 켜지고, 통신 중에는 깜빡입니다.` })),
  ];
  const leds = [];
  const ledGeo = cbox(0.005, 0.0006, 0.0016, 0.0002);
  ledDefs.forEach((d, i) => {
    const g = partGroup('led-' + d.id, d.name, d.desc);
    const x = (i - (ledDefs.length - 1) / 2) * 0.015;
    const mat = new THREE.MeshStandardMaterial({ color: 0x24402c, roughness: 0.35, emissive: 0x35ff6a, emissiveIntensity: 0 });
    const led = mesh(ledGeo, mat, x, H + 0.0006, STRIP_Z + 0.0032);
    led.castShadow = false;
    led.userData.ledId = d.id; led.userData.onColor = 0x35ff6a;
    g.add(led);
    text.push({ w: 0.011, d: 0.0042, x, y: H + 0.0007, z: STRIP_Z - 0.0022, draw: word(d.text, 2.9, '#cfd4d8') });
    strip.add(g); leds.push(led);
  });

  // ---- RJ45 jacks ----
  const ports = [];
  const rearText = (t, x, size = 2.7, color = '#4a4f55', w = 0.015) => text.push({ w, d: 0.0036, m: rear(x, 0.02685, REAR_Z - 0.0001), draw: word(t, size, color) });
  for (const p of portDefs) {
    const g = partGroup('port-' + p.id, p.name, p.desc), k = new Kit();
    const bezel = rrect(14.6 * mm, 14.6 * mm, 0.6 * mm, 0, 1.45 * mm); bezel.holes.push(rj45Path(0, 0));
    k.at(rear(p.x, PORT_CY)); k.add(p.mat, extrude(bezel, 0.6 * mm, 0.15 * mm, 3, -0.3 * mm)); k.at(rear(p.x, PORT_CY, REAR_Z + 0.2 * mm)); rj45Inside(k, M, 13 * mm); k.into(g);
    rearText(p.text, p.x, 2.7, p.id === 'wan' ? '#1d5fb8' : '#4a4f55');
    root.add(g);
    ports.push({ id: p.id, type: 'rj45', label: p.label, desc: p.desc, pos: [p.x, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
  }

  // ---- DC jack ----
  {
    const desc = '전원 어댑터의 5.5/2.1mm 배럴 플러그를 꽂는 DC 입력 잭입니다. 보통 12V 1A 정도의 전원을 받아 공유기를 구동합니다.';
    const g = partGroup('port-dc', 'DC 전원 잭', desc), k = new Kit();
    k.at(rear(DC_X, PORT_CY)); barrel(k, M, { size: DC_SIZE, depth: DC_DEPTH }); k.into(g);
    rearText('DC 12V', DC_X);
    root.add(g);
    ports.push({ id: 'dc', type: 'dc-barrel', label: 'DC 12V 전원', desc, pos: [DC_X, PORT_CY, REAR_Z - 0.0003], dir: [0, 0, -1], up: [0, 1, 0] });
  }

  // ---- rear buttons ----
  {
    const g = partGroup('power-button', '전원 버튼', '공유기 전원을 켜고 끄는 누름 스위치입니다.'), k = new Kit(), R = [Math.PI / 2, 0, 0];
    k.at(rear(0.0445, PORT_CY)); k.add(M.plastic, lathe([[4.7 * mm, 0], [4.7 * mm, 0.4 * mm], [4.4 * mm, 0.6 * mm], [3.9 * mm, 0.6 * mm], [3.8 * mm, -0.5 * mm]], 28), 0, 0, 0, ...R);
    k.add(M.rubber, lathe([[3.55 * mm, -0.5 * mm], [3.55 * mm, 2.1 * mm], [3.2 * mm, 2.5 * mm], [2.4 * mm, 2.4 * mm], [0, 2.2 * mm]], 28), 0, 0, 0, ...R); k.into(g);
    rearText('ON/OFF', 0.0445, 2.3);
    root.add(g);
  }
  {
    const g = partGroup('reset-button', 'WPS / 초기화 버튼', '짧게 누르면 비밀번호 없이 무선 기기를 연결하는 WPS가 시작되고, 10초쯤 길게 누르면 공유기 설정이 공장 초기값으로 돌아갑니다.'), k = new Kit();
    const ring = rrect(10.6 * mm, 5.6 * mm, 1.6 * mm); ring.holes.push(hole(9.3 * mm, 4.3 * mm, 1.1 * mm));
    k.at(rear(-0.064, PORT_CY)); k.add(M.plastic, extrude(ring, 0.8 * mm, 0.15 * mm, 4, -0.3 * mm)); k.add(M.rubber, extrude(rrect(9 * mm, 4 * mm, 1 * mm), 2.8 * mm, 0.4 * mm, 4, -0.5 * mm)); k.into(g);
    rearText('WPS/RESET', -0.064, 2.3, '#4a4f55', 0.018);
    root.add(g);
  }
  // regulatory label underneath
  text.push({ w: 0.07, d: 0.04, m: frame([0, FOOT - 0.0001, 0], [0, -1, 0], [0, 0, 1]), draw: g => {
    g.fillStyle = '#f4f4f2'; g.fillRect(-35, -20, 70, 40); g.fillStyle = '#222'; silkText(g, 'NETLAB  AC1200', -32, -15, 4, { align: 'left' });
    ['Model: NL-AC1200', 'Power: 12V DC 1A', 'SSID: BoardLab', 'http://192.168.0.1'].forEach((t, i) => silkText(g, t, -32, -8 + i * 5, 3, { align: 'left', bold: false }));
    for (let i = 0; i < 46; i++) if ((i * 13) % 7 > 2) g.fillRect(-32 + i * 0.8, 12, 0.5, 6);
  } });

  // ---- antennas ----
  const antDesc = '2.4GHz/5GHz 전파를 내보내고 받는 외장 다이폴 안테나입니다. 세워 두면 수평 방향으로 전파가 고르게 퍼지며, 여러 개를 함께 써서(MIMO) 속도와 도달 거리를 높입니다.';
  // moulded paddle: round collar at the hinge, flattened and slightly tapered above it
  const paddle = lathe([[0, 12 * mm], [5.2 * mm, 12 * mm], [5.5 * mm, 12.6 * mm], [5.2 * mm, 40 * mm], [4.5 * mm, 100 * mm], [3.7 * mm, 163 * mm], [3.4 * mm, 169 * mm], [2.4 * mm, 172.4 * mm], [0, 173.2 * mm]], 22);
  const antTops = [];
  function addAntenna(n, x, z, yaw, tilt) {
    const g = partGroup('antenna' + n, `Wi-Fi 안테나 ${n}`, antDesc);
    g.position.set(x, BODY_CY, z); g.rotation.y = yaw;         // local -Z points away from the body
    const k0 = new Kit(), k1 = new Kit();
    k0.at(frame([0, 0, 0.0004], [0, 0, -1], [0, 1, 0]));
    k0.add(M.shell, lathe([[7.4 * mm, 0], [7.4 * mm, 1.4 * mm], [6.8 * mm, 2 * mm], [5.5 * mm, 2 * mm], [5.5 * mm, 7 * mm], [5 * mm, 7.6 * mm], [0, 7.6 * mm]], 24), 0, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) k0.add(M.shell, cbox(2.2 * mm, 9.6 * mm, 11 * mm, 0.8 * mm), s * 4.4 * mm, 0, 10.6 * mm);
    k0.into(g);
    const piv = new THREE.Group(); piv.position.z = -0.0115; piv.rotation.x = -tilt; g.add(piv);
    k1.add(M.shell, new THREE.CylinderGeometry(4.6 * mm, 4.6 * mm, 6.2 * mm, 20), 0, 0, 0, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) k1.add(M.metal, new THREE.CylinderGeometry(1.5 * mm, 1.5 * mm, 0.5 * mm, 14), s * 5.6 * mm, 0, 0, 0, 0, Math.PI / 2);
    k1.add(M.shell, cbox(6.2 * mm, 9 * mm, 7.4 * mm, 0.6 * mm), 0, 5 * mm, 0);
    k1.add(M.shell, lathe([[0, 7 * mm], [5.4 * mm, 7 * mm], [5.8 * mm, 7.6 * mm], [5.8 * mm, 11.4 * mm], [5.4 * mm, 12 * mm]], 22), 0, 0, 0);
    k1.into(piv);
    const b = mesh(paddle, M.shell); b.scale.z = 0.66; piv.add(b);
    root.add(g);
    g.updateMatrixWorld(true);
    antTops.push(new THREE.Vector3(0, 0.091, 0).applyMatrix4(piv.matrixWorld));
  }
  addAntenna(1, -0.098, REAR_Z, 0, 0.06);
  addAntenna(2, 0.098, REAR_Z, 0, 0.06);
  addAntenna(3, -W / 2, -0.030, -Math.PI / 2, 0.2);
  addAntenna(4, W / 2, -0.030, Math.PI / 2, 0.2);
  const ac = antTops.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / antTops.length);

  const print = prints(text, 14); if (print) root.add(print);

  // ---- metadata ----
  const bb = new THREE.Box3().setFromObject(root);
  const sz = bb.getSize(new THREE.Vector3());
  Object.assign(root.userData, {
    kind: 'peripheral',
    peripheralType: 'router',
    title: 'Wi-Fi 공유기',
    desc: '가정용 듀얼밴드 무선 공유기입니다. WAN 포트로 들어온 인터넷을 LAN 포트 4개와 Wi-Fi로 나눠 주고, 연결된 보드에 DHCP로 IP 주소를 자동 할당합니다. 보드를 LAN 포트에 꽂거나 Wi-Fi로 접속하면 네트워크에 연결됩니다.',
    part: { id: 'router', name: 'Wi-Fi 공유기', desc: '인터넷 회선을 여러 기기가 유선(LAN)·무선(Wi-Fi)으로 함께 쓰도록 나눠 주는 장치입니다. 연결된 기기에 IP 주소를 자동으로 나눠 줍니다.' },
    size: { x: W, y: H, z: D },
    sizeWithAntennas: { x: +sz.x.toFixed(4), y: +sz.y.toFixed(4), z: +sz.z.toFixed(4) },
    cables: [],
    ports,
    leds,
    antenna: [+ac.x.toFixed(4), +ac.y.toFixed(4), +ac.z.toFixed(4)],
  });
  return root;
}

export default build;
