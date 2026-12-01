import { spawn } from 'node:child_process';
import { chmod, stat, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { performance } from 'node:perf_hooks';
import { startSite } from './site.mjs';
import { driver, launchChrome, makeScope, playwright, redact, scopedEnv, stopOwned, writeRaw } from './common.mjs';

const count = 5;
const probeMs = 350;
const operationMs = 400;
const authModes = ['persistent', 'session', 'localStorage', 'indexedDB'];
const methods = ['agent-browser', 'playwright-cli', 'playwright-cli-origin-visit', 'cdp', 'cdp-full'];
const sources = {
  cdp: 'https://chromedevtools.github.io/devtools-protocol/index.html',
  storage: 'https://chromedevtools.github.io/devtools-protocol/tot/Storage/',
  runtime: 'https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-evaluate',
  playwright: 'https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp',
  playwrightCli: 'https://github.com/microsoft/playwright-cli#storage',
  agentBrowser: 'https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/commands.md',
  tcp: 'https://nodejs.org/api/net.html',
  signals: 'https://man7.org/linux/man-pages/man7/signal.7.html',
};

function bounded(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  })]).finally(() => clearTimeout(timer));
}

function timedSummary(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { n: sorted.length, min: sorted[0], median: sorted[Math.floor(sorted.length / 2)], max: sorted.at(-1) };
}

async function observe(action) {
  const start = performance.now();
  try {
    const result = await action();
    return { ok: true, ms: performance.now() - start, ...result };
  } catch (error) {
    return { ok: false, ms: performance.now() - start, error: sanitizedError(error) };
  }
}

function sanitizedError(error) {
  return redact(error.message || error).replace(/\b(?:ws|wss):\/\/[^\s)"']+/g, '[LOCAL-CDP]').split('\n')[0].slice(0, 260);
}

async function openProfile(scope) {
  const chrome = await launchChrome({ scope });
  try {
    const browser = await playwright.chromium.connectOverCDP(chrome.endpoint, { timeout: 3000 });
    const page = browser.contexts()[0].pages()[0];
    page.setDefaultTimeout(4000);
    return { chrome, browser, page };
  } catch (error) {
    await chrome.stop();
    throw error;
  }
}

async function authFromPage(page) {
  await page.waitForFunction(() => document.querySelectorAll('[data-auth][data-valid]').length === 4);
  return page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-auth][data-valid]')]
    .map((result) => [result.dataset.auth, result.dataset.valid === 'true'])));
}

async function readAuth(page, site) {
  await page.goto(`${site.url}/me?inspect=1`, { waitUntil: 'domcontentloaded' });
  return authFromPage(page);
}

async function login(page, site, modes = authModes) {
  await page.goto(`${site.url}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('[name=username]').fill(site.truth.credentials.username);
  await page.locator('[name=password]').fill(site.truth.credentials.password);
  for (const name of authModes) await page.locator(`input[name=${name}]`).setChecked(modes.includes(name));
  await Promise.all([page.waitForURL(`${site.url}/me`), page.locator('#login button').click()]);
  const recovered = await authFromPage(page);
  if (authModes.some((kind) => recovered[kind] !== modes.includes(kind))) throw new Error('fixture login state differs');
}

// The forwarder has no browser or HTTP logic. Its separate PID makes SIGSTOP
// exercise a live socket stall rather than a refused connection.
const tcpForwarder = `
  const net = require('node:net');
  const backendPort = Number(process.argv[1]);
  const server = net.createServer((client) => {
    const backend = net.createConnection({ host: '127.0.0.1', port: backendPort });
    client.on('error', () => backend.destroy());
    backend.on('error', () => client.destroy());
    client.on('close', () => backend.destroy());
    backend.on('close', () => client.destroy());
    client.pipe(backend).pipe(client);
  });
  server.listen(0, '127.0.0.1', () => console.log(server.address().port));
`;

async function startForwarder(chrome, scope) {
  const env = scopedEnv(scope);
  const backendPort = new URL(chrome.endpoint).port;
  const child = spawn(process.execPath, ['-e', tcpForwarder, backendPort], {
    cwd: scope, env, stdio: ['ignore', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout });
  const done = new Promise((resolve) => child.once('exit', resolve));
  let port;
  try {
    port = await bounded(new Promise((resolve, reject) => {
      lines.once('line', resolve);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('forwarder exited before ready')));
    }), 3000, 'forwarder timeout');
  } catch (error) {
    child.kill('SIGKILL');
    throw error;
  } finally {
    lines.close();
  }
  if (!/^\d+$/.test(port)) {
    child.kill('SIGKILL');
    throw new Error('forwarder did not report a port');
  }
  return {
    endpoint: `http://127.0.0.1:${port}`,
    pid: child.pid,
    signal(value) { return child.kill(value); },
    async close() {
      child.kill('SIGCONT');
      child.kill('SIGTERM');
      try { await bounded(done, 500, 'forwarder stop timeout'); }
      catch { child.kill('SIGKILL'); await done; }
    },
  };
}

