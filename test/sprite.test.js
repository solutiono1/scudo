'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

test('a full account is waited for, and Fly account details never reach a report', async (t) => {
  let creates = 0; let fullFor = 2; const deleted = [];
  const api = http.createServer((req, res) => {
    if (req.method === 'DELETE') { deleted.push(req.url); return res.end(); }
    if (req.url === '/sprites') { creates++; if (creates <= fullFor) { res.writeHead(402); return res.end('{"error":"limit https://fly.io/dashboard/private-org/billing"}'); } return res.end('{}'); }
    res.writeHead(500); res.end('private-org detail');
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r)); t.after(() => { api.close(); api.closeAllConnections(); });
  process.env.SPRITES_API = `http://127.0.0.1:${api.address().port}`;
  const err = console.error; console.error = () => {}; t.after(() => { console.error = err; });
  const { checkOnSprite } = require('../control/sprite');
  const past = await checkOnSprite(Buffer.from('PK'), { retryMs: 5 });
  assert.strictEqual(creates, 3); assert.match(past.error, /lost touch/); assert.doesNotMatch(JSON.stringify(past), /private-org/);
  creates = 0; fullFor = Infinity;
  const full = await checkOnSprite(Buffer.from('PK'), { retryMs: 5, giveUpMs: 30 });
  assert.match(full.error, /full right now/); assert.doesNotMatch(JSON.stringify(full), /private-org/); assert.strictEqual(deleted.length, 2);
});
