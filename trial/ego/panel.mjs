import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, symlinkSync, existsSync, readdirSync, readlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { local, ports, siteUrl, startFixture, startTlsProxy } from './panel-fixture.mjs';

const panel = process.cwd();
const raw = join(panel, 'raw');
const trial = resolve(panel, '../../trial');
const modules = resolve(panel, '../host/node_modules');
const dsh = join(modules, '@deepseek-ai/dsh/lib/bin.js');
const runtime = join(modules, 'dsh-ego-browser/runtime/ego-linux/bin/ego-browser.mjs');
const chrome = join(trial, 'deps/chrome/chrome-linux64/chrome');
const playwright = createRequire(join(trial, 'deps/baseline/package.json'))('playwright-core');
const url = `https://${local}:${ports.proxy}`;
mkdirSync(raw, { recursive: true, mode: 0o700 });
const work = mkdtempSync(join(panel, 'run-'));
for (const dir of ['home', 'dsh-home', 'data', 'state', 'cache', 'config', 'tmp', 'workspace']) {
  mkdirSync(join(work, dir), { recursive: true, mode: 0o700 });
}
const { PATH, LANG } = process.env;
const env = {
  PATH, LANG, HOME: join(work, 'home'), DSH_HOME: join(work, 'dsh-home'),
  XDG_DATA_HOME: join(work, 'data'), XDG_STATE_HOME: join(work, 'state'),
  XDG_CACHE_HOME: join(work, 'cache'), XDG_CONFIG_HOME: join(work, 'config'),
  TMPDIR: join(work, 'tmp'), EGO_LINUX_CHROME: chrome, EGO_LINUX_HEADLESS: '1',
  EGO_LINUX_EXTRA_ARGS: '--no-sandbox --disable-background-networking --proxy-server=http://127.0.0.1:1',
  DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'OFF',
  DSH_PERMISSION_MODE: 'danger-full-access', EGO_PANEL_MODEL_KEY: randomUUID(),
};
const patch = join(work, 'panel.patch.yml');
writeFileSync(patch, `- id: llm-pi-ai
  config:
    providers:
      fixture:
        api: openai-completions
        apiKeyEnv: EGO_PANEL_MODEL_KEY
        baseURL: http://${local}:${ports.model}/v1
        models:
          - id: fixture-model
            contextWindow: 65536
            maxTokens: 4096
- id: agent-default-model
  config:
    provider: fixture
    model: fixture-model
- id: workspace-controller
  config:
    documentsDirectory: ${join(work, 'workspace')}
- insert:
    - id: ego-browser
      name: dsh-ego-browser
      config:
        chromePath: ${chrome}
        captureBackend: cdp
`);
const captureOfLoad = () => readFileSync('/proc/loadavg', 'utf8').trim();
const report = { date: '2026-11-29', host: 'ubuntu-rx7800xt', loadStart: captureOfLoad(), model: [] };
const profileDir = join(env.DSH_HOME, 'profiles/web');
const profileModules = join(profileDir, 'node_modules');
const setup = spawnSync(process.execPath, [dsh, 'web', '--dump-default-config'], { cwd: work, env, stdio: 'ignore' });
if (setup.status !== 0) throw new Error('DSH Web profile provisioning failed');
if (!existsSync(profileModules)) symlinkSync(modules, profileModules, 'dir');
const profilePath = join(profileDir, 'package.json');
const profile = JSON.parse(readFileSync(profilePath, 'utf8'));
profile.dependencies['dsh-ego-browser'] = '0.15.3';
writeFileSync(profilePath, JSON.stringify(profile, null, 2) + '\n');

