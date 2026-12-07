import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/pa-browser.mjs", import.meta.url));
function env() {
  const dir = mkdtempSync(join(tmpdir(), "pa-browser-unit-"));
  return { dir, run: (...args: string[]) => execFileSync(process.execPath, [cli, "--data-dir", dir, ...args], { encoding: "utf8" }) };
}

test("install prints and writes three user units with loopback view and Chrome defaults", () => {
  const { dir, run } = env();
  writeFileSync(join(dir, "config.json"), JSON.stringify({ width: 1200, height: 800, display: 95, cdpPort: 47830 }));
  const units = run("install", "--print");
  assert.match(units, /Xtigervnc :95 -localhost -rfbport 5997 -SecurityTypes None -nolisten tcp -ac -geometry 1200x800 -depth 24/);
  assert.match(units, /Requires=pa-browser-display.service\nAfter=pa-browser-display.service/);
  assert.match(units, /DISPLAY=:95 LANG=zh_CN.UTF-8 LANGUAGE=zh_CN TZ=Asia\/Shanghai/);
  assert.match(units, /--remote-debugging-port=47830 --user-data-dir=.*\/profile --no-first-run --no-default-browser-check --password-store=basic --start-maximized --lang=zh-CN --window-size=1200,800 --window-position=0,0/);
  assert.match(units, /chrome-stop \$MAINPID\nTimeoutStopSec=30\nRestart=always/);
  assert.match(units, /websockify --web \/usr\/share\/novnc 127.0.0.1:6087 127.0.0.1:5997/);
  assert.match(units, /systemctl --user daemon-reload/);
  const destination = join(dir, "units with spaces");
  run("install", "--runtime-dir", destination);
  for (const part of ["display", "chrome", "view"]) assert.match(readFileSync(join(destination, `pa-browser-${part}.service`), "utf8"), /^\[Unit\]/);
});

test("display service waits for display-manager gnome-shell when render node is enabled", () => {
  const hostModule = fileURLToPath(new URL("../bin/host.mjs", import.meta.url));
  const script = `
    import { units } from ${JSON.stringify(hostModule)};
    const cfg = {
      width: 1200, height: 800, display: 95, rfbPort: 5997, viewPort: 6087, cdpPort: 47830,
      xvnc: "Xtigervnc", chrome: "google-chrome-stable", websockify: "websockify",
      novncDir: "/usr/share/novnc", chromeArgs: [],
    };
    console.log(JSON.stringify({
      withRender: units(cfg, "/tmp/pa-browser", ${JSON.stringify(cli)}, true)["pa-browser-display.service"],
      withoutRender: units(cfg, "/tmp/pa-browser", ${JSON.stringify(cli)}, false)["pa-browser-display.service"],
    }));
  `;
  const { withRender, withoutRender } = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" }),
  );
  assert.match(withRender, /ExecStartPre=\/bin\/sh -c 'if systemctl is-enabled --quiet display-manager/);
  assert.match(withRender, /-rendernode \/dev\/dri\/renderD128/);
  assert.doesNotMatch(withoutRender, /ExecStartPre=/);
});

test("prepare creates private profile and preserves other Preferences", () => {
  const { dir, run } = env();
  writeFileSync(join(dir, "config.json"), JSON.stringify({ cdpPort: 1 }));
  const folder = join(dir, "profile", "Default");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, "Preferences");
  const before = { session: { unrelated: true }, intl: { charset: "UTF-8" }, other: { enabled: 1 } };
  writeFileSync(path, JSON.stringify(before));
  run("prepare");
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
    ...before, session: { ...before.session, restore_on_startup: 1 },
    intl: { ...before.intl, accept_languages: "zh-CN,zh,en-US,en" },
  });
});
