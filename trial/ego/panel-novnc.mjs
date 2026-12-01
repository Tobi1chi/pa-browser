import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { local, ports, startFixture } from '../panel-fixture.mjs';

const cwd = process.cwd();
const trial = resolve(cwd, '../../../trial');
const chromeDir = join(trial, 'deps/chrome/chrome-linux64');
const chromeExe = join(chromeDir, 'chrome');
const x11 = join(trial, 'deps/x11');
const frontend = join(cwd, 'node_modules/@novnc/novnc');
const playwright = createRequire(join(trial, 'deps/baseline/package.json'))('playwright-core');
const { WebSocketServer } = createRequire(resolve(cwd, '../../host/package.json'))('ws');
const output = resolve(cwd, '../raw');
const scope = mkdtempSync(join(cwd, 'run-'));
const socketDir = join(scope, 'x11');
const authority = join(scope, 'authority');
const display = ':9487';
const desktopSize = { width: 1280, height: 900 };
const captureLoad = () => readFileSync('/proc/loadavg', 'utf8').trim();
const testPorts = { site: 48704, rfb: 48705, viewer: 48706, cdp: 48707 };
const viewerBase = `http://${local}:${testPorts.viewer}`;
const fixtureBase = `http://localhost:${testPorts.site}`;
ports.site = testPorts.site;

for (const dir of [output, socketDir, join(scope, 'tmp'), join(scope, 'home'), join(scope, 'cache'), join(scope, 'config'), join(scope, 'downloads')]) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
}
chmodSync(socketDir, 0o1777);
const field = (value) => {
  const content = Buffer.from(value);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(content.length);
  return Buffer.concat([length, content]);
};
writeFileSync(authority, Buffer.concat([
  Buffer.from([255, 255]), field(''), field(display.slice(1)), field('MIT-MAGIC-COOKIE-1'), field(randomBytes(16)),
]), { mode: 0o600 });
const chosenFile = join(scope, 'home/fixture-upload.txt');
writeFileSync(chosenFile, 'Synthetic file chooser target\n');

const env = { PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: join(scope, 'home'),
  XDG_CACHE_HOME: join(scope, 'cache'), XDG_CONFIG_HOME: join(scope, 'config'), TMPDIR: join(scope, 'tmp'),
  DISPLAY: display, XAUTHORITY: authority, LD_LIBRARY_PATH: join(x11, 'usr/lib/x86_64-linux-gnu') };
const mounts = [
  '--die-with-parent', '--unshare-user', '--unshare-pid', '--as-pid-1',
  '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '--symlink', 'usr/bin', '/bin',
  '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/dev/shm', '--tmpfs', '/tmp', '--setenv', 'TMPDIR', '/tmp',
  '--ro-bind', x11, x11, '--ro-bind', chromeDir, chromeDir, '--bind', scope, scope,
  '--bind', socketDir, '/tmp/.X11-unix', '--chdir', scope,
];
for (const path of ['/etc/ld.so.cache', '/etc/fonts', '/etc/passwd', '/etc/group', '/etc/hosts', '/etc/nsswitch.conf',
  '/etc/resolv.conf', '/etc/ssl', '/etc/localtime', '/var/cache/fontconfig']) {
  if (existsSync(path)) mounts.push('--ro-bind', path, path);
}

const report = { date: '2026-11-29', host: 'ubuntu-rx7800xt', loadStart: captureLoad(), tests: {},
  sources: { frontend: 'https://registry.npmjs.org/@novnc/novnc/1.7.0', api: 'https://novnc.com/noVNC/docs/API.html',
    vnc: 'https://manpages.ubuntu.com/manpages/resolute/man1/x11vnc.1.html',
    chrome: 'https://googlechromelabs.github.io/chrome-for-testing/' },
  ports: testPorts, noVNC: '1.7.0', desktopSize, display };
const children = [];
const errors = {};
function launch(name, executable, args) {
  const child = spawn('bwrap', [...mounts, executable, ...args],
    { cwd: scope, env, stdio: ['ignore', 'ignore', 'pipe'] });
  children.push(child);
  child.stderr.on('data', (chunk) => { errors[name] = ((errors[name] ?? '') + chunk).slice(-1800); });
  return child;
}

async function checkUntil(probe, deadline = 3500, interval = 60) {
  const t = performance.now();
  while (performance.now() - t < deadline) {
    const value = await probe();
    if (value) return value;
    await pause(interval);
  }
  return null;
}

