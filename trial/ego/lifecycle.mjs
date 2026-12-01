import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { mkdir, mkdtemp, readFile, readdir, readlink, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const working = process.cwd();
const cli = '/opt/ego-package/runtime/ego-linux/bin/ego-browser.mjs';
const fixturePort = Number(process.env.EGO_TRIAL_FIXTURE_PORT || 48740);
const modelPort = fixturePort + 1;
const origin = 'http://127.0.0.1:' + fixturePort;
const start = Date.now();
const output = { date: '2026-11-29', cases: {}, leftovers: [] };
const scratch = await mkdtemp(join(working, 'run-'));
const parsedLoad = async () => (await readFile('/proc/loadavg', 'utf8')).split(' ').slice(0, 3).map(Number);
const siteHits = [];
let seedPermits = 0;
const fixture = `<!doctype html><meta charset="utf-8"><title>Ego local storage fixture</title><script>
const db = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('egotrial', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('markers');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => resolve(request.result);
});
window.putTrial = async () => {
  localStorage.setItem('trialMarker', '1');
  const connection = await db();
  await new Promise((resolve, reject) => {
    const tx = connection.transaction('markers', 'readwrite');
    tx.objectStore('markers').put('1', 'fixture');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  connection.close();
};
window.readTrial = async () => {
  const connection = await db();
  const idb = await new Promise((resolve, reject) => {
    const request = connection.transaction('markers').objectStore('markers').get('fixture');
    request.onsuccess = () => resolve(request.result === '1');
    request.onerror = () => reject(request.error);
  });
  connection.close();
  const names = document.cookie.split(';').map(row => row.trim().split('=')[0]);
  return { persistedCookie: names.includes('egotrial_p'), sessionCookie: names.includes('egotrial_s'),
    localStorage: localStorage.getItem('trialMarker') === '1', indexedDB: idb,
    page: location.pathname };
};
</script><body>Ego local fixture</body>`;
const server = createServer((request, response) => {
  const seedIssued = request.url === '/seed' && seedPermits > 0;
  siteHits.push({ path: request.url, method: request.method, seedIssued });
  if (seedIssued) {
    seedPermits--;
    response.setHeader('set-cookie', ['egotrial_p=1; Path=/; Max-Age=3600', 'egotrial_s=1; Path=/']);
  }
  if (request.url === '/logout') {
    response.setHeader('set-cookie', ['egotrial_p=; Path=/; Max-Age=0', 'egotrial_s=; Path=/; Max-Age=0']);
  }
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  response.end(fixture);
});
await new Promise(resolve => server.listen(fixturePort, '127.0.0.1', resolve));

async function scopeFor(name, noInternalSandbox = true) {
  const dir = join(scratch, name);
  for (const child of ['config', 'cache', 'data', 'state', 'profile', 'dsh']) {
    await mkdir(join(dir, child), { recursive: true });
  }
  return {
    dir,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(dir, 'config'),
      XDG_CACHE_HOME: join(dir, 'cache'),
      XDG_DATA_HOME: join(dir, 'data'),
      XDG_STATE_HOME: join(dir, 'state'),
      DSH_HOME: join(dir, 'dsh'),
      EGO_LINUX_PROFILE: join(dir, 'profile'),
      EGO_LINUX_CHROME: join(working, 'lifecycle-chrome.sh'),
      EGO_LINUX_HEADLESS: '1',
      EGO_LINUX_EXTRA_ARGS: noInternalSandbox ? '--no-sandbox' : '',
      EGO_TRIAL_CHROME_LOG: join(dir, 'chrome.log'),
      EGO_LINUX_SPACE_IDLE_MIN: '0',
    },
  };
}

function runCli(scope, args = [], source = '', env = scope.env, launcher = cli) {
  const begin = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [launcher, ...args], { env, cwd: scope.dir });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', data => { stdout += data; });
    child.stderr.on('data', data => { stderr += data; });
    child.on('error', reject);
    child.on('close', (exit, signal) => {
      resolve({ exit, signal, ms: Math.round(performance.now() - begin), stdout, stderr });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(source);
  });
}

