import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [file, modelPort, chrome, mode = 'full', policyFile] = process.argv.slice(2);
const policy = (mode) => ({ id: 'ego-fixture-policy', name: resolve(policyFile), config: { mode } });
const preset = (id, plugins) => ({ id: 'ego-fixture-preset-' + id, name: '@deepseek-ai/dsh-agent-preset', config: { id, plugins } });
const presetRows = mode === 'preset' ? [
  { id: 'ego-fixture-presets', name: '@deepseek-ai/dsh-agent-preset-registry', config: { default: 'general' } },
  preset('general', [policy('preset-general')]),
  preset('browser', [policy('preset-browser')]),
  policy('preset-root'),
] : [];
const rows = [
  { id: 'llm-pi-ai', config: { providers: { 'ego-fixture': {
    api: 'openai-completions',
    apiKeyEnv: 'EGO_FIXTURE_MODEL_CREDENTIAL',
    baseURL: `http://127.0.0.1:${Number(modelPort)}/v1`,
    models: [{ id: 'ego-fixture', reasoningEfforts: false }],
    timeoutMs: 15000,
  } } } },
  { id: 'agent-default-model', config: { provider: 'ego-fixture', model: 'ego-fixture' } },
  { id: 'llm-deepseek', disabled: true },
  { id: 'llm-deepseek-account', disabled: true },
  { id: 'session-telemetry-otel', disabled: true },
  ...(mode === 'preset' ? [{ id: 'tool-subagent', config: { provider: 'spawn', toolName: 'subagent', allowedAgentPresets: ['general', 'browser'] } }] : []),
  { insert: [
    { id: 'ego-browser', name: 'dsh-ego-browser', config: {
      chromePath: resolve(chrome), chromeArgs: '--no-sandbox',
      toolProfile: mode === 'lite' ? 'lite' : 'full',
      captureBackend: 'cdp', idleTimeoutMin: 0,
    } },
    ...(mode === 'preset' ? presetRows : ['approval', 'restrict'].includes(mode) ? [policy(mode)] : []),
  ] },
];
writeFileSync(file, JSON.stringify(rows, null, 2));
