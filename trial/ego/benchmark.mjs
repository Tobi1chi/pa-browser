import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { startSite } from '../../trial/site.mjs';

const scope = process.cwd();
const trial = resolve(scope, '../../trial');
const host = resolve(scope, '../host');
const fromHost = createRequire(join(host, 'package.json'));
const fromMetrics = createRequire(join(trial, 'deps/metrics/package.json'));
const { encode } = fromMetrics('gpt-tokenizer/encoding/o200k_base');
const { Tokenizer } = fromMetrics('@huggingface/tokenizers');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const deepseek = new Tokenizer(
  await readJson(join(trial, 'deps/downloads/deepseek-tokenizer.json')),
  await readJson(join(trial, 'deps/downloads/deepseek-tokenizer-config.json')),
);
const keys = ['bytes', 'o200k', 'deepseek'];
const measure = value => ({
  bytes: Buffer.byteLength(value),
  o200k: encode(value, { disallowedSpecial: new Set() }).length,
  deepseek: deepseek.encode(value, { add_special_tokens: false }).ids.length,
});
const load = async () => (await readFile('/proc/loadavg', 'utf8')).trim().split(' ').slice(0, 3).map(Number);
const distribution = values => {
  const sorted = values.toSorted((a, b) => a - b);
  return { median: sorted[Math.floor(sorted.length / 2)], min: sorted[0], max: sorted.at(-1) };
};
const total = rows => Object.fromEntries(keys.map(key => [key, rows.reduce((sum, row) => sum + row[key], 0)]));
const save = (name, data) => writeFile(join(scope, 'raw', name), JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
const start = (file, args, options = {}) => {
  const child = spawn(file, args, { cwd: scope, stdio: ['ignore', 'pipe', 'pipe'], ...options });
  const closed = once(child, 'close').then(([code, signal]) => ({ code, signal }));
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000); });
  return { child, closed, stdout: () => stdout, stderr: () => stderr };
};
async function stop(process) {
  if (process.child.exitCode === null && process.child.signalCode === null) {
    process.child.kill('SIGTERM');
    const result = await Promise.race([process.closed, sleep(2000, null, { ref: false })]);
    if (result === null) process.child.kill('SIGKILL');
  }
  return process.closed;
}
async function command(file, args, env = process.env) {
  const process = start(file, args, { env });
  const timer = setTimeout(() => process.child.kill('SIGKILL'), 18000);
  try {
    const outcome = await process.closed;
    return { ...outcome, stdout: process.stdout(), stderr: process.stderr() };
  } finally {
    clearTimeout(timer);
  }
}
async function jsonEventually(url) {
  for (let n = 0; n < 120; n++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(400) }).catch(() => null);
    if (response?.ok) return response.json();
    await sleep(50);
  }
  throw new Error('环回 HTTP 未启动');
}
async function chrome(work, port, extension) {
  const binary = join(trial, 'deps/chrome/chrome-linux64/chrome');
  const args = [
    '--headless', '--no-sandbox', '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + port, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--disable-crash-reporter', '--metrics-recording-only', '--window-size=1280,900',
    '--user-data-dir=' + join(work, 'chrome'),
    ...extension ? ['--disable-extensions-except=' + extension, '--load-extension=' + extension] : [],
    'about:blank',
  ];
  const running = start(binary, args);
  const http = 'http://127.0.0.1:' + port;
  try {
    const version = await jsonEventually(http + '/json/version');
    return { ...running, http, version };
  } catch (error) {
    await stop(running);
    throw error;
  }
}
async function pluginTools(work, endpoint) {
  process.env.EGO_LINUX_CDP_URL = endpoint;
  process.env.EGO_LINUX_STATE_DIR = join(work, 'ego-state');
  process.env.EGO_LINUX_DATA_DIR = join(work, 'ego-data');
  process.env.EGO_LINUX_PROFILE = join(work, 'ego-unused-profile');
  process.env.EGO_ISOLATE_SPACES = '0';
  process.env.EGO_LINUX_HEADLESS = '1';
  process.env.EGO_LINUX_CHROME = join(trial, 'deps/chrome/chrome-linux64/chrome');

  const dsh = name => import(pathToFileURL(fromHost.resolve(name)).href);
  const [{ Context }, { ToolsService }, { LocalSubprocessRuntime }, { ToolExecutionPipeline, executeToolBatch }, plugin] =
    await Promise.all([
      dsh('@deepseek-ai/cordis'), dsh('@deepseek-ai/dsh-tools'), dsh('@deepseek-ai/dsh-subprocess-local'),
      dsh('@deepseek-ai/dsh-tools/pipeline'), dsh('dsh-ego-browser'),
    ]);
  const ctx = new Context();
  ctx.provide('systemPrompt', { tools() {} });
  const tools = new ToolsService(ctx);
  new LocalSubprocessRuntime(ctx);
  const definitions = new Map();
  const unregister = [];
  const capture = { register(definition) {
    definitions.set(definition.name, definition);
    const dispose = tools.register(definition);
    unregister.push(dispose);
    return dispose;
  } };
  plugin.apply({ tools: capture, subprocess: ctx.subprocess }, {
    sessionScopedSpaces: true, isolateSpaces: false, disableFrameRelay: true, idleTimeoutMin: 0,
    trajectory: false, residentExecutor: false,
  });
  const pipeline = new ToolExecutionPipeline(ctx);
  let index = 0;
  return {
    names: [...definitions.keys()],
    async call(name, args, session) {
      const body = JSON.stringify(args);
      const began = performance.now();
      const batch = await executeToolBatch({
        calls: [{ id: 'ego-e9-' + ++index, name, type: 'tool-call', arguments: body }],
        signal: AbortSignal.timeout(24000),
        agent: { session: { id: session } },
      }, pipeline, () => 1);
      const ms = performance.now() - began;
      const result = batch.results[0].result;
      if (result.status === 'error' || result.error) {
        throw new Error(name + ' pipeline ' + (result.error?.code ?? result.error?.name ?? result.status));
      }
      const value = result.value ?? result;
      const output = definitions.get(name).output.render(args, value)
        .filter(block => block.type === 'text').map(block => block.text).join('\n');
      if (value.ok === false) throw new Error(name + ' ' + String(value.code ?? 'tool-failed') + ' ' +
        String(value.error ?? ''));
      return {
        value, ms, output: measure(output), generated: measure(JSON.stringify({ name, arguments: body })),
      };
    },
    close() { for (const dispose of unregister) dispose(); },
  };
}

