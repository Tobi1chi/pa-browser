# PA 登录态路线

资料访问日统一为 **2026-11-29**。范围为 Ubuntu 上的 DeepSeek Harness、普通用户自己的账号和手动确认登录。表中维护成本是根据组件、重登位置和故障点作的工程判断。未实登、未读取任何浏览器数据。

## 五条路线

| 路线 | 状态和网站请求在哪里 | 持续时间的公开依据 | 优势、维护成本和故障点 |
| --- | --- | --- | --- |
| **Linux 常驻 Chrome + Xvfb/VNC/noVNC** | Linux 专用 Chrome 用户数据目录。用户通过 noVNC 操作 Chrome，站点支持时扫码。页面请求从 Linux 出口。 | Chrome 持久化目录可以跨重启留存；网站 Cookie 到期、注销和服务端回收仍各自生效。六站没有查到适用于此部署的固定有效期，详见下表。 | 首次登录和重登集中在远端，DSH 可附着同一实例。维护 Chrome、Xvfb、VNC 服务、noVNC 和磁盘权限。重启后确认复用原目录，VNC 用于需要用户操作的步骤。一个目录只运行一个写入它的 Chrome，子 agent 可用同实例的不同 tab。 [Chromium 用户数据目录](https://chromium.googlesource.com/chromium/src/+/HEAD/docs/user_data_dir.md) · [noVNC](https://github.com/novnc/noVNC) · [websockify](https://github.com/novnc/websockify) · [Chrome Headless](https://developer.chrome.com/docs/chromium/headless) · [Playwright 持久化配置](https://playwright.dev/docs/api/class-browsertype#browser-type-launch-persistent-context) |
| **Mac 导出或同步 Cookie** | Mac 为源，Linux 的状态文件、浏览器或 HTTP 客户端持有副本。目标请求从 Linux 出口。 | 持久 Cookie 有过期字段，session Cookie 可无该字段。两种都可能提前被服务端撤销。CookieCloud 的同步周期是复制频率。官方未公布各站跨机导入能持续几天。 | Linux 可在 Mac 离线时使用手头的副本。维护导出、字段映射、更新、撤销、源和目标的保管。失败点包括缺少存储、设备绑定、出口变化和多端状态变化，详见下节。 [Chrome Cookies API](https://developer.chrome.com/docs/extensions/reference/api/cookies) · [CookieCloud](https://github.com/easychen/CookieCloud) · [Chrome 管理 Cookie](https://support.google.com/chrome/answer/95647) |
| **Mac 扩展或 CDP 借用正在用的 Chrome** | Mac 保留原浏览器状态并发出目标站请求。Linux 通过私网或 SSH 转发访问获准的桥，页面内容和控制消息可经桥到 Linux。 | 原会话寿命由网站决定；桥的配对、连接、Chrome 重启和 Mac 休眠有自己的生命周期。Chrome 144 的 UI 授权按新调试连接处理，见下文。未查到六站对该部署的固定时长。 | 保留原浏览器状态、设备和网站出口；Mac 成为另一个需在线的节点。维护唤醒、配对/转发、权限、断线重连及 tab 分配。用支持远程模式的桥或可转发的本机监听端点；本机原生消息接口本身没有远程监听。 [Playwright Bridge](https://playwright.dev/mcp/configuration/browser-extension) · [OpenCLI 远程编排](https://github.com/jackwener/opencli/blob/main/docs/guide/remote-orchestration.md) · [Chrome 144 授权](https://developer.chrome.com/blog/chrome-devtools-mcp-debug-your-browser-session) · [OpenSSH 转发](https://man.openbsd.org/ssh#R) · [Tailscale SSH](https://tailscale.com/kb/1193/tailscale-ssh) · [Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) |
| **Chrome / Edge 自带账号同步** | 用 Google 或 Microsoft 账号同步官方支持的资料。在每台机器的浏览器建立目标站自己的会话。 | Chrome 和 Edge 的消费者同步清单均未包含普通网站的会话 Cookie。同步密码、书签、打开的 tab 可以减少重登操作，目标站会话仍单独计时。 | 配置和维护较少，前提是允许该浏览器账号登录。ChromeOS 企业 Floating SSO 有单独的 Cookie 同步政策，范围为该企业功能。 [Chrome 同步清单](https://support.google.com/chrome/answer/165139?hl=en) · [Chrome Cookie 文档](https://support.google.com/chrome/answer/95647) · [Edge 同步清单](https://support.microsoft.com/en-us/edge/sign-in-to-sync-microsoft-edge-across-devices) · [ChromeOS Floating SSO 政策源码](https://chromium.googlesource.com/chromium/src/+/3e51a4db30565f39b123386345b0b7a7b4f4e6f0%5E%21/) |
| **Android 真机或模拟器 App** | 登录留在 Android 应用。通过 ADB/UI 测试工具操作 App，真机需保持连接，模拟器要维护镜像、持久存储、资源与版本。 | App 的会话周期、本账号与网页并行效果及 App 对模拟器的支持，六站均未查到可以套用的时长承诺。Android Emulator 官方支持快照保存虚拟设备状态；恢复快照仍受服务端会话生命周期影响。 | 工程上适用于必须用 App 的步骤，调试和维护成本高于单一浏览器。 [Android Emulator 快照](https://developer.android.com/studio/run/emulator-snapshots) · [ADB](https://developer.android.com/tools/adb) · [Android UI Automator](https://developer.android.com/training/testing/other-components/ui-automator) |

### Chrome 136 和 144 对连接路线的影响

- 从 **Chrome 136** 起，正常 Chrome 在默认用户数据目录上忽略 `--remote-debugging-port` 和 `--remote-debugging-pipe`。启动时加这两个开关不能直接附着平时的默认 Chrome。显式提供非默认 `--user-data-dir` 可使用启动式调试，用户需要在那个目录对应的浏览器中建立登录。Chrome for Testing 保留原开关行为。Google 同时说明非默认目录使用不同加密密钥。 [Chrome 136 官方公告](https://developer.chrome.com/blog/remote-debugging-port)
- **Chrome 144+** 的另一条路径是在运行中的 Chrome 打开 `chrome://inspect/#remote-debugging`，允许该功能。Chrome DevTools MCP 用 `--autoConnect` 请求调试。**每次请求新的调试会话**都会弹窗等待允许，连接活跃时有自动化提示横幅。同一连接里的后续命令沿用当前授权。agent-browser 文档的首次连接弹窗和约 20 秒等待描述的是该工具的连接行为，不能用来推定重连免确认。 [Chrome 144 官方原文](https://developer.chrome.com/blog/chrome-devtools-mcp-debug-your-browser-session) · [agent-browser CDP 文档](https://agent-browser.dev/cdp-mode)
- Mac 桥可以是扩展的已配对 relay，也可以是已授权浏览器的私网 CDP。Tailscale 提供设备间连接，SSH 反向转发可以把 Mac 侧端点映射到 Linux 侧回环地址。转发不替代浏览器授权。运维上应按扩展是否仅暴露已授权 tab、桥绑定地址和实际能执行的权限验证。站点看到浏览器所在机器的出网路径，另行由 Linux 发起的 CLI HTTP 请求走 Linux 出网。 [OpenCLI 远程编排](https://github.com/jackwener/opencli/blob/main/docs/guide/remote-orchestration.md) · [OpenSSH 手册](https://man.openbsd.org/ssh#R) · [Tailscale 访问控制](https://tailscale.com/kb/1018/acls) · [Chrome 调试协议](https://chromedevtools.github.io/devtools-protocol/)

## Mac 导出或同步的机制

| 工具 | 官方可核实的状态范围和交接点 |
| --- | --- |
| **CookieCloud** | 自托管服务和浏览器扩展。项目说明上传内容端到端加密并可设同步间隔，现行格式含 Cookie 和 localStorage。IndexedDB、设备私钥与跨机登录寿命未查到。 [官方 README](https://github.com/easychen/CookieCloud/blob/main/README.md) |
| **Cookie-Editor / Get cookies.txt LOCALLY** | 浏览器扩展的手工导入导出。Cookie-Editor 支持多种格式，后者面向 Netscape 文本。扩展可在授予 `cookies` 与站点权限后访问对应 `HttpOnly` Cookie。导出物是账号凭证。 [Cookie-Editor](https://github.com/Moustachauve/cookie-editor) · [Get cookies.txt LOCALLY](https://github.com/kairi003/Get-cookies.txt-LOCALLY) · [Chrome Cookies API](https://developer.chrome.com/docs/extensions/reference/api/cookies) |
| **browser_cookie3 / sweet-cookie** | 前者把本机浏览器 Cookie 读成 Python CookieJar；后者有库、CLI 和可从当前 Chrome profile 导出 JSON 的 MV3 扩展。能否读取取决于浏览器、平台、系统钥匙串和当前安装。仅复制 Cookie 数据库到 Ubuntu 时没有源机的密钥环境。 [browser_cookie3](https://github.com/borisbabic/browser_cookie3) · [sweet-cookie](https://github.com/steipete/sweet-cookie) · [Chromium 安全 FAQ](https://chromium.googlesource.com/chromium/src.git/+/main/docs/security/faq.md) |
| **agent-browser** | v0.45.0 能保存/恢复 state、连接已登录浏览器、接受 Cookie 导入；官方命令清单和发布版未查到 `--cookies-from-browser`。文档记录 `cookies set --curl <file>` 接受 JSON、cURL 和 Cookie header 格式。纯 header 无法表达 Cookie 过期时间、分区、域和路径等字段。 [v0.45.0 命令参考](https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/commands.md) · [会话文档](https://agent-browser.dev/sessions) · [Chrome Cookies API](https://developer.chrome.com/docs/extensions/reference/api/cookies) |
| **yt-dlp** | 有 `--cookies-from-browser`，可选浏览器、profile 等。与 `--cookies` 同用可写 Netscape 文件。官方 FAQ 说明导出范围可能覆盖多个站点，提取器文档也记录了 YouTube 标签页会轮换账号 Cookie。项目没有给出跨机有效天数。 [yt-dlp 官方 README](https://github.com/yt-dlp/yt-dlp#filesystem-options) · [官方 FAQ](https://github.com/yt-dlp/yt-dlp/wiki/FAQ) · [提取器文档](https://github.com/yt-dlp/yt-dlp/wiki/Extractors) |
| **CDP** | `Network.getAllCookies` 已废弃，CDP 指向 `Storage.getCookies`，后者可指定浏览器 context。结果是浏览器 Cookie 数据，站点的 localStorage、IndexedDB 等是各自的存储域。前提是连接到已授权的调试端点。 [Network 协议](https://chromedevtools.github.io/devtools-protocol/tot/Network/#method-getAllCookies) · [Storage 协议](https://chromedevtools.github.io/devtools-protocol/tot/Storage/#method-getCookies) |

### 导出失败与跨机失效

- **HttpOnly / 分区 Cookie。** 页面脚本读不到 HttpOnly。获授权的扩展 Cookie API 或 CDP 才有相应能力。分区 Cookie 带顶层站点分区信息，普通 Cookie header 或部分导出格式无法保留完整字段。 [Chrome Cookies API](https://developer.chrome.com/docs/extensions/reference/api/cookies) · [Chrome CHIPS](https://developer.chrome.com/docs/privacy-sandbox/chips)
- **站点存储缺失。** 会话可能依赖 localStorage 或 IndexedDB。Playwright 的 state 含 Cookie 和 localStorage，可显式包含 IndexedDB；sessionStorage 在官方认证指南中需要单独管理。Chrome 持久 profile 的保留范围更广。 [Playwright 认证](https://playwright.dev/docs/auth) · [storageState 选项](https://playwright.dev/docs/api/class-browsercontext#browser-context-storage-state) · [agent-browser 认证](https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/authentication.md)
- **磁盘加密。** macOS 的 Chrome 加密材料依赖用户 Keychain（Chrome Safe Storage）。Windows Chrome 127 开始把 Cookie 纳入 App-Bound Encryption，应用身份和源机成为前提，Google 说明它与漫游 Chrome profile 存在兼容性问题。这里影响的是磁盘数据在另一台机器的解密。 [Chromium 安全 FAQ](https://chromium.googlesource.com/chromium/src.git/+/main/docs/security/faq.md) · [macOS 钥匙串实现](https://chromium.googlesource.com/chromium/src/+/HEAD/components/os_crypt/common/keychain_password_mac.mm) · [Windows 官方公告](https://security.googleblog.com/2024/07/improving-security-of-chrome-cookies-on.html)
- **DBSC 截至 2026-11。** 网站接入后，浏览器通过设备持有的私钥证明身份并更新短期 Cookie。Chrome Developers 宣布 Windows Chrome 145 提供能力，Google Security 以 146 描述进入公开可用阶段，Workspace 自 2026-05-25 开始对 Windows 用户分批默认启用。macOS 的 Chromium 主线于 2026-08-24 合入默认启用核心功能，提交说明其配置与 Finch 的 100% rollout 一致；未查到对应的 macOS 稳定版首发版本或 Google 账号覆盖范围。Linux 正式支持、六站部署范围也未查到。已绑定会话仅复制 Cookie 无法移交源设备的刷新证明，已有短期 Cookie 的剩余时长由服务端策略决定。 [Chrome Developers Windows 公告](https://developer.chrome.com/blog/dbsc-windows-announcement) · [Google Security 公告](https://blog.google/security/protecting-cookies-with-device-bound-session-credentials/) · [Workspace 公告](https://workspaceupdates.googleblog.com/2026/05/prevent-account-takeovers-with-DBSC-now-generally-available-in-the-Chrome-browser-for-Windows.html) · [Chromium macOS 提交](https://chromium.googlesource.com/codesearch/chromium/src/+/d85ebf44b5e14f14e65de57d0019fb04099c66af)
- **出口与会话撤销。** Linux 或云直接访问会改变站点看到的出口。京东明确列出异地登录触发安全处理，微博说明可用曾登录过的受信任设备完成特定验证，X 允许注销其它会话。公开资料未查到仅改变 IP 就必然失效、或新登录在六站普遍会挤掉旧端的规则。 [京东隐私公告](https://help.jd.com/user/notice/detail-69d4b8bfe4b0ffcd39572ed4.html) · [微博安全设置](https://kefu.weibo.com/faqdetail?id=20035) · [X 登录会话](https://help.x.com/en/managing-your-account/connect-or-revoke-access-to-third-party-apps) · [yt-dlp FAQ 站点实例](https://github.com/yt-dlp/yt-dlp/wiki/FAQ)

## 六站公开登录规则

以下适用于比较各条路线。登录校验可能随网站、地区、客户端与账号状态变化。

| 站点 | 查到的官方说明 | 持续时间、并行上限和互踢 |
| --- | --- | --- |
| 微博 | 客服介绍跨设备登录，安全帮助列出曾登录过的受信任设备和找回密码的验证途径。 [微博客服跨设备说明](https://www.weibo.com/2016713117/OpVvpAHke) · [安全设置](https://kefu.weibo.com/faqdetail?id=20035) | 固定网页寿命、设备总数、是否挤下旧网页会话均未查到。 |
| 淘宝 | 2026-10-12 更新的隐私政策说明交易安全使用设备及网络环境信息。官方法律声明对未经许可借助自动化获取或使用站内内容设有限制。 [淘宝隐私政策](https://terms.alicdn.com/legal-agreement/terms/suit_bu1_taobao/suit_bu1_taobao201703241622_61002.html?app_id=6&platform=iOS) · [淘宝法律声明](https://terms.alicdn.com/legal-agreement/terms/c_platform_service_agreement/20250822113153903/20250822113153903.html) | 网页会话有效期、异地验证阈值、Web/App 数量限制与互踢未查到。 |
| 京东 | 隐私公告把异地登录列为异常行为示例；账户锁定帮助说明发生异常时可锁定账户。 [京东隐私公告](https://help.jd.com/user/notice/detail-69d4b8bfe4b0ffcd39572ed4.html) · [账户锁定](https://help.jd.com/user/issue/164-3980.html) | 网页有效期、异地触发阈值、多端数量与互踢未查到。 |
| 小红书 | 官方服务协议覆盖网站、App 和小程序。官方相关隐私说明列出设备和登录 IP 等安全数据。 [小红书服务协议](https://agree.xiaohongshu.com/h5/terms/ZXXY20230227002/-1) · [官方隐私说明](https://fe.xiaohongshu.com/ditto/vincent/7aa4d385976845ccb547ba3f77cf462a) | 普通账号网页有效期、异地检查触发条件、最大同时登录数与互踢未查到。 |
| 哔哩哔哩 | 官方账号安全页有登录设备管理；隐私条款列出设备、IP、登录时间／尝试次数等信息。 [登录设备管理](https://www.bilibili.com/h5/validate/device) · [隐私条款](https://www.bilibili.com/blackboard/protocal/international_cn_privacy.html) | Web/App 组合上限、新端对旧端的影响和网页寿命未查到。 |
| X | 官方设置列出现有和活跃登录会话，可退出其它会话；启用 2FA 后新登录需第二种验证。 [会话文档](https://help.x.com/en/managing-your-account/connect-or-revoke-access-to-third-party-apps) · [2FA](https://help.x.com/en/managing-your-account/two-factor-authentication) | 有多会话管理。固定期限、数量上限、异地阈值和默认互踢条件未查到。 |

## 未查到／需要实测

- 无法从公开资料确定六站的实际寿命。以后用用户明确授权的账号，按无操作、正常低频访问、Chrome 重启、系统重启分别记录失效时间；只记结果。
- 分别记录同实例多 tab、独立 profile、Mac 与 Linux 双端登录时六站是否要求重新验证、是否撤销旧会话。扫码入口是否对目标部署可用也需逐站确认。
- 确认目标 Chrome 渠道重启、Mac 锁屏/休眠及网络断开后，扩展桥、CDP 和 VNC 的重连行为；记录新授权次数和恢复耗时。
- 核实各站需要的最小存储范围和 DBSC rollout。对比保留完整 profile、storage state 和 Cookie-only 的有效性，只使用授权的隔离场景。
