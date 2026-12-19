'use strict';

/**
 * Migration: Create saas_pricing_settings singleton table (id = 1)
 * Idempotent and safe to run multiple times.
 */

const DDL = `
CREATE TABLE IF NOT EXISTS saas_pricing_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  principal_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 99.00 CHECK (principal_price_usd > 0),
  principal_reference_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 149.00 CHECK (principal_reference_price_usd >= 0),
  principal_branches_included INTEGER NOT NULL DEFAULT 1 CHECK (principal_branches_included >= 1),
  extra_branch_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 99.00 CHECK (extra_branch_price_usd > 0),
  users_per_branch INTEGER NOT NULL DEFAULT 3 CHECK (users_per_branch >= 1),
  extra_user_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 30.00 CHECK (extra_user_price_usd >= 0),
  memberships_addon_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 99.00 CHECK (memberships_addon_price_usd >= 0),
  memberships_addon_branches_per_block INTEGER NOT NULL DEFAULT 1 CHECK (memberships_addon_branches_per_block >= 1),
  updated_by_user_id VARCHAR(100),
  updated_by_email VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO saas_pricing_settings (
  id, principal_price_usd, principal_reference_price_usd, principal_branches_included,
  extra_branch_price_usd, users_per_branch, extra_user_price_usd,
  memberships_addon_price_usd, memberships_addon_branches_per_block
) VALUES (1, 99.00, 149.00, 1, 99.00, 3, 30.00, 99.00, 1)
ON CONFLICT (id) DO NOTHING;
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
      console.log('[MIGRATION OK] saas_pricing_settings applied');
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
