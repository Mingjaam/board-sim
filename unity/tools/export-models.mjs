#!/usr/bin/env node
// Export every 3D model of the web lab for the Unity client.
// The models are code (web/models/*.js); this opens the running lab in headless Chrome,
// builds each model exactly as the page does (including the per-material merge of batch.js),
// and writes for each one:
//   <out>/models/<name>.json      nodes, materials, textures, the model's userData (ports, cables ...)
//   <out>/models/<name>.bin.gz    vertex and index data
//   <out>/tex/<sha1>.png|jpg      textures, shared between models
// plus <out>/catalog.json, parts.json (the shelf), thumbs/*.png and a few fixed pictures.
//
//   node export-models.mjs [url] [only-name ...]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', 'Assets', 'StreamingAssets', 'lab');
const args = process.argv.slice(2);
const URL0 = args.find(a => /^https?:/.test(a)) || 'http://100.126.218.43:8088';
const only = args.filter(a => !/^https?:/.test(a));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

for (const d of ['models', 'tex', 'thumbs', 'misc']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

// ------------------------------------------------------------------ in the page
async function pageExport(spec) {
  const THREE = await import('three');
  const { batch } = await import('/js/batch.js');
  const room = await import('/models/room.js');
  const catalog = window.__cat || (window.__cat = await (await fetch('/api/catalog')).json());

  let root;
  if (spec.kind === 'plug') root = (await import('/models/plugs.js')).buildPlug(spec.type);
  else if (spec.kind === 'room') { root = room.buildRoom(); await room.roomReady(); }
  else if (spec.kind === 'lights') root = room.buildLights();
  else if (spec.kind === 'memo') {
    const lines = [];
    for (const b of Object.values(catalog.boards)) lines.push({ text: b.short, bold: true, size: 34, gap: 4 }, { text: `${b.user} / ${b.password}`, mono: true, size: 38, gap: 26 });
    root = room.buildMemo('로그인 계정', lines);
  } else {
    const mod = await import(`/models/${spec.module}.js`);
    await mod.preload?.();
    root = await mod.build({ ...(spec.opts || {}), props: spec.props || {} });
  }
  // Textures of loaded models arrive a moment later.
  await new Promise(r => setTimeout(r, 50));
  root.updateMatrixWorld(true);

  // What the bench measures before merging: outer box, and what the thing covers on the desk.
  const box = new THREE.Box3().setFromObject(root);
  const foot = (() => {
    const all = new THREE.Box3(), b = new THREE.Box3();
    root.traverse(m => {
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      b.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      if (b.min.y < 0.03) all.union(b);
    });
    return all.isEmpty() ? null : { minX: all.min.x, maxX: all.max.x, minZ: all.min.z, maxZ: all.max.z };
  })();
  if (spec.kind !== 'lights') batch(root);
  root.updateMatrixWorld(true);

  const chunks = []; let size = 0;
  const push = arr => { const off = size; chunks.push(arr); size += arr.byteLength; const pad = (4 - size % 4) % 4; if (pad) { chunks.push(new Uint8Array(pad)); size += pad; } return [off, arr.length]; };
  const hex = c => [c.r, c.g, c.b];          // linear working-space values (may exceed 1)

  // ---- textures
  const textures = [], texIndex = new Map(), texFiles = [];
  const texOf = (t, hint) => {
    if (!t || !t.image) return -1;
    const key = t.uuid;
    if (texIndex.has(key)) return texIndex.get(key);
    const img = t.image;
    let w = img.width || img.videoWidth, h = img.height || img.videoHeight;
    if (!w || !h) return -1;
    const k = Math.min(1, 2048 / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d');
    if (t.flipY === false) { g.translate(0, ch); g.scale(1, -1); }       // stored upside down relative to the usual convention
    try {
      if (img.data && !(img instanceof HTMLElement) && !(img instanceof ImageBitmap)) {
        const src = document.createElement('canvas'); src.width = w; src.height = h;
        const d = src.getContext('2d').createImageData(w, h), n = img.data.length / (w * h);
        for (let i = 0; i < w * h; i++) { d.data[i * 4] = img.data[i * n]; d.data[i * 4 + 1] = img.data[i * n + (n > 1 ? 1 : 0)]; d.data[i * 4 + 2] = img.data[i * n + (n > 2 ? 2 : 0)]; d.data[i * 4 + 3] = n > 3 ? img.data[i * n + 3] : 255; }
        src.getContext('2d').putImageData(d, 0, 0);
        g.drawImage(src, 0, 0, cw, ch);
      } else g.drawImage(img, 0, 0, cw, ch);
    } catch (err) { console.warn('texture skipped', err); return -1; }
    const jpeg = !hint.alpha && !hint.data && cw * ch > 512 * 512;
    const url = c.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.92);
    const i = textures.length;
    texFiles.push({ b64: url.slice(url.indexOf(',') + 1), ext: jpeg ? 'jpg' : 'png' });
    textures.push({
      file: i, w: cw, h: ch, repeat: [t.repeat.x, t.repeat.y], offset: [t.offset.x, t.offset.y], rotation: t.rotation,
      wrapS: t.wrapS, wrapT: t.wrapT, srgb: t.colorSpace === 'srgb', linear: !!hint.data, nearest: t.magFilter === THREE.NearestFilter,
    });
    texIndex.set(key, i);
    return i;
  };

  // ---- materials
  const materials = [], matIndex = new Map();
  const matOf = m => {
    if (!m) return -1;
    if (matIndex.has(m.uuid)) return matIndex.get(m.uuid);
    const alpha = !!(m.transparent || m.alphaTest);
    const o = {
      type: m.isMeshBasicMaterial ? 'basic' : 'std', name: m.name || '', color: m.color ? hex(m.color) : [1, 1, 1],
      opacity: m.opacity ?? 1, transparent: !!m.transparent, alphaTest: m.alphaTest || 0, side: m.side, depthWrite: m.depthWrite !== false, depthTest: m.depthTest !== false,
      additive: m.blending === THREE.AdditiveBlending, visible: m.visible !== false,
      map: texOf(m.map, { alpha }),
    };
    if (m.polygonOffset) o.offset = [m.polygonOffsetFactor, m.polygonOffsetUnits];
    if (m.isMeshStandardMaterial) {
      Object.assign(o, {
        roughness: m.roughness, metalness: m.metalness, emissive: hex(m.emissive), emissiveIntensity: m.emissiveIntensity,
        normalMap: texOf(m.normalMap, { data: true }), normalScale: m.normalScale?.x ?? 1,
        roughnessMap: texOf(m.roughnessMap, { data: true }), emissiveMap: m.emissiveMap ? texOf(m.emissiveMap, { alpha }) : -1,
        clearcoat: m.clearcoat || 0, clearcoatRoughness: m.clearcoatRoughness || 0, transmission: m.transmission || 0, env: m.envMapIntensity ?? 1,
      });
    }
    const i = materials.length; materials.push(o); matIndex.set(m.uuid, i);
    return i;
  };

  // ---- geometry
  const geos = [], geoIndex = new Map();
  const read = (a, n) => {
    if (!a) return null;
    if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute && a.itemSize === n && !a.normalized) return a.array.subarray(0, a.count * n);
    const out = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = k < a.itemSize ? a.getComponent(i, k) : 0;
    return out;
  };
  const geoOf = (mesh, full) => {
    const key = `${mesh.isInstancedMesh ? mesh.uuid : mesh.geometry.uuid}|${full ? 1 : 0}`;
    if (geoIndex.has(key)) return geoIndex.get(key);
    const g = mesh.geometry;
    let pos = read(g.attributes.position, 3), nrm = full ? read(g.attributes.normal, 3) : null, uv = read(g.attributes.uv, 2), col = full && mesh.material?.vertexColors ? read(g.attributes.color, 3) : null;
    let idx = g.index ? Uint32Array.from(g.index.array) : null;
    if (full && !nrm) { const c = g.clone(); c.computeVertexNormals(); nrm = read(c.attributes.normal, 3); }
    if (mesh.isInstancedMesh) {
      // One merged shape for all the copies.
      const n = pos.length / 3, count = mesh.count, m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), v = new THREE.Vector3();
      const P = new Float32Array(n * 3 * count), N = nrm ? new Float32Array(n * 3 * count) : null, U = uv ? new Float32Array(n * 2 * count) : null;
      const base = idx || Uint32Array.from({ length: n }, (_, i) => i), I = new Uint32Array(base.length * count);
      for (let k = 0; k < count; k++) {
        mesh.getMatrixAt(k, m4); n3.getNormalMatrix(m4);
        for (let i = 0; i < n; i++) {
          v.fromArray(pos, i * 3).applyMatrix4(m4).toArray(P, (k * n + i) * 3);
          if (N) v.fromArray(nrm, i * 3).applyMatrix3(n3).normalize().toArray(N, (k * n + i) * 3);
        }
        if (U) U.set(uv, k * n * 2);
        for (let i = 0; i < base.length; i++) I[k * base.length + i] = base[i] + k * n;
      }
      pos = P; nrm = N; uv = U; idx = I; col = null;
    }
    const o = { pos: push(pos), count: pos.length / 3 };
    if (nrm) o.nrm = push(nrm);
    if (uv) o.uv = push(uv);
    if (col) o.col = push(col);
    if (idx) o.idx = push(idx);
    if (Array.isArray(mesh.material) && g.groups.length) o.groups = g.groups.map(x => [x.start, x.count, x.materialIndex]);
    const i = geos.length; geos.push(o); geoIndex.set(key, i);
    return i;
  };

  // ---- nodes
  const nodes = [], idOf = new Map();
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), wp = new THREE.Vector3();
  const plain = v => { try { return JSON.parse(JSON.stringify(v)); } catch { return undefined; } };
  const walk = (o, parent) => {
    if (o.userData?.proxy && o.layers.mask === 4) return;                  // the shape drawn only for ambient occlusion
    if (o.isSprite || o.isLine || o.isPoints) return;
    if (o.matrixAutoUpdate) o.updateMatrix();
    o.matrix.decompose(p, q, s);
    const n = { parent, name: o.name || '', p: p.toArray(), q: q.toArray(), s: s.toArray() };
    if (!o.visible) n.hidden = true;
    const ud = {};
    for (const [k, v] of Object.entries(o.userData || {})) {
      if (o === root || k === 'proxy' || v == null || typeof v === 'function' || v.isObject3D || v.isMaterial || v.isTexture) continue;
      if (Array.isArray(v) && v.some(x => x?.isObject3D)) continue;
      const c = plain(v); if (c !== undefined) ud[k] = c;
    }
    if (Object.keys(ud).length) n.ud = ud;
    if (o.isMesh && o.geometry?.attributes.position && o.material) {
      const proxy = !!o.userData.proxy, draw = (o.layers.mask & 1) === 1, mats = Array.isArray(o.material) ? o.material : [o.material];
      if (draw || !proxy) {
        n.mesh = { geo: geoOf(o, draw), mats: mats.map(matOf), draw, pick: !proxy, cast: !!o.castShadow, recv: !!o.receiveShadow, order: o.renderOrder || 0 };
        if (mats.every(m => m.visible === false)) n.mesh.draw = false;
      }
    }
    if (o.isLight) {
      n.light = { kind: o.isHemisphereLight ? 'hemi' : o.isDirectionalLight ? 'dir' : o.isPointLight ? 'point' : o.isSpotLight ? 'spot' : 'ambient', color: hex(o.color), intensity: o.intensity, cast: !!o.castShadow };
      if (o.groundColor) n.light.ground = hex(o.groundColor);
      if (o.distance !== undefined) { n.light.distance = o.distance; n.light.decay = o.decay; }
      if (o.target) n.light.target = o.target.getWorldPosition(wp).toArray();
      if (o.castShadow && o.shadow?.camera) { const c = o.shadow.camera; n.light.shadow = { left: c.left, right: c.right, top: c.top, bottom: c.bottom, near: c.near, far: c.far, map: o.shadow.mapSize.x, bias: o.shadow.bias, normalBias: o.shadow.normalBias, radius: o.shadow.radius }; }
    }
    const id = nodes.length; nodes.push(n); idOf.set(o, id);
    for (const c of o.children) walk(c, id);
  };
  walk(root, -1);

  // ---- what the model says about itself; things that change while the lab runs become node / material references
  const info = {}, refs = {}, matRefs = {};
  for (const [k, v] of Object.entries(root.userData || {})) {
    if (v == null || typeof v === 'function') continue;
    if (v.isObject3D) { if (idOf.has(v)) refs[k] = idOf.get(v); continue; }
    if (v.isMaterial) { matRefs[k] = matOf(v); continue; }
    if (Array.isArray(v) && v.length && v.every(x => x?.isObject3D)) { refs[k] = v.map(x => idOf.get(x)); continue; }
    const c = plain(v); if (c !== undefined) info[k] = c;
  }

  const bin = new Uint8Array(size); let at = 0;
  for (const c of chunks) { bin.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), at); at += c.byteLength; }
  let b64 = '';
  for (let i = 0; i < bin.length; i += 0x8000) b64 += String.fromCharCode.apply(null, bin.subarray(i, i + 0x8000));
  return {
    json: { name: spec.name, info, refs, matRefs, box: { min: box.min.toArray(), max: box.max.toArray() }, foot, nodes, geos, materials, textures },
    bin: btoa(b64), texFiles,
  };
}

