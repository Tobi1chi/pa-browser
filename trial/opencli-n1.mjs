import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { binaries, launchChrome, makeScope, outputMetrics, ownedProcesses, playwright, root, runProgram, scopedEnv, stopOwned, writeRaw } from './common.mjs';
import { startSite } from './site.mjs';
import { createOpencliO1, discovery, formatOpencliResult, prepareOpencli } from './opencli-trial.mjs';

const date = '2026-11-29';
const fixedPort = 19825;
const bridgeUrl = 'http://127.0.0.1:' + fixedPort;
const repetitions = 5;
const taskSpecs = [
  ['T1', [['feed', []]]],
  ['T2', [['search', ['茶']], ['item', [17]]]],
  ['T3', [['orders', []]]],
  ['T4', [['reserve-prepare', ['2027-06-18', 'morning']]]],
];

function stats(values) {
  if (!values.length) return null;
  const list = values.toSorted((a, b) => a - b);
  const mid = Math.floor(list.length / 2);
  return { n: list.length, median: list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2, min: list[0], max: list.at(-1) };
}

export function verify(site, task, calls) {
  if (calls.some((call) => call.exit !== 0 || !Array.isArray(call.result?.data))) return false;
  const [first, second] = calls.map(call => call.result.data);
  const links = (rows) => rows.map(({ title, link }) => ({ title, link }));
  if (task === 'T1') return isDeepStrictEqual(first, links(site.truth.feed.slice(0, 20)));
  if (task === 'T2') {
    const expected = site.truth.item(17);
    return first[2]?.link === '/item/17' && second[0]?.id === expected.id && second[0].title === expected.title &&
      second[0].price === expected.price && second[0].stock === expected.stock &&
      JSON.stringify(second[0].comments) === JSON.stringify(expected.comments.slice(0, 10));
  }
  if (task === 'T3') return isDeepStrictEqual(first, site.truth.orders);
  return first[0]?.date === '2027-06-18' && first[0]?.slot === 'morning' && first[0]?.ready === true && site.submissions === 0;
}

async function login(chrome, site) {
  const browser = await playwright.chromium.connectOverCDP(chrome.endpoint, { timeout: 5000 });
  const page = browser.contexts()[0].pages()[0];
  try {
    await page.goto(site.url + '/login');
    await page.locator('input[name=username]').fill(site.truth.credentials.username);
    await page.locator('input[name=password]').fill(site.truth.credentials.password);
    await Promise.all([page.waitForURL('**/me'), page.locator('#login button').click()]);
    await page.locator('[data-auth][data-valid=true]').first().waitFor({ timeout: 5000 });
    return {
      authenticated: await page.locator('[data-auth][data-valid=true]').count(),
      path: new URL(page.url()).pathname,
    };
  } finally {
    await browser.close();
  }
}

function requestCount(counts) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

async function tasks(site, run) {
  const rows = [];
  for (let iteration = 1; iteration <= repetitions; iteration++) {
    for (const [task, steps] of taskSpecs) {
      const before = requestCount(site.counts);
      const started = performance.now();
      const calls = [];
      for (const [command, args] of steps) {
        calls.push(await run(command, args));
        if (calls.at(-1).exit) break;
      }
      rows.push({ iteration, task, calls, requests: requestCount(site.counts) - before, valid: verify(site, task, calls),
        wallMs: performance.now() - started, submissions: site.submissions });
    }
  }
  return rows;
}

