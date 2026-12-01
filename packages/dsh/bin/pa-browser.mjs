#!/usr/bin/env node
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { parseArgs } from "node:util";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { CDP, browserSocket, chromeStatus, chromeStop } from "../../core/src/cdp.ts";
import { dataDirectory, readConfig, requireCdpPort } from "../../core/src/config.ts";
import { alive, chromePid, prepare, units } from "./host.mjs";

const { values, positionals: [command, pid] } = parseArgs({
  allowPositionals: true,
  options: { "data-dir": { type: "string" }, "runtime-dir": { type: "string" }, print: { type: "boolean" } },
});
const dataDir = dataDirectory(values["data-dir"]);
const c = readConfig(dataDir);
requireCdpPort(c.cdpPort);

switch (command) {
  case "install": {
    const target = resolve(values["runtime-dir"] ?? join(homedir(), ".config/systemd/user"));
    const files = units(c, dataDir, realpathSync(process.argv[1]));
    if (!values.print) mkdirSync(target, { recursive: true });
    for (const [name, contents] of Object.entries(files)) {
      if (values.print) console.log(`# ${name}\n${contents}`);
      else writeFileSync(join(target, name), contents);
    }
    if (!values.print) console.log(`服务文件已写入 ${target}`);
    console.log("systemctl --user daemon-reload");
    console.log("systemctl --user enable --now pa-browser-chrome.service pa-browser-view.service");
    break;
  }
  case "prepare":
    prepare(dataDir, await chromeStatus(c.cdpPort));
    break;
  case "chrome-stop": {
    const main = pid ? Number(pid) : chromePid(dataDir);
    await chromeStop(c.cdpPort, () => alive(main));
    break;
  }
  case "status": {
    const [display, chrome, view] = await Promise.all([tcp(c.rfbPort), chromeStatus(c.cdpPort), tcp(c.viewPort)]);
    console.log(`显示器 ${mark(display)} · Chrome ${mark(chrome)} · noVNC ${mark(view)}`);
    console.log(`WebGL ${chrome ? await renderer() : "不可用"}`);
    console.log(`登录数据目录 ${existsSync(join(dataDir, "profile", "Default")) ? "存在" : "未创建"}`);
    break;
  }
  default:
    console.error("用法：pa-browser [--data-dir DIR] install [--print] [--runtime-dir DIR] | chrome-stop | status | prepare");
    process.exitCode = 1;
}

function mark(value) { return value ? "在线" : "离线"; }

function tcp(port) {
  return new Promise(resolve => {
    const socket = createConnection(port, "127.0.0.1");
    const finish = result => { socket.destroy(); resolve(result); };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(1000, () => finish(false));
  });
}

async function renderer() {
  const ws = await browserSocket(c.cdpPort);
  const browser = new CDP(ws);
  let targetId, page;
  try {
    ({ targetId } = await browser.call("Target.createTarget", { url: "about:blank", background: true }));
    page = new CDP(new URL("/devtools/page/" + targetId, ws).href);
    const { result } = await page.call("Runtime.evaluate", {
      expression: `(() => {
        const gl = document.createElement('canvas').getContext('webgl');
        if (!gl) return;
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
      })()`, returnByValue: true,
    });
    return result.value ?? "不可用";
  } finally {
    page?.close();
    if (targetId) await browser.call("Target.closeTarget", { targetId });
    browser.close();
  }
}
