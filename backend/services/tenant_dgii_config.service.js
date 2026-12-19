'use strict';

const crypto = require('crypto');

let forge = null;
try { forge = require('node-forge'); } catch (_) {}
let dgiiEcfLib = {};
try { dgiiEcfLib = require('dgii-ecf'); } catch (_) {}

const ALLOWED_ENVIRONMENTS = Object.freeze(['disabled', 'test', 'cert', 'prod']);
const MAX_P12_BASE64_LENGTH = 512 * 1024; // 512KB base64 (~384KB .p12 binario)
const CACHE_TTL_MS = 60 * 1000;

const runtimeCacheByTenant = new Map();
const slugToTenantCache = new Map();
let tablesReady = false;
let tablesInitPromise = null;

function extractRows(res) {
  if (Array.isArray(res)) return Array.isArray(res[0]) ? res[0] : [];
  return Array.isArray(res?.rows) ? res.rows : [];
}

function createHttpError(statusCode, message, code = 'DGII_CONFIG_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function deriveMasterKey() {
  const rawKey = process.env.DGII_ENCRYPTION_KEY || process.env.STORAGE_ENCRYPTION_KEY;
  if (rawKey && typeof rawKey === 'string' && rawKey.trim().length > 0) {
    const trimmed = rawKey.trim();
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      return Buffer.from(trimmed, 'hex');
    }
    if (trimmed.length === 32) {
      return Buffer.from(trimmed, 'utf8');
    }
    return crypto.createHash('sha256').update(trimmed).digest();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL SECURITY DEFENSE: DGII_ENCRYPTION_KEY/STORAGE_ENCRYPTION_KEY missing in production.');
  }
  return crypto.createHash('sha256').update('salonpro-dev-dgii-secret-key-32b').digest();
}

function buildAad(tenantId, field) {
  return Buffer.from(`tenant_dgii_configs:${String(tenantId)}:${String(field)}`, 'utf8');
}

function encryptTenantDgiiSecret(tenantId, field, plaintext) {
  if (!tenantId) throw createHttpError(400, 'tenantId requerido para cifrar secreto DGII.');
  const key = deriveMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(buildAad(tenantId, field));
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: encrypted.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
  };
}

