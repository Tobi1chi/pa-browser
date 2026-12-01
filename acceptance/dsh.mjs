// node dsh.mjs <pa-agentmsg repo> <pa-browser repo> <dsh bin>
import { spawn } from 'node:child_process'; import { mkdirSync, writeFileSync, symlinkSync, existsSync, readFileSync, appendFileSync, mkdtempSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { randomInt } from 'node:crypto';
import { startSite } from './site.mjs'; import { startDisplay, startChrome, sleep, V } from './env.mjs';
const here = dirname(fileURLToPath(import.meta.url)), [, , msgRepo, repo, dshbin] = process.argv; const d = mkdtempSync(V + '/tmp/dsh-'); const home = join(d, 'home'), ws = join(d, 'ws'), data = join(d, 'data'), LOG = join(d, 'ev.jsonl'), LLM = join(d, 'llm.jsonl');
const site = await startSite(), S = `http://127.0.0.1:${site.port}`, x = await startDisplay(), cdp = randomInt(30000, 45000); mkdirSync(join(data, 'pa-browser'), { recursive: true });
const chrome = await startChrome({ dir: join(data, 'pa-browser'), display: x.display, port: cdp, site }); writeFileSync(join(data, 'pa-browser/config.json'), JSON.stringify({ display: +x.display.slice(1), cdpPort: cdp, viewUrl: 'http://view.test/vnc' }));
const rd = f => existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }) : []; const ev = () => rd(LOG), reqs = () => rd(LLM);
const port = randomInt(20000, 29000), lp = port + 1; const op = async q => (await fetch(`http://127.0.0.1:${port}`, { method: 'POST', body: JSON.stringify(q) })).json(); const until = async (f, w, ms = 30000) => { const e = Date.now() + ms; while (Date.now() < e) { const r = await f(); if (r) return r; await sleep(20); } throw new Error('timeout ' + w); };
const res = []; const check = (n, ok, i = '') => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + '  ' + String(typeof i === 'string' ? i : JSON.stringify(i)).slice(0, 600)); };
const prof = join(home, 'profiles/v'); mkdirSync(join(prof, 'node_modules/@pa-agentmsg'), { recursive: true }); mkdirSync(join(prof, 'node_modules/@pa-browser'), { recursive: true }); mkdirSync(ws, { recursive: true });
symlinkSync(join(here, 'bundle'), join(prof, 'node_modules/vert-bundle')); symlinkSync(join(msgRepo, 'packages/dsh'), join(prof, 'node_modules/@pa-agentmsg/dsh')); symlinkSync(join(repo, 'packages/dsh'), join(prof, 'node_modules/@pa-browser/dsh'));
writeFileSync(join(prof, 'cordis.yml'), '[]\n'); writeFileSync(join(prof, 'package.json'), JSON.stringify({ name: 'p', private: true, dependencies: { 'vert-bundle': 'link:' + join(here, 'bundle'), '@pa-agentmsg/dsh': 'link:' + join(msgRepo, 'packages/dsh'), '@pa-browser/dsh': 'link:' + join(repo, 'packages/dsh') }, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@pa-agentmsg/dsh', '@pa-browser/dsh', 'vert-bundle'] } } }));
const msgTools = ['send', 'open_topic', 'read_topic', 'update_card', 'watch']; const br = ['browser_open', 'browser_read', 'browser_do', 'browser_screenshot', 'browser_window', 'browser_handoff'];
writeFileSync(join(prof, 'cordis.patch.yml'), `- id: llm-pi-ai
  config:
    providers:
      fake: { apiKeyEnv: FAKE_KEY, api: openai-completions, baseURL: "http://127.0.0.1:${lp}/v1", compat: { supportsDeveloperRole: false, maxTokensField: max_tokens }, models: [{ id: fake-1, contextWindow: 65536, maxTokens: 4096, input: [text, image] }] }
- id: agent-default-model
  config: { provider: fake, model: fake-1 }
- id: pa-browser
  config: { direct: true }
- id: pa-agentmsg
  config: ${JSON.stringify({ agents: [{ id: 'main', name: '主PA', main: true, session: 'pa-main', persona: 'AGENT-KEY:main', tools: msgTools }, { id: 'info', name: '信息', session: 'pa-info', persona: 'AGENT-KEY:info', tools: msgTools }, { id: 'browser', name: '浏览器助理', session: 'pa-browser', can: ['在网页上办事'], persona: 'AGENT-KEY:browser', tools: [...br, ...msgTools] }] })}
`);
const llm = spawn('node', [join(here, 'fake-llm.mjs'), String(lp), LLM, S], { stdio: 'inherit' });
const child = spawn(dshbin, ['--profile', 'v'], { cwd: ws, env: { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR, DSH_HOME: home, PA_DATA_DIR: data, DSH_TELEMETRY_DISABLED: '1', FAKE_KEY: 'x', VERT_LOG: LOG, VERT_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] }); for (const s of [child.stdout, child.stderr]) s.on('data', b => appendFileSync(join(d, 'dsh.log'), b));
const um = (id, text, o = {}) => ({ id, channel: 'feishu', conversation: 'c', at: new Date().toISOString(), text, attachments: [], ...o });
try {
  await until(() => ev().find(e => e.ev === 'ready'), 'boot', 60000); await until(async () => (await op({ op: 'state', agent: 'pa-browser' }))?.status, 'browser attached', 20000);
  await op({ op: 'user', m: um('u1', '帮我把白釉茶杯退了') }); await until(() => reqs().some(r => r.who === 'browser' && r.out.tool?.[0] === 'browser_open'), 'browser started'); const t0 = Date.now(); await op({ op: 'user', m: um('u2', '今天星期几') });
  await until(() => ev().some(e => e.ev === 'assistant' && /星期天/.test(e.text)), '插话有回'); const tA = Date.now(); check('浏览器干活时主 PA 能回用户', !site.returns.length || tA - t0 < 3000, `${tA - t0}ms, 退货已提交=${site.returns.length}`);
  await until(() => site.returns.length, '退货提交', 60000).catch(() => 0); await until(() => ev().some(e => e.ev === 'assistant' && /茶杯退好了/.test(e.text)), '主 PA 收到结果', 30000).catch(() => 0);
  check('退货只提交一次', site.returns.length === 1 && site.returns[0].reason === 'q', site.returns); check('主 PA 告诉用户办好了', ev().some(e => e.ev === 'assistant' && /茶杯退好了/.test(e.text)));
  const r0 = reqs().find(r => r.who === 'browser'), m0 = reqs().find(r => r.who === 'main'); check('工具按配置分配', br.every(n => r0.tools.includes(n)) && !m0.tools.some(n => /^browser_/.test(n)), r0.tools); console.log('browser tools schema bytes', r0.toolBytes);
  check('截图图片进了模型', reqs().some(r => r.who === 'browser' && r.imgs)); await site.ctl('auth=0'); await op({ op: 'user', m: um('u3', '再帮我把白釉茶杯退了，换一单') }); const dl = await until(() => ev().find(e => e.ev === 'deliver' && /登录/.test(e.d.text)), '要登录送到用户', 40000); check('用户收到登录请求带链接', /view\.test/.test(dl.d.text), dl.d.text);
  await site.ctl('auth=1'); await op({ op: 'user', m: um('u4', '好了', { replyToKey: dl.d.key }) }); await until(() => site.returns.length === 2, '接着办完', 60000).catch(() => 0); check('用户说好了后接着办完', site.returns.length === 2, site.returns.length);
} catch (e) { check('抛错 ' + e.message, false); } finally {
  console.log('LLM steps:\n' + reqs().map(r => `${r.who} <- ${JSON.stringify(r.last).slice(0, 160)} -> ${JSON.stringify(r.out).slice(0, 200)}`).join('\n')); if (!res.every(Boolean)) console.log(existsSync(join(d,'dsh.log')) ? readFileSync(join(d, 'dsh.log'), 'utf8').slice(-2500) : '');
  child.kill('SIGTERM'); await sleep(2500); child.kill('SIGKILL'); llm.kill(); await chrome.kill('SIGTERM'); x.stop(); site.close(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
}
