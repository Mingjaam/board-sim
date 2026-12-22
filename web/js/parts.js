// Parts shelf: a side panel listing everything that can go on the bench, with a
// search box and rendered previews. Click a part to put it in the middle of the
// view, or drag it from the shelf to where it should go. "Sets" add a board (or
// a PC) together with what it needs, already connected.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const CATEGORIES = [
  { id: 'kit', label: '세트', items: [
    { kit: 'jetson', type: 'jetson-nano', title: 'Jetson Nano 세트', sub: '보드 + microSD + 전원, 연결됨' },
    { kit: 'rdk', type: 'rdk-x5', title: 'RDK X5 세트', sub: '보드 + microSD + 전원, 연결됨' },
    { kit: 'desk', type: 'monitor', title: '모니터·키보드·마우스', sub: '선택한 보드/PC에 연결' },
    { kit: 'pc', type: 'pc_tower', title: '워크스테이션 PC 세트', sub: 'PC + 모니터 + 키보드 + 마우스' },
  ] },
  { id: 'exp', label: '실험 세트', items: [] },          // filled from the server's list (server/kits.js)
  { id: 'board', label: '보드·PC', items: [
    { type: 'jetson-nano', title: 'Jetson Nano' },
    { type: 'rdk-x5', title: 'RDK X5' },
    { type: 'pc_tower', title: '워크스테이션 PC', sub: 'SSH · 시리얼 · 성능 측정' },
    { kit: 'printer', type: 'printer', title: '프린터', sub: '실험 가이드 인쇄 · PC에 연결됨' },
  ] },
  { id: 'power', label: '전원·저장', items: [
    { type: 'power_strip', title: '멀티탭', sub: '4구' },
    { type: 'power_strip6', title: '멀티탭', sub: '6구' },
    { type: 'power_barrel', title: '어댑터 5V 4A', sub: 'Jetson Nano용' },
    { type: 'power_usbc', title: '어댑터 5V 5A', sub: 'RDK X5용' },
    { type: 'microsd', title: 'microSD', sub: 'Jetson Nano OS', props: { image: 'jetson-nano' } },
    { type: 'microsd', title: 'microSD', sub: 'RDK X5 OS', props: { image: 'rdk-x5' } },
    { type: 'usb_drive', title: 'USB 메모리' },
  ] },
  { id: 'input', label: '화면·입력', items: [
    { type: 'monitor', title: '24인치 모니터' },
    { type: 'monitor_small', title: '7인치 화면' },
    { type: 'keyboard', title: '키보드' },
    { type: 'mouse', title: '마우스' },
    { type: 'usb_hub', title: 'USB 허브', sub: '4포트' },
    { type: 'usb_display', title: 'USB-HDMI 어댑터', sub: '보조 모니터용' },
    { type: 'placard', title: '실험 이름표', props: { text: '실험' } },
  ] },
  { id: 'sense', label: '카메라·센서', items: [
    { type: 'usb_camera', title: 'USB 웹캠' },
    { type: 'csi_camera', title: 'CSI 카메라' },
    { type: 'sensor_bme280', title: '온습도 센서', sub: 'BME280 · I2C' },
    { type: 'sensor_mpu6050', title: 'IMU 센서', sub: 'MPU6050 · I2C' },
    { type: 'sensor_pir', title: '동작 감지', sub: 'PIR · GPIO 입력' },
    { type: 'sensor_button', title: '버튼', sub: 'GPIO 입력' },
    { type: 'sensor_led', title: 'LED', sub: 'GPIO 출력' },
    { type: 'sensor_buzzer', title: '부저', sub: 'GPIO 출력' },
    { type: 'sensor_relay', title: '릴레이', sub: 'GPIO 출력' },
    { type: 'sensor_hcsr04', title: '초음파 센서', sub: 'HC-SR04 · 핀 라이브러리' },
    { type: 'sensor_servo', title: '서보 모터', sub: 'SG90 · PWM' },
    { type: 'sensor_oled', title: 'OLED 화면', sub: 'SSD1306 · I2C' },
  ] },
  { id: 'robot', label: '로봇', items: [
    { kit: 'arm', type: 'piper_arm', title: '로봇팔 세트', sub: '팔 + 카메라 + 블록 2개 + 놓는 자리' },
    { type: 'piper_arm', title: 'PiPER 로봇팔', sub: '6축 + 그리퍼 · 책상 클램프' },
    { type: 'block', title: '블록', sub: '3 cm, 집기용' },
    { type: 'drop_zone', title: '놓는 자리' },
    { type: 'cam_stand', title: '오버헤드 카메라', sub: '거치대 · 아래를 봄' },
  ] },
  { id: 'net', label: '통신', items: [
    { type: 'eth_cable_short', title: '랜 케이블', sub: '0.3 m' },
    { type: 'eth_cable', title: '랜 케이블', sub: '1 m' },
    { type: 'eth_cable_long', title: '랜 케이블', sub: '2 m' },
    { type: 'ethernet_switch', title: '스위칭 허브' },
    { type: 'router', title: 'Wi-Fi 공유기' },
    { type: 'wall_jack', title: '인터넷 단자', sub: '공유기 WAN에 연결' },
    { type: 'wifi_dongle', title: 'Wi-Fi 동글' },
    { type: 'bt_dongle', title: '블루투스 동글' },
    { type: 'serial_cable', title: '시리얼 케이블', sub: '보드↔보드/PC' },
  ] },
];

