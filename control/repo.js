'use strict';
// Turns a link to a public repo into the bytes of its archive. Only known code hosts are contacted,
// at addresses built here, so a pasted link can never point this server at anything else.
const https = require('https');
const MAX_BYTES = 30 * 1024 * 1024;
const PART = /^[\w.-]{1,100}$/;
const problem = (message) => Object.assign(new Error(message), { friendly: true });

function parseRepo(input) {
  let s = String(input || '').trim().replace(/^git clone\s+/, '');
  const ssh = s.match(/^(?:ssh:\/\/)?git@([\w.-]+)[:/](.+)$/);
  if (ssh) s = `https://${ssh[1]}/${ssh[2]}`;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let u; try { u = new URL(s); } catch { throw problem('That is not a link. Paste one like https://github.com/company/project.'); }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  let parts; try { parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { throw problem('That link could not be read.'); }
  let repo; let rest;
  if (host === 'gitlab.com') {
    const dash = parts.indexOf('-');
    repo = dash < 0 ? parts : parts.slice(0, dash);
    rest = dash < 0 ? [] : parts.slice(dash + 1);
  } else if (host === 'github.com' || host === 'bitbucket.org') { repo = parts.slice(0, 2); rest = parts.slice(2); }
  else throw problem('Scudo can fetch from GitHub, GitLab and Bitbucket. For anything else, download the project and upload it as a .zip.');
  if (repo.length) repo[repo.length - 1] = repo.at(-1).replace(/\.git$/, '');
  if (repo.length < 2 || repo.length > 8 || !repo.every((p) => PART.test(p) && !/^\.+$/.test(p))) throw problem('That link does not point to a repo. It should look like https://github.com/company/project.');
  const refs = [];
  if (['tree', 'blob', 'src', 'commit'].includes(rest[0]) && rest[1]) {
    const full = rest.slice(1);
    if (!full.every((p) => /^[\w.@+#-]{1,200}$/.test(p) && !/^\.+$/.test(p))) throw problem('That branch name could not be read. Paste the link to the repo itself.');
    refs.push(full[0]); // a folder link names the branch first; a branch may also contain slashes
    if (full.length > 1) refs.push(full.join('/'));
  } else refs.push('HEAD');
  return { host, repo, refs, name: repo.join('/') };
}

function archiveUrl({ host, repo }, ref) {
  const r = repo.map(encodeURIComponent).join('/'); const v = ref.split('/').map(encodeURIComponent).join('/');
  if (host === 'github.com') return `https://codeload.github.com/${r}/tar.gz/${v}`;
  if (host === 'gitlab.com') return `https://gitlab.com/${r}/-/archive/${v}/project.tar.gz`;
  return `https://bitbucket.org/${r}/get/${v}.tar.gz`;
}

async function readLimited(stream, max = MAX_BYTES) {
  const chunks = []; let n = 0;
  for await (const c of stream) { n += c.length; if (n > max) throw problem(`That project is over ${max / 1048576} MB, which is more than Scudo can check.`); chunks.push(c); }
  return Buffer.concat(chunks);
}
const isArchive = (b) => (b[0] === 0x1f && b[1] === 0x8b) || b.subarray(0, 4).toString('latin1') === 'PK\x03\x04';

// A plain request, not fetch(): fetch adds browser headers, and GitLab then refuses the download as
// hotlinking. Redirects are not followed, so the address stays one that was built above.
const download = (url) => new Promise((ok, fail) => {
  const req = https.get(url, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'scudo' } }, (res) => ok({ ok: res.statusCode === 200, body: res }));
  req.on('error', fail);
});
async function fetchRepo(parsed, get = download) {
  for (const ref of parsed.refs) {
    let r;
    try { r = await get(archiveUrl(parsed, ref)); } catch { continue; }
    if (!r.ok || !r.body) { if (r.body && r.body.destroy) r.body.destroy(); continue; }
    const b = await readLimited(r.body);
    if (isArchive(b)) return b;
  }
  throw problem(`${parsed.name} could not be fetched. It may be private or misspelled. If you can open it, download it as a .zip and upload it here.`);
}
module.exports = { parseRepo, archiveUrl, fetchRepo, readLimited, isArchive, MAX_BYTES };
