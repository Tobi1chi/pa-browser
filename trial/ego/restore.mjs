import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { constants as osConstants, loadavg } from 'node:os';
import { mkdir, mkdtemp, open, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const trial = '/data/pa-work/pa-browser/trial/deps';
const chrome = join(trial, 'chrome/chrome-linux64/chrome');
const xvfb = join(trial, 'x11/usr/bin/Xvfb');
const workdir = await mkdtemp(join(process.cwd(), 'run-'));
const resultPath = join(workdir, 'restore.json');
const display = ':89';
const fixturePort = 48800;
const origin = 'http://127.0.0.1:' + fixturePort;
const repetitions = Number(process.argv[2] ?? 5);
const workers = Number(process.argv[3] ?? 5);
const fields = ['persistentCookie', 'sessionCookie', 'localStorage', 'indexedDB'];
const cases = [];
for (let repetition = 1; repetition <= repetitions; repetition++) {
  for (const waitSeconds of [45, 2]) {
    for (const stop of ['Browser.close', 'SIGTERM', 'SIGKILL']) {
      const id = `${stop.toLowerCase().replace('.', '-')}-${waitSeconds}s-${repetition}`;
      cases.push({ id, repetition, waitSeconds, stop, seedCount: 0 });
    }
  }
}
const casesById = new Map(cases.map(row => [row.id, row]));

const fixture = `<!doctype html><meta charset="utf-8"><title>Session restore fixture</title><body>Session restore fixture<script>
const fixtureId = location.pathname.split('/').at(-1);
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('restore-fixture', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('markers');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function readFixture() {
  const cookies = await (await fetch('/check/' + fixtureId)).json();
  let hasDatabase = false;
  if ((await indexedDB.databases()).some(db => db.name === 'restore-fixture')) {
    const db = await openDatabase();
    hasDatabase = await new Promise((resolve, reject) => {
      const request = db.transaction('markers').objectStore('markers').get('id');
      request.onsuccess = () => resolve(request.result === fixtureId);
      request.onerror = () => reject(request.error);
    });
    db.close();
  }
  return { ...cookies, localStorage: localStorage.getItem('fixture') === fixtureId, indexedDB: hasDatabase };
}
async function seedFixture() {
  const response = await fetch('/seed/' + fixtureId, { method: 'POST' });
  if (!response.ok) throw new Error('Fixture seed rejected');
  localStorage.setItem('fixture', fixtureId);
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('markers', 'readwrite');
    tx.objectStore('markers').put(fixtureId, 'id');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return readFixture();
}
</script>`;

const site = createServer((req, res) => {
  const [action, id] = req.url.split('/').slice(1);
  const row = casesById.get(id);
  res.setHeader('cache-control', 'no-store');
  if (!row) return res.writeHead(404).end();
  if (action === 'seed' && req.method === 'POST' && row.seedCount === 0) {
    row.seedCount += 1;
    return res.writeHead(204, { 'set-cookie': [
      `fixture_p=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600`,
      `fixture_s=${id}; Path=/; HttpOnly; SameSite=Lax`,
    ] }).end();
  }
  if (action === 'check') {
    const cookies = new Set((req.headers.cookie ?? '').split(';').map(part => part.trim()));
    row.checkCount = (row.checkCount ?? 0) + 1;
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({
      persistentCookie: cookies.has(`fixture_p=${id}`),
      sessionCookie: cookies.has(`fixture_s=${id}`),
    }));
  }
  if (action === 'fixture') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end(fixture);
  }
  return res.writeHead(404).end();
});

async function poll(label, check, timeout = 10000) {
  const until = performance.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(50);
  } while (performance.now() < until);
  throw new Error('Timed out: ' + label);
}

async function connect(endpoint) {
  const socket = new WebSocket(endpoint);
  const pending = new Map();
  let nextId = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    const pair = pending.get(message.id);
    if (!pair) return;
    pending.delete(message.id);
    clearTimeout(pair.timer);
    if (message.error) pair.reject(new Error(message.error.message));
    else pair.resolve(message.result);
  });
  socket.addEventListener('close', () => {
    for (const { timer, reject } of pending.values()) {
      clearTimeout(timer);
      reject(new Error('CDP disconnected'));
    }
    pending.clear();
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('CDP connect failed')), { once: true });
  });
  return {
    close: () => socket.close(),
    call(method, params = {}, sessionId) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('CDP timeout: ' + method));
        }, 10000);
        pending.set(id, { timer, resolve, reject });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
    },
  };
}

const argv = [
  '--no-sandbox', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--window-size=1000,750', '--remote-debugging-port=0',
];

async function readPreferences(profile) {
  const prefs = JSON.parse(await readFile(join(profile, 'Default/Preferences'), 'utf8'));
  return { restore: prefs.session?.restore_on_startup ?? null, exitType: prefs.profile?.exit_type ?? null };
}