function modelResponse(body) {
  const messages = body.messages ?? [];
  const lastUser = messages.findLastIndex((message) => message.role === 'user' && JSON.stringify(message.content).includes('EGO_PANEL_'));
  const user = JSON.stringify(messages[lastUser]?.content ?? '');
  const rawTools = (body.tools ?? []).map((tool) => tool.function?.name).filter(Boolean);
  const route = user.includes('EGO_PANEL_START') ? '/' : user.includes('EGO_PANEL_READ') ? '/whoami' : '';
  const toolsSince = messages.slice(lastUser + 1).filter((message) => message.role === 'tool');
  const usedNames = messages.slice(lastUser + 1)
    .flatMap((message) => message.tool_calls ?? []).map((tool) => tool.function.name);
  const egoToolNames = rawTools.filter((name) => name.startsWith('ego_'));
  report.model.push({ route: route || null, toolCount: rawTools.length, egoToolCount: egoToolNames.length,
    usedNames, egoToolNames: report.model.some((call) => call.egoToolCount > 0) ? undefined : egoToolNames,
    outputFlags: toolsSince.map((message) => {
      const content = JSON.stringify(message.content);
      return { mentionsFailure: /error|timeout|failed|not running/i.test(content), authenticated: /authenticated.{0,12}true/is.test(content) };
    }),
  });
  if (route && rawTools.includes('ego_navigate') && toolsSince.length === 0) {
    return { tool: ['ego_navigate', { url: siteUrl + route }] };
  }
  if (route === '/whoami' && rawTools.includes('ego_snapshot') && toolsSince.length === 1) {
    return { tool: ['ego_snapshot', { maxChars: 1000 }] };
  }
  if (route === '/whoami' && /authenticated.{0,12}true/is.test(JSON.stringify(toolsSince.at(-1)?.content ?? ''))) {
    return { text: 'EGO_AUTHENTICATED_TRUE' };
  }
  return { text: route ? 'EGO_FIXTURE_COMPLETE' : 'Ego panel fixture' };
}

const model = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return res.writeHead(404).end();
  const parts = [];
  for await (const chunk of req) parts.push(chunk);
  const body = JSON.parse(Buffer.concat(parts));
  const answer = modelResponse(body);
  const tool = answer.tool ? { id: 'call_' + randomUUID().replaceAll('-', ''), type: 'function',
    function: { name: answer.tool[0], arguments: JSON.stringify(answer.tool[1]) } } : null;
  const modelName = 'fixture-model';
  const data = { id: 'fixture-' + randomUUID(), created: Math.floor(Date.now() / 1000), model: modelName };
  const finish = tool ? 'tool_calls' : 'stop';
  const message = tool ? { tool_calls: [tool] } : { content: answer.text };
  if (!body.stream) {
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      ...data, object: 'chat.completion', choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', ...message } }],
    }));
  }
  const delta = tool ? { tool_calls: [{ index: 0, ...tool }] } : message;
  const frame = (delta, finish_reason = null) => `data: ${JSON.stringify({
    ...data, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }],
  })}\n\n`;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end(frame({ role: 'assistant', ...delta }) + frame({}, finish) + 'data: [DONE]\n\n');
});

async function ensure(test, timeoutMs = 12_000, intervalMs = 100) {
  const start = performance.now();
  while (performance.now() - start < timeoutMs) {
    const value = await test();
    if (value) return value;
    await pause(intervalMs);
  }
  return null;
}

function pathOf(requestUrl) {
  return new URL(requestUrl, url).pathname;
}

