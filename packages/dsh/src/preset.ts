import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-tools";

export const inject = ["tools", "paBrowserToolsReady"];

export function apply(ctx: Context) {
  ctx.tools.restrict({ allow: [
    "browser_open", "browser_read", "browser_do", "browser_screenshot", "browser_window", "browser_handoff",
  ] });
}
