import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, makeScope, stopOwned, writeRaw } from './common.mjs';
import { startSite } from './site.mjs';
import { bridgeSession, inNetworkNamespace } from './opencli-n1.mjs';
import { cdpSocket, createOpencliO1, discovery, expectedBridgeDomStable } from './opencli-trial.mjs';

const repetitions = [1, 2, 3, 4, 5];

async function o1() {
  const row = { trace: [], nativeTimeout: [] };
  const scope = makeScope('n1audit-');
  const site = await startSite();
  let chrome, install;
  try {
    chrome = await launchChrome({ scope: join(scope, 'chrome') });
    install = await createOpencliO1({ endpoint: chrome.endpoint, fixtureUrl: site.url, scope: join(scope, 'tool') });
    for (const iteration of repetitions) {
      const call = await install.run('feed', [], { audit: true });
      row.trace.push({ iteration, exit: call.exit, methods: call.audit });
    }
    site.setDelay('/item/17', 1700);
    // Each test uses a separate target, keeping the command timeout channel
    // independent while the process waits for its unfinished CDP event handler.
    row.nativeTimeout = await Promise.all(repetitions.map(async iteration => {
      const call = await install.run('item', [17], { env: { OPENCLI_BROWSER_COMMAND_TIMEOUT: '1' }, timeout: 37500 });
      return { iteration, exit: call.exit, ms: call.ms, envelope: call.result };
    }));
  } catch (error) { row.error = error.message; }
  finally {
    await install?.close();
    await chrome?.stop();
    await site.close();
    row.residual = await stopOwned(scope);
  }
  return row;
}

function workerMonitor(safeDomWait) {
  const dbg = chrome.debugger;
  const original = dbg.sendCommand;
  const events = [];
  dbg.sendCommand = function (...args) {
    const [, method, params] = args;
    if (method === 'Runtime.evaluate' || method === 'Page.addScriptToEvaluateOnNewDocument') {
      const source = method === 'Runtime.evaluate' ? params?.expression : params?.source;
      const kind = !source ? 'empty'
        : source.includes('/* PA_N1 */') ? 'fixture'
        : source === safeDomWait ? 'dom-stability-wait'
        : source === '0' || source === '1' ? 'numeric-liveness'
        : ['document.readyState', 'location.href', 'window.location.href'].includes(source.trim()) ? 'navigation-status'
        : 'unclassified';
      events.push({ method, bytes: new TextEncoder().encode(source || '').length, kind });
    }
    return original.apply(this, args);
  };
  globalThis.__paTrialRead = () => events.splice(0);
  globalThis.__paTrialRestore = () => {
    dbg.sendCommand = original;
    delete globalThis.__paTrialRead;
    delete globalThis.__paTrialRestore;
  };
  return dbg.sendCommand !== original;
}

