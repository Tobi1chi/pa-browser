import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const release = 'https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3';
const metadataUrl = 'https://api.github.com/repos/jackwener/OpenCLI/releases/tags/v2.0.3';
const extensionVersion = '1.0.27';
const archiveName = 'opencli-extension-v' + extensionVersion + '.zip';
const expectedArchiveUrl = 'https://github.com/jackwener/OpenCLI/releases/download/v2.0.3/' + archiveName;

async function fetchOfficial(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'pa-browser-trial' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error('GitHub HTTP ' + response.status + ' ' + url);
  return response;
}

async function getArchive(downloads) {
  const archive = join(downloads, archiveName);
  const receipt = archive + '.json';
  let artifact;
  if (existsSync(archive) && existsSync(receipt)) {
    artifact = JSON.parse(await readFile(receipt, 'utf8'));
  } else {
    const metadata = await (await fetchOfficial(metadataUrl)).json();
    const asset = metadata.assets.find(entry => entry.name === archiveName);
    if (asset?.browser_download_url !== expectedArchiveUrl) throw new Error('官方发布资产链接不符');
    const bytes = Buffer.from(await (await fetchOfficial(asset.browser_download_url)).arrayBuffer());
    artifact = {
      url: asset.browser_download_url,
      bytes: asset.size,
      officialDigest: asset.digest || null,
    };
    verifyArchive(artifact, bytes);
    await writeFile(archive, bytes, { mode: 0o600 });
    await writeFile(receipt, JSON.stringify(artifact, null, 2) + '\n', { mode: 0o600 });
  }
  return { archive, ...artifact, ...verifyArchive(artifact, await readFile(archive)) };
}

function verifyArchive(artifact, bytes) {
  if (artifact.url !== expectedArchiveUrl || artifact.bytes !== bytes.length) {
    throw new Error('扩展包来源或字节数不符');
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const digestMatches = artifact.officialDigest ? artifact.officialDigest === 'sha256:' + sha256 : null;
  if (digestMatches === false) throw new Error('扩展包 SHA-256 与官方发布摘要不符');
  return { sha256, digestMatches };
}

// Runs inside a fresh network namespace. The extension cannot reach the host bridge.
async function probe(chrome, scope, extensionPath, workerName) {
  const started = performance.now();
  const profile = join(scope, 'profile');
  const child = spawn(chrome, [
    '--headless', '--no-sandbox', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--metrics-recording-only', '--disable-crash-reporter',
    '--user-data-dir=' + profile, '--disable-extensions-except=' + extensionPath, '--load-extension=' + extensionPath,
    'about:blank',
  ], { cwd: scope, stdio: ['ignore', 'ignore', 'pipe'] });
  let diagnostics = '';
  child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-12000); });
  const stopped = new Promise(resolve => child.once('close', resolve));
  const portPath = join(profile, 'DevToolsActivePort');
  let endpoint, browser, targets = [], found;
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      if (existsSync(portPath)) {
        endpoint ||= 'http://127.0.0.1:' + (await readFile(portPath, 'utf8')).split('\n')[0];
        try {
          const fetchJson = path => fetch(endpoint + path, { signal: AbortSignal.timeout(300) }).then(response => response.json());
          browser ||= (await fetchJson('/json/version')).Browser;
          targets = (await fetchJson('/json/list')).map(({ type, url }) => ({ type, url }));
          found = targets.find(target =>
            target.type === 'service_worker' &&
            target.url.startsWith('chrome-extension://') &&
            new URL(target.url).pathname === '/' + workerName);
          if (found) break;
        } catch (error) {
          if (!['TypeError', 'TimeoutError'].includes(error.name)) throw error;
        }
      }
      await sleep(50);
    }
    return { browser, targets, worker: found ?? null, startupMs: performance.now() - started, diagnostics };
  } finally {
    child.kill('SIGTERM');
    await Promise.race([stopped, sleep(1000, undefined, { ref: false })]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await stopped;
  }
}

export async function measureOpencliExtension() {
  const { binaries, makeScope, ownedProcesses, root, runProgram, scopedEnv, writeRaw } = await import('./common.mjs');
  const date = new Date().toISOString().slice(0, 10);
  const report = {
    date, release, metadataUrl, extensionVersion, samples: [],
    chromeLoadExtensionNotice: 'https://groups.google.com/a/chromium.org/g/chromium-extensions/c/1-g8EFx2BBY/m/my-groups',
  };
  const scope = makeScope('opencli-extension-');
  try {
    const env = scopedEnv(scope);
    const { archive, ...artifact } = await getArchive(join(root, 'deps/downloads'));
    report.artifact = artifact;
    const extracted = join(scope, 'extension');
    await mkdir(extracted);
    const unpack = await runProgram('/usr/bin/unzip', ['-q', archive, '-d', extracted], { env, cwd: scope });
    if (unpack.exit !== 0) throw new Error('解包失败 ' + unpack.stderr);
    const manifestEntry = (await readdir(extracted, { recursive: true, withFileTypes: true }))
      .find(entry => entry.name === 'manifest.json' && entry.isFile());
    if (!manifestEntry) throw new Error('发布包没有 manifest.json');
    const extensionPath = manifestEntry.parentPath;
    const manifest = JSON.parse(await readFile(join(extensionPath, 'manifest.json'), 'utf8'));
    if (manifest.version !== extensionVersion || !manifest.background?.service_worker) {
      throw new Error('扩展清单版本或后台进程不符');
    }
    report.manifest = { version: manifest.version, manifestVersion: manifest.manifest_version, serviceWorker: manifest.background.service_worker };

    const script = join(scope, 'probe.mjs');
    await copyFile(fileURLToPath(import.meta.url), script);
    const cache = '/etc/ld.so.cache';
    const mounts = [
      '--die-with-parent', '--unshare-user', '--unshare-pid', '--as-pid-1', '--unshare-net',
      '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/dev/shm', '--tmpfs', '/tmp',
      '--setenv', 'TMPDIR', '/tmp',
      '--ro-bind', cache, cache, '--ro-bind', '/etc/fonts', '/etc/fonts',
      '--ro-bind', dirname(binaries.chrome), dirname(binaries.chrome),
      '--ro-bind', process.execPath, '/node', '--bind', scope, scope,
    ];
    for (let index = 0; index < 5; index++) {
      const launchDir = join(scope, 'launch-' + (index + 1));
      await mkdir(launchDir);
      const run = await runProgram('/usr/bin/bwrap', [
        ...mounts, '--chdir', launchDir, '/node', script, 'probe',
        binaries.chrome, launchDir, extensionPath, report.manifest.serviceWorker,
      ], { env, cwd: scope, timeout: 12000 });
      const result = run.exit === 0 ? JSON.parse(run.stdout) : null;
      report.samples.push({ run: index + 1, exit: run.exit, stderr: run.stderr, result });
    }
  } catch (error) {
    report.error = error.message;
  }
  report.scopeProcessesAfter = ownedProcesses(scope);
  writeRaw('opencli-extension.json', report);
  return report.samples.filter(sample => sample.result?.worker).length;
}

if (process.argv[2] === 'probe') {
  console.log(JSON.stringify(await probe(...process.argv.slice(3))));
}
