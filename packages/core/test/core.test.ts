import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { CDP, type Target } from "../src/cdp.ts";
import { createBrowser, pageState, payCheck } from "../src/index.ts";
import { NativeError, nativeWarning } from "../src/native.ts";
import { credentialField, printableKey, webUrl } from "../src/policy.ts";
import { formatRead, parseSnapshot, resolveTarget } from "../src/snapshot.ts";

const nonWebUrls = ["file:///etc/hosts", "chrome://settings", "chrome-extension://abc/view.html", "view-source:https://example.com",
  "data:text/html,hello", "javascript:1", "blob:https://example.com/id", "devtools://devtools/bundled", "about:blank",
  "ftp://example.com", "mailto:mail@example.com", "custom+v1:opaque"];

function mockWebSocket(t: TestContext) {
  class Socket extends EventTarget {
    readonly url: string;
    constructor(url: string) { super(); this.url = url; }
    close() {}
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "WebSocket")!;
  Object.defineProperty(globalThis, "WebSocket", { ...descriptor, value: Socket });
  t.after(() => Object.defineProperty(globalThis, "WebSocket", descriptor));
}

test("web URLs keep HTTP schemes and complete scheme-free hosts", () => {
  assert.equal(webUrl("\x00\t HTTP://example.com/a \u0085"), "HTTP://example.com/a");
  assert.equal(webUrl("\r\nHtTpS://example.com/?u=a:b"), "HtTpS://example.com/?u=a:b");
  for (const host of ["example.com", "example.com:8080/a", "localhost:3000", "example.com/?u=a:b", "127.0.0.1:8080/a", "[::1]:3000"])
    assert.equal(webUrl(host), `https://${host}`);
  for (const url of nonWebUrls) {
    assert.equal(webUrl(url), undefined, url);
    assert.equal(webUrl(`\x01\n ${url.toUpperCase()} \t\x7f`), undefined, url);
  }
  assert.equal(webUrl(" \x00\t"), undefined);
});

test("open refuses non-web URLs before CDP, even for new windows and sessions", async t => {
  const cdp = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected CDP request"); });
  const browser = createBrowser({ dataDir: mkdtempSync(join(tmpdir(), "pa-browser-open-")) });
  for (const url of nonWebUrls) {
    assert.equal(await browser.session("existing").open({ url }), "只能打开 http 或 https 网页。");
    assert.equal(await browser.session(url).open({ url, newWindow: true }), "只能打开 http 或 https 网页。");
  }
  assert.equal(cdp.mock.callCount(), 0);
});

test("a CDP timeout during window binding returns browser failure text", async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "pa-browser-cdp-"));
  writeFileSync(join(dataDir, "windows.json"), JSON.stringify({
    task: { daemon: "task", current: "page", windows: [{ id: "page" }] },
  }));
  mockWebSocket(t);
  t.mock.method(globalThis, "fetch", async () => Response.json({ webSocketDebuggerUrl: "ws://127.0.0.1:1/devtools/browser/test" }));
  t.mock.method(CDP.prototype, "call", async (method: string) => {
    if (method === "Target.getTargets") return { targetInfos: [{ targetId: "page", type: "page" }] };
    throw new Error("CDP 操作超时。");
  });
  const browser = createBrowser({ dataDir });
  assert.equal(await browser.session("task").read(), "浏览器操作失败，请先 browser_read 查看当前页面。");
});

