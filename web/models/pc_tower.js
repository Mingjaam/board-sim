// Desktop workstation PC (mid tower, 200 x 420 x 400 mm) standing on the desk.
// Front faces +Z, tempered glass toward -X with the machine visible behind it. Front panel:
// power button, two USB ports. Back: two USB ports, HDMI out (on the graphics card), Ethernet,
// and the captive mains cord. Units: metres, Y up.
import * as THREE from 'three';
import { Kit, std, part, mesh, mm, rrect, hole, circle, extrude, slab, latheZ, box, cbox, cyl, frame, screw, usbA, hdmi, rj45Path, rj45Inside, chip, ecap, smd, fan, perfTex, pcbTex, silkText, canvasTex, decal, wire } from './detail.js';

const W = 0.2, H = 0.42, D = 0.4;
const Y0 = 0.012, T = 0.0016;             // feet height, sheet thickness

export function build() {
  const root = new THREE.Group();
  root.name = 'pc_tower';
  const shell = std(0x1b1d21, 0.55, 0.35), panel = std(0x121316, 0.4, 0.35), inside = std(0x26282d, 0.7, 0.3), steel = std(0xb4b8be, 0.38, 0.9), dark = std(0x050506, 0.9);
  const M = { metal: steel, dark, gold: std(0xd7ae4e, 0.32, 1), plastic: std(0x17181a, 0.6), black: std(0x141518, 0.6), blade: std(0x202329, 0.5), ic: std(0x17181a, 0.45), mark: std(0x55585c, 0.6), tin: std(0xc3c7cb, 0.35, 0.95), inner: std(0x3c3f44, 0.55, 0.7) };
  const blue = std(0x1b56c9, 0.5), glass = new THREE.MeshPhysicalMaterial({ color: 0x2b3440, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.26, clearcoat: 1, clearcoatRoughness: 0.03 });
  const glowMat = std(0x12202c, 0.4, 0, { emissive: 0x38c8ff, emissiveIntensity: 0 });
  const mid = Y0 + (H - Y0) / 2, ih = H - Y0;

  // ---- case: folded sheets around an open volume -----------------------------------
  const body = part('case', 'PC 본체 (미들 타워)', '개발용 워크스테이션 PC입니다. 보드와 같은 네트워크에 연결해 SSH로 접속하거나, USB 시리얼 케이블로 보드의 콘솔을 봅니다.');
  let k = new Kit();
  k.add(shell, cbox(T, ih - 0.004, D - 0.004, 0.5 * mm), W / 2 - T / 2, mid, 0);                                     // right side panel
  const top = rrect(W, D, 0.004); top.holes.push(hole(W - 0.06, D - 0.12, 0.006, 0, -0.01));
  k.add(shell, slab(top, 0.004, 0.0009, 4), 0, H - 0.004, 0);
  k.add(shell, slab(rrect(W, D, 0.004), 0.003, 0.0008, 4), 0, Y0, 0);
  k.add(inside, box(0.0012, ih - 0.02, D - 0.03), W / 2 - 0.022, mid, 0);                                            // motherboard tray
  k.add(inside, box(W - 0.026, 0.0015, D - 0.02), -0.011, 0.118, 0);                                                 // power supply shroud
  k.add(inside, box(0.0015, 0.1, D - 0.02), -W / 2 + 0.003, 0.066, 0);
  k.add(shell, cbox(0.006, ih - 0.004, 0.008, 0.6 * mm), -W / 2 + 0.003, mid, D / 2 - 0.004);                        // posts the glass closes on
  k.add(shell, cbox(0.006, ih - 0.004, 0.008, 0.6 * mm), -W / 2 + 0.003, mid, -D / 2 + 0.004);
  k.add(shell, cbox(0.006, 0.01, D - 0.01, 0.6 * mm), -W / 2 + 0.003, H - 0.008, 0);
  k.add(shell, cbox(0.006, 0.01, D - 0.01, 0.6 * mm), -W / 2 + 0.003, Y0 + 0.006, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.add(M.black, slab(rrect(0.03, 0.05, 0.006), 0.0095, 0.001, 5), sx * (W / 2 - 0.03), 0.0025, sz * (D / 2 - 0.05));
    k.add(dark, slab(rrect(0.024, 0.044, 0.005), 0.0026, 0.0006, 4), sx * (W / 2 - 0.03), 0, sz * (D / 2 - 0.05));
  }
  for (const y of [0.05, H - 0.03]) { k.at(frame([W / 2 - 0.004, y, -D / 2 - 0.0005], [0, 0, -1])); k.add(M.black, latheZ([[0, 0], [0.0042, 0], [0.0042, 0.004], [0.0034, 0.005], [0, 0.005]], 14)); k.at(); }   // thumb screws
  k.into(body);
  const mesh1 = perfTex('#24262b', '#050506', 28, 28 * (D - 0.12) / (W - 0.06) * 0.577);
  const filter = mesh(new THREE.PlaneGeometry(W - 0.06, D - 0.12), std(0xffffff, 0.75, 0.1, { map: mesh1 }), 0, H - 0.0014, 0.01); filter.rotation.x = -Math.PI / 2; filter.castShadow = false;
  body.add(filter);
  root.add(body);

  // ---- what is behind the glass --------------------------------------------------------
  const guts = part('internals', '내부 부품', '메인보드, CPU 공랭 쿨러, 메모리, 그래픽카드입니다. 그래픽카드의 HDMI 단자가 뒤로 나와 있습니다.');
  {
    k = new Kit();
    const bx = W / 2 - 0.029, mbTex = pcbTex(0.23, 0.24, { mask: '#101215', copper: '#1b1e23', via: '#5e5a48', px: 4.2, seed: 5, density: 0.35, silk: g => { silkText(g, 'WORKSTATION B1', -40, 96, 5); silkText(g, 'DDR5', 52, -84, 4); } });
    const mb = mesh(box(0.0016, 0.24, 0.23), std(0x101215, 0.6), bx, 0.285, -0.075); guts.add(mb);
    const face = decal(0.23, 0.24, mbTex, { rough: 0.5 }); face.rotation.y = -Math.PI / 2; face.position.set(bx - 0.001, 0.285, -0.075); guts.add(face);
    // everything on the board stands along -X: frame with y -> -X
    const F = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0)).setPosition(bx - 0.001, 0.285, -0.075);
    k.at(F);
    k.add(M.black, cbox(0.05, 0.03, 0.14, 0.002), -0.088, 0.015, -0.045);                                             // rear I/O cover
    k.add(panel, cbox(0.022, 0.022, 0.09, 0.0015), -0.05, 0.011, -0.075); for (let i = 0; i < 7; i++) k.add(shell, box(0.0225, 0.0012, 0.092), -0.05, 0.006 + i * 0.0024, -0.075);
    for (let i = 0; i < 4; i++) { k.add(M.black, cbox(0.005, 0.007, 0.135, 0.0005), 0.056 + i * 0.0095, 0.0035, -0.04); }
    for (const i of [1, 3]) { k.add(M.black, cbox(0.0062, 0.034, 0.132, 0.0012), 0.056 + i * 0.0095, 0.024, -0.04); k.add(glowMat, cbox(0.0064, 0.0035, 0.128, 0.0012), 0.056 + i * 0.0095, 0.0428, -0.04); }
    k.add(M.black, cbox(0.012, 0.012, 0.05, 0.0008), 0.105, 0.006, -0.03);
    for (let i = 0; i < 9; i++) ecap(k, M, 0.0032, 0.008, -0.03 + (i % 5) * 0.008, 0, i < 5 ? -0.108 : 0.012);
    chip(k, M, 0.014, 0.014, 0.0012, 0.07, 0, 0.09, { sides: 4, pitch: 0.0012 });
    k.add(steel, cbox(0.034, 0.006, 0.034, 0.0008), 0.085, 0.003, 0.055);
    // tower cooler: base, four heat pipes, fin stack, fan
    k.add(M.tin, cbox(0.04, 0.012, 0.04, 0.001), 0, 0.012, -0.05);
    for (let i = 0; i < 26; i++) k.add(M.tin, box(0.052, 0.0005, 0.112), 0.006, 0.036 + i * 0.0027, -0.05);
    k.add(M.black, cbox(0.054, 0.0022, 0.114, 0.0006), 0.006, 0.108, -0.05);
    for (const z of [-0.082, -0.061, -0.039, -0.018]) k.add(M.gold, wire([[0, 0.01, -0.05 + (z + 0.05) * 0.5], [0, 0.02, z], [0.004, 0.04, z], [0.004, 0.1085, z]], 0.003, 14, 8));
    k.at(new THREE.Matrix4().multiplyMatrices(F, frame([0.058, 0.066, -0.05], [1, 0, 0], [0, 1, 0]))); fan(k, M, 0.092, 0.022, 9);
    // graphics card, horizontal under the cooler
    k.at();
    k.add(M.black, cbox(0.112, 0.036, 0.262, 0.003), 0.008, 0.196, -0.054);
    k.add(shell, cbox(0.113, 0.002, 0.263, 0.0007), 0.008, 0.215, -0.054);
    k.add(steel, cbox(0.0008, 0.005, 0.14, 0.0003), -0.0484, 0.205, -0.03);
    for (const z of [-0.105, -0.015, 0.05]) { k.at(frame([0.008, 0.1782, z], [0, -1, 0], [0, 0, 1])); fan(k, M, 0.08, 0.006, 0); }
    k.at();
    k.add(glowMat, cbox(0.0012, 0.0026, 0.07, 0.0004), -0.0487, 0.189, 0.03);
    // sleeved cables from the shroud
    for (let i = 0; i < 6; i++) k.add(M.black, wire([[0.03 - i * 0.004, 0.118, 0.135], [0.034 - i * 0.004, 0.2, 0.12], [0.05, 0.29 - i * 0.005, 0.075], [0.066, 0.3 - i * 0.005, 0.034]], 0.0018, 16, 6));
    k.add(M.black, wire([[-0.02, 0.118, 0.1], [-0.036, 0.16, 0.092], [-0.034, 0.21, 0.082], [-0.02, 0.217, 0.07]], 0.003, 14, 7));
    k.into(guts);
    const gl = decal(0.09, 0.012, canvasTex(512, 68, (g, w, h) => { g.fillStyle = '#141518'; g.fillRect(0, 0, w, h); g.fillStyle = '#d6dade'; g.font = 'bold 44px Arial'; g.textBaseline = 'middle'; g.fillText('COMPUTE  RTX', 14, h / 2 + 2); }), { rough: 0.45 });
    gl.rotation.y = -Math.PI / 2; gl.position.set(-0.0482, 0.196, -0.11); guts.add(gl);
  }
  root.add(guts);

  // ---- tempered glass ----------------------------------------------------------------
  const side = part('side-glass', '강화유리 옆판', '내부가 보이는 강화유리 패널입니다. 전원이 들어오면 안쪽 팬 조명이 켜집니다.');
  const pane = mesh(cbox(0.003, H - 0.03, D - 0.006, 0.0006), glass, -W / 2 - 0.0016, mid, 0); pane.castShadow = false; side.add(pane);
  k = new Kit();
  for (const y of [Y0 + 0.02, H - 0.022]) for (const z of [-D / 2 + 0.014, D / 2 - 0.014]) { k.at(frame([-W / 2 - 0.0002, y, z], [-1, 0, 0])); k.add(steel, latheZ([[0, 0], [0.005, 0], [0.005, 0.0022], [0.0042, 0.0029], [0, 0.0029]], 20)); }
  k.at();
  const FANS = [[0.33, 0], [0.205, 0], [0.08, 0]];
  for (const [y] of FANS) { k.at(frame([0, y, D / 2 - 0.006], [0, 0, 1])); fan(k, M, 0.12, 0.024, 9); k.add(glowMat, new THREE.TorusGeometry(0.0565, 0.0018, 5, 36), 0, 0, 0.0004); k.add(glowMat, new THREE.TorusGeometry(0.0565, 0.0018, 5, 36), 0, 0, -0.0244); }
  k.at(frame([-0.02, 0.335, -D / 2 + 0.003], [0, 0, -1])); fan(k, M, 0.1, 0.022, 9);
  k.into(side);
  root.add(side);

  // ---- front panel --------------------------------------------------------------------
  const front = part('front-panel', '전면 패널', '전원 버튼과 USB 포트 두 개가 있습니다.');
  const fz = D / 2 - 0.001, UX = [-0.045, -0.02], UY = H - 0.04;
  k = new Kit();
  const fs = rrect(W - 0.004, ih - 0.004, 0.005, 0, mid);
  fs.holes.push(hole(W - 0.034, 0.3, 0.004, 0, 0.186));
  for (const x of UX) fs.holes.push(hole(0.0133, 0.006, 0.0005, x, UY));
  fs.holes.push(circle(0.0019, 0.004, UY), circle(0.0088, 0.06, UY));
  k.add(panel, extrude(fs, 0.0075, 0.0014, 8), 0, 0, fz);
  k.add(dark, box(0.13, 0.03, 0.001), 0, UY, fz + 0.0005);
  k.add(steel, latheZ([[0.0088, 0], [0.0088, 0.0072], [0.0078, 0.0077], [0.0078, 0]], 32), 0.06, UY, fz);
  k.add(steel, latheZ([[0.0029, 0], [0.0029, 0.0069], [0.0019, 0.0069], [0.0019, 0]], 18), 0.004, UY, fz);
  k.into(front);
  const ft = perfTex('#1c1e22', '#030304', 34, 34 * 0.3 / (W - 0.034) * 0.577, 0.36);
  const grille = mesh(new THREE.PlaneGeometry(W - 0.034, 0.3), std(0xffffff, 0.5, 0.3, { map: ft, side: THREE.DoubleSide }), 0, 0.186, fz + 0.0052); grille.castShadow = false; front.add(grille);
  const led = mesh(latheZ([[0, 0], [0.0072, 0], [0.0072, 0.0022], [0.0066, 0.0028], [0, 0.0023]], 32), std(0x20262c, 0.3, 0, { emissive: 0x7ad7ff, emissiveIntensity: 0 }), 0.06, UY, D / 2 + 0.0035);
  led.castShadow = false;
  led.userData.part = { id: 'power-button', name: '전원 버튼', desc: '전원 코드가 켜진 멀티탭에 꽂혀 있으면 불이 들어옵니다.' };
  front.add(led);
  root.add(front);

  const USB = 'USB 포트. 키보드·마우스나 USB 시리얼 케이블을 꽂습니다.';
  const ports = [];
  const usb = (id, label, x, y, z, dz) => {
    const p = part(id, label, USB), q = new Kit().at(frame([x, y, z], [0, 0, dz])); usbA(q, M, { usb3: true, blue }); q.into(p); root.add(p);
    ports.push({ id, type: 'usb-a', label, desc: USB, pos: [x, y, z + dz * 0.001], dir: [0, 0, dz], up: [0, 1, 0] });
  };
  usb('usb1', '앞 USB ①', UX[0], UY, D / 2 + 0.0055, 1);
  usb('usb2', '앞 USB ②', UX[1], UY, D / 2 + 0.0055, 1);

  // ---- back: I/O plate, card slots, exhaust fan, power supply -------------------------
  const back = part('rear-io', '후면 입출력', '메인보드의 USB·랜 단자와 그래픽 출력(HDMI)이 있습니다.');
  const bz = -D / 2, IOX = 0.058;
  {
    k = new Kit();
    const s = rrect(W - 0.002, ih - 0.004, 0.003, 0, mid);
    s.holes.push(hole(0.044, 0.154, 0.001, -IOX, 0.3205), circle(0.045, 0.02, 0.335), hole(0.111, 0.1235, 0.001, -0.01, 0.1785), hole(0.15, 0.086, 0.002, 0, 0.066));
    k.at(frame([0, 0, bz + T], [0, 0, -1]));                                     // seen from behind: x runs the other way
    k.add(shell, extrude(s, T, 0.0003, 10));
    const io = rrect(0.0445, 0.155, 0.0012, -IOX, 0.3205);                       // I/O shield with its cut-outs
    for (const y of [0.35, 0.335]) io.holes.push(hole(0.0131, 0.0058, 0.0004, -IOX, y));
    io.holes.push(hole(0.0165, 0.0155, 0.0006, -IOX, 0.3115), hole(0.017, 0.0075, 0.001, -IOX, 0.377), circle(0.0032, -IOX - 0.008, 0.262), circle(0.0032, -IOX + 0.004, 0.262), circle(0.0032, -IOX - 0.008, 0.25), circle(0.0032, -IOX + 0.004, 0.25));
    k.add(steel, extrude(io, 0.0012, 0.0003, 10), 0, 0, 0.0006);
    k.add(dark, box(0.04, 0.15, 0.001), -IOX, 0.318, -0.0145);
    for (const [dx, y, c] of [[-0.008, 0.262, M.tin], [0.004, 0.262, blue], [-0.008, 0.25, M.gold], [0.004, 0.25, M.black]]) k.add(c, latheZ([[0.0031, -0.004], [0.0031, 0.0012], [0.0019, 0.0012], [0.0019, -0.004]], 16), -IOX + dx, y, 0);
    for (let i = 0; i < 6; i++) {                                                // expansion slot covers; two belong to the graphics card
      const y = 0.1275 + i * 0.0205, c = rrect(0.11, 0.0175, 0.0008, -0.01, y);
      if (y > 0.205 && y < 0.22) c.holes.push(hole(0.015, 0.0062, 0.0004, -0.02, 0.21));
      else for (let j = 0; j < 12; j++) c.holes.push(hole(0.0055, 0.009, 0, -0.055 + j * 0.0082, y));
      k.add(steel, extrude(c, 0.001, 0, 1), 0, 0, 0.0004);
      screw(k, M.tin, dark, 0.0032, 0.0018, 'ph', 0.0505, y, 0.0012, i);
    }
    k.add(dark, box(0.122, 0.132, 0.0008), -0.01, 0.1785, -0.004);
    for (const r of [0.012, 0.0205, 0.029, 0.0375, 0.0445]) k.add(M.black, new THREE.TorusGeometry(r, 0.0008, 4, 32), 0.02, 0.335, T + 0.0004);          // fan guard
    for (const a of [Math.PI / 4, -Math.PI / 4]) k.add(M.black, box(0.112, 0.0016, 0.0014), 0.02, 0.335, T - 0.0002, 0, 0, a);
    for (const [a, b] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) screw(k, M.black, dark, 0.0035, 0.0016, 'ph', 0.02 + a * 0.041, 0.335 + b * 0.041, T, a);
    // power supply: hex vent, IEC inlet, switch
    const ps = rrect(0.15, 0.086, 0.002, 0, 0.066); ps.holes.push(hole(0.028, 0.021, 0.002, -0.05, 0.06), hole(0.0135, 0.02, 0.001, -0.05, 0.089), hole(0.088, 0.07, 0.003, 0.018, 0.066));
    k.add(M.black, extrude(ps, 0.0014, 0.0003, 6), 0, 0, 0);
    k.add(M.plastic, box(0.0125, 0.019, 0.003), -0.05, 0.089, -0.0006, 0.12);
    for (const [a, b] of [[-0.069, 0.103], [0.069, 0.103], [-0.069, 0.03], [0.069, 0.03]]) screw(k, M.tin, dark, 0.0032, 0.0014, 'ph', a, b, 0.0013, b * 30);
    k.into(back);
    const pv = mesh(new THREE.PlaneGeometry(0.088, 0.07), std(0xffffff, 0.6, 0.3, { map: perfTex('#1d1f23', '#020203', 13, 13 * 0.07 / 0.088 * 0.577, 0.4) }), -0.018, 0.066, bz + 0.0012); pv.rotation.y = Math.PI; pv.castShadow = false; back.add(pv);
    const plug = new Kit().at(frame([0.05, 0.06, bz + T], [0, 0, -1]));          // the captive cord's moulded connector
    plug.add(M.black, extrude(rrect(0.0265, 0.0195, 0.003), 0.006, 0.001, 5), 0, 0, -0.004); plug.into(back);
  }
  root.add(back);
  usb('usb3', '뒤 USB ①', IOX, 0.35, bz - 0.0012, -1);
  usb('usb4', '뒤 USB ②', IOX, 0.335, bz - 0.0012, -1);
  const eth = part('eth', '이더넷 (RJ45)', '랜 케이블로 공유기·스위치·보드와 연결합니다.');
  {
    const q = new Kit().at(frame([IOX, 0.31, bz - 0.001], [0, 0, -1])), s = rrect(0.0162, 0.0152, 0.0005, 0, 0.0015); s.holes.push(rj45Path());
    q.add(steel, extrude(s, 0.0012, 0.0002, 3), 0, 0, -0.0008); rj45Inside(q, M, 0.012); q.into(eth);
  }
  root.add(eth);
  ports.push({ id: 'eth', type: 'rj45', label: '이더넷', desc: '랜 케이블로 공유기·스위치·보드와 연결합니다. 같은 네트워크의 보드에 SSH로 접속할 수 있습니다.', pos: [IOX, 0.31, bz - 0.0015], dir: [0, 0, -1], up: [0, 1, 0] });
  const hd = part('hdmi', 'HDMI 출력', '모니터의 HDMI 케이블을 꽂으면 PC 화면이 나옵니다.');
  { const q = new Kit().at(frame([0.02, 0.21, bz - 0.0008], [0, 0, -1])); hdmi(q, M); q.into(hd); }
  root.add(hd);
  ports.push({ id: 'hdmi', type: 'hdmi', label: 'HDMI 출력', desc: '모니터의 HDMI 케이블을 꽂으면 PC 화면이 나옵니다.', pos: [0.02, 0.21, bz - 0.0015], dir: [0, 0, -1], up: [0, 1, 0] });

  Object.assign(root.userData, {
    kind: 'peripheral', peripheralType: 'pc_tower', title: '워크스테이션 PC',
    desc: '개발용 데스크톱 PC입니다. 모니터를 연결하고 더블클릭하면 PC 화면이 열립니다. 랜으로 이어진 보드에 SSH 접속, USB 시리얼 콘솔, 성능 측정을 할 수 있습니다.',
    size: { x: W, y: H, z: D }, ports, led, glow: glowMat,
    cables: [{ id: 'ac', plugType: 'ac', origin: [0.05, 0.06, -D / 2 - 0.002], dir: [0, 0, -1], length: 1.8 }],
  });
  root.userData.part = { id: 'pc_tower', name: root.userData.title, desc: root.userData.desc };
  return root;
}
