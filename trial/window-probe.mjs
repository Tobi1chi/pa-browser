// 审查方自写：后台标签 vs 独立窗口 vs 焦点模拟，无限滚动是否推进。假站点，无 LLM。
import { join } from 'node:path';
import { launchChrome, makeScope, stopOwned, writeRaw, playwright } from './common.mjs';
import { login, pageTarget, startX11 } from './lifecycle.mjs';
import { startSite } from './site.mjs';
const rounds = Number(process.argv[2] ?? 5);
const scope = makeScope('wp-');
const site = await startSite();
const lazy = async () => {
  const count = () => document.querySelectorAll('#feed article[data-item]').length;
  const before = count();
  const hidden0 = document.hidden;
  const began = performance.now();
  let frames = 0; const tick = () => { frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  document.getElementById('sentinel')?.scrollIntoView();
  while (count() === before && performance.now() - began < 2500) await new Promise((r) => setTimeout(r, 100));
  return { before, after: count(), progressed: count() > before, hidden: hidden0, hasFocus: document.hasFocus(), frames, ms: Math.round(performance.now() - began) };
};
const out = [];
let x11, chrome, browser;
try {
  x11 = await startX11(scope);
  chrome = await launchChrome({ scope: join(scope, 'b'), headed: true, env: x11.displayEnv, args: ['--ozone-platform=x11', '--window-size=1024,768'] });
  browser = await playwright.chromium.connectOverCDP(chrome.endpoint, { noDefaults: true }).catch(() => playwright.chromium.connectOverCDP(chrome.endpoint));
  const context = browser.contexts()[0];
  const human = context.pages()[0];
  await login(pageTarget(human), site);
  const cdp = await browser.newBrowserCDPSession();
  for (const mode of ['tab', 'tab-focus-emulation', 'window', 'window-hidden-behind']) {
    for (let i = 1; i <= rounds; i++) {
      const pages = [];
      for (let k = 0; k < 3; k++) {
        const wait = context.waitForEvent('page');
        const win = mode.startsWith('window');
        const params = { url: site.url + '/feed?m=' + mode + i + k, background: !win, newWindow: win };
        if (win) Object.assign(params, { width: 1024, height: 700 });
        await cdp.send('Target.createTarget', params);
        const page = await wait;
        await page.waitForSelector('#sentinel', { state: 'attached' });
        if (mode === 'tab-focus-emulation') await (await context.newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: true });
        pages.push(page);
      }
      if (mode === 'window-hidden-behind') await human.bringToFront();
      const res = await Promise.all(pages.map((p) => p.evaluate(lazy)));
      out.push({ mode, round: i, res });
      await Promise.all(pages.map((p) => p.close()));
    }
  }
} finally {
  await browser?.close().catch(() => {});
  await chrome?.stop().catch(() => {});
  await x11?.stop?.().catch(() => {});
  await site.close?.();
  await stopOwned(scope);
}
const summary = {};
for (const { mode, res } of out) { const s = summary[mode] ??= { pages: 0, progressed: 0, hidden: 0, frames: [] }; for (const r of res) { s.pages++; s.progressed += r.progressed; s.hidden += r.hidden; s.frames.push(r.frames); } }
writeRaw('window-probe.json', { summary, out });
console.log(JSON.stringify(summary));
process.exit(0);
