/**
 * Repositorio de Suscripciones SaaS de Tenants
 * Toda consulta tenant-owned incluye obligatoriamente tenant_id.
 */
const { normalizePlanCode, SAAS_PLANS, SUBSCRIPTION_STATUSES } = require('../services/saas_catalog.constants');

class TenantSubscriptionRepository {
  constructor(pool = null) {
    this.pool = pool;
  }

  async findByTenantId(tenantId) {
    if (!tenantId) throw new Error('tenant_id es requerido para consultar la suscripción');

    if (this.pool) {
      const [rows] = await this.pool.query(
        `SELECT ts.*,
                COALESCE(t.licensed_branches, t.max_branches, 1) as licensed_branches,
                COALESCE(t.max_branches, t.licensed_branches, 1) as max_branches,
                COALESCE(t.extra_user_seats, 0) as extra_user_seats,
                COALESCE(t.max_users, 3) as max_users,
                t.plan_id as tenant_plan_id,
                sp.id as resolved_plan_id,
                sp.code as sp_code,
                sp.name as plan_name,
                sp.description as plan_description,
                COALESCE(sp.price_per_branch, sp.price_monthly, sp.price) as plan_price_per_branch,
                COALESCE(sp.price_monthly, sp.price_per_branch, sp.price) as plan_price_monthly,
                sp.extra_user_price as plan_extra_user_price,
                sp.users_per_branch as plan_users_per_branch,
                sp.is_public as plan_is_public
         FROM tenant_subscriptions ts
         LEFT JOIN tenants t ON t.id = ts.tenant_id
         LEFT JOIN saas_plans sp ON (
           (COALESCE(ts.saas_plan_id, t.plan_id) IS NOT NULL AND sp.id = COALESCE(ts.saas_plan_id, t.plan_id))
           OR (COALESCE(ts.saas_plan_id, t.plan_id) IS NULL AND ts.plan_code IS NOT NULL AND UPPER(sp.code) = UPPER(ts.plan_code))
         )
         WHERE ts.tenant_id = ?
         LIMIT 1`,
        [tenantId]
      );
      if (rows && rows.length > 0) {
        return {
          ...rows[0],
          raw_plan_code: rows[0].plan_code,
          assigned_plan_code: rows[0].sp_code || rows[0].plan_code || SAAS_PLANS.PRINCIPAL,
          plan_code: normalizePlanCode(rows[0].plan_code) || (rows[0].saas_plan_id || rows[0].resolved_plan_id ? SAAS_PLANS.PRINCIPAL : null)
        };
      }
      // Fallback de retrocompatibilidad con tabla tenants
      const [tenantRows] = await this.pool.query(
        `SELECT t.id, t.plan_id, t.status,
                COALESCE(t.licensed_branches, t.max_branches, 1) as licensed_branches,
                COALESCE(t.max_branches, t.licensed_branches, 1) as max_branches,
                COALESCE(t.extra_user_seats, 0) as extra_user_seats,
                COALESCE(t.max_users, 3) as max_users,
                sp.id as resolved_plan_id,
                sp.code as sp_code,
                sp.name as plan_name,
                sp.description as plan_description,
                COALESCE(sp.price_per_branch, sp.price_monthly, sp.price) as plan_price_per_branch,
                COALESCE(sp.price_monthly, sp.price_per_branch, sp.price) as plan_price_monthly,
                sp.extra_user_price as plan_extra_user_price,
                sp.users_per_branch as plan_users_per_branch,
                sp.is_public as plan_is_public
         FROM tenants t
         LEFT JOIN saas_plans sp ON sp.id = t.plan_id
         WHERE t.id = ? LIMIT 1`,
        [tenantId]
      );
      if (tenantRows && tenantRows.length > 0) {
        const rawStatus = tenantRows[0].status;
        const normalizedStatus = rawStatus === 'active' ? SUBSCRIPTION_STATUSES.ACTIVE : rawStatus;
        return {
          id: `legacy-${tenantId}`,
          tenant_id: tenantId,
          plan_code: SAAS_PLANS.PRINCIPAL,
          assigned_plan_code: tenantRows[0].sp_code || SAAS_PLANS.PRINCIPAL,
          resolved_plan_id: tenantRows[0].resolved_plan_id ?? tenantRows[0].plan_id ?? null,
          sp_code: tenantRows[0].sp_code || null,
          plan_name: tenantRows[0].plan_name || null,
          plan_description: tenantRows[0].plan_description || null,
          plan_price_per_branch: tenantRows[0].plan_price_per_branch,
          plan_price_monthly: tenantRows[0].plan_price_monthly,
          plan_extra_user_price: tenantRows[0].plan_extra_user_price,
          plan_users_per_branch: tenantRows[0].plan_users_per_branch,
          plan_is_public: tenantRows[0].plan_is_public,
          status: normalizedStatus,
          current_period_start: new Date(),
          current_period_end: null,
          licensed_branches: tenantRows[0].licensed_branches,
          max_branches: tenantRows[0].max_branches,
          extra_user_seats: tenantRows[0].extra_user_seats,
          max_users: tenantRows[0].max_users
        };
      }
      return null;
    }

    return null;
  }

  async upsertSubscription(tenantId, data) {
    if (!tenantId) throw new Error('tenant_id es requerido para upsert de suscripción');
    const planCode = normalizePlanCode(data.plan_code);
    if (!planCode) throw new Error(`Código de plan inválido: ${data.plan_code}`);

    const status = data.status || SUBSCRIPTION_STATUSES.ACTIVE;
    const periodStart = data.current_period_start || new Date();
    const periodEnd = data.current_period_end || null;
    const gracePeriodUntil = data.grace_period_until !== undefined ? data.grace_period_until : null;

    if (this.pool) {
      await this.pool.query(`
        INSERT INTO tenant_subscriptions (tenant_id, plan_code, status, current_period_start, current_period_end, grace_period_until, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, NOW())
        ON CONFLICT (tenant_id) DO UPDATE SET
          plan_code = EXCLUDED.plan_code,
          status = EXCLUDED.status,
          current_period_start = EXCLUDED.current_period_start,
          current_period_end = EXCLUDED.current_period_end,
          grace_period_until = COALESCE(EXCLUDED.grace_period_until, tenant_subscriptions.grace_period_until),
          updated_at = NOW()
      `, [tenantId, planCode, status, periodStart, periodEnd, gracePeriodUntil]);

      // Sincronizar plan_id en tabla tenants hacia el plan canónico correspondiente sin sobreescribir has_memberships
      const [planRows] = await this.pool.query(
        `SELECT id FROM saas_plans WHERE UPPER(code) = UPPER(?) ORDER BY COALESCE(is_active, true) DESC, id ASC LIMIT 1`,
        [planCode]
      );
      const resolvedPlanId = planRows?.[0]?.id || 1;
      await this.pool.query(`
        UPDATE tenants
        SET plan_id = ?,
            updated_at = NOW()
        WHERE id = ?
      `, [resolvedPlanId, tenantId]);
    }

    return {
      tenant_id: tenantId,
      plan_code: planCode,
      status,
      current_period_start: periodStart,
      current_period_end: periodEnd,
      grace_period_until: gracePeriodUntil
    };
  }
}

module.exports = { TenantSubscriptionRepository };

