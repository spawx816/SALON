'use strict';

/**
 * Migration: Multi-tenant unique constraints hardening + ops_error_alerts parity
 * Replaces global UNIQUE constraints on tenant-scoped tables with tenant-scoped unique indexes.
 * Idempotent and safe to run multiple times.
 */

const DDL = `
-- 1. holidays: UNIQUE (date) -> UNIQUE (tenant_id, date)
ALTER TABLE holidays DROP CONSTRAINT IF EXISTS holidays_date_key;
DROP INDEX IF EXISTS holidays_date_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_tenant_date
  ON holidays (tenant_id, date);

-- 2. company_ncf_counters: DROP UNIQUE(tipo_comprobante) & broken UNIQUE(tenant_id) -> UNIQUE (tenant_id, tipo_comprobante)
ALTER TABLE company_ncf_counters DROP CONSTRAINT IF EXISTS company_ncf_counters_tipo_comprobante_key;
DROP INDEX IF EXISTS company_ncf_counters_tipo_comprobante_key;
DROP INDEX IF EXISTS idx_company_ncf_counters_tenant_unique;
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_ncf_counters_tenant_tipo
  ON company_ncf_counters (tenant_id, tipo_comprobante);

-- 3. payroll_concepts: UNIQUE (code) -> UNIQUE (tenant_id, LOWER(TRIM(code)))
ALTER TABLE payroll_concepts DROP CONSTRAINT IF EXISTS payroll_concepts_code_key;
DROP INDEX IF EXISTS payroll_concepts_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_concepts_tenant_code
  ON payroll_concepts (tenant_id, LOWER(TRIM(code)));

-- 4. commission_payouts: UNIQUE (payout_number) -> UNIQUE (tenant_id, payout_number)
ALTER TABLE commission_payouts DROP CONSTRAINT IF EXISTS commission_payouts_payout_number_key;
DROP INDEX IF EXISTS commission_payouts_payout_number_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_payouts_tenant_number
  ON commission_payouts (tenant_id, payout_number);

-- 5. gift_cards: UNIQUE (code) -> UNIQUE (tenant_id, LOWER(TRIM(code)))
ALTER TABLE gift_cards DROP CONSTRAINT IF EXISTS gift_cards_code_key;
DROP INDEX IF EXISTS gift_cards_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_gift_cards_tenant_code
  ON gift_cards (tenant_id, LOWER(TRIM(code)));

-- 6. employee_commission_rules: UNIQUE (employee_id, service_name) -> UNIQUE (tenant_id, employee_id, service_name)
ALTER TABLE employee_commission_rules DROP CONSTRAINT IF EXISTS unique_emp_service;
DROP INDEX IF EXISTS unique_emp_service;
CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_commission_rules_tenant_emp_service
  ON employee_commission_rules (tenant_id, employee_id, service_name);

-- 7. ops_error_alerts parity (staging lacked this table)
CREATE TABLE IF NOT EXISTS ops_error_alerts (
  id SERIAL PRIMARY KEY,
  error_id VARCHAR(64) NOT NULL UNIQUE,
  env VARCHAR(32) NOT NULL DEFAULT 'PRODUCTION',
  source VARCHAR(40) NOT NULL,
  type VARCHAR(80) NOT NULL,
  method VARCHAR(16),
  path TEXT,
  status_code INT,
  tenant_id VARCHAR(64),
  user_email VARCHAR(160),
  user_role VARCHAR(40),
  user_agent VARCHAR(240),
  message TEXT NOT NULL,
  stack TEXT,
  component_stack TEXT,
  occurrences INT NOT NULL DEFAULT 1,
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  triage_summary TEXT,
  telegram_message_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

async function up(pool) {
  await pool.query(DDL);
}

if (require.main === module) {
  const path = require('path');
  if (process.env.NODE_ENV !== 'test') {
    require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  }
  const { pool } = require('../db');
  up(pool)
    .then(async () => {
      console.log('[MIGRATION OK] multi-tenant unique constraints & ops_error_alerts applied');
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[MIGRATION ERROR]', err);
      try {
        await pool.end();
      } catch {}
      process.exit(1);
    });
}

module.exports = { up, DDL };
