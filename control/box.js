'use strict';
// Watches one folder, "Scudo", in the Box account of whoever runs this copy. A project dropped there
// is checked, and a plain text report is put beside it. Box is reached through the Sprites connector,
// so there is no Box key on this machine. Projects from the web page never go to Box.
const fs = require('fs');
const { readLimited, isArchive } = require('./repo');

const LIST = 'http://sprite.internal/v1/gateway/list';
const FOLDER = 'Scudo';
const PROJECT = /\.(?:zip|tgz|tar\.gz)$/i;
const LABEL = { caught: 'CAUGHT, do not run', suspicious: 'Suspicious', could_not_check: 'Could not fully check', nothing_seen: 'Nothing seen so far' };
const MEANS = {
  caught: 'Do not run this project, or open it in VS Code. It went for private data. The data was fake, and nothing got out.',
  suspicious: 'Do not run this project until you know why it did the things below.',
  could_not_check: 'Scudo could not see everything this project does. Treat it as unchecked.',
  nothing_seen: 'Nothing bad was seen. That is not proof it is safe. Malware can wait or hide.',
};

// Text from the project ends up here, so keep each piece on one line and drop control characters.
const line = (s) => String(s ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').slice(0, 300);
function reportText(name, c) {
  const r = c.result; const touched = (r.baits || []).filter((b) => b.state !== 'untouched');
  const part = (title, rows) => (rows.length ? ['', title, ...rows.map((x) => `- ${x}`)] : []);
  return [`Scudo report: ${LABEL[r.verdict]}`, line(name), new Date(c.finished || Date.now()).toISOString().replace('T', ' ').slice(0, 16) + ' UTC', '', MEANS[r.verdict],
    ...part('What it did', (r.findings || []).map((f) => `${line(f.title)}${f.when ? `, ${line(f.when)}` : ''}${f.detail ? ` (${line(f.detail)})` : ''}`)),
    ...part('Fake secrets it touched', touched.map((b) => `${line(b.label)}: ${b.state === 'sent' ? 'tried to send it' : 'opened it'}`)),
    ...part('What could not be checked', (r.problems || []).map(line)),
    '', 'To check it again, upload it again under a new name.', ''].join('\n');
}

function createBox({ check, stateFile, get = fetch, maxBytes = 50 * 1048576 }) {
  const read = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } };
  const save = (s) => { fs.writeFileSync(`${stateFile}.tmp`, JSON.stringify(s), { mode: 0o600 }); fs.renameSync(`${stateFile}.tmp`, stateFile); };
  const send = (url, o = {}) => get(url, { signal: AbortSignal.timeout(60000), ...o });
  async function call(url, o) {
    const r = await send(url, o);
    if (!r.ok) throw Object.assign(new Error(`Box answered ${r.status} to ${(o && o.method) || 'GET'} ${new URL(url).pathname.replace(/^.*\/box\/[^/]+/, '')}: ${(await r.text()).slice(0, 200)}`), { status: r.status });
    return r;
  }
  async function connection() {
    const j = await (await call(LIST)).json();
    const c = (j.connections || []).find((x) => x.provider === 'box');
    return c && c.gateway_base_url.replace(/\/$/, '');
  }
  async function items(base, id) {
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const j = await (await call(`${base}/2.0/folders/${id}/items?fields=type,id,name,size,sha1&limit=1000&offset=${offset}`)).json();
      all.push(...j.entries);
      if (!j.entries.length || all.length >= j.total_count) return all;
    }
  }
  async function folder(base) {
    const f = (await items(base, 0)).find((x) => x.type === 'folder' && x.name === FOLDER);
    if (f) return f.id;
    return (await (await call(`${base}/2.0/folders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, parent: { id: '0' } }) })).json()).id;
  }
  async function download(base, f) {
    const problem = (m) => Object.assign(new Error(m), { friendly: true });
    if (f.size > maxBytes) throw problem(`That file is over ${maxBytes / 1048576} MB, which is more than Scudo can check.`);
    const bytes = await readLimited((await call(`${base}/2.0/files/${f.id}/content`)).body, maxBytes);
    if (!isArchive(bytes)) throw problem('That file is not a .zip or .tgz.');
    return bytes;
  }
  async function upload(base, parent, name, text) {
    const form = new FormData();
    form.append('attributes', JSON.stringify({ name, parent: { id: parent } })); // Box needs this part first
    form.append('file', new Blob([text], { type: 'text/plain' }), name);
    try { await call(`${base}/api/2.0/files/content`, { method: 'POST', body: form }); } catch (e) { if (e.status !== 409) throw e; } // 409: it is already there
  }

  async function sync() {
    const base = await connection();
    if (!base) return { connected: false, checked: 0 };
    const id = await folder(base); const state = read(); let checked = 0;
    const files = (await items(base, id)).filter((f) => f.type === 'file' && PROJECT.test(f.name));
    for (const k of Object.keys(state)) if (!files.some((f) => f.id === k)) delete state[k];
    for (const f of files) {
      let s = state[f.id];
      if (!s || s.sha1 !== f.sha1) {
        const c = await check(f.name, () => download(base, f));
        if (!c) break; // full, or at today's limit. The file is still there next time
        s = state[f.id] = { sha1: f.sha1, name: `${f.name} - ${LABEL[c.result.verdict]}.txt`, text: reportText(f.name, c) };
        save(state); checked++;
      }
      if (s.text) { await upload(base, id, s.name, s.text); delete s.text; } // if this fails, only the upload is tried again
      save(state);
    }
    save(state);
    return { connected: true, checked };
  }
  let going = null; let last = 0;
  const now = () => (going ||= sync().finally(() => { going = null; last = Date.now(); }));
  return { sync: now, soon: () => { if (!going && Date.now() - last > 60000) now().catch((e) => console.error(`Box: ${e.message}`)); } };
}
module.exports = { createBox, reportText };
