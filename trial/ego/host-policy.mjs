import { appendFileSync } from 'node:fs';
import { loadavg } from 'node:os';

export const name = 'ego-fixture-policy';
export const inject = ['tools'];

const executes = new Set(['ego_js', 'ego_cdp', 'ego_cli', 'ego_replay', 'ego_script']);
const reads = new Set(['ego_status', 'ego_snapshot', 'ego_page_info', 'ego_read_element']);
const writes = new Set(['ego_navigate', 'ego_click', 'ego_fill', 'ego_screenshot', 'ego_upload', 'ego_download', 'ego_http', 'ego_tabs', 'ego_key', 'ego_select', 'ego_drag', 'ego_scroll', 'ego_check', 'ego_dialog', 'ego_login_import', 'ego_auth_flush', 'ego_hover', 'ego_space_open', 'ego_space_close']);

export function apply(ctx, config) {
  if (config.mode === 'preset-root') {
    ctx.inject(['agentPresets'], (presetCtx) => {
      presetCtx.on('agent/created', async ({ agent }) => {
        if (!presetCtx.agentPresets.composedPreset(agent.ctx)) await presetCtx.agentPresets.mount(agent.ctx, 'general');
      });
    });
    return;
  }
  if (config.mode === 'preset-general' || config.mode === 'preset-browser') {
    const inherited = ctx.tools.definitions().map((tool) => tool.name);
    ctx.tools.restrict({ deny: inherited.filter((tool) =>
      tool.startsWith('ego_') && (config.mode === 'preset-general' || !reads.has(tool))) });
    return;
  }
  ctx.on('tools/pre-execute', (execution, next) => {
    const tool = execution.name;
    const decision = config.mode !== 'approval' ? 'allow' : executes.has(tool) ? 'deny' : writes.has(tool) ? 'ask' : 'allow';
    if (tool.startsWith('ego_')) {
      appendFileSync(process.env.EGO_FIXTURE_POLICY_LOG, JSON.stringify({
        tool, decision, sessionId: execution.agent?.session?.id, loadavg: loadavg(),
      }) + '\n');
    }
    return decision === 'allow' ? next() : { kind: decision, reason: 'Local ego fixture policy' };
  });

  if (config.mode === 'restrict') {
    ctx.on('agent/created', ({ agent }) => {
      const available = ctx.tools.definitions(agent).map((tool) => tool.name);
      agent.ctx.tools.restrict({ deny: available.filter((tool) => tool.startsWith('ego_') && !reads.has(tool)) });
    });
  }
}
