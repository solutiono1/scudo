'use strict';
// Everything in a report was influenced by untrusted code, so it is only ever set as text.
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const cap = (s) => (s.startsWith('npm') ? s : s.charAt(0).toUpperCase() + s.slice(1));

// Dot art: one path per colour, where every dot is a zero-length line with a round cap.
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const dot = (x, y) => `M${x * 10 + 5} ${y * 10 + 5}h.01`;
const layer = (cls, d, size = 8.8) => svg('path', { class: `d d-${cls}`, d, 'stroke-width': size });
function draw(target, name, ox = 0, oy = 0) {
  const d = {};
  ART[name].forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') d[c] = (d[c] || '') + dot(x + ox, y + oy); }));
  target.append(...Object.entries(d).map(([c, path]) => layer(c, path)));
}
function art(target, name) { target.replaceChildren(); target.setAttribute('viewBox', `0 0 ${ART[name][0].length * 10} ${ART[name].length * 10}`); draw(target, name); }

function scene() {
  const s = $('scene'); const W = 260; const H = 46; const HX = 88; const HY = 2; const WX = 161; const WW = 9;
  s.setAttribute('viewBox', `0 0 ${W * 10} ${H * 10}`); s.setAttribute('preserveAspectRatio', 'xMidYMax slice');
  const taken = (x, y) => (x >= WX && x < WX + WW) || (ART.horse[y - HY]?.[x - HX] || '.') !== '.';
  for (let y = 0; y < H; y++) { let d = ''; for (let x = 0; x < W; x++) if (!taken(x, y)) d += dot(x, y); s.append(layer(y > H - 4 ? 'g' : 'f', d, Math.min(7.6, 1 + y * .62))); }
  draw(s, 'horse', HX, HY);
  const wall = { k: '', h: '', f: '' }; // bricks: ink, orange mortar, light on the side that gets hit
  for (let y = 0; y < H; y++) for (let x = 0; x < WW; x++) { const course = Math.floor(y / 4); const mortar = y % 4 === 3 || x === (course % 2 ? 2 : 6); wall[mortar ? 'f' : x === 0 || (x === 1 && y % 2) ? 'h' : 'k'] += dot(WX + x, y); }
  s.append(...Object.entries(wall).map(([c, d]) => layer(c, d)));
  const key = [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2], [3, 1], [4, 1], [5, 1], [6, 1], [6, 2], [4, 2]];
  const edge = new Set(key.flatMap(([x, y]) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((k) => `${x + i},${y + k}`)))); // an ink outline
  const at = (cells) => cells.map(([x, y]) => dot(HX + 58 + x, 10 + y)).join('');
  const loot = svg('g', { class: 'loot' });
  loot.append(layer('k', at([...edge].map((c) => c.split(',').map(Number))), 10.5), layer('y', at(key)));
  const tip = svg('g', { class: 'tip', transform: `translate(${(WX + WW + 2) * 10} 88)` });
  const a = svg('text', { x: 16, y: 29 }); a.textContent = 'Your SSH key'; const b = svg('text', { x: 16, y: 51 }); b.textContent = 'Fake, and it went nowhere';
  tip.append(svg('rect', { width: 206, height: 68, rx: 6 }), a, b);
  s.append(loot, tip);
}

// Real screenshots of the three sample reports. Retake them with web/tools/shots.js.
const DEMO = {
  'open-folder': 'A Scudo report: Caught. The project tried to send MetaMask wallet data, and the wall stopped it.',
  'install-thief': 'A Scudo report: Caught. The project tried to send the SSH private key, and the wall stopped it.',
  clean: 'A Scudo report: Nothing seen so far. No fake key was touched.',
};
let sample = 'open-folder';
function demo(id) {
  sample = id;
  for (const t of document.querySelectorAll('[data-tab]')) { const on = t.dataset.tab === id; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; }
  $('window').setAttribute('aria-labelledby', `t-${id}`);
  $('shot-m').srcset = `/shots/${id}-phone.webp`; $('shot').src = `/shots/${id}.webp`; $('shot').alt = DEMO[id];
}

// This browser remembers two things: that the notice was read, and the keys that delete its own reports.
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, drop: (k) => { try { localStorage.removeItem(k); } catch {} } };

