const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const rateLimit = require('express-rate-limit');
const { createAuthMiddleware, signAuthToken } = require('../middleware/auth.middleware');
const {
  SAAS_PLANS,
  SAAS_ADDONS,
  CANONICAL_PLAN_FEATURES,
  CANONICAL_PLANS_CATALOG,
  PRINCIPAL_PLAN_REFERENCE_USD,
  MEMBERSHIPS_ADDON_DEFAULT_USD,
  EXTRA_USER_DEFAULT_USD,
  getConfiguredPricing,
  calculateBranchesMonthlyUsd,
  calculateMembershipsAddonBlocks,
  normalizePlanCode,
  isValidPlanCode
} = require('../services/saas_catalog.constants');
const { SaasPlanRepository } = require('../repositories/saas_plan.repository');
const { TenantSubscriptionRepository } = require('../repositories/tenant_subscription.repository');
const { EntitlementsRepository } = require('../repositories/entitlements.repository');
const { SubscriptionAuditRepository } = require('../repositories/subscription_audit.repository');
const { EntitlementsService } = require('../services/entitlements.service');
const {
  getGlobalEmailMetadata,
  upsertGlobalEmailSettings,
  getGlobalSmtpConfig,
  isPlaceholderPassword,
} = require('../services/platform_email.service');
const {
  getTenantDgiiMetadata,
  listTenantDgiiStatuses,
  upsertTenantDgiiConfig,
  testTenantDgiiCertificate,
} = require('../services/tenant_dgii_config.service');
const {
  generateSecureTempPassword,
  resolvePublicAppOrigin,
  sendTenantWelcomeAndPaymentEmail,
} = require('../services/saas_onboarding_email.service');
const {
  getSaasPricingSettings,
  upsertSaasPricingSettings,
} = require('../services/saas_pricing_settings.service');

