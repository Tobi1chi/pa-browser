import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { binaries, makeScope, outputMetrics, ownedProcesses, root, runProgram, scopedEnv, writeRaw } from './common.mjs';
import { startSite } from './site.mjs';
import { measureOpencliExtension } from './opencli-extension.mjs';

const site = await startSite();
const scope = makeScope('opencli-');
try {
  const env = scopedEnv(scope, { PA_TRIAL_OPENCLI_SITE: site.url });
  const adapterDir = join(scope, 'home/.opencli/clis/pa-fixture');
  await mkdir(adapterDir, { recursive: true });
  await copyFile(join(root, 'opencli-price.js'), join(adapterDir, 'price.js'));
  const run = (args, extra = {}) => runProgram(binaries.opencli, args, {
    env: { ...env, ...extra },
    cwd: scope,
  });
  const version = await run(['--version']);
  // The version fast path validates the bridge port without starting the daemon.
  const rejectedPort = await run(['--version'], { OPENCLI_DAEMON_PORT: new URL(site.url).port });
  const adapterHelp = await run(['pa-fixture', 'price', '--help']);
  const samples = [];
  for (let runIndex = 0; runIndex < 5; runIndex++) {
    const id = 17 + runIndex;
    const path = '/api/price/' + id;
    site.setPrice(id, 69.5 + runIndex, 41 + runIndex);
    const { price, stock } = site.truth.item(id);
    const expected = { id, price, stock };
    const before = site.counts[path] || 0;
    const response = await run(['pa-fixture', 'price', String(id)]);
    const result = response.exit === 0 ? JSON.parse(response.stdout) : null;
    const actual = result?.data?.[0];
    const correct = response.exit === 0 && actual?.id === id && actual.price === price && actual.stock === stock;
    samples.push({
      run: runIndex + 1,
      response,
      expected,
      correct,
      requests: (site.counts[path] || 0) - before,
      output: outputMetrics(response.stdout + response.stderr),
    });
  }
  const report = {
    date: new Date().toISOString().slice(0, 10),
    tool: '@jackwener/opencli',
    version,
    rejectedPort,
    adapterHelp,
    samples,
    telemetry: {
      extension: '未启动。扩展发布者声明无遥测。',
      cliTelemetryDefault: '未查到',
      cliUpdateCheck: 'CI=1 skips CLI update check and notice',
    },
    scopeProcessesAfter: ownedProcesses(scope),
    sources: {
      package: 'https://www.npmjs.com/package/@jackwener/opencli/v/2.0.3',
      port: 'https://github.com/jackwener/OpenCLI/pull/2031',
      extension: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md',
      cdp: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/advanced/cdp.md',
      adapters: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/extending-opencli.md',
      updateCheck: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/update-check.ts',
      privacy: 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/PRIVACY.md',
    },
  };
  writeRaw('opencli.json', report);
  if (samples.some(sample => !sample.correct)) process.exitCode = 1;
  console.log(JSON.stringify({ version: version.stdout.trim(), correct: samples.map(sample => sample.correct), bridgePortExit: rejectedPort.exit }));
} finally {
  await site.close();
}
console.log(JSON.stringify({ officialExtensionWorkersObserved: await measureOpencliExtension() }));
