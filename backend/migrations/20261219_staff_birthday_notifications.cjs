'use strict';

/**
 * Migration: Add fecha_nacimiento to staff_records and create staff_birthday_notifications audit table
 * Idempotent and safe to run multiple times.
 */

const DDL = `
ALTER TABLE staff_records
  ADD COLUMN IF NOT EXISTS fecha_nacimiento DATE;

CREATE TABLE IF NOT EXISTS staff_birthday_notifications (
  id SERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id INTEGER NOT NULL REFERENCES staff_records(id) ON DELETE CASCADE,
  branch_id VARCHAR(64),
  birthday_year INTEGER NOT NULL,
  birthday_date DATE NOT NULL,
  recipients TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'sent',
  error_message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_staff_birthday_notif_year UNIQUE (tenant_id, staff_id, birthday_year)
);

CREATE INDEX IF NOT EXISTS idx_staff_bday_notif_tenant_year
  ON staff_birthday_notifications (tenant_id, birthday_year, birthday_date);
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
      console.log('[MIGRATION OK] staff_birthday_notifications applied');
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