async function startChrome(profile, stage) {
  const cache = join(profile, 'cache');
  const log = await open(join(profile, stage + '.stderr'), 'a');
  const child = spawn(chrome, [...argv, '--user-data-dir=' + profile], {
    env: { ...process.env, DISPLAY: display, XDG_CACHE_HOME: cache },
    detached: true, stdio: ['ignore', 'ignore', log.fd],
  });
  await log.close();
  const exited = once(child, 'exit').then(([code, signal]) => ({ code, signal }));
  const running = { child, exited };
  try {
    const endpoint = await poll('Chrome DevTools endpoint (' + stage + ')', async () => {
      try {
        const [port, path] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).trim().split('\n');
        const ready = await fetch('http://127.0.0.1:' + port + '/json/version', { signal: AbortSignal.timeout(250) });
        if (ready.ok && path?.startsWith('/devtools/browser/')) return 'ws://127.0.0.1:' + port + path;
      } catch {}
      if (child.exitCode !== null || child.signalCode !== null) throw new Error('Chrome exited early at ' + stage);
    }, 18000);
    running.cdp = await connect(endpoint);
    return running;
  } catch (error) {
    await killRemaining(child.pid, 'SIGKILL');
    throw error;
  }
}

async function liveGroup(pgid) {
  return (await Promise.all((await readdir('/proc')).filter(entry => /^\d+$/.test(entry)).map(async pid => {
    try {
      const stat = await readFile('/proc/' + pid + '/stat', 'utf8');
      const [state, , group] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (Number(group) === pgid && state !== 'Z') return Number(pid);
    } catch {}
  }))).filter(Boolean);
}

