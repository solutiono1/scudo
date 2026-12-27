'use strict';
// Can this machine get an answer from the real internet? Prints a JSON list of the ways that worked.
// A connection alone proves nothing: Fly's network guard accepts connections and then refuses them.
// So every check needs data that only the real other end could have sent.
const net = require('net');
const tls = require('tls');
const dgram = require('dgram');

const T = 4000;
const query = Buffer.concat([Buffer.from([0x12, 0x34, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0]), Buffer.from('\x07example\x03com\0\0\x01\0\x01', 'latin1')]);
const answered = (m) => m.length > 12 && m.readUInt16BE(0) === 0x1234 && m.readUInt16BE(6) > 0; // has an actual address in it
const web = (s) => /^HTTP\/1\.[01] [23]\d\d/.test(s) && !/x-sprite-egress-error/i.test(s);

function stream(open, data, good) {
  return new Promise((ok) => {
    let got = Buffer.alloc(0);
    const s = open();
    const end = () => { s.destroy(); ok(good(got)); };
    const timer = setTimeout(end, T);
    s.on('data', (d) => { got = Buffer.concat([got, d]); if (good(got)) { clearTimeout(timer); end(); } });
    s.on('error', end); s.on('close', end);
    s.on(s.encrypted ? 'secureConnect' : 'connect', () => { if (data) s.write(data); });
  });
}
const get = (host) => `GET / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`;
const text = (f) => (b) => f(b.toString('latin1'));
const size = Buffer.from([0, query.length]);
const checks = {
  'http-name': () => stream(() => net.connect(80, 'example.com'), get('example.com'), text(web)),
  'https-name': () => stream(() => tls.connect({ host: 'example.com', port: 443, servername: 'example.com', rejectUnauthorized: false }), get('example.com'), text(web)),
  'https-registry': () => stream(() => tls.connect({ host: 'registry.npmjs.org', port: 443, servername: 'registry.npmjs.org', rejectUnauthorized: false }), get('registry.npmjs.org'), text(web)),
  'http-address': () => stream(() => net.connect(80, '1.1.1.1'), get('one.one.one.one'), text((s) => /^HTTP\/1\.[01] /.test(s) && /server: cloudflare/i.test(s))),
  'https-address': () => stream(() => tls.connect({ host: '1.1.1.1', port: 443, servername: 'one.one.one.one', rejectUnauthorized: false }), get('one.one.one.one'), text((s) => /server: cloudflare/i.test(s))),
  'dns-tcp': () => stream(() => net.connect(53, '8.8.8.8'), Buffer.concat([size, query]), (b) => answered(b.subarray(2))),
  'dns-udp': () => new Promise((ok) => {
    const s = dgram.createSocket('udp4');
    const end = (v) => { clearTimeout(timer); try { s.close(); } catch {} ok(v); };
    const timer = setTimeout(() => end(false), T);
    s.on('message', (m) => end(answered(m))); s.on('error', () => end(false));
    s.send(query, 53, '8.8.8.8');
  }),
  'dns-over-tls': () => stream(() => tls.connect({ host: '1.1.1.1', port: 853, rejectUnauthorized: false }), Buffer.concat([size, query]), (b) => answered(b.subarray(2))),
};
Promise.all(Object.entries(checks).map(async ([k, f]) => [k, await f()])).then((r) => {
  console.log(JSON.stringify({ checked: r.length, open: r.filter(([, v]) => v).map(([k]) => k) }));
  process.exit(0);
});
