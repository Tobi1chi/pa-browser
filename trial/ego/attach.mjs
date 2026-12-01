import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { local, ports as fixturePorts, startFixture } from '../panel/panel-fixture.mjs';

const scope = process.cwd();
const host = resolve(scope, '../host');
const trial = resolve(scope, '../../trial');
const raw = join(scope, 'raw');
const work = mkdtempSync(join(scope, 'e10-'));
const runtimeState = join(work, 'runtime-state');
const externalProfile = join(scope, 'external-cft-profile');
const workspace = join(work, 'workspace');
const chrome = join(trial, 'deps/chrome/chrome-linux64/chrome');
const x11 = join(trial, 'deps/x11/usr');
const dsh = join(host, 'node_modules/@deepseek-ai/dsh/lib/bin.js');
const plugin = join(host, 'node_modules/dsh-ego-browser');
const worker = join(plugin, 'bin/ego-cast-worker.mjs');
const runtime = join(plugin, 'runtime/ego-linux/bin/ego-browser.mjs');
const { WebSocket, WebSocketServer } = createRequire(join(host, 'package.json'))('ws');
const { chromium } = createRequire(join(trial, 'deps/baseline/package.json'))('playwright-core');

const ports = { site: 48770, web: 48771, model: 48772, chrome: 48773, proxy: 48774, webProxy: 48775 };
const site = `http://${local}:${ports.site}`;
const web = `https://${local}:${ports.webProxy}`;
const cdpHttp = `http://${local}:${ports.chrome}`;
const display = ':9470';
fixturePorts.site = ports.site;
fixturePorts.web = ports.web;
fixturePorts.proxy = ports.webProxy;

for (const dir of [raw, workspace, externalProfile, '/tmp/.X11-unix', runtimeState, join(work, 'dsh'), join(work, 'home'), join(work, 'tmp')]) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
}
chmodSync('/tmp/.X11-unix', 0o1777);

const reports = {};
const recorded = new Map();
const modelResults = [];
const requests = [];
const errors = {};
const children = new Set();
const sockets = new Set();
const stages = [];
let phase = 'bootstrap';
const load = () => readFileSync('/proc/loadavg', 'utf8').trim();
const sanitise = (input) => String(input).replace(/(?:https?|wss?):\/\/[^\s"'\`]+/g, '[URL]').slice(0, 900);
const env = {
  PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: join(work, 'home'), TMPDIR: join(work, 'tmp'),
  XDG_RUNTIME_DIR: join(work, 'tmp'), DISPLAY: display, LD_LIBRARY_PATH: join(x11, 'lib/x86_64-linux-gnu'),
  XDG_DATA_HOME: join(work, 'xdg-data'), XDG_STATE_HOME: join(work, 'xdg-state'),
  XDG_CACHE_HOME: join(work, 'xdg-cache'), XDG_CONFIG_HOME: join(work, 'xdg-config'),
  DSH_HOME: join(work, 'dsh'), DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'OFF',
  DSH_PERMISSION_MODE: 'danger-full-access', EGO_E10_FIXTURE: randomUUID(),
  EGO_LINUX_HEADLESS: '0', EGO_LINUX_STATE_DIR: runtimeState,
};

const begin = (name) => {
  phase = name;
  stages.push({ name, load: load() });
  console.log(`E10 stage ${name}`);
};
const args = [
  '--no-sandbox', '--ozone-platform=x11', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-crash-reporter', '--metrics-recording-only',
  '--proxy-server=http://127.0.0.1:1', '--window-size=1280,900',
  '--user-data-dir=' + externalProfile, '--remote-debugging-address=' + local,
  '--remote-debugging-port=' + ports.chrome, site + '/sibling',
];

function launch(name, file, argv, processEnv = env) {
  const child = spawn(file, argv, { cwd: workspace, env: processEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  child.stderr.on('data', (chunk) => {
    if (name !== 'dsh') return;
    const summary = sanitise(chunk);
    if (/error|failed/i.test(summary)) errors[name] = ((errors[name] ?? '') + summary).slice(-1100);
  });
  child.stdout.resume();
  return child;
}

function exited(child) {
  return !child || child.exitCode !== null || child.signalCode !== null;
}
async function until(check, limit = 7000, interval = 80) {
  const deadline = Date.now() + limit;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await pause(interval);
  }
  return null;
}
async function stop(child) {
  if (exited(child)) return;
  child.kill('SIGTERM');
  if (!(await until(() => exited(child), 3800))) {
    child.kill('SIGKILL');
    await until(() => exited(child), 1500);
  }
}
async function json(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(900) });
    if (response.ok) return await response.json();
  } catch {}
  return null;
}
function listen(server, port) {
  return new Promise((done, failed) => {
    server.once('error', failed);
    server.listen(port, local, done);
  });
}

