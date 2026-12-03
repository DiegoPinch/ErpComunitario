// Envuelve run-historical-debtors-migration.js (probado, aditivo).
const run = require('./_runScript');
exports.up = ctx => run(ctx, 'run-historical-debtors-migration.js');

