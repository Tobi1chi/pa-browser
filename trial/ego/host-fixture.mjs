import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadavg } from 'node:os';

const trialRoot = '/data/pa-work/pa-browser/trial';
const metricDep = createRequire(trialRoot + '/deps/metrics/package.json');
const { encode } = metricDep('gpt-tokenizer/encoding/o200k_base');
const { Tokenizer } = metricDep('@huggingface/tokenizers');
const tokenizerFile = (name) => JSON.parse(readFileSync(trialRoot + '/deps/downloads/deepseek-' + name + '.json'));
const deepseek = new Tokenizer(tokenizerFile('tokenizer'), tokenizerFile('tokenizer-config'));
const outputMetrics = (text) => ({
  bytes: Buffer.byteLength(text),
  o200k: encode(text, { disallowedSpecial: new Set() }).length,
  deepseek: deepseek.encode(text, { add_special_tokens: false }).ids.length,
});
const [working, cli, patch, mode, portString, raw] = process.argv.slice(2);
const port = Number(portString);
const host = '127.0.0.1';
const origin = `http://${host}:${port}`;
const tool = (name, args = {}) => ({ name, args });
const navigate = (path) => tool('ego_navigate', { url: origin + path });
const measured = [];
const changes = {};
const requests = [];
const responses = [];
const approvals = [];
const expected = {};
const active = new Set();
let sequence = 0;

function fixturePlan(tag, step) {
  if (tag === 'PROBE' || tag === 'preset-browser') return [[tool('ego_status')]][step];
  if (tag === 'SKILL') return [[tool('skill', { name: 'ego-browser' })], [tool('ego_status')]][step];
  if (tag === 'preset-parent') {
    if (step !== 0) return;
    return ['browser', 'general'].map((preset) =>
      tool('subagent', { name: 'preset-' + preset, description: 'Inspect available tools', prompt: `[EGO:preset-${preset}]`, agent_preset: preset }));
  }
  if (tag === 'gate-reject' || tag === 'gate-allow') {
    return [
      [navigate('/fixture/' + tag)],
      [tool('ego_click', { selector: '#change' })],
      ...(tag === 'gate-reject' ? [[tool('ego_js', { expression: "document.querySelector('#change').click()" })]] : []),
      [tool('ego_page_info')],
    ][step];
  }
}

function countWireBody(body, tag, step, last) {
  const all = body.tools ?? [];
  const ego = all.filter((item) => item.function?.name?.startsWith('ego_'));
  const documented = ego.filter((item) => !['ego_verify', 'ego_replay'].includes(item.function.name));
  const sys = body.messages.filter((entry) => entry.role === 'system' || entry.role === 'developer');
  const sysText = sys.map((entry) => typeof entry.content === 'string' ? entry.content : JSON.stringify(entry.content)).join('\n');
  const toolResults = body.messages.slice(last + 1)
    .filter((entry) => entry.role === 'tool');
  const row = {
    tag, step, loadavg: loadavg(), egoNames: ego.map((item) => item.function.name),
    schemas: outputMetrics(JSON.stringify(ego)),
    documentedSchemas: outputMetrics(JSON.stringify(documented)),
    allSchemas: outputMetrics(JSON.stringify(all)),
    system: outputMetrics(sysText),
    resultEvidence: toolResults.map((entry) => {
      const text = typeof entry.content === 'string' ? entry.content : JSON.stringify(entry.content);
      return {
        toolCallId: entry.tool_call_id, ...outputMetrics(text),
        isPolicyDenial: /Local ego fixture policy|denied|rejected/i.test(text),
        mentionsFixture: [...text.matchAll(/\/fixture\/(child-[ab]|[AB]|gate-(?:allow|reject))/g)].map((match) => match[1]),
        result: tag === 'PROBE' ? text.split('\n').filter((line) => /rules.prompt|space|unable|runtime/i.test(line)).slice(0, 6).map((line) => line.slice(0, 140)) : undefined,
        browserSpaces: [...new Set(text.match(/dsh-agent-[a-z0-9-]+/g) ?? [])],
        targets: [...new Set(text.match(/\b[A-Fa-f0-9]{32}\b/g) ?? [])],
        skillLoaded: tag === 'SKILL' ? text.includes('# ego-browser') : undefined,
        isError: /^\s*Error:/i.test(text),
      };
    }),
  };
  measured.push(row);
}

