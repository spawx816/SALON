'use strict';

/**
 * Migración idempotente: Facturación Electrónica Multi-Tenant (DGII e-CF por empresa)
 * - tenant_dgii_configs: configuración fiscal, certificado .p12 cifrado (AES-256-GCM) y ambiente por tenant.
 * - dgii_ecf_transmissions: bitácora aislada de transmisiones salientes y recepciones entrantes por tenant.
 */
async function up(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tenant_dgii_configs (
      tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      environment VARCHAR(20) NOT NULL DEFAULT 'disabled' CHECK (environment IN ('disabled', 'test', 'cert', 'prod')),
      rnc_emisor VARCHAR(20) NOT NULL DEFAULT '',
      razon_social VARCHAR(200) NOT NULL DEFAULT '',
      nombre_comercial VARCHAR(200) NOT NULL DEFAULT '',
      sucursal_code VARCHAR(20) NOT NULL DEFAULT '01',
      direccion_emisor TEXT NOT NULL DEFAULT '',
      municipio VARCHAR(120) NOT NULL DEFAULT '',
      provincia VARCHAR(120) NOT NULL DEFAULT '',
      telefono_emisor VARCHAR(40) NOT NULL DEFAULT '',
      correo_emisor VARCHAR(160) NOT NULL DEFAULT '',
      reception_slug VARCHAR(100) UNIQUE,
      cert_p12_encrypted TEXT,
      cert_p12_iv VARCHAR(64),
      cert_p12_tag VARCHAR(64),
      cert_password_encrypted TEXT,
      cert_password_iv VARCHAR(64),
      cert_password_tag VARCHAR(64),
      cert_filename VARCHAR(200),
      cert_subject VARCHAR(255),
      cert_serial VARCHAR(120),
      cert_expires_at TIMESTAMPTZ,
      certified_at TIMESTAMPTZ,
      updated_by_user_id VARCHAR(100),
      updated_by_email VARCHAR(160),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS dgii_ecf_transmissions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      visit_id VARCHAR(80),
      direction VARCHAR(20) NOT NULL DEFAULT 'outbound',
      encf VARCHAR(30) NOT NULL,
      tipo_ecf VARCHAR(10),
      environment VARCHAR(20) NOT NULL DEFAULT 'test',
      status VARCHAR(40) NOT NULL DEFAULT 'pending',
      track_id VARCHAR(160),
      security_code VARCHAR(32),
      qr_url TEXT,
      signed_xml TEXT,
      dgii_response_json JSONB,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_dgii_ecf_transmissions_tenant_created
      ON dgii_ecf_transmissions (tenant_id, created_at DESC);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_dgii_ecf_transmissions_tenant_encf
      ON dgii_ecf_transmissions (tenant_id, encf);
  `);
}

module.exports = { up };
