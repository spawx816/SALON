'use strict';

const {
  PRINCIPAL_PLAN_DEFAULT_USD,
  PRINCIPAL_PLAN_REFERENCE_USD,
  PRINCIPAL_BRANCHES_INCLUDED_DEFAULT,
  EXTRA_BRANCH_DEFAULT_USD,
  USERS_PER_BRANCH_DEFAULT,
  EXTRA_USER_DEFAULT_USD,
  MEMBERSHIPS_ADDON_DEFAULT_USD,
  MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK,
  setRuntimePricingOverrides,
} = require('./saas_catalog.constants');

const DEFAULT_PRICING_SETTINGS = Object.freeze({
  principal_price_usd: PRINCIPAL_PLAN_DEFAULT_USD,
  principal_reference_price_usd: PRINCIPAL_PLAN_REFERENCE_USD,
  principal_branches_included: PRINCIPAL_BRANCHES_INCLUDED_DEFAULT,
  extra_branch_price_usd: EXTRA_BRANCH_DEFAULT_USD,
  users_per_branch: USERS_PER_BRANCH_DEFAULT,
  extra_user_price_usd: EXTRA_USER_DEFAULT_USD,
  memberships_addon_price_usd: MEMBERSHIPS_ADDON_DEFAULT_USD,
  memberships_addon_branches_per_block: MEMBERSHIPS_ADDON_BRANCHES_PER_BLOCK,
  updated_by_user_id: null,
  updated_by_email: null,
  updated_at: null,
});

function extractRows(res) {
  if (Array.isArray(res)) return Array.isArray(res[0]) ? res[0] : [];
  return Array.isArray(res?.rows) ? res.rows : [];
}

function mapPricingRow(row) {
  if (!row) return { ...DEFAULT_PRICING_SETTINGS };
  return {
    principal_price_usd: Number(row.principal_price_usd ?? DEFAULT_PRICING_SETTINGS.principal_price_usd),
    principal_reference_price_usd: Number(row.principal_reference_price_usd ?? DEFAULT_PRICING_SETTINGS.principal_reference_price_usd),
    principal_branches_included: Math.max(1, parseInt(row.principal_branches_included, 10) || DEFAULT_PRICING_SETTINGS.principal_branches_included),
    extra_branch_price_usd: Number(row.extra_branch_price_usd ?? DEFAULT_PRICING_SETTINGS.extra_branch_price_usd),
    users_per_branch: Math.max(1, parseInt(row.users_per_branch, 10) || DEFAULT_PRICING_SETTINGS.users_per_branch),
    extra_user_price_usd: Number(row.extra_user_price_usd ?? DEFAULT_PRICING_SETTINGS.extra_user_price_usd),
    memberships_addon_price_usd: Number(row.memberships_addon_price_usd ?? DEFAULT_PRICING_SETTINGS.memberships_addon_price_usd),
    memberships_addon_branches_per_block: Math.max(
      1,
      parseInt(row.memberships_addon_branches_per_block, 10) || DEFAULT_PRICING_SETTINGS.memberships_addon_branches_per_block
    ),
    updated_by_user_id: row.updated_by_user_id || null,
    updated_by_email: row.updated_by_email || null,
    updated_at: row.updated_at || null,
  };
}

function createValidationError(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.code = 'INVALID_PRICING_SETTINGS';
  return err;
}

function parseMoney(raw, label, { allowZero = false } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    throw createValidationError(`${label} es obligatorio.`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || (allowZero ? n < 0 : n <= 0) || n > 100000) {
    throw createValidationError(`${label} debe ser un monto válido ${allowZero ? '(>= 0)' : '(> 0)'}.`);
  }
  return Number(n.toFixed(2));
}

function parsePositiveInt(raw, label, { max = 1000 } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    throw createValidationError(`${label} es obligatorio.`);
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw createValidationError(`${label} debe ser un número entero entre 1 y ${max}.`);
  }
  return n;
}

async function ensurePricingSettingsTable(pool) {
  if (!pool || typeof pool.query !== 'function') return;
  try {
    await pool.query(`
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
      )
    `);
    await pool.query(`
      INSERT INTO saas_pricing_settings (
        id, principal_price_usd, principal_reference_price_usd, principal_branches_included,
        extra_branch_price_usd, users_per_branch, extra_user_price_usd,
        memberships_addon_price_usd, memberships_addon_branches_per_block
      ) VALUES (1, 99.00, 149.00, 1, 99.00, 3, 30.00, 99.00, 1)
      ON CONFLICT (id) DO NOTHING
    `);
  } catch (_) {
    // Ignore in mock/non-PG test pools
  }
}

async function getSaasPricingSettings(pool) {
  if (!pool || typeof pool.query !== 'function') {
    return { ...DEFAULT_PRICING_SETTINGS };
  }
  try {
    const res = await pool.query(
      `SELECT principal_price_usd, principal_reference_price_usd, principal_branches_included,
              extra_branch_price_usd, users_per_branch, extra_user_price_usd,
              memberships_addon_price_usd, memberships_addon_branches_per_block,
              updated_by_user_id, updated_by_email, updated_at
       FROM saas_pricing_settings
       WHERE id = 1
       LIMIT 1`
    );
    const rows = extractRows(res);
    const settings = mapPricingRow(rows[0] || null);
    if (rows[0]) {
      setRuntimePricingOverrides(settings);
    }
    return settings;
  } catch (err) {
    if (err?.code === '42P01') {
      await ensurePricingSettingsTable(pool);
      return { ...DEFAULT_PRICING_SETTINGS };
    }
    return { ...DEFAULT_PRICING_SETTINGS };
  }
}