test("idle reclaim closes only idle sessions, stops their daemons, and explains reopening", async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "pa-browser-idle-"));
  const windows = join(dataDir, "windows.json");
  const logs = join(dataDir, "daemon-closes");
  const agentBrowser = join(dataDir, "fake-agent-browser");
  writeFileSync(agentBrowser, `#!/bin/sh
if [ "$7" = close ]; then echo "$4" >> "${logs}"; fi
echo '{"success":true,"data":{}}'
`, { mode: 0o700 });
  const cutoff = Date.now() - 3600_000;
  const seed = (id: string, lastUsed: number) => ({ daemon: id, current: id, windows: [{ id }], lastUsed });
  writeFileSync(windows, JSON.stringify({ idle: seed("idle", cutoff - 100), busy: seed("busy", cutoff - 100), recent: seed("recent", Date.now()) }));
  const saved = () => JSON.parse(readFileSync(windows, "utf8"));
  const closed: string[] = [];
  let created = 0;
  let reachable = false;
  const fetch = t.mock.method(globalThis, "fetch", async () => reachable
    ? Response.json({ webSocketDebuggerUrl: "ws://127.0.0.1:1/devtools/browser/test" })
    : new Response(null, { status: 503 }));
  mockWebSocket(t);
  const pages = new Map<string, Target>();
  const addPage = (targetId: string, openerId?: string) => pages.set(targetId,
    { targetId, type: "page", title: "订单", url: "http://127.0.0.1/order", openerId });
  for (const id of ["idle", "busy", "recent", "unrelated"]) addPage(id);
  addPage("idle-popup", "idle");
  const busyStarted = Promise.withResolvers<void>();
  const finishBusy = Promise.withResolvers<void>();
  t.mock.method(CDP.prototype, "call", async function (this: CDP, method: string, { targetId = "" } = {}) {
    if (method === "Page.enable" && this.socket.url.endsWith("/replacement"))
      this.dialog = { type: "confirm", message: "将扣款 ¥188，确认支付？" };
    assert.notEqual(method, "Page.handleJavaScriptDialog", "payment dialog must be left open");
    if (method === "Target.getTargets") return { targetInfos: [...pages.values()] };
    if (method === "Target.activateTarget" && targetId === "busy") {
      busyStarted.resolve();
      await finishBusy.promise;
    }
    if (method === "Target.createTarget") { created++; addPage("replacement"); return { targetId: "replacement" }; }
    if (method === "Target.closeTarget") { closed.push(targetId); pages.delete(targetId); }
  });
  const viewUrl = "http://127.0.0.1:6087/vnc.html";
  const browser = createBrowser({ dataDir, agentBrowser, viewUrl });
  const idle = browser.session("idle");
  t.after(() => browser.close());
  await browser.reclaim(3600_000);
  assert.deepEqual(Object.keys(saved()), ["idle", "busy", "recent"]);
  assert.deepEqual(closed, []);

  reachable = true;
  const handoff = browser.session("busy").handoff({ reason: "请扫码" });
  await busyStarted.promise;
  try {
    await browser.reclaim(3600_000);
    assert.deepEqual(closed, ["idle", "idle-popup"]);
    assert.deepEqual(saved().idle, { ...seed("idle", cutoff - 100), windows: [] });
    assert.equal(readFileSync(logs, "utf8"), "idle\n");
  } finally { finishBusy.resolve(); }
  const reply = await handoff;
  assert.match(reply, /最后回复.*请扫码.*做到哪一步.*结束.*browser_read/);
  assert.ok(reply.includes(viewUrl));
  assert.ok(saved().busy.lastUsed > cutoff);

  const before = fetch.mock.callCount();
  await browser.reclaim(3600_000);
  assert.equal(fetch.mock.callCount(), before);
  assert.match(await idle.window({ action: "new" }), /原来的页面不在了（浏览器重开过，或闲置太久已关闭）。/);
  assert.equal(created, 1);
  const payment = await idle.do({ steps: [{ do: "dialog", value: "accept" }] });
  assert.match(payment, /用户付款.*原因.*扣款.*多少钱.*进度.*browser_read/);
  assert.ok(payment.includes(viewUrl));
  assert.equal(await idle.window({ action: "close" }), "已关闭窗口。");
  assert.equal(saved().idle, undefined);
  assert.equal(readFileSync(logs, "utf8"), "idle\nidle\n");
  assert.deepEqual(closed, ["idle", "idle-popup", "replacement"]);
});

