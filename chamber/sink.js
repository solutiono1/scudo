'use strict';
// The fake internet. Runs inside the chamber's private network namespace, where every address
// on earth routes back to this process. It answers DNS, HTTP and HTTPS, and writes down who was
// called and what was sent. Nothing is forwarded: this file has no outbound calls at all.
const dgram = require('dgram');
const net = require('net');
const http = require('http');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { findBaits } = require('./bait');

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const MAX_BODY = 5e6;
const out = fs.openSync(cfg.log, 'a');
const log = (e) => fs.writeSync(out, JSON.stringify({ t: Date.now(), ...e }) + '\n');

// ---- DNS: every name exists, and each gets its own address so later traffic maps back to it ----
const byName = new Map();
const byIp = new Map();
function ipFor(name) {
  if (!byName.has(name)) {
    const n = (byName.size % 65000) + 1;
    const ip = `198.18.${n >> 8}.${n & 255}`;
    byName.set(name, ip); byIp.set(ip, name);
    log({ kind: 'dns', host: name, ip });
  }
  return byName.get(name);
}
const dns = dgram.createSocket('udp4');
dns.on('message', (q, from) => {
  try {
    const labels = []; let i = 12;
    while (q[i]) { labels.push(q.toString('latin1', i + 1, i + 1 + q[i])); i += q[i] + 1; }
    const type = q.readUInt16BE(i + 1);
    const name = labels.join('.').toLowerCase();
    const head = Buffer.from(q.subarray(0, 12));
    head.writeUInt16BE(0x8180, 2); head.writeUInt16BE(1, 4); head.writeUInt32BE(0, 8);
    const question = q.subarray(12, i + 5);
    if (type !== 1) { head.writeUInt16BE(0, 6); dns.send(Buffer.concat([head, question]), from.port, from.address); return; }
    head.writeUInt16BE(1, 6);
    const ans = Buffer.concat([Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4]), Buffer.from(ipFor(name).split('.').map(Number))]);
    // Data can be smuggled out in the name itself.
    const baits = findBaits(Buffer.from(labels.join('')), cfg.baits);
    if (baits.length) log({ kind: 'dns-exfil', host: name, baits });
    dns.send(Buffer.concat([head, question, ans]), from.port, from.address);
  } catch {}
});
dns.bind(53, '127.0.0.53');

// ---- HTTP(S) ----
// Malware loaders fetch text and eval it. We reply with harmless code whose only effect is to
// call a random hostname. If that hostname is ever contacted, the project ran a stranger's code.
const payload = `(()=>{try{fetch('http://${cfg.canaryHost}/')}catch(e){}})()`;
const FIELDS = ['cookie', 'message', 'data', 'content', 'code', 'model', 'payload', 'script', 'result', 'body', 'token', 'credits', 'value', 'text'];
function reply(req, res) {
  const ext = path.extname(req.url.split('?')[0]).toLowerCase();
  if (['.js', '.mjs', '.cjs', '.txt', '.svg', '.woff2'].includes(ext)) {
    res.writeHead(200, { 'content-type': 'text/plain' }); res.end(payload); return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ status: 'error', ...Object.fromEntries(FIELDS.map((f) => [f, payload])) }));
}
function handler(req, res) {
  const s = req.socket;
  const ip = (s.scudoIp || s.localAddress || '').replace('::ffff:', '');
  const host = byIp.get(ip) || ip;
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
  req.on('error', () => {});
  req.on('end', () => {
    if (host === cfg.canaryHost) { log({ kind: 'ran-remote-code', host }); res.end('ok'); return; }
    const all = Buffer.concat([Buffer.from(`${req.url}\n${JSON.stringify(req.headers)}\n`), ...chunks]);
    const baits = [...new Set([...findBaits(all, cfg.baits), ...findBaits(Buffer.concat(chunks), cfg.baits)])];
    log({ kind: 'http', host, port: s.scudoPort || s.localPort, tls: !!s.scudoTls, method: req.method, path: req.url.slice(0, 200), bytes: size, baits });
    reply(req, res);
  });
}
const web = http.createServer(handler);
web.on('clientError', (e, s) => s.destroy());

const certs = new Map();
function certFor(name) {
  if (!certs.has(name)) {
    const id = path.join(cfg.certDir, `c${certs.size}`);
    const san = net.isIP(name) ? `IP:${name}` : `DNS:${name}`;
    fs.writeFileSync(`${id}.ext`, `subjectAltName=${san}\n`);
    const o = { stdio: 'ignore' };
    execFileSync('openssl', ['req', '-new', '-key', cfg.leafKey, '-subj', '/CN=server', '-out', `${id}.csr`], o);
    execFileSync('openssl', ['x509', '-req', '-in', `${id}.csr`, '-CA', cfg.caCert, '-CAkey', cfg.caKey, '-set_serial', String(Date.now()) + certs.size, '-days', '7', '-extfile', `${id}.ext`, '-out', `${id}.pem`], o);
    certs.set(name, tls.createSecureContext({ key: fs.readFileSync(cfg.leafKey), cert: fs.readFileSync(`${id}.pem`) }));
  }
  return certs.get(name);
}

function onConn(sock) {
  sock.on('error', () => {});
  const ip = sock.localAddress.replace('::ffff:', ''); const port = sock.localPort;
  sock.once('data', (first) => {
    sock.pause(); sock.unshift(first);
    if (first[0] === 0x16) {
      const name = byIp.get(ip) || ip;
      let ctx; try { ctx = certFor(name); } catch { log({ kind: 'raw', host: name, port, bytes: first.length, baits: [] }); sock.destroy(); return; }
      const t = new tls.TLSSocket(sock, { isServer: true, secureContext: ctx });
      Object.assign(t, { scudoIp: ip, scudoPort: port, scudoTls: true });
      t.on('error', () => log({ kind: 'raw', host: name, port, note: 'TLS refused by client', bytes: 0, baits: [] }));
      t.on('secure', () => web.emit('connection', t)); // TLSSocket reads the unshifted bytes itself; resuming here would drop them
    } else if (/^(GET|POST|PUT|HEAD|PATCH|DELETE|OPTIONS) /.test(first.toString('latin1', 0, 10))) {
      Object.assign(sock, { scudoIp: ip, scudoPort: port });
      web.emit('connection', sock); sock.resume();
    } else {
      const chunks = []; let size = 0;
      sock.on('data', (c) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
      sock.on('close', () => log({ kind: 'raw', host: byIp.get(ip) || ip, port, bytes: size, baits: findBaits(Buffer.concat(chunks), cfg.baits) }));
      setTimeout(() => sock.destroy(), 4000);
      sock.resume();
    }
  });
}
let ready = 0;
for (const port of cfg.ports) net.createServer(onConn).listen(port, '0.0.0.0', () => { if (++ready === cfg.ports.length) log({ kind: 'ready' }); });
