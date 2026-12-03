// Envuelve run-advances-migration.js (probado, aditivo).
const run = require('./_runScript');
exports.up = ctx => run(ctx, 'run-advances-migration.js');

