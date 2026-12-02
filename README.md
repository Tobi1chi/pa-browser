<div align="center">

<img src="https://raw.githubusercontent.com/Tobi1chi/DSH-OpenPA/main/brand/A-%E9%9D%9B%E8%93%9D%E5%BA%95%E5%A5%B6%E7%99%BD%E7%8C%AB.png" width="56" alt="DSH-OpenPA" />

# pa-browser

**基于 Linux 常驻官方 Chrome 的 PA 浏览器子助理：独立窗口并行、共享登录态、noVNC 人工接管**

**简体中文** · [English](README.en.md)

[![Ecosystem](https://img.shields.io/badge/Ecosystem-DSH--OpenPA-4150D6?style=flat-square)](https://github.com/Tobi1chi/DSH-OpenPA)
![Node](https://img.shields.io/badge/Node-%3E%3D24.9-339933?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.2.2--rc.5-5B6EE1?style=flat-square)
![Status](https://img.shields.io/badge/Status-Default_Assembly-4150D6?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

[文档总览](https://github.com/Tobi1chi/DSH-OpenPA) · [发行组装](https://github.com/Tobi1chi/pa-app) · [模块文档](https://github.com/Tobi1chi/DSH-OpenPA/blob/main/docs/modules/pa-browser.md)

</div>

`pa-browser` 让 PA 使用 Linux 主机上常驻的官方 Chrome 办理网页事务。每次调用 `browser` 会启动一名后台助理，各自使用独立窗口并共享登录资料；遇到登录、验证或付款时交由用户在 noVNC 中接管，完成后助理继续执行。需要 DSH `0.2.2-rc.5`。

## 工作区结构

| 包名 | 路径 | 说明 |
| --- | --- | --- |
| `@pa-browser/core` | `packages/core` | 常驻 Chrome / Xvnc / noVNC 生命周期、CDP 窗口调度与 `agent-browser` 封装 |
| `@pa-browser/dsh` | `packages/dsh` | DSH `0.2.2-rc.5` 插件、子助理预设、Web 观看面板与 `pa-browser` CLI |

## 安装

1. **安装官方 Chrome、TigerVNC 与 noVNC**（需要管理员密码）：

   ```sh
   cd /tmp
   wget https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
   sudo apt install ./google-chrome-stable_current_amd64.deb tigervnc-standalone-server novnc websockify fonts-noto-cjk
   ```

2. **安装仓库依赖并生成用户服务**（需要 **Node.js 24.9** 或更高版本）：

   ```sh
   npm install --ignore-scripts
   ./node_modules/.bin/pa-browser install
   ```

   执行安装命令打印出的两条 `systemctl --user` 命令。若希望主机启动后无需登录即可运行，执行 `loginctl enable-linger "$USER"`。使用 `pa-browser status` 查看服务状态与 WebGL 渲染器。

   给 DSH profile 安装插件（以 `pa` 为例）：

   ```sh
   dsh plugin --profile pa add "$PWD/packages/dsh"
   ```

3. **建立 SSH 隧道并打开浏览器视图登录**（也可以通过 Tailscale 上的 SSH 建立同一条隧道）。请将下文的 `viewUrl` 配成用户实际能打开的地址：

   ```sh
   ssh -N -L 6087:127.0.0.1:6087 <Linux 主机>
   ```

   [打开 noVNC](http://127.0.0.1:6087/vnc.html?autoconnect=1&resize=scale)

## 配置

数据目录由 CLI 的 `--data-dir` 或插件的 `dataDir` 指定。默认是 `$PA_DATA_DIR/pa-browser`，未设置时使用 `~/.local/share/pa/pa-browser`。CLI 和插件应使用同一目录。目录里的 `config.json` 可全部省略。

| 键 | 默认值 |
| --- | --- |
| `display`、`width`、`height` | `97`、`1440`、`900` |
| `rfbPort`、`viewPort`、`cdpPort` | `5997`、`6087`、`47831` |
| `chrome`、`xvnc`、`websockify` | `PATH` 中的 `google-chrome-stable`、`Xtigervnc`、`websockify` |
| `novncDir` | `/usr/share/novnc` |
| `viewUrl` | 上面的 noVNC 地址，端口随 `viewPort` 变化 |
| `askFirst` | `["付款"]`。可添加其他点击关键词；付款规则始终生效 |
| `chromeArgs` | `[]`。用于测试环境 |

- 修改宿主配置后需重新生成单元并重启对应服务。可用 `pa-browser install --print` 预览单元内容，或用 `--runtime-dir DIR` 输出到指定目录。
- DSH 插件提供 `paBrowser.status()` 和 `paBrowser.control(action)`：PA 网页可查看实时画面、暂停、接管或交还，接管在当前浏览器操作到达步骤边界后开放输入。
- `pa-browser.model` 可在网页「模型分工」中修改，格式为 `provider/model`。
- 装有通道网关时，网页表单和登录控件遵循 `approval.rules`；付款操作由浏览器固定规则拦住并交给用户。

## 浏览器子助理

在 `pa-agentmsg` 配置中给主 PA 的 `tools` 加上 `browser` 和 `send_message`，保留它已有的工具：

```yaml
agents:
  - id: main
    tools: [send, browser, send_message, im_send] # im_send 装了通道网关才有
```

未装 `pa-agentmsg` 时也可以在 DSH 中使用。调用 `browser` 会立刻返回子助理名字，结束时 DSH 自动通知主 PA。遇到需要用户接手的事，子助理会保留窗口并给出查看链接；用户处理完后，用 `send_message` 叫回同一个名字继续。

子助理默认继承调用者的模型。若需指定模型，可在 profile 的 `cordis.patch.yml` 中按如下方式覆盖（补丁会整体替换该行的 `config`），并换成该 profile 已配置的模型：

```yaml
- id: tool-browser
  config:
    provider: spawn
    toolName: browser
    agentPreset: browser
    agentOptions:
      provider: openai
      model: gpt-6.1-terra
```

### 窗口调度、直连模式与已知边界

- **窗口前后管理**：插件连接 Chrome 所在显示器管理窗口前后，多任务并行时互不干扰。用户正在远程窗口操作（2 分钟内有按键或点击）或有任务等待接手时，其他任务不会抢到前面，也收不到用户按键。无人操作时，正在干活的窗口会置前方便旁观；用户主动点出的弹窗照常置前。若显示器上已有窗口管理器，则由其决定。
- **直连模式与回收**：在 `pa-browser` 行的 `config` 中设 `direct: true` 可让普通会话直接使用工具（需在会话工具列表中放行所需的 `browser_*`）。子助理窗口默认空闲 24 小时后关闭，可用 `idleHours` 调整，设为 `0` 关闭自动回收。
- **已知边界**：页面读取基于 Chrome 的无障碍树；纯画布、闭合 Shadow DOM 及缺少可访问名称的控件可能需要用户接手。登录能否恢复也取决于各站点的会话有效期。

## 验证与延伸文档

```sh
npm run typecheck
npm test
```

- 首次登录与试用指引：[TRY.md](TRY.md)
- 架构设计与调研结论：[DESIGN.md](DESIGN.md) · [RESEARCH.md](RESEARCH.md)
- 许可证：MIT（见 [LICENSE](LICENSE)）