async function probe(endpoint) {
  const began = performance.now();
  try {
    const response = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(probeMs) });
    const data = await response.json();
    const ws = new URL(data.webSocketDebuggerUrl);
    if (!response.ok || !ws.pathname.startsWith('/devtools/browser/')) throw new Error('invalid CDP discovery');
    const forwarded = new URL(endpoint);
    ws.host = forwarded.host;
    return { ms: performance.now() - began, status: 'CDP_DISCOVERED', ws: ws.href };
  } catch (error) {
    const status = error.name === 'TimeoutError' ? 'PROBE_TIMEOUT' : 'PROBE_UNAVAILABLE';
    return { ms: performance.now() - began, status };
  }
}

async function selectBrowser({ preference, kind, forwarder, linux }) {
  if (preference !== 'mac') return { route: 'linux', decisions: ['linux'], endpoint: linux.chrome.endpoint };
  const { ws, ...evidence } = await probe(forwarder.endpoint);
  if (ws) {
    // A successful /json/version is followed by one real attachment. No
    // route changes are allowed after this function returns a connection.
    const began = performance.now();
    try {
      const browser = await playwright.chromium.connectOverCDP(ws, { timeout: 1000 });
      return { route: 'mac', decisions: ['mac'], browser, probe: evidence, attachMs: performance.now() - began };
    } catch {
      evidence.attachMs = performance.now() - began;
      evidence.status = 'ATTACH_UNAVAILABLE';
    }
  }
  if (kind === 'read') return { route: 'linux', decisions: ['mac', 'linux'], endpoint: linux.chrome.endpoint, probe: evidence };
  return { route: null, decisions: ['mac'], probe: evidence };
}

async function runTask({ kind, preference = 'mac', forwarder, linux, site, interrupt = false }) {
  const began = performance.now();
  const requestStart = site.requests.length;
  const selected = await selectBrowser({ preference, kind, forwarder, linux });
  const { route, decisions, probe: evidence, attachMs } = selected;
  const selectionMs = performance.now() - began;
  const result = { kind, preference, route, decisions, probe: evidence, attachMs, selectionMs };
  if (!route) return { ...result, status: 'WRITE_FALLBACK_DISABLED', requests: 0 };
  let browser = selected.browser;
  let paused = false;
  try {
    browser ??= await playwright.chromium.connectOverCDP(selected.endpoint, { timeout: 1000 });
    const page = browser.contexts()[0].pages()[0];
    page.setDefaultTimeout(3500);
    await page.goto(`${site.url}/me?inspect=1`, { waitUntil: 'domcontentloaded', timeout: 2500 });
    const auth = await authFromPage(page);
    const profileMarker = await page.evaluate(() => localStorage.getItem('fixture-profile'));
    const expectedAuth = route === 'mac' ? 'session' : 'persistent';
    Object.assign(result, { profileMarker, auth, profileMatches: profileMarker === route && auth[expectedAuth] });
    if (interrupt) {
      paused = forwarder.signal('SIGSTOP');
      const stepStart = performance.now();
      try {
        await bounded(page.title(), operationMs, 'pinned route interrupted');
        return { ...result, status: 'INTERRUPT_NOT_OBSERVED', stepMs: performance.now() - stepStart };
      } catch (error) {
        return { ...result, status: error.message === 'pinned route interrupted' ? 'PINNED_ROUTE_TIMEOUT' : 'PINNED_ROUTE_LOST',
          stepMs: performance.now() - stepStart, requests: site.requests.length - requestStart };
      }
    }
    if (kind === 'declared-write') {
      await page.goto(`${site.url}/reserve`, { waitUntil: 'domcontentloaded', timeout: 2500 });
      await page.locator('input[name=date]').fill(site.truth.reserve.date);
      await page.locator('[data-next="2"]').click();
      await page.locator('select[name=slot]').selectOption(site.truth.reserve.slot);
      await page.locator('[data-next="3"]').click();
      result.prepared = await page.locator('[data-step="3"]').isVisible();
    }
    return { ...result, status: 'DONE', requests: site.requests.length - requestStart, elapsedMs: performance.now() - began };
  } catch (error) {
    return { ...result, status: 'PINNED_ROUTE_LOST', error: sanitizedError(error), requests: site.requests.length - requestStart };
  } finally {
    if (paused) forwarder.signal('SIGCONT');
    if (browser) await bounded(browser.close(), 1000, 'browser disconnect timed out').catch(() => {});
  }
}

