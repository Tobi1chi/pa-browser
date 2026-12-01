import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

export const root = dirname(fileURLToPath(import.meta.url));
const deps = join(root, 'deps');
const requireAt = (dir) => createRequire(join(deps, dir, 'package.json'));
export const playwright = requireAt('baseline')('playwright-core');
export const parse5 = requireAt('metrics')('parse5');
const { encode } = requireAt('metrics')('gpt-tokenizer/encoding/o200k_base');
const { Tokenizer } = requireAt('metrics')('@huggingface/tokenizers');
const dsPath = join(deps, 'downloads/deepseek-tokenizer.json');
const dsConfigPath = join(deps, 'downloads/deepseek-tokenizer-config.json');
const deepseek = existsSync(dsPath)
  ? new Tokenizer(JSON.parse(readFileSync(dsPath)), existsSync(dsConfigPath) ? JSON.parse(readFileSync(dsConfigPath)) : {})
  : undefined;
export const binaries = {
  chrome: join(deps, 'chrome/chrome-linux64/chrome'),
  chromeWrapper: join(root, 'chrome.sh'),
  agentBrowser: join(deps, 'agent-browser/node_modules/@agent-browser/cli-linux-x64-gnu/bin/agent-browser'),
  playwrightCli: join(deps, 'playwright-cli/node_modules/.bin/playwright-cli'),
  playwrightMcp: join(deps, 'playwright-mcp/node_modules/.bin/playwright-mcp'),
  chromeMcp: join(deps, 'chrome-mcp/node_modules/.bin/chrome-devtools-mcp'),
  opencli: join(deps, 'opencli/node_modules/.bin/opencli'),
  x11: join(deps, 'x11/usr/bin'),
};
const stableHome = join(root, 'tmp/runtime-home');
mkdirSync(stableHome, { recursive: true, mode: 0o700 });
export const env = {
  PATH: process.env.PATH,
  LANG: 'C.UTF-8',
  HOME: stableHome,
  TMPDIR: join(root, 'tmp'),
  XDG_CACHE_HOME: join(stableHome, 'cache'),
  XDG_CONFIG_HOME: join(stableHome, 'config'),
  XDG_DATA_HOME: join(stableHome, 'data'),
  DO_NOT_TRACK: '1',
  CI: '1',
  CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS: '1',
  AGENT_BROWSER_NO_VERSION_CHECK: '1',
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
  TRIAL_RUN_ID: process.env.TRIAL_RUN_ID ?? 'trial-direct',
  DEBUG: '',
};

export function makeScope(prefix = 's-') {
  return mkdtempSync(join(root, 'tmp', prefix));
}

export function scopedEnv(scope, extra = {}) {
  for (const dir of ['home', 'tmp', 'cache', 'config', 'data', 'sockets', 'pw', '.playwright']) {
    mkdirSync(join(scope, dir), { recursive: true, mode: 0o700 });
  }
  writeFileSync(join(scope, '.trial-owner'), env.TRIAL_RUN_ID, { mode: 0o600 });
  return {
    ...env,
    HOME: join(scope, 'home'),
    TMPDIR: join(scope, 'tmp'),
    XDG_CACHE_HOME: join(scope, 'cache'),
    XDG_CONFIG_HOME: join(scope, 'config'),
    XDG_DATA_HOME: join(scope, 'data'),
    AGENT_BROWSER_SOCKET_DIR: join(scope, 'sockets'),
    PWTEST_DAEMON_SESSION_DIR: join(scope, 'pw'),
    PWTEST_SOCKETS_DIR: join(scope, 'sockets'),
    TRIAL_SCOPE: scope,
    ...extra,
  };
}

