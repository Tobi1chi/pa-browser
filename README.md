# pa-browser

让 PA 用 Linux 上常驻的官方 Chrome 办网页事务。每次调用 `browser` 都启动一名后台助理，使用独立窗口，共享登录资料。用户在 noVNC 登录、完成验证和付款，助理随后继续。需要 DSH `0.2.2-rc.5`。

## 安装

1. 装官方 Chrome、TigerVNC 和 noVNC，要管理员密码。

   ```sh
   cd /tmp
   wget https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
   sudo apt install ./google-chrome-stable_current_amd64.deb tigervnc-standalone-server novnc websockify fonts-noto-cjk
   ```

2. 在本仓库安装依赖并生成用户服务。Node 需要 24.9 或更高版本。

   ```sh
   npm install --ignore-scripts
   ./node_modules/.bin/pa-browser install
   ```

   执行安装命令打印的两条 `systemctl --user` 命令。如果希望主机启动后无需登录就运行，执行 `loginctl enable-linger "$USER"`。用 `pa-browser status` 查看服务和 WebGL 渲染器。

   给 DSH profile 装插件（以 `pa` 为例）。

   ```sh
   dsh plugin --profile pa add "$PWD/packages/dsh"
   ```

3. 首次从客户端建立 SSH 隧道，再打开浏览器视图登录。也可以通过 Tailscale 上的 SSH 建立同一条隧道。将下文的 `viewUrl` 配成用户实际能打开的地址。

   ```sh
   ssh -N -L 6087:127.0.0.1:6087 <Linux 主机>
   ```

   [打开 noVNC](http://127.0.0.1:6087/vnc.html?autoconnect=1&resize=scale)

## 配置

数据目录由 CLI 的 `--data-dir` 或插件的 `dataDir` 指定。默认是 `$PA_DATA_DIR/pa-browser`，未设置时用 `~/.local/share/pa/pa-browser`。CLI 和插件应使用同一目录。目录里的 `config.json` 可全部省略。

| 键 | 默认值 |
| --- | --- |
| `display`、`width`、`height` | `97`、`1440`、`900` |
| `rfbPort`、`viewPort`、`cdpPort` | `5997`、`6087`、`47831` |
| `chrome`、`xvnc`、`websockify` | PATH 中的 `google-chrome-stable`、`Xtigervnc`、`websockify` |
| `novncDir` | `/usr/share/novnc` |
| `viewUrl` | 上面的 noVNC 地址，端口随 `viewPort` |
| `askFirst` | `["付款"]`。可加其他点击关键词，付款规则一直生效。 |
| `chromeArgs` | `[]`。用于测试环境。 |

修改宿主配置后重新生成单元并重启对应服务。用 `pa-browser install --print` 预览单元，或用 `--runtime-dir DIR` 输出到指定位置。

DSH 插件提供 `paBrowser.status()` 和 `paBrowser.control(action)`。PA 网页可查看实时画面、暂停、接管或交还，接管在当前浏览器操作到达步骤边界后开放输入。`pa-browser.model` 可在网页「模型分工」里修改，格式为 `provider/model`。表单提交和登录前是否请求审批由 pa-policy 的 `approval.submitForm`、`approval.browserLogin` 决定，没有 pa-policy 时一律请求。付款由浏览器的固定规则拦住并交给用户。

## 浏览器子助理

在 pa-agentmsg 配置中给主 PA 的 `tools` 加上 `browser` 和 `send_message`，保留它已有的工具。

```yaml
agents:
  - id: main
    tools: [send, browser, send_message, im_send] # im_send 装了通道网关才有
```

未装 pa-agentmsg 时也可以在 DSH 中使用。调用 `browser` 会立刻返回子助理的名字，结束时 DSH 自动通知主 PA。遇到需要用户接手的事，子助理会留下窗口和查看链接。用户处理后，用 `send_message` 叫回同一个名字继续。

子助理默认继承调用者的模型。要指定模型，在 profile 的 `cordis.patch.yml` 中用下面的写法，并换成该 profile 已配置的模型。补丁会整体替换该行的 `config`。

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

插件连上 Chrome 所在的显示器，管理窗口前后。几个任务同时跑时各做各的。用户正在远程窗口里操作（2 分钟内有按键或点击），或有任务等用户接手时，别的任务不会抢到前面，也收不到用户的按键。没人用时，正在干活的窗口会到前面，方便旁观。用户自己点出来的弹窗照常到前面。显示器上已有窗口管理器时，由它决定。

在 `pa-browser` 行的 `config` 中设 `direct: true`，可让普通会话直接使用工具，再按会话的工具列表放行所需的 `browser_*`。子助理的窗口默认空闲 24 小时后关闭，可用 `idleHours` 调整，设为 `0` 关闭回收。

页面读取基于 Chrome 的无障碍树。纯画布、闭合 Shadow DOM 及缺少可访问名称的控件可能需要用户接手。登录能否恢复也取决于站点的会话有效期。