async function negativeCases(site, run) {
  const rows = [];
  const scenarios = [
    { kind: '空结果', command: 'search', args: ['没有匹配的词样本xyz'], expectedExit: 66 },
    { kind: '安全验证', command: 'item', args: [17], setup: () => site.setVerify('/item/17'), reset: () => site.setVerify(null), expectedExit: 77 },
    { kind: '未登录', command: 'orders', args: [], setup: () => site.setExpired(true), reset: () => site.setExpired(false), expectedExit: 77 },
  ];
  if (typeof site.setDelay === 'function') {
    scenarios.splice(2, 0, { kind: '超时', command: 'item', args: [17], setup: () => site.setDelay('/item/17', 1700),
      reset: () => site.setDelay('/item/17', 0), expectedExit: 75,
      env: { OPENCLI_BROWSER_COMMAND_TIMEOUT: '1' } });
  }
  for (const scenario of scenarios) {
    scenario.setup?.();
    try {
      for (let iteration = 1; iteration <= repetitions; iteration++) {
        const response = await run(scenario.command, scenario.args, { env: scenario.env });
        rows.push({ iteration, kind: scenario.kind, expectedExit: scenario.expectedExit, response,
          presentedAsEmptySuccess: response.exit === 0 && response.result?.data?.length === 0 });
      }
    } finally { scenario.reset?.(); }
  }
  if (typeof site.setDelay !== 'function') rows.push({ kind: '超时', blocked: '缺少假站点延迟开关' });
  return rows;
}

export function taskSummary(rows) {
  return Object.fromEntries(taskSpecs.map(([task]) => {
    const selected = rows.filter(row => row.task === task);
    return [task, {
      valid: selected.filter(row => row.valid).length,
      n: selected.length,
      wallMs: stats(selected.map(row => row.wallMs)),
      requests: stats(selected.map(row => row.requests)),
      exitCodes: selected.map(row => row.calls.map(call => call.exit)),
      output: Object.fromEntries(['bytes', 'o200k', 'deepseek'].map(key => [
        key, stats(selected.map(row => row.calls.reduce((sum, call) => sum + (outputMetrics(call.stdout + call.stderr)[key] ?? 0), 0))),
      ])),
    }];
  }));
}

function failureSummary(rows) {
  return Object.fromEntries([...new Set(rows.map(row => row.kind))].map(kind => {
    const selected = rows.filter(row => row.kind === kind && row.response);
    return [kind, {
      exitCodes: selected.map(row => row.response.exit),
      ms: stats(selected.map(row => row.response.ms)),
      emptySuccess: selected.filter(row => row.presentedAsEmptySuccess).length,
    }];
  }));
}

async function hostListeners(scope) {
  const proc = ownedProcesses(scope);
  const own = new Set([...proc.map(row => row.pid), process.pid]);
  const listeners = await runProgram('/usr/bin/ss', ['-H', '-ltnp'], { cwd: scope });
  return {
    exit: listeners.exit,
    rows: listeners.stdout.split('\n').filter(line => [...line.matchAll(/pid=(\d+)/g)].some(match => own.has(Number(match[1]))))
      .map(line => ({ address: line.trim().split(/\s+/)[3], process: line.match(/\(\("([^"]+)/)?.[1] ?? '?' })),
  };
}