async function installWorkerMonitor(chrome) {
  const cdp = await cdpSocket((await discovery(chrome.endpoint, '/json/version')).webSocketDebuggerUrl);
  const { targetInfos } = await cdp.request('Target.getTargets');
  const worker = targetInfos.find(target => target.type === 'service_worker' && /^chrome-extension:\/\//.test(target.url)
    && target.url.endsWith('/dist/background.js'));
  if (!worker) {
    cdp.close();
    throw new Error('Browser Bridge 服务进程目标未找到');
  }
  const { sessionId } = await cdp.request('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
  const execute = async (expression) => {
    const response = await cdp.request('Runtime.evaluate', { expression, returnByValue: true }, sessionId);
    if (response.exceptionDetails) throw new Error('Browser Bridge CDP 方法记录器初始化或读取失败');
    return response.result.value;
  };
  try {
    if (!await execute('(' + workerMonitor.toString() + ')(' + JSON.stringify(expectedBridgeDomStable) + ')')) {
      throw new Error('Browser Bridge CDP 方法记录器未生效');
    }
    return {
      read: () => execute('globalThis.__paTrialRead()'),
      async close() {
        try { await execute('globalThis.__paTrialRestore()'); }
        finally { cdp.close(); }
      },
    };
  } catch (error) { cdp.close(); throw error; }
}

async function o2(scope, traceOnly = false) {
  const session = await bridgeSession(scope);
  const { site, run, chrome, stop } = session;
  if (!run) return session.row;
  const row = { trace: [], freshBad: [], staleControl: [] };
  let monitor;
  try {
    try { monitor = await installWorkerMonitor(chrome); }
    catch (error) { row.monitorError = error.message; }
    for (const iteration of repetitions) {
      const call = await run('feed', [], { env: { PA_TRIAL_NAV_REV: 'feed-' + iteration } });
      row.trace.push({ iteration, exit: call.exit, methods: monitor ? await monitor.read() : [] });
    }
    if (traceOnly) {
      site.setExpired(true);
      for (const iteration of repetitions) {
        const call = await run('orders', [], { timeout: 7000, session: 'ephemeral', env: { PA_TRIAL_NAV_REV: 'fresh-' + iteration } });
        row.freshBad.push({ kind: '临时会话未登录', iteration, exit: call.exit, ms: call.ms, envelope: call.result });
      }
      return row;
    }
    site.setVerify('/item/17');
    const challenge = await run('item', [17]);
    site.setVerify(null);
    const sameUrl = await run('item', [17]);
    const freshUrl = await run('item', [17], { env: { PA_TRIAL_NAV_REV: 'cleared' } });
    row.staleControl.push({ sameUrl: true, verifyOn: challenge.result?.error, verifyOff: sameUrl.result?.error,
      freshUrl: { exit: freshUrl.exit, resultId: freshUrl.result?.data?.[0]?.id } });
    site.setDelay('/item/17', 1700);
    for (const iteration of repetitions) {
      const call = await run('item', [17], { timeout: 10000, env: { PA_TRIAL_NAV_REV: 'timeout-' + iteration, OPENCLI_BROWSER_COMMAND_TIMEOUT: '1' } });
      row.freshBad.push({ kind: '超时', iteration, exit: call.exit, ms: call.ms, envelope: call.result });
    }
    site.setDelay('/item/17', 0);
    site.setExpired(true);
    for (const iteration of repetitions) {
      const call = await run('orders', [], { timeout: 6000, env: { PA_TRIAL_NAV_REV: 'expired-' + iteration } });
      row.freshBad.push({ kind: '未登录', iteration, exit: call.exit, ms: call.ms, envelope: call.result });
    }
    await monitor?.close();
    monitor = undefined;
    await chrome.stop();
    for (const iteration of repetitions) {
      const call = await run('feed', [], { timeout: 7000, env: { OPENCLI_BROWSER_CONNECT_TIMEOUT: '2' } });
      row.freshBad.push({ kind: '浏览器不在', iteration, exit: call.exit, ms: call.ms, envelope: call.result });
    }
  } catch (error) { row.error = error.message; }
  finally {
    try { await monitor?.close(); }
    finally {
      await stop();
      row.residual = session.row.residual;
    }
  }
  return row;
}

if (process.argv[2] === 'o2-audit-inside') {
  console.log(JSON.stringify(await o2(process.argv[3])));
} else if (process.argv[2] === 'o2-trace-inside') {
  console.log(JSON.stringify(await o2(process.argv[3], true)));
} else if (process.argv[2] === 'o2-trace') {
  const row = await inNetworkNamespace('o2-trace-inside', fileURLToPath(import.meta.url));
  writeRaw('n1-o2-trace.json', row);
  console.log(JSON.stringify({ trace: row.trace?.length, error: row.error, monitorError: row.monitorError }));
} else {
  const [direct, bridge] = await Promise.all([o1(), inNetworkNamespace('o2-audit-inside', fileURLToPath(import.meta.url))]);
  const results = { date: '2026-11-29', o1: direct, o2: bridge };
  writeRaw('n1-audit.json', results);
  console.log(JSON.stringify({ trace: [direct.trace?.length, bridge.trace?.length], errors: [direct.error, bridge.error] }));
}
