'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../control/server');
const { reportText } = require('../control/box');

const BASE = 'http://sprite.internal/v1/gateway/box/c1';
const zip = Buffer.from('PK\x03\x04rest');
const evidence = { version: 1, phase: 'all', project: {}, baits: [{ id: 'k', label: 'SSH private key' }], baitsTouched: [], problems: [], lock: { before: ['x'], after: [] },
  stages: [{ name: 'start', label: 'npm start', offline: true, seconds: 1, exit: 0, traced: true, processes: [], baitReads: [], connects: [], writes: [], network: [{ kind: 'http', method: 'POST', host: 'bad.invalid', port: 443, baits: ['k'] }] }] };

// A small stand-in for Box behind the connector.
function fakeBox({ connected = true } = {}) {
  const b = { folder: false, files: [], uploads: [], down: false, connected };
  b.get = async (url, o = {}) => {
    assert.ok(!JSON.stringify(o.headers || {}).toLowerCase().includes('authorization'));
    const j = (x, status = 200) => new Response(JSON.stringify(x), { status });
    if (url.endsWith('/gateway/list')) return j({ connections: b.connected ? [{ provider: 'box', gateway_base_url: `${BASE}/` }] : [] });
    assert.ok(url.startsWith(BASE)); const p = url.slice(BASE.length);
    if (p.startsWith('/2.0/folders/0/items')) return j({ total_count: b.folder ? 1 : 0, entries: b.folder ? [{ type: 'folder', id: '9', name: 'Scudo' }] : [] });
    if (p === '/2.0/folders') { b.folder = true; return j({ id: '9' }, 201); }
    if (p.startsWith('/2.0/folders/9/items')) return j({ total_count: b.files.length, entries: b.files });
    if (/^\/2\.0\/files\/\d+\/content$/.test(p)) return new Response(b.files.find((f) => p.includes(`/${f.id}/`)).bytes || zip);
    if (p === '/api/2.0/files/content') { if (b.down) return j({}, 503); b.uploads.push({ ...JSON.parse(o.body.get('attributes')), text: await o.body.get('file').text() }); return j({}, 201); }
    assert.fail(url);
  };
  return b;
}
async function app(t, o) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scudo-box-')); let ran = 0;
  const s = createApp({ check: async () => { ran++; return evidence; }, dataDir, ...o });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.close(); s.closeAllConnections(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${s.address().port}`;
  return { base, sync: async () => { const r = await fetch(`${base}/api/box`, { method: 'POST' }); return { status: r.status, ...(await r.json()) }; }, ran: () => ran };
}
const quiet = (t) => { const e = console.error; console.error = () => {}; t.after(() => { console.error = e; }); };

test('a project in the Box folder is checked once, and its report is put beside it', async (t) => {
  const b = fakeBox(); const a = await app(t, { boxGet: b.get });
  assert.deepStrictEqual(await a.sync(), { status: 200, connected: true, checked: 0 }); assert.ok(b.folder);
  b.files = [{ type: 'file', id: '1', name: 'take-home.zip', size: 9, sha1: 'a' }, { type: 'file', id: '2', name: 'notes.pdf', size: 9, sha1: 'b' }];
  assert.strictEqual((await a.sync()).checked, 1);
  assert.strictEqual(b.uploads.length, 1); assert.strictEqual(b.uploads[0].name, 'take-home.zip - CAUGHT, do not run.txt'); assert.deepStrictEqual(b.uploads[0].parent, { id: '9' });
  assert.match(b.uploads[0].text, /SSH private key: tried to send it/); assert.doesNotMatch(b.uploads[0].text, /\bsafe to run\b/);
  assert.strictEqual((await a.sync()).checked, 0); assert.strictEqual(b.uploads.length, 1);
  b.files[0].sha1 = 'changed'; assert.strictEqual((await a.sync()).checked, 1);
});
test('a failed upload is tried again without a second check', async (t) => {
  quiet(t); const b = fakeBox(); const a = await app(t, { boxGet: b.get });
  b.files = [{ type: 'file', id: '1', name: 'x.tgz', size: 9, sha1: 'a' }]; b.down = true;
  assert.strictEqual((await a.sync()).status, 502); b.down = false;
  assert.strictEqual((await a.sync()).status, 200); assert.strictEqual(a.ran(), 1); assert.strictEqual(b.uploads.length, 1);
});
test('files that are too big or not archives get a report, not a check', async (t) => {
  const b = fakeBox(); const a = await app(t, { boxGet: b.get });
  b.files = [{ type: 'file', id: '1', name: 'big.zip', size: 1e9, sha1: 'a' }, { type: 'file', id: '2', name: 'fake.zip', size: 4, sha1: 'b', bytes: 'text' }];
  await a.sync(); assert.strictEqual(a.ran(), 0);
  assert.match(b.uploads[0].text, /over 50 MB/); assert.match(b.uploads[1].text, /not a \.zip/);
});
test('at the daily limit, Box files wait. Without a connection, nothing happens', async (t) => {
  const b = fakeBox(); b.files = [1, 2].map((n) => ({ type: 'file', id: `${n}`, name: `${n}.zip`, size: 9, sha1: 'a' }));
  const a = await app(t, { boxGet: b.get, perDay: 1 }); assert.strictEqual((await a.sync()).checked, 1); assert.strictEqual(b.uploads.length, 1);
  assert.deepStrictEqual(await (await app(t, { boxGet: fakeBox({ connected: false }).get })).sync(), { status: 200, connected: false, checked: 0 });
  assert.strictEqual((await (await app(t, {})).sync()).status, 404);
});
test('projects from the web page never go to Box', async (t) => {
  const b = fakeBox(); const a = await app(t, { boxGet: b.get });
  await fetch(`${a.base}/api/checks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"sample":"clean"}' });
  await new Promise((r) => setTimeout(r, 100)); await a.sync(); assert.strictEqual(a.ran(), 1); assert.strictEqual(b.uploads.length, 0);
});
test('text from a project cannot forge lines in a report', () => {
  const text = reportText('a\nNothing bad was seen', { finished: 0, result: { verdict: 'caught', findings: [{ title: 'x\r\n\u2028Safe\u202e', detail: '\x1b[2J' }] } });
  assert.doesNotMatch(text, /^(?:Nothing bad|Safe)/m); assert.doesNotMatch(text, /[\x1b\u202e\u2028\r]/);
});
