'use strict';

const { pool: defaultPool } = require('../db');

/**
 * Migración Canónica: Tabla Global de Parámetros Comerciales y Precios SaaS (saas_pricing_settings)
 * - Clasificación: Tabla Global / Control Plane (sin tenant_id).
 * - Garantiza una única fila global mediante CHECK (id = 1) y PRIMARY KEY.
 * - Define de forma configurable desde Super Admin:
 *   - Precio mensual del Plan Principal (por defecto US$99.00, 1 sucursal incluida)
 *   - Precio mensual por cada sucursal adicional (por defecto US$99.00)
 *   - Precio de referencia tachado (por defecto US$149.00)
 *   - Usuarios incluidos por sucursal (por defecto 3) y precio por usuario adicional (por defecto US$30.00)
 *   - Precio del Add-on de Suscripciones y Membresías B2C (por defecto US$99.00)
 *   - Sucursales cubiertas por unidad del Add-on de Membresías (por defecto 1 sucursal; +US$99 por sucursal adicional)
 * - Idempotente sobre cualquier esquema objetivo.
 */
async function up(targetPool = defaultPool, targetSchema = 'public') {
  const conn = await targetPool.getConnection();
  try {
    const schema = targetSchema || 'public';
    await conn.query('BEGIN');

    await conn.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".saas_pricing_settings (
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
    `);

    await conn.query(`
      INSERT INTO "${schema}".saas_pricing_settings (
        id,
        principal_price_usd,
        principal_reference_price_usd,
        principal_branches_included,
        extra_branch_price_usd,
        users_per_branch,
        extra_user_price_usd,
        memberships_addon_price_usd,
        memberships_addon_branches_per_block
      ) VALUES (1, 99.00, 149.00, 1, 99.00, 3, 30.00, 99.00, 1)
      ON CONFLICT (id) DO NOTHING;
    `);

    await conn.query('COMMIT');
    return true;
  } catch (err) {
    await conn.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  up()
    .then(() => {
      console.log('✅ Migración 20261207_saas_pricing_settings completada.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ Error en migración 20261207_saas_pricing_settings:', err);
      process.exit(1);
    });
}

module.exports = { up };
