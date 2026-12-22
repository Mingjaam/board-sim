// Raspberry Pi Camera Module v2 style IMX219 CSI camera on a clear acrylic stand.
// Units: metres, Y up, lens toward +Z.
import * as THREE from 'three';
import { Kit, slab, rrect, cbox, box as brick, latheZ, extrude, hole, frame, screw, chip, smd, pcbTex, silkText } from './detail.js';

const MM = 0.001;
const PCB_W = 25 * MM, PCB_H = 24 * MM, PCB_T = 1 * MM;
const HOLE_D = 2.2 * MM;
const HOLE_X = 10.5 * MM;                       // 21 mm horizontal spacing
const HOLE_Y_TOP = 22 * MM, HOLE_Y_LOW = 9.5 * MM;   // 2 mm from the top edge, 12.5 mm apart
const LENS_Y = 9.5 * MM;                        // optical centre above the PCB bottom edge
const STANDOFF = 5 * MM;

function mk(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function part(parent, id, name, desc) {
  const g = new THREE.Group();
  g.name = id;
  g.userData.part = { id, name, desc };
  parent.add(g);
  return g;
}
function roundRect(shape, x0, y0, w, h, r) {
  shape.moveTo(x0 + r, y0);
  shape.lineTo(x0 + w - r, y0); shape.absarc(x0 + w - r, y0 + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x0 + w, y0 + h - r); shape.absarc(x0 + w - r, y0 + h - r, r, 0, Math.PI / 2, false);
  shape.lineTo(x0 + r, y0 + h); shape.absarc(x0 + r, y0 + h - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(x0, y0 + r); shape.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}
function circleHole(x, y, r) {
  const p = new THREE.Path();
  p.absarc(x, y, r, 0, Math.PI * 2, true);
  return p;
}

export function build(opts = {}) {
  const root = new THREE.Group();
  root.name = 'csi_camera';
  const inner = new THREE.Group();
  root.add(inner);

  const mPcb = new THREE.MeshStandardMaterial({ color: 0x0f6b3a, roughness: 0.55, metalness: 0.1 });
  const mGold = new THREE.MeshStandardMaterial({ color: 0xd9b24a, roughness: 0.35, metalness: 0.9 });
  const mBlack = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.6 });
  const mGlass = new THREE.MeshPhysicalMaterial({ color: 0x1a1030, roughness: 0.05, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 });
  const mFlex = new THREE.MeshStandardMaterial({ color: 0xc27a1e, roughness: 0.5, metalness: 0.3 });
  const mBeige = new THREE.MeshStandardMaterial({ color: 0xd9d2bd, roughness: 0.7 });
  const mBrown = new THREE.MeshStandardMaterial({ color: 0x2a211c, roughness: 0.7 });
  const mCap = new THREE.MeshStandardMaterial({ color: 0x9a7a55, roughness: 0.6 });
  const mTin = new THREE.MeshStandardMaterial({ color: 0xbfc3c8, roughness: 0.4, metalness: 0.8 });
  const mNylon = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.6 });
  const mAcrylic = new THREE.MeshPhysicalMaterial({ color: 0xd8ecff, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.24, clearcoat: 0.6, side: THREE.DoubleSide });

  // --- stand geometry constants ---------------------------------------------------
  const BASE_W = 42 * MM, BASE_D = 36 * MM, PLATE_T = 3 * MM;
  const UP_W = 34 * MM, UP_H = 44 * MM;
  const upFrontZ = -4 * MM;                       // front face of the upright plate
  const pcbBackZ = upFrontZ + STANDOFF;
  const pcbY0 = 15 * MM;                          // PCB bottom edge above the desk
  const pcbFrontZ = pcbBackZ + PCB_T;

  // --- acrylic stand -----------------------------------------------------------------
  const gStand = part(inner, 'stand', '아크릴 스탠드',
    '카메라 모듈을 세워서 고정하는 투명 아크릴 거치대입니다. 아래쪽 창으로 리본 케이블이 뒤로 빠져나갑니다.');
  const base = mk(slab(rrect(BASE_W, BASE_D, 3 * MM), PLATE_T, 0.3 * MM, 6), mAcrylic, 0, 0, -2 * MM);
  gStand.add(base);
  const upShape = roundRect(new THREE.Shape(), -UP_W / 2, 0, UP_W, UP_H, 3 * MM);
  // cable window under the FFC connector
  const win = new THREE.Path();
  win.moveTo(-10 * MM, 4 * MM); win.lineTo(-10 * MM, 13 * MM); win.lineTo(10 * MM, 13 * MM); win.lineTo(10 * MM, 4 * MM); win.closePath();
  upShape.holes.push(win);
  for (const sx of [-1, 1]) for (const hy of [HOLE_Y_TOP, HOLE_Y_LOW]) upShape.holes.push(circleHole(sx * HOLE_X, pcbY0 - PLATE_T + hy, 1.1 * MM));
  const upGeo = new THREE.ExtrudeGeometry(upShape, { depth: PLATE_T, bevelEnabled: false, curveSegments: 6 });
  gStand.add(mk(upGeo, mAcrylic, 0, PLATE_T, upFrontZ - PLATE_T));
  // gussets
  for (const s of [-1, 1]) {
    const tri = new THREE.Shape();
    tri.moveTo(0, 0); tri.lineTo(12 * MM, 0); tri.lineTo(0, 18 * MM); tri.closePath();
    const g = new THREE.ExtrudeGeometry(tri, { depth: 2 * MM, bevelEnabled: false });
    g.rotateY(Math.PI / 2);                        // shape x -> -z ... gusset runs backwards from the upright
    gStand.add(mk(g, mAcrylic, s * 15 * MM - 1 * MM, PLATE_T, upFrontZ - PLATE_T));
  }

  // --- camera module (local frame: x centred, y from PCB bottom edge, z from PCB back face) -----
  const cam = new THREE.Group();
  cam.position.set(0, pcbY0, pcbBackZ);
  inner.add(cam);

  const gPcb = part(cam, 'pcb', '카메라 PCB',
    '25 × 24 mm 크기의 카메라 기판입니다. 네 모서리 근처의 지름 2.2 mm 구멍으로 M2 나사를 써서 고정합니다.');
  const pcbShape = roundRect(new THREE.Shape(), -PCB_W / 2, 0, PCB_W, PCB_H, 2 * MM);
  const holes = [];
  for (const sx of [-1, 1]) for (const hy of [HOLE_Y_TOP, HOLE_Y_LOW]) { holes.push([sx * HOLE_X, hy]); pcbShape.holes.push(circleHole(sx * HOLE_X, hy, HOLE_D / 2)); }
  gPcb.add(mk(new THREE.ExtrudeGeometry(pcbShape, { depth: PCB_T, bevelEnabled: false, curveSegments: 8 }), mPcb));
  // plated rings around the holes (front and back)
  const ringGeo = new THREE.RingGeometry(HOLE_D / 2, 1.9 * MM, 20);
  for (const [x, y] of holes) {
    gPcb.add(mk(ringGeo, mGold, x, y, PCB_T + 0.00002));
    const b = mk(ringGeo, mGold, x, y, -0.00002); b.rotation.y = Math.PI; gPcb.add(b);
  }
  // drawn faces: mask, traces, lettering
  const M = { ic: mBlack, mark: mTin, tin: mTin, dark: mBlack };
  for (const side of [1, -1]) {
    const tex = pcbTex(PCB_W, PCB_H, { mask: '#0c5a31', copper: '#0f6e3c', via: '#a99a55', px: 36, seed: side > 0 ? 5 : 6, density: 1.5, silk: g => {
      if (side > 0) { silkText(g, 'Camera Module v2', -2.6, -10.7, 1.1); silkText(g, 'IMX219', -5.5, -7.6, 1.2); g.strokeRect(-4.6, -2.1, 9.2, 9.2); }
      else { silkText(g, 'CSI-2  15P', 0, 4.4, 1.1); silkText(g, 'BOARDLAB', 0, -9.4, 1.6); silkText(g, 'CE FC', 7, -6.6, 1); }
    } });
    if (!tex) continue;
    const f = new THREE.ShapeGeometry(pcbShape, 8), q = f.attributes.position, uv = f.attributes.uv;
    for (let i = 0; i < q.count; i++) uv.setXY(i, side * q.getX(i) / PCB_W + 0.5, q.getY(i) / PCB_H);
    if (side < 0) { const ix = f.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; f.attributes.normal.array.forEach((v, i, a) => { a[i] = -v; }); }
    gPcb.add(mk(f, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.05 }), 0, 0, side > 0 ? PCB_T + 0.012 * MM : -0.012 * MM));
  }
  {
    const k = new Kit();
    const flat = (x, y, back) => new THREE.Matrix4().makeBasis(new THREE.Vector3(back ? -1 : 1, 0, 0), new THREE.Vector3(0, 0, back ? -1 : 1), new THREE.Vector3(0, back ? -1 : -1, 0)).setPosition(x * MM, y * MM, back ? 0 : PCB_T);
    for (const [x, y, r] of [[-7, 17, 0], [-5, 17, 0], [-3, 17, 0], [5, 17.5, 1], [7, 17.5, 1], [-8, 4, 1], [8.5, 4, 1], [3, 19.5, 0], [0.5, 19.5, 0], [-9, 14, 1], [9, 14, 1], [-7, 15.6, 0], [-5, 15.6, 0], [7.4, 6, 0], [-7.4, 6.4, 0]]) smd(k.at(flat(x, y)), M, (x * 3 + y) % 2 > 1 ? mBlack : mCap, 1.0 * MM, 0.5 * MM, 0.45 * MM, 0, 0, 0, !!r);
    chip(k.at(flat(6.5, 20.5)), M, 2.2 * MM, 2.2 * MM, 0.6 * MM, 0, 0, 0, { sides: 2, pitch: 0.5 * MM, lead: 0.5 * MM });
    chip(k.at(flat(-5, 15, true)), M, 3 * MM, 3 * MM, 0.8 * MM, 0, 0, 0, { sides: 2, pitch: 0.65 * MM, lead: 0.7 * MM });
    chip(k.at(flat(4, 16, true)), M, 2 * MM, 1.6 * MM, 0.7 * MM, 0, 0, 0, {});
    for (let i = 0; i < 6; i++) smd(k.at(flat(-1 + i * 1.3, 12.2, true)), M, mCap, 1 * MM, 0.5 * MM, 0.45 * MM, 0, 0, 0, true);
    k.into(gPcb);
  }

  const gSensor = part(cam, 'sensor', 'IMX219 이미지 센서 + 렌즈',
    '소니 IMX219 8메가픽셀 CMOS 센서와 고정 초점 렌즈가 한 덩어리로 된 모듈입니다. 화각은 수평 62.2°이며, 찍은 영상은 MIPI CSI-2 신호로 보드에 전달됩니다.');
  const housingT = 3.2 * MM;
  {
    const k = new Kit(), z0 = PCB_T + housingT; k.at(new THREE.Matrix4().setPosition(0, LENS_Y, 0));
    k.add(mBlack, extrude(rrect(8.5 * MM, 8.5 * MM, 0.8 * MM), housingT, 0.35 * MM, 3, PCB_T)); k.add(mTin, extrude(rrect(8.7 * MM, 8.7 * MM, 0.8 * MM), 0.9 * MM, 0.1 * MM, 3, PCB_T));
    const L = pts => latheZ(pts.map(([r, h]) => [r * MM, z0 + h * MM]), 32);
    k.add(mBlack, L([[3.7, 0], [3.7, 0.9], [3.4, 1.2], [2.6, 1.2], [2.2, 0.95], [1.9, 0.75]]));
    k.add(mGlass, L([[2, 0.78], [1.5, 1.02], [0.85, 1.18]])); k.add(mBlack, L([[0.85, 1.19], [0.4, 1.25], [0, 1.27]]));
    for (let i = 0; i < 4; i++) k.add(mTin, brick(0.8 * MM, 0.25 * MM, 0.03 * MM), Math.cos(i * Math.PI / 2 + 0.785) * 3.05 * MM, Math.sin(i * Math.PI / 2 + 0.785) * 3.05 * MM, z0 + 1.2 * MM, 0, 0, i * Math.PI / 2 + 0.785);   // focus-ring notches
    k.into(gSensor);
  }
  const lensFrontZ = PCB_T + housingT + 1.3 * MM;

  const gFlex = part(cam, 'flex-connector', '센서 플렉스 커넥터',
    '센서 모듈의 얇은 플렉스 케이블을 기판에 눌러 끼우는 소형 보드-투-보드 커넥터입니다. 센서 모듈만 교체할 수 있게 해 줍니다.');
  {
    const k = new Kit(), y = 2.6 * MM;
    k.add(mFlex, extrude(rrect(7.4 * MM, 4.6 * MM, 0.6 * MM, 0, 3.5 * MM), 0.14 * MM, 0, 3, PCB_T + 0.92 * MM));
    k.add(mBlack, cbox(8.6 * MM, 3.0 * MM, 0.9 * MM, 0.15 * MM), 0, y, PCB_T + 0.45 * MM); k.add(mFlex, cbox(7.6 * MM, 2.2 * MM, 0.2 * MM, 0.06 * MM), 0, y, PCB_T + 1.0 * MM);
    for (let i = 0; i < 14; i++) for (const s of [-1, 1]) k.add(mTin, brick(0.2 * MM, 0.5 * MM, 0.12 * MM), (i - 6.5) * 0.5 * MM, y + s * 1.7 * MM, PCB_T + 0.07 * MM);
    k.into(gFlex);
  }

  const gFfc = part(cam, 'ffc-connector', 'CSI FFC 커넥터 (15핀)',
    '1.0 mm 피치 15핀 리본 케이블을 끼우는 ZIF 커넥터입니다. MIPI CSI-2 데이터 2레인과 클럭, I2C 제어선, 3.3 V 전원이 이 케이블로 보드와 연결됩니다.');
  const FFC_W = 21 * MM, FFC_H = 5.7 * MM, FFC_T = 2.6 * MM;
  {
    const k = new Kit(), h = FFC_H - 1.4 * MM, body = rrect(FFC_W, FFC_T, 0.25 * MM); body.holes.push(hole(16.4 * MM, 0.7 * MM, 0.05 * MM, 0, 0.1 * MM));
    k.at(frame([0, FFC_H, -FFC_T / 2], [0, -1, 0], [0, 0, -1])); k.add(mBeige, extrude(body, h, 0.15 * MM, 3));
    k.at(); k.add(mBrown, cbox(FFC_W + 1.0 * MM, 1.3 * MM, FFC_T, 0.25 * MM), 0, 0.7 * MM, -FFC_T / 2);
    for (const s of [-1, 1]) { k.add(mBrown, cbox(0.9 * MM, 3.4 * MM, 1.6 * MM, 0.2 * MM), s * FFC_W / 2, 2.6 * MM, -FFC_T / 2); k.add(mTin, cbox(1.6 * MM, 2 * MM, 0.25 * MM, 0.06 * MM), s * (FFC_W / 2 + 0.3 * MM), 4.4 * MM, -0.13 * MM); }
    for (let i = 0; i < 15; i++) k.add(mTin, brick(0.35 * MM, 1.1 * MM, 0.2 * MM), (i - 7) * MM, FFC_H + 0.45 * MM, -0.1 * MM);
    k.into(gFfc);
  }

  const gHw = part(cam, 'standoffs', '스페이서와 M2 나사',
    '카메라 기판을 스탠드에서 5 mm 띄워 고정하는 나일론 스페이서와 나사입니다. 뒷면 커넥터가 눌리지 않게 공간을 만들어 줍니다.');
  {
    const k = new Kit();
    for (const [x, y] of holes) {
      k.at(new THREE.Matrix4().setPosition(x, y, 0)); k.add(mNylon, new THREE.CylinderGeometry(2 * MM, 2 * MM, STANDOFF, 6), 0, 0, -STANDOFF / 2, Math.PI / 2);
      screw(k, mTin, mBlack, 1.8 * MM, 1.1 * MM, 'ph', 0, 0, PCB_T, x * 90 + y * 40);
      const nut = new THREE.Shape(Array.from({ length: 6 }, (_, i) => new THREE.Vector2(Math.cos(i * Math.PI / 3) * 2.1 * MM, Math.sin(i * Math.PI / 3) * 2.1 * MM)));
      k.add(mTin, extrude(nut, 1.4 * MM, 0.2 * MM, 1), 0, 0, -STANDOFF - PLATE_T - 1.4 * MM); k.add(mTin, new THREE.CylinderGeometry(1 * MM, 1 * MM, 2 * MM, 10), 0, 0, -STANDOFF - PLATE_T - 1 * MM, Math.PI / 2);
    }
    k.into(gHw);
  }

  const lensMark = new THREE.Object3D(); lensMark.position.set(0, LENS_Y, lensFrontZ); cam.add(lensMark);
  const cableMark = new THREE.Object3D(); cableMark.position.set(0, 0, -FFC_T / 2); cam.add(cableMark);

  // --- finalise ---------------------------------------------------------------
  const box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  root.updateMatrixWorld(true);
  const size = box.getSize(new THREE.Vector3());
  const lp = lensMark.getWorldPosition(new THREE.Vector3());
  const cp = cableMark.getWorldPosition(new THREE.Vector3());

  root.userData.kind = 'peripheral';
  root.userData.peripheralType = 'csi_camera';
  root.userData.title = 'CSI 카메라 (IMX219)';
  root.userData.desc = '라즈베리 파이 카메라 v2 호환 IMX219 8MP 카메라 모듈입니다. 15핀 리본 케이블을 보드의 CSI 커넥터에 끼우면 MIPI CSI-2 카메라로 인식되어 렌즈가 바라보는 장면이 가상 머신에 전달됩니다.';
  root.userData.part = { id: 'csi_camera', name: 'CSI 카메라 (IMX219)', desc: root.userData.desc };
  root.userData.size = { x: size.x, y: size.y, z: size.z };
  root.userData.camera = { pos: [lp.x, lp.y, lp.z], dir: [0, 0, 1], up: [0, 1, 0], fovDeg: 62.2 };
  root.userData.cables = [
    { id: 'csi', plugType: 'csi', origin: [cp.x, cp.y, cp.z], dir: [0, -1, 0], length: 0.15 },
  ];
  return root;
}
