'use strict';

/**
 * Migration: Scope commission_categories unique constraint per tenant
 * Replaces global UNIQUE (nombre) with unique index on (tenant_id, LOWER(TRIM(nombre))).
 * Idempotent and safe to run multiple times.
 */

const DDL = `
ALTER TABLE commission_categories
  DROP CONSTRAINT IF EXISTS commission_categories_nombre_key;

DROP INDEX IF EXISTS commission_categories_nombre_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_commission_categories_tenant_nombre
  ON commission_categories (tenant_id, LOWER(TRIM(nombre)));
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
      console.log('[MIGRATION OK] commission_categories tenant-scoped unique index applied');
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
