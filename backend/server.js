const path = require('path');
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '.env') });
}

const fs = require('fs');
const axios = require('axios');
const { pool } = require('./db');
const { createApp } = require('./app');
const { processSubscriptionsInternal } = require('./routes/contracts.routes');
const { syncDistAssetsCache } = require('./utils/static_assets');
const { loadSaasPricingSettingsIntoCache } = require('./services/saas_pricing_settings.service');
const { ensureTenantDgiiTables } = require('./services/tenant_dgii_config.service');

// Instantiate Express application with production database pool
const app = createApp({ pool });
if (process.env.NODE_ENV !== 'test') {
  syncDistAssetsCache(path.join(__dirname, '..', 'dist'));
}

// Setup Database Schema for legacy MySQL (if applicable)
const setupDB = async () => {
  if (pool.isPostgres) {
    console.log(`✅ [DB] PostgreSQL activo en ${process.env.DB_HOST}:${process.env.DB_PORT || '5432'}: Esquema gestionado nativamente.`);
    await loadSaasPricingSettingsIntoCache(pool).catch((err) => {
      console.warn('⚠️ [PRICING] No se pudo precargar saas_pricing_settings:', err.message);
    });
    await ensureTenantDgiiTables(pool).catch((err) => {
      console.warn('⚠️ [DGII MULTI-TENANT] No se pudo inicializar tenant_dgii_configs:', err.message);
    });
    return;
  }
};
setupDB();

// CardNet Configuration for background scheduler
const CARDNET_CONFIG = {
  MERCHANT_NUMBER: process.env.CARDNET_MERCHANT_NUMBER,
  TERMINAL_ID: process.env.CARDNET_TERMINAL_ID,
  BASE_URL: process.env.CARDNET_BASE_URL,
  PUBLIC_KEY: process.env.CARDNET_PUBLIC_KEY,
  PRIVATE_KEY: process.env.CARDNET_PRIVATE_KEY,
  ENV: process.env.CARDNET_ENV,
  TIMEOUT: parseInt(process.env.CARDNET_TIMEOUT) || 30000
};

const getCardNetAuthHeaders = () => ({
  'Content-Type': 'application/json',
  'Authorization': `Basic ${CARDNET_CONFIG.PRIVATE_KEY}`
});

// REMOVED (JOB-001 / JOB-002): startInternalScheduler with setInterval and SPAWX hostname checks abolished.
// Background billing jobs must run through standalone workers (backend/workers/billing.worker.cjs).

// === SEO Engine & Pre-rendering Fallback for React Router ===
function getSeoContentForPath(reqPath, host = '') {
  const normalizedPath = String(reqPath || '/').replace(/\/+$/, '') || '/';
  const isStagingHost = String(host || '').toLowerCase().startsWith('staging.');
  const baseUrl = 'https://etereasapp.com';

  const publicRoutes = {
    '/': {
      title: 'Etereas — Software de Gestión Empresarial, POS, Nómina y Asistencia Facial en RD',
      description: 'Etereas es la plataforma SaaS todo en uno para empresas en República Dominicana: facturación POS y comprobantes DGII, nómina automática, ponche con reconocimiento facial, inventario y CRM.',
      canonical: `${baseUrl}/`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    },
    '/contacto': {
      title: 'Contacto y Demostración | Etereas',
      description: 'Solicita una demostración o ponte en contacto con el equipo de Etereas para implementar el Plan Principal y el módulo de Membresías B2C en tu empresa.',
      canonical: `${baseUrl}/contacto`,
      robots: 'index, follow'
    },
    '/terminos-y-condiciones': {
      title: 'Términos y Condiciones | Etereas',
      description: 'Términos y condiciones de uso de la plataforma SaaS multi-tenant Etereas.',
      canonical: `${baseUrl}/terminos-y-condiciones`,
      robots: 'noindex, nofollow'
    },
    '/politica-de-privacidad': {
      title: 'Política de Privacidad | Etereas',
      description: 'Política de privacidad y tratamiento de datos en la plataforma SaaS multi-tenant Etereas.',
      canonical: `${baseUrl}/politica-de-privacidad`,
      robots: 'noindex, nofollow'
    },
    '/cancelacion-y-reembolsos': {
      title: 'Política de Cancelación y Reembolsos | Etereas',
      description: 'Condiciones de suscripción, cancelación y reembolsos para la plataforma SaaS Etereas.',
      canonical: `${baseUrl}/cancelacion-y-reembolsos`,
      robots: 'noindex, nofollow'
    }
  };

  const matched = publicRoutes[normalizedPath];
  if (matched) {
    return {
      ...matched,
      robots: isStagingHost ? 'noindex, nofollow, noarchive' : matched.robots
    };
  }

  const isLogin = normalizedPath === '/login';
  const isRegister = normalizedPath === '/registro';
  return {
    title: isLogin
      ? 'Iniciar Sesión | Etereas'
      : (isRegister ? 'Crear Cuenta | Etereas' : 'Etereas — Plataforma de Gestión Empresarial'),
    description: isLogin
      ? 'Inicia sesión en tu espacio de trabajo Etereas.'
      : 'Plataforma SaaS de gestión empresarial, POS, nómina y control de asistencia facial.',
    canonical: `${baseUrl}/`,
    robots: isStagingHost ? 'noindex, nofollow, noarchive' : 'noindex, nofollow'
  };
}

