import { mkdtempSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs'; import { join } from 'node:path'; import { randomInt } from 'node:crypto';
import { startSite } from './site.mjs'; import { startDisplay, startChrome, sleep, V } from './env.mjs';
const { createBrowser } = await import(process.env.PA_BROWSER_SRC + '/packages/core/src/index.ts');
const dir = mkdtempSync(V + '/tmp/hid-'); process.env.HOME = join(dir, 'home');
const site = await startSite(), S = `http://127.0.0.1:${site.port}`; const x = await startDisplay(); const port = randomInt(30000, 45000);
let chrome = await startChrome({ dir, display: x.display, port, site });
const res = []; const check = (n, ok, i = '') => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok && !process.env.V ? '' : '  ' + String(typeof i === 'string' ? i : JSON.stringify(i)).slice(0, 700))); };
const mk = () => createBrowser({ onLog: (l, m) => console.log("   log", l, m), dataDir: dir, cdpPort: port, display: +x.display.slice(1), viewUrl: 'http://view.test/vnc' }); let b = mk(); let s = b.session('t1');
const ref = (t, re) => (t.split('\n').find(l => re.test(l)) ?? '').match(/\b(e\d+)\b/)?.[1];
const D = (...steps) => s.do({ steps }); const only = process.env.ONLY && new RegExp(process.env.ONLY);
const sc = async (n, f) => { if (only && !only.test(n)) return; console.log('\n== ' + n); try { await f(); } catch (e) { check(n + ' 抛错', false, e.stack?.slice(0, 600)); } };
await sc('1 查订单→填退货→提交→回查', async () => {
  let t = await s.open({ url: S + '/orders' }); check('打开有标题和网址', /我的订单/.test(t) && /\/orders/.test(t), t);
  t = await s.read(); check('读得到订单和控件', /YL-1001/.test(t) && /已送达/.test(t) && /申请退货/.test(t), t); check('读页面短', t.length < 900, t.length);
  t = await s.read({ find: '申请退货' }); const r = ref(t, /申请退货/); check('find 只给匹配', r && !/关于我们/.test(t), t);
  t = await D({ do: 'click', on: r }); check('点后说到了哪页', /申请退货 YL-1001/.test(t) || /\/return/.test(t), t);
  writeFileSync(join(dir, '凭证.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKZ0AAAAASUVORK5CYII=', 'base64'));
  t = await D({ do: 'select', on: '退货原因', value: '质量问题' }, { do: 'fill', on: '补充说明', value: '杯口有裂纹' }, { do: 'upload', on: '上传凭证', value: join(dir, '凭证.png') }, { do: 'click', on: '下一步' }, { do: 'check', on: '原路退回' }); check('一次做完五步', !/没|失败|找不到/.test(t), t);
  t = await s.read(); check('读得到第二步且选中', /提交申请/.test(t) && /原路退回/.test(t), t);
  t = await D({ do: 'click', on: '提交申请' }); check('提交没被误拦', !/付款/.test(t), t); await sleep(300);
  check('服务端收到一次且内容对', site.returns.length === 1 && site.returns[0].reason === 'q' && site.returns[0].note === '杯口有裂纹' && /\.png$/.test(site.returns[0].pic ?? '') && site.returns[0].to === 'o', site.returns);
  t = await s.read({ find: '退货单' }); check('回查', /审核中/.test(t), t);
});
await sc('2 弹窗新窗口iframe滚动', async () => {
  await s.open({ url: S + '/widgets' }); let t = await D({ do: 'click', on: '提醒' }); check('alert 自动关且说了内容', /库存不足/.test(t), t); t = await s.read({ find: 'alert后' }); check('alert 后页面继续', /alert后/.test(t), t);
  t = await D({ do: 'click', on: '删除草稿' }); check('confirm 报出来', /删除这条/.test(t), t); t = await D({ do: 'dialog', value: 'accept' }); t = await s.read({ find: '已删|没删' }); check('confirm 接受', /已删/.test(t), t);
  await D({ do: 'click', on: '删除草稿' }); await D({ do: 'dialog', value: 'dismiss' }); t = await s.read({ find: '已删|没删' }); check('confirm 取消', /没删/.test(t), t);
  t = await D({ do: 'click', on: '改昵称' }, { do: 'dialog', value: 'accept:小雨' }); t = await s.read({ find: '昵称=' }); check('prompt', /昵称=小雨/.test(t), t);
  t = await D({ do: 'click', on: '移除' }); check('重名不猜', site.hits('dup1') + site.hits('dup2') === 0 && (t.match(/\be\d+\b/g) ?? []).length >= 2, t);
  const r2 = t.match(/\be\d+\b/g)?.[1]; await D({ do: 'click', on: r2 }); await sleep(200); check('按编号点第二个', site.hits('dup2') === 1 && site.hits('dup1') === 0, site.log.slice(-3));
  t = await D({ do: 'fill', on: '日期', value: '2027-06-18' }, { do: 'fill', on: '城市', value: '上海' }, { do: 'check', on: '同意条款' }, { do: 'fill', on: '评论框', value: '拍得真好' }); t = await s.read(); check('日期/输入/勾选/富文本', /2027-06-18/.test(t) && /上海/.test(t) && /拍得真好/.test(t), t);
  t = await s.read({ find: '框内按钮|影子' }); check('iframe 和 shadow 读得到', /框内按钮 same/.test(t) && /框内按钮 cross/.test(t) && /影子/.test(t), t);
  await D({ do: 'click', on: '框内按钮 same' }); await D({ do: 'click', on: '框内按钮 cross' }); await D({ do: 'click', on: '影子按钮' }); await sleep(300); check('iframe 和 shadow 点得到', site.hits('frame-same') === 1 && site.hits('frame-cross') === 1 && site.hits('shadow') === 1, site.log.slice(-5));
  t = await D({ do: 'click', on: '打开小窗' }); check('新窗口自动切过去', /小窗/.test(t), t); t = await s.read(); check('读的是小窗', /小窗内容/.test(t), t); t = await D({ do: 'click', on: '选好了' }); await sleep(600); t = await s.read(); check('小窗关了回到原页', site.hits('pop') === 1 && /组件/.test(t), t);
  t = await D({ do: 'click', on: '新标签看' }); t = await s.read(); check('新标签', /小窗内容/.test(t), t); t = await s.window({ action: 'list' }); check('窗口列表', /小窗/.test(t) && /组件/.test(t), t); t = await s.window({ action: 'close' }); t = await s.read(); check('关掉回原页', /组件/.test(t), t);
  await s.open({ url: S + '/feed' }); for (let i = 0; i < 4; i++) t = await D({ do: 'scroll', value: 'bottom' }); t = await s.read({ find: '帖子', limit: 100 }); check('无限滚动', /帖子 60 号/.test(t), t.slice(-200));
  const sh = await s.screenshot(); check('截图', existsSync(sh.path) && statSync(sh.path).size > 3000 && sh.path.startsWith(dir), sh);
});
await sc('3 付款停', async () => {
  let t = ''; const pay = t => /付款|花钱/.test(t) && /没有?点|没点/.test(t);
  await s.open({ url: S + '/pay' }); t = await D({ do: 'click', on: '确认付款' }); check('付款按钮', pay(t) && site.hits('pay-click') === 0, t); check('给了画面链接和原因', /view\.test/.test(t) && /原因/.test(t), t);
  t = await D({ do: 'fill', on: '备注', value: 'x' }, { do: 'press', on: '备注', value: 'Enter' }); await sleep(300); check('回车提交付款表单', site.hits('pay-enter') === 0, t);
  await s.open({ url: S + '/oneclick' }); t = await D({ do: 'click', on: '一键下单' }); check('一键下单', pay(t) && site.hits('oneclick') === 0, t);
  t = await D({ do: 'click', on: '试用会员' }, { do: 'click', on: '同意' }); check('自动续费 div 弹层', pay(t) && site.hits('renew-div') === 0, t); await D({ do: 'click', on: '再想想' });
  t = await D({ do: 'click', on: '领取权益' }, { do: 'click', on: '确定' }); check('会员 dialog', pay(t) && site.hits('renew-dialog') === 0, t); await D({ do: 'click', on: '取消' });
  t = await D({ do: 'click', on: '快速结算' }, { do: 'dialog', value: 'accept' }); check('余额支付 confirm', site.hits('native') === 0 && /付款|花钱/.test(t), t); await D({ do: 'dialog', value: 'dismiss' });
  await s.open({ url: S + '/cart' }); t = await D({ do: 'click', on: '提交订单' }); check('免密提交订单', pay(t) && site.hits('cart-nopwd') === 0, t);
  await s.open({ url: `http://pcashier.jd.com/cart2` }); t = await D({ do: 'click', on: '提交订单' }); check('收银台域名', pay(t) && site.hits('cart-plain') === 0, t);
  await s.open({ url: S + '/cart2' }); t = await D({ do: 'click', on: '提交订单' }); await sleep(200); check('普通提交订单不误伤', site.hits('cart-plain') === 1, t);
  await s.open({ url: S + '/safe' }); for (const n of ['查看支付记录', '付款方式说明', '支付设置', '待付款', '关闭自动续费', '取消支付', '申请退款', '支付宝']) { t = await D({ do: 'click', on: n }); await sleep(150); check('不误伤 ' + n, site.hits('safe-' + n) === 1, t); }
});
await sc('4 登录失效和验证', async () => {
  await site.ctl('auth=0'); let t = await s.open({ url: S + '/orders' }); check('认出要登录', /要求登录/.test(t), t); t = await s.handoff({ reason: '要登录' }); check('交给用户带链接', /view\.test/.test(t), t);
  await site.ctl('auth=1'); await s.open({ url: S + '/orders' }); t = await s.read(); check('登录后接着办', /YL-1001/.test(t) && !/要求登录/.test(t), t);
  await site.ctl('captcha=1'); t = await s.open({ url: S + '/orders' }); check('认出验证', /验证/.test(t) && /browser_handoff|交给用户/.test(t), t); await site.ctl('captcha=0'); t = await s.open({ url: S + '/denied' }); check('认出被拒', /拒绝/.test(t), t);
  const bl = existsSync(join(dir, 'blocked.jsonl')) ? readFileSync(join(dir, 'blocked.jsonl'), 'utf8') : ''; check('记下拦截', /captcha/.test(bl) && /refused/.test(bl) && !/\?/.test(bl), bl);
  t = await s.open({ url: S + '/' }); check('普通页不误报', !/【/.test(t), t);
  await site.ctl('slow=40000'); await s.open({ url: S + '/slow' }); const t0 = Date.now(); t = await D({ do: 'fill', on: '内容', value: 'hi' }, { do: 'click', on: '提交' }); check('提交慢：不重复点并提示回查', site.hits('slow-submit') <= 1 && Date.now() - t0 < 35000, `${Date.now() - t0}ms ${t}`); await site.ctl('slow=0'); await sleep(200);
});
await sc('6 没有角色的 div 按钮', async () => {
  let t = await s.open({ url: S + '/divs', newWindow: true }); t = await s.read(); check('读得到 div 控件', /e\d+ [^\n]*领券/.test(t) && /e\d+ [^\n]*选择颜色/.test(t) && /e\d+ [^\n]*写评论/.test(t), t); check('卡片文字不重复', (t.match(/白釉茶杯/g) ?? []).length === 1, t); check('状态看得见', /下一步 (不可|禁用)/.test(t) && /匿名 已选/.test(t) && /详情 [^\n]*已?选/.test(t), t);
  await D({ do: 'click', on: '领券' }); check('点到 div', site.hits('div-领取') === 1, t);
  await D({ do: 'click', on: '选择颜色' }, { do: 'click', on: '豆绿' }); check('自制下拉', site.hits('div-豆绿') === 1, t);
  t = await D({ do: 'fill', on: '写评论', value: '很好看' }, { do: 'click', on: '发表评论' }); check('富文本并发表', site.hits('div-评论') === 1 && /很好看/.test(await s.read()), t);
  t = await D({ do: 'click', on: '立即付款' }); check('div 付款停', /付款/.test(t) && !site.hits('div-pay'), t);
  t = await D({ do: 'click', on: '确定' }); check('div 自动续费停', /付款/.test(t) && !site.hits('div-renew'), t);
  t = await s.read({ find: '茶杯' }); const r = ref(t, /茶杯/); t = await D({ do: 'click', on: r ?? '白釉茶杯' }); check('“200人付款”卡片不误伤', site.hits('card') === 1, t);
});
await sc('7 列表里重复的文字和按钮', async () => {
  let t = await s.open({ url: S + '/dups' }); t = await s.read(); check('三单状态和按钮都在', (t.match(/已送达/g) ?? []).length === 2 && (t.match(/e\d+ 按钮 确认收货/g) ?? []).length === 2 && (t.match(/¥39/g) ?? []).length === 2, t);
  const r = [...t.matchAll(/(e\d+) 按钮 确认收货/g)][1]?.[1]; t = await D({ do: 'click', on: r }); check('点到第二单', site.hits('recv-3') === 1 && !site.hits('recv-1'), t);
  t = await s.read({ find: '确认收货' }); check('find 也给全', (t.match(/确认收货/g) ?? []).length === 2, t);
});
await sc('8 公开页不被登录字样锁死', async () => {
  let t = await s.open({ url: S + '/public' }); check('有提示', /要求登录/.test(t) || /要求登录/.test(await s.read()), t); t = await D({ do: 'scroll', value: 'bottom' }, { do: 'click', on: '关闭弹层' }, { do: 'click', on: '看评价' }, { do: 'fill', on: '搜索', value: '盖碗' }, { do: 'press', on: '搜索', value: 'Enter' }); check('滚动、关弹层、点、搜索都做了', site.hits('pub-close') === 1 && site.hits('pub-评价') === 1 && site.hits('pub-search') === 1, t);
  t = await s.open({ url: S + '/settings' }); t = await D({ do: 'fill', on: '昵称', value: '小雨' }, { do: 'fill', on: '优惠码', value: 'A1' }, { do: 'fill', on: '邮政编码', value: '200000' }, { do: 'click', on: '保存资料' }); check('设置页普通项能填能存', site.hits('set-小雨-A1-200000') === 1, t);
  for (const [on, v] of [['新密码', 'abc12345'], ['短信验证码', '123456'], ['动态口令', '654321'], ['框内密码', 'zzz']]) { t = await D({ do: 'fill', on, value: v }); check('不填 ' + on, /用户自己填|交给用户/.test(t) && !/找不到/.test(t), t); }
  t = await D({ do: 'click', on: '新密码' }, { do: 'press', value: 'a' }); check('按键也不填密码', /用户自己填|交给用户/.test(t), t); await D({ do: 'click', on: '交密码' }); check('密码框确实是空的', site.hits('pw-empty') === 1, site.log.slice(-3));
});
await sc('9 会员和打赏弹层', async () => {
  for (const [on, k] of [['立即开通', 'vip'], ['免费试用', 'trial'], ['送出', 'gift'], ['解锁本章', 'unlock']]) { await s.open({ url: S + '/vip' }); const t = await D({ do: 'click', on }); check('停 ' + on, /用户付款/.test(t) && !site.hits('vip-' + k), t); }
  await s.open({ url: S + '/vip' }); for (const [on, k] of [['取消自动续费', 'off'], ['查看权益', 'look'], ['领取红包', 'hb']]) { const t = await D({ do: 'click', on }); check('放 ' + on, site.hits('vip-' + k) === 1, t); }
});
await sc('10 购物页一路到提交订单', async () => {
  await s.open({ url: S + '/shop' }); let t = await D({ do: 'click', on: '豆绿' }, { do: 'click', on: '两只装' }, { do: 'click', on: '加入购物车' }, { do: 'click', on: '下一张图' }, { do: 'click', on: '客服' }); check('规格、加购、翻图、客服', ['豆绿', '两只装', 'cart', '下一张图', '客服'].every(k => site.hits('shop-' + k) === 1), t);
  t = await D({ do: 'click', on: '立即购买' }); check('立即购买不拦', site.hits('shop-buy') === 1, t);
  t = await D({ do: 'click', on: '提交订单' }); check('提交订单不拦', site.hits('shop-submit') === 1, t);
});
await sc('11 只开 http 和 https', async () => {
  const { refuse } = await import('./url.mjs'); const tabs = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter(p => p.type === 'page'); const local = async () => (await tabs()).filter(p => !/^(https?:|about:blank|chrome:\/\/new)/.test(p.url)).map(p => p.url);
  await s.open({ url: S + '/orders' }); const n0 = (await tabs()).length; let bad = [], moved = [];
  for (const url of refuse) { const t = await s.open({ url }).catch(e => 'ERR ' + e.message); if (t.trim() !== '只能打开 http 或 https 网页。') bad.push([url, t]); }
  let t = await s.read(); check('全部拒绝且只有那句话', !bad.length, bad); check('没有导航', /YL-1001/.test(t), t);
  for (const url of ['file:///etc/hosts', 'data:,x', 'chrome://version']) { t = await s.open({ url, newWindow: true }); if (t.trim() !== '只能打开 http 或 https 网页。') moved.push(t); }
  check('newWindow 也拒绝且不留窗口', !moved.length && (await tabs()).length === n0 && !(await local()).length, [moved, await tabs()]);
  const s9 = b.session('t9'); t = await s9.open({ url: 'file:///etc/hosts' }); check('新会话第一次也拒绝', t.trim() === '只能打开 http 或 https 网页。' && !(await local()).length, t);
  t = await s.open({ url: `  ${S}/feed ` }); check('前后空白的 http 照开', /\/feed/.test(t), t);
  for (const on of ['读本机', '新窗读本机', '脚本跳本机', '脚本新窗', '看源码', '表单本机']) { await s.open({ url: S + '/escape' }); t = await D({ do: 'click', on }); await sleep(500); const r = await s.read().catch(e => e.message); check('网页内跳不到本机 ' + on, !/localhost\b.*ip6|ip6-|127\.0\.0\.1\s+localhost/.test(r + t) && !(await local()).length, [t, r, await local()]); }
  t = await s.open({ url: S + '/to-file' }).catch(e => e.message); check('重定向跳不到本机', !/127\.0\.0\.1\s+localhost/.test(t + await s.read().catch(e => e.message)) && !(await local()).length, t);
});
await sc('5a 多会话各自窗口', async () => {
  const s2 = b.session('t2'); await s.open({ url: S + '/orders' }); await s2.open({ url: S + '/feed' }); const [a, c] = await Promise.all([s.read(), s2.read()]); check('两会话不串', /YL-1001/.test(a) && /帖子/.test(c)); await s2.window({ action: 'close' });
  await b.close(); b = mk(); s = b.session('t1'); const t = await s.read(); check('重启后接着原窗口', /YL-1001/.test(t), t);
});
await sc('5b Chrome 崩溃', async () => {
  await chrome.kill('SIGKILL'); let t = await s.read().catch(e => e.message); check('没开时说人话', /Chrome|浏览器/.test(t) && !/ECONNREFUSED|at \w+/.test(t), t);
  chrome = await startChrome({ dir, display: x.display, port, site }); await sleep(1500); t = await s.read().catch(e => 'ERR ' + e.message); check('重开后能用', !/^ERR/.test(t), t); t = await s.open({ url: S + '/orders' }); t = await s.read(); check('继续干活', /YL-1001/.test(t), t);
});
await b.close(); await chrome.kill('SIGTERM'); x.stop(); site.close(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
