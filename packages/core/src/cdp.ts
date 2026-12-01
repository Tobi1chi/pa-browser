import { setTimeout as delay } from "node:timers/promises";

export const chromeUnavailable = "Chrome 连不上。请运行 systemctl --user status pa-browser-chrome。";
export const cdpTimeout = "CDP 操作超时。";

export async function browserSocket(port: number): Promise<string> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1800) });
    if (!response.ok) throw new Error();
    const { webSocketDebuggerUrl } = await response.json() as { webSocketDebuggerUrl?: string };
    if (!webSocketDebuggerUrl) throw new Error();
    return webSocketDebuggerUrl;
  } catch {
    throw new Error(chromeUnavailable);
  }
}

export interface Target {
  targetId: string;
  type: string;
  title: string;
  url: string;
  openerId?: string;
}

export interface Dialog {
  type: string;
  message: string;
}

export class CDP extends EventTarget {
  socket: WebSocket;
  dialog?: Dialog;
  #answered?: Dialog;
  #id = 0;
  #pending = new Map<number, (message: Message) => void>();
  #ready: Promise<void>;

  constructor(url: string) {
    super();
    const socket = this.socket = new WebSocket(url);
    this.#ready = new Promise((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error(chromeUnavailable)), { once: true });
    });
    socket.addEventListener("message", event => {
      const message = JSON.parse(event.data as string) as Message;
      if (message.id !== undefined) this.#pending.get(message.id)?.(message);
      if (message.method === "Page.javascriptDialogOpening") {
        this.dialog = message.params;
        this.dispatchEvent(new Event("dialog"));
      }
      if (message.method === "Page.javascriptDialogClosed") this.dialog = undefined;
    });
    socket.addEventListener("close", () => {
      for (const receive of this.#pending.values()) receive({ error: { message: "CDP 连接已断开。" } });
    });
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    await this.#ready;
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish({ error: { message: cdpTimeout } }), 4000);
      const finish = (message: Message) => {
        clearTimeout(timer);
        this.#pending.delete(id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result as T);
      };
      if (this.socket.readyState !== WebSocket.OPEN) {
        finish({ error: { message: "CDP 连接已断开。" } });
        return;
      }
      this.#pending.set(id, finish);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async pages(): Promise<Target[]> {
    const { targetInfos } = await this.call<{ targetInfos: Target[] }>("Target.getTargets");
    return targetInfos.filter(target => target.type === "page");
  }

  async answerDialog(dialog: Dialog, accept: boolean, promptText?: string): Promise<boolean> {
    if (this.dialog !== dialog || this.#answered === dialog) return false;
    this.#answered = dialog;
    await this.call("Page.handleJavaScriptDialog", { accept, promptText });
    if (this.dialog === dialog) this.dialog = undefined;
    return true;
  }

  close(): void {
    this.socket.close();
  }
}

interface Message {
  id?: number;
  method?: string;
  params?: Dialog;
  result?: unknown;
  error?: { message: string };
}

export async function chromeStatus(port: number): Promise<boolean> {
  try {
    await browserSocket(port);
    return true;
  } catch {
    return false;
  }
}

export async function chromeStop(port: number, running: () => boolean): Promise<void> {
  let cdp: CDP | undefined;
  try {
    cdp = new CDP(await browserSocket(port));
    await cdp.call("Browser.close");
  } catch (error) {
    // Chrome may close the transport before sending its final reply.
    if (running() && await chromeStatus(port)) throw error;
  } finally {
    cdp?.close();
  }
  while (running()) await delay(100);
}
