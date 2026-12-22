// 4-way power strip (Korean type-F sockets, 250 V 16 A class) with a lit rocker
// switch. Power adapters plug into its sockets; the strip itself is assumed to
// be on the wall supply. Dimensions follow common 4-gang strips: sockets on a
// 55 mm pitch, body about 290 x 62 x 38 mm.
import * as THREE from 'three';

const mm = 0.001;
const Wd = 62 * mm, H = 38 * mm, PITCH = 55 * mm;

export function build(opts = {}) {
  const N = opts.outlets || 4, L = (290 + (N - 4) * 55) * mm;
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f1ee, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.6 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a44a, metalness: 1, roughness: 0.35 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(L, H, Wd), white);
  body.position.y = H / 2; body.castShadow = body.receiveShadow = true;
  body.userData.part = { id: 'strip_body', name: '멀티탭', desc: '벽 콘센트의 전기를 여러 기기에 나눠 주는 멀티탭입니다. 전원 어댑터를 여기에 꽂아야 보드에 전기가 들어갑니다.' };
  g.add(body);

  const ports = [];
  const x0 = -L / 2 + 62 * mm;
  for (let i = 0; i < N; i++) {
    const x = x0 + i * PITCH;
    const well = new THREE.Mesh(new THREE.CylinderGeometry(19.5 * mm, 19.5 * mm, 2 * mm, 40), dark);
    well.position.set(x, H - 0.6 * mm, 0);
    well.userData.part = { id: `outlet${i + 1}`, name: `콘센트 ${i + 1}`, desc: '220V 콘센트. 전원 어댑터 본체를 끌어다 놓으면 꽂힙니다.' };
    g.add(well);
    for (const s of [-1, 1]) {
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * mm, 2.6 * mm, 2.4 * mm, 16), new THREE.MeshStandardMaterial({ color: 0x050505 }));
      hole.position.set(x, H - 0.3 * mm, s * 9.5 * mm);
      const clip = new THREE.Mesh(new THREE.BoxGeometry(3 * mm, 1.2 * mm, 5 * mm), brass);   // earth contacts
      clip.position.set(x + s * 18.2 * mm, H + 0.2 * mm, 0);
      g.add(hole, clip);
    }
    ports.push({
      id: `o${i + 1}`, type: 'ac', label: `콘센트 ${i + 1}`, desc: '220V 콘센트. 전원 어댑터를 꽂습니다.',
      pos: [x, H, 0], dir: [0, 1, 0], up: [1, 0, 0],
    });
  }

  // Rocker switch with indicator; double-click the strip to toggle.
  const rocker = new THREE.Mesh(new THREE.BoxGeometry(22 * mm, 6 * mm, 14 * mm), new THREE.MeshStandardMaterial({ color: 0xc8281c, emissive: 0xff2a10, emissiveIntensity: 0, roughness: 0.4 }));
  rocker.position.set(-L / 2 + 22 * mm, H + 1.5 * mm, 0);
  rocker.userData.part = { id: 'strip_switch', name: '멀티탭 스위치', desc: '멀티탭 전체 전원 스위치. 멀티탭을 더블클릭하면 켜고 끕니다. 켜지면 불이 들어옵니다.' };
  g.add(rocker);

  // Mains lead running off the back of the desk.
  const lead = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(-L / 2, H / 2, 0), new THREE.Vector3(-L / 2 - 0.05, 0.004, -0.01),
      new THREE.Vector3(-L / 2 - 0.12, 0.004, -0.09), new THREE.Vector3(-L / 2 - 0.14, 0.004, -0.22),
    ]), 24, 3.4 * mm, 8),
    white,
  );
  lead.castShadow = true;
  g.add(lead);

  g.userData = {
    kind: 'peripheral', peripheralType: 'power_strip', title: '멀티탭',
    desc: `전원 어댑터를 꽂는 ${N}구 멀티탭입니다. 더블클릭으로 스위치를 켜고 끕니다.`,
    size: { x: L, y: H, z: Wd }, ports, led: rocker, cables: [],
  };
  return g;
}
