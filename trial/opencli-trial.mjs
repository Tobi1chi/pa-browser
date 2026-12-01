import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chmod, copyFile, cp, mkdir, readdir, symlink } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, makeScope, scopedEnv, runProgram } from './common.mjs';
import { applyNoStealth } from './apply-nostealth.mjs';

const modules = join(root, 'deps/opencli/node_modules');
const pathInInstall = join('@jackwener', 'opencli');
const { WebSocket, WebSocketServer } = createRequire(join(root, 'deps/opencli/package.json'))('ws');
const browserModule = name => pathToFileURL(join(modules, pathInInstall, 'dist/src/browser', name)).href;
const { buildEvaluateExpression } = await import(browserModule('utils.js'));
const { waitForDomStableJs } = await import(browserModule('dom-helpers.js'));
const domWait = waitForDomStableJs(1000, 500);
export const expectedDomStable = buildEvaluateExpression(domWait);
export const expectedBridgeDomStable = ';\n' + domWait;

export async function prepareOpencli(scope, fixtureUrl, extraAdapters = []) {
  const browserEnv = scopedEnv(scope, {
    OPENCLI_CONFIG_DIR: join(scope, 'config'),
    OPENCLI_CACHE_DIR: join(scope, 'cache'),
    PA_TRIAL_OPENCLI_SITE: fixtureUrl,
  });
  const copyModules = join(scope, 'node_modules');
  const copyDirectory = join(copyModules, pathInInstall);
  await mkdir(join(copyModules, '@jackwener'), { recursive: true });
  for (const name of await readdir(modules)) {
    if (name.startsWith('.') || name === '@jackwener') continue;
    await symlink(join(modules, name), join(copyModules, name));
  }
  await cp(join(modules, pathInInstall), copyDirectory, { recursive: true });
  const patch = await applyNoStealth(copyDirectory);
  const adapterDir = join(browserEnv.HOME, '.opencli', 'clis', 'pa-n1');
  await mkdir(adapterDir, { recursive: true });
  for (const adapter of [join(root, 'adapters/fixture-core.js'), ...extraAdapters]) {
    await copyFile(resolve(adapter), join(adapterDir, basename(adapter)));
  }
  const executable = join(copyDirectory, 'dist/src/main.js');
  await chmod(executable, 0o700);
  return {
    patch, env: browserEnv, executable,
    runNative(args, extraEnv = {}, timeout = 12000) {
      return runProgram(process.execPath, [executable, ...args], {
        cwd: scope, env: { ...browserEnv, ...extraEnv }, timeout,
      });
    },
  };
}

