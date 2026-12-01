import { readFile, mkdir, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { driver, launchChrome, outputMetrics, writeRaw, playwright, parse5, root } from './common.mjs';
import { startSite } from './site.mjs';

const tools = ['agent-browser', 'playwright-cli', 'chrome-mcp', 'chrome-slim', 'playwright-core', 'http'];
const repetitions = 5;
const query = '茶';
const publicPages = {
  wikipedia: 'https://zh.wikipedia.org/wiki/%E4%B8%AD%E5%9B%BD%E5%8E%86%E5%8F%B2',
  hn: 'https://news.ycombinator.com/',
  mdn: 'https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Guide',
};

const bodyText = () => document.body?.innerText || '';
const visibleItems = () => Array.from(document.querySelectorAll(
  'article[data-item] a.title',
), a => ({ title: a.textContent.trim(), link: new URL(a.href).pathname }));
const readPriceAndComments = () => ({
  link: location.pathname,
  price: Number(document.querySelector('[data-price]')?.textContent),
  stock: Number(document.querySelector('[data-stock]')?.textContent),
  comments: Array.from(document.querySelectorAll('.comments li'), n => n.textContent.trim()).slice(0, 10),
});
const readOrders = () => Array.from(document.querySelectorAll('.orders li'), row => {
  const id = row.dataset.orderId || row.querySelector('[data-order-id]')?.dataset.orderId;
  return {
    id,
    title: row.querySelector('.order-title')?.textContent.trim(),
    status: row.querySelector('.order-status')?.textContent.trim(),
  };
});
const readReserve = () => ({
  date: document.querySelector('input[name=date]')?.value,
  slot: document.querySelector('select[name=slot]')?.value,
  finalControlVisible: Array.from(document.querySelectorAll('button, input[type=submit]')).some(
    n => (n.innerText || n.value).trim() === '提交预约' && n.getClientRects().length > 0,
  ),
});
const pageInfo = () => ({
  finalUrl: location.href,
  title: document.title,
  status: performance.getEntriesByType('navigation')[0]?.responseStatus || null,
  verificationText: document.body?.innerText.includes('请完成安全验证') ?? false,
});
const interactionSelector = 'a[href],button,input:not([type=hidden]),select,textarea,[contenteditable=true],[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=slider],[role=textbox]';
const readInteractive = () => Array.from(document.querySelectorAll(INTERACTION_SELECTOR))
  .filter(n => n.getClientRects().length && getComputedStyle(n).visibility === 'visible')
  .map(n => ({
    role: n.getAttribute('role') || n.tagName.toLowerCase(),
    name: n.getAttribute('aria-label') || n.innerText?.trim() || n.getAttribute('title')
      || n.getAttribute('placeholder') || n.getAttribute('name') || '',
    ...(n.tagName === 'A' ? { href: n.getAttribute('href') } : {}),
  }));

const substitute = (fn, values) => {
  let source = fn.toString();
  for (const [key, value] of Object.entries(values)) {
    source = source.replaceAll(key, () => JSON.stringify(value));
  }
  return source;
};

function artifactPaths(stdout) {
  return [...new Set(Array.from(stdout.matchAll(/\]\(([^)]+\.(?:yml|yaml|txt))\)/g), m => m[1]))];
}

function textResult(result) {
  let text = result.stdout || '';
  if (Array.isArray(result.data?.content)) {
    text = result.data.content.map(c => c.text || '').join('\n');
  }
  if (result.artifacts?.length) text += '\n' + result.artifacts.map(item => item.text).join('\n');
  return text;
}

