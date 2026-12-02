<div align="center">

<img src="https://raw.githubusercontent.com/Tobi1chi/DSH-OpenPA/main/brand/A-%E9%9D%9B%E8%93%9D%E5%BA%95%E5%A5%B6%E7%99%BD%E7%8C%AB.png" width="56" alt="DSH-OpenPA" />

# pa-browser

**Browser sub-agent for PA on a persistent Linux Chrome: isolated windows, shared logins, noVNC takeover**

[简体中文](README.md) · **English**

[![Ecosystem](https://img.shields.io/badge/Ecosystem-DSH--OpenPA-4150D6?style=flat-square)](https://github.com/Tobi1chi/DSH-OpenPA)
![Node](https://img.shields.io/badge/Node-%3E%3D24.9-339933?style=flat-square)
![DSH](https://img.shields.io/badge/DSH-0.2.2--rc.5-5B6EE1?style=flat-square)
![Status](https://img.shields.io/badge/Status-Default_Assembly-4150D6?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

[Overview](https://github.com/Tobi1chi/DSH-OpenPA/blob/main/README.en.md) · [App Assembly](https://github.com/Tobi1chi/pa-app/blob/main/README.en.md) · [Module Docs](https://github.com/Tobi1chi/DSH-OpenPA/blob/main/docs/modules/pa-browser.md)

</div>

`pa-browser` lets a PA handle web tasks using a persistent official Google Chrome instance on Linux. Each `browser` call spawns a background sub-agent in its own window while sharing the login profile. Users sign in, solve challenges, and pay via noVNC, after which the sub-agent resumes. Requires DSH `0.2.2-rc.5`.

## Workspace Layout

| Package | Path | Description |
| --- | --- | --- |
| `@pa-browser/core` | `packages/core` | Persistent Chrome / Xvnc / noVNC lifecycle, CDP window management, `agent-browser` wrapper |
| `@pa-browser/dsh` | `packages/dsh` | DSH `0.2.2-rc.5` plugin, sub-agent preset, web viewer integration, `pa-browser` CLI |

## Installation

1. **Install official Chrome, TigerVNC, and noVNC** (requires sudo):

   ```sh
   cd /tmp
   wget https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
   sudo apt install ./google-chrome-stable_current_amd64.deb tigervnc-standalone-server novnc websockify fonts-noto-cjk
   ```

2. **Install dependencies and generate systemd user units** (requires **Node.js 24.9** or newer):

   ```sh
   npm install --ignore-scripts
   ./node_modules/.bin/pa-browser install
   ```

   Run the two `systemctl --user` commands printed by `pa-browser install`. To keep services running after boot without an active login, run `loginctl enable-linger "$USER"`. Inspect services and the WebGL renderer with `pa-browser status`.

   Add the plugin to your DSH profile (using `pa` as an example):

   ```sh
   dsh plugin --profile pa add "$PWD/packages/dsh"
   ```

3. **Open an SSH tunnel from your client and sign in via the browser view** (SSH over Tailscale works identically). Set `viewUrl` below to an address reachable by the user:

   ```sh
   ssh -N -L 6087:127.0.0.1:6087 <linux-host>
   ```

   [Open noVNC](http://127.0.0.1:6087/vnc.html?autoconnect=1&resize=scale)

## Configuration

The data directory is set via `--data-dir` (CLI) or `dataDir` (plugin). It defaults to `$PA_DATA_DIR/pa-browser`, falling back to `~/.local/share/pa/pa-browser`. The CLI and plugin should point to the same directory. Every key in `config.json` is optional.

| Key | Default |
| --- | --- |
| `display`, `width`, `height` | `97`, `1440`, `900` |
| `rfbPort`, `viewPort`, `cdpPort` | `5997`, `6087`, `47831` |
| `chrome`, `xvnc`, `websockify` | `google-chrome-stable`, `Xtigervnc`, `websockify` on `PATH` |
| `novncDir` | `/usr/share/novnc` |
| `viewUrl` | The noVNC URL above, with port following `viewPort` |
| `askFirst` | `["付款"]` (extra click keywords can be added; payment rules always remain active) |
| `chromeArgs` | `[]` (for test environments) |

- After changing host settings, regenerate unit files and restart the corresponding services. Preview units with `pa-browser install --print`, or write them elsewhere with `--runtime-dir DIR`.
- The DSH plugin exposes `paBrowser.status()` and `paBrowser.control(action)`. The PA web UI can view the live screen, pause, take over, or hand back control (takeover opens input after the active browser action reaches a step boundary).
- `pa-browser.model` can be changed in the web UI under Model Routing using `provider/model` format.
- With a channel gateway installed, web forms and login controls respect `approval.rules`, while payments are always halted by fixed browser rules and handed over to the user.

## Browser Sub-agent

In `pa-agentmsg`, add `browser` and `send_message` to the main PA's `tools` list while keeping its existing tools:

```yaml
agents:
  - id: main
    tools: [send, browser, send_message, im_send] # im_send requires channel gateway
```

The plugin also works in DSH without `pa-agentmsg`. Calling `browser` immediately returns the sub-agent's name, and DSH automatically notifies the main PA upon completion. When user intervention is required, the sub-agent keeps its window open and returns a view URL; after completing the action, call back the same sub-agent name with `send_message`.

By default, the sub-agent inherits the caller's model. To pin a specific model in the profile's `cordis.patch.yml` (the patch replaces the entire `config` object on that entry), substitute a model configured in that profile:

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

### Window Stacking, Direct Mode & Boundaries

- **Window management**: The plugin connects to Chrome's X display to control window z-order. Concurrent tasks stay isolated; while the user is interacting in the remote window (key press or click within 2 minutes) or a task is awaiting user takeover, other tasks do not jump to the front or receive user keystrokes. When idle, active worker windows stay in front for observation; user-triggered popups rise normally. If a window manager is already running on the display, it retains control.
- **Direct mode & cleanup**: Setting `direct: true` in the `pa-browser` `config` block lets regular sessions call tools directly (allowlist the required `browser_*` tools per session). Sub-agent windows auto-close after 24 hours of inactivity by default; tune via `idleHours` (`0` disables automatic cleanup).
- **Known boundaries**: Page inspection relies on Chrome's Accessibility Tree; canvas-only UIs, closed Shadow DOM, and controls without accessible names may require user takeover. Login persistence also depends on each site's session expiration policy.

## Verification & Further Reading

```sh
npm run typecheck
npm test
```

- First-time login & trial walkthrough: [TRY.md](TRY.md) (Chinese)
- Design & research notes: [DESIGN.md](DESIGN.md) · [RESEARCH.md](RESEARCH.md) (Chinese)
- License: MIT ([LICENSE](LICENSE))
