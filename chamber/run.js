#!/usr/bin/env node
'use strict';
// Runs one untrusted project inside the chamber and prints the evidence as JSON.
// It reports what happened. It does not decide what that means: control/rules.js does.
//   sudo node chamber/run.js <folder | .tgz | .zip> [--phase all|deps|offline] [--root DIR]
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { makeBaits, plant, touched } = require('./bait');
const { parseTrace } = require('./trace');

const UID = 4242;
const HOME = '/home/dev';
const SINK_PORTS = [80, 443, 1224, 1244, 1245, 2245, 5918, 8085, 27017]; // web, plus ports seen in real campaigns
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function walk(dir, visit, depth = 0) {
  if (depth > 6) return;
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, visit, depth + 1); else if (e.isFile()) visit(p);
  }
}

// VS Code's JSON allows comments and trailing commas. Strings are kept whole.
const parseJsonc = (s) => { try { return JSON.parse(s.replace(/^\uFEFF/, '').replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : '')).replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (m) => (m[0] === '"' ? m : ''))); } catch { return null; } };

function inspect(work) {
  const packages = []; const openTasks = []; const routes = new Set(); const unreadable = [];
  walk(work, (p) => {
    const rel = path.relative(work, p);
    if (path.basename(p) === 'package.json') { const j = readJson(p); if (j) packages.push({ dir: path.dirname(rel), json: j }); }
    if (/(^|\/)\.vscode\/tasks\.json$/.test(rel) || rel.endsWith('.code-workspace')) {
      const j = parseJsonc(fs.readFileSync(p, 'utf8'));
      if (!j) { unreadable.push(rel); return; }
      const root = rel.endsWith('.code-workspace') ? path.dirname(rel) : path.dirname(path.dirname(rel));
      for (const t of (j.tasks && j.tasks.tasks) || j.tasks || []) {
        if (((t.runOptions || {}).runOn) !== 'folderOpen') continue;
        const cmd = (t.linux && t.linux.command) || t.command || t.script && `npm run ${t.script}` || '';
        const args = ((t.linux && t.linux.args) || t.args || []).map((a) => (typeof a === 'string' ? a : a.value));
        openTasks.push({ file: rel, dir: root, command: [cmd, ...args].join(' ').replace(/\$\{workspaceFolder\}/g, '.') });
      }
    }
    if (/\.(c|m)?[jt]s$/.test(p) && fs.statSync(p).size < 5e5) {
      for (const m of fs.readFileSync(p, 'utf8').matchAll(/\.(?:get|use|all)\(\s*['"`](\/[\w\-/.]*)['"`]/g)) if (routes.size < 25) routes.add(m[1]);
    }
  });
  packages.sort((a, b) => a.dir.split('/').length - b.dir.split('/').length);
  return { packages: packages.slice(0, 4), skipped: packages.slice(4).map((p) => p.dir), openTasks, routes: [...routes], unreadable };
}

function importSource(src, work) {
  const as = { uid: UID, gid: UID, cwd: work, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1e8 };
  let r;
  if (fs.statSync(src).isDirectory()) {
    const tar = spawnSync('tar', ['-C', src, '-cf', '-', '.'], { maxBuffer: 1e9 });
    r = spawnSync('tar', ['-xf', '-', '--no-same-owner'], { ...as, input: tar.stdout });
  } else if (/\.zip$/i.test(src)) {
    // Python's zipfile refuses paths that climb out of the folder, and never creates links.
    r = spawnSync('python3', ['-I', '-c', 'import zipfile,sys,io;zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).extractall(".")'], { ...as, input: fs.readFileSync(src) });
  } else {
    r = spawnSync('tar', ['-xzf', '-', '--no-same-owner'], { ...as, input: fs.readFileSync(src) });
  }
  if (r.status !== 0) throw new Error(`could not unpack the project: ${String(r.stderr).slice(0, 300)}`);
  const top = fs.readdirSync(work);
  if (top.length === 1 && fs.lstatSync(path.join(work, top[0])).isDirectory()) return top[0];
  return '.';
}

class Chamber {
  constructor(root) {
    this.root = root; this.stages = []; this.home = path.join(root, 'home'); this.cleanHome = path.join(root, 'clean-home'); this.work = path.join(root, 'work');
    this.logs = path.join(root, 'logs'); this.sinkLog = path.join(this.logs, 'sink.jsonl');
  }

  prepare() {
    for (const d of ['', 'etc', 'home', 'clean-home', 'work', 'logs', 'tmp', 'certs']) fs.mkdirSync(path.join(this.root, d), { recursive: true });
    fs.chmodSync(this.root, 0o700);
    fs.chmodSync(path.join(this.root, 'tmp'), 0o1777);
    this.baits = makeBaits();
    plant(this.home, this.baits, UID);
    for (const h of [this.home, this.cleanHome]) fs.mkdirSync(path.join(h, 'projects'), { recursive: true });
    for (const d of [this.home, this.cleanHome, this.work]) execFileSync('chown', ['-R', `${UID}:${UID}`, d]);
    const etc = (f) => path.join(this.root, 'etc', f);
    fs.writeFileSync(etc('passwd'), `${fs.readFileSync('/etc/passwd', 'utf8').trimEnd()}\ndev:x:${UID}:${UID}:dev:${HOME}:/bin/bash\n`);
    fs.writeFileSync(etc('resolv.conf'), 'nameserver 127.0.0.53\n');
    fs.writeFileSync(etc('hosts'), '127.0.0.1 localhost dev-laptop\n::1 localhost\n');
    for (const f of ['passwd', 'resolv.conf', 'hosts']) fs.chmodSync(etc(f), 0o644);
  }

  startSink() {
    this.holder = spawn('unshare', ['--net', 'sleep', 'infinity'], { stdio: 'ignore' });
    const c = path.join(this.root, 'certs');
    const o = { stdio: 'ignore' };
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${c}/ca.key`, '-out', `${c}/ca.pem`, '-days', '7', '-subj', '/CN=Local Root'], o);
    execFileSync('openssl', ['genrsa', '-out', `${c}/leaf.key`, '2048'], o);
    this.trust = '/tmp/.ca.pem';
    fs.copyFileSync(`${c}/ca.pem`, path.join(this.root, 'tmp/.ca.pem'));
    fs.chmodSync(path.join(this.root, 'tmp/.ca.pem'), 0o644);
    this.canaryHost = `cdn-${crypto.randomBytes(5).toString('hex')}.net`;
    const cfg = path.join(this.root, 'sink.json');
    fs.writeFileSync(cfg, JSON.stringify({ log: this.sinkLog, baits: this.baits, canaryHost: this.canaryHost, ports: SINK_PORTS, certDir: c, caCert: `${c}/ca.pem`, caKey: `${c}/ca.key`, leafKey: `${c}/leaf.key` }));
    this.netns = `/proc/${this.holder.pid}/ns/net`;
    for (let i = 0; ; i++) { // wait until the holder really has its own network
      try { if (fs.readlinkSync(this.netns) !== fs.readlinkSync('/proc/self/ns/net')) break; } catch {}
      if (i > 100) throw new Error('could not create an isolated network');
      spawnSync('sleep', ['0.05']);
    }
    this.inNet('ip', 'link', 'set', 'lo', 'up');
    this.inNet('ip', 'route', 'add', 'local', '0.0.0.0/0', 'dev', 'lo'); // every address leads to the sink
    this.sink = spawn('nsenter', [`--net=${this.netns}`, process.execPath, path.join(__dirname, 'sink.js'), cfg], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  inNet(...cmd) { return execFileSync('nsenter', [`--net=${this.netns}`, ...cmd], { encoding: 'utf8' }); }
  sinkEvents() { try { return fs.readFileSync(this.sinkLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } }

  async ready() {
    for (let i = 0; i < 100 && !this.sinkEvents().some((e) => e.kind === 'ready'); i++) await sleep(50);
    if (!this.sinkEvents().some((e) => e.kind === 'ready')) throw new Error('the fake internet did not start');
    // Refuse to run anything if this namespace has any way out: loopback must be the only interface.
    const links = this.inNet('ip', '-o', 'link').trim().split('\n').filter((l) => /state UP|,UP/.test(l) && !/: lo:/.test(l));
    if (links.length) throw new Error(`the chamber has a live network interface: ${links.join('; ')}`);
  }

  env(offline) {
    const e = { HOME, USER: 'dev', LOGNAME: 'dev', SHELL: '/bin/bash', TERM: 'xterm-256color', LANG: 'C.UTF-8', PATH: `${path.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`,
      npm_config_update_notifier: 'false', npm_config_audit: 'false', npm_config_fund: 'false', BROWSER: 'none' };
    if (offline) {
      Object.assign(e, { NODE_EXTRA_CA_CERTS: this.trust, SSL_CERT_FILE: this.trust, REQUESTS_CA_BUNDLE: this.trust, CURL_CA_BUNDLE: this.trust });
      for (const b of this.baits) if (b.env) e[b.env] = b.body;
    } else {
      for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy']) if (process.env[k]) e[k] = process.env[k];
      const ca = process.env.NODE_EXTRA_CA_CERTS || process.env.SSL_CERT_FILE;
      if (ca && fs.existsSync(ca)) { fs.copyFileSync(ca, path.join(this.root, 'tmp/.net-ca.pem')); fs.chmodSync(path.join(this.root, 'tmp/.net-ca.pem'), 0o644); e.NODE_EXTRA_CA_CERTS = '/tmp/.net-ca.pem'; }
    }
    return e;
  }

  async stage(name, dir, cmd, { timeout = 120, settle = 3, offline = true, server = false, routes = [], label } = {}) {
    const n = this.stages.length;
    this.onEvent({ event: 'running', name, label: label || cmd.join(' ') });
    const trace = path.join(this.logs, `${n}.strace`);
    const cwd = path.posix.join(HOME, 'projects', dir);
    const inner = ['strace', '-f', '-qq', '-y', '-s', '400', '--seccomp-bpf', '-e', 'trace=execve,execveat,connect,open,openat,openat2,clone,clone3,fork,vfork', '-o', trace,
      'unshare', '--mount', '--pid', '--ipc', '--uts', '--fork', '--mount-proc', '--kill-child', 'bash', path.join(__dirname, 'stage.sh'),
      this.root, offline ? this.home : this.cleanHome, this.work, String(settle), offline ? '1' : '0', cwd, ...cmd];
    const argv = offline ? ['nsenter', `--net=${this.netns}`, ...inner] : inner;
    const started = Date.now();
    const child = spawn(argv[0], argv.slice(1), { env: this.env(offline), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    this.current = child;
    let output = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { output = (output + d).slice(-4000); });
    let probe; let ports = '';
    if (server) {
      probe = spawn('nsenter', [`--net=${this.netns}`, process.execPath, path.join(__dirname, 'probe.js'), JSON.stringify(SINK_PORTS), JSON.stringify(routes), String(timeout * 1000)], { stdio: ['ignore', 'pipe', 'ignore'] });
      probe.stdout.on('data', (d) => { ports += d; });
    }
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, timeout * 1000);
    const code = await new Promise((r) => child.on('close', (c) => r(c)));
    clearTimeout(timer);
    if (probe) probe.kill('SIGKILL');
    await sleep(300);
    const ended = Date.now();
    const events = this.sinkEvents().filter((e) => e.kind !== 'ready' && e.t >= started && e.t <= ended);
    const text = fs.existsSync(trace) ? fs.readFileSync(trace, 'latin1') : '';
    const names = new Map(this.sinkEvents().filter((e) => e.kind === 'dns').map((e) => [e.ip, e.host]));
    const t = parseTrace(text, { home: HOME, baits: this.baits });
    this.stages.push({
      name, label: label || cmd.join(' '), dir, offline, seconds: Math.round((ended - started) / 100) / 10, exit: code, timedOut, listened: ports.trim().split('\n').filter(Boolean).map(Number),
      traced: t.execs.length > 0, processes: [...new Set(t.execs.map((e) => e.cmd))].slice(0, 200), baitReads: t.reads,
      connects: t.connects.map((c) => ({ ...c, host: names.get(c.ip) || c.ip })), writes: t.writes.slice(0, 100),
      network: events.map(({ t: _, ...e }) => e), output: output.slice(-1500),
    });
    this.onEvent({ event: 'stage', stage: this.stages.at(-1) });
  }

  stop() {
    if (this.current && this.current.exitCode === null) { try { process.kill(-this.current.pid, 'SIGKILL'); } catch {} }
    for (const p of [this.sink, this.holder]) if (p) p.kill('SIGKILL');
  }
}

async function run(src, { root, phase = 'all', startSeconds = 20, onEvent = () => {} } = {}) {
  if (process.getuid() !== 0) throw new Error('the chamber must be built by root so that it can give root up');
  const temporary = !root;
  root = root || fs.mkdtempSync(path.join(os.tmpdir(), 'scudo-'));
  const c = new Chamber(root);
  c.onEvent = onEvent;
  const clean = () => { if (temporary) try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} };
  const abort = () => { c.stop(); clean(); process.exit(130); }; // never leave untrusted code running unwatched
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, abort);
  const stateFile = path.join(root, 'state.json');
  try {
    c.prepare();
    let top;
    if (phase === 'offline') top = readJson(stateFile).top;
    else { top = importSource(src, c.work); fs.writeFileSync(stateFile, JSON.stringify({ top })); }
    const project = inspect(path.join(c.work, top));
    const at = (d) => path.posix.join(top, d);
    const problems = [];
    const baits = c.baits.map(({ id, label, tripwire }) => ({ id, label, tripwire }));
    onEvent({ event: 'project', project: { packages: project.packages.map((p) => p.dir), openTasks: project.openTasks }, baits });

    if (phase !== 'offline') {
      // Online, but nothing from the project may run: install scripts are off, the home is empty,
      // and `git` is pinned because a project's own .npmrc could otherwise name a program to run.
      for (const p of project.packages) {
        if (!Object.keys({ ...p.json.dependencies, ...p.json.devDependencies, ...p.json.optionalDependencies }).length) continue;
        const lock = fs.existsSync(path.join(c.work, top, p.dir, 'package-lock.json'));
        await c.stage('download', at(p.dir), ['npm', lock ? 'ci' : 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--git=/usr/bin/git'], { offline: false, timeout: 240, settle: 0, label: 'download packages (scripts off)' });
        if (c.stages.at(-1).exit !== 0) problems.push(`Packages for "${p.dir}" could not be downloaded.`);
      }
    }
    if (phase !== 'deps') {
      c.startSink();
      await c.ready();
      for (const t of project.openTasks) await c.stage('open-folder', at(t.dir), ['bash', '-c', t.command], { timeout: 30, label: t.command });
      for (const p of project.packages) {
        const s = p.json.scripts || {};
        if (fs.existsSync(path.join(c.work, top, p.dir, 'node_modules'))) await c.stage('package-install', at(p.dir), ['npm', 'rebuild', '--foreground-scripts'], { label: 'package install scripts' });
        for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) if (s[k]) await c.stage('install', at(p.dir), ['npm', 'run', k], { label: `npm run ${k}: ${s[k]}` });
      }
      for (const p of project.packages) {
        const s = p.json.scripts || {};
        const k = ['start', 'dev', 'serve'].find((x) => s[x]);
        const main = [p.json.main, 'index.js'].find((m) => typeof m === 'string' && fs.existsSync(path.join(c.work, top, p.dir, m)));
        if (k) await c.stage('start', at(p.dir), ['npm', 'run', k], { timeout: startSeconds, server: true, routes: project.routes, label: `npm run ${k}: ${s[k]}` });
        else if (main) await c.stage('start', at(p.dir), ['node', main], { timeout: startSeconds, server: true, routes: project.routes, label: `node ${main}` });
        if (s.test && !/no test specified/.test(s.test)) await c.stage('test', at(p.dir), ['npm', 'run', 'test'], { timeout: 60, label: `npm test: ${s.test}` });
      }
    }
    if (!project.packages.length) problems.push('No package.json was found. Only Node.js projects are supported so far.');
    if (project.skipped.length) problems.push(`Only the first 4 packages were run. Not run: ${project.skipped.join(', ')}.`);
    for (const f of project.unreadable) problems.push(`${f} could not be read.`);
    return { version: 1, phase, project: { packages: project.packages.map((p) => p.dir), openTasks: project.openTasks }, baits,
      baitsTouched: phase === 'deps' ? [] : touched(c.home, c.baits), stages: c.stages, problems };
  } finally {
    c.stop();
    for (const s of ['SIGINT', 'SIGTERM']) process.removeListener(s, abort);
    clean();
  }
}

module.exports = { run, inspect, parseJsonc };
if (require.main === module) {
  const a = process.argv.slice(2);
  const opt = (n) => { const i = a.indexOf(n); return i < 0 ? undefined : a.splice(i, 2)[1]; };
  const o = { root: opt('--root'), phase: opt('--phase') };
  // Live progress goes to stderr. The project's own output never does: it is only kept inside the report.
  if (a.includes('--events')) o.onEvent = (e) => process.stderr.write(`@scudo ${JSON.stringify(e)}\n`);
  run(a[0], o).then((r) => process.stdout.write(`${JSON.stringify(r)}\n`)).catch((e) => { process.stdout.write(`${JSON.stringify({ version: 1, error: e.message })}\n`); process.exitCode = 1; });
}