// API 404 JSON fallback - never serve SPA HTML for /api/* routes
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint de API no encontrado',
    code: 'API_ROUTE_NOT_FOUND'
  });
});

// SPA Fallback for React Router - MUST BE AFTER ALL API ROUTES
app.get(/.*/, (req, res) => {
  if (req.path.includes('.') || req.path.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(404).send('Not Found');
  }

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
  fs.readFile(indexPath, 'utf8', (err, html) => {
    if (err) {
      return res.sendFile(indexPath);
    }

    try {
      const seo = getSeoContentForPath(req.path, req.get('host'));
      let modifiedHtml = html;
      modifiedHtml = modifiedHtml.replace(/<title>[\s\S]*?<\/title>/i, `<title>${seo.title}</title>`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bname="description"[^>]*>/i, `<meta name="description" content="${seo.description}" />`);
      modifiedHtml = modifiedHtml.replace(/<link\b[^>]*\bid="canonical-link"[^>]*>/i, `<link id="canonical-link" rel="canonical" href="${seo.canonical}" />`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bid="robots-meta"[^>]*>/i, `<meta id="robots-meta" name="robots" content="${seo.robots}" />`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bid="og-url"[^>]*>/i, `<meta property="og:url" id="og-url" content="${seo.canonical}" />`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bid="og-title"[^>]*>/i, `<meta property="og:title" id="og-title" content="${seo.title}" />`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bid="og-description"[^>]*>/i, `<meta property="og:description" id="og-description" content="${seo.description}" />`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bid="twitter-url"[^>]*>/i, `<meta name="twitter:url" id="twitter-url" content="${seo.canonical}" />`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bid="twitter-title"[^>]*>/i, `<meta name="twitter:title" id="twitter-title" content="${seo.title}" />`);
      modifiedHtml = modifiedHtml.replace(/<meta\b[^>]*\bid="twitter-description"[^>]*>/i, `<meta name="twitter:description" id="twitter-description" content="${seo.description}" />`);
      res.send(modifiedHtml);
    } catch (seoErr) {
      console.error('[SEO INJECTION ERROR]:', seoErr.message);
      res.send(html);
    }
  });
});

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION PREVENTED]:', err.message);
  app.locals?.errorAlertService?.reportError({
    source: 'backend',
    type: 'uncaught_exception',
    message: err?.message || String(err),
    stack: err?.stack || '',
    path: 'process:uncaughtException',
  }).catch(() => { });
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[UNHANDLED REJECTION PREVENTED]:', reason);
  app.locals?.errorAlertService?.reportError({
    source: 'backend',
    type: 'unhandled_rejection',
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? (reason.stack || '') : '',
    path: 'process:unhandledRejection',
  }).catch(() => { });
});

const { GracefulShutdownCoordinator } = require('./utils/graceful_shutdown.coordinator.cjs');

const PORT = process.env.PORT || 5005;
let serverInstance = null;
const shutdownCoordinator = new GracefulShutdownCoordinator();

// Register graceful shutdown middleware
app.use(shutdownCoordinator.createMiddleware());

const isMainOrLauncher = require.main === module ||
  (require.main && (
    require.main.filename === path.resolve(__dirname, 'server.js') ||
    require.main.filename === path.resolve(__dirname, '..', 'server.js')
  )) ||
  (process.argv[1] && (
    process.argv[1].endsWith('server.js') ||
    process.argv[1].endsWith('server.cjs')
  ));

if (isMainOrLauncher) {
  serverInstance = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Salon Pro SaaS API Server running securely on http://127.0.0.1:${PORT}`);
    // Explicit server timeouts (REM-P2-07)
    serverInstance.headersTimeout = parseInt(process.env.HTTP_HEADERS_TIMEOUT_MS || '65000', 10);
    serverInstance.requestTimeout = parseInt(process.env.HTTP_REQUEST_TIMEOUT_MS || '30000', 10);
    serverInstance.keepAliveTimeout = parseInt(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS || '61000', 10);

    shutdownCoordinator.registerServer(serverInstance);
    shutdownCoordinator.attachProcessSignals();
  });
}

module.exports = {
  app,
  get server() { return serverInstance; },
  shutdownCoordinator
};