async function pageMisc() {
  const out = {};
  const label = (text, sub) => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    const g = c.getContext('2d');
    g.fillStyle = '#05070a'; g.fillRect(0, 0, 640, 360);
    g.fillStyle = '#8b96a6'; g.textAlign = 'center';
    g.font = '28px "Malgun Gothic", sans-serif'; g.fillText(text, 320, 175);
    g.font = '16px "Malgun Gothic", sans-serif'; g.fillText(sub, 320, 208);
    return c.toDataURL('image/png');
  };
  out.nosignal = label('신호 없음', 'HDMI 케이블과 보드 전원을 확인하세요');
  out.unplugged = label('입력 없음', 'HDMI 케이블이 연결되지 않았습니다');
  {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 1280, 720); grad.addColorStop(0, '#16324f'); grad.addColorStop(1, '#3a7ca5');
    g.fillStyle = grad; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#ffffff18'; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(900 + i * 60, 420 - i * 30, 260 - i * 30, 0, 7); g.fill(); }
    g.fillStyle = '#0d1117e6'; g.fillRect(0, 680, 1280, 40);
    g.fillStyle = '#4cc2ff'; g.fillRect(14, 690, 20, 20);
    g.fillStyle = '#e4e9f0'; g.font = '16px "Malgun Gothic", sans-serif';
    ['터미널', '시리얼', '성능 측정', '네트워크'].forEach((t, i) => { g.fillStyle = '#ffffff22'; g.fillRect(30, 30 + i * 96, 56, 56); g.fillStyle = '#e4e9f0'; g.fillText(t, 24, 108 + i * 96); });
    g.textAlign = 'right'; g.fillText('Workstation', 1262, 706);
    out.pcdesk = c.toDataURL('image/png');
  }
  {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.strokeStyle = '#4cc2ff'; g.lineWidth = 7; g.beginPath(); g.arc(32, 32, 24, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#4cc2ff55'; g.fill();
    out.marker = c.toDataURL('image/png');
  }
  return out;
}

