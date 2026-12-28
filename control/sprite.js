#!/usr/bin/env node
'use strict';
// Checks one project on a throwaway Sprite. This side never opens or runs the project: it moves
// bytes, sets the network lock from outside, and judges the evidence that comes back.
//   SPRITES_TOKEN=... node control/sprite.js <.tgz | .zip> [--json]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { judge, render } = require('./rules');

const API = process.env.SPRITES_API || 'https://api.sprites.dev/v1';
const ROOT = '/srv/scudo';
const NODE = '$(mise which node 2>/dev/null || command -v node)';
const DENY_ALL = { rules: [{ domain: '*', action: 'deny' }] };
// Reads only, and only the registry. Publishing, which could carry data out, is refused.
const REGISTRY_ONLY = { rules: [{ domain: 'registry.npmjs.org', action: 'allow', methods: ['GET', 'HEAD'] }] };
const SETUP_ONLY = { rules: [{ include: 'os-packages' }] };

function request(method, p, body, { raw = false, timeout = 60000 } = {}) {
  const headers = { 'Sprites-Api-Version': '2026-12-01', 'Content-Type': raw ? 'application/octet-stream' : 'application/json' };
  if (process.env.SPRITES_TOKEN) headers.Authorization = `Bearer ${process.env.SPRITES_TOKEN}`;
  return fetch(API + p, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
}
async function api(...args) {
  const r = await request(...args);
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`${args[0]} ${args[1]}: HTTP ${r.status} ${text.slice(0, 200)}`), { status: r.status });
  return text;
}

// Commands stream JSON lines and answer 200 even when they fail, so the last line decides.
// Output is put together from the stream, because the summary at the end can be cut short.
async function exec(name, command, timeout_ms = 60000, onEvent) {
  const r = await request('POST', `/sprites/${name}/exec`, { argv: ['/bin/bash', '-c', command], user: 'root', timeout_ms }, { timeout: timeout_ms + 30000 });
  if (!r.ok) throw new Error(`the Sprite refused a step: HTTP ${r.status}`);
  const out = { stdout: '', stderr: '' };
  let end; let tail = ''; let errTail = '';
  const line = (l) => {
    if (!l.trim()) return;
    let m; try { m = JSON.parse(l); } catch { return; }
    if (m.error) throw new Error(`the Sprite could not run a step: ${m.error.message || m.error}`);
    if (m.type === 'exec') end = m;
    if (m.type !== 'stdout' && m.type !== 'stderr') return;
    out[m.type] += m.data;
    if (m.type === 'stderr' && onEvent) {
      const ls = (errTail + m.data).split('\n'); errTail = ls.pop();
      for (const x of ls) if (x.startsWith('@scudo ')) { let e; try { e = JSON.parse(x.slice(7)); } catch { continue; } onEvent(e); }
    }
  };
  const dec = new TextDecoder();
  for await (const chunk of r.body) { const ls = (tail + dec.decode(chunk, { stream: true })).split('\n'); tail = ls.pop(); ls.forEach(line); }
  line(tail);
  if (!end) throw new Error('the Sprite stopped answering');
  return { ...end, ...out };
}
const put = (name, to, data) => api('PUT', `/sprites/${name}/fs/write?path=${encodeURIComponent(to)}`, data, { raw: true, timeout: 120000 });

