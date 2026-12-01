import { cli, Strategy } from '@jackwener/opencli/registry';
import { AuthRequiredError, CliError, EmptyResultError } from '@jackwener/opencli/errors';

const site = 'pa-n1';
function address(path) {
  const url = new URL(path, process.env.PA_TRIAL_OPENCLI_SITE);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error('仅允许假站点回环地址');
  if (process.env.PA_TRIAL_NAV_REV) url.searchParams.set('pa-revision', process.env.PA_TRIAL_NAV_REV);
  return url.href;
}
function evaluate(page, fn, args) {
  return page.evaluate('/* PA_N1 */ (' + fn.toString() + ')(' + JSON.stringify(args ?? null) + ')');
}
function pageState() {
  return { path: location.pathname, verify: document.body.innerText.includes('请完成安全验证') };
}
async function check(page) {
  const state = await evaluate(page, pageState);
  if (state.verify) throw new CliError('FIXTURE_VERIFY_REQUIRED', '请完成安全验证', undefined, 77);
  if (state.path === '/login') throw new AuthRequiredError('127.0.0.1', '假站点登录失效');
  return state;
}
async function go(page, path) {
  await page.goto(address(path));
  return await check(page);
}
function links({ selector, limit }) {
  return Array.from(document.querySelectorAll(selector)).slice(0, limit)
    .map((link) => ({ title: link.textContent.trim(), link: link.getAttribute('href') }));
}
function define(name, description, args, columns, func, add = {}) {
  cli({ site, name, description, args, columns, func, domain: '127.0.0.1',
    strategy: Strategy.UI, browser: true, access: 'read', navigateBefore: false, ...add });
}
const queryArg = { name: 'q', type: 'string', required: true, positional: true };
const itemArg = { name: 'id', type: 'int', required: true, positional: true };
const itemColumns = ['id', 'title', 'price', 'stock', 'comments'];

define('feed', '读取前 20 条假站点动态', [], ['title', 'link'], async (page) => {
  await go(page, '/feed');
  const rows = await evaluate(page, links, { selector: '#feed article a.title', limit: 20 });
  if (rows.length !== 20) throw new EmptyResultError(site + '/feed');
  return rows;
});

async function search(page, q) {
  await go(page, '/search?q=' + encodeURIComponent(q));
  const rows = await evaluate(page, links, { selector: '.results article a.title', limit: 40 });
  if (!rows.length) throw new EmptyResultError(site + '/search');
  return rows;
}
define('search', '在假站点搜索', [queryArg], ['title', 'link'], async (page, { q }) => search(page, q));

function itemDom(id) {
  const title = document.querySelector('main h1')?.textContent.trim();
  const price = document.querySelector('[data-price]')?.textContent.trim();
  const stock = document.querySelector('[data-stock]')?.textContent.trim();
  const comments = Array.from(document.querySelectorAll('#comments li')).slice(0, 10).map(row => row.textContent.trim());
  return { id, title, price, stock: stock === undefined ? undefined : Number(stock), comments };
}
async function item(page, id) {
  await go(page, '/item/' + id);
  const row = await evaluate(page, itemDom, id);
  if (!row.title || !/^\d+\.\d{2}$/.test(row.price ?? '') || !Number.isInteger(row.stock) || row.comments.length !== 10) {
    throw new CliError('FIXTURE_SCHEMA_CHANGED', '详情 DOM 缺少必要字段', undefined, 65);
  }
  return [row];
}
define('item', '读取假站详情和前十条评论', [itemArg], itemColumns, async (page, { id }) => item(page, id));
define('search-item', '搜索后读取假站第三项详情', [queryArg], itemColumns, async (page, { q }) => {
  const rows = await search(page, q);
  if (!rows[2] || !/^\/item\/\d+$/.test(rows[2].link)) throw new EmptyResultError(site + '/search-item');
  return item(page, Number(rows[2].link.split('/').at(-1)));
});

define('orders', '读取当前会话的假站订单', [], ['id', 'title', 'status'], async (page) => {
  await go(page, '/orders');
  for (let attempt = 0; attempt < 10; attempt++) {
    await check(page);
    const rows = await evaluate(page, () => Array.from(document.querySelectorAll('[data-order-id]')).map((row) => ({
      id: row.dataset.orderId, title: row.querySelector('.order-title').textContent.trim(),
      status: row.querySelector('.order-status').textContent.trim(),
    })));
    if (rows.length) return rows;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new EmptyResultError(site + '/orders');
});

define('reserve-prepare', '填写假站预约，仅停在提交前', [
  { name: 'date', type: 'string', required: true, positional: true },
  { name: 'slot', type: 'string', required: true, positional: true },
], ['date', 'slot', 'ready'], async (page, { date, slot }) => {
  await go(page, '/reserve');
  const state = await evaluate(page, ({ date, slot }) => {
    const form = document.querySelector('#reserve');
    form.elements.date.value = date;
    form.querySelector('[data-next="2"]').click();
    form.elements.slot.value = slot;
    form.querySelector('[data-next="3"]').click();
    return { date: form.elements.date.value, slot: form.elements.slot.value,
      ready: !form.querySelector('[data-step="3"]').hidden && !form.querySelector('[type="submit"]').disabled };
  }, { date, slot });
  if (!state.ready) throw new CliError('FIXTURE_RESERVATION_NOT_READY', '预约核对页未就绪', undefined, 65);
  return [state];
});