async function runO1() {
  const scope = makeScope('n1o1-');
  const site = await startSite();
  const row = { tasks: [], failures: [], audit: [], idle: [] };
  let chrome, install;
  try {
    chrome = await launchChrome({ scope: join(scope, 'chrome') });
    install = await createOpencliO1({ endpoint: chrome.endpoint, fixtureUrl: site.url, scope: join(scope, 'tool') });
    row.patch = install.patch;
    row.login = await login(chrome, site);
    row.tasks = await tasks(site, install.run);
    row.siteSlots = await install.run('feed', [], { env: { OPENCLI_SITE_SLOTS: 'pa-n1:1:500' } });
    for (let i = 0; i < repetitions; i++) {
      const check = await install.run('feed', [], { audit: true });
      row.audit.push({ iteration: i + 1, exit: check.exit, dataRows: check.result?.data?.length ?? null, methods: check.audit });
      row.idle.push(ownedProcesses(join(scope, 'tool')).reduce((sum, p) => sum + p.rssKiB, 0));
    }
    // Target selection evidence records whether two simultaneous HTTP-discovery CLI clients select the same tab.
    const tabA = await install.openTab(site.url + '/search?q=%E8%8C%B6');
    const tabB = await install.openTab(site.url + '/search?q=%E4%B9%A6');
    const targetPath = async (tab) => new URL(await tab.evaluate(() => location.href)).pathname;
    row.httpSelection = [];
    try {
      for (let iteration = 1; iteration <= repetitions; iteration++) {
        await Promise.all([tabA.run('item', [17]), tabB.run('item', [18])]);
        const before = await Promise.all([targetPath(tabA), targetPath(tabB)]);
        const calls = await Promise.all([17, 18].map(id => install.runNative(
          ['pa-n1', 'item', String(id), '--format', 'json'],
          { OPENCLI_CDP_ENDPOINT: chrome.endpoint })));
        const ids = await Promise.all([tabA.evaluate(() => location.pathname), tabB.evaluate(() => location.pathname)]);
        row.httpSelection.push({ iteration, before, after: ids, calls: calls.map((call) => ({ exit: call.exit, ms: call.ms })) });
      }
    } finally { await tabA.close(); await tabB.close(); }
    row.listeners = await hostListeners(scope);
    row.cdpUnauthenticated = await (await fetch(chrome.endpoint + '/json/version')).ok;
    row.failures = await negativeCases(site, install.run);
    const endpointDown = await discovery(chrome.endpoint, '/json/list');
    const page = endpointDown.find(entry => entry.type === 'page');
    await install.close();
    await chrome.stop();
    for (let iteration = 1; iteration <= repetitions; iteration++) {
      const argv = ['pa-n1', 'feed', '--format', 'json'];
      const native = await install.runNative(argv, { OPENCLI_CDP_ENDPOINT: page.webSocketDebuggerUrl });
      row.failures.push({ iteration, kind: '浏览器不在', expectedExit: 69, response: formatOpencliResult(native, argv) });
    }
  } catch (error) { row.error = error.message; }
  finally {
    await chrome?.stop();
    await site.close();
    row.residual = await stopOwned(scope);
  }
  row.taskSummary = taskSummary(row.tasks);
  row.failureSummary = failureSummary(row.failures);
  row.idleToolRssKiB = stats(row.idle);
  return row;
}

function start(file, args, scope, env) {
  const child = spawn(file, args, { cwd: scope, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-4000); });
  const ended = new Promise((done) => child.once('close', done));
  return {
    child, output: () => output,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      await Promise.race([ended, sleep(1000)]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await ended;
    },
  };
}

async function o2Chrome(scope, extensionPath, displayEnv) {
  const env = scopedEnv(scope, displayEnv);
  const profile = join(scope, 'profile');
  const child = start(binaries.chrome, [
    displayEnv?.DISPLAY ? '--ozone-platform=x11' : '--headless',
    '--no-sandbox', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--disable-sync', '--metrics-recording-only', '--disable-crash-reporter', '--disable-extensions-except=' + extensionPath,
    '--load-extension=' + extensionPath, '--user-data-dir=' + profile, 'about:blank',
  ], scope, { ...env, TMPDIR: '/tmp' });
  try {
    for (let i = 0; i < 120; i++) {
      if (child.child.exitCode !== null) break;
      try {
        const [port] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
        const endpoint = 'http://127.0.0.1:' + port;
        await discovery(endpoint, '/json/version');
        return { ...child, endpoint };
      } catch (error) {
        if (error.code !== 'ENOENT' && error.name !== 'TypeError' && error.name !== 'TimeoutError') throw error;
      }
      await sleep(50);
    }
    throw new Error('隔离 Chrome 启动失败 ' + child.output());
  } catch (error) { await child.stop(); throw error; }
}