function inspectUnauthenticated(path, method = 'GET', upgrade = false) {
  return new Promise((done) => {
    const headers = method === 'POST' ? { 'content-type': 'application/json' } : {};
    if (upgrade) Object.assign(headers, { connection: 'Upgrade', upgrade: 'websocket', origin: url,
      'sec-websocket-version': '13', 'sec-websocket-key': randomBytes(16).toString('base64') });
    const request = httpsRequest(url + path, {
      method, rejectUnauthorized: false, timeout: 3_000, headers,
    }, (res) => {
      done({ status: res.statusCode, type: res.headers['content-type']?.split(';')[0] ?? null });
      res.destroy();
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => done({ status: null, type: null }));
    request.on('upgrade', (res, socket) => { done({ status: res.statusCode, type: null }); socket.destroy(); });
    request.end(method === 'POST' ? '{}' : undefined);
  });
}

async function makeUi(browser, launch, mobile) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true, viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1,
  });
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    return target.hostname === local ? route.continue() : route.abort();
  });
  await context.addInitScript(() => {
    window.egoTrialFrames = [];
    let streamCount = 0;
    const Source = window.EventSource;
    window.EventSource = class extends Source {
      constructor(path, options) {
        super(path, options);
        if (!String(path).endsWith('/api/ego/stream')) return;
        const stream = ++streamCount;
        this.addEventListener('frame', (event) => {
          const { vw, vh, data } = JSON.parse(event.data);
          window.egoTrialFrames.push({ stream, at: performance.now(), bytes: new TextEncoder().encode(event.data).length,
            jpegBytes: Math.floor((data.replace(/=+$/, '').length * 3) / 4), width: vw, height: vh });
        });
      }
    };
  });
  const page = await context.newPage();
  const traces = { modules: [], api: new Map(), socketPaths: new Set(), errors: [] };
  page.on('response', (res) => {
    const path = pathOf(res.url());
    if (path.includes('dsh-ego-browser') || path.includes('sidebar-right')) traces.modules.push([path, res.status()]);
    if (path.startsWith('/api/ego') || path.startsWith('/ego/api') || path === '/api') {
      const key = [res.request().method(), path, res.status()].join(' ');
      traces.api.set(key, (traces.api.get(key) ?? 0) + 1);
    }
  });
  page.on('websocket', (connection) => traces.socketPaths.add(pathOf(connection.url())));
  page.on('pageerror', (error) => {
    const message = String(error).replace(/(?:https?|wss?):\/\/\S+/g, '[URL]').slice(0, 300);
    traces.errors.push(message);
  });
  await page.goto(launch, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1300);
  return { context, page, traces };
}

async function acknowledge(page) {
  const confirm = page.getByRole('button', { name: /^(继续|Continue)$/ });
  if (await confirm.isVisible()) await confirm.click({ timeout: 2000 });
}

async function send(page, text) {
  const composer = page.locator('[contenteditable=true]').filter({ visible: true }).first();
  await composer.click({ timeout: 5000 });
  await composer.fill(text, { timeout: 5000 });
  await page.getByRole('button', { name: /^(发送消息|Send message)$/ }).click({ timeout: 5000 });
}

const preview = (page) => page.locator('.dsh-ego-side-liveimg-semantic:visible').first();

async function openPanel(page) {
  if (await preview(page).isVisible()) return;
  const addTab = page.getByRole('button', { name: /^(新标签页|New tab)$/ }).first();
  const open = page.getByRole('button', { name: /^(打开右侧边栏|Open right sidebar)$/ }).first();
  if (!(await addTab.isVisible()) && await open.isVisible()) await open.click({ timeout: 3000 });
  if (await addTab.isVisible()) await addTab.click({ timeout: 3000 });
  const candidate = page.getByRole('button', { name: /^(Agent 浏览器|Agent Browser)$/ }).filter({ visible: true }).first();
  if (await candidate.isVisible()) await candidate.click({ timeout: 3000 });
}

