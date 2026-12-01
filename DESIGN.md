# pa-browser 设计（按推荐方案 A+B；用户选定后再写代码）

2026-11-29。依据 `RESEARCH.md`、`research/*.md`、`trial/RESULTS.md`、`trial/ego/RESULTS.md`。标 ⧗ 的是设计里还没实测的点，写进了对应里程碑的验收。

## 1. 用起来是什么样

1. **“这件羽绒服降到 800 以下叫我。”** PA 回一张盯梢卡：盯什么、多久看一次、什么算命中、走哪条路（官方接口 / RSS / 公开页 / 登录页）。平时不花 token，命中才推送，带截图和“变成什么样了”。
2. **“我 B 站关注的 UP 这周更新了什么，值得看的挑三个。”** 一条 CLI 读回结构化结果，模型只看一张小表。
3. **“帮我把这三家酒店的取消政策对比一下。”** 派便宜的子 agent 开自己的标签页去看，只回结论和出处。
4. **“去把这个退货申请填了。”** 子 agent 填好停住，用户在手机上看到截图和要提交的内容，点一次“提交”，PA 提交后回查结果。
5. **登录失效了。** 手机收到一条消息，点开就是那个页面，扫码、点“好了”，刚才的活接着干。
6. **同类的活做到第三次。** PA 说“这个我可以学成一条命令，以后 1 秒出结果”，用户点头后生效，坏了自动退回慢路。

## 2. 结构

```
主 PA（只看 4 个工具）
  │ browser_read / browser_watch / browser_task / browser_handoff
  ▼
packages/dsh   薄插件：工具、子 agent 预设、审批卡、publish、定时器
  ▼
packages/core  站点规则 · 闸门(限速/缓存/退避) · 读取登记 · 盯梢 · 健康判断 · 接管 · 写草稿 · 适配器沉淀
  ▼
packages/providers
  ├ official   官方接口 / RSS / 普通 HTTP（无登录）
  ├ opencli    固定版本、去注入构建；只读清单；每次自建独立窗口
  ├ page       agent-browser，共享 Chrome，一任务一独立窗口
  ├ script     沉淀出来的页面脚本（只读、有清单）
  ├ chrome     常驻 Chrome + Xvfb + noVNC 的启停、探活、正常关闭
  ├ mac        可选：Mac 扩展桥
  └ ego        可选：只当观看面板，用户自己装
```

- `core` 不依赖 DSH、不启动浏览器，全部可用假 provider 测。
- 状态放 `PA_DATA_DIR/pa-browser/`：`state.sqlite`、`sites/*.json`（用户可改）、`adapters/`、`shots/`（截图，默认留 7 天）、`profile/`（Chrome 目录，0700，**不进备份**，⧗ 由架构 session 定是否排除出单卷备份）。
- 三个常驻进程用 systemd user unit：`pa-xvfb`、`pa-chrome`、`pa-vnc`。DSH 退出不影响 Chrome。

### 2.1 常驻 Chrome

- 官方 Chrome deb，有头，固定 `--user-data-dir`，`--remote-debugging-address=127.0.0.1` + 固定端口文件。不加任何反检测参数；GT-13 旧稿里的 `--disable-blink-features=AutomationControlled` 去掉。
- **关机必须走 CDP `Browser.close`**，再等进程退出。小试 M7：登录后 2 秒直接 SIGTERM/SIGKILL，只剩 IndexedDB；正常关闭保留持久 cookie、localStorage、IndexedDB。unit 的 `ExecStop` 调这一步，`TimeoutStopSec=30`。
- **每个任务一个独立窗口**（`Target.createTarget newWindow`），在 2560×1600 虚拟屏上平铺、互不遮挡。后台标签无限滚动 0/30，独立窗口 30/30，被挡住的窗口 5/30（`trial/window-probe.mjs`）。上限 4 个窗口。不用焦点模拟。
- 启动前确认 profile 没有活着的 Chrome，再清 Singleton 锁（SIGTERM/KILL 后锁会残留）。
- 打开 Chrome 的“继续上次浏览”（`session.restore_on_startup=1`）：正常关闭后会话 cookie 也 10/10 保留；但刚登录 2 秒就断电仍会丢，所以登录成功后主动等 45 秒再允许重启。`login_check` 会在启动后主动探一遍已启用站点的本地标记（不发请求），需要时合并成一条“有 N 个站要重新登录”。
- Chrome 自带沙箱要能开：小试机 `apparmor_restrict_unprivileged_userns=1`，解压版 0/5。正式机用 deb 自带的 AppArmor profile ⧗（B0 验收），不用 `--no-sandbox` 上线。

