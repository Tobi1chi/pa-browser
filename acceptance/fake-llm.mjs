import { createServer } from 'node:http'; import { appendFileSync } from 'node:fs';
const [, , port, LOG, SITE] = process.argv; const text = c => typeof c === 'string' ? c : (c ?? []).map(b => b.text ?? '').join(''); const sleep = ms => new Promise(r => setTimeout(r, ms));
createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c; const body = JSON.parse(raw);
  const msgs = body.messages.map(m => ({ role: m.role, text: text(m.content), calls: (m.tool_calls ?? []).map(t => ({ n: t.function.name, a: JSON.parse(t.function.arguments || '{}') })) }));
  const sys = msgs.filter(m => m.role === 'system').map(m => m.text).join('\n'); const who = /AGENT-KEY:(\w+)/.exec(sys)?.[1] ?? '?';
  let s = msgs.length - 1; while (s > 0 && !(msgs[s].role === 'assistant' && msgs[s].calls.length === 0)) s--;
  const turn = msgs.slice(s + (msgs[s]?.role === 'assistant' ? 1 : 0)); const input = turn.filter(m => m.role === 'user').map(m => m.text).join('\n');
  const done = turn.flatMap(m => m.calls.map(c => c.n + (c.a.steps ? ':' + c.a.steps.map(x => x.on ?? x.do).join(',') : c.a.url ? ':' + c.a.url : c.a.type ? ':' + c.a.type + '>' + (c.a.to ?? '') : c.a.find ? ':' + c.a.find : '')));
  const results = turn.filter(m => m.role === 'tool').map(m => m.text); const last = results.at(-1) ?? ''; const all = msgs.map(m => m.text).join('\n');
  const T = (/T-\d+/.exec(input) ?? /T-\d+/.exec(results.join('\n')) ?? [...all.matchAll(/T-\d+/g)].at(-1) ?? [])[0]; const rid = [...all.matchAll(/(m-\d+)[^\n]*\[request/g)].at(-1)?.[1] ?? [...all.matchAll(/m-\d+/g)].at(-1)?.[0];
  let out = { text: '嗯。' }; const step = plan => { const n = plan.find(([k]) => !done.includes(k)); return n ? { tool: [n[0].split(':')[0], n[1]] } : null; };
  const user = turn.filter(m => m.role === 'user').map(m => m.text).join('\n');
  if (who === 'main' && /退好了/.test(user)) out = { text: '茶杯退好了，退货单在审核。' };
  else if (who === 'main' && /退了/.test(user) && !/星期几/.test(user)) out = step([['open_topic', { goal: '退掉白釉茶杯', with: ['browser'] }], ['send:request>browser', { topic: T, to: 'browser', type: 'request', body: /换一单/.test(user) ? '再把订单 YL-1001 的另一件退了' : '把订单 YL-1001 退了，原因质量问题' }]]) ?? { text: '交给浏览器助理了。' };
  else if (who === 'main' && /星期几/.test(user)) out = { text: '今天星期天。' };
  else if (who === 'main' && /好了/.test(user)) out = step([['send:inform>browser', { topic: T, to: 'browser', type: 'inform', body: '用户说登录好了，接着办', urgent: true }]]) ?? { text: '好，让他接着办。' };
  else if (who === 'browser' && /YL-1001|接着办/.test(user)) {
    const first = !done.length; const needLogin = /要求登录/.test(last);
    if (first) out = { tool: ['browser_open', { url: SITE + '/orders' }] };
    else if (needLogin && !done.includes('browser_handoff')) out = { tool: ['browser_handoff', { reason: '要登录' }] };
    else if (done.includes('browser_handoff')) out = step([['send:inform>user', { topic: T, to: 'user', type: 'inform', body: '网站要登录，你在这里登录一下，好了跟我说：' + (/https?:\S+vnc\S*/.exec(last)?.[0] ?? '无链接') }]]) ?? { text: '等你。' };
    else { const r = /\b(e\d+)\b[^\n]*申请退货/.exec(results.find(x => /申请退货/.test(x)) ?? '')?.[1];
      out = step([['browser_read:申请退货', { find: '申请退货' }], ['browser_do:' + r, { steps: [{ do: 'click', on: r }] }], ['browser_do:退货原因,补充说明,下一步,原路退回,提交申请', { steps: [{ do: 'select', on: '退货原因', value: '质量问题' }, { do: 'fill', on: '补充说明', value: '裂了' }, { do: 'click', on: '下一步' }, { do: 'check', on: '原路退回' }, { do: 'click', on: '提交申请' }] }], ['browser_read:退货单', { find: '退货单' }], ['browser_screenshot', {}], ['send:reply>main', { topic: T, to: 'main', type: 'reply', reply_to: rid, status: 'done', body: '退好了：' + last.slice(-60) }]]) ?? { text: '办完了。' }; }
  }
  appendFileSync(LOG, JSON.stringify({ at: Date.now(), who, tools: (body.tools ?? []).map(t => t.function.name), toolBytes: JSON.stringify((body.tools ?? []).filter(t => /^browser_/.test(t.function.name))).length, input: user.slice(-600), last: last.slice(0, 800), out, imgs: raw.includes('image_url') }) + '\n');
  await sleep(+(process.env.THINK_MS ?? 250)); res.writeHead(200, { 'content-type': 'text/event-stream' });
  const ch = (delta, f = null) => res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason: f }] }) + '\n\n');
  if (out.tool) { ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6), type: 'function', function: { name: out.tool[0], arguments: JSON.stringify(out.tool[1]) } }] }); ch({}, 'tool_calls'); } else { ch({ role: 'assistant', content: out.text }); ch({}, 'stop'); }
  res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } }) + '\n\n'); res.end('data: [DONE]\n\n');
}).listen(+port, '127.0.0.1');
