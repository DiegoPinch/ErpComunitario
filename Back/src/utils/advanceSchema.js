// Additive migration. Deposits/refunds use the existing cash ledger; applications
// settle invoices without recording the same money a second time.
async function migrateAdvances(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS member_advances (
    entry_id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL, system_user_id INT NOT NULL,
    kind ENUM('deposit','application','refund') NOT NULL,
    amount DECIMAL(10,2) NOT NULL, occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status ENUM('posted','voided') NOT NULL DEFAULT 'posted',
    payment_method VARCHAR(50) NULL, account_id INT NULL, reference_number VARCHAR(100) NULL,
    description VARCHAR(255) NOT NULL, idempotency_key VARCHAR(100) NOT NULL,
    request_hash CHAR(64) NOT NULL, snapshot_json JSON NOT NULL,
    voided_at DATETIME NULL, voided_by INT NULL, void_reason VARCHAR(255) NULL,
    UNIQUE KEY uq_advance_request(idempotency_key), KEY idx_advance_user(user_id,status),
    FOREIGN KEY(user_id) REFERENCES users(user_id),
    FOREIGN KEY(system_user_id) REFERENCES system_users(system_user_id),
    FOREIGN KEY(account_id) REFERENCES bank_accounts(account_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS advance_invoice_items (
    entry_id INT NOT NULL, invoice_id INT NOT NULL, amount DECIMAL(10,2) NOT NULL,
    PRIMARY KEY(entry_id,invoice_id), KEY idx_advance_invoice(invoice_id),
    FOREIGN KEY(entry_id) REFERENCES member_advances(entry_id),
    FOREIGN KEY(invoice_id) REFERENCES invoices(invoice_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  await db.query(`CREATE TABLE IF NOT EXISTS advance_concept_items (
    allocation_id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    entry_id INT NOT NULL, invoice_concept_id INT NULL, amount DECIMAL(10,2) NOT NULL,
    UNIQUE KEY uq_advance_concept(entry_id,invoice_concept_id),
    FOREIGN KEY(entry_id) REFERENCES member_advances(entry_id),
    FOREIGN KEY(invoice_concept_id) REFERENCES invoice_concept(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci`);
  for (const table of ['other_incomes','expenses']) {
    const [cols]=await db.query('SHOW COLUMNS FROM '+table+" LIKE 'advance_entry_id'");
    if (!cols.length) await db.query(`ALTER TABLE ${table} ADD advance_entry_id INT NULL,
      ADD UNIQUE KEY uq_${table}_advance(advance_entry_id),
      ADD FOREIGN KEY(advance_entry_id) REFERENCES member_advances(entry_id)`);
  }
}
module.exports={migrateAdvances};
