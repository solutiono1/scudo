#!/usr/bin/env node
'use strict';
// The web page and its small API. Projects pass through as bytes: never unpacked, run or saved here.
//   SPRITES_TOKEN=... node control/server.js        (PORT, SCUDO_DATA, SCUDO_AT_ONCE, SCUDO_PER_DAY)
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');
const { parseRepo, fetchRepo, readLimited, isArchive } = require('./repo');
const { view } = require('./view');
const { createBox } = require('./box');
const { createMcp } = require('./mcp');

const WEB = path.join(__dirname, '..', 'web');
const FIXTURES = path.join(__dirname, '..', 'fixtures');
const SAMPLES = { 'install-thief': 'Sample: steals an SSH key', 'open-folder': 'Sample: steals a crypto wallet', clean: 'Sample: an ordinary project' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.zip': 'application/zip' };
const PAGES = new Set(['/terms', '/privacy', '/cookies']);
const KEEP_MS = 30 * 864e5; // reports delete themselves after 30 days. The privacy page promises this
const AGREE = 'Tick the box first: you need to be 16 or older and agree to the terms.';
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};
const ID = /^[\w-]{22}$/;

function createApp({ check, destroy = async () => {}, fetchRepo: getRepo = fetchRepo, dataDir, atOnce = 2, perDay = 100, maxQueue = 8, onBusy = () => {}, boxGet }) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const file = (id) => path.join(dataDir, `${id}.json`);
  const live = new Map(); // checks waiting or running
  const queue = []; let running = 0; const starts = []; const waiting = new Map();
  // Only on a Sprite, or in tests. `check` gives the finished check, or null if there was no room for it.
  const box = boxGet && createBox({ get: boxGet, stateFile: path.join(dataDir, 'box-state'), check: (name, get) => new Promise((ok) => { const r = start(name, get); if (r.error) ok(null); else waiting.set(r.id, ok); }) });
  const save = (c) => { fs.writeFileSync(`${file(c.id)}.tmp`, JSON.stringify(c), { mode: 0o600 }); fs.renameSync(`${file(c.id)}.tmp`, file(c.id)); };
  const read = (id) => { try { return JSON.parse(fs.readFileSync(file(id), 'utf8')); } catch { return null; } };
  const remove = (id) => fs.rmSync(file(id), { force: true });
  const load = (id) => { const c = live.get(id) || read(id); if (c && !live.has(id) && c.created < Date.now() - KEEP_MS) { remove(id); return null; } return c; };
  const hash = (k) => crypto.createHash('sha256').update(String(k)).digest();

  // If the server died mid-check, say so, and delete the Sprite it left behind.
  for (const f of fs.readdirSync(dataDir)) {
    if (!f.endsWith('.json')) continue;
    const c = load(f.slice(0, -5)); // also deletes it if it is too old
    if (!c || c.status === 'done') continue;
    if (c.sprite) destroy(c.sprite).catch((e) => console.error(`${c.sprite} was not deleted: ${e.message}`));
    save({ ...c, status: 'done', result: view({ error: 'Scudo restarted during this check. Start it again.' }) });
  }

  function next() {
    while (running < atOnce && queue.length) {
      const { c, get } = queue.shift();
      running++; onBusy(true);
      work(c, get).catch((e) => finish(c, { error: e.friendly ? e.message : 'Something went wrong inside Scudo. Start the check again.' }, e)).finally(() => { running--; next(); if (!running) onBusy(false); });
    }
  }
  function finish(c, report, e) {
    if (e && !e.friendly) console.error(c.id, e);
    c.result = view(report); c.status = 'done'; c.finished = Date.now(); c.step = null; c.now = null;
    try { save(c); live.delete(c.id); } catch (x) { console.error(`${c.id} was not saved: ${x.message}`); } // still readable until restart
    const w = waiting.get(c.id); if (w) { waiting.delete(c.id); w(c); }
  }
  async function work(c, get) {
    c.status = 'running'; c.step = 'fetch'; save(c);
    const bytes = await get();
    const partial = { phase: 'deps', stages: [], baits: [], project: {} };
    const report = await check(bytes, {
      onSprite: (name) => { c.sprite = name; save(c); },
      onStep: (_, id) => { c.step = id; },
      onEvent: (ev) => {
        if (ev.event === 'project') { partial.baits = ev.baits; partial.project = ev.project; }
        if (ev.event === 'running') c.now = String(ev.label).slice(0, 200);
        if (ev.event === 'lock') partial.lock = { before: Array(ev.before), after: Array(ev.after) };
        if (ev.event === 'stage') partial.stages.push(ev.stage);
        c.result = view(partial);
        c.result.verdict = null; // no verdict until everything has run
      },
    });
    finish(c, report);
  }
  function start(name, get) {
    const now = Date.now();
    while (starts.length && starts[0] < now - 864e5) starts.shift();
    if (queue.length >= maxQueue) return { error: 'Scudo is full right now. Try again in a few minutes.', code: 429 };
    if (starts.length >= perDay) return { error: 'Scudo has reached its limit for today. Try again tomorrow.', code: 429 };
    starts.push(now);
    for (const f of fs.readdirSync(dataDir)) if (f.endsWith('.json')) load(f.slice(0, -5)); // clears out old reports
    const deleteKey = crypto.randomBytes(16).toString('base64url'); // only whoever started a check can delete it
    const c = { id: crypto.randomBytes(16).toString('base64url'), del: hash(deleteKey).toString('hex'), name: String(name).slice(0, 120), created: now, status: 'waiting', step: null };
    live.set(c.id, c); save(c); queue.push({ c, get }); next();
    return { id: c.id, deleteKey };
  }
  const mcp = createMcp({ begin: (link) => { const repo = parseRepo(link); return start(repo.name, () => getRepo(repo)); }, find: (id) => ID.test(id) && load(id) });
  const shown = (c) => { const { sprite: _, del: __, ...o } = c; const i = queue.findIndex((q) => q.c === c); return i < 0 ? o : { ...o, ahead: i }; };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...HEADERS }); res.end(JSON.stringify(body)); };
    const begin = (r) => json(r.error ? r.code : 201, r);
    const p = url.pathname;
    if (req.method === 'POST' && p === '/api/checks') {
      const type = (req.headers['content-type'] || '').split(';')[0];
      if (type === 'application/octet-stream') {
        if (url.searchParams.get('agree') !== '1') return json(400, { error: AGREE });
        const bytes = await readLimited(req);
        if (!isArchive(bytes)) return json(400, { error: 'That file is not a .zip or .tgz. Compress the project folder and upload that.' });
        return begin(start(path.basename(url.searchParams.get('name') || 'Uploaded project'), async () => bytes));
      }
      if (type !== 'application/json') return json(415, { error: 'Send a repo link or a .zip.' });
      let body; try { body = JSON.parse(await readLimited(req, 10000)); } catch { body = null; }
      if (!body) return json(400, { error: 'That request could not be read.' });
      if (body.sample !== undefined) {
        if (!Object.hasOwn(SAMPLES, body.sample)) return json(400, { error: 'There is no such sample.' });
        return begin(start(SAMPLES[body.sample], async () => execFileSync('tar', ['-C', FIXTURES, '-czf', '-', body.sample])));
      }
      if (body.agree !== true) return json(400, { error: AGREE });
      const repo = parseRepo(body.url);
      return begin(start(repo.name, () => getRepo(repo)));
    }
    if (p === '/mcp') {
      const host = String(req.headers.host || ''); const origin = req.headers.origin;
      if (!/^[\w.-]+(?::\d+)?$/.test(host) || (origin && new URL(origin).host !== host)) return json(403, { error: 'Not allowed.' }); // other websites may not use a visitor's access
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST', ...HEADERS }); return res.end(); }
      let m; try { m = JSON.parse(await readLimited(req, 10000)); } catch { return json(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
      const r = await mcp(m, `${/^(?:localhost|127\.0\.0\.1)(?::|$)/.test(host) ? 'http' : 'https'}://${host}`);
      if (!r) { res.writeHead(202, HEADERS); return res.end(); }
      return json(r.error && r.error.code === -32600 ? 400 : 200, r);
    }
    if (req.method === 'POST' && p === '/api/box') { // called by the Sprite's schedule. Says only how many files were checked
      if (!box) return json(404, { error: 'Not found.' });
      try { return json(200, await box.sync()); } catch (e) { console.error(`Box: ${e.message}`); return json(502, { error: 'Box could not be reached.' }); }
    }
    const d = req.method === 'DELETE' && p.match(/^\/api\/checks\/([^/]+)$/);
    if (d) {
      const c = ID.test(d[1]) && load(d[1]);
      if (!c) return json(404, { error: 'There is no report at this link.' });
      if (!c.del || !crypto.timingSafeEqual(hash(req.headers['x-delete-key'] || ''), Buffer.from(c.del, 'hex'))) return json(403, { error: 'Only the browser that started this check can delete it.' });
      if (live.has(c.id)) return json(409, { error: 'This check is still running. Delete it when it has finished.' });
      remove(c.id);
      return json(200, { deleted: true });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'Not allowed.' });
    const m = p.match(/^\/api\/checks\/([^/]+)$/);
    if (m) { const c = ID.test(m[1]) && load(m[1]); return c ? json(200, shown(c)) : json(404, { error: 'There is no report at this link.' }); }
    if (p === '/api/health') return json(200, { ok: true });
    const f = PAGES.has(p) ? `${p.slice(1)}.html` : p === '/' || /^\/r\/[^/]+$/.test(p) ? 'index.html' : /^\/(?:fonts\/|shots\/)?[\w-]+\.(?:js|css|woff2|svg|webp|zip)$/.test(p) ? p.slice(1) : null;
    if (box && p === '/') box.soon(); // opening the page looks in Box too
    let data; try { data = f && fs.readFileSync(path.join(WEB, f)); } catch {}
    if (!data) return json(404, { error: 'Not found.' });
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)], 'Cache-Control': f.endsWith('.woff2') ? 'max-age=604800' : 'no-cache', ...HEADERS });
    res.end(req.method === 'HEAD' ? undefined : data);
  }
  return http.createServer((req, res) => handle(req, res).catch((e) => {
    if (!e.friendly) console.error(e);
    if (!res.headersSent) { res.writeHead(e.friendly ? 400 : 500, { 'Content-Type': 'application/json', Connection: 'close', ...HEADERS }); res.end(JSON.stringify({ error: e.friendly ? e.message : 'Something went wrong. Try again.' })); }
  }));
}

module.exports = { createApp };
if (require.main === module) {
  const { checkOnSprite, destroy } = require('./sprite');
  const port = Number(process.env.PORT) || 8080;
  // On a Sprite: stay awake while a check runs, even if nobody has the page open. No check takes 30 minutes.
  const onBusy = !fs.existsSync('/.sprite/api.sock') ? undefined : (busy) => execFile('/.sprite/bin/sprite-env', ['keep-awake', ...(busy ? ['--for', '30m'] : ['--release'])], (e, _, err) => { if (e) console.error(`keep-awake: ${err || e.message}`); });
  createApp({ check: checkOnSprite, destroy, onBusy, boxGet: onBusy && fetch, dataDir: process.env.SCUDO_DATA || path.join(__dirname, '..', 'data'), atOnce: Number(process.env.SCUDO_AT_ONCE) || 2, perDay: Number(process.env.SCUDO_PER_DAY) || 100 })
    .listen(port, () => console.log(`Scudo is on http://localhost:${port}`));
}
