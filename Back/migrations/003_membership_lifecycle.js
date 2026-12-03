// Envuelve run-membership-migration.js (probado, aditivo).
const run = require('./_runScript');
exports.up = ctx => run(ctx, 'run-membership-migration.js');