async function call(scope, source, env) {
  const result = await runCli(scope, [], source, env);
  if (result.exit !== 0) throw new Error(result.stderr || result.stdout);
  const line = result.stdout.trim().split('\n').findLast(row => row.startsWith('trial:'));
  if (!line) throw new Error('runtime returned no measurement: ' + result.stdout + result.stderr);
  return { ms: result.ms, value: JSON.parse(line.slice(6)) };
}

function inSpace(name, source) {
  return `
const space = await taskSpaces.useOrCreate(${JSON.stringify(name)});
${source}
`;
}
const log = expression => `console.log('trial:' + JSON.stringify(${expression}));`;
const goto = path => `await page.goto(${JSON.stringify(origin + path)});`;
const observe = () => log(`{space: space.id, target: (await browser.currentTab()).targetId, storage: await page.evaluate('window.readTrial()')}`);

async function browserState(scope) {
  return JSON.parse((await runCli(scope, ['--status'])).stdout);
}

async function lockPid(scope) {
  try {
    const lock = await readlink(join(scope.dir, 'profile', 'SingletonLock'));
    return Number(lock.split('-').at(-1));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function procRows(dir) {
  const rows = await Promise.all((await readdir('/proc')).filter(name => /^\d+$/.test(name)).map(async name => {
    try {
      const [argv, status, stat] = await Promise.all(['cmdline', 'status', 'stat'].map(file => readFile(join('/proc', name, file), 'utf8')));
      if (!argv.includes(dir) || !argv.startsWith('/opt/chrome-for-testing/')) return null;
      const tail = stat.slice(stat.lastIndexOf(') ') + 2).split(' ');
      if (tail[0] === 'Z') return null;
      return {
        pid: Number(name),
        kind: argv.match(/--type=([\w-]+)/)?.[1] || (argv.startsWith('/opt/chrome-for-testing/chrome_crashpad_handler') ? 'crashpad' : 'browser'),
        rssKiB: Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1] || 0),
        cpuTicks: Number(tail[11]) + Number(tail[12]),
        chromeNoSandbox: /(?:^|[\0 ])--no-sandbox(?=$|[\0 ])/.test(argv),
      };
    } catch (error) {
      if (['ENOENT', 'ESRCH'].includes(error.code)) return null;
      throw error;
    }
  }));
  return rows.filter(Boolean);
}

const sum = (rows, field) => rows.reduce((value, row) => value + row[field], 0);
const summary = async scope => {
  const rows = await procRows(scope.dir);
  return { load: await parsedLoad(), count: rows.length, rssKiB: sum(rows, 'rssKiB'), cpuTicks: sum(rows, 'cpuTicks'), rows };
};

async function waitForMainGone(scope, pid) {
  for (let retry = 0; retry < 100; retry++) {
    if (!(await procRows(scope.dir)).some(row => row.pid === pid)) return;
    await delay(25);
  }
  throw new Error('main browser did not exit');
}

async function stop(scope) {
  const state = await browserState(scope);
  if (state.running) await runCli(scope, ['--stop']);
  await delay(250);
  const leftovers = await procRows(scope.dir);
  leftovers.forEach(row => process.kill(row.pid, 'SIGTERM'));
}

async function lifecycle(signal, idleSeconds = 6) {
  const scope = await scopeFor(signal + '-' + idleSeconds);
  try {
    const loadBefore = await parsedLoad();
    seedPermits++;
    const cold = await call(scope, inSpace('retention', `${goto('/seed')} await page.evaluate('window.putTrial()'); ${observe()}`));
    const before = await browserState(scope);
    const singletonBefore = await lockPid(scope);
    const warm = await call(scope, inSpace('retention', observe()));
    const reused = (await browserState(scope)).pid === before.pid;
    const idleBefore = await summary(scope);
    await delay(idleSeconds * 1000);
    const idleAfter = await summary(scope);
    const endAction = signal === 'graceful' ? await runCli(scope, ['--stop']) : (process.kill(before.pid, signal), null);
    await waitForMainGone(scope, before.pid);
    const singletonAfterExit = await lockPid(scope);
    const after = await call(scope, inSpace('retention', `${goto('/status')} ${observe()}`));
    const restarted = await browserState(scope);
    return {
      loadBefore, cold, warm, idleBefore, idleAfter, idleSeconds,
      idleCpuTicks: idleAfter.cpuTicks - idleBefore.cpuTicks,
      reused, beforePid: before.pid, endAction, singletonBefore, singletonAfterExit,
      after, afterPid: restarted.pid, singletonAfterRestart: await lockPid(scope),
    };
  } finally {
    await stop(scope);
  }
}

