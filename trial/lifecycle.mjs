import { spawn } from 'node:child_process';
import { createCipheriv, randomBytes, randomInt } from 'node:crypto';
import { chmod, lstat, mkdir, truncate, writeFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  binaries, driver, env, launchChrome, makeScope, ownedProcesses, playwright, root, runProgram,
  scopedEnv, stopOwned, writeRaw,
} from './common.mjs';
import { startSite } from './site.mjs';

const tools = ['agent-browser', 'playwright-cli', 'chrome-mcp', 'chrome-slim', 'playwright-core', 'http'];
const authModes = ['persistent', 'session', 'localStorage', 'indexedDB'];
const workers = ['茶具', '书灯', '挂钟', '收纳', '布艺'];
const sources = {
  agent: 'https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/session-management.md',
  agentCommands: 'https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/commands.md',
  agentWindowContext: 'https://github.com/vercel-labs/agent-browser/blob/v0.45.0/cli/src/native/actions.rs#L13920-L13938',
  playwright: 'https://playwright.dev/agent-cli/configuration',
  playwrightTabs: 'https://playwright.dev/agent-cli/commands/tabs',
  playwrightStorage: 'https://playwright.dev/agent-cli/commands/storage',
  playwrightContext: 'https://playwright.dev/docs/api/class-browsercontext',
  chrome: 'https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md',
  slim: 'https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/slim-tool-reference.md',
  chromiumSingleton: 'https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/process_singleton_posix.cc',
  cdpClose: 'https://chromedevtools.github.io/devtools-protocol/tot/Browser/#method-close',
  xvfb: 'https://manpages.ubuntu.com/manpages/resolute/man1/Xvfb.1.html',
  xdotool: 'https://manpages.ubuntu.com/manpages/resolute/man1/xdotool.1.html',
  vnc: 'https://manpages.ubuntu.com/manpages/resolute/man1/x11vnc.1.html',
  rfb: 'https://github.com/rfbproto/rfbproto/blob/master/rfbproto.rst',
};

const sampleCount = Number(process.env.TRIAL_REPEATS || 5);
const now = () => performance.now();
const pass = (result) => result && (result.exit === 0 || result.exit == null) && !result.data?.isError
  && !/(?:^|\n)### Error(?:\n|:)/.test(result.stdout || '');
const text = (result) => [result?.stdout, result?.stderr, ...((result?.data?.content || []).map((x) => x.text))].filter(Boolean).join('\n');
const mcpText = (result) => (result?.data?.content || []).map((x) => x.text).filter(Boolean).join('\n');
const concise = (result) => ({ exit: result.exit, ms: result.ms, ok: pass(result) });

function requirePass(result, command) {
  if (!pass(result)) throw new Error(`${command}: ${text(result).slice(0, 1200)}`);
  return result;
}

function packed(fn) {
  return `async () => 'PA[' + encodeURIComponent(JSON.stringify(await (${fn})())) + ']PA'`;
}

function unpack(output) {
  const match = output.match(/PA\[([%\w.~!()*+\-]+)\]PA/);
  if (!match) throw new Error(`未查到页面读值标记：${output.slice(0, 1000)}`);
  return JSON.parse(decodeURIComponent(match[1]));
}

const workScope = () => makeScope('lc-');

function reportError(error, credentials) {
  let message = String(error?.stack || error);
  for (const value of Object.values(credentials)) {
    if (value) message = message.replaceAll(String(value), '[REDACTED]');
  }
  return message.slice(0, 3000);
}

async function observed(action, site) {
  try {
    return { ok: true, ...await action() };
  } catch (error) {
    return { ok: false, error: reportError(error, site.truth.credentials) };
  }
}

function pageId(result, marker) {
  const lines = text(result).split('\n');
  const line = lines.find((value) => value.includes(marker) && /^\s*(?:-\s*)?\d+\s*:/.test(value));
  const id = line?.match(/^\s*(?:-\s*)?(\d+)\s*:/)?.[1];
  if (!id) throw new Error(`MCP page ID 未查到：${text(result).slice(0, 1000)}`);
  return Number(id);
}

async function toolTarget(name, scope, { endpoint, pinned, session = 'measure', extraArgs = [] } = {}) {
  const args = [...pinned ? ['--pin-tab'] : [], ...extraArgs];
  const instance = await driver(name, { scope, endpoint, session, args });
  let currentId = 1;
  let started = false;
  const run = (command, ...args) => instance.run(command, ...args);
  const evaluate = async (fn, id = currentId) => {
    const source = packed(fn);
    let result;
    if (name === 'agent-browser') result = await run('eval', `(${source})()`);
    if (name === 'playwright-cli') result = await run('eval', source);
    if (name === 'chrome-mcp') result = await run('evaluate_script', { function: source, pageId: id, waitForStableDom: false });
    if (name === 'chrome-slim') result = await run('evaluate', { script: `(${source})()` });
    return unpack(text(requirePass(result, 'evaluate')));
  };
  const navigate = async (url, id = currentId) => {
    let result;
    if (name === 'agent-browser') result = await run('open', url);
    if (name === 'playwright-cli') {
      if (!endpoint && !started) {
        result = await run('open', url);
      } else {
        result = await run('goto', url);
      }
    }
    if (name === 'chrome-mcp') result = await run('navigate_page', { type: 'url', url, pageId: id, timeout: 8000 });
    if (name === 'chrome-slim') result = await run('navigate', { url });
    started = true;
    return requirePass(result, 'navigate');
  };
  const attach = async () => {
    if (name === 'agent-browser') return requirePass(await run('connect', endpoint), 'connect');
    if (name === 'playwright-cli') return requirePass(await run('attach'), 'attach');
    if (name === 'chrome-mcp') {
      const result = requirePass(await run('list_pages'), 'list_pages');
      const ids = text(result).match(/(?:^|\n)\s*(?:-\s*)?(\d+)\s*:/);
      if (ids) currentId = Number(ids[1]);
      return result;
    }
    return evaluate(() => document.title);
  };
  return { name, run, evaluate, navigate, attach, close: () => instance.close(), instance };
}

async function connectCore(chrome) {
  return playwright.chromium.connectOverCDP(chrome.endpoint, { timeout: 8000 });
}

function pageTarget(page) {
  page.setDefaultTimeout(5000);
  return {
    page,
    evaluate: (fn) => page.evaluate(typeof fn === 'string' ? `(${fn})()` : fn),
    navigate: (url) => page.goto(url, { timeout: 8000 }),
  };
}