async function killRemaining(pgid, signal) {
  const members = await liveGroup(pgid);
  if (!members.length) return members;
  try { process.kill(-pgid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  await poll('Chrome process group exit', async () => (await liveGroup(pgid)).length === 0, 8000);
  return members;
}

async function stopChrome(running, method) {
  const { child, cdp, exited } = running;
  const time = performance.now();
  if (method === 'Browser.close') await cdp.call('Browser.close').catch(error => {
    if (error.message !== 'CDP disconnected') throw error;
  });
  else child.kill(method);
  const exit = await Promise.race([exited, delay(9000).then(() => null)]);
  cdp.close();
  if (!exit) throw new Error('Chrome main process did not exit after ' + method);
  await delay(150);
  const forcedAfterMain = await killRemaining(child.pid, method === 'Browser.close' ? 'SIGTERM' : method);
  return { ...exit, elapsedMs: performance.now() - time, forcedAfterMain };
}

async function choosePage(cdp, fixtureUrl, restoreProbe) {
  const list = async () => (await cdp.call('Target.getTargets')).targetInfos.filter(row => row.type === 'page');
  let page;
  if (restoreProbe) {
    try { page = await poll('restored tab', async () => (await list()).find(row => row.url === fixtureUrl), 2500); }
    catch (error) { if (error.message !== 'Timed out: restored tab') throw error; }
  }
  const tabRestored = Boolean(page);
  if (!page) {
    page = await poll('page target', async () => (await list())[0]);
  }
  const { sessionId } = await cdp.call('Target.attachToTarget', { targetId: page.targetId, flatten: true });
  if (!tabRestored) await cdp.call('Page.navigate', { url: fixtureUrl }, sessionId);
  await poll('fixture readiness', async () => {
    const { result } = await cdp.call('Runtime.evaluate', {
      expression: 'typeof readFixture === "function"', returnByValue: true,
    }, sessionId);
    return result.value === true;
  });
  return { sessionId, tabRestored };
}

async function readPage(cdp, sessionId, expression) {
  const response = await cdp.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (response.exceptionDetails) throw new Error('Fixture script failed: ' + (response.exceptionDetails.exception?.description ?? expression));
  return response.result.value;
}

async function run(row) {
  const profile = join(workdir, row.id);
  const fixtureUrl = origin + '/fixture/' + row.id;
  await mkdir(join(profile, 'Default'), { recursive: true });
  await writeFile(join(profile, 'Default/Preferences'), JSON.stringify({ session: { restore_on_startup: 1 } }));
  row.loadBeforeLaunch = loadavg();
  const running = new Set();
  try {
    const initial = await startChrome(profile, 'initial');
    running.add(initial);
    row.initialPid = initial.child.pid;
    row.preferenceBefore = await readPreferences(profile);
    const page = await choosePage(initial.cdp, fixtureUrl, false);
    row.before = await readPage(initial.cdp, page.sessionId, 'seedFixture()');
    const seeded = performance.now();
    row.loadAfterSeed = loadavg();
    if (!fields.every(field => row.before[field])) throw new Error('Fixture seed did not establish all four states');
    await delay(row.waitSeconds * 1000);
    row.waitElapsedMs = performance.now() - seeded;
    row.loadAtStop = loadavg();
    row.exit = await stopChrome(initial, row.stop);
    running.delete(initial);
    row.preferenceAfterExit = await readPreferences(profile);

    const restarted = await startChrome(profile, 'restart');
    running.add(restarted);
    row.restartPid = restarted.child.pid;
    if (row.initialPid === row.restartPid) throw new Error('Chrome did not start as a fresh process');
    const probe = await choosePage(restarted.cdp, fixtureUrl, true);
    row.tabRestored = probe.tabRestored;
    row.after = await readPage(restarted.cdp, probe.sessionId, 'readFixture()');
    row.loadAfterCheck = loadavg();
    await stopChrome(restarted, 'Browser.close');
    running.delete(restarted);
    row.preferenceAfterRestart = await readPreferences(profile);
  } catch (error) {
    row.error = error.message;
  } finally {
    for (const browser of running) {
      browser.cdp?.close();
      row.cleanup = await killRemaining(browser.child.pid, 'SIGKILL');
    }
  }
  console.log(row.id + ': ' + JSON.stringify(row.after ?? { error: row.error }));
}

const report = {
  date: '2026-11-29',
  host: 'ubuntu-rx7800xt',
  run: workdir,
  chrome: execFileSync(chrome, ['--version'], { encoding: 'utf8' }).trim(),
  mode: 'headed Xvfb, browser launched externally from ego/DSH',
  preference: { path: 'Default/Preferences', key: 'session.restore_on_startup', value: 1 },
  preferenceSource: 'https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/prefs/session_startup_pref.h',
  argv: [...argv, '--user-data-dir=<unique scoped profile>'],
  methodology: {
    stopToRestart: 'Wait for main process exit, inspect the process group, close any remaining group members if present, then start on the same profile.',
    elapsedFrom: 'All four seed markers confirmed via CDP; time ends at stop request.',
    cookieProbe: 'Server checks HttpOnly cookies and returns booleans only. The one-time fixture seed cannot run during restore.',
    tabRestore: 'No initial URL argument on restart. Detect returned fixture tab first; navigate to read-only fixture after 2.5 seconds if no tab was restored.',
    cpuSignalNumbers: { SIGTERM: osConstants.signals.SIGTERM, SIGKILL: osConstants.signals.SIGKILL },
    network: 'Private bwrap network namespace, loopback fixture only.',
  },
  workers,
  repetitions,
  loadBefore: loadavg(),
  cases,
};

const serverExit = once(site, 'listening');
site.listen(fixturePort, '127.0.0.1');
await serverExit;
await mkdir('/tmp/.X11-unix', { mode: 0o1777 });
const xvfbLog = await open(join(workdir, 'xvfb.log'), 'a');
const xserver = spawn(xvfb, [display, '-screen', '0', '1280x900x24', '-nolisten', 'tcp', '-fp', 'built-ins'], {
  env: { ...process.env, LD_LIBRARY_PATH: join(dirname(xvfb), '../lib/x86_64-linux-gnu') },
  stdio: ['ignore', 'ignore', xvfbLog.fd, 'pipe'],
});
const xExit = once(xserver, 'exit');
await xvfbLog.close();
try {
  await poll('private Xvfb startup', async () => {
    const names = await readdir('/tmp/.X11-unix');
    if (names.includes('X89')) return true;
    if (xserver.exitCode !== null || xserver.signalCode !== null) throw new Error('Xvfb exited early');
  });
  await Promise.all(Array.from({ length: workers }, async (_, worker) => {
    for (let index = worker; index < cases.length; index += workers) await run(cases[index]);
  }));
  report.summary = Object.fromEntries(['Browser.close', 'SIGTERM', 'SIGKILL'].flatMap(stop =>
    [2, 45].map(waitSeconds => {
      const group = cases.filter(row => row.stop === stop && row.waitSeconds === waitSeconds);
      const success = group.filter(row => row.after);
      return [stop + '/' + waitSeconds + 's', {
        runs: group.length, completed: success.length,
        ...Object.fromEntries(fields.map(field => [field, success.filter(row => row.after[field]).length])),
        tabRestored: success.filter(row => row.tabRestored).length,
        preferenceVerified: success.filter(row => ['preferenceBefore', 'preferenceAfterExit', 'preferenceAfterRestart'].every(key => row[key].restore === 1)).length,
      }];
    })));
} catch (error) {
  report.error = error.message;
} finally {
  site.close();
  xserver.kill('SIGTERM');
  await xExit;
  report.loadAfter = loadavg();
  await writeFile(resultPath, JSON.stringify(report, null, 2) + '\n');
  console.log('RAW ' + resultPath);
  console.log(JSON.stringify(report.summary ?? { error: report.error }));
}
if (report.error || cases.some(row => row.error)) process.exitCode = 1;
