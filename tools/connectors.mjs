#!/usr/bin/env node
// Write server/connectors.js: for every kind of thing on the bench, the connector type of each of its plugs and ports
// (usb-a, hdmi, dupont, ...). The server checks connect commands against it (server/lab.js), the way the web page
// only offers ports that fit the plug in hand (web/js/bench.js _candidates).
//
// The types live in the 3D models (web/models/*.js, userData.ports / cables). The models are browser code, so this
// reads them from the Unity export of the same models (unity/Assets/StreamingAssets/lab/models/*.json, made by
// unity/tools/export-models.mjs), plus what the catalog itself says (cables, microSD).
// Run it again after `export-models.mjs`, i.e. whenever a model gains or renames a plug or a port:
//
//   node tools/connectors.mjs          write server/connectors.js
//   node tools/connectors.mjs --check  only say whether server/connectors.js is up to date (exit 1 if not)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOARDS, PERIPHERALS } from '../server/catalog.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODELS = path.join(ROOT, 'unity', 'Assets', 'StreamingAssets', 'lab', 'models');
const OUT = path.join(ROOT, 'server', 'connectors.js');

const table = {}, gaps = [];
for (const [type, def] of [...Object.entries(BOARDS), ...Object.entries(PERIPHERALS)].sort(([a], [b]) => a.localeCompare(b))) {
  let info = null;
  try { info = JSON.parse(fs.readFileSync(path.join(MODELS, `${type}.json`), 'utf8')).info; } catch { /* no model of its own */ }
  const ports = {}, plugs = {};
  for (const p of info?.ports || []) if (p.id && p.type) ports[p.id] = p.type;
  for (const c of info?.cables || []) if (c.id && c.plugType) plugs[c.id] = c.plugType;
  if (info?.acPlug !== undefined) plugs.ac ??= 'ac';                     // a power adapter's mains end
  if (info?.selfPlug && info.plugType) plugs.self ??= info.plugType;     // a stick that is its own plug (USB drive, dongles)
  if (def.selfPlug) plugs.self ??= def.selfPlug;                         // the microSD card
  if (def.cable?.plug) for (const p of def.plugs || []) plugs[p] ??= def.cable.plug;   // both ends of a cable
  for (const p of def.plugs || []) if (!plugs[p]) gaps.push(`${type}: plug ${p}`);
  for (const p of def.ports || []) if (!ports[p]) gaps.push(`${type}: port ${p}`);
  if (Object.keys(ports).length || Object.keys(plugs).length) table[type] = { ...(Object.keys(plugs).length ? { plugs } : {}), ...(Object.keys(ports).length ? { ports } : {}) };
}

const text = `// Made by tools/connectors.mjs from the 3D models: do not edit by hand, run it again after a model changes.
// type -> { plugs: { plug: connector }, ports: { port: connector } }. A port of type gpio40 takes dupont leads.
export const CONNECTORS = ${JSON.stringify(table, null, 1).replace(/\n\s*/g, ' ').replace(/ \}/g, ' }')};
`.replace(/\{ "/g, '{ "').replace(/(\}, )("[^"]+": \{ "(plugs|ports)")/g, '},\n  $2');

if (gaps.length) console.error(`형식을 알 수 없는 것 (검사하지 않음):\n  ${gaps.join('\n  ')}`);
if (process.argv.includes('--check')) {
  const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  // Compare without \r: a Windows checkout (core.autocrlf) has CRLF line ends and would always look different.
  if (now.replace(/\r/g, '') === text.replace(/\r/g, '')) { console.log('server/connectors.js 는 최신입니다'); process.exit(0); }
  console.log('server/connectors.js 가 모델과 다릅니다: node tools/connectors.mjs 로 다시 만드세요'); process.exit(1);
}
fs.writeFileSync(OUT, text);
console.log(`server/connectors.js: ${Object.keys(table).length}종`);