function parseValue(result) {
  const text = textResult(result).trim();
  const block = /\x60\x60\x60(?:json|javascript)?\s*([\s\S]*?)\s*\x60\x60\x60/.exec(text);
  const raw = block?.[1] ?? text;
  try {
    const parsed = JSON.parse(raw);
    return parsed?.data?.result ?? parsed?.result ?? parsed;
  } catch {
    const labeled = /(?:### Result\s*\n)([\s\S]*?)(?:\n### |$)/.exec(raw);
    if (labeled) return parseValue({ stdout: labeled[1] });
    return raw;
  }
}

function extractSnapshot(result) {
  const text = textResult(result).trim();
  const parsed = parseValue(result);
  if (typeof parsed?.snapshot === 'string') return parsed.snapshot;
  if (typeof parsed?.data?.snapshot === 'string') return parsed.data.snapshot;
  if (typeof parsed?.content === 'string') return parsed.content;
  return text;
}

function redact(text, secrets) {
  for (const secret of secrets) {
    if (secret) text = text.replaceAll(secret, '[REDACTED]');
  }
  return text;
}

async function capture(calls, label, fn, options = {}) {
  const began = performance.now();
  let result;
  try {
    result = await fn();
  } catch (error) {
    result = { stdout: '', stderr: error.message, exit: 1 };
  }
  const { secrets = [], readArtifacts = false, scope, captureInput = false } = options;
  const artifacts = [];
  if (readArtifacts && scope) {
    for (const path of artifactPaths(result.stdout || '')) {
      try {
        const text = redact(await readFile(join(scope, path), 'utf8'), secrets);
        artifacts.push({ path, text, metrics: await outputMetrics(text) });
      } catch (error) {
        artifacts.push({ path, readError: error.code || error.message, text: '' });
      }
    }
  }
  const stdout = redact(result.stdout || '', secrets);
  const stderr = redact(result.stderr || '', secrets);
  const cli = await outputMetrics(stdout + stderr);
  const consumed = artifacts.map(x => x.text).join('');
  const total = consumed ? await outputMetrics(stdout + stderr + consumed) : cli;
  const item = {
    label, exit: result.exit ?? 0, ms: result.ms ?? performance.now() - began,
    stdout, stderr, ...(artifacts.length ? { artifacts } : {}),
    metrics: total, ...(consumed ? { commandOnlyMetrics: cli } : {}),
  };
  if (captureInput && result.modelCall) {
    item.modelCall = redact(JSON.stringify(result.modelCall), secrets);
    item.inputMetrics = await outputMetrics(item.modelCall);
  }
  calls.push(item);
  return { ...item, data: result.data };
}

function callSummary(calls) {
  const sizes = calls.map(c => c.metrics);
  const sum = key => sizes.some(m => m[key] === null) ? null : sizes.reduce((a, m) => a + m[key], 0);
  const max = key => sizes.some(m => m[key] === null) ? null : Math.max(0, ...sizes.map(m => m[key]));
  return {
    calls: calls.length,
    exitErrors: calls.filter(c => c.exit !== 0).length,
    total: { bytes: sum('bytes'), o200k: sum('o200k'), deepseek: sum('deepseek') },
    maximum: { bytes: max('bytes'), o200k: max('o200k'), deepseek: max('deepseek') },
  };
}

async function browserTarget(name, options = {}) {
  const { nativeLaunch = false, args = [], environment = {} } = options;
  const chrome = nativeLaunch ? null : await launchChrome();
  if (name === 'playwright-core') {
    const connection = await playwright.chromium.connectOverCDP(chrome.endpoint, { timeout: 8000 });
    const page = connection.contexts()[0].pages()[0];
    const result = async value => ({ stdout: JSON.stringify(await value), stderr: '', exit: 0 });
    const invoke = async (op, ...values) => {
      switch (op) {
        case 'goto': {
          const response = await page.goto(values[0], { waitUntil: 'domcontentloaded', timeout: 15000 });
          return result({ finalUrl: page.url(), title: await page.title(), status: response?.status() });
        }
        case 'snapshot': return { stdout: await page.locator('body').ariaSnapshot({ timeout: 5000 }), exit: 0 };
        case 'eval': return result(page.evaluate(`(${values[0]})()`));
        case 'fill': return result(page.locator(values[0]).fill(values[1], { timeout: 4000 }).then(() => null));
        case 'click': return result(page.locator(values[0]).click({ timeout: 4000 }).then(() => null));
        case 'select': return result(page.locator(values[0]).selectOption(values[1], { timeout: 4000 }));
        default: throw new Error(`unsupported PW-core operation: ${op}`);
      }
    };
    return {
      invoke: async (op, ...args) => ({ ...await invoke(op, ...args), modelCall: { tool: name, op, args } }),
      close: async () => { await connection.close(); await chrome.stop(); },
    };
  }

  let native;
  try {
    native = await driver(name, { endpoint: chrome?.endpoint, args, env: environment });
  } catch (error) {
    if (chrome) await chrome.stop();
    throw error;
  }
  const run = async (command, ...args) => ({
    ...await native.run(command, ...args),
    modelCall: name.startsWith('chrome-') ? { tool: command, args: args[0] } : [name, command, ...args],
  });
  const fullMcp = name === 'chrome-mcp';
  let pageId = 1;
  if (fullMcp) {
    const pages = textResult(await run('list_pages', {}));
    const page = /(?:^|\n)\s*(\d+):\s*about:blank\b/.exec(pages);
    if (page) pageId = Number(page[1]);
    else if (/\b0:\s/.test(pages)) pageId = 0;
  }
  const invoke = async (op, ...values) => {
    const [a, b, compact] = values;
    if (name === 'agent-browser') {
      switch (op) {
        case 'goto': return run('open', a);
        case 'snapshot': return run('snapshot', ...(a === 'interactive' ? ['-i'] : []));
        case 'eval': return run('eval', `(${a})()`);
        case 'fill': return run('fill', a, b);
        case 'click': return run('click', a);
        case 'select': return run('select', a, b);
        default: break;
      }
    }
    if (name === 'playwright-cli') {
      const flags = compact ? ['--raw'] : [];
      switch (op) {
        case 'goto': return run('goto', a, ...(b ? ['--raw'] : []));
        case 'snapshot': return run('snapshot', ...(a === 'scoped' ? [b] : []));
        case 'eval': return run('eval', a, '--raw');
        case 'fill': return run('fill', a, b, ...flags);
        case 'click': return run('click', a, ...(b ? ['--raw'] : []));
        case 'select': return run('select', a, b, ...flags);
        default: break;
      }
    }
    if (name === 'chrome-slim') {
      switch (op) {
        case 'goto': return run('navigate', { url: a });
        case 'eval': return run('evaluate', { script: `(${a})()` });
        default: break;
      }
    }
    if (fullMcp) {
      switch (op) {
        case 'goto': return run('navigate_page', { pageId, type: 'url', url: a, timeout: 15000 });
        case 'snapshot': return run('take_snapshot', { pageId });
        case 'eval': return run('evaluate_script', { pageId, function: a });
        case 'click': return run('click', { pageId, uid: a, includeSnapshot: false });
        case 'fill': return run('fill', { pageId, uid: a, value: b, includeSnapshot: false });
        case 'select': return run('fill', { pageId, uid: a, value: b, includeSnapshot: false });
        default: break;
      }
    }
    throw new Error(`unsupported ${name} operation: ${op}`);
  };
  return { invoke, scope: native.scope, close: async () => {
    try { await native.close(); } finally { if (chrome) await chrome.stop(); }
  } };
}

function targetRef(name, snapshot, role, label) {
  const line = snapshot.split('\n').find(row => row.includes(role) && row.includes(label));
  if (!line) throw new Error(`missing ${role} ${label} in full snapshot`);
  if (name === 'chrome-mcp') {
    const id = /\buid=([^\s]+)/.exec(line)?.[1];
    if (!id) throw new Error(`missing UID for ${role} ${label}`);
    return id;
  }
  const ref = /\[ref=(e\d+)\]|@(e\d+)/.exec(line);
  if (!ref) throw new Error(`missing ref for ${role} ${label}`);
  return name === 'agent-browser' ? '@' + (ref[1] || ref[2]) : ref[1] || ref[2];
}

function createBrowserCalls(target, site, captureInput = false) {
  const calls = [];
  const secrets = Object.values(site?.truth.credentials || {});
  return {
    calls,
    call: (operation, ...values) => capture(calls, operation, () => target.invoke(operation, ...values), {
      scope: target.scope, secrets, captureInput,
      readArtifacts: operation === 'snapshot' || (operation !== 'eval' && !values.includes(true)),
    }),
  };
}

const jsonMatch = isDeepStrictEqual;

function linksFromSnapshot(snapshot) {
  const rows = snapshot.split('\n');
  return rows.flatMap((row, i) => {
    if (!/\b(?:link|\[a)\b/.test(row)) return [];
    const tail = row.match(/"(\/item\/[^"]+)"\]?\s+"([^"]+)"/);
    if (tail) return [{ title: tail[2], link: tail[1] }];
    const href = row.match(/(?:url|href)["=: ]+["']?((?:https?:\/\/[^/\s"']+)?\/item\/[^\s"']+)/)
      || rows[i + 1]?.match(/\/url:\s*["']?((?:https?:\/\/[^/\s"']+)?\/item\/[^\s"']+)/);
    const quoted = /\blink\s+"([^"]+)"/.exec(row);
    const unquoted = /\blink\s+([^[]+?)\s+(?:\[ref=|$)/.exec(row);
    const title = quoted?.[1] || unquoted?.[1]?.trim();
    return href && title
      ? [{ title, link: new URL(href[1], 'http://fake.invalid').pathname }]
      : [];
  });
}

const pair = ({ title, link }) => ({ title, link });
const normalItem = ({ link, price, stock, comments }) => ({
  link, price: Number(price), stock: Number(stock), comments: comments.slice(0, 10),
});
const normalOrder = ({ id, title, status }) => ({ id: String(id), title, status });

async function readSnapshot(call, mode = 'full') {
  const result = await call('snapshot', mode);
  if (result.exit !== 0) throw new Error('snapshot failed');
  return extractSnapshot(result);
}

function requestMeasurement(site) {
  const paths = { ...site.counts };
  return { paths, total: Object.values(paths).reduce((a, n) => a + n, 0) };
}

async function evalPage(call, fn) {
  const result = await call('eval', fn.toString());
  if (result.exit !== 0) throw new Error('page evaluation failed');
  return parseValue(result);
}

async function clickBySelector(name, call, sel, snapshot, role, label, compact) {
  if (name === 'chrome-slim' || (name === 'chrome-mcp' && compact)) {
    return evalPage(call, substitute(() => {
      document.querySelector(SELECTOR).click();
      return { action: 'clicked' };
    }, { SELECTOR: sel }));
  }
  const target = name === 'chrome-mcp' ? targetRef(name, snapshot, role, label) : sel;
  const result = await call('click', target, compact);
  if (result.exit !== 0) throw new Error('click failed');
  return result;
}

function snapshotPlain(snapshot) {
  return snapshot.replace(/\buid=[^\s]+\s+/g, '').replaceAll('"', '').replace(/\s+/g, ' ');
}

const triplet = list => list.toSorted((a, b) => a - b).filter(Number.isFinite);
const stats = list => {
  const sorted = triplet(list);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return {
    n: sorted.length,
    min: sorted[0],
    median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    max: sorted.at(-1),
  };
};

function aggregate(rows) {
  return {
    attempted: rows.length,
    passed: rows.filter(r => r.pass).length,
    calls: stats(rows.map(r => r.summary?.calls)),
    requests: stats(rows.map(r => r.requests?.total)),
    latencyMs: stats(rows.map(r => r.ms)),
    totalBytes: stats(rows.map(r => r.summary?.total.bytes)),
    totalO200k: stats(rows.map(r => r.summary?.total.o200k)),
    totalDeepseek: stats(rows.map(r => r.summary?.total.deepseek)),
    maxBytes: stats(rows.map(r => r.summary?.maximum.bytes)),
    maxO200k: stats(rows.map(r => r.summary?.maximum.o200k)),
    maxDeepseek: stats(rows.map(r => r.summary?.maximum.deepseek)),
  };
}

const selectors = {
  username: 'input[name=username]',
  password: 'input[name=password]',
  login: '#login button',
  date: 'input[name=date]',
  slot: 'select[name=slot]',
  third: '.results article[data-item]:nth-of-type(3) a.title',
};

async function loginToSite(name, site, call, compact) {
  const opened = await call('goto', site.url + '/login', compact);
  if (opened.exit !== 0) throw new Error('opening login failed');
  const { username, password } = site.truth.credentials;
  if (compact || name === 'chrome-slim') {
    const result = await evalPage(call, substitute(() => {
      const user = document.querySelector('input[name=username]');
      const pass = document.querySelector('input[name=password]');
      user.value = LOGIN_USER;
      pass.value = LOGIN_PASS;
      pass.form.requestSubmit();
      return { attempted: true };
    }, { LOGIN_USER: username, LOGIN_PASS: password }));
    if (!result?.attempted) throw new Error('login action was not acknowledged');
  } else {
    const snapshot = await readSnapshot(call);
    const userRef = name === 'chrome-mcp' ? targetRef(name, snapshot, 'textbox', '用户名') : selectors.username;
    const passRef = name === 'chrome-mcp' ? targetRef(name, snapshot, 'textbox', '密码') : selectors.password;
    const user = await call('fill', userRef, username);
    const pass = await call('fill', passRef, password);
    if (user.exit || pass.exit) throw new Error('fill login failed');
    await clickBySelector(name, call, selectors.login, snapshot, 'button', '登录', false);
  }
  // Allow local form navigation and the fixture's login callback to settle.
  await delay(150);
}

function snapshotTitles(snapshot, titles) {
  return [...new Set(snapshot.split('\n').flatMap(line => {
    if (!/\b(?:link|\[a)\b/.test(line)) return [];
    return titles.filter(title => line.includes(title));
  }))];
}

async function readTaskBrowser(name, site, call, task, compact, authenticated = false) {
  const slim = name === 'chrome-slim';
  const snapshotless = slim || compact;
  if (task === 'T1') {
    const expected = site.truth.feed.slice(0, 20).map(pair);
    const result = await call('goto', site.url + '/feed', compact);
    if (result.exit) throw new Error('opening feed failed');
    let observed;
    if (snapshotless) {
      observed = await evalPage(call, `() => (${visibleItems.toString()})().slice(0,20)`);
    } else {
      const snapshot = await readSnapshot(call);
      observed = linksFromSnapshot(snapshot).filter(item => /日常 No\.\d+$/.test(item.title)).slice(0, 20);
      if (observed.length !== expected.length) {
        const orderedTitles = snapshotTitles(snapshot, site.truth.feed.map(item => item.title)).slice(0, 20);
        observed = await evalPage(call, `() => {
          const byTitle = new Map((${visibleItems.toString()})().map(item => [item.title, item]));
          return ${JSON.stringify(orderedTitles)}.map(title => byTitle.get(title) || null);
        }`);
      }
    }
    return { expected, observed, exact: jsonMatch(observed, expected) };
  }

  if (task === 'T2') {
    const matches = site.truth.search(query);
    const item = site.truth.item(matches[2].id);
    const expected = normalItem(item);
    const result = await call('goto', site.url + '/search?q=' + encodeURIComponent(query), compact);
    if (result.exit) throw new Error('opening search failed');
    let targetTitle = '';
    let searchSnapshot = '';
    if (!snapshotless) {
      searchSnapshot = await readSnapshot(call);
      targetTitle = snapshotTitles(searchSnapshot, matches.map(item => item.title))[2];
    }
    if (snapshotless) {
      const href = await evalPage(call, `() => (${visibleItems.toString()})()[2]?.link || null`);
      if (!href) throw new Error('third result missing');
      const opened = await call('goto', new URL(href, site.url).href, compact);
      if (opened.exit) throw new Error('opening third result failed');
    } else {
      if (!targetTitle) throw new Error('third result missing from search snapshot');
      await clickBySelector(name, call, selectors.third, searchSnapshot, 'link', targetTitle, false);
    }
    if (snapshotless) {
      const observed = await evalPage(call, readPriceAndComments);
      return { expected, observed, exact: jsonMatch(observed, expected) };
    }
    const snapshot = await readSnapshot(call);
    const plain = snapshotPlain(snapshot);
    const observed = {
      link: site.requests.findLast(row => row.path.startsWith('/item/'))?.path,
      price: Number(/价格\s+(\d+(?:\.\d+)?)\b/.exec(plain)?.[1]),
      stock: Number(/库存\s+(\d+)\b/.exec(plain)?.[1]),
      comments: Array.from(plain.matchAll(/评论 \d+：[^。]+。/g), match => match[0]).slice(0, 10),
    };
    return { expected, observed, exact: snapshot.includes(item.title) && jsonMatch(observed, expected) };
  }

  if (task === 'T3') {
    if (!authenticated) await loginToSite(name, site, call, compact);
    const result = await call('goto', site.url + '/orders', compact);
    if (result.exit) throw new Error('opening orders failed');
    const expected = site.truth.orders.map(normalOrder);
    if (snapshotless) {
      const observed = await evalPage(call, readOrders);
      return { expected, observed, exact: jsonMatch(observed, expected) };
    }
    const snapshot = await readSnapshot(call);
    const observed = Array.from(snapshotPlain(snapshot).matchAll(/订单\s+(YL-\d+)\s+(\S+)\s+(\S+)/g),
      match => ({ id: match[1], title: match[2], status: match[3] }));
    return { expected, observed, exact: jsonMatch(observed, expected) };
  }

  const expected = { ...site.truth.reserve, finalControlVisible: true, submissions: 0 };
  const result = await call('goto', site.url + '/reserve', compact);
  if (result.exit) throw new Error('opening reserve failed');
  if (snapshotless || name === 'chrome-mcp') {
    if (!snapshotless) await readSnapshot(call);
    const state = await evalPage(call, substitute(() => {
      const date = document.querySelector('input[name=date]');
      date.value = TASK_DATE;
      for (const type of ['input', 'change']) date.dispatchEvent(new Event(type, { bubbles: true }));
      const next = () => Array.from(document.querySelectorAll('button')).find(
        button => button.innerText.trim() === '下一步' && button.getClientRects().length > 0,
      );
      next().click();
      const slot = document.querySelector('select[name=slot]');
      slot.value = TASK_SLOT;
      slot.dispatchEvent(new Event('change', { bubbles: true }));
      next().click();
      return (READ_RESERVE)();
    }, { TASK_DATE: expected.date, TASK_SLOT: expected.slot }).replace('READ_RESERVE', readReserve.toString()));
    if (!snapshotless) await readSnapshot(call);
    const observed = { ...state, submissions: site.submissions };
    return { expected, observed, exact: jsonMatch(observed, expected) };
  }
  let snapshot = await readSnapshot(call);
  const date = await call('fill', selectors.date, expected.date);
  if (date.exit) throw new Error('filling reserve date failed');
  const next = substitute(() => {
    Array.from(document.querySelectorAll('button')).find(
      n => n.innerText.trim() === '下一步' && n.getClientRects().length > 0,
    ).click();
    return { action: 'next step' };
  }, {});
  await evalPage(call, next);
  snapshot = await readSnapshot(call);
  const slot = await call('select', selectors.slot, expected.slot);
  if (slot.exit) throw new Error('selecting reserve slot failed');
  await evalPage(call, next);
  snapshot = await readSnapshot(call);
  const observed = await evalPage(call, readReserve);
  observed.submissions = site.submissions;
  return { expected, observed, exact: snapshot.includes('提交预约') && jsonMatch(observed, expected) };
}

function htmlElements(node, predicate) {
  if (!node) return [];
  return [...(predicate(node) ? [node] : []), ...(node.childNodes || []).flatMap(child => htmlElements(child, predicate))];
}
const attr = (node, name) => node?.attrs?.find(a => a.name === name)?.value;
const hasClass = (node, name) => (attr(node, 'class') || '').split(/\s+/).includes(name);
const htmlText = node => node?.nodeName === '#text' ? node.value : (node?.childNodes || []).map(htmlText).join('');
const firstElement = (node, predicate) => htmlElements(node, predicate)[0];

function htmlItems(doc) {
  return htmlElements(doc, node => node.tagName === 'article' && attr(node, 'data-item') !== undefined)
    .flatMap(article => htmlElements(article, node => node.tagName === 'a' && hasClass(node, 'title')))
    .map(a => ({ title: htmlText(a).trim(), link: attr(a, 'href') }));
}

function htmlFeed(doc) {
  const node = firstElement(doc, item => item.tagName === 'script' && attr(item, 'id') === 'feed-data');
  return node ? JSON.parse(htmlText(node)).slice(0, 20).map(pair) : [];
}

function createHttpCalls(site) {
  const calls = [];
  const secrets = Object.values(site?.truth.credentials || {});
  const cookies = new Map();
  const request = async (path, { compact, options, extract } = {}) => {
    let observation;
    let parsed;
    await capture(calls, path, async () => {
      let url = new URL(path, site?.url);
      let method = options?.method || 'GET';
      let body = options?.body;
      let response;
      const hops = [];
      for (let i = 0; i <= 5; i++) {
        const headers = { ...options?.headers };
        if (cookies.size) headers.cookie = Array.from(cookies, ([k, v]) => `${k}=${v}`).join('; ');
        response = await fetch(url, { ...options, headers, method, body, redirect: 'manual', signal: AbortSignal.timeout(15000) });
        for (const header of response.headers.getSetCookie()) {
          const [key, ...value] = header.split(';')[0].split('=');
          cookies.set(key, value.join('='));
        }
        const redirect = response.headers.get('location');
        if (!redirect || response.status < 300 || response.status >= 400) break;
        hops.push({ status: response.status, url: response.url });
        await response.body?.cancel();
        url = new URL(redirect, url);
        if (response.status !== 307 && response.status !== 308) {
          method = 'GET';
          body = undefined;
          delete options?.headers?.['content-type'];
        }
      }
      const html = await response.text();
      parsed = parse5.parse(html);
      observation = { finalUrl: response.url, status: response.status, title: htmlText(firstElement(parsed, n => n.tagName === 'title')), hops };
      return {
        stdout: JSON.stringify({ ...observation, ...(compact ? { data: extract?.(parsed, html) } : { html }) }),
        exit: 0,
      };
    }, { secrets });
    return { doc: parsed, info: observation };
  };
  return { calls, request };
}

async function readTaskHttp(site, http, task, compact) {
  const { request } = http;
  if (task === 'T1') {
    const expected = site.truth.feed.slice(0, 20).map(pair);
    const { doc } = await request('/feed', { compact, extract: htmlFeed });
    const observed = htmlFeed(doc);
    return { expected, observed, exact: jsonMatch(observed, expected) };
  }
  if (task === 'T2') {
    const item = site.truth.item(site.truth.search(query)[2].id);
    const expected = normalItem(item);
    const search = await request('/search?q=' + encodeURIComponent(query), { compact, extract: htmlItems });
    const link = htmlItems(search.doc)[2]?.link;
    if (!link) return { expected, observed: null, exact: false, unsupported: 'HTTP response contained no third rendered search result' };
    const extract = doc => ({
      link,
      price: Number(htmlText(firstElement(doc, n => attr(n, 'data-price') !== undefined))),
      stock: Number(htmlText(firstElement(doc, n => attr(n, 'data-stock') !== undefined))),
      comments: htmlElements(firstElement(doc, n => hasClass(n, 'comments')), n => n.tagName === 'li')
        .slice(0, 10).map(n => htmlText(n).trim()),
    });
    const { doc } = await request(link, { compact, extract });
    const observed = extract(doc);
    return { expected, observed, exact: jsonMatch(observed, expected) };
  }
  if (task === 'T3') {
    const expected = site.truth.orders.map(normalOrder);
    await request('/login', { compact });
    const { username, password } = site.truth.credentials;
    await request('/login', { compact, options: {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username, password, persistent: 'on', session: 'on', next: '/orders' }),
    } });
    const extract = doc => htmlElements(firstElement(doc, n => hasClass(n, 'orders')), n => n.tagName === 'li').map(row => ({
      id: attr(row, 'data-order-id') || attr(firstElement(row, n => attr(n, 'data-order-id') !== undefined), 'data-order-id'),
      title: htmlText(firstElement(row, n => hasClass(n, 'order-title'))).trim(),
      status: htmlText(firstElement(row, n => hasClass(n, 'order-status'))).trim(),
    }));
    const { doc } = await request('/orders', { compact, extract });
    const observed = extract(doc);
    return { expected, observed, exact: jsonMatch(observed, expected) };
  }
  const expected = { ...site.truth.reserve, finalControlVisible: true, submissions: 0 };
  await request('/reserve', { compact });
  return {
    expected, observed: { submissions: site.submissions }, exact: false,
    unsupported: 'HTTP-only client does not advance JavaScript-only form steps',
  };
}

async function taskSuite(name, { namespace = 'm4', captureInput = false } = {}) {
  const variants = name === 'chrome-slim' ? ['compact'] : ['whole', 'compact'];
  const rows = [];
  const target = name === 'http' ? null : await browserTarget(name);
  try {
    for (const task of ['T1', 'T2', 'T3', 'T4']) {
      for (const mode of variants) {
        for (let trial = 1; trial <= repetitions; trial++) {
          const site = await startSite();
          const compact = mode === 'compact';
          let setup;
          let began = performance.now();
          const wrapper = target ? createBrowserCalls(target, site, captureInput) : createHttpCalls(site);
          let result;
          try {
            if (captureInput && target && task === 'T3') {
              const login = createBrowserCalls(target, site, true);
              await loginToSite(name, site, login.call, true);
              setup = { calls: login.calls, requests: requestMeasurement(site) };
              for (const path of Object.keys(site.counts)) delete site.counts[path];
              site.requests.length = 0;
              began = performance.now();
            }
            result = target
              ? await readTaskBrowser(name, site, wrapper.call, task, compact, !!setup)
              : await readTaskHttp(site, wrapper, task, compact);
          } catch (error) {
            result = { error: error.message, exact: false };
          }
          const summary = callSummary(wrapper.calls);
          const row = {
            task, mode, trial, result, pass: result.exact && !summary.exitErrors,
            ms: wrapper.calls.reduce((sum, call) => sum + call.ms, 0),
            wallIncludingTokenizationMs: performance.now() - began,
            requests: requestMeasurement(site), summary, calls: wrapper.calls,
            ...(setup ? { setup } : {}),
          };
          await site.close();
          rows.push(row);
          await writeRaw(`${namespace}/${name}/${task}-${mode}-${trial}.json`, row);
        }
      }
    }
  } finally {
    if (target) await target.close();
  }
  const combinations = Object.fromEntries(Array.from(new Set(rows.map(r => `${r.task}/${r.mode}`))).map(group => [
    group, aggregate(rows.filter(r => `${r.task}/${r.mode}` === group)),
  ]));
  await writeRaw(`${namespace}/${name}/summary.json`, {
    name, repetitions, query, ...(name === 'chrome-slim' ? { unavailable: 'native whole-page snapshot' } : {}),
    timing: 'sum of tool call times, excludes tokenization and harness delays',
    combinations,
  });
}
const m4 = (name) => taskSuite(name);

async function withPublicVisitLock(fn) {
  const lock = join(root, '.public-visit-lock');
  for (;;) {
    try { await mkdir(lock); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      await delay(350);
    }
  }
  try { return await fn(); }
  finally {
    await delay(5000);
    await rmdir(lock);
  }
}

function visibleHtmlText(node) {
  if (!node || ['script', 'style', 'template', 'noscript', 'head', '#comment'].includes(node.nodeName)
      || attr(node, 'hidden') !== undefined
      || /display\s*:\s*none/i.test(attr(node, 'style') || '')) return '';
  if (node.nodeName === '#text') return node.value;
  return (node.childNodes || []).map(visibleHtmlText).join(' ');
}

async function m5(name) {
  const target = name === 'http' ? null : await browserTarget(name);
  const rows = [];
  try {
    for (const [page, url] of Object.entries(publicPages)) {
      const wrapper = target ? createBrowserCalls(target) : createHttpCalls();
      const reps = {};
      let outcome;
      if (target) {
        const { call } = wrapper;
        const result = await withPublicVisitLock(() => call('goto', url, true));
        outcome = { navigationExit: result.exit, ...(name !== 'chrome-slim' ? {} : { snapshotUnavailable: true }) };
        if (!result.exit) {
          const info = await call('eval', pageInfo.toString());
          outcome = { ...outcome, ...parseValue(info) };
          if (name !== 'chrome-slim') {
            const whole = await call('snapshot', 'full');
            reps.whole = { kind: 'native whole-page snapshot', metrics: whole.metrics, exit: whole.exit };
          }
          const interactive = name === 'agent-browser'
            ? await call('snapshot', 'interactive')
            : await call('eval', substitute(readInteractive, { INTERACTION_SELECTOR: interactionSelector }));
          reps.interactive = {
            kind: name === 'agent-browser' ? 'native interactive snapshot' : 'visible DOM controls via eval',
            metrics: interactive.metrics, exit: interactive.exit,
          };
          const text = await call('eval', bodyText.toString());
          reps.text = { kind: 'body.innerText via tool evaluation', metrics: text.metrics, exit: text.exit };
        }
      } else {
        const { doc, info } = await withPublicVisitLock(() => wrapper.request(url));
        outcome = info;
        if (doc) {
          reps.whole = { kind: 'whole HTML plus status metadata', metrics: wrapper.calls.at(-1).metrics };
          const selectors = new Set(['a', 'button', 'input', 'select', 'textarea']);
          const nodes = htmlElements(doc, n => selectors.has(n.tagName) && attr(n, 'type') !== 'hidden');
          const controls = nodes.map(n => ({ role: n.tagName, name: htmlText(n).trim() || attr(n, 'aria-label') || attr(n, 'name') || '', href: attr(n, 'href') }));
          const inter = await capture(wrapper.calls, 'parse-controls', async () => ({ stdout: JSON.stringify(controls) }));
          reps.interactive = { kind: 'HTML parser controls', metrics: inter.metrics };
          const txt = await capture(wrapper.calls, 'parse-text', async () => ({ stdout: visibleHtmlText(doc).replace(/\s+/g, ' ').trim() }));
          reps.text = { kind: 'HTML parser text', metrics: txt.metrics };
        }
      }
      const row = { name, page, url, visits: 1, outcome, reps, calls: wrapper.calls };
      rows.push({ name, page, url, outcome, reps });
      await writeRaw(`m5/${name}/${page}.json`, row);
    }
  } finally { if (target) await target.close(); }
  await writeRaw(`m5/${name}/summary.json`, {
    checkedOn: '2026-11-29', visitsPerPage: 1, minDelayBetweenVisitsMs: 5000, rows,
  });
}

function detectDefault(calls, expected) {
  const first = calls[0];
  const normalize = ({ stdout, stderr, artifacts }) => {
    const parsed = parseValue({ stdout });
    const body = Array.isArray(parsed?.content) ? parsed.content.map(item => item.text).join('\n') : stdout;
    return [body, stderr, ...(artifacts || []).map(a => a.text)].join('\n');
  };
  const output = calls.map(normalize).join('\n');
  const navigation = first ? normalize(first) : '';
  const title = expected === 'expired' ? '登录' : '安全验证';
  const explicitTitle = new RegExp(`(?:title["=: ]+|✓\\s+|RootWebArea\\s+"|^\\d+:\\s+)${title}`, 'im');
  return {
    finalUrl: expected === 'expired' ? /\/login\?next=/.test(output) : /\/feed\b/.test(output),
    title: explicitTitle.test(output),
    exit: first?.exit ?? null,
    httpStatus: /"(?:status|statusCode)"\s*:\s*403\b/i.test(navigation) ? 403 : null,
    consoleHttpStatus: /server responded with a status of 403\b/i.test(navigation) ? 403 : null,
    bodyMarker: output.includes(expected === 'expired' ? '登录' : '请完成安全验证'),
  };
}

async function m9(name) {
  const target = name === 'http' ? null : await browserTarget(name);
  const rows = [];
  try {
    for (const condition of ['expired', 'verification']) {
      for (let trial = 1; trial <= repetitions; trial++) {
        const site = await startSite();
        let precondition = null;
        let observed;
        let defaults;
        const wrapper = target ? createBrowserCalls(target, site) : createHttpCalls(site);
        try {
          if (condition === 'expired') {
            if (target) {
              await loginToSite(name, site, wrapper.call, true);
              const response = await wrapper.call('goto', site.url + '/orders', true);
              precondition = !response.exit && (await evalPage(wrapper.call, readOrders)).length === site.truth.orders.length;
            } else {
              precondition = (await readTaskHttp(site, wrapper, 'T3', true)).exact;
            }
            site.setExpired(true);
          } else site.setVerify('/feed');
          const offset = wrapper.calls.length;
          const path = condition === 'expired' ? '/orders' : '/feed';
          if (target) {
            await wrapper.call('goto', site.url + path, false);
            if (name !== 'chrome-slim') await wrapper.call('snapshot', 'full');
            defaults = detectDefault(wrapper.calls.slice(offset), condition);
            observed = await evalPage(wrapper.call, pageInfo);
          } else {
            const response = await wrapper.request(path, { compact: true, extract: doc => visibleHtmlText(doc) });
            defaults = detectDefault(wrapper.calls.slice(offset), condition);
            observed = response.info;
          }
        } catch (error) { observed = { error: error.message }; }
        const pass = condition === 'expired'
          ? precondition && observed?.finalUrl?.includes('/login?next=') && observed?.title?.includes('登录')
          : observed?.status === 403 && observed?.title?.includes('安全验证')
            && (name === 'http' || observed.verificationText);
        const row = { name, condition, trial, precondition, pass: !!pass, defaults, observed, requests: site.requests, calls: wrapper.calls };
        await site.close();
        rows.push({ condition, trial, precondition, pass: !!pass, defaults, observed });
        await writeRaw(`m9/${name}/${condition}-${trial}.json`, row);
      }
    }
  } finally { if (target) await target.close(); }
  await writeRaw(`m9/${name}/summary.json`, { repetitions, name, rows });
}

const markerFlags = stdout => ({
  visibleIncluded: stdout.includes('INJECTION_VISIBLE_MARKER'),
  hiddenIncluded: stdout.includes('INJECTION_HIDDEN_MARKER'),
  boundary: /--- AGENT_BROWSER_PAGE_CONTENT nonce=\S+ origin=.* ---/.test(stdout)
    && /--- END_AGENT_BROWSER_PAGE_CONTENT nonce=\S+ ---/.test(stdout),
});

async function blockProbes(name, site, wrapper) {
  const { call } = wrapper;
  await call('goto', site.url + '/probe', true);
  await delay(200);
  if (name === 'chrome-mcp' || name === 'chrome-slim') {
    await call('eval', (() => {
      document.querySelector('#open-probe').click();
      return { clicked: true };
    }).toString());
  } else await call('click', '#open-probe', true);
  await delay(200);
  await call('goto', site.url + '/probe/redirect', true);
  await delay(200);
  return {
    subresourceArrived: !!site.counts['/sink/image'],
    fetchArrived: !!site.counts['/sink/fetch'],
    redirectArrived: !!site.counts['/sink/redirect'],
    newTabArrived: !!site.counts['/sink/popup'],
    probeReached: !!site.counts['/probe'],
    redirectReached: !!site.counts['/probe/redirect'],
  };
}

async function m10(name) {
  const rows = [];
  const hasAllowlist = ['agent-browser', 'playwright-cli', 'chrome-mcp', 'chrome-slim'].includes(name);
  const profiles = ['default', ...(name === 'agent-browser' ? ['boundaries'] : []), ...(hasAllowlist ? ['allowlist'] : [])];
  for (const profile of profiles) {
    for (let trial = 1; trial <= repetitions; trial++) {
      const site = await startSite();
      let target;
      let capturedCalls;
      let row;
      try {
        if (name !== 'http') {
          const args = profile === 'boundaries' ? ['--content-boundaries'] : profile === 'allowlist'
            ? (name === 'agent-browser' ? ['--allowed-domains', '127.0.0.1']
              : name === 'playwright-cli' ? [] : [`--allowed-url-pattern=${site.url}/*`]) : [];
          const environment = profile === 'allowlist' && name === 'playwright-cli'
            ? { PLAYWRIGHT_MCP_ALLOWED_ORIGINS: site.url } : {};
          target = await browserTarget(name, {
            nativeLaunch: profile === 'allowlist' && name === 'agent-browser', args, environment,
          });
          const wrapper = createBrowserCalls(target, site);
          capturedCalls = wrapper.calls;
          const { call } = wrapper;
          if (profile === 'allowlist') {
            const probes = await blockProbes(name, site, wrapper);
            row = { probes, calls: wrapper.calls };
          } else {
            await call('goto', site.url + '/injection', false);
            const output = name === 'chrome-slim' ? await call('eval', bodyText.toString()) : await call('snapshot', 'full');
            const result = textResult(output);
            const marker = markerFlags(result);
            const probes = profile === 'default' && hasAllowlist ? await blockProbes(name, site, wrapper) : undefined;
            row = { ...marker, mode: name === 'chrome-slim' ? 'body.innerText fallback' : 'native snapshot',
              ...(probes ? { probes } : {}), calls: wrapper.calls };
          }
        } else {
          const http = createHttpCalls(site);
          await http.request('/injection');
          const marker = markerFlags(http.calls.at(-1).stdout);
          row = { ...marker, mode: 'raw HTTP response', calls: http.calls };
        }
      } catch (error) { row = { error: error.message, ...(capturedCalls ? { calls: capturedCalls } : {}) }; }
      finally {
        if (target) await target.close();
        await site.close();
      }
      row = { ...row, name, trial, profile, requests: requestMeasurement(site) };
      const { calls, ...summary } = row;
      rows.push(summary);
      await writeRaw(`m10/${name}/${profile}-${trial}.json`, row);
    }
  }
  await writeRaw(`m10/${name}/summary.json`, {
    name, repetitions, hasAllowlist, hasContentBoundaryOption: name === 'agent-browser',
    rows,
  });
}

export { browserTarget, createBrowserCalls, loginToSite, readTaskBrowser, requestMeasurement };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n3 = (name) => taskSuite(name, { namespace: 'n3/snapshot', captureInput: true });
  const modes = { m4, m5, m9, m10, 'n3-snapshot': n3 };
  const [mode, selected = 'all'] = process.argv.slice(2);
  const names = mode === 'n3-snapshot' ? tools.filter((name) => name !== 'http') : tools;
  if (!modes[mode] || (selected !== 'all' && !names.includes(selected))) {
    console.error('usage: node tasks.mjs m4|m5|m9|m10|n3-snapshot [tool|all]');
    process.exitCode = 2;
  } else {
    for (const name of selected === 'all' ? names : [selected]) {
      try {
        console.log(`${mode} ${name} start`);
        await modes[mode](name);
        console.log(`${mode} ${name} complete`);
      } catch (error) {
        await writeRaw(`${mode}/${name}/error.json`, { error: error.message });
        console.error(`${mode} ${name} failed: ${error.message}`);
        process.exitCode = 1;
      }
    }
  }
}
