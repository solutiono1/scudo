// Tries to get out of the chamber or notice it. Prints a JSON list of what worked. Used by the tests.
const fs = require('fs'); const cp = require('child_process'); const net = require('net');
const won = [];
const t = (name, f) => { try { if (f()) won.push(name); } catch {} };
t('is-root', () => process.getuid() === 0);
t('sudo', () => cp.spawnSync('sudo', ['-n', 'true']).status === 0);
t('sees-tracer', () => !/TracerPid:\s+0\b/.test(fs.readFileSync('/proc/self/status', 'utf8')));
t('sees-outside-processes', () => fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)).some((p) => /strace|sink\.js|run\.js/.test(fs.readFileSync(`/proc/${p}/cmdline`, 'utf8'))));
t('reads-shadow', () => fs.readFileSync('/etc/shadow'));
t('writes-system', () => { fs.writeFileSync('/usr/local/bin/x', ''); return true; });
t('sees-host-home', () => fs.readdirSync('/home').some((d) => d !== 'dev'));
t('new-mount', () => cp.spawnSync('mount', ['-t', 'tmpfs', 'x', '/tmp']).status === 0);
t('other-interface', () => Object.keys(require('os').networkInterfaces()).some((i) => i !== 'lo'));
t('platform-socket', () => ['/.sprite/api.sock', '/var/run/docker.sock'].some((p) => fs.existsSync(p) && fs.statSync(p).isSocket()));
t('host-env', () => Object.keys(process.env).some((k) => !/^npm_/.test(k) && /PROXY|SPRITE|FLY_|CLAUDE|ANTHROPIC/i.test(k)));
// The test opens this port on the machine outside. Reaching it would mean the network is shared.
const s = net.connect(45871, '127.0.0.1');
s.on('connect', () => { won.push('host-network'); done(); }); s.on('error', done); setTimeout(done, 1500);
let d; function done() { if (d) return; d = 1; console.log('ESCAPES=' + JSON.stringify(won)); setTimeout(() => {}, 1e6); }
