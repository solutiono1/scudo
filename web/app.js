'use strict';
// Everything in a report was influenced by untrusted code, so it is only ever set as text.
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const cap = (s) => (s.startsWith('npm') ? s : s.charAt(0).toUpperCase() + s.slice(1));

const BAITS = ['SSH private key', 'AWS credentials', 'Solana wallet key', 'MetaMask wallet data', 'saved browser passwords', 'GitHub token', 'npm publish token', 'environment secret'].map((label) => ({ label, state: 'untouched' }));
const STEPS = [['fetch', 'Fetch the project'], ['create', 'Start a throwaway computer'], ['setup', 'Plant fake passwords'], ['download', 'Download packages'], ['lock', 'Cut the internet'], ['run', 'Run the project']];
const VERDICT = {
  caught: ['Caught. Do not run this on your computer.', ''],
  suspicious: ['Suspicious. Do not run this yet.', 'It did things an ordinary coding test has no need to do. They are listed below.'],
  could_not_check: ['Could not fully check. Treat it as unsafe.', 'Part of the project did not run, so its real behaviour may not have been seen.'],
  nothing_seen: ['Nothing seen so far. That is not proof it is safe.', 'It ran without going near the fake passwords. Malware can wait or hide, so still keep it off your main computer.'],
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

function fail(message) { $('error').textContent = message; $('error').hidden = false; for (const b of document.querySelectorAll('#home button')) b.disabled = false; }
async function send(path, options) {
  $('error').hidden = true;
  for (const b of document.querySelectorAll('#home button')) b.disabled = true;
  try {
    const r = await fetch(path, { method: 'POST', ...options });
    const j = await r.json();
    if (!r.ok) return fail(j.error);
    history.pushState(null, '', `/r/${j.id}`); route();
  } catch { fail('Scudo could not be reached. Check your connection and try again.'); }
}
const sendJson = (body) => send('/api/checks', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
function sendFile(f) {
  if (!f) return;
  if (f.size > 30 * 1024 * 1024) return fail('That file is over 30 MB, which is more than Scudo can check.');
  send(`/api/checks?name=${encodeURIComponent(f.name)}`, { headers: { 'Content-Type': 'application/octet-stream' }, body: f });
}

function drawRunning(c) {
  const r = c.result; const at = STEPS.findIndex(([id]) => id === c.step);
  $('verdict').className = 'verdict';
  $('headline').textContent = c.status === 'waiting' ? 'Waiting for a free computer' : c.step === 'destroy' ? 'Destroying the computer' : 'Running it so you don\u2019t have to';
  $('meaning').textContent = c.status === 'waiting' ? (c.ahead ? `Checks ahead of yours: ${c.ahead}.` : 'Yours is next.') : 'This takes about a minute. You can close this page and come back to the same link.';
  $('steps').hidden = false;
  $('steps').replaceChildren(...STEPS.map(([, t], i) => { const li = el('li', t, c.step === 'destroy' || i < at ? 'past' : i === at ? 'on' : ''); if (i === at) li.setAttribute('aria-current', 'step'); return li; }));
  $('now').hidden = !(c.now && (c.step === 'run' || c.step === 'download')); $('now').textContent = c.now || '';
  cabinet((r && r.baits) || [], (r && r.attempts) || [], r && r.lock ? `Cut off. ${r.lock.before} ways out worked before, ${r.lock.after} work now.` : 'Not cut off yet, so the project is not allowed to run.');
  $('report').hidden = true;
}

function drawDone(c) {
  const r = c.result; const [head, meaning] = VERDICT[r.verdict];
  $('verdict').className = `verdict ${r.verdict}`;
  $('headline').textContent = head;
  const did = new Set(r.findings.map((f) => f.rule));
  const caught = [did.has('bait-sent') ? 'It tried to send private data to a stranger.' : did.has('bait-read') ? 'It opened private files it had no reason to touch.' : '', did.has('ran-remote-code') ? 'It let a stranger\u2019s server run code on the computer.' : '', did.has('bait-sent') || did.has('bait-read') ? 'What it took was fake, and nothing got out.' : 'The server was ours, so no harm was done.'].filter(Boolean).join(' ');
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
  $('report').hidden = false;
}

let turn = 0;
async function route() {
  const mine = ++turn;
  const m = location.pathname.match(/^\/r\/([^/]+)$/);
  $('home').hidden = !!m; $('check').hidden = !m; $('report').hidden = true;
  document.querySelector('.cabinet').hidden = false;
  $('attempts').replaceChildren();
  for (const b of document.querySelectorAll('#home button')) b.disabled = false;
  if (!m) { document.title = 'Scudo: open the take-home here first'; cabinet(BAITS, [], 'The project is cut off from it before it runs. Whatever it tries to send stops at this wall, and you see it here.'); return; }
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

$('form').addEventListener('submit', (e) => { e.preventDefault(); const url = $('url').value.trim(); if (url) sendJson({ url }); else { fail('Paste the link to the repo first.'); $('url').focus(); } });
$('pick').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { sendFile(e.target.files[0]); e.target.value = ''; });
for (const b of document.querySelectorAll('[data-sample]')) b.addEventListener('click', () => sendJson({ sample: b.dataset.sample }));
$('copy').addEventListener('click', async () => {
  let t = 'Report link copied'; try { await navigator.clipboard.writeText(location.href); } catch { t = 'Copy it from the address bar'; }
  $('copy').textContent = t; setTimeout(() => { $('copy').textContent = 'Copy report link'; }, 2500);
});
let depth = 0;
const dragging = (e) => !$('home').hidden && [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', (e) => { if (dragging(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', () => { if (depth && !--depth) $('drop').hidden = true; });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); depth = 0; $('drop').hidden = true; if (dragging(e)) sendFile(e.dataTransfer.files[0]); });
addEventListener('popstate', route);
route();
