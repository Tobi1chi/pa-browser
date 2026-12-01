import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { loadavg } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = process.cwd();
const work = process.env.EGO_CONTINUATION_RUN;
const trial = resolve(root, '../../trial');
const chrome = join(trial, 'deps/chrome/chrome-linux64/chrome');
const x11 = join(trial, 'deps/x11');
const official = join(root, 'novnc/noVNC-1.7.0');
const { chromium } = createRequire(join(trial, 'deps/baseline/package.json'))('playwright-core');
const { WebSocketServer } = createRequire(resolve(root, '../host/package.json'))('ws');
const host = '127.0.0.1';
const port = { site: 48820, rfb: 48821, gate: 48822, cdp: 48823 };
const home = 'http://' + host + ':' + port.site;
const front = 'http://' + host + ':' + port.gate;
const onceConnected = front + '/vnc.html?autoconnect=1&resize=scale&path=rfb';
const viewport = { width: 390, height: 844 };
const colors = [[230,63,80], [45,156,226]];
const rounds = 24;

const report = { date: new Date().toISOString(), host: 'ubuntu-rx7800xt', loadStart: loadavg(), ports: port, viewport,
  noVNC: '1.7.0', frontend: 'official vnc.html, autoconnect and scale', desktopSize: [1280, 900],
  sources: {
    release: 'https://github.com/novnc/noVNC/releases/tag/v1.7.0',
    methods: 'https://novnc.com/noVNC/docs/API.html',
    touchInput: 'https://github.com/novnc/noVNC/blob/v1.7.0/app/ui.js',
    chrome: 'https://googlechromelabs.github.io/chrome-for-testing/',
  },
  samples: [], input: {}, cleanup: {},
};

const fixtureHtml = `<!doctype html><meta charset="utf-8"><title>Mobile noVNC fixture</title>
<style>body{background:#fff;color:#151515;font:24px sans-serif;padding:45px 90px}
#swatch{display:block;width:450px;height:260px;margin:25px 0;border:0;color:white;font-size:26px}
#entry{width:450px;height:135px;font:28px sans-serif}</style>
<h1>Mobile noVNC fixture</h1><button id="swatch">Tap to change color</button><textarea id="entry" autofocus></textarea>
<script>const colors=${JSON.stringify(colors)};let clicks=0;const swatch=document.querySelector('#swatch');
function paint(){swatch.style.backgroundColor='rgb('+colors[clicks%colors.length].join(',')+')';document.body.dataset.clicks=String(clicks);}
paint();swatch.addEventListener('click',()=>{clicks++;paint();});
window.pasteEvents=[];document.querySelector('#entry').addEventListener('paste',e=>window.pasteEvents.push(e.clipboardData.getData('text')));</script>`;

const site = createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fixtureHtml);
});
const contentType = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2',
};
const gate = createServer(async (req, res) => {
  const path = resolve(official, '.' + new URL(req.url, front).pathname);
  if (!path.startsWith(official + '/')) return res.writeHead(404).end();
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': contentType[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch (error) {
    if (['ENOENT','EISDIR'].includes(error.code)) return res.writeHead(404).end();
    res.writeHead(500).end();
  }
});
const ws = new WebSocketServer({ noServer: true, perMessageDeflate: false });
const sockets = new Set();
const wire = { downstream: 0, upstream: 0, connections: 0 };
gate.on('upgrade', (req, socket, head) => {
  if (req.url !== '/rfb' || req.headers.origin !== front) return socket.destroy();
  ws.handleUpgrade(req, socket, head, (client) => {
    const upstream = connect(port.rfb, host);
    sockets.add(upstream);
    wire.connections++;
    client.on('message', (chunk) => { wire.upstream += chunk.length; upstream.write(chunk); });
    upstream.on('data', (chunk) => {
      wire.downstream += chunk.length;
      if (client.readyState === 1) client.send(chunk, { binary: true });
    });
    upstream.on('error', () => client.close());
    upstream.on('close', () => { sockets.delete(upstream); client.close(); });
    client.on('close', () => upstream.destroy());
    client.on('error', () => upstream.destroy());
  });
});
const bind = (server, n) => new Promise((done) => server.listen(n, host, done));