const dshLauncher = '/opt/dsh-host/node_modules/@deepseek-ai/dsh/lib/bin.js';
async function dshProfile(scope, profileName, isolated = false, chromeArgs = '--no-sandbox') {
  const profile = join(scope.env.DSH_HOME, 'profiles', profileName);
  await mkdir(profile, { recursive: true });
  await symlink('/opt/dsh-host/node_modules', join(profile, 'node_modules'));
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'ego-trial-dsh-profile', private: true, dependencies: { 'dsh-ego-browser': '0.15.3' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', profileName === 'sdk' ? '@deepseek-ai/dsh-sdk-app' : '@deepseek-ai/dsh-headless', 'dsh-ego-browser'] } },
  }));
  await writeFile(join(profile, 'cordis.patch.yml'), `- id: agent-default-model
  config:
    provider: ego-trial
    model: fixture
- id: llm-pi-ai
  config:
    providers:
      ego-trial:
        apiKeyEnv: EGO_TRIAL_MODEL_AUTH
        api: openai-completions
        baseURL: http://127.0.0.1:${modelPort}/v1
        models:
          - id: fixture
- id: session-title-llm
  disabled: true
- id: ego-browser
  config:
    chromePath: ${scope.env.EGO_LINUX_CHROME}
    chromeArgs: ${JSON.stringify(chromeArgs)}
    isolateSpaces: ${isolated}
    disableFrameRelay: true
`);
  const dshEnv = { ...scope.env, DSH_TELEMETRY_DISABLED: '1', EGO_TRIAL_MODEL_AUTH: randomUUID() };
  delete dshEnv.EGO_LINUX_CHROME;
  delete dshEnv.EGO_LINUX_EXTRA_ARGS;
  return dshEnv;
}

let completionSeq = 0;
function completion(response, calls) {
  const sequence = ++completionSeq;
  const tools = calls.map(({ name, args }, index) => ({
    index, id: 'call_fixture_' + sequence + '_' + index, type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  }));
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  const base = { id: 'fixture-' + sequence, object: 'chat.completion.chunk', model: 'fixture', created: 1 };
  const event = (delta, reason = null) => response.write('data: ' + JSON.stringify({
    ...base, choices: [{ index: 0, delta, finish_reason: reason }],
  }) + '\n\n');
  event({ role: 'assistant' });
  event(tools.length ? { tool_calls: tools } : { content: 'Fixture complete' });
  event({}, tools.length ? 'tool_calls' : 'stop');
  response.end('data: [DONE]\n\n');
}

async function mockModel(respond) {
  const mock = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    await respond(JSON.parse(Buffer.concat(chunks)), request, response);
  });
  await new Promise(resolve => mock.listen(modelPort, '127.0.0.1', resolve));
  return mock;
}

