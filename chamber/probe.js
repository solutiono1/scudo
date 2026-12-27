'use strict';
// Visits the project's own web server the way a developer would, because some payloads only
// wake up on the first request. Runs in the chamber's network, so it can reach nothing else.
const fs = require('fs');
const http = require('http');
const [ports, routes, until] = [JSON.parse(process.argv[2]), JSON.parse(process.argv[3]), Date.now() + +process.argv[4]];
const seen = new Set(ports);
const get = (port, p) => new Promise((ok) => {
  const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 3000 }, (s) => { s.resume(); s.on('end', ok); s.on('error', ok); });
  r.on('error', ok); r.on('timeout', () => { r.destroy(); ok(); });
});
(async () => {
  while (Date.now() < until) {
    const open = new Set();
    for (const f of ['/proc/self/net/tcp', '/proc/self/net/tcp6']) {
      try { for (const l of fs.readFileSync(f, 'utf8').split('\n').slice(1)) { const c = l.trim().split(/\s+/); if (c[3] === '0A') open.add(parseInt(c[1].split(':')[1], 16)); } } catch {}
    }
    for (const port of open) {
      if (seen.has(port)) continue;
      seen.add(port);
      console.log(port);
      for (const p of ['/', ...routes]) await get(port, p);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
})();