async function loadSaasPricingSettingsIntoCache(pool) {
  return getSaasPricingSettings(pool);
}

async function upsertSaasPricingSettings(pool, payload = {}, actor = {}) {
  const principal_price_usd = parseMoney(payload.principal_price_usd, 'Precio mensual Plan Principal (USD)');
  const principal_reference_price_usd = parseMoney(
    payload.principal_reference_price_usd ?? 0,
    'Precio de referencia tachado (USD)',
    { allowZero: true }
  );
  const principal_branches_included = parsePositiveInt(
    payload.principal_branches_included ?? 1,
    'Sucursales incluidas en la suscripción base',
    { max: 100 }
  );
  const extra_branch_price_usd = parseMoney(
    payload.extra_branch_price_usd,
    'Precio mensual por sucursal adicional (USD)'
  );
  const users_per_branch = parsePositiveInt(
    payload.users_per_branch ?? 3,
    'Usuarios incluidos por sucursal',
    { max: 500 }
  );
  const extra_user_price_usd = parseMoney(
    payload.extra_user_price_usd ?? 30,
    'Precio mensual por usuario adicional (USD)',
    { allowZero: true }
  );
  const memberships_addon_price_usd = parseMoney(
    payload.memberships_addon_price_usd ?? 99,
    'Precio mensual del Add-on Membresías (USD)',
    { allowZero: true }
  );
  const memberships_addon_branches_per_block = parsePositiveInt(
    payload.memberships_addon_branches_per_block ?? 1,
    'Sucursales incluidas por unidad del Add-on Membresías',
    { max: 100 }
  );

  const actorUserId = actor?.id !== undefined && actor?.id !== null ? String(actor.id).slice(0, 100) : null;
  const actorEmail = actor?.email ? String(actor.email).slice(0, 255) : null;

  const upsertSql = `INSERT INTO saas_pricing_settings (
       id,
       principal_price_usd,
       principal_reference_price_usd,
       principal_branches_included,
       extra_branch_price_usd,
       users_per_branch,
       extra_user_price_usd,
       memberships_addon_price_usd,
       memberships_addon_branches_per_block,
       updated_by_user_id,
       updated_by_email,
       created_at,
       updated_at
     ) VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())
     ON CONFLICT (id) DO UPDATE SET
       principal_price_usd = EXCLUDED.principal_price_usd,
       principal_reference_price_usd = EXCLUDED.principal_reference_price_usd,
       principal_branches_included = EXCLUDED.principal_branches_included,
       extra_branch_price_usd = EXCLUDED.extra_branch_price_usd,
       users_per_branch = EXCLUDED.users_per_branch,
       extra_user_price_usd = EXCLUDED.extra_user_price_usd,
       memberships_addon_price_usd = EXCLUDED.memberships_addon_price_usd,
       memberships_addon_branches_per_block = EXCLUDED.memberships_addon_branches_per_block,
       updated_by_user_id = EXCLUDED.updated_by_user_id,
       updated_by_email = EXCLUDED.updated_by_email,
       updated_at = NOW()
     RETURNING principal_price_usd, principal_reference_price_usd, principal_branches_included,
               extra_branch_price_usd, users_per_branch, extra_user_price_usd,
               memberships_addon_price_usd, memberships_addon_branches_per_block,
               updated_by_user_id, updated_by_email, updated_at`;
  const upsertParams = [
    principal_price_usd,
    principal_reference_price_usd,
    principal_branches_included,
    extra_branch_price_usd,
    users_per_branch,
    extra_user_price_usd,
    memberships_addon_price_usd,
    memberships_addon_branches_per_block,
    actorUserId,
    actorEmail,
  ];

  let res;
  try {
    res = await pool.query(upsertSql, upsertParams);
  } catch (err) {
    if (err?.code === '42P01') {
      await ensurePricingSettingsTable(pool);
      res = await pool.query(upsertSql, upsertParams);
    } else {
      throw err;
    }
  }

  // Mantener sincronizada la fila PRINCIPAL de saas_plans si existe
  try {
    await pool.query(
      `UPDATE saas_plans
       SET price = $1,
           price_per_branch = $1,
           price_monthly = $1,
           users_per_branch = $2,
           extra_user_price = $3
       WHERE UPPER(code) = 'PRINCIPAL'`,
      [principal_price_usd, users_per_branch, extra_user_price_usd]
    );
  } catch (_) {
    // Algunas instancias de prueba no tienen todas las columnas de saas_plans
  }

  const saved = mapPricingRow(extractRows(res)[0] || {
    principal_price_usd,
    principal_reference_price_usd,
    principal_branches_included,
    extra_branch_price_usd,
    users_per_branch,
    extra_user_price_usd,
    memberships_addon_price_usd,
    memberships_addon_branches_per_block,
    updated_by_user_id: actorUserId,
    updated_by_email: actorEmail,
    updated_at: new Date().toISOString(),
  });

  setRuntimePricingOverrides(saved);
  return saved;
}

module.exports = {
  DEFAULT_PRICING_SETTINGS,
  ensurePricingSettingsTable,
  getSaasPricingSettings,
  loadSaasPricingSettingsIntoCache,
  upsertSaasPricingSettings,
};
