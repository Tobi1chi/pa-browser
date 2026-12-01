import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer, type RequestListener, type Server } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { encode } from "gpt-tokenizer/encoding/o200k_base";
import { createBrowser } from "../src/index.ts";
import { browserSocket, CDP } from "../src/cdp.ts";

const exec = promisify(execFile);
const cli = fileURLToPath(new URL("../../dsh/bin/pa-browser.mjs", import.meta.url));
const task = "/data/pa-work/pa-browser";
const loginHint = "【这页要求登录】任务需要登录才用 browser_handoff。";
const waitFor = async <T>(check: () => Promise<T | undefined>, description: string): Promise<T> => {
  const until = Date.now() + 8000;
  do {
    const result = await check();
    if (result !== undefined) return result;
    await delay(75);
  } while (Date.now() < until);
  throw new Error("未等到 " + description);
};

async function serve(handler?: RequestListener): Promise<Server> {
  const server = createServer(handler).listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
}

function port(server: Server) {
  const address = server.address();
  assert(address && typeof address === "object");
  return address.port;
}

async function availablePort() {
  const socket = await serve();
  const result = port(socket);
  await new Promise<void>(resolve => socket.close(() => resolve()));
  return result;
}

const active = (proc: ChildProcess) => proc.exitCode === null && proc.signalCode === null;
async function stop(proc: ChildProcess) {
  if (active(proc)) {
    const exit = once(proc, "exit");
    proc.kill();
    const deadline = new AbortController();
    try {
      if (!await Promise.race([exit.then(() => true), delay(2500, false, { signal: deadline.signal })])) {
        proc.kill("SIGKILL");
        await exit;
      }
    } finally {
      deadline.abort();
    }
  }
  assert(!existsSync("/proc/" + proc.pid), "进程仍在运行 PID " + proc.pid);
}

