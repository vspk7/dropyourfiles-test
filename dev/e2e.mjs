// The automated run in a real browser.   node dev/e2e.mjs
// Needs Playwright (npm install playwright, outside this folder), Chrome, and openssl.
//   CHANNEL=msedge   another browser      SHOTS=<folder>   save pictures of the screens
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { FakeGitHub } from '../fake-github.js';
import { sha256hex, utf8 } from '../util.js';
import { apiServer } from './fake-api.mjs';
import { ROOT, siteServer } from './server.mjs';

const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url)('playwright');
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const who = { owner: 'test-owner', repo: 'test-files', token: 'github_pat_madeup0TOKEN' };
const fake = new FakeGitHub(who);

// ---- servers; settings.js can be handed out with smaller numbers ----
let config = null;
let oldConfig = null;
let tweak = {};
let keyFiles = {};
let noUnderscore = false;
const site = siteServer(async (name) => {
  if (name === 'dropyourfiles-config.json') return config;
  if (name === 'dropnest-config.json') return oldConfig; // the name from before 2027
  if (/^(dropyourfiles|dropnest)-passkey-/.test(name)) return keyFiles[name] ?? null;
  if (name === 'sw-test.js') return '';
  if (noUnderscore && /(^|\/)_/.test(name)) return null;
  if (name === 'settings.js' && Object.keys(tweak).length) {
    let t = readFileSync(join(ROOT, name), 'utf8');
    for (const [k, v] of Object.entries(tweak)) {
      const next = t.replace(new RegExp(`(\\n  ${k}: )[^,]+,`), `$1${v},`);
      if (next === t) throw new Error('no setting ' + k);
      t = next;
    }
    return t;
  }
  return undefined;
}, 'no-store');
const listen = (s, port) => new Promise((ok) => { s.listen(port, '127.0.0.1', ok); });
await listen(site, 4180);
const api = apiServer(fake, site);
await listen(api, 4443);
const URL0 = 'http://localhost:4180/dropnest/';

const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: ['--no-proxy-server', '--host-resolver-rules=MAP api.github.com:443 127.0.0.1:4443, MAP *.github.io:443 127.0.0.1:4443'],
});
const problems = [];
async function computer(opts = {}) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.outside = [];
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(URL0) && !u.startsWith('https://api.github.com/') && !/^(blob|chrome|chrome-extension):/.test(u)) page.outside.push(u); });
  page.on('pageerror', (e) => problems.push('page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  return page;
}

// ---- checking ----
let passed = 0;
let failed = 0;
const ok = (cond, name, detail = '') => { if (cond) { passed++; console.log('ok   ' + name); } else { failed++; console.log(`FAIL ${name} ${String(detail).replace(/\n/g, ' / ')}`); } };
const part = async (title, run) => {
  if (process.env.ONLY && !title.includes(process.env.ONLY) && !title.startsWith('setup')) return;
  console.log('\n' + title);
  try { await run(); } catch (e) { failed++; console.log(`FAIL (stopped) ${title}: ${e.message.split('\n').slice(0, 6).join(' | ')}`); if (lastPage && SHOTS) await lastPage.screenshot({ path: join(SHOTS, `failure-${title.slice(0, 9).replace(/ /g, '_')}.png`) }).catch(() => {}); }
  fake.set = {};
  tweak = {};
  await lastPage?.context().setOffline(false).catch(() => {}); // one failed part must not break the next
};
let lastPage = null;
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); };
const btn = (page, name, exact = true) => page.getByRole('button', { name, exact });
const sees = async (page, text) => { await page.getByText(text).first().waitFor(); return true; };
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await new Promise((r) => { setTimeout(r, 50); }); } };
const download = async (page, click) => { const [d] = await Promise.all([page.waitForEvent('download'), click()]); return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) }; };
const paths = () => [...fake.files().keys()].sort();
const content = (p) => Buffer.from(fake.blobs.get(fake.files().get(p)) || []);
const index = () => JSON.parse(content('.dropyourfiles/index.json').toString());
const readme = () => content('README.md').toString();
const messages = () => fake.history().map((c) => fake.commits.get(c).message);
const F = (name, body, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: Buffer.from(body) });

const PDF = 'JVBERi0xLjMKJZOMi54gUmVwb3J0TGFiIEdlbmVyYXRlZCBQREYgZG9jdW1lbnQgKG9wZW5zb3VyY2UpCjEgMCBvYmoKPDwKL0YxIDIgMCBSCj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9CYXNlRm9udCAvSGVsdmV0aWNhIC9FbmNvZGluZyAvV2luQW5zaUVuY29kaW5nIC9OYW1lIC9GMSAvU3VidHlwZSAvVHlwZTEgL1R5cGUgL0ZvbnQKPj4KZW5kb2JqCjMgMCBvYmoKPDwKL0NvbnRlbnRzIDcgMCBSIC9NZWRpYUJveCBbIDAgMCAzMDAgMjAwIF0gL1BhcmVudCA2IDAgUiAvUmVzb3VyY2VzIDw8Ci9Gb250IDEgMCBSIC9Qcm9jU2V0IFsgL1BERiAvVGV4dCAvSW1hZ2VCIC9JbWFnZUMgL0ltYWdlSSBdCj4+IC9Sb3RhdGUgMCAvVHJhbnMgPDwKCj4+IAogIC9UeXBlIC9QYWdlCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9QYWdlTW9kZSAvVXNlTm9uZSAvUGFnZXMgNiAwIFIgL1R5cGUgL0NhdGFsb2cKPj4KZW5kb2JqCjUgMCBvYmoKPDwKL0F1dGhvciAoYW5vbnltb3VzKSAvQ3JlYXRpb25EYXRlIChEOjIwMjYxMjI2MTUyODUyKzA1JzAwJykgL0NyZWF0b3IgKGFub255bW91cykgL0tleXdvcmRzICgpIC9Nb2REYXRlIChEOjIwMjYxMjI2MTUyODUyKzA1JzAwJykgL1Byb2R1Y2VyIChSZXBvcnRMYWIgUERGIExpYnJhcnkgLSBcKG9wZW5zb3VyY2VcKSkgCiAgL1N1YmplY3QgKHVuc3BlY2lmaWVkKSAvVGl0bGUgKHVudGl0bGVkKSAvVHJhcHBlZCAvRmFsc2UKPj4KZW5kb2JqCjYgMCBvYmoKPDwKL0NvdW50IDEgL0tpZHMgWyAzIDAgUiBdIC9UeXBlIC9QYWdlcwo+PgplbmRvYmoKNyAwIG9iago8PAovRmlsdGVyIFsgL0FTQ0lJODVEZWNvZGUgL0ZsYXRlRGVjb2RlIF0gL0xlbmd0aCAxNTAKPj4Kc3RyZWFtCkdhcHBWMGFiY18nTF9nXWBARWY3ci1vQHFsUXJGNllrVTAoPD1mZFNaaEh0cSxmMjdTKWVNUE8iS2QtRis8JS5UOzMqbGZeP3IwVShOVVBpUTJDKDZtQz85aGJLWToyJDo1O0UrdVczaTF0bSxJRkZuW2Y5Y1A1TW86PT8uXC4nWi8vYGhmJVoiQDpdcjtjZE4sJiV+PmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDgKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDYxIDAwMDAwIG4gCjAwMDAwMDAwOTIgMDAwMDAgbiAKMDAwMDAwMDE5OSAwMDAwMCBuIAowMDAwMDAwMzkyIDAwMDAwIG4gCjAwMDAwMDA0NjAgMDAwMDAgbiAKMDAwMDAwMDcyMSAwMDAwMCBuIAowMDAwMDAwNzgwIDAwMDAwIG4gCnRyYWlsZXIKPDwKL0lEIApbPDg5ZjNkMTEyYzBhZDUzMmNkNGUxOGZlOGVmOGU1ZGQ2Pjw4OWYzZDExMmMwYWQ1MzJjZDRlMThmZThlZjhlNWRkNj5dCiUgUmVwb3J0TGFiIGdlbmVyYXRlZCBQREYgZG9jdW1lbnQgLS0gZGlnZXN0IChvcGVuc291cmNlKQoKL0luZm8gNSAwIFIKL1Jvb3QgNCAwIFIKL1NpemUgOAo+PgpzdGFydHhyZWYKMTAyMAolJUVPRgo=';
const WEBM = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJZEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggJD7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAxV0GNTGF2ZjYwLjE2LjEwMUSJiECPQAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYgJ074V0EQJfJyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAvrwgDgibCBILqBIJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDFzc9ZjwItjxYgJ074V0EQJfGfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDEuMDAwMDAwMDAwAB9DtnVAnueBAKO9gQAAgNACAJ0BKiAAIAAARwiFhYiFhIgCAgJ1qgP4AgghCD0A/v9NEv/8WFfxYV/FhX/xYV/8/M7txfzmAKOVgQDIALEBAAEQEAAYABhYL/QACHAAo5WBAZAAsQEAARAQABgAGFgv9AAIcACjlYECWACxAQABEBAAGAAYWC/0AAhwAKOVgQMgALEBAAEQEAAYABhYL/QACHAAHFO7a5G7j7OBALeK94EB8YIBn/CBAw==';
const MP4 = 'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN0bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAp50cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAACAAAAAgAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAQAAABAAAAAAIWbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABwW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYFzdGJsAAAAvXN0c2QAAAAAAAAAAQAAAK1hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAIABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAM2F2Y0MBZAAK/+EAGGdkAAqs2UlsBEAAAAMAQAAAAwKDxIllgAEABGjvvLD9+PgAAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAAGHgAABh4AAAAGHN0dHMAAAAAAAAAAQAAAAUAAAgAAAAAFHN0c3MAAAAAAAAAAQAAAAEAAAA4Y3R0cwAAAAAAAAAFAAAAAQAAEAAAAAABAAAoAAAAAAEAABAAAAAAAQAAAAAAAAABAAAIAAAAABxzdHNjAAAAAAAAAAEAAAABAAAABQAAAAEAAAAoc3RzegAAAAAAAAAAAAAABQAAAt4AAAANAAAADAAAAAwAAAAMAAAAFHN0Y28AAAAAAAAAAQAAA6QAAABidWR0YQAAAFptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAC1pbHN0AAAAJal0b28AAAAdZGF0YQAAAAEAAAAATGF2ZjYwLjE2LjEwMQAAAAhmcmVlAAADF21kYXQAAAK3BgX//7PcRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY0IHIzMTA4IDMxZTE5ZjkgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDIzIC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MSByZWY9MSBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgzOjB4MyBtZT1oZXggc3VibWU9MiBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0wIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MCA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0wIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgc3RpdGNoYWJsZT0xIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTEga2V5aW50PTI1MCBrZXlpbnRfbWluPTUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD0xMCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAfZYiEABX/5P8F4PqBgW/d/9vy1YQysn972S7h4JkPgQAAAAlBmiQYgl/+q4AAAAAIQZ5CQgn/NSEAAAAIAZ5hRBL/REAAAAAIAZ5jRBL/REE=';

let PASS = '';
// The unlock screen: something behind "More", and the page for people who forgot.
async function more(page, name) { await page.getByText('More', { exact: true }).click(); await btn(page, name).click(); }
async function forgot(page, way) { await page.getByRole('button', { name: /^(Forgot your passphrase|Lost your passkey)/ }).click(); await page.getByRole('button', { name: way }).click(); if (/recovery/.test(String(way))) await page.getByText('Paste it by hand instead').click(); }
async function toTokenStep(page) {
  await page.goto(URL0);
  const forgot = page.getByRole('button', { name: /^(Forgot your passphrase|Lost your passkey)/ });
  await forgot.or(btn(page, 'This is my site')).waitFor();
  if (await forgot.isVisible()) await more(page, 'Run setup again (new token)');
  await btn(page, 'This is my site').click();
  await page.getByLabel('Owner (your').fill(who.owner);
  await page.getByLabel('Name of the files repo').fill(who.repo);
  await btn(page, 'Next').click();
}
async function toLockStep(page) {
  await toTokenStep(page);
  await page.getByLabel('Token', { exact: true }).fill(who.token);
  await btn(page, 'Check the token').click();
  await page.locator('.words').or(page.getByText('Choose how you unlock on every device')).first().waitFor();
}
async function finishSetup(page) {
  await btn(page, 'Lock the token').click();
  await btn(page, 'Is it in place?').waitFor({ timeout: 40000 });
  if (await page.getByText('Do it by hand', { exact: true }).isVisible()) await page.getByText('Do it by hand', { exact: true }).click();
  const d = await download(page, () => btn(page, 'Download dropyourfiles-config.json').click());
  config = d.bytes.toString();
  return d;
}
async function generated(page) {
  await page.waitForFunction(() => document.querySelector('.words')?.textContent.split(' ').length === 6);
  PASS = await page.locator('.words').textContent();
  await page.locator('#again').fill(PASS);
}
async function unlock(page, pass = PASS) {
  lastPage = page;
  await page.goto(URL0);
  await page.getByLabel('Passphrase').fill(pass);
  await btn(page, 'Unlock').click();
  await page.getByRole('tab', { name: 'Drop your files' }).waitFor();
}
const pickFiles = (page, files) => page.getByLabel('Choose files').setInputFiles(files);
async function dropIt(page, folder, files) {
  await page.getByRole('tab', { name: 'Drop your files' }).click();
  await page.getByLabel('Name this drop').fill(folder);
  await pickFiles(page, files);
  await btn(page, 'Drop').click();
  await page.getByText(/^Dropped \d+ files? into/).waitFor();
}
async function view(page) {
  await page.getByRole('tab', { name: /^View your files/ }).click();
  await page.getByText('GitHub counts').waitFor();
  await until(async () => !(await page.locator('#page .note.busy').first().isVisible()));
}
const openDrop = async (page, name) => { const b = page.getByRole('button', { name, exact: true }); if (await b.getAttribute('aria-expanded') !== 'true') await b.click(); return page.locator('article', { has: b }); };