async function n4Sample(sample) {
  const scope = makeScope('r4-');
  const site = await startSite();
  let linux, mac, forwarder;
  let trial;
  try {
    linux = await openProfile(join(scope, 'l'));
    mac = await openProfile(join(scope, 'm'));
    await Promise.all([login(linux.page, site, ['persistent']), login(mac.page, site, ['session'])]);
    await Promise.all([
      linux.page.evaluate(() => localStorage.setItem('fixture-profile', 'linux')),
      mac.page.evaluate(() => localStorage.setItem('fixture-profile', 'mac')),
    ]);
    forwarder = await startForwarder(mac.chrome, join(scope, 'f'));
    const scenarios = {};
    const run = (kind, extras = {}) => runTask({ kind, site, linux, forwarder, ...extras });
    const pair = async (name) => { scenarios[name] = [await run('read'), await run('declared-write')]; };
    await pair('online');
    forwarder.signal('SIGSTOP');
    try { await pair('paused'); }
    finally { forwarder.signal('SIGCONT'); }
    scenarios.midflight = [await run('read', { interrupt: true }), await run('declared-write', { interrupt: true })];
    await mac.chrome.stop('SIGKILL');
    await pair('browserKilled');
    trial = { sample, distinctProfiles: linux.chrome.profile !== mac.chrome.profile,
      distinctChromeProcesses: linux.chrome.browserPid !== mac.chrome.browserPid,
      forwarderPid: forwarder.pid, scenarios, submissions: site.submissions,
      reservePosts: site.requests.filter(({ method, path }) => method === 'POST' && path === '/reserve').length };
  } finally {
    await forwarder?.close();
    await Promise.allSettled([linux?.chrome.stop(), mac?.chrome.stop()]);
    await site.close();
    const residual = await stopOwned(scope);
    if (trial) trial.residualProcesses = residual.length;
  }
  return trial;
}

async function n4() {
  const rows = [];
  for (let sample = 1; sample <= count; sample++) rows.push({ sample, ...(await observe(() => n4Sample(sample))) });
  const summaries = {};
  for (const scenario of ['online', 'paused', 'midflight', 'browserKilled']) {
    summaries[scenario] = {};
    for (const kind of ['read', 'declared-write']) {
      const samples = rows.flatMap((row) => row.scenarios?.[scenario].filter((value) => value.kind === kind) ?? []);
      const statuses = Object.fromEntries([...new Set(samples.map((row) => row.status))]
        .map((status) => [status, samples.filter((row) => row.status === status).length]));
      summaries[scenario][kind] = { statuses, probeMs: timedSummary(samples.flatMap((row) => row.probe ? [row.probe.ms] : [])),
        selectionMs: timedSummary(samples.map((row) => row.selectionMs)),
        stepMs: timedSummary(samples.flatMap((row) => row.stepMs === undefined ? [] : [row.stepMs])),
        elapsedMs: timedSummary(samples.flatMap((row) => row.elapsedMs === undefined ? [] : [row.elapsedMs])),
        fallbackCount: samples.filter((row) => row.route === 'linux').length };
    }
  }
  writeRaw('n4/routing.json', { samplesPerScenario: count, probeBudgetMs: probeMs, pinnedStepBudgetMs: operationMs,
    sourceAccessed: '2026-11-29', sources, summaries, rows });
}