async function status(headers = { 'X-OpenCLI': '1' }, path = '/status') {
  const reply = await fetch(bridgeUrl + path, { headers, signal: AbortSignal.timeout(1500) });
  const { ok, error, extensionConnected, extensionVersion, memoryMB, pending } = await reply.json();
  return { status: reply.status, ok, error, extensionConnected, extensionVersion, memoryMB, pending };
}

async function extension(scope) {
  const archive = join(root, 'deps/downloads/opencli-extension-v1.0.27.zip');
  const receipt = JSON.parse(await readFile(archive + '.json', 'utf8'));
  const bytes = await readFile(archive);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== receipt.bytes || receipt.officialDigest !== 'sha256:' + sha256) throw new Error('OpenCLI 扩展校验失败');
  const directory = join(scope, 'extension');
  await mkdir(directory);
  const unpack = await runProgram('/usr/bin/unzip', ['-q', archive, '-d', directory], { cwd: scope });
  if (unpack.exit) throw new Error('OpenCLI 扩展解包失败');
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const manifest = entries.find(entry => entry.isFile() && entry.name === 'manifest.json');
  if (!manifest) throw new Error('扩展清单不存在');
  const data = JSON.parse(await readFile(join(manifest.parentPath, manifest.name), 'utf8'));
  let separateGeneratorDefinitions = 0;
  for (const entry of entries.filter(item => item.isFile() && item.name.endsWith('.js'))) {
    const content = await readFile(join(entry.parentPath, entry.name), 'utf8');
    if (/function\s+generateStealthJs\s*\(/.test(content)) separateGeneratorDefinitions++;
  }
  if (separateGeneratorDefinitions) throw new Error('扩展带独立注入入口，未启动');
  return { path: manifest.parentPath, artifact: { ...receipt, sha256, version: data.version, separateGeneratorDefinitions } };
}

export async function bridgeSession(scope, { displayEnv } = {}) {
  const row = { tasks: [], failures: [], idle: [] };
  const site = await startSite();
  let chrome, daemon;
  const stop = async () => {
    await chrome?.stop();
    await daemon?.stop();
    await site.close();
    row.residual = await stopOwned(scope);
  };
  try {
    const install = await prepareOpencli(join(scope, 'tool'), site.url);
    row.patch = install.patch;
    const selectedExtension = await extension(scope);
    row.extension = selectedExtension.artifact;
    row.randomDaemonPort = await install.runNative(['--version'], { OPENCLI_DAEMON_PORT: new URL(site.url).port });
    daemon = start(process.execPath, [join(dirname(install.executable), 'daemon.js')],
      join(scope, 'tool'), { ...install.env, OPENCLI_DAEMON_PORT: String(fixedPort) });
    chrome = await o2Chrome(join(scope, 'chrome'), selectedExtension.path, displayEnv);
    for (let i = 0; i < 60; i++) {
      try {
        row.connected = await status();
        if (row.connected.extensionConnected) break;
      } catch (error) { row.connectError = error.message; }
      await sleep(200);
    }
    row.listeners = await hostListeners(scope);
    row.httpChecks = [
      { case: 'status-no-header', ...await status({}) },
      { case: 'status-web-origin', ...await status({ 'X-OpenCLI': '1', Origin: site.url }) },
      { case: 'status-local-client', ...await status({ 'X-OpenCLI': '1' }) },
      { case: 'ping-no-header', ...await status({}, '/ping') },
    ];
    if (!row.connected?.extensionConnected) throw new Error('Browser Bridge 扩展未与 daemon 建立会话');
    row.login = await login(chrome, site);
    const run = async (command, args = [], options = {}) => {
      const argv = ['pa-n1', command, ...args.map(String), '--format', 'json', '--site-session', options.session ?? 'persistent'];
      return formatOpencliResult(await install.runNative(argv, options.env, options.timeout), argv);
    };
    return { chrome, daemon, run, site, row, stop };
  } catch (error) {
    row.error = error.message;
    await stop();
    return { row };
  }
}

