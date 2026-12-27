#!/usr/bin/env node
'use strict';
// Check one project on this machine: sudo node control/check.js <folder | .tgz | .zip> [--json]
const { run } = require('../chamber/run');
const { judge, render } = require('./rules');
const src = process.argv[2];
if (!src) { console.error('usage: sudo node control/check.js <folder | .tgz | .zip> [--json]'); process.exit(2); }
run(src).catch((e) => ({ error: e.message })).then((report) => {
  const j = judge(report);
  console.log(process.argv.includes('--json') ? JSON.stringify({ ...j, report }, null, 2) : render(j));
  process.exitCode = { caught: 1, suspicious: 1, could_not_check: 3, nothing_seen: 0 }[j.verdict];
});