async function setPolicy(name, policy) {
  await api('POST', `/sprites/${name}/policy/network`, policy);
  for (let i = 0; i < 30; i++) { // the first policy restarts the Sprite
    try { if ((await exec(name, 'echo up', 10000)).stdout.trim() === 'up') return; } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('the Sprite did not come back after its network lock changed');
}

// Do not trust the setting: try to get out. The same test must first succeed on the open network,
// otherwise "nothing got out" could just mean the test is broken.
async function openWays(name) {
  const r = await exec(name, `${NODE} /opt/scudo/chamber/leaktest.js`, 30000);
  let j; try { j = JSON.parse(r.stdout.trim()); } catch {}
  if (!j || !j.checked) throw new Error('the network lock could not be tested');
  return j.open;
}

// A connector lends an account, such as Box, to a Sprite. A Sprite that runs strangers' code must have none.
async function noConnectors(name) {
  const r = await exec(name, 'curl -s -m 10 http://sprite.internal/v1/gateway/list', 20000);
  let j; try { j = JSON.parse(r.stdout); } catch {}
  if (!j || !Array.isArray(j.connections)) throw new Error('Scudo could not confirm that the throwaway computer has no access to connected accounts, so the project was not run');
  if (j.connections.length) throw new Error('A connector is open to throwaway computers, so the project was not run. Limit that connector to the scudo-host label');
}

function parseReport(r, phase) {
  try { const j = JSON.parse(r.stdout.trim().split('\n').pop()); if (j.version === 1) return j; } catch {}
  return { error: `No readable report came back from the ${phase} step.` };
}

// Fly limits how many Sprites can exist at once. A slot can take a few seconds to free up after a
// check ends, so wait for one instead of failing.
async function create(name, { retryMs, giveUpMs }) {
  for (const end = Date.now() + giveUpMs; ;) {
    try { return await api('POST', '/sprites', { name }); } catch (e) {
      if (e.status !== 402 && e.status !== 429) throw e;
      if (Date.now() > end) { console.error(e.message); throw new Error('Scudo is full right now. Try again in a few minutes.'); }
    }
    await new Promise((r) => setTimeout(r, retryMs));
  }
}

// `project` is a path, or the raw bytes of a .tgz or .zip.
async function checkOnSprite(project, { onStep = () => {}, onEvent = () => {}, onSprite = () => {}, retryMs = 3000, giveUpMs = 90000 } = {}) {
  const name = `scudo-chamber-${crypto.randomBytes(4).toString('hex')}`;
  const bytes = Buffer.isBuffer(project) ? project : fs.readFileSync(project);
  const ext = bytes.subarray(0, 2).toString('latin1') === 'PK' ? 'zip' : 'tgz';
  const engine = execFileSync('tar', ['-C', path.join(__dirname, '..'), '-czf', '-', 'chamber']);
  let made = false;
  try {
    onStep('Creating a throwaway Sprite', 'create');
    onSprite(name);
    made = true; // even a failed create may leave one behind
    await create(name, { retryMs, giveUpMs });
    onStep('Setting up the chamber', 'setup');
    await put(name, '/tmp/engine.tgz', engine);
    await exec(name, 'mkdir -p -m700 /opt/scudo && tar xzf /tmp/engine.tgz -C /opt/scudo');
    await noConnectors(name);
    const before = await openWays(name);
    if (!before.length) throw new Error('the lock test found no way out before locking, so its result would mean nothing');
    await setPolicy(name, SETUP_ONLY);
    const s = await exec(name, '{ command -v strace || { apt-get update -qq && apt-get install -y -qq strace; }; } >/dev/null 2>&1 && command -v strace', 180000);
    if (s.exit_status !== 0) throw new Error('the chamber tools could not be installed');
    onStep('Downloading packages, with install scripts off', 'download');
    await setPolicy(name, REGISTRY_ONLY);
    await put(name, `/opt/scudo/project.${ext}`, bytes);
    const deps = parseReport(await exec(name, `cd /opt/scudo && ${NODE} chamber/run.js project.${ext} --phase deps --root ${ROOT} --events`, 420000, onEvent), 'download');
    if (deps.error) return deps;
    onStep('Cutting the internet and testing the lock', 'lock');
    await setPolicy(name, DENY_ALL);
    const leaks = await openWays(name);
    onEvent({ event: 'lock', before: before.length, after: leaks.length });
    if (leaks.length) throw new Error(`the network lock leaks (${leaks.join(', ')}), so the project was not run`);
    onStep('Running the project', 'run');
    const live = parseReport(await exec(name, `cd /opt/scudo && ${NODE} chamber/run.js project.${ext} --phase offline --root ${ROOT} --events`, 590000, onEvent), 'offline');
    if (live.error) return live;
    return { ...live, phase: 'all', sprite: name, lock: { before, after: leaks }, stages: [...deps.stages, ...live.stages], problems: [...new Set([...deps.problems, ...live.problems])] };
  } catch (e) {
    // Fly's own replies can hold account details, and reports are shared. Those go to the log only.
    if (e.status || e.name === 'TypeError' || e.name === 'TimeoutError') { console.error(`${name}: ${e.message}`); return { error: 'Scudo lost touch with the throwaway computer. Start the check again.' }; }
    return { error: e.message };
  } finally {
    if (made) { onStep('Destroying the Sprite', 'destroy'); await destroy(name).catch((e) => console.error(`WARNING: ${name} was not deleted: ${e.message}`)); }
  }
}

const destroy = (name) => api('DELETE', `/sprites/${name}`).catch((e) => { if (e.status !== 404) throw e; });

module.exports = { checkOnSprite, destroy };
if (require.main === module) {
  const t0 = Date.now();
  checkOnSprite(process.argv[2], { onStep: (s) => console.error(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s  ${s}`) }).then((report) => {
    const j = judge(report);
    console.log(process.argv.includes('--json') ? JSON.stringify({ ...j, report }, null, 2) : render(j));
    process.exitCode = { caught: 1, suspicious: 1, could_not_check: 3, nothing_seen: 0 }[j.verdict];
  });
}
