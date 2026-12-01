// 启动真 TigerVNC + 官方 Chrome（抽取版，--no-sandbox 只在测试里用）
import { spawn } from 'node:child_process'; import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { randomInt } from 'node:crypto';
export const V = '/data/pa-work/pa-browser/v1', R = V + '/root', L = R + '/usr/lib/x86_64-linux-gnu';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function startDisplay() { const n = randomInt(2000, 6000); const p = spawn(R + '/usr/bin/Xtigervnc', [':' + n, '-localhost', '-rfbport', String(20000 + n), '-SecurityTypes', 'None', '-nolisten', 'tcp', '-ac', '-geometry', '1440x900', '-depth', '24', '-rendernode', '/dev/dri/renderD128'], { env: { ...process.env, LD_LIBRARY_PATH: L }, stdio: 'ignore' }); await sleep(1200); return { display: ':' + n, rfb: 20000 + n, stop: () => p.kill() }; }
export function chromeArgs(site, extra = []) { return ['--no-sandbox', `--host-resolver-rules=MAP pcashier.jd.com 127.0.0.1:${site.port}, MAP other.test 127.0.0.1:${site.port2}, MAP shop.test 127.0.0.1:${site.port}`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable', ...extra]; }
export async function startChrome({ dir, display, port, site }) {
  mkdirSync(join(dir, 'profile/Default'), { recursive: true }); mkdirSync(join(dir, 'home'), { recursive: true });
  const pf = join(dir, 'profile/Default/Preferences'); if (!existsSync(pf)) writeFileSync(pf, JSON.stringify({ session: { restore_on_startup: 1 } }));
  const p = spawn(R + '/opt/google/chrome/chrome', ['--remote-debugging-port=' + port, '--user-data-dir=' + join(dir, 'profile'), '--no-first-run', '--no-default-browser-check', '--password-store=basic', '--start-maximized', '--lang=zh-CN', ...chromeArgs(site)], { env: { PATH: process.env.PATH, HOME: join(dir, 'home'), DISPLAY: display, LANG: 'zh_CN.UTF-8', LANGUAGE: 'zh_CN', TZ: 'Asia/Shanghai', TMPDIR: process.env.TMPDIR }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(150); } }
  return { p, kill: s => new Promise(r => { if (p.exitCode !== null || p.signalCode) return r(); p.once('exit', () => setTimeout(r, 400)); p.kill(s); }) };
}
