// Static files, sent the way a browser on a slow link wants them:
//   - compressed (brotli or gzip), with the compressed bytes kept in memory;
//   - with an ETag, so a reload costs a "not changed" answer instead of the file again;
//   - libraries under /node_modules/ may be reused for a day without asking;
//   - the page itself lists every script it will need (modulepreload), so the browser
//     fetches them all at once instead of discovering them one import at a time.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, WEB } from './config.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.py': 'text/plain; charset=utf-8', '.sh': 'text/plain; charset=utf-8',
};
const SQUEEZE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.glb', '.svg', '.wasm', '.py', '.sh']);
const NODE_MODULES = path.join(ROOT, 'node_modules') + path.sep;

const cache = new Map();      // file -> { tag, raw, br, gzip } (promises of Buffers)
const pack = {
  br: buf => new Promise((ok, no) => zlib.brotliCompress(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }, (e, out) => e ? no(e) : ok(out))),
  gzip: buf => new Promise((ok, no) => zlib.gzip(buf, { level: 7 }, (e, out) => e ? no(e) : ok(out))),
};

function entry(file, st, body) {
  const tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}${body ? '-p' + body.length.toString(36) : ''}"`;
  let e = cache.get(file);
  if (!e || e.tag !== tag) { e = { tag, raw: body ? Promise.resolve(body) : fs.promises.readFile(file) }; cache.set(file, e); }
  return e;
}

// ---- the page's script list ---------------------------------------------------
const IMPORT = /(?:^|[\n;}])\s*(?:import|export)\s*(?:[\w*${}\s,]*?\sfrom\s*)?['"]([^'"\n]+)['"]/g;
function resolveImport(spec, from) {
  if (spec === 'three') return '/node_modules/three/build/three.module.js';
  if (spec.startsWith('three/addons/')) return '/node_modules/three/examples/jsm/' + spec.slice(13);
  if (spec.startsWith('/')) return spec;
  if (spec.startsWith('.')) return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  return null;
}
const fileOf = url => url.startsWith('/node_modules/') ? path.join(ROOT, url.slice(1)) : path.join(WEB, url.slice(1));

let listed = { at: 0, html: '' };
function scriptList() {
  if (Date.now() - listed.at < 5000) return listed.html;
  const seen = new Set(), queue = ['/js/main.js'];
  try { for (const f of fs.readdirSync(path.join(WEB, 'models'))) if (f.endsWith('.js')) queue.push(`/models/${f}`); } catch { /* no models folder */ }
  while (queue.length) {
    const url = queue.pop();
    if (seen.has(url)) continue;
    let src;
    try { src = fs.readFileSync(fileOf(url), 'utf8'); } catch { continue; }
    seen.add(url);
    if (src.length > 3e5 && !/three\.module\.js$/.test(url)) continue;      // bundles (xterm, three.core) import nothing
    for (const m of src.matchAll(IMPORT)) { const next = resolveImport(m[1], url); if (next && /\.m?js$/.test(next) && !seen.has(next)) queue.push(next); }
  }
  listed = { at: Date.now(), html: [...seen].sort().map(u => `<link rel="modulepreload" href="${u}">`).join('\n') };
  return listed.html;
}

/** Answer a request for `file` (already checked to be inside an allowed folder). */
export async function sendStatic(req, res, file) {
  let st;
  try { st = await fs.promises.stat(file); } catch { st = null; }
  if (!st?.isFile()) { res.writeHead(404); res.end('not found'); return; }
  const ext = path.extname(file).toLowerCase();
  let body = null;
  if (file === path.join(WEB, 'index.html')) {
    const html = await fs.promises.readFile(file, 'utf8');
    body = Buffer.from(html.replace('</head>', `${scriptList()}\n</head>`));
  }
  const e = entry(file, st, body);
  const head = {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': file.startsWith(NODE_MODULES) ? 'public, max-age=86400' : 'no-cache',
    etag: e.tag, vary: 'accept-encoding',
  };
  if (req.headers['if-none-match'] === e.tag) { res.writeHead(304, head); res.end(); return; }
  const accepts = String(req.headers['accept-encoding'] || '');
  const how = !SQUEEZE.has(ext) || st.size < 600 ? null : /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
  try {
    let buf = await e.raw;
    if (how) { buf = await (e[how] ||= e.raw.then(pack[how])); head['content-encoding'] = how; }
    head['content-length'] = buf.length;
    res.writeHead(200, head);
    res.end(req.method === 'HEAD' ? undefined : buf);
  } catch (err) {
    cache.delete(file);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}
