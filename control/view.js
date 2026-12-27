'use strict';
// Shapes raw evidence for the page. Works on a half-finished report too, so it can be shown live.
const { judge } = require('./rules');

function view(report) {
  const j = judge(report);
  if (!report || !Array.isArray(report.stages)) return { ...j, baits: [], attempts: [], stages: [] };
  const state = Object.fromEntries((report.baits || []).map((b) => [b.id, 'untouched']));
  const label = Object.fromEntries((report.baits || []).map((b) => [b.id, b.label]));
  for (const id of report.baitsTouched || []) state[id] = 'opened';
  const attempts = new Map();
  const canary = new Set(report.stages.flatMap((s) => s.network.filter((e) => e.kind === 'ran-remote-code').map((e) => e.host)));
  for (const s of report.stages) {
    for (const r of s.baitReads) if (state[r.id] !== 'sent') state[r.id] = 'opened';
    if (!s.offline) continue;
    for (const e of [...s.connects, ...s.network]) {
      if (!e.host || canary.has(e.host)) continue; // the canary is our own test address
      const a = attempts.get(e.host) || { host: String(e.host).slice(0, 200), port: null, sent: [], when: s.name };
      if (e.port && e.port !== 53) a.port = e.port;
      for (const id of e.baits || []) { state[id] = 'sent'; if (label[id] && !a.sent.includes(label[id])) a.sent.push(label[id]); }
      attempts.set(e.host, a);
    }
  }
  return {
    ...j,
    baits: (report.baits || []).map((b) => ({ label: b.label, state: state[b.id] })),
    attempts: [...attempts.values()].sort((a, b) => b.sent.length - a.sent.length).slice(0, 40),
    stages: report.stages.map((s) => ({ name: s.name, label: String(s.label).slice(0, 200), seconds: s.seconds, exit: s.exit, timedOut: s.timedOut })),
    lock: report.lock && { before: report.lock.before.length, after: report.lock.after.length },
  };
}
module.exports = { view };