function browserState() {
  const path = join(env.XDG_STATE_HOME, 'ego-lite-linux/browser.json');
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

async function targets() {
  const state = browserState();
  if (!state?.port) return [];
  const res = await fetch(`http://${local}:${state.port}/json/list`, { signal: AbortSignal.timeout(2000) });
  return res.json();
}

async function fixtureCdp(method, params, pathname = '/') {
  const list = await targets();
  const target = list.find((tab) => tab.type === 'page' && tab.url.startsWith(siteUrl) && new URL(tab.url).pathname === pathname);
  if (!target) return null;
  return new Promise((done) => {
    const conn = new WebSocket(target.webSocketDebuggerUrl);
    const timeout = setTimeout(() => { conn.close(); done(null); }, 1200);
    const finish = (value) => { clearTimeout(timeout); conn.close(); done(value); };
    conn.addEventListener('open', () => conn.send(JSON.stringify({ id: 1, method, params })), { once: true });
    conn.addEventListener('message', (event) => finish(JSON.parse(event.data).result ?? null), { once: true });
    conn.addEventListener('error', () => finish(null), { once: true });
  });
}

async function evaluateFixture(expression, pathname = '/') {
  const reply = await fixtureCdp('Runtime.evaluate', { expression, returnByValue: true }, pathname);
  return reply?.result?.value ?? null;
}

async function screenPoint(page, selector) {
  const position = await evaluateFixture(`(() => {
    const item = document.querySelector(${JSON.stringify(selector)});
    if (!item) return null;
    const r = item.getBoundingClientRect();
    return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight };
  })()`);
  if (!position) return null;
  return preview(page).evaluate((img, point) => {
    const rect = img.getBoundingClientRect();
    const scale = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
    const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
    return { x: rect.x + (rect.width - w) / 2 + w * point.x, y: rect.y + (rect.height - h) / 2 + h * point.y };
  }, position);
}

async function takeAction(page, events, selector, signal, input) {
  const load = captureOfLoad();
  const original = events.length;
  const point = await screenPoint(page, selector);
  if (point) await input(point);
  const observed = await ensure(() => events.slice(original).find(signal), 2000);
  return { ok: Boolean(observed), load, detail: observed?.detail ?? null };
}

async function clickFixture(page, events, selector, desired, touch = false) {
  return takeAction(page, events, selector, (entry) => entry.event === desired, (point) =>
    touch ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y));
}

async function measureFrames(page, durationMs) {
  const load = captureOfLoad();
  await page.evaluate(() => { window.egoTrialFrames.length = 0; });
  await pause(durationMs);
  const frames = await page.evaluate(() => window.egoTrialFrames);
  const totalBytes = frames.reduce((sum, item) => sum + item.bytes, 0);
  const totalJpeg = frames.reduce((sum, item) => sum + item.jpegBytes, 0);
  const streams = [...new Set(frames.map((item) => item.stream))].map((stream) => {
    const group = frames.filter((frame) => frame.stream === stream);
    return { count: group.length, fps: group.length * 1000 / durationMs,
      jsonKbitPerSecond: group.reduce((sum, item) => sum + item.bytes, 0) * 8 / durationMs };
  });
  return { load, durationMs, count: frames.length, fps: frames.length / durationMs * 1000,
    jsonBytes: totalBytes, jsonKbitPerSecond: totalBytes * 8 / durationMs, jpegBytes: totalJpeg, streams,
    viewport: frames.length ? [frames[0].width, frames[0].height] : null };
}

async function changeAddress(page, address) {
  const field = page.locator('.dsh-ego-side-address:visible').first();
  await field.click({ timeout: 2000 });
  await field.fill(address, { timeout: 2000 });
  await field.press('Enter');
  return ensure(async () => (await targets()).some((tab) => tab.url === address), 4500);
}

async function measureLatency(page, events) {
  const load = captureOfLoad();
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const sampleLoad = captureOfLoad();
    const point = await screenPoint(page, '#click');
    const target = await evaluateFixture(`(() => {
      const r = document.querySelector('#marker').getBoundingClientRect();
      return { x: (r.right - 23) / innerWidth, y: (r.bottom - 18) / innerHeight,
        on: document.querySelector('#marker').dataset.on !== 'true' };
    })()`);
    if (!point || !target) break;
    const from = events.length;
    const t0 = performance.now();
    await page.mouse.click(point.x, point.y);
    const rendered = await ensure(() => page.evaluate(({ x, y, on }) => {
      const img = [...document.querySelectorAll('.dsh-ego-side-livebuf')].find((element) => getComputedStyle(element).opacity === '1');
      if (!img?.complete || !img.naturalWidth) return false;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, Math.floor(x * img.naturalWidth), Math.floor(y * img.naturalHeight), 1, 1, 0, 0, 1, 1);
      const [red, green] = ctx.getImageData(0, 0, 1, 1).data;
      return on ? green > 90 && red < 45 : red > 130 && green < 45;
    }, target), 2000, 16);
    const elapsedMs = rendered ? Math.round(performance.now() - t0) : null;
    const confirmation = await ensure(() => events.slice(from).find((e) => e.event === 'click'), 1200);
    samples.push({ load: sampleLoad, clickReachedSite: Boolean(confirmation), colourRendered: Boolean(rendered), elapsedMs });
  }
  return { load, pollingMs: 16, samples };
}

