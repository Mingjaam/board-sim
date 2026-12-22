import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', defaultViewport: { width: 1920, height: 1080 } });
const p = await b.newPage();
await p.goto('file:///' + process.argv[2].replace(/\\/g, '/') + '/preview.html', { waitUntil: 'networkidle0' });
await p.addStyleTag({ content: '@page{size:1920px 1080px;margin:0} body{background:#fff} section{margin:0 !important;page-break-after:always;break-after:page}' });
await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: process.argv[3], width: '1920px', height: '1080px', printBackground: true });
await b.close();
