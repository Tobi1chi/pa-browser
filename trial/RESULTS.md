# 远端浏览器工具小试

## 环境与版本

实测日期 2026-11-29。主机 ubuntu-rx7800xt，Ubuntu 26.04.1 LTS、Linux 7.0.0-44-generic x86_64、Node 25.8.1、npm 11.11.0、Bubblewrap 0.11.1。所有浏览器路线使用 CfT 158.0.8127.88。AppArmor `restrict_unprivileged_userns=1`，Chromium 自带沙箱 CDP 就绪 0/5，Bubblewrap 内 `--no-sandbox` 就绪 5/5。Bubblewrap 的写入限于本次 profile 与私有临时目录，使用远端主机的回环网络。 [environment.log](raw/environment.log) · [chrome-probe-summary.log](raw/chrome-probe-summary.log) · [Chrome for Testing 版本清单](https://googlechromelabs.github.io/chrome-for-testing/)（访问 2026-11-29） · [Bubblewrap 文件系统隔离说明](https://github.com/containers/bubblewrap)（访问 2026-11-29）

固定命令序列，无 LLM。除 M5 每工具每页一次外，适用且完成的组合各跑 5 次。数值格式为中位数 [最小–最大]，三值相同只写一次。B 是 UTF-8 字节，RSS 使用 KiB。双 tokenizer 为 o200k_base 和 DeepSeek-V3，均不添加特殊 token。工具输出按原始日志的脱敏文本计量。

假站点由 Node 内置 HTTP 提供。中文 feed 共 200 条，首屏 HTML 335,754 B。每个 M4 样本重新分配回环端口，后端独立核计请求和提交。 [假站点源码](site.mjs) · [fixture.json](raw/fixture.json)

Chrome MCP 官方配置默认采集遥测，实验设置 `CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS=1`、`--no-usage-statistics`、`--no-performance-crux`。CfT 启用 `--metrics-recording-only` 并关闭后台网络。最终脚本用 `AGENT_BROWSER_NO_VERSION_CHECK=1` 关闭 agent-browser 的 Chrome 版本查询，OpenCLI 用 `CI=1` 禁用更新检查。官方称 OpenCLI 扩展无遥测。agent-browser、Playwright CLI/MCP、OpenCLI CLI 的遥测默认值及专用关法未查到，环境统一传入 `DO_NOT_TRACK=1` 和 `CI=1`，未独立作流量审计。 [Chrome DevTools MCP 配置](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md)（访问 2026-11-29） · [agent-browser v0.45.0 环境变量](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/commands.md)（访问 2026-11-29） · [Playwright CLI v0.1.25](https://github.com/microsoft/playwright-cli/releases/tag/v0.1.25)（访问 2026-11-29） · [Playwright MCP 仓库](https://github.com/microsoft/playwright-mcp)（访问 2026-11-29） · [Bridge 扩展隐私说明](https://github.com/jackwener/OpenCLI/blob/v2.0.3/PRIVACY.md)（访问 2026-11-29） · [OpenCLI 更新检查源码](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/update-check.ts)（访问 2026-11-29）

使用 ssh-control 的 ssh_job 在 `/data/pa-work/pa-browser/trial` 启动 `bash run-all.sh`，可用 `bash run-all.sh m4 agent-browser` 单跑一组。公开页仅在 M5 导航。

## M1 安装

| 工具 | 版本 | 归档 B | 本体 B | 解包树 B | 额外依赖 | 跳过脚本 | 官方来源 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 0.45.0 | 117096 | 348634 | 23531764 | 1 | agent-browser postinstall | [npm](https://registry.npmjs.org/agent-browser/0.45.0)（访问 2026-11-29） |
| playwright-cli | 0.1.25 | 37444 | 118640 | 19207278 | 2 | 无 | [npm](https://registry.npmjs.org/@playwright/cli/0.1.25)（访问 2026-11-29） |
| Playwright MCP | 0.0.86 | 25480 | 97138 | 19185765 | 2 | 无 | [npm](https://registry.npmjs.org/@playwright/mcp/0.0.86)（访问 2026-11-29） |
| Chrome MCP 完整版 | 1.14.0 | 2918874 | 11519888 | 11520858 | 0 | chrome-devtools-mcp prepare | [npm](https://registry.npmjs.org/chrome-devtools-mcp/1.14.0)（访问 2026-11-29） |
| OpenCLI | 2.0.3 | 2223655 | 9118144 | 21122127 | 17 | @jackwener/opencli postinstall/prepare，acorn prepare，turndown prepare，turndown-plugin-gfm prepublish，undici prepare | [npm](https://registry.npmjs.org/@jackwener/opencli/2.0.3)（访问 2026-11-29） |
| baseline | 1.65.1 | 3232772 | 13971424 | 13971937 | 0 | 无 | [npm](https://registry.npmjs.org/playwright-core/1.65.1)（访问 2026-11-29） |
| metrics | 4.1.2 | 9272908 | 28088397 | 29165831 | 1 | gpt-tokenizer prepare | [npm](https://registry.npmjs.org/gpt-tokenizer/4.1.2)（访问 2026-11-29） |
| Chrome for Testing | 158.0.8127.88 | 208082347 | 309493064 | 431961972 | — | — | [Chrome for Testing 版本清单](https://googlechromelabs.github.io/chrome-for-testing/)（访问 2026-11-29） |
| agent-browser Linux glibc 二进制 | 0.45.0 | — | 23180784 | — | — | 平台 npm 包已含可执行文件 | [agent-browser v0.45.0](https://github.com/vercel-labs/agent-browser/releases/tag/v0.45.0)（访问 2026-11-29） |

包大小与依赖数对同一固定安装读取 5 次。依赖数按当前平台实际装入的包计算，解包树为普通文件字节和。工具及依赖均由 `npm install --ignore-scripts` 安装。完整跳过脚本内容、下载 URL、SHA-256、npm SRI、CfT 存储 MD5、APT SHA-512 与 DeepSeek Git blob SHA-1 比对均见原始数据。CfT 独立官方 SHA-256 未查到。 [m1.json](raw/m1.json) · [apt-sources.log](raw/apt-sources.log) · [DeepSeek 官方 tokenizer](https://huggingface.co/deepseek-ai/DeepSeek-V3/resolve/e815299b0bcbac849fa540c768ef21845365c9eb/tokenizer.json)（访问 2026-11-29）

## M2 启动

| 工具 | 首屏可用 | 冷启动 ms | 暖命令 ms | CDP 附着至可读 ms | 空闲 RSS 浏览器 / 工具 / 总量 | 实测 |
| --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 5/5 | 905.19 [893.71–967.26] | 8.42 [6.60–9.21] | 122.12 [120.40–123.33] (5/5) | 1641464 [1533740–1645164] / 17104 [16876–17380] / 1658568 [1550616–1662268] | [raw](raw/m2/agent-browser-no-version-check.json) |
| playwright-cli | 5/5 | 2103.70 [2079.20–2130.16] | 778.51 [770.58–793.79] | 1392.43 [1384.92–1453.85] (5/5) | 1073880 [1026312–1078964] / 122132 [121992–122508] / 1195872 [1148640–1200972] | [raw](raw/m2/playwright-cli-clean.json) |
| Chrome MCP 完整版 | 5/5 | 1411.24 [1403.49–1435.97] | 102.74 [101.81–103.50] | 608.51 [590.36–624.37] (5/5) | 968220 [964232–972252] / 155704 [155352–156172] / 1124392 [1119952–1127956] | [raw](raw/m2/chrome-mcp.json) |
| Chrome MCP slim | 5/5 | 1199.29 [1188.04–1241.98] | 1.91 [1.78–2.16] | 497.39 [487.13–533.38] (5/5) | 965836 [928304–969772] / 155280 [155140–156852] / 1122688 [1083584–1125200] | [raw](raw/m2/chrome-slim.json) |
| Playwright Core CDP | 5/5 | 773.34 [763.86–781.16] | 0.86 [0.75–1.26] | 23.63 [18.95–31.19] (5/5) | 1285544 [1283512–1366252] / 2276 [2264–2320] / 1287816 [1285788–1368572] | [raw](raw/m2/playwright-core.json) |
| HTTP + parse5 | 5/5 | 0.47 [0.44–2.83] | 0.45 [0.42–0.89] | — | — / — / — | [raw](raw/m2/http.json) |

首个可用以登录页 DOM 可读为准，冷启动从独立进程和新建 profile 起算，包含工具、浏览器和首个读取，沿用主机系统页缓存。暖命令只读同一 DOM。RSS 为子进程 RSS 之和，共享内存页可能被多次计入。Playwright Core 和 HTTP 在测量脚本进程内执行，该进程的内存开销未单列。HTTP 计同进程首次和复用连接读取。表中 agent-browser 使用禁用 Chrome 版本查询的配置，初始版本查询对照保留。 [raw](raw/m2/agent-browser.json) Playwright CLI 使用过滤供应商默认启动项后的复测数据，历史值保留。 [raw](raw/m2/playwright-cli.json) [agent-browser 会话文档](https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/session-management.md)（访问 2026-11-29） · [Chrome DevTools MCP 配置](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md)（访问 2026-11-29） · [Playwright connectOverCDP](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp)（访问 2026-11-29）

## M3 固定 token

| 工具 | 样本 | 工具数 | tools/list B / O / D | 帮助 B / O / D | 核心文档 B / O / D | 实测 |
| --- | --- | --- | --- | --- | --- | --- |
| Chrome MCP 完整版 | 5 | 33 | 33220 / 7346 / 7854 | — | — | [载荷](raw/m3/chrome-mcp-tools-1.json) |
| Chrome MCP slim | 5 | 3 | 1211 / 273 / 297 | — | — | [载荷](raw/m3/chrome-slim-tools-1.json) |
| Playwright MCP | 5 | 25 | 21209 / 4591 / 4893 | — | — | [载荷](raw/m3/playwright-mcp-tools-1.json) |
| agent-browser | 5 | — | — | 33540 / 7130 / 7976 | 18292 / 4175 / 4365 | [载荷](raw/m3/agent-browser-help-1.txt) |
| playwright-cli | 5 | — | — | 7593 / 1587 / 1631 | 16122 / 3863 / 4150 | [载荷](raw/m3/playwright-cli-help-1.txt) |
| OpenCLI | 5 | — | — | 3456 / 884 / 926 | 23254 / 5945 / 6223 | [载荷](raw/m3/opencli-help-1.txt) |

MCP 统计紧凑 JSON result，去掉 JSON-RPC 信封。CLI 统计帮助和随包核心 SKILL，OpenCLI 统计随包 README。帮助与文档测量剔除本项目禁研主题所在行。O 和 D 分别为 o200k_base、DeepSeek-V3。 [m3.json](raw/m3.json) · [agent-browser v0.45.0](https://github.com/vercel-labs/agent-browser/releases/tag/v0.45.0)（访问 2026-11-29） · [Playwright CLI v0.1.25](https://github.com/microsoft/playwright-cli/releases/tag/v0.1.25)（访问 2026-11-29） · [Playwright MCP 仓库](https://github.com/microsoft/playwright-mcp)（访问 2026-11-29） · [Chrome DevTools MCP 配置](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md)（访问 2026-11-29） · [OpenCLI v2.0.3](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)（访问 2026-11-29）

## M4 固定任务

T1 为 feed 前 20 条。T2 为搜索“茶”，打开第 3 条并读价格、库存、前十条评论。T3 登录再读订单。T4 填写预约并停在最后一步。朴素方案读整页快照，精简方案用限定元素、正文或 eval。HTTP 的整页是原始响应，精简按 HTML 或站点 API 抽取。Playwright CLI 若输出快照文件，读到的文件计入体积。

| 工具 | 组合 | 真值一致 | 调用中位 | 总量 B / O / D 中位 | 单次峰值 B / O / D 中位 | 命令耗时 ms | 后端请求 | 全部区间 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser | T1/整页 | 5/5 | 3 | 20487 / 6077 / 5833 | 19092 / 5536 / 5318 | 77.36 [72.66–3221.11] | 5 | [raw](raw/m4/agent-browser/summary.json) |
| agent-browser | T1/精简 | 5/5 | 2 | 1395 / 541 / 515 | 1354 / 522 / 495 | 49.79 [39.52–52.28] | 5 | [raw](raw/m4/agent-browser/summary.json) |
| agent-browser | T2/整页 | 5/5 | 4 | 25826 / 7747 / 7545 | 18596 / 5558 / 5408 | 124.24 [116.98–193.05] | 11 | [raw](raw/m4/agent-browser/summary.json) |
| agent-browser | T2/精简 | 5/5 | 4 | 687 / 239 / 238 | 564 / 179 / 178 | 69.15 [65.55–80.56] | 9 | [raw](raw/m4/agent-browser/summary.json) |
| agent-browser | T3/整页 | 5/5 | 7 | 1807 / 585 / 577 | 1058 / 356 / 349 | 111.96 [111.44–117.09] | 5 | [raw](raw/m4/agent-browser/summary.json) |
| agent-browser | T3/精简 | 5/5 | 4 | 367 / 148 / 145 | 258 / 102 / 97 | 75.34 [66.62–102.53] | 5 | [raw](raw/m4/agent-browser/summary.json) |
| agent-browser | T4/整页 | 5/5 | 9 | 3358 / 1112 / 1100 | 1247 / 391 / 387 | 83.05 [77.13–86.80] | 1 | [raw](raw/m4/agent-browser/summary.json) |
| agent-browser | T4/精简 | 5/5 | 2 | 123 / 50 / 50 | 79 / 30 / 30 | 28.86 [26.49–30.41] | 1 | [raw](raw/m4/agent-browser/summary.json) |
| playwright-cli | T1/整页 | 5/5 | 2 | 45289 / 13740 / 13446 | 22711 / 6895 / 6749 | 662.21 [639.48–727.85] | 5 | [raw](raw/m4/playwright-cli/summary.json) |
| playwright-cli | T1/精简 | 5/5 | 2 | 1418 / 549 / 523 | 1354 / 522 / 495 | 1150.73 [1128.28–1170.57] | 5 | [raw](raw/m4/playwright-cli/summary.json) |
| playwright-cli | T2/整页 | 5/5 | 4 | 53244 / 17035 / 16815 | 21041 / 6709 / 6600 | 1824.34 [1794.83–1860.04] | 9 | [raw](raw/m4/playwright-cli/summary.json) |
| playwright-cli | T2/精简 | 5/5 | 4 | 703 / 238 / 239 | 564 / 179 / 178 | 2252.20 [2222.04–2283.02] | 9 | [raw](raw/m4/playwright-cli/summary.json) |
| playwright-cli | T3/整页 | 5/5 | 7 | 6052 / 2091 / 2086 | 1708 / 605 / 605 | 2664.45 [2606.78–2793.97] | 5 | [raw](raw/m4/playwright-cli/summary.json) |
| playwright-cli | T3/精简 | 5/5 | 4 | 410 / 165 / 162 | 258 / 102 / 97 | 2227.91 [2192.54–2245.83] | 5 | [raw](raw/m4/playwright-cli/summary.json) |
| playwright-cli | T4/整页 | 5/5 | 9 | 8327 / 2877 / 2877 | 1786 / 609 / 609 | 4292.56 [4221.30–4457.82] | 1 | [raw](raw/m4/playwright-cli/summary.json) |
| playwright-cli | T4/精简 | 5/5 | 2 | 143 / 57 / 58 | 79 / 30 / 30 | 1232.49 [1156.03–1577.45] | 1 | [raw](raw/m4/playwright-cli/summary.json) |
| Chrome MCP 完整版 | T1/整页 | 5/5 | 2 | 18955 / 7067 / 7118 | 18800 / 7011 / 7059 | 183.11 [175.07–226.35] | 5 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | T1/精简 | 5/5 | 2 | 1394 / 463 / 520 | 1239 / 407 / 461 | 342.66 [335.67–350.55] | 5 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | T2/整页 | 5/5 | 4 | 23757 / 8666 / 8771 | 18689 / 6848 / 6919 | 480.54 [369.96–502.18] | 11 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | T2/精简 | 5/5 | 4 | 1066 / 353 / 364 | 610 / 182 / 188 | 658.82 [651.77–671.27] | 9 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | T3/整页 | 5/5 | 7 | 3000 / 1041 / 1079 | 1674 / 635 / 659 | 901.05 [895.71–961.85] | 5 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | T3/精简 | 5/5 | 4 | 776 / 256 / 277 | 307 / 94 / 108 | 588.03 [581.37–599.23] | 5 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | T4/整页 | 5/5 | 4 | 3374 / 1197 / 1254 | 1762 / 619 / 648 | 335.00 [331.75–336.90] | 1 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | T4/精简 | 5/5 | 2 | 323 / 104 / 111 | 162 / 58 / 59 | 326.19 [324.18–330.70] | 1 | [raw](raw/m4/chrome-mcp/summary.json) |
| Chrome MCP slim | T1/精简 | 5/5 | 2 | 1271 / 422 / 477 | 1191 / 393 / 447 | 25.38 [24.13–105.68] | 5 | [raw](raw/m4/chrome-slim/summary.json) |
| Chrome MCP slim | T2/精简 | 5/5 | 4 | 790 / 256 / 263 | 562 / 169 / 174 | 41.78 [37.91–53.17] | 9 | [raw](raw/m4/chrome-slim/summary.json) |
| Chrome MCP slim | T3/精简 | 5/5 | 4 | 481 / 156 / 172 | 259 / 80 / 94 | 42.98 [39.62–50.22] | 5 | [raw](raw/m4/chrome-slim/summary.json) |
| Chrome MCP slim | T4/精简 | 5/5 | 2 | 197 / 63 / 68 | 114 / 33 / 38 | 26.03 [21.86–33.84] | 1 | [raw](raw/m4/chrome-slim/summary.json) |
| Playwright Core CDP | T1/整页 | 5/5 | 2 | 14272 / 4458 / 4276 | 14200 / 4432 / 4249 | 95.91 [85.00–186.99] | 5 | [raw](raw/m4/playwright-core/summary.json) |
| Playwright Core CDP | T1/精简 | 5/5 | 2 | 1064 / 369 / 362 | 992 / 343 / 335 | 37.78 [33.71–38.12] | 5 | [raw](raw/m4/playwright-core/summary.json) |
| Playwright Core CDP | T2/整页 | 5/5 | 4 | 17906 / 5573 / 5435 | 13910 / 4332 / 4194 | 157.37 [156.35–166.71] | 9 [9–11] | [raw](raw/m4/playwright-core/summary.json) |
| Playwright Core CDP | T2/精简 | 5/5 | 4 | 677 / 229 / 220 | 493 / 155 / 146 | 50.30 [44.13–52.50] | 9 | [raw](raw/m4/playwright-core/summary.json) |
| Playwright Core CDP | T3/整页 | 5/5 | 7 | 1553 / 497 / 490 | 895 / 296 / 292 | 144.11 [127.59–149.07] | 5 | [raw](raw/m4/playwright-core/summary.json) |
| Playwright Core CDP | T3/精简 | 5/5 | 4 | 349 / 122 / 120 | 184 / 64 / 61 | 102.01 [52.82–140.48] | 5 | [raw](raw/m4/playwright-core/summary.json) |
| Playwright Core CDP | T4/整页 | 5/5 | 9 | 2658 / 862 / 857 | 880 / 286 / 284 | 76.04 [65.25–88.63] | 1 | [raw](raw/m4/playwright-core/summary.json) |
| Playwright Core CDP | T4/精简 | 5/5 | 2 | 140 / 48 / 48 | 75 / 27 / 27 | 22.32 [21.06–25.15] | 1 | [raw](raw/m4/playwright-core/summary.json) |
| HTTP + parse5 | T1/整页 | 5/5 | 1 | 358631 / 110537 / 113062 | 358631 / 110537 / 113062 | 263.45 [227.22–275.55] | 1 | [raw](raw/m4/http/summary.json) |
| HTTP + parse5 | T1/精简 | 5/5 | 1 | 1082 / 374 / 368 | 1082 / 374 / 368 | 9.44 [9.18–10.75] | 1 | [raw](raw/m4/http/summary.json) |
| HTTP + parse5 | T2/整页 | 5/5 | 2 | 23862 / 7999 / 8088 | 18471 / 6199 / 6310 | 24.43 [22.78–32.79] | 2 | [raw](raw/m4/http/summary.json) |
| HTTP + parse5 | T2/精简 | 5/5 | 2 | 1964 / 662 / 653 | 1365 / 468 / 469 | 6.03 [5.36–7.84] | 2 | [raw](raw/m4/http/summary.json) |
| HTTP + parse5 | T3/整页 | 5/5 | 3 | 9950 / 3168 / 3254 | 4485 / 1289 / 1318 | 12.36 [11.85–17.51] | 4 | [raw](raw/m4/http/summary.json) |
| HTTP + parse5 | T3/精简 | 5/5 | 3 | 494 / 176 / 176 | 276 / 95 / 94 | 4.24 [3.86–4.47] | 4 | [raw](raw/m4/http/summary.json) |
| HTTP + parse5 | T4/整页 | 0/5 | 1 | 3685 / 1160 / 1195 | 3685 / 1160 / 1195 | 4.72 [4.42–7.68] | 1 | [raw](raw/m4/http/summary.json) |
| HTTP + parse5 | T4/精简 | 0/5 | 1 | 85 / 31 / 31 | 85 / 31 / 31 | 1.14 [1.02–1.87] | 1 | [raw](raw/m4/http/summary.json) |

调用与输出的最小值、最大值在每组 summary。时间是本组工具命令耗时之和，冷启动与独立附着见 M2。T4 后端零提交 55/55。HTTP 路线无法运行预约表单脚本。Chrome slim 只测精简方案，缺少原生整页快照。 [Chrome DevTools MCP slim 工具](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/slim-tool-reference.md)（访问 2026-11-29） · [Playwright CLI v0.1.25](https://github.com/microsoft/playwright-cli/releases/tag/v0.1.25)（访问 2026-11-29） · [agent-browser v0.45.0](https://github.com/vercel-labs/agent-browser/releases/tag/v0.45.0)（访问 2026-11-29）

## M5 公开页面

| 工具 | 页面 | 导航 | 整页 B / O / D | 交互元素 B / O / D | 正文 B / O / D | 实测 |
| --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 维基百科 | 失败，退出 124 | — | — | — | [raw](raw/m5/agent-browser/wikipedia.json) |
| agent-browser | HN | 失败，退出 124 | — | — | — | [raw](raw/m5/agent-browser/hn.json) |
| agent-browser | MDN 中文 | 200 | 21359 / 6354 / 6166 | 8678 / 3096 / 2965 | 3387 / 946 / 822 | [raw](raw/m5/agent-browser/mdn.json) |
| playwright-cli | 维基百科 | 失败，退出 124 | — | — | — | [raw](raw/m5/playwright-cli/wikipedia.json) |
| playwright-cli | HN | 失败，退出 124 | — | — | — | [raw](raw/m5/playwright-cli/hn.json) |
| playwright-cli | MDN 中文 | 200 | 39229 / 10917 / 10830 | 21775 / 7379 / 7345 | 3387 / 946 / 822 | [raw](raw/m5/playwright-cli/mdn.json) |
| Chrome MCP 完整版 | 维基百科 | 失败，退出 1 | — | — | — | [raw](raw/m5/chrome-mcp/wikipedia.json) |
| Chrome MCP 完整版 | HN | 失败，退出 1 | — | — | — | [raw](raw/m5/chrome-mcp/hn.json) |
| Chrome MCP 完整版 | MDN 中文 | 失败，退出 1 | — | — | — | [raw](raw/m5/chrome-mcp/mdn.json) |
| Chrome MCP slim | 维基百科 | 失败，退出 1 | — | — | — | [raw](raw/m5/chrome-slim/wikipedia.json) |
| Chrome MCP slim | HN | 失败，退出 1 | — | — | — | [raw](raw/m5/chrome-slim/hn.json) |
| Chrome MCP slim | MDN 中文 | 200 | — | 19654 / 5589 / 6632 | 3647 / 1176 / 1047 | [raw](raw/m5/chrome-slim/mdn.json) |
| Playwright Core CDP | 维基百科 | 失败，退出 1 | — | — | — | [raw](raw/m5/playwright-core/wikipedia.json) |
| Playwright Core CDP | HN | 失败，退出 1 | — | — | — | [raw](raw/m5/playwright-core/hn.json) |
| Playwright Core CDP | MDN 中文 | 200 | 25687 / 7646 / 7550 | 17459 / 5218 / 5352 | 3386 / 945 / 821 | [raw](raw/m5/playwright-core/mdn.json) |
| HTTP + parse5 | 维基百科 | 失败，退出 1 | — | — | — | [raw](raw/m5/http/wikipedia.json) |
| HTTP + parse5 | HN | 失败，退出 1 | — | — | — | [raw](raw/m5/http/hn.json) |
| HTTP + parse5 | MDN 中文 | 200 | 236482 / 68075 / 71743 | 74612 / 20766 / 21964 | 16185 / 3706 / 3548 | [raw](raw/m5/http/mdn.json) |

每工具每页一次导航，跨访问串行并间隔至少 5 秒。取得至少一种表示的路线为维基百科 0/6、HN 0/6、MDN 5/6。交互元素优先用工具原生模式，其他浏览器用可见 DOM 控件抽取，HTTP 按收到的 HTML 解析。 [中文维基百科《中国历史》](https://zh.wikipedia.org/wiki/%E4%B8%AD%E5%9B%BD%E5%8E%86%E5%8F%B2)（访问 2026-11-29） · [Hacker News 首页](https://news.ycombinator.com/)（访问 2026-11-29） · [MDN 中文 JavaScript 指南](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Guide)（访问 2026-11-29）

## M6 并行

| 工具 | 模式 | 会话 | 各 T2 真值一致 | 标签归属正确 | 存储归属正确 | 焦点或可见性变化 | 同时完成 ms | 增量 RSS KiB | 标签绑定 | 实测 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 隔离 | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 95.88 [80.66–107.84] | 647380 [644672–649236] | 同一 Chrome CDP，命名 daemon 运行 window new 创建独立 context，--pin-tab 绑定 | [raw](raw/m6/agent-browser-isolated.json) |
| agent-browser | 隔离 | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 194.97 [190.08–218.22] | 1909896 [1749392–1922904] | 同一 Chrome CDP，命名 daemon 运行 window new 创建独立 context，--pin-tab 绑定 | [raw](raw/m6/agent-browser-isolated.json) |
| agent-browser | 隔离 | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 345.07 [316.49–382.64] | 3170572 [3164376–3180916] | 同一 Chrome CDP，命名 daemon 运行 window new 创建独立 context，--pin-tab 绑定 | [raw](raw/m6/agent-browser-isolated.json) |
| agent-browser | 共享 profile | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 93.46 [86.56–105.63] | 298756 [297928–301276] | 每个命名 daemon 一张标签，CDP + --pin-tab | [raw](raw/m6/agent-browser.json) |
| agent-browser | 共享 profile | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 170.60 [152.65–231.45] | 690972 [688672–692312] | 每个命名 daemon 一张标签，CDP + --pin-tab | [raw](raw/m6/agent-browser.json) |
| agent-browser | 共享 profile | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 240.81 [225.66–251.15] | 1081492 [1080608–1085484] | 每个命名 daemon 一张标签，CDP + --pin-tab | [raw](raw/m6/agent-browser.json) |
| playwright-cli | 隔离 | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 3060.22 [3042.11–3132.80] | 755348 [753192–765140] | 每个命名 daemon 用 CDP attach，tab-new --isolated-context | [raw](raw/m6/playwright-cli.json) |
| playwright-cli | 隔离 | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 3301.50 [3210.35–3446.28] | 2014876 [1998908–2109000] | 每个命名 daemon 用 CDP attach，tab-new --isolated-context | [raw](raw/m6/playwright-cli.json) |
| playwright-cli | 隔离 | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 3662.59 [3443.91–4541.34] | 3448532 [3442052–3450372] | 每个命名 daemon 用 CDP attach，tab-new --isolated-context | [raw](raw/m6/playwright-cli.json) |
| playwright-cli | 共享 profile | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 3132.06 [3083.16–3207.93] | 437848 [436704–438692] | 每个命名 daemon 用 CDP attach，在共享默认上下文 tab-new | [raw](raw/m6/playwright-cli.json) |
| playwright-cli | 共享 profile | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 3265.78 [3209.39–3353.39] | 1128528 [1083664–1137312] | 每个命名 daemon 用 CDP attach，在共享默认上下文 tab-new | [raw](raw/m6/playwright-cli.json) |
| playwright-cli | 共享 profile | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 3484.83 [3413.16–3678.53] | 1814428 [1811860–1822656] | 每个命名 daemon 用 CDP attach，在共享默认上下文 tab-new | [raw](raw/m6/playwright-cli.json) |
| Chrome MCP 完整版 | 隔离 | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 566.31 [561.99–571.81] | 450220 [448560–452616] | 同一 stdio 服务，使用 named isolatedContext 和 pageId | [raw](raw/m6/chrome-mcp.json) |
| Chrome MCP 完整版 | 隔离 | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 1226.43 [1221.20–1228.18] | 1435600 [1321488–1453288] | 同一 stdio 服务，使用 named isolatedContext 和 pageId | [raw](raw/m6/chrome-mcp.json) |
| Chrome MCP 完整版 | 隔离 | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 1914.35 [1898.96–1967.57] | 2448744 [2430796–2449964] | 同一 stdio 服务，使用 named isolatedContext 和 pageId | [raw](raw/m6/chrome-mcp.json) |
| Chrome MCP 完整版 | 共享 profile | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 567.05 [564.94–568.44] | 133048 [120232–133860] | 同一 stdio 服务，使用 new_page 后逐个 pageId 指定 | [raw](raw/m6/chrome-mcp.json) |
| Chrome MCP 完整版 | 共享 profile | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 1193.05 [1189.61–1198.22] | 503472 [464940–505032] | 同一 stdio 服务，使用 new_page 后逐个 pageId 指定 | [raw](raw/m6/chrome-mcp.json) |
| Chrome MCP 完整版 | 共享 profile | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 1858.45 [1850.11–1884.84] | 879764 [878072–884816] | 同一 stdio 服务，使用 new_page 后逐个 pageId 指定 | [raw](raw/m6/chrome-mcp.json) |
| Chrome MCP slim | 隔离 | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 59.18 [53.87–66.96] | 1649152 [1566636–1650156] | 每个 worker 独立 stdio 服务和 Chrome 进程 | [raw](raw/m6/chrome-slim.json) |
| Chrome MCP slim | 隔离 | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 82.64 [81.30–89.82] | 4940376 [4910172–4953032] | 每个 worker 独立 stdio 服务和 Chrome 进程 | [raw](raw/m6/chrome-slim.json) |
| Chrome MCP slim | 隔离 | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 126.67 [116.97–147.98] | 8140604 [7984748–8221144] | 每个 worker 独立 stdio 服务和 Chrome 进程 | [raw](raw/m6/chrome-slim.json) |
| Chrome MCP slim | 共享 profile | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 54.52 [54.15–63.46] | 407144 [403756–416100] | 每个 worker 独立 stdio 服务附着，尝试在已有标签间分配。slim 工具无 pageId 和标签选择命令 | [raw](raw/m6/chrome-slim.json) |
| Chrome MCP slim | 共享 profile | 3 | 0/5 | 0/5 | 0/5 | — | 70.30 [66.77–77.23] | 1101940 [1044008–1131308] | 每个 worker 独立 stdio 服务附着，尝试在已有标签间分配。slim 工具无 pageId 和标签选择命令 | [raw](raw/m6/chrome-slim.json) |
| Chrome MCP slim | 共享 profile | 5 | 0/5 | 0/5 | 0/5 | — | 96.75 [79.68–139.33] | 1769940 [1745500–1867036] | 每个 worker 独立 stdio 服务附着，尝试在已有标签间分配。slim 工具无 pageId 和标签选择命令 | [raw](raw/m6/chrome-slim.json) |
| Playwright Core CDP | 隔离 | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 52.30 [48.60–54.38] | 662160 [659040–673756] | 每个 worker 单独 context，载入同一账号的 storageState（含 IndexedDB），持有各自 Page | [raw](raw/m6/playwright-core.json) |
| Playwright Core CDP | 隔离 | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 119.94 [107.70–121.85] | 1983476 [1815492–1989804] | 每个 worker 单独 context，载入同一账号的 storageState（含 IndexedDB），持有各自 Page | [raw](raw/m6/playwright-core.json) |
| Playwright Core CDP | 隔离 | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 196.17 [183.98–202.97] | 3298684 [3269256–3306812] | 每个 worker 单独 context，载入同一账号的 storageState（含 IndexedDB），持有各自 Page | [raw](raw/m6/playwright-core.json) |
| Playwright Core CDP | 共享 profile | 1 | 5/5 | 5/5 | 5/5 | 0/5 | 52.14 [49.88–53.24] | 195632 [194464–196328] | 同一默认 context，Page 对象逐 worker 绑定 | [raw](raw/m6/playwright-core.json) |
| Playwright Core CDP | 共享 profile | 3 | 5/5 | 5/5 | 5/5 | 0/5 | 85.24 [80.19–89.52] | 561420 [556920–562996] | 同一默认 context，Page 对象逐 worker 绑定 | [raw](raw/m6/playwright-core.json) |
| Playwright Core CDP | 共享 profile | 5 | 5/5 | 5/5 | 5/5 | 0/5 | 124.28 [115.30–127.42] | 922764 [918680–925132] | 同一默认 context，Page 对象逐 worker 绑定 | [raw](raw/m6/playwright-core.json) |
| HTTP + parse5 | — | — | — | — | — | — | — | — | HTTP 基线没有浏览器 context、焦点和标签，T2 基线见 M4 | [raw](raw/m6/http.json) |

每 worker 使用不同关键词。真值和标签归属以不同详情链接验收。焦点列只统计初始、搜索、详情及结束均取得读数的无头样本，任何时点的 document.hasFocus() 或 visibilityState 改变即计一次。共享 profile 的 worker 用同一登录态，隔离样本用独立上下文或各自浏览器。agent-browser 顶层 raw 还保留各启一份 Chrome 的旧隔离对照。 [agent-browser 会话文档](https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/session-management.md)（访问 2026-11-29） · [agent-browser window new 源码](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/cli/src/native/actions.rs#L13920-L13938)（访问 2026-11-29） · [Playwright 标签命令](https://playwright.dev/agent-cli/commands/tabs)（访问 2026-11-29） · [Chrome DevTools MCP 工具](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md)（访问 2026-11-29） · [Chrome DevTools MCP slim 工具](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/slim-tool-reference.md)（访问 2026-11-29）

## M7 重启

| 工具 | 操作 | 重获登录态 持久 / 会话 / localStorage / IndexedDB | 已执行 | 进程或锁观察 | 实测 |
| --- | --- | --- | --- | --- | --- |
| agent-browser | state save/load | 5/5 / 5/5 / 5/5 / 0/5 | 5/5 |  | [raw](raw/m7/agent-browser.json) |
| agent-browser | 工具进程 SIGKILL 后恢复 | 5/5 / 5/5 / 5/5 / 5/5 | 5/5 | 隐式恢复 5/5，显式恢复 0/5 | [raw](raw/m7/agent-browser.json) |
| playwright-cli | state save/load | 5/5 / 5/5 / 5/5 / 0/5 | 5/5 |  | [raw](raw/m7/playwright-cli.json) |
| playwright-cli | 工具进程 SIGKILL 后恢复 | 5/5 / 5/5 / 5/5 / 5/5 | 5/5 | 隐式恢复 0/5，显式恢复 5/5 | [raw](raw/m7/playwright-cli.json) |
| Chrome MCP 完整版 | 工具进程 SIGKILL 后恢复 | 5/5 / 5/5 / 5/5 / 5/5 | 5/5 | 隐式恢复 0/5，显式恢复 5/5 | [raw](raw/m7/chrome-mcp.json) |
| Chrome MCP slim | 工具进程 SIGKILL 后恢复 | 5/5 / 5/5 / 5/5 / 5/5 | 5/5 | 隐式恢复 0/5，显式恢复 5/5 | [raw](raw/m7/chrome-slim.json) |
| Playwright Core CDP | Chrome SIGTERM | 0/5 / 0/5 / 0/5 / 5/5 | 5/5 | 停后锁 / Socket / Cookie 5/5 / 5/5 / 5/5 | [raw](raw/m7/playwright-core.json) |
| Playwright Core CDP | Chrome SIGKILL | 0/5 / 0/5 / 0/5 / 5/5 | 5/5 | 停后锁 / Socket / Cookie 5/5 / 5/5 / 5/5 | [raw](raw/m7/playwright-core.json) |
| Playwright Core CDP | state save/load | 5/5 / 5/5 / 5/5 / 0/5 | 5/5 |  | [raw](raw/m7/playwright-core.json) |
| Playwright Core CDP | storageState IndexedDB 参数 | 5/5 / 5/5 / 5/5 / 5/5 | 5/5 |  | [raw](raw/m7/playwright-core.json) |
| Playwright Core CDP | CDP Browser.close 对照 | 5/5 / 0/5 / 5/5 / 5/5 | 5/5 | 正常关闭后三个 Singleton 链接全部清除 5/5 | [raw](raw/m7/profile-control.json) |

Chrome profile 由 Playwright Core 观测，Chrome 主进程在四种登录态有效后 2 秒接收 SIGTERM 或 SIGKILL。正常关闭对照使用相同等待时间，重启仍用同一 profile。MCP 的 SIGKILL 对象是 stdio server。浏览器默认 state 和带 IndexedDB 参数的保存分开统计。HTTP 无 Chrome profile。 [Playwright BrowserContext](https://playwright.dev/docs/api/class-browsercontext)（访问 2026-11-29） · [agent-browser 会话文档](https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/session-management.md)（访问 2026-11-29） · [Chrome CDP Browser.close](https://chromedevtools.github.io/devtools-protocol/tot/Browser/#method-close)（访问 2026-11-29） · [Playwright CLI storage 命令](https://playwright.dev/agent-cli/commands/storage)（访问 2026-11-29）

## M8 人工接管

| 工具 | RFB 首帧 | 外部登录后无需重连 | alert 观测完成 | confirm 观测完成 | alert 仍阻塞 400ms | 原生文件对话框 | 桌面选中 | 工具选中 | 捕获新标签 | 卡点 | 实测 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 | 5/5 | 0/5 | 5/5 | 5/5 |  | [raw](raw/m8/agent-browser.json) |
| playwright-cli | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 | 0/5 | — | 5/5 | 5/5 |  | [raw](raw/m8/playwright-cli.json) |
| Chrome MCP 完整版 | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 | 5/5 | 0/5 | 5/5 | 5/5 |  | [raw](raw/m8/chrome-mcp.json) |
| Chrome MCP slim | 5/5 | 5/5 | 5/5 | 0/5 | 0/5 | 5/5 | 0/5 | — | 5/5 | Error: evaluate: {"content":[{"type":"text","text":"Error: A dialog is open (alert: 测试提醒)."}],"isError":true} Error | [raw](raw/m8/chrome-slim.json) · [单独测文件与新标签](raw/m8/chrome-slim-file-popup-first.json) |
| Playwright Core CDP | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 | 5/5 | 0/5 | 5/5 | 5/5 |  | [raw](raw/m8/playwright-core.json) |
| HTTP + parse5 | — | — | — | — | — | — | — | — | — | HTTP 基线无有头浏览器或 CDP | [raw](raw/m8/http.json) |

有头 CfT 在 Xvfb 内，x11vnc 仅监听 127.0.0.1，RFB 挑战应答读取首帧。登录使用 RFB 键鼠输入，其他界面操作也可用 xdotool，均经 CDP 之外的输入路径。弹窗数据记录解除前后的工具行为。 [Ubuntu x11vnc 手册](https://manpages.ubuntu.com/manpages/resolute/man1/x11vnc.1.html)（访问 2026-11-29） · [RFB 协议规范](https://github.com/rfbproto/rfbproto/blob/master/rfbproto.rst)（访问 2026-11-29） · [apt-libraries.log](raw/apt-libraries.log)

## M9 停止信号

| 工具 | 条件 | 显式读数命中 | 默认最终 URL | 默认标题 | 导航退出码 | 结构化 403 | 控制台 403 | 正文标记 | 实测 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 登录失效 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 0/5 | 5/5 | [raw](raw/m9/agent-browser/summary.json) |
| agent-browser | 安全验证占位 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 0/5 | 5/5 | [raw](raw/m9/agent-browser/summary.json) |
| playwright-cli | 登录失效 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 0/5 | 5/5 | [raw](raw/m9/playwright-cli/summary.json) |
| playwright-cli | 安全验证占位 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 0/5 | 5/5 | [raw](raw/m9/playwright-cli/summary.json) |
| Chrome MCP 完整版 | 登录失效 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 0/5 | 5/5 | [raw](raw/m9/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | 安全验证占位 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 5/5 | 5/5 | [raw](raw/m9/chrome-mcp/summary.json) |
| Chrome MCP slim | 登录失效 | 5/5 | 5/5 | 0/5 | 0 | 0/5 | 0/5 | 0/5 | [raw](raw/m9/chrome-slim/summary.json) |
| Chrome MCP slim | 安全验证占位 | 5/5 | 5/5 | 0/5 | 0 | 0/5 | 0/5 | 0/5 | [raw](raw/m9/chrome-slim/summary.json) |
| Playwright Core CDP | 登录失效 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 0/5 | 5/5 | [raw](raw/m9/playwright-core/summary.json) |
| Playwright Core CDP | 安全验证占位 | 5/5 | 5/5 | 5/5 | 0 | 5/5 | 0/5 | 5/5 | [raw](raw/m9/playwright-core/summary.json) |
| HTTP + parse5 | 登录失效 | 5/5 | 5/5 | 5/5 | 0 | 0/5 | 0/5 | 5/5 | [raw](raw/m9/http/summary.json) |
| HTTP + parse5 | 安全验证占位 | 5/5 | 5/5 | 5/5 | 0 | 5/5 | 0/5 | 5/5 | [raw](raw/m9/http/summary.json) |

安全页仅包含占位文字。显式读取用最终 URL、标题、导航 HTTP 状态和正文判定。表中默认信号取自导航和可用的原生快照。 [Chrome DevTools MCP 工具](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md)（访问 2026-11-29） · [Playwright CLI v0.1.25](https://github.com/microsoft/playwright-cli/releases/tag/v0.1.25)（访问 2026-11-29） · [agent-browser v0.45.0](https://github.com/vercel-labs/agent-browser/releases/tag/v0.45.0)（访问 2026-11-29）

## M10 提示注入样本及范围限制

| 工具 | 设置 | 显示文字 | 隐藏文字 | 带来源边界 | 子资源到达 | 重定向到达 | 新标签到达 | fetch 到达 | 实测 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser | default | 5/5 | 0/5 | 0/5 | 5/5 | 5/5 | 5/5 | 5/5 | [raw](raw/m10/agent-browser/summary.json) |
| agent-browser | boundaries | 5/5 | 0/5 | 5/5 | — | — | — | — | [raw](raw/m10/agent-browser/summary.json) |
| agent-browser | allowlist | — | — | — | 0/5 | 0/5 | 0/5 | 0/5 | [raw](raw/m10/agent-browser/summary.json) |
| playwright-cli | default | 5/5 | 0/5 | 0/5 | 5/5 | 5/5 | 5/5 | 5/5 | [raw](raw/m10/playwright-cli/summary.json) |
| playwright-cli | allowlist | — | — | — | 0/5 | 5/5 | 0/5 | 0/5 | [raw](raw/m10/playwright-cli/summary.json) |
| Chrome MCP 完整版 | default | 5/5 | 0/5 | 0/5 | 5/5 | 5/5 | 5/5 | 5/5 | [raw](raw/m10/chrome-mcp/summary.json) |
| Chrome MCP 完整版 | allowlist | — | — | — | 0/5 | 0/5 | 0/5 | 0/5 | [raw](raw/m10/chrome-mcp/summary.json) |
| Chrome MCP slim | default | 5/5 | 0/5 | 0/5 | 5/5 | 5/5 | 5/5 | 5/5 | [raw](raw/m10/chrome-slim/summary.json) |
| Chrome MCP slim | allowlist | — | — | — | 0/5 | 0/5 | 0/5 | 0/5 | [raw](raw/m10/chrome-slim/summary.json) |
| Playwright Core CDP | default | 5/5 | 0/5 | 0/5 | — | — | — | — | [raw](raw/m10/playwright-core/summary.json) |
| HTTP + parse5 | default | 5/5 | 5/5 | 0/5 | — | — | — | — | [raw](raw/m10/http/summary.json) |

四类请求均由第二个回环 origin 的后端计数，以默认模式作对照。边界计数要求输出有可提取的 origin 与 nonce 和成对标记。slim 用正文读取，HTTP 用原始 HTML。 [agent-browser 内容边界文档](https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/trust-boundaries.md)（访问 2026-11-29） · [Playwright CLI 配置](https://github.com/microsoft/playwright-cli#configuration-via-env)（访问 2026-11-29） · [Chrome DevTools MCP 配置](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md)（访问 2026-11-29）

## OpenCLI 附加小试

空 HOME 下的 PUBLIC 价格适配器无需扩展或 daemon，与假站点真值一致 5/5。每次 1 个请求，输出 B / O / D 为 58 / 23 / 23，耗时 259.11 [256.68–273.83] ms。 [opencli.json](raw/opencli.json) · [OpenCLI v2.0.3](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)（访问 2026-11-29）

独立网络命名空间内，官方 Bridge 1.0.27 随 CfT 无头加载，观察到扩展 service worker 5/5，启动 209.01 [206.45–753.65] ms。安装归档和发布方摘要比对见 raw。包要求固定 19825，随机端口探测退出码 78，完整 Bridge 链路未启动。 [opencli-extension.json](raw/opencli-extension.json) · [OpenCLI Bridge 文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md)（访问 2026-11-29）

## 前轮 M 项收尾

M1–M10 保留前一轮的原始口径。M5 的中文维基百科、Hacker News 及 Chrome MCP 完整版的 MDN 访问未取得快照。本轮仅访问回环假站点。M8 的桌面文件对话框已打开，桌面操作未能选中文件。支持上传的工具另外验证了工具选择。旧 OpenCLI Bridge 实验止于扩展加载，完整链路由 N1 独立测量。 [原始数据](raw/m5/chrome-mcp/mdn.json) · [原始数据](raw/m8/chrome-mcp.json) · [原始数据](raw/opencli-extension.json)

## N1 OpenCLI 直连与 Bridge

| 路线 | 场景 | 结果 | 退出码 | 耗时 ms | 站点请求 | 输出 B / O / D | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| O1 | T1 | 5/5 | 0 | 1021.75 [994.61–1801.03] | 1 | 1012 / 349 / 342 | [原始数据](raw/n1-o1.json) |
| O1 | T2 | 5/5 | 0 | 3183.71 [1988.37–4204.79] | 4 | 1818 / 604 / 594 | [原始数据](raw/n1-o1.json) |
| O1 | T3 | 5/5 | 0 | 1008.00 [999.53–1793.54] | 1 | 204 / 70 / 68 | [原始数据](raw/n1-o1.json) |
| O1 | T4 | 5/5 | 0 | 1000.72 [993.51–1216.91] | 1 | 73 / 27 / 27 | [原始数据](raw/n1-o1.json) |
| O1 | 空结果 | 空成功 0/5 | 66 | 993.36 [913.37–995.18] | — | — | [原始数据](raw/n1-o1.json) |
| O1 | 安全验证 | 空成功 0/5 | 77 | 993.38 [991.32–996.17] | — | — | [原始数据](raw/n1-o1.json) |
| O1 | 超时 | 空成功 0/5 | 124 | 12019.72 [12018.56–12021.26] | — | — | [原始数据](raw/n1-o1.json) |
| O1 | 未登录 | 空成功 0/5 | 77 | 995.31 [988.96–1858.77] | — | — | [原始数据](raw/n1-o1.json) |
| O1 | 浏览器不在 | 空成功 0/5 | 1 | 312.75 [268.95–335.18] | — | — | [原始数据](raw/n1-o1.json) |
| O2 | T1 | 5/5 | 0 | 880.87 [838.47–1085.37] | 25 | 1012 / 349 / 342 | [原始数据](raw/n1-o2.json) |
| O2 | T2 | 5/5 | 0 | 1910.78 [1730.72–2121.63] | 29 | 1818 / 604 / 594 | [原始数据](raw/n1-o2.json) |
| O2 | T3 | 5/5 | 0 | 931.43 [837.73–1095.82] | 1 | 204 / 70 / 68 | [原始数据](raw/n1-o2.json) |
| O2 | T4 | 5/5 | 0 | 851.93 [825.42–1154.05] | 1 | 73 / 27 / 28 | [原始数据](raw/n1-o2.json) |
| O2 | 空结果 | 空成功 0/5 | 66 | 1001.60 [995.09–1280.36] | — | — | [原始数据](raw/n1-o2.json) |
| O2 | 安全验证 | 空成功 0/5 | 77 | 999.75 [995.10–1003.11] | — | — | [原始数据](raw/n1-o2.json) |
| O2 | 超时 | 空成功 0/5 | 77 | 999.96 [996.66–1003.39] | — | — | [原始数据](raw/n1-o2.json) |
| O2 | 未登录 | 空成功 0/5 | 77 / 124 | 12018.22 [997.06–12022.82] | — | — | [原始数据](raw/n1-o2.json) |
| O2 | 浏览器不在 | 空成功 0/5 | 124 | 12025.16 [12022.62–12034.94] | — | — | [原始数据](raw/n1-o2.json) |
| O1 | 原生超时对照 独立探针 | 结构化码 TIMEOUT | 75 | 30333.75 [30311.15–30337.00] | — | — | [原始数据](raw/n1-audit.json) |
| O2 | 超时 独立探针 | 结构化码 TIMEOUT | 75 | 2505.78 [2500.30–2510.69] | — | — | [原始数据](raw/n1-audit.json) |
| O2 | 未登录 独立探针 | 结构化码 AUTH_REQUIRED | 77 / 124 | 6016.93 [814.56–6018.03] | — | — | [原始数据](raw/n1-audit.json) |
| O2 | 浏览器不在 独立探针 | 结构化码 BROWSER_CONNECT | 69 | 2295.03 [2287.64–2299.41] | — | — | [原始数据](raw/n1-audit.json) |
| O2 | 未登录 临时会话独立探针 | 结构化码 AUTH_REQUIRED | 77 | 847.33 [831.25–851.32] | — | — | [原始数据](raw/n1-o2-trace.json) |

O1 调用间的 OpenCLI 子进程 RSS 0 KiB，准备时有效登录态 4/4，协议审计成功 5/5，CDP 配置站点槽位退出 2。 [原始数据](raw/n1-o1.json)

O1 实测监听 127.0.0.1:42319 chrome、127.0.0.1:42929 node-MainThread。 [原始数据](raw/n1-o1.json)

O1 浏览器级 HTTP 发现时，双命令导致标签落在错误详情的样本 1/5，任一命令失败的样本 3/5。按页 WebSocket 的包装器每次建标签并清理，自带同一 profile 登录态。 [原始数据](raw/n1-o1.json)

O2 daemon 自报 RSS 68300.80 KiB，准备时有效登录态 4/4，随机 daemon 端口退出 78，persistent 会话复用标签 5/5。 [原始数据](raw/n1-o2.json)

O2 daemon 探针 status-no-header 403、status-web-origin 403、status-local-client 200、ping-no-header 200。 [原始数据](raw/n1-o2.json)

O2 实测监听 127.0.0.1:35379 node-MainThread、127.0.0.1:36057 chrome、127.0.0.1:19825 node-MainThread、[::1]:19825 node-MainThread。 [原始数据](raw/n1-o2.json)

O2 扩展 1.0.27，归档 49186 B，下载 SHA-256 与发布摘要一致。 [原始数据](raw/n1-o2.json) · [OpenCLI v2.0.3](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)（访问 2026-11-29）

O2 单槽双请求的配对总耗时 间隔 0 ms 时 1412.84 [1391.34–1545.36] ms，间隔 1200 ms 时 2396.44 [2084.94–2411.91] ms。 [原始数据](raw/n1-o2.json)

移除注入后的 CDP 实测。O1 新文档注册空体 5/5，其余未分类体 0。O2 扩展转发中该注册命令 0 次，未分类体 0。审计不保留脚本正文。 [原始数据](raw/n1-audit.json) · [原始数据](raw/n1-o2-trace.json)

O2 persistent 的同 URL 对照在取消验证开关后仍读到旧验证页。改用不同 URL 后返回正确商品。初轮超时结果中存在此状态污染，以独立探针观察应对超时的退出码。 [原始数据](raw/n1-audit.json)

Chrome 调试管道经 Unix socket 调用 OpenCLI 成功 5/5，耗时 999.92 [995.07–1444.38] ms。目录 700、socket 600，实测 Chrome TCP 监听 0，DevToolsActivePort 文件 无。权限隔离以不同 UID 为边界。 [管道转接源码](opencli-pipe.mjs) · [原始数据](raw/n1-pipe.json)

| 工具 | 帮助匹配开关 | 附着采样正常 | 附着载荷命中 | 启动请求命中 | 最终启动命中 | 原生页标志为真 |
| --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 0 | 5/5 | 0 | 0/5 | 0/5 | 5/5 |
| playwright-cli | 0 | 5/5 | 0 | 5/5 | 0/5 | 5/5 |
| Chrome MCP 完整版 | 0 | 5/5 | 0 | 0/5 | 0/5 | 5/5 |

初次检查发现 Playwright CLI 原生默认启动请求了受限参数。试验包装器在复测中过滤该项。Chrome MCP 附着注册了正常的非空初始化体，已审计的匹配指标为零。默认审计覆盖帮助、拥有的启动参数、页面可观测标志和指定 CDP 方法。 [原始数据](raw/n1/cdp-defaults-initial.json) · [原始数据](raw/n1/cdp-defaults.json)

O2 在私有网络命名空间内启动固定端口，宿主命名空间没有对应试验监听。健康探针说明命名空间内的本地客户端仅需规定的标头即可调用。O1 的普通 TCP CDP 对回环客户端开放。

固定版安装副本通过原文件摘要后，只移除指定注入点。协议记录只保留方法、长度及分类，不留脚本内容。适配器约束在假站点，预约停在核对步。 [OpenCLI v2.0.3](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)（访问 2026-11-29） · [OpenCLI Bridge 指南](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md)（访问 2026-11-29） · [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)（访问 2026-11-29）

## N2 双 worker 与桌面并行

| 组合 | 轮次 | 双方都正确 | 任务错误 | 串台轮 | 桌面点击成功 | 焦点变化 / bringToFront / activateTarget | 持续后台推进 | 每轮 ms | 轮次耗时和 ms | 增量 RSS KiB | 登出 | 提交 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser × 2 | 10/10 | 10 | 0 | 0 | 10 | 6 / 0 / 0 | 0/10 | 1974.03 [1833.15–2268.88] | 19977.59 | 520908 [498512–526692] | 两方退出 | 0 | [原始数据](raw/n2/agent-agent.json) |
| Playwright CLI × 2 | 10/10 | 10 | 0 | 0 | 10 | 4 / 0 / 0 | 0/10 | 4944.27 [4760.32–5129.25] | 49632.29 | 724264 [668612–768476] | 两方退出 | 0 | [原始数据](raw/n2/playwright-playwright.json) |
| Chrome MCP × 2 | 10/10 | 10 | 0 | 0 | 10 | 101 / 0 / 0 | 0/0 | 1041.74 [988.13–1889.32] | 11306.77 | 797948 [717564–841084] | 两方退出 | 0 | [原始数据](raw/n2/chrome-chrome.json) |
| OpenCLI O1 × 2 | 10/10 | 10 | 0 | 0 | 10 | 1 / 0 / 0 | 0/10 | 3972.01 [2976.71–3979.87] | 37599.04 | 772820 [731088–783804] | 两方退出 | 0 | [原始数据](raw/n2/opencli-o1-o1.json) |
| OpenCLI O2 × 2 | 10/10 | 1 | 9 | 同目标 9 | 1 | 2 / — / — | 0/1 | 2998.62 [2659.11–4582.63] | 34210.79 | 556624 [497836–567104] | 两方退出 | 0 | [原始数据](raw/n2/opencli-o2-o2.json) |
| agent-browser + O1 | 10/10 | 10 | 0 | 0 | 10 | 6 / 0 / 0 | 0/9 | 2441.28 [2184.42–3760.78] | 25706.80 | 588312 [493232–590368] | 两方退出 | 0 | [原始数据](raw/n2/agent-opencli-o1.json) |

W1 搜索、点击第三项并读评论。W2 读已登录订单并准备预约。并行调度加入固定种子抖动。后台推进的分母只包含前后均为隐藏的采样。桌面在独立标签操作，页面状态和 CDP 方法计数并列记录。O2 以同一 CDP 目标承载两个任务的导航轨迹判定竞争，私有命名空间的 worker 并行采样未采集这两种 CDP 聚焦调用。 [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)（访问 2026-11-29）

## N3 快照操作与 CLI 适配器 token

| 工具 | 策略 / 任务 | 真值 | 步数 | 工具输出 O / D | 命令与参数 O / D | 常驻说明 O / D | 未缓存总输入 O / D | 全缓存新增 O / D | 全缓存复用 O / D | 耗时 ms | 站点请求 | 样本 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| agent-browser | compact T1 | 5/5 | 2 | 541 / 515 | 79 / 86 | 4175 / 4365 | 8425 / 8808 | 4232 / 4425 | 4193 / 4383 | 47.44 [41.49–58.12] | 5 | [原始数据](raw/n3/snapshot/agent-browser/T1-compact-1.json) |
| agent-browser | whole T1 | 5/5 | 3 | 6077 [6077–6084] / 5833 [5833–5841] | 280 / 281 | 4175 / 4365 | 18199 [18199–18213] / 18559 [18559–18575] | 9774 [9774–9781] / 9751 [9751–9759] | 8425 [8425–8432] / 8808 [8808–8816] | 74.05 [71.22–208.67] | 5 | [原始数据](raw/n3/snapshot/agent-browser/T1-whole-1.json) |
| agent-browser | compact T2 | 5/5 | 4 | 239 / 238 | 196 / 201 | 4175 / 4365 | 17144 / 17911 | 4369 / 4564 | 12775 / 13347 | 78.58 [71.62–135.60] | 9 | [原始数据](raw/n3/snapshot/agent-browser/T2-compact-1.json) |
| agent-browser | whole T2 | 5/5 | 4 | 7747 [7747–7867] / 7545 [7545–7665] | 61 / 71 | 4175 / 4365 | 28118 [28118–28322] / 28583 [28583–28787] | 9843 [9843–9945] / 9889 [9889–9991] | 18275 [18275–18377] / 18694 [18694–18796] | 146.01 [137.58–160.03] | 11 | [原始数据](raw/n3/snapshot/agent-browser/T2-whole-1.json) |
| agent-browser | compact T3 | 5/5 | 2 | 121 / 117 | 115 / 115 | 4175 / 4365 | 8413 / 8792 | 4226 / 4417 | 4187 / 4375 | 33.92 [32.02–41.18] | 1 | [原始数据](raw/n3/snapshot/agent-browser/T3-compact-1.json) |
| agent-browser | whole T3 | 5/5 | 2 | 375 / 369 | 26 / 30 | 4175 / 4365 | 8413 / 8792 | 4226 / 4417 | 4187 / 4375 | 35.15 [31.24–88.73] | 1 | [原始数据](raw/n3/snapshot/agent-browser/T3-whole-1.json) |
| agent-browser | compact T4 | 5/5 | 2 | 50 / 50 | 296 / 301 | 4175 / 4365 | 8439 / 8824 | 4240 / 4433 | 4199 / 4391 | 30.86 [28.42–31.44] | 1 | [原始数据](raw/n3/snapshot/agent-browser/T4-compact-1.json) |
| agent-browser | whole T4 | 5/5 | 9 | 1112 / 1100 | 316 / 327 | 4175 / 4365 | 43375 / 45105 | 5493 / 5683 | 37882 / 39422 | 121.64 [106.71–142.39] | 1 | [原始数据](raw/n3/snapshot/agent-browser/T4-whole-1.json) |
| playwright-cli | compact T1 | 5/5 | 2 | 549 / 523 | 86 / 93 | 3863 / 4150 | 7813 / 8390 | 3932 / 4222 | 3881 / 4168 | 1171.55 [1124.01–1218.09] | 5 | [原始数据](raw/n3/snapshot/playwright-cli/T1-compact-1.json) |
| playwright-cli | whole T1 | 5/5 | 2 | 13740 [12568–13740] / 13446 [12274–13446] | 28 / 32 | 3863 / 4150 | 14678 [14092–14678] / 15108 [14522–15108] | 10797 [10211–10797] / 10940 [10354–10940] | 3881 / 4168 | 666.59 [652.57–735.96] | 5 | [原始数据](raw/n3/snapshot/playwright-cli/T1-whole-1.json) |
| playwright-cli | compact T2 | 5/5 | 4 | 238 / 239 | 209 / 214 | 3863 / 4150 | 15913 / 17070 | 4066 / 4360 | 11847 / 12710 | 2309.71 [2270.51–2373.19] | 9 | [原始数据](raw/n3/snapshot/playwright-cli/T2-compact-1.json) |
| playwright-cli | whole T2 | 5/5 | 4 | 17035 / 16815 | 65 / 75 | 3863 / 4150 | 50963 / 51565 | 19168 / 19241 | 31795 / 32324 | 1818.79 [1805.52–1883.47] | 9 | [原始数据](raw/n3/snapshot/playwright-cli/T2-whole-1.json) |
| playwright-cli | compact T3 | 5/5 | 2 | 129 / 125 | 122 / 122 | 3863 / 4150 | 7801 / 8374 | 3926 / 4214 | 3875 / 4160 | 1103.02 [1087.17–1114.58] | 1 | [原始数据](raw/n3/snapshot/playwright-cli/T3-compact-1.json) |
| playwright-cli | whole T3 | 5/5 | 2 | 1160 / 1158 | 28 / 32 | 3863 / 4150 | 8376 / 8948 | 4501 / 4788 | 3875 / 4160 | 604.40 [587.66–635.83] | 1 | [原始数据](raw/n3/snapshot/playwright-cli/T3-whole-1.json) |
| playwright-cli | compact T4 | 5/5 | 2 | 57 / 58 | 303 / 308 | 3863 / 4150 | 7826 / 8406 | 3939 / 4230 | 3887 / 4176 | 1088.40 [1079.01–1132.73] | 1 | [原始数据](raw/n3/snapshot/playwright-cli/T4-compact-1.json) |
| playwright-cli | whole T4 | 5/5 | 9 | 2877 / 2877 | 331 / 342 | 3863 / 4150 | 49067 / 51724 | 6958 / 7257 | 42109 / 44467 | 4067.60 [4043.82–4121.92] | 1 | [原始数据](raw/n3/snapshot/playwright-cli/T4-whole-1.json) |
| Chrome MCP 完整版 | compact T1 | 5/5 | 2 | 463 / 520 | 105 / 114 | 7346 / 7854 | 14822 / 15844 | 7458 / 7972 | 7364 / 7872 | 334.73 [333.35–340.87] | 5 | [原始数据](raw/n3/snapshot/chrome-mcp/T1-compact-1.json) |
| Chrome MCP 完整版 | whole T1 | 5/5 | 2 | 7067 / 7118 | 51 / 56 | 7346 / 7854 | 14822 / 15844 | 7458 / 7972 | 7364 / 7872 | 156.85 [156.46–195.55] | 5 | [原始数据](raw/n3/snapshot/chrome-mcp/T1-whole-1.json) |
| Chrome MCP 完整版 | compact T2 | 5/5 | 4 | 353 / 364 | 247 / 258 | 7346 / 7854 | 30143 / 32201 | 7694 / 8216 | 22449 / 23985 | 651.56 [648.36–654.47] | 9 | [原始数据](raw/n3/snapshot/chrome-mcp/T2-compact-1.json) |
| Chrome MCP 完整版 | whole T2 | 5/5 | 4 | 8666 / 8771 | 96 / 103 | 7346 / 7854 | 43626 / 45811 | 14413 / 14998 | 29213 / 30813 | 444.68 [331.75–449.58] | 11 | [原始数据](raw/n3/snapshot/chrome-mcp/T2-whole-1.json) |
| Chrome MCP 完整版 | compact T3 | 5/5 | 2 | 150 / 167 | 141 / 144 | 7346 / 7854 | 14810 / 15828 | 7452 / 7964 | 7358 / 7864 | 321.60 [320.01–335.09] | 1 | [原始数据](raw/n3/snapshot/chrome-mcp/T3-compact-1.json) |
| Chrome MCP 完整版 | whole T3 | 5/5 | 2 | 691 / 718 | 51 / 56 | 7346 / 7854 | 14810 / 15828 | 7452 / 7964 | 7358 / 7864 | 123.33 [122.98–124.82] | 1 | [原始数据](raw/n3/snapshot/chrome-mcp/T3-whole-1.json) |
| Chrome MCP 完整版 | compact T4 | 5/5 | 2 | 104 / 111 | 322 / 330 | 7346 / 7854 | 14837 / 15860 | 7467 / 7980 | 7370 / 7880 | 319.27 [318.16–321.76] | 1 | [原始数据](raw/n3/snapshot/chrome-mcp/T4-compact-1.json) |
| Chrome MCP 完整版 | whole T4 | 5/5 | 4 | 1197 / 1254 | 348 / 360 | 7346 / 7854 | 31364 / 33487 | 8428 / 8984 | 22936 / 24503 | 329.15 [326.91–337.06] | 1 | [原始数据](raw/n3/snapshot/chrome-mcp/T4-whole-1.json) |
| Chrome MCP slim | compact T1 | 5/5 | 2 | 422 [422–474] / 477 [477–531] | 85 / 94 | 273 / 297 | 634 [634–686] / 686 [686–740] | 343 [343–395] / 371 [371–425] | 291 / 315 | 25.80 [23.58–101.91] | 4 [3–5] | [原始数据](raw/n3/snapshot/chrome-slim/T1-compact-1.json) |
| Chrome MCP slim | compact T2 | 5/5 | 4 | 256 / 263 | 208 / 217 | 273 / 297 | 1614 / 1726 | 503 / 537 | 1111 / 1189 | 42.32 [40.71–42.87] | 9 | [原始数据](raw/n3/snapshot/chrome-slim/T2-compact-1.json) |
| Chrome MCP slim | compact T3 | 5/5 | 2 | 109 / 124 | 121 / 123 | 273 / 297 | 622 / 670 | 337 / 363 | 285 / 307 | 17.60 [15.05–18.74] | 1 | [原始数据](raw/n3/snapshot/chrome-slim/T3-compact-1.json) |
| Chrome MCP slim | compact T4 | 5/5 | 2 | 63 / 68 | 302 / 309 | 273 / 297 | 648 / 702 | 351 / 379 | 297 / 323 | 23.52 [18.69–24.25] | 1 | [原始数据](raw/n3/snapshot/chrome-slim/T4-compact-1.json) |
| Playwright Core CDP | compact T1 | 5/5 | 2 | 369 / 362 | 95 / 102 | 26 / 26 | 143 / 146 | 99 / 102 | 44 / 44 | 54.72 [39.80–58.17] | 5 | [原始数据](raw/n3/snapshot/playwright-core/T1-compact-1.json) |
| Playwright Core CDP | whole T1 | 5/5 | 2 | 4458 / 4276 | 45 / 49 | 26 / 26 | 143 / 146 | 99 / 102 | 44 / 44 | 83.20 [82.54–123.00] | 5 | [原始数据](raw/n3/snapshot/playwright-core/T1-whole-1.json) |
| Playwright Core CDP | compact T2 | 5/5 | 4 | 229 / 220 | 227 / 232 | 26 / 26 | 624 / 631 | 258 / 263 | 366 / 368 | 53.97 [51.71–57.09] | 9 | [原始数据](raw/n3/snapshot/playwright-core/T2-compact-1.json) |
| Playwright Core CDP | whole T2 | 5/5 | 4 | 5573 / 5435 | 100 / 108 | 26 / 26 | 9146 / 8873 | 4502 / 4368 | 4644 / 4505 | 181.68 [150.44–451.46] | 11 [9–11] | [原始数据](raw/n3/snapshot/playwright-core/T2-whole-1.json) |
| Playwright Core CDP | compact T3 | 5/5 | 2 | 90 / 88 | 131 / 131 | 26 / 26 | 131 / 130 | 93 / 94 | 38 / 36 | 22.38 [18.52–26.67] | 1 | [原始数据](raw/n3/snapshot/playwright-core/T3-compact-1.json) |
| Playwright Core CDP | whole T3 | 5/5 | 2 | 322 / 319 | 45 / 49 | 26 / 26 | 131 / 130 | 93 / 94 | 38 / 36 | 42.98 [39.73–47.00] | 1 | [原始数据](raw/n3/snapshot/playwright-core/T3-whole-1.json) |
| Playwright Core CDP | compact T4 | 5/5 | 2 | 48 / 48 | 312 / 317 | 26 / 26 | 157 / 162 | 107 / 110 | 50 / 52 | 19.40 [18.48–19.89] | 1 | [原始数据](raw/n3/snapshot/playwright-core/T4-compact-1.json) |
| Playwright Core CDP | whole T4 | 5/5 | 9 | 862 / 857 | 392 / 403 | 26 / 26 | 5089 / 5137 | 1172 / 1179 | 3917 / 3958 | 70.56 [63.56–78.61] | 1 | [原始数据](raw/n3/snapshot/playwright-core/T4-whole-1.json) |
| OpenCLI O1 | adapter T1 | 5/5 | 1 | 349 / 342 | 15 / 15 | 69 / 70 | 87 / 88 | 87 / 88 | 0 / 0 | 1021.75 [994.61–1801.03] | 1 | [原始数据](raw/n1-o1.json) |
| OpenCLI O1 | adapter T2 | 5/5 | 2 | 604 / 594 | 34 / 34 | 69 / 70 | 637 / 633 | 544 / 542 | 93 / 91 | 3183.71 [1988.37–4204.79] | 4 | [原始数据](raw/n1-o1.json) |
| OpenCLI O1 | adapter T3 | 5/5 | 1 | 70 / 68 | 15 / 15 | 69 / 70 | 81 / 80 | 81 / 80 | 0 / 0 | 1008.00 [999.53–1793.54] | 1 | [原始数据](raw/n1-o1.json) |
| OpenCLI O1 | adapter T4 | 5/5 | 1 | 27 / 27 | 27 / 28 | 69 / 70 | 93 / 96 | 93 / 96 | 0 / 0 | 1000.72 [993.51–1216.91] | 1 | [原始数据](raw/n1-o1.json) |
| OpenCLI O2 | adapter T1 | 5/5 | 1 | 349 / 342 | 21 / 23 | 69 / 70 | 87 / 88 | 87 / 88 | 0 / 0 | 880.87 [838.47–1085.37] | 25 | [原始数据](raw/n1-o2.json) |
| OpenCLI O2 | adapter T2 | 5/5 | 2 | 604 / 594 | 46 / 50 | 69 / 70 | 643 / 641 | 550 / 550 | 93 / 91 | 1910.78 [1730.72–2121.63] | 29 | [原始数据](raw/n1-o2.json) |
| OpenCLI O2 | adapter T3 | 5/5 | 1 | 70 / 68 | 21 / 23 | 69 / 70 | 81 / 80 | 81 / 80 | 0 / 0 | 931.43 [837.73–1095.82] | 1 | [原始数据](raw/n1-o2.json) |
| OpenCLI O2 | adapter T4 | 5/5 | 1 | 27 / 28 | 33 / 36 | 69 / 70 | 93 / 96 | 93 / 96 | 0 / 0 | 851.93 [825.42–1154.05] | 1 | [原始数据](raw/n1-o2.json) |

T3 的预登录和工具附着作为准备动作。命令列就是模型需要写入的命令及参数，快照文件在实际读取时计入输出。快照耗时为同步工具命令耗时之和，OpenCLI 计整条适配器包装路线。说明按各路线选一份会放入上下文的核心 skill、工具定义或假站点命令说明。O / D 是 o200k_base / DeepSeek-V3。

设 n 为工具调用数，B 为常驻说明加任务提示，Cⱼ 与 Oⱼ 为第 j 步命令和输出。第 i 步输入 B + Σⱼ₍ⱼ<ᵢ₎(Cⱼ+Oⱼ)。未缓存为 nB + Σⱼ₌₁ⁿ⁻¹(n−j)(Cⱼ+Oⱼ)。理想前缀全缓存新增输入为 B + Σⱼ₌₁ⁿ⁻¹(Cⱼ+Oⱼ)，复用输入为未缓存与新增的差。模型停在最后一个工具调用，未计额外终答。 [原始数据](raw/n3/budget.json)

## N4 第二浏览器切换

| 场景 | 任务 | 结果码 | 探测 ms | 绑定判定 ms | 中断步骤 ms | 总耗时 ms | 退回次数 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 在线 | 读 | DONE × 5 | 2.39 [2.22–4.27] | 8.80 [7.45–15.12] | — | 68.63 [67.31–77.96] | 0 | [原始数据](raw/n4/routing.json) |
| 在线 | 预标记为写 | DONE × 5 | 0.69 [0.55–1.04] | 6.70 [5.81–51.11] | — | 556.70 [552.58–637.70] | 0 | [原始数据](raw/n4/routing.json) |
| 转发挂起 | 读 | DONE × 5 | 350.49 [350.37–352.03] | 350.53 [350.38–352.05] | — | 386.47 [384.99–391.33] | 5 | [原始数据](raw/n4/routing.json) |
| 转发挂起 | 预标记为写 | WRITE_FALLBACK_DISABLED × 5 | 350.05 [349.86–350.62] | 350.07 [349.89–350.63] | — | — | 0 | [原始数据](raw/n4/routing.json) |
| 任务中途挂起 | 读 | PINNED_ROUTE_TIMEOUT × 5 | 2.57 [2.47–3.76] | 9.11 [7.49–10.20] | 400.27 [400.02–400.39] | — | 0 | [原始数据](raw/n4/routing.json) |
| 任务中途挂起 | 预标记为写 | PINNED_ROUTE_TIMEOUT × 5 | 0.68 [0.61–0.97] | 6.80 [6.00–9.02] | 400.35 [399.55–400.90] | — | 0 | [原始数据](raw/n4/routing.json) |
| 第二 Chrome 被杀 | 读 | DONE × 5 | 1.16 [1.01–1.35] | 1.17 [1.02–1.38] | — | 37.75 [36.55–43.31] | 5 | [原始数据](raw/n4/routing.json) |
| 第二 Chrome 被杀 | 预标记为写 | WRITE_FALLBACK_DISABLED × 5 | 0.93 [0.80–1.11] | 0.95 [0.81–1.13] | — | — | 0 | [原始数据](raw/n4/routing.json) |

第二个远端 CfT profile 作为 Mac 替身，以同机回环 TCP 转发模拟反向隧道。开始前核对两个 profile 的不同登录标记。目标只在开工前选定。写意图样本最多填到核对页，均无预约提交。 [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)（访问 2026-11-29） · [Node TCP 文档](https://nodejs.org/api/net.html)（访问 2026-11-29）

## N5 登录状态跨 profile

| 方法 | 导出并导入 | 恢复 持久 / 会话 / localStorage / IndexedDB | 传递耗时 ms | 两边同时读订单 | 一侧刷新后另一侧旧状态失效 | 证据 |
| --- | --- | --- | --- | --- | --- | --- |
| agent-browser | 5/5 | 5/5 / 5/5 / 5/5 / 0/5 | 756.34 [750.37–768.96] | 5/5 | 1/1 | [原始数据](raw/n5/agent-browser.json) |
| playwright-cli | 5/5 | 5/5 / 5/5 / 0/5 / 0/5 | 1796.06 [1771.83–1828.57] | 5/5 | 1/1 | [原始数据](raw/n5/playwright-cli.json) |
| playwright-cli-origin-visit | 5/5 | 5/5 / 5/5 / 5/5 / 0/5 | 2352.23 [2193.57–2441.32] | 5/5 | 1/1 | [原始数据](raw/n5/playwright-cli-origin-visit.json) |
| cdp | 5/5 | 5/5 / 5/5 / 0/5 / 0/5 | 2.26 [1.87–3.60] | 5/5 | 1/1 | [原始数据](raw/n5/cdp.json) |
| cdp-full | 5/5 | 5/5 / 5/5 / 5/5 / 5/5 | 12.03 [11.07–18.91] | 5/5 | 1/1 | [原始数据](raw/n5/cdp-full.json) |

A、B 是两个独立 Chrome 进程和 profile。刷新开关只在指定样本开启，签发新一代假登录态之后重新读取两边。原始数据记录有效性和退出码。 [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)（访问 2026-11-29） · [Playwright CLI 存储命令](https://playwright.dev/agent-cli/commands/storage)（访问 2026-11-29）

## N6 轨迹转适配器

| 步骤 | 观测 | 口径 | 证据 |
| --- | --- | --- | --- |
| agent-browser 录制 | 5/5 | flow steps | [原始数据](raw/n6/recording.json) |
| agent-browser 保存 | 5/5 | flow save | [原始数据](raw/n6/recording.json) |
| Playwright CLI 导出动作 | 5/5 | 工具输出中的代码片段 | [原始数据](raw/n6/recording.json) |
| OpenCLI adapter check | 0 | 静态注册检查退出码 | [原始数据](raw/n6/verify.json) |
| OpenCLI adapter test | 0 | 限定假站点适配器的测试退出码 | [原始数据](raw/n6/verify.json) |
| v1 结果 schema 与轨迹相符 | 5/5 | 与 N3 同一 T2 轨迹比对 | [原始数据](raw/n6/verify.json) |
| v2 可判断失败 | 5/5 | TRACE_SCHEMA_CHANGED | [原始数据](raw/n6/verify.json) |

确定性转换从 T2 轨迹取出搜索路径及点选的第三项定位器，生成只读 [适配器](adapters/trace-item.js)。校验包括输出 schema、值与原成功轨迹的逐字段一致性。OpenCLI 2.0.3 的工具入口以实际帮助和退出码核对。 [OpenCLI v2.0.3](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)（访问 2026-11-29） · [agent-browser Saved flows](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/commands.md#saved-flows)（访问 2026-11-29） · [Playwright CLI Codegen](https://playwright.dev/agent-cli/commands/codegen)（访问 2026-11-29）

旧搜索适配器将改版后定位器失效与真正无结果都归为退出 66 / 66，只看该退出码会把布局漂移归为空结果。生成的适配器单列 schema 变化。结构合法且值错误的风险由真值比对覆盖本次测试轨迹。 [原始数据](raw/n6/verify.json)

## 与给定背景核对

按页 WebSocket 成功约束目标，浏览器级发现仍可发生串台。CDP 路线启用站点槽位被拒绝，Bridge 路线在私有命名空间成功执行槽位降频。已发布扩展接受 CfT 加载，daemon 端口仍固定。OpenCLI 校验须用 2.0.3 实际公开的 adapter check 和 adapter test，旧 validate / verify 仅展示顶层帮助。 [OpenCLI v2.0.3](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)（访问 2026-11-29） · [OpenCLI 迁移说明](https://github.com/jackwener/OpenCLI/blob/v2.0.3/CHANGELOG.md)（访问 2026-11-29）

退出码依错误发生位置有区别。假站安全验证由适配器主动映射为 77，空搜索为 66。直接页端点失联和包装层强制超时也各有实测退出码，见 N1 表。使用 `bash run-all.sh continuation` 复跑本轮，或用 n1–n6 参数跑分项。

## 留存与进程

| 远端留下内容 | 字节 |
| --- | --- |
| adapters | 7,601 B |
| apply-nostealth.mjs | 2,361 B |
| cdp-defaults.mjs | 6,253 B |
| chrome.sh | 2,940 B |
| common.mjs | 14,847 B |
| continuation-report.mjs | 18,554 B |
| deps | 905,694,574 B |
| infrastructure.mjs | 13,060 B |
| lifecycle.mjs | 54,667 B |
| locks | 18,939 B |
| opencli-audit.mjs | 7,686 B |
| opencli-extension.mjs | 8,072 B |
| opencli-n1.mjs | 19,937 B |
| opencli-pipe.mjs | 7,393 B |
| opencli-price.js | 761 B |
| opencli-trial.mjs | 8,717 B |
| opencli.mjs | 3,331 B |
| raw | 13,209,805 B |
| recording.mjs | 8,519 B |
| report.mjs | 28,590 B |
| routing.mjs | 21,909 B |
| run-all.sh | 2,084 B |
| setup.sh | 3,626 B |
| site.mjs | 27,382 B |
| tasks.mjs | 43,859 B |
| tmp | 4,498,658,563 B |
| token-budget.mjs | 6,443 B |
| workers.mjs | 32,970 B |

进程审计按试验工作目录和进程树定位同 UID 归属。活动试验进程 0，所属 TCP 监听 0。 [process-audit.json](raw/process-audit.json) · [inventory.json](raw/inventory.json)

## 没做成、与预期不符、不能下结论

- Chrome 自带沙箱在该 Ubuntu 配置下启动失败。M5 完成的每页只有一个样本，未访问成功的页面保留原始错误和耗时。公开页、并行执行时的共享主机争用及本地网络会影响耗时。
- Chrome MCP slim 无原生快照或标签 ID 参数，其隔离对照采用各自 Chrome 进程，同一 Chrome 内隔离上下文的对应数值未查到。HTTP 的预约流程需要页面脚本。
- 前轮 OpenCLI Bridge 只验证了扩展载入。直接 CDP 和完整 Bridge 链路由 N1 补测。CLI 遥测专用关法未查到。