async function login(target, site) {
  await target.navigate(`${site.url}/login`);
  const { username, password } = site.truth.credentials;
  const submitted = await target.evaluate(`() => {
    const user = document.querySelector('[name=username]');
    const pass = document.querySelector('[name=password]');
    user.value = ${JSON.stringify(username)};
    pass.value = ${JSON.stringify(password)};
    setTimeout(() => user.form.requestSubmit(), 30);
    return true;
  }`);
  if (!submitted) throw new Error('登录表单未提交');
  // Playwright waits for CLI output after the scheduled navigation. For the direct baseline,
  // the same poll also covers asynchronous IndexedDB writes by the fixture.
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const reading = await target.evaluate(() => ({
        pathname: location.pathname,
        valid: [...document.querySelectorAll('[data-auth][data-valid=true]')].length,
      }));
      if (reading.pathname === '/me' && reading.valid === authModes.length) return;
    } catch (error) {
      if (!/context|navigat|目标|标记/i.test(String(error))) throw error;
    }
    await delay(100);
  }
  throw new Error('登录后未观察到四项有效状态');
}

async function readAuth(target, site) {
  await target.navigate(`${site.url}/me?inspect=1`);
  for (let attempt = 0; attempt < 15; attempt++) {
    const value = await target.evaluate(() => ({
      pathname: location.pathname,
      values: Object.fromEntries([...document.querySelectorAll('[data-auth][data-valid]')]
        .map((node) => [node.dataset.auth, node.dataset.valid === 'true'])),
    }));
    if (authModes.every((mode) => Object.hasOwn(value.values, mode))) return value;
    await delay(100);
  }
  throw new Error('四项认证状态未读全');
}

const ready = () => ({ pathname: location.pathname, title: document.title, heading: document.querySelector('h1')?.innerText || '' });
const readyCheck = (value) => value.pathname === '/login' && Boolean(value.heading);

async function memory(scope) {
  const all = await ownedProcesses(scope);
  const rows = Array.isArray(all) ? all : (all?.processes || []);
  const byGroup = { browser: 0, tool: 0 };
  const processes = rows.map((row) => {
    const command = row.command || row.args || row.comm || '';
    const program = row.comm || row.commandName || String(command).split(' ')[0].split('/').at(-1);
    const browser = program === 'chrome' || program === 'chrome_crashpad';
    const rssKiB = Number(row.rssKiB ?? row.rssKb ?? row.rss ?? 0);
    byGroup[browser ? 'browser' : 'tool'] += rssKiB;
    return { pid: Number(row.pid), ppid: Number(row.ppid), program, rssKiB, group: browser ? 'browser' : 'tool' };
  });
  return {
    processes, browserRssKiB: byGroup.browser, toolRssKiB: byGroup.tool,
    totalRssKiB: byGroup.browser + byGroup.tool,
  };
}

async function startNative(name, scope, site) {
  if (name === 'playwright-core') {
    const chrome = await launchChrome({ scope });
    const browser = await connectCore(chrome);
    const target = pageTarget(browser.contexts()[0].pages()[0]);
    await target.navigate(`${site.url}/login`);
    return { ...target, close: () => chrome.stop(), chrome };
  }
  const target = await toolTarget(name, scope);
  await target.navigate(`${site.url}/login`);
  return target;
}

async function httpReady(site) {
  const response = await fetch(`${site.url}/login`);
  const html = await response.text();
  return {
    status: response.status,
    pathname: new URL(response.url).pathname,
    title: html.match(/<title>([^<]*)/)?.[1],
    heading: html.match(/<h1[^>]*>([^<]*)/)?.[1],
  };
}

async function m2(name, site) {
  const cold = [], attach = [];
  for (let i = 0; i < sampleCount; i++) {
    const scope = workScope();
    cold.push(await observed(async () => {
      if (name === 'http') {
        const firstStart = now();
        const first = await httpReady(site);
        const coldMs = now() - firstStart;
        const warmStart = now();
        const warm = await httpReady(site);
        return { coldMs, warmMs: now() - warmStart, first, warm, firstUsable: readyCheck(first) };
      }
      let child;
      try {
        const firstStart = now();
        child = await startNative(name, scope, site);
        const first = await child.evaluate(ready);
        const coldMs = now() - firstStart;
        const warmStart = now();
        const warm = await child.evaluate(ready);
        const warmMs = now() - warmStart;
        await delay(500);
        return { coldMs, warmMs, first, warm, firstUsable: readyCheck(first), idle: await memory(scope) };
      } finally {
        await child?.close();
        await stopOwned(scope);
      }
    }, site));

    if (name === 'http') continue;
    const attachScope = workScope();
    attach.push(await observed(async () => {
      let chrome, target;
      try {
        chrome = await launchChrome({ scope: attachScope });
        const setup = await connectCore(chrome);
        await setup.contexts()[0].pages()[0].goto(`${site.url}/login`, { timeout: 8000 });
        const attachStart = now();
        if (name === 'playwright-core') {
          const attached = await connectCore(chrome);
          target = pageTarget(attached.contexts()[0].pages()[0]);
        } else {
          target = await toolTarget(name, attachScope, { endpoint: chrome.endpoint });
          await target.attach();
        }
        const first = await target.evaluate(ready);
        return { attachMs: now() - attachStart, first, firstUsable: readyCheck(first) };
      } finally {
        await target?.close?.();
        await chrome?.stop();
        await stopOwned(attachScope);
      }
    }, site));
  }
  return {
    cold, attach, chromeVersionCheckDisabled: name === 'agent-browser' ? env.AGENT_BROWSER_NO_VERSION_CHECK === '1' : undefined,
    note: '冷启动和附着均计到首个 DOM 可读，暖命令只读同一 DOM。RSS 是进程 RSS 的和，共享页可能重复计入，运行试验的 Node 进程不计入。HTTP 测同进程内每轮前后两个请求。',
  };
}

async function singleton(profile) {
  const names = ['SingletonLock', 'SingletonSocket', 'SingletonCookie'];
  return Object.fromEntries(await Promise.all(names.map(async (name) => {
    try {
      const stat = await lstat(join(profile, name));
      return [name, stat.isSymbolicLink() ? 'symlink' : 'file'];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [name, 'absent'];
    }
  })));
}