async function dshRestart(nativeSandbox = false) {
  const scope = await scopeFor(nativeSandbox ? 'dsh-sandbox' : 'dsh-restart');
  const dshEnv = await dshProfile(scope, 'headless', false, nativeSandbox ? '' : '--no-sandbox');
  const modelRequests = [];
  let phase = 'seed';
  const mock = await mockModel(async (params, request, response) => {
    const latest = params.messages.findLastIndex(row => row.role === 'user');
    const toolReturned = params.messages.slice(latest + 1).some(row => row.role === 'tool');
    const tools = (params.tools || []).map(row => row.function?.name).filter(Boolean);
    const init = phase === 'seed';
    const sendTool = tools.includes('ego_script') && !toolReturned;
    const code = init ? `${goto('/seed')} await page.evaluate('window.putTrial()');` : goto('/status');
    const tool = { name: 'ego_script', args: {
      script: code + "console.log('@@DSH_RESULT@@' + JSON.stringify(await page.evaluate('window.readTrial()')));",
    } };
    modelRequests.push({ path: request.url, init, toolReturned,
      browserPids: (await procRows(scope.dir)).filter(row => row.kind === 'browser').map(row => row.pid),
      tools: tools.filter(name => name.startsWith('ego_')),
    });
    completion(response, sendTool ? [tool] : []);
  });
  function events(raw) {
    return raw.stdout.trim().split('\n').flatMap(line => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  }
  const args = ['--profile', 'headless', '--json'];
  try {
    const loadBefore = await parsedLoad();
    if (!nativeSandbox) seedPermits++;
    const init = await runCli(scope, [...args, 'Initialize localhost storage fixture.'], '', dshEnv, dshLauncher);
    if (nativeSandbox) {
      const launchLog = (await readFile(scope.env.EGO_TRIAL_CHROME_LOG, 'utf8')).split('\n')
        .filter(line => /namespace|usable sandbox|FATAL/i.test(line)).slice(0, 4);
      return { loadBefore, init, launchLog, modelRequests, processes: await summary(scope) };
    }
    const session = events(init).find(event => event.type === 'session')?.sessionId;
    const initObserved = events(init).filter(event => event.type === 'tool_result').map(event => JSON.parse(event.result || '{}').result);
    if (!initObserved.some(value => value?.persistedCookie && value.sessionCookie && value.localStorage && value.indexedDB)) {
      throw new Error('fixture did not initialize: ' + init.stderr + init.stdout);
    }
    await delay(3000);
    const afterFirstExit = await summary(scope);
    const singletonAfterFirstExit = await lockPid(scope);
    const loadBeforeRestart = await parsedLoad();
    phase = 'check';
    const check = session ? await runCli(scope, [...args, '--session-id', session, 'Check localhost storage fixture.'], '', dshEnv, dshLauncher) : null;
    await delay(3000);
    const afterSecondExit = await summary(scope);
    return { loadBefore, init, afterFirstExit, singletonAfterFirstExit, loadBeforeRestart, check, afterSecondExit, modelRequests };
  } finally {
    mock.close();
    await stop(scope);
  }
}

function sdkClient(scope, env) {
  const child = spawn(process.execPath, [dshLauncher, '--profile', 'sdk'], { env, cwd: scope.dir });
  const pending = new Map();
  const notifications = [];
  let serial = 0;
  let diagnostic = '';
  child.stderr.on('data', chunk => { diagnostic += chunk; });
  const exited = new Promise(resolve => child.on('exit', (code, signal) => resolve({ code, signal, diagnostic })));
  createInterface({ input: child.stdout }).on('line', line => {
    const frame = JSON.parse(line);
    if (frame.method === 'subagent.started' || frame.method === 'subagent.finished') {
      const { parentSessionId, childSessionId, status } = frame.params;
      notifications.push({ method: frame.method, parentSessionId, childSessionId, status });
    }
    const handler = pending.get(frame.id);
    if (handler) handler(frame);
  });
  function rpc(method, params) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('SDK timed out on ' + method + ': ' + diagnostic));
      }, 25000);
      pending.set(id, frame => {
        clearTimeout(timer);
        pending.delete(id);
        if (frame.error) reject(new Error(JSON.stringify(frame.error)));
        else resolve(frame.result);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, id, params }) + '\n');
    });
  }
  return { child, exited, notifications, rpc };
}

