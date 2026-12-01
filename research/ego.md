# ego(lite) 与 dsh-ego-browser

查阅日期均为 **2026-11-29**。Linux 实测使用 DSH `0.2.2-rc.5`、dsh-ego-browser `0.15.3` 和官方 Chrome for Testing，见 [实测与原始记录](../trial/ego/RESULTS.md)。

## 1. Citro Labs 的 ego(lite)

| 项目 | 查到的事实 |
|---|---|
| 平台和许可 | 桌面浏览器有 macOS（Intel、Apple Silicon）和 Windows 版。Linux 在官方路线图的 Planned，下载 FAQ 写无确定日期。GitHub 的 skill、SDK 等仓库内容为 MIT，浏览器本体是单独分发的闭源 Chromium 产品。隐私政策覆盖桌面、移动、扩展和云 Agent 服务，桌面 SDK 的手机宿主支持未查到。 [仓库及 LICENSE](https://github.com/citrolabs/ego-lite) · [下载 FAQ](https://www.egolite.ai/download?auto=1) · [路线图](https://www.egolite.ai/roadmap) |
| Space 与 Profile | Space 装一次任务的标签，可并行、查看和接管。指定 Profile 后，任务使用该 Profile 的登录与数据。同 Profile 的 Spaces 可读同一登录态，独立标签不提供 Cookie 隔离。厂商在 macOS `0.6.3.6` 用假账号测到两个 Space 同时看见同一状态。 [Space 文档](https://www.egolite.ai/document/en/docs/space) · [版本记录](https://www.egolite.ai/changelog) · [厂商实验](https://www.egolite.ai/article/browser-agent-security) |
| JS 多步 | `ego-browser` skill 让 agent 通过一次 Node.js 脚本调用打开页面、等待、提取和交互。脚本中的结果可选择性回传，Space 可在多次调用中复用。 [官方仓库](https://github.com/citrolabs/ego-lite) · [官方文档](https://www.egolite.ai/document/en/docs/ego-browser) |
| 导入与默认浏览器 | 首次导入把源 Profile 的数据复制到 ego(lite)，支持 Cookie 和部分现有会话，macOS 可多次出现钥匙串授权。下载 FAQ 说迁移后两浏览器不同步。Changelog 另记载可选的定期数据同步，明确举例书签和历史，非默认浏览器且到同步周期时才执行，支持多个 Chromium Profile。官方未查到持续同步 Cookie 或会话，也未查到双向同步保证。可保留 Chrome 为系统默认，让有需要的任务单独打开 ego(lite)。 [快速开始](https://www.egolite.ai/document/en/docs/quick-start) · [下载 FAQ](https://www.egolite.ai/download?auto=1) · [Changelog](https://www.egolite.ai/changelog) |
| 隐私 | 隐私政策更新于 2026-10-29。历史、缓存、Cookie/站点数据默认存本机，授权的外部工具可用已登录会话并收到页面内容或执行结果。开启产品改进、URL 或搜索建议相关选项可收集相应任务、页面、使用及输入数据。 [隐私政策](https://www.egolite.ai/privacy) |
| 条款 | 服务条款更新于 2026-05-25，称服务面向个人非商业使用，账户单用户且服务不应与他人共享。授权外部工具后，本地资源访问受现有系统和浏览器权限约束，未必逐次提示。团队使用界限由实际条款和协议决定。 [服务条款](https://www.egolite.ai/terms) · [企业页面](https://www.egolite.ai/enterprise) |
| DSH 权限 | 厂商教程 Web 选 Full access，headless 用 `DSH_PERMISSION_MODE=danger-full-access`，审批为 `never`。教程未给出单条命令放行方案。DSH 原生 Bash 提权按次批准，审批结果仅可放行一次。自写的 `tools/pre-execute` 规则可限制入口，仍须满足执行该命令所需的沙箱/提权条件。放行 `ego-browser` 入口只能约束调用入口，该入口可执行 Node.js 片段，无法限定为页面只读或逐个浏览器动作审批。另有第三方 DSH 命令规则插件；在目标版本上仅放行此命令且走通官方 skill 未查到可复核实测。 [官方 DSH 教程](https://www.egolite.ai/document/en/docs/deepseek-harness) · [DSH 审批](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/approval.md) · [规则插件作者说明](https://github.com/deepseek-ai/deepseek-harness/discussions/2472) |
| 远程驱动 | 官方 Linux → Mac 远程 CLI 请求 #454 仍开放。官方教程运行本机 helper；Changelog 的实例名是实例选择，未查到它承诺跨主机。第三方 Agent Remote 有公开的 Mac Bridge，远端会话经 relay 到出站连接的本地 Bridge，显式选会话和全信任绑定后以 Mac 用户运行 Node.js，开发者说明该组件发布未 Apple 公证，且真实产品部署须另行验证。Mearl 官方另有 `@mearl/provider-ego`，须可执行的本机 ego-browser 和 Node ≥22.23.4，能绑已有 Space、交接和恢复，页面走匹配的扩展或 Ego 原生通道。该 Provider 文档未说明 Linux 的 Provider 可直接驱动 Mac ego 实例。 [#454](https://github.com/citrolabs/ego-lite/issues/454) · [Changelog](https://www.egolite.ai/changelog) · [Agent Remote Bridge](https://github.com/Agent-Remote/agent-remote-ego-browser) · [Mearl Ego Provider](https://mearlhq.github.io/mearl/ego-lite.html) |

| 官方 issue | 2026-11-29 状态 |
|---|---|
| [#652](https://github.com/citrolabs/ego-lite/issues/652) | macOS 升级重启后登录丢失报告，11-06 以 not planned 关闭。 |
| [#270](https://github.com/citrolabs/ego-lite/issues/270) | 空闲 Space 累积进程和 swap，开放。帖子有社区清理尝试，主线解决状态未查到。 |
| [#678](https://github.com/citrolabs/ego-lite/issues/678) | Kaspersky 隔离报告，11-07 以 completed 关闭。误报说法来自讨论参与者。 |
| [#454](https://github.com/citrolabs/ego-lite/issues/454) | SSH 远程 Linux agent 驱动 Mac ego(lite)，开放。 |
| [#140](https://github.com/citrolabs/ego-lite/issues/140) | Linux 产品版请求，开放。 |
| [#590](https://github.com/citrolabs/ego-lite/issues/590) | Linux headless 支持请求，开放。 |
| [#761](https://github.com/citrolabs/ego-lite/issues/761) | Linux 原生支持请求，开放。 |

**厂商自测。** 2026-08-19 Real-World Bench，同模型 gpt-5.6-sol max、同评判规则，31 个任务全通过率 93.5%，Browser Harness 77.4%，playwright-cli 71.0%，agent-browser 62.9%，chrome-devtools-cli 61.3%。厂商页面另报 ego(lite) 平均 398 秒、playwright-cli 648 秒，及单个 Playwright MCP 示例约 18 秒／2 轮对 43 秒／9 轮。Heredoc 对逐命令的厂商结果为少约 44% 执行轮、成本低约 21.6%。有公开 harness 与任务集。未查到第三方独立复现同套测试。本文 E9 是对 Linux 插件与假站点的独立实测，口径和产品均不同。 [数据与框架](https://github.com/citrolabs/ego-browser-benchmark-framework) · [完成率和 heredoc 指标](https://www.egolite.ai/article/best-browser-automation-agents) · [耗时与 MCP 示例](https://www.egolite.ai/solutions/browser-testing)

## 2. omdsh-dev/dsh-ego-browser 0.15.3

**结构。** DSH 注册工具与 Web 客户端资源；宿主插件通过 `ctx.subprocess.spawn` 启动内置 ego Node.js 运行时，一次性执行或可选常驻；Linux shim 用 CDP 连接受管 Chrome，管理 Space、标签、游标。观察窗通过 DSH 路由、回环 worker 和 CDP/FFmpeg 推送 JPEG；也可指定独立 `egoBin`，不同运行时支持的功能有差异。内置 runtime 附着既有 CDP 的证据见 E9。 [npm 0.15.3 元数据](https://registry.npmjs.org/dsh-ego-browser/0.15.3) · [固定 tarball](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [上游说明](https://github.com/omdsh-dev/dsh-ego-browser#工作原理)

**兼容面。** 包声明插件 Node ≥22、DSH ≥0.1.2-rc.1，协议 peer ≥0.2.2-rc.1，DSH 0.2.2-rc.5 自身要求 Node ≥24.9。默认 npm SemVer 对不同版本元组的 RC 有限制，按声明直接合并安装会冲突，实测改用 profile 装配。README 的厂商历史验证主要到旧 settings 路径和 Desktop 0.2.1；0.2.3+ 相关修复见下。工具层使用 `defineTool`、`ctx.tools.register`、`ctx.subprocess.spawn`，直接从 `exec.agent.session.id` 取会话 ID。可选注入包含 settings、webServer、附件、prompt section、Typert remote；客户端靠 CJS factory、loader 的包名及客户端表、设置与 sidebar 私有接缝。settings 兼容分支读 `ctx.config` 或老版注册服务，另读取 Cordis fiber 状态。 [固定 tarball](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [DSH npm 元数据](https://registry.npmjs.org/@deepseek-ai%2fdsh/0.2.2-rc.5) · [兼容矩阵](https://github.com/omdsh-dev/dsh-ego-browser#版本兼容矩阵)

### 工具和建议的审批效果等级

基于固定包 `lib/index.js` 的真实注册表。读包含被动读和等待；写含浏览器、文件、站点状态的可能改变；执行指用户提供的代码、通用协议或能重放动作。导航和 GET 也由目标站决定实际副作用。实际注册 37 个，README 标称 35；差额是简表漏列的 `ego_verify`、`ego_replay`。 [固定 tarball](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [README 工具表](https://github.com/omdsh-dev/dsh-ego-browser#工具清单35-个前缀-ego_完整索引见-ego_help)

| 工具 | 等级 | 效果 |
|---|---|---|
| `ego_status` | 读 | 运行时、CDP、Space 与提示诊断。 |
| `ego_auth_flush` | 写 | 请求登录态落盘。 |
| `ego_login_import` | 写 | 导入已有会话凭据，启动或填充目标 Profile。 |
| `ego_space_open` | 写 | 创建、选择或初始化 Space。 |
| `ego_space_close` | 写 | 关闭 Space 与关联标签。 |
| `ego_snapshot` | 读 | 页面语义快照，支持增量。 |
| `ego_verify` | 读 | 用结构化条件核对页面，读取匹配状态。 |
| `ego_navigate` | 写 | 导航，可重用标签，也会发请求。 |
| `ego_click` | 写 | 点击，可提交、导航或触发弹窗。 |
| `ego_fill` | 写 | 填表，可触发即时保存等事件。 |
| `ego_js` | 执行 | 在页面上下文求值。 |
| `ego_cdp` | 执行 | 发送自由形式 CDP 方法和参数。 |
| `ego_screenshot` | 读／写 | 取图，按参数和宿主能力生成附件或文件。 |
| `ego_page_info` | 读 | 读取 URL、标题、视口和对话信息。 |
| `ego_tabs` | 读／写 | list 读，switch/open/close 改标签状态。 |
| `ego_wait` | 读 | 等待页面状态或时间。 |
| `ego_wait_for_selector` | 读 | 等元素。 |
| `ego_wait_for_url` | 读 | 等当前或未来 URL。 |
| `ego_wait_for_response` | 读 | 观察响应，可查当前文档缓冲。 |
| `ego_key` | 写 | 向页面按键或输入。 |
| `ego_hover` | 写 | 悬停可触发站点事件。 |
| `ego_read_element` | 读 | 读指定元素文本、属性或状态。 |
| `ego_select` | 写 | 修改选择项。 |
| `ego_drag` | 写 | 拖动操作。 |
| `ego_scroll` | 写 | 滚动，可触发加载和页面监听。 |
| `ego_upload` | 写 | 将文件交给网页文件输入。 |
| `ego_download` | 写 | 把下载写入本地，也可交付成附件。 |
| `ego_check` | 写 | 设置复选控件。 |
| `ego_dialog` | 写 | 接受、拒绝或处理对话框。 |
| `ego_http` | 读／写 | 受管浏览器网络请求，效果随方法/站点变化。 |
| `ego_cli` | 执行 | 运行自定义 ego heredoc。 |
| `ego_replay` | 执行 | 重放轨迹中的浏览器动作，须按原动作权限约束。 |
| `ego_captcha` | 读 | 检查、报告需要人工处理的页面状态。 |
| `ego_wait_for_human` | 读 | 等待人工完成阻塞步骤。 |
| `ego_help` | 读 | 查工具帮助。 |
| `ego_doctor` | 读 | 检查环境和运行时。 |
| `ego_script` | 执行 | 运行 ego Node.js 多步脚本。 |

`toolProfile: lite` 保留 20 个，包含 `ego_script`、`ego_replay`；未查到插件独立的禁用执行开关。使用 DSH scope 的 `tools.restrict` 可收窄模型可见注册表。全局 `tools/pre-execute` 可对未隐藏的调用拒绝；脚本和重放内部的浏览器动作、侧栏人工输入是不同执行路径。宿主仍开放 shell 或其他通用浏览器控制工具时，浏览器工具过滤的范围只覆盖它所处的 DSH scope。 [固定 tarball](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [DSH Tools](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md) · [E5/E6](../trial/ego/RESULTS.md)

### Chrome、会话与监听

| 启动项 | 0.15.3 默认与可配性 |
|---|---|
| 产品启动 | `--no-first-run`、`--no-default-browser-check`、`--no-startup-window`、`--hide-crash-restore-bubble`、`--class=ego-lite-linux` 由运行时设置，未查到移除配置。 |
| 后台与尺寸 | 禁后台计时器限速、遮挡窗口后台化和渲染器后台化，默认窗口 1280×900、设备比例 1。附加 `chromeArgs` 可用，视口还有 `viewportWidth`、`viewportHeight`、`deviceScaleFactor`。 |
| Profile 与 CDP | 专用 `--user-data-dir`、`--remote-debugging-port=0`、`--remote-allow-origins=*` 由 runtime 设置。Profile 可经 `EGO_LINUX_PROFILE`/状态目录配置；这些受管 flag 无法用 `chromeArgs` 覆盖。 |
| 二进制、显示与代理 | `chromePath` 或 `EGO_LINUX_CHROME` 选二进制，`EGO_LINUX_HEADLESS` 可明确选择显示模式，无 DISPLAY 时插件自动选 headless，headed 模式可用 DISPLAY 或 Xvfb。附加参数走 `chromeArgs` 或 `EGO_LINUX_EXTRA_ARGS`，代理 flag 由运行时接管，可用其显式代理配置；冷启动生效。 |
| `--no-sandbox` | 非 root runtime 标准 argv 没有。插件的自动适配在 root 且未显式选择二进制时用 `bin/ego-chrome-wrapper.sh` 注入。显式选择 Chrome 路径避开 wrapper；AppArmor userns 下实际结果见 E4。 |
| 密码管理与 macOS Keychain | 插件默认标记禁保存密码提示。macOS `useMockKeychain` 默认关，打开后弱化 Cookie 静态加密并要求浏览器冷启动。 |
| 反检测 | 有，内置 runtime 自启的 headless 路径默认启用；headed 路径没有这组行为。未查到单独关闭开关。 |

来源为固定包 `lib/index.js`、`runtime/ego-linux/src/chrome.mjs` 和 `bin/ego-chrome-wrapper.sh`。 [npm tarball](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [README 配置](https://github.com/omdsh-dev/dsh-ego-browser)

**登录导入与存储。** 扩展方案由人显式发起并授权选域，插件短时启动回环桥，导入 Cookie 到受管 Chrome jar 后执行落盘。选 Chrome/Edge/Brave 的本地安全复制也是显式操作，按 OS、源 Profile 与运行状态有前置条件。Linux 默认拒绝 `chrome/edge/brave/auto` 的本地复制路径，源码有显式策略开关。扩展路径在本地复制的平台门禁之前分流，工具支持指定域和源 Profile，源数据导入随后尝试落盘，实际登录导入未测。Chrome 数据由独立 `user-data-dir` 保存，默认 Linux 在 `$XDG_DATA_HOME/ego-lite-linux/profile`，无 XDG 则回退 `~/.local/share/ego-lite-linux/profile`，隔离模式另用临时 context。用户操作后的持久性按 E2 记录。 [README 登录导入](https://github.com/omdsh-dev/dsh-ego-browser) · [安全政策](https://github.com/omdsh-dev/dsh-ego-browser/blob/master/SECURITY.md) · [固定 tarball](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz)

**监听和认证。** 观察/API 挂在 DSH Web 监听端口的 `/api/ego/*` 与设置网关 `/ego/api/*`；worker 回环监听，CDP 和 runtime Spaces API 也为回环动态端口。扩展导入桥默认 `127.0.0.1:53820`，临时启动。Web 流经 SSE，人工输入经宿主 HTTP，0.15.3 另将观察控制面注册为 DSH Typert remote。0.15.3 的“0.2.3+ 鉴权修复”指 **DSH Desktop** 版本：注册路由标 `auth: required`，若宿主传入已准入 peer 则接受，旧宿主路径仍检 DSH cookie。插件私有回环端口和 DSH Web 认证属于不同层。实际回环 TLS 代理结果见 E8。 [0.15.3 发布说明](https://github.com/omdsh-dev/dsh-ego-browser/releases/tag/v0.15.3) · [安全政策](https://github.com/omdsh-dev/dsh-ego-browser/blob/master/SECURITY.md) · [固定 tarball](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz)

**更新和项目关系。** npm 现存 29 个版本，首版 0.8.0 于 08-26 发布，11 月至查阅日 15 次，0.15.3 于 11-27 发布。GitHub Issues 页显示 Open 0；Release 首屏 10/10 由 Fisfzy 发布，历史说明也明确列出社区 PR，提交贡献占比未查到。0.15.2 的发布说明将插件许可改为 GPL-3.0-only，内置 ego-lite 运行时继续 MIT。Da1dr1em 同名项目的 README 描述另一套 Windows 预览版桥接工具 `ego_browser_run/help/status` 与独立插件安装方式，两者都接 CitroLabs SDK；GitHub 页面未标其为 omdsh-dev 的 fork，代码继承关系未查到。 [npm 版本时间](https://registry.npmjs.org/dsh-ego-browser) · [Issues](https://github.com/omdsh-dev/dsh-ego-browser/issues) · [Releases](https://github.com/omdsh-dev/dsh-ego-browser/releases) · [Da1dr1em README](https://github.com/Da1dr1em/dsh-ego-browser)

### 自管有头 Chrome 与会话恢复

内置运行时优先读宿主进程的 `EGO_LINUX_CDP_URL`，值为 Chrome 的浏览器级 WebSocket 地址。受管入口可继续配 `EGO_LINUX_HEADLESS=0`，实际有头进程由自己的 Xvfb DISPLAY 和非默认 `--user-data-dir` 启动。插件及画面 worker 的 `EGO_LINUX_STATE_DIR`、runtime 的 `XDG_STATE_HOME` 和 `XDG_DATA_HOME` 使用独立目录。若设 `EGO_LINUX_PROFILE`，它指定 runtime 的备用 Profile。插件初始化会运行 `--stop`，runtime 依自己的 `browser.json` 决定是否关闭浏览器，也会检查自己的 Profile 锁和恢复文件。独立目录使这两类状态与自管 Chrome 分开。 [固定包](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [Chrome 调试与独立数据目录](https://developer.chrome.com/blog/remote-debugging-port) · [Chrome 浏览器级 WebSocket](https://developer.chrome.com/docs/devtools/agents/get-started/configuration/)

目标版本 0.15.3 配 `captureBackend=cdp`、`idleTimeoutMin=0`，真 DSH rc.5 原版侧栏可附着该形态，点击、输入、切换标签、人工登录后 agent 续跑均通过。DSH 退出、显式 runtime 停止和 DSH 重启期间保留 Chrome PID 与两个独立标签。CDP 记录见到普通页面求值和焦点模拟，未见新文档脚本注册或 UA 覆写。焦点模拟未查到独立关法。这些是有头自管 Chrome 附着样本。 [E10 逐阶段状态与 CDP 方法](../trial/ego/raw/attach-e10.json) · [E10 截图](../trial/ego/raw/attach-panel.png)

Chrome 的“从上次停下的地方继续”对应 `Default/Preferences` 中 `session.restore_on_startup=1`。Chromium 以此设置参与判断是否恢复旧会话 Cookie。正常关闭用 Chrome 自己的 `Browser.close`。旧 E2 的 ego runtime 停止与启动路径有自己的会话清理逻辑，E12 单独测自管 Chrome 打开此设置，正常关闭两档均恢复四种存储，刚写入 2 秒发信号时两类 Cookie 均丢失，45 秒后的 SIGKILL 样本四种登录数据可读取，标签在观察期内未自动重开。 [Chrome 设置说明](https://support.google.com/chrome/answer/95314?hl=en) · [Chromium 偏好键](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/common/pref_names.h) · [会话 Cookie 恢复逻辑](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/profiles/profile_impl.cc) · [E12](../trial/ego/raw/restore.json)

移动端演练的 noVNC 1.7.0 scale 可在 390×844 看桌面并准确触摸，合成中文通过，当前 x11vnc 配置下剪贴板粘贴英文和中文均为空。ego 的移动视口已验证基本观看、点击，实验中的原生文件选择、认证与安全密钥界面仍由 noVNC 桌面链路看到。 [noVNC API](https://github.com/novnc/noVNC/blob/v1.7.0/docs/API.md) · [移动实测](../trial/ego/raw/mobile-novnc.json)

## 3. GPL-3.0 的三个分发情形

**非法律意见。** dsh-ego-browser 插件声明 GPL-3.0-only，内置的第三方组件须按各自 notices 区分。 [固定包元数据](https://registry.npmjs.org/dsh-ego-browser/0.15.3) · [上游 notices](https://github.com/omdsh-dev/dsh-ego-browser/blob/master/THIRD_PARTY_NOTICES.md)

| 情形 | 对 PA 的影响 |
|---|---|
| 用户单独安装上游插件 | GPLv3 §2 准许运行和不对外传递的使用。用户直接取得上游版本、PA 仅通过独立程序边界交互时，PA 不负责分发该 tarball。是否构成单一作品还要看链接、共享数据结构和控制流。 |
| 抄入 GPL 插件源码后分发 | 若复制的内容构成受保护表达，修改后的衍生作品分发适用 §5，保留 notice，并把整个衍生作品按 GPL 授权。提供目标码时依 §6 提供 Corresponding Source。 |
| 打进发布 bundle | 如果同介质确是 §5 所称独立作品的 aggregate，可维持各自许可，仍须履行 GPL 部分的授权和源码提供义务。若随同加载、链接成一个衍生程序，则须按整体评估。FSF FAQ 按通信机制及其语义解释独立性。 |

[GPLv3 §§2、4–6](https://www.gnu.org/licenses/gpl-3.0.en.html) · [FSF FAQ 聚合与插件](https://www.gnu.org/licenses/gpl-faq.html#MereAggregation) · [FSF FAQ 插件条目](https://www.gnu.org/licenses/gpl-faq.html#GPLAndPlugins)

## 4. Mac 体验和待实机步骤

下表装机步数按组件或连接步骤估数，Chrome 和 Node 已有，不含一次性登录或恢复演练。本项目未安装 Mac 端；休眠与恢复栏将文档事实和待测分开列出。 [ego 快速开始](https://www.egolite.ai/document/en/docs/quick-start) · [Playwright 官方扩展](https://github.com/microsoft/playwright/blob/main/packages/extension/README.md) · [OpenCLI Browser Bridge](https://github.com/jackwener/OpenCLI/blob/main/docs/guide/browser-bridge.md)

| 方案 | 浏览器与登录态 | Linux 驱动 | 授权、休眠、断线 | 最小步骤 |
|---|---|---|---|---:|
| ego(lite) | 装另一浏览器，可保留 Chrome 默认；登录导入后是两份，Cookie 自动同步未查到。 | 官方 helper 本机；远端需另一条桥，社区 Agent Remote 可按文档明确绑定。 | Mac 钥匙串导入可多次提示；Space 可人工接管；Mac 睡眠后可否恢复同一 Space、桥重连及恢复时耗待测。 | 本机 3，远端另加 Bridge 安装和绑定 |
| 现有 Chrome，Playwright 扩展或 OpenCLI 扩展 | 同个 Chrome Profile，直接复用登录；两方案均先装扩展。 | Playwright `--extension`/CLI attach 连接桥接扩展；官方文档未给出跨 Mac/Linux 的完整部署。OpenCLI 扩展连接本机 daemon，远端方式见下一行。 | Playwright 扩展选择 tab 并允许，支持预先信任方式，由用户自己设置；OpenCLI 协议有重连退避，单次命令断线语义要看 daemon。Mac 休眠/重连体验待测。 | 每款本机 3 |
| OpenCLI daemon + SSH 反向隧道 | 仍由 Mac Chrome 扩展操作原 Profile。 | Mac 跑 Chrome、扩展和 daemon，Linux CLI 连自己机器的回环 19825，SSH 将连接反向转发到 Mac 的回环 daemon。 | 保持 Chrome、SSH 与 Mac 在线；扩展自动重连与 SSH 进程重建是两层，断线中的写操作结果应先核对。原生输入需要可见标签。官方文档列出 SSH 断开时远程无法连接，未查到自动切换为 Linux 本地浏览器。Mac 授权弹窗和睡醒恢复实测待做。 | 4 |

Mac 用户可在专用假 Profile 逐项实测：

1. ego(lite)：安装并完成 onboarding → 从假 Chrome Profile 导入并记录钥匙串提示 → 保持 Chrome 为默认 → 用本地 helper 开两个 Space 读同一假会话；在 Chrome 更新状态后检查是否同步，再在 Mac 睡醒后复测本地和社区桥。 [快速开始](https://www.egolite.ai/document/en/docs/quick-start) · [Agent Remote Bridge](https://github.com/Agent-Remote/agent-remote-ego-browser)
2. 扩展：分别装 Playwright 或 OpenCLI，在假 Profile 配置 CLI/daemon 并连接，记录 tab 选择、Chrome debugger 提示、断线重连与后台标签受限的操作。 [Playwright 扩展](https://github.com/microsoft/playwright/blob/main/packages/extension/README.md) · [OpenCLI Bridge](https://github.com/jackwener/OpenCLI/blob/main/docs/guide/browser-bridge.md)
3. 反向隧道：Mac 装 OpenCLI 扩展 → Mac 启动 daemon → Mac 建立回环反向转发 → Linux 用 `opencli doctor` 和本地假页验收。让 Mac 睡眠、唤醒并重新测试连接和未完成操作。 [官方远程编排](https://github.com/jackwener/OpenCLI/blob/main/docs/guide/remote-orchestration.md) · [daemon 源码](https://github.com/jackwener/OpenCLI/blob/main/src/daemon.ts)
