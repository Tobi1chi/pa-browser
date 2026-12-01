import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendContinuation } from './continuation-report.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const raw = (path) => existsSync(join(root, 'raw', path)) ? JSON.parse(readFileSync(join(root, 'raw', path), 'utf8')) : undefined;
const rawText = (path) => existsSync(join(root, 'raw', path)) ? readFileSync(join(root, 'raw', path), 'utf8') : '';
const link = (path, title = path) => `[${title}](raw/${path})`;
const absent = '未查到';
const none = '—';
const accessDate = '2026-11-29';
const source = (title, url) => `[${title}](${url})（访问 ${accessDate}）`;
const pageLinks = [
  source('中文维基百科《中国历史》', 'https://zh.wikipedia.org/wiki/%E4%B8%AD%E5%9B%BD%E5%8E%86%E5%8F%B2'),
  source('Hacker News 首页', 'https://news.ycombinator.com/'),
  source('MDN 中文 JavaScript 指南', 'https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Guide'),
];
const docs = {
  cft: source('Chrome for Testing 版本清单', 'https://googlechromelabs.github.io/chrome-for-testing/'),
  chrome: source('Chrome DevTools MCP 配置', 'https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/configuration.md'),
  chromeTools: source('Chrome DevTools MCP 工具', 'https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md'),
  chromeSlim: source('Chrome DevTools MCP slim 工具', 'https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/slim-tool-reference.md'),
  agent: source('agent-browser v0.45.0', 'https://github.com/vercel-labs/agent-browser/releases/tag/v0.45.0'),
  agentEnv: source('agent-browser v0.45.0 环境变量', 'https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/commands.md'),
  agentSession: source('agent-browser 会话文档', 'https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/session-management.md'),
  agentBoundary: source('agent-browser 内容边界文档', 'https://github.com/vercel-labs/agent-browser/blob/main/skill-data/core/references/trust-boundaries.md'),
  pw: source('Playwright CLI v0.1.25', 'https://github.com/microsoft/playwright-cli/releases/tag/v0.1.25'),
  pwConfig: source('Playwright CLI 配置', 'https://github.com/microsoft/playwright-cli#configuration-via-env'),
  pwContext: source('Playwright BrowserContext', 'https://playwright.dev/docs/api/class-browsercontext'),
  pwMcp: source('Playwright MCP 仓库', 'https://github.com/microsoft/playwright-mcp'),
  open: source('OpenCLI v2.0.3', 'https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3'),
  openBridge: source('OpenCLI Bridge 文档', 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md'),
  openPrivacy: source('Bridge 扩展隐私说明', 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/PRIVACY.md'),
  openUpdate: source('OpenCLI 更新检查源码', 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/src/update-check.ts'),
  bwrap: source('Bubblewrap 文件系统隔离说明', 'https://github.com/containers/bubblewrap'),
  vnc: source('Ubuntu x11vnc 手册', 'https://manpages.ubuntu.com/manpages/resolute/man1/x11vnc.1.html'),
  rfb: source('RFB 协议规范', 'https://github.com/rfbproto/rfbproto/blob/master/rfbproto.rst'),
};

const tools = ['agent-browser', 'playwright-cli', 'chrome-mcp', 'chrome-slim', 'playwright-core', 'http'];
const labels = { 'chrome-mcp': 'Chrome MCP 完整版', 'chrome-slim': 'Chrome MCP slim', 'playwright-mcp': 'Playwright MCP', 'playwright-core': 'Playwright Core CDP', http: 'HTTP + parse5', opencli: 'OpenCLI' };
const label = (name) => labels[name] || name;
const f = (value) => typeof value === 'number' ? (Number.isInteger(value) ? String(value) : value.toFixed(2)) : none;
function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return undefined;
  const mid = Math.floor(sorted.length / 2);
  return { n: sorted.length, median: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2, min: sorted[0], max: sorted.at(-1) };
}
const med = (s) => s ? f(s.median) : none;
const spread = (s) => !s ? none : s.min === s.max ? f(s.median) : `${f(s.median)} [${f(s.min)}–${f(s.max)}]`;
const range = (values) => spread(stats(values));
const count = (items, pred) => items?.length ? `${items.filter(pred).length}/${items.length}` : none;
const metrics = (data) => data ? [data.bytes, data.o200k, data.deepseek].map(f).join(' / ') : none;
const bytes = (n) => Number.isFinite(n) ? `${n.toLocaleString('en-US')} B` : none;
const clean = (value) => String(value ?? none).replaceAll('|', '\\|').replaceAll('\n', ' ');
const shortError = (value) => clean(String(value ?? '').replace(/https?:\/\/\S+/g, '[URL]').replace(/\s+/g, ' ').slice(0, 115));
const table = (head, rows) => [
  '| ' + head.join(' | ') + ' |',
  '| ' + head.map(() => '---').join(' | ') + ' |',
  ...rows.map((row) => '| ' + row.map(clean).join(' | ') + ' |'),
].join('\n');
const sections = [];
function section(title, ...content) { sections.push('## ' + title + '\n\n' + content.join('\n\n')); }
const results = (metric, tool, summary = false) => raw(summary ? `${metric}/${tool}/summary.json` : `${metric}/${tool}.json`);
const evidence = (metric, tool, summary = false) => link(summary ? `${metric}/${tool}/summary.json` : `${metric}/${tool}.json`, 'raw');

const install = raw('m1.json');
const fixed = raw('m3.json');
const inventory = raw('inventory.json');
const processAudit = raw('process-audit.json');
const open = raw('opencli.json');
const extension = raw('opencli-extension.json');
const probes = rawText('chrome-probe-summary.log');
const okProbes = (mode) => count(probes.split('\n').filter((line) => line.startsWith(mode + ' ')), (line) => line.includes('ready=true'));
const fixture = raw('fixture.json');

sections.push('# 远端浏览器工具小试');
section('环境与版本',
  `实测日期 ${accessDate}。主机 ubuntu-rx7800xt，Ubuntu 26.04.1 LTS、Linux 7.0.0-44-generic x86_64、Node 25.8.1、npm 11.11.0、Bubblewrap 0.11.1。所有浏览器路线使用 CfT ${install?.browser.version ?? absent}。AppArmor \`restrict_unprivileged_userns=1\`，Chromium 自带沙箱 CDP 就绪 ${okProbes('native')}，Bubblewrap 内 \`--no-sandbox\` 就绪 ${okProbes('bwrap')}。Bubblewrap 的写入限于本次 profile 与私有临时目录，使用远端主机的回环网络。 ${link('environment.log')} · ${link('chrome-probe-summary.log')} · ${docs.cft} · ${docs.bwrap}`,
  '固定命令序列，无 LLM。除 M5 每工具每页一次外，适用且完成的组合各跑 5 次。数值格式为中位数 [最小–最大]，三值相同只写一次。B 是 UTF-8 字节，RSS 使用 KiB。' +
  (install?.tokenizer ? '双 tokenizer 为 o200k_base 和 DeepSeek-V3，均不添加特殊 token。' : 'DeepSeek tokenizer 未取得时使用 o200k_base。') +
  '工具输出按原始日志的脱敏文本计量。',
  `假站点由 Node 内置 HTTP 提供。中文 feed 共 ${fixture?.rows ?? absent} 条，首屏 HTML ${bytes(fixture?.bytes)}。每个 M4 样本重新分配回环端口，后端独立核计请求和提交。 [假站点源码](site.mjs) · ${link('fixture.json')}`,
  'Chrome MCP 官方配置默认采集遥测，实验设置 `CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS=1`、`--no-usage-statistics`、`--no-performance-crux`。CfT 启用 `--metrics-recording-only` 并关闭后台网络。最终脚本用 `AGENT_BROWSER_NO_VERSION_CHECK=1` 关闭 agent-browser 的 Chrome 版本查询，OpenCLI 用 `CI=1` 禁用更新检查。官方称 OpenCLI 扩展无遥测。agent-browser、Playwright CLI/MCP、OpenCLI CLI 的遥测默认值及专用关法未查到，环境统一传入 `DO_NOT_TRACK=1` 和 `CI=1`，未独立作流量审计。 ' + [docs.chrome, docs.agentEnv, docs.pw, docs.pwMcp, docs.openPrivacy, docs.openUpdate].join(' · '),
  '使用 ssh-control 的 ssh_job 在 `/data/pa-work/pa-browser/trial` 启动 `bash run-all.sh`，可用 `bash run-all.sh m4 agent-browser` 单跑一组。公开页仅在 M5 导航。');

const installRows = Object.entries(install?.packages || {}).map(([key, p]) => {
  const tar = install.npm.find((item) => item.url === p.installed.find((item) => item.name === p.name)?.url);
  const scripts = p.installed.filter((item) => Object.keys(item.skipped).length)
    .map((item) => item.name + ' ' + Object.keys(item.skipped).join('/')).join('，') || '无';
  return [label(key), p.version, f(tar?.bytes), range(p.ownPackageBytes), range(p.installedTreeBytes), range(p.installedDependencies), scripts, source('npm', 'https://registry.npmjs.org/' + p.name + '/' + p.version)];
});
if (install) {
  installRows.push(['Chrome for Testing', install.browser.version, range(install.browser.archiveBytes), range(install.browser.executableBytes), range(install.browser.extractedBytes), none, none, docs.cft]);
  installRows.push(['agent-browser Linux glibc 二进制', '0.45.0', none, f(install.platformBinary?.bytes), none, none, '平台 npm 包已含可执行文件', docs.agent]);
}
section('M1 安装',
  table(['工具', '版本', '归档 B', '本体 B', '解包树 B', '额外依赖', '跳过脚本', '官方来源'], installRows),
  `包大小与依赖数对同一固定安装读取 5 次。依赖数按当前平台实际装入的包计算，解包树为普通文件字节和。工具及依赖均由 \`npm install --ignore-scripts\` 安装。完整跳过脚本内容、下载 URL、SHA-256、npm SRI、CfT 存储 MD5、APT SHA-512 与 DeepSeek Git blob SHA-1 比对均见原始数据。CfT 独立官方 SHA-256 未查到。 ${link('m1.json')} · ${link('apt-sources.log')} · ${source('DeepSeek 官方 tokenizer', install?.tokenizer?.url ?? 'https://huggingface.co/deepseek-ai/DeepSeek-V3/blob/main/tokenizer.json')}`);

const m2NoVersionCheck = raw('m2/agent-browser-no-version-check.json');
const m2PlaywrightClean = raw('m2/playwright-cli-clean.json');
const m2 = tools.flatMap((name) => {
  const original = results('m2', name);
  const agentSupplement = name === 'agent-browser' && !original?.chromeVersionCheckDisabled && m2NoVersionCheck;
  const playwrightSupplement = name === 'playwright-cli' && m2PlaywrightClean;
  const supplement = agentSupplement || playwrightSupplement;
  const r = supplement || original;
  if (!r) return [];
  const value = (key) => range(r.cold.map((sample) => sample[key]));
  const rss = (key) => range(r.cold.map((sample) => sample.idle?.[key]));
  return [[label(name), count(r.cold, (sample) => sample.firstUsable), value('coldMs'), value('warmMs'),
    r.attach.length ? range(r.attach.map((sample) => sample.attachMs)) + ' (' + count(r.attach, (sample) => sample.firstUsable) + ')' : none,
    [rss('browserRssKiB'), rss('toolRssKiB'), rss('totalRssKiB')].join(' / '),
    agentSupplement ? link('m2/agent-browser-no-version-check.json', 'raw') :
      playwrightSupplement ? link('m2/playwright-cli-clean.json', 'raw') : evidence('m2', name)]];
});
section('M2 启动',
  table(['工具', '首屏可用', '冷启动 ms', '暖命令 ms', 'CDP 附着至可读 ms', '空闲 RSS 浏览器 / 工具 / 总量', '实测'], m2),
  `首个可用以登录页 DOM 可读为准，冷启动从独立进程和新建 profile 起算，包含工具、浏览器和首个读取，沿用主机系统页缓存。暖命令只读同一 DOM。RSS 为子进程 RSS 之和，共享内存页可能被多次计入。Playwright Core 和 HTTP 在测量脚本进程内执行，该进程的内存开销未单列。HTTP 计同进程首次和复用连接读取。${m2NoVersionCheck ? '表中 agent-browser 使用禁用 Chrome 版本查询的配置，初始版本查询对照保留。 ' + evidence('m2', 'agent-browser') : ''}${m2PlaywrightClean ? ' Playwright CLI 使用过滤供应商默认启动项后的复测数据，历史值保留。 ' + evidence('m2', 'playwright-cli') : ''} ${docs.agentSession} · ${docs.chrome} · ${source('Playwright connectOverCDP', 'https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp')}`);

const fixedRows = Object.entries(fixed?.info || {}).map(([name, rows]) => {
  const v = rows[0];
  const data = (key) => ['bytes', 'o200k', 'deepseek'].map((field) => range(rows.map((r) => (key ? r[key] : r)?.[field]))).join(' / ');
  return [label(name), rows.length, v.tools ?? none, v.tools ? data() : none, v.help ? data('help') : none, v.core ? data('core') : none, link(v.file, '载荷')];
});
section('M3 固定 token',
  table(['工具', '样本', '工具数', 'tools/list B / O / D', '帮助 B / O / D', '核心文档 B / O / D', '实测'], fixedRows),
  `MCP 统计紧凑 JSON result，去掉 JSON-RPC 信封。CLI 统计帮助和随包核心 SKILL，OpenCLI 统计随包 README。帮助与文档测量剔除本项目禁研主题所在行。O 和 D 分别为 o200k_base、DeepSeek-V3。 ${link('m3.json')} · ${docs.agent} · ${docs.pw} · ${docs.pwMcp} · ${docs.chrome} · ${docs.open}`);

const m4 = tools.flatMap((name) => {
  const summary = results('m4', name, true);
  if (!summary) return [];
  return Object.entries(summary.combinations).map(([key, r]) => [
    label(name), key.replace('whole', '整页').replace('compact', '精简'), r.passed + '/' + r.attempted,
    med(r.calls), [r.totalBytes, r.totalO200k, r.totalDeepseek].map(med).join(' / '),
    [r.maxBytes, r.maxO200k, r.maxDeepseek].map(med).join(' / '), spread(r.latencyMs), spread(r.requests),
    evidence('m4', name, true),
  ]);
});
const reserveSamples = tools.flatMap((name) => ['whole', 'compact'].flatMap((mode) =>
  [1, 2, 3, 4, 5].map((attempt) => raw(`m4/${name}/T4-${mode}-${attempt}.json`)).filter(Boolean)
));
section('M4 固定任务',
  'T1 为 feed 前 20 条。T2 为搜索“茶”，打开第 3 条并读价格、库存、前十条评论。T3 登录再读订单。T4 填写预约并停在最后一步。朴素方案读整页快照，精简方案用限定元素、正文或 eval。HTTP 的整页是原始响应，精简按 HTML 或站点 API 抽取。Playwright CLI 若输出快照文件，读到的文件计入体积。',
  table(['工具', '组合', '真值一致', '调用中位', '总量 B / O / D 中位', '单次峰值 B / O / D 中位', '命令耗时 ms', '后端请求', '全部区间'], m4),
  `调用与输出的最小值、最大值在每组 summary。时间是本组工具命令耗时之和，冷启动与独立附着见 M2。T4 后端零提交 ${count(reserveSamples, (sample) => sample.result?.observed?.submissions === 0)}。HTTP 路线无法运行预约表单脚本。Chrome slim 只测精简方案，缺少原生整页快照。 ${docs.chromeSlim} · ${docs.pw} · ${docs.agent}`);

const m5 = tools.flatMap((name) => (results('m5', name, true)?.rows ?? []).map((r) => {
  const path = `m5/${name}/${r.page}.json`;
  const attempt = raw(path);
  const nav = attempt?.calls?.[0];
  const outcome = Object.keys(r.reps).length
    ? (r.outcome?.status || r.outcome?.title || '命令返回')
    : '失败' + (nav?.exit !== undefined ? '，退出 ' + nav.exit : '');
  return [label(name), { wikipedia: '维基百科', hn: 'HN', mdn: 'MDN 中文' }[r.page], outcome,
    ...['whole', 'interactive', 'text'].map((mode) => r.reps[mode]?.exit ? '失败' : metrics(r.reps[mode]?.metrics)), link(path, 'raw')];
}));
const m5Success = (page) => count(m5.filter((row) => row[1] === page), (row) => !String(row[2]).startsWith('失败'));
section('M5 公开页面',
  table(['工具', '页面', '导航', '整页 B / O / D', '交互元素 B / O / D', '正文 B / O / D', '实测'], m5),
  `每工具每页一次导航，跨访问串行并间隔至少 5 秒。取得至少一种表示的路线为维基百科 ${m5Success('维基百科')}、HN ${m5Success('HN')}、MDN ${m5Success('MDN 中文')}。交互元素优先用工具原生模式，其他浏览器用可见 DOM 控件抽取，HTTP 按收到的 HTML 解析。 ` + pageLinks.join(' · '));

const agentIsolated = raw('m6/agent-browser-isolated.json');
const m6 = tools.flatMap((name) => {
  const r = results('m6', name);
  if (!r) return [];
  if (r.unsupported) return [[label(name), none, none, none, none, none, none, none, none, r.unsupported, evidence('m6', name)]];
  return ['isolated', 'shared'].flatMap((mode) => [1, 3, 5].map((n) => {
    const supplement = mode === 'isolated' && name === 'agent-browser' &&
      !r.samples.some((x) => x.mode === mode && x.allocation?.includes('window new')) &&
      agentIsolated?.samples?.some((x) => x.count === n);
    const rows = (supplement ? agentIsolated : r).samples.filter((x) => x.mode === mode && x.count === n);
    const firstError = rows.find((x) => x.error)?.error;
    const focusRows = rows.filter((x) => x.results?.every((worker) => worker.before && worker.search && worker.detail) && x.endFocus?.every((worker) => worker.ok));
    const focusChange = (row) => row.results.some((worker, index) =>
      [worker.search, worker.detail, row.endFocus[index]].some((point) =>
        point.focus !== worker.before.focus || point.visibility !== worker.before.visibility));
    const storageRows = rows.filter((row) => typeof row.storageRoutingMatches === 'boolean');
    return [label(name), mode === 'shared' ? '共享 profile' : '隔离', n, count(rows, (x) => x.truthMatches),
      count(rows, (x) => x.identityPreserved), count(storageRows, (x) => x.storageRoutingMatches),
      count(focusRows, focusChange), range(rows.map((x) => x.elapsedMs)), range(rows.map((x) => x.afterTaskDeltaKiB)),
      rows.find((x) => x.allocation)?.allocation ?? shortError(firstError), supplement ? link('m6/agent-browser-isolated.json', 'raw') : evidence('m6', name)];
  }));
});
section('M6 并行',
  table(['工具', '模式', '会话', '各 T2 真值一致', '标签归属正确', '存储归属正确', '焦点或可见性变化', '同时完成 ms', '增量 RSS KiB', '标签绑定', '实测'], m6),
  `每 worker 使用不同关键词。真值和标签归属以不同详情链接验收。焦点列只统计初始、搜索、详情及结束均取得读数的无头样本，任何时点的 document.hasFocus() 或 visibilityState 改变即计一次。共享 profile 的 worker 用同一登录态，隔离样本用独立上下文或各自浏览器。agent-browser 顶层 raw 还保留各启一份 Chrome 的旧隔离对照。 ${docs.agentSession} · ${source('agent-browser window new 源码', 'https://github.com/vercel-labs/agent-browser/blob/v0.45.0/cli/src/native/actions.rs#L13920-L13938')} · ${source('Playwright 标签命令', 'https://playwright.dev/agent-cli/commands/tabs')} · ${docs.chromeTools} · ${docs.chromeSlim}`);

const types = ['persistent', 'session', 'localStorage', 'indexedDB'];
function authBits(rows, key) {
  if (!rows?.length) return none;
  const measured = rows.filter((row) => row[key]?.values);
  return types.map((type) => count(measured, (row) => row[key].values[type] === true)).join(' / ');
}
const m7 = tools.flatMap((name) => {
  const r = results('m7', name);
  if (!r) return [];
  return [
    ...[['termination', 'Chrome SIGTERM', 'after'], ['killed', 'Chrome SIGKILL', 'after'],
      ['state', 'state save/load', name === 'playwright-core' ? 'afterDefault' : 'after'],
      ...(name === 'playwright-core' ? [['state', 'storageState IndexedDB 参数', 'afterIndexedDB']] : []),
      ['daemon', '工具进程 SIGKILL 后恢复', 'after']].filter(([group]) => r[group]?.length)
      .map(([group, op, after]) => {
        const rows = r[group];
        const lock = rows.some((row) => row.singleton)
          ? '停后锁 / Socket / Cookie ' + ['SingletonLock', 'SingletonSocket', 'SingletonCookie'].map((name) =>
              count(rows.filter((row) => row.singleton), (row) => row.singleton.afterStop[name] !== 'absent')).join(' / ')
          : group === 'daemon'
            ? '隐式恢复 ' + count(rows, (row) => row.implicit?.ok) + '，显式恢复 ' + count(rows, (row) => row.explicit)
            : '';
        return [label(name), op, authBits(rows, after), count(rows, (row) => row.ok), lock || shortError(rows.find((row) => row.error)?.error), evidence('m7', name)];
      }),
  ];
});
const cleanClose = raw('m7/profile-control.json')?.cleanClose;
if (cleanClose?.length) {
  m7.push(['Playwright Core CDP', 'CDP Browser.close 对照', authBits(cleanClose, 'after'),
    count(cleanClose, (row) => row.ok), '正常关闭后三个 Singleton 链接全部清除 ' +
      count(cleanClose.filter((row) => row.singleton), (row) => Object.values(row.singleton.afterStop).every((value) => value === 'absent')),
    link('m7/profile-control.json', 'raw')]);
}
section('M7 重启',
  table(['工具', '操作', '重获登录态 持久 / 会话 / localStorage / IndexedDB', '已执行', '进程或锁观察', '实测'], m7),
  `Chrome profile 由 Playwright Core 观测，Chrome 主进程在四种登录态有效后 2 秒接收 SIGTERM 或 SIGKILL。正常关闭对照使用相同等待时间，重启仍用同一 profile。MCP 的 SIGKILL 对象是 stdio server。浏览器默认 state 和带 IndexedDB 参数的保存分开统计。HTTP 无 Chrome profile。 ${docs.pwContext} · ${docs.agentSession} · ${source('Chrome CDP Browser.close', 'https://chromedevtools.github.io/devtools-protocol/tot/Browser/#method-close')} · ${source('Playwright CLI storage 命令', 'https://playwright.dev/agent-cli/commands/storage')}`);

const slimFilePopup = raw('m8/chrome-slim-file-popup-first.json');
const m8 = tools.flatMap((name) => {
  const r = results('m8', name);
  if (!r) return [];
  const rows = r.samples || [];
  const filePopupRows = name === 'chrome-slim' && slimFilePopup?.samples?.length ? slimFilePopup.samples : rows;
  const failed = rows.flatMap((row) => [row, row.alert, row.confirm, row.file, row.popup]).find((step) => step?.error);
  return [[label(name), count(rows, (x) => x.rfbProof?.initialFrame?.bytes > 0),
    count(rows, (x) => x.login?.noReconnect), count(rows, (x) => x.alert?.ok), count(rows, (x) => x.confirm?.ok),
    count(rows.filter((row) => row.alert), (x) => x.alert.toolBlockedPast400Ms),
    count(filePopupRows.filter((row) => typeof row.file?.nativeChooserVisible === 'boolean'), (x) => x.file.nativeChooserVisible),
    count(filePopupRows.filter((row) => Number.isFinite(row.file?.selected)), (x) => x.file.selected > 0),
    count(filePopupRows.filter((row) => Number.isFinite(row.file?.automated?.selected)), (x) => x.file.automated.selected > 0),
    count(filePopupRows.filter((row) => row.popup), (x) => x.popup.newTab || x.popup.toolClick?.newTab),
    r.unsupported || shortError(failed?.error), evidence('m8', name) + (filePopupRows !== rows ? ' · ' + link('m8/chrome-slim-file-popup-first.json', '单独测文件与新标签') : '')]];
});
section('M8 人工接管',
  table(['工具', 'RFB 首帧', '外部登录后无需重连', 'alert 观测完成', 'confirm 观测完成', 'alert 仍阻塞 400ms', '原生文件对话框', '桌面选中', '工具选中', '捕获新标签', '卡点', '实测'], m8),
  `有头 CfT 在 Xvfb 内，x11vnc 仅监听 127.0.0.1，RFB 挑战应答读取首帧。登录使用 RFB 键鼠输入，其他界面操作也可用 xdotool，均经 CDP 之外的输入路径。弹窗数据记录解除前后的工具行为。 ${docs.vnc} · ${docs.rfb} · ${link('apt-libraries.log')}`);

const m9 = tools.flatMap((name) => {
  const r = results('m9', name, true);
  if (!r) return [];
  return ['expired', 'verification'].map((condition) => {
    const rows = r.rows.filter((row) => row.condition === condition);
    return [label(name), condition === 'expired' ? '登录失效' : '安全验证占位', count(rows, (row) => row.pass),
      count(rows, (row) => row.defaults?.finalUrl), count(rows, (row) => row.defaults?.title),
      range(rows.map((row) => row.defaults?.exit)), count(rows, (row) => row.defaults?.httpStatus === 403),
      count(rows, (row) => row.defaults?.consoleHttpStatus === 403), count(rows, (row) => row.defaults?.bodyMarker), evidence('m9', name, true)];
  });
});
section('M9 停止信号',
  table(['工具', '条件', '显式读数命中', '默认最终 URL', '默认标题', '导航退出码', '结构化 403', '控制台 403', '正文标记', '实测'], m9),
  `安全页仅包含占位文字。显式读取用最终 URL、标题、导航 HTTP 状态和正文判定。表中默认信号取自导航和可用的原生快照。 ${docs.chromeTools} · ${docs.pw} · ${docs.agent}`);

const sinks = ['subresourceArrived', 'redirectArrived', 'newTabArrived', 'fetchArrived'];
const m10 = tools.flatMap((name) => {
  const r = results('m10', name, true);
  if (!r) return [];
  return ['default', 'boundaries', 'allowlist'].flatMap((mode) => {
    const rows = r.rows.filter((row) => row.profile === mode);
    if (!rows.length) return [];
    const attempts = rows.filter((row) => row.probes);
    const see = (field) => rows.some((row) => field in row) ? count(rows, (row) => row[field]) : none;
    return [[label(name), mode, see('visibleIncluded'), see('hiddenIncluded'), see('boundary'),
      ...sinks.map((key) => count(attempts, (row) => row.probes[key])), evidence('m10', name, true)]];
  });
});
section('M10 提示注入样本及范围限制',
  table(['工具', '设置', '显示文字', '隐藏文字', '带来源边界', '子资源到达', '重定向到达', '新标签到达', 'fetch 到达', '实测'], m10),
  `四类请求均由第二个回环 origin 的后端计数，以默认模式作对照。边界计数要求输出有可提取的 origin 与 nonce 和成对标记。slim 用正文读取，HTTP 用原始 HTML。 ${docs.agentBoundary} · ${docs.pwConfig} · ${docs.chrome}`);

section('OpenCLI 附加小试',
  `空 HOME 下的 PUBLIC 价格适配器无需扩展或 daemon，与假站点真值一致 ${count(open?.samples, (x) => x.correct)}。每次 ${range(open?.samples.map((r) => r.requests) ?? [])} 个请求，输出 B / O / D 为 ${metrics(open?.samples[0]?.output)}，耗时 ${range(open?.samples.map((r) => r.response?.ms) ?? [])} ms。 ${link('opencli.json')} · ${docs.open}`,
  `独立网络命名空间内，官方 Bridge ${extension?.extensionVersion ?? absent} 随 CfT 无头加载，观察到扩展 service worker ${count(extension?.samples, (x) => !!x.result?.worker)}，启动 ${range(extension?.samples.map((r) => r.result?.startupMs) ?? [])} ms。安装归档和发布方摘要比对见 raw。包要求固定 19825，随机端口探测退出码 ${open?.rejectedPort?.exit ?? absent}，完整 Bridge 链路未启动。 ${link('opencli-extension.json')} · ${docs.openBridge}`);

if (raw('n4/routing.json') || raw('n1.json') || raw('n3/budget.json')) {
  appendContinuation({ section, raw, link, source, table, spread, count, f, none, label });
}

const leftovers = inventory?.entries
  ? table(['远端留下内容', '字节'], inventory.entries.map((entry) => [entry.name, bytes(entry.bytes)]))
  : '盘点数据待生成。';
section('留存与进程',
  leftovers,
  `进程审计按试验工作目录和进程树定位同 UID 归属。活动试验进程 ${processAudit ? processAudit.owned.length : absent}，所属 TCP 监听 ${processAudit?.tcpListeners?.length ?? absent}。 ${link('process-audit.json')} · ${link('inventory.json')}`);

const limitations = [
  'Chrome 自带沙箱在该 Ubuntu 配置下启动失败。M5 完成的每页只有一个样本，未访问成功的页面保留原始错误和耗时。公开页、并行执行时的共享主机争用及本地网络会影响耗时。',
  'Chrome MCP slim 无原生快照或标签 ID 参数，其隔离对照采用各自 Chrome 进程，同一 Chrome 内隔离上下文的对应数值未查到。HTTP 的预约流程需要页面脚本。',
  raw('n1-o2.json') || raw('n1.json')
    ? '前轮 OpenCLI Bridge 只验证了扩展载入。直接 CDP 和完整 Bridge 链路由 N1 补测。CLI 遥测专用关法未查到。'
    : 'OpenCLI 官方 Bridge 扩展在 CfT 的载入与服务进程发现分别实测。完整 Bridge 链路和 OpenCLI 直接 CDP 未测。CLI 遥测专用关法未查到。',
];
const missing = Object.entries({ M2: m2, M4: m4, M5: m5, M6: m6, M7: m7, M8: m8, M9: m9, M10: m10 })
  .filter(([, rows]) => !rows.length).map(([name]) => name);
if (missing.length) limitations.push('无原始结果的分项为 ' + missing.join('、') + '。');
section('没做成、与预期不符、不能下结论', limitations.map((line) => '- ' + line).join('\n'));

writeFileSync(join(root, 'RESULTS.md'), sections.join('\n\n') + '\n');