test("payments, cashiers and immediate charge contexts stop", () => {
  const url = "https://example.invalid/order";
  const stops = ["支付", "付款", "立即付", "去付", "确认付 ¥20", "转账", "打赏", "赞赏", "充值",
    "开启自动续费", "先用后付", "免密下单", "一键下单", "一键购买", "Pay now", "Buy now with 1-click", "Send money",
    "立即开通 ¥25/月", "Pay $12.00", "Confirm and pay", "投币并支付", "极速付款", "確認付款", "发红包", "塞钱进红包", "充电", "投喂", "Donate", "续费", "立即续费", "开通会员"];
  for (const text of stops) assert.ok(payCheck({ text, url }), text);
  for (const context of ["将免密支付", "同意后开通免密", "自动扣款", "自动续费", "将开启先用后付", "确认余额支付", "确认支付 ¥76", "转账给别人", "打赏 小铺"]) {
    assert.match(payCheck({ text: "提交订单", context, url }) ?? "", /周围文字/, context);
  }
  for (const host of ["cashier.alipay.com", "cashier1.alipay.com", "excashier.alipay.com", "mclient.alipay.com",
    "unitradeprod.alipay.com", "wx.tenpay.com", "payapp.weixin.qq.com", "cashier.jd.com", "pcashier.jd.com",
    "cashier.shop.invalid", "checkout.stripe.com", "buy.stripe.com", "www.paypal.com", "pay.google.com"]) {
    assert.match(payCheck({ text: "", role: "radio", url: `https://${host}/checkout` }) ?? "", /收银台/, host);
  }
  assert.ok(payCheck({ text: "将自动扣款 ¥29", context: "将自动扣款 ¥29", role: "confirm", url }));
  assert.ok(payCheck({ text: "将从招商银行(1234)扣款 ¥188，确认支付？", role: "confirm", url }));
  assert.match(payCheck({ text: "确认", role: "button", context: "将从招商银行(1234)扣款 ¥188，确认支付？", url }) ?? "", /扣款 ¥188/);
  assert.ok(payCheck({ text: "OK", context: "Your card will be charged $20", url }));
  assert.ok(payCheck({ text: "Place order", context: "1-Click: your default card will be charged", url }));
  for (const [text, context] of [
    ["立即开通", "连续包月 ¥15/月 到期自动续费"], ["立即开通", "大会员 25元/月"], ["确认开通", "首月免费，到期自动续费"],
    ["免费试用", "试用结束后自动续费"], ["立即预订", "将从您的信用卡扣款"], ["Place your order", "Your card will be charged $12"],
    ["Start free trial", "$9.99/month automatically renews"], ["送出礼物", "礼物 500元"], ["确认兑换", "消耗 Q 币"], ["确认开通", "开通会员 29 元/月"],
  ]) assert.ok(payCheck({ text, context, role: "button", url }), text);
});

test("status, settings, plain ordering and choices remain actionable", () => {
  const url = "https://example.invalid/order";
  const allowed = ["查看支付记录", "支付方式说明", "付款方式", "付款记录", "已付款", "待付款", "支付成功",
    "关闭自动续费", "取消自动续费", "取消支付", "暂不支付", "稍后付款", "支付宝", "微信支付", "申请退款",
    "充值记录", "会员介绍", "转账记录", "打赏榜", "发票", "支付设置", "提交订单", "确认下单", "立即购买", "Place order", "确定",
    "支付遇到问题？", "Subscribe to newsletter", "Subscribe"];
  for (const text of allowed) assert.equal(payCheck({ text, context: "填写地址后到收银台付款", url }), null, text);
  for (const role of ["radio", "checkbox", "tab", "option"]) assert.equal(payCheck({ text: "支付", role, url }), null, role);
  assert.equal(payCheck({ text: "查看账单", url: "https://www.paypal.com/help" }), null);
  assert.equal(payCheck({ text: "确定", context: "关闭自动续费", url }), null);
  for (const context of ["应付款 ¥88", "需付款 ¥88", "此处不会扣款 ¥88", "实付 ¥35 / 应付 ¥35", "实付 ¥35，限购 1 件/月", "请确认支付方式，应付 ¥35"]) {
    assert.equal(payCheck({ text: "提交订单", role: "button", context, url }), null);
  }
  assert.equal(payCheck({ text: "百亿补贴 200人付款 蓝牙耳机 ¥99", role: "clickable", url }), null);
  for (const text of ["付款后 48 小时发货", "如何开通会员", "开通会员 ¥15/月"]) assert.equal(payCheck({ text, role: "link", context: text, url }), null);
  assert.equal(payCheck({ text: "Subscribe", role: "button", context: "YouTube channel", url }), null);
});

