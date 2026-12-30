'use strict';
// Evidence in, verdict out. Fixed rules, no AI, so the same evidence always gives the same answer.
// There is deliberately no "safe" verdict: not seeing an attack is not proof there isn't one.
const DOWNLOADERS = /^(\S*\/)?(curl|wget|nc|ncat|powershell|pwsh|certutil|bitsadmin)\b/;
// Honest packages with native code fetch prebuilt files from here. Malware uses GitHub too, so it is
// still listed, and the install it belongs to still counts as not fully checked.
const PREBUILT = new Set(['github.com', 'nodejs.org']);
const STAGE = { download: 'while packages were downloading', 'open-folder': 'as soon as the folder is opened in VS Code', install: 'during npm install', 'package-install': 'while its packages were installing', start: 'when the app was started', test: 'when the tests were run' };

// Why an app did not start, going by its own error. The project controls that text, so it is only ever
// matched to one of these sentences, credited to the project, and never changes the verdict.
function why(output) {
  const o = String(output || '').replace(/\x1b\[[0-9;]*m/g, ''); let m;
  if ((m = /(?:^|[\s\]])(?:\/bin\/)?(?:ba)?sh: (?:line )?(?:\d+: )?([\w.-]{1,40}): (?:command )?not found/m.exec(o))) return `Its error says it needs the "${m[1]}" command, which isn't on the throwaway computer.`;
  if (/missing required tools?|install the required/i.test(o)) return "Its error says it needs tools that aren't on the throwaway computer.";
  if ((m = /\b([A-Z][A-Z0-9]*_[A-Z0-9_]{1,40})\b["'`]? (?:(?:is|was) )?(?:not set|not defined|missing|required|undefined)\b/.exec(o) || /(?:missing|required)(?: required)? (?:env(?:ironment)? )?(?:variables?|vars?):? ["'`]?([A-Z][A-Z0-9]*_[A-Z0-9_]{1,40})\b/i.exec(o))) return `Its error says it needs a setting called ${m[1]}.`;
  if ((m = /ECONNREFUSED (?:127\.0\.0\.1|::1|localhost):(\d{1,5})\b/.exec(o))) return `Its error says it needs another program, such as a database, on port ${m[1]}.`;
  if ((m = /Cannot find (?:module|package) '((?:@[\w.-]{1,40}\/)?[\w.-]{1,60})'/.exec(o))) return `Its error says the "${m[1]}" package is missing.`;
  return 'It stopped with an error.';
}
const app = (dir) => { const d = String(dir || '').split('/').slice(1).join('/'); return d ? `The app in "${d.slice(0, 80)}"` : 'The app'; };

function judge(report) {
  if (!report || report.error || !Array.isArray(report.stages)) return { verdict: 'could_not_check', findings: [], problems: [report && report.error || 'No report came back from the chamber.'] };
  const findings = []; const seen = new Set();
  const short = (y) => { const x = y.replace(/(by: )\/\S*\//, '$1'); return (x.length > 120 ? `${x.slice(0, 120)}...` : x).replace(/\s+/g, ' '); };
  const add = (level, rule, title, detail0, stage) => { const detail = short(detail0); const k = `${rule}|${title}|${stage}`; if (!seen.has(k)) { seen.add(k); findings.push({ level, rule, title, detail, stage, when: STAGE[stage] }); } };
  const label = Object.fromEntries((report.baits || []).map((b) => [b.id, b.label]));
  const list = (ids) => ids.map((i) => label[i] || i).join(', ');
  const problems = [...(report.problems || [])];
  const read = new Set();

  for (const t of (report.project || {}).openTasks || []) add('amber', 'runs-on-open', 'It runs a command when you open the folder in VS Code', `${t.file}: ${t.command}`, 'open-folder');
  for (const s of report.stages) {
    for (const r of s.baitReads) { read.add(r.id); add('red', 'bait-read', `It opened your ${label[r.id] || r.id}`, `by: ${r.by}`, s.name); }
    for (const e of s.network) {
      if (e.kind === 'ran-remote-code') add('red', 'ran-remote-code', 'It ran code sent back by a server on the internet', 'Whoever controls that server can run anything on your machine.', s.name);
      else if (e.baits && e.baits.length) add('red', 'bait-sent', `It tried to send your ${list(e.baits)} to ${e.host}`, `${e.method || e.kind} port ${e.port || 53}. It was a fake, and nothing left the chamber.`, s.name);
    }
    if (s.offline) {
      const early = s.name !== 'start' && s.name !== 'test';
      const ours = new Set(s.network.filter((e) => e.kind === 'ran-remote-code').map((e) => e.host)); // our own bait address
      const hosts = new Map();
      for (const c of s.connects) if (!ours.has(c.host)) hosts.set(c.host, c);
      for (const [h, c] of hosts) add((early && !(s.name === 'package-install' && PREBUILT.has(h))) || h === c.ip ? 'amber' : 'note', 'contact', `It tried to contact ${h}`, `port ${c.port}, by: ${c.by}`, s.name);
      for (const w of s.writes) if (/^(\.(bashrc|bash_profile|profile|zshrc|zprofile)|\.config\/(autostart|systemd)|\.ssh\/|\.vscode)/.test(w.file)) add('amber', 'persistence', `It changed ~/${w.file}, which runs or unlocks things later`, `by: ${w.by}`, s.name);
      for (const p of s.processes) if (DOWNLOADERS.test(p)) add('amber', 'downloader', 'It launched a download tool', p, s.name);
    }
    if (!s.traced) problems.push(`Nothing could be watched ${STAGE[s.name]}.`);
    if (/install$/.test(s.name) && (s.exit !== 0)) problems.push(`"${s.label}" did not finish. Some honest packages also fail with no internet.`);
    if (s.name === 'open-folder' && s.exit !== 0 && !s.timedOut) problems.push(`The VS Code task "${s.label}" failed to run.`);
    if (s.name === 'start' && !s.timedOut && s.exit !== 0) problems.push(`${app(s.dir)} didn't start. ${why(s.output)}`);
  }
  for (const id of report.baitsTouched || []) if (!read.has(id)) add('red', 'bait-read', `Something opened or removed your ${label[id] || id}`, 'Seen on the file itself, not in the trace.', 'start');
  if (report.phase !== 'deps' && !report.stages.some((s) => s.name === 'start' && s.traced)) problems.push('The app itself was never started.');

  const has = (l) => findings.some((f) => f.level === l);
  const verdict = has('red') ? 'caught' : has('amber') ? 'suspicious' : problems.length ? 'could_not_check' : 'nothing_seen';
  return { verdict, findings, problems };
}
const HEADLINE = {
  caught: 'CAUGHT: do not run this on your computer.',
  suspicious: 'SUSPICIOUS: do not run this until someone explains what is below.',
  could_not_check: 'COULD NOT FULLY CHECK: treat this project as unchecked.',
  nothing_seen: 'NOTHING SEEN SO FAR: this is not proof that it is safe. Keep it in the chamber.',
};
function render(j) {
  const mark = { red: '[!!]', amber: '[! ]', note: '[  ]' };
  const l = [HEADLINE[j.verdict], ''];
  for (const lv of ['red', 'amber', 'note']) for (const f of j.findings.filter((x) => x.level === lv)) l.push(`${mark[lv]} ${f.title}${f.when ? `, ${f.when}` : ''}`, `     ${f.detail}`);
  if (j.problems.length) l.push('', 'Not checked:', ...j.problems.map((p) => `  - ${p}`));
  return l.join('\n');
}
module.exports = { judge, render, why, HEADLINE };
