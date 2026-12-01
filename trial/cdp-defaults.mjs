import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { binaries, launchChrome, makeScope, ownedProcesses, redact, runProgram, scopedEnv, stopOwned, writeRaw } from './common.mjs';
import { connectCore, toolTarget } from './lifecycle.mjs';
import { startSite } from './site.mjs';
import { relayCdp } from './workers.mjs';

const defaults = {
  'agent-browser': { exe: binaries.agentBrowser, manual: 'https://agent-browser.dev/commands' },
  'playwright-cli': { exe: binaries.playwrightCli, manual: 'https://playwright.dev/agent-cli/configuration' },
  'chrome-mcp': { exe: binaries.chromeMcp, manual: 'https://developer.chrome.com/docs/devtools/agents/get-started/configuration/' },
};
const sourceFields = {
  'Page.addScriptToEvaluateOnNewDocument': 'source',
  'Runtime.evaluate': 'expression',
  'Runtime.callFunctionOn': 'functionDeclaration',
};
const browserMarker = () => ({ present: 'webdriver' in navigator, value: navigator.webdriver ?? null });
const pattern = /\b(?:webdriver|stealth)\b/i;
const optionPattern = /^\s*(?:-[a-z],\s*)?--[\w-]*(?:stealth|undetected|anti-?detect|evasion|fingerprint)[\w-]*(?:\s|=|,|$)/i;

function maskedHelp(output) {
  const lines = output.stdout.split(/\r?\n/).filter((line) => optionPattern.test(line));
  return {
    exit: output.exit,
    foundSwitchCount: lines.length,
    defaults: lines.map((line) => line.match(/\bdefault\s*:\s*(true|false|on|off)\b/i)?.[1].toLowerCase() ?? 'unknown'),
  };
}

function commandObserver() {
  const commands = Object.fromEntries(Object.keys(sourceFields).map((name) => [name, { total: 0, nonempty: 0, maskedMatches: 0 }]));
  function observe({ method, params }) {
    const key = sourceFields[method];
    if (!key) return;
    const source = params?.[key];
    const row = commands[method];
    row.total++;
    if (typeof source === 'string' && source.trim()) row.nonempty++;
    if (typeof source === 'string' && pattern.test(source)) row.maskedMatches++;
  }
  return { commands, observe };
}

function safeFailure(error) {
  return redact(error.message || error).replace(/\b(?:ws|wss):\/\/[^\s)"']+/g, '[LOCAL-CDP]').split('\n')[0].slice(0, 220);
}

async function attachAudit(name, site, scope) {
  const recorder = commandObserver();
  let chrome, relay, target;
  try {
    chrome = await launchChrome({ scope: join(scope, 'b') });
    const direct = await connectCore(chrome);
    const page = direct.contexts()[0].pages()[0];
    await page.goto(`${site.url}/search?q=茶具`);
    const before = await page.evaluate(browserMarker);
    relay = await relayCdp(chrome.endpoint, 'audit', [], recorder.observe);
    target = await toolTarget(name, join(scope, 't'), { endpoint: relay.endpoint });
    await target.attach();
    const path = `${site.url}/search?q=audit`;
    await target.navigate(path);
    const snapshot = name === 'chrome-mcp' ? await target.run('take_snapshot', { pageId: 1 }) : await target.run('snapshot');
    const navigated = direct.contexts().flatMap((context) => context.pages()).find((entry) => entry.url() === path);
    if (!navigated) throw new Error('navigated fixture tab not found');
    const after = await navigated.evaluate(browserMarker);
    return { ok: true, before, after, markerUnchanged: before.present === after.present && before.value === after.value,
      snapshotExit: snapshot.exit, commands: recorder.commands };
  } catch (error) {
    return { ok: false, error: safeFailure(error), commands: recorder.commands };
  } finally {
    await target?.close();
    await relay?.close();
    await chrome?.stop();
  }
}

function launchFlags(scope) {
  const byPid = new Set(ownedProcesses(scope).filter(({ comm }) => comm === 'chrome').map(({ pid }) => pid));
  let roots = 0, maskedMatches = 0;
  for (const pid of byPid) {
    try {
      const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (argv[0] !== binaries.chrome || argv.some((arg) => arg.startsWith('--type='))) continue;
      roots++;
      if (argv.some((arg) => arg.startsWith('--') && /(?:AutomationControlled|stealth|undetected|anti-?detect|fingerprint)/i.test(arg))) maskedMatches++;
    } catch (error) {
      if (!['ENOENT', 'EACCES', 'EPERM', 'ESRCH'].includes(error.code)) throw error;
    }
  }
  return { roots, maskedMatches };
}

async function launchAudit(name, site, scope) {
  let target;
  try {
    mkdirSync(scope, { recursive: true, mode: 0o700 });
    writeFileSync(join(scope, 'launch-audit-request'), '', { mode: 0o600 });
    target = await toolTarget(name, scope);
    await target.navigate(`${site.url}/search?q=launch`);
    const wrapper = JSON.parse(readFileSync(join(scope, 'launch-audit.json'), 'utf8'));
    return { ok: true, marker: await target.evaluate(browserMarker), argv: launchFlags(scope), wrapper };
  } catch (error) {
    return { ok: false, error: safeFailure(error) };
  } finally {
    await target?.close();
  }
}

const repeat = 5;
const data = {};
const site = await startSite();
try {
  for (const [name, { exe, manual }] of Object.entries(defaults)) {
    const helper = makeScope('ah-');
    const help = maskedHelp(await runProgram(exe, ['--help'], { cwd: helper, env: scopedEnv(helper) }));
    const rows = [];
    for (let sample = 1; sample <= repeat; sample++) {
      const start = performance.now();
      const scope = makeScope('ad-');
      const attached = await attachAudit(name, site, join(scope, 'a'));
      const native = await launchAudit(name, site, join(scope, 'n'));
      const residual = await stopOwned(scope);
      rows.push({ sample, attached, native, elapsedMs: performance.now() - start, residualProcesses: residual.length });
    }
    data[name] = { manual, help, rows };
  }
} finally {
  await site.close();
}
writeRaw('n1/cdp-defaults.json', { sourceAccessed: '2026-11-29', repeat,
  proofScope: 'Fresh CfT fixture only. CDP attachment traffic is counted without keeping bodies. Native launch checks owned process arguments and page indicator only.',
  primarySources: {
    webdriver: 'https://w3c.github.io/webdriver/#dfn-webdriver-active-flag',
    cdp: 'https://chromedevtools.github.io/devtools-protocol/',
  }, tools: data });
