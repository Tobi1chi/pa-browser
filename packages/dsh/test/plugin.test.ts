import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import { createScope } from "@deepseek-ai/dsh-scope";
import type { AssembleContext, PromptSection } from "@deepseek-ai/dsh-system-prompt";
import { defineTool, ToolsService, type ToolBatchInput } from "@deepseek-ai/dsh-tools";
import { ToolExecutionPipeline, executeToolBatch } from "@deepseek-ai/dsh-tools/pipeline";
import * as restriction from "@pa-browser/dsh/preset";
import { encode } from "gpt-tokenizer/encoding/o200k_base";
import * as plugin from "../src/plugin.ts";

const browserTools = ["browser_do", "browser_handoff", "browser_open", "browser_read", "browser_screenshot", "browser_window"];
const signal = new AbortController().signal;
const activation = (agent: Agent) => ({ agent, signal, modelSelection: { provider: "test", model: "test" } }) as Parameters<ToolsService["resolve"]>[0];

test("DSH registers six compact browser tools without pa-agentmsg and uses paPolicy when present", async t => {
  const ctx = new Context();
  ctx.provide("systemPrompt", { tools() {}, section() {}, getSectionOrder() { return 0; } });
  const tools = new ToolsService(ctx);
  const dataDir = mkdtempSync(join(tmpdir(), "pa-browser-dsh-"));
  writeFileSync(join(dataDir, "config.json"), '{"cdpPort":1}');
  const fiber = ctx.plugin(plugin, { dataDir, direct: true });
  t.after(() => fiber.dispose());
  await fiber.inertia;

  const schema = tools.schemas();
  assert.deepEqual(schema.map(tool => tool.name).sort(), browserTools);
  const tokens = encode(JSON.stringify(schema)).length;
  assert.ok(tokens <= 465, `${tokens}/465 o200k tokens`);
  t.diagnostic(`Browser tool schemas: ${tokens}/465 o200k tokens`);
  assert.match(tools.get("browser_handoff")!.description, /最后回复.*结束.*browser_read/);
  assert.match(tools.get("browser_do")!.description, /browser_handoff.*先查记录.*别重交/);

  const pipeline = new ToolExecutionPipeline(ctx);
  const agent = { session: { id: "browser-test" } } as unknown as Agent;
  const toolSet = await tools.resolve(activation(agent));
  t.after(() => toolSet.dispose());
  let calls = 0;
  const call = async () => {
    const id = `browser-call-${++calls}` as ToolBatchInput["calls"][number]["id"];
    const result = await executeToolBatch({
      calls: [{ name: "browser_read", id, type: "tool-call", arguments: "{}" }], agent, signal, toolSet,
    }, pipeline, () => 1);
    return result.results[0].result;
  };
  assert.match(JSON.stringify(await call()), /systemctl --user status pa-browser-chrome/);
  let inspected = false;
  ctx.provide("paPolicy", {
    async inspect(content: string, meta: { source: string; contentType: string; sessionId: string; signal: AbortSignal }) {
      assert.match(content, /Chrome 连不上/);
      assert.equal(meta.source, "im-inbound");
      assert.equal(meta.contentType, "text");
      assert.equal(meta.sessionId, "browser-test");
      assert.equal(meta.signal.aborted, false);
      inspected = true;
      return { content: "[检查后的网页文本]" };
    },
  });
  assert.match(JSON.stringify(await call()), /检查后的网页文本/);
  assert.ok(inspected);
});

test("the fixed preset admits only browser tools and the parent section follows step visibility", async t => {
  const ctx = new Context();
  let section: PromptSection | undefined;
  ctx.provide("systemPrompt", {
    tools() {},
    section(value: PromptSection) { section = value; },
    getSectionOrder() { return 0; },
  });
  const tools = new ToolsService(ctx);
  const scopeKey = {};
  const preset = createScope(ctx, scopeKey);
  const main = { ctx } as Agent;
  const gateway = { ctx } as Agent;
  const limited = { ctx } as Agent;
  const child = {} as Agent;
  const childScope = createScope(ctx, child, { parent: scopeKey });
  Object.assign(child, { ctx: childScope.ctx });
  ctx.provide("agentPresets", { composedPreset: (ctx: Context) => ctx === child.ctx ? "browser" : undefined });
  for (const name of ["browser", "send_message", "im_send"]) {
    tools.register(defineTool({
      name, description: name, parameters: {},
      output: { schema: { type: "string" }, render: () => [] },
      execute: async () => "",
    }), { when: ({ agent }) => name === "im_send" ? agent === gateway : agent !== limited || name !== "browser" });
  }
  t.after(async () => { await childScope.dispose(); await preset.dispose(); });
  const mask = preset.ctx.plugin(restriction);
  const fiber = ctx.plugin(plugin, { dataDir: mkdtempSync(join(tmpdir(), "pa-browser-preset-")), idleHours: 0 });
  t.after(() => fiber.dispose());
  await fiber.inertia;
  await mask.inertia;

  async function view(agent: Agent) {
    const toolSet = await tools.resolve(activation(agent));
    t.after(() => toolSet.dispose());
    const text = section?.text as (context: AssembleContext) => string;
    return { names: tools.definitions(agent, toolSet).map(tool => tool.name).sort(), notice: text({ agent, scope: agent, toolSet }) };
  }
  const parent = await view(main);
  assert.deepEqual(parent.names, ["browser", "send_message"]);
  assert.match(parent.notice, /后台.*返回名字.*同一网站同一账号.*看不到对话.*无需等待或轮询.*send_message.*同一个名字/);
  assert.doesNotMatch(parent.notice, /im_send/);
  const withGateway = await view(gateway);
  assert.deepEqual(withGateway.names, ["browser", "im_send", "send_message"]);
  assert.match(withGateway.notice, /无需等待或轮询。收到结果后，要告诉用户就调 im_send，不用就结束。/);
  assert.match(withGateway.notice, /缺信息时，用 im_send 把原因、要做的事和链接告诉用户。/);
  assert.deepEqual(await view(limited), { names: ["send_message"], notice: "" });
  assert.deepEqual(await view(child), { names: browserTools, notice: "" });
});