function decryptTenantDgiiSecret(tenantId, field, encryptedHex, ivHex, tagHex) {
  if (!tenantId || !encryptedHex || !ivHex || !tagHex) return null;
  const key = deriveMasterKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAAD(buildAad(tenantId, field));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function sanitizeSlug(rawSlug, fallback = '') {
  const base = String(rawSlug || fallback || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base;
}

function normalizeRnc(rawRnc) {
  return String(rawRnc || '').replace(/\D/g, '');
}

function computeDaysRemaining(expiresAt) {
  if (!expiresAt) return null;
  const exp = new Date(expiresAt);
  if (Number.isNaN(exp.getTime())) return null;
  return Math.ceil((exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

function parseAndValidateP12(p12Buffer, password) {
  if (!forge) {
    throw createHttpError(500, 'La librería criptográfica node-forge no está disponible en el servidor.', 'FORGE_UNAVAILABLE');
  }
  if (!Buffer.isBuffer(p12Buffer) || p12Buffer.length < 32) {
    throw createHttpError(400, 'El archivo .p12/.pfx está vacío o corrupto.', 'INVALID_P12_CERTIFICATE');
  }

  let p12;
  try {
    const p12Asn1 = forge.asn1.fromDer(p12Buffer.toString('binary'));
    p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, String(password ?? ''));
  } catch (err) {
    throw createHttpError(
      400,
      'No se pudo abrir el certificado .p12/.pfx. Verifica que el archivo sea válido y la contraseña sea correcta.',
      'INVALID_P12_CERTIFICATE'
    );
  }

  let privateKeyPem = null;
  let certificatePem = null;
  let parsedCert = null;

  for (const safeContent of p12.safeContents || []) {
    for (const safeBag of safeContent.safeBags || []) {
      if (safeBag.key && !privateKeyPem) {
        privateKeyPem = forge.pki.privateKeyToPem(safeBag.key);
      }
      if (safeBag.cert && !parsedCert) {
        parsedCert = safeBag.cert;
        certificatePem = forge.pki.certificateToPem(safeBag.cert);
      }
    }
  }

  if (!privateKeyPem || !certificatePem || !parsedCert) {
    throw createHttpError(
      400,
      'El archivo .p12/.pfx debe contener tanto una clave privada como un certificado digital X.509.',
      'INVALID_P12_CERTIFICATE'
    );
  }

  const notBefore = parsedCert.validity?.notBefore ? new Date(parsedCert.validity.notBefore) : null;
  const notAfter = parsedCert.validity?.notAfter ? new Date(parsedCert.validity.notAfter) : null;

  if (notAfter && notAfter.getTime() < Date.now()) {
    throw createHttpError(
      400,
      `El certificado digital está vencido desde el ${notAfter.toISOString().slice(0, 10)}. Debes cargar un certificado vigente.`,
      'EXPIRED_P12_CERTIFICATE'
    );
  }

  const cnAttr = parsedCert.subject?.getField?.('CN');
  const orgAttr = parsedCert.subject?.getField?.('O');
  const subject = String(cnAttr?.value || orgAttr?.value || '').trim().slice(0, 250);
  const serialNumber = String(parsedCert.serialNumber || '').trim().slice(0, 120);

  return {
    privateKeyPem,
    certificatePem,
    subject,
    serialNumber,
    notBefore,
    notAfter,
  };
}

function invalidateTenantDgiiCache(tenantId, receptionSlug = null) {
  if (tenantId) {
    const prev = runtimeCacheByTenant.get(String(tenantId));
    if (prev?.data?.receptionSlug) {
      slugToTenantCache.delete(String(prev.data.receptionSlug).toLowerCase());
    }
    runtimeCacheByTenant.delete(String(tenantId));
  }
  if (receptionSlug) {
    slugToTenantCache.delete(String(receptionSlug).toLowerCase());
  }
}

async function ensureTenantDgiiTables(pool) {
  if (!pool || typeof pool.query !== 'function') return;
  if (tablesReady) return;
  if (tablesInitPromise) return tablesInitPromise;

  tablesInitPromise = (async () => {
    try {
      const checkRes = await pool.query(
        "SELECT to_regclass('public.tenant_dgii_configs') AS cfg_tbl, to_regclass('public.dgii_ecf_transmissions') AS tx_tbl"
      );
      const checkRow = extractRows(checkRes)[0];
      if (checkRow?.cfg_tbl && checkRow?.tx_tbl) {
        tablesReady = true;
        return;
      }
    } catch (_) {
      // Continuar con migración idempotente si el motor no soporta to_regclass
    }
    const { up } = require('../migrations/20261219_tenant_dgii_configs.cjs');
    await up(pool);
    tablesReady = true;
  })().catch((err) => {
    tablesInitPromise = null;
    console.warn('⚠️ [DGII MULTI-TENANT] No se pudieron verificar tablas tenant_dgii_configs:', err.message);
    throw err;
  });

  return tablesInitPromise;
}

function buildReceptionUrls(baseUrl, slug) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const safeSlug = String(slug || '').trim();
  if (!safeSlug) return null;
  const prefix = `${cleanBase}/fe/${encodeURIComponent(safeSlug)}`;
  return {
    semilla: `${prefix}/autenticacion/api/Semilla`,
    validacion_certificado: `${prefix}/autenticacion/api/ValidacionCertificado`,
    recepcion_ecf: `${prefix}/recepcion/api/ecf`,
    aprobacion_comercial: `${prefix}/aprobacioncomercial/api/ecf`,
  };
}

function mapEnvironmentToDgiiSdk(envName) {
  const env = dgiiEcfLib?.ENVIRONMENT;
  if (!env) return null;
  if (envName === 'prod') return env.PROD;
  if (envName === 'cert') return env.CERT;
  return env.DEV;
}

async function getTenantDgiiMetadata(pool, tenantId, baseUrl = '') {
  await ensureTenantDgiiTables(pool);
  const tenantRes = await pool.query(
    'SELECT id, business_name, slug, rnc, address, phone, email FROM tenants WHERE id = ? LIMIT 1',
    [tenantId]
  );
  const tenant = extractRows(tenantRes)[0];
  if (!tenant) throw createHttpError(404, 'Empresa no encontrada.', 'TENANT_NOT_FOUND');

  const cfgRes = await pool.query(
    `SELECT tenant_id, enabled, environment, rnc_emisor, razon_social, nombre_comercial,
            sucursal_code, direccion_emisor, municipio, provincia, telefono_emisor, correo_emisor,
            reception_slug, (cert_p12_encrypted IS NOT NULL AND cert_password_encrypted IS NOT NULL) AS has_cert,
            cert_filename, cert_subject, cert_serial, cert_expires_at, certified_at,
            updated_by_user_id, updated_by_email, created_at, updated_at
     FROM tenant_dgii_configs
     WHERE tenant_id = ?
     LIMIT 1`,
    [tenantId]
  );
  const cfg = extractRows(cfgRes)[0] || null;
  const txRes = await pool.query(
    `SELECT id, visit_id, direction, encf, tipo_ecf, environment, status, track_id,
            security_code, qr_url, error_message, created_at
     FROM dgii_ecf_transmissions
     WHERE tenant_id = ?
     ORDER BY created_at DESC
     LIMIT 10`,
    [tenantId]
  ).catch(() => [[]]);
  const transmissions = extractRows(txRes);

  const effectiveSlug = cfg?.reception_slug || sanitizeSlug(tenant.slug, tenant.business_name) || String(tenant.id).slice(0, 8);
  const effectiveBaseUrl = baseUrl || process.env.PUBLIC_APP_URL || process.env.APP_URL || 'https://etereasapp.com';
  const daysRemaining = computeDaysRemaining(cfg?.cert_expires_at);

  return {
    tenant_id: tenant.id,
    tenant_name: tenant.business_name,
    enabled: Boolean(cfg?.enabled),
    environment: cfg?.environment || 'disabled',
    rnc_emisor: cfg?.rnc_emisor || normalizeRnc(tenant.rnc),
    razon_social: cfg?.razon_social || tenant.business_name || '',
    nombre_comercial: cfg?.nombre_comercial || tenant.business_name || '',
    sucursal_code: cfg?.sucursal_code || '01',
    direccion_emisor: cfg?.direccion_emisor || tenant.address || '',
    municipio: cfg?.municipio || '',
    provincia: cfg?.provincia || '',
    telefono_emisor: cfg?.telefono_emisor || tenant.phone || '',
    correo_emisor: cfg?.correo_emisor || tenant.email || '',
    reception_slug: effectiveSlug,
    reception_urls: buildReceptionUrls(effectiveBaseUrl, effectiveSlug),
    has_cert: Boolean(cfg?.has_cert),
    cert_filename: cfg?.cert_filename || null,
    cert_subject: cfg?.cert_subject || null,
    cert_serial: cfg?.cert_serial || null,
    cert_expires_at: cfg?.cert_expires_at || null,
    cert_days_remaining: daysRemaining,
    cert_expiring_soon: daysRemaining !== null && daysRemaining <= 30,
    cert_expired: daysRemaining !== null && daysRemaining < 0,
    certified_at: cfg?.certified_at || null,
    updated_by_email: cfg?.updated_by_email || null,
    updated_at: cfg?.updated_at || null,
    recent_transmissions: transmissions,
  };
}

async function listTenantDgiiStatuses(pool) {
  const statusMap = new Map();
  try {
    await ensureTenantDgiiTables(pool);
    const res = await pool.query(`
      SELECT tenant_id, enabled, environment, rnc_emisor, reception_slug,
             (cert_p12_encrypted IS NOT NULL AND cert_password_encrypted IS NOT NULL) AS has_cert,
             cert_expires_at
      FROM tenant_dgii_configs
    `);
    for (const row of extractRows(res)) {
      const daysRemaining = computeDaysRemaining(row.cert_expires_at);
      statusMap.set(String(row.tenant_id), {
        enabled: Boolean(row.enabled),
        environment: row.environment || 'disabled',
        rnc_emisor: row.rnc_emisor || '',
        reception_slug: row.reception_slug || '',
        has_cert: Boolean(row.has_cert),
        cert_expires_at: row.cert_expires_at || null,
        cert_days_remaining: daysRemaining,
        cert_expiring_soon: daysRemaining !== null && daysRemaining <= 30,
        cert_expired: daysRemaining !== null && daysRemaining < 0,
      });
    }
  } catch (err) {
    console.warn('⚠️ [DGII MULTI-TENANT] No se pudo listar estados DGII:', err.message);
  }
  return statusMap;
}

async function upsertTenantDgiiConfig(pool, tenantId, payload = {}, actor = {}) {
  await ensureTenantDgiiTables(pool);
  const tenantRes = await pool.query('SELECT id, business_name, slug FROM tenants WHERE id = ? LIMIT 1', [tenantId]);
  const tenant = extractRows(tenantRes)[0];
  if (!tenant) throw createHttpError(404, 'Empresa no encontrada.', 'TENANT_NOT_FOUND');

  const existingRes = await pool.query('SELECT * FROM tenant_dgii_configs WHERE tenant_id = ? LIMIT 1', [tenantId]);
  const existing = extractRows(existingRes)[0] || null;

  const environment = String(payload.environment ?? existing?.environment ?? 'disabled').trim().toLowerCase();
  if (!ALLOWED_ENVIRONMENTS.includes(environment)) {
    throw createHttpError(400, 'Ambiente inválido. Valores permitidos: disabled, test, cert, prod.', 'INVALID_ENVIRONMENT');
  }

  const enabled = payload.enabled !== undefined ? Boolean(payload.enabled) : Boolean(existing?.enabled);
  const rncEmisor = normalizeRnc(payload.rnc_emisor !== undefined ? payload.rnc_emisor : existing?.rnc_emisor);
  const razonSocial = String(payload.razon_social !== undefined ? payload.razon_social : (existing?.razon_social || tenant.business_name || '')).trim().slice(0, 200);
  const nombreComercial = String(payload.nombre_comercial !== undefined ? payload.nombre_comercial : (existing?.nombre_comercial || tenant.business_name || '')).trim().slice(0, 200);
  const sucursalCode = String(payload.sucursal_code !== undefined ? payload.sucursal_code : (existing?.sucursal_code || '01')).trim().slice(0, 20) || '01';
  const direccionEmisor = String(payload.direccion_emisor !== undefined ? payload.direccion_emisor : (existing?.direccion_emisor || '')).trim().slice(0, 500);
  const municipio = String(payload.municipio !== undefined ? payload.municipio : (existing?.municipio || '')).trim().slice(0, 120);
  const provincia = String(payload.provincia !== undefined ? payload.provincia : (existing?.provincia || '')).trim().slice(0, 120);
  const telefonoEmisor = String(payload.telefono_emisor !== undefined ? payload.telefono_emisor : (existing?.telefono_emisor || '')).trim().slice(0, 40);
  const correoEmisor = String(payload.correo_emisor !== undefined ? payload.correo_emisor : (existing?.correo_emisor || '')).trim().slice(0, 160);

  const requestedSlug = payload.reception_slug !== undefined
    ? sanitizeSlug(payload.reception_slug)
    : sanitizeSlug(existing?.reception_slug, tenant.slug || tenant.business_name);
  const receptionSlug = requestedSlug || sanitizeSlug(String(tenant.id).slice(0, 12));

  if (receptionSlug) {
    const slugCheck = await pool.query(
      'SELECT tenant_id FROM tenant_dgii_configs WHERE LOWER(reception_slug) = LOWER(?) AND tenant_id <> ? LIMIT 1',
      [receptionSlug, tenantId]
    );
    if (extractRows(slugCheck).length > 0) {
      throw createHttpError(400, `El slug de recepción "${receptionSlug}" ya está en uso por otra empresa.`, 'DUPLICATE_RECEPTION_SLUG');
    }
  }

  let certP12Enc = existing?.cert_p12_encrypted || null;
  let certP12Iv = existing?.cert_p12_iv || null;
  let certP12Tag = existing?.cert_p12_tag || null;
  let certPwdEnc = existing?.cert_password_encrypted || null;
  let certPwdIv = existing?.cert_password_iv || null;
  let certPwdTag = existing?.cert_password_tag || null;
  let certFilename = existing?.cert_filename || null;
  let certSubject = existing?.cert_subject || null;
  let certSerial = existing?.cert_serial || null;
  let certExpiresAt = existing?.cert_expires_at || null;

  if (payload.clear_certificate === true) {
    certP12Enc = null;
    certP12Iv = null;
    certP12Tag = null;
    certPwdEnc = null;
    certPwdIv = null;
    certPwdTag = null;
    certFilename = null;
    certSubject = null;
    certSerial = null;
    certExpiresAt = null;
  }

  const rawBase64 = payload.cert_p12_base64 ? String(payload.cert_p12_base64).trim() : '';
  if (rawBase64) {
    const strippedBase64 = rawBase64.replace(/^data:[^;]+;base64,/i, '').trim();
    if (strippedBase64.length > MAX_P12_BASE64_LENGTH) {
      throw createHttpError(400, 'El certificado .p12/.pfx excede el tamaño máximo permitido (384 KB).', 'P12_TOO_LARGE');
    }
    const pwdToUse = payload.cert_password !== undefined ? String(payload.cert_password) : '';
    if (!pwdToUse) {
      throw createHttpError(400, 'Debes indicar la contraseña del certificado .p12/.pfx para validarlo y cifrarlo.', 'MISSING_CERT_PASSWORD');
    }
    const p12Buffer = Buffer.from(strippedBase64, 'base64');
    const parsed = parseAndValidateP12(p12Buffer, pwdToUse);

    const encP12 = encryptTenantDgiiSecret(tenantId, 'cert_p12', strippedBase64);
    const encPwd = encryptTenantDgiiSecret(tenantId, 'cert_password', pwdToUse);
    certP12Enc = encP12.encrypted;
    certP12Iv = encP12.iv;
    certP12Tag = encP12.tag;
    certPwdEnc = encPwd.encrypted;
    certPwdIv = encPwd.iv;
    certPwdTag = encPwd.tag;
    certFilename = String(payload.cert_filename || 'certificado.p12').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180);
    certSubject = parsed.subject || null;
    certSerial = parsed.serialNumber || null;
    certExpiresAt = parsed.notAfter ? parsed.notAfter.toISOString() : null;
  } else if (payload.cert_password && certP12Enc && certP12Iv && certP12Tag) {
    // Permitir actualizar únicamente la contraseña del certificado ya almacenado si la nueva lo abre correctamente
    const currentBase64 = decryptTenantDgiiSecret(tenantId, 'cert_p12', certP12Enc, certP12Iv, certP12Tag);
    const p12Buffer = Buffer.from(currentBase64, 'base64');
    const parsed = parseAndValidateP12(p12Buffer, String(payload.cert_password));
    const encPwd = encryptTenantDgiiSecret(tenantId, 'cert_password', String(payload.cert_password));
    certPwdEnc = encPwd.encrypted;
    certPwdIv = encPwd.iv;
    certPwdTag = encPwd.tag;
    certSubject = parsed.subject || certSubject;
    certSerial = parsed.serialNumber || certSerial;
    certExpiresAt = parsed.notAfter ? parsed.notAfter.toISOString() : certExpiresAt;
  }

  const effectiveEnabled = enabled && environment !== 'disabled';
  if (effectiveEnabled) {
    if (rncEmisor.length !== 9 && rncEmisor.length !== 11) {
      throw createHttpError(400, 'Para activar e-CF debes ingresar un RNC/Cédula emisor válido (9 u 11 dígitos).', 'INVALID_RNC');
    }
    if (!certP12Enc || !certPwdEnc) {
      throw createHttpError(400, 'Para activar e-CF debes cargar el certificado digital (.p12/.pfx) de esta empresa.', 'MISSING_CERT');
    }
    if (certExpiresAt && new Date(certExpiresAt).getTime() < Date.now()) {
      throw createHttpError(400, 'No se puede activar e-CF con un certificado digital vencido.', 'EXPIRED_P12_CERTIFICATE');
    }
  }

  const certifiedAt = effectiveEnabled && environment === 'prod'
    ? (existing?.certified_at || new Date().toISOString())
    : (existing?.certified_at || null);

  await pool.query(
    `INSERT INTO tenant_dgii_configs (
       tenant_id, enabled, environment, rnc_emisor, razon_social, nombre_comercial,
       sucursal_code, direccion_emisor, municipio, provincia, telefono_emisor, correo_emisor,
       reception_slug,
       cert_p12_encrypted, cert_p12_iv, cert_p12_tag,
       cert_password_encrypted, cert_password_iv, cert_password_tag,
       cert_filename, cert_subject, cert_serial, cert_expires_at, certified_at,
       updated_by_user_id, updated_by_email, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET
       enabled = EXCLUDED.enabled,
       environment = EXCLUDED.environment,
       rnc_emisor = EXCLUDED.rnc_emisor,
       razon_social = EXCLUDED.razon_social,
       nombre_comercial = EXCLUDED.nombre_comercial,
       sucursal_code = EXCLUDED.sucursal_code,
       direccion_emisor = EXCLUDED.direccion_emisor,
       municipio = EXCLUDED.municipio,
       provincia = EXCLUDED.provincia,
       telefono_emisor = EXCLUDED.telefono_emisor,
       correo_emisor = EXCLUDED.correo_emisor,
       reception_slug = EXCLUDED.reception_slug,
       cert_p12_encrypted = EXCLUDED.cert_p12_encrypted,
       cert_p12_iv = EXCLUDED.cert_p12_iv,
       cert_p12_tag = EXCLUDED.cert_p12_tag,
       cert_password_encrypted = EXCLUDED.cert_password_encrypted,
       cert_password_iv = EXCLUDED.cert_password_iv,
       cert_password_tag = EXCLUDED.cert_password_tag,
       cert_filename = EXCLUDED.cert_filename,
       cert_subject = EXCLUDED.cert_subject,
       cert_serial = EXCLUDED.cert_serial,
       cert_expires_at = EXCLUDED.cert_expires_at,
       certified_at = EXCLUDED.certified_at,
       updated_by_user_id = EXCLUDED.updated_by_user_id,
       updated_by_email = EXCLUDED.updated_by_email,
       updated_at = NOW()`,
    [
      tenantId,
      effectiveEnabled,
      effectiveEnabled ? environment : (enabled ? 'disabled' : environment),
      rncEmisor,
      razonSocial,
      nombreComercial,
      sucursalCode,
      direccionEmisor,
      municipio,
      provincia,
      telefonoEmisor,
      correoEmisor,
      receptionSlug,
      certP12Enc,
      certP12Iv,
      certP12Tag,
      certPwdEnc,
      certPwdIv,
      certPwdTag,
      certFilename,
      certSubject,
      certSerial,
      certExpiresAt,
      certifiedAt,
      actor?.id ? String(actor.id) : null,
      actor?.email ? String(actor.email) : null,
    ]
  );

  // Sincronizar bandera de módulo dgii_ecf en tenants.modules_config
  await pool.query(
    `UPDATE tenants
     SET modules_config = jsonb_set(COALESCE(modules_config, '{}'::jsonb), '{dgii_ecf}', to_jsonb(?::boolean), true)
     WHERE id = ?`,
    [effectiveEnabled, tenantId]
  ).catch(() => {});

  invalidateTenantDgiiCache(tenantId, existing?.reception_slug);
  invalidateTenantDgiiCache(tenantId, receptionSlug);

  return getTenantDgiiMetadata(pool, tenantId, actor?.baseUrl || '');
}

async function getTenantDgiiRuntimeCredentials(pool, tenantId) {
  if (!tenantId || !pool) return null;
  const cacheKey = String(tenantId);
  const cached = runtimeCacheByTenant.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    await ensureTenantDgiiTables(pool);
    const res = await pool.query('SELECT * FROM tenant_dgii_configs WHERE tenant_id = ? LIMIT 1', [tenantId]);
    const row = extractRows(res)[0];
    if (!row || !row.enabled || row.environment === 'disabled' || !row.rnc_emisor) {
      runtimeCacheByTenant.set(cacheKey, { data: null, expiresAt: Date.now() + CACHE_TTL_MS });
      return null;
    }
    if (!row.cert_p12_encrypted || !row.cert_password_encrypted) {
      runtimeCacheByTenant.set(cacheKey, { data: null, expiresAt: Date.now() + CACHE_TTL_MS });
      return null;
    }
    if (row.cert_expires_at && new Date(row.cert_expires_at).getTime() < Date.now()) {
      console.warn(`⚠️ [DGII MULTI-TENANT] Certificado expirado para tenant ${tenantId}`);
      runtimeCacheByTenant.set(cacheKey, { data: null, expiresAt: Date.now() + CACHE_TTL_MS });
      return null;
    }

    const base64P12 = decryptTenantDgiiSecret(tenantId, 'cert_p12', row.cert_p12_encrypted, row.cert_p12_iv, row.cert_p12_tag);
    const password = decryptTenantDgiiSecret(tenantId, 'cert_password', row.cert_password_encrypted, row.cert_password_iv, row.cert_password_tag);
    const parsed = parseAndValidateP12(Buffer.from(base64P12, 'base64'), password);

    const data = {
      tenantId: String(row.tenant_id),
      enabled: true,
      environment: row.environment,
      receptionSlug: row.reception_slug || '',
      issuer: {
        rnc_emisor: String(row.rnc_emisor).trim(),
        razon_social: String(row.razon_social || '').trim(),
        nombre_comercial: String(row.nombre_comercial || row.razon_social || '').trim(),
        sucursal_code: String(row.sucursal_code || '01').trim(),
        direccion_emisor: String(row.direccion_emisor || '').trim(),
        municipio: String(row.municipio || '').trim(),
        provincia: String(row.provincia || '').trim(),
        telefono_emisor: String(row.telefono_emisor || '').trim(),
        correo_emisor: String(row.correo_emisor || '').trim(),
      },
      key: parsed.privateKeyPem,
      cert: parsed.certificatePem,
      certSubject: parsed.subject,
      certExpiresAt: parsed.notAfter ? parsed.notAfter.toISOString() : row.cert_expires_at,
    };

    runtimeCacheByTenant.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    if (data.receptionSlug) {
      slugToTenantCache.set(data.receptionSlug.toLowerCase(), { tenantId: cacheKey, expiresAt: Date.now() + CACHE_TTL_MS });
    }
    return data;
  } catch (err) {
    console.warn(`⚠️ [DGII MULTI-TENANT] Error cargando credenciales para tenant ${tenantId}:`, err.message);
    return null;
  }
}

async function getTenantDgiiRuntimeBySlug(pool, receptionSlug) {
  const cleanSlug = String(receptionSlug || '').trim().toLowerCase();
  if (!cleanSlug || !pool) return null;

  const cachedSlug = slugToTenantCache.get(cleanSlug);
  if (cachedSlug && cachedSlug.expiresAt > Date.now()) {
    return getTenantDgiiRuntimeCredentials(pool, cachedSlug.tenantId);
  }

  try {
    await ensureTenantDgiiTables(pool);
    const res = await pool.query(
      'SELECT tenant_id FROM tenant_dgii_configs WHERE LOWER(reception_slug) = LOWER(?) AND enabled = TRUE LIMIT 1',
      [cleanSlug]
    );
    const row = extractRows(res)[0];
    if (!row?.tenant_id) return null;
    slugToTenantCache.set(cleanSlug, { tenantId: String(row.tenant_id), expiresAt: Date.now() + CACHE_TTL_MS });
    return getTenantDgiiRuntimeCredentials(pool, row.tenant_id);
  } catch (err) {
    console.warn(`⚠️ [DGII MULTI-TENANT] Error resolviendo slug "${cleanSlug}":`, err.message);
    return null;
  }
}

async function isTenantDgiiEnabled(pool, tenantId) {
  if (!tenantId || !pool) return false;
  try {
    await ensureTenantDgiiTables(pool);
    const res = await pool.query(
      `SELECT enabled, environment, rnc_emisor, cert_p12_encrypted, cert_password_encrypted, cert_expires_at
       FROM tenant_dgii_configs
       WHERE tenant_id = ?
       LIMIT 1`,
      [tenantId]
    );
    const row = extractRows(res)[0];
    if (!row) return false;
    if (!row.enabled || row.environment === 'disabled') return false;
    if (!row.rnc_emisor || !row.cert_p12_encrypted || !row.cert_password_encrypted) return false;
    if (row.cert_expires_at && new Date(row.cert_expires_at).getTime() < Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

async function recordDgiiTransmission(pool, record = {}) {
  if (!pool || !record.tenantId || !record.encf) return;
  try {
    await ensureTenantDgiiTables(pool);
    await pool.query(
      `INSERT INTO dgii_ecf_transmissions (
         tenant_id, visit_id, direction, encf, tipo_ecf, environment, status,
         track_id, security_code, qr_url, signed_xml, dgii_response_json, error_message,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, NOW(), NOW())`,
      [
        record.tenantId,
        record.visitId ? String(record.visitId) : null,
        String(record.direction || 'outbound'),
        String(record.encf).slice(0, 30),
        record.tipoEcf ? String(record.tipoEcf).slice(0, 10) : null,
        String(record.environment || 'test'),
        String(record.status || 'pending'),
        record.trackId ? String(record.trackId).slice(0, 160) : null,
        record.securityCode ? String(record.securityCode).slice(0, 32) : null,
        record.qrUrl || null,
        record.signedXml || null,
        record.dgiiResponse ? JSON.stringify(record.dgiiResponse) : null,
        record.errorMessage ? String(record.errorMessage).slice(0, 1000) : null,
      ]
    );
  } catch (err) {
    console.warn('⚠️ [DGII TRANSMISSION AUDIT] Error guardando auditoría:', err.message);
  }
}

async function testTenantDgiiCertificate(pool, tenantId) {
  await ensureTenantDgiiTables(pool);
  const res = await pool.query('SELECT * FROM tenant_dgii_configs WHERE tenant_id = ? LIMIT 1', [tenantId]);
  const row = extractRows(res)[0];
  if (!row) {
    throw createHttpError(404, 'Esta empresa aún no tiene configuración e-CF guardada.', 'DGII_CONFIG_NOT_FOUND');
  }
  if (!row.cert_p12_encrypted || !row.cert_password_encrypted) {
    throw createHttpError(400, 'No hay certificado digital (.p12/.pfx) cargado para esta empresa.', 'MISSING_CERT');
  }

  const base64P12 = decryptTenantDgiiSecret(tenantId, 'cert_p12', row.cert_p12_encrypted, row.cert_p12_iv, row.cert_p12_tag);
  const password = decryptTenantDgiiSecret(tenantId, 'cert_password', row.cert_password_encrypted, row.cert_password_iv, row.cert_password_tag);
  const parsed = parseAndValidateP12(Buffer.from(base64P12, 'base64'), password);
  const expiresAt = parsed.notAfter ? parsed.notAfter.toISOString() : null;
  const daysRemaining = computeDaysRemaining(expiresAt);

  let dgiiAuthOk = null;
  let dgiiAuthMessage = 'Prueba de autenticación remota omitida (ambiente en modo disabled).';

  if (row.environment !== 'disabled') {
    const ECF = dgiiEcfLib?.ECF;
    const sdkEnv = mapEnvironmentToDgiiSdk(row.environment);
    if (!ECF || !sdkEnv) {
      dgiiAuthOk = false;
      dgiiAuthMessage = 'La librería dgii-ecf no está disponible en este servidor.';
    } else {
      try {
        const client = new ECF({ key: parsed.privateKeyPem, cert: parsed.certificatePem }, sdkEnv);
        await client.authenticate();
        dgiiAuthOk = true;
        dgiiAuthMessage = `Autenticación exitosa ante DGII (${row.environment.toUpperCase()}).`;
      } catch (authErr) {
        dgiiAuthOk = false;
        dgiiAuthMessage = `Certificado válido localmente, pero DGII rechazó o no respondió en ${row.environment.toUpperCase()}: ${authErr.message || authErr}`;
      }
    }
  }

  return {
    certificate_ok: true,
    subject: parsed.subject,
    serial: parsed.serialNumber,
    expires_at: expiresAt,
    days_remaining: daysRemaining,
    environment: row.environment,
    rnc_emisor: row.rnc_emisor,
    dgii_auth_ok: dgiiAuthOk,
    dgii_auth_message: dgiiAuthMessage,
  };
}

module.exports = {
  ALLOWED_ENVIRONMENTS,
  ensureTenantDgiiTables,
  encryptTenantDgiiSecret,
  decryptTenantDgiiSecret,
  parseAndValidateP12,
  sanitizeSlug,
  normalizeRnc,
  mapEnvironmentToDgiiSdk,
  invalidateTenantDgiiCache,
  getTenantDgiiMetadata,
  listTenantDgiiStatuses,
  upsertTenantDgiiConfig,
  getTenantDgiiRuntimeCredentials,
  getTenantDgiiRuntimeBySlug,
  isTenantDgiiEnabled,
  recordDgiiTransmission,
  testTenantDgiiCertificate,
};