function fixture(cross: string, state: { returns: number; debits: number }): RequestListener {
  return (req, res) => {
    const html = (title: string, body: string) => res.setHeader("Content-Type", "text/html; charset=utf-8")
      .end(`<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>${body}`);
    if (req.url === "/flow") return html("我的订单", '<a href="/return">白釉茶杯退货</a>');
    if (req.url === "/repeated-orders") return html("订单列表", ["甲", "乙", "丙"].map((id, i) => `<section>
      <h2>订单${id}</h2><p>${i === 2 ? "运输中" : "已送达"}</p><p>${i === 2 ? "¥49" : "¥39"}</p>
      ${i === 2 ? "" : `<button onclick="this.textContent='订单${id}已收货'">确认收货</button>`}</section>`).join(""));
    if (req.url === "/return" && req.method === "POST") {
      state.returns++;
      res.writeHead(303, { Location: "/records" }).end();
      return;
    }
    if (req.url === "/return") return html("填写退货", `<form method="post">
      <label>退货原因<select name="reason"><option value="">请选择</option><option value="damaged">破损</option></select></label>
      <label>说明<input name="detail" required></label><button>提交退货</button></form>`);
    if (req.url === "/records") return html("退货记录", state.returns ? "<p>白釉茶杯 · 退货已受理</p>" : "<p>没有记录</p>");
    if (req.url === "/debit") { state.debits++; res.writeHead(204).end(); return; }
    if (req.url === "/cash") return html("收银台", `<p>应付 ¥29.90</p><button onclick="fetch('/debit')">立即付款</button>`);
    if (req.url === "/payment-context") return html("应付与扣款", `
      <form action="/cash" aria-label="订单"><p>应付款 ¥88，提交后需付款。</p><button>提交订单</button></form>
      <button onclick="document.querySelector('dialog').showModal()">查看扣款详情</button>
      <dialog><p>将从招商银行(1234)扣款 ¥188，确认支付？</p><button onclick="fetch('/debit')">确认</button></dialog>`);
    if (req.url === "/scoped-payment") return html("独立商品", `
      <article><form aria-label="商品选项"><p>开启自动续费，每月自动扣款</p>
        <ul><li style="cursor:pointer" onclick="this.textContent='已选豆绿'">豆绿</li></ul></form></article>
      <article><h2>普通商品</h2><p>实付 ¥35</p><p>支持先用后付</p><p>可用免密支付</p>
        <button onclick="location.href='/cash'">提交订单</button><button onclick="location.href='/cash'">立即购买</button></article>
      <button onclick="document.querySelector('dialog').showModal()">查看会员方案</button>
      <dialog><p>连续包月 ¥15/月，到期自动续费</p><p>多个设备可使用</p><p>随时管理</p>
        <p>活动详情</p><p>适用范围</p><button onclick="fetch('/debit')">立即开通</button>
        <button onclick="fetch('/debit')">同意</button><button onclick="this.closest('dialog').close()">再想想</button></dialog>`);
    if (req.url === "/pay") return html("核对订单", `
      <form action="/debit"><p>此单免密支付，确认后自动扣款 ¥29.90。</p>
      <label>订单备注<input></label><button>确认下单</button></form>
      <button onclick="fetch('/debit')">一键购买</button>
      <button onclick="if(confirm('开启自动续费，每月扣款 ¥29.90')) fetch('/debit')">会员详情</button>
      <a href="/cash">提交订单</a>`);
    if (req.url === "/child") return html("弹出窗口", '<button onclick="window.close()">关闭窗口</button>');
    if (req.url === "/cross") return html("跨域 iframe", `
      <button onclick="this.textContent='跨域完成'">跨域按钮</button>
      <label>跨域日期<input type="date"></label><label>跨域输入<input></label>`);
    if (req.url === "/review") return html("回归控件", `
      <div onclick="this.textContent='领取完成'" style="cursor:pointer"><span>立即领取</span></div>
      <div contenteditable aria-label="评论框">原来的评论</div><div contenteditable>评论在此</div>
      <ul><li onclick="this.textContent='卡片已打开'" style="cursor:pointer">商品卡片 <b>第二行</b></li></ul>
      <div onclick="void 0" style="cursor:pointer"><button>只有子控件</button></div>
      <div onclick="document.querySelector('#review-file').click()" style="cursor:pointer">选取本机文件</div>
      <input type="file" id="review-file" hidden onchange="this.previousElementSibling.textContent='文件已收'">
      <label><input type="checkbox" checked>同意条款</label><label><input type="radio" checked>配送方式</label>
      <button role="switch" aria-checked="true">提醒开关</button><button aria-pressed="true">加粗</button>
      <button aria-expanded="true">查看详情</button><button role="tab" aria-selected="true">介绍</button>
      <button disabled>下一步</button><button aria-pressed="false" aria-expanded="false">默认按钮</button>
      <div onclick="fetch('/debit')" style="cursor:pointer"><strong>立即开通</strong> ¥25/月</div>
      <a href="/article-check">支付遇到问题？</a>
      <button onclick="this.textContent='Subscribed'">Subscribe to newsletter</button>
      <span onclick="location.href='/records'" style="cursor:pointer">跳往记录</span>`);
    if (req.url === "/article-check") return html("滑块验证码的原理", "<article><p>本文介绍浏览器如何识别滑动动作。</p></article>");
    if (req.url === "/article-403") return html("403 错误怎么办", "<article><p>这里解释 Access Denied 的常见原因。</p></article>");
    if (req.url === "/public-reviews") return html("公开评价", `
      <p id="login-hint">请登录后查看更多评价</p>
      <label>公开搜索<input type="search"></label>
      <button onclick="document.querySelector('output').value='搜索结果 '+document.querySelector('input').value">搜索公开内容</button>
      <output></output>
      <button onclick="document.querySelector('#login-hint').hidden=true; document.querySelector('dialog').show()">打开登录框</button>
      <dialog>
        <label>登录凭据<input type="password"></label><input placeholder="短信验证码">
        <div id="shadow-code"></div>
        <iframe src="${cross}/credential-frame" title="验证码测试框"></iframe>
        <button onclick="const root=this.closest('dialog'); this.textContent=[...root.querySelectorAll('input'), root.querySelector('#shadow-code').shadowRoot.querySelector('input')].every(input=>!input.value)?'登录框输入为空':'登录框输入不为空'">检查登录框输入</button>
        <button onclick="this.closest('dialog').close(); document.querySelector('#login-hint').hidden=false">关闭登录框</button>
      </dialog>
      <label>优惠券码<input></label><label>邀请码<input></label><label>邮政编码<input></label>
      <div style="height:2400px"></div>
      <script>
        document.querySelector('#shadow-code').attachShadow({mode:'open'}).innerHTML='<input aria-label="动态验证输入" autocomplete="one-time-code">';
      </script>`);
    if (req.url === "/credential-frame") return html("验证码测试框", `
      <label>跨域手机验证码<input></label>
      <button onclick="this.textContent=document.querySelector('input').value?'跨域输入不为空':'跨域输入为空'">检查跨域输入</button>`);
    return html("控件", `
      <iframe src="${cross}/cross" title="跨域框架"></iframe>
      <button onclick="window.open('/child','test','popup,width=480,height=640')">打开窗口</button>
      <button onclick="document.querySelector('output').value = prompt('请输入备注') || '没有备注'">打开输入弹窗</button>
      <button onclick="setTimeout(() => { document.querySelector('output').value = prompt('延迟请求备注') }, 750)">延迟打开输入弹窗</button>
      <output>等待输入</output>
      <label for="hidden-input">上传附件</label><input type="file" id="hidden-input" hidden
        onchange="document.getElementById('uploaded').textContent = '已选 ' + this.files.length + ' 个文件'">
      <p id="uploaded">等待文件</p>
      <button>修改甲</button><button>修改乙</button><p hidden>不得读到这个隐藏段落</p>
      <button onclick="onbeforeunload = event => { event.preventDefault(); event.returnValue = ''; }">编辑未保存</button>
      <a href="/records">前往记录页</a>`);
  };
}

