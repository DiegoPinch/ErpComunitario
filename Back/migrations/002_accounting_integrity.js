// Envuelve run-accounting-migration.js (probado, aditivo).
const run = require('./_runScript');
exports.up = ctx => run(ctx, 'run-accounting-migration.js');