async function startWebProxy() {
  const keyPath = join(work, 'tls-key.pem');
  const certPath = join(work, 'tls-cert.pem');
  const result = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-days', '1', '-keyout', keyPath, '-out', certPath],
    { stdio: 'ignore' });
  if (result.status !== 0) throw new Error('Local TLS fixture setup failed');
  const requestOptions = (req) => ({ host: local, port: ports.web, path: req.url, method: req.method,
    headers: { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host } });
  const connections = new Set();
  const states = new Map();
  const record = (req, status) => {
    const path = new URL(req.url, web).pathname;
    const key = `${req.method} ${path} ${status}`;
    states.set(key, (states.get(key) ?? 0) + 1);
  };
  const proxy = createTlsServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (req, res) => {
    const upstream = httpRequest(requestOptions(req), (reply) => {
      record(req, reply.statusCode);
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  proxy.on('upgrade', (req, client, head) => {
    connections.add(client);
    const upstream = httpRequest(requestOptions(req));
    client.on('error', () => upstream.destroy());
    client.on('close', () => { connections.delete(client); upstream.destroy(); });
    upstream.on('upgrade', (reply, server, pending) => {
      record(req, reply.statusCode);
      connections.add(server);
      client.on('close', () => server.destroy());
      server.on('error', () => client.destroy());
      server.on('close', () => { connections.delete(server); client.destroy(); });
      const headers = reply.rawHeaders.flatMap((value, index, all) => index % 2 === 0 ? [value + ': ' + all[index + 1]] : []);
      client.write('HTTP/1.1 101 Switching Protocols\r\n' + headers.join('\r\n') + '\r\n\r\n');
      if (pending.length) client.write(pending);
      if (head.length) server.write(head);
      client.pipe(server).pipe(client);
    });
    upstream.on('response', (reply) => {
      record(req, reply.statusCode);
      reply.resume();
      client.end('HTTP/1.1 ' + reply.statusCode + ' ' + reply.statusMessage + '\r\nConnection: close\r\n\r\n');
    });
    upstream.on('error', () => client.destroy());
    upstream.end();
  });
  await listen(proxy, ports.webProxy);
  return { server: proxy, requests: states, closeSockets: () => connections.forEach((socket) => socket.destroy()) };
}

function connectProxy(remoteAddress) {
  const routes = createServer((_req, res) => res.writeHead(404).end());
  const websocket = new WebSocketServer({ server: routes, perMessageDeflate: false });
  websocket.on('connection', (incoming) => {
    const upstream = new WebSocket(remoteAddress);
    sockets.add(incoming);
    sockets.add(upstream);
    const queued = [];
    const close = () => {
      sockets.delete(incoming);
      sockets.delete(upstream);
      incoming.terminate();
      upstream.terminate();
    };
    incoming.on('error', close);
    upstream.on('error', close);
    incoming.on('close', close);
    upstream.on('close', close);
    upstream.on('open', () => {
      for (const [payload, binary] of queued) upstream.send(payload, { binary });
      queued.length = 0;
    });
    incoming.on('message', (payload, binary) => {
      const { method, id } = JSON.parse(String(payload));
      if (typeof method === 'string') {
        const key = phase + ' ' + method;
        const stat = recorded.get(key) ?? { phase, method, count: 0, blocked: 0 };
        stat.count++;
        recorded.set(key, stat);
        // Browser/page script/identity overrides are observed as method names and kept off
        // on the synthetic-browser path. Legitimate viewport and focus calls still execute.
        if (/^(Page\.addScriptToEvaluateOnNewDocument|Network\.setUserAgentOverride|Emulation\.setUserAgentOverride)$/.test(method)) {
          stat.blocked++;
          incoming.send(JSON.stringify({ id, error: { code: -32601, message: 'Disabled by the fixture audit proxy' } }));
          return;
        }
      }
      if (upstream.readyState === WebSocket.OPEN) upstream.send(payload, { binary });
      else if (upstream.readyState === WebSocket.CONNECTING) queued.push([payload, binary]);
    });
    upstream.on('message', (payload, binary) => {
      if (incoming.readyState === WebSocket.OPEN) incoming.send(payload, { binary });
    });
  });
  return routes;
}

async function cdp(address, method, params = {}) {
  const socket = new WebSocket(address);
  try {
    await new Promise((done, failed) => { socket.once('open', done); socket.once('error', failed); });
    return await new Promise((done, failed) => {
      const timer = setTimeout(() => failed(new Error('Local CDP request timed out')), 2200);
      socket.on('message', (payload) => {
        const value = JSON.parse(String(payload));
        if (value.id !== 1) return;
        clearTimeout(timer);
        if (value.error) failed(new Error('Local CDP returned an error'));
        else done(value.result);
      });
      socket.send(JSON.stringify({ id: 1, method, params }));
    });
  } finally {
    socket.terminate();
  }
}
const pageTargets = async () => (await json(cdpHttp + '/json/list') ?? [])
  .filter((target) => target.type === 'page');
const targetFor = async (path) => (await pageTargets())
  .find((target) => target.url === site + path);

async function evaluateTarget(path, expression) {
  const target = await targetFor(path);
  if (!target) return null;
  const outcome = await cdp(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression, returnByValue: true });
  return outcome.result.value;
}

const prompts = {
  E10_START: [['ego_navigate', { url: site + '/one' }], ['ego_snapshot', { maxChars: 1200 }]],
  E10_TABS: [['ego_tabs', { action: 'open', url: site + '/two' }], ['ego_tabs', { action: 'list' }]],
  E10_READ: [['ego_navigate', { url: site + '/whoami' }], ['ego_snapshot', { maxChars: 1000 }]],
  E10_RESTART: [['ego_navigate', { url: site + '/after-restart' }], ['ego_snapshot', { maxChars: 1200 }]],
};
const fakeModel = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return res.writeHead(404).end();
  const parts = [];
  for await (const chunk of req) parts.push(chunk);
  const body = JSON.parse(Buffer.concat(parts));
  const messages = body.messages ?? [];
  const marker = messages.findLastIndex((item) => item.role === 'user' && /E10_[A-Z]+/.test(JSON.stringify(item.content)));
  const task = marker === -1 ? '' : JSON.stringify(messages[marker].content).match(/E10_[A-Z]+/)?.[0];
  const returns = messages.slice(marker + 1).filter((item) => item.role === 'tool');
  const available = new Set((body.tools ?? []).map((tool) => tool.function?.name));
  const step = prompts[task]?.[returns.length];
  const last = JSON.stringify(returns.at(-1)?.content ?? '');
  if (available.has('ego_navigate') && task) modelResults.push({
    task, completed: returns.length, next: step?.[0] ?? null, authenticated: /authenticated.{0,12}true/is.test(last),
    fixtureVisible: /Ego panel fixture/i.test(last), failed: /timeout|failed|unknown action|not running/i.test(last),
  });
  const action = step && available.has(step[0]);
  const toolCall = action ? { id: 'call_' + randomUUID().replaceAll('-', ''), type: 'function',
    function: { name: step[0], arguments: JSON.stringify(step[1]) } } : null;
  const finish_reason = action ? 'tool_calls' : 'stop';
  const data = { id: 'fixture-' + randomUUID(), created: Math.floor(Date.now() / 1000), model: 'fixture-model' };
  const message = toolCall
    ? { tool_calls: [toolCall] }
    : { content: task === 'E10_READ' && /authenticated.{0,12}true/is.test(last) ? 'E10_AUTHENTICATED' : 'E10_DONE' };
  if (!body.stream) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
    ...data, object: 'chat.completion', choices: [{ index: 0, finish_reason, message: { role: 'assistant', ...message } }],
  }));
  const frame = (delta, finish_reason = null) => 'data: ' + JSON.stringify({
    ...data, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }],
  }) + '\n\n';
  const delta = toolCall ? { tool_calls: [{ index: 0, ...toolCall }] } : message;
  res.writeHead(200, { 'content-type': 'text/event-stream' }).end(frame({ role: 'assistant', ...delta }) + frame({}, finish_reason) + 'data: [DONE]\n\n');
});