### 2.2 站点规则（`sites/<site>.json`）

```ts
interface SiteRule {
  site: string; hosts: string[];
  read: "on" | "official_only" | "off";      // 用户可改
  write: "confirm" | "off";                  // 没有 auto
  terms?: { title: string; date?: string; url: string; gist: string; explicitBan: boolean; acknowledgedAt?: string };
  minIntervalMs: number; perTargetMs: number; dailyBudget: number; jitter: number;  // 默认取自 platforms.md
  cacheTtlMs: number; freshOnly?: string[];
  backoff: { networkMs: number; rateLimitMs: number; maxRetry: 1 };
  quietHours?: [string, string];
  signals: { loginUrl: string[]; loginText: string[]; challengeUrl: string[]; challengeText: string[]; loggedIn?: Extract };
  routes: ("official" | "rss" | "http" | "opencli" | "script" | "page")[];
}
```

- 读、写、盯分开开关，用户在一页里勾。`explicitBan` 的站首次打开时先给要点和原文链接，用户点“知道了，打开”才记 `acknowledgedAt`。
- 预算按“站点 + 账号”算，所有路线、所有子 agent 共用一份，包含翻页和重试。用完就说“今天这个站看够了，明早 8 点继续”，不偷偷换路线继续。

### 2.3 闸门

一次读取：`开关 → 预算 → 缓存 → 同站排队 → 间隔+抖动 → 执行 → 健康判断 → 记账 → 缓存`。

- 同站串行，跨站并行，默认全局最多 3 个标签在动。
- **健康判断不看退出码**（M9：登录失效、安全验证退出码都是 0；OpenCLI 的安全验证多为 1 或误成 66，空数组仍 `ok:true`）。按最终 URL、HTTP 状态、标题、正文特征、结果条数五项判成：
  `ok / empty_expected / empty_suspicious / login_required / challenge / rate_limited / layout_changed / network / error`。
- `empty_suspicious`：历史上有结果、这次为空 → 不当作“没有了”，换一条更慢的路核对一次，仍为空才报。
- `login_required`、`challenge` → 该站**立即停**，未开始的排队任务挂起，开接管单；不重试、不换路线、不尝试过验证。
- `rate_limited` → 有 Retry-After 按它，没有停 24 小时。`network` → 2 小时后一次，再失败停到次日。

### 2.4 给模型的四个工具

| 工具 | 参数要点 | 返回 |
|---|---|---|
| `browser_read` | `site, what, args, maxAge?` | 结构化行（默认 ≤20 行、≤1,200 token）+ `asOf, source, url, stale`；超出给 `ref` 可续读 |
| `browser_watch` | `add/list/pause/resume/remove/test` | 盯梢卡 |
| `browser_task` | `goal, sites[], mode: "read"\|"act", output` | 派子 agent，立刻返回任务号；完成后通知 |
| `browser_handoff` | `site, reason` | 主动请用户看一眼 / 接手 |

`browser_read` 的可用项从登记表动态生成一张短目录（按 `site` 查询），不把 1,225 条命令写进提示。目标：4 个工具定义合计 ≤1,200 token（对照：chrome-devtools-mcp 完整版 7,346，Playwright MCP 4,591，ego 37 工具 8,416）。

### 2.5 OpenCLI 外层