function createSaasRouter(pool, options = {}) {
  const router = express.Router();
  const { authenticate, requireSuperAdmin, verifyAuthToken, extractTokenFromRequest } = createAuthMiddleware(pool);

  const entitlementsService = options.entitlementsService || new EntitlementsService({
    saasPlanRepo: new SaasPlanRepository(pool),
    subscriptionRepo: new TenantSubscriptionRepository(pool),
    entitlementsRepo: new EntitlementsRepository(pool),
    auditRepo: new SubscriptionAuditRepository(pool)
  });
  const saasFxRateService = options.saasFxRateService || null;

  // Rate Limiter para creación de empresas públicos
  const onboardingLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Límite de solicitudes de registro alcanzado para esta dirección IP. Intenta más tarde.' }
  });

  // Helper: check if caller has a valid signed SuperAdmin token
  const isCallerSuperAdmin = async (req) => {
    if (req.auth && req.auth.isSuperAdmin === true) return true;
    const token = extractTokenFromRequest(req);
    if (!token) return false;
    try {
      const decoded = verifyAuthToken(token);
      if (String(decoded.role || '').toLowerCase() !== 'superadmin') return false;
      const [rows] = await pool.query(
        "SELECT id, role, is_active FROM users WHERE id::text = ? AND role = 'superadmin' AND is_active = TRUE LIMIT 1",
        [String(decoded.sub || decoded.id)]
      );
      return Boolean(rows && rows.length > 0);
    } catch (e) {
      return false;
    }
  };

  // GET /api/saas/metrics - KPIs globales para SuperAdmin (PROTEGIDO)
  router.get('/metrics', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [tenantsCount] = await pool.query("SELECT COUNT(*) as total FROM tenants");
      const [activeTenants] = await pool.query("SELECT COUNT(*) as active FROM tenants WHERE status = 'active'");
      const [suspendedTenants] = await pool.query("SELECT COUNT(*) as suspended FROM tenants WHERE status = 'suspended'");
      const [cancellingTenants] = await pool.query(`
        SELECT COUNT(*) as cancelling
        FROM tenants t
        JOIN tenant_subscriptions ts ON ts.tenant_id = t.id
        WHERE t.status = 'active'
          AND (COALESCE(ts.cancel_at_period_end, FALSE) = TRUE OR LOWER(COALESCE(ts.status, '')) = 'cancelled')
      `);
      const [branchesCount] = await pool.query("SELECT COUNT(b.id) as total FROM branches b JOIN tenants t ON b.tenant_id = t.id");
      const [usersCount] = await pool.query("SELECT COUNT(u.id) as total FROM users u JOIN tenants t ON u.tenant_id = t.id WHERE LOWER(COALESCE(u.role, '')) NOT IN ('superadmin', 'vendedor', 'cliente_b2c', 'client', 'cliente', 'kiosco_asistencia') AND COALESCE(u.is_active, TRUE) = TRUE AND LOWER(COALESCE(u.estado, 'Activo')) != 'inactivo'");

      await getSaasPricingSettings(pool).catch(() => null);
      const configuredPricing = getConfiguredPricing();
      const defaultPlanUsd = Number(configuredPricing?.principal?.usd ?? 99);
      const defaultExtraUsd = Number(configuredPricing?.principal?.extraUserUsd ?? EXTRA_USER_DEFAULT_USD ?? 30);
      const defaultAddonBlockUsd = Number(configuredPricing?.addons?.memberships?.usd ?? MEMBERSHIPS_ADDON_DEFAULT_USD ?? 99);
      const addonBranchesPerBlock = Math.max(1, parseInt(configuredPricing?.addons?.memberships?.branchesPerBlock, 10) || 1);

      // Regla explícita de MRR recurrente:
      // - Solo suscripciones/tenants en estado comercial elegible ('active')
      // - Excluye cuentas de prueba (slug 'test-%' / '%-test' o email '%@test.%' / '%@example.%')
      // - Excluye cargos únicos / implementación (solo plan * sucursales + asientos extra + add-on membresías * bloques)
      // - Los precios de catálogo SaaS están expresados en USD (DOP solo se usa como moneda de liquidación en pasarela)
      const [mrrRows] = await pool.query(`
        SELECT
          t.id,
          t.slug,
          t.email,
          t.status as tenant_status,
          COALESCE(sp.code, ts.plan_code, 'PRINCIPAL') as plan_code,
          COALESCE(ts.status, t.status) as commercial_status,
          'USD' as plan_currency,
          COALESCE(ts.billing_cycle, sp.billing_cycle, 'monthly') as billing_cycle,
          GREATEST(COALESCE(t.licensed_branches, t.max_branches, 1), 1) as billable_branches,
          GREATEST(COALESCE(t.extra_user_seats, 0), 0) as extra_seats,
          COALESCE(t.has_memberships, false) as has_memberships,
          COALESCE(ts.addon_blocks_count, 0) as sub_addon_blocks_count,
          COALESCE(sp.price_per_branch, sp.price_monthly, sp.price, 0) as plan_price_per_branch,
          COALESCE(sp.price_yearly, 0) as plan_price_yearly,
          COALESCE(sp.extra_user_price, 0) as extra_user_price
        FROM tenants t
        LEFT JOIN tenant_subscriptions ts ON ts.tenant_id = t.id
        LEFT JOIN saas_plans sp ON (
          (COALESCE(ts.saas_plan_id, t.plan_id) IS NOT NULL AND sp.id = COALESCE(ts.saas_plan_id, t.plan_id))
          OR (COALESCE(ts.saas_plan_id, t.plan_id) IS NULL AND ts.plan_code IS NOT NULL AND UPPER(sp.code) = UPPER(ts.plan_code))
        )
        WHERE t.status = 'active'
          AND COALESCE(ts.status, 'active') IN ('active', 'past_due')
          AND LOWER(COALESCE(t.slug, '')) NOT LIKE 'test-%'
          AND LOWER(COALESCE(t.slug, '')) NOT LIKE '%-test'
          AND LOWER(COALESCE(t.email, '')) NOT LIKE '%@test.%'
          AND LOWER(COALESCE(t.email, '')) NOT LIKE '%@example.%'
      `);

      const mrrCentsByCurrency = {};
      for (const row of mrrRows) {
        const isPrincipal = normalizePlanCode(row.plan_code) === 'PRINCIPAL';
        const curr = isPrincipal ? 'USD' : String(row.plan_currency || 'USD').trim().toUpperCase();
        const branches = Number(row.billable_branches) || 1;
        const extraSeats = Number(row.extra_seats) || 0;
        const rawPlanPrice = Number(row.plan_price_per_branch || 0);
        const rawExtraPrice = Number(row.extra_user_price || 0);
        const effectivePlanPrice = rawPlanPrice > 0 ? rawPlanPrice : (isPrincipal ? defaultPlanUsd : 0);
        const effectiveExtraPrice = rawExtraPrice > 0 ? rawExtraPrice : (isPrincipal ? defaultExtraUsd : 0);
        const planUnitCents = Math.round(effectivePlanPrice * 100);
        const extraUnitCents = Math.round(effectiveExtraPrice * 100);

        const ent = await entitlementsService.getTenantEntitlements(row.id);
        const membershipsAddon = ent?.addons?.memberships;
        const isPaidAddon = Boolean(membershipsAddon?.active && membershipsAddon?.source !== 'legacy_pro_transition');
        // Fuente de facturación: bloques contratados vigentes (nunca inferir únicamente con ceil(sucursales/3))
        const contractedBlocks = Math.max(
          Number(membershipsAddon?.acquiredBlocks || 0),
          Number(row.sub_addon_blocks_count || 0)
        );
        const addonBlocksCount = isPaidAddon
          ? (contractedBlocks > 0
            ? contractedBlocks
            : calculateMembershipsAddonBlocks(
              Math.max(1, Number(membershipsAddon?.enabledBranchCount ?? branches)),
              configuredPricing
            ).blocksRequired)
          : 0;
        const addonUnitCents = isPaidAddon ? Math.round(defaultAddonBlockUsd * 100) : 0;

        const isYearly = String(row.billing_cycle).toLowerCase() === 'yearly' && Number(row.plan_price_yearly) > 0;
        let monthlyCents;
        if (isYearly) {
          const yearlyPlanCents = Math.round(Number(row.plan_price_yearly) * 100) * branches;
          monthlyCents = Math.round(yearlyPlanCents / 12) + (extraUnitCents * extraSeats) + (addonUnitCents * addonBlocksCount);
        } else if (isPrincipal) {
          const branchPricingUsd = calculateBranchesMonthlyUsd(branches, configuredPricing).totalUsd;
          monthlyCents = Math.round(branchPricingUsd * 100) + (extraUnitCents * extraSeats) + (addonUnitCents * addonBlocksCount);
        } else {
          monthlyCents = (planUnitCents * branches) + (extraUnitCents * extraSeats) + (addonUnitCents * addonBlocksCount);
        }
        mrrCentsByCurrency[curr] = (mrrCentsByCurrency[curr] || 0) + monthlyCents;
      }

      const mrrByCurrency = {};
      for (const [curr, cents] of Object.entries(mrrCentsByCurrency)) {
        mrrByCurrency[curr] = Number((cents / 100).toFixed(2));
      }

      res.json({
        total_tenants: parseInt(tenantsCount[0]?.total || 0, 10),
        active_tenants: parseInt(activeTenants[0]?.active || 0, 10),
        suspended_tenants: parseInt(suspendedTenants[0]?.suspended || 0, 10),
        cancelling_tenants: parseInt(cancellingTenants[0]?.cancelling || 0, 10),
        total_branches: parseInt(branchesCount[0]?.total || 0, 10),
        total_users: parseInt(usersCount[0]?.total || 0, 10),
        mrr: mrrByCurrency.USD ?? Object.values(mrrByCurrency)[0] ?? 0,
        mrr_by_currency: mrrByCurrency
      });
    } catch (error) {
      console.error('Error fetching SaaS metrics:', error);
      res.status(500).json({ error: 'Error obteniendo métricas SaaS' });
    }
  });

  // GET /api/saas/tenants - Lista de empresas registrados (PROTEGIDO SUPERADMIN)
  router.get('/tenants', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [tenants] = await pool.query(`
        SELECT 
          t.*,
          COALESCE(t.plan_id, ts.saas_plan_id, sp.id) as plan_id,
          COALESCE(sp.code, ts.plan_code, 'PRINCIPAL') as plan_code,
          COALESCE(ts.status, t.status) as subscription_status,
          ts.started_at as subscription_started_at,
          ts.current_period_start as subscription_period_start,
          ts.current_period_end as subscription_period_end,
          COALESCE(ts.cancel_at_period_end, FALSE) as cancel_at_period_end,
          COALESCE(ts.auto_renew, TRUE) as auto_renew,
          ts.billing_cycle as billing_cycle,
          ts.updated_at as subscription_updated_at,
          (
            SELECT tse.created_at
            FROM tenant_subscription_events tse
            WHERE tse.tenant_id = t.id
              AND (LOWER(COALESCE(tse.new_status, '')) IN ('cancelled', 'canceled') OR LOWER(COALESCE(tse.reason, '')) LIKE '%cancel%')
            ORDER BY tse.created_at DESC
            LIMIT 1
          ) as cancelled_requested_at,
          (
            SELECT tse.reason
            FROM tenant_subscription_events tse
            WHERE tse.tenant_id = t.id
              AND (LOWER(COALESCE(tse.new_status, '')) IN ('cancelled', 'canceled') OR LOWER(COALESCE(tse.reason, '')) LIKE '%cancel%')
            ORDER BY tse.created_at DESC
            LIMIT 1
          ) as cancel_reason,
          sp.name as plan_name,
          sp.slug as plan_slug,
          COALESCE(sp.price_per_branch, sp.price_monthly, 0) as plan_price,
          COALESCE(sp.price_per_branch, sp.price_monthly, 0) as plan_price_per_branch,
          sp.max_branches as plan_max_branches,
          sp.max_users as plan_max_users,
          COALESCE(sp.users_per_branch, 3) as plan_users_per_branch,
          COALESCE(sp.extra_user_price, 0) as plan_extra_user_price,
          COALESCE(sp.is_public, true) as plan_is_public,
          (SELECT COUNT(*) FROM branches b WHERE b.tenant_id = t.id AND COALESCE(b.is_active, TRUE) = TRUE) as branches_count,
          (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND LOWER(COALESCE(u.role, '')) NOT IN ('superadmin', 'vendedor', 'cliente_b2c', 'client', 'cliente', 'kiosco_asistencia') AND COALESCE(u.is_active, TRUE) = TRUE AND LOWER(COALESCE(u.estado, 'Activo')) != 'inactivo') as users_count,
          (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND LOWER(COALESCE(u.role, '')) = 'kiosco_asistencia' AND COALESCE(u.is_active, TRUE) = TRUE AND LOWER(COALESCE(u.estado, 'Activo')) != 'inactivo') as exempt_kiosk_users_count,
          ((GREATEST(COALESCE(t.licensed_branches, t.max_branches, 1), 1) * COALESCE(sp.users_per_branch, 3)) + GREATEST(COALESCE(t.extra_user_seats, 0), 0)) as max_allowed_users,
          (SELECT COUNT(*) FROM clients c WHERE c.tenant_id = t.id) as clients_count,
          COALESCE(creator_u.nombre, creator_u.name) as vendedor_name,
          creator_u.email as vendedor_email,
          creator_u.role as vendedor_role
        FROM tenants t
        LEFT JOIN users creator_u ON creator_u.id::text = t.created_by_user_id
        LEFT JOIN tenant_subscriptions ts ON ts.tenant_id = t.id
        LEFT JOIN saas_plans sp ON (
          (COALESCE(ts.saas_plan_id, t.plan_id) IS NOT NULL AND sp.id = COALESCE(ts.saas_plan_id, t.plan_id))
          OR (COALESCE(ts.saas_plan_id, t.plan_id) IS NULL AND ts.plan_code IS NOT NULL AND UPPER(sp.code) = UPPER(ts.plan_code))
        )
        ORDER BY t.created_at DESC
      `);

      const configuredPricing = getConfiguredPricing();
      const defaultPlanUsd = Number(configuredPricing?.plans?.PRINCIPAL?.usd ?? 99);
      const defaultExtraUsd = Number(configuredPricing?.extraUser?.usd ?? EXTRA_USER_DEFAULT_USD ?? 30);
      const dgiiStatusMap = await listTenantDgiiStatuses(pool);

      const enrichedTenants = await Promise.all((tenants || []).map(async (row) => {
        const [ent, tenantBranches] = await Promise.all([
          entitlementsService.getTenantEntitlements(row.id),
          entitlementsService?.entitlementsRepo?.findActiveBranchesByTenantId
            ? entitlementsService.entitlementsRepo.findActiveBranchesByTenantId(row.id)
            : Promise.resolve([])
        ]);
        const addon = ent?.addons?.memberships || {
          active: false,
          source: 'none',
          reason: null,
          expiresAt: null,
          branchIds: [],
          branches: [],
          enabledBranchCount: 0,
          isLegacyTransition: false
        };
        const isPrincipal = String(row.plan_code || '').trim().toUpperCase() === 'PRINCIPAL';
        const resolvedPlanPrice = Number(row.plan_price_per_branch || 0) > 0
          ? Number(row.plan_price_per_branch)
          : (isPrincipal ? defaultPlanUsd : 0);
        const resolvedExtraPrice = Number(row.plan_extra_user_price || 0) > 0
          ? Number(row.plan_extra_user_price)
          : (isPrincipal ? defaultExtraUsd : 0);
        const modulesObj = (row.modules_config && typeof row.modules_config === 'object') ? row.modules_config : {};
        const dgiiStatus = dgiiStatusMap.get(String(row.id)) || {
          enabled: false,
          environment: 'disabled',
          rnc_emisor: '',
          reception_slug: '',
          has_cert: false,
          cert_expires_at: null,
          cert_days_remaining: null,
          cert_expiring_soon: false,
          cert_expired: false,
        };
        const resolvedDgiiEcf = Boolean(
          dgiiStatus.enabled || (modulesObj.dgii_ecf !== undefined ? modulesObj.dgii_ecf : row.has_dgii_ecf)
        );

        const tenantStatusLower = String(row.status || '').toLowerCase();
        const subStatusLower = String(row.subscription_status || '').toLowerCase();
        const periodEndMs = row.subscription_period_end ? new Date(row.subscription_period_end).getTime() : NaN;
        const hasFuturePeriodEnd = Number.isFinite(periodEndMs) && periodEndMs > Date.now();
        const isCancelledFlag = Boolean(row.cancel_at_period_end) || ['cancelled', 'canceled'].includes(subStatusLower);
        const isCancellingAtPeriodEnd = Boolean(isCancelledFlag && hasFuturePeriodEnd && tenantStatusLower !== 'suspended');
        const isEffectivelyCancelled = Boolean((['cancelled', 'canceled'].includes(subStatusLower) || tenantStatusLower === 'cancelled') && !hasFuturePeriodEnd);

        return {
          ...row,
          activated_at: row.subscription_started_at || row.created_at || null,
          is_cancelling_at_period_end: isCancellingAtPeriodEnd,
          is_effectively_cancelled: isEffectivelyCancelled,
          plan_name: row.plan_name || (isPrincipal ? 'Plan Principal' : row.plan_code),
          plan_price: resolvedPlanPrice,
          plan_price_per_branch: resolvedPlanPrice,
          plan_extra_user_price: resolvedExtraPrice,
          has_dgii_ecf: resolvedDgiiEcf,
          dgii_status: dgiiStatus,
          has_memberships: Boolean(addon.active),
          memberships_source: addon.source || 'none',
          memberships_reason: addon.reason || null,
          memberships_expires_at: addon.expiresAt || null,
          memberships_branch_ids: Array.isArray(addon.branchIds) ? addon.branchIds : [],
          memberships_branches: Array.isArray(addon.branches) ? addon.branches : [],
          memberships_enabled_branch_count: Number(addon.enabledBranchCount || 0),
          memberships_is_legacy_transition: Boolean(addon.isLegacyTransition),
          tenant_branches: Array.isArray(tenantBranches) ? tenantBranches : []
        };
      }));

      res.json(enrichedTenants);
    } catch (error) {
      console.error('Error fetching tenants:', error);
      res.status(500).json({ error: 'Error listando empresas' });
    }
  });

  // GET /api/saas/branches - Directorio global de sedes físicas (Control Plane)
  router.get('/branches', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [branches] = await pool.query(`
        SELECT b.id, b.tenant_id, b.name, b.address, b.phone, b.is_main, b.is_active, b.created_at,
               t.business_name as tenant_name, t.status as tenant_status
        FROM branches b
        JOIN tenants t ON b.tenant_id = t.id
        ORDER BY t.business_name ASC, b.is_main DESC, b.created_at ASC
      `);
      res.json({ branches: branches || [] });
    } catch (error) {
      console.error('Error fetching global branches:', error);
      res.status(500).json({ error: 'Error listando sedes físicas de la plataforma' });
    }
  });

  // GET /api/saas/subscriptions - Lista de suscripciones SaaS de la plataforma (Control Plane)
  router.get('/subscriptions', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [subscriptions] = await pool.query(`
        SELECT s.*, t.business_name, t.business_name as salon_name, t.status as tenant_status
        FROM tenant_subscriptions s
        LEFT JOIN tenants t ON s.tenant_id = t.id
        ORDER BY s.created_at DESC
      `);
      res.json({ subscriptions: subscriptions || [] });
    } catch (error) {
      console.error('Error fetching platform subscriptions:', error);
      res.status(500).json({ error: 'Error listando suscripciones SaaS' });
    }
  });

  // GET /api/saas/invoices - Lista de facturas de SalonPro a las empresas (Control Plane)
  router.get('/invoices', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [invoices] = await pool.query(`
        SELECT i.*, t.business_name
        FROM saas_invoices i
        LEFT JOIN tenants t ON i.tenant_id = t.id
        ORDER BY i.created_at DESC
      `);
      const formattedInvoices = (invoices || []).map((inv) => ({
        ...inv,
        total_amount: inv.total_amount != null
          ? Number(inv.total_amount)
          : Number(inv.total_minor ?? inv.amount_due_minor ?? 0) / 100,
      }));
      res.json({ invoices: formattedInvoices });
    } catch (error) {
      console.error('Error fetching platform SaaS invoices:', error);
      res.status(500).json({ error: 'Error listando facturas de la plataforma' });
    }
  });

  // GET /api/saas/payment-attempts - Auditoría unificada de intentos de cobro SaaS (Control Plane)
  router.get('/payment-attempts', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const rawLimit = parseInt(req.query.limit, 10);
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, rawLimit)) : 250;
      const statusFilter = req.query.status ? String(req.query.status).trim().toLowerCase() : '';
      const sourceFilter = req.query.source ? String(req.query.source).trim().toLowerCase() : '';
      const tenantFilter = req.query.tenant_id ? String(req.query.tenant_id).trim() : '';
      const searchQ = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

      const nowMs = Date.now();
      const THIRTY_MIN_MS = 30 * 60 * 1000;

      const sanitizeMetadata = (raw) => {
        if (!raw || typeof raw !== 'object') return null;
        const fx = raw.fx_snapshot && typeof raw.fx_snapshot === 'object' ? raw.fx_snapshot : null;
        return {
          note: raw.note || null,
          createdByRole: raw.createdByRole || null,
          onboarding: Boolean(raw.onboarding),
          fx_snapshot: fx
            ? {
                pair: fx.pair || 'USD_DOP',
                rate_formatted: fx.rate_formatted || (fx.rate != null ? String(fx.rate) : null),
                usd_total_minor: fx.usd?.total_minor != null ? String(fx.usd.total_minor) : null,
                dop_total_minor: fx.dop?.total_minor != null ? String(fx.dop.total_minor) : null,
              }
            : null,
        };
      };

      const buildOrderDiagnosis = (o) => {
        const st = String(o.status || '').toLowerCase();
        const code = o.cardnet_response_code ? String(o.cardnet_response_code).trim() : '';
        const msg = o.cardnet_response_message ? String(o.cardnet_response_message).trim() : '';
        const lastErr = o.last_error ? String(o.last_error).trim() : '';
        const auth = o.cardnet_authorization_code ? String(o.cardnet_authorization_code).trim() : '';
        const card = o.masked_card ? String(o.masked_card).trim() : '';
        const createdMs = o.created_at ? new Date(o.created_at).getTime() : 0;
        const expiresMs = o.expires_at ? new Date(o.expires_at).getTime() : 0;
        const isExpiredByTime = Boolean(expiresMs && expiresMs < nowMs);
        const isStale = Boolean(createdMs && (nowMs - createdMs) > THIRTY_MIN_MS);

        if (st === 'approved') {
          const extras = [];
          if (auth) extras.push(`Auth ${auth}`);
          if (card) extras.push(card);
          return {
            category: 'approved',
            diagnosis: extras.length
              ? `Cobro aprobado por pasarela (${extras.join(' · ')})`
              : 'Cobro aprobado por pasarela',
          };
        }

        if (st === 'declined') {
          let detail = msg || lastErr || 'Tarjeta rechazada por el banco emisor o pasarela';
          if (code && !detail.toLowerCase().startsWith(code.toLowerCase())) {
            detail = `${code} - ${detail}`;
          }
          return {
            category: 'declined',
            diagnosis: detail,
          };
        }

        if (st === 'processing') {
          if (isExpiredByTime || isStale) {
            const base = 'Cliente inició el pago en CardNet pero cerró o no completó la confirmación';
            return {
              category: 'abandoned',
              diagnosis: lastErr ? `${base} (${lastErr})` : base,
            };
          }
          return {
            category: 'processing',
            diagnosis: 'En proceso en pasarela CardNet (esperando confirmación)',
          };
        }

        if (st === 'pending_payment') {
          return {
            category: isExpiredByTime ? 'expired' : 'pending',
            diagnosis: isExpiredByTime
              ? 'Enlace/orden expirada sin intento de pago del cliente'
              : 'Enlace/orden creada — pendiente de pago por el cliente',
          };
        }

        if (st === 'cancelled') {
          return {
            category: 'cancelled',
            diagnosis: 'Pago cancelado por el usuario en la pasarela',
          };
        }

        if (st === 'expired') {
          return {
            category: 'expired',
            diagnosis: 'Orden expirada antes de completar el cobro',
          };
        }

        if (st === 'unknown_timeout') {
          const base = 'Timeout de comunicación con CardNet — requiere conciliación';
          return {
            category: 'attention',
            diagnosis: lastErr ? `${base} (${lastErr})` : base,
          };
        }

        return {
          category: 'other',
          diagnosis: msg || lastErr || `Estado registrado: ${st || 'desconocido'}`,
        };
      };

      const [orderRows] = await pool.query(`
        SELECT
          o.id,
          o.order_number,
          o.tenant_id,
          t.business_name,
          t.email AS tenant_email,
          t.slug AS tenant_slug,
          o.invoice_id,
          i.invoice_number,
          o.source,
          o.plan_code,
          o.branches_count,
          o.extra_users_count,
          o.memberships_addon_enabled,
          o.addon_branches_count,
          o.addon_blocks_count,
          o.currency,
          o.subtotal_minor,
          o.tax_minor,
          o.total_minor,
          o.billing_cycle,
          o.status,
          o.gateway_provider,
          o.cardnet_authorization_code,
          o.cardnet_reference,
          o.cardnet_response_code,
          o.cardnet_response_message,
          o.masked_card,
          o.auto_renew_enabled,
          o.expires_at,
          o.paid_at,
          o.activated_at,
          o.reconcile_attempts,
          o.last_error,
          o.metadata,
          o.created_at,
          o.updated_at,
          lp.id AS payment_id,
          lp.status AS payment_status,
          lp.gateway_reference AS payment_gateway_reference,
          lp.failure_code AS payment_failure_code,
          lp.failure_message AS payment_failure_message,
          lp.attempt_number AS payment_attempt_number,
          lp.is_retriable AS payment_is_retriable,
          lp.requires_reconciliation AS payment_requires_reconciliation
        FROM saas_checkout_orders o
        LEFT JOIN tenants t ON t.id = o.tenant_id
        LEFT JOIN saas_invoices i ON i.id = o.invoice_id
        LEFT JOIN LATERAL (
          SELECT
            p.id,
            p.status,
            p.gateway_reference,
            p.failure_code,
            p.failure_message,
            p.attempt_number,
            p.is_retriable,
            p.requires_reconciliation
          FROM saas_payments p
          WHERE p.invoice_id = o.invoice_id
          ORDER BY p.created_at DESC
          LIMIT 1
        ) lp ON o.invoice_id IS NOT NULL
        ORDER BY o.created_at DESC
        LIMIT 500
      `);

      const [standalonePayments] = await pool.query(`
        SELECT
          p.id,
          p.tenant_id,
          t.business_name,
          t.email AS tenant_email,
          t.slug AS tenant_slug,
          p.invoice_id,
          i.invoice_number,
          i.plan_code,
          i.billing_cycle,
          p.amount_minor,
          p.refunded_amount_minor,
          TRIM(p.currency) AS currency,
          p.gateway_reference,
          p.status,
          p.failure_code,
          p.failure_message,
          p.attempt_number,
          p.is_retriable,
          p.requires_reconciliation,
          p.created_at
        FROM saas_payments p
        LEFT JOIN tenants t ON t.id = p.tenant_id
        LEFT JOIN saas_invoices i ON i.id = p.invoice_id
        WHERE p.invoice_id IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM saas_checkout_orders o WHERE o.invoice_id = p.invoice_id
           )
        ORDER BY p.created_at DESC
        LIMIT 300
      `);

      let renewalRunRows = [];
      try {
        const [rRows] = await pool.query(`
          SELECT
            r.id,
            r.tenant_id,
            t.business_name,
            t.email AS tenant_email,
            t.slug AS tenant_slug,
            r.subscription_id,
            r.period_key,
            r.invoice_id,
            i.invoice_number,
            i.plan_code,
            i.billing_cycle,
            i.total_minor,
            TRIM(i.currency) AS currency,
            r.status,
            r.attempts_count,
            r.next_attempt_at,
            r.last_response_code,
            r.last_error,
            r.created_at,
            r.updated_at
          FROM saas_renewal_runs r
          LEFT JOIN tenants t ON t.id = r.tenant_id
          LEFT JOIN saas_invoices i ON i.id = r.invoice_id
          WHERE r.invoice_id IS NULL
             OR NOT EXISTS (
               SELECT 1 FROM saas_payments p WHERE p.invoice_id = r.invoice_id
             )
          ORDER BY r.created_at DESC
          LIMIT 200
        `);
        renewalRunRows = rRows || [];
      } catch (err) {
        if (!err || err.code !== '42P01') throw err;
      }

      const normalizedOrders = (orderRows || []).map((o) => {
        const currency = String(o.currency || 'DOP').trim().toUpperCase();
        const totalMinor = Number(o.total_minor || 0);
        const amount = totalMinor / 100;
        const safeMeta = sanitizeMetadata(o.metadata);
        const { category, diagnosis } = buildOrderDiagnosis(o);
        return {
          id: `ord_${o.id}`,
          record_id: o.id,
          record_type: 'checkout_order',
          order_number: o.order_number || null,
          invoice_id: o.invoice_id || null,
          invoice_number: o.invoice_number || null,
          tenant_id: o.tenant_id,
          business_name: o.business_name || o.tenant_id || 'Empresa sin nombre',
          tenant_email: o.tenant_email || null,
          tenant_slug: o.tenant_slug || null,
          source: String(o.source || 'self_service').toLowerCase(),
          plan_code: o.plan_code || null,
          billing_cycle: o.billing_cycle || 'monthly',
          branches_count: o.branches_count != null ? Number(o.branches_count) : null,
          extra_users_count: o.extra_users_count != null ? Number(o.extra_users_count) : 0,
          memberships_addon_enabled: Boolean(o.memberships_addon_enabled),
          addon_branches_count: o.addon_branches_count != null ? Number(o.addon_branches_count) : 0,
          addon_blocks_count: o.addon_blocks_count != null ? Number(o.addon_blocks_count) : 0,
          currency,
          amount_minor: String(o.total_minor ?? 0),
          subtotal_minor: String(o.subtotal_minor ?? 0),
          tax_minor: String(o.tax_minor ?? 0),
          amount,
          status: String(o.status || '').toLowerCase(),
          raw_status: o.status || null,
          gateway_provider: o.gateway_provider || 'cardnet_hosted',
          authorization_code: o.cardnet_authorization_code || null,
          gateway_reference: o.cardnet_reference || o.payment_gateway_reference || null,
          response_code: o.cardnet_response_code || o.payment_failure_code || null,
          response_message: o.cardnet_response_message || o.payment_failure_message || null,
          masked_card: o.masked_card || null,
          auto_renew_enabled: o.auto_renew_enabled != null ? Boolean(o.auto_renew_enabled) : null,
          last_error: o.last_error || null,
          reconcile_attempts: Number(o.reconcile_attempts || 0),
          attempt_number: o.payment_attempt_number != null ? Number(o.payment_attempt_number) : 1,
          is_retriable: o.payment_is_retriable != null ? Boolean(o.payment_is_retriable) : null,
          requires_reconciliation: Boolean(o.payment_requires_reconciliation),
          expires_at: o.expires_at || null,
          paid_at: o.paid_at || null,
          activated_at: o.activated_at || null,
          next_attempt_at: null,
          created_at: o.created_at,
          updated_at: o.updated_at || o.created_at,
          metadata: safeMeta,
          diagnosis_category: category,
          diagnosis,
        };
      });

      const normalizedStandalonePayments = (standalonePayments || []).map((p) => {
        const rawSt = String(p.status || '').toLowerCase();
        const mappedStatus =
          rawSt === 'success' ? 'approved' : rawSt === 'failed' ? 'declined' : rawSt === 'pending' ? 'processing' : rawSt;
        const currency = String(p.currency || 'DOP').trim().toUpperCase();
        const amountMinor = Number(p.amount_minor || 0);
        const amount = amountMinor / 100;
        const code = p.failure_code ? String(p.failure_code).trim() : '';
        const msg = p.failure_message ? String(p.failure_message).trim() : '';

        let diagnosis = '';
        let category = 'other';
        if (mappedStatus === 'approved') {
          category = 'approved';
          diagnosis = p.gateway_reference
            ? `Cobro aprobado por pasarela (Ref. ${p.gateway_reference})`
            : 'Cobro aprobado por pasarela';
        } else if (mappedStatus === 'declined') {
          category = 'declined';
          diagnosis = msg || 'Cargo rechazado en renovación o cobro directo';
          if (code && !diagnosis.toLowerCase().startsWith(code.toLowerCase())) {
            diagnosis = `${code} - ${diagnosis}`;
          }
          if (p.is_retriable) diagnosis += ' · Reintentable';
        } else if (mappedStatus === 'processing') {
          category = p.requires_reconciliation ? 'attention' : 'processing';
          diagnosis = p.requires_reconciliation
            ? 'Intento pendiente de conciliación con CardNet'
            : 'Cargo en proceso en pasarela';
        } else {
          diagnosis = msg || `Estado de pago: ${rawSt || 'desconocido'}`;
        }

        return {
          id: `pay_${p.id}`,
          record_id: p.id,
          record_type: 'payment',
          order_number: null,
          invoice_id: p.invoice_id || null,
          invoice_number: p.invoice_number || null,
          tenant_id: p.tenant_id,
          business_name: p.business_name || p.tenant_id || 'Empresa sin nombre',
          tenant_email: p.tenant_email || null,
          tenant_slug: p.tenant_slug || null,
          source: 'renewal_or_direct',
          plan_code: p.plan_code || null,
          billing_cycle: p.billing_cycle || 'monthly',
          branches_count: null,
          extra_users_count: 0,
          memberships_addon_enabled: false,
          addon_branches_count: 0,
          addon_blocks_count: 0,
          currency,
          amount_minor: String(p.amount_minor ?? 0),
          subtotal_minor: String(p.amount_minor ?? 0),
          tax_minor: '0',
          amount,
          status: mappedStatus,
          raw_status: p.status || null,
          gateway_provider: 'cardnet',
          authorization_code: p.gateway_reference || null,
          gateway_reference: p.gateway_reference || null,
          response_code: code || null,
          response_message: msg || null,
          masked_card: null,
          auto_renew_enabled: null,
          last_error: msg || null,
          reconcile_attempts: 0,
          attempt_number: Number(p.attempt_number || 1),
          is_retriable: p.is_retriable != null ? Boolean(p.is_retriable) : null,
          requires_reconciliation: Boolean(p.requires_reconciliation),
          expires_at: null,
          paid_at: mappedStatus === 'approved' ? p.created_at : null,
          activated_at: null,
          next_attempt_at: null,
          created_at: p.created_at,
          updated_at: p.created_at,
          metadata: null,
          diagnosis_category: category,
          diagnosis,
        };
      });

      const normalizedRenewals = renewalRunRows.map((r) => {
        const st = String(r.status || '').toLowerCase();
        const code = r.last_response_code ? String(r.last_response_code).trim() : '';
        const errTxt = r.last_error ? String(r.last_error).trim() : '';
        const currency = String(r.currency || 'DOP').trim().toUpperCase();
        const amountMinor = Number(r.total_minor || 0);
        const amount = amountMinor / 100;

        let diagnosis = '';
        let category = 'other';
        if (code === 'NO_AUTH_OR_PM') {
          category = 'declined';
          diagnosis = errTxt || 'No se pudo cobrar: falta autorización recurrente o tarjeta registrada';
        } else if (st === 'retry_scheduled') {
          category = 'attention';
          diagnosis = errTxt
            ? `Reintento programado (${errTxt})`
            : 'Fallo previo en renovación automática — reintento programado';
        } else if (st === 'failed_final') {
          category = 'declined';
          diagnosis = errTxt
            ? `Renovación fallida definitivamente: ${errTxt}`
            : 'Renovación automática fallida definitivamente';
        } else if (st === 'cancelled') {
          category = 'cancelled';
          diagnosis = 'Renovación cancelada (suscripción inactiva o sin auto-renovación)';
        } else if (st === 'paid') {
          category = 'approved';
          diagnosis = 'Renovación cobrada correctamente';
        } else if (st === 'reconciling') {
          category = 'attention';
          diagnosis = errTxt || 'Conciliando respuesta incierta de renovación con CardNet';
        } else {
          category = 'pending';
          diagnosis = errTxt || `Renovación automática en estado: ${st || 'pendiente'}`;
        }

        return {
          id: `ren_${r.id}`,
          record_id: r.id,
          record_type: 'renewal_run',
          order_number: r.period_key ? `REN-${r.period_key}` : null,
          invoice_id: r.invoice_id || null,
          invoice_number: r.invoice_number || null,
          tenant_id: r.tenant_id,
          business_name: r.business_name || r.tenant_id || 'Empresa sin nombre',
          tenant_email: r.tenant_email || null,
          tenant_slug: r.tenant_slug || null,
          source: 'renewal_auto',
          plan_code: r.plan_code || null,
          billing_cycle: r.billing_cycle || 'monthly',
          branches_count: null,
          extra_users_count: 0,
          memberships_addon_enabled: false,
          addon_branches_count: 0,
          addon_blocks_count: 0,
          currency,
          amount_minor: String(r.total_minor ?? 0),
          subtotal_minor: String(r.total_minor ?? 0),
          tax_minor: '0',
          amount,
          status: st,
          raw_status: r.status || null,
          gateway_provider: 'cardnet_recurring',
          authorization_code: null,
          gateway_reference: null,
          response_code: code || null,
          response_message: errTxt || null,
          masked_card: null,
          auto_renew_enabled: true,
          last_error: errTxt || null,
          reconcile_attempts: 0,
          attempt_number: Number(r.attempts_count || 0),
          is_retriable: st === 'retry_scheduled',
          requires_reconciliation: st === 'reconciling',
          expires_at: null,
          paid_at: st === 'paid' ? r.updated_at : null,
          activated_at: null,
          next_attempt_at: r.next_attempt_at || null,
          created_at: r.created_at,
          updated_at: r.updated_at || r.created_at,
          metadata: null,
          diagnosis_category: category,
          diagnosis,
        };
      });

      const merged = [...normalizedOrders, ...normalizedStandalonePayments, ...normalizedRenewals].sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      );

      const summary = {
        total: merged.length,
        approved: 0,
        declined: 0,
        abandoned_or_pending: 0,
        needs_attention: 0,
        approved_total_dop: 0,
        approved_total_usd: 0,
      };

      for (const item of merged) {
        const st = item.status;
        if (st === 'approved') {
          summary.approved += 1;
          if (item.currency === 'USD') {
            summary.approved_total_usd += Number(item.amount || 0);
          } else {
            summary.approved_total_dop += Number(item.amount || 0);
            const usdMinor = item.metadata?.fx_snapshot?.usd_total_minor;
            if (usdMinor != null) {
              summary.approved_total_usd += Number(usdMinor) / 100;
            }
          }
        } else if (st === 'declined' || st === 'failed_final' || st === 'failed') {
          summary.declined += 1;
        } else if (['processing', 'pending_payment', 'cancelled', 'expired', 'pending'].includes(st)) {
          summary.abandoned_or_pending += 1;
        }
        if (st === 'unknown_timeout' || st === 'retry_scheduled' || st === 'reconciling' || item.requires_reconciliation) {
          summary.needs_attention += 1;
        }
      }

      summary.approved_total_dop = Number(summary.approved_total_dop.toFixed(2));
      summary.approved_total_usd = Number(summary.approved_total_usd.toFixed(2));

      let filtered = merged;
      if (tenantFilter) {
        filtered = filtered.filter((a) => String(a.tenant_id) === tenantFilter);
      }
      if (sourceFilter && sourceFilter !== 'all') {
        filtered = filtered.filter((a) => a.source === sourceFilter);
      }
      if (statusFilter && statusFilter !== 'all') {
        if (statusFilter === 'abandoned_pending') {
          filtered = filtered.filter((a) => ['processing', 'pending_payment', 'cancelled', 'expired', 'pending'].includes(a.status));
        } else if (statusFilter === 'declined') {
          filtered = filtered.filter((a) => ['declined', 'failed_final', 'failed'].includes(a.status));
        } else if (statusFilter === 'attention') {
          filtered = filtered.filter((a) => ['unknown_timeout', 'retry_scheduled', 'reconciling'].includes(a.status) || a.requires_reconciliation);
        } else {
          filtered = filtered.filter((a) => a.status === statusFilter);
        }
      }
      if (searchQ) {
        filtered = filtered.filter((a) =>
          [
            a.business_name,
            a.tenant_email,
            a.order_number,
            a.invoice_number,
            a.response_code,
            a.response_message,
            a.diagnosis,
            a.authorization_code,
            a.masked_card,
            a.last_error,
          ]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(searchQ))
        );
      }

      res.json({
        attempts: filtered.slice(0, limit),
        summary,
      });
    } catch (error) {
      console.error('Error fetching SaaS payment attempts:', error);
      res.status(500).json({ error: 'Error listando intentos de pago SaaS' });
    }
  });

  const ALLOWED_MODULE_KEYS = new Set([
    'pos', 'cash_register', 'cash_registers', 'appointments', 'clients', 'services',
    'services_catalog', 'employees', 'inventory', 'inventory_advanced', 'invoices',
    'dgii', 'dgii_ecf', 'commissions', 'payroll', 'expenses', 'marketing',
    'gift_cards', 'surveys', 'attendance', 'reports', 'security'
  ]);

  const STATUS_TRANSITIONS = Object.freeze({
    pending: ['active', 'suspended', 'cancelled'],
    active: ['past_due', 'suspended', 'cancelled', 'expired'],
    past_due: ['active', 'suspended', 'cancelled', 'expired'],
    suspended: ['active', 'cancelled'],
    expired: ['active', 'cancelled'],
    cancelled: ['active', 'suspended']
  });

  // PUT /api/saas/tenants/:id/modules - Actualizar módulos habilitados por empresa (Merge parcial validado)
  router.put('/tenants/:id/modules', authenticate, requireSuperAdmin, async (req, res) => {
    const { id } = req.params;
    const rawPayload = req.body?.modules_config !== undefined ? req.body.modules_config : req.body;
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return res.status(400).json({ error: 'Se requiere un objeto válido de módulos', code: 'INVALID_MODULES_PAYLOAD' });
    }

    const patch = {};
    for (const [k, v] of Object.entries(rawPayload)) {
      if (k === 'memberships' || k === 'loyalty_plans') {
        return res.status(400).json({
          error: 'El add-on de Suscripciones/Membresías debe gestionarse desde el endpoint independiente de add-ons.',
          code: 'ADDON_SEPARATION_REQUIRED'
        });
      }
      if (!ALLOWED_MODULE_KEYS.has(k)) {
        return res.status(400).json({ error: `Módulo no permitido: ${k}`, code: 'INVALID_MODULE_KEY' });
      }
      if (typeof v !== 'boolean') {
        return res.status(400).json({ error: `El valor para ${k} debe ser booleano`, code: 'INVALID_MODULE_VALUE' });
      }
      patch[k] = v;
    }

    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: 'No se enviaron módulos válidos para actualizar' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT id, modules_config FROM tenants WHERE id = ? FOR UPDATE', [id]);
      if (!rows || rows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Empresa no encontrado' });
      }

      const existingModules = (rows[0].modules_config && typeof rows[0].modules_config === 'object')
        ? rows[0].modules_config
        : {};
      const mergedModules = { ...existingModules, ...patch };

      if (patch.dgii_ecf !== undefined || patch.dgii !== undefined) {
        const nextDgii = Boolean(patch.dgii_ecf ?? patch.dgii);
        await conn.query(
          'UPDATE tenants SET modules_config = ?::jsonb, has_dgii_ecf = ?, updated_at = NOW() WHERE id = ?',
          [JSON.stringify(mergedModules), nextDgii, id]
        );
      } else {
        await conn.query(
          'UPDATE tenants SET modules_config = ?::jsonb, updated_at = NOW() WHERE id = ?',
          [JSON.stringify(mergedModules), id]
        );
      }

      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_UPDATE_TENANT_MODULES', `Tenant ${id}: ${JSON.stringify(patch)}`);
      await conn.commit();
      if (typeof entitlementsService?.invalidateTenantCache === 'function') {
        entitlementsService.invalidateTenantCache(id);
      }
      res.json({ success: true, modules_config: mergedModules });
    } catch (error) {
      await conn.rollback();
      console.error('Error updating tenant modules:', error);
      res.status(500).json({ error: 'Error actualizando módulos de la empresa' });
    } finally {
      conn.release();
    }
  });

  // PUT /api/saas/tenants/:id/licensing - Actualizar límites de sucursales/asientos y/o plan SaaS asignado
  router.put('/tenants/:id/licensing', authenticate, requireSuperAdmin, async (req, res) => {
    const { id } = req.params;
    const { licensed_branches, extra_user_seats, max_branches, max_users, plan_id } = req.body || {};

    const hasBranches = licensed_branches !== undefined || max_branches !== undefined;
    const hasSeats = extra_user_seats !== undefined;
    const hasMaxUsers = max_users !== undefined;
    const hasPlanId = plan_id !== undefined && plan_id !== null && plan_id !== '';

    if (!hasBranches && !hasSeats && !hasMaxUsers && !hasPlanId) {
      return res.status(400).json({ error: 'Debe especificar plan_id, licensed_branches o extra_user_seats' });
    }

    const parsedBranches = hasBranches ? Number(licensed_branches ?? max_branches) : null;
    const parsedExtraSeats = hasSeats ? Number(extra_user_seats) : null;
    const parsedMaxUsersExplicit = hasMaxUsers ? Number(max_users) : null;
    const parsedPlanId = hasPlanId ? Number(plan_id) : null;

    if (parsedBranches !== null && (!Number.isInteger(parsedBranches) || parsedBranches < 1 || parsedBranches > 500)) {
      return res.status(400).json({ error: 'licensed_branches debe ser un entero entre 1 y 500' });
    }
    if (parsedExtraSeats !== null && (!Number.isInteger(parsedExtraSeats) || parsedExtraSeats < 0 || parsedExtraSeats > 2000)) {
      return res.status(400).json({ error: 'extra_user_seats debe ser un entero entre 0 y 2000' });
    }
    if (parsedMaxUsersExplicit !== null && (!Number.isInteger(parsedMaxUsersExplicit) || parsedMaxUsersExplicit < 1 || parsedMaxUsersExplicit > 5000)) {
      return res.status(400).json({ error: 'max_users debe ser un entero entre 1 y 5000' });
    }
    if (parsedPlanId !== null && (!Number.isInteger(parsedPlanId) || parsedPlanId < 1)) {
      return res.status(400).json({ error: 'plan_id debe ser un entero válido mayor o igual a 1' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query(
        `SELECT t.id, t.plan_id, t.licensed_branches, t.extra_user_seats, t.max_branches, t.max_users,
                t.modules_config, t.has_memberships, COALESCE(sp.users_per_branch, 3) as users_per_branch
         FROM tenants t
         LEFT JOIN tenant_subscriptions ts ON ts.tenant_id = t.id
         LEFT JOIN saas_plans sp ON (
           (ts.saas_plan_id IS NOT NULL AND sp.id = ts.saas_plan_id)
           OR (ts.saas_plan_id IS NULL AND sp.id = t.plan_id)
         )
         WHERE t.id = ? FOR UPDATE OF t`,
        [id]
      );
      if (!rows || rows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Empresa no encontrado' });
      }

      const current = rows[0];
      let targetPlan = null;
      if (parsedPlanId !== null) {
        const [planRows] = await conn.query(
          'SELECT id, code, name, users_per_branch, price_per_branch, is_public FROM saas_plans WHERE id = ? LIMIT 1',
          [parsedPlanId]
        );
        if (!planRows || planRows.length === 0) {
          await conn.rollback();
          return res.status(404).json({ error: 'Plan SaaS no encontrado' });
        }
        targetPlan = planRows[0];
      }

      const nextPlanId = targetPlan ? targetPlan.id : current.plan_id;
      const nextBranches = parsedBranches !== null ? parsedBranches : (Number(current.licensed_branches || current.max_branches) || 1);
      const nextExtraSeats = parsedExtraSeats !== null ? parsedExtraSeats : (Number(current.extra_user_seats) || 0);
      const usersPerBranch = Number(targetPlan?.users_per_branch || current.users_per_branch) || 3;
      const nextMaxUsers = parsedMaxUsersExplicit !== null
        ? parsedMaxUsersExplicit
        : (nextBranches * usersPerBranch) + nextExtraSeats;

      await conn.query(
        `UPDATE tenants
         SET plan_id = ?, licensed_branches = ?, max_branches = ?, extra_user_seats = ?, max_users = ?, updated_at = NOW()
         WHERE id = ?`,
        [nextPlanId, nextBranches, nextBranches, nextExtraSeats, nextMaxUsers, id]
      );

      if (targetPlan) {
        const assignedPlanCode = String(targetPlan.code || 'PRINCIPAL').trim().toUpperCase();
        await conn.query(
          `UPDATE tenant_subscriptions
           SET saas_plan_id = ?, plan_code = ?, updated_at = NOW()
           WHERE tenant_id = ?`,
          [targetPlan.id, assignedPlanCode, id]
        );
      }

      await logControlPlaneSecurityAccess(
        req,
        'CONTROL_PLANE_UPDATE_TENANT_LICENSING',
        `Tenant ${id}: plan_id=${nextPlanId}, branches=${nextBranches}, extra_seats=${nextExtraSeats}, max_users=${nextMaxUsers}`
      );
      await conn.commit();

      if (typeof entitlementsService?.invalidateTenantCache === 'function') {
        entitlementsService.invalidateTenantCache(id);
      }
      res.json({
        success: true,
        licensed_branches: nextBranches,
        max_branches: nextBranches,
        extra_user_seats: nextExtraSeats,
        max_users: nextMaxUsers,
        plan_id: nextPlanId,
        plan_code: targetPlan ? String(targetPlan.code || 'PRINCIPAL').trim().toUpperCase() : undefined,
        plan_name: targetPlan?.name || undefined,
        plan_price_per_branch: targetPlan?.price_per_branch !== undefined ? Number(targetPlan.price_per_branch) : undefined,
        plan_is_public: targetPlan?.is_public !== undefined ? Boolean(targetPlan.is_public) : undefined,
        modules_config: current.modules_config,
        has_memberships: current.has_memberships
      });
    } catch (error) {
      await conn.rollback();
      console.error('Error updating tenant licensing:', error);
      res.status(500).json({ error: 'Error actualizando licenciamiento de la empresa' });
    } finally {
      conn.release();
    }
  });

  // POST /api/saas/tenants - Crear nueva empresa (Contrato único transaccional Control Plane)
  router.post('/tenants', authenticate, requireSuperAdmin, async (req, res) => {
    const {
      business_name,
      slug,
      owner_name,
      owner_email,
      owner_phone,
      admin_password,
      rnc,
      address,
      plan_id,
      licensed_branches = 1,
      extra_user_seats = 0,
      status = 'active',
      generate_payment_link = false,
      wants_memberships_addon = false,
      send_welcome_email = true,
    } = req.body || {};

    const hasExplicitPassword =
      admin_password !== undefined &&
      admin_password !== null &&
      String(admin_password).trim() !== '';

    if (!business_name || !owner_email) {
      return res.status(400).json({ error: 'Nombre de la empresa y correo electrónico del propietario son obligatorios' });
    }
    if (hasExplicitPassword && String(admin_password).length < 6) {
      return res.status(400).json({ error: 'La contraseña del administrador debe tener al menos 6 caracteres' });
    }
    const effectivePassword = hasExplicitPassword ? String(admin_password) : generateSecureTempPassword();
    const branchesNum = Number(licensed_branches);
    const extraSeatsNum = Number(extra_user_seats);
    if (!Number.isInteger(branchesNum) || branchesNum < 1 || branchesNum > 500) {
      return res.status(400).json({ error: 'licensed_branches debe ser un entero entre 1 y 500' });
    }
    if (!Number.isInteger(extraSeatsNum) || extraSeatsNum < 0 || extraSeatsNum > 2000) {
      return res.status(400).json({ error: 'extra_user_seats debe ser un entero entre 0 y 2000' });
    }

    const initialStatus = (status === 'pending' || generate_payment_link) ? 'pending' : 'active';
    const cleanBusinessName = String(business_name).trim();
    const cleanEmail = String(owner_email).trim().toLowerCase();
    const cleanOwnerName = String(owner_name || 'Propietario').trim();
    const cleanSlug = (slug || cleanBusinessName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    if (!cleanSlug) {
      return res.status(400).json({ error: 'El identificador (slug) de la empresa no es válido' });
    }

    const conn = await pool.getConnection();
    let tenantId, branchId, userId, subscriptionId;
    let selectedPlanCode = 'PRINCIPAL';
    let membershipsActivated = false;
    const actorId = String(req.auth?.userId || 'superadmin');
    try {
      const [existingSlug] = await conn.query("SELECT id FROM tenants WHERE slug = ?", [cleanSlug]);
      if (existingSlug.length > 0) {
        return res.status(400).json({ error: 'El identificador (slug) de la empresa ya está en uso' });
      }

      const [existingEmail] = await conn.query("SELECT id FROM users WHERE LOWER(email) = LOWER(?)", [cleanEmail]);
      if (existingEmail.length > 0) {
        return res.status(400).json({ error: 'El correo electrónico ya está registrado en la plataforma' });
      }

      let selectedPlan = null;
      const hasRequestedPlanId = plan_id !== undefined && plan_id !== null && String(plan_id).trim() !== '';
      if (hasRequestedPlanId) {
        const parsedPlanId = Number(plan_id);
        if (!Number.isInteger(parsedPlanId) || parsedPlanId < 1) {
          return res.status(400).json({ error: 'plan_id debe ser un entero válido mayor o igual a 1' });
        }
        const [reqPlanRows] = await conn.query('SELECT * FROM saas_plans WHERE id = ? LIMIT 1', [parsedPlanId]);
        if (!reqPlanRows || reqPlanRows.length === 0) {
          return res.status(404).json({ error: 'El plan SaaS seleccionado no existe' });
        }
        selectedPlan = reqPlanRows[0];
      } else {
        const [planRows] = await conn.query("SELECT * FROM saas_plans WHERE UPPER(code) = 'PRINCIPAL' LIMIT 1");
        selectedPlan = planRows[0] || { id: 3, code: 'PRINCIPAL', users_per_branch: 3 };
      }
      selectedPlanCode = String(selectedPlan.code || 'PRINCIPAL').trim().toUpperCase();
      const usersPerBranch = Number(selectedPlan.users_per_branch) || 3;
      const finalMaxUsers = (branchesNum * usersPerBranch) + extraSeatsNum;
      const finalModules = { ...CANONICAL_PLAN_FEATURES.PRINCIPAL, memberships: false };

      tenantId = crypto.randomUUID();
      branchId = crypto.randomUUID();
      userId = crypto.randomUUID();
      subscriptionId = crypto.randomUUID();
      const passwordHash = await bcrypt.hash(effectivePassword, 12);

      await conn.beginTransaction();
      try {
        await conn.query(`
          INSERT INTO tenants (
            id, business_name, slug, email, phone, owner_name, owner_email, owner_phone,
            rnc, address, plan_id, status, licensed_branches, max_branches, extra_user_seats, max_users,
            has_memberships, modules_config, created_by_user_id
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, ?::jsonb, ?)
        `, [
          tenantId, cleanBusinessName, cleanSlug, cleanEmail, owner_phone || '',
          cleanOwnerName, cleanEmail, owner_phone || '',
          rnc || '', address || '', selectedPlan.id, initialStatus,
          branchesNum, branchesNum, extraSeatsNum, finalMaxUsers, JSON.stringify(finalModules), actorId
        ]);

        await conn.query(`
          INSERT INTO branches (id, tenant_id, name, address, phone, is_main, is_active)
          VALUES (?, ?, ?, ?, ?, true, true)
        `, [branchId, tenantId, `${cleanBusinessName} - Principal`, address || 'Sucursal Principal', owner_phone || '']);

        await conn.query(`
          INSERT INTO salons (id, name, address, phone, status, tenant_id)
          VALUES (?, ?, ?, ?, 'Active', ?)
        `, [branchId, `${cleanBusinessName} - Principal`, address || 'Sucursal Principal', owner_phone || '', tenantId]);

        await conn.query(`
          INSERT INTO users (id, tenant_id, branch_id, name, nombre, email, password_hash, role, is_active, estado)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'owner', true, 'Activo')
        `, [userId, tenantId, branchId, cleanOwnerName, cleanOwnerName, cleanEmail, passwordHash]);

        // Instalar roles predefinidos por empresa automáticamente en el alta (sin crear usuarios adicionales)
        const { installPredefinedRolesForTenant } = require('../services/role_templates.service');
        await installPredefinedRolesForTenant(conn, tenantId, { explicitInstall: false });

        const { computeNextPeriodEnd } = require('../services/calendar_billing.utils');
        const subStart = new Date();
        const anchorDay = subStart.getUTCDate();
        const subEnd = computeNextPeriodEnd({ periodStart: subStart, periodicityMode: 'calendar_month', anchorDay });

        await conn.query(`
          INSERT INTO tenant_subscriptions (
            id, tenant_id, saas_plan_id, plan_code, status, billing_cycle, currency,
            periodicity_mode, billing_anchor_day, auto_renew, extra_users_count, started_at, current_period_start, current_period_end
          )
          VALUES (?, ?, ?, ?, ?, 'monthly', 'DOP', 'calendar_month', ?, TRUE, ?, ?, ?, ?)
        `, [subscriptionId, tenantId, selectedPlan.id, selectedPlanCode, initialStatus, anchorDay, extraSeatsNum, subStart.toISOString(), subStart.toISOString(), subEnd.toISOString()]);

        await conn.query(`
          INSERT INTO tenant_subscription_events (
            tenant_id, previous_plan, new_plan, previous_status, new_status, reason, actor_id
          )
          VALUES (?, NULL, ?, NULL, ?, ?, ?)
        `, [tenantId, selectedPlanCode, initialStatus, 'Alta de empresa desde Control Plane', actorId]);

        await conn.commit();
      } catch (txError) {
        await conn.rollback();
        throw txError;
      }
    } catch (error) {
      console.error('Error creating tenant:', error.message);
      return res.status(500).json({ error: 'Error interno al crear la nueva empresa' });
    } finally {
      conn.release();
    }

    if (wants_memberships_addon && initialStatus === 'active') {
      try {
        await entitlementsService.setAddonStatus(tenantId, 'memberships', {
          enabled: true,
          branchIds: [branchId],
          source: 'commercial_addon',
          reason: 'Activación de add-on en alta desde Control Plane',
          actorId,
        });
        membershipsActivated = true;
      } catch (addonErr) {
        console.warn('[SUPERADMIN CREATE TENANT ADDON WARN]:', addonErr.message);
      }
    }

    await logControlPlaneSecurityAccess(
      req,
      'CONTROL_PLANE_CREATE_TENANT',
      `Empresa ${cleanBusinessName} (${cleanSlug}), plan=${selectedPlanCode}, status=${initialStatus}, branches=${branchesNum}`
    );

    let linkResult = null;
    if ((generate_payment_link || initialStatus === 'pending') && options.saasCheckoutService) {
      try {
        linkResult = await options.saasCheckoutService.createSuperAdminPaymentLink({
          tenantId,
          actorUserId: String(req.auth?.userId || 'superadmin'),
          branchesCount: branchesNum,
          extraUsersCount: extraSeatsNum,
          wantsMembershipsAddon: Boolean(wants_memberships_addon),
          addonBranchesCount: wants_memberships_addon ? branchesNum : 0,
          note: 'Enlace de pago generado en alta desde Control Plane',
        });
      } catch (linkErr) {
        console.warn('[SUPERADMIN CREATE TENANT PAYMENT LINK WARN]:', linkErr.message);
      }
    }

    const appOrigin = resolvePublicAppOrigin(req);
    const fullPaymentUrl = linkResult?.paymentPath ? `${appOrigin}${linkResult.paymentPath}` : null;
    let emailResult = { sent: false, error: null };
    if (send_welcome_email !== false) {
      emailResult = await sendTenantWelcomeAndPaymentEmail(pool, {
        businessName: cleanBusinessName,
        ownerName: cleanOwnerName,
        ownerEmail: cleanEmail,
        temporaryPassword: effectivePassword,
        paymentUrl: fullPaymentUrl,
        loginUrl: `${appOrigin}/login`,
        orderNumber: linkResult?.order?.order_number || null,
        branchesCount: branchesNum,
        extraUsersCount: extraSeatsNum,
        wantsMembershipsAddon: Boolean(wants_memberships_addon),
        totalMinor: linkResult?.order?.total_minor || null,
        currency: linkResult?.order?.currency || 'DOP',
        isLinkResendOnly: false,
      });
    }

    res.status(201).json({
      success: true,
      message: 'Empresa registrada exitosamente por SuperAdmin',
      tenant_id: tenantId,
      branch_id: branchId,
      user_id: userId,
      subscription_id: subscriptionId,
      plan_code: selectedPlanCode,
      has_memberships: Boolean(membershipsActivated),
      status: initialStatus,
      generated_password: hasExplicitPassword ? undefined : effectivePassword,
      paymentPath: linkResult?.paymentPath || null,
      paymentUrl: fullPaymentUrl,
      order: linkResult?.order || null,
      emailSent: Boolean(emailResult.sent),
      emailError: emailResult.error || null,
    });
  });

  // PUT /api/saas/tenants/:id/status - Máquina de estados explícita + sincronización transaccional + auditoría
  router.put('/tenants/:id/status', authenticate, requireSuperAdmin, async (req, res) => {
    const { id } = req.params;
    const { status, reason } = req.body || {};
    const nextStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
    const allowedTargets = new Set(['pending', 'active', 'past_due', 'suspended', 'cancelled', 'expired']);

    if (!allowedTargets.has(nextStatus)) {
      return res.status(400).json({ error: `Estado comercial inválido: ${status}`, code: 'INVALID_TENANT_STATUS' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [tenantRows] = await conn.query('SELECT id, status FROM tenants WHERE id = ? FOR UPDATE', [id]);
      if (!tenantRows || tenantRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Empresa no encontrado' });
      }

      const [subRows] = await conn.query('SELECT id, plan_code, status FROM tenant_subscriptions WHERE tenant_id = ? FOR UPDATE', [id]);
      const currentTenantStatus = String(tenantRows[0].status || 'pending').toLowerCase();
      const currentSubStatus = subRows[0] ? String(subRows[0].status || currentTenantStatus).toLowerCase() : currentTenantStatus;
      const canonicalCurrent = currentSubStatus;

      if (canonicalCurrent !== nextStatus) {
        const validNext = STATUS_TRANSITIONS[canonicalCurrent] || [];
        if (!validNext.includes(nextStatus)) {
          await conn.rollback();
          return res.status(400).json({
            error: `Transición de estado no permitida: ${canonicalCurrent} -> ${nextStatus}`,
            code: 'INVALID_STATUS_TRANSITION'
          });
        }
      }

      await conn.query('UPDATE tenants SET status = ?, updated_at = NOW() WHERE id = ?', [nextStatus, id]);
      if (subRows[0]) {
        if (nextStatus === 'active') {
          await conn.query(
            'UPDATE tenant_subscriptions SET status = ?, cancel_at_period_end = FALSE, auto_renew = TRUE, updated_at = NOW() WHERE tenant_id = ?',
            [nextStatus, id]
          );
        } else if (nextStatus === 'suspended' || nextStatus === 'cancelled' || nextStatus === 'expired') {
          await conn.query(
            'UPDATE tenant_subscriptions SET status = ?, auto_renew = FALSE, updated_at = NOW() WHERE tenant_id = ?',
            [nextStatus, id]
          );
        } else {
          await conn.query('UPDATE tenant_subscriptions SET status = ?, updated_at = NOW() WHERE tenant_id = ?', [nextStatus, id]);
        }
      }

      const actorId = String(req.auth?.userId || 'superadmin');
      const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim() : `Cambio de estado administrativo (${canonicalCurrent} -> ${nextStatus})`;
      await conn.query(
        `INSERT INTO tenant_subscription_events (tenant_id, previous_plan, new_plan, previous_status, new_status, reason, actor_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, subRows[0]?.plan_code || 'PRINCIPAL', subRows[0]?.plan_code || 'PRINCIPAL', canonicalCurrent, nextStatus, cleanReason, actorId]
      );

      await conn.commit();
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_UPDATE_TENANT_STATUS', `Tenant ${id}: ${canonicalCurrent} -> ${nextStatus} (${cleanReason})`);
      if (typeof entitlementsService?.invalidateTenantCache === 'function') {
        entitlementsService.invalidateTenantCache(id);
      }
      res.json({ success: true, tenant_id: id, previous_status: canonicalCurrent, status: nextStatus });
    } catch (error) {
      await conn.rollback();
      console.error('Error updating tenant status:', error);
      res.status(500).json({ error: 'Error actualizando estado de la empresa' });
    } finally {
      conn.release();
    }
  });

  // PATCH /api/saas/tenants/:tenantId/subscription - Cambiar manualmente el plan SaaS de un tenant (PROTEGIDO SUPERADMIN)
  router.patch('/tenants/:tenantId/subscription', authenticate, requireSuperAdmin, async (req, res) => {
    const { tenantId } = req.params;
    const { plan, reason } = req.body || {};
    const actorId = req.auth?.userId || 'superadmin';

    if (!isValidPlanCode(plan)) {
      return res.status(400).json({
        error: 'Código de plan inválido. Solo se permite el plan comercial vigente (PRINCIPAL).',
        code: 'INVALID_PLAN_CODE'
      });
    }

    const normalizedPlan = normalizePlanCode(plan);

    try {
      const updated = await entitlementsService.changeTenantPlan(tenantId, normalizedPlan, {
        actorId,
        reason: reason || 'Cambio manual de plan por SuperAdmin'
      });
      res.json({
        success: true,
        tenant_id: tenantId,
        plan: updated.plan_code,
        status: updated.status
      });
    } catch (err) {
      console.error('Error changing tenant subscription:', err);
      const statusCode = err.code === 'INVALID_TRANSITION' || err.code === 'INVALID_PLAN_CODE' ? 400 : 500;
      res.status(statusCode).json({ error: err.message || 'Error actualizando suscripción' });
    }
  });

  const parseOptionalPrice = (val) => {
    if (val === null || val === undefined || String(val).trim() === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  // GET /api/saas/plans - Obtener catálogo SaaS vigente (Plan Principal único)
  router.get('/plans', async (req, res) => {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      const publicOnly = req.query.public_only === 'true';
      if (!publicOnly) {
        const isSa = await isCallerSuperAdmin(req);
        if (!isSa) {
          return res.status(403).json({
            error: 'Acceso denegado: Se requieren privilegios de SuperAdmin para consultar el catálogo administrativo de planes SaaS.',
            code: 'SUPERADMIN_REQUIRED'
          });
        }
      }

      if (pool) {
        const query = publicOnly
          ? "SELECT * FROM saas_plans WHERE is_public = true AND COALESCE(is_active, true) = true ORDER BY (UPPER(code) = 'PRINCIPAL') DESC, id ASC"
          : `SELECT sp.*,
               (
                 SELECT COUNT(DISTINCT t.id)::int
                 FROM tenants t
                 LEFT JOIN tenant_subscriptions ts ON ts.tenant_id = t.id
                 WHERE COALESCE(t.status, 'active') <> 'deleted'
                   AND (t.plan_id = sp.id OR ts.saas_plan_id = sp.id)
               ) AS active_subscribers_count
             FROM saas_plans sp
             WHERE COALESCE(sp.is_active, true) = true
                OR EXISTS (
                  SELECT 1 FROM tenants t2
                  LEFT JOIN tenant_subscriptions ts2 ON ts2.tenant_id = t2.id
                  WHERE COALESCE(t2.status, 'active') <> 'deleted'
                    AND (t2.plan_id = sp.id OR ts2.saas_plan_id = sp.id)
                )
             ORDER BY (UPPER(sp.code) = 'PRINCIPAL') DESC, sp.id ASC`;
        const [plans] = await pool.query(query);
        if (plans && plans.length > 0) {
          let planFeaturesRows = [];
          try {
            const [pf] = await pool.query('SELECT plan_code, feature_key, is_included FROM saas_plan_features');
            planFeaturesRows = pf || [];
          } catch (_) { }

          const canonicalDefaults = CANONICAL_PLAN_FEATURES[SAAS_PLANS.PRINCIPAL] || {};
          const currentFxRate = saasFxRateService
            ? await saasFxRateService.getCurrentRate('USD_DOP').catch(() => null)
            : null;
          await getSaasPricingSettings(pool).catch(() => null);
          const configuredPricing = getConfiguredPricing();
          const defaultPlanUsd = Number(configuredPricing?.principal?.usd ?? 99);
          const defaultReferenceUsd = Number(configuredPricing?.principal?.referenceUsd ?? PRINCIPAL_PLAN_REFERENCE_USD ?? 149);
          const defaultBranchesIncluded = Math.max(1, Number(configuredPricing?.principal?.branchesIncluded ?? 1));
          const defaultExtraBranchUsd = Number(configuredPricing?.principal?.extraBranchUsd ?? defaultPlanUsd);
          const defaultUsersPerBranch = Math.max(1, Number(configuredPricing?.principal?.usersPerBranch ?? 3));
          const defaultExtraUsd = Number(configuredPricing?.principal?.extraUserUsd ?? EXTRA_USER_DEFAULT_USD ?? 30);
          const addonMembershipPrice = Number(configuredPricing?.addons?.memberships?.usd ?? MEMBERSHIPS_ADDON_DEFAULT_USD ?? 99);
          const addonBranchesPerBlock = Math.max(1, Number(configuredPricing?.addons?.memberships?.branchesPerBlock ?? 1));
          const addonCatalog = [
            {
              code: SAAS_ADDONS.MEMBERSHIPS,
              name: 'Suscripciones y Membresías B2C',
              price_per_block: addonMembershipPrice,
              price_per_branch: addonMembershipPrice,
              branches_per_block: addonBranchesPerBlock,
              billing_unit: configuredPricing?.addons?.memberships?.billingUnit || (addonBranchesPerBlock === 1 ? 'per_branch' : `per_block_up_to_${addonBranchesPerBlock}_branches`),
              pricing_display: configuredPricing?.addons?.memberships?.pricingDisplay,
              currency: 'USD',
              implementation_separate: true
            }
          ];

          return res.json(plans.map(p => {
            const normCode = normalizePlanCode(p.code);
            const rawIncluded = (typeof p.included_features === 'object' && p.included_features !== null)
              ? { ...p.included_features }
              : {};
            if (rawIncluded.cajas !== undefined && rawIncluded.cash_registers === undefined) {
              rawIncluded.cash_registers = Boolean(rawIncluded.cajas);
            }
            delete rawIncluded.cajas;

            const baseIncluded = normCode === SAAS_PLANS.PRINCIPAL
              ? { ...canonicalDefaults, ...rawIncluded }
              : { ...rawIncluded };

            const matrixForPlan = planFeaturesRows.filter(
              r => String(r.plan_code || '').toUpperCase() === String(p.code || '').toUpperCase() || (normCode && normalizePlanCode(r.plan_code) === normCode)
            );
            for (const row of matrixForPlan) {
              baseIncluded[row.feature_key] = Boolean(row.is_included);
            }
            // Modelo comercial vigente: membresías B2C es add-on independiente, nunca incluido gratis en Plan Principal
            if (normCode === 'PRINCIPAL') {
              baseIncluded.memberships = false;
            }

            const rawMonthly = parseOptionalPrice(p.price_monthly ?? p.price_per_branch ?? p.price);
            const rawPerBranch = parseOptionalPrice(p.price_per_branch ?? p.price_monthly ?? p.price);
            const rawExtraUser = parseOptionalPrice(p.extra_user_price);
            const isPrincipalRow = String(p.code || '').toUpperCase() === 'PRINCIPAL';
            const canonicalPerBranch = isPrincipalRow
              ? defaultPlanUsd
              : ((rawPerBranch !== null && rawPerBranch > 0) ? rawPerBranch : defaultPlanUsd);
            const canonicalMonthly = isPrincipalRow
              ? defaultPlanUsd
              : ((rawMonthly !== null && rawMonthly > 0) ? rawMonthly : defaultPlanUsd);
            const canonicalExtraUser = isPrincipalRow
              ? defaultExtraUsd
              : ((rawExtraUser !== null && rawExtraUser > 0) ? rawExtraUser : defaultExtraUsd);
            const usersPerBranch = isPrincipalRow
              ? defaultUsersPerBranch
              : (parseInt(p.users_per_branch, 10) || defaultUsersPerBranch);

            return {
              ...p,
              code: publicOnly ? (normCode || String(p.code || '').toUpperCase()) : String(p.code || '').toUpperCase(),
              active_subscribers_count: Number(p.active_subscribers_count || 0),
              currency: p.currency || 'USD',
              price: canonicalPerBranch,
              price_per_branch: canonicalPerBranch,
              price_monthly: canonicalMonthly,
              branches_included: defaultBranchesIncluded,
              extra_branch_price: defaultExtraBranchUsd,
              reference_price_monthly: isPrincipalRow
                ? defaultReferenceUsd
                : (parseOptionalPrice(p.reference_price_monthly) ?? defaultReferenceUsd),
              extra_user_price: canonicalExtraUser,
              users_per_branch: usersPerBranch,
              users_included: usersPerBranch,
              included_features: baseIncluded,
              addons: addonCatalog,
              fx_rate: currentFxRate ? {
                pair: currentFxRate.pair,
                rate: currentFxRate.rate,
                rateFormatted: currentFxRate.rateFormatted,
                updatedAt: currentFxRate.updatedAt,
              } : null
            };
          }));
        }
        if (publicOnly) {
          return res.json([]);
        }
      }

      res.json(CANONICAL_PLANS_CATALOG);
    } catch (error) {
      res.status(500).json({ error: 'Error obteniendo planes SaaS' });
    }
  });

  // GET /api/saas/fx-rate - Tasa de cambio manual USD -> DOP e historial (SuperAdmin)
  router.get('/fx-rate', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      if (!saasFxRateService) {
        return res.status(503).json({ error: 'Servicio de tasa de cambio no disponible.' });
      }
      const limit = Number(req.query.limit) || 30;
      const data = await saasFxRateService.getRateWithHistory('USD_DOP', limit);
      res.json(data);
    } catch (error) {
      res.status(error.statusCode || 500).json({ error: error.message || 'Error obteniendo tasa de cambio USD/DOP' });
    }
  });

  // PUT /api/saas/fx-rate - Actualizar tasa de cambio manual USD -> DOP (exclusivo SuperAdmin)
  router.put('/fx-rate', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      if (!saasFxRateService) {
        return res.status(503).json({ error: 'Servicio de tasa de cambio no disponible.' });
      }
      const { rate, reason } = req.body || {};
      const actorUserId = req.auth?.userId ?? req.auth?.id ?? null;
      const actorEmail = req.auth?.email ?? null;
      const result = await saasFxRateService.updateRate({
        pair: 'USD_DOP',
        rate,
        reason,
        actorUserId,
        actorEmail,
      });
      res.json({ ok: true, ...result });
    } catch (error) {
      res.status(error.statusCode || 500).json({
        error: error.message || 'Error actualizando tasa de cambio USD/DOP',
        code: error.code || 'FX_RATE_UPDATE_ERROR',
      });
    }
  });

  // PUT /api/saas/tenants/:tenantId/addons/:addonCode - Activar/desactivar add-on independiente (PROTEGIDO SUPERADMIN)
  router.put('/tenants/:tenantId/addons/:addonCode', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const { tenantId, addonCode } = req.params;
      const { enabled, reason, source, branchIds, acquiredBlocks } = req.body || {};
      const result = await entitlementsService.setAddonStatus(tenantId, addonCode, {
        enabled: Boolean(enabled),
        source: source === 'legacy_pro_transition' ? 'legacy_pro_transition' : 'commercial_addon',
        reason,
        branchIds,
        ...(acquiredBlocks !== undefined ? { acquiredBlocks } : {}),
        actorId: req.auth?.userId || req.auth?.id || req.user?.id || 'superadmin',
      });
      res.json({
        success: true,
        tenantId,
        has_memberships: Boolean(result.active),
        addon: {
          active: Boolean(result.active),
          source: result.source || 'none',
          reason: result.reason || null,
          expiresAt: result.expiresAt || null,
          branchIds: Array.isArray(result.branchIds) ? result.branchIds : [],
          branches: Array.isArray(result.branches) ? result.branches : [],
          enabledBranchCount: Number(result.enabledBranchCount || 0),
          isLegacyTransition: Boolean(result.isLegacyTransition)
        },
        entitlements: result.entitlements || null,
        idempotent: Boolean(result.idempotent)
      });
    } catch (err) {
      if (err.code === 'INVALID_ADDON_CODE' || err.code === 'INVALID_BRANCH_SELECTION' || err.code === 'BRANCH_SELECTION_REQUIRED') {
        return res.status(400).json({ error: err.message, code: err.code });
      }
      if (err.code === 'TENANT_NOT_FOUND') {
        return res.status(404).json({ error: err.message, code: err.code });
      }
      console.error('Error actualizando add-on de la empresa:', err);
      res.status(500).json({ error: 'Error actualizando add-on de la empresa' });
    }
  });

  // POST /api/saas/plans - Crear un nuevo plan de suscripción SaaS (PROTEGIDO SUPERADMIN)
  router.post('/plans', authenticate, requireSuperAdmin, async (req, res) => {
    const {
      name,
      code,
      slug,
      description = '',
      badge_text = '',
      price_per_branch,
      price_monthly = 0,
      price_yearly = 0,
      users_per_branch = 3,
      extra_user_price = 30,
      max_branches = 1,
      max_users = 5,
      billing_cycle = 'monthly',
      included_features = {},
      is_public = true,
      is_featured = false,
      is_active = true
    } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'El nombre del plan es obligatorio' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const cleanSlug = (slug || code || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const planCode = String(code || cleanSlug).toUpperCase();
      const normalizedFeatures = (typeof included_features === 'object' && included_features !== null && !Array.isArray(included_features))
        ? { ...included_features }
        : {};
      if (normalizePlanCode(planCode) === 'PRINCIPAL') {
        normalizedFeatures.memberships = false;
      }
      const featuresJson = JSON.stringify(normalizedFeatures);
      const effectivePrice = price_per_branch !== undefined ? (parseFloat(price_per_branch) || 0) : (parseFloat(price_monthly) || 0);

      const [inserted] = await conn.query(`
        INSERT INTO saas_plans (
          name, code, slug, description, badge_text, price, price_per_branch, price_monthly, price_yearly,
          users_per_branch, extra_user_price, max_branches, max_users, billing_cycle, included_features,
          is_public, is_featured, is_active
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?)
        RETURNING *
      `, [
        name, planCode, cleanSlug, description, badge_text,
        effectivePrice, effectivePrice, parseFloat(price_monthly) || effectivePrice, parseFloat(price_yearly) || 0,
        parseInt(users_per_branch, 10) || 3, parseFloat(extra_user_price) || 0,
        parseInt(max_branches, 10) || 1, parseInt(max_users, 10) || 5,
        billing_cycle || 'monthly', featuresJson,
        Boolean(is_public), Boolean(is_featured), Boolean(is_active)
      ]);

      const [validFeatureRows] = await conn.query('SELECT key FROM saas_features');
      const validKeys = new Set((validFeatureRows || []).map(r => r.key));
      for (const [fKey, fVal] of Object.entries(normalizedFeatures)) {
        if (validKeys.has(fKey)) {
          await conn.query(
            `INSERT INTO saas_plan_features (plan_code, feature_key, is_included)
             VALUES (?, ?, ?)
             ON CONFLICT (plan_code, feature_key) DO UPDATE SET is_included = EXCLUDED.is_included
             RETURNING plan_code`,
            [planCode, fKey, Boolean(fVal)]
          );
        }
      }

      await conn.commit();
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_CREATE_PLAN', `Plan ${name} (${planCode})`);
      res.status(201).json({ success: true, plan: inserted?.[0] || null, message: 'Plan SaaS creado exitosamente' });
    } catch (error) {
      await conn.rollback();
      console.error('Error creating SaaS plan:', error);
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Ya existe un plan con ese código o slug.' });
      }
      res.status(500).json({ error: 'Error interno creando plan SaaS' });
    } finally {
      conn.release();
    }
  });

  // PUT /api/saas/plans/:id - Actualizar plan SaaS existente (PROTEGIDO SUPERADMIN)
  router.put('/plans/:id', authenticate, requireSuperAdmin, async (req, res) => {
    const { id } = req.params;
    const body = req.body || {};

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.query('SELECT * FROM saas_plans WHERE id = ? LIMIT 1 FOR UPDATE', [id]);
      if (!existingRows || existingRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Plan SaaS no encontrado' });
      }
      const existing = existingRows[0];
      const normCode = normalizePlanCode(existing.code);

      const nextName = body.name !== undefined ? body.name : existing.name;
      const nextDescription = body.description !== undefined ? body.description : (existing.description || '');
      const nextBadgeText = body.badge_text !== undefined ? body.badge_text : (existing.badge_text || '');
      const parsedPerBranch = body.price_per_branch !== undefined
        ? parseOptionalPrice(body.price_per_branch)
        : parseOptionalPrice(existing.price_per_branch ?? existing.price);
      const nextPricePerBranch = parsedPerBranch !== null ? parsedPerBranch : 0;
      const nextPriceMonthly = body.price_monthly !== undefined
        ? parseOptionalPrice(body.price_monthly)
        : (body.price_per_branch !== undefined
          ? parsedPerBranch
          : parseOptionalPrice(existing.price_monthly ?? existing.price_per_branch ?? existing.price));
      const nextPriceYearly = body.price_yearly !== undefined
        ? (parseOptionalPrice(body.price_yearly) ?? 0)
        : Number(existing.price_yearly ?? 0);
      const nextUsersPerBranch = body.users_per_branch !== undefined
        ? (parseInt(body.users_per_branch, 10) || 1)
        : Number(existing.users_per_branch ?? 3);
      const nextExtraUserPrice = body.extra_user_price !== undefined
        ? parseOptionalPrice(body.extra_user_price)
        : parseOptionalPrice(existing.extra_user_price);
      const nextMaxBranches = body.max_branches !== undefined
        ? (parseInt(body.max_branches, 10) || 1)
        : Number(existing.max_branches ?? 1);
      const nextMaxUsers = body.max_users !== undefined
        ? (parseInt(body.max_users, 10) || 1)
        : Number(existing.max_users ?? 5);
      const nextBillingCycle = body.billing_cycle !== undefined ? body.billing_cycle : (existing.billing_cycle || 'monthly');
      const nextIsPublic = body.is_public !== undefined ? Boolean(body.is_public) : Boolean(existing.is_public);
      const nextIsFeatured = body.is_featured !== undefined ? Boolean(body.is_featured) : Boolean(existing.is_featured);
      const nextIsActive = body.is_active !== undefined ? Boolean(body.is_active) : Boolean(existing.is_active);

      const baseFeatures = (typeof existing.included_features === 'object' && existing.included_features !== null)
        ? { ...existing.included_features }
        : {};
      if (baseFeatures.cajas !== undefined && baseFeatures.cash_registers === undefined) {
        baseFeatures.cash_registers = Boolean(baseFeatures.cajas);
      }
      delete baseFeatures.cajas;

      const rawIncoming = (typeof body.included_features === 'object' && body.included_features !== null && !Array.isArray(body.included_features))
        ? { ...body.included_features }
        : null;
      if (rawIncoming) {
        if (rawIncoming.cajas !== undefined && rawIncoming.cash_registers === undefined) {
          rawIncoming.cash_registers = Boolean(rawIncoming.cajas);
        }
        delete rawIncoming.cajas;
      }
      const incomingFeatures = rawIncoming;
      const mergedFeatures = incomingFeatures ? { ...baseFeatures, ...incomingFeatures } : baseFeatures;

      // Modelo comercial vigente: Clientes e Inventario incluidos; Membresías B2C es add-on independiente
      if (normCode === 'PRINCIPAL') {
        mergedFeatures.memberships = false;
      }

      const [updatedRows] = await conn.query(`
        UPDATE saas_plans
        SET name = ?,
            description = ?,
            badge_text = ?,
            price = ?,
            price_per_branch = ?,
            price_monthly = ?,
            price_yearly = ?,
            users_per_branch = ?,
            extra_user_price = ?,
            max_branches = ?,
            max_users = ?,
            billing_cycle = ?,
            included_features = ?::jsonb,
            is_public = ?,
            is_featured = ?,
            is_active = ?
        WHERE id = ?
        RETURNING *
      `, [
        nextName,
        nextDescription,
        nextBadgeText,
        nextPricePerBranch,
        nextPricePerBranch,
        nextPriceMonthly,
        nextPriceYearly,
        nextUsersPerBranch,
        nextExtraUserPrice,
        nextMaxBranches,
        nextMaxUsers,
        nextBillingCycle,
        JSON.stringify(mergedFeatures),
        nextIsPublic,
        nextIsFeatured,
        nextIsActive,
        id
      ]);

      if (incomingFeatures) {
        const [validFeatureRows] = await conn.query('SELECT key FROM saas_features');
        const validKeys = new Set((validFeatureRows || []).map(r => r.key));
        for (const [fKey, fVal] of Object.entries(mergedFeatures)) {
          if (validKeys.has(fKey)) {
            await conn.query(
              `INSERT INTO saas_plan_features (plan_code, feature_key, is_included)
               VALUES (?, ?, ?)
               ON CONFLICT (plan_code, feature_key) DO UPDATE SET is_included = EXCLUDED.is_included
               RETURNING plan_code`,
              [existing.code, fKey, Boolean(fVal)]
            );
          }
        }
      }

      if (entitlementsService?.auditRepo?.log) {
        try {
          await entitlementsService.auditRepo.log({
            tenantId: null,
            actorId: req.user?.id || 'superadmin',
            action: 'SAAS_PLAN_UPDATED',
            details: { planId: id, planCode: existing.code, updatedFields: Object.keys(body) }
          });
        } catch (_) { }
      }

      await conn.commit();
      if (
        normCode === 'PRINCIPAL' &&
        (body.price_per_branch !== undefined || body.users_per_branch !== undefined || body.extra_user_price !== undefined)
      ) {
        try {
          const currentPricing = await getSaasPricingSettings(pool);
          await upsertSaasPricingSettings(
            pool,
            {
              ...currentPricing,
              ...(body.price_per_branch !== undefined && nextPricePerBranch > 0 ? { principal_price_usd: nextPricePerBranch } : {}),
              ...(body.users_per_branch !== undefined ? { users_per_branch: nextUsersPerBranch } : {}),
              ...(body.extra_user_price !== undefined && nextExtraUserPrice !== null ? { extra_user_price_usd: nextExtraUserPrice } : {}),
            },
            {
              id: req.auth?.userId || null,
              email: req.auth?.email || null,
            }
          );
        } catch (syncErr) {
          console.warn('[SUPERADMIN PLAN->PRICING SYNC WARN]:', syncErr.message);
        }
      }
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_UPDATE_PLAN', `Plan ${existing.code} (id=${id}): ${Object.keys(body).join(',')}`);
      res.json({
        success: true,
        plan: updatedRows?.[0] ? { ...updatedRows[0], code: normCode, included_features: mergedFeatures } : null,
        message: 'Plan SaaS actualizado exitosamente'
      });
    } catch (error) {
      await conn.rollback();
      console.error('Error updating SaaS plan:', error);
      res.status(500).json({ error: 'Error interno actualizando plan SaaS' });
    } finally {
      conn.release();
    }
  });

  // === CONTROL PLANE SECURITY ENDPOINTS (SuperAdmin únicamente, sin datos operativos de empresas) ===
  const logControlPlaneSecurityAccess = async (req, action, details) => {
    try {
      const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || req.ip || '127.0.0.1';
      const userAgent = req.headers['user-agent'] || 'Unknown';
      await pool.query(
        `INSERT INTO security_audit_logs (user_id, user_name, action, details, ip_address, user_agent, tenant_id)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        [String(req.auth?.userId || 'superadmin'), req.auth?.name || req.auth?.email || 'SuperAdmin', action, details, ip, userAgent]
      );
    } catch (e) {
      console.error('[CONTROL PLANE AUDIT LOG ERROR]:', e.message);
    }
  };

  router.get('/security/login-attempts', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 200);
      const [attempts] = await pool.query(
        'SELECT id, email_or_cedula, ip_address, status, attempted_at, created_at FROM login_attempts ORDER BY id DESC LIMIT ?',
        [limit]
      );
      const [blockedIps] = await pool.query(
        'SELECT id, ip_address, reason, blocked_until, created_at FROM blocked_ips WHERE blocked_until IS NULL OR blocked_until > NOW() ORDER BY id DESC'
      );
      const [blockedAccounts] = await pool.query(
        'SELECT id, account_identifier, reason, blocked_until, created_at, attempts_count, strike_count, last_ip FROM account_lockouts WHERE blocked_until IS NULL OR blocked_until > NOW() ORDER BY id DESC'
      );
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_VIEW_LOGIN_ATTEMPTS', `Consulta global de intentos/bloqueos (${attempts.length} registros)`);
      res.json({ attempts, blockedIps, blockedAccounts });
    } catch (err) {
      console.error('[CONTROL PLANE LOGIN ATTEMPTS ERROR]:', err.message);
      res.status(500).json({ error: 'Error consultando seguridad de plataforma' });
    }
  });

  router.post('/security/unblock-ip', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const { ip_address } = req.body || {};
      if (!ip_address || typeof ip_address !== 'string') {
        return res.status(400).json({ error: 'ip_address es requerido' });
      }
      const cleanIp = ip_address.trim();
      await pool.query('DELETE FROM blocked_ips WHERE ip_address = ?', [cleanIp]);
      await pool.query("DELETE FROM login_attempts WHERE ip_address = ? AND status = 'failed'", [cleanIp]);
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_UNBLOCK_IP', `IP desbloqueada desde Control Plane: ${cleanIp}`);
      res.json({ success: true, message: `IP ${cleanIp} desbloqueada correctamente.` });
    } catch (err) {
      console.error('[CONTROL PLANE UNBLOCK IP ERROR]:', err.message);
      res.status(500).json({ error: 'Error desbloqueando IP' });
    }
  });

  router.post('/security/unblock-account', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const { account_identifier } = req.body || {};
      if (!account_identifier || typeof account_identifier !== 'string') {
        return res.status(400).json({ error: 'account_identifier es requerido' });
      }
      const cleanAccount = account_identifier.trim();
      await pool.query('DELETE FROM account_lockouts WHERE LOWER(account_identifier) = LOWER(?)', [cleanAccount]);
      await pool.query("DELETE FROM login_attempts WHERE LOWER(email_or_cedula) = LOWER(?) AND status = 'failed'", [cleanAccount]);
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_UNBLOCK_ACCOUNT', `Cuenta desbloqueada desde Control Plane: ${cleanAccount}`);
      res.json({ success: true, message: `Cuenta ${cleanAccount} desbloqueada correctamente.` });
    } catch (err) {
      console.error('[CONTROL PLANE UNBLOCK ACCOUNT ERROR]:', err.message);
      res.status(500).json({ error: 'Error desbloqueando cuenta' });
    }
  });

  router.get('/security/audit-logs', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 300);
      const [rows] = await pool.query(
        `SELECT id, user_id, user_name, action, details, ip_address, created_at
         FROM security_audit_logs
         WHERE tenant_id IS NULL
         ORDER BY id DESC
         LIMIT ?`,
        [limit]
      );
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_VIEW_PLATFORM_AUDIT', `Consulta de logs de plataforma (${rows.length} registros)`);
      res.json(rows);
    } catch (err) {
      console.error('[CONTROL PLANE AUDIT LOGS ERROR]:', err.message);
      res.status(500).json({ error: 'Error consultando logs del Control Plane' });
    }
  });

  // GET /api/saas/addon-requests - Bandeja de solicitudes de add-on enviadas por propietarios (PROTEGIDO SUPERADMIN)
  router.get('/addon-requests', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT
          tse.id,
          tse.tenant_id::text as tenant_id,
          tse.reason,
          tse.actor_id,
          tse.created_at,
          t.business_name,
          t.email as tenant_email,
          t.status as tenant_status
        FROM tenant_subscription_events tse
        JOIN tenants t ON tse.tenant_id = t.id
        WHERE tse.reason LIKE 'addon_request:%'
        ORDER BY tse.created_at DESC
        LIMIT 100
      `);

      const requests = await Promise.all((rows || []).map(async (row) => {
        const raw = String(row.reason || '');
        const match = raw.match(/^addon_request:([^:]+):\s*(?:blocks=(\d+)\s+capacity=(\d+)\s+)?branches=\[([^\]]*)\]\s*monthly_usd=([0-9.]+)\s*\|\s*(.*)$/);
        const addonCode = match ? match[1].trim() : 'memberships';
        const requestedBlocks = match && match[2] ? Number(match[2]) : null;
        const branchesRaw = match ? match[4].trim() : '';
        const monthlyUsd = match ? Number(match[5]) : 0;
        const note = match ? match[6].trim() : raw;
        const requestedBranches = branchesRaw
          ? branchesRaw.split(',').map((item) => {
            const idx = item.indexOf(':');
            if (idx === -1) return { id: item.trim(), name: item.trim() };
            return { id: item.slice(0, idx).trim(), name: item.slice(idx + 1).trim() };
          }).filter((b) => b.id)
          : [];

        const ent = await entitlementsService.getTenantEntitlements(row.tenant_id);
        const currentAddon = ent?.addons?.memberships || { active: false, branchIds: [], branches: [] };
        const requestedIds = requestedBranches.map((b) => b.id);
        const currentIds = new Set((currentAddon.branchIds || []).map(String));
        const allRequestedActive = Boolean(currentAddon.active)
          && (requestedIds.length === 0 || requestedIds.every((id) => currentIds.has(id)));

        return {
          id: row.id,
          tenant_id: row.tenant_id,
          business_name: row.business_name,
          tenant_email: row.tenant_email,
          tenant_status: row.tenant_status,
          addon_code: addonCode,
          requested_blocks: requestedBlocks,
          requested_branches: requestedBranches,
          monthly_usd: monthlyUsd,
          note,
          actor_id: row.actor_id,
          created_at: row.created_at,
          is_fulfilled: allRequestedActive,
          current_addon_active: Boolean(currentAddon.active),
          current_branch_ids: currentAddon.branchIds || []
        };
      }));

      res.json({ requests });
    } catch (error) {
      console.error('Error fetching SaaS addon requests:', error);
      res.status(500).json({ error: 'Error consultando solicitudes de add-on' });
    }
  });

  // POST /api/saas/tenants/:tenantId/payment-links - Generar enlace de pago SaaS para el Owner (SIN capturar tarjeta en SuperAdmin)
  router.post('/tenants/:tenantId/payment-links', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const saasCheckoutService = options.saasCheckoutService;
      if (!saasCheckoutService) {
        return res.status(503).json({ error: 'Servicio de checkout SaaS no disponible' });
      }

      const { tenantId } = req.params;
      const {
        branchesCount = 1,
        extraUsersCount = 0,
        wantsMembershipsAddon = false,
        addonBranchesCount = 0,
        note = '',
      } = req.body || {};

      const [tenantRows] = await pool.query(
        'SELECT id, business_name, legal_name, owner_name, owner_email, email FROM tenants WHERE id::text = ? LIMIT 1',
        [String(tenantId)]
      );
      if (!tenantRows || tenantRows.length === 0) {
        return res.status(404).json({ error: 'Empresa / tenant no encontrado' });
      }

      const result = await saasCheckoutService.createSuperAdminPaymentLink({
        tenantId: tenantRows[0].id,
        actorUserId: req.auth?.userId || req.user?.id || 'superadmin',
        branchesCount,
        extraUsersCount,
        wantsMembershipsAddon,
        addonBranchesCount,
        note,
      });

      const appOrigin = resolvePublicAppOrigin(req);
      const paymentUrl = result?.paymentPath ? `${appOrigin}${result.paymentPath}` : null;
      const recipientEmail = tenantRows[0].owner_email || tenantRows[0].email || '';
      let emailResult = { sent: false, error: null };
      if (recipientEmail && req.body?.sendEmail !== false) {
        emailResult = await sendTenantWelcomeAndPaymentEmail(pool, {
          businessName: tenantRows[0].business_name || tenantRows[0].legal_name || 'Tu Empresa',
          ownerName: tenantRows[0].owner_name || 'Propietario',
          ownerEmail: recipientEmail,
          paymentUrl,
          loginUrl: `${appOrigin}/login`,
          orderNumber: result?.order?.order_number || null,
          branchesCount,
          extraUsersCount,
          wantsMembershipsAddon,
          totalMinor: result?.order?.total_minor || null,
          currency: result?.order?.currency || 'DOP',
          isLinkResendOnly: true,
        });
      }

      await logControlPlaneSecurityAccess(
        req,
        'CONTROL_PLANE_CREATE_PAYMENT_LINK',
        `Tenant ${tenantRows[0].id} (${tenantRows[0].business_name || ''}), orden=${result?.order?.order_number || 'n/a'}, branches=${branchesCount}, extraUsers=${extraUsersCount}, addon=${Boolean(wantsMembershipsAddon)}`
      );

      res.status(201).json({
        success: true,
        tenantName: tenantRows[0].business_name || tenantRows[0].legal_name || '',
        ownerEmail: recipientEmail || null,
        paymentUrl,
        emailSent: Boolean(emailResult.sent),
        emailError: emailResult.error || null,
        ...result,
      });
    } catch (error) {
      res.status(error.statusCode || 400).json({
        error: error.message || 'No se pudo generar el enlace de pago',
        code: error.code || 'PAYMENT_LINK_FAILED',
      });
    }
  });

  // === CONFIGURACIÓN GLOBAL DE PARÁMETROS COMERCIALES Y PRECIOS SAAS (saas_pricing_settings) ===
  router.get('/pricing-settings', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const settings = await getSaasPricingSettings(pool);
      res.json({ settings });
    } catch (error) {
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN PRICING GET ERROR] error_id=${errorId}:`, error.message);
      res.status(500).json({ error: 'No se pudieron cargar los parámetros comerciales.', error_id: errorId });
    }
  });

  router.put('/pricing-settings', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const actor = {
        id: req.auth?.userId || req.user?.id || null,
        email: req.auth?.email || req.user?.email || null,
      };
      const updated = await upsertSaasPricingSettings(pool, req.body || {}, actor);
      await logControlPlaneSecurityAccess(
        req,
        'CONTROL_PLANE_UPDATE_PRICING_SETTINGS',
        `Actualización parámetros comerciales: principal=$${updated?.principal_price_usd}, extraBranch=$${updated?.extra_branch_price_usd}, extraUser=$${updated?.extra_user_price_usd}, addon=$${updated?.memberships_addon_price_usd}/${updated?.memberships_addon_branches_per_block}`
      );
      res.json({
        success: true,
        message: 'Parámetros comerciales actualizados correctamente.',
        settings: updated,
      });
    } catch (error) {
      if (error.statusCode === 400) {
        return res.status(400).json({ error: error.message, code: error.code });
      }
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN PRICING PUT ERROR] error_id=${errorId}:`, error.message);
      res.status(500).json({ error: 'No se pudieron guardar los parámetros comerciales.', error_id: errorId });
    }
  });

  // === FACTURACIÓN ELECTRÓNICA MULTI-TENANT (DGII e-CF POR EMPRESA) ===
  router.get('/tenants/:tenantId/dgii-config', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const baseUrl = resolvePublicAppOrigin(req);
      const metadata = await getTenantDgiiMetadata(pool, req.params.tenantId, baseUrl);
      res.json(metadata);
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN DGII GET ERROR] error_id=${errorId}:`, error.message);
      res.status(500).json({ error: 'No se pudo cargar la configuración e-CF de la empresa.', error_id: errorId });
    }
  });

  router.put('/tenants/:tenantId/dgii-config', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const actor = {
        id: req.auth?.userId || req.user?.id || null,
        email: req.auth?.email || req.user?.email || null,
        baseUrl: resolvePublicAppOrigin(req),
      };
      const updated = await upsertTenantDgiiConfig(pool, req.params.tenantId, req.body || {}, actor);
      res.json({
        success: true,
        message: 'Configuración de facturación electrónica (e-CF) guardada correctamente.',
        config: updated,
      });
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN DGII PUT ERROR] error_id=${errorId}:`, error.message);
      res.status(500).json({ error: 'No se pudo guardar la configuración e-CF de la empresa.', error_id: errorId });
    }
  });

  router.post('/tenants/:tenantId/dgii-config/test', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const result = await testTenantDgiiCertificate(pool, req.params.tenantId);
      res.json({ success: true, result });
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
      }
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN DGII TEST ERROR] error_id=${errorId}:`, error.message);
      res.status(500).json({ error: 'No se pudo probar el certificado digital de la empresa.', error_id: errorId });
    }
  });

  // === CONFIGURACIÓN GLOBAL DE CORREO DEL SISTEMA (SMTP PLATAFORMA: platform_email_settings) ===
  router.get('/email-settings', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const metadata = await getGlobalEmailMetadata(pool);
      res.json(metadata);
    } catch (error) {
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN SMTP GET ERROR] error_id=${errorId}:`, error.message);
      res.status(500).json({ error: 'No se pudo cargar la configuración SMTP global.', error_id: errorId });
    }
  });

  router.put('/email-settings', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const actor = {
        userId: req.auth?.userId || req.user?.id || null,
        email: req.auth?.email || req.user?.email || null,
        ip: req.ip || null,
      };
      const updated = await upsertGlobalEmailSettings(pool, req.body || {}, actor);
      res.json({
        success: true,
        message: 'Configuración de correo del sistema guardada correctamente.',
        settings: updated,
      });
    } catch (error) {
      if (error.statusCode === 400) {
        return res.status(400).json({ error: error.message });
      }
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN SMTP PUT ERROR] error_id=${errorId}:`, error.message);
      res.status(500).json({ error: 'No se pudo guardar la configuración SMTP global.', error_id: errorId });
    }
  });

  router.post('/email-settings/test', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const { smtp_host, smtp_port, smtp_user, smtp_pass, smtp_from, smtp_secure, test_email } = req.body || {};
      const targetEmail = String(test_email || '').trim();
      if (!targetEmail || !targetEmail.includes('@')) {
        return res.status(400).json({ error: 'Ingresa un correo destino válido para la prueba.' });
      }

      const saved = await getGlobalSmtpConfig(pool);
      const host = String(smtp_host || saved?.host || '').trim();
      const port = parseInt(smtp_port || saved?.port, 10) || 587;
      const user = String(smtp_user || saved?.user || '').trim();
      const pass = !isPlaceholderPassword(smtp_pass) ? smtp_pass.trim() : (saved?.pass || '');
      const fromName = String(smtp_from || saved?.fromName || 'Etereas').trim() || 'Etereas';
      const secure = smtp_secure !== undefined ? (port === 465 || Boolean(smtp_secure)) : (port === 465 || Boolean(saved?.secure));

      if (!host || !user || !pass) {
        return res.status(400).json({ error: 'Completa servidor SMTP, usuario y contraseña antes de probar.' });
      }

      const safeHost = host.replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[ch]));

      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });

      const info = await transporter.sendMail({
        from: `"${fromName}" <${user}>`,
        to: targetEmail,
        subject: 'Prueba de Correo del Sistema — Etereas',
        text: 'El servidor SMTP aceptó el mensaje de prueba de Etereas. La entrega final en bandeja depende del proveedor receptor.',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
            <h2 style="margin-top: 0; color: #0f172a;">Correo del Sistema Activo</h2>
            <p style="color: #475569; line-height: 1.6;">El servidor SMTP global de <strong>Etereas</strong> aceptó este mensaje de prueba para recuperación de contraseña, bienvenidas, facturas y notificaciones.</p>
            <p style="font-size: 12px; color: #94a3b8; margin-bottom: 0;">Servidor: ${safeHost}:${port}</p>
          </div>
        `,
      });

      const accepted = Array.isArray(info?.accepted) ? info.accepted : [];
      const rejected = Array.isArray(info?.rejected) ? info.rejected : [];
      if (rejected.length > 0 && accepted.length === 0) {
        const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
        console.warn(`[SUPERADMIN SMTP TEST REJECTED] error_id=${errorId} host=${host} rejected=${rejected.join(',')}`);
        return res.status(400).json({
          error: 'El servidor SMTP rechazó el destinatario de prueba.',
          error_id: errorId,
        });
      }

      res.json({
        success: true,
        accepted,
        rejected,
        messageId: info?.messageId || null,
        message: `SMTP aceptó el envío para ${targetEmail} (ID: ${info?.messageId || 'sin-id'}). Nota: esto confirma aceptación por el servidor SMTP; la entrega final depende del buzón receptor.`,
      });
    } catch (error) {
      const errorId = `err_${crypto.randomBytes(4).toString('hex')}`;
      console.error(`[SUPERADMIN SMTP TEST ERROR] error_id=${errorId}:`, error.message);
      res.status(400).json({
        error: `No se pudo completar el envío de prueba (${error.code || 'SMTP_ERROR'}).`,
        error_id: errorId,
      });
    }
  });

  // =========================================================================
  // GESTIÓN DE VENDEDORES (SUPERADMIN) Y PORTAL DE VENTAS (ROL 'vendedor')
  // =========================================================================
  const requireVendedorOrSuperAdmin = (req, res, next) => {
    const role = String(req.auth?.role || req.user?.role || '').trim().toLowerCase();
    if (req.auth?.isSuperAdmin || role === 'superadmin' || role === 'vendedor') {
      return next();
    }
    return res.status(403).json({
      error: 'Acceso denegado: se requiere rol de Vendedor o SuperAdmin.',
      code: 'VENDEDOR_ROLE_REQUIRED',
    });
  };

  // GET /api/saas/vendedores - Listar usuarios vendedores de la plataforma (Solo SuperAdmin)
  router.get('/vendedores', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const [rows] = await pool.query(`
        SELECT u.id, COALESCE(u.nombre, u.name) AS name, u.email, u.is_active, u.estado, u.created_at,
               (SELECT COUNT(*) FROM tenants t WHERE t.created_by_user_id = u.id::text) AS tenants_created,
               (SELECT COUNT(*) FROM tenants t WHERE t.created_by_user_id = u.id::text AND t.status = 'active') AS tenants_active
        FROM users u
        WHERE LOWER(COALESCE(u.role, '')) = 'vendedor' AND u.tenant_id IS NULL
        ORDER BY u.created_at DESC
      `);
      res.json({ vendedores: rows || [] });
    } catch (error) {
      console.error('[SUPERADMIN VENDEDORES GET ERROR]:', error.message);
      res.status(500).json({ error: 'No se pudo cargar la lista de vendedores.' });
    }
  });

  // POST /api/saas/vendedores - Crear nuevo usuario vendedor (Solo SuperAdmin)
  router.post('/vendedores', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const { name, email, password } = req.body || {};
      const cleanName = String(name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPassword = String(password || '');

      if (!cleanName || !cleanEmail || cleanPassword.length < 6) {
        return res.status(400).json({ error: 'Nombre, correo electrónico y contraseña (mínimo 6 caracteres) son obligatorios.' });
      }

      const [existing] = await pool.query('SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [cleanEmail]);
      if (existing && existing.length > 0) {
        return res.status(409).json({ error: 'Ya existe un usuario registrado con ese correo electrónico.' });
      }

      const userId = crypto.randomUUID();
      const passwordHash = await bcrypt.hash(cleanPassword, 12);

      await pool.query(
        `INSERT INTO users (id, tenant_id, branch_id, name, nombre, email, password_hash, role, is_active, estado)
         VALUES (?, NULL, NULL, ?, ?, ?, ?, 'vendedor', TRUE, 'Activo')`,
        [userId, cleanName, cleanName, cleanEmail, passwordHash]
      );

      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_CREATE_VENDEDOR', `Vendedor creado: ${cleanName} (${cleanEmail}, id=${userId})`);

      res.status(201).json({
        success: true,
        message: 'Vendedor creado exitosamente.',
        vendedor: {
          id: userId,
          name: cleanName,
          email: cleanEmail,
          role: 'vendedor',
          is_active: true,
          estado: 'Activo',
          tenants_created: 0,
          tenants_active: 0,
        },
      });
    } catch (error) {
      console.error('[SUPERADMIN VENDEDORES CREATE ERROR]:', error.message);
      res.status(500).json({ error: 'No se pudo crear el vendedor.' });
    }
  });

  // PUT /api/saas/vendedores/:id/status - Activar/Desactivar vendedor (Solo SuperAdmin)
  router.put('/vendedores/:id/status', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const isActive = Boolean(req.body?.is_active);
      const estado = isActive ? 'Activo' : 'Inactivo';
      const [result] = await pool.query(
        `UPDATE users
         SET is_active = ?, estado = ?, token_version = COALESCE(token_version, 1) + 1
         WHERE id::text = ? AND LOWER(COALESCE(role, '')) = 'vendedor' AND tenant_id IS NULL`,
        [isActive, estado, String(id)]
      );
      if (!result?.affectedRows) {
        return res.status(404).json({ error: 'Vendedor no encontrado.' });
      }
      if (!isActive) {
        await pool.query(
          'UPDATE user_sessions SET is_active = 0 WHERE user_id = ? AND is_active = 1',
          [String(id)]
        ).catch(() => { });
      }
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_UPDATE_VENDEDOR_STATUS', `Vendedor id=${id} estado=${estado}`);
      res.json({ success: true, is_active: isActive, estado });
    } catch (error) {
      console.error('[SUPERADMIN VENDEDORES STATUS ERROR]:', error.message);
      res.status(500).json({ error: 'No se pudo actualizar el estado del vendedor.' });
    }
  });

  // PUT /api/saas/vendedores/:id/password - Restablecer contraseña de vendedor (Solo SuperAdmin)
  router.put('/vendedores/:id/password', authenticate, requireSuperAdmin, async (req, res) => {
    try {
      const { id } = req.params;
      const newPassword = String(req.body?.password || '');
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
      }
      const passwordHash = await bcrypt.hash(newPassword, 12);
      const [result] = await pool.query(
        `UPDATE users
         SET password_hash = ?, password = NULL, token_version = COALESCE(token_version, 1) + 1
         WHERE id::text = ? AND LOWER(COALESCE(role, '')) = 'vendedor' AND tenant_id IS NULL`,
        [passwordHash, String(id)]
      );
      if (!result?.affectedRows) {
        return res.status(404).json({ error: 'Vendedor no encontrado.' });
      }
      await pool.query(
        'UPDATE user_sessions SET is_active = 0 WHERE user_id = ? AND is_active = 1',
        [String(id)]
      ).catch(() => { });
      await logControlPlaneSecurityAccess(req, 'CONTROL_PLANE_RESET_VENDEDOR_PASSWORD', `Contraseña restablecida para vendedor id=${id}`);
      res.json({ success: true, message: 'Contraseña actualizada correctamente.' });
    } catch (error) {
      console.error('[SUPERADMIN VENDEDORES PASSWORD ERROR]:', error.message);
      res.status(500).json({ error: 'No se pudo actualizar la contraseña del vendedor.' });
    }
  });

  // GET /api/saas/vendedor/tenants - Listar empresas creadas por el vendedor autenticado (con su último link de pago y tarjeta)
  router.get('/vendedor/tenants', authenticate, requireVendedorOrSuperAdmin, async (req, res) => {
    try {
      const actorId = String(req.auth?.userId || req.auth?.id || req.user?.id || '');
      const isSuperAdmin = Boolean(req.auth?.isSuperAdmin || String(req.auth?.role || '').toLowerCase() === 'superadmin');

      const whereClause = isSuperAdmin ? 'WHERE t.created_by_user_id IS NOT NULL' : 'WHERE t.created_by_user_id = ?';
      const params = isSuperAdmin ? [] : [actorId];

      const [rows] = await pool.query(`
        SELECT t.id, t.business_name, t.slug, t.owner_name, t.owner_email, t.owner_phone,
               t.status, t.licensed_branches, t.extra_user_seats, t.has_memberships, t.created_at,
               ts.status AS subscription_status, ts.auto_renew,
               (SELECT COUNT(*)::int FROM saas_payment_methods pm WHERE pm.tenant_id = t.id AND pm.token_reference IS NOT NULL) AS saved_cards_count,
               lo.id AS latest_order_id, lo.order_number AS latest_order_number, lo.status AS latest_order_status,
               lo.payment_link_token AS latest_payment_link_token, lo.total_minor AS latest_order_total_minor,
               lo.currency AS latest_order_currency, lo.expires_at AS latest_order_expires_at,
               lo.activated_at AS latest_order_activated_at, lo.metadata AS latest_order_metadata,
               lo.memberships_addon_enabled AS latest_order_memberships_addon,
               lo.addon_branches_count AS latest_order_addon_branches_count,
               lo.addon_blocks_count AS latest_order_addon_blocks_count
        FROM tenants t
        LEFT JOIN tenant_subscriptions ts ON ts.tenant_id = t.id
        LEFT JOIN LATERAL (
          SELECT * FROM saas_checkout_orders o
          WHERE o.tenant_id = t.id AND o.payment_link_token IS NOT NULL
          ORDER BY o.created_at DESC
          LIMIT 1
        ) lo ON TRUE
        ${whereClause}
        ORDER BY t.created_at DESC
      `, params);

      res.json({ tenants: rows || [] });
    } catch (error) {
      console.error('[VENDEDOR TENANTS GET ERROR]:', error.message);
      res.status(500).json({ error: 'No se pudieron cargar tus empresas.' });
    }
  });

  // POST /api/saas/vendedor/tenants - Crear empresa (pendiente de pago) + generar link de pago inmediato con cobro automático
  router.post('/vendedor/tenants', authenticate, requireVendedorOrSuperAdmin, async (req, res) => {
    try {
      const saasCheckoutService = options.saasCheckoutService;
      if (!saasCheckoutService) {
        return res.status(503).json({ error: 'Servicio de checkout SaaS no disponible' });
      }

      const {
        business_name,
        owner_name,
        owner_email,
        owner_phone = '',
        rnc = '',
        address = '',
        admin_password,
        branches_count = 1,
        extra_users_count = 0,
        wants_memberships_addon = false,
        addon_branches_count = 0,
        note = '',
      } = req.body || {};

      if (!business_name || !owner_email) {
        return res.status(400).json({ error: 'Nombre de empresa y correo del propietario son obligatorios.' });
      }
      const hasExplicitPassword =
        admin_password !== undefined &&
        admin_password !== null &&
        String(admin_password).trim() !== '';
      if (hasExplicitPassword && String(admin_password).length < 6) {
        return res.status(400).json({ error: 'La contraseña inicial debe tener al menos 6 caracteres.' });
      }
      const effectivePassword = hasExplicitPassword ? String(admin_password) : generateSecureTempPassword();

      const branchesNum = Math.min(50, Math.max(1, parseInt(branches_count, 10) || 1));
      const extraSeatsNum = Math.min(500, Math.max(0, parseInt(extra_users_count, 10) || 0));
      const wantsAddon = Boolean(wants_memberships_addon);
      const addonBranchesNum = wantsAddon ? Math.min(branchesNum, Math.max(1, parseInt(addon_branches_count, 10) || branchesNum)) : 0;

      const cleanBusinessName = String(business_name).trim();
      const cleanEmail = String(owner_email).trim().toLowerCase();
      const cleanOwnerName = String(owner_name || 'Propietario').trim();
      const baseSlug = cleanBusinessName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'empresa';
      const cleanSlug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;

      const conn = await pool.getConnection();
      let tenantId, branchId, userId, subscriptionId;
      try {
        const [existingEmail] = await conn.query('SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [cleanEmail]);
        if (existingEmail.length > 0) {
          return res.status(409).json({ error: 'Ese correo electrónico ya está registrado en la plataforma.' });
        }

        const [planRows] = await conn.query("SELECT * FROM saas_plans WHERE UPPER(code) = 'PRINCIPAL' LIMIT 1");
        const principalPlan = planRows[0] || { id: 3, users_per_branch: 3 };
        const usersPerBranch = Number(principalPlan.users_per_branch) || 3;
        const finalMaxUsers = (branchesNum * usersPerBranch) + extraSeatsNum;
        const finalModules = { ...CANONICAL_PLAN_FEATURES.PRINCIPAL, memberships: false };

        tenantId = crypto.randomUUID();
        branchId = crypto.randomUUID();
        userId = crypto.randomUUID();
        subscriptionId = crypto.randomUUID();
        const passwordHash = await bcrypt.hash(effectivePassword, 12);
        const actorId = String(req.auth?.userId || req.user?.id || 'vendedor');

        await conn.beginTransaction();
        try {
          await conn.query(`
            INSERT INTO tenants (
              id, business_name, slug, email, phone, owner_name, owner_email, owner_phone,
              rnc, address, plan_id, status, licensed_branches, max_branches, extra_user_seats, max_users,
              has_memberships, modules_config, created_by_user_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, false, ?::jsonb, ?)
          `, [
            tenantId, cleanBusinessName, cleanSlug, cleanEmail, owner_phone || '',
            cleanOwnerName, cleanEmail, owner_phone || '',
            rnc || '', address || '', principalPlan.id,
            branchesNum, branchesNum, extraSeatsNum, finalMaxUsers, JSON.stringify(finalModules), actorId
          ]);

          await conn.query(`
            INSERT INTO branches (id, tenant_id, name, address, phone, is_main, is_active)
            VALUES (?, ?, ?, ?, ?, true, true)
          `, [branchId, tenantId, `${cleanBusinessName} - Principal`, address || 'Sucursal Principal', owner_phone || '']);

          await conn.query(`
            INSERT INTO salons (id, name, address, phone, status, tenant_id)
            VALUES (?, ?, ?, ?, 'Active', ?)
          `, [branchId, `${cleanBusinessName} - Principal`, address || 'Sucursal Principal', owner_phone || '', tenantId]);

          await conn.query(`
            INSERT INTO users (id, tenant_id, branch_id, name, nombre, email, password_hash, role, is_active, estado)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'owner', true, 'Activo')
          `, [userId, tenantId, branchId, cleanOwnerName, cleanOwnerName, cleanEmail, passwordHash]);

          const { installPredefinedRolesForTenant } = require('../services/role_templates.service');
          await installPredefinedRolesForTenant(conn, tenantId, { explicitInstall: false });

          const { computeNextPeriodEnd } = require('../services/calendar_billing.utils');
          const subStart = new Date();
          const anchorDay = subStart.getUTCDate();
          const subEnd = computeNextPeriodEnd({ periodStart: subStart, periodicityMode: 'calendar_month', anchorDay });

          await conn.query(`
            INSERT INTO tenant_subscriptions (
              id, tenant_id, saas_plan_id, plan_code, status, billing_cycle, currency,
              periodicity_mode, billing_anchor_day, auto_renew, extra_users_count, started_at, current_period_start, current_period_end
            )
            VALUES (?, ?, ?, 'PRINCIPAL', 'pending', 'monthly', 'DOP', 'calendar_month', ?, TRUE, ?, ?, ?, ?)
          `, [subscriptionId, tenantId, principalPlan.id, anchorDay, extraSeatsNum, subStart.toISOString(), subStart.toISOString(), subEnd.toISOString()]);

          await conn.query(`
            INSERT INTO tenant_subscription_events (
              tenant_id, previous_plan, new_plan, previous_status, new_status, reason, actor_id
            )
            VALUES (?, NULL, 'PRINCIPAL', NULL, 'pending', ?, ?)
          `, [tenantId, 'Alta de empresa desde Portal de Vendedores (pendiente de pago por enlace)', actorId]);

          await conn.commit();
        } catch (txErr) {
          await conn.rollback();
          throw txErr;
        }
      } finally {
        conn.release();
      }

      const linkResult = await saasCheckoutService.createSuperAdminPaymentLink({
        tenantId,
        actorUserId: String(req.auth?.userId || req.user?.id || 'vendedor'),
        branchesCount: branchesNum,
        extraUsersCount: extraSeatsNum,
        wantsMembershipsAddon: wantsAddon,
        addonBranchesCount: addonBranchesNum,
        note: note || `Enlace de pago generado por vendedor (${req.auth?.email || 'vendedor'})`,
      });

      const appOrigin = resolvePublicAppOrigin(req);
      const paymentUrl = linkResult?.paymentPath ? `${appOrigin}${linkResult.paymentPath}` : null;
      const emailResult = await sendTenantWelcomeAndPaymentEmail(pool, {
        businessName: cleanBusinessName,
        ownerName: cleanOwnerName,
        ownerEmail: cleanEmail,
        temporaryPassword: effectivePassword,
        paymentUrl,
        loginUrl: `${appOrigin}/login`,
        orderNumber: linkResult?.order?.order_number || null,
        branchesCount: branchesNum,
        extraUsersCount: extraSeatsNum,
        wantsMembershipsAddon: wantsAddon,
        totalMinor: linkResult?.order?.total_minor || null,
        currency: linkResult?.order?.currency || 'DOP',
        isLinkResendOnly: false,
      });

      res.status(201).json({
        success: true,
        message: 'Empresa creada, contraseña generada y correo de bienvenida procesado.',
        tenant: {
          id: tenantId,
          business_name: cleanBusinessName,
          owner_name: cleanOwnerName,
          owner_email: cleanEmail,
          status: 'pending',
          licensed_branches: branchesNum,
          extra_user_seats: extraSeatsNum,
        },
        generatedPassword: effectivePassword,
        paymentUrl,
        emailSent: Boolean(emailResult.sent),
        emailError: emailResult.error || null,
        ...linkResult,
      });
    } catch (error) {
      console.error('[VENDEDOR CREATE TENANT ERROR]:', error.message);
      res.status(error.statusCode || 500).json({ error: error.message || 'No se pudo crear la empresa.' });
    }
  });

  // POST /api/saas/vendedor/tenants/:tenantId/payment-links - Regenerar enlace de pago para una empresa del vendedor
  router.post('/vendedor/tenants/:tenantId/payment-links', authenticate, requireVendedorOrSuperAdmin, async (req, res) => {
    try {
      const saasCheckoutService = options.saasCheckoutService;
      if (!saasCheckoutService) {
        return res.status(503).json({ error: 'Servicio de checkout SaaS no disponible' });
      }
      const { tenantId } = req.params;
      const actorId = String(req.auth?.userId || req.user?.id || '');
      const isSuperAdmin = Boolean(req.auth?.isSuperAdmin || String(req.auth?.role || '').toLowerCase() === 'superadmin');

      const [tRows] = await pool.query(
        'SELECT id, business_name, owner_name, owner_email, email, licensed_branches, extra_user_seats, has_memberships, created_by_user_id FROM tenants WHERE id::text = ? LIMIT 1',
        [String(tenantId)]
      );
      if (!tRows || tRows.length === 0) {
        return res.status(404).json({ error: 'Empresa no encontrada.' });
      }
      const tenant = tRows[0];
      if (!isSuperAdmin && String(tenant.created_by_user_id || '') !== actorId) {
        return res.status(403).json({ error: 'No tienes permiso para generar enlaces de pago para esta empresa.' });
      }

      const branchesCount = Math.max(1, parseInt(req.body?.branchesCount ?? tenant.licensed_branches, 10) || 1);
      const extraUsersCount = Math.max(0, parseInt(req.body?.extraUsersCount ?? tenant.extra_user_seats, 10) || 0);
      const wantsMembershipsAddon = req.body?.wantsMembershipsAddon !== undefined
        ? Boolean(req.body.wantsMembershipsAddon)
        : Boolean(tenant.has_memberships);
      const addonBranchesCount = wantsMembershipsAddon
        ? Math.min(branchesCount, Math.max(1, parseInt(req.body?.addonBranchesCount, 10) || branchesCount))
        : 0;

      const result = await saasCheckoutService.createSuperAdminPaymentLink({
        tenantId: tenant.id,
        actorUserId: actorId,
        branchesCount,
        extraUsersCount,
        wantsMembershipsAddon,
        addonBranchesCount,
        note: req.body?.note || `Enlace de pago generado por vendedor (${req.auth?.email || 'vendedor'})`,
      });

      const appOrigin = resolvePublicAppOrigin(req);
      const paymentUrl = result?.paymentPath ? `${appOrigin}${result.paymentPath}` : null;
      const recipientEmail = tenant.owner_email || tenant.email || '';
      let emailResult = { sent: false, error: null };
      if (recipientEmail && req.body?.sendEmail !== false) {
        emailResult = await sendTenantWelcomeAndPaymentEmail(pool, {
          businessName: tenant.business_name,
          ownerName: tenant.owner_name || 'Propietario',
          ownerEmail: recipientEmail,
          paymentUrl,
          loginUrl: `${appOrigin}/login`,
          orderNumber: result?.order?.order_number || null,
          branchesCount,
          extraUsersCount,
          wantsMembershipsAddon,
          totalMinor: result?.order?.total_minor || null,
          currency: result?.order?.currency || 'DOP',
          isLinkResendOnly: true,
        });
      }

      res.status(201).json({
        success: true,
        tenantName: tenant.business_name,
        ownerEmail: recipientEmail || null,
        paymentUrl,
        emailSent: Boolean(emailResult.sent),
        emailError: emailResult.error || null,
        ...result,
      });
    } catch (error) {
      console.error('[VENDEDOR PAYMENT LINK ERROR]:', error.message);
      res.status(error.statusCode || 400).json({ error: error.message || 'No se pudo generar el enlace de pago.' });
    }
  });

  return router;
}

module.exports = { createSaasRouter };