const patch = join(work, 'patch.yml');
function setupDsh() {
  const configured = spawnSync(process.execPath, [dsh, 'web', '--dump-default-config'], { cwd: workspace, env, stdio: 'ignore' });
  if (configured.status !== 0) throw new Error('DSH Web profile setup failed');
  const profileRoot = join(env.DSH_HOME, 'profiles/web');
  symlinkSync(join(host, 'node_modules'), join(profileRoot, 'node_modules'), 'dir');
  const profileFile = join(profileRoot, 'package.json');
  const profile = JSON.parse(readFileSync(profileFile, 'utf8'));
  profile.dependencies['dsh-ego-browser'] = '0.15.3';
  writeFileSync(profileFile, JSON.stringify(profile, null, 2) + '\n');
  writeFileSync(patch, JSON.stringify([
    { id: 'llm-pi-ai', config: { providers: { fixture: {
      api: 'openai-completions', apiKeyEnv: 'EGO_E10_FIXTURE', baseURL: `http://${local}:${ports.model}/v1`,
      models: [{ id: 'fixture-model', contextWindow: 65536, maxTokens: 4096 }],
    } } } },
    { id: 'agent-default-model', config: { provider: 'fixture', model: 'fixture-model' } },
    { id: 'workspace-controller', config: { documentsDirectory: workspace } },
    { insert: [{ id: 'ego-browser', name: 'dsh-ego-browser', config: { captureBackend: 'cdp', idleTimeoutMin: 0 } }] },
  ]));
}
async function launchDsh() {
  const child = launch('dsh', process.execPath, [dsh, 'web', '--patch', patch, '--no-open',
    '--host', local, '--port', String(ports.web), '--public-url', web, '--trusted-host', `${local}:${ports.webProxy}`]);
  let buffer = '', signedUrl;
  child.stdout.on('data', (chunk) => {
    buffer = (buffer + chunk).slice(-2200);
    signedUrl ??= buffer.match(/^dsh web:\s+(https:\/\/[^\s]+)\s*$/m)?.[1];
  });
  await until(() => signedUrl || exited(child), 16_000);
  if (!signedUrl) throw new Error('DSH did not start its local Web UI');
  return { child, signedUrl };
}
async function pageFor(viewer, signedUrl) {
  const context = await viewer.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 950 } });
  await context.route('**/*', (route) => new URL(route.request().url()).hostname === local ? route.continue() : route.abort());
  const page = await context.newPage();
  page.on('response', async (response) => {
    const path = new URL(response.url()).pathname;
    if (!path.startsWith('/api/')) return;
    requests.push({ phase, path, status: response.status() });
  });
  page.on('websocket', (socket) => {
    const path = new URL(socket.url()).pathname;
    requests.push({ phase, path, state: 'websocket' });
    const duplex = { sent: 0, received: 0, cleanClose: false };
    (reports.browserSocketFrames ??= []).push(duplex);
    socket.on('framesent', () => duplex.sent++);
    socket.on('framereceived', () => duplex.received++);
    socket.on('close', () => duplex.cleanClose = true);
    socket.on('socketerror', (error) => requests.push({ phase, path, error: sanitise(error) }));
  });
  page.on('requestfailed', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/')) requests.push({ phase, path, failure: request.failure()?.errorText });
  });
  page.on('console', (entry) => {
    if (entry.type() !== 'error' && entry.type() !== 'warning') return;
    (reports.browserConsole ??= []).push(sanitise(entry.text()).slice(0, 180));
  });
  page.on('pageerror', (error) => (reports.browserConsole ??= []).push(sanitise(error).slice(0, 180)));
  await page.goto(signedUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1250);
  const confirm = page.getByRole('button', { name: /^(继续|Continue)$/ });
  if (await confirm.isVisible()) await confirm.click({ timeout: 2000 });
  const chooser = page.getByRole('button', { name: /^(Choose workspace|选择工作区)$/ }).first();
  if (await chooser.isVisible()) {
    await chooser.click({ timeout: 2000 });
    const initialWorkspace = page.getByText(/^(Default workspace|默认工作区)$/i).filter({ visible: true }).first();
    if (await until(() => initialWorkspace.isVisible(), 3500)) await initialWorkspace.click({ timeout: 2500 });
  }
  const editor = page.locator('[contenteditable=true]').filter({ visible: true }).first();
  if (!(await until(() => editor.isVisible(), 3200))) {
    await page.screenshot({ path: join(raw, 'attach-load-diagnostic.png') });
    reports.webLoadDiagnostic = { statusPath: new URL(page.url()).pathname, title: await page.title(), load: load() };
  }
  return { context, page };
}
async function send(page, task) {
  const field = page.locator('[contenteditable=true]').filter({ visible: true }).first();
  await field.click({ timeout: 5000 });
  await field.fill(task, { timeout: 5000 });
  const submit = page.getByRole('button', { name: /^(发送消息|Send message)$/ });
  if (!(await until(() => submit.isEnabled().catch(() => false), 2200))) {
    await field.press('Control+a');
    await page.keyboard.insertText(task);
  }
  await submit.click({ timeout: 5500 });
}
const preview = (page) => page.locator('.dsh-ego-side-liveimg-semantic:visible').first();
async function openPanel(page) {
  if (await preview(page).isVisible()) return;
  const add = page.getByRole('button', { name: /^(新标签页|New tab)$/ }).first();
  const open = page.getByRole('button', { name: /^(打开右侧边栏|Open right sidebar)$/ }).first();
  if (!(await add.isVisible()) && await open.isVisible()) await open.click({ timeout: 2500 });
  if (await add.isVisible()) await add.click({ timeout: 2500 });
  const panel = page.getByRole('button', { name: /^(Agent 浏览器|Agent Browser)$/ }).filter({ visible: true }).first();
  if (await panel.isVisible()) await panel.click({ timeout: 3000 });
}
const hasFrame = (page) => until(() => preview(page).isVisible(), 8000);
async function spaces(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/ego/spaces');
    if (!response.ok) return { status: response.status };
    const data = await response.json();
    return { status: response.status, ok: data.ok, reason: data.reason, count: data.spaces?.length ?? null };
  });
}
async function clickFixture(page, selector) {
  const point = await evaluateTarget('/one', `(() => {
    const rect=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return [(rect.x + rect.width / 2) / innerWidth, (rect.y + rect.height / 2) / innerHeight];
  })()`);
  if (!point) return false;
  const screen = await preview(page).evaluate((img, [x, y]) => {
    const rect = img.getBoundingClientRect();
    const ratio = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
    const width = img.naturalWidth * ratio, height = img.naturalHeight * ratio;
    return [rect.x + (rect.width - width) / 2 + width * x, rect.y + (rect.height - height) / 2 + height * y];
  }, point);
  await page.mouse.click(...screen);
  return true;
}
const readArgv = (pid) => {
  try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean); }
  catch { return null; }
};
const ownedProcesses = () => readdirSync('/proc').filter((id) => /^\d+$/.test(id) && +id !== process.pid).flatMap((id) => {
  try {
    const status = readFileSync(`/proc/${id}/status`, 'utf8');
    if (/^State:\s+Z/m.test(status)) return [];
    const path = readlinkSync(`/proc/${id}/cwd`);
    if (!path.startsWith(work + '/') && path !== work && !readArgv(id)?.some((item) => item.startsWith(scope + '/') || item.endsWith(externalProfile))) return [];
    return [{ pid: +id, name: status.match(/^Name:\s+(.*)$/m)?.[1] }];
  } catch { return []; }
});
async function snapshotExternal(label, owner, siblings, initialArgv, initialUA, initialFp) {
  const tabs = await pageTargets();
  const version = await json(cdpHttp + '/json/version');
  const fp = await evaluateTarget('/sibling', '[navigator.webdriver, innerWidth, innerHeight, devicePixelRatio]');
  const details = {
    label, load: load(), alive: !exited(owner) && Boolean(version),
    pid: owner.pid, argvUnchanged: JSON.stringify(readArgv(owner.pid)) === JSON.stringify(initialArgv),
    externalTabsKept: Object.fromEntries([...siblings].map(([path, id]) => [path, tabs.some((tab) => tab.id === id && tab.url === site + path)])),
    userAgentUnchanged: version?.['User-Agent'] === initialUA,
    siblingPageSignalsUnchanged: JSON.stringify(fp) === JSON.stringify(initialFp),
    fixturePaths: tabs.filter((tab) => tab.url.startsWith(site + '/')).map((tab) => new URL(tab.url).pathname).sort(),
    ownershipRecordExists: existsSync(join(runtimeState, 'browser.json')),
  };
  return details;
}

