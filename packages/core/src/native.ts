import { execFile } from "node:child_process";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

function executable(): string {
  const here = createRequire(import.meta.url);
  const require = createRequire(here.resolve("agent-browser/package.json"));
  const report = process.report.getReport() as { header?: { glibcVersionRuntime?: string } };
  const platform = process.platform === "linux" ? (report.header?.glibcVersionRuntime ? "-gnu" : "-musl") :
    process.platform === "win32" ? "-msvc" : "";
  return require.resolve(`@agent-browser/cli-${process.platform}-${process.arch}${platform}/bin/agent-browser${process.platform === "win32" ? ".exe" : ""}`);
}

interface Reply<T> {
  success: boolean;
  data: T;
  error?: string;
  code?: string;
  errorCode?: string;
}

export class NativeError extends Error {
  readonly timeout: boolean;
  readonly code: string;
  constructor(error: string, code = "") {
    super(error);
    this.code = code;
    this.timeout = /timeout|timed out|超时/i.test(code + " " + error);
  }

  get documentChanged(): boolean {
    return /document changed while the snapshot was being captured/i.test(this.message);
  }

  get targetClosed(): boolean {
    return /tab_gone|bound tab is gone|target closed|DOM\.enable.*detached/i.test(this.code + " " + this.message);
  }
}

export function nativeWarning(message: string, args: string[]): string {
  const [command] = args;
  const values = command === "upload" ? args.slice(3)
    : ["fill", "select", "press"].includes(command) ? args.slice(-1) : [];
  const entered = values.flatMap(value => [value, ...value.split(/\r?\n/)]).filter(Boolean);
  message = message.replace(/\b[a-z][\w+.-]*:\/\/[^\s<>"'\x60?#]+(?:[?#]\S*)?/gi, raw => {
    if (entered.some(value => value.includes("://") && raw.includes(value))) return "[已隐藏]";
    try {
      const url = new URL(raw);
      return url.origin === "null" ? url.protocol + url.pathname : url.origin + url.pathname;
    } catch { return "[URL]"; }
  });
  const forms = new Set(entered.flatMap(value => [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value.toWellFormed())]));
  for (const value of forms) message = message.replaceAll(value, "[已隐藏]");
  return `agent-browser ${command}: ${message}`;
}

export function native(dataDir: string, port: number, binary?: string, onLog?: (level: "warn", message: string) => void) {
  const socketDir = join(dataDir, "run");
  mkdirSync(socketDir, { recursive: true, mode: 0o700 });
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("AGENT_BROWSER_")));
  Object.assign(env, {
    AGENT_BROWSER_SOCKET_DIR: socketDir,
    AGENT_BROWSER_NO_VERSION_CHECK: "1",
    AGENT_BROWSER_NO_AUTO_DIALOG: "1",
    DO_NOT_TRACK: "1",
  });
  return async <T = Record<string, unknown>>(session: string, args: string[], quiet?: () => boolean): Promise<T> => {
    const binding = join(socketDir, session + ".target");
    if (args[0] === "tab" && !existsSync(binding)) {
      // agent-browser 0.45.0 opens a spare tab when a pinned CDP session has no saved target.
      const pending = binding + "." + process.pid;
      writeFileSync(pending, JSON.stringify({ targetId: args[1], pinned: true }), { mode: 0o600 });
      renameSync(pending, binding);
    }
    const warn = (message: string) => { if (!quiet?.()) onLog?.("warn", nativeWarning(message, args)); };
    let stdout: string;
    try {
      ({ stdout } = await run(binary ??= executable(), ["--cdp", String(port), "--session", session, "--pin-tab", "--json", ...args],
        { env, maxBuffer: 16 * 1024 * 1024, timeout: args[0] === "wait" ? 65_000 : 33_000 }));
    } catch (error) {
      const result = error as { stdout?: string; stderr?: string; killed?: boolean; code?: string | number; signal?: string };
      if (!result.stdout) {
        const message = result.killed ? "操作超时。" : "agent-browser 无法运行。";
        warn(`${message} ${result.stderr?.trim() || result.code || result.signal || ""}`.trim());
        throw new NativeError(message);
      }
      stdout = result.stdout;
    }
    let response: Reply<T>;
    try { response = JSON.parse(stdout) as Reply<T>; }
    catch (error) {
      warn("原生响应无法解析为 JSON。");
      throw error;
    }
    if (!response.success) {
      const error = new NativeError(response.error ?? "agent-browser 操作失败。", response.code ?? response.errorCode);
      warn(error.code ? `[${error.code}] ${error.message}` : error.message);
      throw error;
    }
    return response.data;
  };
}