function launch(binary, args, env = process.env) {
  const child = spawn(binary, args, { cwd: work, env, stdio: 'ignore' });
  const closed = once(child, 'close').then(([code, signal]) => ({ code, signal }));
  return { child, async stop() {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      if (!(await Promise.race([closed, delay(1700, false, { ref: false })]))) child.kill('SIGKILL');
    }
    return closed;
  } };
}

async function until(read, predicate, timeout = 1500) {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    const value = await read();
    if (predicate(value)) return value;
    await delay(25);
  }
  return null;
}

function summary(values) {
  const numbers = values.filter(Number.isFinite).toSorted((a,b) => a-b);
  const quantile = p => numbers.length ? Math.round(numbers[Math.max(0, Math.ceil(numbers.length * p) - 1)] * 10) / 10 : null;
  return { hits: numbers.length, total: values.length, min: quantile(0), p50: quantile(0.5), p95: quantile(0.95), max: quantile(1) };
}

let target, vnc, viewer, observed;
try {
  await Promise.all([bind(site, port.site), bind(gate, port.gate)]);
  target = launch(chrome, [
    '--no-sandbox', '--ozone-platform=x11', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--user-data-dir=' + join(work, 'headed-profile'), '--window-position=0,0', '--window-size=1280,900',
    '--remote-debugging-address=' + host, '--remote-debugging-port=' + port.cdp, home,
  ]);
  const version = await until(async () => {
    const r = await fetch('http://' + host + ':' + port.cdp + '/json/version', { signal: AbortSignal.timeout(450) }).catch(() => null);
    return r?.ok ? r.json() : null;
  }, Boolean, 9000);
  if (!version) throw new Error('Headed Chrome CDP unavailable');
  report.target = { browser: version.Browser, display: process.env.DISPLAY, browserNamespace: true };
  observed = await chromium.connectOverCDP(version.webSocketDebuggerUrl);
  const fixture = observed.contexts()[0].pages().find(p => p.url() === home + '/');
  if (!fixture) throw new Error('Fake site target absent');
  await fixture.waitForSelector('#swatch');

  // Observe target state for ground truth. All clicks and input go through noVNC.
  const screenPoint = selector => fixture.locator(selector).evaluate(element => {
    const box = element.getBoundingClientRect();
    return { x: Math.round(screenX + box.left + box.width / 2 + (outerWidth-innerWidth)/2),
      y: Math.round(screenY + box.top + box.height / 2 + outerHeight-innerHeight) };
  });
  const swatch = await screenPoint('#swatch');
  const samplePixel = { x: swatch.x - 130, y: swatch.y - 46 };
  const input = await screenPoint('#entry');
  const count = () => fixture.evaluate(() => +document.body.dataset.clicks);
  const readText = () => fixture.locator('#entry').inputValue();
  report.screenPoints = { swatch, samplePixel, input };
  vnc = launch(join(x11, 'usr/bin/x11vnc'), ['-norc', '-display', process.env.DISPLAY, '-localhost', '-listen', host, '-no6',
    '-rfbport', String(port.rfb), '-nopw', '-forever', '-shared', '-noxdamage', '-noshm', '-wait', '20'],
    { ...process.env, LD_LIBRARY_PATH: join(x11, 'usr/lib/x86_64-linux-gnu') });
  const ready = await until(() => new Promise(done => {
    const socket = connect(port.rfb, host);
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
  }), Boolean, 9000);
  if (!ready) throw new Error('x11vnc unavailable');

  const { DISPLAY, ...viewerEnv } = process.env;
  const viewerArgs = ['--no-sandbox', '--disable-background-networking', '--disable-component-update', '--disable-sync'];
  viewer = await chromium.launch({ executablePath: chrome, headless: true, env: viewerEnv, args: viewerArgs });
  const context = await viewer.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const measureFrame = ({ point, color }) => {
    window.mobileProbe = {
      watch(point, target, timeout, touch) {
        return new Promise(done => {
          const began = performance.now();
          let start = touch ? null : 0;
          let raf;
          const canvas = () => document.querySelector('#noVNC_container canvas');
          const onTouch = () => { start = performance.now(); };
          if (touch) document.addEventListener('touchstart', onTouch, { capture: true, once: true });
          const end = value => {
            cancelAnimationFrame(raf);
            document.removeEventListener('touchstart', onTouch, true);
            done(value);
          };
          function poll() {
            const now = performance.now();
            const element = canvas();
            if (start !== null && element?.width > point.x && element.height > point.y) {
              const px = element.getContext('2d').getImageData(point.x, point.y, 1, 1).data;
              if (target.every((channel, i) => Math.abs(px[i] - channel) <= 25)) return end(now - start);
            }
            if (now - began >= timeout) return end(null);
            raf = requestAnimationFrame(poll);
          }
          raf = requestAnimationFrame(poll);
        });
      },
    };
    window.firstScene = window.mobileProbe.watch(point, color, 6000, false);
  };
  for (let index = 0; index < rounds; index++) {
    const page = await context.newPage();
    let wsCount = 0;
    page.on('websocket', socket => { if (new URL(socket.url()).pathname === '/rfb') wsCount++; });
    const sample = { index: index + 1, loadStart: loadavg(), remoteClicksBefore: await count() };
    const from = wire.downstream;
    // Start canvas sampling as soon as the document exists, before the page's RFB module connects.
    await page.addInitScript(measureFrame, { point: samplePixel, color: colors[sample.remoteClicksBefore % 2] });
    await page.goto(onceConnected, { waitUntil: 'domcontentloaded' });
    sample.firstFrameMs = await page.evaluate(() => window.firstScene);
    sample.firstFrameBytes = wire.downstream - from;
    sample.websockets = wsCount;
    const canvas = page.locator('#noVNC_container canvas');
    const panel = await canvas.boundingBox({ timeout: 2000 });
    if (!panel) throw new Error('RFB canvas has no visible bounds');
    const local = point => [panel.x + point.x * panel.width / 1280, panel.y + point.y * panel.height / 900];
    sample.canvas = [panel.width, panel.height];
    const touchPoint = local(swatch);
    // The official connection overlay can still intercept input while the first RFB frame is already visible.
    await page.waitForFunction(point => document.elementFromPoint(...point)?.tagName === 'CANVAS',
      touchPoint, { timeout: 3500 });
    await page.evaluate(({ point, color }) => {
      window.touchScene = window.mobileProbe.watch(point, color, 2700, true);
    }, { point: samplePixel, color: colors[(sample.remoteClicksBefore + 1) % 2] });
    await page.evaluate(point => {
      window.inputEvents = [];
      window.touchElement = document.elementFromPoint(...point)?.tagName;
      for (const type of ['touchstart', 'touchend', 'gesturestart', 'gestureend', 'click']) {
        document.addEventListener(type, (event) => window.inputEvents.push({ type, target: event.target.tagName }), true);
      }
    }, touchPoint);
    const sent = wire.upstream;
    await page.touchscreen.tap(...touchPoint);
    sample.touchToVisualMs = await page.evaluate(() => window.touchScene);
    sample.remoteClicksAfter = await count();
    sample.touchDelivered = sample.remoteClicksAfter === sample.remoteClicksBefore + 1;
    sample.touchPoint = touchPoint;
    sample.touchWireBytes = wire.upstream - sent;
    sample.touchEvents = await page.evaluate(() => ({ element: window.touchElement, events: window.inputEvents }));
    sample.loadEnd = loadavg();
    report.samples.push(sample);
    console.log(JSON.stringify({ index: sample.index, firstFrameMs: sample.firstFrameMs,
      touchToVisualMs: sample.touchToVisualMs, touchDelivered: sample.touchDelivered, touchElement: sample.touchEvents.element, touchWireBytes: sample.touchWireBytes }));

    if (index < rounds - 1) {
      await page.close();
      await delay(80);
      continue;
    }

    await page.screenshot({ path: join(root, 'raw/mobile-novnc.png') });
    const focusTarget = () => page.touchscreen.tap(...local(input));
    const clear = async () => {
      await focusTarget();
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Backspace');
      await until(readText, value => value === '');
    };
    const copyOverRfb = async (name, text) => {
      await clear();
      const before = wire.upstream;
      await page.evaluate(async text => {
        const { default: ui } = await import('/app/ui.js');
        ui.openClipboardPanel();
        const field = document.querySelector('#noVNC_clipboard_text');
        field.value = text;
        field.dispatchEvent(new Event('change', { bubbles: true }));
        ui.closeClipboardPanel();
        ui.rfb.focus();
      }, text);
      await delay(200);
      const pasteStart = await fixture.evaluate(() => window.pasteEvents.length);
      await page.evaluate(async () => {
        const { default: ui } = await import('/app/ui.js');
        ui.rfb.sendKey(0xffe3, 'ControlLeft', true);
        ui.rfb.sendKey(0x76, 'KeyV');
        ui.rfb.sendKey(0xffe3, 'ControlLeft', false);
      });
      const delivered = await until(readText, value => value === text);
      const seen = await readText();
      report.input[name] = { exact: delivered !== null, received: seen, wireBytes: wire.upstream - before,
        pasteEvents: await fixture.evaluate(n => window.pasteEvents.slice(n), pasteStart), load: loadavg() };
    };
    await copyOverRfb('clipboardLatin', 'local fixture');
    await copyOverRfb('clipboardChinese', '你好，测试');

    await clear();
    const ime = await context.newCDPSession(page);
    await page.evaluate(async () => {
      const { default: ui } = await import('/app/ui.js');
      ui.showVirtualKeyboard();
      window.compositionEvents = [];
      const keyboard = document.querySelector('#noVNC_keyboardinput');
      for (const type of ['compositionstart', 'compositionupdate', 'compositionend', 'input']) {
        keyboard.addEventListener(type, event => window.compositionEvents.push({ type: event.type, composing: event.isComposing ?? null }));
      }
    });
    const mobileKeyboardFocused = await page.evaluate(() => document.activeElement.id === 'noVNC_keyboardinput');
    await ime.send('Input.imeSetComposition', { text: 'nihao', selectionStart: 5, selectionEnd: 5 });
    const preedit = await until(readText, value => value === 'nihao', 350);
    await ime.send('Input.insertText', { text: '你好' });
    const committed = await until(readText, value => value === '你好');
    report.input.ime = { mobileKeyboardFocused, preeditForwarded: preedit !== null, committedExact: committed !== null,
      received: await readText(), events: await page.evaluate(() => window.compositionEvents), load: loadavg() };
    await ime.detach();
    await page.close();
  }

  report.firstFrame = summary(report.samples.map(row => row.firstFrameMs));
  report.touchToVisual = summary(report.samples.map(row => row.touchToVisualMs));
  report.deliveredTaps = report.samples.filter(row => row.touchDelivered).length;
  report.wireBytes = wire;
} catch (error) {
  report.error = error.message;
} finally {
  await viewer?.close();
  await observed?.close();
  for (const socket of sockets) socket.destroy();
  for (const client of ws.clients) client.terminate();
  ws.close();
  for (const server of [site, gate]) {
    server.closeAllConnections();
    server.close();
  }
  report.cleanup = { chrome: await target?.stop(), x11vnc: await vnc?.stop(), pidAndNetworkNamespace: true };
  report.loadEnd = loadavg();
  await writeFile(join(root, 'raw/mobile-novnc.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}
if (report.error || report.samples.length !== rounds) process.exitCode = 1;