// ================================================================ setup
const A = await computer();
lastPage = A;
const hide = (page, hidden) => page.evaluate((v) => {
  Object.defineProperty(document, 'hidden', { value: v, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
await part('setup and token checks', async () => {
  await A.goto(URL0);
  ok(await sees(A, 'Set up your nest'), 'no config file: setup is shown');
  await shot(A, '01-setup');
  await toTokenStep(A);
  const href = await A.getByRole('link', { name: 'Open GitHub\'s token page' }).getAttribute('href');
  ok(/expires_in=90&contents=write/.test(href) && /target_name=test-owner/.test(href), 'the token link is filled in');
  await shot(A, '02-token');
  const tryToken = async (t) => { await A.getByLabel('Token', { exact: true }).fill(t); await btn(A, 'Check the token').click(); };
  await tryToken('ghp_oldstyle');
  ok(await sees(A, 'old-style token'), 'an old-style token is refused');
  await tryToken('github_pat_wrong');
  ok(await sees(A, 'expired or was revoked'), 'a token GitHub does not know is refused');
  // "Not found" from GitHub: the page must say which of the possible reasons it is.
  const missing = async (o, r, set, want, name) => {
    fake.set = set;
    await A.getByRole('button', { name: 'Change' }).nth(1).click();
    await A.getByLabel('Owner (your').fill(o);
    await A.getByLabel('Name of the files repo').fill(r);
    await btn(A, 'Next').click();
    await tryToken(who.token);
    ok(await sees(A, want), name);
  };
  await missing('other-owner', who.repo, {}, 'type "test-owner" as the owner', 'not found: a repo of the same name in another account is recognised');
  await missing(who.owner, 'mistyped', {}, 'It opens test-owner/test-files', 'not found: a token for another repo is recognised');
  await missing('other-owner', 'mistyped', { opens: [] }, 'You typed "other-owner" as the owner', 'not found: a token of another account is recognised');
  await missing(who.owner, 'mistyped', { opens: [] }, 'It opens no private repo at all', 'not found: a token without the repo is recognised');
  fake.set = {};
  await A.getByRole('button', { name: 'Change' }).nth(1).click();
  await A.getByLabel('Name of the files repo').fill(who.repo);
  await btn(A, 'Next').click();
  fake.private = false;
  await tryToken(who.token);
  ok(await sees(A, 'The files repo is public'), 'a public files repo is refused at setup');
  fake.private = true;
  fake.set.readOnly = true;
  await tryToken(who.token);
  ok(await sees(A, 'may not have "Contents: Read and write"'), 'a read-only token is refused at setup');
  fake.set = { wide: true };
  await tryToken(who.token);
  ok(await sees(A, 'also see 1 other private repo'), 'a token that reaches another private repo is pointed out');
  fake.set = {};
  ok(fake.head === null, 'nothing was saved so far');
  await tryToken(who.token);
  await A.locator('.words').waitFor();
  ok(paths().join() === 'README.md' && messages().join() === 'DropYourFiles: start', 'an empty repo is started with a README');
  ok(await A.getByRole('radio', { name: /Generate a passphrase/ }).isChecked(), '"Generate" is selected at first');
  await A.waitForFunction(() => document.querySelector('.words').textContent.split(' ').length === 6);
  const first = await A.locator('.words').textContent();
  await btn(A, 'Give me another').click();
  ok(await A.locator('.words').textContent() !== first, '"Give me another" gives other words');
  await btn(A, 'Copy the words').click();
  await btn(A, 'Copied').waitFor();
  ok(await A.evaluate(() => navigator.clipboard.readText()) === await A.locator('.words').textContent(), 'the words can be copied, as shown after the change');
  await shot(A, '03-lock');
  await A.locator('#again').fill(first);
  await btn(A, 'Lock the token').click();
  ok(await sees(A, 'not the same as the six words'), 'the words must be typed back');

  await A.getByRole('radio', { name: /Choose your own/ }).check();
  await A.getByLabel('Your passphrase').fill('test-files are here 99');
  ok(await sees(A, 'It contains "test-files"'), 'an own passphrase with the repo name is refused');
  await A.getByLabel('Your passphrase').fill('seven purple kettles argue');
  await A.getByLabel('Type it again').fill('seven purple kettles agree');
  await btn(A, 'Lock the token').click();
  ok(await sees(A, 'The two passphrases are not the same'), 'an own passphrase must be typed twice');

  await A.getByRole('radio', { name: /Generate a passphrase/ }).check();
  await btn(A, 'Give me another').click();
  await generated(A);
  await A.getByLabel('Save a recovery code').uncheck();
  ok(await sees(A, 'Without it you have to make a new token'), 'leaving the recovery code off gives a warning');
  await A.getByLabel('Save a recovery code').check();
  await A.getByLabel('Encrypt files and their names').check();
  ok(await A.getByLabel('Save a recovery code').count() === 0, 'with encryption it is not offered');
  await A.getByLabel('Encrypt files and their names').uncheck();
  await shot(A, '30-setup-recovery');
  const d = await finishSetup(A);
  ok(await sees(A, 'saved in your private files repo') && paths().includes('.dropyourfiles/recovery.txt'), 'setup saves the recovery code by itself');
  ok(d.name === 'dropyourfiles-config.json', 'the config file has the right name');
  ok(JSON.parse(config).names === 'dropyourfiles' && !paths().some((p) => /dropnest/.test(p)), 'nothing in a new setup carries the old name');
  const c = JSON.parse(config);
  ok(!config.includes('github_pat') && !config.includes(who.repo) && !config.includes(who.owner), 'the config file shows neither token nor repo name');
  ok(Buffer.from(c.cipher.data, 'base64').length === 1024 + 16, 'the locked part has a fixed size');
  ok(c.kdf.m === 65536 && c.kdf.t === 2 && c.kdf.p === 1, 'the lock settings are the fixed ones');
  await shot(A, '04-config');
  await A.emulateMedia({ media: 'print' });
  const printed = await A.locator('.print-only').innerText();
  ok(/recovery sheet/.test(printed) && !printed.includes(PASS) && !/github_pat/.test(printed), 'the recovery sheet holds neither passphrase nor token');
  await shot(A, '05-print');
  await A.emulateMedia({ media: 'screen' });
  await btn(A, 'Is it in place?').click();
  ok(await sees(A, 'Unlock your nest'), 'with the config file in place, unlock is shown');
  ok(await A.locator('input').evaluateAll((els) => els.every((e) => !e.value)), 'no secret is left in a box');
});
const KEEP = config;
const plainPass = PASS;

// ================================================================ unlock
await part('unlock', async () => {
  await shot(A, '06-unlock');
  await A.getByLabel('Passphrase').fill('wrong words entirely for this lock');
  await btn(A, 'Unlock').click();
  ok(await sees(A, 'Wrong passphrase'), 'a wrong passphrase is refused');
  ok(await A.getByLabel('Passphrase').inputValue() === '', 'the box is emptied after use');
  await A.getByLabel('Passphrase').fill('  ' + PASS.toUpperCase().replace(' ', '   ') + ' ');
  await btn(A, 'Unlock').click();
  ok(await A.getByRole('tab', { name: 'Drop your files' }).waitFor().then(() => true), 'capitals and extra spaces do not matter for generated words');
  ok(await sees(A, '1 person can open it: test-owner'), 'the people who can open the repo are named');
  await btn(A, 'Lock').click();
  ok(await sees(A, 'You pressed Lock.'), 'Lock works');
  for (const [name, edit, msg] of [
    ['the date', (c) => { c.created = '2020-01-01T00:00:00.000Z'; }, 'Wrong passphrase'],
    ['the kind', (c) => { c.passphraseKind = 'own'; }, 'Wrong passphrase'],
    ['weaker settings', (c) => { c.kdf.m = 8; }, 'outside the allowed range'],
    ['the version', (c) => { c.v = 2; }, 'not one this version understands'],
  ]) {
    const c = JSON.parse(KEEP); edit(c); config = JSON.stringify(c);
    await A.goto(URL0);
    if (msg === 'Wrong passphrase') { await A.getByLabel('Passphrase').fill(PASS); await btn(A, 'Unlock').click(); }
    ok(await sees(A, msg), `a config file with ${name} edited does not open`);
  }
  config = '{ broken';
  await A.goto(URL0);
  ok(await sees(A, 'is damaged'), 'a damaged config file is reported, not taken for "no setup"');
  config = KEEP;
  fake.private = false;
  await A.goto(URL0);
  await A.getByLabel('Passphrase').fill(PASS);
  await btn(A, 'Unlock').click();
  ok(await sees(A, 'The files repo is public'), 'a public files repo is refused at unlock');
  fake.private = true;
  noUnderscore = true;
  const N = await computer();
  await N.goto(URL0);
  await N.getByLabel('Passphrase').fill(PASS);
  await btn(N, 'Unlock').click();
  await N.getByText('could not start the lock').waitFor({ timeout: 30000 });
  ok(true, 'a site without .nojekyll fails with a plain message, not silently');
  noUnderscore = false;
  await N.context().close();
});

// ================================================================ drop and pick up
const B = await computer();
await part('drop on A, pick up on B', async () => {
  await unlock(A);
  await shot(A, '07-drop');
  const before = messages().length;
  await dropIt(A, 'tax papers', [F('invoice.pdf', '%PDF-1.7 pretend\x00'), F('notes.txt', 'hello from A\n'), F('empty.txt', '')]);
  ok(messages().length === before + 1 && messages()[0] === 'drop: tax papers (3 files)', 'a drop of three files is one commit');
  ok(content('tax papers/notes.txt').toString() === 'hello from A\n', 'the file arrived as it was');
  ok(readme().includes('`tax papers`') && readme().includes('`invoice.pdf`'), 'the README lists the drop');
  await unlock(B);
  await view(B);
  const card = await openDrop(B, 'tax papers');
  ok(/not picked up/.test(await card.innerText()) && /expires in 7 days/.test(await card.innerText()), 'B sees the drop, not picked up, with its expiry');
  const d = await download(B, () => btn(B, 'Download notes.txt').click());
  ok(d.name === 'notes.txt' && d.bytes.toString() === 'hello from A\n', 'B downloads the same bytes with only the passphrase typed');
  ok(await until(async () => /1 of 3 downloaded/.test(await card.innerText())), 'the download is noted');
  await shot(B, '08-view');
  const z = await download(B, () => btn(B, 'Download all').click());
  ok(z.name === 'tax papers.zip' && z.bytes.readUInt32LE(0) === 0x04034b50, 'a whole drop downloads as one .zip');
  ok(await until(() => Object.keys(index().drops['tax papers'].got).length === 3) && await until(async () => /picked up/.test(await card.innerText()) && !/not picked/.test(await card.innerText())), 'when everything was downloaded the drop counts as picked up');
  ok(await until(() => readme().includes('picked up')), 'the README says so too');
  fake.set.corrupt = fake.files().get('tax papers/notes.txt');
  await btn(B, 'Download notes.txt').click();
  ok(await sees(B, 'arrived damaged'), 'a damaged download is refused');
  fake.set = {};
  await dropIt(A, '', [F('x.txt', 'x')]).catch(() => {});
  ok(paths().some((p) => /^\d{4}-\d\d-\d\d_\d{4}\/x\.txt$/.test(p)), 'an empty name becomes the date and time');
});

await part('names and doubles', async () => {
  await dropIt(A, '../.git', [F('CON.txt', '1'), F('a:b?.txt', '2')]);
  ok(paths().includes('---git/-CON.txt') || paths().includes('--/-CON.txt') || paths().some((p) => /git\/-CON\.txt$/.test(p)), 'unsafe names are cleaned', paths().join());
  await dropIt(A, '__proto__', [F('p.txt', 'p')]);
  ok(Object.prototype.hasOwnProperty.call(index().drops, '__proto__'), 'a drop named __proto__ is only a name');
  await dropIt(A, 'README.md', [F('r.txt', 'r')]);
  ok(paths().includes('README.md-drop/r.txt') && readme().startsWith('# My drops'), 'a drop named README.md does not touch the list');
  await dropIt(A, '![x](http://e.vil) `tick', [F('n.txt', 'n')]);
  ok(/- `` ?!\[x\]\(http-/.test(readme()), 'a name cannot become a link in the README', readme().split('\n').find((l) => l.includes('vil')));
  await A.getByLabel('Name this drop').fill('TAX papers');
  await pickFiles(A, [F('Notes.txt', 'second')]);
  await btn(A, 'Drop').click();
  ok(await sees(A, '"tax papers" already exists with 3 files'), 'an existing name asks first');
  ok(!paths().some((p) => p.includes('Notes')), 'nothing was saved before the second press');
  await btn(A, 'Add to "tax papers"').click();
  await sees(A, 'Dropped 1 file');
  const twin = paths().filter((p) => /^tax papers\/notes/i.test(p));
  ok(twin.length === 2 && twin.some((p) => /Notes_\d{6}\.txt$/.test(p)), 'the same file name keeps both, with the time added', twin.join());
  const d = index().drops['tax papers'];
  ok(Object.keys(d.got).length === 3 && !/`tax papers`.*picked up/.test(readme()), 'after adding, the drop is not fully picked up any more');
  await fake.outsider('afile', utf8('top level'));
  await A.getByLabel('Name this drop').fill('afile');
  await pickFiles(A, [F('q.txt', 'q')]);
  await btn(A, 'Drop').click();
  ok(await sees(A, 'is already the name of a file'), 'a folder cannot take the name of a file');
  await btn(A, 'Remove all').click();
});

await part('two devices, lost answers, failures', async () => {
  fake.set.overtake = 1;
  await dropIt(A, 'race', [F('mine.txt', 'mine')]);
  ok(paths().includes('race/mine.txt') && paths().some((p) => p.startsWith('elsewhere/')), 'when another device saves first, both saves survive');
  fake.set.overtake = 9;
  await A.getByLabel('Name this drop').fill('hopeless');
  await pickFiles(A, [F('h.txt', 'h')]);
  await btn(A, 'Drop').click();
  await A.getByText('did not go through after 4 tries').waitFor({ timeout: 40000 });
  ok(!paths().includes('hopeless/h.txt'), 'after 4 tries it stops and says so');
  fake.set = {};
  await btn(A, 'Continue').click();
  await sees(A, 'into "hopeless"');
  ok(paths().includes('hopeless/h.txt'), 'and can be continued');
  ok(!fake.forced, 'no save was ever forced');
  let n = messages().length;
  fake.set.loseAnswer = true;
  await dropIt(A, 'lost answer', [F('once.txt', '1')]);
  ok(messages().length === n + 1 && paths().filter((p) => p.startsWith('lost answer/')).length === 1, 'a save whose answer got lost is not done twice');
  n = messages().length;
  fake.set = { loseAnswer: true, stale: 0 };
  const realHandle = fake.handle.bind(fake);
  fake.handle = async (...a) => { const lost = fake.set.loseAnswer; const x = await realHandle(...a); if (lost && !fake.set.loseAnswer) fake.set.stale = 2; return x; };
  await dropIt(A, 'lost and stale', [F('once.txt', '1')]);
  fake.handle = realHandle;
  ok(messages().length === n + 1 && paths().filter((p) => p.startsWith('lost and stale/')).length === 1, 'not even when GitHub still shows the old state for a while', paths().filter((p) => p.startsWith('lost and')).join());
  n = fake.log.filter((l) => l.startsWith('POST') && l.endsWith('/git/blobs')).length;
  fake.set = { blobOk: 2, blobFail: 3 };
  await A.getByLabel('Name this drop').fill('shaky');
  await pickFiles(A, [F('1.txt', 'one'), F('2.txt', 'two'), F('3.txt', 'three')]);
  await btn(A, 'Drop').click();
  await sees(A, 'GitHub has a problem on its side');
  ok(!paths().some((p) => p.startsWith('shaky/')), 'a failed upload saves nothing');
  await btn(A, 'Continue').click();
  await sees(A, 'into "shaky"');
  const sent = fake.log.filter((l) => l.startsWith('POST') && l.endsWith('/git/blobs')).length - n;
  ok(sent === 2 + 3 + 1, 'continuing does not send again what already arrived', String(sent));
  fake.set.wrongSha = true;
  await A.getByLabel('Name this drop').fill('receipt');
  await pickFiles(A, [F('w.txt', 'w')]);
  await btn(A, 'Drop').click();
  ok(await sees(A, 'did not arrive as it was sent'), 'a wrong receipt from GitHub stops the drop');
  await btn(A, 'Remove all').click();
  fake.set = {};
  await A.getByLabel('Name this drop').fill('limit');
  await pickFiles(A, [F('w.txt', 'w')]);
  fake.set = { cut: 99 };
  await btn(A, 'Drop').click();
  ok(await sees(A, 'No connection to GitHub'), 'a lost connection has its own message');
  fake.set = { truncated: true };
  await btn(A, 'Drop').click();
  ok(await sees(A, 'too large for GitHub to list'), 'a cut-short file list stops every change');
  fake.set = {};
  fake.private = false;
  await btn(A, 'Drop').click();
  ok(await sees(A, 'The files repo is public'), 'a repo that became public locks the page before a save');
  fake.private = true;
});

await part('several at once, and pauses GitHub asks for', async () => {
  tweak = { LIMIT_WAIT: 1500, TOGETHER: 100000 };
  await unlock(A);
  const six = [1, 2, 3, 4, 5, 6].map((n) => F(`s${n}.txt`, `small ${n}`));
  fake.set = { saveDelay: 250 };
  fake.most = 0;
  await dropIt(A, 'many', six);
  ok(fake.most === 3, 'small files go three at a time', String(fake.most));
  ok([1, 2, 3, 4, 5, 6].every((n) => content(`many/s${n}.txt`).toString() === `small ${n}`), 'and each arrives under its own name');
  fake.most = 0;
  await dropIt(A, 'heavy', [1, 2, 3].map((n) => F(`b${n}.bin`, Buffer.alloc(80000, n))));
  ok(fake.most === 1, 'large ones go one at a time', String(fake.most));
  fake.set = {};
  await A.getByLabel('Name this drop').fill('patient');
  await pickFiles(A, six);
  fake.set = { saveDelay: 50 };
  await btn(A, 'Drop').click();
  await sees(A, 'Sending');
  fake.set = { limitN: 4 };
  ok(await sees(A, 'Continuing by itself in'), 'when GitHub asks for a pause, the page says that it goes on by itself');
  await A.getByText('into "patient"').waitFor({ timeout: 30000 });
  ok(paths().filter((p) => p.startsWith('patient/')).length === 6, 'and it does');
  await A.getByLabel('Name this drop').fill('refused');
  await pickFiles(A, six.slice(0, 1));
  fake.set = { limit: true };
  await btn(A, 'Drop').click();
  await A.getByText('GitHub asks for a pause: too many').waitFor({ timeout: 45000 });
  ok(true, 'if GitHub keeps refusing, it stops and says so');
  fake.set = {};
  await btn(A, 'Drop').click();
  await sees(A, 'into "refused"');
  ok(paths().includes('refused/s1.txt'), 'and the drop can go on later');

  const C = await computer();
  await unlock(C);
  fake.set = { saveDelay: 1500 };
  await C.getByLabel('Name this drop').fill('closed');
  await pickFiles(C, six);
  await btn(C, 'Drop').click();
  await sees(C, 'Sending 1 of 6');
  let warned = false;
  C.on('dialog', (d) => { warned = d.type() === 'beforeunload'; d.accept().catch(() => {}); });
  await C.close({ runBeforeUnload: true });
  ok(await until(() => C.isClosed()) && warned, 'closing the page during an upload asks first');
  await new Promise((ok2) => { setTimeout(ok2, 4000); });
  ok(!paths().some((p) => p.startsWith('closed/')), 'and leaves no half drop behind');
  fake.set = {};
});

await part('the internet goes away', async () => {
  tweak = {};
  await unlock(A);
  const five = [1, 2, 3, 4, 5].map((n) => F(`n${n}.txt`, `net ${n}`));
  fake.set = { saveDelay: 700 };
  await A.getByLabel('Name this drop').fill('train');
  await pickFiles(A, five);
  await btn(A, 'Drop').click();
  await sees(A, 'Sending 4 of 5');
  const arrived = fake.log.filter((l) => l.endsWith('/git/blobs') && l.startsWith('POST')).length;
  await A.context().setOffline(true);
  ok(await sees(A, 'No internet. Waiting'), 'when the internet drops, the page says that it waits');
  await A.waitForTimeout(6000);
  ok(!paths().some((p) => p.startsWith('train/')), 'nothing half finished is saved');
  fake.set = {};
  await A.context().setOffline(false);
  await A.getByText('into "train"').waitFor({ timeout: 20000 });
  ok([1, 2, 3, 4, 5].every((n) => content(`train/n${n}.txt`).toString() === `net ${n}`), 'when it is back, the drop finishes by itself');
  const all = fake.log.filter((l) => l.endsWith('/git/blobs') && l.startsWith('POST')).length;
  ok(all - arrived <= 2, 'and what had arrived is not sent again', `${arrived} ${all}`);

  // The connection breaks in the very moment of the final save.
  let armed = true;
  const real = fake.handle.bind(fake);
  fake.handle = async (m, ...rest) => { const r = await real(m, ...rest); if (m === 'PATCH' && armed) { armed = false; fake.set = { cut: 1 }; } return r; };
  const n = messages().length;
  await dropIt(A, 'last step', [F('one.txt', '1')]);
  fake.handle = real;
  ok(!armed && messages().length === n + 1 && paths().filter((p) => p.startsWith('last step/')).length === 1, 'a break during the last step does not save the drop twice');

  // A connection so slow that every answer takes longer than the normal limit.
  tweak = { WAIT_MS: 400 };
  await unlock(A);
  fake.set = { saveDelay: 2000 };
  await A.getByLabel('Name this drop').fill('slow net');
  await pickFiles(A, five.slice(0, 2));
  await btn(A, 'Drop').click();
  await A.getByText('into "slow net"').waitFor({ timeout: 30000 });
  ok(paths().filter((p) => p.startsWith('slow net/')).length === 2, 'during a drop a slow answer is given more time');
  fake.set = {};
  tweak = { OFFLINE_MS: 3000 };
  await unlock(A);
  fake.set = { saveDelay: 500 };
  await A.getByLabel('Name this drop').fill('gone');
  await pickFiles(A, five);
  await btn(A, 'Drop').click();
  await sees(A, 'Sending');
  await A.context().setOffline(true);
  await A.getByText('No connection to GitHub').waitFor({ timeout: 20000 });
  ok(true, 'after the longest wait it stops and says so');
  await A.context().setOffline(false);
  fake.set = {};
  await btn(A, 'Continue').or(btn(A, 'Drop')).click();
  await sees(A, 'into "gone"');
  ok(paths().filter((p) => p.startsWith('gone/')).length === 5, 'and can be continued by hand');

  tweak = {};
  await unlock(A);
  fake.set = { saveDelay: 500 };
  await A.getByLabel('Name this drop').fill('locked away');
  await pickFiles(A, five);
  await btn(A, 'Drop').click();
  await sees(A, 'Sending');
  await A.context().setOffline(true);
  await sees(A, 'No internet. Waiting');
  await btn(A, 'Lock').click();
  await sees(A, 'You pressed Lock').catch(() => {});
  await A.context().setOffline(false);
  fake.set = {};
  await A.waitForTimeout(6000);
  ok(!paths().some((p) => p.startsWith('locked away/')), 'Lock ends the waiting');
});

await part('text, folders, secrets', async () => {
  await unlock(A);
  await A.getByLabel('Name this drop').fill('words');
  await A.getByLabel('Or send text').fill('<b>bold?</b> just text');
  await btn(A, 'Drop').click();
  await sees(A, 'into "words"');
  ok(paths().some((p) => /^words\/text_\d{6}\.txt$/.test(p)), 'typed text becomes a text file');
  await view(A);
  let card = await openDrop(A, 'words');
  await card.getByRole('button', { name: /^Copy text_/ }).click();
  await sees(A, 'Copied.');
  ok(await A.evaluate(() => navigator.clipboard.readText()) === '<b>bold?</b> just text', 'one press copies a text drop');
  await card.getByRole('button', { name: /^Preview text_/ }).click();
  ok(await card.locator('pre').textContent() === '<b>bold?</b> just text' && await card.locator('pre b').count() === 0, 'text is shown as text, never as markup');
  await A.getByRole('tab', { name: 'Drop your files' }).click();
  await A.evaluate(() => {
    const t = new DataTransfer();
    t.setData('text/plain', 'https://example.com/page');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }));
  });
  await A.getByLabel('Name this drop').fill('a link');
  await btn(A, 'Drop').click();
  await sees(A, 'into "a link"');
  ok(paths().some((p) => /^a link\/link_\d{6}\.txt$/.test(p)), 'a pasted link becomes a link file');

  const dir = join(ROOT, 'dev', '.tmp', 'project');
  const { rmSync, writeFileSync } = await import('node:fs');
  mkdirSync(join(dir, '.git'), { recursive: true });
  mkdirSync(join(dir, 'src', 'deep'), { recursive: true });
  writeFileSync(join(dir, '.git', 'config'), 'x');
  writeFileSync(join(dir, '.env'), 'KEY=1');
  writeFileSync(join(dir, 'src', 'deep', 'a.js'), 'let a;');
  await A.getByLabel('Choose a folder').setInputFiles(dir);
  ok(await sees(A, '1 file inside a .git folder left out'), 'a .git folder is left out');
  ok(await sees(A, 'These look like keys or passwords'), 'files that look like secrets are pointed out');
  await shot(A, '09-summary');
  await btn(A, 'Remove project/.env').click();
  ok(await btn(A, 'Remove project/src/deep/a.js').evaluate((b) => b === document.activeElement), 'after removing a file the keyboard is at the next one');
  await A.getByLabel('Name this drop').fill('code');
  await btn(A, 'Drop').click();
  await sees(A, 'into "code"');
  ok(paths().filter((p) => p.startsWith('code/')).join() === 'code/project/src/deep/a.js', 'a folder keeps its structure');
  rmSync(join(ROOT, 'dev', '.tmp'), { recursive: true, force: true });

  await A.evaluate(() => {
    const t = new DataTransfer();
    t.items.add(new File(['dragged'], 'dragged.txt'));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true }));
  });
  ok(await sees(A, 'dragged.txt'), 'files can be dropped anywhere on the page');
  await btn(A, 'Remove all').click();
  await pickFiles(A, [F('right.txt', 'r'), F('wrong.txt', 'w')]);
  const box = await A.locator('.chosen').boundingBox();
  const under = await A.getByLabel('Or send text').boundingBox();
  ok(await sees(A, 'wrong.txt') && box.y < under.y, 'chosen files are named right under the buttons');
  await shot(A, '15-chosen');
  await btn(A, 'Remove wrong.txt').click();
  await A.getByLabel('Name this drop').fill('chosen');
  await btn(A, 'Drop').click();
  await sees(A, 'into "chosen"');
  ok(paths().filter((p) => p.startsWith('chosen/')).join() === 'chosen/right.txt', 'a file removed from the list is not sent');
});