const BAITS = ['SSH private key', 'AWS credentials', 'Solana wallet key', 'MetaMask wallet data', 'saved browser passwords', 'GitHub token', 'npm publish token', 'environment secret'].map((label) => ({ label, state: 'untouched' }));
const STEPS = [['fetch', 'Fetch the project'], ['create', 'Start a throwaway computer'], ['setup', 'Plant fake passwords'], ['download', 'Download packages'], ['lock', 'Cut the internet'], ['run', 'Run the project']];
const VERDICT = {
  caught: ['Caught. Don\u2019t run this.', ''],
  suspicious: ['Suspicious. Don\u2019t run this yet.', 'It did things a coding test has no need to do.'],
  could_not_check: ['Couldn\u2019t fully check it', 'Part of it never ran, so we can\u2019t say what it would do.'],
  nothing_seen: ['Nothing seen so far', 'That is not proof it is safe. Malware can wait or hide.'],
};
const TODO = {
  caught: ['What to do now', ["Don't open the folder in VS Code either. Some of these attacks need nothing more.", 'If you already ran it, disconnect that computer. From another device, change your passwords, replace your keys and tokens, and move any crypto to a new wallet.', 'Report the repo to its host, and the recruiter to the site where they found you.']],
  suspicious: ['What to do now', ['Ask the recruiter why the project does this, and check the answer with someone you trust.', "Look the company up yourself and write to it through its own website, not the recruiter's link."]],
  could_not_check: ['What to do now', ['Read what was not checked, below.', 'If you have to run it, use a computer or virtual machine with no passwords, keys or wallets on it.']],
  nothing_seen: ['Before you start', ['Do the work on a computer or virtual machine with no passwords, keys or wallets on it.', 'Check it again if they send you a new version.']],
};
const WHEN = { 'open-folder': 'When you open the folder in VS Code', 'package-install': 'While its packages install', install: 'During npm install', start: 'When the app starts', test: 'When the tests run' };

function cabinet(baits, attempts, note) {
  $('baits').replaceChildren(...(baits.length ? baits : BAITS).map((b) => {
    const s = { sent: ', tried to send it', opened: ', opened' }[b.state];
    const li = el('li', undefined, s ? 'hit' : ''); li.append(el('span', cap(b.label) + (s || ''))); return li;
  }));
  const known = new Set([...$('attempts').children].map((c) => c.dataset.host));
  $('attempts').replaceChildren(...attempts.map((a) => {
    const li = el('li', undefined, `${a.sent.length ? 'sent' : ''} ${known.has(a.host) ? '' : 'fresh'}`); li.dataset.host = a.host;
    const where = el('div', a.host, 'where'); where.append(el('small', a.port ? `port ${a.port}, blocked` : 'blocked'));
    li.append(el('div', a.sent.length ? `Your ${a.sent.join(', ')}` : 'Tried to connect', 'what'), where); return li;
  }));
  $('outside-note').textContent = note;
}