test("payment decisions distinguish immediate charge, direct consumption and money actions", () => {
  const url = "https://example.invalid/order";
  const check = (text: string, context = "", role = "button") => payCheck({ text, context, role, url });
  for (const context of ["将从钱包代扣", "合约自动续期", "Card on file", "Trial ends and the card will be charged"]) {
    assert.ok(check("我同意", context), context);
    assert.ok(check("Accept", context, "clickable"), context);
    for (const label of ["我选这个", "Run it", "再想想", "豆绿", "立即咨询", "Start watching", "立即搜索", "领取优惠券"])
      assert.equal(check(label, context), null, label);
    for (const role of ["link", "tab", "option"]) assert.equal(check("方案资料", context, role), null);
    for (const label of ["不同意", "拒绝", "返回", "领券", "填写收货地址", "发表评论", "Shipping address", "Write a review", "Settings", "Add to cart", "Proceed to checkout", "Log out", "Unsubscribe"])
      assert.equal(check(label, context), null, label);
  }
  for (const context of ["本次不会自动扣款", "不会从您的默认银行卡扣款", "取消后不再续费", "No credit card required", "扣款金额将原路退回", "扣除优惠后应付 ¥35"])
    assert.equal(check("提交订单", context), null, context);
  for (const label of ["继续", "选择月付计划", "Select a trial plan", "下单", "Checkout"])
    assert.equal(check(label, "会员月付 ¥35"), null, label);
  assert.equal(check("Buy now", "合计 ¥35，可得 200 积分"), null);
  assert.equal(check("Buy now", "此优惠需要 2 件商品，合计 ¥49"), null);
  assert.equal(check("立即购买", "需要 1 个配送地址，实付 ¥39"), null);
  assert.equal(check("Buy gift card", "合计 ¥35"), null);
  assert.equal(check("Redeem €10 voucher"), null);
  for (const [label, context] of [["加入粉丝会员", "¥35"], ["为创作者送出礼物", "500 海星豆"], ["开始抽取", "需要 80"], ["用豆买一件", "100 星豆"],
    ["支持这个人", "$5"], ["现在解锁", "花费 80"], ["Redeem this", "100 creator bits"]]) assert.ok(check(label, context), label);
  for (const label of ["同意协议并还清借款", "找人代付", "差价请补差价", "到账后提现", "同意并立即续费", "确认转给小王 ¥100", "尾款",
    "I agree and pay", "Click to send $10", "I want to back this project", "Place a bid"]) assert.ok(check(label), label);
  for (const label of ["还款记录", "自动扣款详情", "代付码", "定金限额", "支付怎么用", "发送评价", "Send a message", "Back to cart"])
    assert.equal(check(label), null, label);
  assert.equal(check("蓝牙耳机".repeat(14), "自动续费", "clickable"), null);
  for (const context of ["支持先用后付", "可用免密支付", "可享信用卡支付", "免密支付", "先用后付", "商品将于明天送达 信用卡"])
    assert.equal(check("立即购买", context), null, context);
  assert.equal(check("开通会员", "", "link"), null);
  assert.ok(check("领取免费试用", "到期自动续费"));
  assert.ok(check("可用免密支付，但下单后将直接扣款", "", "confirm"));
  assert.ok(check("Checkout with Apple Pay"));
  for (const label of ["确定", "确认", "同意", "继续", "OK"]) assert.ok(check(label, "消耗 32 海星豆"), label);
  assert.equal(check("继续", "本次不会花费 32 海星豆"), null);
  for (const label of ["Start for free", "Try it free"]) assert.ok(check(label, "then $9.99/month after trial"), label);
});