export function redact(value) {
  return String(value ?? '')
    .replace(/fixture-only-pass/g, '[REDACTED]')
    .replace(/\b(?:trial-auth|trial-password|trial-cookie)-[\w-]+\b/gi, '[REDACTED]')
    .replace(/\b(?:ws|wss):\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+/g, '[LOCAL-CDP]')
    .replace(/(\b(?:password|authorization|set-cookie|access_token|api_key)\s*[:=]\s*)([^\s"'\\,;}]+)/gi, '$1[REDACTED]');
}

export function outputMetrics(value) {
  const text = String(value ?? '');
  return {
    bytes: Buffer.byteLength(text),
    o200k: encode(text, { disallowedSpecial: new Set() }).length,
    deepseek: deepseek?.encode(text, { add_special_tokens: false }).ids.length ?? null,
  };
}

export function writeRaw(relative, value) {
  const file = join(root, 'raw', relative);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const text = typeof value === 'string' && !relative.endsWith('.json')
    ? value
    : JSON.stringify(value, null, 2) + '\n';
  writeFileSync(file, redact(text), { mode: 0o600 });
}

export function runProgram(file, args, { env: processEnv = env, cwd = root, timeout = 20000 } = {}) {
  const started = performance.now();
  return new Promise((done) => {
    const child = spawn(file, args, { env: processEnv, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { stderr += error.message; });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeout);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      done({ stdout: redact(stdout), stderr: redact(stderr), exit: timedOut ? 124 : code ?? 1, signal, ms: performance.now() - started });
    });
  });
}

export function ownedProcesses(scope = join(root, 'tmp'), runId) {
  const processes = new Map();
  const taskTemp = join(root, 'tmp');
  for (const id of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    const pid = Number(id);
    try {
      const stat = readFileSync('/proc/' + id + '/status', 'utf8');
      if (!stat.includes('\nUid:\t' + process.getuid() + '\t')) continue;
      const value = (name) => stat.match(new RegExp('^' + name + ':\\s*([^\\n]+)', 'm'))?.[1].trim();
      if (pid === process.pid || value('State')?.startsWith('Z')) continue;
      const row = { pid, ppid: Number(value('PPid')), comm: value('Name'), rssKiB: Number(value('VmRSS')?.split(/\s+/)[0]) || 0 };
      processes.set(pid, row);
      let directory;
      try { directory = readlinkSync('/proc/' + id + '/cwd'); }
      catch (error) {
        if (!['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code)) throw error;
        continue;
      }
      while (directory.startsWith(taskTemp + '/')) {
        const marker = join(directory, '.trial-owner');
        if (existsSync(marker)) {
          if ((!runId || readFileSync(marker, 'utf8') === runId) && (directory === scope || directory.startsWith(scope + '/'))) row.scope = directory;
          break;
        }
        directory = dirname(directory);
      }
    } catch (error) {
      if (!['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code)) throw error;
    }
  }
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const row of processes.values()) {
      const parent = processes.get(row.ppid);
      if (!row.scope && parent?.scope) {
        row.scope = parent.scope;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return [...processes.values()].filter((row) => row.scope);
}

function signalIfPresent(pid, signal) {
  try { process.kill(pid, signal); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
}

export async function stopOwned(scope, runId) {
  for (const { pid } of ownedProcesses(scope, runId)) signalIfPresent(pid, 'SIGTERM');
  await sleep(250);
  for (const { pid } of ownedProcesses(scope, runId)) signalIfPresent(pid, 'SIGKILL');
  await sleep(150);
  return ownedProcesses(scope, runId);
}

export async function launchChrome({ profile, headed = false, env: extra = {}, args = [], scope = makeScope('c-') } = {}) {
  profile = resolve(profile ?? join(scope, 'profile'));
  const processEnv = scopedEnv(scope, extra);
  const child = spawn(binaries.chromeWrapper, [
    ...headed ? [] : ['--headless'],
    '--remote-debugging-port=0', '--user-data-dir=' + profile, ...args, 'about:blank',
  ], { env: processEnv, cwd: scope, stdio: ['ignore', 'ignore', 'pipe'] });
  let diagnostics = '';
  child.stderr.on('data', (chunk) => { diagnostics = (diagnostics + chunk).slice(-12000); });
  child.on('error', (error) => { diagnostics += error.message; });
  const stopped = new Promise((done) => child.on('close', done));
  let browserPid;
  async function stop(signal = 'SIGTERM') {
    if (browserPid) signalIfPresent(browserPid, signal);
    else child.kill(signal);
    await Promise.race([stopped, sleep(1500)]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
  const activePortPath = join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    if (existsSync(activePortPath)) {
      const [port] = readFileSync(activePortPath, 'utf8').split('\n');
      const endpoint = 'http://127.0.0.1:' + port;
      try {
        const state = await fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(300) });
        if (state.ok) {
          const rows = ownedProcesses(scope);
          const descendants = new Set([child.pid]);
          for (let pass = 0; pass < 5; pass++) {
            for (const row of rows) if (descendants.has(row.ppid)) descendants.add(row.pid);
          }
          const chromePids = new Set(rows.filter((row) => row.comm === 'chrome').map((row) => row.pid));
          browserPid = rows.find(({ pid, ppid }) => chromePids.has(pid) && descendants.has(pid) && !chromePids.has(ppid))?.pid;
          return { endpoint, child, browserPid, profile, scope, stop, logs: () => redact(diagnostics) };
        }
      } catch (error) {
        if (!['TypeError', 'TimeoutError'].includes(error.name)) throw error;
      }
    }
    await sleep(50);
  }
  await stop();
  throw new Error('Chrome CDP unavailable: ' + redact(diagnostics));
}

function stdioMcp(file, args, scope, processEnv) {
  const child = spawn(file, args, { cwd: scope, env: processEnv, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout });
  let stderr = '', serial = 0;
  const pending = new Map();
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-16000); });
  const fail = (message) => {
    for (const { reject } of pending.values()) reject(new Error(message));
    pending.clear();
  };
  child.on('error', (error) => fail(error.message));
  child.stdin.on('error', (error) => fail(error.message));
  const exited = new Promise((done) => child.on('close', () => {
    fail('MCP process closed: ' + redact(stderr));
    done();
  }));
  lines.on('line', (line) => {
    let reply;
    try { reply = JSON.parse(line); }
    catch { return; }
    const waiter = pending.get(reply.id);
    if (!waiter) return;
    pending.delete(reply.id);
    if (reply.error) waiter.reject(new Error(JSON.stringify(reply.error)));
    else waiter.resolve(reply.result);
  });
  const send = (value) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
  const request = (method, params = {}) => {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('MCP timeout: ' + method));
      }, 18000);
      pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      send({ id, method, params });
    });
  };
  const ready = async () => {
    await request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'pa-browser-trial', version: '1.0.0' },
    });
    send({ method: 'notifications/initialized' });
  };
  return {
    child,
    ready,
    async run(command, params = {}) {
      const started = performance.now();
      const offset = stderr.length;
      try {
        const result = await (command === 'tools/list'
          ? request(command, params)
          : request('tools/call', { name: command, arguments: params }));
        const stdout = redact(JSON.stringify(result));
        return { stdout, stderr: redact(stderr.slice(offset)), exit: result.isError ? 1 : 0, ms: performance.now() - started, data: JSON.parse(stdout) };
      } catch (error) {
        return { stdout: '', stderr: redact(error.message + '\n' + stderr.slice(offset)), exit: 1, ms: performance.now() - started };
      }
    },
    async close() {
      child.stdin.end();
      await Promise.race([exited, sleep(500)]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await Promise.race([exited, sleep(500)]);
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    },
  };
}