const query = '茶';
const third = '.results article:nth-of-type(3) a.title';
const userInput = 'input[name=username]';
const passInput = 'input[name=password]';
const dateInput = 'input[name=date]';
const slotInput = 'select[name=slot]';
const feed = `[...document.querySelectorAll('article[data-item] a.title')].slice(0,20).map(a=>({title:a.textContent.trim(),link:a.getAttribute('href')}))`;
const detail = `({link:location.pathname,price:+document.querySelector('[data-price]').textContent,stock:+document.querySelector('[data-stock]').textContent,comments:[...document.querySelectorAll('.comments li')].slice(0,10).map(n=>n.textContent.trim())})`;
const orders = `[...document.querySelectorAll('.orders li')].map(n=>({id:n.dataset.orderId,title:n.querySelector('.order-title').textContent.trim(),status:n.querySelector('.order-status').textContent.trim()}))`;
const reserve = `({date:document.querySelector('[name=date]').value,slot:document.querySelector('[name=slot]').value,finalControlVisible:document.querySelector('#reserve [type=submit]').getClientRects().length>0})`;
const quote = JSON.stringify;
const setDate = date => `(()=>{const n=document.querySelector(${quote(dateInput)});n.value=${quote(date)};for(const t of ['input','change'])n.dispatchEvent(new Event(t,{bubbles:true}));return n.value})()`;
const navigate = (site, path) => "await page.goto(" + quote(site.url + path) + ")";
const locator = selector => "page.locator(" + quote(selector) + ")";
const click = selector => "await " + locator(selector) + ".click()";
const fill = (selector, value) => "await " + locator(selector) + ".fill(" + quote(value) + ")";
const finish = expression => "console.log('@@DSH_RESULT@@' + JSON.stringify(await page.evaluate(" + quote(expression) + ")))";
const wait = selector => "await page.waitForSelector(" + quote(selector) + ")";
const lookup = ({
  T1: { path: '/feed', expression: feed },
  T2: { path: '/search?q=' + encodeURIComponent(query), expression: detail },
  T3: { path: '/login', expression: orders },
  T4: { path: '/reserve', expression: reserve },
});
function sanitizedError(error, site) {
  let message = String(error.message);
  for (const value of Object.values(site?.truth.credentials ?? {})) {
    message = message.replaceAll(value, '[fixture]');
  }
  return message.slice(0, 350);
}
function expected(site, task) {
  if (task === 'T1') return site.truth.feed.slice(0, 20).map(({ title, link }) => ({ title, link }));
  if (task === 'T2') {
    const item = site.truth.item(site.truth.search(query)[2].id);
    return { link: item.link, price: Number(item.price), stock: item.stock, comments: item.comments.slice(0, 10) };
  }
  if (task === 'T3') return site.truth.orders;
  return { ...site.truth.reserve, finalControlVisible: true, submissions: 0 };
}
function script(site, task) {
  const { path, expression } = lookup[task];
  const body = [navigate(site, path)];
  if (task === 'T2') body.push(click(third), wait('[data-price]'));
  if (task === 'T3') {
    const { username, password } = site.truth.credentials;
    body.push(fill(userInput, username), fill(passInput, password), click('#login button'),
      wait('[data-auth=persistent]'), navigate(site, '/orders'), wait('.orders li:first-child'));
  }
  if (task === 'T4') {
    body.push('await page.evaluate(' + quote(setDate(site.truth.reserve.date)) + ')', click('[data-next="2"]'),
      "await " + locator(slotInput) + ".selectOption(" + quote(site.truth.reserve.slot) + ")",
      click('[data-next="3"]'));
  }
  return [...body, finish(expression)].join('\n');
}
async function steps(site, task, run) {
  const { path, expression } = lookup[task];
  const goto = target => run('ego_navigate', { url: site.url + target });
  const click = selector => run('ego_click', { selector });
  const fill = (selector, text) => run('ego_fill', { selector, text });
  const wait = selector => run('ego_wait_for_selector', { selector });
  await goto(path);
  if (task === 'T2') {
    await click(third);
    await wait('[data-price]');
  }
  if (task === 'T3') {
    await fill(userInput, site.truth.credentials.username);
    await fill(passInput, site.truth.credentials.password);
    await click('#login button');
    await wait('[data-auth=persistent]');
    await goto('/orders');
    await wait('.orders li:first-child');
  }
  if (task === 'T4') {
    await run('ego_js', { expression: setDate(site.truth.reserve.date) });
    await click('[data-next="2"]');
    await run('ego_select', { selector: slotInput, value: site.truth.reserve.slot });
    await click('[data-next="3"]');
  }
  return (await run('ego_js', { expression })).result;
}
async function runCase(tools, task, mode, repetition) {
  const site = await startSite();
  const rows = [];
  const beginLoad = await load();
  const startTime = performance.now();
  let observed, error;
  const run = async (name, args) => {
    const { value, ...metrics } = await tools.call(name, args, 'measure');
    rows.push({ name, ...metrics });
    return value;
  };
  try {
    observed = mode === 'script'
      ? (await run('ego_script', { script: script(site, task) })).result
      : await steps(site, task, run);
    if (task === 'T4' && observed) observed = { ...observed, submissions: site.submissions };
  } catch (failure) {
    error = sanitizedError(failure, site);
  }
  const ms = rows.reduce((sum, row) => sum + row.ms, 0);
  const wallIncludingTokenizationMs = performance.now() - startTime;
  const paths = { ...site.counts };
  await site.close();
  return {
    task, mode, repetition, pass: isDeepStrictEqual(observed, expected(site, task)), error,
    ...(error || !isDeepStrictEqual(observed, expected(site, task)) ? { observed } : {}),
    loadAverageStart: beginLoad, loadAverageEnd: await load(), ms, wallIncludingTokenizationMs,
    requestPaths: paths, requests: Object.values(paths).reduce((sum, count) => sum + count, 0),
    rounds: rows.length, toolOutput: total(rows.map(row => row.output)),
    modelGenerated: total(rows.map(row => row.generated)),
    maxOutput: Object.fromEntries(keys.map(key => [key, Math.max(0, ...rows.map(row => row.output[key]))])),
    calls: rows,
  };
}
function summarize(rows) {
  const metric = property => Object.fromEntries(keys.map(key => [key, distribution(rows.map(row => row[property][key]))]));
  const dist = key => distribution(rows.map(row => row[key]));
  return {
    passed: rows.filter(row => row.pass).length, runs: rows.length, rounds: dist('rounds'),
    toolOutput: metric('toolOutput'), modelGenerated: metric('modelGenerated'), maxOutput: metric('maxOutput'),
    ms: dist('ms'), wallIncludingTokenizationMs: dist('wallIncludingTokenizationMs'),
    requests: dist('requests'),
  };
}

