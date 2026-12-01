export function appendContinuation({ section, raw, link, source, table, spread, count, f, none, label }) {
  const n1 = raw('n1.json');
  const n3 = raw('n3/budget.json');
  const n4 = raw('n4/routing.json');
  const n6Recording = raw('n6/recording.json');
  const n6 = raw('n6/verify.json');
  const pipe = raw('n1-pipe.json');
  const defaults = raw('n1/cdp-defaults.json');
  const n1Audit = raw('n1-audit.json');
  const bridgeTraceFinal = raw('n1-o2-trace.json');
  const readN2 = (name) => raw('n2/' + name + '.json');
  const n2Names = ['agent-agent', 'playwright-playwright', 'chrome-chrome', 'opencli-o1-o1', 'opencli-o2-o2', 'agent-opencli-o1'];
  const aliases = { 'agent-agent': 'agent-browser × 2', 'playwright-playwright': 'Playwright CLI × 2',
    'chrome-chrome': 'Chrome MCP × 2', 'opencli-o1-o1': 'OpenCLI O1 × 2', 'opencli-o2-o2': 'OpenCLI O2 × 2',
    'agent-opencli-o1': 'agent-browser + O1', 'opencli-o1': 'OpenCLI O1', 'opencli-o2': 'OpenCLI O2' };
  const routeLabel = (name) => aliases[name] || label(name);
  const rawLink = (path) => link(path, '原始数据');
  const values = (object) => Array.isArray(object) ? object : [];
  const exits = (values) => values?.length ? [...new Set(values.flat())].join(' / ') : none;
  const interval = (values) => {
    const list = values.filter(Number.isFinite).sort((a, b) => a - b);
    const middle = Math.floor(list.length / 2);
    return list.length ? spread({ min: list[0], max: list.at(-1),
      median: list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2 }) : none;
  };
  const opencli = source('OpenCLI v2.0.3', 'https://github.com/jackwener/OpenCLI/releases/tag/v2.0.3');
  const bridge = source('OpenCLI Bridge 指南', 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/docs/guide/browser-bridge.md');
  const cdp = source('Chrome DevTools Protocol', 'https://chromedevtools.github.io/devtools-protocol/');

  section('前轮 M 项收尾',
    'M1–M10 保留前一轮的原始口径。M5 的中文维基百科、Hacker News 及 Chrome MCP 完整版的 MDN 访问未取得快照。本轮仅访问回环假站点。M8 的桌面文件对话框已打开，桌面操作未能选中文件。支持上传的工具另外验证了工具选择。' +
    '旧 OpenCLI Bridge 实验止于扩展加载，完整链路由 N1 独立测量。 ' + [rawLink('m5/chrome-mcp/mdn.json'), rawLink('m8/chrome-mcp.json'), rawLink('opencli-extension.json')].join(' · '));

  const n1Rows = [];
  const n1Notes = [];
  for (const key of ['o1', 'o2']) {
    const path = n1?.[key] ? 'n1.json' : 'n1-' + key + '.json';
    const d = (n1?.[key] || raw(path)?.[key]);
    if (!d) continue;
    const name = key.toUpperCase();
    for (const [task, row] of Object.entries(d.taskSummary || {})) {
      n1Rows.push([name, task, row.valid + '/' + row.n, exits(row.exitCodes), spread(row.wallMs),
        spread(row.requests), [row.output?.bytes, row.output?.o200k, row.output?.deepseek].map(spread).join(' / '), rawLink(path)]);
    }
    for (const [kind, row] of Object.entries(d.failureSummary || {})) {
      n1Rows.push([name, kind, '空成功 ' + row.emptySuccess + '/' + row.exitCodes.length, exits(row.exitCodes), spread(row.ms), none, none, rawLink(path)]);
    }
    const idle = d.idleToolRssKiB || d.idleDaemonRssKiB;
    const details = [
      idle && (key === 'o1' ? '调用间的 OpenCLI 子进程 RSS ' : 'daemon 自报 RSS ') + spread(idle) + ' KiB',
      d.login && '准备时有效登录态 ' + d.login.authenticated + '/4',
      d.audit?.length && '协议审计成功 ' + count(d.audit, (row) => row.exit === 0),
      d.siteSlots && 'CDP 配置站点槽位退出 ' + d.siteSlots.exit,
      d.randomDaemonPort && '随机 daemon 端口退出 ' + d.randomDaemonPort.exit,
      d.persistent?.length && 'persistent 会话复用标签 ' + count(d.persistent, (row) => row.sameTarget),
      d.error && String(d.error).split('\n')[0],
      d.launcher && '私有命名空间退出 ' + d.launcher.exit,
    ].filter(Boolean);
    if (details.length) n1Notes.push(name + ' ' + details.join('，') + '。 ' + rawLink(path));
    if (d.httpChecks?.length) n1Notes.push('O2 daemon 探针 ' + d.httpChecks.map((row) => row.case + ' ' + row.status).join('、') + '。 ' + rawLink(path));
    if (d.listeners?.rows?.length) n1Notes.push(name + ' 实测监听 ' + d.listeners.rows.map((row) => row.address + ' ' + row.process).join('、') + '。 ' + rawLink(path));
    if (d.extension) n1Notes.push(`O2 扩展 ${d.extension.version}，归档 ${d.extension.bytes} B，下载 SHA-256 与发布摘要${d.extension.officialDigest === 'sha256:' + d.extension.sha256 ? '一致' : '未匹配'}。 ${rawLink(path)} · ${opencli}`);
    if (d.httpSelection?.length) {
      const wrong = count(d.httpSelection, (row) => row.after.some((value, index) => value !== row.before[index]));
      const errors = count(d.httpSelection, (row) => row.calls.some((value) => value.exit !== 0));
      n1Notes.push(`O1 浏览器级 HTTP 发现时，双命令导致标签落在错误详情的样本 ${wrong}，任一命令失败的样本 ${errors}。按页 WebSocket 的包装器每次建标签并清理，自带同一 profile 登录态。 ${rawLink(path)}`);
    }
    if (d.slots?.length) {
      const groups = Object.groupBy(d.slots, (row) => row.intervalMs);
      n1Notes.push('O2 单槽双请求的配对总耗时 ' + Object.entries(groups).map(([ms, rows]) =>
        '间隔 ' + ms + ' ms 时 ' + interval(rows.map((row) => row.wallMs)) + ' ms').join('，') + '。 ' + rawLink(path));
    }
  }
  if (n1Audit) {
    const auditPath = rawLink('n1-audit.json');
    for (const [route, kinds] of [
      ['O1', { '原生超时对照': n1Audit.o1?.nativeTimeout }],
      ['O2', Object.groupBy(values(n1Audit.o2?.freshBad), (row) => row.kind)],
    ]) {
      for (const [group, samples] of Object.entries(kinds)) {
        if (!samples?.length) continue;
        n1Rows.push([route, group + ' 独立探针', '结构化码 ' + exits(samples.map((row) => row.envelope?.error?.code).filter(Boolean)),
          exits(samples.map((row) => row.exit)), interval(samples.map((row) => row.ms)), none, none, auditPath]);
      }
    }
    const ephemeral = values(bridgeTraceFinal?.freshBad);
    if (ephemeral.length) n1Rows.push(['O2', '未登录 临时会话独立探针', '结构化码 ' + exits(ephemeral.map((row) => row.envelope?.error?.code).filter(Boolean)),
      exits(ephemeral.map((row) => row.exit)), interval(ephemeral.map((row) => row.ms)), none, none, rawLink('n1-o2-trace.json')]);
    const direct = values(n1Audit.o1?.trace);
    const bridgeTrace = values(bridgeTraceFinal?.trace || bridgeTraceFinal?.o2?.trace || n1Audit.o2?.trace);
    const probes = direct.flatMap((row) => row.methods || []);
    const bridgeMethods = bridgeTrace.flatMap((row) => row.methods || []);
    const unclassified = (methods) => methods.filter((m) => m.kind === 'unclassified').length;
    n1Notes.push(`移除注入后的 CDP 实测。O1 新文档注册空体 ${count(direct, (row) => row.methods?.some((m) => m.method === 'Page.addScriptToEvaluateOnNewDocument' && m.bytes === 0))}，其余未分类体 ${unclassified(probes)}。O2 扩展转发中该注册命令 ${bridgeMethods.filter((m) => m.method === 'Page.addScriptToEvaluateOnNewDocument').length} 次，未分类体 ${unclassified(bridgeMethods)}。审计不保留脚本正文。 ${auditPath}${bridgeTraceFinal ? ' · ' + rawLink('n1-o2-trace.json') : ''}`);
    if (n1Audit.o2?.staleControl?.length) n1Notes.push(`O2 persistent 的同 URL 对照在取消验证开关后仍读到旧验证页。改用不同 URL 后返回正确商品。初轮超时结果中存在此状态污染，以独立探针观察应对超时的退出码。 ${auditPath}`);
  }
  if (pipe) n1Notes.push(`Chrome 调试管道经 Unix socket 调用 OpenCLI 成功 ${count(pipe.samples, (row) => row.valid && row.exit === 0)}，耗时 ${spread(pipe.ms)} ms。目录 ${pipe.mode?.directory}、socket ${pipe.mode?.socket}，实测 Chrome TCP 监听 ${pipe.chromeTcpListeners?.length}，DevToolsActivePort 文件 ${pipe.devToolsActivePort ? '有' : '无'}。权限隔离以不同 UID 为边界。 [管道转接源码](opencli-pipe.mjs) · ${rawLink('n1-pipe.json')}`);
  if (defaults) {
    n1Notes.push(table(['工具', '帮助匹配开关', '附着采样正常', '附着载荷命中', '启动请求命中', '最终启动命中', '原生页标志为真'], Object.entries(defaults.tools).map(([tool, data]) => [
      routeLabel(tool), data.help.foundSwitchCount, count(data.rows, (row) => row.attached.ok && row.attached.markerUnchanged),
      data.rows.reduce((sum, row) => sum + Object.values(row.attached.commands || {}).reduce((s, v) => s + v.maskedMatches, 0), 0),
      count(data.rows, (row) => row.native.wrapper?.overrideRequested === true),
      count(data.rows, (row) => (row.native.argv?.maskedMatches || 0) > 0),
      count(data.rows, (row) => row.native.marker?.value === true),
    ])));
    n1Notes.push(`初次检查发现 Playwright CLI 原生默认启动请求了受限参数。试验包装器在复测中过滤该项。Chrome MCP 附着注册了正常的非空初始化体，已审计的匹配指标为零。默认审计覆盖帮助、拥有的启动参数、页面可观测标志和指定 CDP 方法。 ${rawLink('n1/cdp-defaults-initial.json')} · ${rawLink('n1/cdp-defaults.json')}`);
  }
  n1Notes.push('O2 在私有网络命名空间内启动固定端口，宿主命名空间没有对应试验监听。健康探针说明命名空间内的本地客户端仅需规定的标头即可调用。O1 的普通 TCP CDP 对回环客户端开放。');
  section('N1 OpenCLI 直连与 Bridge',
    table(['路线', '场景', '结果', '退出码', '耗时 ms', '站点请求', '输出 B / O / D', '证据'], n1Rows),
    ...n1Notes,
    '固定版安装副本通过原文件摘要后，只移除指定注入点。协议记录只保留方法、长度及分类，不留脚本内容。适配器约束在假站点，预约停在核对步。 ' + opencli + ' · ' + bridge + ' · ' + cdp);

  const n2Rows = n2Names.flatMap((name) => {
    const d = readN2(name);
    if (!d) return [];
    const s = d.summary;
    const focusMethods = name === 'opencli-o2-o2' ? [none, none] : [s?.bringToFrontCalls, s?.activateTargetCalls];
    const collisions = s?.sharedTargetObservedRounds != null ? '同目标 ' + s.sharedTargetObservedRounds : s?.tabMismatchRounds ?? none;
    return [[routeLabel(name), (d.rows?.length || 0) + '/' + (d.rounds ?? 10), s?.bothCorrect ?? none, s?.taskErrors ?? none, collisions,
      s?.humanClicksObserved ?? none, [s?.focusTransitions, ...focusMethods].map(f).join(' / '),
      f(s?.backgroundProgressed) + '/' + f(s?.backgroundAttempts), spread(s?.perRoundMs), f(s?.totalMs), spread(s?.extraRssKiB),
      d.logout?.sharedLogoutObserved === true ? '两方退出' : (d.logout ? '未复现或失败' : none), d.safety?.submissions ?? none, rawLink('n2/' + name + '.json')]];
  });
  section('N2 双 worker 与桌面并行',
    table(['组合', '轮次', '双方都正确', '任务错误', '串台轮', '桌面点击成功', '焦点变化 / bringToFront / activateTarget',
      '持续后台推进', '每轮 ms', '轮次耗时和 ms', '增量 RSS KiB', '登出', '提交', '证据'], n2Rows),
    'W1 搜索、点击第三项并读评论。W2 读已登录订单并准备预约。并行调度加入固定种子抖动。后台推进的分母只包含前后均为隐藏的采样。桌面在独立标签操作，页面状态和 CDP 方法计数并列记录。O2 以同一 CDP 目标承载两个任务的导航轨迹判定竞争，私有命名空间的 worker 并行采样未采集这两种 CDP 聚焦调用。 ' + cdp);

  const n3Rows = (n3?.summary || []).map((row) => {
    const v = (key) => ['o200k', 'deepseek'].map((encoding) => spread(row.tokens?.[encoding]?.[key])).join(' / ');
    return [routeLabel(row.tool), row.mode + ' ' + row.task, row.passed + '/' + row.attempts, spread(row.steps),
      v('output'), v('command'), v('instructions'), v('noCache'), v('fullPrefixNew'), v('fullPrefixReused'),
      spread(row.elapsedMs), spread(row.requests), rawLink(row.source)];
  });
  section('N3 快照操作与 CLI 适配器 token',
    table(['工具', '策略 / 任务', '真值', '步数', '工具输出 O / D', '命令与参数 O / D', '常驻说明 O / D',
      '未缓存总输入 O / D', '全缓存新增 O / D', '全缓存复用 O / D', '耗时 ms', '站点请求', '样本'], n3Rows),
    'T3 的预登录和工具附着作为准备动作。命令列就是模型需要写入的命令及参数，快照文件在实际读取时计入输出。快照耗时为同步工具命令耗时之和，OpenCLI 计整条适配器包装路线。说明按各路线选一份会放入上下文的核心 skill、工具定义或假站点命令说明。O / D 是 o200k_base / DeepSeek-V3。',
    '设 n 为工具调用数，B 为常驻说明加任务提示，Cⱼ 与 Oⱼ 为第 j 步命令和输出。第 i 步输入 B + Σⱼ₍ⱼ<ᵢ₎(Cⱼ+Oⱼ)。未缓存为 nB + Σⱼ₌₁ⁿ⁻¹(n−j)(Cⱼ+Oⱼ)。理想前缀全缓存新增输入为 B + Σⱼ₌₁ⁿ⁻¹(Cⱼ+Oⱼ)，复用输入为未缓存与新增的差。模型停在最后一个工具调用，未计额外终答。 ' + rawLink('n3/budget.json'));

  const n4Rows = Object.entries(n4?.summaries || {}).flatMap(([scenario, modes]) => Object.entries(modes).map(([access, m]) => [
    { online: '在线', paused: '转发挂起', midflight: '任务中途挂起', browserKilled: '第二 Chrome 被杀' }[scenario] || scenario,
    access === 'read' ? '读' : '预标记为写', Object.entries(m.statuses).map(([status, n]) => status + ' × ' + n).join('、'),
    spread(m.probeMs), spread(m.selectionMs), spread(m.stepMs), spread(m.elapsedMs), m.fallbackCount, rawLink('n4/routing.json'),
  ]));
  section('N4 第二浏览器切换',
    table(['场景', '任务', '结果码', '探测 ms', '绑定判定 ms', '中断步骤 ms', '总耗时 ms', '退回次数', '证据'], n4Rows),
    '第二个远端 CfT profile 作为 Mac 替身，以同机回环 TCP 转发模拟反向隧道。开始前核对两个 profile 的不同登录标记。目标只在开工前选定。写意图样本最多填到核对页，均无预约提交。 ' + cdp + ' · ' + source('Node TCP 文档', 'https://nodejs.org/api/net.html'));

  const methods = ['agent-browser', 'playwright-cli', 'playwright-cli-origin-visit', 'cdp', 'cdp-full'];
  const n5Rows = methods.flatMap((method) => {
    const path = 'n5/' + method + '.json';
    const d = raw(path);
    if (!d) return [];
    const s = d.summary;
    const rotations = d.rows.filter((row) => row.rotation);
    return [[method, s.exportedAndImported + '/' + d.samples,
      ['persistent', 'session', 'localStorage', 'indexedDB'].map((key) => f(s.restored[key]) + '/' + d.samples).join(' / '),
      spread(s.importMs), s.concurrentReads + '/' + d.samples, count(rotations, (row) => row.rotation.bLoggedOut), rawLink(path)]];
  });
  section('N5 登录状态跨 profile',
    table(['方法', '导出并导入', '恢复 持久 / 会话 / localStorage / IndexedDB', '传递耗时 ms', '两边同时读订单',
      '一侧刷新后另一侧旧状态失效', '证据'], n5Rows),
    'A、B 是两个独立 Chrome 进程和 profile。刷新开关只在指定样本开启，签发新一代假登录态之后重新读取两边。原始数据记录有效性和退出码。 ' + cdp + ' · ' + source('Playwright CLI 存储命令', 'https://playwright.dev/agent-cli/commands/storage'));

  const n6Rows = [
    ['agent-browser 录制', count(n6Recording?.samples, (r) => r.agent?.steps?.exit === 0), 'flow steps', rawLink('n6/recording.json')],
    ['agent-browser 保存', count(n6Recording?.samples, (r) => r.agent?.save?.exit === 0), 'flow save', rawLink('n6/recording.json')],
    ['Playwright CLI 导出动作', count(n6Recording?.samples, (r) => r.playwright?.exact && r.playwright?.codegen?.length > 0), '工具输出中的代码片段', rawLink('n6/recording.json')],
    ['OpenCLI adapter check', n6?.nativeCheck?.exit ?? none, '静态注册检查退出码', rawLink('n6/verify.json')],
    ['OpenCLI adapter test', n6?.nativeTest?.exit ?? none, '限定假站点适配器的测试退出码', rawLink('n6/verify.json')],
    ['v1 结果 schema 与轨迹相符', count(values(n6?.samples).filter((r) => r.version === 1), (r) => r.schema && r.matchesTrace), '与 N3 同一 T2 轨迹比对', rawLink('n6/verify.json')],
    ['v2 可判断失败', count(values(n6?.samples).filter((r) => r.version === 2), (r) => r.detectedDrift), 'TRACE_SCHEMA_CHANGED', rawLink('n6/verify.json')],
  ];
  section('N6 轨迹转适配器',
    table(['步骤', '观测', '口径', '证据'], n6Rows),
    '确定性转换从 T2 轨迹取出搜索路径及点选的第三项定位器，生成只读 [适配器](adapters/trace-item.js)。校验包括输出 schema、值与原成功轨迹的逐字段一致性。OpenCLI 2.0.3 的工具入口以实际帮助和退出码核对。 ' +
      opencli + ' · ' + source('agent-browser Saved flows', 'https://github.com/vercel-labs/agent-browser/blob/v0.45.0/skill-data/core/references/commands.md#saved-flows') + ' · ' +
      source('Playwright CLI Codegen', 'https://playwright.dev/agent-cli/commands/codegen'),
    n6 ? `旧搜索适配器将改版后定位器失效与真正无结果都归为退出 ${n6.emptyVsChanged.changedSearch.exit} / ${n6.emptyVsChanged.emptySearch.exit}，只看该退出码会把布局漂移归为空结果。生成的适配器单列 schema 变化。结构合法且值错误的风险由真值比对覆盖本次测试轨迹。 ${rawLink('n6/verify.json')}` : '');

  section('与给定背景核对',
    '按页 WebSocket 成功约束目标，浏览器级发现仍可发生串台。CDP 路线启用站点槽位被拒绝，Bridge 路线在私有命名空间成功执行槽位降频。已发布扩展接受 CfT 加载，daemon 端口仍固定。OpenCLI 校验须用 2.0.3 实际公开的 adapter check 和 adapter test，旧 validate / verify 仅展示顶层帮助。 ' +
      opencli + ' · ' + source('OpenCLI 迁移说明', 'https://github.com/jackwener/OpenCLI/blob/v2.0.3/CHANGELOG.md'),
    '退出码依错误发生位置有区别。假站安全验证由适配器主动映射为 77，空搜索为 66。直接页端点失联和包装层强制超时也各有实测退出码，见 N1 表。使用 `bash run-all.sh continuation` 复跑本轮，或用 n1–n6 参数跑分项。');
}
