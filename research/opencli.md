# OpenCLI v2.0.3 源码调研

访问及核对日期为 **2026-11-29（UTC+8）**，适用于下文全部来源。源码链接固定到 `v2.0.3`。证据分为发布版源码、项目方文档、远端离线实测和 GitHub 用户报告。

**PA 接入判断**。OpenCLI 能给已知站点输出带状态的结构化 JSON。无需浏览器的读命令可以逐条审核后纳入 PA。需要浏览器的命令默认可能注入反检测代码，官方版没有关闭开关，切到 CDP 也会注入。按本项目的约束，这批命令应先停用，直到使用移除注入且经过回归验证的构建。读写控制须放在 PA 外层，并只开放审核过的命令。见第 1、3、4、7 节。

## 取证版本与离线实测

- **源码**。在 `ubuntu-rx7800xt:/data/pa-work/pa-browser/opencli-src/release/` 用 `git clone --depth 1 --branch v2.0.3` 取官方 tag。签入 commit 为 `9bc5f5ca132ec4d4e48d7ee517d4303bf159e8e8`，Git 工作树干净。GitHub 将该 tag 标为最新 release，npm 的 `latest` 也为 `2.0.3`。该 release 标注扩展版本 `1.0.27`。 [GitHub release](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3) · [npm Registry 最新版元数据](https://registry.npmjs.org/@jackwener%2Fopencli/latest)
- **npm 包**。原始 tarball 为同目录下的 `opencli-2.0.3.tgz`，解包位于 `npm-release/package/`。实测 SHA-256 为 `5e8d28837d87f44cb272acc0c0707aec0469cae579cadf71fe0091c984979918`，SHA-1 为 `2cd503cac010acd923ab7b6d40ab860ce7b03c7a`，与 registry `dist.shasum` 一致。两份 manifest 和其指向的 1,114 个不同 `sourceFile` 逐字节一致。registry 的该版本元数据未列 `gitHead`。 [npm tarball](https://registry.npmjs.org/@jackwener/opencli/-/opencli-2.0.3.tgz) · [npm Registry 元数据](https://registry.npmjs.org/@jackwener%2Fopencli/2.0.3) · [cli-manifest.json](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json)
- **远端离线实测**。仅在 npm 解包目录用 `npm install --ignore-scripts --no-audit --no-fund --package-lock=false --omit=dev` 装运行依赖，退出 0。Node v25.8.1 下在隔离目录运行 `--help` 和 `list --limit 2`，均退出 0。前者默认是文本，后者为 JSON，`total=1291`、`nextOffset=2`。无限定站点的 `list` 还枚举 CLI 自身子命令，按对象去重后再分页，因此 manifest 的内置适配器口径为 1,225 条。额外用 `list --limit 2000` 验证参数错误，返回 JSON 和退出码 2。CLI 实测以 `CI=1` 关闭版本查询，浏览器、daemon 和站点均未启动或访问。 [src/commands/list.ts:13–48](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commands/list.ts#L13-L48) · [src/main.ts:93–129](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/main.ts#L93-L129) · [src/update-check.ts:185–216](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/update-check.ts#L185-L216)

## 1. 架构与部署

| 路径 | 命令与行为 | 实现证据 |
| --- | --- | --- |
| Node 直跑 | manifest `browser: false` 的命令由 Node 执行 `func(args)` 或对应 pipeline。站点 HTTP、官方 API、文件读写等行为由命令自身决定。 | [src/execution.ts:140–160](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L140-L160) |
| Browser Bridge | CLI 用 HTTP 到本机 daemon，扩展通过 WebSocket 连接 daemon。首个浏览器命令按需启动 daemon。扩展负责 profile 路由、标签租约和 Chrome 原生操作。浏览器适配器默认走这条路。`opencli browser ...`（含 `open`、`eval`、`tab`、`bind`、`chrome describe/call`）固定走 Bridge，`doctor` 也检查扩展通路。 | [src/runtime.ts:8–15](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/runtime.ts#L8-L15) · [src/browser/bridge.ts:26–67](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/bridge.ts#L26-L67) · [src/commands/browser.ts:260–288](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commands/browser.ts#L260-L288) · [原生 Chrome 命令](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commands/browser.ts#L819-L839) · [src/doctor.ts:79–108](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/doctor.ts#L79-L108) |
| CDP 直连 | 浏览器适配器设置 `OPENCLI_CDP_ENDPOINT` 后改走 `CDPBridge`，绕开 daemon 与扩展。HTTP endpoint 读取 `/json` 后选择一个页面，WS endpoint 直接连一个页面 target。`OPENCLI_CDP_TARGET` 仅在 HTTP 发现时按标题或 URL 做大小写无关的字面子串加权，未命中仍可能选中其他页面。manifest 无扩展必需字段，逐命令兼容性取决于其实现调用。 | [src/runtime.ts:8–15](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/runtime.ts#L8-L15) · [src/browser/cdp.ts:58–103](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L58-L103) · [目标选择](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L551-L593) · [用户报告 #2813](https://github.com/jackwener/OpenCLI/issues/2813) |

按源码判断，`pinduoduo search` 和 `jd search` 的主路径可由 CDP 提供导航、等待与页面求值，尚未实测站点。浏览器无关的 `12306 trains` 直接走 Node。`browser tab`、`browser bind` 和 `browser chrome` 等通用命令须扩展。部分适配器会根据标签操作能力改变分支，例如 `google images` 只在支持新标签和活动页选择时使用新标签。 [拼多多](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/pinduoduo/search.js#L45-L70) · [京东](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/jd/search.js#L7-L31) · [12306](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/12306/trains.js#L103-L123) · [Google Images](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/google/images.js#L39-L58) · [Browser Bridge 标签文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md#L34-L90)

**CDP 能力差异**。

| 项目 | v2.0.3 源码行为 |
| --- | --- |
| Cookie 和站点登录态 | `getCookies({ url })` 使用 `Network.getCookies`。省略 URL 时使用 `Storage.getCookies`，可以按 domain 过滤。页面内请求仍在所连接 Chrome 的 profile 中执行，可使用该 profile 的现有站点会话。 [src/browser/cdp.ts:243–276](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L243-L276) · [src/browser/base-page.ts:207–260](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/base-page.ts#L207-L260) |
| 网络响应捕获 | 实现了 `Network.enable`、请求/响应事件、响应体读取及捕获缓冲区。共享基类还提供页面内 interceptor。捕获状态属于当前 `CDPPage` 和连接。扩展的按标签捕获、跨 CLI 连接的工具状态及 `opencli browser network` 走 Bridge。 [src/browser/cdp.ts:334–493](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L334-L493) · [src/browser/base-page.ts:1204–1225](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/base-page.ts#L1204-L1225) · [src/commands/browser.ts:260–278](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commands/browser.ts#L260-L278) |
| 多标签和租约 | `tabs()` 返回空列表，`selectTab()` 为空实现，`CDPPage` 没有 Bridge 的新建/关闭标签方法。每次执行结束关 WS，标签是 Chrome 本身的，CLI 不分配隔离标签、profile 租约或前后台窗口。两个调用可能选中同一 target 并互相导航。依赖多标签或扩展原生能力的命令应视为 Bridge 专用，直到逐条验证。 [src/browser/cdp.ts:140–151](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L140-L151) · [src/browser/cdp.ts:520–534](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L520-L534) · [Bridge 标签方法](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/page.ts#L209-L271) · [src/runtime.ts:63–81](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/runtime.ts#L63-L81) |

**Linux 常驻 Chrome 配置**。以下为配置说明，未执行。两条路径均由 PA 的 Xvfb 会话启动有界面的 Chrome for Testing 或 Chromium，使用固定、非默认的 `--user-data-dir`，用户通过 noVNC 完成登录。Chrome 136 起普通 Chrome 调试默认数据目录时会忽略远程调试参数，Chrome for Testing 保留原行为。 [Chrome 官方说明](https://developer.chrome.com/blog/remote-debugging-port) · [OpenCLI 的 Chrome/Xvfb 说明](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/advanced/remote-chrome.md#L50-L64)

- **Bridge**。用类似 `DISPLAY=:99 chromium --user-data-dir=/data/pa-work/pa-browser/chrome-profile` 的命令启动浏览器。在这个 profile 里手动载入 release 的 `opencli-extension-v1.0.27.zip` 解包目录，或在支持的 Chrome 上通过 Chrome Web Store 安装。同机运行匹配版本 CLI，保持 `OPENCLI_CDP_ENDPOINT` 未设置。首个 Bridge 命令自动启 daemon，可用 `opencli doctor` 确认。存在多个扩展 profile 时用 `--profile` 或 `OPENCLI_PROFILE` 显式选择。 [扩展安装与诊断](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md#L5-L30) · [README profile 说明](https://github.com/jackwener/OpenCLI/blob/v2.0.3/README.md#L84-L103) · [发布附件](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)
- **CDP**。在同样的浏览器启动命令上增加 `--remote-debugging-port=9222`，调试端口仅留在回环。预留专用页面，CLI 用 `OPENCLI_CDP_ENDPOINT=http://127.0.0.1:9222` 或指向该页面的 WS URL。通过隧道连接时，需要让 `/json` 返回的页面 WS 地址也能从 CLI 所在机器到达。验证连接用 `/json/version` 和 `/json`，再用选定的、已审核的适配器验证。`doctor` 和 `opencli browser` 的结果属于 Bridge。 [OpenCLI Remote Chrome](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/advanced/remote-chrome.md#L11-L48) · [Chrome 官方本地端口转发文档](https://developer.chrome.com/docs/devtools/remote-debugging/local-server/) · [src/browser/cdp.ts:71–83](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L71-L83)

## 2. 适配器清单与统计

按官方 manifest 主命令计数，**171 个 site、1,225 条命令**，另有 25 个别名声明。共 **918 读、307 写**，**931 条要求浏览器、294 条无需浏览器**。`strategy` 是执行类别，`access` 是适配器声明的读写类型，`browser` 是独立布尔字段。例如 `public` 同时有需浏览器及无需浏览器的命令。 [cli-manifest.json](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json) · [src/manifest-types.ts:10–43](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/manifest-types.ts#L10-L43) · [src/registry.ts:170–211](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/registry.ts#L170-L211)

| strategy | 读 · 无浏览器 | 读 · 有浏览器 | 写 · 无浏览器 | 写 · 有浏览器 | 合计 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `public` | 274 | 44 | 14 | 7 | 339 |
| `local` | 6 | 0 | 0 | 0 | 6 |
| `cookie` | 0 | 543 | 0 | 245 | 788 |
| `intercept` | 0 | 22 | 0 | 0 | 22 |
| `ui` | 0 | 29 | 0 | 41 | 70 |
| 合计 | 280 | 638 | 14 | 293 | 1,225 |

manifest 无取数机制标签，本版提交的 JSON 中也没有 `pipeline` 实例。附录脚本用 manifest 确定命令，再静态扫描对应 JS、可追踪的本地辅助函数和源码中的 pipeline。以下是**调用证据命中数**，允许重叠。DOM 检测包括页面状态判断，UI 点击包括用于读取的点击，运行时实际走哪个分支需实测。只读取页面 JS 状态、动态拼接脚本等路径可能不命中。221 条命中多类，187 条未命中任何一类，全部 931 条浏览器命令匹配到注册入口。 [src/build-manifest.ts:110–131](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/build-manifest.ts#L110-L131) · [src/execution.ts:107–148](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L107-L148) · [clis 源码目录](https://github.com/jackwener/OpenCLI/tree/v2.0.3/clis)

| 静态命中 | 命令数 | 判据 |
| --- | ---: | --- |
| 页面内 fetch 接口 | 329 | 页面内 `fetch`、`fetchJson`、浏览器 pipeline 的 `fetch` |
| 拦截网络响应 | 36 | 页面 interceptor、浏览器响应捕获或 pipeline 的 `intercept` |
| DOM 抽取或读取 | 492 | DOM 查询、文本或 HTML 属性、快照或抽取方法 |
| UI 点击 | 158 | 源码或页面脚本的点击方法、pipeline 的 `click` |

下表以 `strategy/有无浏览器` 分组，列名给出 `access`。括号内是别名，写列列出本版标为 `write` 的命令。涉及平台接口签名的路径，**依赖页面自身接口/签名，易失效**。 [manifest 字段](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/manifest-types.ts#L10-L43) · [站点适配器源码](https://github.com/jackwener/OpenCLI/tree/v2.0.3/clis)

| 平台 / site | 读 `read` | 写 `write` |
| --- | --- | --- |
| 小红书 [`xiaohongshu`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L41516-L42541) | **cookie/有** `comments`、`creator-note-detail`、`creator-notes`、`creator-notes-summary`、`creator-profile`、`creator-stats`、`download`、`draft-open`、`drafts`、`feed`、`liked`、`note`、`saved`、`search`、`user`、`whoami`<br>**intercept/有** `notifications` | **cookie/有** `ask`、`comment`、`comment-delete`、`delete-note`、`draft-clear`、`draft-delete`、`follow`、`login`、`publish`、`unfollow` |
| B站 [`bilibili`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L2610-L3437) | **cookie/有** `comments`、`creator-stats`、`download`、`dynamic`、`feed`、`feed-detail`、`following`、`history`、`hot`、`me`、`ranking`、`search`、`subtitle`、`summary`、`user-videos`、`video`、`whoami` | **cookie/有** `comment`、`favorite`、`follow`、`login`、`unfollow` |
| 微博 [`weibo`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L39197-L39633) | **cookie/有** `comments`、`favorites`、`feed`、`hot`、`me`、`post`、`search`、`user`、`user-posts`、`whoami` | **cookie/有** `delete`、`login`<br>**ui/有** `publish` |
| 知乎 [`zhihu`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L44723-L45590) | **cookie/有** `answer-comments`、`answer-detail`、`collection`、`collections`、`download`、`followers`、`following`、`hot`、`pins`、`question`、`recommend`、`search`、`user`、`user-answers`、`user-articles`、`whoami` | **cookie/有** `answer`、`comment`、`favorite`、`follow`、`like`、`login` |
| 淘宝 [`taobao`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L34583-L34818) | **cookie/有** `cart`、`detail`、`reviews`、`search`、`whoami` | **cookie/有** `add-cart`、`login` |
| 京东 [`jd`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L17836-L18085) | **cookie/有** `cart`、`detail`、`item`、`reviews`、`search`、`whoami` | **cookie/有** `add-cart`、`login` |
| 拼多多 [`pinduoduo`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26871-L26910) | **cookie/有** `search` | — |
| 铁路 12306 [`12306`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L2-L348) | **cookie/有** `me`、`orders`、`passengers`、`whoami`<br>**public/无** `price`、`stations`、`train`、`trains` | **cookie/有** `login` |
| 大众点评 [`dianping`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L8582-L8708) | **cookie/有** `search`、`shop`（`detail`）、`whoami` | **cookie/有** `login` |
| 闲鱼 [`xianyu`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L40908-L41326) | **cookie/有** `inbox`、`item`、`messages`、`search`、`whoami` | **cookie/有** `chat`、`login`、`publish`、`reply` |
| 抖音 [`douyin`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L9795-L10479) | **cookie/有** `activities`、`collections`、`detail`、`drafts`、`hashtag`、`location`、`profile`、`search`、`stats`、`user-videos`、`videos`、`whoami` | **cookie/有** `delete`、`draft`、`login`、`publish`、`update` |
| X [`twitter`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L36415-L38259) | **cookie/有** `article`、`bookmark-folder`、`bookmark-folders`、`bookmarks`、`collection`、`device-follow`、`download`、`following`、`likes`、`list-members`、`list-tweets`、`lists`、`profile`、`search`、`thread`、`timeline`、`trending`、`tweets`、`whoami`<br>**intercept/有** `followers`、`notifications` | **ui/有** `accept`、`block`、`bookmark`、`delete`、`follow`、`follow-batch`、`hide-reply`、`like`、`list-add`、`list-add-batch`、`list-delete`、`list-remove`、`list-remove-batch`、`mute-word`、`post`、`quote`、`reply`、`reply-dm`、`retweet`、`unblock`、`unbookmark`、`unfollow`、`unlike`、`unretweet`<br>**cookie/有** `list-create`、`login` |
| 豆瓣 [`douban`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L9053-L9497) | **cookie/有** `book-hot`、`download`、`marks`、`movie-hot`、`photos`、`reviews`、`search`、`subject`、`top250`、`whoami` | **cookie/有** `login` |
| 贴吧 [`tieba`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L34877-L35036) | **public/有** `hot`<br>**cookie/有** `posts`、`read`、`search` | — |
| 微信公众号 [`weixin`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L39634-L39817) | **cookie/有** `download`、`drafts`<br>**public/有** `search` | **cookie/有** `create-draft` |
| 小宇宙 [`xiaoyuzhou`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L42542-L42769) | **local/无** `download`、`episode`、`history`、`podcast`、`podcast-episodes`<br>**public/无** `transcript` | — |
| 携程 [`ctrip`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L7184-L7857) | **cookie/有** `attraction`、`bus`、`cruise`、`ferry`、`flight-round`、`hotel`、`hotel-search`、`package`、`tour`、`train`、`whoami`<br>**intercept/有** `flight`<br>**public/无** `hotel-suggest`、`search` | **cookie/有** `login` |
| Trip.com [`trip`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L35769-L36328) | **cookie/有** `attraction`、`car`、`deals`、`flight`、`flight-round`、`hotel`、`hotel-search`、`tour`、`train`、`transfer`<br>**public/无** `package`、`search` | — |
| RedNote [`rednote`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L30755-L31054) | **cookie/有** `comments`、`download`、`feed`、`note`、`notifications`、`search`、`user`、`whoami` | **cookie/有** `login` |
| TikTok [`tiktok`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L35037-L35614) | **cookie/有** `creator-videos`、`explore`、`following`、`friends`、`live`、`notifications`、`profile`、`search`、`user`、`whoami` | **cookie/有** `comment`、`follow`、`like`、`login`、`save`、`unfollow`、`unlike`、`unsave` |
| 微信视频号 [`wechat-channels`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L39079-L39196) | **cookie/有** `whoami` | **cookie/有** `login`、`publish` |

美团未查到独立 `meituan` 适配器。大众点评命令的文档中提及美团验证域名。 [全量 manifest](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json) · [大众点评文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/adapters/browser/dianping.md#L53-L66)

其他 150 个 site、其全部命令及写操作见附录 A。

## 3. PA 的读写边界

- 每条适配器必须声明 `access: 'read' | 'write'`，注册时验证枚举，`list` 也会显示该字段。执行器用它做持久会话写锁。未查到 v2.0.3 提供全局只读、按站点或命令允许清单、逐次确认等策略。上游 [#1595](https://github.com/jackwener/OpenCLI/issues/1595) 提出这些能力。适配器注册及执行时会加载 JS，标签来自作者。 [src/registry.ts:184–211](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/registry.ts#L184-L211) · [src/execution.ts:255–295](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L255-L295) · [src/commanderAdapter.ts:34–64](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commanderAdapter.ts#L34-L64)
- PA 可从固定版本 manifest 提取 `site`、`name`、`aliases`、`access`、`browser`、`strategy`、`domain`、`args`、`sourceFile`、`modulePath`。按主命令解析别名，用审核清单约束命令及参数，再以参数数组调用 CLI。默认拒绝 `write`、未列出的命令和通用 `browser`、`adapter`、`plugin`、`daemon` 命令。若开放写命令，用户逐次确认站点、动作、对象与内容。账号登录由用户操作。`domain` 是元数据和预导航输入，调用范围须另行隔离。 [src/manifest-types.ts:10–43](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/manifest-types.ts#L10-L43) · [src/registry.ts:184–205](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/registry.ts#L184-L205) · [src/main.ts:93–124](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/main.ts#L93-L124)
- PA 应让代理只接触包装器，使用隔离的 OS 用户及受控的适配器目录。用户本地适配器会覆盖内置命令，插件又可覆盖两者，直接开放 CLI 或 daemon 会绕开包装器。即使 `access=read`，下载等命令仍可在本地写文件，`public` 也只描述策略，具体副作用按源码审核。 [src/main.ts:105–124](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/main.ts#L105-L124) · [src/discovery.ts:198–246](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/discovery.ts#L198-L246) · [clis/bilibili/download.js](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/bilibili/download.js)

## 4. 输出、错误、超时和重试

- 适配器默认用 stdout 输出 `{"ok":true,"data":...}`。失败也走 stdout，结构为 `{"ok":false,"error":{"code":"...","message":"...","exitCode":2}}`，可带 `hint`、详情、`outcome:"unknown"` 或顶层 `trace`。日志、verbose 堆栈、成功 trace 的路径用 stderr。文本/表格/YAML/CSV 等由 `-f` 显式选择，原始导出和持续跟随命令有各自输出。PA 应同时读取进程退出状态与 JSON envelope。 [src/command-output.ts:16–48](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/command-output.ts#L16-L48) · [src/commanderAdapter.ts:55–63、120–148](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commanderAdapter.ts#L120-L148) · [v2.0.0 格式变更](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.0)
- 退出码为 `0` 成功、`1` 通用异常、`2` 用法、`66` 显式空结果、`69` 浏览器不可用、`75` 临时失败如运行超时或会话忙、`77` 登录或权限、`78` 配置、`130` 中断。返回 `[]` 或 `null` 的适配器仍可得到 `ok:true` 和退出 0。 [src/errors.ts:25–35、84–151](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/errors.ts#L84-L151) · [退出码文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/exit-codes.md#L5-L15) · [src/commanderAdapter.ts:120–138](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commanderAdapter.ts#L120-L138)

| 站点状态 | 源码表现 |
| --- | --- |
| 登录过期 | 京东可识别登录跳转并报 `AUTH_REQUIRED/77`，B 站 helper 会将特定返回分类为登录或权限问题。通用的 `LOGIN_WALL/77` 还可能来自 HTML 限流或验证页。 [京东页面状态](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/jd/page-state.js#L35-L45) · [B 站错误处理](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/bilibili/utils.js#L258-L279) · [src/errors.ts:186–204](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/errors.ts#L186-L204) |
| 验证码或安全验证 | 京东、淘宝、小红书的特定路径报 `SECURITY_BLOCK`，通用 `CliError` 默认退出 1。拼多多页面没有渲染预期数据时可能报 `EMPTY_RESULT/66`。PA 应停止并交回用户处理。 [京东](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/jd/page-state.js#L35-L45) · [淘宝](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/taobao/page-state.js#L26-L34) · [小红书](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/xiaohongshu/risk-control.js#L76-L85) · [拼多多](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/pinduoduo/search.js#L83-L98) |
| 空数据和未渲染 | 12306 查不到车次会抛 `EMPTY_RESULT`，淘宝搜索某些结果结构走 `[]`，拼多多 `EMPTY_RESULT` 也可能是首屏尚未完成。用户公开报告京东首轮搜索出现空结果，小红书收藏可能只返回部分数据。包装器应保留空结果状态和来源，关键字段缺失时按命令的契约判定。 [12306](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/12306/trains.js#L138-L151) · [淘宝](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/taobao/search.js#L90-L98) · [拼多多](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/pinduoduo/search.js#L83-L98) · [用户报告 #2842](https://github.com/jackwener/OpenCLI/issues/2842) · [用户报告 #2847](https://github.com/jackwener/OpenCLI/issues/2847) |
| 限流 | 未查到统一限流类型和退出码。Reddit、DBLP 等显式映射 HTTP 429 为 `RATE_LIMITED`，其他适配器可能报通用 HTTP 或执行错误。 [Reddit](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/reddit/api.js#L20-L31) · [Reddit 类型映射](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/reddit/api.js#L60-L70) · [DBLP](https://github.com/jackwener/OpenCLI/blob/v2.0.3/clis/dblp/browser.js#L92-L99) |

- `--trace off|on|retain-on-failure` 默认为 `off`。浏览器命令可保存动作、页面状态、网络、控制台和截图。工件位于 `~/.opencli/profiles/<context>/traces/<id>/`，有字段脱敏，站点正文和截图仍可能含私密内容。失败可在 JSON 里带 trace 回执。 [src/execution.ts:303–324、505–573](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L505-L573) · [src/observation/artifact.ts:28–95](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/observation/artifact.ts#L28-L95) · [src/observation/redaction.ts:25–72](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/observation/redaction.ts#L25-L72)
- 默认浏览器连接 45 秒、适配器运行 60 秒，两者分别可用 `OPENCLI_BROWSER_CONNECT_TIMEOUT`、`OPENCLI_BROWSER_COMMAND_TIMEOUT` 设置。只有声明 `timeout` 参数的适配器接受对应覆盖。队列等待从预算扣除，运行上限另加 30 秒收尾余量。预导航发生在运行计时前，daemon 单次动作另有默认 120 秒预算。无浏览器命令未声明 `timeout` 时没有通用运行上限。运行超时是 Promise 竞速，后台工作可能继续。 [src/browser/config.ts:3–15](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/config.ts#L3-L15) · [src/execution.ts:325–391](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L325-L391) · [超时参数](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L672-L696) · [daemon 客户端超时](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/daemon-client.ts#L119-L145)
- Bridge 单个动作最多 4 次传输尝试，同 ID 去重，且仅明确尚未执行页面代码的一类错误允许一次新 ID 重试。页面层另处理部分导航中断，写操作可调用 `evaluateOnce`。未知执行结果及共享时限耗尽不会被通用传输层重试，CDP 的 `evaluateOnce` 直接执行。PA 对写操作超时或未知结果应先请用户核对状态。 [src/browser/daemon-client.ts:168–191、330–350](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/daemon-client.ts#L330-L350) · [src/browser/page.ts:167–191](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/page.ts#L167-L191) · [src/browser/cdp.ts:258–260](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L258-L260)

## 5. 并发、标签与限速

- 默认适配器标签是一次性的，命令结束释放。会话优先级为 `--site-session` → `OPENCLI_SITE_SESSION` → 命令 `siteSession` → `ephemeral`。`persistent` 按 site 复用固定标签并免标签空闲回收，适配器默认 `background`，可用 `--window foreground|background` 或 `OPENCLI_WINDOW` 改，个别命令默认前台。`--keep-tab true` 可让临时会话留待回收。独立 `browser` 命令用命名会话，扩展默认空闲 10 分钟，临时适配器标签默认 30 秒。 [src/execution.ts:398–429、594–669](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L594-L669) · [扩展 idle 规则](https://github.com/jackwener/OpenCLI/blob/v2.0.3/extension/src/background.ts#L430-L445) · [浏览器会话文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md#L55-L73)
- `OPENCLI_SITE_SLOTS` 格式为逗号分隔的 `site:poolSize[:minMs[-maxMs]]`，池大小 1–32，按 Chrome context 和站点独立。槽位是独占的持久标签，读写均排队，FIFO，空位和限速窗口同时满足时发放。可选间隔及抖动控制每站两次运行开始之间的间隔，作用限于运行级节流。默认等待 60 秒，活动中的池要求调用者配置一致。显式 `--site-session ephemeral` 跳过池，CDP 配池时会报参数错误。 [src/execution.ts:218–227、621–645](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L621-L645) · [src/site-slots.ts:45–63、154–175](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/site-slots.ts#L154-L175) · [会话复用文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/developer/ts-adapter.md#L163-L205)
- **同站双 agent**。临时会话各有标签。持久无池时共享标签，两个读命令可互相导航，读和写也可以相遇。两个写命令碰到同一持久会话时，daemon 按 profile、surface、session 仲裁，冲突快速失败。槽位池大小为 1 时，两个调用串行，槽位租约空闲 TTL 为 45 秒，仍有动作在途时保留租约。 [src/execution.ts:265–294](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L265-L294) · [src/daemon.ts:429–475](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/daemon.ts#L429-L475) · [src/session-lease.ts:25–27、99–121](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/session-lease.ts#L99-L121)
- **不同站双 agent**。默认各有标签，池和锁各自计算，共用同一 Chrome profile 的登录态与适配器窗口。即使每站池大小为 1，另一站启动也可能切走活动标签，使依赖前台渲染的命令停滞。PA 可对这类命令跨站串行。CDP 没有上述池和写锁，应避免两个进程驱动同一 target。 [会话复用文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/developer/ts-adapter.md#L185-L204) · [src/execution.ts:218–227](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L218-L227) · [src/browser/cdp.ts:71–83](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L71-L83)

## 6. 安全与网络边界

- daemon 固定监听 `127.0.0.1:19825`，并尽力监听 `[::1]:19825` 兼容旧扩展。未查到共享密钥、固定扩展 ID 校验或独立的 HTTP Host 检查。HTTP 检查 Origin，拒绝普通网页来源，除健康探针外要求 `X-OpenCLI` 请求头，正常命令无跨源授权。WebSocket 接受扩展来源或无 Origin 的连接。普通网页受浏览器 Origin/preflight 约束，同机进程的访问权限由能否连到回环端口决定。官方文档明确把这个端口视作浏览器会话权限。 [src/constants.ts:6–35](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/constants.ts#L6-L35) · [src/daemon.ts HTTP 检查](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/daemon.ts#L263-L306) · [WebSocket 校验](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/daemon.ts#L551-L564) · [回环绑定](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/daemon.ts#L649-L666) · [官方远端编排说明](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/remote-orchestration.md#L11-L23)
- 扩展是 MV3，权限包括 `debugger`、`tabs`、`cookies`、`activeTab`、`alarms`、`storage`、`tabGroups`、`downloads`，主机范围为 `<all_urls>`。回环只限制网络可达性。PA 应给浏览器独立 profile，并确保代理进程无法直接接触控制端口。 [extension/manifest.json:1–22](https://github.com/jackwener/OpenCLI/blob/v2.0.3/extension/manifest.json#L1-L22) · [官方远端编排说明](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/remote-orchestration.md#L11-L23)
- 官方 Mac 借用路线是在 Mac 保留 Chrome、扩展及 daemon，从 Mac 用 SSH `-R` 把服务器回环 19825 转发到 Mac 回环 19825。可显式使用 `-R 127.0.0.1:19825:127.0.0.1:19825`，部署时应核对服务器实际绑定并保证端口空闲，CLI 和 daemon 版本配对。远端有独立本地 daemon 时也占用 19825。CDP 可用同样的回环转发思路连接 9222，官方 Remote Chrome 文档给的是反方向布局下的 `-L`。PA 的 Mac 路线尚未实测。 [官方 SSH 反向隧道](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/remote-orchestration.md#L21-L68) · [CDP 端口转发](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/advanced/remote-chrome.md#L21-L38) · [daemon 版本判断](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/daemon-version.ts)
- 插件依赖安装使用 `npm install --omit=dev --ignore-scripts`。已安装插件的 JS 在正常 CLI 启动发现时通过动态 import 执行，具有 CLI 用户权限。仅对外层命令过滤无法隔离插件代码。用户的自定义 JS 适配器也有这个边界。 [src/plugin.ts:563–583](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/plugin.ts#L563-L583) · [src/discovery.ts:166–190、229–246](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/discovery.ts#L229-L246) · [历史 issue #1753](https://github.com/jackwener/OpenCLI/issues/1753)
- 项目方隐私文档称扩展无遥测，扩展与 daemon 走本地。CLI 源码会后台查 npm Registry 和 GitHub Releases，默认成功后一日再查，携带 CLI 版本 UA，`CI=1` 可禁用。查到的是本地缓存与更新提示，未查到 npm CLI 自行升级或统一上传站点数据的代码。适配器会按实现访问站点或第三方服务，显式插件操作可访问 GitHub/npm。Chrome Web Store 更新机制属于浏览器。未做实机流量审计。 [项目方 PRIVACY.md](https://github.com/jackwener/OpenCLI/blob/v2.0.3/PRIVACY.md#L9-L47) · [src/update-check.ts:22–28、104–125](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/update-check.ts#L104-L125) · [版本查询实现](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/update-check.ts#L166-L216) · [官方插件文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/plugins.md)
- GitHub 项目安全公告页未查到已发布公告。公开 issue 有扩展身份校验 [#2573](https://github.com/jackwener/OpenCLI/issues/2573)、本地 WS 校验 [#395](https://github.com/jackwener/OpenCLI/issues/395)、策略与 daemon 认证提议 [#1595](https://github.com/jackwener/OpenCLI/issues/1595)、历史插件安装脚本 [#1753](https://github.com/jackwener/OpenCLI/issues/1753)。v2.0.3 更新 undici 至 7.30.1，发布说明将其列为依赖安全修复。 [GitHub 安全公告页](https://github.com/jackwener/OpenCLI/security/advisories) · [v2.0.3 发布说明](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3)

## 7. 反检测代码及停用方式

- `src/browser/stealth.ts` 存在，Browser Bridge 的 `Page.goto()` 默认注入，`waitUntil:'none'` 分支也会尝试注入。CDP 的 `CDPBridge.connect()` 在连接时无条件注册新文档注入。`OPENCLI_CDP_INIT_SCRIPT` 是额外脚本入口。发布版未查到关闭内置注入的运行开关，也未查到其他全局调用 `generateStealthJs()` 的生产入口。站点定制代码未做全面排查。 [Browser Bridge 注入位置](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/page.ts#L116-L151) · [CDP 注入位置](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L64-L103)
- 直接可行的是只开放审核过的 `browser:false` 命令。若要保留浏览器适配器，最小补丁点是移除 `page.ts` 导航的两处注入并保留 DOM 等待，移除 `cdp.ts` 连接处的内置注入。每次跟进发布需复查新增注入路径，并回归测试导航、会话和获准适配器。Bridge 上只操作已打开标签且全程不触发 `Page.goto()` 的调用不会走这两个导航分支，但这种用法不适合作为整组站点适配器的保证。 [src/execution.ts:155–160、325–338](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/execution.ts#L325-L338) · [Browser Bridge 注入位置](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/page.ts#L116-L151) · [CDP 注入位置](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/cdp.ts#L90-L103)

## 8. 适配器编写与维护

- **技能清单**。包内 `opencli skills list/read` 枚举四个 `opencli-*` 技能，分别是 `opencli-adapter-author`、`opencli-autofix`、`opencli-browser`、`opencli-usage`。源码另带 `smart-search`，CLI 的技能过滤规则只收 `opencli-`。本版未查到独立的 `opencli-explorer`，探索入口由浏览器技能和 `browser network --static` 等工具承接。2.0.0 已移除站点 sitemap 和原有 discover/analyze 流程。 [技能源码目录](https://github.com/jackwener/OpenCLI/tree/v2.0.3/skills) · [src/skills.ts:29–53](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/skills.ts#L29-L53) · [v2.0.0 变更](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.0)
- **编写流程**。作者技能要求先收集可验证的站点页面或接口证据，再用 `adapter init site/command` 生成普通 JS，并填写参数、输出及 `access`。仓库放在 `clis/<site>/`，用户适配器放在 `~/.opencli/clis/<site>/<command>.js`。文件可被自动发现，没有内置草稿、审批、晋升流程。v2.0.3 的探索工具是 Bridge 命令，PA 需套用第 7 节边界。 [作者技能](https://github.com/jackwener/OpenCLI/blob/v2.0.3/skills/opencli-adapter-author/SKILL.md#L7-L86) · [脚手架实现](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commands/adapter.ts#L213-L274) · [浏览器探索文档](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md#L92-L105)
- **验证**。`adapter check` 做定义检查。`adapter test site/command` 调用真实 CLI，子进程超时为 30 秒，可能执行真实写操作。它可比较或生成可选 fixture，路径为 `~/.opencli/sites/<site>/verify/<command>.json`，支持 `--write-fixture`、`--update-fixture`、`--no-fixture`。已加载的适配器模块拥有正常 Node 权限，fixture 仅断言结果。旧的 `browser verify` 已被这组命令替代。 [src/commands/adapter.ts:275–339](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commands/adapter.ts#L275-L339) · [fixture 路径](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/browser/verify-fixture.ts#L110-L130) · [v2.0.0 迁移](https://github.com/jackwener/OpenCLI/releases/tag/v2.0.0)
- **沉淀及回退**。`opencli-autofix` 是供 agent 读取的修复流程，指导用 trace 的 `adapterSourcePath` 定位，补丁后重测，验证后可报告上游。`adapter eject` 可把发布版站点复制为本地覆盖，`adapter status` 查覆盖，`adapter reset <site>` 会删除整个本地站点覆盖。PA 可用版本受控的隔离目录保存审核过的读适配器，失败时撤回覆盖并暂停该命令，等人工复查。未查到原生只读生成约束、自动发布审批或自动回滚。生成的 JS 可能以 CLI 权限执行任意操作并继承浏览器登录态，平台改版也会使 fixture 和适配器失效。 [autofix 技能](https://github.com/jackwener/OpenCLI/blob/v2.0.3/skills/opencli-autofix/SKILL.md#L157-L215) · [覆盖及回退实现](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/commands/adapter.ts#L112-L208) · [本地发现与加载顺序](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/main.ts#L105-L124)

## 9. 维护、发布和许可

- **发布频率**。GitHub Releases 近 90 天有 4 个 CLI release，`v2.0.0`、`v2.0.1`、`v2.0.2`、`v2.0.3`，集中于 10 月 17 日至 11 月 8 日。npm Registry 的稳定版本发布时间在此窗口有 5 个，另含 9 月 23 日的 `1.8.8`，其 GitHub release 在 8 月 30 日。两口径按各自记录计算。 [GitHub Releases](https://github.com/jackwener/OpenCLI/releases) · [v1.8.8 release](https://github.com/jackwener/OpenCLI/releases/tag/v1.8.8) · [npm Registry 的 time 元数据](https://registry.npmjs.org/@jackwener%2Fopencli)
- **近 90 天活动**。2026-09-01 至 2026-11-29 含首尾，共 96 个默认分支提交，Git 同期无 merge commit。GitHub 公共检索 API 返回 120 个新建 issue 和 297 个新建 PR，涵盖全部状态，两个查询的 `incomplete_results` 均为 false。提交中 68 个符合 Conventional Commits 的 `fix` 标题，44 个同时触及适配器 JS，占全部提交 **45.8%**、占 `fix` 提交 **64.7%**。依据 `%aN` 有 24 个作者名，第一名 `jakevin` 46 个（47.9%），前三名合计 60 个（62.5%）。这是提交作者集中度。 [GitHub 默认分支提交](https://github.com/jackwener/OpenCLI/commits/main/) · [issue 计数查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Aissue%20created%3A2026-09-01..2026-11-29&per_page=1) · [PR 计数查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Apr%20created%3A2026-09-01..2026-11-29&per_page=1)
- **计数规则**。另取默认分支无检出的浅历史，远端核对 HEAD 为 `9bc5f5ca132ec4d4e48d7ee517d4303bf159e8e8`。用 `git log --since-as-filter=<起点> --until=<终点> --no-merges --no-renames --name-only --format='%H %cI %aN %s'` 读取，以提交者时间划窗。六个月窗口为 **2026-05-30 至 2026-11-29** 含首尾，分支全量 403 个非合并提交。修复数匹配标题 `^fix(?:\\([^)]*\\))?!?:`，另要求改动 `clis/<site>/` 或历史的 `src/clis/<site>/` 下非测试/fixture JS。同一提交可命中多个站点。相关 issue 用同期 GitHub 标题命中规范 site 名的总数，可能漏掉标题只使用中文名或正文提及的报告。修复和 issue 数适合比较维护负担，计算实际失败率仍缺每站执行次数与失败次数。 [GitHub 提交历史](https://github.com/jackwener/OpenCLI/commits/main/) · [GitHub issue 查询入口](https://github.com/jackwener/OpenCLI/issues)

| 站点 | 修复提交 | 涉及该站 JS 的提交 | site 名命中 issue 标题 | 一手记录 |
| --- | ---: | ---: | ---: | --- |
| 小红书 | 24 | 37 | 42 | [修复 commit](https://github.com/jackwener/OpenCLI/commit/4d98eba87eef19a3b713558ee259aa6844f3e7ec) · [issue 查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Aissue%20created%3A2026-05-30..2026-11-29%20xiaohongshu%20in%3Atitle&per_page=1) |
| B 站 | 2 | 11 | 1 | [修复 commit](https://github.com/jackwener/OpenCLI/commit/91a34b2cb1293dfe5e451c8f08eae3dfcea7da58) · [issue 查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Aissue%20created%3A2026-05-30..2026-11-29%20bilibili%20in%3Atitle&per_page=1) |
| 微博 | 1 | 3 | 1 | [修复 commit](https://github.com/jackwener/OpenCLI/commit/63db56d07b8c2dc6b8e5288a9b0a2a978e9e8e43) · [issue 查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Aissue%20created%3A2026-05-30..2026-11-29%20weibo%20in%3Atitle&per_page=1) |
| 淘宝 | 1 | 3 | 5 | [修复 commit](https://github.com/jackwener/OpenCLI/commit/c1052f67c0320ac240bfb650be4933101e615eda) · [issue 查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Aissue%20created%3A2026-05-30..2026-11-29%20taobao%20in%3Atitle&per_page=1) |
| 京东 | 1 | 3 | 2 | [修复 commit](https://github.com/jackwener/OpenCLI/commit/36bbbd7f60bd361a96e62e417a28ea09d6c2266b) · [issue 查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Aissue%20created%3A2026-05-30..2026-11-29%20jd%20in%3Atitle&per_page=1) |
| 12306 | 3 | 6 | 0 | [修复 commit](https://github.com/jackwener/OpenCLI/commit/b06ab7780e73d3021e12e0f170086c2d55675776) · [issue 查询](https://api.github.com/search/issues?q=repo%3Ajackwener%2FOpenCLI%20is%3Aissue%20created%3A2026-05-30..2026-11-29%2012306%20in%3Atitle&per_page=1) |

- **许可与第三方数据**。项目代码为 Apache-2.0，分发修改版需依许可证保留相应通知并注明修改。许可证授予对项目作品的权利，项目资料里未查到对站点内容的统一授权。站点数据及已登录账户产生的信息应按各平台条款及数据授权判断。 [LICENSE:65–126](https://github.com/jackwener/OpenCLI/blob/v2.0.3/LICENSE#L65-L126) · [package.json:77–84](https://github.com/jackwener/OpenCLI/blob/v2.0.3/package.json#L77-L84)

## 10. 未查到与需实测

- **未查到**。全局只读或逐次确认、原生域名允许清单、daemon 的身份令牌、关闭全部反检测注入的开关、逐命令 CDP 兼容矩阵、生产站点失败率和各平台数据的统一许可。相关实现与检索口径见第 1、3、6、7、9 节。
- **需实测**。在合规的去注入构建上验证 Linux Xvfb/noVNC 登录和重启持久性、Chrome 版本与扩展兼容、Mac SSH 回环隧道重连和端口冲突、同站双 agent 排队及跨站前台竞争、CDP target 选择与单标签冲突。现有公开用户报告涉及 `browser` 忽略 CDP 变量和 macOS Chrome 158 连接中断。 [用户报告 #2813](https://github.com/jackwener/OpenCLI/issues/2813) · [用户报告 #2864](https://github.com/jackwener/OpenCLI/issues/2864) · [官方回环隧道限制](https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/remote-orchestration.md#L100-L116)
- **需按命令实测**。优先验证拟放行的读取命令，包括登录失效、真实空结果、部分结果、限流，另验证写命令的确认和未知结果处置。此次没有浏览器、站点账号或付费 API 实测。用户报告例见京东搜索和小红书收藏。 [用户报告 #2842](https://github.com/jackwener/OpenCLI/issues/2842) · [用户报告 #2847](https://github.com/jackwener/OpenCLI/issues/2847)

## 附录 A. 其他内置命令

使用第 2 节相同的 `strategy/有无浏览器`、读写分列口径。站点链接定位到对应 manifest 连续区间。

| 平台 / site | 读 `read` | 写 `write` |
| --- | --- | --- |
| [`1688`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L349-L563) | **cookie/有** `assets`、`download`、`item`、`search`、`store`、`whoami` | **cookie/有** `login` |
| [`1point3acres`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L564-L950) | **public/无** `digest`、`forum`、`forums`、`hot`、`latest`、`thread`、`user`<br>**cookie/有** `notifications`、`search`、`whoami` | **cookie/有** `login` |
| [`36kr`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L951-L1071) | **intercept/有** `article`<br>**public/有** `hot`、`search`<br>**public/无** `news` | — |
| [`51job`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L1072-L1333) | **cookie/有** `company`、`detail`、`hot`、`search` | — |
| [`aibase`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L1334-L1359) | **public/有** `news` | — |
| [`amazon`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L1360-L1653) | **cookie/有** `bestsellers`、`discussion`、`movers-shakers`、`new-releases`、`offer`、`product`、`search`、`whoami` | **cookie/有** `login` |
| [`apple-podcasts`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L1654-L1753) | **public/无** `episodes`、`search`、`top` | — |
| [`archive`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L1754-L1917) | **public/无** `item`、`search`、`snapshots`、`wayback` | — |
| [`arxiv`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L1918-L2055) | **public/无** `author`、`paper`、`recent`、`search` | — |
| [`autohome`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L2056-L2119) | **public/无** `brand`（`series`）、`score`（`koubei`、`rating`） | — |
| [`baidu-scholar`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L2120-L2156) | **public/有** `search` | — |
| [`band`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L2157-L2360) | **cookie/有** `bands`、`post`、`posts`、`whoami`<br>**intercept/有** `mentions` | **cookie/有** `login` |
| [`barchart`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L2361-L2547) | **cookie/有** `flow`、`greeks`、`options`、`quote` | — |
| [`bbc`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L2548-L2609) | **public/无** `news`、`topic` | — |
| [`binance`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L3438-L3784) | **public/无** `asks`、`depth`、`gainers`、`klines`、`losers`、`pairs`、`price`、`prices`、`ticker`、`top`、`trades` | — |
| [`bloomberg`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L3785-L4127) | **public/有** `businessweek`<br>**public/无** `crypto`、`economics`、`feeds`、`green`、`industries`、`main`、`markets`、`opinions`、`politics`、`pursuits`、`tech`<br>**cookie/有** `news` | — |
| [`bluesky`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L4128-L4419) | **public/无** `feeds`、`followers`、`following`、`profile`、`search`、`starter-packs`、`thread`、`trending`、`user` | — |
| [`booking`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L4420-L4514) | **public/有** `search` | — |
| [`boss`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L4515-L5162) | **cookie/有** `chatlist`、`chatmsg`、`joblist`、`recommend`、`resume`、`stats`、`whoami`<br>**ui/有** `detail`<br>**intercept/有** `search` | **cookie/有** `batchgreet`、`exchange`、`greet`、`invite`、`login`、`mark`、`send` |
| [`brave`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L5163-L5203) | **public/有** `search` | — |
| [`chaoxing`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L5204-L5368) | **cookie/有** `assignments`、`exams`、`whoami` | **cookie/有** `login` |
| [`chatgpt`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L5369-L6022) | **cookie/有** `deep-research-result`、`detail`、`history`、`new`、`project-list`、`read`、`status`、`whoami` | **cookie/有** `ask`、`ask-file`、`image`、`login`、`model`、`project-file-add`、`send` |
| [`chess`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L6023-L6159) | **ui/有** `analyze`<br>**public/无** `game`、`games`、`stats` | — |
| [`claude`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L6160-L6427) | **cookie/有** `detail`、`history`、`new`、`read`、`status`、`whoami` | **cookie/有** `ask`、`login`、`send` |
| [`cnki`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L6428-L6464) | **cookie/有** `search` | — |
| [`coingecko`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L6465-L6722) | **public/无** `categories`、`coin`、`derivatives`、`exchanges`、`global`、`top`、`trending` | — |
| [`confluence`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L6723-L6924) | **public/无** `page`、`search` | **public/无** `create`、`update` |
| [`coupang`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L6925-L7106) | **cookie/有** `product`、`search`、`whoami` | **cookie/有** `add-to-cart`、`login` |
| [`crates`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L7107-L7183) | **public/无** `crate`、`search` | — |
| [`dblp`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L7858-L8018) | **public/有** `author`、`paper`（`detail`、`view`）、`search`、`venue` | — |
| [`deepseek`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L8019-L8319) | **cookie/有** `detail`、`history`、`new`、`read`、`status`、`usage`、`whoami` | **cookie/有** `ask`、`login`、`send` |
| [`defillama`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L8320-L8391) | **public/无** `protocol`、`protocols` | — |
| [`devto`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L8392-L8581) | **public/无** `latest`、`read`、`tag`、`top`、`user` | — |
| [`dictionary`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L8709-L8785) | **public/无** `examples`、`search`、`synonyms` | — |
| [`dockerhub`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L8786-L8855) | **public/无** `image`、`search` | — |
| [`dongchedi`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L8856-L9052) | **public/无** `koubei`（`reviews`）、`models`（`trims`）、`score`（`rating`）、`search`、`series`（`detail`）、`specs`（`config`） | — |
| [`doubao`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L9498-L9794) | **cookie/有** `detail`、`history`、`meeting-summary`、`meeting-transcript`、`new`、`read`、`status`、`whoami` | **cookie/有** `ask`、`login`、`send` |
| [`dribbble`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L10480-L10874) | **ui/有** `collection`、`designer`、`member`、`portfolio`、`profile`、`service`、`shot`、`shot-detail`<br>**cookie/有** `whoami` | **cookie/有** `login` |
| [`duckduckgo`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L10875-L10961) | **public/有** `search`<br>**public/无** `suggest` | — |
| [`eastmoney`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L10962-L11530) | **public/无** `announcement`、`convertible`、`etf`、`holders`、`index-board`、`kline`、`kuaixun`、`longhu`、`money-flow`、`northbound`、`quote`、`rank`、`sectors`<br>**cookie/有** `hot-rank` | — |
| [`endoflife`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L11531-L11564) | **public/无** `product` | — |
| [`facebook`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L11565-L11965) | **cookie/有** `events`、`feed`、`friends`、`groups`、`marketplace-inbox`、`marketplace-listings`、`memories`、`notifications`、`profile`、`search`、`whoami` | **cookie/有** `add-friend`、`join-group`、`login` |
| [`flathub`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L11966-L12044) | **public/无** `app`、`search` | — |
| [`flomo`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L12045-L12138) | **cookie/有** `memos`、`whoami` | **cookie/有** `login` |
| [`gemini`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L12139-L12533) | **cookie/有** `deep-research-result`、`detail`、`history`、`models`、`new`、`read`、`status`、`whoami` | **cookie/有** `ask`、`deep-research`、`image`、`login` |
| [`geogebra`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L12534-L12804) | **public/有** `info`、`list` | **public/有** `add-circle`、`add-line`、`add-point`、`add-polygon`、`eval`、`hexagon`、`triangle` |
| [`gitee`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L12805-L12946) | **public/有** `search`、`trending`、`user`<br>**cookie/有** `whoami` | **cookie/有** `login` |
| [`github`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L12947-L13002) | **cookie/有** `whoami` | **cookie/有** `login` |
| [`github-trending`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L13003-L13047) | **public/无** `repos` | — |
| [`gmail`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L13048-L13637) | **intercept/有** `attachments`、`drafts`、`important`、`inbox`、`labels`、`search`、`sent`、`snoozed`、`spam`、`starred`、`thread`、`trash`、`unread`<br>**cookie/有** `whoami` | **cookie/有** `login` |
| [`google`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L13638-L13840) | **public/有** `images`、`search`<br>**public/无** `news`、`suggest`、`trends` | — |
| [`google-scholar`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L13841-L13957) | **public/有** `cite`、`profile`、`search` | — |
| [`goproxy`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L13958-L14031) | **public/无** `module`、`versions` | — |
| [`gov-law`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L14032-L14096) | **public/有** `recent`、`search` | — |
| [`gov-policy`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L14097-L14159) | **public/有** `recent`、`search` | — |
| [`grok`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L14160-L14681) | **cookie/有** `detail`、`export`、`export-all`、`history`、`read`、`status`、`whoami` | **cookie/有** `ask`、`delete`、`image`、`login`、`new`、`pin`、`send`、`unpin` |
| [`guazi`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L14682-L14749) | **public/无** `browse`（`list`）、`car`（`detail`） | — |
| [`hackernews`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L14750-L15057) | **public/无** `ask`、`best`、`jobs`、`new`、`read`、`search`、`show`、`top`、`user` | — |
| [`hf`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L15058-L15341) | **public/无** `datasets`、`models`、`paper`、`spaces`、`top`<br>**cookie/有** `whoami` | **cookie/有** `login` |
| [`hltv`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L15342-L16251) | **ui/有** `event-matches`、`match-map`、`match-series`、`player-duel`、`player-form`、`player-map-pool`、`player-matches`、`player-summary`、`player-teammate-impact`、`player-vs-team`、`search`、`team-map-pool`、`team-matches` | — |
| [`homebrew`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L16252-L16362) | **public/无** `cask`、`formula`、`popular` | — |
| [`huodongxing`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L16363-L16435) | **public/有** `events` | — |
| [`hupu`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L16436-L16784) | **public/有** `detail`、`hot`、`search`<br>**cookie/有** `mentions`（`mention`）、`whoami` | **cookie/有** `like`、`login`、`reply`、`unlike` |
| [`imdb`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L16785-L16970) | **public/有** `person`、`reviews`、`search`、`title`、`top`、`trending` | — |
| [`indeed`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L16971-L17073) | **cookie/有** `job`（`detail`、`view`）、`search` | — |
| [`instagram`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L17074-L17835) | **cookie/有** `download`、`explore`、`followers`、`following`、`profile`、`saved`、`search`、`user`、`whoami` | **cookie/有** `collection-create`、`collection-delete`、`comment`、`follow`、`like`、`login`、`save`、`unfollow`、`unlike`、`unsave`<br>**ui/有** `note`、`post`、`reel`、`story` |
| [`jianyu`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L18086-L18219) | **cookie/有** `detail`、`search`、`whoami` | **cookie/有** `login` |
| [`jike`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L18220-L18592) | **cookie/有** `feed`、`notifications`、`post`、`search`、`topic`、`user`、`whoami` | **ui/有** `comment`、`create`、`like`、`repost`<br>**cookie/有** `login` |
| [`jimeng`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L18593-L18753) | **cookie/有** `history`、`whoami`、`workspaces` | **cookie/有** `generate`、`login`、`new` |
| [`jira`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L18754-L18924) | **public/无** `attachments`、`comments`、`issue`、`links`、`search` | — |
| [`juejin`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L18925-L19005) | **public/无** `hot`、`recommend` | — |
| [`ke`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L19006-L19259) | **cookie/有** `chengjiao`、`ershoufang`、`whoami`、`xiaoqu`、`zufang` | **cookie/有** `login` |
| [`kimi`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L19260-L20261) | **cookie/有** `account`、`cookies`、`detail`、`history`、`idb-list`、`read`、`status`、`storage-get`、`storage-keys`、`templates`、`usage`、`whoami` | **cookie/有** `ask`、`copy-message`、`dismiss-banner`、`history-rename`、`login`、`mode`、`model`、`new`、`react`、`regenerate`、`send`、`settings`、`share`、`sidebar-toggle`、`sign-out`、`upgrade`、`view-all-history` |
| [`lesswrong`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L20262-L20706) | **public/无** `comments`、`curated`、`frontpage`、`new`、`read`、`sequences`、`shortform`、`tag`、`tags`、`top`、`top-month`、`top-week`、`top-year`、`user`、`user-posts` | — |
| [`lichess`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L20707-L20786) | **public/无** `top`、`user` | — |
| [`linkedin`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L20787-L21814) | **cookie/有** `company`、`connections`、`inbox`、`job-detail`、`jobs-preferences`、`people-search`、`post-analytics`、`posts`、`profile-analytics`、`profile-experience`、`profile-projects`、`profile-read`、`search`、`services-read`、`thread-snapshot`、`timeline`、`whoami`<br>**ui/有** `salesnav-inbox`、`salesnav-search`、`salesnav-thread`、`sent-invitations` | **ui/有** `connect`、`safe-send`、`salesnav-message`<br>**cookie/有** `login` |
| [`linkedin-learning`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L21815-L21974) | **cookie/有** `course`、`search`、`trending`、`whoami` | **cookie/有** `login` |
| [`linux-do`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L21975-L22359) | **cookie/有** `categories`、`feed`、`search`、`tags`、`topic`、`topic-content`、`user-posts`、`user-topics`、`whoami` | **cookie/有** `login` |
| [`lobsters`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L22360-L22589) | **public/无** `active`、`domain`、`hot`、`newest`、`read`、`tag` | — |
| [`maimai`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L22590-L22767) | **cookie/有** `search-talents`、`whoami` | **cookie/有** `login` |
| [`manus`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L22768-L22971) | **cookie/有** `connectors`、`credits`、`list`、`read`、`skills`、`status`、`whoami` | **cookie/有** `login` |
| [`maven`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L22972-L23048) | **public/无** `artifact`、`search` | — |
| [`mdn`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L23049-L23091) | **public/无** `search` | — |
| [`medium`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L23092-L23240) | **cookie/有** `feed`、`search`、`user`<br>**public/无** `tag` | — |
| [`mercury`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L23241-L23434) | **ui/有** `check-login`<br>**local/无** `reimbursement-plan` | **ui/有** `reimbursement-draft` |
| [`midjourney`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L23435-L24028) | **cookie/有** `history`、`quota`（`account`）、`status`、`whoami`<br>**ui/有** `settings` | **ui/有** `action`、`describe`、`generate`、`login`<br>**cookie/有** `download` |
| [`minimax`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L24029-L24175) | — | **public/无** `music` |
| [`mubu`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L24176-L24378) | **cookie/有** `doc`、`docs`、`notes`、`recent`、`search` | — |
| [`notebooklm`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L24379-L24994) | **cookie/有** `current`、`get`（`metadata`）、`history`、`list`、`note-list`（`notes-list`）、`notes-get`、`open`（`select`）、`source-fulltext`、`source-get`、`source-guide`、`source-list`、`status`、`summary`、`whoami` | **cookie/有** `add-source`、`create`、`generate-audio`、`generate-slides`、`login`、`write-note` |
| [`nowcoder`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L24995-L25580) | **public/无** `companies`、`creators`、`hot`、`jobs`、`recommend`、`topics`、`trending`<br>**cookie/有** `detail`、`experience`、`notifications`、`papers`、`practice`、`referral`、`salary`、`search`、`suggest`、`whoami` | **cookie/有** `login` |
| [`npm`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L25581-L25689) | **public/无** `downloads`、`package`、`search` | — |
| [`nuget`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L25690-L25772) | **public/无** `package`、`search` | — |
| [`nvd`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L25773-L25806) | **public/无** `cve` | — |
| [`oeis`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L25807-L25882) | **public/无** `search`、`sequence` | — |
| [`ones`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L25883-L26178) | **cookie/有** `me`、`my-tasks`、`task`、`tasks`、`token-info` | **cookie/有** `login`、`logout`、`worklog` |
| [`openalex`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26179-L26257) | **public/无** `search`、`work` | — |
| [`openfda`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26258-L26358) | **public/无** `drug-label`、`food-recall` | — |
| [`openreview`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26359-L26547) | **public/无** `author`、`paper`、`reviews`、`search`、`venue` | — |
| [`osv`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26548-L26631) | **public/无** `query`、`vulnerability` | — |
| [`packagist`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26632-L26703) | **public/无** `package`、`search` | — |
| [`paperreview`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26704-L26870) | **public/无** `review` | **public/无** `feedback`、`submit` |
| [`pinterest`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L26911-L27691) | **cookie/有** `board-pins`、`board-sections`、`download`、`pin`、`search-boards`、`search-pins`、`search-users`、`user`、`user-boards`、`user-pins` | **cookie/有** `board-create`、`board-delete`、`board-section-create`、`board-section-delete`、`board-update`、`pin-create`、`pin-delete`、`pin-update`、`save` |
| [`pixiv`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L27692-L28296) | **cookie/有** `bookmark-download`、`bookmarks`、`detail`、`download`、`illusts`、`me`、`novel`、`novel-download`、`novels`、`ranking`、`search`、`user`、`whoami` | **cookie/有** `login` |
| [`powerchina`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L28297-L28384) | **cookie/有** `search`、`whoami` | **cookie/有** `login` |
| [`producthunt`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L28385-L28512) | **intercept/有** `browse`、`hot`<br>**public/无** `posts`、`today` | — |
| [`proton`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L28513-L28624) | **cookie/有** `inbox`、`whoami` | **cookie/有** `login` |
| [`pubmed`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L28625-L29219) | **public/无** `article`（`paper`、`read`）、`author`、`citations`、`clinical-trial`、`journal`、`mesh`、`related`、`review`、`search` | — |
| [`pypi`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L29220-L29290) | **public/无** `downloads`、`package` | — |
| [`quark`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L29291-L29617) | **cookie/有** `ls`、`share-tree`、`whoami` | **cookie/有** `login`、`mkdir`、`mv`、`rename`、`rm`、`save` |
| [`qwen`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L29618-L29967) | **cookie/有** `detail`、`history`、`read`、`status`、`whoami` | **cookie/有** `ask`、`image`、`login`、`new`、`send` |
| [`reddit`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L29968-L30754) | **cookie/有** `frontpage`、`home`、`hot`、`popular`、`read`、`saved`、`search`、`subreddit`、`subreddit-info`、`subscribed`、`upvoted`、`user`、`user-comments`、`user-posts`、`whoami` | **cookie/有** `comment`、`login`、`reply`、`save`、`subscribe`、`upvote` |
| [`rest-countries`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31055-L31156) | **public/无** `country`、`region` | — |
| [`reuters`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31157-L31279) | **cookie/有** `article-detail`、`search`、`whoami` | **cookie/有** `login` |
| [`rfc`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31280-L31314) | **public/无** `rfc` | — |
| [`rubygems`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31315-L31387) | **public/无** `gem`、`search` | — |
| [`semanticscholar`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31388-L31541) | **public/无** `citations`、`paper`、`recommendations`、`search` | — |
| [`sinablog`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31542-L31674) | **cookie/有** `article`、`hot`、`user`<br>**public/无** `search` | — |
| [`sinafinance`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31675-L31805) | **public/无** `news`、`rolling-news`、`stock`<br>**cookie/有** `stock-rank` | — |
| [`slock`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L31806-L33453) | **cookie/有** `attachment-download`、`attachment-url`、`bookmark-list`、`channel-files`、`channel-info`、`channel-list`、`channel-members`、`dm-list`、`inbox`、`message-read`、`message-search`、`server-list`、`task-get`、`task-list`、`task-list-server`、`thread-list`、`unread-summary`、`whoami` | **cookie/有** `attachment-upload`、`bookmark-add`、`bookmark-remove`、`channel-archive`、`channel-create`、`channel-join`、`channel-leave`、`channel-mark`、`channel-unarchive`、`inbox-done`、`inbox-read-all`、`login`、`message-send`、`reaction-add`、`reaction-remove`、`server-use`、`task-claim`、`task-convert`、`task-create`、`task-delete`、`task-status`、`task-unclaim`、`thread-done`、`thread-follow`、`thread-undone`、`thread-unfollow` |
| [`smzdm`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L33454-L33494) | **cookie/有** `search` | — |
| [`spotify`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L33495-L33738) | **public/无** `search`、`status` | **public/无** `auth`、`next`、`pause`、`play`、`prev`、`queue`、`repeat`、`shuffle`、`volume` |
| [`stackoverflow`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L33739-L34068) | **public/无** `bounties`、`hot`、`read`、`related`、`search`、`tag`、`unanswered`、`user` | — |
| [`steam`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L34069-L34187) | **public/无** `app`、`search`、`top-sellers` | — |
| [`substack`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L34188-L34307) | **cookie/有** `feed`、`publication`<br>**public/无** `search` | — |
| [`suno`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L34308-L34582) | **cookie/有** `list`、`status`、`whoami` | **cookie/有** `download`、`generate`、`login` |
| [`tdx`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L34819-L34848) | **cookie/有** `hot-rank` | — |
| [`ths`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L34849-L34876) | **public/无** `hot-rank` | — |
| [`toutiao`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L35615-L35768) | **cookie/有** `articles`、`whoami`<br>**public/无** `hot`、`recommend` | **cookie/有** `login` |
| [`tvmaze`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L36329-L36414) | **public/无** `search`、`show` | — |
| [`uisdc`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L38260-L38286) | **public/有** `news` | — |
| [`uiverse`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L38287-L38369) | **public/有** `code`、`preview` | — |
| [`upwork`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L38370-L38583) | **cookie/有** `detail`（`job`、`view`）、`feed`（`best-matches`）、`search`、`whoami` | **cookie/有** `login` |
| [`v2ex`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L38584-L38947) | **public/无** `hot`、`latest`、`member`、`node`、`nodes`、`replies`、`topic`、`user`<br>**cookie/有** `me`、`notifications`、`whoami` | **cookie/有** `daily`、`login` |
| [`wanfang`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L38948-L38985) | **public/有** `search` | — |
| [`web`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L38986-L39078) | **cookie/有** `read` | — |
| [`weread`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L39818-L40189) | **cookie/有** `ai-outline`、`book`、`highlights`、`notebooks`、`notes`、`shelf`、`whoami`<br>**public/无** `book-search`、`ranking`、`search` | **cookie/有** `login` |
| [`weread-official`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L40190-L40562) | **public/无** `book`、`discover`、`list-apis`、`notes`、`readdata`、`review`、`search`、`shelf` | — |
| [`wikidata`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L40563-L40646) | **public/无** `entity`、`search` | — |
| [`wikipedia`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L40647-L40820) | **public/无** `page`、`random`、`search`、`summary`、`trending` | — |
| [`wttr`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L40821-L40907) | **public/无** `current`、`forecast` | — |
| [`xiaoe`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L41327-L41515) | **cookie/有** `catalog`、`content`、`courses`、`detail`、`play-url`、`whoami` | **cookie/有** `login` |
| [`xueqiu`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L42770-L43211) | **cookie/有** `comments`、`earnings-date`、`feed`、`fund-holdings`、`fund-snapshot`、`groups`、`hot`、`hot-stock`、`kline`、`search`、`stock`、`watchlist`、`whoami` | **cookie/有** `login` |
| [`yahoo`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L43212-L43252) | **public/有** `search` | — |
| [`yahoo-finance`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L43253-L43286) | **cookie/有** `quote` | — |
| [`yollomi`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L43287-L43889) | **public/无** `models` | **cookie/有** `background`、`edit`、`face-swap`、`generate`、`object-remover`、`remove-bg`、`restore`、`try-on`、`upload`、`upscale`、`video` |
| [`youdao`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L43890-L43919) | **public/有** `note` | — |
| [`youtube`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L43920-L44468) | **cookie/有** `channel`、`comments`、`feed`、`history`、`playlist`、`search`、`subscriptions`、`transcript`、`video`、`watch-later`、`whoami` | **cookie/有** `comment`、`like`、`login`、`subscribe`、`unlike`、`unsubscribe` |
| [`yuanbao`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L44469-L44722) | **cookie/有** `detail`、`history`、`new`、`read`、`status`、`whoami` | **cookie/有** `ask`、`login`、`send` |
| [`zlibrary`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L45591-L45653) | **cookie/有** `info`、`search` | — |
| [`zsxq`](https://github.com/jackwener/OpenCLI/blob/v2.0.3/cli-manifest.json#L45654-L45896) | **cookie/有** `dynamics`、`groups`、`search`、`topic`、`topics`、`whoami` | **cookie/有** `login` |

## 附录 B. manifest 与静态调用统计脚本

将下方脚本保存为 `adapter-census.cjs`，以已解包并安装运行依赖的 npm 包解析器 Acorn 扫描固定 tag。在远端取证目录运行 `node adapter-census.cjs release npm-release/package > adapter-census.json`。脚本只读取 JS 源文本和 manifest，不导入站点代码或执行命令。输出每条命令的 manifest 行号、注册文件和行号、四类静态命中及汇总。相邻适配器模块可能重注册同一命令，脚本在 manifest 指向文件找不到入口时查同站同名文件。 [清单结构](https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/manifest-types.ts#L10-L43) · [Acorn 依赖声明](https://github.com/jackwener/OpenCLI/blob/v2.0.3/package.json#L82-L91)

```js
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const root = path.resolve(process.argv[2]);
const packageJson = path.resolve(process.argv[3], 'package.json');
const { parse } = createRequire(packageJson)('acorn');
const clis = path.join(root, 'clis');
const manifest = fs.readFileSync(path.join(root, 'cli-manifest.json'), 'utf8');
const entries = JSON.parse(manifest);
const starts = manifest.split('\n').flatMap((line, i) => line === '  {' ? [i + 1] : []);
if (starts.length !== entries.length) throw new Error('Unexpected manifest layout');

function walk(node, visit) {
  if (!node?.type) return;
  if (visit(node) === false) return;
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(n => walk(n, visit));
    else if (child?.type) walk(child, visit);
  }
}

function name(node) {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'Literal') return node.value;
  if (node?.type === 'MemberExpression') return name(node.property);
}

const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const ast = parse(fs.readFileSync(file, 'utf8'), {
    ecmaVersion: 'latest', sourceType: 'module', locations: true
  });
  const bindings = new Map();
  const commands = new Map();
  for (const top of ast.body) {
    const node = top.declaration ?? top;
    if (node.type === 'ImportDeclaration' && node.source.value.startsWith('.')) {
      const target = path.resolve(path.dirname(file), node.source.value);
      if (target.startsWith(clis + path.sep) && target.endsWith('.js') && fs.existsSync(target)) {
        for (const item of node.specifiers) {
          if (item.type === 'ImportSpecifier') {
            bindings.set(item.local.name, { file: target, name: name(item.imported) });
          }
        }
      }
    } else if (node.type === 'FunctionDeclaration' && node.id) {
      bindings.set(node.id.name, { file, node });
    } else if (node.type === 'VariableDeclaration') {
      for (const item of node.declarations) {
        if (item.id.type === 'Identifier') bindings.set(item.id.name, { file, node: item.init });
      }
    }
  }
  const configFields = node => Object.fromEntries(
    (node?.properties ?? []).map(prop => [name(prop.key), prop.value])
  );
  const factories = new Set([
    'createRankingCliOptions', 'registerThreadQuery', 'defineToggle',
    'makeChannelActionCommand', 'makeThreadStateCommand'
  ]);
  walk(ast, node => {
    if (node.type !== 'CallExpression') return;
    const registrar = name(node.callee);
    const argument = node.arguments[0];
    const line = node.loc.start.line;
    if (registrar === 'cli' && argument?.type === 'CallExpression' && factories.has(name(argument.callee))) {
      const command = name(configFields(argument.arguments[0]).name)
        ?? path.basename(file, '.js');
      commands.set(command, { body: [argument], line });
    } else if (factories.has(registrar) && registrar !== 'createRankingCliOptions') {
      const command = argument?.type === 'Literal' ? name(argument) : name(configFields(argument).name);
      if (typeof command === 'string') commands.set(command, { body: [node], line });
    } else if (registrar === 'cli' || registrar === 'registerSiteAuthCommands') {
      const config = argument?.type === 'Identifier' ? bindings.get(argument.name)?.node : argument;
      const fields = configFields(config);
      if (registrar === 'registerSiteAuthCommands' && fields.verify) {
        commands.set('whoami', { body: [fields.verify], line });
        commands.set('login', { body: [fields.verify, fields.poll], line });
      } else {
        const command = name(fields.name);
        if (typeof command === 'string') commands.set(command, { body: [fields.func], pipeline: fields.pipeline, line });
      }
    }
  });
  const info = { bindings, commands };
  modules.set(file, info);
  return info;
}

const captures = new Set([
  'installInterceptor', 'getInterceptedRequests', 'waitForCapture',
  'startNetworkCapture', 'readNetworkCapture', 'readNetworkCaptureForPage'
]);
const domCalls = /^(querySelector(All)?|getElementById|getElementsBy(ClassName|TagName)|closest|snapshot|extractText|getPageText|getText|getAttribute|extractArticle)$/;
const clickCalls = /^(click|dblclick|nativeClick|clickAndWait|clickAt|tap)$/i;
const domFields = /^(innerText|textContent|innerHTML|outerHTML)$/;

function scan(file, command) {
  const modes = new Set();
  const visited = new Set();

  function follow(binding, file, inPage, hops = 0) {
    if (!binding || hops > 12) return;
    if (binding.node) inspect(binding.node, binding.file, inPage);
    else if (binding.name) {
      follow(load(binding.file).bindings.get(binding.name), binding.file, inPage, hops + 1);
    }
  }

  function inspect(root, file, inPage) {
    if (!root) return;
    const key = file + ':' + root.start + ':' + inPage;
    if (visited.has(key)) return;
    visited.add(key);
    const bindings = load(file).bindings;
    if (root.type === 'Identifier') follow(bindings.get(root.name), file, inPage);
    walk(root, node => {
      if (node.type === 'CallExpression') {
        const method = name(node.callee);
        if (node.callee.type === 'MemberExpression' && /^(evaluate|evaluateOnce)$/.test(method)) {
          inspect(node.arguments[0], file, true);
          node.arguments.slice(1).forEach(arg => inspect(arg, file, inPage));
          return false;
        }
        if (method === 'fetchJson' && node.callee.type === 'MemberExpression') modes.add('fetch');
        if (inPage && method === 'fetch') modes.add('fetch');
        if (captures.has(method)) modes.add('intercept');
        if (domCalls.test(method)) modes.add('dom');
        if (clickCalls.test(method)) modes.add('click');
        if (node.callee.type === 'Identifier') follow(bindings.get(method), file, inPage);
      } else if (inPage && node.type === 'MemberExpression' && domFields.test(name(node))) {
        modes.add('dom');
      } else if (inPage && (node.type === 'TemplateElement' || node.type === 'Literal')) {
        const value = node.value?.raw ?? node.value;
        if (typeof value !== 'string') return;
        if (/\bfetch\s*\(/.test(value)) modes.add('fetch');
        if (/\b(querySelector(?:All)?|getElementById|getElementsBy(?:ClassName|TagName))\s*\(|\.(innerText|textContent|innerHTML|outerHTML)\b/.test(value)) modes.add('dom');
        if (/\.\s*(click|dblclick)\s*\(/.test(value)) modes.add('click');
      }
    });
  }

  command.body.forEach(body => inspect(body, file, false));
  const pipeline = command.pipeline?.type === 'Identifier'
    ? load(file).bindings.get(command.pipeline.name)?.node : command.pipeline;
  walk(pipeline, node => {
    if (node.type !== 'Property') return;
    const step = name(node.key);
    if (step === 'evaluate') inspect(node.value, file, true);
    if (step === 'fetch') modes.add('fetch');
    if (step === 'intercept') modes.add('intercept');
    if (step === 'click') modes.add('click');
    if (step === 'snapshot') modes.add('dom');
  });
  return [...modes].sort();
}

function counts(keys) {
  const out = {};
  for (const key of keys) out[key] = (out[key] ?? 0) + 1;
  return out;
}

const rows = entries.map((entry, i) => {
  const { site, name, access, browser, strategy, aliases, sourceFile } = entry;
  let file = path.join(clis, sourceFile);
  let command = load(file).commands.get(name);
  const namedFile = path.join(clis, site, name + '.js');
  if (!command && file !== namedFile && fs.existsSync(namedFile)) {
    command = load(namedFile).commands.get(name);
    if (command) file = namedFile;
  }
  return {
    site, name, access, browser, strategy, aliases, sourceFile,
    registrationFile: path.relative(clis, file),
    manifestLine: starts[i],
    sourceLine: command?.line,
    matchedRegistration: Boolean(command),
    modes: browser && command ? scan(file, command) : []
  };
});
const browserRows = rows.filter(row => row.browser);
const stats = {
  entries: rows.length,
  sites: new Set(rows.map(row => row.site)).size,
  aliases: rows.reduce((n, row) => n + (row.aliases?.length ?? 0), 0),
  strategy: counts(rows.map(row => row.strategy)),
  access: counts(rows.map(row => row.access)),
  browser: counts(rows.map(row => row.browser)),
  matrix: counts(rows.map(row => [row.access, row.strategy, row.browser].join('/'))),
  modes: counts(browserRows.flatMap(row => row.modes)),
  noMode: browserRows.filter(row => row.modes.length === 0).length,
  noRegistration: browserRows.filter(row => !row.matchedRegistration).length,
  multipleModes: browserRows.filter(row => row.modes.length > 1).length
};
console.log(JSON.stringify({ stats, rows }, null, 2));
```