function fail(message) { $('error').textContent = message; $('error').hidden = false; $('error').scrollIntoView({ block: 'center' }); for (const b of document.querySelectorAll('#home button')) b.disabled = false; }
async function send(path, options) {
  $('error').hidden = true;
  for (const b of document.querySelectorAll('#home button')) b.disabled = true;
  try {
    const r = await fetch(path, { method: 'POST', ...options });
    const j = await r.json();
    if (!r.ok) return fail(j.error);
    if (j.deleteKey) store.set(`delete:${j.id}`, j.deleteKey);
    history.pushState(null, '', `/r/${j.id}`); route();
  } catch { fail('Scudo could not be reached. Check your connection and try again.'); }
}
const sendJson = (body) => send('/api/checks', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const agreed = () => { if ($('agree').checked) return true; fail('Tick the box first: you need to be 16 or older and agree to the terms.'); $('agree').focus({ preventScroll: true }); return false; };
function sendFile(f) {
  if (!f || !agreed()) return;
  if (f.size > 30 * 1024 * 1024) return fail('That file is over 30 MB, which is more than Scudo can check.');
  send(`/api/checks?agree=1&name=${encodeURIComponent(f.name)}`, { headers: { 'Content-Type': 'application/octet-stream' }, body: f });
}

let shown = ''; const mood = (name) => { if (shown !== name) art($('mood'), shown = name); };
function drawRunning(c) {
  const r = c.result; const at = STEPS.findIndex(([id]) => id === c.step);
  $('verdict').className = 'verdict'; mood('horse');
  $('headline').textContent = c.status === 'waiting' ? 'Waiting for a free computer' : c.step === 'destroy' ? 'Destroying the computer' : 'Letting it try';
  $('meaning').textContent = c.status === 'waiting' ? (c.ahead ? `Checks ahead of yours: ${c.ahead}.` : 'Yours is next.') : 'About a minute. You can close this page and come back.';
  $('steps').hidden = false;
  $('steps').replaceChildren(...STEPS.map(([, t], i) => { const li = el('li', t, c.step === 'destroy' || i < at ? 'past' : i === at ? 'on' : ''); if (i === at) li.setAttribute('aria-current', 'step'); return li; }));
  $('now').hidden = !(c.now && (c.step === 'run' || c.step === 'download')); $('now').textContent = c.now || '';
  cabinet((r && r.baits) || [], (r && r.attempts) || [], r && r.lock ? `Cut off. ${r.lock.before} ways out worked before, ${r.lock.after} work now.` : 'Not cut off yet, so the project is not allowed to run.');
  $('report').hidden = true;
}

function drawDone(c) {
  const r = c.result; const [head, meaning] = VERDICT[r.verdict];
  $('verdict').className = `verdict ${r.verdict}`; mood(r.verdict === 'nothing_seen' || r.verdict === 'could_not_check' ? 'magnifier' : 'horse');
  $('headline').textContent = head;
  const did = new Set(r.findings.map((f) => f.rule));
  const caught = [did.has('bait-sent') ? 'It tried to send private data to a stranger.' : did.has('bait-read') ? 'It opened private files it had no reason to touch.' : '', did.has('ran-remote-code') ? 'It let a stranger\u2019s server run code on the computer.' : '', did.has('bait-sent') || did.has('bait-read') ? 'It was fake, and nothing got out.' : 'The server was ours, so no harm was done.'].filter(Boolean).join(' ');
  $('meaning').textContent = !r.stages.length ? r.problems[0] : r.verdict === 'caught' ? caught : meaning;
  $('steps').hidden = true; $('now').hidden = true;
  document.querySelector('.cabinet').hidden = !r.stages.length;
  cabinet(r.baits, r.attempts, `${r.attempts.length ? 'Nothing arrived.' : 'It never tried to reach it.'}${r.lock ? ` Of ${r.lock.before} ways out we tested, ${r.lock.after} worked.` : ''}`);
  const groups = new Map();
  for (const f of r.findings) groups.set(f.stage, [...(groups.get(f.stage) || []), f]);
  const order = { red: 0, amber: 1, note: 2 };
  const parts = Object.keys(WHEN).filter((k) => groups.has(k)).map((k) => {
    const g = el('div', undefined, 'group'); g.append(el('h2', WHEN[k]));
    for (const f of groups.get(k).sort((a, b) => order[a.level] - order[b.level])) { const d = el('div', undefined, `finding ${f.level}`); d.append(el('h3', f.title), el('p', f.detail)); g.append(d); }
    return g;
  });
  if (!parts.length) {
    const g = el('div', undefined, 'group'); g.append(el('h2', r.stages.length ? 'What it ran' : 'Nothing was run'));
    for (const s of r.stages.filter((x) => x.name !== 'download')) { const d = el('div', undefined, 'finding'); d.append(el('h3', WHEN[s.name] || s.name), el('p', `${s.label} (${s.seconds}s)`)); g.append(d); }
    parts.push(g);
  }
  $('findings').replaceChildren(...parts);
  const list = (title, items) => { const u = el('ul'); u.append(...items.map((t) => el('li', t))); return [el('h2', title), u]; };
  $('todo').replaceChildren(...list(...TODO[r.verdict]));
  $('gaps').replaceChildren(...(r.stages.length && r.problems.length ? list('Not checked', r.problems) : []));
  $('delete').hidden = !store.get(`delete:${c.id}`); $('delete').textContent = 'Delete this report';
  $('report').hidden = false;
}

let turn = 0;
async function route() {
  const mine = ++turn; path = location.pathname;
  const m = location.pathname.match(/^\/r\/([^/]+)$/);
  $('home').hidden = !!m; $('check').hidden = !m; $('report').hidden = true;
  document.querySelector('.cabinet').hidden = false;
  $('attempts').replaceChildren(); $('error').hidden = true;
  for (const b of document.querySelectorAll('#home button')) b.disabled = false;
  if (!m) { document.title = 'Scudo: that coding test might be a trap'; if (location.hash === '#url') $('url').focus(); return; }
  const key = location.hash.match(/^#delete=([\w-]{22})$/); // a check started by a coding agent hands over its delete key here
  if (key) { store.set(`delete:${m[1]}`, key[1]); history.replaceState(null, '', location.pathname); }
  window.scrollTo(0, 0);
  $('subject').textContent = ''; $('headline').textContent = 'Opening the report'; $('meaning').textContent = ''; $('steps').hidden = true; $('now').hidden = true;
  cabinet(BAITS, [], '');
  let misses = 0; let last = '';
  while (mine === turn) {
    try {
      const r = await fetch(`/api/checks/${m[1]}`); const c = await r.json();
      if (mine !== turn) return;
      if (r.status === 404) { $('headline').textContent = 'There is no report at this link'; $('meaning').textContent = 'Check that you copied all of it, or start a new check.'; document.querySelector('.cabinet').hidden = true; return; }
      if (!r.ok) throw new Error();
      misses = 0;
      const seen = JSON.stringify(c);
      if (seen !== last) {
        last = seen;
        $('subject').textContent = c.status === 'done' ? `${c.name}, checked ${new Date(c.finished || c.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : c.name;
        document.title = `${c.name} - Scudo`;
        if (c.status === 'done') { drawDone(c); return; }
        drawRunning(c);
      }
    } catch { if (++misses > 4 && mine === turn) $('meaning').textContent = 'Lost contact with Scudo. Still trying.'; }
    await new Promise((ok) => setTimeout(ok, 1000));
  }
}

$('form').addEventListener('submit', (e) => { e.preventDefault(); const url = $('url').value.trim(); if (url) { if (agreed()) sendJson({ url, agree: true }); } else { fail('Paste the link to the repo first.'); $('url').focus(); } });
$('pick').addEventListener('click', () => { if (agreed()) $('file').click(); });
$('agree').addEventListener('change', () => { $('error').hidden = true; });
$('file').addEventListener('change', (e) => { sendFile(e.target.files[0]); e.target.value = ''; });
$('live').addEventListener('click', () => sendJson({ sample }));
const tabs = [...document.querySelectorAll('[data-tab]')];
for (const t of tabs) {
  t.addEventListener('click', () => demo(t.dataset.tab));
  t.addEventListener('keydown', (e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return; const n = tabs[(tabs.indexOf(t) + by + tabs.length) % tabs.length]; demo(n.dataset.tab); n.focus(); });
}
for (const a of document.querySelectorAll('[data-check]')) a.addEventListener('click', (e) => { if ($('home').hidden) return; e.preventDefault(); window.scrollTo(0, 0); $('url').focus({ preventScroll: true }); });
$('copy').addEventListener('click', async () => {
  let t = 'Report link copied'; try { await navigator.clipboard.writeText(location.href); } catch { t = 'Copy it from the address bar'; }
  $('copy').textContent = t; setTimeout(() => { $('copy').textContent = 'Copy report link'; }, 2500);
});
$('mcp-copy').addEventListener('click', async () => {
  let t = 'Copied'; try { await navigator.clipboard.writeText($('mcp').textContent); } catch { t = 'Select it'; getSelection().selectAllChildren($('mcp')); }
  $('mcp-copy').textContent = t; setTimeout(() => { $('mcp-copy').textContent = 'Copy'; }, 2500);
});
let sure = 0; // deleting takes two clicks
$('delete').addEventListener('click', async () => {
  const id = location.pathname.slice(3);
  if (Date.now() - sure > 5000) { sure = Date.now(); $('delete').textContent = 'Click again to delete it for good'; return; }
  sure = 0;
  try {
    const r = await fetch(`/api/checks/${id}`, { method: 'DELETE', headers: { 'X-Delete-Key': store.get(`delete:${id}`) || '' } });
    if (!r.ok) { $('delete').textContent = (await r.json()).error; return; }
    store.drop(`delete:${id}`); route();
  } catch { $('delete').textContent = 'Scudo could not be reached. Try again.'; }
});
$('notice').hidden = !!store.get('notice');
$('notice-ok').addEventListener('click', () => { store.set('notice', 'read'); $('notice').hidden = true; });
let depth = 0;
const dragging = (e) => !$('home').hidden && [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', (e) => { if (dragging(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', () => { if (depth && !--depth) $('drop').hidden = true; });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); depth = 0; $('drop').hidden = true; if (dragging(e)) sendFile(e.dataTransfer.files[0]); });
let path = location.pathname; // a jump within the page is not a new page
addEventListener('popstate', () => { if (location.pathname !== path) route(); });
for (const a of document.querySelectorAll('[data-art]')) art(a, a.dataset.art);
scene(); demo(sample);
// The browser button opens Scudo with a link filled in. Nothing starts until you press the button here.
const sent = new URLSearchParams(location.search).get('repo');
if (sent && location.pathname === '/') { $('url').value = sent.slice(0, 500); history.replaceState(null, '', '/'); $('agree').focus({ preventScroll: true }); }
route();