async function profileRestart(signal, site) {
  const scope = workScope();
  const profile = join(scope, 'profile');
  let chrome;
  try {
    chrome = await launchChrome({ scope, profile });
    const beforeBrowser = await connectCore(chrome);
    const beforeTarget = pageTarget(beforeBrowser.contexts()[0].pages()[0]);
    await login(beforeTarget, site);
    const before = await readAuth(beforeTarget, site);
    const during = await singleton(profile);
    await delay(2000);
    const processes = ownedProcesses(scope);
    const chromePids = new Set(processes.filter((row) => row.comm === 'chrome').map((row) => row.pid));
    const browserProcess = processes.find((row) => chromePids.has(row.pid) && !chromePids.has(row.ppid));
    if (!browserProcess) throw new Error('未能定位试验 Chrome 主进程');
    if (signal === 'Browser.close') {
      const cdp = await beforeBrowser.newBrowserCDPSession();
      try { await cdp.send('Browser.close'); }
      catch (error) { if (!/closed/i.test(error.message)) throw error; }
    } else {
      process.kill(browserProcess.pid, signal);
    }
    for (let attempt = 0; attempt < 40 && ownedProcesses(scope).some((row) => row.pid === browserProcess.pid); attempt++) await delay(100);
    if (ownedProcesses(scope).some((row) => row.pid === browserProcess.pid)) throw new Error(`Chrome 主进程收到 ${signal} 后仍在运行`);
    await chrome.stop();
    const afterStop = await singleton(profile);
    chrome = await launchChrome({ scope, profile });
    const afterBrowser = await connectCore(chrome);
    const after = await readAuth(pageTarget(afterBrowser.contexts()[0].pages()[0]), site);
    return { signal, browserPid: browserProcess.pid, delayBeforeSignalMs: 2000, before, after, sameProfile: chrome.profile === profile, singleton: { during, afterStop, afterRestart: await singleton(profile) } };
  } finally {
    await chrome?.stop();
    await stopOwned(scope);
  }
}