- 固定 2.0.3 源码，重建时只改一处：`generateStealthJs` 返回空串（两个调用点 `src/browser/page.ts`、`src/browser/cdp.ts`），构建产物里断言没有注入。保留 Apache-2.0 声明，升级时重放补丁并跑契约测试。
- 只登记 `access: "read"` 且在我们清单里的命令；签名类（B 站 wbi、抖音 a_bogus）默认不登记；写命令、`login`、`adapter eject`、`autofix`、`browser eval` 一律不可达。
- 每次调用：外层经 CDP 新建独立窗口 → 把 `ws://…/devtools/page/<id>` 传给 `OPENCLI_CDP_ENDPOINT` → 子进程跑完 → 关窗口。N2 这样 10/10 不串；官方扩展+daemon 的默认会话 0–1/10，不用。也不需要 daemon 和它的 19825 端口。
- `CI=1` 关更新检查；子进程 45 秒由我们杀（它自己的超时设 1 秒也要约 30 秒才退）；stdout 上限 1 MB；HOME 指向空目录。

### 2.6 子 agent

用 DSH `dsh-tool-subagent` 的 preset，便宜模型，最多 3 个，`maxDepth=1`。

| 预设 | 工具 | 能不能改网站 |
|---|---|---|
| `browser-reader` | `page`（open / find / text / scroll / extract / close）、`browser_read`、`browser_handoff` | 不能。没有 fill / press / 任意 JS |
| `browser-actor` | 上面 + `page.fill / select / click`、`page.submit` | 只有 `page.submit` 能提交，必须过确认卡 |

- 不给 bash、不给任意 JS、不给 CDP、不给原生 agent-browser 命令行。`page` 是一个我们自己的工具，后面固定调用 `agent-browser --cdp … --session <taskId> --pin-tab`（绑定到我们先建好的独立窗口）。“退出登录”类控件一律拒点：共享登录时一方退出，全部掉线（N2）。
- 返回一律精简：默认按任务给区域或交互元素，不给整页。小试 M4 同一任务整页 vs 精简：T1 6,077 / 541，T2 7,747 / 239 token。
- 页面正文包在边界里返回，先过 `ctx.get("paPolicy")?.inspect(...)`；隐藏文字不带出（M10）。
- 选择器用的是站点自己的控件文字词典 + DOM 语义；拿不准的控件按“会提交”处理。
- 兜底：reader 模式在 CDP Fetch 层拦住非 GET 的表单/XHR（站点可加读接口白名单）⧗ B3；部分站用 GET 做写，靠“reader 没有点击提交类控件的工具”挡。
- 每个任务 5 分钟 / 25 步 / 30k 输入 token 上限，到了就交回“做到哪了、缺什么”。

### 2.7 写操作（act）

`填好 → 停住 → 从页面读回要提交的内容 → 截图 → 确认卡（对象、内容、金额、后果）→ 用户点 → 再读一次比对 → 提交一次 → 回查`

- 确认绑定 `hash(最终URL + 表单读回值 + 目标控件)`，一次有效、10 分钟过期；比对不一致就作废重来。
- **不自动重试提交**。超时就去订单/记录页回查，查不到就如实说“不确定有没有提交”，让用户看。
- 付款、验证码、实名、短信码：只做到那一步，交给用户。没有“自动发布 / 自动互动 / 批量”的开关。

### 2.8 盯内容：和非 LLM web_watch 的分工

```
定时器（无 LLM）→ 取结构化行 → 归一化 → 按主键 diff → 规则过滤
   ├ 没变 / 不命中 → 结束（0 token）
   ├ 规则就能判（价格、有货、新帖、状态变化）→ 直接 publish（0 token）
   └ 要读懂才能判（“是不是在说我们产品的坏话”）→ 只把 diff 给便宜子 agent
```

- 一个盯梢 = `{站点, 读取项, 参数, 间隔, 主键, 关注字段, 规则, 语义条件?}`。公开网页继续归 GT-09 的 web_watch；**需要登录态、需要渲染、需要适配器**的归 pa-browser。两边用同一种盯梢卡，用户不用管背后是谁。
- 语义判断一次给 ≤20 条 diff、≤800 token，合并 10 分钟内的变化；每个盯梢每天最多叫醒 6 次，到顶合并成一条。子 agent 没有浏览器工具，想看原文再申请开一页。
- 首次运行只建基线不推送；去重键 = `watchId + itemKey + 变化指纹`。
- 命中先写本地待发表再 `publish`：
  `{id:"pa-browser:watch:<wid>:<指纹>", source:"pa-browser", kind:"browser.watch.hit", asked:true, trust:"external", summary, refs:["shot:…"], data:{url, before, after}}`
