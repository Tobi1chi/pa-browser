import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { CDP, browserSocket, cdpTimeout, chromeUnavailable, type Dialog, type Target } from "./cdp.ts";
import { readConfig, requireCdpPort } from "./config.ts";
import { elements, focusedSubmit } from "./dom.ts";
import { holdFront, type Front } from "./front.ts";
import { NativeError, native } from "./native.ts";
import { cashierHost, credentialField, pageState, payCheck, printableKey, webUrl } from "./policy.ts";
import { clean, formatRead, parseSnapshot, readRows, resolveTarget, type Row } from "./snapshot.ts";

import { browserControl, type BrowserAction } from "./control.ts";

export type { BrowserAction };
export interface BrowserStatus {
  running: boolean; active: boolean; waiting: boolean; paused: boolean; takenOver: boolean;
  url?: string; title?: string; step?: number;
}
export { pageState, payCheck } from "./policy.ts";

export interface BrowserOptions {
  dataDir: string;
  cdpPort?: number;
  /** X display Chrome runs on. Left out, window order is not managed. */
  display?: number;
  viewUrl?: string;
  askFirst?: string[];
  agentBrowser?: string;
  onLog?(level: "info" | "warn" | "error", msg: string): void;
}

export interface Browser {
  session(id: string): Session;
  status(): Promise<BrowserStatus>;
  control(action: BrowserAction): Promise<{ paused: boolean; takenOver: boolean }>;
  reclaim(idleMs: number): Promise<void>;
  close(): Promise<void>;
}

export interface Session {
  open(a: { url: string; newWindow?: boolean }, signal?: AbortSignal): Promise<string>;
  read(a?: { find?: string; limit?: number; from?: number }, signal?: AbortSignal): Promise<string>;
  do(a: { steps: Step[]; signal?: AbortSignal; approve?: (action: "submitForm" | "browserLogin") => Promise<boolean> }): Promise<string>;
  screenshot(signal?: AbortSignal): Promise<{ path: string; text: string }>;
  window(a: { action: "list" | "new" | "switch" | "close"; id?: string }, signal?: AbortSignal): Promise<string>;
  handoff(a: { reason: string }, signal?: AbortSignal): Promise<string>;
}

export interface Step {
  do: "click" | "fill" | "select" | "press" | "check" | "uncheck" | "scroll" | "upload" | "dialog" | "wait";
  on?: string;
  value?: string;
}

interface Mapping {
  daemon: string;
  lastUsed: number;
  current?: string;
  windows: { id: string; opener?: string }[];
}

interface Snapshot {
  rows: Row[];
  state: string;
}

