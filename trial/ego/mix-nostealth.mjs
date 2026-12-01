import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, cp, mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { startSite } from '../../trial/site.mjs';

const root = process.cwd();
const work = process.env.EGO_CONTINUATION_RUN;
const trial = resolve(root, '../../trial');
const chrome = join(trial, 'deps/chrome/chrome-linux64/chrome');
const copied = join(work, 'tmp/node_modules/@jackwener/opencli');
const stock = join(trial, 'deps/opencli/node_modules');
const extensionZip = join(trial, 'deps/downloads/opencli-extension-v1.0.27.zip');
const extension = join(work, 'extension');
const fromHost = createRequire(resolve(root, '../host/package.json'));
const dsh = name => import(pathToFileURL(fromHost.resolve(name)).href);
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const port = 48824;
const cdp = 'http://127.0.0.1:' + port;

const report = { date: new Date().toISOString(), host: 'ubuntu-rx7800xt', loadStart: loadavg(),
  sources: {
    chrome: 'https://googlechromelabs.github.io/chrome-for-testing/',
    opencli: 'https://registry.npmjs.org/@jackwener%2Fopencli/2.0.3',
    extension: 'https://github.com/jackwener/OpenCLI/releases',
  },
  trials: [], cleanup: {} };

function launch(binary, args) {
  const child = spawn(binary, args, { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] });
  const closed = once(child, 'close').then(([code, signal]) => ({ code, signal }));
  let stdout = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.resume();
  const live = () => child.exitCode === null && child.signalCode === null;
  return { child, closed, stdout: () => stdout, live, async stop() {
    if (live()) {
      child.kill('SIGTERM');
      if (!(await Promise.race([closed, delay(2200, false, { ref: false })]))) child.kill('SIGKILL');
    }
    return closed;
  } };
}
async function call(binary, args) {
  const running = launch(binary, args);
  const timer = setTimeout(() => running.child.kill('SIGKILL'), 19000);
  try {
    const outcome = await running.closed;
    if (outcome.code !== 0) throw new Error('CLI failed with ' + (outcome.code ?? outcome.signal));
    return running.stdout();
  } finally { clearTimeout(timer); }
}
async function get(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(450) }).catch(() => null);
    if (response?.ok) return response.json();
    await delay(50);
  }
  throw new Error('Loopback service readiness timed out');
}

async function patchedOpenCli() {
  // Reuse the reviewed patch unchanged. Its guard resolves relative tmp/deps next to the copy.
  await mkdir(join(work, 'deps'), { recursive: true });
  await mkdir(dirname(copied), { recursive: true });
  await symlink(join(trial, 'deps/opencli'), join(work, 'deps/opencli'));
  for (const name of await readdir(stock)) {
    if (name.startsWith('.') || name === '@jackwener') continue;
    await symlink(join(stock, name), join(work, 'tmp/node_modules', name));
  }
  await cp(join(stock, '@jackwener/opencli'), copied, { recursive: true });
  const patchCopy = join(work, 'apply-nostealth.mjs');
  await copyFile(join(trial, 'apply-nostealth.mjs'), patchCopy);
  const { applyNoStealth } = await import(pathToFileURL(patchCopy).href);
  const result = await applyNoStealth(copied);
  return { version: result.version, verifiedEmpty: result.checked, location: 'task-private CLI/daemon package copy',
    method: 'unmodified ../trial/apply-nostealth.mjs', extensionPatched: false };
}

async function egoTools(endpoint) {
  Object.assign(process.env, {
    EGO_LINUX_CDP_URL: endpoint,
    EGO_LINUX_STATE_DIR: join(work, 'ego-state'),
    EGO_LINUX_DATA_DIR: join(work, 'ego-data'),
    EGO_LINUX_PROFILE: join(work, 'unused'),
    EGO_ISOLATE_SPACES: '0',
    EGO_LINUX_HEADLESS: '0',
    EGO_LINUX_CHROME: chrome,
  });
  const [{ Context }, { ToolsService }, { LocalSubprocessRuntime }, { ToolExecutionPipeline, executeToolBatch }, plugin] =
    await Promise.all([
      dsh('@deepseek-ai/cordis'), dsh('@deepseek-ai/dsh-tools'), dsh('@deepseek-ai/dsh-subprocess-local'),
      dsh('@deepseek-ai/dsh-tools/pipeline'), dsh('dsh-ego-browser'),
    ]);
  const ctx = new Context();
  ctx.provide('systemPrompt', { tools() {} });
  const tools = new ToolsService(ctx);
  new LocalSubprocessRuntime(ctx);
  const unregister = [];
  plugin.apply({ tools: { register(definition) {
    const dispose = tools.register(definition);
    unregister.push(dispose);
    return dispose;
  } }, subprocess: ctx.subprocess }, {
    sessionScopedSpaces: true, isolateSpaces: false, disableFrameRelay: true,
    idleTimeoutMin: 0, trajectory: false, residentExecutor: false,
  });
  const pipeline = new ToolExecutionPipeline(ctx);
  let sequence = 0;
  return {
    async script(script) {
      const name = 'ego_script';
      const result = (await executeToolBatch({
        calls: [{ id: 'attached-' + ++sequence, name, type: 'tool-call', arguments: JSON.stringify({ script }) }],
        signal: AbortSignal.timeout(22000),
        agent: { session: { id: 'patched-mix' } },
      }, pipeline, () => 1)).results[0].result;
      const value = result.value ?? result;
      if (result.status === 'error' || result.error || value.ok === false) throw new Error('ego_script fixture call failed');
      return value.result;
    },
    close() { for (const dispose of unregister) dispose(); },
  };
}

