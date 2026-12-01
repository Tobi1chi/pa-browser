# PA 浏览器与网站 CLI 全景

资料访问日统一为 **2026-11-29**。目标环境是 Ubuntu、DSH 主循环、用户真实登录态和低频任务。功能与云价格来自项目或厂商公开资料，第三方公开复现实验未用于填报。下列 GitHub Issue 是上游问题记录，厂商的性能或节省声明按厂商口径标记。GitHub Star 为访问时页面近似值。活跃度按「Star／默认分支最近可核提交／近 90 天正式发版数」列出，npm 项默认统计 2026-08-31 至 2026-11-29 UTC 的无后缀正式版本。云行的 SDK 版本和计数仅代表客户端。发布日期未另注年份时均为 2026 年。「识别」指公开的平台识别说明；浏览器明确显示的调试状态会单列。未登录、未执行浏览器或付费调用。

## 总表

### CLI、MCP、桥接与运行时

| 项目／官方来源 | 最新版本／发布日 | 许可 | 活跃度 | 真实登录态 | Linux 无头 | LLM 内循环 | 并行粒度／共享登录 | Token／快照 | 识别 | 安全公告／问题 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [agent-browser](https://github.com/vercel-labs/agent-browser) · [npm](https://registry.npmjs.org/agent-browser) | 0.45.0／11-25 | Apache-2.0 | 54.5k／[11-26](https://github.com/vercel-labs/agent-browser/commits)／20 | profile、state、Cookie 导入、CDP、auth vault | 是 | 命令无；chat 有且可不用 | session；共享 CDP 可 pin tab | AX refs；MCP core 33／all 161，分页 | Chrome 附着授权横幅；站点 未查到 | [#1530](https://github.com/vercel-labs/agent-browser/issues/1530)；[GHSA 页面](https://github.com/vercel-labs/agent-browser/security) |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) · [npm](https://registry.npmjs.org/@playwright%2fmcp) | 0.0.86／11-18 | Apache-2.0 | 40.3k／未查到／7 | profile、storage state、扩展、CDP | 是 | 无 | context／进程；可共用同一 context | AX 文本树；工具数随 caps 和 WebMCP | 未查到 | [CVE-2025-59288](https://msrc.microsoft.com/update-guide/vulnerability/CVE-2025-59288)（底层 Playwright 下载） |
| [Playwright CLI](https://github.com/microsoft/playwright-cli) · [npm](https://registry.npmjs.org/@playwright%2fcli) | 0.1.25／11-18 | Apache-2.0 | 15.5k／未查到／7 | state、持久 profile、扩展、CDP | 是，默认 | 无 | 命名 session；附着时共享底层状态 | YAML 路径、按需读；无固定 MCP schemas | 未查到 | 同上游 Playwright 公告 |
| [Playwright Extension／MCP Bridge](https://playwright.dev/mcp/configuration/browser-extension) | 扩展商店版本 未查到 | Playwright 源码仓 Apache-2.0 | 上游共享／[11-27](https://github.com/microsoft/playwright/commits)／未查到 | Chrome/Edge 已登录 profile 和 tab | 交互授权通常需界面；纯 headless 未查到 | 无 | session tab group 可分；同 profile 共用身份 | 沿用 CLI/MCP | 未查到 | 活体浏览器权限 |
| [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) · [npm](https://registry.npmjs.org/chrome-devtools-mcp) | 1.14.0／11-24 | Apache-2.0 | 59.7k／[11-27](https://github.com/ChromeDevTools/chrome-devtools-mcp/commits)／7 | 持久目录、URL/WS、144+ autoConnect | 是；交互附着需授权 | 无 | 页、独立进程/临时 profile | AX／UID；v1.14.0 文档列 63，含可选项 | Chrome 显示自动化横幅 | [安全政策](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/SECURITY.md) · [#3402](https://github.com/ChromeDevTools/chrome-devtools-mcp/issues/3402) |
| [WebMCP](https://developer.chrome.com/docs/ai/webmcp/updates) | Chrome 149 起 Origin Trial；11-26 文档记录 153 的 API 变化 | Web 规范；无独立产品许可 | 未查到／未查到／未查到 | 用访问页面的现有身份 | 随浏览器与 agent | 网页 API 无 | 网页/iframe schema；随原 context | 页面按需声明；工具数由网站定 | 未查到 | 早期预览；跨 iframe、工具变更与页面信任 |
| [browser-use Python／CLI](https://github.com/browser-use/browser-use) | [1.0.9／11-26](https://github.com/browser-use/browser-use/releases/tag/1.0.9) | MIT | 122k／未查到／未查到 | 本机登录、harness 连接、托管 profile | 是 | Agent 有；CLI/MCP 可直接驱动 | browser/session；同 Chrome 多页 | Python/薄 MCP；计量 未查到 | 未查到 | 1.0 有破坏性变更 |
| [Browser Harness](https://github.com/browser-use/browser-harness) | [0.1.15／11-25](https://github.com/browser-use/browser-harness/releases/tag/v0.1.15) | MIT | 19.3k／[11-26](https://github.com/browser-use/browser-harness/commits)／未查到 | 本机已登录 Chrome、单独 Chrome、CDP | 是；实时 UI 授权需界面 | 无 | 命名浏览器/daemon；共用 Chrome 的页共享登录 | Python helpers／计量 未查到 | Chrome 调试状态；站点 未查到 | 迁移至 browser-use CLI |
| [Stagehand SDK v3／v4](https://github.com/browserbase/stagehand) · [npm](https://registry.npmjs.org/@browserbasehq%2fstagehand) | 4.5.0／11-25；[v3 档案](https://github.com/browserbase/stagehand/blob/main/packages/docs/v3/references/stagehand.mdx) | MIT | 26.2k／[11-27](https://github.com/browserbase/stagehand/commits)／8 | local Chrome 配置、CDP 或 Browserbase Context | 是 | act/extract/observe 可推理，agent 有循环；普通 CDP 不需模型 | browser/context/page；取决于连接方式 | DOM／AX、缓存；无统一计量 | 未查到 | 主版本迁移 |
| [Browserbase Browse CLI](https://www.browserbase.com/browse-cli) · [npm](https://registry.npmjs.org/browse) | browse 0.12.0／11-19；[旧包](https://registry.npmjs.org/@browserbasehq%2fbrowse-cli) 0.6.1／06-03 | MIT（CLI 包） | Stagehand 同仓／11-27／7（browse） | 本地／Browserbase session，持久 context 走云产品 | 是 | 逐动作可由 DSH 发出；语义操作可调用模型 | CLI 会话；云端可独立建 session | 快照和本地输出；计量 未查到 | 未查到 | 旧 Browserbase MCP 已归档 |
| [Skyvern](https://github.com/Skyvern-AI/skyvern) | [1.0.58／11-15](https://github.com/Skyvern-AI/skyvern/releases/tag/v1.0.58) | AGPL-3.0 | 23.6k／未查到／未查到 | 持久浏览器会话、人工登录、凭证功能 | 是 | 工作流有；可用细粒度 MCP 调用 | browser/session，复用需管理并写 | 官方 MCP 75+，有截图和结构化操作 | 未查到 | 未查到 |
| [Nanobrowser](https://github.com/nanobrowser/nanobrowser) | [0.3.0／10-15](https://github.com/nanobrowser/nanobrowser/releases/tag/v0.3.0) | Apache-2.0 | 14.4k／未查到／未查到 | 扩展操作本机已登录 Chrome | 纯无头 未查到 | 有，规划／导航等子代理 | 扩展工作流／tab；共享 profile | 模型和页面输入依工作流；未查到 | 未查到 | 未查到 |
| [BrowserMCP](https://github.com/BrowserMCP/mcp) · [npm](https://registry.npmjs.org/@browsermcp%2fmcp) | MCP 2.5.0／11-12 | Apache-2.0 | 7.4k／未查到／6 | 扩展连接 Chrome | 有 headless Chromium smoke；日常授权 未查到 | 无 | 扩展连接及 tab；上限 未查到 | 快照＋MCP schemas；计量 未查到 | 未查到 | 扩展来源校验；版本匹配 |
| [mcp-chrome（hangwin）](https://github.com/hangwin/mcp-chrome) · [npm bridge](https://registry.npmjs.org/mcp-chrome-bridge) | [扩展 1.0.0／2025-12-29](https://github.com/hangwin/mcp-chrome/releases/tag/v1.0.0)；bridge 1.0.31／2025-12-30 | MIT | 12.6k／未查到／0（bridge） | 原生消息主机＋扩展，已有 profile | Linux 桥可用；纯无头 未查到 | 无外部主循环 | Chrome tab/window，同 profile 共享 | 操作工具表；实测 未查到 | 未查到 | 未查到 |
| [chrome-relay 示例](https://github.com/kiluazen/chrome-relay) | [无 GitHub Release](https://github.com/kiluazen/chrome-relay/releases) | MIT | 18／未查到／0 GitHub | 扩展复用 Chrome tab | 纯无头 未查到 | 无 | tab；共享原 profile | CLI 文本；计量 未查到 | 未查到 | 未查到 |
| [OpenClaw 浏览器](https://docs.openclaw.ai/browser) · [源码](https://github.com/openclaw/openclaw) · [npm](https://registry.npmjs.org/openclaw) | 2026.11.11／11-28 | MIT | 395k／[11-29](https://github.com/openclaw/openclaw/commits)／46 | managed profile、已登录扩展、Chrome MCP、CDP | managed 支持 | 主产品有；本地 browser CLI 可单独调 | profile/tab、节点；同 profile 共享 | refs/可读文本；未查到 | 未查到 | [GHSA-mr32-vwc2-5j6h](https://github.com/openclaw/openclaw/security/advisories/GHSA-mr32-vwc2-5j6h) · [GHSA-hcm3-8f6r-6xwg](https://github.com/openclaw/openclaw/security/advisories/GHSA-hcm3-8f6r-6xwg) |
| [Claude in Chrome](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome) | 未查到 | 专有服务／扩展 | 未查到／未查到／未查到 | 官方扩展使用已登录 tab | 纯无头 未查到 | 有，Claude | tab group；外部多 agent 契约 未查到 | 未查到 | 未查到 | 厂商提供授权和高风险操作控制 |
| [ChatGPT／Codex Chrome 扩展](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app) | 商店版本 未查到 | 专有服务／扩展 | 未查到／未查到／未查到 | 官方 Chrome 扩展借用当前 profile、登录和 tab | 纯无头 未查到 | Work/Codex 有 | 用户可选 tab；通用外部隔离 未查到 | 未查到 | 未查到 | 人工批准权限 |
| [dev-browser](https://github.com/SawyerHood/dev-browser) · [npm](https://registry.npmjs.org/dev-browser) | 1.0.0／11-03 | MIT | 6.8k／未查到／1 | 现有 Chrome/CDP、独立浏览器 | 是 | 无 | daemon、命名页和浏览器 | 5 个 MCP 入口；快照／代码结果 | 未查到 | 1.0 切换 Puppeteer runtime |
| [surf-cli](https://github.com/nicobailon/surf-cli) · [npm](https://registry.npmjs.org/surf-cli) | 2.26.0／11-06 | MIT | 707／未查到／11 | 扩展连接；项目区分可控 profile 的启动 | headed 路径可读；纯无头 未查到 | 无核心循环 | 标签页；并发隔离契约 未查到 | DOM/AX／流；计量 未查到 | 未查到 | 未查到 |
| [Vibium](https://github.com/VibiumDev/vibium) · [npm](https://registry.npmjs.org/vibium) | 26.11.16／11-17 UTC | Apache-2.0 | 3k／未查到／1 | 浏览器 session、Cookie／context API；日常登录借用 未查到 | 是 | 无核心循环 | browser/context/page | CLI、MCP；计量 未查到 | 未查到 | 未查到 |
| [Rodney](https://github.com/simonw/rodney) | [0.4.0／02-17](https://github.com/simonw/rodney/releases/tag/v0.4.0) | Apache-2.0 | 769／[03-12](https://github.com/simonw/rodney/commits)／0 GitHub | 管理自己的 Chrome；官方登录态导入流程 未查到 | 是，默认 | 无 | 本地／项目作用域、tab；同默认浏览器状态共享 | CLI 文本和图片；计量 未查到 | 未查到 | 未查到 |
| [bb-browser](https://github.com/epiral/bb-browser) · [npm](https://registry.npmjs.org/bb-browser) | 0.14.2／05-29 | MIT | 6.3k／[05-29](https://github.com/epiral/bb-browser/commits)／0 | 扩展／daemon 借用已登录 Chrome | 纯无头 未查到 | 无 | tab/session 接口；同 profile 共用身份 | AX refs／MCP；实测 未查到 | 未查到 | [隐私说明](https://github.com/epiral/bb-browser/blob/main/PRIVACY.md) |
| [web-access](https://github.com/eze-is/web-access) | [2.6.0／10-14](https://github.com/eze-is/web-access/releases/tag/v2.6.0) | 未查到 | 9.5k／未查到／未查到 | CDP，接已登录 Chrome 或独立浏览器 | 未查到 | Skill 交给宿主 | 多 tab、共享浏览器服务；身份随 profile | 读页及 CDP 文本；未查到 | 未查到 | v2.6 发布说明记录代理维护和并发误报修复 |
| [Lightpanda](https://github.com/lightpanda-io/browser) | [1.0.6／11-27](https://github.com/lightpanda-io/browser/releases/tag/1.0.6) | AGPL-3.0 | 42.7k／未查到／未查到 | CDP 可用子集；Chrome profile 复用 未查到 | 是 | 无 | 进程/CDP；与 Chrome 等价性 未查到 | 视客户端；官方 token 未查到 | 未查到 | CDP/DOM 兼容性依版本 |
| [Camoufox](https://github.com/daijro/camoufox) | — | — | — | — | — | — | — | — | 主打反检测，本项目不用 | — |
| [Patchright](https://github.com/Kaliiiiiiiiii-Vinyzu/patchright) | — | — | — | — | — | — | — | — | 主打反检测，本项目不用 | — |
| [chrome-remote-interface](https://github.com/cyrus-and/chrome-remote-interface) · [npm](https://registry.npmjs.org/chrome-remote-interface) | 0.34.0／02-09 | MIT | 4.6k／未查到／0 | 附着 CDP | 是，随 Chrome | 无 | raw target/session/context 自管 | 仅 CDP 数据；格式和摘要自管 | Chrome 调试状态；站点 未查到 | 与 CDP 协议版本配套 |
| [puppeteer-core](https://pptr.dev/api/puppeteer.puppeteer.connect) · [源码](https://github.com/puppeteer/puppeteer) · [npm](https://registry.npmjs.org/puppeteer-core) | 25.19.0／11-25 | Apache-2.0 | 95.9k／未查到／11 | `connect()` 现有 Chrome、自己的 profile、context Cookie | 是 | 无 | browser/context/page | 摘要由调用方决定 | Chrome 调试状态；站点 未查到 | 未查到 |
| [playwright-core](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp) · [源码](https://github.com/microsoft/playwright) · [npm](https://registry.npmjs.org/playwright-core) | 1.65.1／11-13 | Apache-2.0 | 101k／[11-27](https://github.com/microsoft/playwright/commits)／5 | CDP 默认 context、持久目录、state | 是 | 无 | browser/context/page | AX/DOM 由调用方选 | Chrome 调试状态；站点 未查到 | CDP 功能保真低于 Playwright 自身协议 · [CVE](https://msrc.microsoft.com/update-guide/vulnerability/CVE-2025-59288) |
| [BrowserMCP（jackwener）](https://github.com/jackwener/BrowserMCP) | [0.0.43／11-13](https://github.com/jackwener/BrowserMCP/releases/tag/v0.0.43) | Apache-2.0 | 177／未查到／未查到 | 本地 host＋Chrome 扩展 | 纯无头 未查到 | 无 | tab／JS workspace；共用真实身份 | MCP 工具和复用脚本；计量 未查到 | 未查到 | 未查到 |
| [旧 Browserbase MCP](https://github.com/browserbase/mcp-server-browserbase) | 2026-07-20 归档；最终版本 未查到 | Apache-2.0 | 3.4k／未查到／未查到 | 云端 Browserbase session | 云端是 | 薄 MCP；Stagehand 可用模型 | 云 session | 工具／计量 未查到 | 未查到 | 归档后无当前维护 |

### 网站变 CLI／内容读取

| 项目／官方来源 | 最新版本／发布日 | 许可 | 活跃度 | 真实登录态 | Linux 无头 | LLM 内循环 | 并行粒度／共享登录 | Token／快照 | 识别 | 安全公告／问题 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [OpenCLI](https://github.com/jackwener/opencli) · [npm](https://registry.npmjs.org/@jackwener%2fopencli) | 2.0.3／11-07；配套扩展 1.0.27 | Apache-2.0 | 31.4k／未查到／5 | extension＋daemon、直接 CDP；依 adapter | CDP 模式可 | 无；个别 adapter 转接 AI 网站 | profile/session/tab；同 profile 共用身份 | JSON、字段化输出；计量 未查到 | 存在反检测代码，需评估是否关闭 | [v2.0 兼容变化](https://github.com/jackwener/opencli/releases/tag/v2.0.0) |
| [bb-sites](https://github.com/epiral/bb-sites) | [无 GitHub Release](https://github.com/epiral/bb-sites/releases) | 未查到 | 637／未查到／0 GitHub | 沿用 bb-browser 已登录 Chrome | 随 bb-browser | 无 | 随 bb-browser | adapter 字段；计量 未查到 | 未查到 | 脚本更新及信任随适配器 |
| [xiaohongshu-cli（jackwener）](https://github.com/jackwener/xiaohongshu-cli) | [无 GitHub Release](https://github.com/jackwener/xiaohongshu-cli/releases)；包最新 未查到 | 未查到 | 2.8k／未查到／0 GitHub | 项目提供会话方式；是否保留完整 profile 未查到 | CLI 是 | 无 | 进程／同账号服务端行为 未查到 | 结构化 CLI；未查到 | 未查到 | 未查到 |
| [xhs-cli（jackwener）](https://github.com/jackwener/xhs-cli) | [无 GitHub Release](https://github.com/jackwener/xhs-cli/releases)；包最新 未查到 | Apache-2.0 | 706／未查到／0 GitHub | 项目提供登录及本机浏览器方式 | 维护者标注无头浏览器 | 无 | 进程／同账号并写 未查到 | CLI 内容；计量 未查到 | 未查到 | 未查到 |
| [bilibili-cli](https://github.com/public-clis/bilibili-cli) | [无 GitHub Release](https://github.com/public-clis/bilibili-cli/releases)；包最新 未查到 | Apache-2.0 | 1.2k／未查到／0 GitHub | README 提供二维码登录和本机 Cookie | CLI 是 | 无 | 进程／本机凭证；网站并发 未查到 | JSON／文本；计量 未查到 | 未查到 | 未查到 |
| [twitter-cli](https://github.com/public-clis/twitter-cli) | [0.9.0／11-28](https://github.com/public-clis/twitter-cli/releases/tag/v0.9.0) | Apache-2.0 | 3k／未查到／未查到 | 读取已登录浏览器 Cookie 或显式会话参数 | CLI 是 | 无 | 进程／同会话凭证，站点并发 未查到 | JSON／文本；计量 未查到 | 未查到 | 0.9.0 更新依赖修复 CVE-2026-33752 |
| [rdt-cli](https://github.com/public-clis/rdt-cli) | [无 GitHub Release](https://github.com/public-clis/rdt-cli/releases)；包最新 未查到 | [Apache-2.0](https://github.com/public-clis/rdt-cli) | 未查到／未查到／0 GitHub | 已登录浏览器 Cookie | CLI 是 | 无 | 本机凭证／进程 | 结构化输出；计量 未查到 | 未查到 | [默认 profile 导致登录失败报告](https://github.com/public-clis/rdt-cli/issues) |
| [xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp) | [2.7.6／11-25](https://github.com/xpzouying/xiaohongshu-mcp/releases/tag/v2.7.6) | Apache-2.0 | 17.4k／[11-10，提交页快照](https://github.com/xpzouying/xiaohongshu-mcp/commits)／未查到 | 本地手动登录、持久 Cookie | Linux／Docker，登录需可见界面 | 无 | MCP 服务/浏览器；同账号并行规则 未查到 | 结构化站点工具；计量 未查到 | README 有多端掉线说明，平台规则 未查到 | 项目记录 Web 端可能互踢 |
| [Agent-Reach](https://github.com/Panniantong/Agent-Reach) | [1.6.1／11-01](https://github.com/Panniantong/Agent-Reach/releases/tag/v1.6.1) | MIT | 116k／未查到／未查到 | 组件按站点用 Cookie、授权或公开入口 | CLI 是；组件有各自依赖 | 无主循环，依宿主和组件 | 组件／进程，账号策略各异 | 站点结果文本，依工具；未查到 | 未查到 | 第三方组件权限和版本需独立审核 |
| [RSSHub](https://github.com/DIYgod/RSSHub) · [npm](https://registry.npmjs.org/rsshub) | 2026.11.29-8783.gf37bdbf／11-29（npm） | AGPL-3.0 | 47.4k／[提交页](https://github.com/DIYgod/RSSHub/commits)／未查到（日期构建） | 部分 routes 支持凭证/Cookie；其它公开 | 是，服务 | 无 | route／服务，凭证粒度按配置 | RSS/Atom、字段文本；计量 未查到 | 站点细则 未查到 | [上游公告页](https://github.com/DIYgod/RSSHub/security/advisories) |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | [2026.11.23／11-23](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23) | 源码 Unlicense；打包依赖见 README | 211k／未查到／未查到 | Cookie 文件、`--cookies-from-browser` | 是 | 无 | 进程／下载条目，站点登录共享取决于凭证 | 元数据 JSON；计量 未查到 | 官方 FAQ 有会话和 IP 条件的站点个例 | [上游公告页](https://github.com/yt-dlp/yt-dlp/security/advisories) |
| [gallery-dl](https://github.com/mikf/gallery-dl) | [1.32.21／11-21](https://github.com/mikf/gallery-dl/releases/tag/v1.32.21) | GPL-2.0 | 20.7k／未查到／未查到 | 下载器按站点支持 Cookie 或 OAuth | 是 | 无 | 进程／extractor；共享登录随凭证 | 元数据 JSON；未查到 | 未查到 | [上游公告页](https://github.com/mikf/gallery-dl/security/advisories) |
| [MediaCrawler](https://github.com/NanmiCoder/MediaCrawler) · [LICENSE](https://github.com/NanmiCoder/MediaCrawler/blob/main/LICENSE) | [无 GitHub Release](https://github.com/NanmiCoder/MediaCrawler/releases) | 非商业学习使用许可证 1.1 | 71.9k／[11-26](https://github.com/NanmiCoder/MediaCrawler/commits)／0 GitHub | 仅列功能与许可 | — | — | — | — | — | 例行 PA 使用超出学习研究授权范围 |

### AI 浏览器

| 项目／官方来源 | 最新版本／发布日 | 许可 | 活跃度 | 真实登录态 | Linux 无头／外部控制 | LLM 内循环 | 并行粒度／共享登录 | Token／快照 | 识别 | 安全公告／问题 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [ChatGPT Atlas](https://help.openai.com/en/articles/20001371-chatgpt-atlas-retirement) | 已退役；最终版本 未查到 | 专有 | 未查到／未查到／退役后无更新 | 历史上自有 profile | 历史版 macOS；Linux 及外部 CLI/MCP/CDP 未查到 | 内置 ChatGPT | 外部契约 未查到 | 未查到 | 未查到 | 停止更新 |
| [Perplexity Comet](https://www.perplexity.ai/comet) | 未查到；[更新日志](https://www.perplexity.ai/changelog) | 专有 | 未查到／未查到／未查到 | 自有浏览器 profile | 官方 Mac/Windows/iOS/Android；Linux、通用外部 CLI/MCP/CDP 未查到 | 有 | 自有 tab；外部并发 未查到 | 未查到 | 未查到 | 未查到 |
| [Dia](https://www.diabrowser.com/changelog) | [Mac 1.58.0／11-19](https://www.diabrowser.com/changelog/mac)；[Windows 1.7.4／11-24](https://www.diabrowser.com/changelog/windows) | 专有 | 未查到／未查到／未查到 | 自有 profile，可导入部分浏览资料 | Mac/Windows；Linux、外部 CLI/MCP/CDP 未查到 | 有 | 自有 tab；外部并行 未查到 | 未查到 | 未查到 | 未查到 |
| [Opera Neon](https://www.opera.com/download) · [外部接口](https://github.com/operasoftware/opera-devtools-mcp) | 浏览器版本 未查到；[工具 0.8.1／10-01](https://registry.npmjs.org/opera-devtools-mcp) | 浏览器专有；工具库 Apache-2.0 | 未查到／未查到／7 npm 工具 | 运行中的 Neon profile 和 tab | 官方 Neon 下载为 Win/Mac；有 CLI、MCP server、CDP | Neon 有；外部基础动作可独立调 | tab/CDP；跨 agent 隔离 未查到 | Opera Compact 压缩；厂商数据见白皮书 | 未查到 | 外部接口权限可及浏览器数据 |
| [Edge Copilot Mode](https://support.microsoft.com/en-us/edge/copilot/browse-with-copilot) · [Edge 下载](https://www.microsoft.com/en-us/edge/download) | 以 Edge 和服务更新发布；独立版本 未查到 | 专有 | 未查到／未查到／未查到 | Edge profile | Edge 支持 Linux；Linux 的 Copilot Mode 未查到；CDP 能控网页，外部调用 Copilot 未查到 | 有 | Edge profile/tabs；Copilot 多 agent 未查到 | 未查到 | 未查到 | [服务隐私](https://support.microsoft.com/en-us/microsoft-copilot/privacy-faq-for-microsoft-copilot) |
| [Gemini in Chrome](https://support.google.com/chrome/answer/17140089) | 独立版本 未查到 | 专有 | 未查到／未查到／未查到 | Chrome profile／相应 Google 账号 | Chrome 支持 Linux；Gemini 官方列 Chromebook Plus/Mac/Windows；外部驱动 Gemini 未查到 | 有 | Chrome tab；Gemini 外部隔离 未查到 | 未查到 | 未查到 | 地区、帐号和系统限制 |
| [Fellou](https://fellou.ai/download) | 未查到 | 专有 | 未查到／未查到／未查到 | 自有浏览器，完整 profile 迁移 未查到 | 官方下载未查到 Linux；外部 CLI/MCP/CDP 未查到 | 有 | 厂商任务界面；外部隔离 未查到 | 未查到 | 未查到 | 未查到 |
| [Genspark AI Browser](https://www.genspark.ai/browser) | 未查到 | 专有 | 未查到／未查到／未查到 | 浏览器内登录；外部复用 未查到 | 浏览器页列 Mac/Windows；Linux 见 Super App，浏览器本身 Linux、外部接口 未查到 | 有 | 外部隔离 未查到 | 未查到 | 未查到 | 未查到 |
| [豆包浏览器插件](https://www.doubao.com/browser-extension/landing) | 未查到 | 专有 | 未查到／未查到／未查到 | 运行于宿主 Chrome；能否外部借用身份 未查到 | 有 Linux Chrome 宿主；官方插件无头和外部导航接口 未查到 | 有 | 宿主 tab；插件外部隔离 未查到 | 未查到 | 未查到 | 浏览器权限依扩展 |
| [夸克](https://www.quark.cn/documents/help/get-started) | [下载中心](https://www.quarkapp.cn/download.html)；独立统一版本 未查到 | 专有 | 未查到／未查到／未查到 | 本机 profile；官方迁移书签、历史、密码 | 官方系统列表无 Linux；外部 CLI/MCP/CDP 未查到 | 有 | 外部隔离 未查到 | 未查到 | 未查到 | 未查到 |
| [QQ 浏览器](https://browser.qq.com/) | 各端发版，统一日期 未查到 | 专有 | 未查到／未查到／未查到 | 本机 profile／腾讯帐号功能 | 官网列 Windows/Mac/移动端；Linux、外部 CLI/MCP/CDP 未查到 | AI 功能有；可编程循环 未查到 | 外部隔离 未查到 | 未查到 | 未查到 | 未查到 |

### 云浏览器

表中「云」表示可由 Ubuntu 客户端调用、浏览器运行于提供商环境。浏览地区、云存储地域、数据处理地域和目标站见到的公网 IP 是不同字段。若厂商未说明中国大陆出网和处理地，统一记 未查到。产品版本、价格和可用区域分别以链接所列层级为准。

| 项目／官方来源 | 最新版本／发布日 | 许可 | 活跃度 | 真实登录态 | Linux 无头 | LLM 内循环 | 并行粒度／共享登录 | Token／快照 | 识别 | 安全公告／问题 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [Browserbase](https://www.browserbase.com/pricing) · [SDK](https://registry.npmjs.org/@browserbasehq%2fsdk) | 服务滚动；SDK 2.29.0／11-19 | 托管服务；SDK Apache-2.0 | 未查到／未查到／11 SDK | Context 储存 Cookie/网页存储 | 云 | 浏览器无；Stagehand 可独立用模型 | 会话，Context 可复用；并写保证 未查到 | CDP／调用方快照 | 未查到 | 持久 Context 和录制需核对设置 |
| [Browser Use Cloud](https://browser-use.com/cloud-browser) | 服务滚动；固定版本 未查到 | 托管条款 | 未查到／未查到／未查到 | 托管 profile/云浏览会话 | 云 | CDP 无；Hosted Agent 可用模型 | session／profile；同 profile 并写 未查到 | CDP 由客户端处理；Agent 模型另计 | 未查到 | 企业保留期选项依合同 |
| [Steel](https://steel.dev/docs/self-hosting/steel-browser) · [仓库](https://github.com/steel-dev/steel-browser) | 自托管 [0.5.5-beta／10-31](https://github.com/steel-dev/steel-browser/releases/tag/v0.5.5-beta)；云滚动 | 自托管 Apache-2.0；云条款 | 8k／未查到／未查到 | 云 profile；自托管状态由实例管理 | 云／Linux 自托管 | CDP 无 | session；自托管上游配置单会话 | CDP、SDK；计量 未查到 | 未查到 | 本地与云 API 能力有差异 |
| [Anchor Browser](https://docs.anchorbrowser.io/essentials/authentication-and-identity) | 服务滚动；版本 未查到 | 托管条款 | 未查到／未查到／未查到 | 云 profile 保存浏览器状态 | 云 | CDP 无；可选任务/AI API | session，命名 profile；并写保证 未查到 | CDP／任务输出；未查到 | 未查到 | profile 数据与保留期按方案 |
| [Hyperbrowser](https://www.hyperbrowser.ai/browser-sessions) · [SDK](https://registry.npmjs.org/@hyperbrowser%2fsdk) | 服务滚动；SDK 1.5.7／11-25 | 托管条款；SDK MIT | 未查到／未查到／24 SDK | 云 profile 保存 Cookie/存储 | 云 | CDP 无；另有 Agent 产品 | 云 session＋profile；并写 未查到 | CDP／调用方；未查到 | 未查到 | 可选企业条款，公开数据落地承诺 未查到 |
| [Kernel](https://www.kernel.sh/browsers) · [SDK](https://registry.npmjs.org/@onkernel%2fsdk) | 服务滚动；SDK 0.155.0／11-25 | 云条款；SDK/镜像 Apache-2.0 | [镜像 1.2k](https://github.com/kernel/kernel-images)／未查到／58 SDK | 命名 profile、Managed Auth | 云；开源有镜像 | CDP/BiDi 无；认证可独立 | 浏览器/profile；并写 未查到 | 取决于 CDP 或外部 agent | 未查到 | 云托管凭证的授权范围需确认 |
| [Cloudflare Browser Run](https://developers.cloudflare.com/browser-run/) | [滚动更新](https://developers.cloudflare.com/changelog/product/browser-run/) | 托管服务；客户端分别授权 | 未查到／未查到／未查到 | 活跃会话复接；长期由应用另管，托管命名 profile 未查到 | 云 | Sessions 无；另有 AI 操作 | session，incognito context，tabs | CDP/HTTP；工具数随调用 | [Cloudflare 标作 bot 流量](https://developers.cloudflare.com/browser-run/faq/) | 录制可包含网络及页面数据 |
| [AWS AgentCore Browser](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/browser-using-tool.html) | [服务滚动](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/release-notes.html) | 托管条款 | 未查到／未查到／未查到 | Browser Profile 持久 Cookie/localStorage | 云 | Browser Tool 无；AgentCore 其他组件另算 | browser session/profile；并写保证 未查到 | CDP/客户端；未查到 | 未查到 | 权限和数据驻留取决于账号/区域配置 |
| [无影 AgentBay / AIBrowser](https://help.aliyun.com/zh/agentbay/support/agentbay-sdk-browser-use) | 服务滚动；未查到 | 托管条款，SDK 另计 | 未查到／未查到／未查到 | AgentBay Context 和浏览器持久化 | 云，有头/无头 | CDP 无；可选自然语言任务 | session/context；同步时机可设 | MCP/CDP；计量 未查到 | 未查到 | 账户欠费可限制功能；数据路径见区域和合同 |
| [E2B Desktop](https://github.com/e2b-dev/E2B) · [npm](https://registry.npmjs.org/@e2b%2fdesktop) | Desktop SDK 2.5.0／10-13 | SDK MIT；主仓 Apache-2.0；云条款 | 15.1k 主仓／未查到／2 SDK | 沙箱内浏览器登录；持久性取决于沙箱生命周期/快照 | 云端虚拟 Linux 桌面 | 无；可外接自有 agent | sandbox/桌面/各自 profile | 桌面帧／截图或自建浏览器接口 | 未查到 | 沙箱暂停与清除对状态的语义需核对 |

## CLI、MCP 与桥接逐项说明

### agent-browser v0.45.0

- **登录。** Auth vault 是本地命名的表单凭证库，文档说明用 AES-256-GCM 加密；`auth login` 填表。带 `--no-navigate` 时先检查当前页面 origin。state save/load 可移交 Cookie 和 localStorage；`--restore` 用稳定 session 自动保存恢复。持久化 state 可用配置密钥加密。 [认证参考](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/authentication.md)
- **Profile。** `--profile <路径>` 启动持久用户数据目录，保留 Cookie、IndexedDB、service worker 等；Chrome profile 名称模式复制本机 profile 到临时目录，属于快照。依赖原浏览器环境和 Chrome 加密限制，跨机器的 profile 移植结果 未查到。 [Sessions](https://agent-browser.dev/sessions) · [Chrome 136](https://developer.chrome.com/blog/remote-debugging-port)
- **附着和并发。** `--cdp` 接端口或远端 WebSocket；`--auto-connect` 发现本机 Chrome，144+ 用 `DevToolsActivePort`；约 20 秒等用户确认。独立 `--session` 默认分开浏览器状态。同一已登录 Chrome 的多个 session 应各绑定 `--pin-tab`，共享 Cookie 和站点存储；绑定页关闭会返回 `tab_gone`。无 pin 的默认活动页可能相撞。 [CDP 模式](https://agent-browser.dev/cdp-mode) · [#1530](https://github.com/vercel-labs/agent-browser/issues/1530)
- **生命周期和观测。** daemon 默认空闲 1 小时，`--idle-timeout`／`AGENT_BROWSER_IDLE_TIMEOUT_MS` 可设置，0 禁用。配置 schema 说明默认策略不会关有头或附着浏览器，显式值适用于所有浏览器。命令和 dashboard 输入会重置计时，单纯观看曾有空闲退出报告。dashboard 可看会话和 live view；stream 是 WebSocket viewport screencast，可回传输入。 [配置 schema](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/agent-browser.schema.json) · [Dashboard](https://agent-browser.dev/dashboard) · [Streaming](https://agent-browser.dev/streaming) · [#1617](https://github.com/vercel-labs/agent-browser/issues/1617)
- **安全开关。** `--allowed-domains` 约束受管新浏览器；文档列明与 `--cdp`、`--auto-connect`、已有 profile 和多种加载已有状态的模式不兼容。`--content-boundaries` 标记页面内容，`--action-policy` 提供动作策略，`--confirm-actions` 指定需确认类别，可用 `confirm/deny` 处理待确认动作，超时自动拒绝；`--confirm-interactive` 在非 TTY 下自动拒绝。 [安全文档](https://agent-browser.dev/security) · [信任边界](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/trust-boundaries.md)
- **模型和工具数。** 常规动作由 DSH 发出；`chat` 调用配置的 AI 模型并具有自己的浏览器工具循环，可以完全不用。v0.45.0 的 stdio MCP 默认 `core` **33** 个工具；`--tools all` **161** 个工具，源码为 156 个 `tool`＋5 个 `wait_tool` 构造。每页 64，读取首批不能得到全量。还可按 state、network、tabs、debug、react、mobile、webmcp 组合启用。 [版本源码的工具表及分页](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/cli/src/mcp.rs) · [模型配置](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/agent-browser.schema.json)
- **模型输入。** 文本 AX 快照给元素短引用 `@eN`，`snapshot -i` 聚焦交互元素，按需截图或读正文。项目的功能说明和不同版本 benchmark 不等价，未查到同站、同任务、同 DSH 模型的独立 token 实测。 [官方 Skill](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/SKILL.md)

### Playwright MCP

- 默认持久数据目录按 workspace 分开，`--user-data-dir` 可自选。相同目录不能同时被多个启动的 Chrome 写。 [浏览器配置](https://playwright.dev/mcp/configuration/browser-extension)
- `--isolated` 用内存 profile；`--storage-state` 初始化隔离状态。底层 state 支持 Cookie、localStorage，可保存 IndexedDB；sessionStorage 单独处理。 [MCP 参数](https://github.com/microsoft/playwright.dev/blob/main/mcp/configuration/options.mdx) · [认证文档](https://playwright.dev/docs/auth)
- `--extension` 使用现有 tabs，`--cdp-endpoint` 接现有 Chrome，另有显式共享 HTTP browser context。独立客户端可用不同 profile 或隔离 context。 [MCP README](https://github.com/microsoft/playwright-mcp#browser-profiles)
- 工具 schemas 依 capability 和页面工具变化，常规为 AX 树和 ref；可以选择 capability 或 snapshot 输出。官方强调持续保留页面上下文的人机编排；固定 token 数 未查到。 [MCP 简介](https://playwright.dev/mcp/introduction) · [配置](https://github.com/microsoft/playwright.dev/blob/main/mcp/configuration/options.mdx)

### Playwright CLI

- 默认是 headless、内存 profile。命名 `-s` 的会话各有浏览器、Cookie、存储和 tab；`open --persistent`／`--profile` 持久化，`state-save/state-load` 保存恢复。 [CLI 文档](https://playwright.dev/docs/getting-started-cli) · [sessions](https://github.com/microsoft/playwright.dev/blob/main/agent-cli/sessions.mdx)
- CLI 用 `attach --extension` 或 `attach --cdp=<url>`。MCP 使用 `--cdp-endpoint`、`--user-data-dir`、`--isolated` 和 `--storage-state`；CLI 可用对应配置字段或共享的 `PLAYWRIGHT_MCP_*` 环境变量，本机持久目录也可用 `--profile`。 [CLI Attach](https://playwright.dev/agent-cli/commands/attach) · [CLI 配置](https://playwright.dev/agent-cli/configuration)
- 厂商称 CLI 省 token 的依据为按需帮助、避开预载大量 MCP schema、把长 AX 快照写到 YAML 文件按需阅读，截图也可留文件。这里是设计机制，未找到 Microsoft 给出的同一任务定量比率。 [官方 CLI/MCP 对照](https://playwright.dev/docs/getting-started-cli)
- CLI 可列命名会话和查看 dashboard；同一被附着浏览器共享状态，按 tab 分工要避免交错操作同页。 [sessions 与 dashboard](https://github.com/microsoft/playwright.dev/blob/main/agent-cli/sessions.mdx)

### Playwright Extension／MCP Bridge

- Microsoft 维护的 Chrome/Edge 扩展，它把已有 tab、登录、Cookie 和已安装扩展交给获授权的 Playwright 客户端。 [官方桥接文档](https://playwright.dev/mcp/configuration/browser-extension)
- CLI、MCP 分别在 attach 或启动配置中选扩展；无需为 Chrome 增加启动式 CDP 开关。 [CLI Attach](https://playwright.dev/agent-cli/commands/attach) · [MCP 配置](https://playwright.dev/mcp/configuration/browser-extension)
- 扩展 tab group 用于界面组织，底层持久 profile 仍共享站点身份。并行同账号写操作的结果由站点决定。 [CLI 配置](https://playwright.dev/agent-cli/configuration)
- Chrome Web Store 扩展文档未提供通用 Linux 纯无头授权方案，Ubuntu 可按有头加虚拟显示的交互流程评估。 [扩展入口](https://playwright.dev/mcp/configuration/browser-extension)

### Chrome DevTools MCP

- 默认启动工具专用持久目录，也提供 `--isolated`、`--headless`、`--userDataDir`、远端 URL/WS。页面选择与多个进程或独立 profile 的隔离范围不同。 [配置参考](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md)
- Chrome 136+ 默认目录忽略远程调试 port/pipe 开关，自定义用户目录时可用；Chrome for Testing 保留原行为。 [Chrome 136 官方公告](https://developer.chrome.com/blog/remote-debugging-port)
- Chrome 144+ 在 `chrome://inspect/#remote-debugging` 启用，再由 `--autoConnect` 请求。Chrome 的官方表述是每次请求新调试会话均弹窗，持续连接期间显示自动化横幅；同连接操作复用该授权。 [Chrome 144 授权原文](https://developer.chrome.com/blog/chrome-devtools-mcp-debug-your-browser-session)
- AX 快照和 UID 支持操作。v1.14.0 的参考表合计列 63 个工具，含需开关开启的类别。Google 文档说明会收集使用统计，支持配置关闭。 [v1.14.0 工具参考](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/chrome-devtools-mcp-v1.14.0/docs/tool-reference.md) · [项目说明](https://github.com/ChromeDevTools/chrome-devtools-mcp)

### WebMCP

- 网站在页面中提供结构化工具和 schema，客户端通过浏览器发现并调用；浏览器内页面身份沿用原登录。 [Chrome 指南](https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/webmcp)
- Chrome 149 开放 Origin Trial；11-26 页面记录 Chrome 153 的 API 变化，包括跨 iframe 与异步注册。项目指南仍列为早期预览。 [Origin Trial](https://developer.chrome.com/blog/ai-webmcp-origin-trial) · [11-26 API 更新](https://developer.chrome.com/docs/ai/webmcp/updates)
- Playwright CLI/MCP 和 agent-browser 已文档化页面工具发现，覆盖范围取决于站点是否接入。 [Playwright CLI](https://playwright.dev/docs/getting-started-cli) · [agent-browser 更新日志](https://agent-browser.dev/changelog)
- 工具 schema、输出和副作用由网站决定。结构化一次调用可能减少多步页面操作，跨网站节省量 未查到。 [Playwright MCP 指南](https://github.com/microsoft/playwright/blob/main/docs/src/getting-started-mcp.md)

### browser-use Python／CLI

- Python 开源包的 1.0.9 Release 与云模型名分开。上游另有 Browser Use 2.0 Mini（预览）模型名，「2.0」作为当前 CLI 版本未查到。 [1.0.9 Release](https://github.com/browser-use/browser-use/releases/tag/1.0.9) · [官方 n8n 集成](https://github.com/browser-use/n8n-nodes-browser-use)
- Python Agent 支持 LLM 任务循环；CLI 在 1.0 系列改用 Browser Harness，DSH 可发命令或接 `--cli-mcp`。 [迁移文档](https://github.com/browser-use/browser-use/blob/main/MIGRATING.md) · [CLI 源码](https://github.com/browser-use/browser-use/blob/main/browser_use/cli.py)
- `browser-use login` 是项目提供的登录功能，现有 Chrome 连接或分离的无头实例也可由 harness 管理。 [Browser Harness](https://github.com/browser-use/browser-harness)
- 1.0 删除或改动了部分 0.x API。并行使用命名浏览器，真实账号是否容许并发仍由平台决定。 [迁移文档](https://github.com/browser-use/browser-use/blob/main/MIGRATING.md)

### Browser Harness

- Python helpers＋常驻 daemon，经 CDP 直接驱动浏览器，无内置 LLM 主循环。 [项目](https://github.com/browser-use/browser-harness)
- 优先让用户授权连接正在用的 Chrome。Linux 无显示环境可用单独无头路径，原 profile 的交互授权仍依 Chrome。 [安装与无显示说明](https://github.com/browser-use/browser-harness/blob/main/install.md)
- 可选择命名浏览器；同一 Chrome 中的 tab 共用登录身份，单独浏览器/配置目录可保留各自状态。 [项目](https://github.com/browser-use/browser-harness)
- 上游说明同一引擎已合进 browser-use CLI，后者加登录、stdio MCP 和 skill 安装。API 以所用包为准。 [上游说明](https://github.com/browser-use/browser-harness) · [发版](https://github.com/browser-use/browser-harness/releases)

### Stagehand SDK v3／v4

- v3 是独立一代 SDK，官方提供历史参考；npm latest 已到 4.5.0。v3 文档里 `act/observe/extract` 和 Browserbase session 与本地环境可配。 [v3 API](https://github.com/browserbase/stagehand/blob/main/packages/docs/v3/references/stagehand.mdx) · [npm](https://registry.npmjs.org/@browserbasehq%2fstagehand)
- 云端用 Browserbase session/Context，本地可用自己的 Chrome 配置或受支持 CDP；连接方式决定保留的状态和 tab 范围。 [Browserbase 更新日志](https://www.browserbase.com/changelog) · [Context](https://www.browserbase.com/templates/context)
- SDK 有自然语言能力及 agent 循环；按操作调用 SDK 或底层 CDP 可保留 DSH 主控。模型行为和费用随动作而变。 [项目](https://github.com/browserbase/stagehand) · [v3 API](https://github.com/browserbase/stagehand/blob/main/packages/docs/v3/references/stagehand.mdx)
- Stagehand 仓同时发布 Browse CLI。选 SDK 时固定主版本，云 session 持久化与 SDK 版本分别核查。 [项目发布页](https://github.com/browserbase/stagehand/releases)

### Browserbase Browse CLI

- 官方面向外部 agent 的 CLI，支持本地 Chrome 或云 Browserbase，可逐动作编排。 [官方产品页](https://www.browserbase.com/browse-cli)
- 本地和远端浏览器生命周期不同，真实云登录复用依 Browserbase Context 或持久 session。 [Context](https://www.browserbase.com/templates/context) · [Browserbase 更新日志](https://www.browserbase.com/changelog)
- npm 的当前 `browse` 与早期 scoped 包的发版不同。两者取各自 registry 时间；仓库 Star 是 Stagehand monorepo。 [browse registry](https://registry.npmjs.org/browse) · [scoped 包](https://registry.npmjs.org/@browserbasehq%2fbrowse-cli)
- 语义操作由 Stagehand 支持；命令粒度、快照和本地文件可供 DSH 自己消费。独立 token 比较 未查到。 [官方产品页](https://www.browserbase.com/browse-cli)

### Skyvern

- AGPL 源码可在 Linux 服务/Docker 运行，有 Browser Session 和持久工作流。 [项目](https://github.com/Skyvern-AI/skyvern)
- 正常登录、账号凭证功能和浏览会话由部署侧管理，独立浏览器会话是并行单位。 [官方文档](https://docs.skyvern.com/) · [项目](https://github.com/Skyvern-AI/skyvern)
- 工作流有内置视觉/LLM 决策。外部可调用浏览器动作或远端工作流，把不同粒度接入 DSH。 [MCP 入口](https://github.com/Skyvern-AI/skyvern/blob/main/integrations/mcp/README.md)
- 仓库 MCP 参考标为 75+ 个工具，包含截图、提取和工作流管理。模型输入成本等量对照 未查到。 [MCP 工具文档](https://github.com/Skyvern-AI/skyvern/blob/main/skyvern/cli/mcp_tools/README.md)

### Nanobrowser

- 一个直接运行在 Chrome 的 AI 扩展，操作已有登录的浏览器。 [项目](https://github.com/nanobrowser/nanobrowser)
- 项目给出 planner、navigator 等 agent 和模型设置，扩展工作流自行运行。 [项目](https://github.com/nanobrowser/nanobrowser)
- 普通 Linux Chrome 能承载扩展；该扩展的生产纯无头与 DSH 外部编排接口 未查到。 [安装与使用](https://github.com/nanobrowser/nanobrowser)
- 多 agent 指产品内角色。并行借同一账号的隔离上限和 token 计量 未查到。 [0.3.0 Release](https://github.com/nanobrowser/nanobrowser/releases/tag/v0.3.0)

### BrowserMCP（BrowserMCP/mcp）

- 官方扩展借用当前 Chrome，MCP server 和扩展通过本机桥连接。 [服务 README](https://github.com/BrowserMCP/mcp/blob/main/packages/mcp/README.md)
- 上游有在 headless Chromium 加载扩展的 smoke test；此测试用临时 profile。对真实用户 profile 的长期无头授权仍需测。 [项目](https://github.com/BrowserMCP/mcp)
- 同 Chrome 身份随 profile 共享，未查到 为并行独立 session 的可保证上限。MCP 只负责动作和观测，宿主负责决策。 [项目](https://github.com/BrowserMCP/mcp)
- 服务按扩展 origin 等连接设置工作，远端部署要核对桥和扩展是否支持所需拓扑。 [桥文档](https://github.com/BrowserMCP/mcp/blob/main/packages/mcp/README.md)

### mcp-chrome（hangwin）

- Chrome 扩展配原生消息 bridge，MCP 客户端连接工具服务，可读取当前浏览器和执行交互。 [项目](https://github.com/hangwin/mcp-chrome)
- 发版需分别看扩展和 npm bridge，最新发布在不同日期。 [扩展 Release](https://github.com/hangwin/mcp-chrome/releases) · [npm bridge](https://registry.npmjs.org/mcp-chrome-bridge)
- 网站登录留在浏览器，多 tab/window 共享同一 Chrome profile。实例隔离需另建 profile。 [项目](https://github.com/hangwin/mcp-chrome)
- Linux 有 bridge 安装路径，纯无头人工授权、实际工具计量与多 agent 同写契约 未查到。 [安装说明](https://github.com/hangwin/mcp-chrome)

### chrome-relay 一类

- kiluazen 的项目参考了「现有 Chrome＋扩展＋shell CLI」形态，网站状态留在 Chrome。 [chrome-relay](https://github.com/kiluazen/chrome-relay)
- 另有采用 native messaging 的 chrome-use 和有公共 relay 选项的 browser-relay；后者会改变控制消息经过的位置。 [chrome-use](https://github.com/yab/chrome-use) · [browser-relay](https://github.com/reliefeai/browser-relay)
- 还有给 agent-browser 提供本机 Chrome 转接的同类实现，项目的端口、用户授权和 tab ownership 各自独立。 [agent-chrome-relay](https://github.com/aindeev/agent-chrome-relay)
- 同 profile 共用身份，tab 是操作粒度。选定具体实现后再核查 Linux 纯无头、远端配对边界和日志字段。 [chrome-relay 项目](https://github.com/kiluazen/chrome-relay)

### OpenClaw 浏览器

- managed profile 是独立 Chrome/Chromium 用户目录，可本机无头；手动登录写进该目录。 [浏览器登录](https://docs.openclaw.ai/tools/browser-login)
- 已有会话可走 Chrome MCP existing-session、Chrome 扩展 relay、attach-only CDP 或远端节点，功能依驱动。 [profiles](https://docs.openclaw.ai/tools/browser/profiles) · [existing-session](https://docs.openclaw.ai/tools/browser/existing-session) · [扩展](https://docs.openclaw.ai/tools/chrome-extension)
- OpenClaw 本体有 agent 循环。browser CLI 能由外部单独发动作，多 profile/tab 管理。同 profile 标签共同使用登录。 [CLI](https://docs.openclaw.ai/cli/browser) · [远端拓扑](https://docs.openclaw.ai/tools/browser/remote)
- 官方公告记录历史 relay 授权和已开 tab 访问边界问题。2026.8.1 开始文档也列出在 Mac 导入允许站点的 Cookie 和同步到 managed profile 的能力。 [安全公告](https://github.com/openclaw/openclaw/security/advisories) · [2026.8.1](https://docs.openclaw.ai/releases/2026.8.1/browser-and-computer-use)

### Claude in Chrome

- 官方 Chrome 扩展读写用户授权标签页，可由侧栏、Claude Cowork 或 Claude Code 发起。 [官方入门](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome)
- 用现有浏览器 profile；官方支持按站点权限管理和需要人工处理的动作。 [官方入门](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome)
- Claude Code 的接入绑定 Claude 产品。开放给 DSH 的通用 CLI/MCP/CDP endpoint 及独立并发约定 未查到。 [官方入门](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome)
- 纯无头运行、工具 schema 数、同任务 token 对照 未查到。 [官方入门](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome)

### ChatGPT／Codex Chrome 扩展

- 官方帮助把扩展用于现有 Chrome profile、已打开 tab、登录会话和扩展，Work/Codex 可接入。 [OpenAI 帮助](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app)
- 扩展自身有 Chrome 权限批准流程，使用扩展可不安装 ChatGPT 桌面客户端。 [官方实操说明](https://developers.openai.com/training/walkthroughs/using-your-computer-and-browser) · [OpenAI 帮助](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app)
- 帮助页上的内置浏览器系统范围与 Linux 客户端预览能力分开看。纯无头接管、DSH 通用外部控制协议 未查到。 [桌面端帮助](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app) · [版本说明](https://help.openai.com/en/articles/6825453-how-do-i-use-chatgpt-with-browsing)
- 任务经 Work/Codex 自身运行。账号状态复用、审批次数与 tab 管理均以产品可用路径为准，独立 token 实测 未查到。 [OpenAI 帮助](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app)

### dev-browser

- v1.0 把 Puppeteer runtime 并入 dev-browser 命令，CLI/MCP 共用常驻 daemon。 [v1.0.0](https://github.com/SawyerHood/dev-browser/releases/tag/v1.0.0)
- 支持自建无头 Chrome 或附着现有 Chrome，附着实例归用户。 [项目说明](https://github.com/SawyerHood/dev-browser)
- 按命名浏览器和页组织，外部 agent 可执行代码操作页。复用登录的范围由所附 profile 决定。 [项目](https://github.com/SawyerHood/dev-browser)
- 五个 MCP 入口涵盖 run/pages/browsers/stop/help。工具少，实际输入长度由脚本、页面和输出决定。 [MCP 说明](https://github.com/SawyerHood/dev-browser)

### surf-cli

- CLI 经 Surf 扩展驱动 Chrome，可由外部 agent 发命令。 [项目](https://github.com/nicobailon/surf-cli)
- 项目提供已有浏览器连接和启动等待扩展上线的路径，每种启动方式的 profile 应分别确认。 [项目](https://github.com/nicobailon/surf-cli)
- 标签页和页面操作可由 DSH 编排；共享登录跟随原 Chrome。纯无头 Linux 持续运行 未查到。 [项目](https://github.com/nicobailon/surf-cli)
- 有结构化页面观测、录制和流相关操作，2.26.0 发布记录与 npm 可交叉验证。 [发版](https://github.com/nicobailon/surf-cli/releases/tag/v2.26.0) · [npm](https://registry.npmjs.org/surf-cli)

### Vibium

- 有 CLI、MCP、JS/Python 客户端和 Linux 包；主要用于浏览器操作及验证。 [项目](https://github.com/VibiumDev/vibium) · [Linux 发布说明](https://github.com/VibiumDev/vibium/blob/main/docs/updates/2025-12-31-python-client.md)
- 有浏览器和 context 级自动化接口，跨机器导入现有 Chrome 完整 profile 的保证 未查到。 [JS 指南](https://github.com/VibiumDev/vibium/blob/main/docs/tutorials/getting-started-js.md)
- 可以启动浏览器做自主控制，外部 agent 负责下达动作。录制文档还列出 Linux/Firefox 行为差异。 [录制指南](https://github.com/VibiumDev/vibium/blob/main/docs/how-to-guides/record-video.md)
- 发行版采用日期式版本，npm 的 UTC 发布时间为 11-17。固定工具数和 token 对照 未查到。 [npm](https://registry.npmjs.org/vibium)

### Rodney

- Simon Willison 维护的 Go CLI，底层 go-rod 使用 CDP。 [项目](https://github.com/simonw/rodney)
- 默认无头，可选可见窗口，提供访页、选择、文本读取和截图。外部 agent 调用命令即可。 [项目](https://github.com/simonw/rodney)
- 浏览器作用域可随命令环境或项目安排。共享默认实例时共用活动浏览状态。 [项目](https://github.com/simonw/rodney)
- v0.4.0 是 GitHub 最新 Release。已登录 Chrome 借用、跨进程账号隔离和 token 测量 未查到。 [发布页](https://github.com/simonw/rodney/releases)

### bb-browser

- CLI/MCP → 本机 daemon → Chrome 扩展，能借已登录 profile。 [项目](https://github.com/epiral/bb-browser) · [隐私说明](https://github.com/epiral/bb-browser/blob/main/PRIVACY.md)
- 提供 tab 操作、快照和站点命令。Chrome 内 tabs 可以区分操作，站点存储跟随共用 profile。 [项目](https://github.com/epiral/bb-browser)
- 项目另有远端桥和会话功能，部署时确认控制与画面会经过哪里。 [架构说明](https://github.com/epiral/bb-browser/blob/main/AGENTS.md)
- npm latest 0.14.2，近 90 天未见正式 npm 发版。纯无头扩展部署结果 未查到。 [npm](https://registry.npmjs.org/bb-browser)

### web-access

- eze-is 的浏览器访问 Skill 按任务选择公开搜索、读取和 CDP，面向外部 agent。 [项目](https://github.com/eze-is/web-access)
- 可接已登录的 Chrome 或独立浏览器，状态位置跟所选浏览器一致。 [上游 README](https://github.com/eze-is/web-access/blob/main/README.md)
- 提供并行分治和共用浏览器服务，需独立分配 tab 才能分清页面操作。 [项目](https://github.com/eze-is/web-access)
- 2.6.0 记录共享服务维护修复。仓库许可、Linux 长时运行和定量 token 未查到。 [2.6.0 Release](https://github.com/eze-is/web-access/releases/tag/v2.6.0)

### Lightpanda

- AGPL 的无头浏览器引擎，有 CDP 和 Linux 构建。 [项目](https://github.com/lightpanda-io/browser)
- 外部 Playwright/Puppeteer 类客户端可附着支持的 CDP 功能，页面兼容取决于实现。 [项目](https://github.com/lightpanda-io/browser)
- Chrome profile 与浏览器引擎是两个层，未查到 Lightpanda 能复用现成 Chrome profile 或完整 state 的保证。 [文档入口](https://github.com/lightpanda-io/browser)
- 1.0.6 于 11-27 发布。多任务可独立实例，页面能力和同账号行为需要目标站验证。 [发版](https://github.com/lightpanda-io/browser/releases/tag/1.0.6)

### CDP：chrome-remote-interface

- Node.js 的一对一 CDP 客户端，从运行浏览器的调试端口选 target。 [官方 README](https://github.com/cyrus-and/chrome-remote-interface/blob/master/README.md)
- 接已有浏览器后状态仍在原 profile；工具代码自己管理 context、target 和 attach 生命周期。 [CDP Target](https://chromedevtools.github.io/devtools-protocol/tot/Target/)
- 原始协议数据由 DSH 决定如何摘要，浏览器无头由 Chrome 决定。 [项目](https://github.com/cyrus-and/chrome-remote-interface)
- 版本与目标 Chrome 的协议覆盖要对齐。0.34.0 发布时间和活跃度见 registry。 [npm](https://registry.npmjs.org/chrome-remote-interface)

### CDP：puppeteer-core

- `connect` 接现有浏览器，core 不带默认浏览器下载。 [connect](https://pptr.dev/api/puppeteer.puppeteer.connect) · [安装](https://pptr.dev/guides/installation)
- 现有 browser/page 用其 profile；新 browser context 形成独立 Cookie/存储作用域。 [BrowserContext](https://pptr.dev/api/puppeteer.browsercontext)
- 多 agent 可用不同 context 或共用登录下分 tab；共用 tab 会争用导航和输入。 [BrowserContext](https://pptr.dev/api/puppeteer.browsercontext)
- 仅库的页面数据、截图或 AX 接口，MCP/tool schema 与 token 预算由 DSH 决定。 [API](https://pptr.dev/api) · [npm](https://registry.npmjs.org/puppeteer-core)

### CDP：playwright-core

- `chromium.connectOverCDP` 接 Chromium HTTP/WS 调试端点，可取默认 context 使用已有登录。 [API](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp)
- Playwright 官方说明 CDP 连接的功能保真度低于它自己的连接协议。浏览器启动、持久 profile 和新 context 分开管理。 [API](https://playwright.dev/docs/api/class-browsertype)
- context 可用 storage state 初始化，显式支持含 IndexedDB 的快照；共享同一 context 则同一账号。 [认证](https://playwright.dev/docs/auth) · [BrowserContext](https://playwright.dev/docs/api/class-browsercontext)
- DSH 调用层自定快照、脚本与文件输出。 [Playwright API](https://playwright.dev/docs/api/class-playwright)

### BrowserMCP（jackwener）

- 独立于同名 BrowserMCP/mcp 项目，通过本机 host 和扩展操作真实 Chrome。 [项目](https://github.com/jackwener/BrowserMCP)
- 有持久 JavaScript workspace 与站点 adapter，MCP 客户端可复用脚本。 [项目](https://github.com/jackwener/BrowserMCP)
- 用户保持 Chrome 在线并授权，真实身份留在其 profile。跨 Linux 无头和原生消息远程接法 未查到。 [设置说明](https://github.com/jackwener/BrowserMCP)
- 2026 下半年新增候选，0.0.43 发于 11-13，仓库 Star 177。 [发布](https://github.com/jackwener/BrowserMCP/releases/tag/v0.0.43)

### 旧 Browserbase MCP

- 旧项目包封装 Browserbase 会话和 Stagehand 的语义操作。 [仓库](https://github.com/browserbase/mcp-server-browserbase)
- 仓库显示 2026-07-20 归档。当前上游路线可另查 Browse CLI 和 Stagehand。 [归档页](https://github.com/browserbase/mcp-server-browserbase) · [Browse CLI](https://www.browserbase.com/browse-cli)
- 登录如果留在云端，持久化由 Browserbase Context 决定；隔离单位为浏览器会话。 [Context](https://www.browserbase.com/templates/context)
- 原项目有 MCP，以归档版本的工具列表和兼容性为准。当前生产维护、token 对照 未查到。 [项目](https://github.com/browserbase/mcp-server-browserbase)

## 网站 CLI 逐项说明

### OpenCLI v2.0.3

- **架构。** 常规路径是 CLI → 本地自动启动的 HTTP/WebSocket micro-daemon → Browser Bridge Chrome 扩展。浏览器在实际 Chrome 实例中，桌面包装器捆绑 CLI 运行时。公开 adapter 有纯 HTTP 或本地数据源路径。 [架构](https://github.com/jackwener/opencli/blob/main/docs/developer/architecture.md) · [桥接](https://github.com/jackwener/opencli/blob/main/docs/guide/browser-bridge.md) · [v2.0.3](https://github.com/jackwener/opencli/releases/tag/v2.0.3)
- **无头与远端。** 官方给 Linux 无头 Chrome 的直接 CDP 路径，通过 `OPENCLI_CDP_ENDPOINT` 配置；命令行通用 `--cdp` 未查到。扩展模式另有远程编排。v2 删除 Electron 桌面自动化，保留 Chrome CDP。 [CDP 文档](https://github.com/jackwener/opencli/blob/main/docs/advanced/cdp.md) · [远程编排](https://github.com/jackwener/opencli/blob/main/docs/guide/remote-orchestration.md) · [v2.0 Release](https://github.com/jackwener/opencli/releases/tag/v2.0.0)
- **站点与访问类型。** 官方目录列小红书、B 站、微博、知乎、京东（`jd`）、淘宝、12306、X（`twitter`）、豆瓣、微信公众号（`weixin`）、贴吧、小宇宙（`xiaoyuzhou`）等。小宇宙转录、下载入口依本地凭证。当前实际注册项以版本对应的 `opencli list` 为准。 [完整目录](https://opencli.info/docs/adapters/)
- **读写与并行。** adapter 声明 `access: 'read' | 'write'`。搜索、读取与发布、评论、关注、加购分别按命令核对。持久站点 session 有写租约，已占用可报 `SESSION_BUSY`。普通浏览器页可按命名 session/tab 分配。相同 Chrome profile 下 Cookie 共享。 [adapter 开发](https://github.com/jackwener/opencli/blob/main/docs/developer/ts-adapter.md) · [v2.0.3 错误源码](https://github.com/jackwener/opencli/blob/v2.0.3/src/errors.ts)
- **协议。** v2 默认 JSON 成功 `{ok:true,data:…}`，失败包含 `error.code` 等字段并返回非零，持续输出用 JSON Lines。退出码 0 成功、1 通用失败、2 参数、66 无数据、69 服务不可用、75 临时失败（含 session busy）、77 登录/权限、78 配置。 [v2.0 Release](https://github.com/jackwener/opencli/releases/tag/v2.0.0) · [v2.0.3 退出码](https://github.com/jackwener/opencli/blob/v2.0.3/src/errors.ts)
- **许可和遥测。** Apache-2.0。隐私声明说 Browser Bridge 扩展不发送分析或遥测。CLI 全部命令、站点、独立桌面包装器的遥测未查到等价承诺。存在反检测代码，需评估是否关闭。 [许可](https://github.com/jackwener/opencli/blob/main/LICENSE) · [扩展隐私声明](https://github.com/jackwener/opencli/blob/main/PRIVACY.md) · [CDP 文档](https://github.com/jackwener/opencli/blob/main/docs/advanced/cdp.md)

### bb-sites

- bb-browser 的站点脚本库，官方列 Reddit、X、GitHub 等。 [仓库](https://github.com/epiral/bb-sites)
- adapter 从已授权浏览器读站点，用户登录和浏览器生命周期由 bb-browser 管。 [bb-browser](https://github.com/epiral/bb-browser)
- CLI 调用结果随 adapter 组织，任务范围和脚本权限按命令审查。 [bb-sites](https://github.com/epiral/bb-sites)
- 无 GitHub 正式发版，独立许可与稳定 API 的公开承诺 未查到。 [发版](https://github.com/epiral/bb-sites/releases) · [仓库](https://github.com/epiral/bb-sites)

### xiaohongshu-cli（jackwener）

- 公开 CLI 提供搜索和阅读等站点动作，也列互动命令。 [项目 README](https://github.com/jackwener/xiaohongshu-cli/blob/main/README.md)
- 有账号相关操作，保留完整浏览器数据目录的通用能力 未查到。 [项目](https://github.com/jackwener/xiaohongshu-cli)
- 适合按显式命令调用，LLM 和动作批准由宿主架构决定。 [CLI 源码入口](https://github.com/jackwener/xiaohongshu-cli/blob/main/xhs_cli/cli.py)
- 与同作者 `xhs-cli` 是两个仓库。GitHub 发版、许可和定量实测以总表为准。 [项目发版](https://github.com/jackwener/xiaohongshu-cli/releases) · [xhs-cli](https://github.com/jackwener/xhs-cli)

### xhs-cli（jackwener）

- 官方说明为小红书无头浏览器 CLI，支持搜索、读笔记和浏览主页。 [项目说明](https://github.com/jackwener/xhs-cli/blob/main/README_EN.md)
- 也列点赞、收藏、评论和发布。站点写操作及会话权限应按命令辨认。 [Skill 清单](https://github.com/jackwener/xhs-cli/blob/main/SKILL.md)
- CLI 可由外部宿主调用；项目列有登录步骤，账号并行规则 未查到。 [项目](https://github.com/jackwener/xhs-cli)
- 源码 Apache-2.0，GitHub Releases 为空。 [许可](https://github.com/jackwener/xhs-cli/blob/main/LICENSE) · [发版](https://github.com/jackwener/xhs-cli/releases)

### bilibili-cli

- public-clis 仓库提供视频、用户、搜索、动态等 B 站 CLI。 [项目](https://github.com/public-clis/bilibili-cli)
- 官方 README 记录二维码登录、本机浏览器 Cookie 和账号相关命令。 [项目说明](https://github.com/public-clis/bilibili-cli)
- Linux 上按 Python CLI 执行，凭证模式和各端同时登录结果依目标站。 [项目元数据](https://github.com/public-clis/bilibili-cli/blob/main/pyproject.toml)
- 源码 Apache-2.0，GitHub 无 Release；包版本和 token 实测 未查到。 [仓库](https://github.com/public-clis/bilibili-cli) · [发版](https://github.com/public-clis/bilibili-cli/releases)

### twitter-cli

- public-clis 维护的 X 客户端可读时间线、书签和个人页，CLI 另列互动功能。 [项目](https://github.com/public-clis/twitter-cli)
- 项目支持已有 Cookie 认证；平台的多会话与撤销规则参见 [登录态路线](./login-routes.md)。 [项目](https://github.com/public-clis/twitter-cli)
- 可以请求 JSON/文本供 DSH 消费。任务和进程可独立，重复使用同账号凭证的站点结果 未查到。 [项目说明](https://github.com/public-clis/twitter-cli)
- 0.9.0 更新 curl_cffi 修复 CVE-2026-33752，发布说明还记录收紧本地缓存权限。 [0.9.0 Release](https://github.com/public-clis/twitter-cli/releases/tag/v0.9.0)

### rdt-cli

- public-clis 的 Reddit CLI，支持 feed、搜索、用户、帖子及投票/收藏/订阅。 [项目](https://github.com/public-clis/rdt-cli)
- 项目记录本机浏览器 Cookie 提取和本地凭证文件，Windows/Mac/Linux 的浏览器读取条件随本机环境。 [认证源码](https://github.com/public-clis/rdt-cli/blob/main/rdt_cli/auth.py)
- 同账号多进程共用凭证，独立身份的管理由调用者决定；CLI 不需要模型。 [项目](https://github.com/public-clis/rdt-cli)
- 官方 issue 有默认 profile 和 Cookie 名相关的登录失败反馈。 [项目 Issue](https://github.com/public-clis/rdt-cli/issues)

### xiaohongshu-mcp

- Go MCP 面向小红书，包含读取、搜索、评论与发布等工具。 [项目](https://github.com/xpzouying/xiaohongshu-mcp)
- 登录由用户完成并保留 Cookie，Linux 有发行二进制、容器选项。 [登录与部署](https://github.com/xpzouying/xiaohongshu-mcp)
- 项目维护者报告同时在另一个浏览器登录 Web 可能使原登录失效。这是项目经验，平台公开并发上限 未查到。 [维护者 FAQ](https://github.com/xpzouying/xiaohongshu-mcp)
- MCP 直接发站点动作，无内部 LLM。外部应分别对读和写控制授权。 [工具清单](https://github.com/xpzouying/xiaohongshu-mcp)

### Agent-Reach

- 一个 CLI 汇聚多站工具和检查项，覆盖 X、Reddit、B 站、YouTube、小红书等。 [项目](https://github.com/Panniantong/Agent-Reach)
- 登录、费用、账号资料和结果格式依子组件，例如 xiaohongshu-mcp 与 yt-dlp，不同站不是同一次浏览器授权。 [上游组件说明](https://github.com/Panniantong/Agent-Reach)
- 宿主 agent 负责选工具，组件各自决定 profile 或 Cookie 的使用。可只采用所需连接器。 [官方项目](https://github.com/Panniantong/Agent-Reach)
- 1.6.1 为当前 GitHub Release。组件级故障恢复和 token 的定量数据 未查到。 [1.6.1](https://github.com/Panniantong/Agent-Reach/releases/tag/v1.6.1)

### RSSHub

- Linux 可自托管，把提供支持的来源转成订阅 feed，适合低频读操作。 [项目](https://github.com/DIYgod/RSSHub) · [官方文档](https://docs.rsshub.app/)
- 有些 route 可公开读取，有些要求 Cookie、凭证或浏览器。按站核对，配置文件是状态边界。 [配置](https://github.com/DIYgod/RSSHub/blob/master/lib/config.ts)
- 以 route/进程管理并发，可输出结构化 feed；模型循环留在 DSH。 [项目文档](https://docs.rsshub.app/)
- AGPL-3.0，npm 和 GitHub 有发布时间不同的日期式构建。 [npm](https://registry.npmjs.org/rsshub) · [GitHub Release](https://github.com/DIYgod/RSSHub/releases)

### yt-dlp

- 下载、列信息及输出元数据，适合媒体型任务；支持 Linux 命令行。 [项目](https://github.com/yt-dlp/yt-dlp)
- `--cookies-from-browser` 读取受支持的本机浏览器，`--cookies` 用文件。站点会话寿命与导出机制详见 [登录态路线](./login-routes.md)。 [文件系统选项](https://github.com/yt-dlp/yt-dlp#filesystem-options)
- 同一 Cookie 文件可供多个进程读取。特定站点的身份、IP 和同时请求上限由站点决定。 [项目 FAQ](https://github.com/yt-dlp/yt-dlp/wiki/FAQ)
- 源码 Unlicense，二进制打包第三方组件许可另列。版本按 GitHub stable 标签。 [许可与依赖](https://github.com/yt-dlp/yt-dlp) · [2026.11.23](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23)

### gallery-dl

- 处理受支持图片站、图库和合集，命令行可读取元数据或下载。 [项目](https://github.com/mikf/gallery-dl)
- 认证由 extractor 决定，可用站点 Cookie 文件、浏览器 Cookie 或 OAuth。 [配置参考](https://github.com/mikf/gallery-dl/blob/master/docs/configuration.rst)
- 可以按任务起进程。共享账号使用同一个凭证来源，站点结果 未查到。 [项目](https://github.com/mikf/gallery-dl)
- 仓库为 GPL-2.0，v1.32.21 是 11-21 发行。 [发版](https://github.com/mikf/gallery-dl/releases/tag/v1.32.21)

### MediaCrawler

- **公开功能。** 小红书、抖音、快手、B 站、微博、百度贴吧和知乎的帖子、视频或评论抓取。 [官方仓库](https://github.com/NanmiCoder/MediaCrawler)
- **根目录许可。** 非商业学习使用许可证 1.1，使用范围限学习和研究，禁止大规模抓取或干扰站点，商业用途须书面同意。 [根目录 LICENSE](https://github.com/NanmiCoder/MediaCrawler/blob/main/LICENSE)
- **本用途。** 长期个人助理的例行资料获取超出已明示的学习研究范围；限于符合条款的非商业学习验证。 [根目录 LICENSE](https://github.com/NanmiCoder/MediaCrawler/blob/main/LICENSE)
- webui 目录另有许可证，根目录功能按根目录授权判断。 [webui LICENSE](https://github.com/NanmiCoder/MediaCrawler/blob/main/webui/LICENSE)

## AI 浏览器逐项说明

### ChatGPT Atlas

- 最初公开发行为 macOS 原生浏览器，有内置 ChatGPT 和该浏览器的本机数据。 [发布公告](https://openai.com/index/introducing-chatgpt-atlas/)
- 截至访问日，OpenAI 帮助中心已确认退役且停止更新，提供既有导出数据的处理说明。 [退役说明](https://help.openai.com/en/articles/20001371-chatgpt-atlas-retirement)
- Atlas 的 Linux 发行和外部 CLI/MCP/CDP 支持未查到官方公开契约。 [发布公告](https://openai.com/index/introducing-chatgpt-atlas/) · [退役说明](https://help.openai.com/en/articles/20001371-chatgpt-atlas-retirement)
- 现行 ChatGPT Chrome 扩展的 Chrome 会话接入由其自身文档描述，见前文。 [扩展帮助](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app)

### Perplexity Comet

- 官方下载覆盖 macOS、Windows、iOS、Android。Linux 版 未查到。 [官方产品页](https://www.perplexity.ai/comet)
- 自己的浏览器保存用户网页上下文，Personal Computer 路径可通过 Perplexity Mac 客户端控制 Comet。 [Personal Computer 发布](https://www.perplexity.ai/changelog/personal-computer-on-mac-launch-and-computer-updates---april-17-2026)
- 官方产品的控制入口依 Perplexity。可给 DSH 使用的外部 CLI、MCP server、CDP endpoint 未查到。 [官方设置](https://www.perplexity.ai/personal-computer-setup)
- 多 agent 隔离、当前各平台二进制统一版本和模型快照计量 未查到。 [更新日志](https://www.perplexity.ai/changelog)

### Dia

- 专有 Mac/Windows 浏览器，官方 Mac 日志列 1.58.0（11-19），Windows 列 1.7.4（11-24）。Linux 版 未查到。 [Mac 更新](https://www.diabrowser.com/changelog/mac) · [Windows 更新](https://www.diabrowser.com/changelog/windows)
- 有账号、浏览 tab 和内置 Chat，产品内工具可读授权内容。 [Dia 更新日志](https://www.diabrowser.com/changelog)
- 日志中出现的应用 MCP 集成属于 Dia 使用的工具，公开 DSH 驱动 Dia 浏览器的 CLI/MCP/CDP 未查到。 [工具路线图](https://www.diabrowser.com/release-notes/Tools)
- Windows 1.7.4 标为安全更新，详见官方所列变更。跨 agent token 和隔离契约 未查到。 [Windows 更新](https://www.diabrowser.com/changelog/windows)

### Opera Neon

- 官方下载区支持 Windows 与 macOS。Opera One 有自己的 Linux 下载。Neon Linux 版 未查到。 [Opera 下载](https://www.opera.com/download)
- 2026-08-14 官方宣布 Free plan 可让外部 agent 经 MCP server 或本机 CLI 开启浏览器操作。 [外部 agent 公告](https://blogs.opera.com/news/2026/08/your-ai-agents-can-use-opera-neon-free-of-charge/)
- `opera-browser-cli` 已移到 `opera-devtools-mcp`，支持浏览器连接的 WS endpoint。Neon 内置 agent 和可外部调用的导航等是独立入口。 [迁移](https://github.com/operasoftware/opera-browser-cli) · [当前仓库](https://github.com/operasoftware/opera-devtools-mcp)
- 厂商有 Opera Compact 压缩技术和自己的测量，未查到能直接套用到 DSH 的独立同任务 token 数。 [厂商白皮书](https://github.com/operasoftware/opera-browser-cli/blob/main/docs/opera-compact-whitepaper.md)

### Edge Copilot Mode

- Edge 浏览器本身有 Linux 版本。Copilot 的 Browse with Copilot 允许在 Edge 中执行点击、输入、导航。 [Edge 下载](https://www.microsoft.com/en-us/edge/download) · [Browse with Copilot](https://support.microsoft.com/en-us/edge/copilot/browse-with-copilot)
- Microsoft 的 Copilot 页面未明确承诺 Linux 无头使用这一功能。账号、租户、地区政策另有限制。 [Microsoft 帮助](https://support.microsoft.com/en-us/edge/copilot/using-microsoft-copilot-in-edge-at-work)
- Edge 页面可以经 DevTools Protocol 自动化。DSH 通过外部接口调用 Copilot Mode 的公开 SDK/CDP 方法 未查到。 [Edge DevTools Protocol](https://learn.microsoft.com/en-us/microsoft-edge/devtools/protocol/) · [Copilot 帮助](https://support.microsoft.com/en-us/edge/copilot/browse-with-copilot)
- 自带模型，附着普通 Edge 页的隔离按照 profile/tab。Copilot 独立工具 schemas 和多 agent 契约 未查到。 [Microsoft 帮助](https://support.microsoft.com/en-us/edge/copilot/browse-with-copilot)

### Gemini in Chrome

- Google 的 Gemini in Chrome 桌面要求为 Chromebook Plus、Mac 或 Windows。Chrome 运行于 Linux 时仍可用普通 CDP。 [Gemini 可用性](https://support.google.com/chrome/answer/17140089?hl=en-um) · [CDP](https://chromedevtools.github.io/devtools-protocol/)
- 官方另有地区、语言、账号等条件；Gemini 服务以产品资格为准。 [可用性](https://support.google.com/chrome/answer/17140089?hl=en-um)
- 用通用 CLI/MCP/CDP 驱动 Gemini in Chrome 助手的公开接口 未查到。外部 Chrome 控制接口可以操作普通网页。 [可用性](https://support.google.com/chrome/answer/17140089?hl=en-um) · [CDP](https://chromedevtools.github.io/devtools-protocol/)
- 自带模型和浏览器上下文，版本、模型 token 和多 agent 隔离 未查到。 [官方帮助](https://support.google.com/chrome/answer/17140089?hl=en-um)

### Fellou

- 产品主打浏览器内 agent 和任务自动化。 [厂商站](https://fellou.ai/download)
- 账号与浏览状态随 Fellou 客户端；完整 profile 外部复用的文档 未查到。 [厂商站](https://fellou.ai/download)
- 公开下载页面未查到 Linux 安装包；可给 DSH 的 CLI/MCP/CDP 未查到。 [下载](https://fellou.ai/download)
- 任务由产品内部 agent 运行，定价是厂商产品额度。公开工具数和快照测量 未查到。 [定价](https://fellou.ai/pricing)

### Genspark AI Browser

- 官方浏览器下载列 macOS 和 Windows。Genspark Super App 另有 Linux 客户端。 [浏览器](https://www.genspark.ai/browser) · [Super App](https://www.genspark.ai/helpcenter/super-app)
- 浏览器集成 Genspark 自己的 AI，并有本机模型相关产品说明。 [浏览器](https://www.genspark.ai/browser)
- 浏览器真实会话的外部 profile/CDP 共享、Linux 浏览器包 未查到。 [官方下载](https://www.genspark.ai/download)
- 面向 DSH 的浏览器 CLI/MCP 与外部并行契约 未查到。 [浏览器页](https://www.genspark.ai/browser)

### 豆包浏览器插件

- 官方提供 Chrome 扩展形态的浏览器 AI 助手，能承载用户交互。 [官方扩展](https://www.doubao.com/browser-extension/landing)
- 扩展运行于用户 Chrome；是否公开给其他 agent 借用标签和认证状态 未查到。 [扩展](https://www.doubao.com/browser-extension/landing)
- Linux 可有 Chrome 宿主，豆包扩展对 Linux 无头、外部浏览 CLI/MCP/CDP 的支持 未查到。 [官方扩展](https://www.doubao.com/browser-extension/landing)
- 豆包开放平台的 MCP 是开放平台应用/工具集成，外部控制浏览器须另有接口。 [开放平台](https://open.doubao.com/document)

### 夸克

- 官方手册列 Windows、macOS、iOS、iPadOS、Android、HarmonyOS。Linux 下载 未查到。 [产品手册](https://www.quark.cn/documents/help/get-started)
- 桌面迁移说明列历史、书签及已保存的密码；普通站点 Cookie 或完整 profile 共享 未查到。 [产品手册](https://www.quark.cn/documents/help/get-started)
- 产品整合浏览器、搜索、网盘和 AI 助手。 [官方站](https://so.quark.cn/)
- 外部 agent CLI/MCP/CDP、工具数、同时会话隔离 未查到。 [产品手册](https://www.quark.cn/documents/help/get-started)

### QQ 浏览器

- 官方下载覆盖移动系统、Windows、macOS，Linux 版 未查到。 [腾讯官网](https://browser.qq.com/)
- 账号和网页会话随该浏览器，官网描述 AI 功能。 [产品页](https://browser.qq.com/)
- 外部 agent 控制浏览器的 CLI/MCP/CDP 未查到。浏览器引擎相似性无法确认端点支持。 [产品页](https://browser.qq.com/)
- 并行会话和外部登录态导出协议、模型 token 和统一更新版本 未查到。 [产品页](https://browser.qq.com/)

## 云浏览器逐项说明

以下价格为公开美元报价，人民币积分产品另列。数据出境判断需要分别核对浏览器执行区域、云端 profile/录制/日志的保存区域、控制面的处理区域和目标站出口，单凭 SDK 区域不足以确定全部路径。

### Browserbase

- 用户可在会话登录并用 Context 保留 Cookie 与存储。持久状态在 Browserbase，含 IndexedDB；并行会话共享 Context 的写入一致性 未查到。 [Context 文档](https://docs.browserbase.com/platform/browser/core-features/contexts)
- 云会话可经 CDP 用 Playwright、Puppeteer 或 CLI，Browserbase 基础浏览器不依赖 LLM。 [产品价目／集成说明](https://www.browserbase.com/pricing)
- Free、$20/月、$99/月及企业版；公开表中 Developer/Startup 超额基础浏览器小时分别 $0.12/$0.10。企业列 private cloud 和 data residency。完整自托管能力 未查到。 [价格与企业方案](https://www.browserbase.com/pricing)
- 厂商有多区域基础设施并公开以新加坡为例。访问国内站点时中国大陆固定出口、状态存储全链路和所需数据出境条件 未查到。 [多区域说明](https://www.browserbase.com/blog/becoming-multi-region)

### Browser Use Cloud

- 云 Chromium 通过 CDP 控制，登录态可留在托管浏览器 profile。Browser Use Python/CLI 另可本机运行。 [CDP 与 profile 快速入门](https://docs.browser-use.com/cloud/browser/quickstart) · [本机项目](https://github.com/browser-use/browser-use)
- 明确区分浏览器 session 与 Hosted Agent；单独开浏览器由 DSH 决策，Agent 的模型另收费。 [开发者产品](https://browser-use.com/developers) · [价目](https://browser-use.com/pricing)
- 浏览器 $0.02/小时，流量按价目另计。云平台自托管 未查到，企业页面列 DPA 和零保留选项。 [定价](https://browser-use.com/pricing) · [企业数据条款](https://browser-use.com/enterprise)
- 云端登录状态、会话和网络会经过厂商。大陆计算/存储、固定出口 IP 及国内目标站的可达性 未查到。 [云产品](https://browser-use.com/cloud-browser)

### Steel

- Steel Browser 可 Apache-2.0 自托管，浏览器和网络留在自行选定的主机。厂商文档对照自托管与云的功能差别。 [自托管](https://steel.dev/docs/self-hosting/steel-browser) · [源码](https://github.com/steel-dev/steel-browser)
- Steel Cloud 提供 profile、浏览器 session；云 profile 留在厂商处。本地默认会话能力和云规模单列。 [本地/云对照](https://llms.steel.dev/articles/steel-local-vs-steel-cloud/)
- 浏览器小时 Launch $0.10、Scale $0.08，自托管软件无此计费，需自负主机运维。 [定价](https://steel.dev/pricing) · [计费说明](https://steel.dev/about)
- 自托管的目标站 egress 由自有部署决定；托管版中国大陆出口、profile/录制的实际处理地及数据出境边界 未查到。 [自托管说明](https://steel.dev/docs/self-hosting/steel-browser)

### Anchor Browser

- 用户认证状态可以保存成命名 Browser Profile，随后挂到新 session；云版本由 Anchor 托管。 [Profiles](https://docs.anchorbrowser.io/essentials/authentication-and-identity)
- 提供 CDP、会话 UI、任务 API。DSH 可接 CDP，AI 动作和任务执行按入口决定。 [会话 UI](https://docs.anchorbrowser.io/quickstart/embed-browser-in-your-product) · [任务 API](https://docs.anchorbrowser.io/advanced/tasks)
- 厂商技术页给出 $0.05/浏览器小时的报价，套餐和附加费按合同；自行部署完整服务的公开安装路径 未查到。 [厂商报价说明](https://llms.anchorbrowser.io/playwright-scripts-keep-breaking)
- 厂商列企业区域选择。大陆固定出口、跨境处理边界和同一 profile 并写一致性 未查到。 [厂商部署说明](https://llms.anchorbrowser.io/security-blocked-rollout)

### Hyperbrowser

- 公共产品文档给出浏览器 session 和命名 profile，托管保存 Cookie 与网页存储。 [会话产品](https://www.hyperbrowser.ai/browser-sessions)
- Linux DSH 经远端会话/CDP 控制；同名 profile 并行写合并语义 未查到。 [会话产品](https://www.hyperbrowser.ai/browser-sessions)
- 价目列浏览器 100 credits/小时，即 $0.10/小时；SDK MIT，完整云控制面可自托管 未查到。 [定价](https://www.hyperbrowser.ai/pricing) · [SDK](https://github.com/hyperbrowserai/node-sdk)
- 官方产品页有位置和静态 IP 选项。大陆固定出口、持久状态实际存放地及全程处理范围 未查到。 [会话产品](https://www.hyperbrowser.ai/browser-sessions)

### Kernel

- 命名 profile 保存 Cookie/存储；Managed Auth 把用户同意的认证结果写入该云 profile。 [Managed Auth](https://dev.kernel.sh/blog/auth)
- 云浏览器可用 CDP/BiDi，有开源浏览器镜像可自行运行；云平台和 Managed Auth 能否完整自托管 未查到。 [浏览器产品](https://www.kernel.sh/browsers) · [镜像源码](https://github.com/kernel/kernel-images)
- 公开月费 $0/$30/$200 档，基础运行用量 $0.0000166667/GB 秒，厂商表明空闲时间不计这项用量。 [价目](https://www.kernel.sh/pricing)
- 厂商说明有 EU/APAC 等区域浏览器。国内固定公网出口、profile/记录处理地以及同 profile 并发保存语义 未查到。 [产品](https://www.kernel.sh/)

### Cloudflare Browser Run／Browser Rendering

- 托管浏览器可经 CDP/Playwright/Puppeteer 使用；活动 session 可断开后再连。可在一个实例建独立 context 和多个 tab。 [重用会话](https://developers.cloudflare.com/browser-run/features/reuse-sessions/) · [FAQ](https://developers.cloudflare.com/browser-run/faq/)
- 活动登录留于 Cloudflare 会话；需跨生命周期持久化时由应用管理状态。录制功能可保留会话数据；自托管控制面 未查到。 [重用会话](https://developers.cloudflare.com/browser-run/features/reuse-sessions/) · [录制](https://developers.cloudflare.com/browser-run/features/session-recording/)
- Free 每天 10 分钟、3 并发；Workers Paid 含每月 10 小时，超额 $0.09/小时，额外平均并发收费。 [定价](https://developers.cloudflare.com/browser-run/pricing/)
- 官方 FAQ 说明 Cloudflare 会把该服务请求标作 bot，流量来自 Cloudflare 全球 IP 段，源站可见自动添加的标头。中国大陆固定出口、记录保存地及跨境路径 未查到。 [FAQ](https://developers.cloudflare.com/browser-run/faq/)

### AWS AgentCore Browser

- 浏览器与 profile 由 AWS 托管，profile 保存 Cookie 和 localStorage，浏览器会话独立。 [Browser Profiles](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/browser-profiles.html)
- 可按公共网络或 VPC 部署路径使用，VPC 的路由和配置会影响站点出口。无公开完整自托管 Browser Tool。 [网络模式](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/browser-resource-session-management.html) · [VPC](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-vpc.html)
- 公开基础价中 Browser Tool CPU $0.0895/vCPU 小时、内存 $0.00945/GB 小时；按区域和价格页当前表核对。 [AWS 定价](https://aws.amazon.com/bedrock/agentcore/pricing/)
- 服务区域列表按 Browser 功能列示，大陆区可用性和公网 IP 保证 未查到。账户网络配置、数据存放和控制面需单独确认。 [区域表](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html)

### 无影 AgentBay／AIBrowser

- 云 Context 可持久化浏览器 Cookie、缓存和网页存储，按 session 挂载与同步。 [浏览器持久化](https://help.aliyun.com/zh/agentbay/developer-reference/browser-context)
- Browser 支持有头/无头，SDK/工具可让 DSH 自己编排。托管服务完整自托管 未查到。 [AIBrowser 文档](https://help.aliyun.com/zh/agentbay/support/agentbay-sdk-browser-use)
- 国内站价目有基础权益、订阅与后付费，消费按资源类型和套餐；国际产品另有 $149/月、$225/月订阅并叠加资源费。两站价目分别适用。 [国内计费](https://help.aliyun.com/zh/agentbay/product-overview/agentbay-billing-instructions) · [国际计费](https://www.alibabacloud.com/help/en/agentbay/product-overview/agentbay-billing-instructions)
- 官方 SDK 默认上海 endpoint，也文档化新加坡。浏览/存储实际地区、出口是否固定及访问目标站时的公网 IP 需确认。 [区域配置](https://help.aliyun.com/zh/agentbay/developer-reference/advanced-configuration) · [出网配置](https://help.aliyun.com/zh/agentbay/image-settings)

### E2B Desktop

- 远程 Linux 桌面运行在 sandbox，用户可在该桌面浏览器建立登录。状态跟随沙箱及受支持的快照/恢复生命周期。 [Desktop 仓库](https://github.com/e2b-dev/desktop) · [快照](https://docs.e2b.dev/sandbox/snapshots) · [开源组件](https://e2b.dev/open-source)
- 桌面是可视化浏览器宿主，外部可用 SDK 对桌面输入/截图，或在沙箱内自建浏览器控制。 [Desktop 仓库](https://github.com/e2b-dev/desktop)
- E2B 有开源 runtime/control plane，也有厂商托管 BYOC 和 Embed。公共价目按 CPU/内存计；默认 2 vCPU 为 $0.000028/秒、默认 4 GiB RAM 为 $0.000018/秒。 [定价](https://e2b.dev/pricing) · [开源](https://e2b.dev/open-source) · [Embed](https://e2b.dev/resources/introducing-e2b-embed)
- 云沙箱供方处理会话状态，地区随计划；自管部署可选择自己的主机。大陆出口、厂商端录制/快照跨境路径 未查到。 [安全与区域](https://e2b.dev/security) · [状态页](https://status.e2b.dev/)

## 未查到／需要实测

- 真实账号及 24 小时运行未测试。登录寿命、扫码、Linux 重启、Chrome 144 新连接的人工确认次数与各平台同时登录见 [登录态路线](./login-routes.md)。
- 对专用持久 profile、同 Chrome CDP 多个 pinned tab、Playwright 命名 session 和 OpenCLI 读/写 session，用同一组任务比较串扰、导航错误、重连和状态落盘。站点支持与可达到的并发量需逐站核对。
- token 需按同一模型、相同页面与步骤记录 tool schema、快照、截屏以及输出实际计量。本文把源码计数、厂商机制说明和维护者问题记录分别归因。未采用跨版本、跨模型或以平台检测为主题的 benchmark。
- 扩展商店版本、多个闭源产品精确版本与发版日、部分仓库提交和近 90 天发版数公开资料不足。无鉴权 GitHub REST core 配额已耗完，已公开的仓库和 npm 数据按各自口径使用。
- 云端中国大陆出口、profile/录制/日志的实际保存及处理地区、出境合同和同 profile 并发写入：逐家按产品、套餐、账户地区与目标站核对。
