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

async function api(method, p, body, { raw = false, timeout = 60000 } = {}) {
  const headers = { 'Sprites-Api-Version': '2026-12-01', 'Content-Type': raw ? 'application/octet-stream' : 'application/json' };
  if (process.env.SPRITES_TOKEN) headers.Authorization = `Bearer ${process.env.SPRITES_TOKEN}`;
  const r = await fetch(API + p, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${p}: HTTP ${r.status} ${text.slice(0, 200)}`);
  return text;
}

// Commands stream JSON lines and answer 200 even when they fail, so the last line decides.
async function exec(name, command, timeout_ms = 60000) {
  const text = await api('POST', `/sprites/${name}/exec`, { argv: ['/bin/bash', '-c', command], user: 'root', timeout_ms }, { timeout: timeout_ms + 30000 });
  const lines = text.trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return {}; } });
  const bad = lines.find((l) => l.error);
  if (bad) throw new Error(`the Sprite could not run a step: ${bad.error.message || bad.error}`);
  const end = lines.find((l) => l.type === 'exec');
  if (!end) throw new Error('the Sprite stopped answering');
  return end;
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

function parseReport(r, phase) {
  try { const j = JSON.parse(r.stdout.trim().split('\n').pop()); if (j.version === 1) return j; } catch {}
  return { error: `No readable report came back from the ${phase} step.` };
}

async function checkOnSprite(file, { onStep = () => {} } = {}) {
  const name = `scudo-chamber-${crypto.randomBytes(4).toString('hex')}`;
  const ext = /\.zip$/i.test(file) ? 'zip' : 'tgz';
  const engine = execFileSync('tar', ['-C', path.join(__dirname, '..'), '-czf', '-', 'chamber']);
  let made = false;
  try {
    onStep('Creating a throwaway Sprite');
    made = true; // even a failed create may leave one behind
    await api('POST', '/sprites', { name });
    onStep('Setting up the chamber');
    await put(name, '/tmp/engine.tgz', engine);
    await exec(name, 'mkdir -p -m700 /opt/scudo && tar xzf /tmp/engine.tgz -C /opt/scudo');
    const before = await openWays(name);
    if (!before.length) throw new Error('the lock test found no way out before locking, so its result would mean nothing');
    await setPolicy(name, SETUP_ONLY);
    const s = await exec(name, '{ command -v strace || { apt-get update -qq && apt-get install -y -qq strace; }; } >/dev/null 2>&1 && command -v strace', 180000);
    if (s.exit_status !== 0) throw new Error('the chamber tools could not be installed');
    onStep('Downloading packages, with install scripts off');
    await setPolicy(name, REGISTRY_ONLY);
    await put(name, `/opt/scudo/project.${ext}`, fs.readFileSync(file));
    const deps = parseReport(await exec(name, `cd /opt/scudo && ${NODE} chamber/run.js project.${ext} --phase deps --root ${ROOT}`, 420000), 'download');
    if (deps.error) return deps;
    onStep('Cutting the internet and testing the lock');
    await setPolicy(name, DENY_ALL);
    const leaks = await openWays(name);
    if (leaks.length) throw new Error(`the network lock leaks (${leaks.join(', ')}), so the project was not run`);
    onStep('Running the project');
    const live = parseReport(await exec(name, `cd /opt/scudo && ${NODE} chamber/run.js project.${ext} --phase offline --root ${ROOT}`, 590000), 'offline');
    if (live.error) return live;
    return { ...live, phase: 'all', sprite: name, lock: { before, after: leaks }, stages: [...deps.stages, ...live.stages], problems: [...new Set([...deps.problems, ...live.problems])] };
  } catch (e) {
    return { error: e.message };
  } finally {
    if (made) { onStep('Destroying the Sprite'); await api('DELETE', `/sprites/${name}`).catch((e) => { if (!/HTTP 404/.test(e.message)) onStep(`WARNING: ${name} was not deleted: ${e.message}`); }); }
  }
}

module.exports = { checkOnSprite };
if (require.main === module) {
  const t0 = Date.now();
  checkOnSprite(process.argv[2], { onStep: (s) => console.error(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s  ${s}`) }).then((report) => {
    const j = judge(report);
    console.log(process.argv.includes('--json') ? JSON.stringify({ ...j, report }, null, 2) : render(j));
    process.exitCode = { caught: 1, suspicious: 1, could_not_check: 3, nothing_seen: 0 }[j.verdict];
  });
}