function concise(result) {
  const failed = result.exit !== 0 || /(?:^|\n)### Error(?:\n|:)/.test(result.stdout);
  const text = `${result.stderr}\n${result.stdout}`;
  const failure = !failed ? undefined : /unsupported|not supported/i.test(text) ? 'UNSUPPORTED'
    : /timeout/i.test(text) ? 'TIMEOUT' : /denied|outside/i.test(text) ? 'PATH_REJECTED' : 'TOOL_ERROR';
  return { ok: !failed, exit: result.exit, ms: result.ms, failure };
}

async function importByCli(method, source, target, scope, site) {
  const began = performance.now();
  const file = join(scope, 'state.json');
  const sourceVisit = method === 'playwright-cli-origin-visit';
  const driverName = sourceVisit ? 'playwright-cli' : method;
  let a, b;
  await writeFile(file, '', { mode: 0o600 });
  try {
    a = await driver(driverName, { scope: join(scope, 'as'), endpoint: source.chrome.endpoint });
    b = await driver(driverName, { scope: join(scope, 'bs'), endpoint: target.chrome.endpoint });
    const attachedA = concise(await (method === 'agent-browser' ? a.run('connect', source.chrome.endpoint) : a.run('attach')));
    const attachedB = concise(await (method === 'agent-browser' ? b.run('connect', target.chrome.endpoint) : b.run('attach')));
    if (!attachedA.ok || !attachedB.ok) return { ok: false, attachedA, attachedB, ms: performance.now() - began };
    const visit = sourceVisit ? concise(await a.run('goto', `${site.url}/me?inspect=1`)) : undefined;
    if (visit && !visit.ok) return { ok: false, attachedA, attachedB, visit, ms: performance.now() - began };
    const save = concise(await (method === 'agent-browser' ? a.run('state', 'save', file) : a.run('state-save', file)));
    await chmod(file, 0o600);
    const stateFileBytes = (await stat(file)).size;
    if (!save.ok || !stateFileBytes) return { ok: false, attachedA, attachedB, visit, save, stateFileBytes, ms: performance.now() - began };
    const load = concise(await (method === 'agent-browser' ? b.run('state', 'load', file) : b.run('state-load', file)));
    return { ok: load.ok, attachedA, attachedB, visit, save, load, stateFileBytes, ms: performance.now() - began };
  } finally {
    await truncate(file, 0);
    await Promise.allSettled([a?.close(), b?.close()]);
  }
}

async function importCookies(source, target) {
  const first = await source.browser.newBrowserCDPSession();
  const second = await target.browser.newBrowserCDPSession();
  let cookiesSet = 0;
  const started = performance.now();
  try {
    const { cookies } = await first.send('Storage.getCookies');
    const parameters = cookies.filter(({ name }) => ['market_persistent', 'market_session'].includes(name))
      .map(({ name, value, domain, path, httpOnly, secure, sameSite, session, expires }) => ({
        name, value, domain, path, httpOnly, secure, sameSite, ...(session ? {} : { expires }),
      }));
    await second.send('Storage.setCookies', { cookies: parameters });
    cookiesSet = parameters.length;
  } finally {
    await Promise.allSettled([first.detach(), second.detach()]);
  }
  return { ok: cookiesSet === 2, cookiesSet, ms: performance.now() - started, transfer: 'cookies-only' };
}

async function importFullState(source, target, site) {
  const began = performance.now();
  if ([source.page, target.page].some((page) => new URL(page.url()).origin !== site.url)) {
    throw new Error('fixture origin does not match both CDP targets');
  }
  const cookieCopy = await importCookies(source, target);
  const readCDP = await source.page.context().newCDPSession(source.page);
  const writeCDP = await target.page.context().newCDPSession(target.page);
  const evaluate = async (session, expression) => {
    const { result, exceptionDetails } = await session.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error('CDP fixture storage evaluation failed');
    return result.value;
  };
  try {
    const storage = await evaluate(readCDP, `(async () => ({ local: localStorage.getItem('market-auth'), indexed: await idbRead() }))()`);
    const copied = await evaluate(writeCDP, `
      (async ({ local, indexed }) => {
        if (local) localStorage.setItem('market-auth', local);
        if (indexed) await idbWrite(indexed);
        return { localStorageCopied: !!local, indexedDBCopied: !!indexed };
      })(${JSON.stringify(storage)})
    `);
    return { ...cookieCopy, ...copied, ok: cookieCopy.ok && copied.localStorageCopied && copied.indexedDBCopied,
      ms: performance.now() - began, transfer: 'fixture-cookies-localStorage-indexedDB' };
  } finally {
    await Promise.allSettled([readCDP.detach(), writeCDP.detach()]);
  }
}