// What each experiment set shows as its picture.
const SET_FACE = { button: 'sensor_button', climate: 'sensor_bme280', distance: 'sensor_hcsr04', vision: 'usb_camera', network: 'ethernet_switch', iot: 'router' };

export class PartsShelf {
  /**
   * @param {HTMLElement} el      the panel
   * @param {object} catalog      /api/catalog
   * @param {(item, clientX|null, clientY|null) => void} onPick   position is null for "middle of the view"
   */
  constructor(el, catalog, onPick) {
    this.el = el; this.catalog = catalog; this.onPick = onPick;
    const sets = CATEGORIES.find(c => c.id === 'exp');
    if (!sets.items.length) sets.items.push(...(catalog.kits || []).map(k => ({ kit: `set:${k.id}`, type: SET_FACE[k.id] || k.boards[0], title: k.title, sub: k.sub })));
    this.list = el.querySelector('.parts-list');
    this.search = el.querySelector('input');
    this.ghost = Object.assign(document.createElement('div'), { id: 'part-ghost', hidden: true });
    document.body.appendChild(this.ghost);
    this._build();
    this.search.addEventListener('input', () => this._filter());
    this.search.addEventListener('keydown', e => {
      if (e.key === 'Enter') { const first = this.list.querySelector('.part:not([hidden])'); if (first) this.onPick(first.item, null, null); }
      if (e.key === 'Escape') { this.search.value = ''; this._filter(); this.search.blur(); }
    });
  }

  _build() {
    for (const c of CATEGORIES) {
      const h = document.createElement('h4'); h.textContent = c.label; this.list.appendChild(h); c.head = h;
      const grid = document.createElement('div'); grid.className = 'parts-grid'; this.list.appendChild(grid); c.grid = grid;
      for (const it of c.items) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'part' + (it.kit ? ' kit' : '');
        b.innerHTML = `<span class="thumb"></span><b>${it.title}</b>${it.sub ? `<small>${it.sub}</small>` : ''}`;
        b.item = it; it.el = b;
        b.addEventListener('pointerdown', e => this._press(e, it));
        grid.appendChild(b);
      }
    }
  }

  _filter() {
    const q = this.search.value.trim().toLowerCase();
    for (const c of CATEGORIES) {
      let any = false;
      for (const it of c.items) {
        const hit = !q || `${it.title} ${it.sub || ''} ${it.type} ${c.label}`.toLowerCase().includes(q);
        it.el.hidden = !hit; any ||= hit;
      }
      c.head.hidden = c.grid.hidden = !any;
    }
  }

  /** Click = add in the middle of the view; drag off the shelf = add where it is dropped. */
  _press(e, it) {
    if (e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY;
    let dragging = false;
    const move = ev => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!dragging) { dragging = true; this.ghost.style.backgroundImage = it.el.querySelector('.thumb').style.backgroundImage; this.ghost.hidden = false; }
      this.ghost.style.left = ev.clientX + 'px'; this.ghost.style.top = ev.clientY + 'px';
    };
    const up = ev => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      this.ghost.hidden = true;
      if (!dragging) { this.onPick(it, null, null); return; }
      const over = document.elementFromPoint(ev.clientX, ev.clientY);
      if (over?.id === 'view') this.onPick(it, ev.clientX, ev.clientY);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }

  show(on, focus = false) {
    this.el.hidden = !on;
    if (on) { this._thumbs(); if (focus) { this.search.focus(); this.search.select(); } }
  }

  /** Render every part once with a small dedicated renderer. */
  async _thumbs() {
    if (this.thumbsStarted) return;
    this.thumbsStarted = true;
    const size = 192;
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(size, size); r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(0.4, 1, 0.6); scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.001, 20);
    const { buildPlug } = await import('/models/plugs.js');
    const done = new Map();
    for (const c of CATEGORIES) for (const it of c.items) {
      try {
        const key = it.type + JSON.stringify(it.props || {});
        if (!done.has(key)) {
          const b = this.catalog.boards[it.type], p = this.catalog.peripherals[it.type];
          let obj;
          if (b) obj = await (await import(`/models/${b.model}.js`)).build();
          else if (p.model) obj = await (await import(`/models/${p.model}.js`)).build(p.opts || {});
          else obj = buildPlug(p.cable?.plug || 'microsd');
          scene.add(obj);
          const box = new THREE.Box3().setFromObject(obj), ctr = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
          cam.position.copy(ctr).add(new THREE.Vector3(0.55, 0.62, 0.75).normalize().multiplyScalar(Math.max(s.x, s.y, s.z) * 2.3));
          cam.lookAt(ctr);
          r.render(scene, cam);
          done.set(key, `url(${r.domElement.toDataURL('image/png')})`);
          scene.remove(obj);
        }
        it.el.querySelector('.thumb').style.backgroundImage = done.get(key);
      } catch (err) { console.warn('preview failed', it.type, err); }
    }
    r.dispose(); r.forceContextLoss();
  }
}