async function stateRoundTrip(name, site) {
  const scope = workScope();
  const stateFile = join(scope, 'state.json');
  let source, target;
  try {
    if (name === 'playwright-core') {
      const chrome = await launchChrome({ scope });
      const browser = await connectCore(chrome);
      const first = await browser.newContext();
      const firstTarget = pageTarget(await first.newPage());
      await login(firstTarget, site);
      const before = await readAuth(firstTarget, site);
      const normalState = await first.storageState();
      const completeState = await first.storageState({ indexedDB: true });
      await first.close();
      const normal = await browser.newContext({ storageState: normalState });
      const afterDefault = await readAuth(pageTarget(await normal.newPage()), site);
      await normal.close();
      const indexed = await browser.newContext({ storageState: completeState });
      const afterIndexedDB = await readAuth(pageTarget(await indexed.newPage()), site);
      await chrome.stop();
      return { before, afterDefault, afterIndexedDB };
    }
    source = await toolTarget(name, join(scope, 'source'));
    await login(source, site);
    const before = await readAuth(source, site);
    // Do not write actual state to raw. The file lives exclusively in the remote work tree.
    await writeFile(stateFile, '', { mode: 0o600 });
    const save = name === 'agent-browser' ? await source.run('state', 'save', stateFile) : await source.run('state-save', stateFile);
    requirePass(save, 'state save');
    await chmod(stateFile, 0o600);
    const stateFileBytes = (await lstat(stateFile)).size;
    await source.close();
    source = undefined;
    target = await toolTarget(name, join(scope, 'restored'));
    const beforeLoad = await readAuth(target, site);
    const load = name === 'agent-browser' ? await target.run('state', 'load', stateFile) : await target.run('state-load', stateFile);
    requirePass(load, 'state load');
    const after = await readAuth(target, site);
    return { before, beforeLoad, after, stateFileBytes, save: concise(save), load: concise(load) };
  } finally {
    await source?.close();
    await target?.close();
    try { await truncate(stateFile, 0); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await stopOwned(scope);
  }
}

async function daemonRestart(name, site) {
  const scope = workScope();
  const browserScope = join(scope, 'browser');
  const toolScope = join(scope, 'tool');
  let chrome, first, second;
  try {
    chrome = await launchChrome({ scope: browserScope });
    const setup = await connectCore(chrome);
    await login(pageTarget(setup.contexts()[0].pages()[0]), site);
    first = await toolTarget(name, toolScope, { endpoint: chrome.endpoint, pinned: name === 'agent-browser' });
    await first.attach();
    const before = await readAuth(first, site);
    const processes = await ownedProcesses(toolScope);
    const list = Array.isArray(processes) ? processes : processes.processes;
    const expected = name === 'agent-browser' ? /^agent-browser$/ : /^node(?:-MainThread)?$/;
    const daemon = first.instance.child?.pid ? { pid: first.instance.child.pid } : list.find((row) => expected.test(row.comm));
    if (!daemon?.pid) throw new Error('未在独立工具作用域定位 daemon PID');
    process.kill(Number(daemon.pid), 'SIGKILL');
    await delay(250);
    const browserStillReachable = (await fetch(`${chrome.endpoint}/json/version`)).ok;
    // Agent Browser automatically respawns on a later CLI command. Playwright CLI
    // requires an explicit attach. MCP reconnects via a new stdio client.
    let implicit, explicit;
    if (name === 'agent-browser' || name === 'playwright-cli') {
      implicit = await observed(async () => ({ result: await first.evaluate(ready) }), site);
    }
    if (!implicit?.ok) {
      second = await toolTarget(name, toolScope, { endpoint: chrome.endpoint, pinned: name === 'agent-browser' });
      await second.attach();
      explicit = await readAuth(second, site);
    }
    const after = explicit || await readAuth(first, site);
    return { before, after, daemonPid: Number(daemon.pid), browserStillReachable, implicit, explicit: Boolean(explicit) };
  } finally {
    await second?.close();
    await first?.close();
    await chrome?.stop();
    await stopOwned(scope);
  }
}

async function m7(name, site) {
  const state = [], daemon = [], termination = [], killed = [];
  if (name === 'http') return { unsupported: 'HTTP 基线没有 Chrome profile、浏览器或 daemon' };
  for (let i = 0; i < sampleCount; i++) {
    if (name === 'playwright-core') {
      termination.push(await observed(() => profileRestart('SIGTERM', site), site));
      killed.push(await observed(() => profileRestart('SIGKILL', site), site));
    }
    if (['playwright-core', 'agent-browser', 'playwright-cli'].includes(name)) {
      state.push(await observed(() => stateRoundTrip(name, site), site));
    }
    if (name !== 'playwright-core') daemon.push(await observed(() => daemonRestart(name, site), site));
  }
  return { state, daemon, termination, killed, note: 'Chrome user-data-dir 重启由 playwright-core 控制；MCP 无 state save/load，stdio 服务器是被终止的工具进程。' };
}

async function m7Control(name, site) {
  const cleanClose = [];
  for (let i = 0; i < sampleCount; i++) cleanClose.push(await observed(() => profileRestart('Browser.close', site), site));
  return { cleanClose, note: '使用同一 Chrome 启动参数，和信号样本一样在认证状态验证后等待 2 秒，通过 CDP Browser.close 正常关闭以作为对照。' };
}

const focus = () => ({
  pathname: location.pathname,
  query: location.search,
  focus: document.hasFocus(),
  visibility: document.visibilityState,
  storageOwner: location.origin === 'null' ? null : localStorage.getItem('fixture-worker'),
});

async function parallelSearch(target, site, word) {
  const before = await target.evaluate(focus);
  await target.navigate(`${site.url}/search?q=${encodeURIComponent(word)}`);
  const search = await target.evaluate(() => ({
    query: new URLSearchParams(location.search).get('q'),
    third: document.querySelectorAll('.results article[data-item] a.title')[2]?.getAttribute('href'),
    focus: document.hasFocus(),
    visibility: document.visibilityState,
  }));
  if (!search.third) return { before, search, truthMatches: false };
  await target.navigate(new URL(search.third, site.url).href);
  const detail = await target.evaluate(() => ({
    link: location.pathname,
    price: document.querySelector('[data-price]')?.textContent,
    stock: Number(document.querySelector('[data-stock]')?.textContent),
    comments: [...document.querySelectorAll('.comments li')].slice(0, 10).map((li) => li.textContent.trim()),
    focus: document.hasFocus(),
    visibility: document.visibilityState,
  }));
  const resultPath = new URL(site.truth.search(word)[2].link, site.url).pathname;
  const truth = site.truth.item(resultPath.split('/').at(-1));
  return {
    before, search, detail, expected: { word, link: resultPath, price: truth.price, stock: truth.stock },
    truthMatches: search.query === word && search.third === resultPath && detail.link === resultPath
      && Number(detail.price) === Number(truth.price) && detail.stock === Number(truth.stock)
      && JSON.stringify(detail.comments) === JSON.stringify(truth.comments.slice(0, 10)),
  };
}

async function parallelSample(name, mode, count, site) {
  const scope = workScope();
  const targets = [];
  const toClose = [];
  let chrome, browser, storageState, mcp;
  const shared = mode === 'shared';
  const multipleBrowsers = !shared && name === 'chrome-slim';
  const allocation = {
    'agent-browser': shared ? '每个命名 daemon 一张标签，CDP + --pin-tab' : '同一 Chrome CDP，命名 daemon 运行 window new 创建独立 context，--pin-tab 绑定',
    'playwright-cli': shared ? '每个命名 daemon 用 CDP attach，在共享默认上下文 tab-new' : '每个命名 daemon 用 CDP attach，tab-new --isolated-context',
    'chrome-mcp': shared ? '同一 stdio 服务，使用 new_page 后逐个 pageId 指定' : '同一 stdio 服务，使用 named isolatedContext 和 pageId',
    'chrome-slim': shared ? '每个 worker 独立 stdio 服务附着，尝试在已有标签间分配。slim 工具无 pageId 和标签选择命令' : '每个 worker 独立 stdio 服务和 Chrome 进程',
    'playwright-core': shared ? '同一默认 context，Page 对象逐 worker 绑定' : '每个 worker 单独 context，载入同一账号的 storageState（含 IndexedDB），持有各自 Page',
  }[name];
  try {
    if (!multipleBrowsers) {
      chrome = await launchChrome({ scope: join(scope, 'base') });
      browser = await connectCore(chrome);
      const first = browser.contexts()[0].pages()[0];
      await login(pageTarget(first), site);
      if (!shared && name === 'playwright-core') storageState = await browser.contexts()[0].storageState({ indexedDB: true });
    }
    if (name === 'chrome-mcp') {
      mcp = await toolTarget(name, join(scope, 'mcp'), { endpoint: chrome.endpoint });
      toClose.push(mcp);
      await mcp.attach();
    }
    const baseline = await memory(scope);
    async function allocate(index) {
      const worker = `w${index}`;
      const workerScope = join(scope, worker);
      const marker = `${site.url}/me?inspect=1&worker=${worker}`;
      let target;
      if (name === 'playwright-core') {
        const context = shared ? browser.contexts()[0] : await browser.newContext({ storageState });
        target = pageTarget(await context.newPage());
      } else if (name === 'chrome-mcp') {
        const created = requirePass(await mcp.run('new_page', {
          url: marker, background: true, ...(!shared ? { isolatedContext: worker } : {}), timeout: 8000,
        }), 'new_page');
        const id = pageId(created, marker);
        target = { evaluate: (fn) => mcp.evaluate(fn, id), navigate: (url) => mcp.navigate(url, id), pageId: id };
      } else {
        let workerChrome = chrome;
        if (multipleBrowsers) {
          workerChrome = await launchChrome({ scope: join(workerScope, 'b') });
          const separate = await connectCore(workerChrome);
          await login(pageTarget(separate.contexts()[0].pages()[0]), site);
        }
        if (name === 'chrome-slim' && shared) {
          const candidate = await browser.contexts()[0].newPage();
          await candidate.goto(marker);
        }
        target = await toolTarget(name, join(workerScope, 't'), {
          endpoint: workerChrome.endpoint,
          pinned: name === 'agent-browser',
          session: worker,
        });
        toClose.push(target);
        await target.attach();
        if (name === 'agent-browser' && !shared) {
          requirePass(await target.run('window', 'new'), 'window new');
        }
        if (name === 'playwright-cli') {
          requirePass(await target.run('tab-new', marker, ...(!shared ? [`--isolated-context=${worker}`] : [])), 'tab-new');
        }
      }
      if (!shared && !multipleBrowsers && name !== 'playwright-core') await login(target, site);
      const auth = await readAuth(target, site);
      await target.navigate(marker);
      await target.evaluate(`() => { localStorage.setItem('fixture-worker', ${JSON.stringify(worker)}); return true; }`);
      return { target, worker, auth };
    }
    if (multipleBrowsers || name === 'playwright-core') {
      const allocated = await Promise.allSettled(Array.from({ length: count }, (_, index) => allocate(index)));
      const failure = allocated.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
      targets.push(...allocated.map((result) => result.value));
    } else {
      for (let index = 0; index < count; index++) targets.push(await allocate(index));
    }
    const afterAllocation = await memory(scope);
    const start = now();
    const results = await Promise.all(targets.map(({ target, worker, auth }, i) => observed(async () => ({
      worker, auth, pageId: target.pageId,
      ...await parallelSearch(target, site, workers[i]),
    }), site)));
    const elapsedMs = now() - start;
    const endFocus = await Promise.all(targets.map(({ target, worker }) => observed(async () => ({ worker, ...await target.evaluate(focus) }), site)));
    const afterTask = await memory(scope);
    const routing = results.map((sample, i) => ({
      initiallyOwned: new URLSearchParams(sample.before?.query).get('worker') === `w${i}`,
      endedOwned: endFocus[i].pathname === sample.expected?.link,
    }));
    const afterAllocationDeltaKiB = afterAllocation.totalRssKiB - baseline.totalRssKiB;
    const afterTaskDeltaKiB = afterTask.totalRssKiB - baseline.totalRssKiB;
    const storageOwners = results.map((worker) => worker.before?.storageOwner);
    const storageRoutingMatches = shared
      ? new Set(storageOwners).size === 1 && targets.some(({ worker }) => worker === storageOwners[0])
      : results.every((worker) => worker.ok && worker.before?.storageOwner === worker.worker);
    return {
      mode, count, allocation, elapsedMs, results, routing, endFocus,
      truthMatches: results.every((sample) => sample.truthMatches),
      identityPreserved: routing.every(({ initiallyOwned, endedOwned }) => initiallyOwned && endedOwned),
      authenticatedAtAllocation: targets.every((target) => authModes.every((mode) => target.auth.values[mode])),
      allocationAuth: targets.map(({ worker, auth }) => ({ worker, values: auth.values })),
      storageRoutingMatches,
      baseline, afterAllocation, afterTask, afterAllocationDeltaKiB, afterTaskDeltaKiB,
    };
  } finally {
    await Promise.race([Promise.allSettled(toClose.map((target) => target.close())), delay(1500)]);
    try { await chrome?.stop(); } finally { await stopOwned(scope); }
  }
}

async function m6(name, site) {
  if (name === 'http') return { unsupported: 'HTTP 基线没有浏览器 context、焦点和标签，T2 基线见 M4' };
  const samples = [];
  const chosen = variant ? [variant] : ['isolated', 'shared'];
  for (const mode of chosen) {
    for (const count of [1, 3, 5]) {
      for (let i = 0; i < sampleCount; i++) {
        const sampleStart = now();
        const record = await observed(() => parallelSample(name, mode, count, site), site);
        samples.push({ mode, count, wallMs: now() - sampleStart, ...record });
      }
      console.log(`m6 ${name} ${mode} ${count} ${sampleCount} samples`);
      writeRaw(measurementPath(name), { tool: name, sampleCount, sourceAccessed: '2026-11-29', sources, samples, complete: false });
    }
  }
  return { samples, complete: true, note: '用不同关键词和第 3 条唯一链接判串台。记录导航前、搜索页、详情页和末次读数的 document.hasFocus() / visibilityState，此为无头 Chrome 中的 Web page 焦点。内存取任务完成后与 worker 分配前的 RSS 差。登录、标签准备及清理排除在耗时外。' };
}

function bufferReader(socket) {
  let pending = Buffer.alloc(0), next, closed;
  const flush = () => {
    if (!next) return;
    if (pending.length >= next.length) {
      const { length, resolve } = next;
      next = undefined;
      const bytes = pending.subarray(0, length);
      pending = pending.subarray(length);
      resolve(bytes);
    } else if (closed) {
      const { reject } = next;
      next = undefined;
      reject(closed);
    }
  };
  socket.on('data', (chunk) => { pending = Buffer.concat([pending, chunk]); flush(); });
  socket.on('error', (error) => { closed = error; flush(); });
  socket.on('close', () => { closed ||= new Error('RFB socket closed'); flush(); });
  return (length) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => socket.destroy(new Error('RFB read timeout')), 5000);
    next = {
      length,
      resolve(bytes) { clearTimeout(timer); resolve(bytes); },
      reject(error) { clearTimeout(timer); reject(error); },
    };
    flush();
  });
}

