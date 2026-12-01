import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface BrowserConfig {
  display: number;
  rfbPort: number;
  viewPort: number;
  cdpPort: number;
  width: number;
  height: number;
  chrome: string;
  xvnc: string;
  websockify: string;
  novncDir: string;
  chromeArgs: string[];
  viewUrl: string;
  askFirst: string[];
}

export function dataDirectory(explicit?: string): string {
  return resolve(explicit ?? (process.env.PA_DATA_DIR
    ? join(process.env.PA_DATA_DIR, "pa-browser")
    : join(homedir(), ".local/share/pa/pa-browser")));
}

export function readConfig(dataDir: string): BrowserConfig {
  let user: Partial<BrowserConfig> = {};
  try {
    user = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8")) as Partial<BrowserConfig>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const viewPort = user.viewPort ?? 6087;
  const settings = {
    display: 97, rfbPort: 5997, viewPort, cdpPort: 47831, width: 1440, height: 900,
    chrome: "google-chrome-stable", xvnc: "Xtigervnc", websockify: "websockify", novncDir: "/usr/share/novnc",
    chromeArgs: [], askFirst: ["付款"],
    viewUrl: `http://127.0.0.1:${viewPort}/vnc.html?autoconnect=1&resize=scale`,
    ...user,
  };
  return settings;
}

export function requireCdpPort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("cdpPort 必须是固定的非零端口。");
}
