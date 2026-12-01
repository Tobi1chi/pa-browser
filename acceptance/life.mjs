// §6-5：用 pa-browser install 生成的 unit 内容，经 systemd-run 起同样的三个服务（不写 ~/.config）。
import { spawnSync, execFileSync } from 'node:child_process'; import { createServer } from 'node:http'; import { mkdirSync, writeFileSync, readFileSync, rmSync, readlinkSync } from 'node:fs'; import { join } from 'node:path';
import { V, R, sleep } from './env.mjs';
const SRC = process.env.PA_BROWSER_SRC; const { createBrowser } = await import(SRC + '/packages/core/src/index.ts'); const { CDP, browserSocket } = await import(SRC + '/packages/core/src/cdp.ts');
const sctl = (...a) => spawnSync('systemctl', ['--user', ...a], { encoding: 'utf8' });
const names = ['display', 'chrome', 'view'].map(n => 'pabtest-' + n);
const base = V + '/tmp/life-' + process.pid, data = base + '/data', units = base + '/units'; mkdirSync(data, { recursive: true }); mkdirSync(base + '/home', { recursive: true });
const cookies = []; const srv = createServer((q, r) => { if (q.url === '/set') r.setHeader('set-cookie', ['keep=1; Max-Age=864000; Path=/', 'sess=1; Path=/']); r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<title>生命周期 ${q.url}</title><h1>cookie：${q.headers.cookie ?? '无'}</h1>`); }).listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r)); const U = `http://127.0.0.1:${srv.address().port}`;
const n = 6100 + process.pid % 500;
writeFileSync(data + '/config.json', JSON.stringify({ display: n, rfbPort: 20000 + n, viewPort: 30000 + n, cdpPort: 40000 + n, chrome: R + '/opt/google/chrome/chrome', xvnc: V + '/bin/Xtigervnc', websockify: V + '/bin/websockify', novncDir: R + '/usr/share/novnc', chromeArgs: ['--no-sandbox'] }));
const cli = (...a) => execFileSync(process.execPath, [SRC + '/packages/dsh/bin/pa-browser.mjs', '--data-dir', data, ...a], { encoding: 'utf8' });
console.log(cli('install', '--runtime-dir', units));
const ver = spawnSync('systemd-analyze', ['--user', 'verify', ...['display', 'chrome', 'view'].map(x => join(units, `pa-browser-${x}.service`))], { encoding: 'utf8' }); console.log('systemd-analyze verify', ver.status, ver.stderr.trim().slice(0, 600));
const env = ['HOME=' + base + '/home', 'TMPDIR=' + V + '/tmp'];
function up(which) {
  const t = readFileSync(join(units, `pa-browser-${which}.service`), 'utf8'); const props = []; let start;
  for (const l of t.split('\n')) { const m = /^(\w+)=(.*)$/.exec(l); if (!m) continue; const [, k, v] = m;
    if (k === 'ExecStart') start = v; else if (k === 'Environment') for (const e of v.split(' ')) props.push('-p', 'Environment=' + e);
    else if (k === 'Requires' || k === 'After') props.push('-p', `${k}=${v.replaceAll('pa-browser-', 'pabtest-')}`);
    else if (['ExecStartPre', 'ExecStop', 'Restart', 'RestartSec', 'TimeoutStopSec'].includes(k)) props.push('-p', `${k}=${v}`); }
  for (const e of env) props.push('-p', 'Environment=' + e);
  const args = (start.match(/"(?:[^"\\]|\\.)*"|\S+/g)).map(x => x.startsWith('"') ? JSON.parse(x) : x);
  const r = spawnSync('systemd-run', ['--user', '--unit=pabtest-' + which, ...props, ...args], { encoding: 'utf8' }); if (r.status) console.log('systemd-run', which, r.stderr);
}
const upAll = () => ['display', 'chrome', 'view'].forEach(up);
const down = () => { const t0 = Date.now(); sctl('stop', 'pabtest-view', 'pabtest-chrome', 'pabtest-display'); names.forEach(x => sctl('reset-failed', x)); return Date.now() - t0; };
const port = 40000 + n, ready = async (ms = 25000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { await browserSocket(port); return Date.now() - t0; } catch { await sleep(200); } } throw new Error('Chrome 没起来'); };
const main = () => Number(sctl('show', 'pabtest-chrome', '-p', 'MainPID', '--value').stdout.trim());
const b = createBrowser({ dataDir: data, cdpPort: port, display: n }); let bad = 0; const ok = (c, m, x = '') => { if (!c) bad++; console.log(c ? 'OK ' : 'NO ', m, x); };
const who = async () => { const s = b.session('life'); const o = await s.open({ url: U + '/who' }); const r = await s.read(); return { o, r, keep: /keep=1/.test(r), sess: /sess=1/.test(r) }; };
try {
  upAll(); ok(true, '首次起来 ms', await ready()); await sleep(1500); console.log(cli('status'));
  const s = b.session('life'); await s.open({ url: U + '/set' }); let w = await who(); ok(w.keep && w.sess, '登录后两种 cookie 都在');
  { const ws = await browserSocket(port); const c = new CDP(ws); const { targetId } = await c.call('Target.createTarget', { url: U + '/wd' }); const p = new CDP(new URL('/devtools/page/' + targetId, ws).href); await sleep(800); console.log('navigator.webdriver', JSON.stringify((await p.call('Runtime.evaluate', { expression: 'String(navigator.webdriver)' })).result.value), 'UA', (await p.call('Runtime.evaluate', { expression: 'navigator.userAgent+" | "+navigator.language+" | "+Intl.DateTimeFormat().resolvedOptions().timeZone' })).result.value); p.close(); await c.call('Target.closeTarget', { targetId }); c.close(); }
  // 1 正常停启（= 整机正常关机）
  const ms = down(); ok(ms < 30000, '正常停 ms', ms); try { readlinkSync(data + '/profile/SingletonLock'); console.log('SingletonLock 还在'); } catch { console.log('SingletonLock 已清'); }
  await sleep(1000); upAll(); await ready(); await sleep(1500); w = await who(); ok(w.keep, '正常停启后持久登录在', w.keep); console.log('   会话 cookie 在？', w.sess, '| 工具说：', w.o.replace(/\n/g, ' / ')); if (!w.sess) { await s.open({ url: U + '/set' }); }
  // 2 崩溃：登录后 40s 再 SIGKILL
  await s.open({ url: U + '/set' }); await sleep(40000); let p0 = main(); process.kill(p0, 'SIGKILL'); await sleep(500); const back = await ready(); await sleep(1500); ok(main() !== p0 && main() > 0, 'SIGKILL 后自动拉起 ms', back); ok(sctl('is-active', 'pabtest-display').stdout.trim() === 'active', '显示器没被带倒'); w = await who(); ok(w.keep, '崩溃（40s 后）持久登录在'); console.log('   会话 cookie 在？', w.sess, '| 工具说：', w.o.replace(/\n/g, ' / '));
  // 3 崩溃：刚登录 2s 就 SIGKILL
  await s.open({ url: U + '/who' }); { const ws = await browserSocket(port); const c = new CDP(ws); await c.call('Storage.clearCookies').catch(() => {}); c.close(); } await s.open({ url: U + '/set' }); await sleep(2000); process.kill(main(), 'SIGKILL'); await sleep(500); await ready(); await sleep(1500); w = await who(); console.log('如实：登录后 2s 崩溃，持久 cookie 在？', w.keep, '会话 cookie 在？', w.sess);
  // 4 拔电：三个服务全 SIGKILL 再起
  await s.open({ url: U + '/set' }); await sleep(40000); for (const x of names) sctl('kill', '-s', 'KILL', '--kill-whom=all', x); names.forEach(x => sctl('stop', x)); names.forEach(x => sctl('reset-failed', x)); await sleep(1000); upAll(); await ready(); await sleep(1500); w = await who(); ok(w.keep, '断电式重启后持久登录在'); console.log('   会话 cookie 在？', w.sess, '| 工具说：', w.o.replace(/\n/g, ' / '));
  // 5 显示器崩
  const dp = Number(sctl('show', 'pabtest-display', '-p', 'MainPID', '--value').stdout.trim()); process.kill(dp, 'SIGKILL'); await sleep(9000); await ready(); await sleep(2000); w = await who(); ok(w.keep, '显示器被杀后整套自己回来');
  // 6 noVNC
  ok((await fetch(`http://127.0.0.1:${30000 + n}/vnc.html`)).ok, 'noVNC 页面在');
  // 7 Chrome 停着
  sctl('stop', 'pabtest-chrome'); const t = await s.read(); ok(/Chrome 连不上/.test(t), 'Chrome 停着时说清楚', t);
} catch (e) { bad++; console.log('EXC', e.stack); for (const x of names) console.log(sctl('status', '--no-pager', '-n', '15', x).stdout.slice(0, 1500)); }
finally { await b.close(); down(); srv.close(); await sleep(800); console.log('残留', spawnSync('pgrep', ['-af', base], { encoding: 'utf8' }).stdout.trim().split('\n').filter(l => l && !l.includes('pgrep') && !l.includes('life.mjs')).join('\n') || 0); for (let i = 0; i < 3; i++) try { rmSync(base, { recursive: true, force: true }); } catch {} console.log(bad ? 'FAIL ' + bad : 'PASS'); process.exit(bad ? 1 : 0); }