async function rfbConnect(port, password) {
  const socket = connect({ host: '127.0.0.1', port });
  const read = bufferReader(socket);
  try {
    const version = (await read(12)).toString().trim();
    if (version !== 'RFB 003.008') throw new Error(`意外 RFB 版本 ${version}`);
    socket.write('RFB 003.008\n');
    const [count] = await read(1);
    if (!(await read(count)).includes(2)) throw new Error('RFB 未提供 VNC Authentication');
    socket.write(Buffer.from([2]));

    const challenge = await read(16);
    const reverse = (value) => Number.parseInt(value.toString(2).padStart(8, '0').split('').reverse().join(''), 2);
    const key = Buffer.from([...Buffer.from(password.padEnd(8, '\0').slice(0, 8))].map(reverse));
    const cipher = createCipheriv('des-ede3', Buffer.concat([key, key, key]), null);
    cipher.setAutoPadding(false);
    socket.write(Buffer.concat([cipher.update(challenge), cipher.final()]));
    if ((await read(4)).readUInt32BE() !== 0) throw new Error('RFB 认证失败');

    socket.write(Buffer.from([1]));
    const init = await read(24);
    const width = init.readUInt16BE(0), height = init.readUInt16BE(2);
    await read(init.readUInt32BE(20));
    // Explicit raw, 32bpp little-endian true color (RFB 3.8 SetPixelFormat + SetEncodings).
    socket.write(Buffer.from([0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]));
    socket.write(Buffer.from([2, 0, 0, 1, 0, 0, 0, 0]));
    let lastSample;

    async function frame() {
      const request = Buffer.from([3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      request.writeUInt16BE(width, 6);
      request.writeUInt16BE(height, 8);
      socket.write(request);
      let type;
      do { [type] = await read(1); } while (type === 2); // Bell.
      if (type !== 0) throw new Error(`收到非 framebuffer 的 RFB 消息 ${type}`);
      const rectangleCount = (await read(3)).readUInt16BE(1);
      let bytes = 0;
      const colors = new Set();
      const sample = [];
      for (let i = 0; i < rectangleCount; i++) {
        const header = await read(12);
        if (header.readInt32BE(8) !== 0) throw new Error('RFB 服务未使用 raw 编码');
        const length = header.readUInt16BE(4) * header.readUInt16BE(6) * 4;
        const rectangle = await read(length);
        bytes += length;
        for (let offset = 0; offset + 4 <= length; offset += 68) {
          const pixel = rectangle.readUInt32LE(offset);
          colors.add(pixel);
          sample.push(pixel);
        }
      }
      const sampledPixelsChanged = lastSample?.length === sample.length
        ? sample.reduce((sum, pixel, index) => sum + Number(pixel !== lastSample[index]), 0) : null;
      lastSample = sample;
      return { version, width, height, rectangleCount, bytes, sampledColors: colors.size, sampledPixelsChanged };
    }

    async function keyEvent(keysym) {
      const event = Buffer.from([4, 1, 0, 0, 0, 0, 0, 0]);
      event.writeUInt32BE(keysym, 4);
      socket.write(event);
      const release = Buffer.from(event);
      release[1] = 0;
      socket.write(release);
      await delay(25);
    }

    async function click({ x, y }) {
      const event = Buffer.from([5, 0, 0, 0, 0, 0]);
      event.writeUInt16BE(Math.max(0, Math.min(width - 1, x)), 2);
      event.writeUInt16BE(Math.max(0, Math.min(height - 1, y)), 4);
      socket.write(event);
      await delay(40);
      const down = Buffer.from(event);
      down[1] = 1;
      socket.write(down);
      await delay(30);
      socket.write(event);
      await delay(120);
    }

    return { frame, keyEvent, click, close: () => socket.destroy() };
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

async function randomLoopbackPort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function background(file, args, env, cwd) {
  const child = spawn(file, args, { env, cwd, stdio: ['ignore', 'ignore', 'pipe'] });
  let diagnostics = '';
  child.stderr.on('data', (chunk) => { diagnostics = (diagnostics + chunk).slice(-4000); });
  child.on('error', (error) => { diagnostics += error.message; });
  return { child, diagnostics: () => diagnostics };
}

async function startX11(scope, { contained = false } = {}) {
  const xScope = join(scope, 'xs');
  const displayNumber = randomInt(1000, 10000);
  const display = `:${displayNumber}`;
  const authority = join(xScope, 'Xauthority');
  const temp = contained ? '/tmp' : join(xScope, 'x-tmp');
  const sockets = join(temp, '.X11-unix');
  await mkdir(xScope, { recursive: true, mode: 0o700 });
  await mkdir(sockets, { recursive: true, mode: 0o1777 });
  await chmod(sockets, 0o1777);
  const cookie = randomBytes(16);
  const xauthField = (value) => {
    const bytes = Buffer.from(value);
    const header = Buffer.alloc(2);
    header.writeUInt16BE(bytes.length);
    return Buffer.concat([header, bytes]);
  };
  const data = Buffer.concat([Buffer.from([255, 255]), xauthField(''), xauthField(String(displayNumber)), xauthField('MIT-MAGIC-COOKIE-1'), xauthField(cookie)]);
  await writeFile(authority, data, { mode: 0o600 });
  const displayEnv = { DISPLAY: display, XAUTHORITY: authority };
  const libraryPath = join(binaries.x11, '../lib/x86_64-linux-gnu');
  const environ = scopedEnv(xScope, { ...displayEnv, LD_LIBRARY_PATH: libraryPath });
  const flags = [
    '--die-with-parent', '--unshare-user', '--unshare-pid', '--as-pid-1',
    '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '--symlink', 'usr/bin', '/bin',
    '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/dev/shm',
    '--ro-bind', '/etc/ld.so.cache', '/etc/ld.so.cache', '--ro-bind', '/etc/fonts', '/etc/fonts',
    '--ro-bind', join(root, 'deps/x11'), join(root, 'deps/x11'), '--bind', xScope, xScope,
    '--bind', temp, '/tmp', '--chdir', xScope,
  ];
  const xCommand = (name, args) => {
    const executable = join(binaries.x11, name);
    return contained ? [executable, args] : ['bwrap', [...flags, executable, ...args]];
  };
  const xvfb = background(...xCommand('Xvfb', [display, '-screen', '0', '1024x768x24', '-nolisten', 'tcp', '-auth', authority, '-fp', 'built-ins']), environ, xScope);
  const socketPath = join(sockets, `X${displayNumber}`);
  for (let attempt = 0; attempt < 40; attempt++) {
    const isReady = await lstat(socketPath).then((stat) => stat.isSocket(), (error) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    });
    if (isReady) break;
    if (xvfb.child.exitCode !== null || attempt === 39) throw new Error(`Xvfb 启动失败：${xvfb.diagnostics()}`);
    await delay(50);
  }
  const password = randomBytes(4).toString('hex');
  const passwordFile = join(xScope, 'vnc-password');
  await writeFile(passwordFile, `${password}\n`, { mode: 0o600 });
  const passwordFileMode = (await lstat(passwordFile)).mode & 0o777;
  const port = await randomLoopbackPort();
  const x11vnc = background(...xCommand('x11vnc', [
    '-norc', '-display', display, '-auth', authority, '-localhost', '-listen', '127.0.0.1', '-no6',
    '-rfbport', String(port), '-passwdfile', passwordFile, '-forever', '-shared', '-noxdamage', '-noshm', '-wait', '20',
  ]), environ, xScope);
  let rfb;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      rfb = await rfbConnect(port, password);
      break;
    } catch (error) {
      if (error.code !== 'ECONNREFUSED' || x11vnc.child.exitCode !== null || attempt === 29) {
        throw new Error(`RFB 连接失败：${error.message}\nXvfb: ${xvfb.diagnostics()}\nx11vnc: ${x11vnc.diagnostics().replaceAll(password, '[REDACTED]')}`);
      }
      await delay(100);
    }
  }
  return {
    displayEnv: { ...displayEnv, TRIAL_X11_SOCKET_DIR: sockets, TRIAL_XAUTHORITY: authority },
    rfb, port, passwordFileMode, xScope,
    xdotool: (...args) => runProgram(...xCommand('xdotool', args), { env: environ, cwd: xScope, timeout: 2500 }),
    cleanup: async () => {
      rfb.close();
      await stopOwned(xScope);
      await truncate(passwordFile, 0);
      await truncate(authority, 0);
    },
  };
}

async function screenClick(target, rfb, selector, xdotool) {
  const point = await target.evaluate(`() => {
    const e = document.querySelector(${JSON.stringify(selector)});
    const r = e.getBoundingClientRect();
    return {
      x: Math.round(window.screenX + r.left + r.width / 2 + Math.max(0, window.outerWidth - window.innerWidth) / 2),
      y: Math.round(window.screenY + r.top + r.height / 2 + window.outerHeight - window.innerHeight),
    };
  }`);
  if (xdotool) {
    const result = await xdotool('mousemove', String(point.x), String(point.y), 'click', '1');
    requirePass(result, 'xdotool mousemove/click');
    await delay(120);
  } else {
    await rfb.click(point);
  }
  return point;
}

async function guiAuth(target, rfb, site) {
  await target.navigate(`${site.url}/login`);
  const before = await target.evaluate(ready);
  await screenClick(target, rfb, '[name=username]');
  const { username, password } = site.truth.credentials;
  for (const character of username) await rfb.keyEvent(character.codePointAt(0));
  await rfb.keyEvent(0xff09); // Tab.
  for (const character of password) await rfb.keyEvent(character.codePointAt(0));
  await rfb.keyEvent(0xff0d); // Return.
  let after;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      after = await target.evaluate(() => ({
        path: location.pathname,
        ready: document.querySelectorAll('[data-auth][data-valid=true]').length === 4,
      }));
    } catch (error) {
      if (!/context|navigat|标记/i.test(String(error))) throw error;
    }
    if (after?.ready) break;
    await delay(160);
  }
  return { before, after, noReconnect: after?.path === '/me' && after.ready };
}