async function dshSessions(isolated) {
  const scope = await scopeFor(isolated ? 'sdk-isolated' : 'sdk-shared');
  const dshEnv = await dshProfile(scope, 'sdk', isolated);
  const firstSiteRequest = siteHits.length;
  const requests = [];
  const starts = [];
  const a = 'session-' + randomUUID(), b = 'session-' + randomUUID(), parent = 'session-' + randomUUID();
  const read = { name: 'ego_js', args: { expression: 'window.readTrial()' } };
  const navigate = path => ({ name: 'ego_navigate', args: { url: origin + path } });
  function plan(tag) {
    if (tag === 'parent') return [['child-x', 'child-y'].map(name => ({
      name: 'subagent', args: { name, description: 'Inspect localhost fixture page', prompt: '[EGO:' + name + ']' },
    }))];
    if (tag === 'a-logout') return [[navigate('/logout')], [read]];
    if (tag === 'b-check') return [[read]];
    if (tag === 'a-close') return [[{ name: 'ego_space_close', args: { name: 'dsh-agent-' + a.slice(8, 16) } }]];
    return [[navigate('/' + tag)], [read]];
  }
  const mock = await mockModel(async (params, request, response) => {
    const last = params.messages.findLastIndex(row => row.role === 'user' && JSON.stringify(row.content).includes('[EGO:'));
    const tag = /\[EGO:([a-z-]+)\]/.exec(JSON.stringify(params.messages[last]?.content || ''))?.[1] || 'unknown';
    const flow = params.messages.slice(last + 1);
    const step = flow.filter(row => row.role === 'assistant' && row.tool_calls?.length).length;
    const wanted = tag === 'unknown' ? [] : plan(tag)[step] || [];
    const offered = new Set((params.tools || []).map(row => row.function?.name));
    const results = flow.filter(row => row.role === 'tool').map(row => ({
      call: row.tool_call_id, result: typeof row.content === 'string' ? row.content : JSON.stringify(row.content),
    }));
    requests.push({
      tag, step, time: performance.now(), load: await parsedLoad(), path: request.url, results,
      calls: wanted.map(row => row.name), absent: wanted.filter(row => !offered.has(row.name)).map(row => row.name),
    });
    completion(response, wanted.filter(row => offered.has(row.name)));
  });
  const sdk = sdkClient(scope, dshEnv);
  async function turn(sessionId, tag) {
    starts.push({ sessionId, tag, load: await parsedLoad(), time: performance.now() });
    await sdk.rpc('session/prompt', { sessionId, contentBlocks: [{ type: 'text', text: '[EGO:' + tag + ']' }] });
    await sdk.rpc('session/wait', { sessionId });
  }
  async function spaces() {
    const saved = JSON.parse(await readFile(join(scope.env.XDG_STATE_HOME, 'ego-lite-linux', 'task-spaces.json'), 'utf8'));
    return saved.spaces.map(row => ({
      name: row.name, targetIds: row.targetIds, isolation: Boolean(row.browserContextId), urls: row.urls,
    }));
  }
  try {
    const init = await sdk.rpc('initialize', { cwd: scope.dir, provider: 'ego-trial', model: 'fixture' });
    seedPermits++;
    const seed = await call(scope, inSpace('seed-default', `${goto('/seed')} await page.evaluate('window.putTrial()'); ${observe()}`));
    await Promise.all([turn(a, 'a'), turn(b, 'b')]);
    const twoSessions = await spaces();
    await turn(a, 'a-logout');
    await turn(b, 'b-check');
    await turn(parent, 'parent');
    const afterChildren = await spaces();
    await turn(a, 'a-close');
    const afterClose = await spaces();
    await sdk.rpc('shutdown');
    sdk.child.stdin.end();
    const dshExit = await sdk.exited;
    return { init, seed, starts, requests, children: sdk.notifications, twoSessions, afterChildren, afterClose, dshExit,
      siteHits: siteHits.slice(firstSiteRequest),
    };
  } catch (error) {
    return { error: error.stack, starts, requests, children: sdk.notifications };
  } finally {
    sdk.child.kill('SIGTERM');
    await sdk.exited;
    mock.close();
    await stop(scope);
  }
}