const viewerHtml = `<!doctype html><html lang="en"><meta charset="utf-8"><title>noVNC fixture</title>
<style>html,body,#screen{width:100%;height:100%;margin:0}body{background:#282828}</style>
<div id="screen"></div><script type="module">
import RFB from '/assets/core/rfb.js';
const socket = new WebSocket(new URL('/rfb', location.href.replace(/^http/, 'ws')), ['binary']);
const client = new RFB(document.getElementById('screen'), socket);
client.scaleViewport = true;
window.rfb = client;
client.addEventListener('connect', () => document.body.dataset.connected = 'true');
client.addEventListener('disconnect', e => document.body.dataset.disconnect = String(e.detail.clean));
client.addEventListener('securityfailure', () => document.body.dataset.failed = 'true');
</script>`;
const sockets = new Set();
const wire = { downstreamBytes: 0, upstreamBytes: 0, connections: 0 };
const gateway = createServer((req, res) => {
  const path = new URL(req.url, viewerBase).pathname;
  if (path === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(viewerHtml);
  const asset = resolve(frontend, path.replace(/^\/assets\//, ''));
  if (!path.startsWith('/assets/') || !asset.startsWith(frontend + '/') || !existsSync(asset)) return res.writeHead(404).end();
  const type = extname(asset) === '.js' ? 'text/javascript' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': type }).end(readFileSync(asset));
});
const ws = new WebSocketServer({ noServer: true, perMessageDeflate: false });
gateway.on('upgrade', (req, socket, head) => {
  if (req.url !== '/rfb' || req.headers.origin !== viewerBase) return socket.destroy();
  ws.handleUpgrade(req, socket, head, (client) => {
    const upstream = connect(testPorts.rfb, local);
    sockets.add(upstream);
    wire.connections++;
    client.on('message', (chunk) => {
      wire.upstreamBytes += chunk.length;
      upstream.write(chunk);
    });
    upstream.on('data', (chunk) => {
      wire.downstreamBytes += chunk.length;
      if (client.readyState === 1) client.send(chunk, { binary: true });
    });
    upstream.on('error', () => client.close());
    upstream.on('close', () => { sockets.delete(upstream); client.close(); });
    client.on('close', () => upstream.destroy());
    client.on('error', () => upstream.destroy());
  });
});
async function listing() {
  try {
    const res = await fetch(`http://${local}:${testPorts.cdp}/json/list`, { signal: AbortSignal.timeout(800) });
    return res.ok ? res.json() : [];
  } catch { return []; }
}

function evaluate(tab, expression) {
  return new Promise((done) => {
    const socket = new WebSocket(tab.webSocketDebuggerUrl);
    const timer = setTimeout(() => { socket.close(); done(null); }, 1500);
    function finish(value) { clearTimeout(timer); socket.close(); done(value); }
    socket.addEventListener('open', () => socket.send(JSON.stringify({
      id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true },
    })), { once: true });
    socket.addEventListener('message', (event) => finish(JSON.parse(event.data).result?.result?.value ?? null), { once: true });
    socket.addEventListener('error', () => finish(null), { once: true });
  });
}

function listeners() {
  const target = new RegExp(':(?:' + Object.values(testPorts).join('|') + ')\\s');
  return String(spawnSync('ss', ['-ltn'], { encoding: 'utf8' }).stdout).split('\n').filter((line) => target.test(line)).map((line) => line.trim());
}

function ownedScopeProcesses() {
  return readdirSync('/proc').filter((id) => /^\d+$/.test(id)).flatMap((id) => {
    try {
      const base = '/proc/' + id;
      const state = readFileSync(base + '/status', 'utf8');
      if (/^State:\s+Z/m.test(state) || !state.includes('\nUid:\t' + process.getuid() + '\t')) return [];
      const path = readlinkSync(base + '/cwd');
      if (path !== scope && !path.startsWith(scope + '/')) return [];
      return [{ pid: +id, name: readFileSync(base + '/comm', 'utf8').trim() }];
    } catch (error) {
      if (['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code)) return [];
      throw error;
    }
  });
}

let viewer, fixture;
try {
  fixture = await startFixture();
  await new Promise((done) => gateway.listen(testPorts.viewer, local, done));
  launch('xvfb', join(x11, 'usr/bin/Xvfb'), [display, '-screen', '0', '1280x900x24', '-nolisten', 'tcp',
    '-auth', authority, '-fp', 'built-ins']);
  const xReady = await checkUntil(() => existsSync(join(socketDir, 'X' + display.slice(1))));
  if (!xReady) throw new Error('Xvfb socket unavailable');
  launch('x11vnc', join(x11, 'usr/bin/x11vnc'), ['-norc', '-display', display, '-auth', authority, '-localhost',
    '-listen', local, '-no6', '-rfbport', String(testPorts.rfb), '-nopw', '-forever', '-shared', '-noxdamage', '-noshm', '-wait', '20']);
  const prefs = join(scope, 'agent-profile/Default');
  mkdirSync(prefs, { recursive: true });
  writeFileSync(join(prefs, 'Preferences'), JSON.stringify({ download: { default_directory: join(scope, 'downloads') } }));
  const headed = launch('chrome', chromeExe, ['--no-sandbox', '--ozone-platform=x11', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--proxy-server=http://127.0.0.1:1', '--metrics-recording-only', '--disable-crash-reporter',
    '--user-data-dir=' + join(scope, 'agent-profile'), '--window-position=0,0', '--window-size=1280,900',
    '--remote-debugging-address=' + local, '--remote-debugging-port=' + testPorts.cdp, fixtureBase + '/']);
  const tab = await checkUntil(async () => (await listing()).find((item) => item.url === fixtureBase + '/'), 12_000);
  if (!tab) throw new Error('Headed Chrome fixture unavailable');
  if (!(await checkUntil(() => listeners().some((line) => line.includes(':' + testPorts.rfb))))) throw new Error('x11vnc is not listening');
  const { DISPLAY, XAUTHORITY, LD_LIBRARY_PATH, ...headlessEnv } = env;
  viewer = await playwright.chromium.launch({ executablePath: chromeExe, headless: true, env: headlessEnv,
    args: ['--no-sandbox', '--disable-background-networking', '--proxy-server=http://127.0.0.1:1'] });
  const context = await viewer.newContext({ viewport: desktopSize });
  await context.route('**/*', (route) => new URL(route.request().url()).hostname === local ? route.continue() : route.abort());
  const page = await context.newPage();
  report.clientErrors = [];
  page.on('pageerror', (error) => report.clientErrors.push(error.message));
  await page.goto(viewerBase);
  await page.waitForSelector('body[data-connected=true]', { timeout: 8000 });
  const canvas = page.locator('#screen canvas');
  await canvas.waitFor();
  const screenshot = (name) => canvas.screenshot({ path: join(output, 'panel-novnc-' + name + '.png'), timeout: 3500 });
  const box = () => canvas.boundingBox();
  async function fixturePoint(selector) {
    const point = await evaluate(tab, `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      const r = element.getBoundingClientRect();
      return [screenX + r.left + r.width / 2 + (outerWidth - innerWidth) / 2,
              screenY + r.top + r.height / 2 + outerHeight - innerHeight];
    })()`);
    if (!point) throw new Error('Could not read fixture point ' + selector);
    const bounds = await box();
    return [bounds.x + point[0] * bounds.width / desktopSize.width, bounds.y + point[1] * bounds.height / desktopSize.height];
  }
  const { events } = fixture;
  const event = (name, from = 0) => events.slice(from).find((entry) => entry.event === name);
  async function control(selector, expected, next) {
    const start = events.length;
    const result = report.tests[expected] = { load: captureLoad() };
    const point = await fixturePoint(selector);
    await page.mouse.click(...point);
    if (next) await next(point);
    result.received = Boolean(await checkUntil(() => event(expected, start), 1200));
    return result;
  }
  report.firstFrame = { load: captureLoad(), browser: await evaluate(tab, 'navigator.userAgent.split("Chrome/")[1]?.split(" ")[0]'),
    bridgeData: wire.downstreamBytes, dimensions: await canvas.evaluate((element) => [element.width, element.height]) };
  report.listeners = listeners();
  await screenshot('desktop');
  await control('#click', 'click');
  const latin = await control('#text', 'text', () => page.keyboard.type('hello'));
  latin.exact = Boolean(events.some((entry) => entry.event === 'text' && entry.detail.latin));
  const chineseStart = events.length;
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.evaluate(() => {
    for (const key of '你好') window.rfb.sendKey(0x01000000 | key.codePointAt(0));
  });
  report.tests.chineseKeysym = { load: captureLoad(), exact: Boolean(await checkUntil(
    () => events.slice(chineseStart).some((entry) => entry.event === 'text' && entry.detail.chinese), 700)) };
  const scrollAt = await fixturePoint('#marker');
  const scrollStart = events.length;
  await page.mouse.move(...scrollAt);
  await page.mouse.wheel(0, 410);
  report.tests.scroll = { load: captureLoad(), detail: (await checkUntil(() => event('scroll', scrollStart), 1500))?.detail ?? null };
  await page.mouse.wheel(0, -900);
  await pause(250);
  const logged = await control('#login', 'login');
  logged.sameTargetReadback = Boolean(await evaluate(tab, `fetch('/whoami').then(r=>r.json()).then(r=>r.authenticated)`));
  logged.sameOwnedProcess = headed.exitCode === null;

  const beforeAlert = events.length;
  const alert = await control('#alert', 'alert-open');
  await pause(220);
  await screenshot('alert');
  await page.keyboard.press('Enter');
  alert.dismissed = Boolean(await checkUntil(() => event('alert-closed', beforeAlert), 2200));
  if (!alert.dismissed) throw new Error('noVNC did not dismiss native alert');

  const beforeConfirm = events.length;
  const confirm = await control('#confirm', 'confirm-open');
  await pause(220);
  await screenshot('confirm');
  await page.keyboard.press('Escape');
  const confirmEvent = await checkUntil(() => event('confirm-closed', beforeConfirm), 1600);
  confirm.dismissed = Boolean(confirmEvent);
  confirm.accepted = confirmEvent?.detail ?? null;

  const permission = await control('#permission', 'permission-open');
  await pause(220);
  await page.mouse.click(196, 62);
  await pause(220);
  await screenshot('permission');
  await page.keyboard.press('Escape');
  permission.result = (await checkUntil(() => event('permission-result'), 1200))?.detail ?? null;
  const passkey = await control('#passkey', 'passkey-open');
  await pause(450);
  await screenshot('passkey');
  passkey.result = (await checkUntil(() => event('passkey-result'), 2750))?.detail ?? null;

  const download = await control('#download', 'download');
  download.completed = Boolean(await checkUntil(() => existsSync(join(scope, 'downloads/fixture.txt')), 2200));
  await page.keyboard.press('Control+j');
  await pause(500);
  await screenshot('downloads');
  const downloadTab = (await listing()).find((item) => item.url === 'chrome://downloads/');
  download.chromeUi = Boolean(downloadTab);
  if (downloadTab) await page.keyboard.press('Control+w');
  await pause(220);

  const popup = await control('#popup', 'popup');
  const childTab = await checkUntil(async () => (await listing()).find((item) => item.url === fixtureBase + '/new-window'), 1800);
  popup.newTarget = Boolean(childTab);
  await pause(250);
  await screenshot('popup');
  if (childTab) {
    await page.mouse.click(165, 155);
    await page.keyboard.press('Control+w');
  }
  await pause(220);

  const auth = await control('#httpAuth', 'http-auth');
  auth.httpStatus = (await checkUntil(() => event('http-auth-response'), 1200))?.detail ?? null;
  await pause(350);
  await screenshot('http-auth');
  await page.keyboard.press('Escape');
  const afterAuth = await listing();
  auth.tabObserved = afterAuth.some((item) => item.url === fixtureBase + '/http-auth');
  if (auth.tabObserved) await page.keyboard.press('Control+w');
  await pause(220);

  const file = await control('#file', 'file-open');
  await pause(500);
  await screenshot('file');
  await page.mouse.dblclick(246, 89);
  file.selected = (await checkUntil(() => event('file-selected'), 1500))?.detail ?? 0;
  if (!file.selected) {
    await page.mouse.click(1075, 799);
    file.selected = (await checkUntil(() => event('file-selected'), 1000))?.detail ?? 0;
  }
  if (!file.selected) await page.mouse.click(986, 799);
  report.inputTransport = { browserSockets: wire.connections, sentRfbBytes: wire.upstreamBytes, receivedRfbBytes: wire.downstreamBytes };
} finally {
  await viewer?.close();
  for (const client of ws.clients) client.terminate();
  for (const socket of sockets) socket.destroy();
  ws.close();
  gateway.closeAllConnections();
  gateway.close();
  fixture?.server.closeAllConnections();
  fixture?.server.close();
  report.beforeCleanup = children.map(({ pid, exitCode, signalCode }) => ({ pid, exitCode, signalCode }));
  report.ownedBeforeCleanup = ownedScopeProcesses();
  for (const child of children.toReversed()) child.kill('SIGTERM');
  for (const { pid } of ownedScopeProcesses()) {
    try { process.kill(pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
  await checkUntil(() => children.every((child) => child.exitCode !== null || child.signalCode), 1500);
  for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  for (const { pid } of ownedScopeProcesses()) {
    try { process.kill(pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  }
  await pause(150);
  report.afterCleanup = { liveOwnedParentPids: children.map((child) => child.pid).filter((pid) => pid && existsSync('/proc/' + pid)),
    remainingInScope: ownedScopeProcesses(), listeners: listeners() };
  report.events = fixture?.events;
  report.loadEnd = captureLoad();
  report.errors = Object.fromEntries(Object.entries(errors).map(([name, value]) => [
    name, value.replace(/(?:https?|wss?):\/\/\S+/g, '[URL]'),
  ]));
  writeFileSync(join(output, 'panel-novnc.json'), JSON.stringify(report, null, 2) + '\n');
}