async function main() {
  const work = await mkdtemp(join(scope, 'tmp/measurement-'));
  const browser = await chrome(work, 48720);
  let tools;
  try {
    tools = await pluginTools(work, browser.version.webSocketDebuggerUrl);
    console.log(JSON.stringify({ definitions: tools.names }));
    const samples = [];
    const trials = Number(process.env.EGO_E9_REPETITIONS || 5);
    const tasks = process.argv[2] ? [process.argv[2]] : Object.keys(lookup);
    for (const task of tasks) {
      for (let repetition = 1; repetition <= trials; repetition++) {
        for (const mode of repetition % 2 === 1 ? ['script', 'steps'] : ['steps', 'script']) {
          const row = await runCase(tools, task, mode, repetition);
          samples.push(row);
          console.log(JSON.stringify({ task, mode, repetition, pass: row.pass, error: row.error, ms: row.ms }));
        }
      }
    }
    const groups = Object.fromEntries(tasks.flatMap(task => ['script', 'steps'].map(mode => [
      task + '/' + mode, summarize(samples.filter(row => row.task === task && row.mode === mode)),
    ])));
    await save('benchmark-tasks.json', {
      date: new Date().toISOString(), browser: browser.version.Browser, node: process.version,
      definitionCount: tools.names.length, definitions: tools.names, repetitions: trials, groups, samples,
      method: 'Pinned DSH ToolsService + real executeToolBatch and LocalSubprocessRuntime + dsh-ego-browser tools. Fixtures replace model outputs before pipeline.',
      timing: 'Sum of per-call DSH pipeline wall time, excluding tokenization and model latency. The initial Chrome startup is outside timing.',
      outputs: 'Sum/max of joined plugin text result blocks. Generated tokens use compact JSON with name and JSON-string arguments per call, without IDs or model framing.',
    });
  } finally {
    tools?.close();
    await stop(browser);
  }
}

