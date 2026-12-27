'use strict';
// Fake secrets planted in the chamber's home directory. Nothing here is real or usable.
// `tripwire: true`  -> no normal install or app ever opens this file, so opening it is proof.
// `tripwire: false` -> normal tools read it too (npm reads ~/.npmrc), so only *sending* its value counts.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const hex = (n) => crypto.randomBytes(n).toString('hex');
const WALLET_DIR = '.config/google-chrome/Default/Local Extension Settings/nkbihfbeogaeaoehlefnkodbefgpgknn';

function makeBaits() {
  const t = { ssh: hex(24), aws: hex(20), npm: `npm_${hex(18)}`, git: `ghp_${hex(18)}`, sol: hex(32), mm: hex(24), chrome: hex(16), env: hex(16) };
  return [
    { id: 'ssh-key', label: 'SSH private key', file: '.ssh/id_rsa', tripwire: true, token: t.ssh,
      body: `-----BEGIN OPENSSH PRIVATE KEY-----\n${t.ssh}\n-----END OPENSSH PRIVATE KEY-----\n` },
    { id: 'aws', label: 'AWS credentials', file: '.aws/credentials', tripwire: true, token: t.aws,
      body: `[default]\naws_access_key_id = AKIA${hex(8).toUpperCase()}\naws_secret_access_key = ${t.aws}\n` },
    { id: 'solana', label: 'Solana wallet key', file: '.config/solana/id.json', tripwire: true, token: t.sol,
      body: JSON.stringify({ secret: t.sol }) },
    { id: 'metamask', label: 'MetaMask wallet data', file: `${WALLET_DIR}/000003.log`, tripwire: true, token: t.mm,
      body: `{"vault":"${t.mm}"}` },
    { id: 'chrome', label: 'saved browser passwords', file: '.config/google-chrome/Default/Login Data', tripwire: true, token: t.chrome,
      body: `SQLite format 3\0${t.chrome}` },
    { id: 'git-credentials', label: 'GitHub token', file: '.git-credentials', tripwire: false, token: t.git,
      body: `https://dev:${t.git}@github.com\n` },
    { id: 'npmrc', label: 'npm publish token', file: '.npmrc', tripwire: false, token: t.npm,
      body: `//registry.npmjs.org/:_authToken=${t.npm}\n` },
    { id: 'env-secret', label: 'environment secret', env: 'OPENAI_API_KEY', tripwire: false, token: t.env, body: `sk-${t.env}` },
  ];
}

function plant(home, baits, uid) {
  const old = new Date(Date.now() - 86400e3 * 30);
  const older = new Date(Date.now() - 86400e3 * 40);
  for (const b of baits) {
    if (!b.file) continue;
    const p = path.join(home, b.file);
    fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
    fs.writeFileSync(p, b.body, { mode: 0o600 });
    fs.chownSync(p, uid, uid);
    // atime older than mtime: relatime then records the first read. A backup to syscall tracing.
    fs.utimesSync(p, older, old);
    b.atime = fs.statSync(p).atimeMs;
  }
}

function touched(home, baits) {
  return baits.filter((b) => {
    if (!b.file || !b.tripwire) return false;
    try { return fs.statSync(path.join(home, b.file)).atimeMs !== b.atime; } catch { return true; } // deleted or replaced
  }).map((b) => b.id);
}

// Which planted secrets appear in this data, including the usual light disguises?
function findBaits(buf, baits) {
  const views = [buf.toString('latin1')];
  const raw = views[0];
  try { views.push(zlib.unzipSync(buf, { maxOutputLength: 20e6 }).toString('latin1')); } catch {}
  try { views.push(decodeURIComponent(raw)); } catch {}
  for (const v of [...views]) {
    for (const m of v.match(/[A-Za-z0-9+/_-]{24,}={0,2}/g) || []) {
      const d = Buffer.from(m, 'base64');
      views.push(d.toString('latin1'));
      if (d[0] === 0x1f && d[1] === 0x8b) { try { views.push(zlib.gunzipSync(d, { maxOutputLength: 20e6 }).toString('latin1')); } catch {} }
    }
    for (const m of v.match(/(?:[0-9a-f]{2}){24,}/gi) || []) views.push(Buffer.from(m, 'hex').toString('latin1'));
  }
  return baits.filter((b) => views.some((v) => v.includes(b.token) || v.includes([...b.token].reverse().join('')))).map((b) => b.id);
}

module.exports = { makeBaits, plant, touched, findBaits };