export async function driver(name, { endpoint, session = 'trial', scope = makeScope('d-'), args = [], env: extra = {} } = {}) {
  const processEnv = scopedEnv(scope, extra);
  const launchArgs = { executablePath: binaries.chromeWrapper };
  const config = join(scope, '.playwright/cli.config.json');
  const common = { scope, session, env: processEnv };
  if (name === 'agent-browser') {
    const flags = ['--session', session, ...(endpoint ? ['--cdp', endpoint] : ['--executable-path', binaries.chromeWrapper]), ...args];
    const run = (command, ...input) => runProgram(binaries.agentBrowser, [...flags, command, ...input], { env: processEnv, cwd: scope });
    return { ...common, run, close: () => run('close') };
  }
  if (name === 'playwright-cli') {
    writeFileSync(config, JSON.stringify({ browser: { launchOptions: launchArgs } }));
    const flags = ['-s=' + session, ...args];
    let attached = false;
    const raw = (command, ...input) => runProgram(binaries.playwrightCli, [...flags, command, ...input], { env: processEnv, cwd: scope });
    async function run(command, ...input) {
      if (endpoint && !attached) {
        const result = await raw('attach', '--cdp=' + endpoint, ...(command === 'attach' ? input.filter((arg) => !String(arg).includes(endpoint)) : []));
        attached = result.exit === 0 && !/(^|\n)Error:/i.test(result.stdout + result.stderr);
        if (command === 'attach' || !attached) return result;
      }
      const options = command === 'open' ? [...input, '--config=' + config] : input;
      return raw(command, ...options);
    }
    return { ...common, run, close: () => raw(endpoint ? 'detach' : 'close') };
  }
  const isPlaywright = name === 'playwright-mcp';
  const flags = isPlaywright ? [] : ['--no-usage-statistics', '--no-performance-crux'];
  if (name === 'chrome-slim') flags.push('--slim');
  if (endpoint) {
    flags.push(isPlaywright ? '--cdp-endpoint' : '--browserUrl', endpoint);
  } else {
    flags.push('--headless', '--isolated', isPlaywright ? '--executable-path' : '--executablePath', binaries.chromeWrapper);
  }
  const client = stdioMcp(isPlaywright ? binaries.playwrightMcp : binaries.chromeMcp, [...flags, ...args], scope, processEnv);
  try {
    await client.ready();
    return { ...common, ...client };
  } catch (error) {
    await client.close();
    throw error;
  }
}