const agentBrowser = join(trial, 'deps/agent-browser/node_modules/@agent-browser/cli-linux-x64-gnu/bin/agent-browser');
const opencli = join(trial, 'deps/opencli/node_modules/@jackwener/opencli/dist/src');
const marker = "({path:location.pathname,actor:new URLSearchParams(location.search).get('actor'),round:+new URLSearchParams(location.search).get('round'),orders:document.querySelectorAll('.orders li').length})";
const markerPath = (actor, round) => '/orders?actor=' + actor + '&round=' + round;
function findMarker(stdout, actor) {
  const result = JSON.parse(stdout.trim());
  if (actor === 'agent-browser' && result.success !== true) throw new Error('agent-browser eval did not succeed');
  return result.data?.result ?? result.data ?? result.result ?? result;
}
async function mix() {
  const work = await mkdtemp(join(scope, 'tmp/mixed-'));
  const extension = join(work, 'extension');
  await mkdir(extension);
  const extraction = await command('/usr/bin/unzip', [
    '-q', join(trial, 'deps/downloads/opencli-extension-v1.0.27.zip'), '-d', extension,
  ]);
  if (extraction.code !== 0) throw new Error('OpenCLI 扩展解包失败');
  const version = (await readJson(join(extension, 'manifest.json'))).version;
  const daemon = start(process.execPath, [join(opencli, 'daemon.js')]);
  let browser, tools, site, cleanup;
  const rows = [];
  const errors = [];
  const pathsBefore = await load();
  try {
    browser = await chrome(work, 48721, extension);
    await jsonEventually('http://127.0.0.1:19825/ping');
    tools = await pluginTools(work, browser.version.webSocketDebuggerUrl);
    site = await startSite();
    const ab = (...args) => command(agentBrowser, [
      '--session', 'ego-e9-mix', '--cdp', '48721', '--pin-tab', '--json', ...args,
    ]);
    const oc = (...args) => command(process.execPath, [
      join(opencli, 'main.js'), 'browser', '--session', 'ego-e9-mix', ...args,
    ]);
    const ego = (source) => tools.call('ego_script', { script: source }, 'mixed');
    const login = (await ego(script(site, 'T3'))).value.result;
    if (!isDeepStrictEqual(login, site.truth.orders)) throw new Error('ego fixture login failed');

    // Give each tool its own tab before concurrent calls. The fixture uses one default cookie jar.
    const abSetup = await ab('tab', 'new', site.url + markerPath('agent-browser', 0));
    const ocSetup = await oc('open', site.url + markerPath('opencli', 0));
    if (abSetup.code !== 0) errors.push({ where: 'agent-browser initial tab', code: abSetup.code });
    if (ocSetup.code !== 0) errors.push({ where: 'OpenCLI initial tab', code: ocSetup.code, stderr: ocSetup.stderr.slice(-500) });
    const actors = ['ego', 'agent-browser', ...(ocSetup.code === 0 ? ['opencli'] : [])];
    for (let round = 1; round <= 10; round++) {
      const roundLoad = await load();
      const timestamp = performance.now();
      const result = await Promise.allSettled(actors.map(async actor => {
        const url = site.url + markerPath(actor, round);
        if (actor === 'ego') {
          const call = await ego(navigate(site, markerPath(actor, round)) + '\nawait new Promise(r=>setTimeout(r,120))\n' + finish(marker));
          return call.value.result;
        }
        const cli = actor === 'agent-browser' ? ab : oc;
        const opened = await cli('open', url);
        if (opened.code !== 0) throw new Error(actor + ' open exit ' + opened.code);
        await sleep(120);
        const observed = await cli('eval', marker);
        if (observed.code !== 0) throw new Error(actor + ' eval exit ' + observed.code);
        return findMarker(observed.stdout, actor);
      }));
      const targets = (await jsonEventually(browser.http + '/json/list'))
        .filter(target => target.type === 'page' && target.url.startsWith(site.url))
        .map(target => ({ id: target.id, path: new URL(target.url).pathname + new URL(target.url).search }));
      const results = Object.fromEntries(result.map((item, index) => [
        actors[index],
        item.status === 'fulfilled' ? item.value : { error: item.reason.message },
      ]));
      const checks = actors.map(actor => {
        const value = results[actor];
        return value?.actor === actor && value?.round === round && value?.orders === site.truth.orders.length;
      });
      rows.push({
        round, loadAverageStart: roundLoad, loadAverageEnd: await load(),
        ms: performance.now() - timestamp, results, checks, targets,
      });
      console.log(JSON.stringify({ round, actors, checks }));
    }
  } catch (failure) {
    errors.push({ where: 'shared browser', error: sanitizedError(failure, site) });
  } finally {
    tools?.close();
    await site?.close();
    const browserOutcome = browser && await stop(browser);
    const daemonOutcome = await stop(daemon);
    cleanup = { browser: browserOutcome, daemon: daemonOutcome, pidNamespace: true };
  }
  await save('benchmark-mixed.json', {
    date: new Date().toISOString(), browser: browser?.version.Browser, extension: version,
    loadAverageStart: pathsBefore, loadAverageEnd: await load(), runs: rows, cleanup, errors,
    requests: site?.requests,
    method: 'Ego SDK browser-level CDP attachment, agent-browser pinned CDP session, and OpenCLI Browser Bridge extension plus daemon in isolated network/PID namespaces. One fake login creates shared default-context session; each actor writes only its own URL marker and reads DOM/authenticated order count.',
  });
}
if (process.argv[2] === 'mix') await mix();
else await main();