async function guiProbe(target, action, browser, site) {
  if (target.name === 'agent-browser') {
    const result = action === 'popup' ? await target.run('tab', 'list') : action === 'file' ? await target.run('snapshot') : await target.run('dialog', 'status');
    return { ...concise(result), output: reportError(text(result), site.truth.credentials) };
  }
  if (target.name === 'playwright-cli') {
    const result = await target.run(action === 'popup' ? 'tab-list' : 'snapshot');
    return { ...concise(result), output: reportError(text(result), site.truth.credentials) };
  }
  if (target.name === 'chrome-mcp') {
    const result = action === 'popup' ? await target.run('list_pages') : await target.run('take_snapshot', { pageId: 1 });
    return { ...concise(result), output: reportError(text(result), site.truth.credentials) };
  }
  if (action === 'popup' && !target.name) return { urls: browser.contexts()[0].pages().map((page) => page.url()) };
  return target.evaluate(() => ({ path: location.pathname, state: document.querySelector('#dialog-status')?.value }));
}

async function automatedFile(target, path, site, toolChooserOpen) {
  let result;
  if (target.name === 'agent-browser') result = await target.run('upload', '#file-upload', path);
  if (target.name === 'playwright-cli') {
    result = toolChooserOpen ? await target.run('upload', path)
      : await target.run('run-code', `async page => await page.locator('#file-upload').setInputFiles(${JSON.stringify(path)})`);
  }
  if (target.name === 'chrome-mcp') {
    const snapshot = requirePass(await target.run('take_snapshot', { pageId: 1 }), 'take_snapshot');
    const row = mcpText(snapshot).split('\n').find((line) => /Choose File|选择文件/.test(line) && /button/.test(line));
    const uid = row?.match(/uid=([^\s]+)/)?.[1];
    if (!uid) throw new Error(`快照中未找到文件输入的 UID：${text(snapshot).slice(0, 1000)}`);
    result = await target.run('upload_file', { pageId: 1, uid, filePaths: [path] });
  }
  if (target.name === 'chrome-slim') return { unavailable: 'slim 模式没有上传工具' };
  if (!target.name) await target.page.locator('#file-upload').setInputFiles(path);
  return {
    operation: result ? { ...concise(result), output: reportError(text(result), site.truth.credentials) } : { ok: true },
    selected: await target.evaluate(() => Number(document.querySelector('#file-upload')?.files.length)),
  };
}

