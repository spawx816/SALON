const {
  DEFAULT_CONTRACT_TEMPLATE,
  DEFAULT_DEDUCTION_AUTH_TEMPLATE,
  DEFAULT_ZERO_BALANCE_TEMPLATE
} = require('./templates');

/**
 * Crea exclusivamente las tablas nuevas del módulo Préstale / Préstame (prefijo loan_).
 * NUNCA modifica ni altera tablas existentes del sistema.
 */
async function ensurePrestaleSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_policies (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      version INT NOT NULL DEFAULT 1,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      min_tenure_months INT NOT NULL DEFAULT 6,
      salary_history_months INT NOT NULL DEFAULT 6,
      monthly_interest_rate DECIMAL(5,2) NOT NULL DEFAULT 10.00,
      max_term_months INT NOT NULL DEFAULT 6,
      max_salary_installment_pct DECIMAL(5,2) NOT NULL DEFAULT 30.00,
      coverage_ratio_pct DECIMAL(5,2) NOT NULL DEFAULT 100.00,
      individual_max_amount DECIMAL(12,2) NOT NULL DEFAULT 50000.00,
      min_amount DECIMAL(12,2) NOT NULL DEFAULT 1000.00,
      payment_frequency VARCHAR(20) NOT NULL DEFAULT 'quincenal',
      max_simultaneous_loans INT NOT NULL DEFAULT 1,
      recalculate_interest_on_prepayment TINYINT(1) NOT NULL DEFAULT 1,
      otp_ttl_minutes INT NOT NULL DEFAULT 10,
      otp_max_attempts INT NOT NULL DEFAULT 5,
      require_otp TINYINT(1) NOT NULL DEFAULT 1,
      require_documents TINYINT(1) NOT NULL DEFAULT 1,
      external_loans_enabled TINYINT(1) NOT NULL DEFAULT 0,
      external_fund_limit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      external_monthly_rate DECIMAL(5,2) NOT NULL DEFAULT 10.00,
      external_max_term_months INT NOT NULL DEFAULT 6,
      contract_template LONGTEXT NULL,
      deduction_auth_template LONGTEXT NULL,
      zero_balance_template LONGTEXT NULL,
      created_by VARCHAR(120) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_loan_policies_company (company_id, is_active, version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_employee_profiles (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      employee_id INT NOT NULL,
      bank_name VARCHAR(120) NULL,
      account_type VARCHAR(40) NULL,
      account_number_encrypted TEXT NULL,
      account_last4 VARCHAR(10) NULL,
      account_holder_name VARCHAR(255) NULL,
      bank_verified TINYINT(1) NOT NULL DEFAULT 0,
      bank_verified_by VARCHAR(120) NULL,
      bank_verified_at DATETIME NULL,
      verified_email VARCHAR(255) NULL,
      email_verified_at DATETIME NULL,
      updated_by VARCHAR(120) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_loan_emp_profile (company_id, employee_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_fund_accounts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      name VARCHAR(150) NOT NULL DEFAULT 'Fondo Principal de Préstamos',
      total_assigned DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_disbursed_active DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_reserved DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_recovered_capital DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_collected_interest DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_withdrawn DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      total_reinvested DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_loan_fund_company (company_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_fund_movements (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      fund_id INT NOT NULL,
      loan_id INT NULL,
      movement_type ENUM('CONTRIBUTION','WITHDRAWAL','RESERVE','RELEASE_RESERVE','DISBURSEMENT','CAPITAL_RECOVERY','INTEREST_INCOME','REINVESTMENT','REVERSAL') NOT NULL,
      amount DECIMAL(14,2) NOT NULL,
      balance_after DECIMAL(14,2) NOT NULL,
      reference VARCHAR(120) NULL,
      notes TEXT NULL,
      created_by VARCHAR(120) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fund_mov_company_date (company_id, created_at),
      INDEX idx_fund_mov_loan (loan_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_external_borrowers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      full_name VARCHAR(255) NOT NULL,
      cedula VARCHAR(30) NULL,
      email VARCHAR(255) NULL,
      phone VARCHAR(50) NULL,
      occupation VARCHAR(150) NULL,
      declared_income DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      bank_name VARCHAR(120) NULL,
      account_type VARCHAR(40) NULL,
      account_number_encrypted TEXT NULL,
      account_last4 VARCHAR(10) NULL,
      guarantees_notes TEXT NULL,
      created_by VARCHAR(120) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ext_borrower_company (company_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loans (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      reference VARCHAR(30) NOT NULL,
      borrower_type ENUM('employee','external') NOT NULL DEFAULT 'employee',
      employee_id INT NULL,
      external_borrower_id INT NULL,
      salon_id INT NULL,
      origin ENUM('tablet_prestame','admin_manual','external_link') NOT NULL DEFAULT 'tablet_prestame',
      policy_id INT NULL,
      policy_version INT NOT NULL DEFAULT 1,
      status ENUM('DRAFT','PENDING_REVIEW','CORRECTION_REQUESTED','APPROVED_RESERVED','DISBURSEMENT_AUTHORIZED','ACTIVE','LIQUIDATED','REJECTED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
      requested_amount DECIMAL(12,2) NOT NULL,
      approved_amount DECIMAL(12,2) NULL,
      term_months INT NOT NULL,
      installment_count INT NOT NULL,
      payment_frequency VARCHAR(20) NOT NULL DEFAULT 'quincenal',
      monthly_interest_rate DECIMAL(5,2) NOT NULL,
      total_interest DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      total_payable DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      installment_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      capital_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      interest_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      total_balance DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      paid_capital DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      paid_interest DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      paid_installments_count INT NOT NULL DEFAULT 0,
      evaluation_snapshot_json LONGTEXT NULL,
      bank_name VARCHAR(100) NULL,
      bank_account_last4 VARCHAR(10) NULL,
      transfer_bank VARCHAR(100) NULL,
      transfer_reference VARCHAR(120) NULL,
      transfer_date DATE NULL,
      transfer_amount DECIMAL(12,2) NULL,
      transfer_confirmed_by VARCHAR(120) NULL,
      transfer_confirmed_at DATETIME NULL,
      disbursement_authorized_at DATETIME NULL,
      approved_by VARCHAR(120) NULL,
      approved_at DATETIME NULL,
      rejection_reason TEXT NULL,
      correction_notes TEXT NULL,
      liquidated_at DATETIME NULL,
      created_by VARCHAR(120) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_loans_reference (reference),
      UNIQUE KEY uq_loans_transfer_ref (transfer_reference),
      INDEX idx_loans_company_status (company_id, status),
      INDEX idx_loans_company_emp (company_id, employee_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_installments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      loan_id INT NOT NULL,
      installment_number INT NOT NULL,
      due_date DATE NOT NULL,
      capital_amount DECIMAL(12,2) NOT NULL,
      interest_amount DECIMAL(12,2) NOT NULL,
      total_amount DECIMAL(12,2) NOT NULL,
      paid_capital DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      paid_interest DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      status ENUM('PENDING','SCHEDULED','PAID','PARTIAL','SUSPENDED','OVERDUE','CANCELLED') NOT NULL DEFAULT 'PENDING',
      payroll_id INT NULL,
      employee_discount_id INT NULL,
      paid_at DATETIME NULL,
      suspension_reason VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_loan_inst (loan_id, installment_number),
      INDEX idx_inst_due_status (company_id, due_date, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_payments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      loan_id INT NOT NULL,
      installment_id INT NULL,
      payment_type ENUM('PAYROLL_DEDUCTION','EXTRA_CAPITAL','ADVANCE_INSTALLMENT','LIQUIDATION','DIRECT_PAYMENT','REVERSAL') NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      capital_applied DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      interest_applied DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      payment_date DATE NOT NULL,
      payment_method VARCHAR(60) NULL,
      reference VARCHAR(120) NULL,
      document_id INT NULL,
      payroll_id INT NULL,
      reversed_payment_id INT NULL,
      reversal_reason TEXT NULL,
      is_reversed TINYINT(1) NOT NULL DEFAULT 0,
      notes TEXT NULL,
      created_by VARCHAR(120) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_pay_loan (loan_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_documents (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      loan_id INT NOT NULL,
      doc_type ENUM('HANDWRITTEN_LETTER','ID_FRONT','ID_BACK','CONTRACT_PDF','AMORTIZATION_TABLE','DEDUCTION_AUTH_PDF','BANK_RECEIPT','ZERO_BALANCE_CERT','PAYMENT_RECEIPT','EXTERNAL_SUPPORT') NOT NULL,
      version INT NOT NULL DEFAULT 1,
      file_path VARCHAR(500) NULL,
      mime_type VARCHAR(100) NULL,
      file_size INT NOT NULL DEFAULT 0,
      sha256_hash VARCHAR(64) NULL,
      rendered_text_snapshot LONGTEXT NULL,
      uploaded_by VARCHAR(120) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_doc_loan_type (loan_id, doc_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_signatures (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      loan_id INT NOT NULL,
      doc_type ENUM('CONTRACT','DEDUCTION_AUTH') NOT NULL,
      document_version INT NOT NULL DEFAULT 1,
      document_sha256 VARCHAR(64) NOT NULL,
      otp_challenge_id INT NOT NULL,
      signer_name VARCHAR(255) NULL,
      signer_email VARCHAR(255) NULL,
      device_info VARCHAR(255) NULL,
      ip_address VARCHAR(64) NULL,
      signed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sig_loan (loan_id, doc_type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_otp_challenges (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      loan_id INT NULL,
      employee_id INT NULL,
      external_borrower_id INT NULL,
      purpose ENUM('ACCESS','SIGN_CONTRACT','SIGN_DEDUCTION_AUTH','DISBURSEMENT','EXTERNAL_CONFIRM') NOT NULL,
      target_email VARCHAR(255) NOT NULL,
      code_hash VARCHAR(128) NOT NULL,
      salt VARCHAR(64) NOT NULL,
      attempts INT NOT NULL DEFAULT 0,
      max_attempts INT NOT NULL DEFAULT 5,
      expires_at DATETIME NOT NULL,
      used_at DATETIME NULL,
      status ENUM('PENDING','VERIFIED','EXPIRED','LOCKED','SUPERSEDED') NOT NULL DEFAULT 'PENDING',
      device_info VARCHAR(255) NULL,
      ip_address VARCHAR(64) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_otp_lookup (company_id, employee_id, purpose, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS loan_audit_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      company_id INT NOT NULL DEFAULT 1,
      loan_id INT NULL,
      event_type VARCHAR(80) NOT NULL,
      description TEXT NULL,
      actor_type ENUM('employee','admin','system','external') NOT NULL DEFAULT 'system',
      actor_id VARCHAR(64) NULL,
      actor_name VARCHAR(150) NULL,
      metadata_json LONGTEXT NULL,
      ip_address VARCHAR(64) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_audit_loan (loan_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // Seed default policy v1 only if table is empty
  const [polCount] = await pool.query('SELECT COUNT(*) as cnt FROM loan_policies WHERE company_id = 1');
  if (Number(polCount[0]?.cnt || 0) === 0) {
    await pool.query(
      `INSERT INTO loan_policies (company_id, version, is_active, contract_template, deduction_auth_template, zero_balance_template, created_by)
       VALUES (1, 1, 1, ?, ?, ?, 'Sistema')`,
      [DEFAULT_CONTRACT_TEMPLATE, DEFAULT_DEDUCTION_AUTH_TEMPLATE, DEFAULT_ZERO_BALANCE_TEMPLATE]
    );
  }

  // Seed default fund account for company 1 only if missing
  await pool.query(
    `INSERT IGNORE INTO loan_fund_accounts (company_id, name, total_assigned)
     VALUES (1, 'Fondo Principal de Préstamos', 0.00)`
  );
}

module.exports = { ensurePrestaleSchema };