async function spaceProbe(isolated) {
  const scope = await scopeFor(isolated ? 'spaces-isolated' : 'spaces-shared');
  const isolatedEnv = { ...scope.env, EGO_ISOLATE_SPACES: isolated ? '1' : '0' };
  const address = (name, path, extra = '') => call(scope, inSpace(name, `${goto(path)} ${extra} ${observe()}`), isolatedEnv);
  const concurrent = promises => Promise.allSettled(promises).then(values => values.map(row =>
    row.status === 'fulfilled' ? row.value : { error: row.reason.message }));
  try {
    const loadBefore = await parsedLoad();
    seedPermits++;
    await call(scope, inSpace('seed-default', `${goto('/seed')} await page.evaluate('window.putTrial()'); ${observe()}`));
    const initial = [await address('A', '/a'), await address('B', '/b')];
    const parallel = [];
    for (let round = 0; round < 5; round++) {
      parallel.push({ load: await parsedLoad(), values: await concurrent([
        address('A', '/a-' + round), address('B', '/b-' + round),
      ]) });
    }
    const logoutA = await address('A', '/logout');
    const afterB = await address('B', '/status');
    const same = [];
    for (let round = 0; round < 3; round++) {
      same.push({ load: await parsedLoad(), values: await concurrent([
        address('A', '/same-x-' + round), address('A', '/same-y-' + round),
      ]) });
    }
    const idleEnv = { ...isolatedEnv, EGO_LINUX_SPACE_IDLE_MIN: '0.04' };
    const list = log('(await taskSpaces.list()).map(({name, id}) => ({name, id}))');
    const beforeIdle = await call(scope, inSpace('B', list), idleEnv);
    await delay(3000);
    const afterIdle = await call(scope, list, idleEnv);
    const explicit = await call(scope, `await taskSpaces.complete('B', {keep:false}); ${list}`, idleEnv);
    return { loadBefore, initial, parallel, logoutA, afterB, same, beforeIdle, afterIdle, explicit, loadAfter: await parsedLoad() };
  } finally {
    await stop(scope);
  }
}

async function sandboxProbe() {
  const scope = await scopeFor('sandbox-chrome-native', false);
  const loadBefore = await parsedLoad();
  const result = await runCli(scope, [], inSpace('native-sandbox', `${goto('/status')} ${observe()}`));
  const launchLog = (await readFile(scope.env.EGO_TRIAL_CHROME_LOG, 'utf8')).split('\n').filter(line => /namespace|usable sandbox|FATAL/i.test(line)).slice(0, 4);
  const processStats = await summary(scope);
  await stop(scope);
  return { loadBefore, result, launchLog, processStats };
}

const measurements = new Map([
  ['graceful', () => lifecycle('graceful')],
  ['SIGTERM', () => lifecycle('SIGTERM')],
  ['SIGKILL', () => lifecycle('SIGKILL')],
  ['SIGTERM-45', () => lifecycle('SIGTERM', 45)],
  ['SIGKILL-45', () => lifecycle('SIGKILL', 45)],
  ['DSH-restart', dshRestart],
  ['DSH-sessions', () => dshSessions(false)],
  ['DSH-sessions-isolated', () => dshSessions(true)],
  ['E3-shared', () => spaceProbe(false)],
  ['E3-isolated', () => spaceProbe(true)],
  ['E4', sandboxProbe],
  ['E4-DSH-native', () => dshRestart(true)],
]);
try {
  for (const kind of process.argv.slice(2)) {
    try {
      const measure = measurements.get(kind);
      if (!measure) throw new Error('unknown measurement: ' + kind);
      output.cases[kind] = await measure();
    } catch (error) {
      output.cases[kind] = { error: error.stack, load: await parsedLoad() };
    }
    if (output.cases[kind].error) process.exitCode = 1;
    if (measurements.has(kind)) {
      await writeFile(join(working, 'lifecycle-' + kind + '.json'), JSON.stringify(output.cases[kind], null, 2) + '\n');
    }
    console.log(kind, output.cases[kind].error || 'recorded');
  }
} finally {
  server.close();
  output.leftovers = await procRows(scratch);
  output.siteHits = siteHits;
  output.ms = Date.now() - start;
  await writeFile(join(scratch, 'lifecycle-all.json'), JSON.stringify(output, null, 2) + '\n');
}