async function desktopTests(page, fixture) {
  const events = fixture.events;
  const results = report.e7 = {};
  results.staticCast = await measureFrames(page, 3600);
  results.animatedNavigation = Boolean(await changeAddress(page, siteUrl + '/?animate'));
  if (results.animatedNavigation) {
    await pause(500);
    results.animatedCast = await measureFrames(page, 4000);
    await changeAddress(page, siteUrl + '/');
    await pause(500);
  }
  results.clickToRenderedFrame = await measureLatency(page, events);
  results.latinInput = await takeAction(page, events, '#text', (e) => e.event === 'text' && e.detail.latin, async (pos) => {
    await page.mouse.click(pos.x, pos.y);
    await page.keyboard.type('hello');
  });
  results.compositionIme = await takeAction(page, events, '#text', (e) => e.event === 'text' && e.detail.chinese, async (pos) => {
    await page.mouse.click(pos.x, pos.y);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.locator('.dsh-ego-keyboard-proxy').first().evaluate((input) => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '你好' }));
    });
  });
  results.scroll = await takeAction(page, events, '#marker', (e) => e.event === 'scroll' && e.detail > 0, async (pos) => {
    await page.mouse.move(pos.x, pos.y);
    await page.mouse.wheel(0, 460);
  });
  const scroll = await preview(page).boundingBox();
  await page.mouse.move(scroll.x + scroll.width / 2, scroll.y + scroll.height / 2);
  await page.mouse.wheel(0, -800);
  await pause(300);
  results.login = await clickFixture(page, events, '#login', 'login');
  const originalBrowserPid = browserState()?.pid;
  if (results.login.ok) {
    const load = captureOfLoad();
    await send(page, 'EGO_PANEL_READ');
    results.login.agentObserved = Boolean(await ensure(() => page.getByText('EGO_AUTHENTICATED_TRUE', { exact: true }).isVisible(), 10_000));
    results.login.sameBrowserProcess = Boolean(originalBrowserPid && browserState()?.pid === originalBrowserPid);
    results.login.followupLoad = load;
    await changeAddress(page, siteUrl + '/');
    await pause(500);
  }
}

async function nativeTests(page, fixture) {
  const results = report.e7;
  const events = fixture.events;
  for (const [id, event] of [['download', 'download'], ['popup', 'popup'],
    ['permission', 'permission-open'], ['passkey', 'passkey-open'],
    ['file', 'file-open'], ['httpAuth', 'http-auth'], ['alert', 'alert-open']]) {
    const before = events.length;
    results[id] = await clickFixture(page, events, '#' + id, event);
    if (results[id].ok) await page.screenshot({ path: join(raw, `panel-${id}.png`) });
    if (id === 'alert') {
      await page.keyboard.press('Escape');
      results[id].closedByPanel = Boolean(await ensure(() => events.slice(before).find((e) => e.event === id + '-closed'), 450));
    }
    if (id === 'passkey') await pause(2600);
    if (id === 'file' || id === 'httpAuth') await pause(300);
    if (id === 'download') {
      results.download.filePresentInScope = Boolean(await ensure(
        () => readdirSync(work, { recursive: true }).some((entry) => entry === 'fixture.txt' || entry.endsWith('/fixture.txt')), 2000));
    }
    if (id === 'popup' || id === 'httpAuth') {
      const tabs = await targets();
      const wanted = id === 'popup' ? '/new-window' : '/http-auth';
      results[id].newTarget = tabs.some((tab) => tab.url === siteUrl + wanted);
      if (id === 'popup') {
        const popupTab = page.locator('.dsh-ego-side-tab').getByText('Ego child window', { exact: true });
        if (await ensure(() => popupTab.isVisible(), 3500)) {
          results.popup.visibleInTabStrip = true;
          await popupTab.click({ timeout: 2000 });
          results.popup.frameAfterSwitch = Boolean(await ensure(async () => {
            const field = page.locator('.dsh-ego-side-address:visible').first();
            return await preview(page).isVisible() && (await field.inputValue({ timeout: 500 })) === siteUrl + wanted;
          }, 3500));
          await page.screenshot({ path: join(raw, 'panel-popup-visible.png') });
        }
        const fixtureTab = page.locator('.dsh-ego-side-tab').getByText('Ego panel fixture', { exact: true }).first();
        if (await fixtureTab.isVisible()) await fixtureTab.click({ timeout: 2000 });
      }
    }
    results[id].clickEvents = events.slice(before).map(({ event, detail }) => ({ event, detail }));
  }
}

