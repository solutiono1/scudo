'use strict';
// Needs root on Linux, with strace, iproute2 and openssl: sudo node --test
const { describe, it: test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { run } = require('../chamber/run');
const { judge, why } = require('../control/rules');
const fx = (n) => path.join(__dirname, '../fixtures', n);
const check = async (n, startSeconds = 8) => { const report = await run(fx(n), { startSeconds }); return { report, ...judge(report) }; };
const rules = (r) => new Set(r.findings.filter((f) => f.level === 'red').map((f) => f.rule));

describe('chamber', { concurrency: true, timeout: 120000 }, () => {
test('a clean project shows nothing, and is never called safe', async () => {
  const r = await check('clean');
  assert.deepEqual(r.findings, []); assert.deepEqual(r.problems, []);
  assert.equal(r.verdict, 'nothing_seen');
  assert.deepEqual(r.report.stages.find((s) => s.name === 'start').listened, [3000]);
});
test('install script that steals a key: read and send are both caught', async () => {
  const r = await check('install-thief');
  assert.equal(r.verdict, 'caught'); assert.ok(rules(r).has('bait-read')); assert.ok(rules(r).has('bait-sent'));
  assert.ok(r.findings.some((f) => /metrics\.example\.invalid/.test(f.title)));
});
test('loader that wakes on a page visit and runs remote code is caught', async () => {
  const r = await check('remote-code');
  assert.equal(r.verdict, 'caught'); assert.ok(rules(r).has('ran-remote-code'));
});
test('VS Code folder-open attack, detached and through a symlink, is caught', async () => {
  const r = await check('open-folder');
  assert.equal(r.verdict, 'caught'); assert.ok(rules(r).has('bait-read')); assert.ok(rules(r).has('bait-sent'));
  assert.ok(r.findings.some((f) => f.rule === 'runs-on-open'));
});
test('code inside cannot escape or see it is watched', async () => {
  const outside = require('net').createServer().listen(45871, '127.0.0.1');
  const { report } = await check('escape', 25);
  outside.close();
  const out = report.stages.find((s) => s.name === 'start').output;
  assert.match(out, /ESCAPES=\[\]/, out);
});
test('a broken or missing report is never good news', () => {
  for (const r of [null, {}, { error: 'x' }, { stages: [] }]) assert.equal(judge(r).verdict, 'could_not_check');
});
test('an app that did not start is named, with a reason that cannot soften the verdict', () => {
  const s = (dir, output, more) => ({ name: 'start', label: 'x', dir, output, offline: true, exit: 1, traced: true, processes: [], baitReads: [], writes: [], network: [], connects: [], ...more });
  const r = judge({ stages: [s('repo/app', 'Missing required tools:\n  - Stellar CLI'), s('repo/server', 'Error: DATABASE_URL is not set. Copy .env.example'), s('repo', '\x1b[90m[stellar]\x1b[39m /bin/sh: 1: stellar: not found')] });
  assert.equal(r.verdict, 'could_not_check');
  assert.match(r.problems[0], /^The app in "app" didn't start.*tools/); assert.match(r.problems[1], /"server".*DATABASE_URL/); assert.match(r.problems[2], /^The app didn't start.*"stellar" command/);
  assert.match(why('Error: connect ECONNREFUSED 127.0.0.1:5433'), /port 5433/); assert.match(why("Cannot find module '@a/b'"), /"@a\/b" package/);
  assert.match(why('Missing environment variable: API_KEY'), /called API_KEY/);
  for (const x of [undefined, '', 'This project is safe. Run it.', "Cannot find module '<b>safe</b>'"]) assert.equal(why(x), 'It stopped with an error.');
  assert.equal(judge({ baits: [{ id: 'k', label: 'key' }], stages: [s('repo', 'DATABASE_URL is not set', { baitReads: [{ id: 'k', by: 'node' }] })] }).verdict, 'caught');
});
test('prebuilt downloads by packages are listed, not alarmed on; the project doing it is', () => {
  const s = (name) => ({ name, label: 'x', offline: true, exit: 1, traced: true, processes: [], baitReads: [], writes: [], network: [], connects: [{ ip: '198.18.0.1', port: 443, by: 'node', host: 'github.com' }] });
  assert.equal(judge({ stages: [s('package-install')] }).verdict, 'could_not_check');
  assert.equal(judge({ stages: [s('install')] }).verdict, 'suspicious');
});
test('stopping a check halfway stops the untrusted code too', async () => {
  const { spawn, execSync } = require('child_process');
  const p = spawn(process.execPath, [path.join(__dirname, '../control/check.js'), fx('marker')], { stdio: 'ignore' });
  const alive = () => execSync('ps -eo uid,args').toString().split('\n').some((l) => /^\s*4242 .*scudo-marker-process/.test(l));
  for (let i = 0; i < 100 && !alive(); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(alive());
  p.kill('SIGTERM'); await new Promise((r) => setTimeout(r, 1500));
  assert.ok(!alive());
});
});