const marker = "({path:location.pathname,actor:new URLSearchParams(location.search).get('actor'),round:+new URLSearchParams(location.search).get('round'),orders:document.querySelectorAll('.orders li').length})";
const mark = (actor, round) => '/orders?actor=' + actor + '&round=' + round;
const logJson = expression => "console.log('@@DSH_RESULT@@' + JSON.stringify(await page.evaluate(" + JSON.stringify(expression) + ")))";
const go = url => 'await page.goto(' + JSON.stringify(url) + ')';
const agentBrowser = join(trial, 'deps/agent-browser/node_modules/@agent-browser/cli-linux-x64-gnu/bin/agent-browser');
const cli = join(copied, 'dist/src/main.js');
const actors = ['ego', 'agent-browser', 'opencli'];

let browser, daemon, tools, site;
try {
  report.patch = await patchedOpenCli();
  await mkdir(extension);
  await call('/usr/bin/unzip', ['-q', extensionZip, '-d', extension]);
  report.extension = (await readJson(join(extension, 'manifest.json'))).version;
  daemon = launch(process.execPath, [join(copied, 'dist/src/daemon.js')]);
  const chromeFlags = [
    '--no-sandbox', '--ozone-platform=x11', '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + port, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--window-position=0,0', '--window-size=1280,900', '--user-data-dir=' + join(work, 'chrome'),
    '--disable-extensions-except=' + extension, '--load-extension=' + extension, 'about:blank',
  ];
  browser = launch(chrome, chromeFlags);
  const version = await get(cdp + '/json/version');
  report.browser = version.Browser;
  report.headed = { display: process.env.DISPLAY, officialBinary: chrome, argv: chromeFlags };
  await get('http://127.0.0.1:19825/ping');
  tools = await egoTools(version.webSocketDebuggerUrl);
  site = await startSite();
  const ab = (...args) => call(agentBrowser, ['--session', 'ego-patched', '--cdp', String(port), '--pin-tab', '--json', ...args]);
  const oc = (...args) => call(process.execPath, [cli, 'browser', '--session', 'ego-patched', ...args]);
  const { username, password } = site.truth.credentials;
  const field = (selector, value) => 'await page.locator(' + JSON.stringify(selector) + ').fill(' + JSON.stringify(value) + ')';
  const login = await tools.script([
    go(site.url + '/login'), field('input[name=username]', username), field('input[name=password]', password),
    "await page.locator('#login button').click()", "await page.waitForSelector('[data-auth=persistent]')",
    go(site.url + '/orders'), "await page.waitForSelector('.orders li:first-child')",
    logJson("[...document.querySelectorAll('.orders li')].map(n=>({id:n.dataset.orderId,title:n.querySelector('.order-title').textContent.trim(),status:n.querySelector('.order-status').textContent.trim()}))"),
  ].join('\n'));
  report.singleFakeLogin = isDeepStrictEqual(login, site.truth.orders);
  if (!report.singleFakeLogin) throw new Error('Synthetic login check failed');

  await ab('tab', 'new', site.url + mark('agent-browser', 0));
  await oc('open', site.url + mark('opencli', 0));
  for (let round = 1; round <= 10; round++) {
    const began = performance.now(), initialLoad = loadavg();
    const turns = await Promise.allSettled(actors.map(async actor => {
      const url = site.url + mark(actor, round);
      if (actor === 'ego') return tools.script(go(url) + '\nawait new Promise(resolve=>setTimeout(resolve,120))\n' + logJson(marker));
      const driver = actor === 'agent-browser' ? ab : oc;
      await driver('open', url);
      await delay(120);
      const value = JSON.parse((await driver('eval', marker)).trim());
      if (actor === 'agent-browser' && value.success !== true) throw new Error('agent-browser eval failed');
      return value.data?.result ?? value.data ?? value.result ?? value;
    }));
    const values = Object.fromEntries(turns.map((turn, index) => [actors[index],
      turn.status === 'fulfilled' ? turn.value : { error: turn.reason.message },
    ]));
    const checks = Object.fromEntries(actors.map(actor => [actor,
      values[actor]?.actor === actor && values[actor]?.round === round && values[actor]?.orders === site.truth.orders.length,
    ]));
    const targets = (await get(cdp + '/json/list')).filter(target => target.type === 'page' && target.url.startsWith(site.url))
      .map(target => ({ id: target.id, path: new URL(target.url).pathname + new URL(target.url).search }));
    report.trials.push({ round, initialLoad, endLoad: loadavg(), ms: performance.now() - began, values, checks, targets });
    console.log(JSON.stringify({ round, checks }));
  }
  report.requests = site.requests.map(({ method, path }) => ({ method, path }));
  report.pass = actors.every(actor => report.trials.filter(sample => sample.checks[actor]).length === 10);
} catch (error) {
  report.error = error.message;
} finally {
  tools?.close();
  await site?.close();
  report.cleanup.chrome = await browser?.stop();
  report.cleanup.daemon = await daemon?.stop();
  report.cleanup.pidAndNetworkNamespace = true;
  report.loadEnd = loadavg();
  await writeFile(join(root, 'raw/mix-nostealth.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
}
if (!report.pass) process.exitCode = 1;
