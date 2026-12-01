// 并行：两到三个会话同时操作 20 轮；窗口回收
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'; import { join } from 'node:path'; import { randomInt } from 'node:crypto'; import { inflateSync } from 'node:zlib'; import { execSync } from 'node:child_process';
import { startSite } from './site.mjs'; import { startDisplay, startChrome, sleep, V } from './env.mjs';
const { createBrowser } = await import(process.env.PA_BROWSER_SRC + '/packages/core/src/index.ts');
const dir = mkdtempSync(V + '/tmp/par-'); process.env.HOME = join(dir, 'home'); const site = await startSite(), S = `http://127.0.0.1:${site.port}`; const x = await startDisplay(); const port = randomInt(30000, 45000); const chrome = await startChrome({ dir, display: x.display, port, site });
const res = []; const check = (n, ok, i = '') => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok ? '' : '  ' + String(typeof i === 'string' ? i : JSON.stringify(i)).slice(0, 900))); };
const logs = []; const b = createBrowser({ onLog: (l, m) => logs.push(m), dataDir: dir, cdpPort: port, display: +x.display.slice(1), viewUrl: 'http://view.test/vnc' }); const tabs = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter(p => p.type === 'page');
const pixel = f => { const d = readFileSync(f); let o = 8, z = []; while (o < d.length) { const n = d.readUInt32BE(o), t = d.toString('latin1', o + 4, o + 8); if (t === 'IDAT') z.push(d.subarray(o + 8, o + 8 + n)); o += 12 + n; } return [...inflateSync(Buffer.concat(z)).subarray(1, 4)].join(); };
const want = { A: '255,0,0', B: '0,0,255', C: '0,255,0' }; const N = +(process.env.N ?? 20);
async function work(k, n) {
  const s = b.session('par-' + k), bad = []; let shots = 0;
  for (let i = 0; i < n; i++) {
    const typed = k.toLowerCase() + 'q' + (i % 10) + k.toLowerCase(); let t = await s.open({ url: `${S}/par?k=${k}` });
    t = await s.do({ steps: [{ do: 'fill', on: '标题', value: `题${k}${i}` }, { do: 'click', on: '键入' }, ...[...typed].map(c => ({ do: 'press', value: c })), { do: 'select', on: '选项', value: '乙' }, { do: 'check', on: '勾上' }] });
    const sh = await s.screenshot(); if (sh.path && pixel(sh.path) === want[k]) shots++; else bad.push([i, '截图', sh.path && pixel(sh.path), sh.text]);
    const t2 = await s.do({ steps: [{ do: 'click', on: '填备注' }] }); const t3 = await s.do({ steps: [{ do: 'dialog', value: `accept:注${k}${i}` }, { do: 'click', on: '交' }] }); await sleep(100);
    const v = `par-${k}-题${k}${i}|${typed}|乙|1|注${k}${i}`; if (site.hits(v) !== 1) bad.push([i, site.log.filter(h => JSON.stringify(h).includes('par-' + k)).slice(-1), t, t2, t3]);
  }
  return { bad, shots };
}
try {
  for (const ks of [['A', 'B'], ['A', 'B', 'C']]) { site.log.length = 0; const t0 = Date.now(); const r = await Promise.all(ks.map(k => work(k, N))); ks.forEach((k, i) => { check(`${ks.length} 个并行 ${k} ${N} 轮都对`, !r[i].bad.length, r[i].bad.slice(0, 2)); check(`${ks.length} 个并行 ${k} 截图是自己的`, r[i].shots === N, r[i].shots); }); check('没有键打到页面空处或别的窗口', !site.log.some(h => JSON.stringify(h).includes('stray')), site.log.filter(h => JSON.stringify(h).includes('stray')).slice(0, 5)); console.log(`  ${ks.length} 个并行 ${N} 轮 ${Math.round((Date.now() - t0) / 1000)} 秒`); }
  const n = {}; for (const m of logs) n[m.slice(0, 90)] = (n[m.slice(0, 90)] ?? 0) + 1; console.log('  日志', JSON.stringify(n).slice(0, 900));
  // 单独用的基线
  const t0 = Date.now(); await work('A', 5); console.log(`  单个 5 轮 ${Math.round((Date.now() - t0) / 1000)} 秒`);
  // 窗口回收
  const daemons = () => execSync("pgrep -x agent-browser || true").toString().split('\n').filter(p => { try { return p && readFileSync(`/proc/${p}/environ`, 'utf8').includes(dir + '/'); } catch { return false; } }).length; const mine = () => { const w = JSON.parse(readFileSync(join(dir, 'windows.json'), 'utf8')); return Object.keys(w).filter(k => w[k].windows.length); };
  const base = (await tabs()).length; const d0 = daemons(); const old = b.session('old'); await old.open({ url: S + '/orders' }); await old.open({ url: S + '/feed', newWindow: true }); check('旧会话只多两个窗口', (await tabs()).length === base + 2, (await tabs()).length); await sleep(3000); const fresh = b.session('fresh'); await fresh.open({ url: S + '/orders' });
  const busy = b.session('busy'); await busy.open({ url: S + '/feed' }); 
  await b.reclaim(2500); let t = await tabs(); check('只关闲置的（old 和早先的 par 会话）', t.length === 3 && t.some(p => /orders/.test(p.url)) && t.some(p => /feed/.test(p.url)) && !t.some(p => /par/.test(p.url)) && !mine().includes('old') && mine().includes('fresh') && mine().includes('busy'), [t.map(p => p.url), mine()]);
  const p = busy.do({ steps: [{ do: 'wait', value: '4000' }] }); await sleep(3000); await b.reclaim(1000); const r = await p; check('干活中的不关', !/不在了|关闭|失败/.test(r) && mine().includes('busy'), r); await sleep(300);
  let o = await old.read().catch(e => 'ERR ' + e.message); check('回收后再用：说明旧窗口关了', /闲置|关/.test(o) && !/^ERR/.test(o), o); o = await b.session('old').open({ url: S + '/orders' }); check('回收后能接着用', /我的订单/.test(o), o);
  await old.window({ action: 'close' }); await sleep(800); const d1 = daemons(); await b.session('old').open({ url: S + '/orders' }).then(x => check('关完窗口再开也行', /我的订单/.test(x), x)); console.log('  daemon', d0, d1, daemons());
  await sleep(500); await b.reclaim(0); await sleep(1000); check('全部回收后没窗口映射、没 agent-browser、没多余标签', !mine().length && daemons() === 0 && (await tabs()).length === 1, [mine(), daemons(), (await tabs()).map(t => t.url)]);
} catch (e) { check('抛错 ' + e.stack?.slice(0, 600), false); }
await b.close(); await chrome.kill('SIGTERM'); x.stop(); site.close(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
