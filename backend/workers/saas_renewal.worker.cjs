#!/usr/bin/env node
'use strict';

/**
 * Worker de Renovación Automática y Suspensión por Pago Declinado (Etereas SaaS)
 * Ejecuta ConsolidatedRenewalService.processDueRenewals() para suscripciones vencidas (cada 30 días):
 * - Si CardNet aprueba el cobro con la tarjeta registrada: renueva 30 días y mantiene/reactiva la cuenta.
 * - Si CardNet declina el cobro: suspende inmediatamente la cuenta (tenants.status = 'suspended'),
 *   programa reintentos automáticos según política y notifica por correo al propietario.
 */

const path = require('path');
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
}

const { pool } = require('../db');
const { ConsolidatedRenewalService } = require('../services/consolidated_renewal.service');
const { CardNetTokenizationProvider } = require('../services/cardnet_tokenization.provider');
const { CardNetGatewayAdapter } = require('../services/cardnet_gateway.adapter');
const { SaasFxRateService } = require('../services/saas_fx_rate.service');
const { resolveTransporterForTenant } = require('../services/platform_email.service');

function createOwnerEmailNotifier(dbPool) {
  return {
    async notify({ tenantId, eventType, payload }) {
      try {
        const [tRows] = await dbPool.query(
          `SELECT t.business_name, u.email, COALESCE(u.nombre, u.name) AS owner_name
           FROM tenants t
           LEFT JOIN users u ON u.tenant_id = t.id AND LOWER(u.role) IN ('owner', 'propietario', 'admin', 'administrador')
           WHERE t.id = ?
           ORDER BY CASE WHEN LOWER(u.role) IN ('owner', 'propietario') THEN 0 ELSE 1 END, u.created_at ASC
           LIMIT 1`,
          [tenantId]
        );
        const target = tRows?.[0];
        if (!target?.email) return;

        const { transporter, fromAddress } = await resolveTransporterForTenant(dbPool, null, 'Etereas');
        if (!transporter) return;

        const businessName = target.business_name || 'tu empresa';
        const loginUrl = 'https://etereasapp.com/login';

        if (eventType === 'RENEWAL_RETRY_SCHEDULED' || eventType === 'RENEWAL_FAILED_FINAL') {
          await transporter.sendMail({
            from: fromAddress,
            to: target.email,
            subject: `⚠️ Acción requerida: Cuenta suspendida por pago declinado — ${businessName}`,
            html: `
              <div style="font-family:Inter,Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;color:#0f172a;">
                <h2 style="margin:0 0 12px;color:#b91c1c;">No pudimos procesar tu renovación automática</h2>
                <p>Hola ${target.owner_name || ''},</p>
                <p>El cobro automático de la suscripción de <strong>${businessName}</strong> en <strong>Etereas</strong> fue rechazado por tu banco/tarjeta (código: <strong>${payload?.responseCode || 'DECLINED'}</strong>).</p>
                <p>Por política de facturación, el acceso operativo del equipo ha sido <strong>suspendido temporalmente</strong> hasta regularizar el pago. Como administrador, puedes iniciar sesión para actualizar tu tarjeta o completar el pago de inmediato y reactivar tu cuenta al instante:</p>
                <p style="margin:24px 0;">
                  <a href="${loginUrl}?email=${encodeURIComponent(target.email)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;">Iniciar Sesión y Regularizar Pago →</a>
                </p>
                <p style="font-size:12px;color:#64748b;">Si ya actualizaste tu tarjeta, el sistema también realizará reintentos automáticos según las reglas del procesador.</p>
              </div>
            `,
          });
        } else if (eventType === 'RENEWAL_PAID_RECEIPT') {
          await transporter.sendMail({
            from: fromAddress,
            to: target.email,
            subject: `✅ Renovación confirmada — ${businessName} (Etereas)`,
            html: `
              <div style="font-family:Inter,Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;color:#0f172a;">
                <h2 style="margin:0 0 12px;color:#047857;">Tu suscripción en Etereas ha sido renovada</h2>
                <p>Hola ${target.owner_name || ''},</p>
                <p>Confirmamos el cobro exitoso de la renovación mensual de <strong>${businessName}</strong> (Factura <strong>${payload?.invoiceNumber || ''}</strong>).</p>
                <p>Tu cuenta permanece <strong>activa</strong> por un nuevo ciclo de 30 días.</p>
              </div>
            `,
          });
        }
      } catch (err) {
        console.warn('[SAAS RENEWAL NOTIFIER WARN]:', err.message);
      }
    },
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Math.max(1, Number(limitArg.split('=')[1]) || 50) : 50;

  if (dryRun) {
    console.log('[SAAS RENEWAL WORKER] Dry-run check OK. DB Postgres:', Boolean(pool.isPostgres));
    await pool.end().catch(() => {});
    process.exit(0);
  }

  const cardnetProvider = new CardNetTokenizationProvider();
  const gatewayPort = new CardNetGatewayAdapter({ tokenizationProvider: cardnetProvider });
  const fxRateService = new SaasFxRateService({ pool });
  const notifier = createOwnerEmailNotifier(pool);

  const renewalService = new ConsolidatedRenewalService({
    pool,
    gatewayPort,
    fxRateService,
    notifier,
    workerEnabled: true,
  });

  const startedAt = new Date().toISOString();
  console.log(`[SAAS RENEWAL WORKER] Iniciando barrido de renovaciones (${startedAt}, limit=${limit})...`);

  const summary = await renewalService.processDueRenewals({ limit, workerId: `saas_renewal_${process.pid}` });
  console.log('[SAAS RENEWAL WORKER] Resultado:', JSON.stringify(summary));

  await pool.end().catch(() => {});
  process.exit(0);
}

main().catch(async (err) => {
  console.error('[SAAS RENEWAL WORKER ERROR]:', err);
  await pool.end().catch(() => {});
  process.exit(1);
});
