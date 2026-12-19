import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const server = spawn('node', ['test/demo-server.mjs'], { stdio: 'inherit', env: process.env });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'http://127.0.0.1:3000';
for (let i = 0; i < 80; i++) {
  try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch {}
  await wait(500);
}
await wait(1500);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const shot = async (name) => { await page.screenshot({ path: `/downloads/shots/${name}.png`, fullPage: false }); console.log('shot', name); };

await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await shot('01-login');

await page.fill('input[type=email]', 'demo@alimni.webix');
await page.fill('input[type=password]', 'Webix1234');
await page.click('button.btn--primary');
await page.waitForSelector('.exam-card', { timeout: 15000 });
await shot('02-dashboard');

await page.click('.exam-card button:has-text("افتح")');
await page.waitForSelector('.share', { timeout: 15000 });
await shot('03-exam-questions');

await page.click('button.tab:has-text("التسليمات")');
await wait(800);
await shot('04-submissions');

await page.click('button.tab:has-text("التقرير")');
await wait(1500);
await shot('05-report');

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const m = await mobile.newPage();
await m.goto(BASE + '/exam/demo', { waitUntil: 'networkidle' });
await m.screenshot({ path: '/downloads/shots/06-student-start.png' });
await m.fill('.student__card input', 'يوسف عبد الرحمن');
await m.click('button.btn--primary');
await m.waitForSelector('.student__q', { timeout: 10000 });
await m.screenshot({ path: '/downloads/shots/07-student-exam.png' });
console.log('done');

await browser.close();
server.kill();
process.exit(0);