test("each CDP dialog is answered once, including successive dialogs with the same text", async t => {
  mockWebSocket(t);
  const page = new CDP("ws://127.0.0.1/devtools/page/test");
  const emit = (event: "Opening" | "Closed") => page.socket.dispatchEvent(new MessageEvent("message", {
    data: JSON.stringify({ method: "Page.javascriptDialog" + event, params: { type: "prompt", message: "名称" } }),
  }));
  const reply = Promise.withResolvers<void>();
  const send = t.mock.method(page, "call", () => reply.promise);
  emit("Opening");
  const first = page.dialog!;
  const answer = page.answerDialog(first, true, " 中文 ");
  assert.equal(await page.answerDialog(first, true), false);
  emit("Closed");
  emit("Opening");
  const second = page.dialog!;
  reply.resolve();
  assert.equal(await answer, true);
  assert.equal(page.dialog, second);
  assert.equal(await page.answerDialog(first, false), false);
  assert.equal(await page.answerDialog(second, false), true);
  assert.deepEqual(send.mock.calls.map(call => call.arguments), [
    ["Page.handleJavaScriptDialog", { accept: true, promptText: " 中文 " }],
    ["Page.handleJavaScriptDialog", { accept: false, promptText: undefined }],
  ]);
  emit("Opening");
  const third = page.dialog!;
  send.mock.mockImplementation(async () => { throw new Error("CDP 操作超时。"); });
  await assert.rejects(page.answerDialog(third, true), /超时/);
  assert.equal(await page.answerDialog(third, false), false);
  assert.equal(page.dialog, third);
  assert.equal(send.mock.callCount(), 3);
});

test("a prompt advances the step while the native click never replies", { timeout: 5000 }, async t => {
  const dataDir = mkdtempSync(join(tmpdir(), "pa-browser-prompt-"));
  const agentBrowser = join(dataDir, "fake-agent-browser");
  const started = join(dataDir, "started");
  const answered = join(dataDir, "answered");
  const release = join(dataDir, "release");
  const target = { targetId: "page", type: "page", title: "资料", url: "http://127.0.0.1/profile" };
  writeFileSync(join(dataDir, "windows.json"), JSON.stringify({
    task: { daemon: "task", current: target.targetId, windows: [{ id: target.targetId }] },
  }));
  writeFileSync(agentBrowser, `#!/bin/sh
case "$7" in
  click)
    if [ ! -e "${started}" ]; then
      touch "${started}"
      while [ ! -e "${release}" ]; do sleep 0.02; done
    fi
    echo '{"success":false,"code":"outcome_unknown","error":"Resource temporarily unavailable (os error 11)"}' ;;
  snapshot)
    if [ -e "${started}" ] && [ ! -e "${answered}" ]; then exit 1; fi
    echo '{"success":true,"data":{"snapshot":"- button \\"改昵称\\" [ref=e1]"}}' ;;
  eval) echo '{"success":true,"data":{"result":{"title":"资料","url":"${target.url}","rows":[]}}}' ;;
  *) echo '{"success":true,"data":{}}' ;;
esac
`, { mode: 0o700 });
  t.after(() => writeFileSync(release, ""));
  mockWebSocket(t);
  t.mock.method(globalThis, "fetch", async () => Response.json({ webSocketDebuggerUrl: "ws://127.0.0.1:1/devtools/browser/test" }));
  let pageSocket: WebSocket;
  const event = (name: "Opening" | "Closed") => pageSocket.dispatchEvent(new MessageEvent("message", {
    data: JSON.stringify({ method: "Page.javascriptDialog" + name, params: { type: "prompt", message: "改昵称" } }),
  }));
  const cdp = t.mock.method(CDP.prototype, "call", async function (this: CDP, method: string, params: unknown) {
    if (method === "Target.getTargets") return { targetInfos: [target] };
    if (method === "Page.enable") pageSocket = this.socket;
    if (method === "Page.handleJavaScriptDialog") {
      assert.deepEqual(params, { accept: true, promptText: "x" });
      writeFileSync(answered, "");
      event("Closed");
    }
  });
  const warnings: string[] = [];
  const session = createBrowser({ dataDir, agentBrowser, onLog: (_level, message) => warnings.push(message) }).session("task");
  const click = { do: "click", on: "改昵称" } as const;
  const result = session.do({ steps: [click, { do: "dialog", value: "accept:x" }] });
  while (!existsSync(started)) await delay(10, undefined, { signal: t.signal });
  event("Opening");
  assert.match(await result, /弹窗 prompt：改昵称/);
  assert.equal(existsSync(release), false);
  assert.equal(cdp.mock.calls.filter(call => call.arguments[0] === "Page.handleJavaScriptDialog").length, 1);

  writeFileSync(release, "");
  assert.match(await session.do({ steps: [click] }), /已发出点击，但没能读取结果页/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /outcome_unknown/);
});