const report = { date: '2026-11-29', host: 'ubuntu-rx7800xt', ports, stages, reports };
let fixture, relay, tls, xvfb, owner, viewer, dshChild, observer;
try {
  begin('external-before-dsh');
  fixture = await startFixture();
  tls = await startWebProxy();
  await listen(fakeModel, ports.model);
  xvfb = launch('xvfb', join(x11, 'bin/Xvfb'), [display, '-screen', '0', '1280x900x24', '-nolisten', 'tcp', '-fp', 'built-ins']);
  if (!(await until(() => existsSync('/tmp/.X11-unix/X' + display.slice(1))))) throw new Error('Xvfb not ready');
  owner = launch('chrome', chrome, args);
  const sibling = await until(() => targetFor('/sibling'), 11_000);
  const version = await json(cdpHttp + '/json/version');
  if (!sibling || !version?.webSocketDebuggerUrl) throw new Error('Headed CfT not ready');
  const initialArgv = readArgv(owner.pid);
  const initialUA = version['User-Agent'];
  const initialFp = await evaluateTarget('/sibling', '[navigator.webdriver, innerWidth, innerHeight, devicePixelRatio]');
  const snapshots = reports.external = [];
  const siblings = new Map([['/sibling', sibling.id]]);
  const recordExternal = async (label) => snapshots.push(await snapshotExternal(label, owner, siblings, initialArgv, initialUA, initialFp));
  await recordExternal('before plugin mounted');
  report.chrome = { version: version.Browser, argv: initialArgv, headed: !args.some((value) => value.startsWith('--headless')), display };
  relay = connectProxy(version.webSocketDebuggerUrl);
  await listen(relay, ports.proxy);
  env.EGO_LINUX_CDP_URL = `ws://${local}:${ports.proxy}/browser`;
  report.config = { EGO_LINUX_CDP_URL: 'browser-level loopback websocket with logging proxy',
    EGO_LINUX_STATE_DIR: 'task-local runtime state separate from external user data', EGO_LINUX_HEADLESS: '0',
    DISPLAY: display, captureBackend: 'cdp', idleTimeoutMin: 0 };
  setupDsh();
  viewer = await chromium.launch({ executablePath: chrome, headless: true, env,
    args: ['--no-sandbox', '--disable-background-networking', '--proxy-server=http://127.0.0.1:1'] });

  begin('stock-first-start');
  const first = await launchDsh();
  dshChild = first.child;
  observer = await pageFor(viewer, first.signedUrl);
  const page = observer.page;
  await send(page, 'E10_START');
  reports.stockTools = { navigateObserved: Boolean(await until(() => targetFor('/one'), 14_000)),
    snapshotObserved: Boolean(await until(() => modelResults.some((item) => item.task === 'E10_START' && item.completed === 2 && item.fixtureVisible), 8500)) };
  const secondSibling = await cdp(version.webSocketDebuggerUrl, 'Target.createTarget', { url: site + '/sibling-late', background: true });
  siblings.set('/sibling-late', secondSibling.targetId);
  await openPanel(page);
  reports.stockPanel = { framed: Boolean(await hasFrame(page)), spaces: await spaces(page) };

  if (!reports.stockPanel.framed) {
    begin('explicit-worker');
    const directWorker = launch('worker', process.execPath, [worker, JSON.stringify({ captureBackend: 'cdp' })]);
    const workerState = join(runtimeState, 'ego-cast.json');
    const workerReady = await until(() => existsSync(workerState) || exited(directWorker), 6500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openPanel(page);
    reports.explicitWorkerPanel = { workerReady: Boolean(workerReady && !exited(directWorker)),
      framed: Boolean(await hasFrame(page)), spaces: await spaces(page), load: load() };
  }
  if (reports.stockPanel.framed || reports.explicitWorkerPanel?.framed) {
    begin('side-panel-input');
    await page.screenshot({ path: join(raw, 'attach-panel.png') });
    const before = fixture.events.length;
    await clickFixture(page, '#click');
    reports.click = Boolean(await until(() => fixture.events.slice(before).some((item) => item.event === 'click'), 4200));
    await clickFixture(page, '#text');
    await page.keyboard.type('hello');
    reports.input = Boolean(await until(() => fixture.events.slice(before).some((item) => item.event === 'text' && item.detail.latin), 3500));
    await clickFixture(page, '#login');
    reports.login = Boolean(await until(() => fixture.events.slice(before).some((item) => item.event === 'login'), 4500));
    if (reports.login) {
      begin('agent-after-human');
      await until(() => page.getByRole('paragraph').filter({ hasText: /^E10_DONE$/ }).first().isVisible(), 9500);
      await send(page, 'E10_READ');
      reports.resume = Boolean(await until(() => page.getByRole('paragraph').filter({ hasText: /^E10_AUTHENTICATED$/ }).first().isVisible(), 14_000));
      await recordExternal('after human and agent');
    }
  }
  begin('tabs');
  if (reports.login) await until(() => page.getByRole('paragraph').filter({ hasText: /^E10_AUTHENTICATED$/ }).first().isVisible(), 6500);
  await send(page, 'E10_TABS');
  const two = await until(() => targetFor('/two'), 9500);
  const tab = page.locator(`.dsh-ego-side-tab[title="${site}/two"]:visible`).first();
  const panelListed = Boolean(two && await until(() => tab.isVisible(), 4500));
  let switched = false;
  let frameAfterSwitch = false;
  if (panelListed) {
    await evaluateTarget('/two', "document.querySelector('h1').textContent = 'Second fixture tab'");
    const beforeSwitch = await preview(page).getAttribute('src').catch(() => null);
    await tab.click({ timeout: 2500 });
    switched = Boolean(await until(async () => (await tab.getAttribute('class')).split(' ').includes('active'), 2800));
    frameAfterSwitch = Boolean(await until(async () => (await preview(page).isVisible()) && (await preview(page).getAttribute('src')) !== beforeSwitch, 4000));
  }
  const paths = (await pageTargets()).filter((item) => item.url.startsWith(site)).map((item) => new URL(item.url).pathname);
  reports.tabs = { createdSecondTarget: Boolean(two), panelListed, switched, frameAfterSwitch, paths };
  if (panelListed) await page.screenshot({ path: join(raw, 'attach-tabs.png') });
  await recordExternal('before DSH exit');
  await observer.context.close();
  await stop(dshChild);

  begin('after-first-dsh-exit');
  await recordExternal('after DSH exit');
  const oneStop = launch('runtime-stop', process.execPath, [runtime, '--stop']);
  await until(() => exited(oneStop), 7500);
  reports.runtimeStop = { exitCode: oneStop.exitCode, signal: oneStop.signalCode };
  await recordExternal('after runtime --stop');

  begin('second-dsh-start');
  const second = await launchDsh();
  dshChild = second.child;
  observer = await pageFor(viewer, second.signedUrl);
  await send(observer.page, 'E10_RESTART');
  reports.restartTools = { navigateObserved: Boolean(await until(() => targetFor('/after-restart'), 13_000)) };
  await openPanel(observer.page);
  reports.restartPanel = { framed: Boolean(await hasFrame(observer.page)), spaces: await spaces(observer.page) };
  await recordExternal('after DSH restart');
  await observer.context.close();
  await stop(dshChild);
  await recordExternal('after second DSH exit');

  begin('test-owner-shutdown');
  await cdp(version.webSocketDebuggerUrl, 'Browser.close').catch(() => {});
  await until(() => exited(owner), 4500);
} catch (error) {
  errors.test = sanitise(error?.stack ?? error);
  process.exitCode = 1;
} finally {
  await viewer?.close().catch(() => {});
  for (const child of [...children].reverse()) await stop(child);
  for (const socket of sockets) socket.terminate();
  tls?.closeSockets();
  for (const server of [fixture?.server, relay, tls?.server, fakeModel]) {
    server?.closeAllConnections();
    server?.close();
  }
  for (const item of ownedProcesses()) process.kill(item.pid, 'SIGTERM');
  if (!(await until(() => ownedProcesses().length === 0, 3000))) {
    for (const item of ownedProcesses()) process.kill(item.pid, 'SIGKILL');
    await until(() => ownedProcesses().length === 0, 1500);
  }
  report.cleanup = { remaining: ownedProcesses(), load: load() };
  report.model = modelResults;
  report.api = requests;
  report.tls = tls ? Object.fromEntries(tls.requests) : null;
  report.cdpOutbound = [...recorded.values()];
  report.errors = errors;
  writeFileSync(join(raw, 'attach-e10.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ stock: reports.stockPanel, explicitWorker: reports.explicitWorkerPanel, tools: reports.stockTools,
    click: reports.click, input: reports.input, login: reports.login, resume: reports.resume, tabs: reports.tabs,
    restart: reports.restartPanel, external: reports.external, errors, cleanup: report.cleanup }));
}
