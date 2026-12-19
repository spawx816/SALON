'use strict';

/**
 * Continuous Multi-Tenant & Schema Integrity Audit
 *
 * Usage:
 *   node backend/scripts/audit_multitenant_integrity.cjs        # Static code + schema check (no DB needed)
 *   node backend/scripts/audit_multitenant_integrity.cjs --db   # Static check + live PostgreSQL pg_indexes check
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const ROUTES_DIR = path.join(ROOT, 'backend', 'routes');
const SCHEMA_SQL = path.join(ROOT, 'backend', 'backups', 'independent_schema.sql');

const FORBIDDEN_GLOBAL_CONSTRAINTS = [
  'commission_categories_nombre_key',
  'holidays_date_key',
  'payroll_concepts_code_key',
  'company_ncf_counters_tipo_comprobante_key',
  'idx_company_ncf_counters_tenant_unique',
  'commission_payouts_payout_number_key',
  'gift_cards_code_key',
  'unique_emp_service',
];

// Documented global unique indexes on tables that also carry tenant_id
// (cryptographic tokens, idempotency keys, public slugs, internal alert IDs, or child-table scoped by UUID session_id).
const ALLOWED_GLOBAL_UNIQUE_INDEXES = new Set([
  'kiosk_devices_token_hash_key',
  'kiosk_employee_sessions_token_hash_key',
  'ops_error_alerts_error_id_key',
  'saas_checkout_orders_idempotency_key_key',
  'saas_checkout_orders_order_number_key',
  'saas_checkout_orders_payment_link_token_key',
  'uq_saas_webhook_events_prov_id',
  'tenant_dgii_configs_reception_slug_key',
  'tenant_welcome_email_queue_idempotency_key_key',
  'uq_inv_phys_item_product',
]);

function runStaticAudit() {
  const issues = [];

  // 1. Check backend/routes for SQL interpolation of tenantId / req.tenantId
  const routeFiles = fs.readdirSync(ROUTES_DIR).filter((f) => f.endsWith('.js') || f.endsWith('.cjs'));
  const sqlKeywordRe = /\b(SELECT|INSERT|UPDATE|DELETE|WHERE|AND|FROM|JOIN)\b/i;
  const tenantInterpRe = /\$\{(?:req\.)?tenantId\}/;
  const uncastSubqueryRe = /\bc\.id\s+(?:NOT\s+)?IN\s*\(\s*SELECT[^)]*client_id\b(?!::text)/i;

  for (const file of routeFiles) {
    const fullPath = path.join(ROUTES_DIR, file);
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('console.')) continue;

      if (tenantInterpRe.test(line) && sqlKeywordRe.test(line)) {
        issues.push(`[SQL_TENANT_INTERP] backend/routes/${file}:${i + 1}: ${trimmed}`);
      }
      if (uncastSubqueryRe.test(line) && !/c\.id::text/.test(line)) {
        issues.push(`[UNCAST_CLIENT_ID_SUBQUERY] backend/routes/${file}:${i + 1}: ${trimmed}`);
      }
    }
  }

  // 2. Check independent_schema.sql for eradicated global unique constraints
  if (fs.existsSync(SCHEMA_SQL)) {
    const schemaTxt = fs.readFileSync(SCHEMA_SQL, 'utf8');
    for (const badName of FORBIDDEN_GLOBAL_CONSTRAINTS) {
      if (schemaTxt.includes(badName)) {
        issues.push(`[SCHEMA_GLOBAL_UNIQUE] backend/backups/independent_schema.sql still references "${badName}"`);
      }
    }
  } else {
    issues.push('[SCHEMA_FILE_MISSING] backend/backups/independent_schema.sql not found');
  }

  // 3. Check db.js ON CONFLICT mappings for eradicated single-tenant keys
  const dbJsPath = path.join(ROOT, 'backend', 'db.js');
  if (fs.existsSync(dbJsPath)) {
    const dbTxt = fs.readFileSync(dbJsPath, 'utf8');
    if (/ON CONFLICT\s*\(\s*employee_id\s*,\s*service_name\s*\)/i.test(dbTxt)) {
      issues.push('[DBJS_ON_CONFLICT] backend/db.js still uses ON CONFLICT (employee_id, service_name) without tenant_id');
    }
    if (/ON CONFLICT\s*\(\s*date\s*\)/i.test(dbTxt)) {
      issues.push('[DBJS_ON_CONFLICT] backend/db.js still uses ON CONFLICT (date) without tenant_id');
    }
  }

  return issues;
}

async function runDbAudit() {
  const issues = [];
  if (process.env.NODE_ENV !== 'test') {
    require('dotenv').config({ path: path.join(ROOT, 'backend', '.env') });
  }
  const { pool } = require(path.join(ROOT, 'backend', 'db'));
  try {
    const [rows] = await pool.query(`
      SELECT
        i.tablename AS table_name,
        i.indexname AS index_name,
        i.indexdef
      FROM pg_indexes i
      WHERE i.schemaname = 'public'
        AND i.indexdef LIKE 'CREATE UNIQUE INDEX%'
        AND i.indexname NOT LIKE '%_pkey'
        AND EXISTS (
          SELECT 1 FROM information_schema.columns ic
          WHERE ic.table_schema = 'public' AND ic.table_name = i.tablename AND ic.column_name = 'tenant_id'
        )
        AND i.indexdef NOT LIKE '%tenant_id%'
      ORDER BY i.tablename, i.indexname
    `);

    for (const r of rows) {
      if (!ALLOWED_GLOBAL_UNIQUE_INDEXES.has(r.index_name)) {
        issues.push(`[DB_GLOBAL_UNIQUE] ${r.table_name}.${r.index_name}: ${r.indexdef}`);
      }
    }

    // Verify ops_error_alerts exists
    const [reg] = await pool.query("SELECT to_regclass('public.ops_error_alerts') AS rel");
    if (!reg || !reg[0] || !reg[0].rel) {
      issues.push('[DB_MISSING_TABLE] public.ops_error_alerts does not exist');
    }
  } finally {
    await pool.end().catch(() => {});
  }
  return issues;
}

async function main() {
  const checkDb = process.argv.includes('--db');
  const staticIssues = runStaticAudit();
  const dbIssues = checkDb ? await runDbAudit() : [];
  const allIssues = [...staticIssues, ...dbIssues];

  if (allIssues.length > 0) {
    console.error(`[AUDIT FAILED] ${allIssues.length} multi-tenant integrity issue(s) found:`);
    for (const iss of allIssues) console.error('  -', iss);
    process.exit(1);
  }

  console.log(`[AUDIT OK] Static${checkDb ? ' + Live DB' : ''} multi-tenant integrity checks passed (0 issues).`);
  process.exit(0);
}

main().catch((err) => {
  console.error('[AUDIT ERROR]', err);
  process.exit(1);
});