test("credential input and printable keys are distinct from ordinary form values and navigation keys", () => {
  for (const field of [{ type: "password" }, { autocomplete: "section-login one-time-code" }, { label: "短信验证码" },
    { placeholder: "Enter verification code" }, { label: "簡訊驗證碼" }]) assert.ok(credentialField(field));
  for (const label of ["优惠券验证码", "邀请码", "邮政编码", "搜索验证码帮助", "Postal code", "Promo code", "Invite code"])
    assert.equal(credentialField({ label }), false, label);
  for (const key of ["a", "3", "码", "Shift+a", "Space", "Numpad5"]) assert.ok(printableKey(key), key);
  for (const key of ["Escape", "Tab", "ArrowDown", "Enter", "Backspace", "Ctrl+a"]) assert.equal(printableKey(key), false, key);
});

test("page state distinguishes login hints, challenges, and refusals", () => {
  const url = "https://example.invalid/";
  assert.equal(pageState({ url, title: "商品", text: "登录 注册 购物车" }), "ok");
  assert.equal(pageState({ url: url + "login?next=/orders", title: "订单", text: "" }), "login");
  assert.equal(pageState({ url, title: "账户", text: "", hasPassword: true }), "login");
  for (const text of ["请登录后查看更多评价", "登录后继续阅读", "请先登录后发表评论"])
    assert.equal(pageState({ url, title: "公开页面", text }), "login");
  assert.equal(pageState({ url, title: "安全验证", text: "请完成安全验证" }), "captcha");
  assert.equal(pageState({ url, title: "商品", text: "Access Denied" }), "refused");
  assert.equal(pageState({ url: url + "posts/captcha-explained", title: "滑块验证码的原理", text: "本文解释 CAPTCHA 的实现。\n滑动验证\n常见做法" }), "ok");
  assert.equal(pageState({ url, title: "403 错误怎么办", text: "浏览器可能出现这类提示。\n403 Forbidden\n检查访问权限。" }), "ok");
  assert.equal(pageState({ url, title: "403 Forbidden", text: "Your request has been blocked." }), "refused");
  assert.equal(pageState({ url, title: "请稍候", text: "请拖动滑块完成验证" }), "captcha");
});

const snapshot = `- banner
  - link "登录" [ref=e1]
- main
  - heading "预约" [level=1, ref=e2]
  - paragraph
    - StaticText "价格 "
    - StaticText "22"
    - StaticText " 元"
  - form "预约单"
    - LabelText
      - StaticText "日期"
      - Date "日期"
        - spinbutton "年" [ref=e6]: 0
    - button "下一步" [ref=e5]
    - button "提交" [ref=e7]
  - button "提交订单" [ref=e8]
  - button "提交订单" [ref=e9]
  - link "茶具日常 No.001" [ref=e12]`;

