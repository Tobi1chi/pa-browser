import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { binaries, driver, env, launchChrome, outputMetrics, ownedProcesses, redact, root, runProgram, stopOwned, writeRaw } from './common.mjs';
import { startSite } from './site.mjs';

const repeats = 5;
const packageNames = {
  'agent-browser': 'agent-browser',
  'playwright-cli': '@playwright/cli',
  'playwright-mcp': '@playwright/mcp',
  'chrome-mcp': 'chrome-devtools-mcp',
  opencli: '@jackwener/opencli',
  baseline: 'playwright-core',
  metrics: 'gpt-tokenizer',
};
const chromeVersion = '158.0.8127.88';
const dsRevision = 'e815299b0bcbac849fa540c768ef21845365c9eb';
const downloads = join(root, 'deps/downloads');
const date = new Date().toISOString();
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const measure = (read) => Array.from({ length: repeats }, read);
const ignoredScripts = ({ scripts = {} }) => Object.fromEntries(
  ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish'].filter((key) => scripts[key]).map((key) => [key, scripts[key]]),
);

function fileBytes(path) {
  const info = statSync(path, { throwIfNoEntry: false });
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  return readdirSync(path, { withFileTypes: true })
    .filter((item) => !item.isSymbolicLink())
    .reduce((total, item) => total + fileBytes(join(path, item.name)), 0);
}

async function digest(file, algorithm, encoding = 'hex') {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest(encoding);
}

async function artifact(file, url, published = null) {
  return {
    file: file.slice(root.length + 1), url, measuredAt: date,
    bytes: statSync(file).size, sha256: await digest(file, 'sha256'), published,
  };
}

async function deepSeekArtifact(localName, headerName, remoteName) {
  const file = join(downloads, localName);
  const header = join(downloads, headerName);
  if (!existsSync(file)) return null;
  const tag = existsSync(header) ? readFileSync(header, 'utf8').match(/^x-linked-etag:\s*"([0-9a-f]+)"/mi)?.[1] : undefined;
  const body = readFileSync(file);
  const actual = createHash('sha1').update('blob ' + body.length + '\0').update(body).digest('hex');
  return await artifact(file, 'https://huggingface.co/deepseek-ai/DeepSeek-V3/resolve/' + dsRevision + '/' + remoteName,
    tag ? { algorithm: 'Git blob SHA-1', expected: tag, actual, match: tag === actual, source: 'Hugging Face x-linked-etag' } : null);
}

async function recordNpm(entry) {
  const file = join(downloads, 'npm-' + encodeURIComponent(new URL(entry.resolved).pathname.slice(1)));
  if (!existsSync(file)) {
    const result = await runProgram('curl', ['-fsSL', '--retry', '1', '--max-time', '60', entry.resolved, '-o', file + '.pending'], { timeout: 125000 });
    if (result.exit) throw new Error(result.stderr);
    renameSync(file + '.pending', file);
  }
  const [algorithm, expected] = entry.integrity.split('-', 2);
  const actual = await digest(file, algorithm, 'base64');
  const info = await artifact(file, entry.resolved, { algorithm, expected, actual, match: actual === expected, source: 'npm registry SRI recorded in package-lock.json' });
  if (!info.published.match) throw new Error('npm SRI differs: ' + entry.resolved);
  return info;
}