async function o2Inside(scope) {
  const session = await bridgeSession(scope);
  const { row, chrome, run, site, stop } = session;
  if (!run) return row;
  try {
    row.tasks = await tasks(site, run);
    for (let i = 0; i < repetitions; i++) row.idle.push((await status()).memoryMB * 1024);
    row.persistent = [];
    for (let iteration = 1; iteration <= repetitions; iteration++) {
      const before = (await discovery(chrome.endpoint, '/json/list')).filter(page => page.type === 'page');
      const call = await run('item', [17]);
      const after = (await discovery(chrome.endpoint, '/json/list')).filter(page => page.type === 'page');
      row.persistent.push({ iteration, exit: call.exit, sameTarget: after.some(page => page.url === site.url + '/item/17' && before.some(previous => previous.id === page.id)) });
    }
    row.slots = [];
    for (const intervalMs of [0, 1200]) {
      for (let iteration = 1; iteration <= repetitions; iteration++) {
        const started = performance.now();
        const options = { env: { OPENCLI_SITE_SLOTS: 'pa-n1:1:' + intervalMs } };
        const pair = await Promise.all([run('item', [17], options), run('item', [18], options)]);
        row.slots.push({ iteration, intervalMs, wallMs: performance.now() - started,
          calls: pair.map(call => ({ exit: call.exit, ms: call.ms, item: call.result?.data?.[0]?.id })) });
      }
    }
    row.failures = await negativeCases(site, run);
    await chrome.stop();
    await sleep(200);
    for (let iteration = 1; iteration <= repetitions; iteration++) {
      const response = await run('feed', [], { timeout: 12000 });
      row.failures.push({ iteration, kind: '浏览器不在', expectedExit: 69, response });
    }
  } catch (error) { row.error = error.message; }
  finally { await stop(); }
  row.taskSummary = taskSummary(row.tasks);
  row.failureSummary = failureSummary(row.failures);
  row.idleDaemonRssKiB = stats(row.idle);
  return row;
}

export async function inNetworkNamespace(mode, module = fileURLToPath(import.meta.url)) {
  const scope = makeScope('n1net-');
  const env = scopedEnv(scope);
  const args = ['--die-with-parent', '--unshare-user', '--unshare-pid', '--as-pid-1', '--unshare-net',
    '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '--symlink', 'usr/bin', '/bin',
    '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/dev/shm', '--tmpfs', '/tmp',
    '--ro-bind', root, root, '--bind', scope, scope,
    '--ro-bind', '/etc/ld.so.cache', '/etc/ld.so.cache', '--ro-bind', '/etc/fonts', '/etc/fonts',
    '--ro-bind', process.execPath, process.execPath, '--chdir', scope,
    process.execPath, module, mode, scope];
  const result = await runProgram('/usr/bin/bwrap', args, { env, cwd: scope, timeout: 300000 });
  const row = result.exit === 0 ? JSON.parse(result.stdout) : { launcher: result };
  row.hostResidual = await stopOwned(scope);
  return row;
}

const [mode, scope] = process.argv.slice(2);
if (process.argv[1] === fileURLToPath(import.meta.url) && mode === 'o2-inside') {
  console.log(JSON.stringify(await o2Inside(scope)));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const row = {
    date, sources: {
      release: 'https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3',
      cdp: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/advanced/cdp.md',
      daemon: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/daemon.ts',
      execution: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts',
      errors: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/errors.ts',
    },
  };
  if (!mode || mode === 'o1') row.o1 = await runO1();
  if (!mode || mode === 'o2') row.o2 = await inNetworkNamespace('o2-inside');
  writeRaw(mode ? 'n1-' + mode + '.json' : 'n1.json', row);
  console.log(JSON.stringify(Object.fromEntries(['o1','o2'].filter(key => row[key]).map(key => [key, {
    tasks: row[key].tasks?.length, error: row[key].error,
  }]))));
}