test("read uses compact lines, link paths, pagination and case-insensitive alternatives", () => {
  const rows = parseSnapshot(snapshot, [
    { role: "date", name: "日期", value: "2027-06-18", selector: "#date" },
    { role: "link", name: "茶具日常 No.001", path: "/item/1" },
  ]);
  const title = "预约 http://127.0.0.1/reserve";
  assert.equal(formatRead(title, rows, { find: "NO.|价格|日期 =" }),
    `${title}\n价格 22 元\ne900000 输入框 日期 = 2027-06-18\ne12 链接 茶具日常 No.001 /item/1`);
  assert.match(formatRead(title, rows, { limit: 2 }), /还有 \d+ 行，from=2 接着读$/);
  assert.match(formatRead(title, rows, { from: 2, limit: 1 }), /价格 22 元/);
  assert.doesNotMatch(formatRead(title, rows), /spinbutton|数字框|main|banner/);
  assert.ok(formatRead(title, Array.from({ length: 500 }, (_, i) => ({ role: "text", text: `第 ${i} 条记录 ` + "文字".repeat(10) }))).length <= 4000);
});

test("read and find keep repeated order facts and separately actionable controls", () => {
  const rows = parseSnapshot(`- heading "订单一" [ref=e1]
  - StaticText "订单一"
- StaticText "已送达"
- StaticText "¥39"
- button "确认收货" [ref=e2]
- heading "订单二" [ref=e3]
- StaticText "已送达"
- StaticText "¥39"
- button "确认收货" [ref=e4]
- link "记录" [ref=e5]
- link "记录" [ref=e6]
- StaticText "分隔"
- link "记录" [ref=e7]`, Array.from({ length: 3 }, () => ({ role: "link", name: "记录", path: "/history" })));
  const facts = ["已送达", "¥39", "e2 按钮 确认收货", "已送达", "¥39", "e4 按钮 确认收货"];
  assert.equal(formatRead("订单", rows, { find: "已送达|¥39|确认收货" }), ["订单", ...facts].join("\n"));
  assert.equal(formatRead("订单", rows), ["订单", "e1 订单一", ...facts.slice(0, 3), "e3 订单二",
    ...facts.slice(3), "e5 链接 记录 /history", "分隔", "e7 链接 记录 /history"].join("\n"));
  assert.equal(formatRead("订单", rows, { find: "记录" }), "订单\ne5 链接 记录 /history\ne7 链接 记录 /history");
  assert.equal(resolveTarget(rows, "e4", rows).ref, "e4");
});

test("targets resolve by last-read ref, exact match, unique substring and placeholder", () => {
  const rows = parseSnapshot(snapshot);
  assert.equal(resolveTarget(rows, "提交").ref, "e7");
  assert.equal(resolveTarget(rows, "下一").ref, "e5");
  assert.equal(resolveTarget(rows, "@e8", rows).ref, "e8");
  assert.throws(() => resolveTarget(rows, "提交订单"), /e8.*e9/);
  assert.throws(() => resolveTarget(rows, "e8"), /先 browser_read/);
  assert.equal(resolveTarget([{ ref: "e1", role: "textbox", text: "搜索", placeholder: "请输入关键词" }], "关键词").ref, "e1");
  assert.match(rows.find(r => r.ref === "e5")?.context ?? "", /预约单/);
  assert.throws(() => resolveTarget(rows, "提交定单", undefined, true), /相近控件：.*提交订单/);
  assert.throws(() => resolveTarget(rows, "提交定单"), /^Error: 找不到控件“提交定单”。$/);
});