- 连续 3 次不是 `ok` → 发一条 `browser.watch.degraded`（只发一次，恢复时再说一声）。
- 有官方提醒的（京东价保、12306 候补、稿件预约等）加盯梢时先提议用官方的。

### 2.9 登录失效与接管

1. 健康判断为 `login_required / challenge` → 建接管单（同站合并成一张）→ `publish kind:"browser.handoff" asked:true`。
2. 消息里一句话说清哪个站、为什么、耽误了什么，按钮：**打开画面 / 好了 / 今天先不弄 / 以后别看这个站**。
3. “打开画面”是 noVNC（手机模拟：首帧 400 ms、点击反馈 99 ms、中文可输入；**粘贴目前不通** ⧗ B0 要解决或给一个“发给我，我替你填非敏感文本”的替代）（只监听本机，经 Tailscale 或 SSH 到手机），打开时那个标签已在前面。接管期间该站所有自动动作停住，PA 不读画面、不截图。
4. 点“好了” → 复查一次 → 恢复挂起的任务。30 分钟没动静就收起，不催第二遍。
5. 装了 ego 的用户可多一个“侧栏观看”按钮，只作观看和页内点按；弹窗、文件选择、passkey、HTTP 认证仍走 noVNC（小试证实 ego 画面看不到这些）。

### 2.10 适配器沉淀（产品亮点，默认要用户点一次头）

1. **发现**：同站同形状的 `browser_task(read)` 成功 3 次，且每次步骤相近。
2. **生成**：子 agent 产出一份**声明式**描述（URL 模板 + 等待条件 + 字段选择器 + 分页 + 健康特征），优先不写代码；声明式写不出来才写 JS。
3. **检查**：固定执行器跑，JS 版只许在页面内读 DOM、无 fetch / 无 Node / 无写接口（在一次性上下文跑，拦住非 GET）。和当初子 agent 的结果逐字段比对 3 次。
4. **点头**：告诉用户“以后 1 秒出结果”，可看源码。
5. **上线**：进登记表 `route:"script"`，带 `createdFrom, fixtures, version`。
6. **失效**：`layout_changed` 或与抽查不一致 → 自动停用退回 `page`，再提议重学。不调用 OpenCLI 的 autofix（会向上游提 issue）。

风险：页面内容可能诱导生成坏脚本，所以生成时只喂结构不喂正文、执行时无出网无写；JS 版是任意代码，默认关，声明式默认开。

### 2.11 Mac 桥（可选，B6）

- 只在用户说“我现在这个页面 / 我电脑上的登录”时用。路线：Playwright 扩展或 OpenCLI 扩展 + SSH 反向隧道到 Linux 回环，逐标签授权。不用 Chrome 144 的 autoConnect（每次新连接都弹窗）。
- 任务开始时选定浏览器，中途不换；Mac 睡了：**读**任务问都不用问就退回 Linux（并说明），**写**任务停下问。
- 上层同一套工具，多一个参数 `where: "auto" | "linux" | "mac"`。
- 不装 ego lite 作前提；它的对比步骤在照做清单里。

## 3. 与其他模块的接口

- `pa-agentmsg`：按 §5 `publish`，自带待发表，`accepted|duplicate` 才删。
- 写确认：走 DSH `tools/pre-execute → ask`（dsh-user-approval）。需要在手机上看到截图。
- `pa-policy`：页面文本进模型前 `inspect`。
- `pa-mem`：不直接写；子 agent 的结论由主 PA 决定记不记。
- cookie、密码、CDP 端点不出现在任何工具结果、日志、截图元数据里。

