# 任务 E｜ego(lite) 与 dsh-ego-browser

2026-11-29，`ubuntu-rx7800xt`。远端目录 `/data/pa-work/pa-browser/ego/`，Node 25.8.1，DSH 0.2.2-rc.5，dsh-ego-browser 0.15.3，Chrome for Testing 158.0.8127.88。模型请求走自写回环 OpenAI Completions SSE 服务，浏览器访问回环假站。每次测量的 load average 见对应原始记录。来源链接均于 2026-11-29 查阅。 [产品与源码调查](../../research/ego.md) · [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) · [DSH 版本元数据](https://registry.npmjs.org/@deepseek-ai%2fdsh/0.2.2-rc.5)

## E1｜安装、注册、Web 侧栏

固定 npm tarball 先解包审读，SHA-256 为 `0c7157513ad48b35540032f2865371a2875a66c1710b5591a0927e2d0bbfa7c6`。合并安装时 npm 退出 1（ERESOLVE）。可选的 prerelease peer 被解析为旧 0.1.2-rc.1 cohort，与插件要求协议 ≥0.2.2-rc.1 冲突。实际试验先单独安装 DSH，再以独立 npm 目录安装已核验 tarball（两次均 `--ignore-scripts`，插件阶段附加 `--legacy-peer-deps`），把插件目录放入 DSH 的 `node_modules`，由独立 DSH_HOME profile 的节点解析路径和 overlay 装载。 [固定包元数据](https://registry.npmjs.org/dsh-ego-browser/0.15.3) · [宿主装配脚本](host-run.sh)

| peer | 实际宿主 |
|---|---|
| tools、typert-protocol、client-locale、client-ui-settings-plugins、settings | 均在 DSH 树中，0.2.2-rc.5。npm 默认 SemVer 下只有协议 peer 的 `>=0.2.2-rc.1` 匹配该 RC，其余四个写 `>=0.1.2-rc.1` 的范围默认不接纳另一版本元组的 RC。 [SemVer 规则](https://github.com/npm/node-semver#prerelease-tags) · [实际校验](raw/host-install.json) |
| client-store、client-ui-slots | DSH npm 树没有这两个可选 peer。 |
| React、schemastery | 独立 npm 阶段装入 `schemastery` 3.18.0，试验宿主可解析 `@deepseek-ai/schemastery` 3.19.0。宿主公开 npm 树未独立装入 React 包，Web 侧栏仍加载。 [安装检查](raw/host-install.json) |

DSH SDK 通过假模型实际执行 `ego_status`；Web 通过假会话实际执行 `ego_navigate`，加载 Agent 浏览器侧栏并推送假站画面。完整模式在假模型请求中出现 **37** 个 `ego_*`。E7 在受管 Chrome 显式附加 `--no-sandbox` 后完成，宿主无 DISPLAY。该面板试次使用 Full access；workspace-write 下的模型审批另见 E6。 [SDK 请求计数](raw/host-full.json) · [Web 侧栏截图](raw/panel-sidebar.png) · [rc.5 Web 包](https://registry.npmjs.org/@deepseek-ai%2fdsh-web-app/0.2.2-rc.5)

## E2｜冷启动、空闲、数据持久性

在任务专用 bwrap 内，5 个单 Space 样本冷启动至存储检查中位数 **943 ms**（931–1178），热调用 **92 ms**（87–95），停机后重开并读为 **325 ms**（315–355）。Chrome 进程树采样的 RSS 加总 **1,238,292–1,474,356 KiB**，包括共享页的重复计数；主进程约 234–239 MiB。6 秒窗口的进程 CPU tick 增量 43–49，45 秒为 265–284。假站数据检查使用持久 Cookie、无到期时间 Cookie、localStorage 和 IndexedDB。首个冷调用还包含假页 seed 和读取。 [优雅停机](raw/lifecycle-graceful.json) · [TERM](raw/lifecycle-SIGTERM.json) · [KILL](raw/lifecycle-SIGKILL.json) · [TERM 45 秒](raw/lifecycle-SIGTERM-45.json) · [KILL 45 秒](raw/lifecycle-SIGKILL-45.json)

| 停止或重启条件 | 持久 Cookie | 会话 Cookie | localStorage | IndexedDB |
|---|---|---|---|---|
| runtime `--stop`，seed 后 6 秒 | 保留 | 丢失 | 保留 | 保留 |
| SIGTERM，6 秒 | 丢失 | 丢失 | 保留 | 保留 |
| SIGKILL，6 秒 | 丢失 | 丢失 | 保留 | 保留 |
| SIGTERM / SIGKILL，45 秒 | 各保留 | 各丢失 | 各保留 | 各保留 |
| 真 DSH headless 退出、重开同会话 | 保留 | 丢失 | 保留 | 保留 |

热调用复用同 PID，Chrome 存活时存在 Singleton 锁。优雅停机移除；TERM/KILL 后有旧锁，重启由 runtime 清理并重建。DSH headless 退出 3 秒后旧 Chrome 仍活着；下一次 DSH 启动时才观察到浏览器重开。常驻宿主退出即自动停 Chrome 的保证未得到验证。 [DSH 重启日志](raw/lifecycle-DSH-restart.json) · [runtime 源码包](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz)

## E3｜会话、子 agent、登出和回收

| 真 DSH SDK，回环假站 | 默认共用 Profile | `isolateSpaces=true` |
|---|---|---|
| 同时发起两会话 | A/B 各自的 Space、target 和页面稳定对应；本轮未观察到串台。 | 同左，各有独立 context。 |
| 同一父会话并发发起两子 agent | 看到两次开始与成功结束；各持独立 Space、target 与页面。 | 同左。 |
| 登录数据 | A/B 共享持久 Cookie、会话 Cookie、localStorage 和 IndexedDB。A 登出后 B 的 Cookie 一并消失，假站未清除 localStorage 和 IndexedDB。 | 新 context 可从原 Profile 播种 Cookie，localStorage/IndexedDB 未带入。A 登出后 B 的两种已播种 Cookie 均保留。 |
| 回收 | 子 agent 退出后 Space 仍在。显式关闭 A 仅移除 A。 | 同左。 |

结构化工具内部有共享执行锁。原生 CLI 独立进程并发另测：隔离模式出现共享 target 和一次 Space 已不存在；两进程选同一显式 Space 时，两种模式分别有 2/3 对返回同一最终页面。runtime Space 默认闲置门槛 30 分钟，在再次读状态时惰性清扫，当前选中或交给人的 Space 有例外。试验将门槛设为 0.04 分钟，等 3 秒后查询列表会清走其他 Space，当前 B 保留到手动关闭。插件另有全局 `idleTimeoutMin`，按工具活动关闭整棵浏览器，默认 0，观看不续期。 [SDK 默认](raw/lifecycle-DSH-sessions.json) · [SDK 隔离](raw/lifecycle-DSH-sessions-isolated.json) · [原生共享](raw/lifecycle-E3-shared.json) · [原生隔离](raw/lifecycle-E3-isolated.json) · [固定源码包](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz)

## E4｜Chrome sandbox 与 bwrap

非 root 运行时自身未附加 `--no-sandbox`。仅 root 自动适配且未指定浏览器路径时使用包装器添加该项；配置指定官方 Chrome 二进制并清空附加参数可得到无此项的 argv。本机 `kernel.apparmor_restrict_unprivileged_userns=1`，直接 `unshare -Ur true` 返回 EPERM。任务内 bwrap 使用独立用户/PID/IPC/挂载命名空间和宿主回环假站。将真 DSH 的 `chromeArgs` 清空后，Chrome sandbox 模式的启动失败，工具等待 20 秒超时，Chrome 明确报 `No usable sandbox!`。真 DSH 最终回复完成后 CLI 退出 0，实际浏览器启动按工具错误判定。同样隔离下为 Chrome 显式设置 `--no-sandbox` 后，E2/E3 正常跑通。bwrap 提供外层隔离，Chrome renderer sandbox 在这条运行路径上是关闭的。完整 mount 配方见脚本。 [runtime 失败](raw/lifecycle-E4.json) · [真 DSH 配置试验](raw/lifecycle-E4-DSH-native.json) · [bwrap 配置](lifecycle-sandbox.sh) · [Chromium 的 AppArmor/userns 说明](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)

## E5｜模型上下文

真实 SDK 发给假 OpenAI 接口的紧凑 JSON。schema 统计 OpenAI `tools[]` 中 ego 子集和全部条目，包含名称、描述、参数与封装。系统提示统计 system/developer 文本，分调用前和一次 `ego_status` 后。复用上级试验的 o200k_base 和 DeepSeek-V3 tokenizer 数据和算法，均不加特殊 token。 [完整](raw/host-full.json) · [Lite](raw/host-lite.json) · [四项限制](raw/host-restrict.json) · [DSH Tools](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/tools/README.md)

| 配置 | ego 工具数 | ego schemas o200k / DeepSeek | 全部 schemas o200k / DeepSeek | 系统提示前 → 后 o200k / DeepSeek |
|---|---:|---:|---:|---:|
| full | 37 | 8,416 / 8,836 | 14,760 / 15,513 | 908 / 918 → 1,255 / 1,269 |
| lite | 20 | 4,619 / 4,867 | 10,963 / 11,544 | 同上 |
| scope `tools.restrict` | 4 | 807 / 850 | 7,151 / 7,528 | 同上 |

四项保留 `ego_status`、`ego_snapshot`、`ego_page_info`、`ego_read_element`。首次 ego 工具后系统提示增加 347／351。通常不加载 skill，完整内置 `SKILL.md`（含 frontmatter）单独数得 4,659／4,793。另一次真 SDK 通过 `skill` 加载该文件，后续模型请求实际收到的指令正文为 **4,507／4,640**。以调用后系统提示和已加载正文相加，37 个 schema 的三项小计 **14,178／14,745**，按 README 所列 35 项排除 verify/replay 后，schema 为 7,883／8,272，三项小计 **13,645／14,181**。各组件分别编码求和，未计用户消息、其他工具、Chat Completions framing。 [实测 skill](raw/host-skill.json) · [固定包](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [计数代码](host-fixture.mjs)

真实 SDK 还载入两个自写 scope preset。默认 `general` 的父 agent 和显式选它的子 agent 均见 0 个 ego 工具，选 `browser` 的子 agent 见 4 个且实际调用了 `ego_status`。装配使用实际 `agentPresets` 服务和 spawn 路径，SDK 端加了默认 preset 绑定。 [实际出站请求](raw/host-preset.json) · [preset 装配](host-patch.mjs)

## E6｜按名审批与失效边界

真实 DSH SDK 在 workspace-write 下注册自写 `tools/pre-execute`，写类 ask、执行类 deny。两条对照均先批准测试导航。拒绝页的点击进入审批并被拒，随后 JS 调用在执行前被 deny，均形成工具拒绝结果，假站点收到 **0 次**状态变更 POST。批准页一次点击后正好 **1 次**。 [假模型请求和站点计数](raw/benchmark-approval.json) · [门禁决策](raw/benchmark-approval-policy.jsonl) · [自写策略](host-policy.mjs) · [DSH 审批](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/approval.md)

写操作仍需看效果：执行类包含页面 JS、脚本、CLI、原始 CDP、轨迹回放；`ego_http` 能发写请求，标签工具部分子操作改状态，填表、按键、导航可有站点副作用。仅给 `ego_click` 加 ask 无法覆盖其他路径。浏览器侧栏的人工控制与 Web/回环控制面独立于模型工具审批。宿主另外给 shell、PTC 或其他浏览器接口时，还要按各自执行面审批和收窄。 [全部工具分级](../../research/ego.md#工具和建议的审批效果等级) · [固定包](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz)

## E7｜实时画面和人工接管

真 DSH Web 走回环 TLS，受管 CfT 在无 DISPLAY 的 headless 模式，以 CDP JPEG 供 1265×813 的侧栏。首次 3.6／4.0 秒采样有两条近似重复的 SSE，分连接统计如下。JSON 负载包含 JPEG 的编码开销，数字未加 HTTP/TLS 包头。 [首轮 raw](raw/panel.json) · [复核 raw](raw/panel-localhost.json) · [侧栏截图](raw/panel-sidebar.png)

| 样本 | 单连接 | 两连接 JSON 合计 |
|---|---:|---:|
| 静止假页 | 19.72 fps，2,656.2 kbit/s | 5,312.4 kbit/s |
| 动画假页 | 11.75 fps，1,511.6 kbit/s | 3,023.3 kbit/s |

点击在假站 **5/5** 收到，颜色变化在 2 秒窗口内 **3/5** 观测到，分别 7／55／69 ms，轮询间隔 16 ms。复核仅 2/5（6／611 ms）。该样本不足以给出可靠的交互延迟分位数。

| 操作 | 观察 |
|---|---|
| 点击、输入、滚动 | 点击、拉丁文本和合成 `compositionend` 的中文提交均成功，页面滚动 460 px。系统中文输入法未试。 |
| 人工登录后交回 | 用侧栏点假登录完成后，后续 DSH 工具读到 `authenticated:true`，Chrome PID 一致，无需重连。 |
| 网页新窗口 | 产生新 CDP target，标签条可见；复核切过去后 3.5 秒仍未看到该 target 的预览帧。 [标签条截图](raw/panel-popup-visible.png) |
| JS alert | 页面触发 alert；侧栏未显示原生对话框，按 Escape 无法关闭。 [截图](raw/panel-alert.png) |
| 文件选择和下载 | 假文件输入收到打开事件，无文件被选中。下载触发请求并在任务目录产生文件，未验证 Chrome 下载 UI。 [文件对话框截图](raw/panel-file.png) · [下载截图](raw/panel-download.png) |
| 权限与 HTTP auth | 地理定位返回拒绝码 1，未见权限弹窗。HTTP auth 新 target，收到 401，侧栏未见原生认证框。 [权限截图](raw/panel-permission.png) · [HTTP auth 截图](raw/panel-httpAuth.png) |
| Passkey | IP 回环测试返回 SecurityError；localhost 域复核能启动请求，2.5 秒后由测试取消，侧栏未显示 passkey UI。物理认证器未用。 [复核 raw](raw/panel-localhost.json) |

**实际 noVNC 对照。** noVNC 1.7.0 通过回环 WebSocket 转发到 x11vnc，目标 CfT 在私有 Xvfb DISPLAY 上生成 1280×900 桌面，另一个无头 CfT 渲染 noVNC 前端。点击、英文、中文 Unicode keysym、滚动和同一标签假登录均成功。两种键值输入均为合成方式，系统 IME 未测。 [noVNC 试次 raw](raw/panel-novnc.json) · [noVNC 1.7.0](https://registry.npmjs.org/@novnc%2fnovnc/1.7.0) · [x11vnc](https://github.com/LibVNC/x11vnc)

| 页面外能力 | noVNC 结果 |
|---|---|
| 原生 alert、confirm | 均可看，用 Enter 与 Escape 关闭。 [alert](raw/panel-novnc-alert.png) · [confirm](raw/panel-novnc-confirm.png) |
| 文件选择、下载 | 显示 GTK 选择器并用鼠标选中 1 个测试文件。下载落盘，`chrome://downloads` 可看。 [文件](raw/panel-novnc-file.png) · [下载 UI](raw/panel-novnc-downloads.png) |
| 新窗口和浏览器 UI | 新 target 和渲染画面均出现，能看浏览器窗口界面。 [新窗口](raw/panel-novnc-popup.png) |
| 权限、HTTP auth、passkey | 地理定位权限可见并关闭，HTTP Basic 401 的原生对话框可见，WebAuthn 安全密钥提示可见后由脚本取消，未连接物理密钥。 [权限](raw/panel-novnc-permission.png) · [HTTP auth](raw/panel-novnc-http-auth.png) · [Passkey](raw/panel-novnc-passkey.png) |

上级 M8 的直接 RFB 对照也得到首帧、同连接续跑和 alert/confirm 各 5/5，桌面文件选择旧试次为 0/5。本次 noVNC 的 Web 客户端另走鼠标完成 GTK 选择。E7 的桌面 noVNC 试次未测校准的端到端帧率或延迟，E13 单独测了移动视口首帧和触摸反馈。ego 侧栏可覆盖无需 DISPLAY 的页内观察和输入，实测原生界面覆盖低于 noVNC 桌面链路。 [M8 对照](../RESULTS.md#m8-人工接管) · [M8 raw](../raw/m8/playwright-core.json) · [noVNC raw](raw/panel-novnc.json)

## E8｜回环 TLS 与移动视口

用远端 headless CfT 模拟 390×844 触摸视口，代理仅监听 127.0.0.1，TLS 使用试验自签证书。可从 UI 打开 Agent 浏览器，看到帧，并触摸触发两条 `/api/ego/input` 请求和一次假站事件。受管页仍为 1265×813，静态 3.3 秒初样本每条移动 SSE 一帧，不据此估计持续动态帧率。手机实机和移动系统 IME 未测。 [移动截图](raw/panel-mobile.png) · [访问记录](raw/panel.json) · [复核](raw/panel-localhost.json)

- 已认证请求中，`GET /api/ego/stream` 是 SSE 200，Typert `/api/remote.mux` WebSocket 101，输入通过 HTTP POST。代理承担 TLS 和转发，DSH 宿主提供页面会话的准入，插件按路由兼容宿主准入与旧 cookie 路径。
- 用全新无认证客户端请求根页、`/api`、`/api/ego/health`、`/api/ego/spaces`、`/api/ego/stream`、`/ego/api/get` 和 WebSocket 升级，均 401。无认证可见拒绝状态，测试路径未提供会话、配置、帧或控制通道。以上针对该回环代理配置。 [代理证据](raw/panel.json) · [插件鉴权发布说明](https://github.com/omdsh-dev/dsh-ego-browser/releases/tag/v0.15.3)

## E9｜同假站 T1–T4 与既有 Chrome 附着

T1 读前 20 条 feed，T2 搜“茶”、打开第 3 条并读价格、库存和前十条评论，T3 假登录后读订单，T4 填预约但留在提交前。每组合 5 次，全部通过。实测由固定参数直接驱动真实 rc.5 ToolsService、LocalSubprocessRuntime 及已注册 ego 工具，无模型生成时间。响应三元组为 UTF-8 B／o200k／DeepSeek，模型写出按每条工具调用紧凑 JSON 的名字与参数计，不含供应方 framing、ID 或系统 schema。耗时为工具调用墙钟，不含 Chrome 冷启动或 tokenizer，括号内为范围。站点请求沿用上级假站 T1–T4 记录，含懒加载资源，视口会影响数值。 [全部样本和方法](raw/benchmark-tasks.json) · [上级 T1–T4 口径](../RESULTS.md)

| 任务／路径 | 工具轮 | 输出 B / o200k / DeepSeek | 最大单轮 B / o200k / DeepSeek | 模型写出 o200k / DeepSeek | ms，中位数 [范围] | 请求 |
|---|---:|---:|---:|---:|---:|---:|
| T1 单脚本 | 1 | 2787 / 950 / 979 | 2787 / 950 / 979 | 97 / 106 | 419.48 [411.75–432.81] | 25 |
| T1 逐步 | 2 | 1770 / 637 / 612 | 1545 / 535 / 508 | 81 / 87 | 509.05 [499.37–521.44] | 25 |
| T2 单脚本 | 1 | 1238 / 382 / 389 | 1238 / 382 / 389 | 164 / 175 | 257.47 [244.79–280.59] | 29 |
| T2 逐步 | 4 | 1476 / 531 / 530 | 625 / 198 / 195 | 153 / 168 | 1482.61 [510.30–1510.27] | 29 |
| T3 单脚本 | 1 | 629 / 217 / 228 | 629 / 217 / 228 | 224 / 243 | 254.34 [247.59–632.31] | 5 |
| T3 逐步 | 8 | 2262 / 848 / 843 | 502 / 185 / 183 | 222 / 257 | 1835.16 [911.39–1967.85] | 5 |
| T4 单脚本 | 1 | 282 / 98 / 106 | 282 / 98 / 106 | 251 / 271 | 1271.39 [348.91–1288.15] | 1 |
| T4 逐步 | 6 | 1703 / 631 / 626 | 511 / 190 / 188 | 229 / 259 | 1641.44 [1616.31–1682.65] | 1 |

T1 脚本正文同时出现在 stdout 与解析结果，虽少一轮，输出 token 反而增加。T4 原生日期填充报告成功但两路径初测均 0/5 写入日期。正式试验两边统一采用假页 DOM 日期值和 input/change 事件，逐步组其余操作仍拆开。T4 提交请求为 0。 [日期初测](raw/benchmark-native-date-fill.json) · [计数和站点记录](raw/benchmark-tasks.json)

内置运行时支持用显式 **浏览器级** CDP URL 附着运行中的 Chrome。命名空间里只开一个专用 CfT，ego CDP、agent-browser CDP pin-tab、OpenCLI 官方 Browser Bridge 扩展加 daemon 同时连接。仅 ego 登录一次，随后 10 轮并发，三方各 **10/10** 读到三笔授权订单与各自页面标记。agent-browser、OpenCLI 各用一个 target，ego 用过三个且保留了先前标签。这里只证明指定标签策略和假站下的共享登录及本轮无串台。 [混跑原始记录](raw/benchmark-mixed.json) · [固定包](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz) · [OpenCLI Bridge](https://github.com/jackwener/OpenCLI/blob/main/docs/guide/browser-bridge.md)

## E10｜附着常驻有头 Chrome

独立启动 CfT 158.0.8127.88，Xvfb `:9470`，固定非默认 `--user-data-dir`，只在回环暴露浏览器级 CDP。Chrome argv 在 raw 中，无 ego 自启路径，无反检测项。此主机按 E4 使用外层 bwrap 和 Chrome 的 `--no-sandbox`。最终 Web 试次在宿主回环上运行，进程、挂载和 X11 临时目录仍隔离，假模型与假站均在回环。 [附着 raw 与 argv](raw/attach-e10.json) · [Chrome 的独立调试目录](https://developer.chrome.com/blog/remote-debugging-port)（查阅 2026-11-29）

| 配置键 | 本次值或用途 |
|---|---|
| 宿主 `EGO_LINUX_CDP_URL` | 指向浏览器级 WebSocket。本次走记录代理，代理转发到 Chrome `/json/version` 所列的浏览器级 WS。 |
| 宿主 `EGO_LINUX_STATE_DIR`、`XDG_STATE_HOME`、`XDG_DATA_HOME` | 三者均指向试验内独立目录。前者供插件和画面 worker，runtime 的默认状态和 Profile 分别由两个 XDG 变量派生，与自管 Chrome 的 user-data-dir 分开。 |
| 宿主 `EGO_LINUX_HEADLESS`、`DISPLAY` | 分别为 `0` 和 `:9470`。附着优先于自启。 |
| 插件 `captureBackend`、`idleTimeoutMin` | `cdp`、`0`，插件自己运行默认侧栏 worker。 |

真实 DSH `0.2.2-rc.5` 的 Full access 假会话调用 `ego_navigate` 和 `ego_snapshot` 后，原版侧栏可见实时帧。用侧栏点按、输入拉丁文本及完成假登录均成功。接管后 agent 在同一 Chrome 内读回已登录状态。第二个 agent 标签出现在面板，可切换且能刷新到对应画面。两个由独立 CDP 客户端打开的标签也可被面板枚举。 [侧栏](raw/attach-panel.png) · [多标签](raw/attach-tabs.png) · [试次 raw](raw/attach-e10.json)

第一次 DSH 退出、独立运行时 `--stop` 退出 0、DSH 重启及第二次退出后，均是同一 Chrome PID，argv 和浏览器级 UA 相同。独立客户端的两个标签及其 URL/target ID 保留，既有 agent 标签也保留。DSH 重启后导航和侧栏画面恢复，按脚本新开一页。试次中未生成 ego 的托管 `browser.json`，两个独立页以固定的测试标签做存活检查，采样的浏览器信号保持一致。 [逐阶段状态](raw/attach-e10.json)

代理只记录 DSH 插件工具和侧栏 worker 发出的 CDP 方法、阶段和次数。它设置了新文档脚本与 UA 覆写三项拦截，实测这些请求均未发出。调用负载未保存。 [E10 CDP 记录](raw/attach-e10.json) · [CDP Page](https://chromedevtools.github.io/devtools-protocol/tot/Page/) · [CDP Emulation](https://chromedevtools.github.io/devtools-protocol/tot/Emulation/)（查阅 2026-11-29）

| CDP 方法 | 次数 | 开关与实测范围 |
|---|---:|---|
| `Page.addScriptToEvaluateOnNewDocument` | 0 | 未见新文档脚本注册。 |
| `Network.setUserAgentOverride`、`Emulation.setUserAgentOverride` | 各 0 | 未见 UA 覆写。 |
| `Emulation.setDeviceMetricsOverride`、`Emulation.clearDeviceMetricsOverride` | 各 0 | 本试次未设固定视口。插件另有视口宽高配置。 |
| `Emulation.setFocusEmulationEnabled` | 19 | 有焦点模拟，未查到单独关闭开关。设 `disableFrameRelay=true` 可停画面 worker 路径，运行时另有此调用。 |
| `Runtime.evaluate` | 26 | 有当前页 JS 求值。未查到保留这组图像及工具且统一禁掉求值的开关。源码的光标叠加可单独用 `EGO_LINUX_CURSOR=0` 关闭，本次未另测。 |
| `Browser.close`、`Target.closeTarget` | 各 0 | 插件观察链路未发出。测试末尾由 Chrome 所有者单独停止 Chrome。 |

## E11｜条件式有头自启

E10 的原版附着已跑通画面、输入、多标签、接管续跑和 DSH 重启，未触发有头自启兜底。E14 在自管有头 Chrome 上另行验证了 ego、agent-browser 和 OpenCLI 共用实例。 [E10 raw](raw/attach-e10.json) · [E14 raw](raw/mix-nostealth.json)

## E12｜会话恢复

自管 CfT 158.0.8127.88 在 Xvfb 有头运行。30 个样本各有自己的非默认 Profile，停止前后读取 `Default/Preferences` 验证 `session.restore_on_startup=1`。每样本只 seed 一次，确认四种数据存在后等 2 或 45 秒，每项 5 次，最多 5 组并行。重开同一 Profile，先等 2.5 秒观察自动标签恢复，再按需打开同一假站只读页检查数据。Cookie 由假站读到请求头后回报有无，输出只含布尔值。逐次实现记录了启动、seed、停止与复查时的 load average。 [逐次 raw](raw/restore.json) · [Chrome 启动设置](https://support.google.com/chrome/answer/95314?hl=en) · [Chromium 偏好键](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/common/pref_names.h) · [Chromium 会话 Cookie 恢复路径](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/profiles/profile_impl.cc#1300)（查阅 2026-11-29）

| 关闭方式 | seed 后等待 | 持久 Cookie | 会话 Cookie | localStorage | IndexedDB | 自动恢复标签 |
|---|---:|---:|---:|---:|---:|---:|
| CDP `Browser.close` | 2 秒 | 5/5 | 5/5 | 5/5 | 5/5 | 5/5 |
| CDP `Browser.close` | 45 秒 | 5/5 | 5/5 | 5/5 | 5/5 | 5/5 |
| SIGTERM | 2 秒 | 0/5 | 0/5 | 1/5 | 5/5 | 0/5 |
| SIGTERM | 45 秒 | 5/5 | 5/5 | 5/5 | 5/5 | 5/5 |
| SIGKILL | 2 秒 | 0/5 | 0/5 | 0/5 | 5/5 | 0/5 |
| SIGKILL | 45 秒 | 5/5 | 5/5 | 5/5 | 5/5 | 0/5 |

实测等待区间为 1,999.5–2,001.6 ms 和 44,999.4–45,005.3 ms。正常关闭记为 `Normal`，SIGTERM 被 Chrome 处理并以 0 退出、记为 `SessionEnded`，SIGKILL 由信号终止。主进程退出后等 150 ms 时无组内成员，试验没用额外信号干预。SIGKILL 45 秒组手动重开假站能读到四种存储，2.5 秒观察窗口内未自动恢复标签。 [脚本](restore.mjs) · [清理检查](raw/restore-cleanup.json)

## E13｜noVNC 移动视口

用远端 CfT 的 390×844 触摸视口开官方 noVNC 1.7.0 的 `vnc.html`，启用 scale，1280×900 的桌面以约 390×274.2 CSS 像素显示。24 次均重新建立 RFB/WebSocket 连接，共用一个移动浏览器 context。首帧从 noVNC 页面导航开始数到画布出现可辨认的假站色块，触摸试验等待画布可命中，再测真实浏览器触摸事件到预期色块绘出。先导试次曾在画面出现后点中连接过渡层。 [原始样本](raw/mobile-novnc.json) · [移动截图](raw/mobile-novnc.png) · [noVNC 1.7.0 API](https://github.com/novnc/noVNC/blob/v1.7.0/docs/API.md)（查阅 2026-11-29）

| 390×844 模拟移动端 | noVNC 1.7.0 | ego 面板 |
|---|---|---|
| 实时图像 | 首帧 24/24，最小/P50/P95/最大为 382.4/400.4/434.1/616.8 ms。 | E8 已显示受管页面帧。该试次未做 24 次独立首帧对照。 |
| 触摸点击 | 假站触发且色块刷新 24/24，最小/P50/P95/最大为 81.5/98.7/115.5/115.6 ms。 | E8 触摸通过，两条输入 HTTP 请求触发一次假站事件。 |
| 剪贴板 | noVNC 剪贴板界面更新后发 RFB Ctrl+V，英文和中文均触发假站 paste，但收到空内容。此 x11vnc 连接下未通过。 | 未测。 |
| 中文合成 | noVNC Mobile Keyboard 聚焦后，以 Chromium CDP 合成事件验证预编辑和提交，目标输入得到精确的“你好”。 | E7 桌面侧栏的合成 `compositionend` 提交通过。移动系统 IME 未测。 |
| 原生界面 | E7 的桌面 noVNC 对照看到 GTK 文件选择、HTTP auth 和 passkey 提示，E13 未在手机视口重测。 | E7 页内预览可控，原生认证和文件选择覆盖见 E7。 |

实机手机、系统输入法候选栏和真实跨网延迟未测。E7 的桌面 noVNC 样本与这次移动延迟分开。 [E8 记录](raw/panel.json) · [E7 noVNC 记录](raw/panel-novnc.json) · [移动脚本](mobile-novnc.mjs)

## E14｜去注入混跑与旧试次限制

### 旧试次启动形态

下表按已保留的试验脚本和固定包代码核对。旧记录未采集逐项 argv 或逐条 CDP，表中的反检测行为来自当时选中的运行时分支。浏览器和模型均在回环假站、假服务上运行。这批自启 headless 数据保留为对应分支结果。

| 旧试次 | 启动或连接方式 | 是否进入 ego 自启 headless 分支 |
|---|---|---|
| E2 生命周期 | 优雅停机、TERM 6/45 秒、KILL 6/45 秒五个试次及各自重开，另有真 DSH headless 重启的两次浏览器启动。 | 是，试验明确传 `EGO_LINUX_HEADLESS=1`，该自启分支默认启用反检测行为。 [启动脚本](lifecycle.mjs) · [DSH 重启 raw](raw/lifecycle-DSH-restart.json) |
| E3 并发与 Space | SDK 共用/隔离两组，独立 CLI 共用/隔离两组。各组的 seed、两会话、子 agent 或直发调用复用各组的 Chrome。 | 是，四组继承同一个显式 headless 启动配置。 [启动脚本](lifecycle.mjs) · [SDK 共用](raw/lifecycle-DSH-sessions.json) · [SDK 隔离](raw/lifecycle-DSH-sessions-isolated.json) |
| E5 上下文 | full、lite、restrict、preset、skill，模型只请求诊断与加载 skill，preset 另有子 agent 委派。 | 否，设置 `EGO_LINUX_HEADLESS=0`，调用的 `ego_status` 只做诊断，未启动 Chrome。 [SDK runner](host-run.sh) · [skill raw](raw/host-skill.json) · [preset raw](raw/host-preset.json) |
| E7 侧栏首轮和 localhost 复核 | 上述两次的受管目标由 ego 自启；用于访问 DSH 网页的无头 CfT 是另一进程。noVNC 对照的目标为独立有头 CfT。 | 受管目标是，独立 Web 查看器及 noVNC 目标没有走 ego 自启路径。 [侧栏 runner](panel.mjs) · [首轮](raw/panel.json) · [复核](raw/panel-localhost.json) · [noVNC runner](panel-novnc.mjs) |
| E9 原 T1–T4 和混跑 | CfT 由测量脚本以普通 headless 参数启动，ego 通过浏览器级 CDP 附着。混跑从普通安装启动 OpenCLI 2.0.3 CLI/daemon，扩展直接解包上游 1.0.27 ZIP。 | 两组均未进入 ego 自启分支；旧混跑没有应用 OpenCLI 去注入补丁，旧 raw 未录 CDP 注入方法。 [旧混跑脚本](benchmark.mjs) · [旧混跑 raw](raw/benchmark-mixed.json) · [上级去注入工具](../apply-nostealth.mjs) |

固定包的分支依据为 `runtime/ego-linux/src/chrome.mjs` 的启动行为及优先附着分支。`EGO_LINUX_HEADLESS=1` 仅用于区分可追溯的旧测试形态。 [0.15.3 固定包](https://registry.npmjs.org/dsh-ego-browser/-/dsh-ego-browser-0.15.3.tgz)（查阅 2026-11-29）

### 去注入后的混跑

在独立 bwrap 网络/PID 命名空间内启动有头 CfT 158.0.8127.88 与 Xvfb，ego 用浏览器级 CDP 附着。把 OpenCLI 2.0.3 安装复制到试验目录，调用上级本机试验仓的 `apply-nostealth.mjs`，确认补丁生效，再从同一副本启动 CLI 和 daemon。官方 Browser Bridge 1.0.27 扩展保持上游包。ego 单独给假站登录，三方各用一个稳定且不同的 target。10 轮并发每方各 **10/10** 读到自己的轮次和 3 笔订单，中位 **1,769.65 ms**，范围 **1,748.64–1,867.57 ms**。此轮同时把浏览器从外部 headless 改为有头，保留正确性结论与计时原值。 [新混跑 raw](raw/mix-nostealth.json) · [脚本](mix-nostealth.mjs) · [上级补丁](../apply-nostealth.mjs) · [OpenCLI Browser Bridge](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md)（查阅 2026-11-29）

## 复跑与清理证据

宿主和插件均由官方 npm registry 安装。下载、验 SHA-256、审读固定包后，在任务目录执行以下装配，保留各试验独立的 DSH_HOME 与 Chrome 数据目录。

```bash
export PATH="$HOME/.local/node/bin:$PATH" npm_config_cache=/data/pa-work/.cache/npm TMPDIR=/data/pa-work/tmp
cd /data/pa-work/pa-browser/ego
mkdir -p tmp
export npm_config_cache="$PWD/npm-cache" TMPDIR="$PWD/tmp" npm_config_userconfig=/dev/null
npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org \
  --prefix "$PWD/host" @deepseek-ai/dsh@0.2.2-rc.5
npm install --ignore-scripts --legacy-peer-deps --no-audit --no-fund --registry=https://registry.npmjs.org \
  --prefix "$PWD/plugin-stage" "$PWD/dsh-ego-browser-0.15.3.tgz"
mv plugin-stage/node_modules/dsh-ego-browser host/node_modules/dsh-ego-browser
```

将相应脚本传至下面的远端目录，通过 `ssh_job` 启动测量。

| 目录（相对试验根） | 入口 |
|---|---|
| 根目录 | E1/E5 `bash host-run.sh <full\|lite\|restrict\|preset\|skill> <独立端口>`。 [SDK 脚本](host-run.sh) |
| `lifecycle/` | E2/E3/E4 `bash lifecycle-sandbox.sh lifecycle.mjs graceful SIGTERM SIGKILL SIGTERM-45 SIGKILL-45 DSH-restart DSH-sessions DSH-sessions-isolated E3-shared E3-isolated E4 E4-DSH-native`。[脚本](lifecycle-sandbox.sh) |
| `benchmark/` | E6 `bash benchmark-approval.sh`，E9 `bash benchmark.sh` 与 `bash benchmark.sh mix`。 [审批入口](benchmark-approval.sh) · [基准入口](benchmark.sh) |
| `panel/` | E1/E7/E8 `node panel.mjs`。noVNC 子试验将脚本放在 `panel/novnc/`，在该目录用 `--ignore-scripts` 安装 `@novnc/novnc@1.7.0` 后运行 `node panel-novnc.mjs`，共用上层的假站模块。 [面板脚本](panel.mjs) · [noVNC 脚本](panel-novnc.mjs) |
| `attach/` | E10 原版 Web 试次用 `ATTACH_HOST_NETWORK=1 bash attach-sandbox.sh`，只读复用相邻 `panel/panel-fixture.mjs`。 [附着入口](attach-sandbox.sh) |
| `restore/` | E12 `bash restore.sh 5 5`，参数依次为每组重复次数和最大并发。 [恢复入口](restore.sh) |
| `mobile-mix/` | E13 将 [官方 noVNC 1.7.0](https://github.com/novnc/noVNC/releases/tag/v1.7.0) 解入 `novnc/noVNC-1.7.0/`，运行 `bash mobile-mix.sh mobile-novnc.mjs`。E14 运行 `bash mobile-mix.sh mix-nostealth.mjs`，补丁输入只读复用上级文件。 [入口](mobile-mix.sh) |

续测全域检查为 **2026-11-29 13:01:26 +08:00**，检查试验 cwd/argv 和 48770–48839 的 TCP 监听，结果均为空。四个远端试验任务均退出 0。旧轮次的进程证明继续可查。 [续测全域检查](raw/cleanup-continuation.json) · [恢复清理](raw/restore-cleanup.json) · [移动与混跑清理](raw/mobile-mix-cleanup.json) · [旧轮次全域检查](raw/cleanup.json)

**条件核对。** 自管有头 Chrome 已验证可作为 ego 的常驻附着目标，DSH 重启不必重启 Chrome，启用会话恢复且正常关闭能保留四种假站登录数据，早期信号终止仍有丢失，ego 移动视口满足页内观看与点击，页面外接管在 noVNC 桌面试次有独立证据。