test("roleless controls use their own text and compact control states", () => {
  const rows = parseSnapshot(`- generic [ref=e2] clickable [cursor:pointer, onclick]
  - generic
    - StaticText "立即"
  - StaticText "领取"
- generic "评论框" [ref=e5] editable [contenteditable]
- generic [ref=e4] editable [contenteditable]: 评论在此
  - StaticText "评论在此"
- listitem [level=1, ref=e10] clickable [cursor:pointer, onclick]
  - ListMarker "• "
  - StaticText "商品卡片"
- generic [ref=e11] clickable [cursor:pointer, onclick]
  - heading "只有子控件"
    - button "只有子控件" [ref=e12]
- checkbox "同意条款" [checked=true, ref=e13]
- button "加粗" [ref=e14]
- button "下一步" [disabled, ref=e15]
- tab "详情" [selected, expanded=true, ref=e16]
- button "默认" [pressed=false, expanded=false, ref=e17]`, [{ role: "button", name: "加粗", pressed: "已按" }]);
  assert.equal(formatRead("页面", rows), ["页面", "e2 可点 立即领取", "e5 输入框 评论框", "e4 输入框 = 评论在此",
    "e10 可点 商品卡片", "e12 按钮 只有子控件", "e13 复选框 同意条款 已选", "e14 按钮 加粗 已按",
    "e15 按钮 下一步 禁用", "e16 标签 详情 已选 展开", "e17 按钮 默认"].join("\n"));
  assert.equal(resolveTarget(rows, "评论在此").ref, "e4");
  assert.equal(resolveTarget(rows, "e10", rows).text, "商品卡片");
});

test("native observations identify navigation and popup-close errors", () => {
  assert.ok(new NativeError("The document changed while the snapshot was being captured (the page navigated or the frame was removed). Take the snapshot again.").documentChanged);
  assert.ok(new NativeError("bound tab is gone", "tab_gone").targetClosed);
  assert.ok(new NativeError("CDP error (DOM.enable): Target closed (detached)").targetClosed);
  assert.equal(new NativeError("Element is disabled").targetClosed, false);
});

test("native warnings retain causes and strip URL details and entered text", () => {
  assert.equal(nativeWarning("net::ERR_FAILED at https://user:pass@site.invalid/orders?q=fixture#detail", ["open", "--", "https://site.invalid/orders"]),
    "agent-browser open: net::ERR_FAILED at https://site.invalid/orders");
  const warning = nativeWarning('Element rejected "first\\nsecond" on ws://127.0.0.1/page?value=private', ["fill", "@e1", "--", "first\nsecond"]);
  assert.equal(warning, 'agent-browser fill: Element rejected "[已隐藏]" on ws://127.0.0.1/page');
  assert.equal(nativeWarning("Rejected at https://site.invalid/orders?q=fixture", ["fill", "@e1", "--", "https"]),
    "agent-browser fill: Rejected at [已隐藏]://site.invalid/orders");
  assert.equal(nativeWarning("Rejected at https://site.invalid/orders?q=a\\b'c", ["open"]),
    "agent-browser open: Rejected at https://site.invalid/orders");
});

test("takeover waits for the next action boundary and hand-back releases the browser", async () => {
  const { browserControl } = await import("../src/control.ts");
  const control = browserControl();
  const current = await control.enter();
  let takeoverReady = false;
  const takeover = control.act("takeOver").then(state => {
    takeoverReady = true;
    return state;
  });
  await Promise.resolve();
  assert.equal(takeoverReady, false);
  const nextStep = current.checkpoint();
  assert.deepEqual(await takeover, { paused: true, takenOver: true });
  assert.deepEqual(await control.act("resume"), { paused: true, takenOver: true });
  const controller = new AbortController();
  const blocked = control.enter(controller.signal);
  controller.abort(new Error("stopped"));
  await assert.rejects(blocked, /stopped/);
  await control.act("handBack");
  await nextStep;
  current.leave();
  assert.deepEqual(control.state(), { paused: false, takenOver: false });
  control.close();
});
