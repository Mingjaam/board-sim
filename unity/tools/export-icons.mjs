#!/usr/bin/env node
// Turn the line icons of web/js/icons.js into white PNGs for the Unity app (which tints them).
// Run after changing that file, then build:   node unity/tools/export-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { ICONS } from '../../web/js/icons.js';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'Assets', 'Resources', 'Ui', 'icons');
const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const page = await b.newPage();
const pics = await page.evaluate(icons => Object.entries(icons).map(([name, d]) => {
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d'); g.scale(4, 4); g.strokeStyle = '#fff'; g.lineWidth = 1.9; g.lineCap = g.lineJoin = 'round'; g.stroke(new Path2D(d));
  return [name, c.toDataURL('image/png').split(',')[1]];
}), ICONS);
await b.close();
fs.mkdirSync(OUT, { recursive: true });
for (const [name, data] of pics) fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
console.log(`${pics.length} icons -> ${OUT}`);