async function orderCount(page, site) {
  await page.goto(`${site.url}/orders`, { waitUntil: 'domcontentloaded' });
  const result = await page.waitForFunction(() => location.pathname === '/login' || document.querySelector('[data-order-id]'));
  await result.dispose();
  return page.locator('[data-order-id]').count();
}

async function rotate(source, target, site) {
  site.setRotation(true);
  await Promise.all([readAuth(source.page, site), readAuth(target.page, site)]);
  const refresh = source.page.waitForResponse((response) => new URL(response.url()).pathname === '/api/refresh');
  await source.page.locator('#fixture-refresh').click();
  const response = await refresh;
  await source.page.waitForFunction(() => document.documentElement.dataset.fixtureRefreshed === 'true');
  const [aAfter, bAfter] = await Promise.all([readAuth(source.page, site), readAuth(target.page, site)]);
  return { status: response.status(), aAfter, bAfter, bLoggedOut: Object.values(bAfter).every((value) => !value) };
}

async function n5Sample(method, sample) {
  const site = await startSite();
  const scope = makeScope('r5-');
  let source, target;
  let trial;
  try {
    const launched = await Promise.allSettled([
      openProfile(join(scope, 'a')).then(profile => { source = profile; }),
      openProfile(join(scope, 'b')).then(profile => { target = profile; }),
    ]);
    const failed = launched.find(({ status }) => status === 'rejected');
    if (failed) throw failed.reason;
    await login(source.page, site);
    const [aBefore, bBefore] = await Promise.all([readAuth(source.page, site), readAuth(target.page, site)]);
    let action;
    if (method === 'cdp') action = await importCookies(source, target);
    else if (method === 'cdp-full') action = await importFullState(source, target, site);
    else action = await importByCli(method, source, target, scope, site);
    const [aAfter, bAfter] = await Promise.all([readAuth(source.page, site), readAuth(target.page, site)]);
    const [sourceOrders, targetOrders] = await Promise.all([orderCount(source.page, site), orderCount(target.page, site)]);
    const rotation = sample === 1 ? await observe(() => rotate(source, target, site)) : null;
    trial = { sample, distinctProfiles: source.chrome.profile !== target.chrome.profile,
      distinctChromeProcesses: source.chrome.browserPid !== target.chrome.browserPid, action, aBefore, bBefore, aAfter,
      bAfter, parallelOrders: { sourceOrders, targetOrders, expected: site.truth.orders.length }, rotation,
      submissions: site.submissions, refreshRequests: site.requests.filter(({ path }) => path === '/api/refresh').length };
  } finally {
    await Promise.allSettled([source?.chrome.stop(), target?.chrome.stop()]);
    await site.close();
    const residual = await stopOwned(scope);
    if (trial) trial.residualProcesses = residual.length;
  }
  return trial;
}

async function n5(method) {
  const rows = [];
  for (let sample = 1; sample <= count; sample++) rows.push({ sample, ...(await observe(() => n5Sample(method, sample))) });
  const restored = Object.fromEntries(authModes.map((kind) => [kind, rows.filter((row) => row.bAfter?.[kind]).length]));
  const summary = { exportedAndImported: rows.filter((row) => row.action?.ok).length, restored,
    importMs: timedSummary(rows.flatMap((row) => row.action ? [row.action.ms] : [])),
    concurrentReads: rows.filter((row) => row.parallelOrders?.sourceOrders === row.parallelOrders?.expected &&
      row.parallelOrders?.targetOrders === row.parallelOrders?.expected && row.parallelOrders).length };
  writeRaw(`n5/${method}.json`, { method, samples: count, sourceAccessed: '2026-11-29', sources, summary, rows });
}

const [metric, selected] = process.argv.slice(2);
if (metric === 'n4') await n4();
else if (metric === 'n5') {
  if (selected && !methods.includes(selected)) throw new Error(`Unknown N5 method ${selected}`);
  for (const method of selected ? [selected] : methods) await n5(method);
} else throw new Error(`Usage: node routing.mjs n4 | n5 [${methods.join('|')}]`);