**建议改 parallel-build §5（由架构 session 决定）**
1. `ExternalEvent` 加可选 `actions?: Button[]`、`attachments?: Attachment[]`、`expiresAt?: string`——接管单要按钮和截图，现在 `publish` 带不了。
2. 加 `onAction(source, handler): () => void`，按钮点击能回到 pa-browser。现在只有通道→agentmsg 的 `userAction`，发布方收不到。
3. 同一件事更新而不是再发一条：`ExternalEvent.replaces?: string`（登录恢复后把原消息改成“已恢复”）。

**不用 DSH 自带 browser-use 实验包的理由**（只读文档，未跑）：attach 模式一个外部浏览器只给一个 Session 独占，launch 模式不持久；和“多个子 agent 共享一份登录”相反。将来若支持多 Session 共享，可替掉 `providers/page`。

## 4. 里程碑和验收

每个里程碑都在独立 `DSH_HOME` + 假模型 + 假站点上验收；真实账号部分走 §5 清单。

| | 做什么 | 验收（隐藏测试由 session 写） |
|---|---|---|
| **B0 底座** | Chrome/Xvfb/noVNC units、正常关闭、探活、健康判断 | 整机重启 5 次持久登录 5/5 在；kill -9 后 10 秒内恢复且如实报告丢了什么；沙箱开着；9 类健康状态夹具全对；外网端口 0 监听 |
| **B1 低频抓取** | 站点规则、闸门、缓存、official/rss/http/opencli、`browser_read` | 10 个并发请求打到同站，实际间隔全部 ≥ 配置值；预算用完 0 次外发；登录失效/验证后 0 次自动请求；写命令可达 0；4 工具定义 ≤1,200 token；构建产物无注入 |
| **B2 盯内容** | 盯梢、diff、规则、待发表、语义叫醒 | 1,000 次无变化 0 次 LLM 调用；命中 100% 恰好一次（含崩溃重启、agentmsg 不在）；空结果误报 0/50；语义判断单次 ≤800 token |
| **B3 子 agent 读 + 接管** | `page` 工具、reader 预设、接管单 | 3 个子 agent 同会话 50 轮 0 串台、无限滚动 100% 推进；reader 写请求 0；T1–T3 正确率不低于小试且 token ≤ 精简口径的 1.5 倍；接管后挂起任务自动续上 |
| **B4 写确认** | actor 预设、确认卡、回查 | 未确认提交 0/200；页面在确认后被改 → 100% 作废；提交超时不重复提交；付款/验证页 100% 停 |
| **B5 沉淀** | 声明式适配器、比对、失效退回 | 5 类假站点 ≥4 类能沉淀；改版后 100% 退回不给错数据；暖调用 ≤500 ms、≤150 token |
| **B6 Mac 桥** | 可选 | 睡眠时读任务 10 秒内退回；写任务 0 次自动换浏览器 |

建议顺序 B0→B1→B2→B3→B4→B5，B6 视选择。B1+B2 完成就能交付第一个能用的版本。估计 Codex 代码量：core 约 4k 行、providers 约 2.5k、dsh 约 1k（不含测试）。

**要花钱的**：B2 语义判断、B3 子 agent 的真实模型评测。估算：40 条任务 × 约 8k 输入 token，约 0.3M 输入 token，按便宜模型计不到几元；到时先报数再跑。

## 5. 用户照做清单（需要真实账号，我不做）

1. 在 noVNC 里自己登录 1 个低风险站（建议 B 站小号或什么值得买），连续 7 天每天看一次是否还在登录；记录只记“第几天失效”。
2. 同一账号 Mac 与 Linux 同时在线，看是否互踢、是否要求验证。
3. 手机经 Tailscale 打开 noVNC，扫码登录一次，看字够不够大、能不能点。
4. 对想用的每个平台，自己看一遍条款要点卡，再决定开不开。
5.（可选）Mac 上装 Playwright 扩展或 ego lite：看能不能只授权单个标签、合盖 10 分钟后能否恢复、首次登录导入要几步。装之前确认条款（ego lite 闭源、个人非商业）。
6.（可选）自己装 dsh-ego-browser 作观看面板：单独安装，不随 PA 分发。