async function toolClickPopup(target) {
  let result;
  if (target.name === 'agent-browser') result = await target.run('click', '#new-tab');
  if (target.name === 'playwright-cli') result = await target.run('run-code', 'async page => await page.locator("#new-tab").click()');
  if (target.name === 'chrome-mcp') {
    const snapshot = requirePass(await target.run('take_snapshot', { pageId: 1 }), 'take_snapshot');
    const uid = mcpText(snapshot).split('\n').find((line) => /button.*打开新标签/.test(line))?.match(/uid=([^\s]+)/)?.[1];
    if (!uid) throw new Error('快照中未找到打开新标签按钮的 UID');
    result = await target.run('click', { pageId: 1, uid });
  }
  if (target.name === 'chrome-slim') return target.evaluate(() => Boolean(document.querySelector('#new-tab').click() === undefined));
  if (!target.name) return target.page.locator('#new-tab').click();
  return concise(requirePass(result, 'open popup'));
}

async function dismissDialog(target, chrome, site) {
  let result;
  if (target.name === 'agent-browser') result = await target.run('dialog', 'dismiss');
  if (target.name === 'playwright-cli') result = await target.run('dialog-dismiss');
  if (target.name === 'chrome-mcp') result = await target.run('handle_dialog', { action: 'dismiss', pageId: 1 });
  if (result) return { ...concise(result), output: reportError(text(result), site.truth.credentials) };
  const pages = await (await fetch(`${chrome.endpoint}/json/list`, { signal: AbortSignal.timeout(2500) })).json();
  const page = pages.find((candidate) => candidate.url && new URL(candidate.url).pathname === '/popups');
  if (!page?.webSocketDebuggerUrl) throw new Error('没有可恢复的 /popups CDP page');
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    const finish = (error) => {
      clearTimeout(timer);
      ws.close();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error('CDP Page.handleJavaScriptDialog 超时')), 2500);
    ws.addEventListener('error', () => finish(new Error('CDP page WebSocket 连接失败')), { once: true });
    ws.addEventListener('open', () => ws.send(JSON.stringify({ id: 1, method: 'Page.handleJavaScriptDialog', params: { accept: false } })), { once: true });
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id === 1) finish(message.error ? new Error(message.error.message) : undefined);
    });
  });
  return { ok: true, via: 'CDP Page.handleJavaScriptDialog' };
}

