// NVIDIA Jetson Nano Developer Kit B01 (P3450 = P3449-B01 carrier + P3448 module + heatsink)
// Procedural Three.js model.  Units: metres, Y up, PCB in the XZ plane, I/O edge faces -Z.
//
// ---------------------------------------------------------------------------------------------
// COORDINATES USED WHILE MODELLING ("board coordinates", millimetres)
//   lx : along the I/O edge, 0 = board edge next to the DC jack (J25), 100 = edge next to J41/J28
//   ly : distance from the I/O (port) edge of the PCB, 0..79
//   h  : height above the TOP surface of the carrier PCB
//   model X = 50 - lx,  model Z = ly - 39.5,  model Y = h + (pcb top)      (a proper rotation)
//
// SOURCES
//  [S1] NVIDIA PCB layout screenshot of the P3449 carrier with dimensions, posted by NVIDIA staff
//       (dusty_nv) – hole pattern 86 x 58 mm, 4x d2.75 NPTH, board edges -4/+96 and -17/+62 mm from
//       the hole origin (=> 100 x 79 mm), module standoff holes at x = 12.20 / 75.80.
//       https://forums.developer.nvidia.com/t/jetson-nano-dev-kit-mounting-holes/239242
//       https://global.discourse-cdn.com/nvidia/original/3X/f/f/ffeda5153dce60b64d4447e915e688e8fbd2033d.jpeg
//       The same screenshot shows the B01 footprints (J50 1x12 row, two CSI footprints, J15, J41 pads
//       with the 3V3 net (pins 1 and 17) highlighted -> pin-1 location).
//  [S2] Mesh of the dev kit taken from NVIDIA's own CAD (JetBot Gazebo model, carrier rev A02), split
//       per component by forum user lmeinel.  Bounding boxes / outlines were measured from it:
//       PCB 100 x 79 x 1.58, all rear connectors, 40-pin header, SO-DIMM socket, standoffs, module
//       69.6 x 45 x 1.2 and the complete heatsink extrusion profile + fan holes.
//       https://forums.developer.nvidia.com/t/3d-cad-step-model-for-jetson-nano/71811
//  [S3] Jetson Nano module data sheet DA-09366-001 v1.1, section 5.5 package drawing (69.6 x 45 mm,
//       hole positions, SoC position and 1.51 mm SoC height).
//       https://openzeka.com/en/wp-content/uploads/2022/08/JetsonNano_DataSheet_DS09366001v1.1-1.pdf
//  [S4] Jetson Nano Developer Kit User Guide DA_09402_003 (A02): designators, front/rear/top line
//       drawings (DP is the upper, HDMI the lower connector of J6; microSD slot position).
//       https://developer.download.nvidia.com/embedded/L4T/r32-3-1_Release_v1.0/Jetson_Nano_Developer_Kit_User_Guide.pdf
//  [S5] B01 top-view line drawing from the B01 user guide (reproduced by Arducam), scaled with the
//       known 100 x 79 outline / 86 x 58 hole pattern (7.17 px/mm): J49, J13, J48, J50, J38, J15,
//       J18, DS3 positions.   https://www.arducam.com/blog/nvidia-jetson-nano-b01-update-dual-camera/
//  [S6] SBC Model Framework (hominoids), hand-measured Jetson Nano table – cross-check only.
//       https://github.com/hominoids/SBC_Model_Framework
//
// MEASURED (from S1/S2/S3, +-0.2 mm):
//   carrier PCB 100.0 x 79.0 x 1.58 (the often quoted "100 x 80 x 29" is the envelope incl. overhang)
//   mounting holes d2.75 at (lx,ly) = (4,17) (90,17) (4,75) (90,75)
//   J25 DC jack      body lx 1.5..10.4, ly -1.5..13.1, h 0..11.0, barrel axis lx 5.95, h 6.55
//   J6 DP/HDMI stack lx 15.3..32.2, ly -2.0..16.5, h 0..19.3; HDMI centre (23.6, h 3.65), DP (23.8, h 15.4)
//   J32/J33 USB3     shell lx 36.07..49.13 / 53.07..66.13, ly -1.5..15.95, h 0.3..15.5(16.4 lip)
//                    openings 12.5 x 5.3, centres h 3.97 (lower) and 12.55 (upper), tongue in upper half
//   J43 RJ45         lx 69.05..84.8, ly -1.75..19.85, h 0..13.56 (tab-down)
//   J28 micro-USB    centre lx 92.0, ly -0.6..5.4, h 0.15..2.75
//   J41 2x20 header  rows at lx 88.73 (even pins) / 91.27 (odd pins), pin 1 at ly 21.87 (I/O-edge end),
//                    pin 39/40 at ly 70.13, pin tips h 8.64
//   J2 SO-DIMM       body lx 12..85, ly 28.5..37.4, latch arms to ly 54.4, top h 9.2
//   module           lx 13.2..82.8, ly 33.5..78.5, underside h 6.69, 1.2 thick; standoffs (16.2,75.5),(79.8,75.5)
//   heatsink         lx 18.65..77.35, ly 38.6..78.0, h 9.4..26.7, 9 splayed fins, fan holes 32 x 32 mm
//                    at lx 31.95/64.0, ly 42.35/74.35; 4 spring screws at lx 22.2/55.6, ly 45.5/60.4
//   microSD socket   lx 37.0..50.1 at the module's far edge, h 5.25..6.69  (S4 rear view)
// SCALED FROM THE B01 DRAWING S5 (+-0.5 mm):
//   J13 (CAM0) centre ly 35.0, J49 (CAM1) centre ly 59.0, both at lx 2.6..7.0, 22.4 long
//   J48 1x2 at (12.5, 16.75/19.29);  J38 2x2 centre (96.2, 75.1);  J50 1x12 right-angle, solder row
//   ly 68.9, lx 21.6..49.54;  J15 pins ly 24.6, lx 68.39..76.01;  J18 centre (72.4, 54.45), 21.9 long;
//   M.2 stud (42.5, 54.7);  DS3 (97.6, 12.2)
// ESTIMATED (no published number found):
//   PCB corner radius 1.0; lowest solder tail 2.22 below the PCB (S2); CSI connector height 5.5 (+latch);
//   M.2 socket height 4.2 and card slot height; J15 / J48 / J38 / J50 pin and housing heights (standard
//   2.54 mm header parts); micro-USB / HDMI / DP / RJ45 opening shapes (connector standards);
//   every IC, inductor and passive on carrier and module (size and position are plausible, not measured),
//   underside details, all colours.
// ---------------------------------------------------------------------------------------------
import * as THREE from 'three';
import { Kit, mm as MM, rrect, hole, circle, extrude, slab, lathe, latheZ, cbox, frame, screw, usbA, hdmi as hdmiSocket, microB, barrel, rj45Inside, chip, smd, header, pcbTex, silkText, canvasTex, prints, lines, decal } from './detail.js';

const T = 1.58;          // carrier PCB thickness
const TAIL = 2.22;       // longest through-hole tail below the PCB
const Y0 = TAIL + T;     // model-mm height of the carrier top surface
const W = 100, D = 79;
const X = (lx) => 50 - lx;
const Z = (ly) => ly - D / 2;
const Y = (h) => Y0 + h;

function mats() {
  const S = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
  return {
    pcb: S(0x08110e, 0.1, 0.62),
    modPcb: S(0x0a1410, 0.1, 0.62),
    metal: S(0xa9adb1, 0.95, 0.36),
    metalDark: S(0x8d9196, 0.9, 0.4),
    tin: S(0xb4b8bc, 0.8, 0.45),
    gold: S(0xd8b24a, 1.0, 0.3),
    brass: S(0xb99a55, 0.9, 0.4),
    black: S(0x141415, 0.05, 0.7),
    blackGloss: S(0x101011, 0.1, 0.35),
    cavity: S(0x040404, 0.0, 0.95),
    cavityIn: S(0x101112, 0.2, 0.8, { side: THREE.BackSide }),
    usbBlue: S(0x1b56c9, 0.0, 0.5),
    heatsink: new THREE.MeshPhysicalMaterial({ color: 0x17181a, metalness: 0.7, roughness: 0.52, clearcoat: 0.15, clearcoatRoughness: 0.6 }),
    ic: S(0x1a1a1c, 0.1, 0.45),
    capTan: S(0x9a7a50, 0.1, 0.6),
    resBlack: S(0x1c1c1e, 0.1, 0.6),
    inductor: S(0x3a3b3d, 0.3, 0.7),
    ledDim: S(0xb9c7a0, 0.0, 0.35),
    ledGreen: S(0x7dff86, 0.0, 0.4, { emissive: 0x1dff3a, emissiveIntensity: 1.6 }),
    label: S(0xe9e9e6, 0.0, 0.8),
    dark: S(0x040404, 0.0, 0.95), inner: S(0x4a4d52, 0.8, 0.5), plastic: S(0x18191b, 0.0, 0.6), mark: S(0x74777c, 0.0, 0.6), edge: S(0x2c3a2a, 0.0, 0.6),
  };
}