await part('preview', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const wav = Buffer.concat([Buffer.from('RIFF\x24\x01\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\0\x01\0\0', 'latin1'), Buffer.alloc(256, 128)]);
  await dropIt(A, 'looks', [F('dot.png', png), F('photo.png', '<!doctype html><script>window.pwned=1</script>'), F('page.html', '<script>window.pwned=1</script>'), F('pic.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="window.pwned=1"/>'), F('beep.wav', wav), F('fake.pdf', '<!doctype html><script>window.pwned=1</script>'), F('doc.pdf', Buffer.from(PDF, 'base64')), F('clip.webm', Buffer.from(WEBM, 'base64')), F('clip.mp4', Buffer.from(MP4, 'base64'))]);
  await view(A);
  const card = await openDrop(A, 'looks');
  const row = (n) => card.locator('.files > li', { hasText: n });
  const pre = async (n) => { await row(n).getByRole('button', { name: 'Preview' }).click(); };
  await pre('dot.png');
  ok(await until(() => row('dot.png').locator('img').evaluate((i) => i.naturalWidth === 1).catch(() => false)), 'a picture is shown');
  await pre('beep.wav');
  ok(await until(() => row('beep.wav').locator('audio').evaluate((a) => a.duration > 0).catch(() => false)), 'a sound file plays in the built-in player');
  for (const n of ['clip.webm', 'clip.mp4']) {
    await pre(n);
    ok(await until(() => row(n).locator('video').evaluate((v) => v.videoWidth === 32 && v.duration > 0).catch(() => false)), `${n}: the video is shown`);
  }
  await pre('doc.pdf');
  await row('doc.pdf').locator('iframe.pdf').waitFor();
  ok(await until(() => A.frames().some((f) => f.url().startsWith('blob:'))), 'a PDF opens in the browser\'s own viewer');
  await A.waitForTimeout(1500);
  await row('doc.pdf').locator('iframe.pdf').scrollIntoViewIfNeeded();
  await shot(A, '21-pdf');
  await row('doc.pdf').getByRole('button', { name: 'Close preview' }).click();
  ok(await row('doc.pdf').locator('iframe').count() === 0, 'and closes again');
  for (const n of ['photo.png', 'page.html', 'pic.svg', 'fake.pdf']) {
    await pre(n);
    ok(await row(n).getByText('No preview for this kind of file').waitFor().then(() => true), `${n}: no preview`);
  }
  ok(await A.evaluate(() => window.pwned) === undefined, 'no dropped file ran any code');
  await shot(A, '10-preview');
});