export async function cdpSocket(url) {
  const ws = new WebSocket(url, { handshakeTimeout: 3000 });
  await once(ws, 'open');
  let next = 0;
  const pending = new Map();
  ws.on('message', (frame) => {
    const message = JSON.parse(frame.toString());
    const reply = pending.get(message.id);
    if (reply) reply(message);
  });
  const request = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++next;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(method + ' 超时'));
    }, 5000);
    pending.set(id, ({ error, result }) => {
      clearTimeout(timer);
      pending.delete(id);
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return { request, close: () => ws.close() };
}

export async function discovery(endpoint, path) {
  const response = await fetch(new URL(path, endpoint), { signal: AbortSignal.timeout(2500) });
  if (!response.ok) throw new Error('CDP discovery HTTP ' + response.status);
  return await response.json();
}

function classify(message) {
  if (message.method === 'Page.addScriptToEvaluateOnNewDocument') {
    const source = message.params?.source ?? '';
    return { method: message.method, bytes: Buffer.byteLength(source), kind: source === '' ? 'empty' : 'unclassified' };
  }
  if (message.method === 'Runtime.evaluate') {
    const expression = message.params?.expression ?? '';
    const kind = expression === '' ? 'empty'
      : expression.startsWith('/* PA_N1 */') ? 'fixture'
        : expression === expectedDomStable ? 'dom-stability-wait'
          : ['document.readyState', 'location.href', 'window.location.href'].includes(expression.trim()) ? 'navigation-status' : 'unclassified';
    return { method: message.method, bytes: Buffer.byteLength(expression), kind };
  }
}

async function auditEndpoint(target) {
  const events = [];
  const clients = new WebSocketServer({ noServer: true });
  const server = createServer();
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== new URL(target).pathname) return socket.destroy();
    clients.handleUpgrade(req, socket, head, (downstream) => {
      const upstream = new WebSocket(target);
      const queue = [];
      downstream.on('message', (frame) => {
        const event = classify(JSON.parse(frame.toString()));
        if (event) events.push(event);
        if (upstream.readyState === WebSocket.OPEN) upstream.send(frame, { binary: false });
        else queue.push(frame);
      });
      upstream.on('open', () => queue.splice(0).forEach((frame) => upstream.send(frame, { binary: false })));
      upstream.on('message', (frame) => downstream.send(frame, { binary: false }));
      upstream.on('error', () => downstream.close());
      upstream.on('close', () => downstream.close());
      downstream.on('close', () => upstream.close());
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = new URL(target);
  url.port = String(server.address().port);
  return { url: url.href, events, close: async () => {
    for (const client of clients.clients) client.terminate();
    await new Promise((done) => server.close(done));
    clients.close();
  } };
}

function parseResult(run) {
  if (!run.stdout.trim()) return null;
  try { return JSON.parse(run.stdout); }
  catch { return null; }
}
export function formatOpencliResult(run, argv, targetId) {
  return {
    ...run,
    stdout: run.stdout.replace(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/page\/[\da-f]+/gi, '[LOCAL-CDP-PAGE]'),
    stderr: run.stderr.replace(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/page\/[\da-f]+/gi, '[LOCAL-CDP-PAGE]'),
    argv, targetId, result: parseResult(run),
  };
}

export async function createOpencliO1({ endpoint, fixtureUrl, scope = makeScope('on1-'), extraAdapters = [] }) {
  const install = await prepareOpencli(scope, fixtureUrl, extraAdapters);
  const browser = await cdpSocket((await discovery(endpoint, '/json/version')).webSocketDebuggerUrl);
  const tabs = new Set();
  async function useTab(targetId, targetUrl) {
    return {
      targetId,
      async run(command, args = [], options = {}) {
        const argv = ['pa-n1', command, ...args.map(String), '--format', 'json'];
        const trace = options.audit ? await auditEndpoint(targetUrl) : null;
        try {
          const result = await install.runNative(argv, {
            OPENCLI_CDP_ENDPOINT: trace?.url ?? targetUrl, ...options.env,
          }, options.timeout);
          return { ...formatOpencliResult(result, argv, targetId), audit: trace?.events };
        } finally {
          await trace?.close();
        }
      },
      async evaluate(expression) {
        const page = await cdpSocket(targetUrl);
        try {
          const result = await page.request('Runtime.evaluate', {
            expression: typeof expression === 'function' ? '(' + expression.toString() + ')()' : expression,
            returnByValue: true, awaitPromise: true,
          });
          if (result.exceptionDetails) throw new Error('假站点取值失败');
          return result.result.value;
        } finally {
          page.close();
        }
      },
      async close() {
        await browser.request('Target.closeTarget', { targetId });
        tabs.delete(targetId);
      },
    };
  }
  async function openTab(url = 'about:blank') {
    const { targetId } = await browser.request('Target.createTarget', { url, background: true });
    tabs.add(targetId);
    const targetUrl = new URL('/devtools/page/' + targetId, endpoint);
    targetUrl.protocol = 'ws:';
    return useTab(targetId, targetUrl.href);
  }
  return {
    ...install, openTab, scope,
    async run(command, args = [], options = {}) {
      const started = performance.now();
      const tab = await openTab();
      let result;
      try { result = await tab.run(command, args, options); }
      finally { await tab.close(); }
      return { ...result, wrapperMs: performance.now() - started };
    },
    async close() {
      try {
        for (const targetId of tabs) await browser.request('Target.closeTarget', { targetId });
      } finally { browser.close(); }
    },
  };
}