async function pageShelf() {
  const { CATEGORIES } = await import('/js/parts.js');
  const shelf = window.lab.shelf;
  shelf.thumbsStarted = false;
  await shelf._thumbs();
  const cats = [];
  for (const c of CATEGORIES) {
    const items = [];
    for (const it of c.items) {
      const bg = it.el?.querySelector('.thumb')?.style.backgroundImage || '';
      const m = /url\("?(data:image\/png;base64,[^")]+)"?\)/.exec(bg);
      items.push({ kit: it.kit || null, type: it.type, title: it.title, sub: it.sub || '', props: it.props || null, thumb: m ? m[1] : null });
    }
    cats.push({ id: c.id, label: c.label, items });
  }
  const plugs = await import('/models/plugs.js');
  return { cats, plugInfo: plugs.PLUG_INFO, plugTypes: plugs.PLUG_TYPES, catalog: await (await fetch('/api/catalog')).json() };
}

// ------------------------------------------------------------------ here
const sha = buf => crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
const dataUrl = u => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64');

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader', '--window-size=1280,800'] });
const page = await browser.newPage();
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('  [page]', m.text().slice(0, 200)); });
await page.evaluateOnNewDocument(() => { localStorage.setItem('lab.seenHelp', '1'); localStorage.setItem('lab.gfx', 'low'); });
await page.goto(`${URL0}/?viewer=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.lab?.bench?.ready, { timeout: 120000 });
console.log('page ready');

const shelf = await page.evaluate(pageShelf);
const catalog = shelf.catalog;
fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog));
fs.writeFileSync(path.join(OUT, 'plugs.json'), JSON.stringify({ info: shelf.plugInfo, types: shelf.plugTypes }));
const thumbs = new Map();
for (const c of shelf.cats) for (const it of c.items) {
  if (!it.thumb) { it.thumb = ''; continue; }
  const buf = dataUrl(it.thumb), name = sha(buf) + '.png';
  if (!thumbs.has(name)) { thumbs.set(name, 1); fs.writeFileSync(path.join(OUT, 'thumbs', name), buf); }
  it.thumb = name;
}
fs.writeFileSync(path.join(OUT, 'parts.json'), JSON.stringify(shelf.cats));
for (const [k, v] of Object.entries(await page.evaluate(pageMisc))) fs.writeFileSync(path.join(OUT, 'misc', `${k}.png`), dataUrl(v));
console.log('shelf, catalog, pictures written');

const specs = [{ name: 'room', kind: 'room' }, { name: 'lights', kind: 'lights' }, { name: 'memo', kind: 'memo' }];
for (const t of shelf.plugTypes) specs.push({ name: `plug_${t}`, kind: 'plug', type: t });
for (const [type, b] of Object.entries(catalog.boards)) specs.push({ name: type, kind: 'model', module: b.model });
for (const [type, p] of Object.entries(catalog.peripherals)) if (p.model) specs.push({ name: type, kind: 'model', module: p.model, opts: p.opts });

const index = {};
let total = 0;
for (const spec of specs) {
  if (only.length && !only.includes(spec.name)) continue;
  const t0 = Date.now();
  let r;
  try { r = await page.evaluate(pageExport, spec); } catch (err) { console.log(`FAILED ${spec.name}: ${err.message.split('\n')[0]}`); continue; }
  const files = r.texFiles.map(f => { const buf = Buffer.from(f.b64, 'base64'), name = `${sha(buf)}.${f.ext}`; const file = path.join(OUT, 'tex', name); if (!fs.existsSync(file)) fs.writeFileSync(file, buf); return name; });
  for (const t of r.json.textures) t.file = files[t.file];
  const bin = zlib.gzipSync(Buffer.from(r.bin, 'base64'), { level: 9 });
  fs.writeFileSync(path.join(OUT, 'models', `${spec.name}.bin.gz`), bin);
  fs.writeFileSync(path.join(OUT, 'models', `${spec.name}.json`), JSON.stringify(r.json));
  const tris = r.json.nodes.reduce((n, x) => n + (x.mesh?.draw ? 1 : 0), 0);
  index[spec.name] = { nodes: r.json.nodes.length, draws: tris, bytes: bin.length };
  total += bin.length;
  console.log(`${spec.name.padEnd(18)} nodes ${String(r.json.nodes.length).padStart(5)}  drawn ${String(tris).padStart(4)}  mats ${String(r.json.materials.length).padStart(3)}  tex ${String(r.json.textures.length).padStart(2)}  ${(bin.length / 1024).toFixed(0).padStart(6)} KB  ${Date.now() - t0} ms`);
}
if (!only.length) fs.writeFileSync(path.join(OUT, 'models', 'index.json'), JSON.stringify(index));
console.log(`total ${(total / 1048576).toFixed(1)} MB`);
await browser.close();