await part('keep, expiry, removal, search', async () => {
  let card = await openDrop(A, 'race');
  await card.getByRole('button', { name: 'Keep', exact: true }).click();
  await sees(A, '"race" is kept');
  ok(index().drops.race.keep === true, 'Keep is saved in the repo');
  // Make some drops look old.
  const ix = index();
  for (const n of ['race', 'shaky', 'words']) ix.drops[n].created = new Date(Date.now() - 8 * 86400000).toISOString();
  await fake.outsider('.dropyourfiles/index.json', utf8(JSON.stringify(ix)));
  await btn(A, 'Refresh').click();
  await sees(A, '2 drops expired');
  ok(paths().includes('shaky/1.txt'), 'expired drops are listed, not removed by themselves');
  await shot(A, '11-expired');
  await btn(A, 'Remove expired drops').click();
  ok(paths().includes('shaky/1.txt'), 'removal needs a second press');
  await A.getByRole('button', { name: /Remove 2 drops for good/ }).click();
  await sees(A, 'Git history still keeps a copy');
  ok(!paths().some((p) => /^(shaky|words)\//.test(p)) && paths().includes('race/mine.txt'), 'expired drops go, a kept one stays');
  ok(!index().drops.shaky && !readme().includes('shaky'), 'their records go in the same commit');

  card = await openDrop(A, 'hopeless');
  const d = await download(A, () => card.getByRole('button', { name: 'Download, then remove' }).click());
  ok(d.name === 'h.txt' && paths().includes('hopeless/h.txt'), '"Download, then remove" downloads first and asks');
  await A.waitForTimeout(400);
  await btn(A, 'It is there. Remove this drop').click();
  await sees(A, 'Removed "hopeless"');
  ok(!paths().includes('hopeless/h.txt'), 'and removes after the second press');

  await A.getByLabel('Once everything is downloaded').evaluate(() => {});
  await A.getByRole('tab', { name: 'Drop your files' }).click();
  await A.getByLabel('Once everything is downloaded').check();
  await dropIt(A, 'once', [F('o.txt', 'o')]);
  await view(A);
  card = await openDrop(A, 'once');
  await download(A, () => btn(A, 'Download o.txt').click());
  ok(await sees(A, '1 drop expired: once'), 'a "remove after pickup" drop is offered for removal once downloaded');

  // Something new arrives in a drop that is open on the screen; Delete must not take it along.
  card = await openDrop(A, 'lost answer');
  await fake.outsider('lost answer/new.txt', utf8('arrived later'));
  await card.getByRole('button', { name: 'Delete this drop' }).click();
  await card.getByRole('button', { name: /^Delete it/ }).click();
  await sees(A, 'Removed "lost answer"');
  ok(paths().includes('lost answer/new.txt') && !paths().includes('lost answer/once.txt'), 'deleting takes only what was on the screen');

  await A.getByLabel('Search names').fill('INVOICE');
  ok(await until(async () => await A.locator('article').count() === 1) && await sees(A, 'invoice.pdf'), 'search finds a file name');
  await A.getByLabel('Search names').fill('<img src=x>');
  ok(await sees(A, 'No folder or file name contains "<img src=x>"') && await A.locator('.drops img').count() === 0, 'search text is shown as text');
  await A.getByLabel('Search names').fill('');
});

await part('picked up means this very content', async () => {
  await unlock(A); // a new session, so the limit of saves per minute starts afresh
  await A.getByRole('tab', { name: 'Drop your files' }).click();
  await A.getByLabel('Once everything is downloaded').check();
  await dropIt(A, 'swap', [F('a.txt', 'old a'), F('b.txt', 'b')]);
  await view(A);
  await openDrop(A, 'swap');
  await download(A, () => btn(A, 'Download a.txt').click());
  await until(() => Object.keys(index().drops.swap.got).length === 1);
  const li = A.locator('.files > li', { has: btn(A, 'Download a.txt') });
  await li.getByRole('button', { name: /^Delete: / }).click();
  await li.getByRole('button', { name: /^Delete it/ }).click();
  await sees(A, 'Removed "a.txt"');
  await dropIt2(A, 'swap', [F('a.txt', 'NEW a')]);
  await view(A);
  const card = await openDrop(A, 'swap');
  await download(A, () => btn(A, 'Download b.txt').click());
  await until(() => index().drops.swap.got['swap/b.txt']);
  await A.waitForTimeout(500);
  ok(/1 of 2 downloaded/.test(await card.innerText()) && !(await A.locator('.warn p', { hasText: /expired: .*swap/ }).isVisible()), 'a new file under an old name does not count as downloaded', await card.innerText());
  await download(A, () => btn(A, 'Download a.txt').click());
  await A.locator('.warn p', { hasText: /expired: .*swap/ }).waitFor();
  await btn(A, 'Remove expired drops').dblclick();
  await A.waitForTimeout(500);
  ok(paths().includes('swap/a.txt'), 'a double-click does not pass the second press');
  await fake.outsider('swap/late.txt', utf8('nobody saw this'));
  await A.getByRole('button', { name: /^Remove .* for good/ }).click();
  await until(async () => !(await A.locator('#page .note.busy').first().isVisible()));
  await until(() => !paths().includes('once/o.txt'), 3000);
  ok(paths().includes('swap/late.txt'), 'a file that arrived after pickup is not removed with the drop');

  await fake.outsider('swap/late.txt', utf8('changed again'));
  await A.getByRole('tab', { name: 'Drop your files' }).click();
  await view(A);
  await fake.outsider('race/mine.txt', utf8('changed elsewhere'));
  const race = await openDrop(A, 'race');
  await race.getByRole('button', { name: 'Delete this drop' }).click();
  await race.getByRole('button', { name: /^Delete it/ }).click();
  ok(await sees(A, 'another device had already changed this drop') && paths().includes('race/mine.txt'), 'it does not say "Removed" when nothing was removed');
  const again = await openDrop(A, 'race');
  await again.getByRole('button', { name: /^(Keep|Stop keeping)$/ }).focus();
  await A.keyboard.press('Enter');
  await sees(A, /"race" (is kept|expires again)/);
  ok(await until(() => A.evaluate(() => document.activeElement.textContent === 'race')), 'the keyboard stays at the drop after an action');

  await A.getByRole('tab', { name: 'Drop your files' }).click();
  await A.evaluate(() => {
    const t = new DataTransfer(); t.setData('text/plain', 'cell'); t.items.add(new File(['x'], 'image.png', { type: 'image/png' }));
    document.getElementById('text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true }));
  });
  ok(!(await A.getByText('pasted_').isVisible()), 'text copied from an office program is not turned into a picture');
});

await part('a files repo that gets full', async () => {
  fake.set.sizeKB = 799 * 1024;
  await unlock(A);
  ok(!(await A.getByText('How to free the space').isVisible()), 'no warning below 800 MB');
  fake.set.sizeKB = 900 * 1024;
  await unlock(A);
  ok(await sees(A, 'The files repo is at 900.0 MB'), 'a warning from 800 MB on');
  await A.getByText('How to free the space').click();
  ok(await sees(A, 'rename it to test-files-old'), 'it explains how to free the space');
  await shot(A, '16-full');
});

await part('damage and rewritten history', async () => {
  await unlock(A); // a new session, so the limit of saves per minute starts afresh
  await view(A);
  const good = content('.dropyourfiles/index.json');
  const n = messages().length;
  let i = 0;
  for (const bad of ['{ no', '[]', '{"v":2}', '{"v":1,"drops":[],"split":{}}', '{"v":1,"drops":{},"split":{"a/b":{"size":1,"parts":"x"}}}']) {
    await fake.outsider('.dropyourfiles/index.json', utf8(bad)); i++;
    await btn(A, 'Refresh').click();
    if (await A.getByText('is damaged. Nothing was changed').first().waitFor().then(() => true)) passed++;
    await A.getByRole('tab', { name: 'Drop your files' }).click();
    await view(A).catch(() => {});
  }
  ok(messages().length === n + i, 'a damaged index (5 shapes) is refused and never replaced by an empty one');
  await fake.outsider('.dropyourfiles/index.json', good);
  await btn(A, 'Refresh').click();
  await until(async () => !(await A.getByText('is damaged').first().isVisible().catch(() => false)));
  ok(!(await A.getByText('history of the files repo was rewritten').isVisible()), 'normal outside saves give no history warning');
  fake.head = await fake.addCommit(fake.files(), 'fresh start', null);
  await dropIt(A, 'after the rewrite', [F('x', 'x')]);
  await view(A);
  ok(await sees(A, 'history of the files repo was rewritten'), 'a rewritten history gives a warning, even after another drop');
});

await part('large files in parts', async () => {
  tweak = { MAX_WHOLE: 100000, PART: 40000, MAX_FILE: 300000 };
  await unlock(A);
  const big = Buffer.from(Array.from({ length: 130001 }, (_, i) => (i * 7 + (i >> 8)) & 255));
  await dropIt(A, 'big', [F('movie.bin', big), F('small.txt', 's')]);
  ok(paths().filter((p) => p.startsWith('big/movie.bin.dnpart/')).join() === [1, 2, 3, 4].map((n) => `big/movie.bin.dnpart/00${n}`).join(), 'a large file is stored in parts');
  await view(A);
  const card = await openDrop(A, 'big');
  ok(/2 files/.test(await card.innerText()) && !/dnpart/.test(await card.innerText()), 'it shows as one file');
  const d = await download(A, () => btn(A, 'Download movie.bin').click());
  ok(d.bytes.equals(big), 'and downloads as the same bytes');
  await dropIt2(A, 'big', [F('movie.bin', 'other')]);
  ok(paths().some((p) => /^big\/movie_\d{6}\.bin$/.test(p)), 'its name counts as taken');
  await view(A);
  await openDrop(A, 'big');
  const li = A.locator('.files > li', { has: A.getByText('movie.bin', { exact: true }) });
  await li.getByRole('button', { name: /^Delete: / }).click();
  await li.getByRole('button', { name: /^Delete it/ }).click();
  await sees(A, 'Removed "movie.bin"');
  ok(!paths().some((p) => p.includes('.dnpart')) && !index().split['big/movie.bin'], 'deleting it removes every part');
  await A.getByRole('tab', { name: 'Drop your files' }).click();
  await pickFiles(A, [F('huge.txt', Buffer.alloc(300001, 'abc '))]);
  ok(await sees(A, 'The largest file DropYourFiles accepts'), 'a file over the limit is refused with both sizes');
  await btn(A, 'Compress into one .zip').click();
  await sees(A, 'Press Drop to send it');
  await A.getByLabel('Name this drop').fill('squeezed');
  await btn(A, 'Drop').click();
  await sees(A, 'into "squeezed"');
  ok(paths().includes('squeezed/files.zip') && readme().includes('`huge.txt`'), 'compressing makes it fit, and the README lists what is inside');
  await view(A);
  const z = await openDrop(A, 'squeezed');
  await z.getByRole('button', { name: /^Open / }).click();
  const got = await download(A, () => z.locator('.files .files li').getByRole('button', { name: 'Download' }).click());
  ok(got.name === 'huge.txt' && got.bytes.length === 300001, 'the archive opens in the page and gives the original file back');
  // The same button for any drop, with a way back.
  await A.getByRole('tab', { name: 'Drop your files' }).click();
  const chosen = () => A.locator('.chosen .fname').allInnerTexts();
  await pickFiles(A, [F('list.csv', 'a,b,c\n'.repeat(9000))]);
  ok(await btn(A, 'Compress into one .zip').isVisible() && await btn(A, 'Drop').isEnabled(), 'compressing is offered for one small file, and is optional');
  await shot(A, '12-compress-offer');
  await btn(A, 'Compress into one .zip').click();
  await sees(A, /KiB became|KB became/);
  await shot(A, '12-compress-done');
  ok((await chosen()).join() === 'files.zip', 'it leaves one archive');
  await pickFiles(A, [F('late.txt', 'late')]);
  await btn(A, 'Undo compressing').click();
  ok((await chosen()).join() === 'list.csv,late.txt', 'undo brings the files back and keeps one added later');
  await btn(A, 'Compress into one .zip').click();
  await sees(A, 'Press Drop to send it');
  await A.locator('.chosen button').click();
  ok(!(await A.getByText('Undo compressing').count()) && !(await chosen()).length, 'removing the archive removes the undo');
  await pickFiles(A, [F('done.zip', 'PK')]);
  ok((await chosen()).length === 1 && !(await A.getByText('Compress into one .zip').count()), 'a lone archive is not offered a second one');
  await btn(A, 'Remove all').click();
  await pickFiles(A, [F('photo.jpg', randomBytes(50000))]);
  ok(await sees(A, 'will save little'), 'files that are compressed already get a warning first');
  await btn(A, 'Compress into one .zip').click();
  ok(await sees(A, 'saved almost nothing'), 'and the result says when it saved nothing');
  await btn(A, 'Undo compressing').click();
  await btn(A, 'Remove all').click();
  // Compressing stands still until the test lets it go on.
  await A.evaluate(() => {
    const Real = CompressionStream;
    const gate = new Promise((ok) => { window.goOn = () => { window.CompressionStream = Real; ok(); }; });
    window.CompressionStream = function Held(f) {
      const hold = new TransformStream({ async transform(b, c) { await gate; c.enqueue(b); } });
      return { writable: hold.writable, readable: hold.readable.pipeThrough(new Real(f)) };
    };
  });
  await pickFiles(A, [F('slow.bin', randomBytes(200000))]);
  await btn(A, 'Compress into one .zip').click();
  await btn(A, 'Cancel compressing').waitFor();
  await pickFiles(A, [F('meanwhile.txt', 'x')]);
  await A.evaluate(() => window.goOn());
  ok(await sees(A, 'Nothing was replaced') && (await chosen()).join() === 'slow.bin,meanwhile.txt', 'a file added while compressing is not lost');
  await btn(A, 'Remove all').click();
  await pickFiles(A, [F('photo.jpg', randomBytes(50000))]);
  await dropIt(A, 'undone', []);
  ok(paths().includes('undone/photo.jpg') && !paths().some((p) => /^undone\/.*zip/.test(p)), 'after an undo the original is sent, not the archive');
  tweak = { MAX_UPLOADS: 2 };
  await unlock(A);
  await pickFiles(A, [F('1', '1'), F('2', '2'), F('3', '3')]);
  ok(await sees(A, 'needs 3 uploads, and one drop can have 2'), 'too many files for one drop is said before uploading');
  await btn(A, 'Drop').click();
  await A.waitForTimeout(300);
  ok(!paths().some((p) => p.endsWith('/3')), 'and nothing is sent');
  await shot(A, '12-compress');
});
async function dropIt2(page, folder, files) {
  await page.getByRole('tab', { name: 'Drop your files' }).click();
  await page.getByLabel('Name this drop').fill(folder);
  await pickFiles(page, files);
  await btn(page, 'Drop').click();
  await btn(page, `Add to "${folder}"`).click();
  await sees(page, 'Dropped 1 file');
}

await part('lock rules', async () => {
  await unlock(A);
  await pickFiles(A, [F('kept.txt', 'k')]);
  await hide(A, true);
  await A.waitForTimeout(3000);
  ok(await btn(A, 'Drop').isVisible(), 'a short look at another tab does not lock');
  await hide(A, false);
  ok(await A.locator('.chosen .fname').innerText() === 'kept.txt', 'and the chosen files are still there');
  const T = await computer();
  await T.clock.install();
  await unlock(T);
  await hide(T, true);
  await T.clock.runFor(115000);
  ok(await btn(T, 'Drop').isVisible(), 'after 1 min 55 s hidden it is still open');
  await T.clock.runFor(7000);
  ok(await sees(T, 'hidden for 2 minutes'), 'after 2 minutes it locks');
  await hide(T, false);
  await unlock(T);
  for (let i = 0; i < 2; i++) { await hide(T, true); await T.clock.runFor(80000); await hide(T, false); }
  ok(await btn(T, 'Drop').isVisible(), 'two short looks are not added together');
  // A phone stops the page's clock: only the time jumps.
  await hide(T, true);
  await T.evaluate(() => { const real = Date.now; const at = real() + 130000; Date.now = () => at; });
  await hide(T, false);
  ok(await sees(T, 'hidden for 2 minutes'), 'a page that was frozen locks when it comes back');
  await T.close();
  tweak = { STAY_MS: 6000, IDLE_MS: 2000 };
  await unlock(A);
  await A.getByRole('button', { name: /^Stay unlocked/ }).click();
  ok(await sees(A, 'Stays unlocked until'), '"Stay unlocked" says until when');
  await hide(A, true);
  await A.waitForTimeout(3500);
  await hide(A, false);
  ok(await A.getByRole('tab', { name: 'Drop your files' }).isVisible(), 'then neither another app nor the idle limit locks the page');
  await hide(A, true);
  await A.getByText(/minutes were over/).waitFor({ timeout: 8000 });
  ok(true, 'when the time is over, a hidden page locks');
  await hide(A, false);
  await unlock(A);
  await A.getByRole('button', { name: /^Stay unlocked/ }).click();
  await A.getByText('minutes without use').waitFor({ timeout: 12000 });
  ok(true, 'a visible page goes back to the normal idle limit');
  tweak = { HIDE_MS: 1500 };
  await unlock(A);
  await A.getByRole('button', { name: 'Stay unlocked 15 min' }).click();
  await shot(A, '17-stay');
  await btn(A, 'Turn off Stay unlocked').click();
  await hide(A, true);
  ok(await sees(A, 'Locked because the page was hidden'), 'it can be switched off again');
  await unlock(A);
  await A.getByRole('button', { name: /^Stay unlocked/ }).click();
  await btn(A, 'Lock').click();
  ok(await sees(A, 'You pressed Lock.'), 'Lock always locks at once');
  await unlock(A);
  await A.evaluate(() => { HTMLInputElement.prototype.click = () => {}; });
  await btn(A, 'Choose files').click();
  await hide(A, true); await hide(A, false);
  ok(await A.getByRole('tab', { name: 'Drop your files' }).isVisible(), 'an open file chooser (as on a phone) does not lock it');
  await btn(A, 'Lock').click();
  await unlock(A);
  fake.set.saveDelay = 1200;
  await A.getByLabel('Name this drop').fill('slow');
  await pickFiles(A, [F('s1', '1'), F('s2', '2')]);
  await btn(A, 'Drop').click();
  await sees(A, 'Sending 1 of 2');
  await hide(A, true);
  await A.waitForTimeout(300);
  ok(await A.getByRole('progressbar').isVisible(), 'a running upload is not cut off by hiding the page');
  ok(await until(() => paths().includes('slow/s2'), 15000), 'it finishes');
  ok(await sees(A, 'Locked because the page was hidden'), 'and then the page locks');
  await unlock(A);
  await A.getByLabel('Name this drop').fill('stopped');
  await pickFiles(A, [F('s1', '1'), F('s2', '2')]);
  await btn(A, 'Drop').click();
  await sees(A, 'Sending 1 of 2');
  await btn(A, 'Lock').click();
  await sees(A, 'You pressed Lock');
  fake.set.saveDelay = 0; // an upload that went on would now finish at once
  await A.waitForTimeout(3000);
  ok(!paths().some((p) => p.startsWith('stopped/')), 'Lock stops an upload on its way');
  fake.set = {};
  await unlock(A);
  await dropIt(A, 'zip me', [F('1.bin', Buffer.alloc(2.4e7, 'abcdefg')), F('2.bin', Buffer.alloc(2.4e7, 'hijklmn'))]);
  await view(A);
  await openDrop(A, 'zip me');
  let late = 0;
  A.on('download', () => { late++; });
  // Press Lock in the very moment the packing starts.
  await A.evaluate(() => {
    const o = new MutationObserver(() => {
      if (!document.body.textContent.includes('Putting them into one .zip')) return;
      o.disconnect();
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Lock').click();
    });
    o.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await btn(A, 'Download all').click();
  await sees(A, 'You pressed Lock');
  await A.waitForTimeout(3000);
  ok(late === 0, 'nothing is saved to disk after Lock');
  tweak = { WAIT_MS: 1500, IDLE_MS: 4000 };
  await unlock(A);
  fake.set.getDelay = 30000;
  await A.getByRole('tab', { name: /^View/ }).click();
  await A.getByText('minutes without use').waitFor({ timeout: 25000 });
  ok(true, 'a connection that hangs does not hold the page open');
  fake.set = {};
  tweak = { IDLE_MS: 2500 };
  await unlock(A);
  await dropIt(A, 'film', [F('loop.webm', Buffer.from(WEBM, 'base64'))]);
  await view(A);
  await openDrop(A, 'film');
  await btn(A, 'Preview loop.webm').click();
  await A.locator('video').evaluate((v) => { v.muted = true; v.loop = true; return v.play(); });
  await A.waitForTimeout(4500);
  ok(await A.locator('video').isVisible(), 'the page does not lock while a video plays');
  await A.locator('video').evaluate((v) => v.pause());
  await sees(A, 'minutes without use');
  ok(await A.locator('video').count() === 0, 'once it is paused the page locks, and the preview is gone');
  await unlock(A);
  ok(await sees(A, 'minutes without use'), 'the page locks when it is not used');
  await unlock(A);
  fake.set.saveDelay = 500;
  await A.getByLabel('Name this drop').fill('paused');
  await pickFiles(A, [F('s1', '1'), F('s2', '2'), F('s3', '3')]);
  await btn(A, 'Drop').click();
  await btn(A, 'Pause').click();
  await A.getByText('minutes without use').waitFor({ timeout: 10000 });
  ok(!paths().some((p) => p.startsWith('paused/')), 'a paused upload does not keep the page open');
  fake.set = {}; tweak = {};
  await unlock(A);
  fake.set.deny = true;
  await A.getByRole('tab', { name: /^View/ }).click();
  ok(await sees(A, 'expired or was revoked'), 'a revoked token locks the page and says why');
  fake.set = {};
  await unlock(A);
  const store = await A.evaluate(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length, (await caches.keys()).length].join());
  ok(store === '0,0,,0,0', 'nothing is in the browser\'s storage', store);
  await A.goto('about:blank');
  await A.goBack();
  ok(await sees(A, 'Unlock your nest'), 'the back button does not bring back an unlocked page');
});

await part('check my setup', async () => {
  await unlock(A);
  fake.set.getDelay = 300;
  await btn(A, 'Check my setup').click();
  const wait = A.locator('.note.busy');
  await wait.waitFor();
  const before = await wait.textContent();
  const turning = await wait.evaluate((e) => getComputedStyle(e, '::before').animationName);
  await shot(A, '13-busy');
  fake.set.getDelay = 0;
  ok(before === 'Checking your setup' && turning === 'turn', 'while it checks, a circle turns');
  await sees(A, 'Site files match their list');
  ok(await A.locator('.note.busy').count() === 0, 'and it is gone when the answers are there');
  const t = await A.locator('.checks').innerText();
  const sums = readFileSync(join(ROOT, 'SHA256SUMS'), 'utf8').trim().split('\n').length;
  ok(new RegExp(`All ${sums} files match`).test(t), 'the site\'s files match SHA256SUMS', t.slice(-300));
  ok(!/: failed/.test(t) && (t.match(/: look at this/g) || []).length === 1 && /HTTPS: look at this/.test(t), 'every other check passes (this computer has no HTTPS)', t);
  ok(/this copy is up to date/.test(t), 'it says that the copy is up to date');
  await shot(A, '13-checks');
  fake.set.newer = true;
  await btn(A, 'Check my setup').click();
  ok(await sees(A, 'The project has a different version') && await A.getByText('Never press "Discard commits": that removes').first().isVisible(), 'a newer version of the project is noticed, with how to update');
  await shot(A, '13-newer');
  fake.set.wide = true;
  tweak = { PREVIEW_CHARS: 5 };
  await btn(A, 'Check my setup').click();
  await sees(A, 'These differ or are missing: settings.js');
  ok(/other private repo, such as test-owner\/diary/.test(await A.locator('.checks').innerText()), 'a changed site file and a token that reaches too much are found');
});

await part('guards', async () => {
  const P = await computer();
  await P.goto(URL0);
  ok((await P.evaluate(() => Promise.all(['./logo.svg', './icon.svg', './icon.png'].map((src) => new Promise((done) => { const i = new Image(); i.onload = () => done(i.naturalWidth > 0); i.onerror = () => done(false); i.src = src; }))))).every(Boolean), 'the logo and the tab icon load');
  await P.route('http://localhost:4180/framer', (r) => r.fulfill({ contentType: 'text/html', body: `<iframe src="${URL0}" width=600 height=400></iframe>` }));
  await P.goto('http://localhost:4180/framer');
  ok(await P.frameLocator('iframe').getByText('does not run inside another page').waitFor().then(() => true), 'the page refuses to run in a frame');
  await P.goto(URL0);
  await P.evaluate(async () => { await navigator.serviceWorker.register('./sw-test.js'); await navigator.serviceWorker.ready; });
  await P.goto(URL0);
  ok(await sees(P, 'A background script was found and removed') && await until(async () => await P.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length) === 0), 'a leftover background script is removed and reported');
  await P.close();
  const H = await computer();
  await H.route('http://plain.example/**', async (r) => {
    const f = new URL(r.request().url()).pathname.replace('/dropnest/', '') || 'index.html';
    await r.fulfill({ body: readFileSync(join(ROOT, f)), contentType: f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' });
  });
  await H.goto('http://plain.example/dropnest/');
  ok(await H.getByText('This address is not protected').waitFor().then(() => true), 'plain HTTP is refused');
  await H.close();
  // The sealed frame cannot reach the token's address or the page.
  const Z = await computer();
  await Z.goto(URL0);
  await Z.locator('iframe').waitFor({ state: 'attached' });
  const frame = await until(() => Z.frames().find((f) => f.url().includes('kdf-frame'))) && Z.frames().find((f) => f.url().includes('kdf-frame'));
  const n = problems.length;
  const tries = await frame.evaluate(async () => {
    const r = [];
    let stopped = 0;
    document.addEventListener('securitypolicyviolation', () => { stopped++; });
    try { await fetch('https://api.github.com/'); r.push('fetch'); } catch { /* blocked */ }
    try { parent.document.title; r.push('parent'); } catch { /* blocked */ }
    try { localStorage.length; r.push('storage'); } catch { /* blocked */ }
    try { const w = new WebSocket('wss://api.github.com/'); await new Promise((ok) => { w.onerror = ok; w.onopen = () => { r.push('socket'); ok(); }; }); } catch { /* blocked */ }
    await new Promise((ok) => { setTimeout(ok, 200); });
    return r.join() || `${stopped} stopped by the policy`;
  });
  problems.length = n;
  ok(tries === '2 stopped by the policy', 'the sealed frame reaches no network, page or storage', tries);
  await Z.close();
});

await part('setup on a github.io address', async () => {
  const keep = config;
  config = null;
  const G = await computer();
  lastPage = G;
  fake.set = { siteRepo: 'dropnest', wideSite: true };
  await G.goto('https://test-owner.github.io/dropnest/');
  await btn(G, 'This is my site').click();
  ok(await G.getByLabel('Owner (your').inputValue() === 'test-owner', 'the owner is read from the address');
  await G.getByLabel('Name of the files repo').fill('dropnest');
  await btn(G, 'Next').click();
  ok(await sees(G, 'This is the public site repo'), 'the site repo is refused as the files repo');
  await G.getByLabel('Name of the files repo').fill(who.repo);
  await btn(G, 'Next').click();
  await G.getByLabel('Token', { exact: true }).fill(who.token);
  await btn(G, 'Check the token').click();
  ok(await sees(G, 'the code of this very page'), 'a token that can change the site itself is pointed out');
  await G.getByLabel('Token', { exact: true }).fill('github_pat_other');
  await btn(G, 'Check the token').click();
  await sees(G, 'expired or was revoked');
  fake.set = { siteRepo: 'dropnest', getDelay: 400 };
  await G.getByLabel('Token', { exact: true }).fill(who.token);
  await btn(G, 'Check the token').click();
  ok(await G.getByRole('button', { name: 'Change' }).nth(1).isDisabled(), 'nothing can be changed while the token is being checked');
  await G.getByText('Choose how you unlock on every device').waitFor();
  fake.set = {};
  await generated(G);
  let branch = 'main';
  await G.route('https://api.github.com/repos/test-owner/dropnest', (r) => r.fulfill({ json: { default_branch: branch } }));
  await finishSetup(G);
  const made = config;
  config = null;
  const link = new URL(await G.getByRole('link', { name: 'Open GitHub to save it' }).getAttribute('href'));
  ok(link.origin + link.pathname === 'https://github.com/test-owner/dropnest/new/main' && link.searchParams.get('filename') === 'dropyourfiles-config.json' && link.searchParams.get('value') === made, 'GitHub opens with the config file filled in');
  ok(link.href.length < 6000, 'and the address is not too long', link.href.length);
  await shot(G, '05-commit');
  await btn(G, 'Is it in place?').click();
  ok(await sees(G, 'The file is not there yet'), 'it says when the file is not there yet');
  config = made;
  await btn(G, 'Is it in place?').click();
  await G.locator('#pass').fill(PASS);
  await btn(G, 'Unlock').click();
  branch = 'trunk';
  const put = (name, text) => G.evaluate(async ([n, t]) => {
    const { placeFile } = await import('./setup.js'); const { h } = await import('./util.js');
    document.querySelector('#try')?.remove();
    const el = h('div', { id: 'try' }); el.append(...[placeFile(n, t, () => true, () => el)].flat(9).filter(Boolean)); document.body.append(el);
  }, [name, text]);
  await put('dropyourfiles-passkey-1.json', '{"a":"b+c/d="}\n');
  const l2 = new URL(await G.locator('#try').getByRole('link', { name: 'Open GitHub to save it' }).getAttribute('href'));
  ok(l2.pathname === '/test-owner/dropnest/new/trunk' && l2.searchParams.get('value') === '{"a":"b+c/d="}\n', 'the link follows the branch and keeps every sign');
  await G.setViewportSize({ width: 375, height: 740 });
  await G.locator('#try').getByText('Did the GitHub app open instead?').click();
  await G.locator('#try').getByRole('button', { name: 'Copy the link' }).click();
  await sees(G, 'Copied.');
  ok(await G.evaluate(() => navigator.clipboard.readText()) === l2.href, 'on a phone with the GitHub app, the same link can be copied');
  ok(await G.evaluate(() => document.documentElement.scrollWidth <= 375), 'and all of it fits a phone');
  await G.locator('#try').screenshot({ path: '/tmp/shots/05-phone.png' }).catch(() => {});
  await G.setViewportSize({ width: 1280, height: 800 });
  await put('dropyourfiles-config.json', 'the new text');
  await G.locator('#try').getByRole('button', { name: 'Copy the new text' }).click();
  await sees(G, 'Copied. Now open');
  ok(await G.evaluate(() => navigator.clipboard.readText()) === 'the new text' && await G.locator('#try').getByRole('link', { name: 'Open the file on GitHub' }).getAttribute('href') === 'https://github.com/test-owner/dropnest/edit/trunk/dropyourfiles-config.json', 'a file that is there already is copied and opened for editing');
  await G.locator('#try').screenshot({ path: '/tmp/shots/05-replace.png' }).catch(() => {});
  await G.evaluate(() => document.querySelector('#try').remove());
  await btn(G, 'Check my setup').click();
  await sees(G, 'cannot change this site');
  const t = await G.locator('.checks').innerText();
  ok(!/: (failed|look at this)/.test(t), 'on an HTTPS address every check passes', t);
  fake.set = { siteRepo: 'dropnest', newer: true };
  await btn(G, 'Check my setup').click();
  ok(await G.getByRole('link', { name: 'Open my copy on GitHub' }).getAttribute('href') === 'https://github.com/test-owner/dropnest', 'for an update, a button opens the own copy');
  await shot(G, '13-newer-link');
  await btn(G, 'Lock').click();
  await G.getByRole('button', { name: /^Forgot your passphrase/ }).waitFor();
  await G.getByRole('button', { name: /^Forgot your passphrase/ }).click();
  await G.getByRole('button', { name: /^Use my recovery code/ }).click();
  ok(await G.getByText('Looks in test-owner/').isVisible() && !(await G.getByLabel('Your GitHub name').isVisible()) && !(await G.getByLabel('Recovery code').isVisible())
    && await G.getByRole('link', { name: 'Open my code on GitHub' }).isVisible(), 'on the real address the names are filled in, and the rest is folded away');
  const was = G.viewportSize();
  await G.setViewportSize({ width: 375, height: 800 });
  await shot(G, '43-recover-short');
  await G.setViewportSize(was);
  await btn(G, 'Back to unlock').click();
  await G.getByRole('button', { name: /^Forgot your passphrase/ }).waitFor();
  await G.locator('#pass').fill(PASS);
  await btn(G, 'Unlock').click();
  await more(G, 'Run setup again (new token)');
  await G.waitForTimeout(3000);
  ok(await sees(G, 'Set up again') && await G.getByRole('tab').count() === 0, 'an unlock under way does not jump over the setup screen');
  await G.context().close();
  config = keep;
});

await part('setup: how long the token works', async () => {
  fake.reset();
  const keep = config;
  const pass = PASS;
  config = null;
  const L = await computer({ viewport: { width: 375, height: 740 } });
  lastPage = L;
  await toTokenStep(L);
  await btn(L, 'Copy repo name').click();
  await btn(L, 'Copied').waitFor();
  ok(await L.evaluate(() => navigator.clipboard.readText()) === who.repo && await L.locator('.step-body strong').filter({ hasText: who.repo }).isVisible(), 'the name of the files repo can be copied for GitHub');
  const life = L.getByLabel('How long should the token work?');
  const days = async () => new URL(await L.getByRole('link', { name: 'Open GitHub\'s token page' }).getAttribute('href')).searchParams.get('expires_in');
  ok((await life.locator('option').allTextContents()).join() === '1 month,3 months,6 months,1 year,Never ends' && await days() === '90', 'five lifetimes, three months at first');
  await life.selectOption('6 months');
  ok(await days() === '180', 'the choice goes to GitHub');
  await life.selectOption('Never ends');
  ok(await days() === 'none' && !(await L.getByLabel('The token ends on').isVisible()), 'never: no end date is asked');
  ok(await L.getByText('A token that never ends works until').isVisible(), 'and it says what that means');
  await shot(L, '40-never');
  await L.getByLabel('Token', { exact: true }).fill(who.token);
  await btn(L, 'Check the token').click();
  await L.getByText('Choose how you unlock on every device').waitFor();
  await generated(L);
  await finishSetup(L);
  ok(/The token never ends/.test(await L.locator('.print-only').textContent()), 'the printed sheet says it too');
  await unlock(L, PASS);
  ok(await L.locator('.warn').filter({ hasText: 'token' }).count() === 0, 'after unlocking there is no warning about an end');
  await btn(L, 'Check my setup').click();
  ok(await sees(L, 'It never ends. Delete it on GitHub'), 'the setup check knows that it never ends');
  await L.context().close();
  config = keep;
  PASS = pass;
});

await part('getting a copy, on the address of the project', async () => {
  const keep = config;
  config = null;
  const N = await computer({ viewport: { width: 320, height: 640 } });
  lastPage = N;
  let mine = null; // what GitHub says about the copy
  await N.route('https://api.github.com/repos/some-one/**', (r) => (mine ? r.fulfill({ json: mine, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 404, json: {}, headers: { 'access-control-allow-origin': '*' } })));
  const to = (n) => N.getByRole('link', { name: n }).getAttribute('href');
  await N.goto('https://kvsp7.github.io/dropyourfiles/');
  ok(await sees(N, 'Get your own page') && await btn(N, 'This is my site').count() === 0, 'the project\'s own address offers a copy, not the setup');
  ok(await to('Make my copy on GitHub') === 'https://github.com/kvsp7/dropyourfiles/fork', 'the first button opens the fork page');
  await shot(N, '39-start-1');
  await N.getByLabel('Your GitHub user name').fill('kvsp7');
  await btn(N, 'Next').click();
  ok(await sees(N, 'This is the project itself'), 'the project itself is not taken for a copy');
  await N.getByLabel('Your GitHub user name').fill('@Some-One');
  await N.route('https://api.github.com/repos/Some-One/**', (r) => (mine ? r.fulfill({ json: mine }) : r.fulfill({ status: 404, json: {} })));
  await btn(N, 'Next').click();
  ok(await sees(N, 'There is no Some-One/dropyourfiles yet'), 'a missing copy is noticed');
  mine = { has_pages: false };
  await btn(N, 'Next').click();
  ok(await to('Open the settings') === 'https://github.com/Some-One/dropyourfiles/settings/pages', 'the second button opens the right settings');
  await shot(N, '39-start-2');
  await btn(N, 'Next').click();
  ok(await sees(N, 'It is not switched on yet'), 'it is noticed when the page is not switched on');
  mine = { has_pages: true };
  await btn(N, 'Next').click();
  ok(await to('Open my page') === 'https://some-one.github.io/dropyourfiles/', 'the third button opens the new page');
  ok(await N.evaluate(() => document.documentElement.scrollWidth <= 320), 'and it all fits a small phone');
  await shot(N, '39-start-3');
  await N.goto('https://some-one.github.io/dropyourfiles/');
  ok(await btn(N, 'This is my site').isVisible() || await sees(N, 'Make sure this site is yours'), 'on the copy, the setup starts');
  await N.goto('https://kvsp7.github.io/dropyourfiles/');
  await N.getByLabel('Your GitHub user name').fill('https://github.com/Some-One/other-name');
  await btn(N, 'Next').click();
  ok(await to('Open the settings') === 'https://github.com/Some-One/other-name/settings/pages', 'a copy with another name works too');
  await N.context().close();
  config = keep;
});

await part('demo mode', async () => {
  const D = await computer();
  lastPage = D;
  const api0 = fake.log.length;
  const seen = [];
  D.on('request', (r) => { if (r.url().includes('api.github.com')) seen.push(r.url()); });
  await D.goto(URL0 + '?demo=1');
  ok(await sees(D, 'This is a demo'), 'the demo is labelled');
  await dropIt(D, 'try', [F('t.txt', 'demo text')]);
  await view(D);
  await openDrop(D, 'try');
  const d = await download(D, () => btn(D, 'Download t.txt').click());
  ok(d.bytes.toString() === 'demo text', 'drop and download work in the demo');
  await shot(D, '14-demo');
  ok(seen.length === 0 && fake.log.length === api0, 'the demo never calls GitHub');
  await btn(D, 'Lock').click();
  ok(await sees(D, 'The demo is locked'), 'the demo can be locked');
  await D.context().close();
});

await part('file encryption', async () => {
  fake.reset();
  const E = await computer();
  lastPage = E;
  await toLockStep(E);
  await generated(E);
  await E.getByLabel('Encrypt files and their names').check();
  ok(await sees(E, 'the files are lost for good'), 'the cost of encryption is said first');
  await finishSetup(E);
  const first = { config, pass: PASS };
  await unlock(E);
  await dropIt(E, 'secret plans', [F('plan.txt', 'meet at noon'), F('empty.bin', '')]);
  const all = paths().map((p) => p + '\n' + content(p).toString('latin1')).join('\n') + messages().join();
  ok(!/secret plans|plan\.txt|meet at noon/.test(all), 'GitHub sees no name and no content');
  ok(paths().filter((p) => /^\.dropyourfiles\/data\/[0-9a-f]{32}$/.test(p)).length === 2, 'pieces have random names');
  await view(E);
  await openDrop(E, 'secret plans');
  const d = await download(E, () => btn(E, 'Download plan.txt').click());
  ok(d.bytes.toString() === 'meet at noon', 'the file opens again');
  await until(() => messages()[0] === 'downloaded from');
  // Swap the two stored pieces.
  const [p1, p2] = paths().filter((p) => p.startsWith('.dropyourfiles/data/'));
  const b1 = content(p1); const b2 = content(p2);
  await fake.outsider(p1, b2); await fake.outsider(p2, b1);
  await btn(E, 'Refresh').click();
  await E.waitForTimeout(500);
  await openDrop(E, 'secret plans');
  await btn(E, 'Download plan.txt').click();
  ok(await sees(E, 'does not open with this setup\'s file key'), 'pieces cannot be swapped between files');
  await fake.outsider(p1, b1); await fake.outsider(p2, b2);
  await fake.outsider('old/payslip.txt', utf8('plain'));

  await btn(E, 'Lock').click();
  await E.getByRole('button', { name: /^Forgot your passphrase/ }).click();
  ok(await sees(E, 'Your files are encrypted, so there is no recovery code') && await E.getByRole('button', { name: /^Use my recovery code/ }).count() === 0, 'with encrypted files, no recovery code is offered');
  await shot(E, '45-forgot-encrypted');
  await btn(E, 'Back to unlock').click();
  await toLockStep(E);
  await generated(E);
  const fresh = PASS;
  await E.getByLabel('Encrypt files and their names').uncheck();
  await btn(E, 'Lock the token').click();
  ok(await sees(E, 'This repo holds encrypted files. Tick'), 'setup does not leave encrypted files behind without a word');
  await E.getByLabel('Encrypt files and their names').check();
  await btn(E, 'Lock the token').click();
  ok(await sees(E, 'Type the old passphrase'), 'and asks for the old passphrase');
  await E.locator('#oldpass').fill(first.pass);
  await btn(E, 'Lock the token').click();
  ok(await sees(E, 'This is the same token as in the old setup'), 'a new setup needs a new token');
  // An encrypted setup of another repo: its key must not be accepted here.
  const good = { name: 'dropyourfiles-config.json', mimeType: 'application/json', buffer: Buffer.from(first.config) };
  await E.getByLabel('Old config file').setInputFiles({ ...good, buffer: Buffer.from(KEEP) });
  await E.locator('#oldpass').fill(plainPass);
  await btn(E, 'Lock the token').click();
  ok(await sees(E, 'Pick the config file of the setup that encrypted this repo'), 'the wrong old setup is refused, with a way on');
  fake.token = 'github_pat_second0TOKEN';
  await E.getByRole('button', { name: 'Change' }).nth(2).click();
  await E.getByLabel('Token', { exact: true }).fill(fake.token);
  await btn(E, 'Check the token').click();
  await E.getByText('Choose how you unlock on every device').waitFor();
  await E.getByLabel('Old config file').setInputFiles(good);
  await E.locator('#oldpass').fill(first.pass);
  if (await E.getByLabel('Still keep a readable list').isVisible()) await E.getByLabel('Still keep a readable list').check();
  await finishSetup(E);
  await unlock(E, fresh);
  await view(E);
  await openDrop(E, 'secret plans');
  const d2 = await download(E, () => btn(E, 'Download plan.txt').click());
  ok(d2.bytes.toString() === 'meet at noon', 'a new setup carries the file key over');
  const pieces = paths().filter((p) => p.startsWith('.dropyourfiles/data/')).length;
  await btn(E, 'Preview plan.txt').click();
  await btn(E, 'Edit').click();
  await E.locator('#edit').fill('meet at midnight');
  await btn(E, 'Save').click();
  await sees(E, 'Saved "plan.txt"');
  // This setup turned the list in the README on, so there, and only there, the name may be read.
  const leaks = [...paths().filter((p) => /midnight|plan\.txt/.test(p + (p === 'README.md' ? '' : content(p).toString('latin1')))),
    ...messages().filter((m) => /midnight|plan/.test(m)), ...(/midnight/.test(readme()) ? ['README text'] : [])];
  ok(leaks.length === 0, 'an edited text stays encrypted', leaks.join());
  const left = paths().filter((p) => p.startsWith('.dropyourfiles/data/')).length;
  ok(left === pieces, 'and the old piece goes', `${pieces} before, ${left} after`);
  const d3 = await download(E, () => btn(E, 'Download plan.txt').click());
  ok(d3.bytes.toString() === 'meet at midnight', 'and opens again');
  await btn(E, 'Check my setup').click();
  ok(await sees(E, 'Not possible with file encryption on') && !(await btn(E, 'Turn on the recovery code').isVisible()), 'with file encryption there is no recovery code');
  await dropIt(E, 'named', [F('n.txt', 'hush')]);
  ok(readme().includes('`named`') && !paths().some((p) => p.startsWith('named/')), 'the README list can be turned on');
  fake.token = who.token;
  await E.context().close();
});

await part('passkey', async () => {
  fake.reset();
  config = null;
  const K = await computer();
  lastPage = K;
  const cdp = await K.context().newCDPSession(K);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  // Setup offers no lock with only a passkey any more. Sites that have one must keep working.
  await toLockStep(K);
  ok((await K.getByRole('radio').count()) === 2 && await K.getByLabel('Also unlock with fingerprint').isVisible() && !(await K.getByLabel('Also unlock with fingerprint').isChecked()), 'setup offers two kinds of passphrase, and a passkey only as an extra');
  await shot(K, '47-lock-step');
  config = await K.evaluate(async (w) => {
    const l = await import('./lock.js');
    return JSON.stringify(await l.sealConfig({ token: w.token, owner: w.owner, repo: w.repo, expires: null }, { kind: 'passkey', ...(await l.makePasskey()) }));
  }, { token: who.token, owner: who.owner, repo: who.repo });
  const c = JSON.parse(config);
  ok(c.passphraseKind === 'passkey' && !c.kdf && c.passkey.credId, 'a passkey config holds no passphrase lock');
  await K.goto(URL0);
  ok(await sees(K, 'The address must be'), 'the passkey screen shows the warnings too');
  await btn(K, 'Unlock with your passkey').click();
  await K.getByRole('tab', { name: 'Drop your files' }).waitFor();
  await dropIt(K, 'keyed', [F('k.txt', 'k')]);
  ok(paths().includes('keyed/k.txt'), 'a passkey unlocks and the token works');
  await btn(K, 'Lock').click();
  config = JSON.stringify({ ...c, created: '2020-01-01T00:00:00.000Z' });
  await K.goto(URL0);
  await btn(K, 'Unlock with your passkey').click();
  ok(await sees(K, 'does not fit this config file'), 'an edited passkey config does not open');
  config = JSON.stringify(c);
  await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
  await K.goto(URL0);
  await btn(K, 'Unlock with your passkey').click();
  await K.locator('.note.bad').waitFor({ timeout: 70000 });
  ok(await K.getByRole('button', { name: /^Lost your passkey/ }).isVisible(), 'without the passkey there is a way back to setup');
  await K.context().close();
});

await part('setup with a passkey as an extra', async () => {
  fake.reset();
  config = null;
  const X = await computer();
  lastPage = X;
  const cdp = await X.context().newCDPSession(X);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await toLockStep(X);
  await generated(X);
  await X.getByLabel('Also unlock with fingerprint').check();
  await X.getByLabel('Encrypt files and their names').check();
  await finishSetup(X);
  ok(JSON.parse(config).backup?.credId && JSON.parse(config).passphraseKind === 'generated', 'one file holds both locks');
  await X.goto(URL0);
  await btn(X, 'Unlock with your passkey').click();
  await X.getByRole('tab', { name: 'Drop your files' }).waitFor();
  await dropIt(X, 'both', [F('b.txt', 'b')]);
  await btn(X, 'Lock').click();
  await unlock(X, PASS);
  await view(X);
  ok(await X.locator('.drop h2', { hasText: 'both' }).isVisible(), 'the passkey and the words open the same encrypted files');
  await X.context().close();
});

await part('words and a passkey together', async () => {
  fake.reset();
  config = KEEP; // a config file from before this feature
  const K = await computer();
  lastPage = K;
  const cdp = await K.context().newCDPSession(K);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const take = async (name = 'dropyourfiles-config.json') => { const d = await download(K, () => btn(K, `Download ${name}`).click()); return d.bytes.toString(); };
  await K.goto(URL0);
  ok(await sees(K, 'Unlock your nest') && !(await btn(K, 'Unlock with your passkey').isVisible()), 'without a passkey there is no passkey button');
  await K.getByRole('button', { name: /^Add a passkey on this device/ }).click();
  await K.locator('#oldwords').fill('not the right words');
  await btn(K, 'Show: Your passphrase').click();
  ok(await K.locator('#oldwords').getAttribute('type') === 'text' && await btn(K, 'Hide: Your passphrase').isVisible(), 'Show makes the typed passphrase readable');
  await shot(K, '22-show');
  await btn(K, 'Continue').click();
  ok(await sees(K, 'Wrong passphrase'), 'adding a passkey needs the passphrase');
  ok(await K.locator('#oldwords').getAttribute('type') === 'password', 'and it is covered again afterwards');
  await K.locator('#oldwords').fill(plainPass);
  await btn(K, 'Continue').click();
  await btn(K, 'Make the passkey').click();
  await btn(K, 'Test the passkey').click();
  const file1 = await take('dropyourfiles-passkey-1.json');
  await shot(K, '18-passkey');
  await btn(K, 'Is it in place?').click();
  ok(await sees(K, 'The file is not there yet'), 'the page notices that the file is not on the site');
  keyFiles['dropyourfiles-passkey-1.json'] = file1;
  const one = JSON.parse(file1);
  // The way it was before: the passkey inside the config file.
  const withKey = JSON.stringify({ ...JSON.parse(KEEP), backup: { credId: one.credId, salt: one.salt, cipher: one.cipher } });
  ok(!/github_pat|test-files|test-owner/.test(file1), 'the new file shows no token and no repo name');
  await btn(K, 'Is it in place?').click();
  await btn(K, 'Unlock with your passkey').click();
  await K.getByRole('tab', { name: 'Drop your files' }).waitFor();
  await dropIt(K, 'by key', [F('k.txt', 'k')]);
  ok(paths().includes('by key/k.txt'), 'the passkey unlocks');
  await btn(K, 'Lock').click();
  await unlock(K, plainPass);
  ok(true, 'the passphrase still unlocks too');
  const other = await computer();
  await unlock(other, plainPass);
  ok(true, 'and on a computer without the passkey');
  // A second device gets its own passkey, in its own file.
  const cdp2 = await other.context().newCDPSession(other);
  await cdp2.send('WebAuthn.enable');
  await cdp2.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await btn(other, 'Lock').click();
  await other.getByRole('button', { name: /^Add a passkey on this device/ }).click();
  await other.locator('#oldwords').fill(plainPass);
  await btn(other, 'Continue').click();
  await btn(other, 'Make the passkey').click();
  await btn(other, 'Test the passkey').click();
  const d2 = await download(other, () => btn(other, 'Download dropyourfiles-passkey-2.json').click());
  keyFiles['dropyourfiles-passkey-2.json'] = d2.bytes.toString();
  await btn(other, 'Is it in place?').click();
  for (const [page, which] of [[other, 'second'], [K, 'first']]) {
    if (page === K) await btn(K, 'Lock').click();
    await btn(page, 'Unlock with your passkey').click();
    await page.getByRole('tab', { name: 'Drop your files' }).waitFor();
    ok(true, `with two passkeys on the site, the ${which} device opens with its own`);
  }
  delete keyFiles['dropyourfiles-passkey-1.json'];
  await btn(other, 'Lock').click();
  await btn(other, 'Unlock with your passkey').click();
  await other.getByRole('tab', { name: 'Drop your files' }).waitFor();
  ok(await other.evaluate(async () => (await (await import('./checks.js')).fetchPasskeys(await (await fetch('./dropyourfiles-config.json')).json())).free) === 1, 'when the first file is deleted, the second still works, and the next one gets the free number');
  await other.context().close();
  await btn(K, 'Lock').click();
  { const x = JSON.parse(file1); x.setupId = 'ffffffffffffffff'; keyFiles = { 'dropyourfiles-passkey-1.json': JSON.stringify(x), 'dropyourfiles-passkey-2.json': 'broken' }; }
  await K.goto(URL0);
  await K.getByRole('button', { name: /^Forgot your passphrase/ }).waitFor();
  ok(!(await btn(K, 'Unlock with your passkey').isVisible()), 'passkey files of an older setup, or broken ones, are left out');
  keyFiles = {};

  for (const [name, edit] of [['setup id', (x) => { x.setupId = 'ffffffffffffffff'; }], ['passkey salt', (x) => { x.backup.salt = x.kdf.salt; }], ['locked part', (x) => { x.backup.cipher.data = x.cipher.data; x.backup.cipher.iv = x.cipher.iv; }]]) {
    const x = JSON.parse(withKey); edit(x); config = JSON.stringify(x);
    await K.goto(URL0);
    await btn(K, 'Unlock with your passkey').click();
    ok(await sees(K, 'does not fit this config file'), `an edited ${name} does not open with the passkey`);
  }
  { const x = JSON.parse(withKey); x.backup = { credId: 5 }; config = JSON.stringify(x); await unlock(K, plainPass); ok(true, 'a damaged passkey part does not block the passphrase'); }

  config = withKey;
  await K.goto(URL0);
  await sees(K, 'Unlock your nest');
  await shot(K, '27-unlock');
  await K.setViewportSize({ width: 375, height: 740 }); await shot(K, '27-unlock-phone'); await K.setViewportSize({ width: 1280, height: 800 });
  ok(await K.locator('.sheet button:visible, .sheet input:visible').count() === 6, 'the unlock screen shows the ways in and the help, not every link');
  await K.getByRole('button', { name: /^Forgot your passphrase/ }).click();
  await shot(K, '28-forgot');
  ok(await K.locator('.way').count() === 3, 'one page shows every way back in');
  await K.getByRole('button', { name: /^Start again/ }).click();
  ok(await sees(K, 'Set up again'), 'starting again leads to setup');
  await K.goto(URL0);
  await forgot(K, /^Use my passkey/);
  ok(await sees(K, 'If someone may have seen the old words'), 'it says when this is not enough');
  await btn(K, 'Confirm with your passkey').click();
  await K.locator('.words').waitFor();
  await shot(K, '19-new-words');
  const fresh = await K.locator('.words').textContent();
  await K.locator('#again').fill('something else');
  await btn(K, 'Lock with these words').click();
  ok(await sees(K, 'not the same as the six words'), 'the new words must be typed back');
  await K.locator('#again').fill(fresh);
  await btn(K, 'Lock with these words').click();
  await btn(K, 'Download dropyourfiles-config.json').waitFor({ timeout: 40000 });
  config = await take();
  await btn(K, 'Is it in place?').click();
  await K.locator('#pass').fill(plainPass);
  await btn(K, 'Unlock').click();
  ok(await sees(K, 'Wrong passphrase'), 'the old words do not open the new file');
  await K.locator('#pass').fill(fresh);
  await btn(K, 'Unlock').click();
  await K.getByRole('tab', { name: 'Drop your files' }).waitFor();
  await view(K);
  ok(await sees(K, 'by key'), 'the new words open it, with the same token and the same files');
  await btn(K, 'Lock').click();
  await btn(K, 'Unlock with your passkey').click();
  await K.getByRole('tab', { name: 'Drop your files' }).waitFor();
  ok(true, 'and the same passkey still opens it');
  await btn(K, 'Lock').click();

  // Changing the words from inside keeps the passkeys, also those in files of their own.
  config = KEEP;
  keyFiles = { 'dropyourfiles-passkey-1.json': file1 };
  await unlock(K, plainPass);
  await btn(K, 'Check my setup').click();
  await K.getByRole('button', { name: /^Change my passphrase/ }).click();
  await K.locator('.words').waitFor();
  await shot(K, '32-change');
  const newer = await K.locator('.words').textContent();
  await K.locator('#again').fill(newer);
  await btn(K, 'Lock with these words').click();
  await btn(K, 'Is it in place?').waitFor({ timeout: 40000 });
  config = await take();
  ok(JSON.parse(config).setupId === JSON.parse(KEEP).setupId && JSON.parse(config).changed, 'the changed file still belongs to the same setup');
  await unlock(K, newer);
  await btn(K, 'Check my setup').click();
  ok(await sees(K, 'Config file belongs to this setup: passed'), 'the words can be changed without a new token');
  await btn(K, 'Lock').click();
  await btn(K, 'Unlock with your passkey').click();
  await K.getByRole('tab', { name: 'Drop your files' }).waitFor();
  ok(true, 'and the passkeys keep working');
  await btn(K, 'Lock').click();
  { const x = JSON.parse(config); x.changed = '2020-01-01T00:00:00.000Z'; const good = config; config = JSON.stringify(x);
    await K.goto(URL0); await K.locator('#pass').fill(newer); await btn(K, 'Unlock').click();
    ok(await sees(K, 'Wrong passphrase'), 'an edited date is noticed'); config = good; }
  keyFiles = {};
  config = withKey;

  tweak = { IDLE_MS: 1500 };
  await K.goto(URL0);
  await forgot(K, /^Use my passkey/);
  await btn(K, 'Confirm with your passkey').click();
  await K.locator('.words').waitFor();
  ok(await sees(K, 'nothing was done for a while') && await K.locator('.words').count() === 0, 'an opened token does not wait on the screen forever');
  tweak = {};
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await K.context().close();
});

await part('the recovery code', async () => {
  fake.reset();
  config = KEEP;
  const R = await computer();
  lastPage = R;
  const RECOVERY = '.dropyourfiles/recovery.txt';
  const read = (path) => content(path).toString();
  await unlock(R, plainPass);
  await dropIt(R, 'before', [F('b.txt', 'b')]);
  ok(!paths().includes(RECOVERY), 'there is no recovery code unless the user wants one');
  await sees(R, 'No recovery code yet');
  await shot(R, '29-remind');
  await btn(R, 'Not now').click();
  ok(await R.locator('.remind').count() === 0, 'after an unlock a reminder offers it, and it can be put away');
  await unlock(R, plainPass);
  await btn(R, 'Turn it on').click();
  ok(await sees(R, 'The recovery code is on') && paths().includes(RECOVERY), 'the reminder turns it on');
  await unlock(R, plainPass);
  await sees(R, 'can open it');
  await btn(R, 'Check my setup').click();
  await btn(R, 'Turn it off').click();
  ok(await sees(R, 'Turn it off?'), 'turning the code off asks first');
  await shot(R, '41-recovery-off');
  await btn(R, 'Keep it').click();
  ok(await btn(R, 'Turn it off').isVisible() && !(await btn(R, 'Yes, turn it off').isVisible()), 'and can be left as it is');
  await btn(R, 'Turn it off').click();
  await btn(R, 'Yes, turn it off').click();
  await sees(R, 'Turned off.');
  ok(await R.locator('.remind').count() === 0, 'and it is silent while the code is on');
  fake.set = { friend: true };
  await unlock(R, plainPass);
  await sees(R, '2 people can open it');
  await R.waitForTimeout(800);
  ok(await R.locator('.remind').count() === 0, 'no reminder when other people can open the repo');
  fake.set = { friend: true };
  await btn(R, 'Check my setup').click();
  await sees(R, 'Other people can open your files repo');
  ok(!(await btn(R, 'Turn on the recovery code').isVisible()), 'it is not offered when other people can open the repo');
  fake.set = {};
  await btn(R, 'Check my setup').click();
  await btn(R, 'Turn on the recovery code').click();
  ok(await sees(R, 'Saved in your private files repo'), 'it can be turned on');
  await R.locator('.sheet h2', { hasText: 'Recovery code' }).scrollIntoViewIfNeeded();
  await shot(R, '25-recovery-on');
  const text = read(RECOVERY);
  ok(/dropyourfiles-recovery-1\./.test(text) && !/dropnest/.test(text) && !/github_pat/.test(text) && !text.includes(who.token), 'the file does not show the token itself');
  ok(read('README.md').includes('(.dropyourfiles/recovery.txt)'), 'the list on GitHub links to it');
  await view(R);
  ok(!(await R.getByText('recovery', { exact: false }).first().isVisible()), 'it is not shown among the drops');
  await btn(R, 'Lock').click();

  const N = await computer();
  await N.goto(URL0);
  await forgot(N, /^Use my recovery code/);
  await N.getByLabel('Your GitHub name').fill('test-owner');
  await N.getByLabel('Name of your private files repo').fill('test files');
  ok(await N.getByText('Looks in test-owner/test files').isVisible(), 'it says where it looks for the code');
  const back = encodeURIComponent('https://github.com/test-owner/test%20files/blob/HEAD/.dropyourfiles/recovery.txt');
  ok(await N.getByRole('link', { name: 'Open my code on GitHub' }).getAttribute('href') === `https://github.com/login?return_to=${back}`, 'the link leads to the code, through the sign-in page');
  ok(await N.getByRole('link', { name: 'Sign in as test-owner' }).getAttribute('href') === `https://github.com/login?add_account=1&return_to=${back}`, 'and there is a way for who is signed in to another account');
  await shot(N, '26-recover');
  await N.getByLabel('Recovery code').fill(text.slice(0, -300));
  await btn(N, 'Open with this code').click();
  ok(await sees(N, 'not a complete recovery code'), 'a cut-off code is refused');
  await N.evaluate(() => navigator.clipboard.writeText('a shopping list'));
  await btn(N, 'Paste the code and open').click();
  ok(await sees(N, 'What you copied is not a recovery code'), 'something else in the clipboard is noticed');
  await N.evaluate((x) => navigator.clipboard.writeText(x), text);
  await btn(N, 'Paste the code and open').click();
  ok(await sees(N, 'Your recovery code works'), 'one button pastes the code and opens');
  ok(await sees(N, 'The code was removed from your clipboard') && !(await N.evaluate(() => navigator.clipboard.readText())).includes('-recovery-1'), 'and the code is taken out of the clipboard');
  ok(await N.getByRole('link', { name: 'sign out of GitHub' }).getAttribute('href') === 'https://github.com/logout', 'who is on a borrowed device is led to the sign-out');
  await shot(N, '44-back-in');
  ok(await N.getByLabel('Recovery code').count() === 0, 'the code leaves the page');
  ok(await sees(N, 'It opens test-owner/test-files') && !(await N.getByText('made by another setup').count()), 'it says which repo the code opens');
  await btn(N, 'Back to unlock').click();
  const foreign = await N.evaluate(async (x) => { const l = await import('./lock.js'); return l.sealRecovery({ ...await l.openRecovery(x), setupId: 'aaaaaaaaaaaaaaaa' }); }, text);
  await forgot(N, /^Use my recovery code/);
  await N.getByLabel('Recovery code').fill(foreign);
  await btn(N, 'Open with this code').click();
  ok(await sees(N, 'This code was made by another setup'), 'a code from another setup gives a warning');
  await shot(N, '46-other-setup');
  await btn(N, 'Only open my files').click();
  await view(N);
  ok(await sees(N, 'before'), 'the code alone opens the files');
  await btn(N, 'Lock').click();
  await forgot(N, /^Use my recovery code/);
  await N.getByLabel('Recovery code').fill(text);
  await btn(N, 'Open with this code').click();
  await btn(N, 'Make new words').click();
  await N.locator('.words').waitFor();
  const fresh = await N.locator('.words').textContent();
  await btn(N, 'Copy the words').click();
  await btn(N, 'Copied').waitFor();
  ok(await N.evaluate(() => navigator.clipboard.readText()) === fresh, 'new words can be copied too');
  await shot(N, '42-new-words');
  await N.locator('#again').fill(fresh);
  await btn(N, 'Lock with these words').click();
  await N.getByText('Put the new config file on your site').waitFor();
  ok(await N.getByRole('link', { name: 'sign out of GitHub' }).isVisible(), 'and again after the new file is saved');
  await btn(N, 'Is it in place?').waitFor({ timeout: 40000 });
  const d = await download(N, () => btn(N, 'Download dropyourfiles-config.json').click());
  config = d.bytes.toString();
  await unlock(N, fresh);
  await view(N);
  ok(await sees(N, 'before'), 'new words made with it open the same files');
  await btn(N, 'Check my setup').click();
  ok(await sees(N, 'On. If you forget'), 'the code still counts after that');
  fake.set = { friend: true };
  await N.getByRole('tab', { name: /^View/ }).click();
  ok(await sees(N, 'Other people can open your files repo'), 'it warns when someone is added to the repo later');
  fake.set = {};
  await btn(N, 'Check my setup').click();
  await btn(N, 'Turn it off').click();
  await btn(N, 'Yes, turn it off').click();
  ok(await sees(N, 'Turned off.') && !paths().includes(RECOVERY), 'it can be turned off');
  // A code from an earlier token.
  await btn(N, 'Turn on the recovery code').click();
  await sees(N, 'Saved in your private files repo');
  await N.evaluate(async () => {
    const { sealRecovery } = await import('./lock.js'); const { setRecovery } = await import('./store.js'); const { current } = await import('./session.js');
    await setRecovery(current(), await sealRecovery({ token: 'github_pat_other', owner: 'test-owner', repo: 'test-files', setupId: 'aaaaaaaaaaaaaaaa' }));
  });
  const oldCode = read(RECOVERY);
  await N.getByRole('tab', { name: /^View/ }).click();
  ok(await sees(N, 'from an older token and does not work any more'), 'it says when the code is out of date');
  await btn(N, 'Check my setup').click();
  await btn(N, 'Renew it').click();
  await sees(N, 'Saved in your private files repo');
  ok(await sees(N, 'On. If you forget') && read(RECOVERY) !== oldCode, 'and it can be renewed');
  await btn(N, 'Lock').click();
  await forgot(N, /^Use my recovery code/);
  await N.getByLabel('Recovery code').fill(oldCode);
  await btn(N, 'Open with this code').click();
  ok(await sees(N, 'has ended or was deleted'), 'a code with a dead token says what to do');

  // A friend copied the code. A new token ends his copy.
  const copied = read(RECOVERY);
  await unlock(N, fresh);
  await btn(N, 'Check my setup').click();
  await N.getByRole('button', { name: /^Shut everyone else out/ }).click();
  await sees(N, 'Delete the old token on GitHub');
  await shot(N, '31-shut-out');
  await btn(N, 'Make a new token').click();
  const before = fake.token;
  fake.token = 'github_pat_brandnew';
  await btn(N, 'This is my site').click();
  await N.getByLabel('Owner (your').fill(who.owner);
  await N.getByLabel('Name of the files repo').fill(who.repo);
  await btn(N, 'Next').click();
  await N.getByLabel('Token', { exact: true }).fill(fake.token);
  await btn(N, 'Check the token').click();
  await N.locator('.words').waitFor();
  const keepPass = PASS;
  await generated(N);
  await finishSetup(N);
  const now = PASS;
  PASS = keepPass;
  ok(read(RECOVERY) !== copied, 'a new setup saves a new recovery code');
  await unlock(R, now);
  await view(R);
  ok(await sees(R, 'before'), 'the owner has all files after that');
  for (const [text2, works] of [[copied, false], [read(RECOVERY), true]]) {
    await N.goto(URL0);
    await forgot(N, /^Use my recovery code/);
    await N.getByLabel('Recovery code').fill(text2);
    await btn(N, 'Open with this code').click();
    ok(await sees(N, works ? 'Your recovery code works' : 'has ended or was deleted'), works ? 'the new code works' : 'the copied code is dead');
  }
  fake.token = before;
  await R.context().close();
  await N.context().close();
  config = KEEP;
});

await part('cancelling and sorting', async () => {
  fake.reset();
  config = KEEP;
  const C = await computer();
  lastPage = C;
  await unlock(C, plainPass);
  await dropIt(C, 'first', [F('a.txt', 'a')]);
  const start = async (name, files) => {
    await C.getByLabel('Name this drop').fill(name);
    if (files) await pickFiles(C, files);
    await btn(C, 'Drop').click();
    await btn(C, 'Cancel').waitFor();
  };
  // While files are on their way.
  fake.set = { saveDelay: 3000 };
  await start('oops', [F('wrong.bin', randomBytes(900000)), F('right.txt', 'right')]);
  await sees(C, 'Sending 1 of 2');
  await shot(C, '33-cancel');
  let t = Date.now();
  await btn(C, 'Cancel').click();
  ok(await sees(C, 'Cancelled. Nothing was saved') && Date.now() - t < 1500, 'an upload can be cancelled, and stops at once');
  ok((await C.locator('.chosen .fname').allInnerTexts()).join() === 'wrong.bin,right.txt' && !(await btn(C, 'Cancel').isVisible()), 'the chosen files stay in the list');
  await C.waitForTimeout(3500);
  ok(!paths().some((p) => p.startsWith('oops/')), 'nothing of it shows up later');
  fake.set = {};
  await C.locator('.chosen li', { hasText: 'wrong.bin' }).getByRole('button').click();
  await btn(C, 'Drop').click();
  await sees(C, 'Dropped 1 file into');
  ok(paths().filter((p) => p.startsWith('oops/')).join() === 'oops/right.txt' && content('oops/right.txt').toString() === 'right', 'without the wrong file it can be sent right after');
  // Paused, then cancelled; then sent after all.
  fake.set = { saveDelay: 400 };
  await start('later', [F('1.txt', '1'), F('2.txt', '2'), F('3.txt', '3'), F('4.txt', '4'), F('5.txt', '5')]);
  await btn(C, 'Pause').click();
  await btn(C, 'Cancel').click();
  await sees(C, 'Cancelled. Nothing was saved');
  fake.set = {};
  await btn(C, 'Drop').click();
  await sees(C, 'Dropped 5 files into');
  ok(paths().filter((p) => p.startsWith('later/')).length === 5, 'a paused drop can be cancelled, and sent after all');
  // Without internet the page would wait for a quarter of an hour.
  fake.set = { saveDelay: 1500 };
  await start('offline', [F('o1', randomBytes(1000)), F('o2', '2')]);
  await C.context().setOffline(true);
  await sees(C, 'No internet. Waiting');
  await btn(C, 'Cancel').click();
  ok(await sees(C, 'Cancelled. Nothing was saved'), 'waiting for the internet can be cancelled too');
  await C.context().setOffline(false);
  fake.set = {};
  await btn(C, 'Remove all').click();
  // The very end: at every moment it is either cancelled or saved, never half.
  for (const ms of [0, 150, 300, 450, 600, 750, 900]) {
    fake.set = { saveDelay: 150, getDelay: 40 };
    const name = `edge${ms}`;
    await start(name, [F('e.txt', name)]);
    await C.waitForTimeout(ms);
    await C.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Cancel' && !b.hidden)?.click());
    await C.locator('.note', { hasText: /Cancelled\. Nothing|Dropped 1 file/ }).first().waitFor();
    const said = await C.locator('.tag .note').last().innerText();
    await C.waitForTimeout(700);
    const there = paths().includes(`${name}/e.txt`);
    ok(there === said.startsWith('Dropped'), `cancelled ${ms} ms after the start: what it says is what happened`, `${said} / ${there}`);
    fake.set = {};
    if (await btn(C, 'Remove all').isVisible()) await btn(C, 'Remove all').click();
  }

  await dropIt(C, 'Beta', [F('small.txt', 's'), F('huge.txt', 'h'.repeat(5000)), F('mid.txt', 'm'.repeat(50))]);
  await dropIt(C, 'alpha', [F('x.txt', 'x'.repeat(200))]);
  await view(C);
  const names = async () => (await C.locator('.drop h2').allInnerTexts()).map((x) => x.trim());
  await C.locator('.drop h2', { hasText: 'alpha' }).waitFor();
  ok((await names()).slice(0, 2).join() === 'alpha,Beta', 'the newest drop comes first');
  await C.getByLabel('Sort by').selectOption('Largest first');
  ok((await names())[0] === 'Beta', 'drops can be sorted by size');
  await C.getByRole('button', { name: 'Beta' }).click();
  ok((await C.locator('.drop .files .fname').allInnerTexts()).slice(0, 3).join() === 'huge.txt,mid.txt,small.txt', 'and the files inside them too');
  await shot(C, '34-sort');
  await C.getByLabel('Sort by').selectOption('Name');
  const all = await names();
  ok(all[0] === 'alpha' && all[1] === 'Beta' && all.at(-1) === 'oops', 'drops can be sorted by name, capital letters or not', all.join());
  await C.setViewportSize({ width: 320, height: 640 });
  await C.getByLabel('Sort by').selectOption('Newest first');
  ok(await C.evaluate(() => [...document.querySelectorAll('button, input, select')].every((e) => e.getBoundingClientRect().right <= 305)), 'the sort menu fits a small phone, and pushes nothing off the edge');
  ok(await btn(C, 'Refresh').evaluate((b) => b.offsetHeight < 45), 'and no button breaks in two');
  await shot(C, '35-sort-phone');
  await C.context().close();
});

await part('editing a text', async () => {
  fake.reset();
  config = KEEP;
  const T = await computer();
  lastPage = T;
  await unlock(T, plainPass);
  await dropIt(T, 'notes', [F('todo.txt', 'milk\neggs'), F('win.csv', '\uFEFFa,b\r\n1,2\r\n'), F('mixed.txt', 'a\r\nb\nc'), F('big.txt', 'x'.repeat(1100000)), F('pic.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))]);
  const open = async (page, name) => {
    await view(page);
    const b = page.getByRole('button', { name: `Preview ${name}` });
    if (!(await b.isVisible())) await page.locator('.drop h2 button', { hasText: 'notes' }).click();
    await b.click();
  };
  const edit = async (page, name) => { await open(page, name); await btn(page, 'Edit').click(); await page.locator('#edit').waitFor(); };
  for (const n of ['mixed.txt', 'big.txt', 'pic.png']) {
    await open(T, n);
    await btn(T, 'Close preview').waitFor();
    ok(!(await btn(T, 'Edit').isVisible()), `${n} is not offered for editing`);
    await btn(T, 'Close preview').click();
  }
  await edit(T, 'todo.txt');
  ok(await T.locator('#edit').inputValue() === 'milk\neggs', 'the text opens in a box');
  await btn(T, 'Save').click();
  ok(await sees(T, 'Nothing has changed yet'), 'an unchanged text is not saved again');
  await T.locator('#edit').fill('milk\neggs\nbread ₹50');
  await shot(T, '36-edit');
  await btn(T, 'Save').click();
  await sees(T, 'Saved "todo.txt"');
  ok(content('notes/todo.txt').toString() === 'milk\neggs\nbread ₹50', 'an edited text is saved in place of the old one');
  await edit(T, 'win.csv');
  await T.locator('#edit').fill('a,b\n1,2\n3,4\n');
  await btn(T, 'Save').click();
  await sees(T, 'Saved "win.csv"');
  ok(content('notes/win.csv').toString() === '\uFEFFa,b\r\n1,2\r\n3,4\r\n', 'Windows line endings and the mark in front stay');

  // Two devices.
  const U = await computer();
  await unlock(U, plainPass);
  await edit(T, 'todo.txt');
  await edit(U, 'todo.txt');
  await U.locator('#edit').fill('from the phone');
  await btn(U, 'Save').click();
  await sees(U, 'Saved "todo.txt"');
  await T.locator('#edit').fill('from the PC');
  await btn(T, 'Save').click();
  ok(await sees(T, 'Nothing was overwritten') && content('notes/todo.txt').toString() === 'from the phone', 'a text that another device changed is not overwritten');
  ok(await T.locator('#edit').inputValue() === 'from the PC', 'and what was typed is still there');
  await btn(T, 'Save mine as a second file').click();
  await sees(T, 'Saved as "todo_');
  const second = paths().find((p) => /^notes\/todo_.+\.txt$/.test(p));
  ok(second && content(second).toString() === 'from the PC' && content('notes/todo.txt').toString() === 'from the phone', 'both versions can be kept');

  // Nothing typed is lost by accident.
  await edit(T, 'todo.txt');
  await T.locator('#edit').fill('half done');
  await T.getByRole('tab', { name: /^Drop/ }).click();
  await T.getByRole('tab', { name: /^View/ }).click();
  await T.waitForTimeout(500);
  ok(await T.locator('#edit').inputValue() === 'half done', 'looking at the other tab keeps the text');
  await btn(T, 'Lock').click();
  ok(await btn(T, 'Lock without saving?').isVisible(), 'Lock asks first when text is not saved');
  await btn(T, 'Close').click();
  await btn(T, 'Throw away my changes?').click();
  ok(await btn(T, 'Refresh').isVisible() && content('notes/todo.txt').toString() === 'from the phone', 'changes can be thrown away');
  // A lost answer must not look like another device's change.
  await edit(T, 'todo.txt');
  await T.locator('#edit').fill('sent once');
  let cutOnce = true;
  await T.route('**/git/refs/heads/**', async (r) => {
    if (r.request().method() === 'PATCH' && cutOnce) { cutOnce = false; await r.fetch({ ignoreHTTPSErrors: true }).catch(() => {}); await r.abort(); } else await r.continue();
  });
  await btn(T, 'Save').click();
  ok(await sees(T, 'Saved "todo.txt"') && content('notes/todo.txt').toString() === 'sent once', 'a save whose answer got lost counts as saved');
  await T.unrouteAll();
  await U.context().close();

  // The locks.
  const V = await computer();
  await V.clock.install();
  await unlock(V, plainPass);
  await edit(V, 'todo.txt');
  await V.locator('#edit').fill('still typing');
  await hide(V, true);
  await V.clock.runFor(150000);
  ok(await V.locator('#edit').count() === 1, 'unsaved text keeps the page open for longer than 2 minutes in the background');
  await V.clock.runFor(170000);
  ok(await sees(V, 'Unlock your nest') && await V.locator('#edit').count() === 0, 'but not for longer than 5');
  await V.context().close();
  await T.context().close();
});

await part('a setup from before the new name', async () => {
  // dev/old-setup.json was made by the code from when the project was called dropnest.
  const old = JSON.parse(readFileSync(join(ROOT, 'dev/old-setup.json'), 'utf8'));
  for (const kind of ['plain', 'encrypted']) {
    const was = old[kind];
    fake.reset();
    const files = new Map();
    for (const [path, body] of was.files) files.set(path, await fake.addBlob(new Uint8Array(Buffer.from(body, 'base64'))));
    fake.head = await fake.addCommit(files, 'before', null);
    config = null;
    oldConfig = JSON.stringify(was.config); // under its old name
    keyFiles = { 'dropnest-passkey-1.json': JSON.stringify(was.passkey) };
    const O = await computer();
    lastPage = O;
    await unlock(O, old.passphrase);
    ok(true, `${kind}: the old words still open it`);
    await view(O);
    await openDrop(O, 'old drop');
    const d = await download(O, () => btn(O, 'Download note.txt').click());
    ok(d.bytes.toString() === 'kept from before', `${kind}: the old files open`);
    await dropIt(O, 'new drop', [F('n.txt', 'new')]);
    await view(O);
    await O.locator('.drop h2', { hasText: 'new drop' }).waitFor();
    ok(await O.locator('.drop h2', { hasText: 'old drop' }).isVisible(), `${kind}: new drops go next to the old ones`);
    ok(!paths().some((p) => p.startsWith('.dropyourfiles')) && paths().includes('.dropnest/index.json'), `${kind}: the repo keeps its old folder, and gets no second one`);
    await btn(O, 'Check my setup').click();
    ok(await sees(O, 'Config file belongs to this setup: passed'), `${kind}: the setup check is content`);
    await btn(O, 'Lock').click();
    // The passkey of the old setup, played by a stand-in that gives the secret it was made with.
    await O.evaluate((id) => {
      const bytes = Uint8Array.from(atob(id), (c) => c.charCodeAt(0));
      navigator.credentials.get = async () => ({ rawId: bytes.buffer, getClientExtensionResults: () => ({ prf: { results: { first: new Uint8Array(32).fill(7).buffer } } }) });
    }, was.passkey.credId);
    await btn(O, 'Unlock with your passkey').click();
    await O.getByRole('tab', { name: 'Drop your files' }).waitFor();
    ok(true, `${kind}: the old passkey still opens it`);
    await btn(O, 'Lock').click();
    if (was.recovery) {
      await forgot(O, /^Use my recovery code/);
      ok(await O.evaluate(async () => { const { usualRepo } = await import('./lock.js'); return ['2026-12-25T14:42:24.996Z', '2026-12-28T23:27:47.992Z'].map((created) => usualRepo({ created })).join(); }) === 'dropnest-files,my-drops', 'the old name of the files repo is suggested only to setups from before the new name');
      await O.getByLabel('Recovery code').fill(was.recovery);
      await btn(O, 'Open with this code').click();
      ok(await sees(O, 'Your recovery code works'), 'the old recovery code still opens it');
      await btn(O, 'Make new words').click();
      await O.locator('.words').waitFor();
      const words = await O.locator('.words').textContent();
      await O.locator('#again').fill(words);
      await btn(O, 'Lock with these words').click();
      await btn(O, 'Download dropyourfiles-config.json').waitFor({ timeout: 40000 });
      config = (await download(O, () => btn(O, 'Download dropyourfiles-config.json').click())).bytes.toString();
      await unlock(O, words);
      ok(JSON.parse(config).names === undefined, 'new words for an old setup are saved under the new name, and count although the old file is still there');
      ok(await O.evaluate(async () => { const c = await import('./checks.js'); return (await c.fetchPasskeys(await c.fetchConfig())).more.length; }) === 1, 'its old passkey file still counts');
      await btn(O, 'Lock').click();
      await O.getByRole('button', { name: /^Forgot your passphrase/ }).click();
      await O.getByRole('button', { name: /^Use my recovery code/ }).click();
      await O.getByLabel('Your GitHub name').fill('me');
      ok(decodeURIComponent(await O.getByRole('link', { name: 'Open my code on GitHub' }).getAttribute('href')).includes('/.dropnest/recovery.txt'), 'and the way to its recovery code is the old one');
      await toLockStep(O);
      await generated(O);
      await finishSetup(O);
      ok(JSON.parse(config).names === 'dropyourfiles' && paths().includes('.dropyourfiles/recovery.txt') && !paths().includes('.dropnest/recovery.txt')
        && paths().includes('.dropnest/index.json') && !paths().includes('.dropyourfiles/index.json'), 'a new setup for an old repo moves the recovery code and leaves the list where it is');
      await unlock(O);
      await view(O);
      ok(await O.locator('.drop h2', { hasText: 'old drop' }).isVisible(), 'and the old files are still there');
    }
    await O.context().close();
  }
  keyFiles = {};
  oldConfig = null;
  config = KEEP;
});

await part('questions and answers', async () => {
  fake.reset();
  config = null;
  const Q = await computer({ viewport: { width: 320, height: 640 } });
  lastPage = Q;
  const block = Q.getByText('Questions and answers', { exact: true });
  const one = Q.getByText('How do I change my passphrase?');
  await Q.goto(URL0);
  await block.waitFor();
  ok(!await one.isVisible(), 'in setup the questions are closed at first');
  await block.click(); await one.click();
  ok(await sees(Q, 'Your token, passkeys, recovery code and files stay as they are.'), 'and open with a click');
  config = KEEP;
  await Q.goto(URL0);
  await Q.getByLabel('Passphrase', { exact: true }).fill('half typed');
  await block.click(); await one.click();
  ok(await Q.getByLabel('Passphrase', { exact: true }).inputValue() === 'half typed', 'on the unlock screen they do not disturb what was typed');
  ok(await Q.locator('.faq details').evaluateAll((all) => { all.forEach((d) => { d.open = true; }); return all.length > 9 && document.documentElement.scrollWidth <= 320; }), 'all answers fit a small phone');
  await shot(Q, '37-questions-unlock');
  await unlock(Q, plainPass);
  await Q.locator('#folder').fill('my drop');
  await block.click(); await one.click();
  ok(await Q.locator('#folder').inputValue() === 'my drop', 'and they open beside a drop that is being prepared');
  await shot(Q, '38-questions-main');
  await Q.context().close();
});

await part('the page for testing the real GitHub', async () => {
  fake.reset();
  const T = await computer();
  lastPage = T;
  await T.goto(URL0 + 'dev/real-test.html');
  await T.getByLabel('Owner').fill(who.owner);
  await T.getByLabel('Throwaway repo').fill(who.repo);
  await T.getByLabel('Throwaway token').fill(who.token);
  await btn(T, 'Run the core tests').click();
  await sees(T, 'Done. Copy the results.');
  const t = await T.locator('#out').textContent();
  ok(/too late: 422/.test(t) && /same bytes: true/.test(t) && !t.includes('stopped') && !t.includes(who.token), 'it runs from start to end and never shows the token', t);
  await T.context().close();
});

await part('pictures', async () => {
  fake.reset();
  config = KEEP;
  const M = await computer({ viewport: { width: 375, height: 740 }, colorScheme: 'dark' });
  await toTokenStep(M); await shot(M, '20-phone-token');
  await toLockStep(M); await M.waitForTimeout(500); await shot(M, '21-phone-lock');
  await unlock(M, plainPass); await shot(M, '22-phone-drop');
  await M.setViewportSize({ width: 320, height: 640 });
  ok(await M.locator('#folder').evaluate((i) => {
    const c = document.createElement('canvas').getContext('2d'); const st = getComputedStyle(i);
    c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    return c.measureText(i.placeholder).width <= i.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
  }), 'on a small phone the name box is not cut off');
  ok(await M.locator('.bar button').evaluateAll((b) => new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size === 2 && b.every((x) => x.offsetHeight < 45)), 'and the buttons at the top take two tidy lines');
  await shot(M, '22-phone-small');
  await M.setViewportSize({ width: 375, height: 740 });
  await dropIt(M, 'holiday photos and a very long name that has to wrap somewhere', [F('a-really-long-file-name-without-any-spaces-that-goes-on-and-on-and-on.jpeg', 'x'), F('b.txt', 'y')]);
  await view(M); await openDrop(M, 'holiday photos and a very long name that has to wrap somewhere'); await shot(M, '23-phone-view');
  await btn(M, 'Check my setup').click(); await sees(M, 'Site files match'); await shot(M, '24-phone-checks');
  const wide = await M.evaluate(() => document.documentElement.scrollWidth);
  ok(wide <= 375, 'nothing runs off a phone screen', String(wide));
});

ok(A.outside.filter((u) => !u.startsWith('about:')).length === 0 && B.outside.length === 0, 'the page asked no other address', A.outside.join());
ok(problems.length === 0, 'no error in the browser\'s console', problems.slice(0, 5).join(' || '));
await browser.close();
site.closeAllConnections?.(); site.close();
api.closeAllConnections?.(); api.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
