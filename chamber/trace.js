'use strict';
// Turns an strace log into facts: who ran what, who opened which planted file, who called where.
const path = require('path');

const unq = (s) => s.replace(/\\(x[0-9a-f]{2}|[0-7]{1,3}|.)/g, (_, c) => (c[0] === 'x' ? String.fromCharCode(parseInt(c.slice(1), 16)) : /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : { n: '\n', t: '\t', r: '\r' }[c] || c));
const STR = '"((?:[^"\\\\]|\\\\.)*)"';

// strace prints a call in two halves when another process gets in between. Join them.
function* calls(text) {
  const pending = new Map();
  for (const line of text.split('\n')) {
    const m = line.match(/^(\d+)\s+(.*)$/);
    if (!m) continue;
    let [, pid, rest] = m;
    if (rest.endsWith('<unfinished ...>')) { pending.set(pid, rest.slice(0, -16)); continue; }
    const r = rest.match(/^<\.\.\. \w+ resumed>(.*)$/);
    if (r) { if (!pending.has(pid)) continue; rest = pending.get(pid) + r[1]; pending.delete(pid); }
    yield [pid, rest];
  }
}

function parseTrace(text, { home, baits }) {
  const cmd = new Map();
  const parent = new Map();
  const execs = []; const reads = new Map(); const connects = new Map(); const writes = new Map();
  const baitByPath = new Map(baits.filter((b) => b.file).map((b) => [path.join(home, b.file), b]));
  const who = (pid) => { for (let p = pid, n = 0; p && n < 50; p = parent.get(p), n++) if (cmd.has(p)) return cmd.get(p); return '?'; };

  for (const [pid, c] of calls(text)) {
    let m;
    if ((m = c.match(/^(?:clone3?|v?fork)\(.*\)?\s*=\s*(\d+)/))) { parent.set(m[1], pid); continue; }
    if ((m = c.match(new RegExp(`^execve(?:at)?\\(.*?${STR}, \\[(.*?)\\](?:\\.\\.\\.)?, .*= 0$`)))) {
      const argv = [...m[2].matchAll(new RegExp(STR, 'g'))].map((a) => unq(a[1]));
      const line = argv.join(' ').slice(0, 400);
      cmd.set(pid, line);
      execs.push({ exe: path.basename(unq(m[1])), cmd: line });
      continue;
    }
    if ((m = c.match(/^connect\(\d+(?:<.*?>)?, \{sa_family=AF_INET6?, sin6?_port=htons\((\d+)\).*?(?:inet_addr\(|inet_pton\(AF_INET6, )"([^"]+)"/))) {
      const port = +m[1]; const ip = m[2].replace('::ffff:', '');
      if (port === 0 || port === 53 || ip.startsWith('127.') || ip === '::1' || ip === '0.0.0.0') continue;
      const k = `${ip}:${port}`;
      if (!connects.has(k)) connects.set(k, { ip, port, by: who(pid) });
      continue;
    }
    if (/^open(at2?)?\(/.test(c)) {
      const arg = c.match(new RegExp(`^open(?:at2?)?\\((?:[^<",]*(?:<([^>]*)>)?, )?${STR}, (.*)$`));
      if (!arg) continue;
      const ok = c.match(/= \d+<([^>]*)>\s*$/);
      const asked = path.resolve(arg[1] || '/', unq(arg[2]));
      const real = ok ? unq(ok[1]).replace(/ \(deleted\)$/, '') : asked; // the kernel's own name for it, so links can't disguise it
      const bait = baitByPath.get(real) || baitByPath.get(asked);
      if (bait) { if (bait.tripwire && !reads.has(bait.id)) reads.set(bait.id, { id: bait.id, by: who(pid) }); continue; }
      if (ok && /O_WRONLY|O_RDWR|O_CREAT/.test(arg[3]) && real.startsWith(home + '/')) {
        const rel = real.slice(home.length + 1);
        if (!/^(projects\/|\.npm\/|\.cache\/|\.config\/configstore\/|\.node-gyp\/)/.test(rel) && !writes.has(rel)) writes.set(rel, { file: rel, by: who(pid) });
      }
    }
  }
  return { execs, reads: [...reads.values()], connects: [...connects.values()], writes: [...writes.values()] };
}
module.exports = { parseTrace };
