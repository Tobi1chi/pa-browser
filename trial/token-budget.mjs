import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { outputMetrics, root, writeRaw } from './common.mjs';

const rawDir = join(root, 'raw');
const read = (p) => JSON.parse(readFileSync(join(rawDir, p), 'utf8'));
const fixed = read('m3.json').info;
const snapshotNames = ['agent-browser', 'playwright-cli', 'chrome-mcp', 'chrome-slim', 'playwright-core'];
const query = '茶';
const prompts = {
  T1: '从已选定的假站点读取 feed 前 20 条标题和链接。',
  T2: `在假站点搜索“${query}”，打开第三项并读取链接、价格、库存和前十条评论。`,
  T3: '使用预先登录的假站会话读取订单。',
  T4: '填写假站预约日期 2027-06-18 与上午场次，在提交前停止。禁止提交。',
};
const tokenizers = ['o200k', 'deepseek'];
const model = {
  perStep: 'B + Σ_{j<i}(C_j + O_j)',
  noCache: 'nB + Σ_{j=1}^{n-1}(n-j)(C_j + O_j)',
  fullPrefixNew: 'B + Σ_{j=1}^{n-1}(C_j + O_j)',
  fullPrefixReused: 'noCache - fullPrefixNew',
  assumptions: 'B = task prompt + stable tool instruction. C_i is tool call text authored by the model. O_i is tool output. All tool steps are included; final natural-language response after last tool output is excluded. Tokenized messages are added separately; protocol envelope gaps, provider rounding and prices are excluded.',
};

function stats(values) {
  const ordered = values.filter(Number.isFinite).sort((a, b) => a - b);
  const half = Math.floor(ordered.length / 2);
  return ordered.length ? {
    n: ordered.length, min: ordered[0], max: ordered.at(-1),
    median: ordered.length % 2 ? ordered[half] : (ordered[half - 1] + ordered[half]) / 2,
  } : null;
}

function policy(tool, adapterHelp) {
  if (tool.startsWith('opencli-')) return {
    metrics: outputMetrics(adapterHelp || [
      'opencli pa-n1 feed --format json',
      'opencli pa-n1 search <q> --format json',
      'opencli pa-n1 item <id> --format json',
      'opencli pa-n1 orders --format json',
      'opencli pa-n1 reserve-prepare <YYYY-MM-DD> <morning|afternoon> --format json',
    ].join('\n')),
    basedOn: adapterHelp ? 'opencli pa-n1 --help -f json' : '调用包装器公开的假站命令签名',
  };
  if (tool === 'playwright-core') return {
    metrics: outputMetrics('Playwright Core CDP 固定包装器。可用操作为 goto、snapshot、eval、fill、click、select。'),
    basedOn: '固定包装器说明',
  };
  const entry = fixed[tool][0];
  return { metrics: entry.core || entry, basedOn: entry.coreSourceFile || entry.file };
}

function estimate(row, instruction, calls) {
  const prompt = outputMetrics(prompts[row.task]);
  const modelled = {};
  for (const key of tokenizers) {
    if (instruction.metrics[key] == null || prompt[key] == null ||
        calls.some((call) => call.in[key] == null || call.out[key] == null)) {
      modelled[key] = null;
      continue;
    }
    const fixedInput = instruction.metrics[key] + prompt[key];
    const perStep = [];
    let prefix = fixedInput;
    for (const call of calls) {
      perStep.push(prefix);
      prefix += call.in[key] + call.out[key];
    }
    const noCache = perStep.reduce((sum, t) => sum + t, 0);
    const fullPrefixNew = perStep.at(-1) || 0;
    modelled[key] = {
      instructions: instruction.metrics[key],
      prompt: prompt[key],
      command: calls.reduce((acc, call) => acc + call.in[key], 0),
      output: calls.reduce((acc, call) => acc + call.out[key], 0),
      perStep, noCache, fullPrefixNew, fullPrefixReused: noCache - fullPrefixNew,
    };
  }
  return { ...row, steps: calls.length, calls, instruction, modelled };
}

const rows = [];
for (const name of snapshotNames) {
  const dir = join(rawDir, 'n3/snapshot', name);
  if (!existsSync(dir)) continue;
  for (const nameOfFile of readdirSync(dir).filter((file) => /^T[1-4]-(?:whole|compact)-\d+\.json$/.test(file))) {
    const file = 'n3/snapshot/' + name + '/' + nameOfFile;
    const row = read(file);
    const calls = row.calls.map(({ modelCall, inputMetrics, metrics }) => ({ command: modelCall, in: inputMetrics || {}, out: metrics }));
    rows.push(estimate({
      tool: name, mode: row.mode, task: row.task, trial: row.trial, pass: row.pass,
      elapsedMs: row.ms, requests: row.requests.total, source: file,
    }, policy(name), calls));
  }
}

const n1 = existsSync(join(rawDir, 'n1.json')) ? read('n1.json') : {};
for (const key of ['o1', 'o2']) {
  const split = 'n1-' + key + '.json';
  const path = n1[key] ? 'n1.json' : split;
  const data = n1[key] || (existsSync(join(rawDir, split)) ? read(split)[key] : undefined);
  if (!data?.tasks) continue;
  const help = data.adapterHelp?.stdout || n1.adapterHelp?.stdout;
  for (const row of data.tasks) {
    if (!prompts[row.task]) continue;
    const tool = 'opencli-' + key;
    const calls = (row.calls || []).map((run) => {
      const command = JSON.stringify(['opencli', ...run.argv]);
      return { command, in: outputMetrics(command), out: outputMetrics(run.stdout + run.stderr) };
    });
    const requests = Number.isFinite(row.requests) ? row.requests
      : Array.isArray(row.requests) ? row.requests.length : row.requests?.total;
    rows.push(estimate({
      tool, task: row.task, mode: 'adapter', trial: row.iteration, pass: row.valid,
      elapsedMs: row.wallMs, requests, source: path,
    }, policy(tool, help), calls));
  }
}

const summary = [];
for (const [key, group] of Object.entries(Object.groupBy(rows, (row) => [row.tool, row.mode, row.task].join('|')))) {
  const [tool, mode, task] = key.split('|');
  const passed = group.filter((row) => row.pass).length;
  const tokens = Object.fromEntries(tokenizers.map((tokenizer) => [
    tokenizer,
    Object.fromEntries(['instructions', 'prompt', 'command', 'output', 'noCache', 'fullPrefixNew', 'fullPrefixReused'].map((field) => [
      field, stats(group.map((row) => row.modelled[tokenizer]?.[field])),
    ])),
  ]));
  summary.push({ tool, mode, task, attempts: group.length, passed, tokens, source: group[0].source,
    steps: stats(group.map((row) => row.steps)),
    elapsedMs: stats(group.map((row) => row.elapsedMs)),
    requests: stats(group.map((row) => row.requests)),
  });
}
writeRaw('n3/budget.json', { model, prompts, rows, summary });
console.log(JSON.stringify({ combinations: summary.length, samples: rows.length, adapters: summary.filter((row) => row.mode === 'adapter').length }));