async function installation(filter) {
  const packages = {};
  const archives = new Map();
  for (const [dir, top] of Object.entries(packageNames)) {
    const base = join(root, 'deps', dir);
    const packageLock = json(join(base, 'package-lock.json'));
    const entries = Object.entries(packageLock.packages).filter(([location]) => location && existsSync(join(base, location, 'package.json')));
    if (filter && filter !== dir) continue;
    packages[dir] = {
      name: top,
      version: packageLock.packages['node_modules/' + top].version,
      installedTreeBytes: measure(() => fileBytes(join(base, 'node_modules'))),
      ownPackageBytes: measure(() => fileBytes(join(base, 'node_modules', top))),
      installedDependencies: measure(() => entries.length - Object.keys(packageLock.packages[''].dependencies).length),
      directInstalledPackages: Object.keys(packageLock.packages[''].dependencies),
      installed: entries.map(([location, entry]) => {
        const metadata = json(join(base, location, 'package.json'));
        if (!archives.has(entry.resolved)) archives.set(entry.resolved, entry);
        return { location, name: metadata.name, version: metadata.version, url: entry.resolved, skipped: ignoredScripts(metadata) };
      }),
    };
  }
  const npm = await Promise.all([...archives.values()].map((entry, index) => recordNpm(entry, index)));
  const browserFile = join(downloads, 'chrome-linux64.zip');
  const headers = readFileSync(join(downloads, 'chrome-headers.txt'), 'utf8');
  const md5 = headers.match(/^x-goog-hash:\s*md5=([^\r\n]+)$/mi)?.[1];
  const actualMd5 = await digest(browserFile, 'md5', 'base64');
  const browser = {
    ...await artifact(browserFile, 'https://storage.googleapis.com/chrome-for-testing-public/' + chromeVersion + '/linux64/chrome-linux64.zip',
      md5 ? { algorithm: 'md5', expected: md5, actual: actualMd5, match: md5 === actualMd5, source: 'official storage x-goog-hash' } : null),
    version: chromeVersion,
    catalog: 'https://googlechromelabs.github.io/chrome-for-testing/known-good-versions-with-downloads.json',
    officialSha256: null,
    archiveBytes: measure(() => statSync(browserFile).size),
    extractedBytes: measure(() => fileBytes(join(root, 'deps/chrome/chrome-linux64'))),
    executableBytes: measure(() => statSync(binaries.chrome).size),
  };
  if (browser.published?.match === false) throw new Error('Chrome Object Storage MD5 differs');
  const platformBinary = archives.has('https://registry.npmjs.org/@agent-browser/cli-linux-x64-gnu/-/cli-linux-x64-gnu-0.45.0.tgz')
    ? { file: binaries.agentBrowser.slice(root.length + 1), bytes: statSync(binaries.agentBrowser).size, sha256: await digest(binaries.agentBrowser, 'sha256'), officialStandaloneDigest: null, source: 'https://registry.npmjs.org/@agent-browser/cli-linux-x64-gnu/0.45.0' }
    : null;

  const [tokenizer, tokenizerConfig] = await Promise.all([
    deepSeekArtifact('deepseek-tokenizer.json', 'deepseek-headers.txt', 'tokenizer.json'),
    deepSeekArtifact('deepseek-tokenizer-config.json', 'deepseek-config-headers.txt', 'tokenizer_config.json'),
  ]);
  if (tokenizer?.published?.match === false || tokenizerConfig?.published?.match === false) {
    throw new Error('DeepSeek tokenizer published digest differs');
  }
  const apt = await Promise.all(readFileSync(join(root, 'raw/apt-sources.log'), 'utf8').trim().split('\n').map(async (line) => {
    const [, url, file, size, expected] = line.match(/^'([^']+)' (\S+) (\d+) SHA512:(\S+)$/);
    const path = join(root, 'deps/apt', file);
    const actual = await digest(path, 'sha512');
    return await artifact(path, url, { algorithm: 'sha512', expected, actual, match: expected === actual, indexedBytes: Number(size), source: 'APT Packages index' });
  }));

  const environment = await runProgram('/bin/bash', ['-c', [
    'uname -srmo',
    'sed -n "/^PRETTY_NAME=/p" /etc/os-release',
    'node --version; npm --version; bwrap --version',
    'cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns',
    'fc-match lang=zh-cn',
    'df -B1 --output=size,used,avail .',
    'lscpu | sed -n "/^CPU(s):/p; /^Model name:/p"',
  ].join('\n')]);
  writeRaw('environment.log', environment.stdout + environment.stderr);
  writeRaw(filter ? 'm1-' + filter + '.json' : 'm1.json', { date, packages, npm, browser, platformBinary, tokenizer, tokenizerConfig, apt });

  const site = await startSite();
  try {
    const response = await fetch(site.url + '/feed');
    writeRaw('fixture.json', { date, status: response.status, bytes: (await response.arrayBuffer()).byteLength, rows: site.truth.feed.length });
  } finally {
    await site.close();
  }
  console.log('M1 raw saved');
}

function relevantDocumentation(value) {
  return value.split('\n').filter((line) => !/(stealth|fingerprint|captcha|anti.?detect|反检测|验证码)/i.test(line)).join('\n');
}

