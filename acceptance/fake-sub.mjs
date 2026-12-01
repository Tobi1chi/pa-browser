// 假模型：用户消息里的 SCRIPT:[...] 逐步执行。步：{tool,args} | {text} | {http:500} | {hang:ms,...}
import { createServer } from 'node:http'; import { appendFileSync } from 'node:fs';
const [, , port, LOG] = process.argv; const text = c => typeof c === 'string' ? c : (c ?? []).map(b => b.text ?? '').join(''); const sleep = ms => new Promise(r => setTimeout(r, ms));
createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c; const body = JSON.parse(raw);
  const msgs = body.messages.map(m => ({ role: m.role, text: text(m.content), calls: (m.tool_calls ?? []).map(t => t.function.name) })); const sys = msgs.filter(m => m.role === 'system').map(m => m.text).join('\n');
  const who = /AGENT-KEY:(\w+)/.exec(sys)?.[1] ?? (/^你是浏览器助理/.test(sys) ? 'child' : 'other');
  let s = msgs.length - 1; while (s >= 0 && !(msgs[s].role === 'user' && /SCRIPT:\[/.test(msgs[s].text))) s--;
  let out = { text: '嗯。' }; const lastUser = msgs.filter(m => m.role === 'user').at(-1)?.text ?? '';
  if (s >= 0) { const t = msgs[s].text.slice(msgs[s].text.indexOf('SCRIPT:[') + 7); let d = 0, e = 0, q = false; for (; e < t.length; e++) { const c = t[e]; if (q) { if (c === '\\') e++; else if (c === '"') q = false; } else if (c === '"') q = true; else if (c === '[') d++; else if (c === ']' && !--d) break; } let script; try { script = JSON.parse(t.slice(0, e + 1)); } catch { script = [{ text: '脚本坏了' }]; }
    const n = msgs.slice(s + 1).filter(m => m.role === 'assistant').length; const step = script[n]; out = step ?? { text: /subagent|Background|Agent /.test(lastUser) ? '收到通知：' + lastUser.slice(0, 80) : '嗯。' }; }
  const row = { at: Date.now(), who, model: body.model, tools: (body.tools ?? []).map(t => t.function.name), sys: who === 'child' ? sys : sys.slice(0, 20000), n: msgs.length, lastUser: lastUser.slice(-1500), first: msgs.find(m => m.role === 'user')?.text.slice(0, 3000), last: msgs.at(-1).role + ': ' + msgs.at(-1).text.slice(0, 1500), out, imgs: raw.includes('image_url') }; appendFileSync(LOG, JSON.stringify(row) + '\n');
  if (out.http) { res.writeHead(out.http, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: '假故障', type: 'server_error' } })); }
  await sleep(out.hang ?? +(process.env.THINK_MS ?? 120)); if (res.destroyed) return;
  res.writeHead(200, { 'content-type': 'text/event-stream' }); const ch = (delta, f = null) => res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason: f }] }) + '\n\n');
  const calls = out.calls ?? (out.tool ? [out] : null);
  if (calls) { ch({ role: 'assistant', tool_calls: calls.map((c, i) => ({ index: i, id: 'c' + Date.now() + i + Math.random().toString(36).slice(2, 6), type: 'function', function: { name: c.tool, arguments: JSON.stringify(c.args ?? {}) } })) }); ch({}, 'tool_calls'); } else { ch({ role: 'assistant', content: out.text ?? '' }); ch({}, out.finish ?? 'stop'); }
  res.write('data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } }) + '\n\n'); res.end('data: [DONE]\n\n');
}).listen(+port, '127.0.0.1');