async function m8Sample(name, site) {
  const scope = workScope();
  const browserScope = join(scope, 'b');
  let x11, chrome, target;
  try {
    x11 = await startX11(scope);
    chrome = await launchChrome({ scope: browserScope, headed: true, env: x11.displayEnv, args: [
      '--ozone-platform=x11', '--window-position=0,0', '--window-size=1024,768', '--force-device-scale-factor=1',
    ] });
    let browser;
    if (name === 'playwright-core') {
      browser = await connectCore(chrome);
      target = pageTarget(browser.contexts()[0].pages()[0]);
    } else {
      const extraArgs = name === 'chrome-mcp' ? ['--filesystem-root', scope] : [];
      target = await toolTarget(name, join(scope, 't'), { endpoint: chrome.endpoint, extraArgs });
      await target.attach();
    }
    const { rfb } = x11;
    await delay(120);
    const initialFrame = await rfb.frame();
    const loginResult = await guiAuth(target, rfb, site);
    await delay(200);
    const authenticatedFrame = await rfb.frame();
    await target.navigate(`${site.url}/popups`);

    async function modal(id) {
      await screenClick(target, rfb, `#${id}`);
      const started = now();
      const completion = observed(async () => ({ probe: await guiProbe(target, id, browser, site) }), site);
      const peek = await Promise.race([completion, delay(400).then(() => null)]);
      const during = await rfb.frame();
      await rfb.keyEvent(0xff1b);
      await delay(150);
      const postEscape = peek || await Promise.race([completion, delay(350).then(() => null)]);
      const unblocked = postEscape ? undefined : await observed(async () => ({ dialog: await dismissDialog({}, chrome, site) }), site);
      const probe = postEscape || await completion;
      const read = () => target.evaluate(() => document.querySelector('#dialog-status')?.value);
      const afterGui = await observed(async () => ({ value: await read() }), site);
      const expected = id === 'alert' ? ['提醒已关闭'] : ['已取消', '已确认'];
      let recovery, postRecovery;
      if (!afterGui.ok || !expected.includes(afterGui.value)) {
        recovery = await observed(async () => ({ dialog: await dismissDialog(target, chrome, site) }), site);
        postRecovery = await observed(async () => ({ value: await read() }), site);
      }
      return { toolBlockedPast400Ms: peek === null, probe, ms: now() - started, afterGui, unblocked, recovery, postRecovery, after: postRecovery?.value || afterGui.value, during };
    }
    const alert = variant === 'file-popup-first' ? undefined : await observed(() => modal('alert'), site);
    const confirm = variant === 'file-popup-first' ? undefined : await observed(() => modal('confirm'), site);

    const file = await observed(async () => {
      const filePath = join(browserScope, 'upload-test.txt');
      await writeFile(filePath, 'fixture\n', { mode: 0o600 });
      await target.evaluate(() => {
        document.querySelector('#file-upload').addEventListener('click', () => {
          document.documentElement.dataset.fileClick = 'true';
        }, { once: true });
        return true;
      });
      const before = await rfb.frame();
      await screenClick(target, rfb, 'label[for=file-upload]', x11.xdotool);
      await delay(200);
      const during = await rfb.frame();
      const focusBefore = await x11.xdotool('getwindowfocus', 'getwindowname');
      const focusName = focusBefore.stdout.trim();
      const nativeChooserVisible = /^(?:Open(?: File)?|Choose File|Select File|打开文件|选择文件|上传文件)$/i.test(focusName);
      const duringProbe = await guiProbe(target, 'file', browser, site);
      let locationInput, typing;
      if (nativeChooserVisible) {
        // Plain native input for GTK's location box.
        locationInput = concise(await x11.xdotool('key', 'ctrl+l'));
        typing = concise(await x11.xdotool('type', '--clearmodifiers', filePath));
        await x11.xdotool('key', 'Return');
        await delay(300);
        const remaining = await x11.xdotool('getwindowfocus', 'getwindowname');
        if (remaining.stdout.trim() === focusName) await x11.xdotool('key', 'Return');
        await delay(300);
        await rfb.keyEvent(0xff1b);
      }
      const pageState = await observed(async () => target.evaluate(() => ({
        observedClick: document.documentElement.dataset.fileClick === 'true',
        selected: Number(document.querySelector('#file-upload')?.files.length),
      })), site);
      const toolChooserOpen = /file chooser/i.test(duringProbe.output || pageState.error || '');
      const automated = await observed(() => automatedFile(target, filePath, site, toolChooserOpen), site);
      return {
        before, during, focusBefore: focusName, nativeChooserVisible, observedClick: pageState.observedClick, locationInput, typing,
        tool: duringProbe, selected: pageState.selected, pageState, toolChooserOpen, automated,
      };
    }, site);

    const popup = await observed(async () => {
      const pages = async () => (await (await fetch(`${chrome.endpoint}/json/list`)).json())
        .filter(({ type }) => type === 'page').map(({ url }) => new URL(url || 'about:blank').pathname);
      await target.navigate(`${site.url}/popups`);
      const before = await pages();
      await screenClick(target, rfb, '#new-tab', x11.xdotool);
      const waitForPopup = async () => {
        let result;
        for (let attempt = 0; attempt < 5; attempt++) {
          result = await pages();
          if (result.includes('/popup-view')) break;
          await delay(100);
        }
        return result;
      };
      const afterGui = await waitForPopup();
      const usedTool = !afterGui.includes('/popup-view');
      const toolClick = usedTool ? await observed(async () => ({ result: await toolClickPopup(target) }), site) : undefined;
      const after = usedTool ? await waitForPopup() : afterGui;
      const probe = await guiProbe(target, 'popup', browser, site);
      const toolCurrentPath = await target.evaluate(() => location.pathname);
      return {
        before, afterGui, after, newTab: after.includes('/popup-view') && !before.includes('/popup-view'), toolClick, probe, toolCurrentPath,
      };
    }, site);
    return { rfbProof: { initialFrame, authenticatedFrame, port: x11.port, passwordFileMode: x11.passwordFileMode.toString(8) }, login: loginResult, alert, confirm, file, popup };
  } finally {
    await target?.close?.();
    await chrome?.stop();
    await x11?.cleanup();
    await stopOwned(scope);
    for (const filename of ['vnc-password', 'Xauthority']) {
      try { await truncate(join(scope, 'xs', filename), 0); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
}

async function m8(name, site) {
  if (name === 'http') return { unsupported: 'HTTP 基线无有头浏览器或 CDP' };
  const samples = [];
  for (let i = 0; i < sampleCount; i++) samples.push(await observed(() => m8Sample(name, site), site));
  return { samples, note: '登录输入经 RFB 3.8 KeyEvent/PointerEvent，工具在操作前附着到同一 Chrome。FramebufferUpdate 只保留字节数、尺寸及颜色计数；密码文件 0600，结束清空。' };
}

const measurement = process.argv[2];
const selected = measurement === 'm7-control' ? ['playwright-core'] : process.argv[3] ? [process.argv[3]] : tools;
const variant = process.argv[4];
const allowedVariants = { m2: ['no-version-check'], m6: ['isolated', 'shared'], m8: ['file-popup-first'] };
const modes = { m2, m6, m7, 'm7-control': m7Control, m8 };

function measurementPath(name) {
  if (measurement === 'm7-control') return 'm7/profile-control.json';
  return `${measurement}/${name}${variant ? `-${variant}` : ''}.json`;
}

async function main() {
  if (!modes[measurement] || !selected.every((name) => tools.includes(name)) || (variant && !allowedVariants[measurement]?.includes(variant))) {
    throw new Error('用法：node lifecycle.mjs m2|m6|m7|m8 [工具]');
  }
  const fixture = await startSite();
  try {
    for (const name of selected) {
      const result = await modes[measurement](name, fixture);
      const path = measurementPath(name);
      writeRaw(path, { tool: name, sampleCount, sourceAccessed: '2026-11-29', sources, ...result });
      console.log(`wrote raw/${path}`);
    }
  } finally {
    await fixture.close();
  }
}

export { launchChrome, toolTarget, connectCore, pageTarget, login, startX11, screenClick, requirePass, pageId, reportError };

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
