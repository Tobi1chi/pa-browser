import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { access, chmod, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { binaries, root, runProgram, scopedEnv, stopOwned, writeRaw } from './common.mjs';
import { inNetworkNamespace } from './opencli-n1.mjs';
import { formatOpencliResult, prepareOpencli } from './opencli-trial.mjs';
import { startSite } from './site.mjs';

const { WebSocketServer } = createRequire(join(root, 'deps/opencli/package.json'))('ws');
const sources = {
  chromePipe: 'https://chromium.googlesource.com/chromium/src/+/e972c575b9a075ab5dcadddf269d60bb23d4af35',
  unixWebSocket: 'https://github.com/websockets/ws/blob/master/doc/ws.md#ipc-connections',
};

function startPipe(scope) {
  const profile = join(scope, 'profile');
  const child = spawn(binaries.chrome, [
    '--headless', '--no-sandbox', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--metrics-recording-only',
    '--disable-crash-reporter', '--user-data-dir=' + profile, 'about:blank',
  ], { cwd: scope, env: { ...scopedEnv(scope), TMPDIR: '/tmp' }, stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const [write, read] = child.stdio.slice(3);
  const ended = new Promise((done) => child.once('close', done));
  let diagnostic = '';
  child.stderr.on('data', (chunk) => { diagnostic = (diagnostic + chunk).slice(-1800); });
  const pending = new Map();
  const listeners = new Set();
  let id = 0;
  let data = '';
  read.setEncoding('utf8');
  read.on('data', (chunk) => {
    data += chunk;
    for (let separator = data.indexOf('\0'); separator !== -1; separator = data.indexOf('\0')) {
      const packet = JSON.parse(data.slice(0, separator));
      data = data.slice(separator + 1);
      if (packet.id) pending.get(packet.id)?.(packet);
      else for (const listener of listeners) listener(packet);
    }
  });
  const request = (method, params, sessionId) => new Promise((resolve, reject) => {
    const assigned = ++id;
    const timeout = setTimeout(() => {
      pending.delete(assigned);
      reject(new Error(method + ' 超时 ' + diagnostic));
    }, 5000);
    pending.set(assigned, (response) => {
      clearTimeout(timeout);
      pending.delete(assigned);
      if (response.error) {
        const error = new Error(response.error.message);
        error.protocol = response.error;
        reject(error);
      } else resolve(response.result);
    });
    write.write(JSON.stringify({ id: assigned, method, params, sessionId }) + '\0');
  });
  write.on('error', (error) => { diagnostic += error.message; });
  read.on('error', (error) => { diagnostic += error.message; });
  return { request, listeners, pid: child.pid, profile,
    async stop() {
      child.kill('SIGTERM');
      await Promise.race([ended, sleep(1000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await ended;
    },
  };
}

async function relay(pipe, socket) {
  const { targetId } = await pipe.request('Target.createTarget', { url: 'about:blank', background: true });
  const { sessionId } = await pipe.request('Target.attachToTarget', { targetId, flatten: true });
  const server = new WebSocketServer({ path: '/devtools/page/' + targetId, port: undefined, server: undefined, noServer: true });
  const { createServer } = await import('node:http');
  const http = createServer();
  http.on('upgrade', (req, incoming, head) => server.handleUpgrade(req, incoming, head, (ws) => server.emit('connection', ws)));
  const events = ({ sessionId: source, ...message }) => {
    if (source === sessionId) for (const ws of server.clients) ws.send(JSON.stringify(message));
  };
  pipe.listeners.add(events);
  server.on('connection', (ws) => ws.on('message', async (frame) => {
    const { id, method, params } = JSON.parse(frame.toString());
    try {
      const result = await pipe.request(method, params, sessionId);
      if (ws.readyState === 1) ws.send(JSON.stringify({ id, result }));
    } catch (error) {
      if (ws.readyState === 1) ws.send(JSON.stringify({ id, error: error.protocol || { message: error.message } }));
    }
  }));
  http.listen(socket);
  await once(http, 'listening');
  await chmod(socket, 0o600);
  return {
    endpoint: 'ws+unix:' + socket + ':/devtools/page/' + targetId,
    async close() {
      pipe.listeners.delete(events);
      for (const client of server.clients) client.terminate();
      await new Promise((done) => http.close(done));
      server.close();
      await pipe.request('Target.closeTarget', { targetId });
    },
  };
}

function stats(values) {
  const ordered = values.toSorted((a, b) => a - b);
  return { n: ordered.length, min: ordered[0], median: ordered[Math.floor(ordered.length / 2)], max: ordered.at(-1) };
}

async function pipeExperiment(scope) {
  const row = { date: '2026-11-29', sources, samples: [] };
  const site = await startSite();
  const chromePath = join(scope, 'chrome');
  let chrome, proxy;
  try {
    const install = await prepareOpencli(join(scope, 'tool'), site.url);
    row.patch = install.patch;
    await mkdir(chromePath);
    chrome = startPipe(chromePath);
    row.browser = (await chrome.request('Browser.getVersion')).product;
    const socketDir = join(scope, 'local');
    await mkdir(socketDir, { mode: 0o700 });
    const socket = join(socketDir, 'cdp.sock');
    proxy = await relay(chrome, socket);
    row.mode = { directory: ((await stat(socketDir)).mode & 0o777).toString(8), socket: ((await stat(socket)).mode & 0o777).toString(8) };
    row.devToolsActivePort = await access(join(chrome.profile, 'DevToolsActivePort')).then(() => true, () => false);
    const sockets = await runProgram('/usr/bin/ss', ['-H', '-ltnp'], { cwd: scope });
    row.chromeTcpListeners = sockets.stdout.split('\n').filter(line => line.includes('pid=' + chrome.pid + ',')).map(line => line.trim().split(/\s+/)[3]);
    for (let iteration = 1; iteration <= 5; iteration++) {
      const argv = ['pa-n1', 'feed', '--format', 'json'];
      const response = formatOpencliResult(await install.runNative(argv, { OPENCLI_CDP_ENDPOINT: proxy.endpoint }), argv);
      const first = response.result?.data?.[0];
      const last = response.result?.data?.[19];
      row.samples.push({ iteration, exit: response.exit, ms: response.ms,
        rows: response.result?.data?.length ?? null, valid: first?.link === '/item/1' && last?.link === '/item/20',
        errors: response.stderr.replace(/ws\+unix:\S+/g, '[LOCAL-CDP-SOCKET]'),
      });
    }
  } catch (error) { row.error = error.message; }
  finally {
    await proxy?.close();
    await chrome?.stop();
    await site.close();
    row.residual = await stopOwned(scope);
  }
  row.ms = stats(row.samples.map(s => s.ms));
  return row;
}

if (process.argv[2] === 'pipe-inside') {
  console.log(JSON.stringify(await pipeExperiment(process.argv[3])));
} else {
  const row = await inNetworkNamespace('pipe-inside', fileURLToPath(import.meta.url));
  writeRaw('n1-pipe.json', row);
  console.log(JSON.stringify({ valid: row.samples?.filter(sample => sample.valid).length, error: row.error }));
}
