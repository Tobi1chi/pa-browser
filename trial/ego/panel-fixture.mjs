import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as createHttpServer, request as upstreamRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { join } from 'node:path';

export const ports = { site: 48700, web: 48701, proxy: 48702, model: 48703 };
export const local = '127.0.0.1';
export const siteUrl = `http://localhost:${ports.site}`;

const fixture = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Ego panel fixture</title>
<style>
  body { font: 18px sans-serif; margin: 0; min-height: 180vh; background: #eef1f6 }
  main { margin: 16px; color: #142540 }
  h1 { margin: 0 0 12px }
  button, input, a { font: inherit; margin: 2px; padding: 6px }
  #marker { width: 160px; height: 90px; background: #c40000; color: white; display: grid; place-items: center }
  #marker[data-on=true] { background: #008500 }
</style>
<main>
  <h1>Ego panel fixture</h1>
  <div id="marker">Live frames</div>
  <button id="click">Switch colour</button>
  <input id="text" aria-label="Type here">
  <button id="login">Finish fake login</button>
  <button id="alert">Open JS alert</button>
  <button id="confirm">Open JS confirm</button>
  <button id="file">Choose local file</button><input id="fileInput" type="file" hidden>
  <button id="popup">Open new window</button>
  <button id="permission">Ask geolocation permission</button>
  <button id="passkey">Start test passkey</button>
  <a id="download" href="/download">Download text</a>
  <a id="httpAuth" href="/http-auth" target="_blank">Open HTTP auth prompt</a>
  <output id="result"></output>
</main>
<script>
const marker = document.querySelector('#marker');
const report = (event, detail = true) => fetch('/event', {
  method: 'POST', body: JSON.stringify({ event, detail, at: Date.now() })
});
const record = (id, handler) => document.getElementById(id).addEventListener('click', handler);
record('click', () => { marker.dataset.on = marker.dataset.on !== 'true'; report('click', marker.dataset.on === 'true'); });
document.getElementById('text').addEventListener('input', e => {
  report('text', { latin: e.target.value === 'hello', chinese: e.target.value === '你好' });
});
document.getElementById('text').addEventListener('compositionend', () => report('compositionend'));
record('login', async () => {
  await fetch('/login', { method: 'POST' });
  document.getElementById('result').textContent = 'Fake login complete';
  report('login');
});
record('alert', () => { report('alert-open'); alert('Fake JavaScript alert'); report('alert-closed'); });
record('confirm', () => { report('confirm-open'); report('confirm-closed', confirm('Fake JavaScript confirmation')); });
record('file', () => { report('file-open'); document.getElementById('fileInput').click(); });
document.getElementById('fileInput').addEventListener('change', e => report('file-selected', e.target.files.length));
record('popup', () => { window.open('/new-window', 'ego-fixture-popup', 'width=420,height=360'); report('popup'); });
record('permission', () => {
  report('permission-open');
  navigator.geolocation.getCurrentPosition(() => report('permission-result', 'allowed'), e => report('permission-result', e.code));
});
record('passkey', async () => {
  report('passkey-open');
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 2500);
  try {
    await navigator.credentials.create({ publicKey: {
      challenge: new Uint8Array(32), rp: { id: 'localhost', name: 'Ego localhost fixture' },
      user: { id: new Uint8Array([1]), name: 'fixture', displayName: 'Fixture' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required' }
    }, signal: controller.signal });
    report('passkey-result', 'allowed');
  } catch (e) { report('passkey-result', e.name); }
});
record('download', () => report('download'));
record('httpAuth', () => report('http-auth'));
let sentScroll = false;
addEventListener('scroll', () => {
  if (sentScroll) return;
  sentScroll = true;
  report('scroll', Math.round(scrollY));
});
if (new URLSearchParams(location.search).has('animate')) {
  let n = 0;
  setInterval(() => {
    marker.style.background = 'hsl(' + (n++ * 7 % 360) + ' 75% 30%)';
    marker.textContent = String(n);
  }, 28);
}
</script>`;

export async function startFixture() {
  const events = [];
  const server = createHttpServer(async (req, res) => {
    const pathname = new URL(req.url, siteUrl).pathname;
    if (pathname === '/event' && req.method === 'POST') {
      const body = [];
      for await (const chunk of req) body.push(chunk);
      events.push(JSON.parse(Buffer.concat(body)));
      return res.writeHead(204).end();
    }
    if (pathname === '/login' && req.method === 'POST') {
      return res.writeHead(204, { 'set-cookie': 'panel_session=fixture; Path=/; HttpOnly; SameSite=Lax' }).end();
    }
    if (pathname === '/whoami') {
      return res.writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ authenticated: Boolean(req.headers.cookie?.includes('panel_session=')) }));
    }
    if (pathname === '/download') {
      events.push({ event: 'download-response', detail: true, at: Date.now() });
      return res.writeHead(200, { 'content-disposition': 'attachment; filename=fixture.txt', 'content-type': 'text/plain' })
        .end('Local fixture download\n');
    }
    if (pathname === '/http-auth') {
      events.push({ event: 'http-auth-response', detail: 401, at: Date.now() });
      return res.writeHead(401, { 'www-authenticate': 'Basic realm="Ego panel fixture"' }).end('Authentication required');
    }
    if (pathname === '/new-window') return res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Ego child window</title><h1>Ego child window</h1>');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fixture);
  });
  await new Promise((resolve) => server.listen(ports.site, local, resolve));
  return { server, events };
}

export async function startTlsProxy(workDir) {
  const key = join(workDir, 'proxy-key.pem');
  const cert = join(workDir, 'proxy-cert.pem');
  if (!existsSync(key) || !existsSync(cert)) {
    const result = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
      '-days', '1', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    if (result.status !== 0) throw new Error('TLS certificate creation failed');
  }
  const requests = new Map();
  function record(kind, url, status, type) {
    const path = new URL(url, siteUrl).pathname;
    if (kind === 'http' && !path.startsWith('/ego/') && !path.startsWith('/api/') && path !== '/') return;
    const label = [kind, path, status, type?.split(';')[0]].filter(Boolean).join(' ');
    requests.set(label, (requests.get(label) ?? 0) + 1);
  }
  function headers(req) {
    return { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host };
  }
  const proxy = createHttpsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const upstream = upstreamRequest({ hostname: local, port: ports.web, method: req.method, path: req.url, headers: headers(req) }, (reply) => {
      record('http', req.url, reply.statusCode, reply.headers['content-type']);
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  proxy.on('upgrade', (req, socket, head) => {
    const upstream = upstreamRequest({ hostname: local, port: ports.web, method: req.method, path: req.url, headers: headers(req) });
    upstream.on('upgrade', (res, channel, buffered) => {
      record('websocket', req.url, res.statusCode);
      const reply = res.rawHeaders.reduce((lines, name, i, parts) => i % 2 ? lines : lines + name + ': ' + parts[i + 1] + '\r\n', '');
      socket.write('HTTP/1.1 101 Switching Protocols\r\n' + reply + '\r\n');
      if (head.length) channel.write(head);
      if (buffered.length) socket.write(buffered);
      channel.pipe(socket).pipe(channel);
    });
    upstream.on('response', (res) => {
      record('upgrade-refused', req.url, res.statusCode);
      socket.end('HTTP/1.1 ' + res.statusCode + ' ' + res.statusMessage + '\r\nConnection: close\r\n\r\n');
      res.resume();
    });
    upstream.on('error', () => socket.destroy());
    socket.on('close', () => upstream.destroy());
    upstream.end();
  });
  await new Promise((resolve) => proxy.listen(ports.proxy, local, resolve));
  return { server: proxy, requests };
}
