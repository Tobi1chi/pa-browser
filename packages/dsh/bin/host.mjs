import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join } from "node:path";

export function units(c, dataDir, cli, hasRenderNode = existsSync("/dev/dri/renderD128")) {
  const size = `${c.width}x${c.height}`;
  const display = `:${c.display}`;
  const xvnc = [executable(c.xvnc), display, "-localhost", "-rfbport", c.rfbPort,
    "-SecurityTypes", "None", "-nolisten", "tcp", "-ac", "-geometry", size, "-depth", 24];
  if (hasRenderNode) xvnc.push("-rendernode", "/dev/dri/renderD128");
  const command = (...args) => args.map(quote).join(" ");
  const base = command(process.execPath, cli, "--data-dir", dataDir);
  const displayPreStart = hasRenderNode
    ? `ExecStartPre=/bin/sh -c 'if systemctl is-enabled --quiet display-manager 2>/dev/null; then seq 1 30 | while read _; do pgrep -x gnome-shell >/dev/null 2>&1 && sleep 1 && break; sleep 1; done; fi'\n`
    : "";
  return {
    "pa-browser-display.service": `[Unit]
Description=PA Browser display
[Service]
${displayPreStart}ExecStart=${command(...xvnc)}
Restart=on-failure
RestartSec=2
[Install]
WantedBy=default.target
`,
    "pa-browser-chrome.service": `[Unit]
Description=PA Browser Chrome
Requires=pa-browser-display.service
After=pa-browser-display.service
[Service]
Environment=DISPLAY=${display} LANG=zh_CN.UTF-8 LANGUAGE=zh_CN TZ=Asia/Shanghai
ExecStartPre=${base} prepare
ExecStart=${command(executable(c.chrome), `--remote-debugging-port=${c.cdpPort}`,
    `--user-data-dir=${join(dataDir, "profile")}`, "--no-first-run", "--no-default-browser-check",
    "--password-store=basic", "--start-maximized", "--lang=zh-CN", `--window-size=${c.width},${c.height}`,
    "--window-position=0,0", ...c.chromeArgs)}
ExecStop=${base} chrome-stop $MAINPID
TimeoutStopSec=30
Restart=always
RestartSec=2
[Install]
WantedBy=default.target
`,
    "pa-browser-view.service": `[Unit]
Description=PA Browser noVNC
Requires=pa-browser-display.service
After=pa-browser-display.service
[Service]
ExecStart=${command(executable(c.websockify), "--web", c.novncDir, `127.0.0.1:${c.viewPort}`, `127.0.0.1:${c.rfbPort}`)}
Restart=on-failure
RestartSec=2
[Install]
WantedBy=default.target
`,
  };
}

function quote(value) {
  const escaped = String(value).replaceAll("%", "%%").replaceAll("$", "$$");
  return /^[\w./:=,-]+$/.test(escaped) ? escaped : JSON.stringify(escaped);
}

function executable(name) {
  if (isAbsolute(name)) return name;
  for (const folder of (process.env.PATH ?? "").split(":").filter(isAbsolute)) {
    const path = join(folder, name);
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch (error) {
      if (!["ENOENT", "EACCES", "ENOTDIR"].includes(error.code)) throw error;
    }
  }
  return name;
}

export function chromePid(dataDir) {
  try {
    const lock = readlinkSync(join(dataDir, "profile", "SingletonLock"));
    const index = lock.lastIndexOf("-");
    if (lock.slice(0, index) === hostname()) return Number(lock.slice(index + 1));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export function alive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

export function prepare(dataDir, chromeRunning) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  chmodSync(dataDir, 0o700);
  if (chromeRunning || alive(chromePid(dataDir))) return;
  const dir = join(dataDir, "profile", "Default");
  const path = join(dir, "Preferences");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const prefs = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  (prefs.session ??= {}).restore_on_startup = 1;
  (prefs.intl ??= {}).accept_languages = "zh-CN,zh,en-US,en";
  const temporary = path + ".pa-browser-" + process.pid;
  writeFileSync(temporary, JSON.stringify(prefs), { mode: 0o600 });
  renameSync(temporary, path);
}
