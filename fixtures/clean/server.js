const pad = require('left-pad');
require('http').createServer((q, s) => s.end(pad('hello', 10))).listen(3000);