function sendCompletion(res, body, wanted) {
  const id = 'chatcmpl-ego-' + (++sequence);
  const callDelta = wanted.map(({ name, args }, index) => ({
    index, id: `call_${sequence}_${index}`, type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  }));
  const finish = callDelta.length ? 'tool_calls' : 'stop';
  if (!body.stream) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id, object: 'chat.completion', model: body.model, created: 0, choices: [{
      index: 0, finish_reason: finish, message: { role: 'assistant', content: callDelta.length ? null : 'fixture finished', ...(callDelta.length ? { tool_calls: callDelta } : {}) },
    }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } }));
    return;
  }
  const chunk = (delta, reason = null) => `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: body.model, created: 0, choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(chunk({ role: 'assistant' }));
  res.write(chunk(callDelta.length ? { tool_calls: callDelta } : { content: 'fixture finished' }));
  res.end(chunk({}, finish) + 'data: [DONE]\n\n');
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url, origin).pathname;
  if (path === '/v1/models') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'ego-fixture', object: 'model' }] }));
    return;
  }
  if (path === '/v1/chat/completions' && req.method === 'POST') {
    let input = '';
    for await (const data of req) input += data;
    const body = JSON.parse(input);
    const entries = body.messages ?? [];
    const last = entries.findLastIndex((entry) => entry.role === 'user' && JSON.stringify(entry.content)?.includes('[EGO:'));
    const message = last === -1 ? '' : JSON.stringify(entries[last].content);
    const tag = /\[EGO:([a-zA-Z-]+)\]/.exec(message)?.[1] ?? 'unknown';
    const step = entries.slice(last + 1).filter((entry) => entry.role === 'assistant' && entry.tool_calls?.length).length;
    if (tag !== 'unknown' && body.tools?.length) countWireBody(body, tag, step, last);
    const offered = new Set((body.tools ?? []).map((item) => item.function?.name));
    const wanted = body.tools?.length ? fixturePlan(tag, step) ?? [] : [];
    requests.push({ tag, step, issued: wanted.map((call) => call.name), absent: wanted.map((call) => call.name).filter((name) => !offered.has(name)) });
    sendCompletion(res, body, wanted.filter((call) => offered.has(call.name)));
    return;
  }
  if (req.method === 'POST' && path.startsWith('/change/')) {
    const key = path.split('/').at(-1);
    changes[key] = (changes[key] ?? 0) + 1;
    res.writeHead(204).end();
    return;
  }
  if (!path.startsWith('/fixture/')) {
    res.writeHead(404).end();
    return;
  }
  const key = path.split('/').at(-1);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><meta charset=utf-8><title>Ego fixture ${key}</title>
    <h1>Ego fixture ${key}</h1><button id="change" type="button">Change counter</button>
    <input id="entry"><script>document.getElementById('change').onclick=async()=>{await fetch('/change/${key}',{method:'POST'});document.title='Changed ${key}'}</script>`);
});
await new Promise((done) => server.listen(port, host, done));

const child = spawn(cli, ['sdk', '--patch', patch], {
  env: { ...process.env, EGO_FIXTURE_MODEL_CREDENTIAL: randomUUID() }, cwd: working,
  stdio: ['pipe', 'pipe', 'pipe'],
});
let childExit;
const finished = new Promise((done) => child.on('exit', (code, signal) => {
  childExit = { code, signal };
  done(childExit);
}));
const pending = new Map();
let wireId = 0;
let diagnostics = '';
child.stderr.on('data', (chunk) => { diagnostics = (diagnostics + chunk).slice(-5000); });
const write = (value) => child.stdin.write(JSON.stringify(value) + '\n');
const call = (method, params = {}) => {
  const id = ++wireId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`SDK timeout: ${method}`));
    }, 65000);
    pending.set(id, (error, result) => {
      clearTimeout(timer);
      if (error) reject(new Error(JSON.stringify(error))); else resolve(result);
    });
    write({ jsonrpc: '2.0', id, method, params });
  });
};
createInterface({ input: child.stdout }).on('line', (line) => {
  const item = JSON.parse(line);
  if (item.method === 'approval/request') {
    const tag = expected[item.params.sessionId];
    const outcome = tag === 'gate-allow' || item.params.toolName === 'ego_navigate' ? 'allowed-once' : 'rejected';
    approvals.push({ tag, tool: item.params.toolName, outcome, loadavg: loadavg() });
    write({ jsonrpc: '2.0', id: item.id, result: { outcome } });
    return;
  }
  if (item.method) {
    const info = item.params ?? {};
    responses.push({ method: item.method, event: info.event?.type ?? info.type, sessionId: info.sessionId,
      child: info.childSessionId, phase: info.status });
    return;
  }
  const complete = pending.get(item.id);
  if (complete) {
    pending.delete(item.id);
    complete(item.error, item.result);
  }
});

async function turn(tag) {
  const sessionId = randomUUID();
  expected[sessionId] = tag;
  active.add(tag);
  await call('session/prompt', { sessionId, contentBlocks: [{ type: 'text', text: `[EGO:${tag}]` }] });
  await call('session/wait', { sessionId });
  active.delete(tag);
}
let failure;
try {
  await call('initialize', { cwd: working, provider: 'ego-fixture', model: 'ego-fixture', approvalRequests: true });
  if (mode === 'preset') {
    await turn('preset-parent');
    const until = Date.now() + 10000;
    while (Date.now() < until && !['preset-browser', 'preset-general'].every((tag) => requests.some((request) => request.tag === tag))) {
      await new Promise((done) => setTimeout(done, 250));
    }
  } else if (mode === 'approval') {
    await turn('gate-reject');
    await turn('gate-allow');
  } else {
    await turn(mode === 'skill' ? 'SKILL' : 'PROBE');
  }
  await call('shutdown');
} catch (error) {
  failure = error.message;
  child.kill('SIGTERM');
} finally {
  child.stdin.end();
  await finished;
  server.close();
  const skillFile = process.env.EGO_FIXTURE_SKILL_FILE;
  const skill = skillFile ? outputMetrics(readFileSync(skillFile, 'utf8')) : null;
  appendFileSync(raw, JSON.stringify({ mode, failure, childExit, loadavg: loadavg(), expected, active: [...active],
    requests, measured, approvals, changes, skill, responses, diagnostics: diagnostics.replace(/Bearer [^\s]+/g, 'Bearer [redacted]') }, null, 2) + '\n');
}
if (failure || childExit.code !== 0) process.exitCode = 1;