function shadow(m) { m.castShadow = true; m.receiveShadow = true; return m; }

// detailed pieces come from detail.js in metres: fn(kit) builds them inside a metre-sized frame of the mm model
function fine(part, fn, ...more) {
  const g = group(part, ...more), s = new THREE.Group(), k = new Kit();
  s.scale.setScalar(1000); fn(k); k.into(s); g.add(s);
  return g;
}
const at3 = (lx, ly, h) => [X(lx) * MM, Y(h) * MM, Z(ly) * MM];
const spot = (lx, ly, h = 0, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(...at3(lx, ly, h));   // y up, x -> model x
const rear = (lx, h, ly, up = [0, 1, 0]) => frame(at3(lx, ly, h), [0, 0, -1], up);                              // looking out of the I/O edge
// axis aligned box given in board coordinates
function bx(lx0, lx1, ly0, ly1, h0, h1, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(lx1 - lx0), Math.abs(h1 - h0), Math.abs(ly1 - ly0)), mat);
  m.position.set(X((lx0 + lx1) / 2), Y((h0 + h1) / 2), Z((ly0 + ly1) / 2));
  return shadow(m);
}
// vertical cylinder
function cyl(lx, ly, h0, h1, r, mat, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h1 - h0, seg), mat);
  m.position.set(X(lx), Y((h0 + h1) / 2), Z(ly));
  return shadow(m);
}
// instanced boxes: items = [lx, ly, hCentre, rotY?]
function inst(sx, sy, sz, mat, items) {
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(sx, sy, sz), mat, items.length);
  const o = new THREE.Object3D();
  items.forEach((it, i) => {
    o.position.set(X(it[0]), Y(it[2]), Z(it[1]));
    o.rotation.set(0, it[3] || 0, 0);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  });
  m.instanceMatrix.needsUpdate = true;
  m.computeBoundingBox(); m.computeBoundingSphere();
  return shadow(m);
}
function group(part, ...children) {
  const g = new THREE.Group();
  if (part) { g.userData.part = part; g.name = part.id; }
  children.flat().forEach((c) => c && g.add(c));
  return g;
}
// plate in the X/Y plane (seen from the rear), extruded towards +ly, with holes given as [lx,h] lists
function facePlate(lx0, lx1, h0, h1, lyFront, depth, holes, mat) {
  const s = new THREE.Shape();
  s.moveTo(X(lx0), Y(h0)); s.lineTo(X(lx1), Y(h0)); s.lineTo(X(lx1), Y(h1)); s.lineTo(X(lx0), Y(h1)); s.closePath();
  for (const pts of holes) {
    const p = new THREE.Path();
    pts.forEach(([lx, h], i) => (i ? p.lineTo(X(lx), Y(h)) : p.moveTo(X(lx), Y(h))));
    p.closePath();
    s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, Z(lyFront));
  return shadow(new THREE.Mesh(g, mat));
}
// flat plate in the XZ plane given by an outline [[lx,ly]...] and round holes [[lx,ly,r]...]; top at hTop
function flatPlate(outline, holes, hTop, thick, mat, seg = 16) {
  const s = new THREE.Shape();
  outline.forEach(([lx, ly], i) => (i ? s.lineTo(X(lx), Z(ly)) : s.moveTo(X(lx), Z(ly))));
  s.closePath();
  for (const [lx, ly, r] of holes) {
    const p = new THREE.Path();
    p.absarc(X(lx), Z(ly), r, 0, Math.PI * 2, true);
    s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: seg });
  g.rotateX(Math.PI / 2);            // (x, y, z) -> (x, -z, y): shape y becomes model Z, depth goes down
  g.translate(0, Y(hTop), 0);
  return shadow(new THREE.Mesh(g, mat));
}
function roundRect(lx0, lx1, ly0, ly1, r, n = 5) {
  const pts = [];
  const corner = (cx, cy, a0) => { for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  corner(lx1 - r, ly1 - r, 0); corner(lx0 + r, ly1 - r, Math.PI / 2); corner(lx0 + r, ly0 + r, Math.PI); corner(lx1 - r, ly0 + r, 1.5 * Math.PI);
  return pts;
}
const rectPts = (c, hc, w, hh) => [[c - w / 2, hc - hh / 2], [c + w / 2, hc - hh / 2], [c + w / 2, hc + hh / 2], [c - w / 2, hc + hh / 2]];
const circlePts = (c, hc, r, n = 28) => Array.from({ length: n }, (_, i) => [c + Math.cos((i / n) * 2 * Math.PI) * r, hc + Math.sin((i / n) * 2 * Math.PI) * r]);

// ------------------------------------------------------------------------------------------------
// silkscreen (only in a browser)
function drawTopSilk(ctx, P, k) {
  const white = 'rgba(232,236,232,0.95)';
  ctx.strokeStyle = white; ctx.fillStyle = white; ctx.lineWidth = 0.15 * k; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const text = (s, lx, ly, mm = 1.5, rot = 0) => {
    const [x, y] = P(lx, ly);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.font = `${Math.round(mm * k)}px Arial, sans-serif`; ctx.fillText(s, 0, 0); ctx.restore();
  };
  const box = (lx0, lx1, ly0, ly1) => { const [x0, y0] = P(lx1, ly0); const [x1, y1] = P(lx0, ly1); ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); };
  const pad = (lx, ly, r, square) => {
    const [x, y] = P(lx, ly);
    ctx.fillStyle = '#c9a544'; ctx.beginPath();
    if (square) ctx.rect(x - r * k, y - r * k, 2 * r * k, 2 * r * k); else ctx.arc(x, y, r * k, 0, 7);
    ctx.fill(); ctx.fillStyle = white;
  };
  // mounting hole annular keep-outs
  for (const [lx, ly] of [[4, 17], [90, 17], [4, 75], [90, 75]]) { const [x, y] = P(lx, ly); ctx.beginPath(); ctx.arc(x, y, 2.6 * k, 0, 7); ctx.stroke(); }
  // J41 pads + outline + numbers
  for (let i = 0; i < 20; i++) { pad(91.27, 21.87 + i * 2.54, 0.85, i === 0); pad(88.73, 21.87 + i * 2.54, 0.85, false); }
  box(87.2, 92.8, 20.4, 71.6);
  text('J41', 85.2, 62, 1.5, Math.PI / 2);
  text('1', 93.9, 21.9, 1.3); text('2', 86.3, 21.9, 1.3); text('39', 94.1, 70.1, 1.2); text('40', 86.0, 70.1, 1.2);
  // other through-hole pads
  for (let i = 0; i < 12; i++) pad(21.6 + i * 2.54, 68.9, 0.8, i === 0);
  for (let i = 0; i < 4; i++) pad(68.39 + i * 2.54, 24.6, 0.8, i === 0);
  pad(12.5, 16.75, 0.8, true); pad(12.5, 19.29, 0.8, false);
  for (const a of [94.93, 97.47]) for (const b of [73.83, 76.37]) pad(a, b, 0.8, false);
  // designators
  text('J38', 96.2, 71.2, 1.2); text('J50', 54.3, 68.9, 1.3); text('J15', 63.6, 24.6, 1.3); text('J48', 12.5, 22.3, 1.2);
  text('J13', 9.6, 26.2, 1.2, Math.PI / 2); text('CAM0', 9.6, 35.0, 1.2, Math.PI / 2);
  text('J49', 9.6, 50.2, 1.2, Math.PI / 2); text('CAM1', 9.6, 59.0, 1.2, Math.PI / 2);
  text('DS3', 97.4, 14.6, 1.1); text('J2', 48, 26.6, 1.3); text('J18', 72.4, 41.4, 1.3);
  text('J25', 6, 15.2, 1.2); text('J6', 23.7, 18.4, 1.2); text('J32', 42.6, 17.8, 1.2); text('J33', 59.6, 17.8, 1.2); text('J28', 92, 8.0, 1.2);
  // footprints outlines
  box(66.9, 77.5, 22.0, 27.8); box(11.2, 13.8, 15.4, 20.6); box(93.6, 98.8, 72.5, 77.7); box(67.6, 77.2, 43.5, 65.4);
  box(20.2, 50.9, 67.9, 72.3);
}