function summarize(ui) {
  return {
    modules: ui.traces.modules, api: Object.fromEntries(ui.traces.api),
    ws: [...ui.traces.socketPaths], errors: ui.traces.errors,
  };
}

async function controls(page) {
  return page.evaluate(() => ({
    text: document.body.innerText.slice(0, 1800),
    buttons: [...document.querySelectorAll('button')].filter(el => el.offsetWidth !== 0).map((el) => ({
      label: el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '',
    })).map(({ label }) => label).filter(Boolean).slice(0, 70),
    fields: [...document.querySelectorAll('textarea,input,[contenteditable=true]')].filter(el => el.offsetWidth !== 0)
      .map((el) => [el.tagName, el.placeholder || el.getAttribute('data-placeholder') || '', el.getAttribute('role') || '']),
  }));
}

function scopedProcesses() {
  return readdirSync('/proc').filter((id) => /^\d+$/.test(id) && Number(id) !== process.pid)
    .flatMap((id) => {
      try {
        const status = readFileSync(`/proc/${id}/status`, 'utf8');
        if (/^State:\s+Z/m.test(status) || !status.includes('\nUid:\t' + process.getuid() + '\t')) return [];
        let cwd = '';
        try { cwd = readlinkSync(`/proc/${id}/cwd`); } catch {}
        const cmdline = readFileSync(`/proc/${id}/cmdline`, 'utf8').split('\0');
        const processName = status.match(/^Name:\s+(.*)$/m)?.[1];
        const ownedDsh = cwd === join(work, 'workspace') && cmdline.some((arg) => arg === patch);
        if (!ownedDsh && !['node', 'chrome', 'chrome_crashpad', 'chrome_crashpad_handler'].includes(processName)) return [];
        if (!ownedDsh && !(cwd.startsWith(work + '/') || cwd === work || cmdline.some((arg) => arg.includes(work + '/')))) return [];
        return [{ pid: +id, process: processName }];
      } catch (error) {
        if (['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code)) return [];
        throw error;
      }
    });
}

let child, browser, proxy, fixture, desktop, mobile;
try {
  fixture = await startFixture();
  proxy = await startTlsProxy(work);
  await new Promise((done) => model.listen(ports.model, local, done));
  const args = [dsh, 'web', '--patch', patch, '--no-open', '--host', local, '--port', String(ports.web),
    '--public-url', url, '--trusted-host', `${local}:${ports.proxy}`];
  child = spawn(process.execPath, args, { cwd: join(work, 'workspace'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  let startup = '', launch;
  child.stdout.on('data', (chunk) => {
    startup += chunk;
    launch ??= startup.match(/^dsh web:\s+(https:\/\/[^\s]+)\s*$/m)?.[1];
  });
  const startupErrors = new Set();
  child.stderr.on('data', (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (/failed|error|unresolved/i.test(line)) startupErrors.add(line.replace(/(?:https?|wss?):\/\/\S+/g, '[URL]').slice(0, 200));
    }
  });
  await ensure(() => launch || (child.exitCode !== null && 'failed'), 20_000);
  report.dshStarted = Boolean(launch);
  report.startupErrors = [...startupErrors].slice(0, 12);
  if (!launch) throw new Error('DSH emitted no authenticated launch URL');
  report.unauthenticated = Object.fromEntries(await Promise.all([
    ['/', 'GET'], ['/api', 'POST'], ['/api/ego/health', 'GET'], ['/api/ego/spaces', 'GET'],
    ['/api/ego/stream', 'GET'], ['/ego/api/get', 'POST'],
  ].map(async ([path, method]) => [path, await inspectUnauthenticated(path, method)])));
  report.unauthenticated['WS /api/remote.mux'] = await inspectUnauthenticated('/api/remote.mux', 'GET', true);
  browser = await playwright.chromium.launch({
    executablePath: chrome, headless: true, env,
    args: ['--no-sandbox', '--disable-background-networking', '--proxy-server=http://127.0.0.1:1'],
  });
  desktop = await makeUi(browser, launch, false);
  const page = desktop.page;
  report.initial = await controls(page);
  await page.screenshot({ path: join(raw, 'panel-dsh-web.png') });
  await acknowledge(page);
  await pause(500);
  report.preSend = await controls(page);
  await send(page, 'EGO_PANEL_START');
  report.didNavigate = Boolean(await ensure(() => report.model.some((request) => request.usedNames.includes('ego_navigate')), 32_000));
  report.postSend = await controls(page);
  await page.screenshot({ path: join(raw, 'panel-fake-session.png') });
  if (report.didNavigate) {
    await openPanel(page);
    report.panelLoaded = Boolean(await ensure(() => preview(page).isVisible(), 8000));
    report.postPanel = await controls(page);
    await page.screenshot({ path: join(raw, 'panel-sidebar.png') });
    if (report.panelLoaded && !process.argv.includes('--discover')) {
      await desktopTests(page, fixture);
      const sessionPath = new URL(page.url()).pathname;
      mobile = await makeUi(browser, launch, true);
      await acknowledge(mobile.page);
      if (sessionPath !== '/') await mobile.page.goto(url + sessionPath, { waitUntil: 'domcontentloaded' });
      await pause(1500);
      await openPanel(mobile.page);
      const load = captureOfLoad();
      report.e8 = { viewport: [390, 844], load, panelVisible: Boolean(await ensure(() => preview(mobile.page).isVisible(), 4500)) };
      if (report.e8.panelVisible) {
        report.e8.framing = await measureFrames(mobile.page, 3300);
        report.e8.touch = await clickFixture(mobile.page, fixture.events, '#click', 'click', true);
      }
      report.e8.controls = await controls(mobile.page);
      await mobile.page.screenshot({ path: join(raw, 'panel-mobile.png') });
      await mobile.context.close();
      await nativeTests(page, fixture);
    }
  }
} finally {
  if (desktop) report.desktop = summarize(desktop);
  if (mobile) report.mobile = summarize(mobile);
  if (proxy) report.proxy = Object.fromEntries(proxy.requests);
  if (fixture) report.fixture = fixture.events;
  report.beforeStop = scopedProcesses();
  await browser?.close();
  child?.kill('SIGTERM');
  await ensure(() => !child || child.exitCode !== null || child.signalCode !== null, 3500);
  spawnSync(process.execPath, [runtime, '--stop'], { cwd: work, env, stdio: 'ignore', timeout: 5000 });
  const remaining = scopedProcesses();
  for (const { pid } of remaining) process.kill(pid, 'SIGTERM');
  await ensure(() => !scopedProcesses().length, 3500);
  const lingering = scopedProcesses();
  for (const { pid } of lingering) process.kill(pid, 'SIGKILL');
  await pause(200);
  report.afterStop = scopedProcesses();
  report.loadEnd = captureOfLoad();
  model.closeAllConnections();
  model.close();
  proxy?.server.closeAllConnections();
  proxy?.server.close();
  fixture?.server.closeAllConnections();
  fixture?.server.close();
  writeFileSync(join(raw, 'panel.json'), JSON.stringify(report, null, 2) + '\n');
}