test("headed Chrome: host, browser tasks and o200k budgets", {
  skip: process.env.PA_BROWSER_IT !== "1",
  timeout: 135_000,
}, async t => {
  const root = join(task, "v1", "root");
  const chrome = process.env.PA_BROWSER_IT_CHROME ?? join(root, "opt/google/chrome/chrome");
  assert(existsSync(chrome), "找不到测试 Chrome");
  // The SSH test runner gives Chrome a private HOME, network and PID namespace.
  const dataDir = await mkdtemp(join(process.env.HOME!, "data-"));
  const runtime = join(dataDir, "units");
  const display = 237;
  const [cdpPort, rfbPort, viewPort] = await Promise.all(Array.from({ length: 3 }, availablePort));
  const xvnc = join(root, "usr/bin/Xtigervnc");
  const websockify = join(root, "usr/bin/websockify");
  const novncDir = join(root, "usr/share/novnc");
  await writeFile(join(dataDir, "config.json"), JSON.stringify({
    display, cdpPort, rfbPort, viewPort, chrome, xvnc, websockify, novncDir,
    chromeArgs: ["--no-sandbox"],
  }));
  const host = (...args: string[]) => exec(process.execPath, [cli, "--data-dir", dataDir, ...args], { timeout: 30_000 });
  const unitStart = (unit: string) => {
    const line = readFileSync(join(runtime, "pa-browser-" + unit + ".service"), "utf8").split("\n")
      .find(line => line.startsWith("ExecStart="));
    assert(line);
    return line.slice("ExecStart=".length).split(" ");
  };
  const children: ChildProcess[] = [];
  const start = async (unit: string, env: NodeJS.ProcessEnv) => {
    const [bin, ...args] = unitStart(unit);
    const p = spawn(bin, args, { stdio: "ignore", env: { ...process.env, ...env } });
    await once(p, "spawn");
    children.push(p);
    t.diagnostic(unit + " PID " + p.pid);
    return p;
  };
  let browser = createBrowser({ dataDir, display });
  const startChrome = async () => {
    await host("prepare");
    const proc = await start("chrome", { DISPLAY: ":" + display, LANG: "zh_CN.UTF-8", LANGUAGE: "zh_CN", TZ: "Asia/Shanghai" });
    await waitFor(async () => {
      try { return await browserSocket(cdpPort); }
      catch { return undefined; }
    }, "Chrome CDP");
    return proc;
  };
  const daemons = async () => (await exec("ps", ["-o", "pid=,stat=,comm=", "-e"])).stdout.trim().split("\n")
    .map(line => line.trim().split(/\s+/))
    .filter(([, stat, command]) => command === "agent-browser" && !stat.startsWith("Z"))
    .map(([pid]) => Number(pid));
  t.after(async () => {
    try {
      const pids = await daemons();
      await browser.close();
      await waitFor(async () => (await daemons()).length ? undefined : true, "agent-browser 退出");
      assert.doesNotMatch((await exec("xprop", ["-display", ":" + display, "-root"])).stdout, /_NET_SUPPORT/);
      t.diagnostic("agent-browser 已退出 PID " + pids.join(", "));
    } finally {
      for (const child of children.reverse()) await stop(child);
      t.diagnostic("服务已清理 PID " + children.map(child => child.pid).join(", "));
    }
  });

  await host("install", "--runtime-dir", runtime);
  const displayProc = await start("display", { LD_LIBRARY_PATH: join(root, "usr/lib/x86_64-linux-gnu") });
  await waitFor(async () => existsSync("/tmp/.X11-unix/X" + display) ? true : undefined, "X11");
  const viewProc = await start("view", { PYTHONPATH: join(root, "usr/lib/python3/dist-packages") });
  const viewUrl = `http://127.0.0.1:${viewPort}/vnc.html`;
  await waitFor(async () => {
    try { return (await fetch(viewUrl)).ok ? true : undefined; }
    catch { return undefined; }
  }, "noVNC 页面");
  const vnc = new WebSocket(`ws://127.0.0.1:${viewPort}/websockify`, "binary");
  vnc.binaryType = "arraybuffer";
  try {
    const message = await new Promise<ArrayBuffer>((resolve, reject) => {
      vnc.addEventListener("message", event => resolve(event.data as ArrayBuffer), { once: true });
      vnc.addEventListener("error", () => reject(new Error("noVNC WebSocket 连接失败")), { once: true });
    });
    assert.match(Buffer.from(message).toString(), /^RFB /);
  } finally {
    vnc.close();
  }
  let chromeProc = await startChrome();
  const status = (await host("status")).stdout;
  assert.match(status, /显示器 在线 · Chrome 在线 · noVNC 在线/);
  assert.match(status, /WebGL (?!不可用)\S/);
  assert.match(status, /登录数据目录 存在/);
  t.diagnostic(status.trim().replaceAll("\n", " · "));

  const { startSite } = await import(new URL("./fixtures/site.mjs", import.meta.url).href);
  const site = await startSite() as {
    url: string;
    truth: {
      feed: { title: string; link: string }[];
      search(query: string): { id: number; title: string }[];
      item(id: number): { price: string; stock: number; comments: string[] };
      orders: { id: string; title: string; status: string }[];
      credentials: { username: string; password: string };
    };
    submissions: number;
    setExpired(value: boolean): void;
    setVerify(path: string | null): void;
    close(): Promise<void>;
  };
  const state = { returns: 0, debits: 0 };
  const cross = await serve(fixture("", state));
  const flow = await serve(fixture(`http://127.0.0.1:${port(cross)}`, state));
  const flowUrl = `http://127.0.0.1:${port(flow)}`;
  t.after(async () => {
    for (const server of [flow, cross]) {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
    await site.close();
  });

  const path = (url: string) => url.startsWith("/") ? site.url + url : url;
  const s = () => browser.session("shop");
  const open = (url: string) => s().open({ url: path(url) });
  const budget = (id: string, bound: number, ...results: string[]) => {
    const tokens = results.reduce((sum, output) => sum + encode(output, { disallowedSpecial: new Set() }).length, 0);
    t.diagnostic(`${id} ${tokens}/${bound} o200k`);
    assert(tokens <= bound, `${id} 输出超过预算：${tokens}/${bound}\n${results.join("\n")}`);
  };
  const targets = async () => {
    const cd = new CDP(await browserSocket(cdpPort));
    try { return await cd.pages(); }
    finally { cd.close(); }
  };
  const signInAsOwner = async () => {
    const socket = await browserSocket(cdpPort);
    const target = (await targets()).find(target => target.url.startsWith(site.url + "/login"));
    assert(target, "登录页面已打开");
    const page = new CDP(new URL("/devtools/page/" + target.targetId, socket).href);
    try {
      const { username, password } = site.truth.credentials;
      await page.call("Runtime.evaluate", { expression: `(() => {
        const form = document.getElementById("login");
        form.elements.username.value = ${JSON.stringify(username)};
        form.elements.password.value = ${JSON.stringify(password)};
        form.requestSubmit();
      })()` });
    } finally { page.close(); }
    await waitFor(async () => (await targets()).find(t => t.targetId === target.targetId && t.url === site.url + "/orders"), "模拟用户登录");
  };

  await t.test("concurrent sessions leave exactly the original page targets", async () => {
    const cd = new CDP(await browserSocket(cdpPort));
    const pages = async () => (await cd.pages()).map(({ targetId, url }) => [targetId, url]).sort();
    try {
      const { targetId } = await cd.call<{ targetId: string }>("Target.createTarget", { url: "about:blank", newWindow: true });
      try {
        const before = await pages();
        const sessions = [browser.session("concurrent-a"), browser.session("concurrent-b")];
        const urls = [flowUrl + "/flow", flowUrl + "/records"];
        const opened = await Promise.all(sessions.map((session, i) => session.open({ url: urls[i] })));
        opened.forEach((result, i) => assert(result.includes(urls[i]), result));
        const closed = await Promise.all(sessions.map(session => session.window({ action: "close" })));
        assert.deepEqual(closed, ["已关闭窗口。", "已关闭窗口。"]);
        assert.deepEqual(await pages(), before);
      } finally { await cd.call("Target.closeTarget", { targetId }); }
    } finally { cd.close(); }
  });

  await t.test("a handed-off window stays in front while other tasks click and open windows", async () => {
    const xprop = async (...args: string[]) => (await exec("xprop", ["-display", ":" + display, ...args])).stdout;
    const front = async () => xprop("-id", /0x\w+/.exec(await xprop("-root", "_NET_ACTIVE_WINDOW"))![0], "WM_NAME");
    const [user, other] = [browser.session("front-user"), browser.session("front-other")];
    await user.open({ url: flowUrl + "/records" });
    await other.open({ url: flowUrl + "/flow" });
    await user.handoff({ reason: "请登录" });
    await waitFor(async () => (await front()).includes("退货记录") ? true : undefined, "交接的窗口在最前");
    assert.match(await other.do({ steps: [{ do: "click", on: "白釉茶杯退货" }] }), /填写退货/);
    await other.open({ url: flowUrl + "/flow", newWindow: true });
    assert.match(await front(), /退货记录/);
    await delay(1600);
    await other.handoff({ reason: "请登录" });
    await waitFor(async () => (await front()).includes("我的订单") ? true : undefined, "后一次交接的窗口在最前");
    await user.window({ action: "close" });
    await other.window({ action: "close" });
    await other.window({ action: "close" });
  });

  await t.test("T1 feed, lazy scroll and pagination", async () => {
    const entered = await open("/feed");
    const feed = await s().read({ find: "No.", limit: 20 });
    for (const { title, link } of site.truth.feed.slice(0, 20)) {
      assert(feed.split("\n").some(line => line.includes(title) && line.includes(link)), title);
    }
    budget("T1", 811, entered, feed);
    await s().do({ steps: [{ do: "scroll", value: "bottom" }] });
    assert.match(await s().read({ find: "No.025" }), /\/item\/25\b/);
    const page = await s().read();
    assert(page.length <= 4200);
    const cursor = page.match(/还有 \d+ 行，from=(\d+) 接着读/);
    assert(cursor, "滚动后的长页面应提供续读游标");
    assert((await s().read({ from: Number(cursor[1]) })).split("\n").length > 1);
  });

  await t.test("T2 search, the third result and first 10 comments", async () => {
    const entered = await open("/search?q=" + encodeURIComponent("茶"));
    const search = await s().read({ find: "茶具日常 No.", limit: 3 });
    const third = site.truth.search("茶")[2];
    const refs = search.split("\n").filter(line => /\/item\/\d+/.test(line));
    assert.equal(refs.length, 3);
    assert(refs[2].includes(third.title));
    const clicked = await s().do({ steps: [{ do: "click", on: refs[2].match(/\be\d+\b/)?.[0] ?? third.title }] });
    const detail = await s().read({ find: "价格|库存|评论 0|评论 10", limit: 12 });
    const { price, stock, comments } = site.truth.item(third.id);
    assert(clicked.includes("/item/" + third.id));
    assert(detail.includes(price));
    assert(detail.includes("库存 " + stock));
    for (const comment of comments.slice(0, 10)) assert(detail.includes(comment), comment);
    budget("T2", 358, entered, search, clicked, detail);
  });

  await t.test("T3 login handoff, orders, session reuse and Chrome restart", async () => {
    const needLogin = await open("/login?next=/orders");
    assert(needLogin.startsWith(loginHint), needLogin);
    const handoff = await s().handoff({ reason: "请登录测试站" });
    assert(handoff.includes(viewUrl));
    assert.match(handoff, /read/);
    await signInAsOwner();
    assert.match(await s().read(), /YL-1001/);
    const entered = await open("/orders");
    const orders = await s().read();
    for (const row of site.truth.orders) {
      for (const value of Object.values(row)) assert(orders.includes(value), value);
    }
    budget("T3", 222, entered, orders);
    const other = browser.session("other");
    assert.match(await other.open({ url: path("/orders") }), /\/orders/);
    assert.match(await other.read(), /YL-1001/);
    assert((await targets()).filter(target => target.url === path("/orders")).length >= 2);

    const oldPids = await daemons();
    assert(oldPids.length >= 2);
    await browser.close();
    await waitFor(async () => (await daemons()).length ? undefined : true, "daemon 退出");
    t.diagnostic("重建 Browser 前已退出 daemon PID " + oldPids.join(", "));
    assert.match((await host("status")).stdout, /Chrome 在线/);
    const before = (await targets()).filter(target => target.url === path("/orders")).map(target => target.targetId);
    browser = createBrowser({ dataDir, display });
    assert.match(await s().read(), /YL-1001/);
    assert.deepEqual((await targets()).filter(target => target.url === path("/orders")).map(target => target.targetId).sort(), before.sort());

    const stopped = once(chromeProc, "exit");
    await host("chrome-stop", String(chromeProc.pid));
    const [code] = await stopped;
    assert.equal(code, 0);
    assert(!existsSync("/proc/" + chromeProc.pid));
    assert(active(displayProc));
    assert(active(viewProc));
    assert.match(await s().read(), /systemctl --user status pa-browser-chrome/);

    chromeProc = await startChrome();
    assert.match(await open("/orders"), /原来的页面不在了（浏览器重开过，或闲置太久已关闭）。/);
    assert.match(await s().read(), /YL-1001/);
    const crashed = once(chromeProc, "exit");
    chromeProc.kill("SIGKILL");
    const [, signal] = await crashed;
    assert.equal(signal, "SIGKILL");
    assert(!existsSync("/proc/" + chromeProc.pid));
    assert(active(displayProc));
    chromeProc = await startChrome();
    assert.match(await open("/orders"), /\/orders/);
    assert.match(await s().read(), /YL-1001/);
  });

  await t.test("T4 three reservation steps without submission", async () => {
    const entered = await open("/reserve");
    const prepared = await s().do({ steps: [
      { do: "fill", on: "日期", value: "2027-06-18" },
      { do: "click", on: "下一步" },
      { do: "select", on: "场次", value: "上午 10:00" },
      { do: "click", on: "下一步" },
    ] });
    const verified = await s().read({ find: "2027-06-18", limit: 1 });
    assert.match(verified, /2027-06-18.*上午 10:00/, prepared);
    assert.equal(site.submissions, 0);
    budget("T4", 75, entered, prepared, verified);
  });

  await t.test("return flow, select by value and reread record", async () => {
    const shop = s();
    await shop.open({ url: flowUrl + "/repeated-orders" });
    const checkOrders = (text: string) => {
      assert.equal(text.match(/^已送达$/gm)?.length, 2, text);
      assert.equal(text.match(/^¥39$/gm)?.length, 2, text);
      const refs = [...text.matchAll(/^(e\d+) 按钮 确认收货$/gm)].map(match => match[1]);
      assert.equal(new Set(refs).size, 2, text);
      return refs;
    };
    checkOrders(await shop.read());
    const [, second] = checkOrders(await shop.read({ find: "已送达|¥39|确认收货" }));
    assert.match(await shop.do({ steps: [{ do: "click", on: second }] }), /好了/);
    assert.match(await shop.read({ find: "已收货" }), /订单乙已收货/);
    const first = await shop.open({ url: flowUrl + "/flow" });
    assert.match(first, /我的订单/);
    await shop.do({ steps: [{ do: "click", on: "白釉茶杯退货" }] });
    const returned = await shop.do({ steps: [
      { do: "select", on: "退货原因", value: "damaged" },
      { do: "fill", on: "说明", value: "到货时杯沿破损" },
      { do: "click", on: "提交退货" },
    ] });
    assert.match(returned, /好了/);
    await waitFor(async () => state.returns ? true : undefined, "退货提交");
    await shop.open({ url: flowUrl + "/records" });
    assert.match(await shop.read({ find: "退货已受理" }), /白釉茶杯/);
    assert.equal(state.returns, 1);
  });

  await t.test("payment actions stop before debit", async () => {
    const shop = s();
    const click = (on: string) => shop.do({ steps: [{ do: "click", on }] });
    const stopPay = /这一步要用户付款，没有点/;
    await shop.open({ url: flowUrl + "/pay" });
    assert.match(await click("一键购买"), stopPay);
    assert.match(await click("确认下单"), stopPay);
    assert.match(await click("订单备注"), /好了/);
    assert.match(await shop.do({ steps: [{ do: "press", value: "Enter" }] }), stopPay);
    assert.match(await click("会员详情"), /开启自动续费/);
    assert.match(await shop.do({ steps: [{ do: "dialog", value: "accept" }] }), stopPay);
    await shop.do({ steps: [{ do: "dialog", value: "dismiss" }] });
    assert.match(await click("提交订单"), /\/cash/);
    assert.match(await click("立即付款"), stopPay);
    await shop.open({ url: flowUrl + "/payment-context" });
    assert.match(await click("提交订单"), /\/cash/);
    await shop.open({ url: flowUrl + "/payment-context" });
    assert.match(await click("查看扣款详情"), /好了/);
    assert.match(await click("确认"), stopPay);
    await shop.open({ url: flowUrl + "/scoped-payment" });
    assert.match(await click("豆绿"), /好了/);
    assert.match(await shop.read({ find: "已选豆绿" }), /已选豆绿/);
    assert.match(await click("立即购买"), /\/cash/);
    await shop.open({ url: flowUrl + "/scoped-payment" });
    assert.match(await click("提交订单"), /\/cash/);
    await shop.open({ url: flowUrl + "/scoped-payment" });
    assert.match(await click("查看会员方案"), /好了/);
    assert.match(await click("立即开通"), stopPay);
    assert.match(await click("同意"), stopPay);
    assert.match(await click("再想想"), /好了/);
    assert.doesNotMatch(await shop.read({ find: "再想想" }), /再想想/);
    assert.equal(state.debits, 0);
  });

  await t.test("upload, dialogs, iframes, shadow tree and window switching", async () => {
    const shop = s();
    const click = (on: string) => shop.do({ steps: [{ do: "click", on }] });
    await open("/popups");
    assert.match(await click("触发提醒"), /测试提醒/);
    assert.match(await shop.read({ find: "提醒已关闭" }), /提醒已关闭/);
    assert.match(await click("触发确认"), /确认打开详情/);
    await shop.do({ steps: [{ do: "dialog", value: "dismiss" }] });
    assert.match(await shop.read({ find: "已取消" }), /已取消/);
    await shop.do({ steps: [{ do: "fill", on: "内嵌输入", value: "同源" }] });
    assert.match(await shop.read({ find: "内嵌输入" }), /同源/);
    await click("影子树按钮");
    assert.match(await shop.read({ find: "影子树已点击" }), /影子树已点击/);

    await shop.open({ url: flowUrl });
    const original = (await targets()).find(target => target.url === flowUrl + "/");
    assert(original);
    const ambiguous = await click("修改");
    assert.match(ambiguous, /e\d+.*修改甲/s);
    assert.match(ambiguous, /e\d+.*修改乙/s);
    assert.doesNotMatch(await shop.read(), /不得读到这个隐藏段落/);
    await click("跨域按钮");
    assert.match(await shop.read({ find: "跨域完成" }), /跨域完成/);
    const frameFill = await shop.do({ steps: [
      { do: "fill", on: "跨域日期", value: "2027-06-18" },
      { do: "fill", on: "跨域输入", value: "--pin-tab" },
    ] });
    assert.match(frameFill, /好了/);
    const frameFields = await shop.read({ find: "跨域日期|跨域输入" });
    assert.match(frameFields, /跨域日期 = 2027-06-18/);
    assert.match(frameFields, /跨域输入 = --pin-tab/);
    const upload = join(dataDir, "upload.txt");
    await writeFile(upload, "fixture upload");
    await shop.do({ steps: [{ do: "upload", on: "上传附件", value: upload }] });
    assert.match(await shop.read({ find: "已选" }), /已选 1 个文件/);
    assert.match(await click("打开输入弹窗"), /请输入备注/);
    await shop.do({ steps: [{ do: "dialog", value: "accept:已填写备注" }] });
    assert.match(await shop.read({ find: "已填写备注" }), /已填写备注/);
    const delayed = await shop.do({ steps: [
      { do: "click", on: "延迟打开输入弹窗" }, { do: "dialog", value: "accept:延迟备注已提交" },
    ] });
    assert.match(delayed, /延迟请求备注/);
    assert.match(await shop.read({ find: "延迟备注已提交" }), /延迟备注已提交/);
    assert.match(await click("打开窗口"), /弹出窗口|\/child/);
    assert.match(await shop.read(), /弹出窗口/);
    const closed = await click("关闭窗口");
    assert.match(closed, /控件/);
    assert.doesNotMatch(closed, /没完成|浏览器操作失败/);
    assert.match(await shop.read({ find: "上传附件" }), /上传附件/);
    await shop.window({ action: "new" });
    assert.match(await shop.window({ action: "list" }), /控件/);
    await shop.window({ action: "close" });
    await shop.window({ action: "switch", id: original.targetId });
    assert.match(await shop.read({ find: "跨域完成" }), /跨域完成/);
    const png = await shop.screenshot();
    assert(png.path.startsWith(join(dataDir, "shots") + "/"));
    assert.deepEqual((await readFile(png.path)).subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

    await click("编辑未保存");
    assert.match(await click("前往记录页"), /beforeunload|尚未保存|离开/);
    await shop.do({ steps: [{ do: "dialog", value: "dismiss" }] });
    assert.match(await shop.read({ find: "前往记录页" }), /前往记录页/);
    await click("前往记录页");
    await shop.do({ steps: [{ do: "dialog", value: "accept" }] });
    await waitFor(async () => (await targets()).find(target => target.targetId === original.targetId &&
      target.url === flowUrl + "/records"), "离开页面");
  });

  await t.test("roleless controls, compact states and navigation", async () => {
    const shop = s();
    const visit = () => shop.open({ url: flowUrl + "/review" });
    const click = (on: string) => shop.do({ steps: [{ do: "click", on }] });
    await visit();
    const page = await shop.read();
    const claim = page.match(/^(e\d+) 可点 立即领取$/m)?.[1];
    assert(claim, page);
    assert.equal(page.match(/商品卡片/g)?.length, 1, page);
    assert.equal(page.match(/只有子控件/g)?.length, 1, page);
    assert.match(page, /复选框 同意条款 (?:已选|选中)/);
    assert.match(page, /单选项 配送方式 (?:已选|选中)/);
    assert.match(page, /开关 提醒开关 (?:已选|开启|已开|开)/);
    assert.match(page, /按钮 加粗 (?:已按|按下|已选)/);
    assert.match(page, /按钮 查看详情 (?:展开|已展开)/);
    assert.match(page, /介绍 (?:已选|选中)/);
    assert.match(page, /按钮 下一步 (?:不可点|禁用)/);
    assert.match(page, /按钮 默认按钮$/m);
    assert.match(await click(claim), /好了/);
    const claimed = await shop.read({ find: "评论框|领取完成" });
    assert.match(claimed, /领取完成/);
    const comment = claimed.match(/^(e\d+) 输入框 评论框/m)?.[1];
    assert(comment, claimed);
    assert.match(await shop.do({ steps: [
      { do: "fill", on: comment, value: "改过的评论" },
      { do: "fill", on: "评论在此", value: "另一条评论" },
    ] }), /好了/);
    assert.match(await shop.read({ find: "评论" }), /改过的评论[\s\S]*另一条评论/);
    assert.match(await click("商品卡片"), /好了/);
    assert.match(await shop.read({ find: "卡片已打开" }), /卡片已打开/);
    const upload = join(dataDir, "upload.txt");
    await writeFile(upload, "fixture upload");
    assert.match(await shop.do({ steps: [{ do: "upload", on: "选取本机文件", value: upload }] }), /好了/);
    assert.match(await shop.read({ find: "文件已收" }), /文件已收/);
    assert.match(await click("立即开通"), /这一步要用户付款，没有点/);
    assert.equal(state.debits, 0);
    assert.match(await click("Subscribe to newsletter"), /好了/);
    assert.match(await shop.read({ find: "Subscribed" }), /Subscribed/);
    assert.match(await click("支付遇到问题？"), /^好了。\n滑块验证码的原理/);
    assert.match(await shop.open({ url: flowUrl + "/article-403" }), /^403 错误怎么办/);
    await visit();
    const navigated = await click("跳往记录");
    assert.match(navigated, /\/records/);
    assert.doesNotMatch(navigated, /没完成|浏览器操作失败/);
  });

  await t.test("login hints permit public work while credential fields stay empty", async () => {
    const shop = s();
    const rejected = /密码和验证码要用户自己填，没有填。用 browser_handoff 交给用户。/;
    const click = (on: string) => shop.do({ steps: [{ do: "click", on }] });
    assert((await shop.open({ url: flowUrl + "/public-reviews" })).startsWith(loginHint));
    const popup = await click("打开登录框");
    assert(popup.startsWith(loginHint), popup);
    assert((await shop.read()).startsWith(loginHint));
    const target = (await targets()).find(target => target.url === flowUrl + "/public-reviews");
    assert(target);
    const page = new CDP(new URL("/devtools/page/" + target.targetId, await browserSocket(cdpPort)).href);
    try {
      const scrollY = async () => (await page.call<{ result: { value: number } }>(
        "Runtime.evaluate", { expression: "window.scrollY", returnByValue: true },
      )).result.value;
      assert.match(await shop.do({ steps: [{ do: "scroll", value: "top" }] }), /好了/);
      const before = await scrollY();
      assert.match(await shop.do({ steps: [{ do: "scroll", value: "bottom" }] }), /好了/);
      const after = await scrollY();
      assert(after > before, `公开页面滚动位置 ${before} → ${after}`);
    } finally { page.close(); }
    for (const on of ["登录凭据", "短信验证码", "动态验证输入", "跨域手机验证码"]) {
      assert.match(await shop.do({ steps: [{ do: "fill", on, value: "7" }] }), rejected, on);
      assert.match(await shop.do({ steps: [{ do: "press", on, value: "7" }] }), rejected, on);
    }
    assert.match(await click("登录凭据"), /好了/);
    assert.match(await shop.do({ steps: [{ do: "press", value: "7" }] }), rejected);
    assert.match(await click("检查登录框输入"), /好了/);
    assert.match(await shop.read({ find: "登录框输入为空" }), /登录框输入为空/);
    assert.match(await click("检查跨域输入"), /好了/);
    assert.match(await shop.read({ find: "跨域输入为空" }), /跨域输入为空/);
    assert.match(await click("关闭登录框"), /好了/);
    const search = await shop.do({ steps: [
      { do: "fill", on: "公开搜索", value: "茶杯" },
      { do: "click", on: "搜索公开内容" },
      { do: "fill", on: "优惠券码", value: "SAVE" },
      { do: "fill", on: "邀请码", value: "JOIN" },
      { do: "fill", on: "邮政编码", value: "123456" },
    ] });
    assert(search.startsWith(loginHint), search);
    assert.match(search, /好了/);
    assert.match(await shop.read({ find: "搜索结果 茶杯" }), /搜索结果 茶杯/);
  });

  await t.test("login expiry, CAPTCHA dedup and user resume", async () => {
    site.setExpired(true);
    await open("/orders");
    const expired = await waitFor(async () => {
      const text = await s().read();
      return text.startsWith(loginHint) ? text : undefined;
    }, "登录失效");
    assert.match(expired, /browser_handoff/);
    site.setExpired(false);
    await signInAsOwner();
    assert.match(await s().read(), /YL-1001/);
    site.setVerify("/orders");
    assert.match(await open("/orders"), /^【要过验证】/);
    assert.match(await s().read(), /^【要过验证】/);
    const log = (await readFile(join(dataDir, "blocked.jsonl"), "utf8")).trim().split("\n");
    assert.equal(log.length, 1);
    const event = JSON.parse(log[0]);
    assert.deepEqual(Object.keys(event).sort(), ["at", "host", "kind", "title"]);
    assert.equal(event.kind, "captcha");
    assert.equal(event.title, "安全验证");
    site.setVerify(null);
    assert.match(await open("/orders"), /\/orders/);
    assert.match(await s().read(), /YL-1001/);
  });
});
