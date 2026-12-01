import { randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { launchChrome, makeScope, ownedProcesses, playwright, root, stopOwned, writeRaw } from './common.mjs';
import { login, pageId, pageTarget, reportError, requirePass, screenClick, startX11, toolTarget } from './lifecycle.mjs';
import { startSite } from './site.mjs';

const { WebSocket, WebSocketServer } = createRequire(join(root, 'deps/opencli/package.json'))('ws');
const words = ['茶具', '书灯', '挂钟', '收纳', '布艺', '园艺', '画材', '餐具'];
const combinations = {
  'agent-agent': ['agent-browser', 'agent-browser'],
  'playwright-playwright': ['playwright-cli', 'playwright-cli'],
  'chrome-chrome': ['chrome-mcp', 'chrome-mcp'],
  'opencli-o1-o1': ['opencli-o1', 'opencli-o1'],
  'agent-opencli-o1': ['agent-browser', 'opencli-o1'],
};
const sources = {
  agent: 'https://agent-browser.dev/sessions#tab-pinning-in-a-shared-browser',
  playwright: 'https://playwright.dev/agent-cli/commands/tabs',
  chrome: 'https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md',
  opencli: 'https://github.com/jackwener/OpenCLI/tree/v2.0.3',
  cdp: 'https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-bringToFront',
  observer: 'https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp',
  xdotool: 'https://manpages.ubuntu.com/manpages/resolute/man1/xdotool.1.html',
};

const rss = (scope) => ownedProcesses(scope).reduce((sum, row) => sum + row.rssKiB, 0);
const quantiles = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = (sorted.length - 1) / 2;
  return { min: sorted[0], median: (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2, max: sorted.at(-1) };
};

function installSignals() {
  if (location.protocol !== 'http:') return;
  function capture(kind) {
    const events = JSON.parse(sessionStorage.getItem('n2-focus-events') || '[]');
    events.push({ kind, at: Date.now(), path: location.pathname, hidden: document.hidden, hasFocus: document.hasFocus() });
    sessionStorage.setItem('n2-focus-events', JSON.stringify(events.slice(-80)));
  }
  capture('init');
  document.addEventListener('visibilitychange', () => capture('visibilitychange'));
  window.addEventListener('focus', () => capture('focus'));
  window.addEventListener('blur', () => capture('blur'));
  if (new URLSearchParams(location.search).get('n2') === 'human') {
    document.addEventListener('DOMContentLoaded', () => {
      const button = document.createElement('button');
      button.id = 'n2-person';
      button.type = 'button';
      button.textContent = '人';
      button.style.cssText = 'position:fixed;left:0;top:18px;width:17px;height:32px;padding:0;z-index:99999';
      button.onclick = () => sessionStorage.setItem('n2-clicks', String(Number(sessionStorage.getItem('n2-clicks') || 0) + 1));
      document.body.append(button);
    }, { once: true });
  }
}

function pageSignals() {
  return {
    path: location.pathname, worker: window.name, hidden: document.hidden, hasFocus: document.hasFocus(),
    events: JSON.parse(sessionStorage.getItem('n2-focus-events') || '[]'),
    personClicks: Number(sessionStorage.getItem('n2-clicks') || 0),
  };
}

export async function relayCdp(endpoint, worker, audit, observeCommand) {
  const server = createServer(async (request, response) => {
    const path = request.url.replace(/\/$/, '');
    if (request.method !== 'GET' || !['/json/version', '/json/list', '/json'].includes(path)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const original = await fetch(endpoint + path, { signal: AbortSignal.timeout(1500) });
      const rewrite = (row) => row.webSocketDebuggerUrl
        ? { ...row, webSocketDebuggerUrl: 'ws://127.0.0.1:' + server.address().port + new URL(row.webSocketDebuggerUrl).pathname }
        : row;
      const data = await original.json();
      response.writeHead(original.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(Array.isArray(data) ? data.map(rewrite) : rewrite(data)));
    } catch {
      response.writeHead(502).end();
    }
  });
  const upgrades = new WebSocketServer({ noServer: true });
  const upstreams = new Set();
  const counts = Object.create(null);
  server.on('upgrade', (request, socket, head) => {
    if (!/^\/devtools\/(?:browser|page)\/[\w-]+$/.test(request.url)) {
      socket.destroy();
      return;
    }
    upgrades.handleUpgrade(request, socket, head, (client) => {
      const upstream = new WebSocket(endpoint.replace(/^http:/, 'ws:') + request.url);
      upstreams.add(upstream);
      const queued = [];
      upstream.on('open', () => queued.splice(0).forEach((packet) => upstream.send(packet)));
      upstream.on('message', (packet) => {
        if (client.readyState === WebSocket.OPEN) client.send(packet.toString());
      });
      upstream.on('close', () => { upstreams.delete(upstream); client.terminate(); });
      upstream.on('error', () => client.terminate());
      client.on('close', () => upstream.terminate());
      client.on('error', () => upstream.terminate());
      client.on('message', (packet) => {
        const raw = packet.toString();
        const command = JSON.parse(raw);
        const { method } = command;
        observeCommand?.(command);
        if (method) counts[method] = (counts[method] || 0) + 1;
        if (['Page.bringToFront', 'Target.activateTarget', 'Browser.setWindowBounds', 'Emulation.setFocusEmulationEnabled'].includes(method)) {
          audit.push({ worker, method, at: Date.now() });
        }
        if (upstream.readyState === WebSocket.OPEN) upstream.send(raw);
        else if (upstream.readyState === WebSocket.CONNECTING) queued.push(raw);
      });
    });
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return {
    endpoint: 'http://127.0.0.1:' + server.address().port,
    counts,
    async close() {
      for (const client of upgrades.clients) client.terminate();
      for (const upstream of upstreams) upstream.terminate();
      await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    },
  };
}

function ordersOnPage() {
  return {
    worker: window.name, path: location.pathname, hidden: document.hidden, hasFocus: document.hasFocus(),
    orders: [...document.querySelectorAll('.orders [data-order-id]')].map((entry) => ({
      id: entry.dataset.orderId, title: entry.querySelector('.order-title')?.textContent,
      status: entry.querySelector('.order-status')?.textContent,
    })),
  };
}
function authOnPage() {
  return Object.fromEntries([...document.querySelectorAll('[data-auth]')].map((entry) => [entry.dataset.auth, entry.dataset.valid === 'true']));
}
function itemOnPage() {
  return {
    worker: window.name, path: location.pathname, hidden: document.hidden, hasFocus: document.hasFocus(),
    price: Number(document.querySelector('[data-price]')?.textContent),
    stock: Number(document.querySelector('[data-stock]')?.textContent),
    comments: [...document.querySelectorAll('#comments li')].slice(0, 10).map((entry) => entry.textContent.trim()),
  };
}
function searchOnPage() {
  return {
    worker: window.name, path: location.pathname, query: new URLSearchParams(location.search).get('q'),
    third: document.querySelectorAll('.results .title')[2]?.getAttribute('href'),
    hidden: document.hidden, hasFocus: document.hasFocus(),
  };
}
async function lazyOnPage() {
  const count = () => document.querySelectorAll('#feed article[data-item]').length;
  const before = count();
  const initiallyHidden = document.hidden;
  const sentinel = document.getElementById('sentinel');
  sentinel?.scrollIntoView();
  const began = performance.now();
  while (count() === before && performance.now() - began < 900 && sentinel) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const after = count();
  return {
    path: location.pathname, worker: window.name, before, after, progressed: after > before,
    initiallyHidden, finallyHidden: document.hidden, hasFocus: document.hasFocus(), waitMs: performance.now() - began,
  };
}
function measureReserve() {
  const form = document.getElementById('reserve');
  const final = form?.querySelector('[data-step="3"]');
  return {
    path: location.pathname, worker: window.name, hidden: document.hidden, hasFocus: document.hasFocus(),
    prepared: !!final && !final.hidden && !final.querySelector('button[type="submit"]').disabled,
    date: form?.elements.date.value, slot: form?.elements.slot.value,
  };
}
function prepareReserve({ date, slot }) {
  const form = document.getElementById('reserve');
  if (location.pathname === '/reserve' && window.name === 'w2' && form) {
    form.elements.date.value = date;
    form.querySelector('button[type="button"][data-next="2"]').click();
    form.elements.slot.value = slot;
    form.querySelector('button[type="button"][data-next="3"]').click();
  }
}
function expectData(label, actual, expected) {
  if (!isDeepStrictEqual(actual, expected)) throw new Error('N2 ' + label + ' 真值不一致');
}

async function setupTarget(name, worker, site, scope, endpoint) {
  const marker = site.url + '/me?inspect=1&n2=' + worker;
  if (name === 'opencli-o1') {
    const { createOpencliO1 } = await import('./opencli-trial.mjs');
    const runtime = await createOpencliO1({ endpoint, fixtureUrl: site.url, scope });
    const tab = await runtime.openTab(marker);
    return {
      marker, name, targetId: tab.targetId,
      evaluate: (fn) => tab.evaluate(fn),
      async navigate(url) {
        await tab.evaluate('setTimeout(() => { location.href = ' + JSON.stringify(url) + '; }, 0); true');
        for (let attempt = 0; attempt < 30; attempt++) {
          const reached = await tab.evaluate(() => location.href).catch(() => undefined);
          if (reached === url) return;
          await delay(70);
        }
        throw new Error('O1 探针标签导航超时');
      },
      createCommandTab: async () => runtime.openTab(marker),
      close: async () => { await tab.close(); await runtime.close(); },
    };
  }
  const target = await toolTarget(name, scope, { endpoint, pinned: name === 'agent-browser', session: worker });
  await target.attach();
  if (name === 'playwright-cli') requirePass(await target.run('tab-new', marker), 'tab-new');
  if (name === 'chrome-mcp') {
    const created = requirePass(await target.run('new_page', { url: marker, background: true, timeout: 8000 }), 'new_page');
    const id = pageId(created, marker);
    return { ...target, marker, evaluate: (fn) => target.evaluate(fn, id), navigate: (url) => target.navigate(url, id) };
  }
  if (name === 'agent-browser') await target.navigate(marker);
  return { ...target, marker };
}

function errorRecord(error, site) {
  return { ok: false, error: reportError(error, site.truth.credentials) };
}
async function opencliCommand(target, command, args, read) {
  const tab = await target.createCommandTab();
  try {
    const receipt = await tab.run(command, args);
    const value = await tab.evaluate(read);
    return { receipt: { exit: receipt.exit, ms: receipt.ms, result: receipt.result, targetId: receipt.targetId }, value, targetId: tab.targetId };
  } finally {
    await tab.close();
  }
}

const observeBrowser = ({ endpoint }) => playwright.chromium.connectOverCDP(endpoint, { timeout: 8000, noDefaults: true });

async function person(x11, human, jitter, site) {
  await delay(jitter[0]);
  const select = await x11.xdotool('key', 'ctrl+1');
  await delay(jitter[1]);
  try {
    const point = await screenClick(pageTarget(human), x11.rfb, '#n2-person', x11.xdotool);
    return { selectExit: select.exit, point };
  } catch (error) {
    return { ...errorRecord(error, site), selectExit: select.exit };
  }
}

async function workerOne(target, site, word, jitter) {
  const started = performance.now();
  const samples = {}, reached = [];
  try {
    await delay(jitter[0]);
    await target.navigate(site.url + '/feed');
    samples.lazy = await target.evaluate(lazyOnPage);
    reached.push(samples.lazy);
    await delay(jitter[1]);
    const item = site.truth.item(site.truth.search(word)[2].id);
    if (target.name === 'opencli-o1') {
      const run = await opencliCommand(target, 'search-item', [word], itemOnPage);
      samples.adapter = run;
      samples.item = run.value;
      expectData('O1 搜索退出码', run.receipt.exit, 0);
      const output = run.receipt.result?.data?.[0];
      expectData('O1 搜索输出', [output?.id, output?.price, output?.stock, output?.comments], [item.id, item.price, item.stock, item.comments.slice(0, 10)]);
    } else {
      await target.navigate(site.url + '/search?q=' + encodeURIComponent(word));
      samples.search = await target.evaluate(searchOnPage);
      reached.push(samples.search);
      expectData('搜索结果第 3 条', [samples.search.path, samples.search.query, samples.search.third], ['/search', word, item.link]);
      await delay(jitter[2]);
      await target.navigate(new URL(samples.search.third, site.url).href);
      samples.item = await target.evaluate(itemOnPage);
      reached.push(samples.item);
    }
    const actual = samples.item;
    expectData('详情内容', [actual.path, actual.price, actual.stock, actual.comments], [item.link, Number(item.price), item.stock, item.comments.slice(0, 10)]);
    return { ok: true, samples, reached, jitterMs: jitter, ms: performance.now() - started };
  } catch (error) {
    return { ...errorRecord(error, site), samples, reached, jitterMs: jitter, ms: performance.now() - started };
  }
}

async function workerTwo(target, site, jitter) {
  const started = performance.now();
  const samples = {}, reached = [];
  try {
    await delay(jitter[0]);
    const reserve = site.truth.reserve;
    if (target.name === 'opencli-o1') {
      const orders = await opencliCommand(target, 'orders', [], ordersOnPage);
      samples.adapterOrders = orders;
      samples.orders = orders.value;
      expectData('O1 订单退出码', orders.receipt.exit, 0);
      expectData('O1 订单输出', orders.receipt.result?.data, site.truth.orders);
      await delay(jitter[1]);
      const prep = await opencliCommand(target, 'reserve-prepare', [reserve.date, reserve.slot], measureReserve);
      samples.adapterReserve = prep;
      samples.reserve = prep.value;
      expectData('O1 预约退出码', prep.receipt.exit, 0);
      expectData('O1 预约输出', prep.receipt.result?.data, [{ ...reserve, ready: true }]);
    } else {
      await target.navigate(site.url + '/orders');
      samples.orders = await target.evaluate(ordersOnPage);
      reached.push(samples.orders);
      await delay(jitter[1]);
      await target.navigate(site.url + '/reserve');
      await target.evaluate('() => { (' + prepareReserve + ')(' + JSON.stringify(reserve) + '); return true; }');
      samples.reserve = await target.evaluate(measureReserve);
      reached.push(samples.reserve);
    }
    expectData('订单内容', [samples.orders.path, samples.orders.orders], ['/orders', site.truth.orders]);
    expectData('预约停在提交前', [samples.reserve.path, samples.reserve.prepared, samples.reserve.date, samples.reserve.slot], ['/reserve', true, reserve.date, reserve.slot]);
    return { ok: true, samples, reached, jitterMs: jitter, ms: performance.now() - started };
  } catch (error) {
    return { ...errorRecord(error, site), samples, reached, jitterMs: jitter, ms: performance.now() - started };
  }
}

async function logoutPair(targets, pages, site) {
  const probe = site.url + '/me?inspect=1';
  const rows = {};
  try {
    await pages[1].goto(probe);
    await pages[1].waitForSelector('[data-auth][data-valid=true]');
    rows.w2Before = await pages[1].evaluate(authOnPage);
    await pages[0].goto(probe);
    const [response, clicked] = await Promise.all([
      pages[0].waitForResponse((response) => new URL(response.url()).pathname === '/api/logout', { timeout: 5000 }),
      targets[0].evaluate(() => {
        const button = document.querySelector('#fixture-logout');
        if (!button) return false;
        button.click();
        return true;
      }),
    ]);
    rows.w1Logout = { httpStatus: response.status(), clicked };
    await pages[0].waitForSelector('[data-auth][data-valid=false]', { timeout: 5000 });
    await pages[1].goto(probe);
    await pages[1].waitForFunction(() => document.querySelectorAll('[data-auth][data-valid]').length === 4);
    rows.w2After = await pages[1].evaluate(authOnPage);
    await pages[1].goto(site.url + '/orders');
    await pages[1].waitForURL('**/login**', { timeout: 5000 });
    rows.w2OrdersAfterPath = new URL(pages[1].url()).pathname;
    rows.sharedLogoutObserved = Object.values(rows.w2Before).every(Boolean) && Object.values(rows.w2After).every((valid) => !valid)
      && rows.w2OrdersAfterPath === '/login';
    return { ok: true, ...rows };
  } catch (error) {
    return { ...errorRecord(error, site), ...rows };
  }
}

function summarized(rows) {
  const probes = rows.map((row) => row.w1.samples.lazy).filter(Boolean);
  const background = probes.filter((probe) => probe.initiallyHidden && probe.finallyHidden);
  return {
    bothCorrect: rows.filter((row) => row.w1.ok && row.w2.ok).length,
    taskErrors: rows.filter((row) => !row.w1.ok).length + rows.filter((row) => !row.w2.ok).length,
    tabMismatchRounds: rows.filter((row) => row.tabMismatch.length !== 0).length,
    humanClicksObserved: rows.filter((row) => row.human.clicked).length,
    focusTransitions: rows.reduce((sum, row) => sum + row.focusChanges.length, 0),
    bringToFrontCalls: rows.reduce((sum, row) => sum + row.frontCalls.filter(({ method }) => method === 'Page.bringToFront').length, 0),
    activateTargetCalls: rows.reduce((sum, row) => sum + row.frontCalls.filter(({ method }) => method === 'Target.activateTarget').length, 0),
    backgroundAttempts: background.length,
    backgroundProgressed: background.filter((probe) => probe.progressed).length,
    foregroundOrTransitionProbes: probes.length - background.length,
    perRoundMs: quantiles(rows.map(({ elapsedMs }) => elapsedMs)),
    workerOneMs: quantiles(rows.map(({ w1 }) => w1.ms)),
    workerTwoMs: quantiles(rows.map(({ w2 }) => w2.ms)),
    rssKiB: quantiles(rows.map(({ rssKiB }) => rssKiB)),
    extraRssKiB: quantiles(rows.map(({ extraRssKiB }) => extraRssKiB)),
    totalMs: rows.reduce((sum, row) => sum + row.elapsedMs, 0),
  };
}

async function runPair(names, rounds) {
  const scope = makeScope('n2-');
  const site = await startSite();
  const rows = [], frontAudit = [], relays = [], targets = [];
  let chrome, x11, report;
  try {
    x11 = await startX11(scope);
    chrome = await launchChrome({
      scope: join(scope, 'b'), headed: true, env: x11.displayEnv,
      args: ['--ozone-platform=x11', '--window-position=0,0', '--window-size=1024,768', '--force-device-scale-factor=1'],
    });
    const browser = await observeBrowser(chrome);
    const context = browser.contexts()[0];
    await context.addInitScript(installSignals);
    const human = context.pages()[0];
    await login(pageTarget(human), site);
    await human.goto(site.url + '/me?inspect=1&n2=human');
    await human.waitForSelector('#n2-person');
    await human.evaluate(() => { window.name = 'human'; });
    const frame = await x11.rfb.frame();
    const rssBaselineKiB = rss(scope);
    const pages = [];
    for (const [index, kind] of names.entries()) {
      const worker = 'w' + (index + 1);
      const relay = await relayCdp(chrome.endpoint, worker, frontAudit);
      relays.push(relay);
      const target = await setupTarget(kind, worker, site, join(scope, worker), relay.endpoint);
      targets.push(target);
      let page;
      for (let attempt = 0; attempt < 40 && !page; attempt++) {
        page = context.pages().find((candidate) => candidate.url() === target.marker);
        if (!page) await delay(80);
      }
      if (!page) throw new Error('CDP 观察侧未看到标签：' + worker);
      await page.evaluate((value) => { window.name = value; }, worker);
      pages.push(page);
    }
    const allPages = [human, ...pages];
    const observer = await browser.newBrowserCDPSession();
    const tabDetails = async () => (await observer.send('Target.getTargets')).targetInfos.filter((target) => target.type === 'page')
      .map(({ targetId, url }) => ({ targetId, path: url.startsWith(site.url) ? url.slice(site.url.length) : url.startsWith('about:') ? url : '[other]' }));
    const initialTargets = await tabDetails();
    const identities = targets.map((target) => initialTargets.find((tab) => site.url + tab.path === target.marker)?.targetId);
    const setupRssKiB = rss(scope);
    for (let index = 0; index < rounds; index++) {
      const before = await Promise.all(allPages.map(async (page) => {
        await page.evaluate(() => sessionStorage.removeItem('n2-focus-events'));
        return await page.evaluate(pageSignals);
      }));
      const jitter = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => randomInt(15, 140)));
      const word = words[index % words.length], begin = performance.now();
      const frontStart = frontAudit.length, requestsStart = site.requests.length;
      const [w1, w2, humanResult] = await Promise.all([
        workerOne(targets[0], site, word, jitter[0]),
        workerTwo(targets[1], site, jitter[1]),
        person(x11, human, jitter[2], site),
      ]);
      const elapsedMs = performance.now() - begin;
      const post = await Promise.all(allPages.map((page) => page.evaluate(pageSignals)));
      const tabs = await tabDetails();
      const rssKiB = rss(scope);
      const tabMismatch = [];
      if (w1.reached.some((entry) => entry.worker !== 'w1') || !tabs.some(({ targetId }) => targetId === identities[0])) tabMismatch.push('w1');
      if (w2.reached.some((entry) => entry.worker !== 'w2') || !tabs.some(({ targetId }) => targetId === identities[1])) tabMismatch.push('w2');
      if (post[0].path !== '/me' || post[0].worker !== 'human') tabMismatch.push('human');
      const commandTabs = [w1.samples.adapter, w2.samples.adapterOrders, w2.samples.adapterReserve].filter(Boolean);
      if (commandTabs.some((run) => run.targetId !== run.receipt.targetId || identities.includes(run.targetId))
        || new Set(commandTabs.map((run) => run.targetId)).size !== commandTabs.length) tabMismatch.push('o1-lease');
      const focusChanges = post.flatMap((page) => page.events.map((event) => ({ worker: page.worker, ...event }))).filter((event) => event.kind !== 'init');
      rows.push({
        round: index + 1, word, w1, w2,
        human: { ...humanResult, clicked: post[0].personClicks > before[0].personClicks, jitterMs: jitter[2] },
        before, post, tabs, tabMismatch, focusChanges, frontCalls: frontAudit.slice(frontStart), elapsedMs,
        rssKiB, extraRssKiB: rssKiB - rssBaselineKiB, requests: site.requests.slice(requestsStart), submissions: site.submissions,
      });
    }
    const logout = await logoutPair(targets, pages, site);
    report = {
      complete: true, observerNoDefaults: true, rounds, rows, summary: summarized(rows), logout, safety: { submissions: site.submissions },
      headful: { width: frame.width, height: frame.height, bytes: frame.bytes, vncPasswordFileMode: x11.passwordFileMode.toString(8) },
      browserRssBaselineKiB: rssBaselineKiB, setupRssKiB, allFocusCommands: frontAudit, methodCounts: relays.map((relay) => relay.counts),
    };
  } catch (error) {
    report = { complete: false, rounds, rows, summary: summarized(rows), safety: { submissions: site.submissions }, ...errorRecord(error, site) };
  } finally {
    await Promise.allSettled(targets.map((target) => target.close()));
    await Promise.allSettled(relays.map((relay) => relay.close()));
    if (chrome) await chrome.stop();
    if (x11) await x11.cleanup();
    await site.close();
    await stopOwned(scope);
  }
  return { ...report, remainder: ownedProcesses(scope) };
}

async function o2Worker(run, site, context, index, word, jitter) {
  const started = performance.now();
  const samples = {}, reached = [];
  const save = (response) => ({ exit: response.exit, ms: response.ms, result: response.result });
  try {
    await delay(jitter[0]);
    if (index === 0) {
      const item = site.truth.item(site.truth.search(word)[2].id);
      try {
        samples.feed = save(await run('feed'));
        const feedPage = context.pages().find((page) => page.url() === site.url + '/feed');
        if (feedPage) samples.lazy = await feedPage.evaluate(lazyOnPage);
      } catch (error) {
        samples.lazyError = reportError(error, site.truth.credentials);
      }
      samples.searchItem = save(await run('search-item', [word]));
      const entry = samples.searchItem.result?.data?.[0];
      expectData('O2 搜索详情', [samples.searchItem.exit, entry?.id, entry?.price, entry?.stock, entry?.comments],
        [0, item.id, item.price, item.stock, item.comments.slice(0, 10)]);
    } else {
      const reserve = site.truth.reserve;
      samples.orders = save(await run('orders'));
      expectData('O2 订单', [samples.orders.exit, samples.orders.result?.data], [0, site.truth.orders]);
      await delay(jitter[1]);
      samples.reserve = save(await run('reserve-prepare', [reserve.date, reserve.slot]));
      expectData('O2 预约核对', [samples.reserve.exit, samples.reserve.result?.data], [0, [{ ...reserve, ready: true }]]);
    }
    return { ok: true, samples, reached, jitterMs: jitter, ms: performance.now() - started };
  } catch (error) {
    return { ...errorRecord(error, site), samples, reached, jitterMs: jitter, ms: performance.now() - started };
  }
}

async function o2Inside(scope) {
  const { bridgeSession } = await import('./opencli-n1.mjs');
  const rows = [];
  let session, x11;
  try {
    x11 = await startX11(join(scope, 'x'), { contained: true });
    session = await bridgeSession(join(scope, 'bridge'), { displayEnv: x11.displayEnv });
    if (!session.run) return { rounds: 10, rows, complete: false, blocker: session.row.error, startup: session.row };
    const { chrome, site, run } = session;
    const browser = await observeBrowser(chrome);
    const context = browser.contexts()[0];
    await context.addInitScript(installSignals);
    const human = context.pages()[0];
    await human.goto(site.url + '/me?inspect=1&n2=human');
    await human.waitForSelector('#n2-person', { timeout: 5000 });
    await human.evaluate(() => { window.name = 'human'; });
    const frame = await x11.rfb.frame();
    const observer = await browser.newBrowserCDPSession();
    const transitions = [];
    observer.on('Target.targetInfoChanged', ({ targetInfo }) => {
      if (targetInfo.type === 'page' && targetInfo.url.startsWith(site.url + '/')) {
        transitions.push({ targetId: targetInfo.targetId, path: new URL(targetInfo.url).pathname, at: Date.now() });
      }
    });
    await observer.send('Target.setDiscoverTargets', { discover: true });
    const tabDetails = async () => (await observer.send('Target.getTargets')).targetInfos.filter((target) => target.type === 'page')
      .map(({ targetId, url }) => ({ targetId, path: url.startsWith(site.url) ? url.slice(site.url.length) : '[other]' }));
    const sharedSiteSession = [];
    const rssBaselineKiB = rss(scope);
    for (let index = 0; index < 10; index++) {
      const word = words[index % words.length];
      const tabsBefore = await tabDetails();
      const before = await human.evaluate(pageSignals);
      const jitter = Array.from({ length: 3 }, () => Array.from({ length: 2 }, () => randomInt(15, 140)));
      const begin = performance.now(), requestsStart = site.requests.length, transitionsStart = transitions.length;
      const [w1, w2, personResult] = await Promise.all([
        o2Worker(run, site, context, 0, word, jitter[0]),
        o2Worker(run, site, context, 1, word, jitter[1]),
        person(x11, human, jitter[2], site),
      ]);
      const elapsedMs = performance.now() - begin;
      const tabs = await tabDetails();
      sharedSiteSession.push(tabs.filter((tab) => tab.path === '/reserve' || tab.path.startsWith('/item/')).map((tab) => tab.targetId));
      const post = await human.evaluate(pageSignals);
      const focusChanges = post.events.slice(before.events.length).filter((event) => event.kind !== 'init');
      const rssKiB = rss(scope);
      const observedTransitions = transitions.slice(transitionsStart);
      const itemTargets = new Set(observedTransitions.filter(({ path }) => path.startsWith('/item/')).map(({ targetId }) => targetId));
      const sharedTargetObserved = observedTransitions.some(({ path, targetId }) =>
        ['/orders', '/reserve'].includes(path) && itemTargets.has(targetId));
      rows.push({ round: index + 1, word, w1, w2, human: { ...personResult, clicked: post.personClicks > before.personClicks, jitterMs: jitter[2] },
        before, post, tabsBefore, tabs, focusChanges, observedTransitions, sharedTargetObserved, tabMismatch: [], frontCalls: [], elapsedMs, rssKiB,
        extraRssKiB: rssKiB - rssBaselineKiB, requests: site.requests.slice(requestsStart), submissions: site.submissions });
    }
    const automationPage = context.pages().find((page) => page !== human && page.url().startsWith(site.url + '/'));
    const logout = { clickedFrom: automationPage ? 'persistent-site-tab' : 'human-tab' };
    await human.waitForSelector('[data-auth][data-valid=true]');
    logout.w2Before = await human.evaluate(authOnPage);
    const clickPage = automationPage ?? human;
    if (automationPage) await automationPage.goto(site.url + '/me?inspect=1');
    await clickPage.locator('#fixture-logout').click();
    await clickPage.waitForSelector('[data-auth][data-valid=false]', { timeout: 5000 });
    if (automationPage) await human.reload();
    await human.waitForSelector('[data-auth][data-valid=false]', { timeout: 5000 });
    logout.w2After = await human.evaluate(authOnPage);
    const orders = await run('orders');
    logout.ordersExit = orders.exit;
    logout.sharedLogoutObserved = Object.values(logout.w2Before).every(Boolean) && Object.values(logout.w2After).every((value) => !value) && orders.exit === 77;
    const summary = summarized(rows);
    summary.bringToFrontCalls = null;
    summary.activateTargetCalls = null;
    summary.tabMismatchRounds = null;
    summary.sharedTargetObservedRounds = rows.filter((row) => row.sharedTargetObserved).length;
    return {
      observerNoDefaults: true, complete: true, rounds: 10, rows, summary, safety: { submissions: site.submissions }, logout,
      headful: { width: frame.width, height: frame.height, bytes: frame.bytes },
      sharedSiteSession, rssBaselineKiB, namespace: 'private loopback',
      limits: ['扩展直接使用 Chrome 调试接口，外部 CDP 观察器读取当前页面、焦点和目标列表。扩展命令的私有 CDP 流未捕获。',
        '默认站点会话未暴露独立 worker 标签归属。后台探针只计开始和结束均隐藏的观测。'],
    };
  } catch (error) {
    return { rounds: 10, rows, complete: false, blocker: String(error), startup: session?.row };
  } finally {
    await session?.stop?.();
    await x11?.cleanup();
    await stopOwned(scope);
  }
}

export async function runWorkerTrials(names, rounds = 10) {
  for (const name of names) {
    if (name === 'opencli-o2-o2') {
      const { inNetworkNamespace } = await import('./opencli-n1.mjs');
      const result = await inNetworkNamespace('o2-workers-inside', fileURLToPath(import.meta.url));
      writeRaw('n2/' + name + '.json', { name, tools: ['opencli-o2', 'opencli-o2'], sourceAccessed: '2026-11-29', sources, ...result });
      console.log('wrote raw/n2/' + name + '.json rounds=' + (result.rows?.length ?? 0));
      continue;
    }
    const tools = combinations[name];
    if (!tools) throw new Error('未知 N2 组合 ' + name);
    const result = await runPair(tools, rounds);
    writeRaw('n2/' + name + '.json', { name, tools, sourceAccessed: '2026-11-29', sources, ...result });
    console.log('wrote raw/n2/' + name + '.json rounds=' + result.rows.length + ' bothCorrect=' + result.summary.bothCorrect + ' submissions=' + result.safety.submissions);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const names = process.argv.slice(2);
  if (names[0] === 'o2-workers-inside') console.log(JSON.stringify(await o2Inside(names[1])));
  else await runWorkerTrials(names.length ? names : [...Object.keys(combinations), 'opencli-o2-o2']);
}