const displayUrl = (url: string) => url.length > 100 ? url.replace(/[?#].*$/, "") : url;
const pageLine = (page: Target) => [clean(page.title), displayUrl(page.url)].filter(Boolean).join(" ");
const actionTimeout = "这一步超时了。先去订单或记录页看有没有成功，不要再点一次。";
const operationFailed = "浏览器操作失败，请先 browser_read 查看当前页面。";
const clickUnread = "已发出点击，但没能读取结果页。先去订单或记录页核对，不要重复点击。";
const pageGone = "原来的页面不在了（浏览器重开过，或闲置太久已关闭）。";
const dialogUnconfirmed = "弹窗回应未确认，请查看当前页面。";
const stateNames = { captcha: "要过验证", refused: "网站拒绝访问" };
const loginHint = "【这页要求登录】任务需要登录才用 browser_handoff。";
const ownerCredential = "密码和验证码要用户自己填，没有填。用 browser_handoff 交给用户。";
const joinLines = (...lines: string[]) => lines.filter(Boolean).join("\n");
const selector = (row: Row) => row.selector ?? "@" + row.ref;

export function createBrowser(o: BrowserOptions): Browser {
  const dataDir = resolve(o.dataDir);
  const config = readConfig(dataDir);
  const port = o.cdpPort ?? config.cdpPort;
  requireCdpPort(port);
  const viewUrl = o.viewUrl ?? config.viewUrl;
  const askFirst = (o.askFirst ?? config.askFirst).map(word => word.trim()).filter(word => word && word !== "付款");
  const call = native(dataDir, port, o.agentBrowser, o.onLog);
  const { display } = o;
  const waiting = new Set<string>();
  let front: Front | undefined;
  let connecting: Promise<void> | undefined;
  async function ready(): Promise<void> {
    if (display === undefined || front && !front.closed) return;
    await (connecting ??= holdFront(display, o.onLog).then(next => { front = next; if (front) front.held = controls.state().paused || waiting.size > 0; }).finally(() => { connecting = undefined; }));
  }
  /** Put the window in front of the user, and keep it there until the task goes on. */
  async function bringForward(cdp: CDP, id: string, page: Target): Promise<void> {
    currentId = id;
    waiting.add(id);
    if (front) front.held = true;
    front?.allow();
    await cdp.call("Target.activateTarget", { targetId: page.targetId }).catch(() => {});
  }
  function resumed(id: string): void {
    waiting.delete(id);
    if (front) front.held = controls.state().paused || waiting.size > 0;
  }
  const windowFile = join(dataDir, "windows.json");
  const mappings = new Map<string, Mapping>(existsSync(windowFile)
    ? Object.entries(JSON.parse(readFileSync(windowFile, "utf8")) as Record<string, Mapping>) : []);
  for (const mapping of mappings.values()) mapping.lastUsed ??= Date.now();
  const sessions = new Map<string, ReturnType<typeof makeSession>>();
  const active = new Map<string, number>();
  const controls = browserControl();
  let currentId: string | undefined;
  const stepsBySession = new Map<string, number>();
  const reclaiming = new Map<string, Promise<void>>();
  const dialogPages = new Map<string, CDP>();
  let closing = false;
  const blockedFile = join(dataDir, "blocked.jsonl");
  const blocked = new Map<string, number>();
  if (existsSync(blockedFile)) {
    for (const line of readFileSync(blockedFile, "utf8").trim().split("\n").filter(Boolean)) {
      const entry = JSON.parse(line) as { at: string; kind: string; host: string };
      blocked.set(entry.host + ":" + entry.kind, Date.parse(entry.at));
    }
  }

  function save() {
    const pending = windowFile + "." + process.pid;
    writeFileSync(pending, JSON.stringify(Object.fromEntries(mappings)), { mode: 0o600 });
    renameSync(pending, windowFile);
  }

  function unwatch(targetId: string) {
    dialogPages.get(targetId)?.close();
    dialogPages.delete(targetId);
  }

  function stateLine(page: Target, rows: Row[], hasPassword: boolean): string {
    const state = pageState({ ...page, text: rows.filter(row => !row.ref || row.role === "heading" || row.role === "clickable").map(row => row.text).join("\n"), hasPassword });
    if (state === "ok") return "";
    if (state === "login") return loginHint;
    const host = new URL(page.url).hostname;
    const key = host + ":" + state;
    const now = Date.now();
    if (now - (blocked.get(key) ?? 0) >= 3600_000) {
      const title = page.title.replace(/(https?:\/\/[^\s?#]+)[?#]\S+/g, "$1");
      appendFileSync(blockedFile, JSON.stringify({ at: new Date(now).toISOString(), host, kind: state, title }) + "\n", { mode: 0o600 });
      blocked.set(key, now);
    }
    return `【${stateNames[state]}】调用 browser_handoff 交给用户。`;
  }

  return {
    session(id) {
      const existing = sessions.get(id);
      if (existing) return existing;
      const mapping = mappings.get(id) ?? { daemon: "p" + randomBytes(4).toString("hex"), windows: [], lastUsed: Date.now() };
      const session = makeSession(id, mapping);
      sessions.set(id, session);
      return session;
    },
    async control(action) {
      const result = await controls.act(action);
      if (result.paused) await Promise.allSettled(reclaiming.values());
      if (front) front.held = controls.state().paused || waiting.size > 0;
      return controls.state();
    },
    async status() {
      const base = () => ({ active: active.size > 0, waiting: waiting.size > 0, ...controls.state() });
      const socket = await browserSocket(port).catch(() => undefined);
      if (!socket) return { running: false, ...base() };
      const cdp = new CDP(socket);
      try {
        const focus = [...waiting].at(-1) ?? currentId ?? [...mappings]
          .filter(([, m]) => m.current).sort(([, a], [, b]) => b.lastUsed - a.lastUsed)[0]?.[0];
        const pages = await cdp.pages().catch(() => []);
        const target = focus && mappings.get(focus)?.current;
        const page = pages.find(p => p.targetId === target) ?? pages.find(p => webUrl(p.url));
        const step = focus ? stepsBySession.get(focus) : undefined;
        return { running: true, ...base(), ...(page && webUrl(page.url) ? { url: page.url, title: page.title } : {}), ...(step ? { step } : {}) };
      } finally { cdp.close(); }
    },
    async reclaim(idleMs) {
      const cutoff = Date.now() - idleMs;
      const idle = (id: string, mapping: Mapping) =>
        !closing && !controls.state().paused && !waiting.has(id) && mapping.windows.length > 0 && mappings.get(id) === mapping &&
        !active.has(id) && !reclaiming.has(id) && mapping.lastUsed <= cutoff;
      const candidates = [...mappings].filter(([id, mapping]) => idle(id, mapping));
      if (!candidates.length) return;
      const url = await browserSocket(port).catch(() => undefined);
      if (!url) return;
      const cdp = new CDP(url);
      try {
        const pages = await cdp.pages().catch(() => undefined);
        if (!pages) return;
        const results = await Promise.allSettled(candidates.filter(([id, mapping]) => idle(id, mapping)).map(([id, mapping]) => {
          const reclaim = (async () => {
            const owned = new Set(mapping.windows.map(w => w.id));
            for (let size = -1; size !== owned.size;) {
              size = owned.size;
              for (const page of pages) if (page.openerId && owned.has(page.openerId)) owned.add(page.targetId);
            }
            for (const page of pages) if (owned.has(page.targetId)) await cdp.call("Target.closeTarget", { targetId: page.targetId });
            await call(mapping.daemon, ["close"]);
            for (const targetId of owned) unwatch(targetId);
            mapping.windows = [];
            resumed(id);
            sessions.get(id)?.forgetPages();
            save();
          })().finally(() => reclaiming.delete(id));
          reclaiming.set(id, reclaim);
          return reclaim;
        }));
        for (const result of results) if (result.status === "rejected") throw result.reason;
      } finally { cdp.close(); }
    },
    async close() {
      closing = true;
      controls.close();
      front?.close();
      await Promise.allSettled(reclaiming.values());
      for (const targetId of dialogPages.keys()) unwatch(targetId);
      await Promise.allSettled([...mappings.values()].filter(({ windows }) => windows.length).map(({ daemon }) => call(daemon, ["close"])));
    },
  };

  function makeSession(id: string, mapping: Mapping): Session & { forgetPages(): void } {
    let restoreFrame = false;
    const ab = async <T = Record<string, unknown>>(...args: string[]) => {
      if (restoreFrame) {
        restoreFrame = false;
        if (args[0] !== "tab" && args[0] !== "close") await call(mapping.daemon, ["frame", "main"]);
      }
      return call<T>(mapping.daemon, args);
    };
    const pendingDialog = (page: Target) => dialogPages.get(page.targetId)?.dialog;

    async function mutate<T>(page: Target, ...args: string[]): Promise<T | undefined> {
      const stop = new AbortController();
      let opened = false;
      const grace = once(dialogPages.get(page.targetId)!, "dialog", { signal: stop.signal }).then(() => {
        opened = true;
        return delay<undefined>(500, undefined, { signal: stop.signal });
      });
      const response = call<T>(mapping.daemon, args, () => opened).then(
        result => opened ? undefined : result,
        error => { if (opened) return undefined; throw error; },
      );
      try { return await Promise.race([response, grace]); }
      finally { stop.abort(); }
    }
    const evaluate = async <T>(fn: () => T): Promise<T> =>
      (await ab<{ result: T }>("eval", `(${fn.toString()})()`)).result;
    const heard = new Map<string, { url: string; rows: Row[] }>();
    const socket = join(dataDir, "run", mapping.daemon + ".sock");
    let bound = existsSync(socket) ? mapping.current : undefined;

    async function inFrame<T>(ref: string | undefined, operation: () => Promise<T>, page?: Target): Promise<T> {
      if (!ref) return operation();
      await ab("frame", "@" + ref);
      try { return await operation(); }
      finally {
        if (page && pendingDialog(page)) restoreFrame = true;
        else await ab("frame", "main");
      }
    }

    function payment(text: string, url: string, context?: string, role?: string, matchWords = false): string {
      const reason = payCheck({ text, url, context, role });
      if (reason) return `这一步要用户付款，没有点。原因：${reason}；按钮：“${text || "当前控件"}”；页面：${displayUrl(url)}。最后回复写明原因、买什么、多少钱和进度，请用户打开 ${viewUrl} 付款，然后结束。被叫回先 browser_read。`;
      const word = matchWords && askFirst.find(word => text.toLowerCase().includes(word.toLowerCase()));
      return word ? `这一步要先问用户，没有点。控件“${text}”含“${word}”。${viewUrl}` : "";
    }

    async function bind(cdp: CDP, targetId: string): Promise<void> {
      if (!dialogPages.has(targetId)) {
        // Chrome delivers dialog events only to Page clients that were already listening.
        const page = new CDP(`ws://127.0.0.1:${port}/devtools/page/${targetId}`);
        dialogPages.set(targetId, page);
        try {
          await page.call("Page.enable");
          // Every task acts in its own window without raising it, so covered pages must still render and keep focus.
          await page.call("Emulation.setFocusEmulationEnabled", { enabled: true });
        }
        catch (error) { unwatch(targetId); throw error; }
      }
      if (bound !== targetId || !existsSync(socket)) {
        await ab("tab", targetId);
        bound = targetId;
      }
      if (mapping.current !== targetId) {
        mapping.current = targetId;
        save();
      }
    }

    async function newTarget(cdp: CDP): Promise<Target> {
      const { targetId } = await cdp.call<{ targetId: string }>("Target.createTarget", { url: "about:blank", newWindow: true });
      mapping.windows.push({ id: targetId });
      await bind(cdp, targetId);
      return { targetId, url: "about:blank", title: "", type: "page" };
    }

    async function refresh(cdp: CDP, notes: string[]): Promise<Target> {
      const pages = await cdp.pages();
      let active = mapping.current;
      while (active && !pages.some(p => p.targetId === active)) active = mapping.windows.find(w => w.id === active)?.opener;
      active ??= mapping.windows.find(w => pages.some(p => p.targetId === w.id))?.id;
      let switched = false;
      let next: Target | undefined;
      while ((next = pages.find(page => page.openerId && mapping.windows.some(w => w.id === page.openerId) &&
          !mapping.windows.some(w => w.id === page.targetId)))) {
        mapping.windows.push({ id: next.targetId, opener: next.openerId });
        active = next.targetId;
        switched = true;
      }
      const current = pages.find(page => page.targetId === active);
      const old = mapping.current;
      const before = mapping.windows.length;
      mapping.windows = mapping.windows.filter(w => {
        if (pages.some(p => p.targetId === w.id)) return true;
        unwatch(w.id);
        return false;
      });
      if (!current) {
        if (old) notes.push(pageGone);
        return newTarget(cdp);
      }
      if (active !== old) {
        await bind(cdp, current.targetId);
        notes.push(switched ? `已切到新窗口 ${pageLine(current)}。` : "原窗口已关闭，已切回之前的窗口。");
      } else if (before !== mapping.windows.length) save();
      return current;
    }

    type Operation = (cdp: CDP, page: Target, notes: string[], created: boolean, lease: Awaited<ReturnType<typeof controls.enter>>) => Promise<string>;
    async function withWindow(operation: Operation, signal?: AbortSignal): Promise<string> {
      while (reclaiming.has(id)) await reclaiming.get(id)?.catch(() => {});
      const lease = await controls.enter(signal);
      currentId = id;
      active.set(id, (active.get(id) ?? 0) + 1);
      resumed(id);
      let cdp: CDP | undefined;
      try {
        cdp = new CDP(await browserSocket(port));
        await ready();
        mappings.set(id, mapping);
        const notes: string[] = [];
        const old = mapping.current;
        const page = await refresh(cdp, notes);
        if (old === page.targetId) await bind(cdp, page.targetId);
        return await operation(cdp, page, notes, !old || notes.includes(pageGone), lease);
      } finally {
        lease.leave();
        cdp?.close();
        const remaining = active.get(id)! - 1;
        if (remaining) active.set(id, remaining);
        else { active.delete(id); stepsBySession.delete(id); }
        if (mappings.get(id) === mapping) {
          mapping.lastUsed = Date.now();
          save();
        }
      }
    }

    async function text(operation: Operation, signal?: AbortSignal): Promise<string> {
      try { return await withWindow(operation, signal); }
      catch (error) {
        if (error instanceof NativeError) {
          if (!await browserSocket(port).catch(() => null)) return chromeUnavailable;
          return error.timeout ? actionTimeout : operationFailed;
        }
        if (error instanceof Error) {
          if (error.message === chromeUnavailable) return chromeUnavailable;
          if (error.message === cdpTimeout) return operationFailed;
        }
        throw error;
      }
    }

    async function snapshot(page: Target): Promise<Snapshot> {
      const capture = () => ab<{ snapshot: string }>("snapshot", "-c");
      const { snapshot } = await capture().catch(error => {
        if (error instanceof NativeError && error.documentChanged) return capture();
        throw error;
      });
      const info = await evaluate(elements);
      Object.assign(page, { title: info.title, url: info.url });
      const rows = parseSnapshot(snapshot, info.rows);
      const framedDates = rows.filter(row => row.role === "date" && row.frame);
      for (const ref of new Set(framedDates.map(row => row.frame))) {
        const dates = (await inFrame(ref, () => evaluate(elements))).rows.filter(row => row.role === "date");
        for (const row of framedDates.filter(row => row.frame === ref)) {
          const index = dates.findIndex(date => date.name === row.text);
          if (index >= 0) {
            const [date] = dates.splice(index, 1);
            Object.assign(row, { selector: date.selector, value: date.value });
          }
        }
      }
      for (const file of info.rows.filter(row => row.role === "dropzone")) {
        if (!rows.some(row => row.selector === file.selector && row.text === file.name))
          rows.push({ role: file.role, ref: `e${910000 + rows.length}`, text: file.name, selector: file.selector });
      }
      return { rows, state: stateLine(page, rows, info.hasPassword) };
    }

    async function answerDialog(page: Target, dialog: Dialog, value: string) {
      return dialogPages.get(page.targetId)?.answerDialog(dialog, value !== "dismiss",
        value.startsWith("accept:") ? value.slice(7) : undefined).catch(() => false);
    }

    async function observeDialog(page: Target, notes: string[]): Promise<Dialog | undefined> {
      const dialog = pendingDialog(page);
      if (!dialog) return;
      const line = `弹窗 ${dialog.type}：${dialog.message}`;
      if (!notes.includes(line)) notes.push(line);
      if (dialog.type === "alert") {
        if (await answerDialog(page, dialog, "accept")) return dialogPages.get(page.targetId)?.dialog;
        if (!notes.includes(dialogUnconfirmed)) notes.push(dialogUnconfirmed);
      }
      return dialog;
    }

    async function focusedControl() {
      let focus = await evaluate(focusedSubmit);
      let depth = 0;
      try {
        while (focus.frame) {
          await ab("frame", focus.frame);
          depth++;
          focus = await evaluate(focusedSubmit);
        }
        return focus;
      } finally {
        if (depth) await ab("frame", "main");
      }
    }

    async function perform(page: Target, step: Step, rows: Row[], notes: string[], suggest: boolean,
      approve?: (action: "submitForm" | "browserLogin") => Promise<boolean | "changed">): Promise<string> {
      const value = step.value ?? "";
      const old = heard.get(page.targetId);
      let row: Row | undefined;
      if (step.on) {
        const choices = step.do === "upload" && rows.some(row => row.role === "dropzone" && row.text === step.on)
          ? rows.filter(row => row.role === "dropzone" && row.text === step.on) : rows;
        try { row = resolveTarget(choices, step.on, old?.url === page.url ? old.rows : undefined, suggest); }
        catch (error) {
          heard.set(page.targetId, { url: page.url, rows });
          return (error as Error).message;
        }
      }
      const action = step.do;
      if (["click", "press", "select", "fill", "check", "uncheck"].includes(action) && cashierHost(page.url))
        return payment(row?.text ?? (action === "press" ? value : ""), page.url);
      if (action === "click" && row) {
        const index = rows.indexOf(row);
        const neighbours = (offset: number) => {
          const text: string[] = [];
          for (let i = index + offset; Math.abs(i - index) <= 4; i += offset) {
            const adjacent = rows[i];
            if (!adjacent || adjacent.role === "heading" || adjacent.context || adjacent.frame !== row.frame) break;
            if (!adjacent.ref) text.push(adjacent.text);
          }
          return text;
        };
        const context = row.context ?? [...neighbours(-1).reverse(), ...neighbours(1)].join(" ");
        const stopped = payment(row.role === "editable" ? row.value || row.text : row.text, page.url, context, row.role, true);
        if (stopped) return stopped;
      }
      const confirm = async (label: string, submits = false) => {
        const approval = /登录|登入|sign[ -]?in|log[ -]?in/i.test(label) ? "browserLogin"
          : submits || /提交|发送|submit|send|confirm/i.test(label) ? "submitForm" : undefined;
        if (!approval || !approve) return "";
        const decision = await approve(approval);
        return decision === "changed" ? "浏览器已交接，请先 browser_read 核对页面后再操作。"
          : decision ? "" : "用户未批准，网页没有提交。";
      };
      if (action === "click" && row) {
        const blocked = await confirm(row.text, row.submits);
        if (blocked) return blocked;
      }
      if (action === "press") {
        if (row) await ab("focus", selector(row));
        const enter = /(?:^|\+)Enter$/i.test(value);
        const printable = printableKey(value);
        const focus = enter || printable ? await focusedControl() : undefined;
        if (printable && focus?.field && credentialField(focus.field)) return ownerCredential;
        if (enter && focus) {
          const stopped = payment(focus.text ?? "", focus.url ?? page.url, focus.context, focus.role, true);
          if (stopped) return stopped;
          const blocked = await confirm(focus.text ?? "", focus.submits);
          if (blocked) return blocked;
        }
        await mutate(page, "press", "--", value);
      } else if (action === "scroll") {
        if (row) await ab("scrollintoview", selector(row));
        else if (value === "bottom" || value === "top") await ab("eval", `window.scrollTo(0,${value === "top" ? 0 : "document.scrollingElement.scrollHeight"})`);
        else await ab("scroll", value === "up" ? "up" : "down", "700");
        await delay(250);
      } else if (action === "wait") {
        await ab("wait", row ? selector(row) : value || "500");
      } else if (!row) {
        return `“${action}”需要 on 指定控件。`;
      } else if (action === "upload") {
        const paths = value.split("\n").map(path => path.trim()).filter(Boolean);
        if (!paths.length || paths.some(path => !isAbsolute(path))) return "上传需要本机文件的绝对路径。";
        let input = selector(row);
        if (row.role !== "dropzone" && (await ab<{ value: string }>("get", "attr", input, "type")).value !== "file") {
          const files = rows.filter(r => r.role === "dropzone");
          const inputs = [...new Set(files.map(selector))];
          if (inputs.length > 1) return `页面有多个上传控件：${files.slice(0, 5).map(r => r.text).join("、")}`;
          input = inputs[0] ?? "input[type=file]";
          if (!inputs.length && (await ab<{ count: number }>("get", "count", input)).count > 1)
            return "页面有多个文件输入框，请指明上传控件。";
        }
        await ab("upload", "--", input, ...paths);
      } else if (action === "fill") {
        return inFrame(row.role === "date" ? row.frame : undefined, async () => {
          const input = selector(row);
          const attr = async (name: string) => (await ab<{ value?: string }>("get", "attr", input, name)).value;
          if (credentialField({ label: row.text, placeholder: row.placeholder, type: await attr("type"), autocomplete: await attr("autocomplete") }) ||
              credentialField({ placeholder: await attr("placeholder") ?? await attr("aria-placeholder") })) return ownerCredential;
          const result = await mutate<{ dialogOpened?: boolean }>(page, "fill", input, "--", value);
          if (!result || result.dialogOpened || pendingDialog(page)) return "";
          const actual = row.role === "editable" ? (await ab<{ text: string }>("get", "text", input)).text
            : (await ab<{ value: string }>("get", "value", input)).value;
          if (actual === value) return "";
          notes.push(`${row.text || "该字段"}实际是 ${actual || "空值"}。`);
          return "填写结果与要求不同，已停在此步。";
        }, page);
      } else if (action === "select") {
        await mutate(page, "select", "--", selector(row), value);
      } else if (action === "click" || action === "check" || action === "uncheck") {
        await mutate(page, action, selector(row));
      }
      return "";
    }

    return {
      forgetPages() { heard.clear(); bound = undefined; },
      open: ({ url, newWindow }, signal) => (url = webUrl(url) ?? "") ? text(async (cdp, page, notes, created) => {
        if (newWindow && !created) page = await newTarget(cdp);
        const opened = await ab<Target>("open", "--", url);
        heard.delete(page.targetId);
        page = { ...page, ...opened };
        await observeDialog(page, notes);
        const current = await refresh(cdp, notes);
        if (current.targetId === page.targetId && !current.title && page.title) Object.assign(current, page);
        return joinLines(await observeDialog(current, notes) ? "" : (await snapshot(current)).state, pageLine(current), ...notes);
      }, signal) : Promise.resolve("只能打开 http 或 https 网页。"),
      read: (args, signal) => text(async (_cdp, page, notes) => {
        if (await observeDialog(page, notes)) return joinLines(pageLine(page), ...notes);
        const { rows, state } = await snapshot(page);
        const { matches, offset, max } = readRows(rows, args);
        for (const row of matches.slice(offset, offset + Math.min(max, 150))) {
          if (row.role !== "link" || row.path || !row.ref) continue;
          const { value } = await ab<{ value?: string }>("get", "attr", selector(row), "href");
          if (value) row.path = value;
        }
        heard.set(page.targetId, { url: page.url, rows });
        return joinLines(state, formatRead(pageLine(page), rows, args), ...notes);
      }, signal),
      do: ({ steps, signal, approve }) => text(async (cdp, page, notes, _created, lease) => {
        const checkApproval = approve && (async (action: Parameters<typeof approve>[0]) => {
          const decision = await lease.during(() => approve(action));
          return decision.changed ? "changed" as const : decision.value;
        });
        let state = "";
        let failed = "";
        let clicked = false;
        async function recoverWindow(targetId: string): Promise<boolean> {
          page = await refresh(cdp, notes);
          return page.targetId !== targetId;
        }
        async function observe<T>(read: () => Promise<T>): Promise<T> {
          try { return await read(); }
          catch (error) {
            if (error instanceof NativeError && error.targetClosed && await recoverWindow(page.targetId)) return read();
            throw error;
          }
        }
        try {
          for (const [index, step] of steps.entries()) {
            await lease.checkpoint();
            stepsBySession.set(id, index + 1);
            if (index > 0 && !pendingDialog(page)) page = await refresh(cdp, notes);
            let pending = await observeDialog(page, notes);
            if (step.do === "dialog") {
              const value = step.value ?? "";
              if (value !== "dismiss" && value !== "accept" && !value.startsWith("accept:")) {
                failed = "弹窗操作用 accept、dismiss 或 accept:文字。";
                break;
              }
              const deadline = performance.now() + 2000;
              while (!pending && performance.now() < deadline) {
                await delay(100);
                pending = await observeDialog(page, notes);
              }
              if (!pending) { failed = "没有等待处理的弹窗。"; break; }
              if (value !== "dismiss") {
                failed = payment(pending.message, page.url, pending.message, pending.type, true);
                if (failed) break;
              }
              if (!await answerDialog(page, pending, value)) { failed = dialogUnconfirmed; break; }
            } else {
              if (pending) break;
              const snap = await observe(() => snapshot(page));
              state = snap.state;
              if (state && state !== loginHint) break;
              try {
                failed = await perform(page, step, snap.rows, notes, index === 0, checkApproval);
                if (!failed && step.do === "click") clicked = true;
              } catch (error) {
                if (!(error instanceof NativeError)) throw error;
                if (step.do === "click" && (error.targetClosed || error.documentChanged)) {
                  clicked = true;
                  if (error.targetClosed && !await recoverWindow(page.targetId)) failed = clickUnread;
                } else if (step.do === "click" && error.code === "outcome_unknown") {
                  failed = clickUnread;
                } else {
                  failed = error.timeout ? actionTimeout : `“${step.do}”没完成，请查看当前页面。`;
                }
              }
              if (failed) break;
            }
            if (["click", "press", "select", "dialog"].includes(step.do)) await delay(100);
            if (!pendingDialog(page)) page = await refresh(cdp, notes);
            await observeDialog(page, notes);
          }
          if (failed !== actionTimeout && failed !== clickUnread) {
            if (!pendingDialog(page)) page = await refresh(cdp, notes);
            if (!await observeDialog(page, notes)) state = (await observe(() => snapshot(page))).state;
          }
        } catch (error) {
          if (!clicked) throw error;
          return joinLines(failed === clickUnread ? "" : failed, clickUnread, ...notes, pageLine(page));
        }
        if (failed.includes(viewUrl)) await bringForward(cdp, id, page);
        return joinLines(state, failed, ...notes, failed || notes.length || state && state !== loginHint ? "" : "好了。", pageLine(page));
      }, signal),
      async screenshot(signal) {
        let path = "";
        const result = await text(async (_cdp, page, notes) => {
          const dir = join(dataDir, "shots");
          mkdirSync(dir, { recursive: true, mode: 0o700 });
          const saved = join(dir, Date.now() + "-" + randomBytes(3).toString("hex") + ".png");
          await ab("screenshot", "--", saved);
          path = saved;
          return joinLines(pageLine(page), ...notes, path);
        }, signal);
        return { path, text: result };
      },
      window: ({ action, id: targetId }, signal) => text(async (cdp, page, notes, created) => {
        if (action === "list") {
          const pages = await cdp.pages();
          return joinLines(...mapping.windows.map(w => {
            const p = pages.find(p => p.targetId === w.id);
            return p ? `${w.id === mapping.current ? "* " : ""}${w.id} ${pageLine(p)}` : "";
          }), ...notes);
        }
        if (action === "new") {
          if (!created) page = await newTarget(cdp);
          return joinLines("已打开新窗口。", pageLine(page), ...notes);
        }
        const selected = mapping.windows.find(w => w.id === (targetId ?? page.targetId));
        if (!selected) return "找不到这个窗口，请先 browser_window list。";
        if (action === "switch") await bind(cdp, selected.id);
        else {
          await cdp.call("Target.closeTarget", { targetId: selected.id });
          heard.delete(selected.id);
          notes.push("已关闭窗口。");
          if (mapping.windows.length === 1) {
            await ab("close");
            mapping.windows = [];
            delete mapping.current;
            bound = undefined;
            mappings.delete(id);
            save();
            return joinLines(...notes);
          }
        }
        page = await refresh(cdp, notes);
        return joinLines(pageLine(page), ...notes);
      }, signal),
      handoff: ({ reason }, signal) => text(async (cdp, page, notes) => {
        await bringForward(cdp, id, page);
        return joinLines(pageLine(page), ...notes,
          `最后回复写明原因（${reason}）、请用户打开 ${viewUrl} 做什么、做到哪一步，然后结束。用户弄好会再叫你，先 browser_read。`);
      }, signal),
    };
  }
}