// ------------------------------------------------------------------------------------------------
export function build() {
  const M = mats();
  const root = new THREE.Group();     // everything in model-mm, scaled to metres below
  const parts = [];
  const add = (g) => { root.add(g); parts.push(g); return g; };

  // ============================== carrier PCB ==============================
  {
    const outline = roundRect(0, W, 0, D, 1.0);
    const holes = [[4, 17, 1.375], [90, 17, 1.375], [4, 75, 1.375], [90, 75, 1.375]];
    const pcb = flatPlate(outline, holes, 0, T, M.pcb);
    const kids = [pcb];
    const tex = pcbTex(W * MM, D * MM, { mask: '#0a1711', copper: '#12261c', via: '#6d6338', px: 18, seed: 41, density: 1.05, silk: g => {
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
      drawTopSilk(g, (lx, ly) => [(X(lx) + 50) * 18, (Z(ly) + D / 2) * 18], 18);
      g.restore();
      silkText(g, 'NVIDIA', X(55), Z(74.5), 2.4); silkText(g, 'P3449-B01', X(66), Z(74.6), 1.3); silkText(g, 'JETSON NANO', X(57), Z(77.3), 1.2);
    } });
    if (tex) {
      const s = new THREE.Shape(outline.map(([lx, ly]) => new THREE.Vector2(X(lx), -Z(ly))));
      for (const [lx, ly, r] of holes) s.holes.push(circle(r, X(lx), -Z(ly)));
      const f = new THREE.ShapeGeometry(s, 10), q = f.attributes.position, uv = f.attributes.uv;
      for (let i = 0; i < q.count; i++) uv.setXY(i, q.getX(i) / W + 0.5, q.getY(i) / D + 0.5);
      f.rotateX(-Math.PI / 2);
      const pl = new THREE.Mesh(f, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.05 })); pl.position.y = Y(0.02); pl.receiveShadow = true;
      kids.push(pl);
    }
    // plated rings round the four mounting holes (top + bottom)
    for (const [lx, ly] of holes) {
      for (const hh of [0.02, -T - 0.02]) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.38, 2.3, 32), M.gold);
        ring.rotation.x = hh > 0 ? -Math.PI / 2 : Math.PI / 2; ring.position.set(X(lx), Y(hh * 2), Z(ly)); ring.receiveShadow = true;
        kids.push(ring);
      }
    }
    // white product label on the underside
    kids.push(bx(52, 76, 42, 56, -T - 0.06, -T, M.label));
    add(group({ id: 'pcb', name: 'P3449-B01 캐리어 보드 PCB', desc: 'Jetson Nano 모듈을 꽂아 쓰는 100 × 79 mm 캐리어(베이스) 기판입니다. 전원, USB, 이더넷, 영상 출력, 40핀 헤더 등 모든 외부 인터페이스가 이 기판에 실려 있습니다. 네 모서리의 지름 2.75 mm 구멍(86 × 58 mm 간격)으로 케이스에 고정합니다.' }, kids));
  }

  // ============================== J25 DC barrel jack ==============================
  {
    const c = 5.95, hc = 6.55, front = -1.5, back = 13.1, cav = 9.5;
    const k = [];
    k.push(facePlate(1.5, 10.4, 0, 11.0, front + 0.6, cav - 0.6, [circlePts(c, hc, 3.2)], M.black));
    k.push(bx(1.5, 10.4, front + cav, back, 0, 11.0, M.black), bx(1.9, 10.0, 6.4, 12.6, 11.0, 11.25, M.black));
    k.push(bx(10.4, 11.5, 4.5, 9.5, 0, 5.2, M.tin));                    // side switch contact tab
    k.push(bx(5.2, 6.7, 11.4, 12.2, -T - 2.0, 0, M.tin), bx(5.2, 6.7, 5.0, 5.8, -T - 2.0, 0, M.tin), bx(9.6, 10.4, 7.6, 9.1, -T - 2.0, 0, M.tin));
    add(group({ id: 'j25', name: 'J25 DC 전원 잭 (5.5 × 2.1 mm)', desc: '5V 4A 어댑터를 꽂는 배럴 잭입니다(센터 플러스, 외경 5.5 / 내경 2.1 mm, 깊이 9.5 mm). J48 점퍼를 꽂아야 이 잭으로 전원이 들어옵니다. USB 장치나 GPU 부하가 많을 때는 마이크로 USB 대신 이쪽을 씁니다.' }, k));
    parts[parts.length - 1].add(fine(null, q => { q.at(rear(c, hc, front + 0.3)); const f = rrect(8.9 * MM, 11 * MM, 0.5 * MM, 0, -1.05 * MM); f.holes.push(circle(3.15 * MM)); q.add(M.black, extrude(f, 0.8 * MM, 0.25 * MM, 14), 0, 0, -0.5 * MM); q.at(rear(c, hc, front + 0.5)); barrel(q, { ...M, plastic: M.black }, { size: 7.4 * MM, r: 3.1 * MM, depth: cav * MM }); }));
  }

  // ============================== J6 DisplayPort (top) + HDMI (bottom) ==============================
  {
    const front = -2.0, back = 16.5, cav = 9.0, cH = 23.6, cD = 23.8;
    const hdmi = [[cH - 7.2, 6.4], [cH + 7.2, 6.4], [cH + 7.2, 3.3], [cH + 5.5, 1.2], [cH - 5.5, 1.2], [cH - 7.2, 3.3]];
    const dp = [[cD - 7.85, 17.75], [cD + 7.85, 17.75], [cD + 7.85, 13.0], [cD - 6.3, 13.0], [cD - 7.85, 14.6]];
    const k = [];
    k.push(facePlate(15.3, 32.2, 0.2, 19.3, front, cav, [hdmi, dp], M.metal));
    k.push(bx(15.3, 32.2, front + cav, back, 0.2, 19.3, M.metal));
    k.push(bx(15.5, 32.0, front + cav - 0.05, front + cav, 0.4, 19.1, M.cavity));
    k.push(bx(cD - 6.3, cD + 6.3, front + 1.0, front + cav, 15.0, 15.95, M.black));   // DP tongue
    k.push(bx(cD - 5.6, cD + 5.6, front + 2.0, front + 5.0, 15.95, 16.0, M.gold));
    k.push(bx(18.2, 29.0, front - 0.02, front, 8.3, 10.8, M.black));                  // plastic window between the two shells
    k.push(fine(null, q => {
      q.at(rear(cH, 3.65, front + 0.32)); hdmiSocket(q, M);
      q.at(rear(cD, 15.38, front + 0.3)); const f = rrect(17 * MM, 6.1 * MM, 0.3 * MM); f.holes.push(hole(15.7 * MM, 4.75 * MM, 0.2 * MM)); q.add(M.metal, extrude(f, 0.6 * MM, 0.12 * MM, 3), 0, 0, -0.45 * MM);
      for (let i = 0; i < 10; i++) q.add(M.gold, new THREE.BoxGeometry(0.4 * MM, 0.08 * MM, 4.5 * MM), (i - 4.5) * MM, 0.6 * MM, -3.6 * MM);
      // folded shield: spring fingers on top and flanks, a rear seam
      for (const x of [19.4, 28]) for (const ly of [1.2, 8.5]) { q.at(spot(x, ly, 19.3)); q.add(M.dark, new THREE.BoxGeometry(2.6 * MM, 0.03 * MM, 5 * MM)); q.add(M.metalDark, cbox(1.8 * MM, 0.22 * MM, 4.4 * MM, 0.08 * MM), 0, 0.1 * MM, 0.2 * MM, 0.05); }
      for (const [x, s] of [[15.3, 1], [32.2, -1]]) for (const h of [4, 14.5]) { q.at(spot(x, 3.5, h)); q.add(M.dark, new THREE.BoxGeometry(0.03 * MM, 2.6 * MM, 5 * MM)); q.add(M.metalDark, cbox(0.22 * MM, 1.8 * MM, 4.4 * MM, 0.08 * MM), s * 0.1 * MM, 0, 0, 0, s * 0.04); }
      q.at(spot(23.75, 7, 19.3)); q.add(M.dark, new THREE.BoxGeometry(0.12 * MM, 0.03 * MM, 18 * MM));
    }));
    for (const lx of [16.2, 20.5, 27, 31.3]) k.push(bx(lx - 0.5, lx + 0.5, 3.5, 4.5, -T - 1.9, 0.2, M.tin));
    add(group({ id: 'j6', name: 'J6 HDMI / DisplayPort 적층 커넥터', desc: '위쪽이 DisplayPort, 아래쪽이 HDMI Type A인 2단 영상 출력 커넥터입니다. 모니터를 연결해 우분투 데스크톱 화면을 볼 때 사용합니다. DVI 변환 어댑터(HDMI→DVI)는 지원하지 않습니다.' }, k));
  }

  // ============================== J32 / J33 dual stacked USB 3.0 Type-A ==============================
  const usbStack = (c, id, name) => {
    const front = -1.5, back = 15.95, cav = 9.0, w = 12.5;
    const up = rectPts(c, 12.55, w + 0.2, 5.5), lo = rectPts(c, 3.97, w + 0.2, 5.5);
    const k = [];
    k.push(facePlate(c - 6.53, c + 6.53, 0.3, 15.5, front, cav, [up, lo], M.metal));
    k.push(bx(c - 6.53, c + 6.53, front + cav, back, 0.3, 15.5, M.metal));
    k.push(bx(c - 5.6, c + 5.6, front + 0.4, back - 4, 15.5, 16.4, M.metal));          // top lip of the shield
    k.push(bx(c - 6.4, c + 6.4, front + cav - 0.05, front + cav, 0.5, 15.3, M.cavity));
    k.push(fine(null, q => {
      for (const h of [12.55, 3.97]) { q.at(rear(c, h, front + 0.2)); usbA(q, { ...M, plastic: M.usbBlue }, { usb3: true, blue: M.usbBlue, w: 13.06 * MM, depth: cav * MM }); }
      for (const dx of [-3, 3]) { q.at(spot(c + dx, 4.6, 16.4)); q.add(M.dark, new THREE.BoxGeometry(2.4 * MM, 0.03 * MM, 6.4 * MM)); q.add(M.metalDark, cbox(1.6 * MM, 0.22 * MM, 5.6 * MM, 0.08 * MM), 0, 0.08 * MM, 0.2 * MM, 0.05); }
      for (const s of [-1, 1]) for (const h of [4, 12.3]) { q.at(spot(c + s * 6.53, 6.5, h)); q.add(M.dark, new THREE.BoxGeometry(0.03 * MM, 2.4 * MM, 6 * MM)); q.add(M.metalDark, cbox(0.22 * MM, 1.6 * MM, 5.2 * MM, 0.08 * MM), -s * 0.08 * MM, 0, 0, 0, -s * 0.04); }
      q.at(spot(c, 14, 15.5)); q.add(M.dark, new THREE.BoxGeometry(10.8 * MM, 0.03 * MM, 0.15 * MM), 0, 0, -2.0 * MM);
      q.at(rear(c, 8.3, front - 0.02)); q.add(M.plastic, cbox(11 * MM, 1.9 * MM, 0.3 * MM, 0.1 * MM));
    }));
    k.push(bx(c - 8.07, c - 6.53, front + 2.2, front + 2.5, 2.2, 6.0, M.metal), bx(c + 6.53, c + 8.07, front + 2.2, front + 2.5, 2.2, 6.0, M.metal)); // EMI flanges
    k.push(bx(c - 8.07, c - 6.53, front + 2.2, front + 2.5, 10.7, 14.5, M.metal), bx(c + 6.53, c + 8.07, front + 2.2, front + 2.5, 10.7, 14.5, M.metal));
    for (const dx of [-6.2, 6.2]) for (const ly of [3.0, 12.5]) k.push(bx(c + dx - 0.4, c + dx + 0.4, ly - 0.6, ly + 0.6, -T - 2.0, 0.3, M.tin));
    return add(group({ id, name, desc: 'USB 3.0 Type-A 포트 2개가 위아래로 쌓인 커넥터입니다. 키보드·마우스·USB 카메라·저장장치 등을 연결합니다. 네 포트 모두 캐리어 보드의 USB 3.0 허브를 거쳐 모듈에 연결되며, 한 스택당 전류는 합계 1A로 제한됩니다.' }, k));
  };
  usbStack(42.6, 'j32', 'J32 USB 3.0 Type-A (2단)');
  usbStack(59.6, 'j33', 'J33 USB 3.0 Type-A (2단)');

  // ============================== J43 RJ45 ==============================
  {
    const c = 76.95, front = -1.75, back = 19.85, cav = 13.0;
    const o = [[c - 5.85, 12.3], [c + 5.85, 12.3], [c + 5.85, 4.3], [c + 3.1, 4.3], [c + 3.1, 2.6], [c + 1.65, 2.6], [c + 1.65, 1.5], [c - 1.65, 1.5], [c - 1.65, 2.6], [c - 3.1, 2.6], [c - 3.1, 4.3], [c - 5.85, 4.3]];
    const k = [];
    k.push(facePlate(69.05, 84.8, 0, 13.56, front, cav, [o], M.metal));
    k.push(bx(69.05, 84.8, front + cav, back, 0, 13.56, M.metal));
    k.push(fine(null, q => {
      q.at(rear(c, 8.3, front + 0.02, [0, -1, 0])); rj45Inside(q, M, 12.6 * MM);                               // tab-down jack: same insert upside down
      q.at(rear(c, 0, front));
      for (const s of [-1, 1]) { q.add(M.ledDim, cbox(3 * MM, 1.9 * MM, 0.3 * MM, 0.1 * MM), s * 5.4 * MM, 2.1 * MM, 0.02 * MM); q.add(M.metalDark, cbox(0.22 * MM, 5 * MM, 0.5 * MM, 0.08 * MM), s * 7.1 * MM, 8.4 * MM, 0.05 * MM); }
      for (const [x, s] of [[69.05, 1], [84.8, -1]]) for (const h of [4.2, 9.2]) { q.at(spot(x, 4.5, h)); q.add(M.dark, new THREE.BoxGeometry(0.03 * MM, 2.6 * MM, 5.4 * MM)); q.add(M.metalDark, cbox(0.24 * MM, 1.8 * MM, 4.6 * MM, 0.08 * MM), s * 0.1 * MM, 0, 0, 0, s * 0.05); }
      q.at(spot(c, 2.6, 13.56)); for (const x of [-4, 4]) { q.add(M.dark, new THREE.BoxGeometry(2.6 * MM, 0.03 * MM, 5.4 * MM), x * MM); q.add(M.metalDark, cbox(1.8 * MM, 0.24 * MM, 4.6 * MM, 0.08 * MM), x * MM, 0.1 * MM, 0, 0.05); }
      q.at(spot(c, 17.6, 13.56)); q.add(M.dark, new THREE.BoxGeometry(15.4 * MM, 0.03 * MM, 0.14 * MM));
    }));
    const tails = []; for (let i = 0; i < 8; i++) tails.push([c - 4.45 + i * 1.27, i % 2 ? 9.6 : 12.1, -T / 2 - TAIL / 2]);
    k.push(inst(0.5, T + TAIL, 0.5, M.tin, tails));
    k.push(cyl(c - 5.715, 6.6, -T - 1.6, 0, 1.55, M.black), cyl(c + 5.715, 6.6, -T - 1.6, 0, 1.55, M.black));
    k.push(bx(68.6, 69.05, 2.5, 4.0, -T - 1.9, 3, M.tin), bx(84.8, 85.25, 2.5, 4.0, -T - 1.9, 3, M.tin));
    add(group({ id: 'j43', name: 'J43 RJ45 기가비트 이더넷', desc: '10/100/1000 Mbps 유선 LAN 잭입니다(트랜스포머 내장). 랜선을 꽂아 네트워크에 연결하며, 무선 랜카드가 없는 기본 구성에서는 이 포트가 유일한 네트워크 통로입니다. PoE 전압은 J38 헤더로만 빠져나옵니다.' }, k));
  }

  // ============================== J28 micro-USB ==============================
  {
    const c = 92.0, front = -0.6, back = 5.4;
    const o = [[c - 3.45, 2.45], [c + 3.45, 2.45], [c + 3.45, 1.35], [c + 2.7, 0.55], [c - 2.7, 0.55], [c - 3.45, 1.35]];
    const k = [];
    k.push(facePlate(c - 3.75, c + 3.75, 0.15, 2.75, front + 0.5, 3.7, [o], M.metal));
    k.push(bx(c - 3.75, c + 3.75, front + 4.2, back, 0.15, 2.75, M.metal));
    k.push(fine(null, q => { q.at(rear(c, 1.5, front + 0.2)); microB(q, M, 4 * MM); q.at(spot(c, 1.6, 2.76)); for (const x of [-1.6, 1.6]) q.add(M.dark, new THREE.BoxGeometry(1 * MM, 0.03 * MM, 1.8 * MM), x * MM); }));
    k.push(bx(c - 4.2, c - 3.75, 1.4, 3.2, 0, 1.6, M.metal), bx(c + 3.75, c + 4.2, 1.4, 3.2, 0, 1.6, M.metal));
    const leads = []; for (let i = 0; i < 5; i++) leads.push([c - 1.3 + i * 0.65, 5.9, 0.1]);
    k.push(inst(0.3, 0.2, 1.0, M.tin, leads));
    add(group({ id: 'j28', name: 'J28 마이크로 USB (Micro-B)', desc: 'J48 점퍼가 빠져 있으면 5V 2A 전원 입력으로, 점퍼가 꽂혀 있으면 USB 디바이스 모드(호스트 PC와 연결, 플래싱·USB 네트워크)로 동작합니다.' }, k));
  }

  // ============================== J41 40-pin expansion header ==============================
  const gpioTipH = 8.64, gpioLy0 = 21.87, gpioOdd = 91.27, gpioEven = 88.73;
  {
    add(group({ id: 'j41', name: 'J41 40핀 확장 헤더', desc: '라즈베리 파이와 같은 배열의 2.54 mm 2×20 핀 헤더입니다. 3.3V/5V 전원, GND, GPIO, I2C, SPI, UART, I2S 신호가 나오며 모든 신호는 3.3V 레벨입니다. 1번 핀은 포트 쪽 끝의 바깥(보드 가장자리) 열에 있습니다.' },
      fine(null, k => { k.at(spot(90, 46, 0, Math.PI / 2)); header(k, M, 20, 0, 0, 0, { rows: 2, above: (gpioTipH - 2.54) * MM, tail: 3 * MM }); })));
  }

  // ============================== J2 SO-DIMM socket ==============================
  {
    const k = [];
    k.push(bx(12.0, 85.0, 28.5, 33.3, 0, 9.2, M.black));          // rear wall + upper jaw root
    k.push(bx(12.0, 85.0, 33.3, 37.4, 0, 6.55, M.black));         // lower shelf under the module
    k.push(bx(12.0, 85.0, 33.3, 35.0, 8.0, 9.2, M.black));        // upper jaw
    k.push(bx(50.9, 52.2, 33.3, 36.6, 6.55, 8.0, M.black));       // key
    for (const [a, b] of [[10.7, 13.4], [83.6, 86.3]]) {
      k.push(bx(a, b, 33.0, 54.4, 0, 6.0, M.black));
      k.push(bx(a + 0.3, b - 0.3, 46.5, 54.0, 6.0, 8.6, M.metal));  // spring latch
      k.push(a < 50 ? bx(a - 1.3, a, 42.0, 46.5, 0, 0.4, M.tin) : bx(b, b + 1.3, 42.0, 46.5, 0, 0.4, M.tin));  // solder tab
    }
    const teeth = [];
    for (let lx = 13.6; lx < 83.6; lx += 0.5) if (lx < 50.6 || lx > 52.4) teeth.push([lx, 28.05, 0.13], [lx, 37.85, 0.13], [lx, 32.85, 9.22]);
    k.push(inst(0.24, 0.22, 0.95, M.gold, teeth));
    k.push(bx(12.4, 84.6, 28.45, 28.6, 5.2, 5.5, M.cavity), bx(30, 66, 30.2, 31.6, 9.2, 9.24, M.blackGloss));
    add(group({ id: 'j2', name: 'J2 SO-DIMM 260핀 소켓', desc: 'Jetson Nano 모듈(P3448)을 비스듬히 꽂은 뒤 눌러서 양쪽 걸쇠로 고정하는 260핀 SO-DIMM 소켓입니다. 모듈의 모든 전원과 신호가 이 소켓을 통해 캐리어 보드로 전달됩니다.' }, k));
  }

  // ============================== J18 M.2 Key E + stand-off ==============================
  {
    const k = [];
    k.push(bx(68.6, 76.2, 43.5, 65.4, 0, 4.2, M.black));
    k.push(bx(68.55, 68.6, 44.3, 64.6, 2.6, 3.45, M.cavity));
    k.push(bx(68.4, 69.2, 59.3, 60.5, 2.6, 3.45, M.black));       // key E rib
    const l = []; for (let i = 0; i < 34; i++) l.push([76.7, 46.2 + i * 0.5, 0.12], [68.1, 46.2 + i * 0.5, 0.12]);
    k.push(inst(1.0, 0.24, 0.25, M.gold, l));
    k.push(cyl(42.5, 54.7, 0, 2.6, 2.75, M.brass, 6), cyl(42.5, 54.7, 2.6, 3.9, 2.3, M.tin, 20));
    add(group({ id: 'j18', name: 'J18 M.2 Key E 슬롯', desc: 'Wi-Fi/블루투스 카드(예: Intel 8265, 2230 규격)를 꽂는 M.2 Key E 슬롯입니다. PCIe x1, USB 2.0, UART, I2S, I2C가 연결되어 있습니다. 모듈 아래에 있어서 카드를 꽂으려면 Jetson Nano 모듈을 먼저 빼야 합니다.' }, k));
  }

  // ============================== J13 / J49 CSI camera connectors ==============================
  const csi = (lyc, id, name) => {
    const k = [];
    k.push(fine(null, q => {
      q.at(spot(4.15, lyc, 0, Math.PI / 2));                                    // local x runs along the connector, +z toward the board edge... contacts sit on the inner wall
      const s = rrect(22.4 * MM, 2.9 * MM, 0.25 * MM); s.holes.push(hole(16.4 * MM, 0.62 * MM, 0.05 * MM, 0, 0.35 * MM));
      q.add(M.black, slab(s, 5.5 * MM, 0.15 * MM, 3)); q.add(M.dark, new THREE.BoxGeometry(16.6 * MM, 0.1 * MM, 0.9 * MM), 0, 1.2 * MM, -0.35 * MM);
      for (let i = 0; i < 15; i++) q.add(M.tin, new THREE.BoxGeometry(0.3 * MM, 3.8 * MM, 0.12 * MM), (i - 7) * MM, 3.5 * MM, -0.1 * MM);
      // pull-up actuator with its two end grips
      const a = rrect(20.8 * MM, 3.2 * MM, 0.2 * MM); a.holes.push(hole(16.6 * MM, 0.95 * MM, 0.05 * MM, 0, 0.35 * MM)); q.add(M.blackGloss, slab(a, 0.8 * MM, 0.15 * MM, 3, 5.5 * MM));
      for (const e of [-1, 1]) { q.add(M.blackGloss, cbox(1.6 * MM, 2.6 * MM, 3.3 * MM, 0.25 * MM), e * 10.7 * MM, 4.95 * MM, 0); q.add(M.tin, cbox(1.4 * MM, 0.3 * MM, 2.2 * MM, 0.05 * MM), e * 11.6 * MM, 0.15 * MM, 0); }
    }));
    const l = []; for (let i = 0; i < 15; i++) l.push([6.3, lyc - 7 + i, 0.15]);
    k.push(inst(1.5, 0.3, 0.35, M.tin, l));
    return add(group({ id, name, desc: '15핀 1.0 mm 피치 MIPI CSI-2 카메라 커넥터입니다(2레인). 라즈베리 파이 카메라 V2(IMX219) 같은 리본 케이블 카메라를 연결합니다. 걸쇠를 위로 당겨 올린 뒤 리본의 금속 접점이 방열판(모듈) 쪽을 보게 꽂습니다.' }, k));
  };
  csi(35.0, 'j13', 'J13 카메라 커넥터 (CAM0)');
  csi(59.0, 'j49', 'J49 카메라 커넥터 (CAM1)');

  // ============================== small headers ==============================
  {
    // J48 power select jumper (shipped with the shunt fitted on B01)
    add(group({ id: 'j48', name: 'J48 전원 선택 점퍼', desc: '전원 입력을 고르는 2핀 점퍼입니다. 점퍼 캡을 꽂으면 J25 DC 잭으로, 빼면 J28 마이크로 USB로 전원을 받습니다.' },
      bx(11.23, 13.77, 15.48, 20.56, 0, 2.54, M.black),
      inst(0.64, 8.5, 0.64, M.gold, [[12.5, 16.75, 1.5], [12.5, 19.29, 1.5]]),
      fine(null, k => { k.at(spot(12.5, 18.02, 0)); const s = rrect(2.45 * MM, 5 * MM, 0.35 * MM); s.holes.push(hole(1.3 * MM, 1.2 * MM, 0, 0, 1.27 * MM), hole(1.3 * MM, 1.2 * MM, 0, 0, -1.27 * MM)); k.add(M.blackGloss, slab(s, 5.8 * MM, 0.25 * MM, 3, 2.54 * MM)); k.add(M.dark, new THREE.BoxGeometry(1.5 * MM, 0.1 * MM, 4 * MM), 0, 7 * MM, 0); })));
    // J38 PoE 2x2
    add(group({ id: 'j38', name: 'J38 PoE 헤더', desc: '이더넷 잭(J43)으로 들어온 PoE(IEEE 802.3af) 전압을 그대로 빼 주는 4핀 헤더입니다. 보드 자체에는 PoE 강압 회로가 없으므로, 별도의 PoE HAT/컨버터를 연결해야 PoE로 전원을 쓸 수 있습니다.' },
      fine(null, k => { k.at(spot(96.2, 75.1)); header(k, M, 2, 0, 0, 0, { rows: 2, above: (gpioTipH - 2.54) * MM, tail: 3 * MM }); })));
    // J50 1x12 right-angle button / UART header (under the module, pins point to the far edge)
    const hz = [], vt = [];
    for (let i = 0; i < 12; i++) { hz.push([21.6 + i * 2.54, 73.6, 1.5]); vt.push([21.6 + i * 2.54, 68.9, -0.6]); }
    add(group({ id: 'j50', name: 'J50 버튼·시리얼 헤더 (12핀)', desc: '전원 버튼, 리셋, 강제 복구(Force Recovery), 자동 전원 켜짐 해제, 전원 LED와 디버그 UART(TXD/RXD)가 나오는 12핀 직각 헤더입니다. 모듈 아래 보드 가장자리에 누워 있으며, 9–10번 핀을 연결하고 전원을 넣으면 복구 모드로 들어갑니다.' },
      bx(20.33, 50.81, 69.7, 72.2, 0, 2.6, M.black), inst(0.64, 0.64, 9.4, M.gold, hz), inst(0.64, 4.2, 0.64, M.gold, vt)));
    // J15 4-pin fan header with friction wall
    const f = []; for (let i = 0; i < 4; i++) f.push([68.39 + i * 2.54, 24.6, 2.9]);
    add(group({ id: 'j15', name: 'J15 4핀 팬 헤더', desc: '5V PWM 냉각 팬을 연결하는 4핀 헤더입니다(GND, 5V, 타코미터 입력, PWM 출력). 방열판 위에 40 mm 팬을 달았을 때 여기에 꽂고 소프트웨어로 속도를 조절합니다.' },
      fine(null, k => { k.at(spot(72.2, 24.9)); k.add(M.label, slab(rrect(10.6 * MM, 5.8 * MM, 0.3 * MM), 3.3 * MM, 0.2 * MM, 3)); k.add(M.label, cbox(6.4 * MM, 5.3 * MM, 0.9 * MM, 0.2 * MM), 1 * MM, 5.95 * MM, 2.45 * MM); k.add(M.label, cbox(1.2 * MM, 5.3 * MM, 1.6 * MM, 0.2 * MM), 1 * MM, 5.6 * MM, 1.9 * MM); }), inst(0.64, 11.6, 0.64, M.tin, f)));
  }

  // ============================== DS3 power LED ==============================
  add(group({ id: 'ds3', name: 'DS3 전원 LED', desc: '보드에 전원이 들어오면 켜지는 녹색 표시등입니다. 전원을 넣었는데 이 LED가 꺼져 있으면 어댑터나 J48 점퍼 설정을 확인해야 합니다.' },
    bx(96.8, 98.4, 11.8, 12.6, 0, 0.6, M.ledGreen), bx(96.5, 96.8, 11.8, 12.6, 0, 0.3, M.tin), bx(98.4, 98.7, 11.8, 12.6, 0, 0.3, M.tin)));

  // ============================== carrier ICs and passives (positions estimated) ==============================
  {
    const ic = (id, name, desc, lx0, lx1, ly0, ly1, hh, leads) => {
      const k = [fine(null, q => { q.at(spot((lx0 + lx1) / 2, (ly0 + ly1) / 2)); chip(q, M, (lx1 - lx0) * MM, (ly1 - ly0) * MM, hh * MM, 0, 0, 0, leads ? { sides: 2 } : {}); if (!leads) for (let i = 0; i < 12; i++) { const u = (i - 5.5) / 12.6; q.add(M.tin, new THREE.BoxGeometry(0.22 * MM, 0.08 * MM, (ly1 - ly0 + 0.5) * MM), u * (lx1 - lx0) * MM, 0.04 * MM, 0); q.add(M.tin, new THREE.BoxGeometry((lx1 - lx0 + 0.5) * MM, 0.08 * MM, 0.22 * MM), 0, 0.04 * MM, u * (ly1 - ly0) * MM); } })];
      return add(group({ id, name, desc }, k));
    };
    ic('u_hub', 'USB 3.0 허브 컨트롤러', '모듈에서 나온 USB 3.0 한 포트를 J32·J33의 네 포트로 나눠 주는 허브 IC입니다(Realtek RTS5411 계열). 이 모델에서의 위치와 크기는 추정값입니다.', 29, 38, 53, 62, 0.85);
    ic('u_ls1', 'GPIO 레벨 시프터 (1)', '모듈의 1.8V 신호를 40핀 헤더의 3.3V 레벨로 바꿔 주는 양방향 레벨 변환 IC입니다(TXB0108 계열). 구동 전류가 약하므로 LED 등을 직접 구동할 때 주의해야 합니다. 위치는 추정값입니다.', 80.2, 84.6, 56.5, 63.0, 1.1, true);
    ic('u_ls2', 'GPIO 레벨 시프터 (2)', '40핀 헤더 신호용 두 번째 1.8V↔3.3V 레벨 변환 IC입니다. 위치는 추정값입니다.', 80.2, 84.6, 64.5, 71.0, 1.1, true);
    ic('u_buck', '전원 레귤레이터 (5V → 3.3V/1.8V)', '5V 입력을 캐리어 보드의 3.3V·1.8V 전원으로 낮춰 주는 스위칭 레귤레이터입니다. 위치는 추정값입니다.', 24.0, 27.0, 20.0, 23.0, 0.9);
    ic('u_eeprom', 'ID EEPROM', '캐리어 보드의 종류·리비전 정보를 담고 있는 I2C EEPROM입니다. 부팅 시 소프트웨어가 이 값을 읽어 보드를 식별합니다. 위치는 추정값입니다.', 57.5, 61.4, 20.0, 24.9, 1.3, true);
    add(group({ id: 'l_buck', name: '파워 인덕터', desc: '스위칭 레귤레이터와 함께 전압을 낮추는 데 쓰이는 인덕터입니다. 위치는 추정값입니다.' }, fine(null, k => { k.at(spot(19.7, 20.7)); k.add(M.inductor, slab(rrect(4.2 * MM, 4.2 * MM, 0.7 * MM), 1.95 * MM, 0.3 * MM, 4, 0.05 * MM)); for (const e of [-1, 1]) k.add(M.tin, cbox(0.5 * MM, 0.6 * MM, 2.6 * MM, 0.1 * MM), e * 2 * MM, 0.3 * MM, 0); })));

    // deterministic scatter of 0402/0603 parts in the free areas
    let seed = 20240117;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    // parts stand in tidy rows around what they serve, clear of the connectors
    const taken = [[11.5, 85.5, 27.4, 38.6], [10.4, 13.6, 33, 55], [83.4, 87.8, 33, 55], [86.6, 95, 19.8, 72], [66.4, 78, 21.4, 28.4], [10.8, 14.2, 15, 23.4], [17, 22.6, 18, 23.5], [23.4, 27.6, 19.4, 23.6], [56.4, 62.6, 19.4, 25.6],
      [28, 39, 52, 63], [67.4, 78, 43, 66], [79.2, 85.8, 56, 71.6], [19.6, 57, 67.4, 79], [57, 70, 72, 79], [1.6, 11.4, 23, 71], [93, 99.4, 70, 79], [39.4, 45.6, 51.6, 57.8], [13.2, 19.4, 72.4, 78.6], [76.8, 83, 72.4, 78.6], [64.5, 66.2, 23, 26], [94, 99.6, 10.8, 15.6], [47, 49.5, 26, 27.4]];
    const free = (lx, ly) => !taken.some(([a, b, c, d]) => lx > a - 0.7 && lx < b + 0.7 && ly > c - 0.7 && ly < d + 0.7);
    const zones = [[14.5, 66, 19.2, 26.8, 0.5], [14.4, 28, 39.6, 66, 0.4], [39, 67, 39.6, 66, 0.3], [78.6, 83, 39.6, 55.5, 0.5], [58, 84, 67, 71.5, 0.4], [84, 88, 9, 14.6, 0.5], [78.6, 86, 21, 26.6, 0.5], [95.6, 98.6, 21, 69, 0.45]];
    const caps = [], res = [];
    for (const [a, b, c, d, dens] of zones) for (let gy = c; gy < d; gy += 5.2) for (let gx = a; gx < b; gx += 6) {
      if (rnd() > dens + 0.25) continue;
      const turn = rnd() < 0.5, n = 2 + Math.floor(rnd() * 4), cap = rnd() < 0.6, ox = rnd() * 1.5, oy = rnd() * 1.5;
      for (let i = 0; i < n; i++) { const lx = gx + ox + (turn ? i * 1.05 : 0), ly = gy + oy + (turn ? 0 : i * 1.05); if (lx < b && ly < d && free(lx, ly)) (cap ? caps : res).push([lx, ly, turn]); }
    }
    add(fine({ id: 'passives', name: '수동 소자 (저항·커패시터)', desc: '전원 안정화용 디커플링 커패시터와 풀업·직렬 저항 등 작은 표면실장 부품들입니다. 개별 위치는 실제 보드와 다르며 분위기를 위한 배치입니다.' }, k => {
      for (const [list, mat, h] of [[caps, M.capTan, 0.5], [res, M.resBlack, 0.35]]) for (const [lx, ly, turn] of list) smd(k.at(spot(lx, ly)), M, mat, 1.05 * MM, 0.55 * MM, h * MM, 0, 0, 0, turn);
    }));
    // underside
    const under = [];
    for (let i = 0; i < 46; i++) under.push([12 + rnd() * 72, 20 + rnd() * 52, -T - 0.2, rnd() < 0.5 ? 0 : Math.PI / 2]);
    const keep = under.filter(([lx, ly]) => !(lx > 50 && lx < 78 && ly > 40 && ly < 58));
    root.add(group({ id: 'passives_bottom', name: '아랫면 수동 소자', desc: '기판 아랫면에 실장된 디커플링 커패시터와 저항입니다. 배치는 실제 보드와 다릅니다.' }, inst(1.0, 0.4, 0.5, M.capTan, keep)));
  }

  // ============================== Jetson Nano module (P3448) ==============================
  const modBot = 6.69, modTop = modBot + 1.2;
  {
    const o = [[13.2, 33.5], [51.0, 33.5], [51.0, 37.2], [52.07, 37.2], [52.07, 33.5], [82.8, 33.5], [82.8, 51.5], [81.0, 51.5], [81.0, 55.5], [82.8, 55.5],
      [82.8, 78.5], [13.2, 78.5], [13.2, 55.5], [14.9, 55.5], [14.9, 51.5], [13.2, 51.5]];
    const pcb = flatPlate(o, [[15.2, 39.5, 0.9], [80.8, 39.5, 0.9]], modTop, 1.2, M.modPcb, 10);
    const k = [pcb];
    const mt = pcbTex(69.6 * MM, 45 * MM, { mask: '#0b1812', copper: '#142b20', via: '#6d6338', px: 18, seed: 77, density: 1.1, silk: g => {
      silkText(g, 'NVIDIA  P3448', 22, -17.2, 1.5); silkText(g, '180-13448-DAAF-B01', -22, -17.4, 0.9); g.strokeRect(-14, -4.6, 15.4, 15.4); silkText(g, 'U1', 14, -5.6, 1);
      g.fillStyle = '#e9e9e4'; g.fillRect(-33.6, -9, 5, 10); g.fillStyle = '#111'; for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if ((i * 7 + j * 5 + i * j) % 3) g.fillRect(-33 + i * 0.42, -8.4 + j * 0.42, 0.42, 0.42); silkText(g, '1421', -31.1, -2.6, 1.1, { rot: Math.PI / 2 });
    } });
    if (mt) {
      const s = new THREE.Shape(o.map(([lx, ly]) => new THREE.Vector2(X(lx), -Z(ly)))); for (const lx of [15.2, 80.8]) s.holes.push(circle(0.9, X(lx), -Z(39.5)));
      const f = new THREE.ShapeGeometry(s, 8), q = f.attributes.position, uv = f.attributes.uv; for (let i = 0; i < q.count; i++) uv.setXY(i, (q.getX(i) - X(48)) / 69.6 + 0.5, (q.getY(i) + Z(56)) / 45 + 0.5);
      f.rotateX(-Math.PI / 2); const pl = new THREE.Mesh(f, new THREE.MeshStandardMaterial({ map: mt, roughness: 0.45, metalness: 0.05 })); pl.position.y = Y(modTop + 0.02); pl.receiveShadow = true; k.push(pl);
    }
    // edge strips of small parts that stay visible beside the heatsink
    let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const c = [];
    for (const lx of [14.4, 16.6, 79.2, 81.4]) for (let i = 0; i < 26; i++) { const ly = 41.5 + i * 1.15; if (rnd() < 0.55 && (ly < 50.6 || ly > 56.4)) c.push([lx, ly, 0]); }
    for (let i = 0; i < 44; i++) if (rnd() < 0.6 && Math.abs(i - 24) > 1) c.push([18 + i * 1.35, 37.3, 1]);
    k.push(fine(null, q => { for (const [lx, ly, t] of c) smd(q.at(spot(lx, ly, modTop)), M, rnd() < 0.7 ? M.capTan : M.resBlack, 1.05 * MM, 0.55 * MM, 0.45 * MM, 0, 0, 0, !!t); }));
    // SoC under the heatsink (S3: centre x 23.70 / y 13.45 in the data-sheet frame, 1.51 mm high)
    k.push(group({ id: 'soc', name: 'NVIDIA Tegra X1 SoC (T210)', desc: '쿼드코어 ARM Cortex-A57 CPU와 128코어 Maxwell GPU가 들어 있는 Jetson Nano의 두뇌입니다. 방열판 바로 아래에 붙어 있으며, CUDA·TensorRT로 딥러닝 추론을 가속합니다.' },
      bx(31.9, 45.9, 45.95, 59.95, modTop, modTop + 1.0, M.modPcb), bx(34.4, 43.4, 48.45, 57.45, modTop + 1.0, modTop + 1.51, M.metalDark)));
    k.push(group({ id: 'dram', name: 'LPDDR4 메모리 (4GB)', desc: 'CPU와 GPU가 함께 나눠 쓰는 4GB LPDDR4 램입니다. 방열판 아래에 있으며 위치는 추정값입니다.' },
      bx(58.5, 69.0, 45.5, 60.0, modTop, modTop + 0.95, M.ic)));
    k.push(group({ id: 'pmic', name: 'PMIC (전원 관리 IC)', desc: '5V 입력에서 SoC·메모리에 필요한 여러 전압을 만들고 전원 순서를 제어하는 전원 관리 IC입니다(MAX77620 계열). 방열판 아래에 있으며 위치는 추정값입니다.' },
      bx(24.0, 29.5, 64.0, 69.5, modTop, modTop + 0.8, M.ic)));
    // microSD push-push socket on the underside, opening at the module's far edge
    k.push(group({ id: 'j501', name: 'J501 microSD 카드 슬롯', desc: '운영체제(JetPack 이미지)가 들어 있는 microSD 카드를 꽂는 슬롯입니다. 모듈 아랫면에 있으며, 포트 반대쪽 가장자리에서 카드를 밀어 넣으면 딸깍 하고 고정됩니다. 개발자 키트용 모듈에는 eMMC가 없어서 이 카드로 부팅합니다.' },
      bx(37.0, 50.1, 64.2, 78.3, 5.25, modBot, M.metal), bx(37.3, 48.5, 78.3, 78.34, 5.5, 6.35, M.cavity)));
    add(group({ id: 'module', name: 'Jetson Nano 모듈 (P3448)', desc: '69.6 × 45 mm 크기의 컴퓨터 본체(SoM)입니다. SoC, 메모리, 전원 관리 IC, 이더넷 PHY, microSD 슬롯이 이 작은 기판에 모두 들어 있고, 260핀 SO-DIMM 커넥터로 캐리어 보드에 꽂힙니다.' }, k));

    // stand-offs + screws that hold the far edge of the module
    const so = [];
    for (const lx of [16.2, 79.8]) {
      so.push(cyl(lx, 75.5, 0, modBot, 2.57, M.brass, 6), cyl(lx, 75.5, -T - 0.7, -T, 2.6, M.tin, 18), fine(null, q => { q.at(frame(at3(lx, 75.5, modTop), [0, 1, 0], [0, 0, -1])); q.add(M.tin, lathe([[0, 0], [2.6 * MM, 0], [2.6 * MM, 0.3 * MM], [0, 0.3 * MM]], 24), 0, 0, 0, Math.PI / 2); screw(q, M.tin, M.dark, 2.2 * MM, 1.5 * MM, 'ph', 0, 0, 0.3 * MM, lx); }));
    }
    add(group({ id: 'standoffs', name: '모듈 고정 스탠드오프·나사', desc: '모듈의 바깥쪽 가장자리를 캐리어 보드에 고정하는 육각 스탠드오프와 나사 2개입니다. 모듈을 빼려면 이 나사를 먼저 풀고 SO-DIMM 걸쇠를 벌립니다.' }, so));
  }

  // ============================== heatsink ==============================
  {
    const cU = 58.3, lxA = 18.65, lxB = 77.35, hBase = 9.4;
    const R = [[0.45, 26.55], [0.6, 26.4], [0.6, 14.2],
      [4.16, 14.2], [6.25, 26.4], [6.4, 26.55], [7.3, 26.55], [7.45, 26.4], [5.38, 14.1],
      [8.58, 14.1], [11.8, 26.45], [12.1, 26.7], [13.4, 26.7], [13.4, 25.2], [13.1, 25.1], [9.83, 13.9],
      [13.28, 13.9], [16.72, 21.35], [16.87, 21.5], [17.81, 21.5], [17.96, 21.35], [14.65, 13.55],
      [17.33, 13.55], [19.13, 17.5], [19.28, 17.65], [19.55, 17.65], [19.7, 17.5], [19.7, 15.85], [19.0, 13.6], [19.7, 13.3]];
    const pts = [[-19.7, hBase], [19.7, hBase], ...R.slice().reverse(), ...R.map(([u, h]) => [-u, h])];
    const s = new THREE.Shape();
    pts.forEach(([u, h], i) => (i ? s.lineTo(Z(cU + u), Y(h)) : s.moveTo(Z(cU + u), Y(h))));
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: lxB - lxA - 0.3, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.1, bevelOffset: -0.1, bevelSegments: 1 }); g.translate(0, 0, 0.15);
    g.rotateY(-Math.PI / 2);          // (x, y, z) -> (-z, y, x): shape x becomes model Z, depth runs to -X
    g.translate(X(lxA), 0, 0);
    const k = [shadow(new THREE.Mesh(g, M.heatsink))];
    // the two top flanges with the 32 x 32 mm fan screw holes
    for (const [a, b, lyh] of [[cU - 19.7, cU - 11.9, 42.35], [cU + 11.9, cU + 19.7, 74.35]]) {
      k.push(flatPlate([[lxA, a], [lxB, a], [lxB, b], [lxA, b]], [[31.95, lyh, 1.35], [64.0, lyh, 1.35]], 26.7, 1.5, M.heatsink, 18));
    }
    // spring-loaded mounting screws
    for (const lx of [22.2, 55.6]) for (const ly of [45.5, 60.4]) {
      k.push(fine(null, q => {
        q.at(spot(lx, ly, 13.6)); const coil = Array.from({ length: 33 }, (_, i) => new THREE.Vector3(Math.cos(i * Math.PI / 4) * 1.6 * MM, i * 2.6 / 32 * MM, Math.sin(i * Math.PI / 4) * 1.6 * MM));
        q.add(M.metalDark, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), 64, 0.22 * MM, 5)); q.add(M.tin, lathe([[0, 0], [0.9 * MM, 0], [0.9 * MM, 2.6 * MM]], 12));
        q.at(frame(at3(lx, ly, 16.2), [0, 1, 0], [0, 0, -1])); screw(q, M.tin, M.dark, 2.1 * MM, 1.2 * MM, 'ph', 0, 0, 0, ly);
      }));
    }
    add(group({ id: 'heatsink', name: '방열판 (알루미늄 히트싱크)', desc: 'SoC의 열을 식히는 검은색 아노다이징 알루미늄 방열판입니다. 수동 냉각만으로 10W 모드를 지원하며, 윗면의 나사 구멍 4개(32 × 32 mm 간격)에 40 mm 팬을 달 수 있습니다.' }, k));
  }

  // ------------------------------------------------------------------------------------------
  {
    const P = (w, d, lx, ly, h, list, size, ry = 0) => { const [x, y, z] = at3(lx, ly, h); return { w: w * MM, d: d * MM, x, y: y + 0.03 * MM, z, ry, draw: typeof list === 'function' ? list : lines(list, size) }; };
    const m = prints([
      P(8, 8, 33.5, 57.5, 0.85, ['REALTEK', 'RTS5411', 'K1H29P1', 'GK01'], 1.1), P(3.8, 5.6, 82.4, 59.75, 1.1, ['YE08', 'TXB'], 0.95, Math.PI / 2), P(3.8, 5.6, 82.4, 67.75, 1.1, ['YE08', 'TXB'], 0.95, Math.PI / 2),
      P(3.4, 4.4, 59.45, 22.45, 1.3, ['24C02', '19A'], 0.8, Math.PI / 2), P(2.7, 2.7, 25.5, 21.5, 0.9, ['A7K', '21'], 0.8), P(3.6, 3.6, 19.7, 20.7, 2.0, ['2R2'], 1.3),
      P(14.5, 8, 76.95, 10, 13.56, g => { g.fillStyle = '#e6e7e6'; g.fillRect(-7, -3.7, 14, 7.4); g.fillStyle = '#111'; silkText(g, 'JXD1-1005NL', 0, -2.2, 1.2); for (let i = 0; i < 40; i++) if ((i * 7) % 5 > 1) g.fillRect(-6 + i * 0.3, -1, 0.2, 2.4); silkText(g, '48:B0:2D:3A:5C:10', 0, 2.5, 1); }),
    ], 48);
    if (m) { const g = new THREE.Group(); g.scale.setScalar(1000); g.add(m); root.add(g); }
  }
  // scale to metres, put the lowest point at y = 0
  root.scale.setScalar(0.001);
  const out = new THREE.Group();
  out.name = 'jetson-nano';
  out.add(root);
  out.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(out);
  root.position.y -= box.min.y;
  out.updateMatrixWorld(true);
  const yOff = -box.min.y;
  const size = box.getSize(new THREE.Vector3());
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const pt = (lx, ly, h) => [r6(X(lx) * 0.001), r6(Y(h) * 0.001 + yOff), r6(Z(ly) * 0.001)];

  out.userData.kind = 'board';
  out.userData.boardType = 'jetson-nano';
  out.userData.size = { x: r6(size.x), y: r6(size.y), z: r6(size.z) };

  const REAR = [0, 0, -1], UP = [0, 1, 0];
  const usbDesc = 'USB 3.0 Type-A 포트입니다. 키보드, 마우스, USB 카메라, USB 메모리 같은 주변기기를 꽂습니다.';
  out.userData.ports = [
    { id: 'usb1', type: 'usb-a', label: 'USB 3.0 ① (J32 위)', desc: usbDesc, pos: pt(42.6, -1.5, 12.55), dir: REAR, up: UP },
    { id: 'usb2', type: 'usb-a', label: 'USB 3.0 ② (J32 아래)', desc: usbDesc, pos: pt(42.6, -1.5, 3.97), dir: REAR, up: UP },
    { id: 'usb3', type: 'usb-a', label: 'USB 3.0 ③ (J33 위)', desc: usbDesc, pos: pt(59.6, -1.5, 12.55), dir: REAR, up: UP },
    { id: 'usb4', type: 'usb-a', label: 'USB 3.0 ④ (J33 아래)', desc: usbDesc, pos: pt(59.6, -1.5, 3.97), dir: REAR, up: UP },
    { id: 'eth', type: 'rj45', label: '이더넷 (J43)', desc: '기가비트 유선 LAN 포트입니다. 랜선을 꽂으면 DHCP로 IP를 받아 네트워크에 연결됩니다.', pos: pt(76.95, -1.75, 7.5), dir: REAR, up: UP },
    { id: 'hdmi', type: 'hdmi', label: 'HDMI (J6 아래)', desc: 'HDMI 모니터를 연결하는 영상 출력 포트입니다. J6 커넥터의 아래쪽 칸입니다.', pos: pt(23.6, -2.0, 3.65), dir: REAR, up: UP },
    { id: 'dp', type: 'dp', label: 'DisplayPort (J6 위)', desc: 'DisplayPort 모니터를 연결하는 영상 출력 포트입니다. J6 커넥터의 위쪽 칸입니다.', pos: pt(23.8, -2.0, 15.38), dir: REAR, up: UP },
    { id: 'micro_usb', type: 'usb-micro-b', label: '마이크로 USB (J28)', desc: '5V 2A 전원 입력 또는 PC와 연결하는 USB 디바이스 포트입니다. J48 점퍼가 빠져 있을 때 전원 입력으로 동작합니다.', pos: pt(92.0, -0.6, 1.5), dir: REAR, up: UP },
    { id: 'dc', type: 'dc-barrel', label: 'DC 전원 잭 (J25)', desc: '5V 4A 어댑터(5.5 × 2.1 mm, 센터 플러스)를 꽂는 전원 잭입니다. J48 점퍼가 꽂혀 있어야 합니다.', pos: pt(5.95, -1.5, 6.55), dir: REAR, up: UP },
    { id: 'csi0', type: 'csi', label: '카메라 CAM0 (J13)', desc: 'MIPI CSI 카메라 리본 케이블을 위에서 아래로 꽂는 15핀 커넥터입니다. 접점이 방열판 쪽을 향하게 꽂습니다.', pos: pt(4.55, 35.0, 6.3), dir: UP, up: [-1, 0, 0] },
    { id: 'csi1', type: 'csi', label: '카메라 CAM1 (J49)', desc: '두 번째 MIPI CSI 카메라용 15핀 커넥터입니다. 스테레오 카메라를 구성할 때 CAM0와 함께 씁니다.', pos: pt(4.55, 59.0, 6.3), dir: UP, up: [-1, 0, 0] },
    { id: 'gpio', type: 'gpio40', label: '40핀 헤더 (J41)', desc: '라즈베리 파이 호환 40핀 확장 헤더입니다. 점퍼선이나 HAT 보드를 꽂아 GPIO, I2C, SPI, UART를 사용합니다. up 벡터는 1번 핀 쪽을 가리킵니다.', pos: pt(90.0, 46.0, gpioTipH), dir: UP, up: [0, 0, -1] },
    { id: 'microsd', type: 'microsd', label: 'microSD 슬롯 (J501)', desc: '부팅용 microSD 카드를 꽂는 슬롯입니다. 모듈 아랫면, 포트 반대쪽 가장자리에 있습니다.', pos: pt(42.9, 78.34, 5.92), dir: [0, 0, 1], up: UP },
    { id: 'fan', type: 'fan4', label: '팬 헤더 (J15)', desc: '4핀 5V PWM 팬 커넥터를 위에서 꽂는 헤더입니다.', pos: pt(72.2, 24.6, 8.7), dir: UP, up: [0, 0, 1] },
    { id: 'm2e', type: 'm2-e', label: 'M.2 Key E (J18)', desc: 'Wi-Fi/블루투스 M.2 2230 카드를 비스듬히 꽂는 슬롯입니다. 모듈을 빼야 접근할 수 있습니다.', pos: pt(68.6, 54.45, 3.0), dir: [1, 0, 0], up: UP },
  ];

  const pins = {};
  for (let n = 1; n <= 40; n++) pins[n] = pt(n % 2 ? gpioOdd : gpioEven, gpioLy0 + Math.floor((n - 1) / 2) * 2.54, gpioTipH);
  out.userData.gpioPins = pins;
  return out;
}

