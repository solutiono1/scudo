'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../control/server');
const { parseRepo, archiveUrl, fetchRepo } = require('../control/repo');

const ok = { version: 1, phase: 'all', project: {}, baits: [{ id: 'ssh-key', label: 'SSH private key' }], baitsTouched: [], problems: [], lock: { before: ['x'], after: [] },
  stages: [{ name: 'start', label: 'npm start', offline: true, seconds: 1, exit: 0, traced: true, processes: [], baitReads: [], connects: [], writes: [], network: [{ kind: 'http', method: 'POST', host: 'bad.invalid', port: 443, baits: ['ssh-key'] }] }] };
async function app(t, o = {}) {
  const dataDir = o.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'scudo-web-'));
  const s = createApp({ check: async () => ok, dataDir, ...o });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.close(); s.closeAllConnections(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${s.address().port}`;
  const post = (body, type = 'application/json') => fetch(`${base}/api/checks`, { method: 'POST', headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : body });
  const done = async (id) => { for (;;) { const c = await (await fetch(`${base}/api/checks/${id}`)).json(); if (c.status === 'done') return c; await new Promise((r) => setTimeout(r, 10)); } };
  return { base, post, done, dataDir };
}

test('links become archive addresses on known hosts only', () => {
  const at = (s) => { const p = parseRepo(s); return p.refs.map((r) => archiveUrl(p, r)); };
  assert.deepStrictEqual(at('https://github.com/a/b.git'), ['https://codeload.github.com/a/b/tar.gz/HEAD']);
  assert.deepStrictEqual(at('git@github.com:a/b.git'), at('github.com/a/b/'));
  assert.deepStrictEqual(at('https://github.com/a/b/tree/feat/x'), ['https://codeload.github.com/a/b/tar.gz/feat', 'https://codeload.github.com/a/b/tar.gz/feat/x']);
  assert.deepStrictEqual(at('https://gitlab.com/g/sub/b/-/tree/main'), ['https://gitlab.com/g/sub/b/-/archive/main/project.tar.gz']);
  assert.deepStrictEqual(at('https://bitbucket.org/a/b/src/main/'), ['https://bitbucket.org/a/b/get/main.tar.gz']);
  for (const bad of ['', 'hello', 'http://169.254.169.254/a/b', 'https://github.com.evil.com/a/b', 'https://github.com/a', 'https://github.com/a/%2e%2e', 'https://github.com/a/b%2f..', 'file:///etc/passwd', 'https://github.com/a/b/tree/../../x/%2e%2e/y']) {
    let p; try { p = parseRepo(bad); } catch (e) { assert.ok(e.friendly, bad); continue; }
    for (const r of p.refs) assert.match(archiveUrl(p, r), /^https:\/\/codeload\.github\.com\/[\w-]+\/[\w-]+\/tar\.gz\/[\w/-]+$/, bad);
  }
});
test('a page served in place of an archive is refused', async () => {
  await assert.rejects(fetchRepo(parseRepo('github.com/a/b'), async () => new Response('<html>')), /could not be fetched/);
});
test('a check runs, is saved, and never shows internal names', async (t) => {
  const busy = [];
  const { post, done, dataDir } = await app(t, { onBusy: (b) => busy.push(b), check: async (b, o) => { o.onSprite('scudo-chamber-x'); return ok; } });
  const { id } = await (await post({ sample: 'clean' })).json();
  const c = await done(id);
  assert.strictEqual(c.result.verdict, 'caught');
  assert.deepStrictEqual(c.result.baits, [{ label: 'SSH private key', state: 'sent' }]);
  assert.deepStrictEqual(c.result.attempts[0].sent, ['SSH private key']);
  assert.strictEqual(c.sprite, undefined);
  await new Promise((r) => setTimeout(r, 20)); assert.deepStrictEqual(busy, [true, false]);
  assert.ok(fs.existsSync(path.join(dataDir, `${id}.json`)));
});
test('no verdict is shown before the check has finished', async (t) => {
  let release; const held = new Promise((r) => { release = r; });
  const { base, post, done } = await app(t, { check: async (b, o) => { o.onEvent({ event: 'project', project: {}, baits: ok.baits }); o.onEvent({ event: 'stage', stage: { ...ok.stages[0], network: [] } }); await held; return ok; } });
  const { id } = await (await post({ sample: 'clean' })).json();
  await new Promise((r) => setTimeout(r, 100));
  const c = await (await fetch(`${base}/api/checks/${id}`)).json();
  assert.strictEqual(c.status, 'running'); assert.strictEqual(c.result.verdict, null); assert.strictEqual(c.result.stages.length, 1);
  release(); await done(id);
});
test('a crash or a restart is never good news, and leftovers are destroyed', async (t) => {
  const err = console.error; console.error = () => {}; t.after(() => { console.error = err; });
  const a = await app(t, { check: async () => { throw new Error('secret detail'); } });
  const c = await a.done((await (await a.post({ sample: 'clean' })).json()).id);
  assert.strictEqual(c.result.verdict, 'could_not_check'); assert.doesNotMatch(JSON.stringify(c), /secret detail/);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scudo-web-')); const id = 'a'.repeat(22); const gone = [];
  fs.writeFileSync(path.join(dataDir, `${id}.json`), JSON.stringify({ id, name: 'x', status: 'running', sprite: 'scudo-chamber-old' }));
  const b = await app(t, { dataDir, destroy: async (n) => { gone.push(n); } });
  assert.strictEqual((await b.done(id)).result.verdict, 'could_not_check'); assert.deepStrictEqual(gone, ['scudo-chamber-old']);
});
test('bad input, full queue and odd paths are turned away', async (t) => {
  let release; const held = new Promise((r) => { release = r; });
  const { base, post, done } = await app(t, { check: () => held.then(() => ok), atOnce: 1, maxQueue: 1 });
  assert.strictEqual((await post('not an archive', 'application/octet-stream')).status, 400);
  assert.strictEqual((await post({ sample: '../chamber' })).status, 400);
  assert.strictEqual((await post({ url: 'http://localhost/a/b' })).status, 400);
  assert.strictEqual((await post('x', 'text/plain')).status, 415);
  for (const p of ['/api/checks/..%2f..%2fetc', '/../control/server.js', '/fonts/..%2findex.html', '/nope.js']) assert.strictEqual((await fetch(base + p)).status, 404, p);
  assert.match((await fetch(base)).headers.get('content-security-policy'), /default-src 'none'/);
  const r = []; for (let i = 0; i < 3; i++) r.push(await post({ sample: 'clean' }));
  assert.deepStrictEqual(r.map((x) => x.status), [201, 201, 429]);
  release(); for (const x of r.slice(0, 2)) await done((await x.json()).id);
});
