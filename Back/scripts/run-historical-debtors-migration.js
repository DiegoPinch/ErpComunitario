async function migrate(db) {
  const [columns] = await db.query('SHOW FULL COLUMNS FROM users');
  const nationalId = columns.find(column => column.Field === 'national_id');
  if (!nationalId || !/^varchar\(10\)$/i.test(nationalId.Type) || !/^utf8mb4_\w+$/.test(nationalId.Collation)) {
    throw new Error('Estructura de identificación desconocida. Revise antes de migrar.');
  }
  if (nationalId.Null !== 'YES') {
    await db.query(`ALTER TABLE users MODIFY national_id VARCHAR(10) CHARACTER SET utf8mb4 COLLATE ${nationalId.Collation} NULL`);
  }
  if (!columns.some(column => column.Field === 'is_historical_debtor')) {
    await db.query('ALTER TABLE users ADD is_historical_debtor BOOLEAN NOT NULL DEFAULT FALSE');
  }
  await db.query(`CREATE TABLE IF NOT EXISTS historical_debt_requests (
    request_key VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    request_hash CHAR(64) NOT NULL,
    user_id INT NOT NULL,
    agreement_id INT NOT NULL UNIQUE,
    FOREIGN KEY(user_id) REFERENCES users(user_id),
    FOREIGN KEY(agreement_id) REFERENCES payment_agreements(agreement_id)
  ) ENGINE=InnoDB`);
}

if (require.main === module) {
  require('dotenv').config({path:require('node:path').join(__dirname,'../.env'),quiet:true});
  const db = require('../src/config/db');
  (async () => {
    const [[target]] = await db.query('SELECT DATABASE() name');
    if (!process.argv.includes('--database=' + target.name) || !process.argv.includes('--apply')) {
      throw new Error('Indique --database=NOMBRE_EXACTO --apply');
    }
    await migrate(db);
    console.log('Estructura de deudores históricos habilitada en ' + target.name);
  })().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.end());
}
module.exports = { migrate };