async function fixed(filter) {
  mkdirSync(join(root, 'raw/m3'), { recursive: true });
  const info = {};
  for (const tool of ['chrome-mcp', 'chrome-slim', 'playwright-mcp', 'agent-browser', 'playwright-cli', 'opencli']) {
    if (filter && filter !== tool) continue;
    if (tool.endsWith('-mcp') || tool === 'chrome-slim') {
      info[tool] = [];
      for (let attempt = 1; attempt <= repeats; attempt++) {
        const instance = await driver(tool);
        try {
          const result = await instance.run('tools/list');
          if (result.exit) throw new Error(result.stderr);
          const file = 'm3/' + tool + '-tools-' + attempt + '.json';
          writeFileSync(join(root, 'raw', file), result.stdout, { mode: 0o600 });
          info[tool].push({ file, tools: result.data.tools.length, ...outputMetrics(result.stdout) });
        } finally {
          await instance.close();
        }
      }
      continue;
    }
    const configs = {
      'agent-browser': [binaries.agentBrowser, 'deps/agent-browser/node_modules/agent-browser/skill-data/core/SKILL.md'],
      'playwright-cli': [binaries.playwrightCli, 'deps/playwright-cli/node_modules/@playwright/cli/skills/playwright-cli/SKILL.md'],
      opencli: [binaries.opencli, 'deps/opencli/node_modules/@jackwener/opencli/README.md'],
    };
    const [binary, skill] = configs[tool];
    const core = existsSync(join(root, skill)) ? relevantDocumentation(readFileSync(join(root, skill), 'utf8')) : null;
    if (core !== null) writeRaw('m3/' + tool + '-core.txt', core);
    info[tool] = [];
    for (let attempt = 1; attempt <= repeats; attempt++) {
      const output = await runProgram(binary, ['--help']);
      const text = relevantDocumentation(output.stdout + output.stderr);
      const file = 'm3/' + tool + '-help-' + attempt + '.txt';
      writeRaw(file, text);
      info[tool].push({ file, help: outputMetrics(text), exit: output.exit, core: core === null ? null : outputMetrics(core), coreSourceFile: core === null ? null : skill });
    }
  }
  writeRaw(filter ? 'm3-' + filter + '.json' : 'm3.json', { date, info, tokenizer: { o200k: 'gpt-tokenizer/o200k_base', deepseek: 'DeepSeek-V3 / ' + dsRevision }, mcpSerialization: 'compact tools/list result object, excluding the JSON-RPC envelope' });
  console.log('M3 raw saved');
}

const [stage, filter] = process.argv.slice(2);
if (stage === 'm1') await installation(filter);
else if (stage === 'm3') await fixed(filter);
else if (stage === 'sandbox') {
  const summary = [];
  for (const method of ['native', 'bwrap']) {
    for (let attempt = 1; attempt <= repeats; attempt++) {
      let chrome, diagnostics, ready = false;
      try {
        chrome = await launchChrome({ env: { TRIAL_CHROME_SANDBOX: method } });
        ready = true;
        diagnostics = chrome.logs();
      } catch (error) {
        diagnostics = error.message;
      } finally {
        await chrome?.stop();
      }
      writeRaw('chrome-probe-' + method + '-' + attempt + '.log', diagnostics);
      summary.push(method + ' ' + attempt + ' ready=' + ready);
    }
  }
  writeRaw('chrome-probe-summary.log', summary.join('\n') + '\n');
}
else if (stage === 'cleanup') {
  const runId = process.env.TRIAL_RUN_ID;
  if (!runId?.startsWith('trial-run-')) throw new Error('Run identifier missing');
  const scopedRoot = join(root, 'tmp');
  const before = ownedProcesses(scopedRoot, runId);
  const after = await stopOwned(scopedRoot, runId);
  writeRaw('cleanup-' + runId + '.json', { date, runId, before, after });
  if (after.length) process.exitCode = 1;
} else if (stage === 'audit') {
  const owned = ownedProcesses();
  const pids = new Set(owned.map((row) => row.pid));
  const sockets = await runProgram('ss', ['-Hlnpt']);
  const tcpListeners = sockets.stdout.split('\n').filter((line) =>
    Array.from(line.matchAll(/pid=(\d+)/g)).some((match) => pids.has(Number(match[1]))));
  writeRaw('process-audit.json', { date, owned, tcpListeners, socketsExit: sockets.exit });
  const entries = readdirSync(root, { withFileTypes: true })
    .filter((entry) => !entry.isSymbolicLink() && entry.name !== 'RESULTS.md')
    .map(({ name }) => ({ name, bytes: fileBytes(join(root, name)) }));
  writeRaw('inventory.json', { date, bytesDefinition: 'sum of file sizes, excluding symlinks and generated RESULTS.md', entries });
  if (owned.length || sockets.exit) process.exitCode = 1;
} else if (stage === 'redact-logs') {
  for (const file of readdirSync(join(root, 'raw')).filter((file) => file.startsWith('chrome-probe-'))) {
    const path = join(root, 'raw', file);
    writeFileSync(path, redact(readFileSync(path, 'utf8')));
  }
} else throw new Error('Unknown stage: ' + stage);
