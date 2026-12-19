import React, { useState, useEffect, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, Users, Calendar, LogOut, Menu, X, CreditCard,
  FileSignature, PieChart, Bell, Settings, User, TrendingUp, Mail, Gift, Search, MapPin,
  Sparkles, Star, UserPlus, Clock, Phone, Percent, Receipt, Wallet, BadgePercent,
  Landmark, ChevronDown, ChevronRight, FileSpreadsheet, ArrowDownLeft, Shield, DollarSign, History,
  Crown, ShoppingCart, UserCheck, Key, BarChart2, BarChart3, Banknote, ArrowDownCircle,
  Building2, Package, Palette, LifeBuoy
} from 'lucide-react';

import { AuthProvider, useAuth } from './context/AuthContext';
import { EntitlementsProvider, useEntitlements } from './context/EntitlementsContext';
import { TenantBrandingProvider, useTenantBranding } from './context/TenantBrandingContext';
import { LanguageProvider, useTranslation } from './context/LanguageContext';
import { NotificationProvider, useNotification } from './context/NotificationContext';
import { hasUiPermission } from './utils/rbacCatalog';
import ErrorBoundary from './components/common/ErrorBoundary';
import ReportIssueModal from './components/common/ReportIssueModal';
import ChangePasswordModal from './components/common/ChangePasswordModal';
import FeatureForbiddenGate from './components/common/FeatureForbiddenGate';
import NotFoundPage from './components/common/NotFoundPage';

// Core Eager Pages & Components (High-frequency entry routes)
import Login from './pages/Login';
import Dashboard from './components/admin/Dashboard';
import VisitRecorder from './components/visits/VisitRecorder';
import ReceptionMotivationalModal from './components/common/ReceptionMotivationalModal';
import ReceptionDashboard from './components/reception/ReceptionDashboard';
import GiftCardValidator from './components/admin/GiftCardValidator';

// Code-Split Lazy Modules (Reduced initial bundle size)
const ClientDashboard = lazyWithRetry(() => import('./components/clients/ClientDashboard'), 'ClientDashboard');
const ClientRegistration = lazyWithRetry(() => import('./components/clients/ClientRegistration'), 'ClientRegistration');
const InvoiceHistory = lazyWithRetry(() => import('./components/admin/InvoiceHistory'), 'InvoiceHistory');
const CashRegistersModule = lazyWithRetry(() => import('./components/admin/CashRegistersModule'), 'CashRegistersModule');
const EmployeeDiscountsModule = lazyWithRetry(() => import('./components/admin/EmployeeDiscountsModule'), 'EmployeeDiscountsModule');
const SatisfactionSurvey = lazyWithRetry(() => import('./components/surveys/SatisfactionSurvey'), 'SatisfactionSurvey');
const GiftCertificates = lazyWithRetry(() => import('./components/surveys/GiftCertificates'), 'GiftCertificates');
const ClientServices = lazyWithRetry(() => import('./components/clients/ClientServices'), 'ClientServices');
const ActivateAccount = lazyWithRetry(() => import('./pages/ActivateAccount'), 'ActivateAccount');
const ResetPassword = lazyWithRetry(() => import('./pages/ResetPassword'), 'ResetPassword');
const CardNetTest = lazyWithRetry(() => import('./pages/CardNetTest'), 'CardNetTest');
const DigitalContract = lazyWithRetry(() => import('./components/contracts/DigitalContract'), 'DigitalContract');
const ServiceManagement = lazyWithRetry(() => import('./components/services/ServiceManagement'), 'ServiceManagement');
const InventoryModule = lazyWithRetry(() => import('./components/inventory/InventoryModule'), 'InventoryModule');
const SaasBillingModule = lazyWithRetry(() => import('./components/saas/SaasBillingModule'), 'SaasBillingModule');
const SaasCheckoutReturnPage = lazyWithRetry(() => import('./pages/SaasCheckoutReturnPage'), 'SaasCheckoutReturnPage');
const SaasPaymentLinkPage = lazyWithRetry(() => import('./pages/SaasPaymentLinkPage'), 'SaasPaymentLinkPage');
const VendedorDashboard = lazyWithRetry(() => import('./pages/VendedorDashboard'), 'VendedorDashboard');
const CommissionManagement = lazyWithRetry(() => import('./components/commissions/CommissionManagement'), 'CommissionManagement');
const Payments = lazyWithRetry(() => import('./components/admin/Payments'), 'Payments');
const PlansModule = lazyWithRetry(() => import('./components/admin/PlansModule'), 'PlansModule');
const ClientProfile = lazyWithRetry(() => import('./components/clients/ClientProfile'), 'ClientProfile');
const MarketingModule = lazyWithRetry(() => import('./components/admin/MarketingModule'), 'MarketingModule');
const AnalyticsContainer = lazyWithRetry(() => import('./components/admin/AnalyticsContainer'), 'AnalyticsContainer');
const StaffModule = lazyWithRetry(() => import('./components/admin/StaffModule'), 'StaffModule');
const SalonsModule = lazyWithRetry(() => import('./components/admin/SalonsModule'), 'SalonsModule');
const SettingsModule = lazyWithRetry(() => import('./components/admin/SettingsModule'), 'SettingsModule');
const AdminGiftCards = lazyWithRetry(() => import('./components/admin/AdminGiftCards'), 'AdminGiftCards');
const AdminSurveys = lazyWithRetry(() => import('./components/surveys/AdminSurveys'), 'AdminSurveys');
const AttendanceKiosk = lazyWithRetry(() => import('./pages/AttendanceKiosk'), 'AttendanceKiosk');
const AttendanceLogs = lazyWithRetry(() => import('./components/admin/AttendanceLogs'), 'AttendanceLogs');
const DgiiSequencesModule = lazyWithRetry(() => import('./components/admin/DgiiSequencesModule'), 'DgiiSequencesModule');
const CreditNotesModule = lazyWithRetry(() => import('./components/admin/CreditNotesModule'), 'CreditNotesModule');
const Reporte607Module = lazyWithRetry(() => import('./components/admin/Reporte607Module'), 'Reporte607Module');
const Reporte606Module = lazyWithRetry(() => import('./components/admin/Reporte606Module'), 'Reporte606Module');
const ReporteIT1Module = lazyWithRetry(() => import('./components/admin/ReporteIT1Module'), 'ReporteIT1Module');
const ExpensesModule = lazyWithRetry(() => import('./components/admin/ExpensesModule'), 'ExpensesModule');
const PayrollModule = lazyWithRetry(() => import('./components/payroll/PayrollModule'), 'PayrollModule');
const SecurityModule = lazyWithRetry(() => import('./components/admin/SecurityModule'), 'SecurityModule');
const TenantCustomizationModule = lazyWithRetry(() => import('./components/admin/TenantCustomizationModule'), 'TenantCustomizationModule');
const SuperAdminDashboard = lazyWithRetry(() => import('./components/admin/SuperAdminDashboard'), 'SuperAdminDashboard');

import './index.css';
import Landing from './pages/Landing';
import { PublicHeader, PublicFooter } from './components/common/PublicLayout';
const PlanBelleza = lazyWithRetry(() => import('./pages/PlanBelleza'), 'PlanBelleza');
const ComoFunciona = lazyWithRetry(() => import('./pages/ComoFunciona'), 'ComoFunciona');
const Beneficios = lazyWithRetry(() => import('./pages/Beneficios'), 'Beneficios');
const Salones = lazyWithRetry(() => import('./pages/Salones'), 'Salones');
const SalonDetalle = lazyWithRetry(() => import('./pages/SalonDetalle'), 'SalonDetalle');
const PreguntasFrecuentes = lazyWithRetry(() => import('./pages/PreguntasFrecuentes'), 'PreguntasFrecuentes');
const Contacto = lazyWithRetry(() => import('./pages/Contacto'), 'Contacto');
const Legal = lazyWithRetry(() => import('./pages/Legal'), 'Legal');

const WorkspaceSkeleton = () => (
  <div style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div className="skeleton-shimmer" style={{ width: '240px', height: '32px', borderRadius: '10px' }} />
      <div className="skeleton-shimmer" style={{ width: '140px', height: '36px', borderRadius: '10px' }} />
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem' }}>
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="skeleton-shimmer" style={{ height: '132px', borderRadius: '16px' }} />
      ))}
    </div>
    <div className="skeleton-shimmer" style={{ height: '360px', borderRadius: '16px' }} />
  </div>
);

const SidebarLink = ({ to, icon: Icon, label, active, onClick }) => (
  <Link to={to} onClick={onClick} className={`nav-link ${active ? 'active' : ''}`}>
    <Icon size={18} strokeWidth={active ? 2.5 : 2} />
    <span>{label}</span>
  </Link>
);

const AppContent = () => {
  const { user, logout } = useAuth();
  const { branding } = useTenantBranding();
  const { lang, changeLanguage, t } = useTranslation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isGiftCardModalOpen, setIsGiftCardModalOpen] = useState(false);
  const [isMotivationalModalOpen, setIsMotivationalModalOpen] = useState(false);
  const [isSalesOpen, setIsSalesOpen] = useState(false);
  const [isSubscriptionsOpen, setIsSubscriptionsOpen] = useState(false);
  const [isTeamOpen, setIsTeamOpen] = useState(false);
  const [isAdministrationOpen, setIsAdministrationOpen] = useState(false);
  const [isAccountingOpen, setIsAccountingOpen] = useState(false);
  const [isBiOpen, setIsBiOpen] = useState(false);
  const [isPayrollOpen, setIsPayrollOpen] = useState(false);
  const [isReportIssueOpen, setIsReportIssueOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isDuplicateUserTab, setIsDuplicateUserTab] = useState(false);
  const userTabIdRef = React.useRef(`utab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (user) {
      document.title = 'Etereas — Panel de Gestión';
      const robotsMeta = document.getElementById('robots-meta') || document.querySelector('meta[name="robots"]');
      if (robotsMeta) robotsMeta.setAttribute('content', 'noindex, nofollow');
    }
  }, [user, location.pathname]);

  // Bloqueo de pestañas simultáneas para cualquier usuario autenticado (igual que Kiosco)
  const isKioskOnlyForLock =
    String(user?.role || user?.rol || '').trim().toLowerCase() === 'kiosco_asistencia' ||
    Boolean(user?.kioskOnly);
  useEffect(() => {
    if (!user?.id || isKioskOnlyForLock || location.pathname === '/asistencia') {
      setIsDuplicateUserTab(false);
      return undefined;
    }

    const LOCK_KEY = `etereas_user_single_tab_lock_${user.id}`;
    const CHANNEL_NAME = `etereas_user_single_tab_channel_${user.id}`;
    const tabId = userTabIdRef.current;
    let blocked = false;

    const checkAndClaimTabLock = () => {
      try {
        const raw = localStorage.getItem(LOCK_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.tabId !== tabId && Date.now() - Number(parsed.ts || 0) < 8000) {
            blocked = true;
            setIsDuplicateUserTab(true);
            return false;
          }
        }
        localStorage.setItem(LOCK_KEY, JSON.stringify({ tabId, ts: Date.now() }));
        blocked = false;
        setIsDuplicateUserTab(false);
        return true;
      } catch {
        return true;
      }
    };

    const claimed = checkAndClaimTabLock();
    let bc = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(CHANNEL_NAME);
        bc.onmessage = (ev) => {
          if (ev?.data?.type === 'PING_USER_TAB' && !blocked && ev.data.tabId !== tabId) {
            bc.postMessage({ type: 'USER_TAB_ALREADY_OPEN', ownerTabId: tabId });
          } else if (ev?.data?.type === 'USER_TAB_ALREADY_OPEN' && ev.data.ownerTabId !== tabId && blocked) {
            setIsDuplicateUserTab(true);
          }
        };
        if (!claimed) {
          bc.postMessage({ type: 'PING_USER_TAB', tabId });
        }
      }
    } catch {
      // BroadcastChannel optional
    }

    const lockInterval = setInterval(() => {
      if (!blocked) {
        try {
          localStorage.setItem(LOCK_KEY, JSON.stringify({ tabId, ts: Date.now() }));
        } catch { }
      }
    }, 3000);

    const releaseTabLock = () => {
      if (!blocked) {
        try {
          const raw = localStorage.getItem(LOCK_KEY);
          const parsed = raw ? JSON.parse(raw) : null;
          if (!parsed || parsed.tabId === tabId) {
            localStorage.removeItem(LOCK_KEY);
          }
        } catch { }
      }
    };

    window.addEventListener('beforeunload', releaseTabLock);
    window.addEventListener('pagehide', releaseTabLock);

    return () => {
      clearInterval(lockInterval);
      window.removeEventListener('beforeunload', releaseTabLock);
      window.removeEventListener('pagehide', releaseTabLock);
      releaseTabLock();
      if (bc) {
        try { bc.close(); } catch { }
      }
    };
  }, [user?.id, isKioskOnlyForLock, location.pathname]);

  const isClientsActive = location.pathname.startsWith('/lista-clientes') || location.pathname.startsWith('/registro-cliente') || location.pathname.startsWith('/clientes');
  const isSalesActive = location.pathname.startsWith('/visitas') || location.pathname.startsWith('/cajas') || location.pathname.startsWith('/facturas') || location.pathname.startsWith('/servicios') || location.pathname.startsWith('/marketing') || location.pathname.startsWith('/inventario') || location.pathname.startsWith('/inventory') || isClientsActive;
  const isSubscriptionsActive = location.pathname.startsWith('/contratos') || location.pathname.startsWith('/pagos') || location.pathname.startsWith('/encuesta') || location.pathname.startsWith('/planes') || location.pathname.startsWith('/regalos');
  const isTeamActive = location.pathname.startsWith('/equipo') || location.pathname.startsWith('/admin/asistencia');
  const isAdministrationActive = location.pathname.startsWith('/seguridad') || location.pathname.startsWith('/configuracion') || location.pathname.startsWith('/sucursales') || location.pathname.startsWith('/personalizacion');
  const isAccountingActive = location.pathname.startsWith('/secuencias-dgii') || location.pathname.startsWith('/contabilidad') || location.pathname.startsWith('/notas-credito') || location.pathname.startsWith('/reporte-607') || location.pathname.startsWith('/reporte-606') || location.pathname.startsWith('/itbis-it1') || location.pathname.startsWith('/egresos');
  const isBiActive = location.pathname.startsWith('/analitica');
  const isPayrollActive = location.pathname.startsWith('/nomina') || location.pathname.startsWith('/comisiones') || location.pathname.startsWith('/descuentos-empleados');

  const isSuperAdmin = user?.role?.toLowerCase() === 'superadmin' || user?.role_name?.toLowerCase()?.includes('superadmin');
  const isOwner = !isSuperAdmin && (user?.role?.toLowerCase() === 'owner' || user?.role?.toLowerCase() === 'propietario');
  const isAdmin = !isSuperAdmin && (isOwner || (!user?.role_id && (user?.role?.toLowerCase() === 'admin' || user?.role?.toLowerCase() === 'administrador')));
  const isClient = user?.role?.toLowerCase() === 'client' || user?.role?.toLowerCase() === 'cliente';
  const isAccountant = !user?.role_id && (user?.role?.toLowerCase() === 'contador' || user?.role_name?.toLowerCase() === 'contador');
  const canAccessAccounting = !isSuperAdmin && !isClient && (isAdmin || isAccountant || hasUiPermission(
    user,
    'accounting.view',
    'accounting.expenses.manage',
    'accounting.expenses.pay',
    'accounting.expenses.void',
    'accounting.purchases_606.manage',
    'accounting.credit_notes.manage',
    'accounting.sequences.manage',
    'accounting.it1.manage',
    'accounting.export'
  ));
  const canViewSecurity = isAdmin || hasUiPermission(user, 'security.view', 'security.manage', 'manage_security');
  const canViewPayroll = isAdmin || hasUiPermission(user, 'payroll.view', 'payroll.generate', 'payroll.approve', 'payroll.pay', 'manage_payroll', 'staff.view', 'commissions.view');
  const canViewAnalytics = isAdmin || hasUiPermission(user, 'analytics.view', 'analytics.export', 'view_analytics');

  // Dynamic Entitlements State from SaaS Engine
  const { hasMembershipsAddon, membershipsAddon, isSuspended, hasFeature } = useEntitlements();

  // Plan Principal único + Add-on independiente Suscripciones/Membresías B2C
  const hasProPlan = Boolean(!isSuperAdmin && !isSuspended && (hasMembershipsAddon || hasFeature('memberships')));

  // Clientes/CRM está incluido en el Plan Principal (feature canónico `clients`). Se bloquea solo si la suscripción está suspendida.
  const hasClients = Boolean(!isSuperAdmin && !isSuspended && (hasFeature('clients') || hasProPlan));
  const canCreateClients = isAdmin || hasUiPermission(user, 'clients.create', 'clients.edit');
  const canViewClients = isAdmin || hasUiPermission(user, 'clients.view', 'clients.create', 'clients.edit');
  const hasNonClientSalesAccess = Boolean(
    isAdmin ||
    hasUiPermission(
      user,
      'pos.visits.view', 'pos.visits.create',
      'pos.cash_registers.view', 'pos.cash_registers.manage',
      'pos.discounts.apply',
      'pos.invoices.view', 'pos.invoices.void',
      'services.view', 'services.manage',
      'inventory.view', 'inventory.manage',
      'marketing.view', 'marketing.manage'
    )
  );
  const isClientOnlyProfile = Boolean(
    !isSuperAdmin &&
    !isAdmin &&
    !isClient &&
    !isAccountant &&
    (
      user?.role_template_key === 'client_registrar' ||
      (canViewClients && !hasNonClientSalesAccess && !canViewAnalytics && !canAccessAccounting && !canViewPayroll && !canViewSecurity)
    )
  );
  const isReceptionProfile = Boolean(
    !isAdmin &&
    !isClient &&
    !isAccountant &&
    (
      isClientOnlyProfile ||
      user?.role?.toLowerCase()?.includes('recep') ||
      user?.role_name?.toLowerCase()?.includes('recep') ||
      user?.role?.toLowerCase() === 'cajero' ||
      user?.role_name?.toLowerCase() === 'cajero' ||
      user?.role?.toLowerCase() === 'staff' ||
      (user?.permissions && (user.permissions.process_payments || user.permissions.record_visits) && !user?.permissions?.view_analytics)
    )
  );

  const isDashboard = location.pathname === '/' && Boolean(user) && !isClient;

  const publicIndexablePaths = [
    '/', '/plan-de-belleza', '/como-funciona', '/beneficios',
    '/salones', '/preguntas-frecuentes', '/contacto',
    '/terminos-y-condiciones', '/politica-de-privacidad',
    '/cancelacion-y-reembolsos', '/regalar'
  ];

  const isPublicRoute = publicIndexablePaths.some(p => location.pathname === p || (p === '/salones' && location.pathname.startsWith('/salones/'))) ||
    location.pathname === '/login' || location.pathname === '/registro' || location.pathname === '/encuesta' || location.pathname === '/activar' || location.pathname === '/asistencia' || location.pathname === '/restablecer-contrasena';

  const handleLogout = () => {
    logout();
    setIsMobileMenuOpen(false);
    window.location.href = '/';
  };

  const toggleMobileMenu = () => setIsMobileMenuOpen(!isMobileMenuOpen);
  const closeMobileMenu = () => setIsMobileMenuOpen(false);

  // Auto-scroll to top and manage SEO robots on route change
  useEffect(() => {
    window.scrollTo(0, 0);

    const robotsMeta = document.getElementById('robots-meta');
    if (robotsMeta) {
      const isIndexable = publicIndexablePaths.some(p => location.pathname === p || (p === '/salones' && location.pathname.startsWith('/salones/')));
      robotsMeta.setAttribute('content', isIndexable ? 'index, follow' : 'noindex, nofollow');
    }
  }, [location.pathname, user]);

  // Inactividad de 30 minutos (1,800,000 ms) en el Dashboard para mostrar frases motivacionales
  useEffect(() => {
    if (!isDashboard) {
      setIsMotivationalModalOpen(false);
      return;
    }

    const INACTIVITY_LIMIT_MS = 30 * 60 * 1000; // 30 minutos
    let inactivityTimer;

    const resetTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        setIsMotivationalModalOpen(true);
      }, INACTIVITY_LIMIT_MS);
    };

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    const handleActivity = () => {
      resetTimer();
    };

    activityEvents.forEach(evt => window.addEventListener(evt, handleActivity, { passive: true }));
    resetTimer();

    return () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      activityEvents.forEach(evt => window.removeEventListener(evt, handleActivity));
    };
  }, [isDashboard]);  // Expandir automáticamente el submenú de Ventas si estamos en una ruta de ventas
  useEffect(() => {
    if (isSalesActive) {
      setIsSalesOpen(true);
    }
  }, [isSalesActive]);

  // Expandir automáticamente el submenú de Suscripciones si estamos en una ruta de suscripciones
  useEffect(() => {
    if (isSubscriptionsActive) {
      setIsSubscriptionsOpen(true);
    }
  }, [isSubscriptionsActive]);

  // Expandir automáticamente el submenú de Equipo si estamos en una ruta de equipo
  useEffect(() => {
    if (isTeamActive) {
      setIsTeamOpen(true);
    }
  }, [isTeamActive]);

  // Expandir automáticamente el submenú de Administración si estamos en una ruta de administración
  useEffect(() => {
    if (isAdministrationActive) {
      setIsAdministrationOpen(true);
    }
  }, [isAdministrationActive]);

  // Expandir automáticamente el submenú de Contabilidad si estamos en una ruta contable o si el usuario es Contador
  useEffect(() => {
    if (isAccountingActive || isAccountant) {
      setIsAccountingOpen(true);
    }
  }, [isAccountingActive, isAccountant]);

  // Expandir automáticamente el submenú de Inteligencia de Negocios si estamos en una ruta de analítica
  useEffect(() => {
    if (isBiActive) {
      setIsBiOpen(true);
    }
  }, [isBiActive]);

  // Expandir automáticamente el submenú de Nómina si estamos en una ruta de nómina
  useEffect(() => {
    if (isPayrollActive) {
      setIsPayrollOpen(true);
    }
  }, [isPayrollActive]);

  if (!user) {
    if (location.pathname === '/asistencia') {
      return (
        <Suspense fallback={<WorkspaceSkeleton />}>
          <Routes>
            <Route path="/asistencia" element={<AttendanceKiosk />} />
          </Routes>
        </Suspense>
      );
    }

    if (location.pathname.startsWith('/pago-saas/') || location.pathname === '/saas-checkout/retorno') {
      return (
        <Suspense fallback={<WorkspaceSkeleton />}>
          <Routes>
            <Route path="/pago-saas/:token" element={<SaasPaymentLinkPage />} />
            <Route path="/saas-checkout/retorno" element={<SaasCheckoutReturnPage />} />
          </Routes>
        </Suspense>
      );
    }

    if (location.pathname === '/restablecer-contrasena') {
      return (
        <Suspense fallback={<WorkspaceSkeleton />}>
          <Routes>
            <Route path="/restablecer-contrasena" element={<ResetPassword />} />
          </Routes>
        </Suspense>
      );
    }

    if (location.pathname === '/login') {
      return <Landing initialIsLogin={true} initialAuthModal={true} />;
    }
    if (location.pathname === '/registro') {
      return <Landing initialIsLogin={false} initialAuthModal={true} />;
    }

    const isMarketingRoute = [
      '/plan-de-belleza', '/como-funciona', '/beneficios',
      '/salones', '/preguntas-frecuentes', '/contacto',
      '/terminos-y-condiciones', '/politica-de-privacidad',
      '/cancelacion-y-reembolsos'
    ].some(p => location.pathname === p || location.pathname.startsWith('/salones/'));

    if (isMarketingRoute) {
      return (
        <div className="etereas-landing et-public-shell">
          <PublicHeader />
          <main className="et-public-main">
            <Suspense fallback={<WorkspaceSkeleton />}>
              <Routes>
                <Route path="/plan-de-belleza" element={<PlanBelleza />} />
                <Route path="/como-funciona" element={<ComoFunciona />} />
                <Route path="/beneficios" element={<Beneficios />} />
                <Route path="/salones" element={<Salones />} />
                <Route path="/salones/:slug" element={<SalonDetalle />} />
                <Route path="/preguntas-frecuentes" element={<PreguntasFrecuentes />} />
                <Route path="/contacto" element={<Contacto />} />
                <Route path="/terminos-y-condiciones" element={<Legal page="terms" />} />
                <Route path="/politica-de-privacidad" element={<Legal page="privacy" />} />
                <Route path="/cancelacion-y-reembolsos" element={<Legal page="refunds" />} />
              </Routes>
            </Suspense>
          </main>
          <PublicFooter />
        </div>
      );
    }

    // Default to Landing for "/" and any other route when logged out
    return <Landing initialIsLogin={true} initialAuthModal={false} />;
  }

  // Rol reservado Kiosco de Asistencia: redirigir exclusivamente al Kiosco sin dashboard ni menú operativo
  const isKioskOnlyAccount =
    String(user?.role || user?.rol || '').trim().toLowerCase() === 'kiosco_asistencia' ||
    Boolean(user?.kioskOnly);
  if (isKioskOnlyAccount) {
    return (
      <Suspense fallback={<WorkspaceSkeleton />}>
        <Routes>
          <Route path="/asistencia" element={<AttendanceKiosk />} />
          <Route path="*" element={<Navigate to="/asistencia" replace />} />
        </Routes>
      </Suspense>
    );
  }

  if (location.pathname === '/asistencia') {
    return (
      <Suspense fallback={<WorkspaceSkeleton />}>
        <Routes>
          <Route path="/asistencia" element={<AttendanceKiosk />} />
        </Routes>
      </Suspense>
    );
  }

  if (location.pathname.startsWith('/pago-saas/') || location.pathname === '/saas-checkout/retorno') {
    return (
      <Suspense fallback={<WorkspaceSkeleton />}>
        <Routes>
          <Route path="/pago-saas/:token" element={<SaasPaymentLinkPage />} />
          <Route path="/saas-checkout/retorno" element={<SaasCheckoutReturnPage />} />
        </Routes>
      </Suspense>
    );
  }

  if (isDuplicateUserTab) {
    return (
      <div style={{ minHeight: '100vh', background: '#09090b', color: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}>
        <div style={{ maxWidth: '460px', width: '100%', background: '#18181b', border: '1px solid #27272a', borderRadius: '20px', padding: '2rem', textAlign: 'center', boxShadow: '0 24px 48px rgba(0,0,0,0.45)' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '16px', background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
            <Shield size={26} color="#f59e0b" />
          </div>
          <h2 style={{ fontSize: '1.35rem', fontWeight: 900, margin: '0 0 0.6rem 0', color: '#ffffff' }}>
            Sesión ya abierta en otra ventana
          </h2>
          <p style={{ fontSize: '0.9rem', color: '#a1a1aa', margin: '0 0 1.5rem 0', lineHeight: 1.55 }}>
            Por seguridad, tu usuario solo puede tener un inicio de sesión activo a la vez. Utiliza la pestaña o ventana que ya se encuentra abierta.
          </p>
          <button
            type="button"
            onClick={() => {
              try {
                const LOCK_KEY = `etereas_user_single_tab_lock_${user?.id}`;
                const raw = localStorage.getItem(LOCK_KEY);
                const parsed = raw ? JSON.parse(raw) : null;
                if (parsed && parsed.tabId !== userTabIdRef.current && Date.now() - Number(parsed.ts || 0) < 8000) {
                  return;
                }
                localStorage.setItem(LOCK_KEY, JSON.stringify({ tabId: userTabIdRef.current, ts: Date.now() }));
                setIsDuplicateUserTab(false);
              } catch {
                setIsDuplicateUserTab(false);
              }
            }}
            style={{
              padding: '0.78rem 1.4rem',
              borderRadius: '12px',
              border: 'none',
              background: '#ffffff',
              color: '#09090b',
              fontWeight: 800,
              fontSize: '0.88rem',
              cursor: 'pointer'
            }}
          >
            Reintentar Conexión
          </button>
        </div>
      </div>
    );
  }

  // Rol de plataforma Vendedor: acceso exclusivo al Portal de Ventas (crear empresas y enviar enlaces de pago)
  const isVendedorAccount =
    String(user?.role || user?.rol || '').trim().toLowerCase() === 'vendedor';
  if (isVendedorAccount) {
    return (
      <Suspense fallback={<WorkspaceSkeleton />}>
        <Routes>
          <Route path="/vendedor" element={<VendedorDashboard />} />
          <Route path="*" element={<Navigate to="/vendedor" replace />} />
        </Routes>
      </Suspense>
    );
  }

  const tenantStatusLower = String(user?.tenant?.status || '').toLowerCase();
  const isPaymentLocked = Boolean(
    user &&
    !isSuperAdmin &&
    user.role !== 'client' &&
    ['pending', 'suspended', 'past_due'].includes(tenantStatusLower)
  );
  const isSuspendedByPayment = ['suspended', 'past_due'].includes(tenantStatusLower);

  if (isPaymentLocked) {
    return (
      <div style={{ minHeight: '100vh', background: '#f8fafc', padding: '24px 16px' }}>
        <div style={{ maxWidth: 960, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16, padding: '14px 18px', background: '#ffffff', borderRadius: 12, border: isSuspendedByPayment ? '1px solid #fecaca' : '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <strong style={{ color: '#0f172a', fontSize: 16 }}>{user?.tenant?.business_name || 'ETEREAS'}</strong>
              <span style={{
                fontSize: 12,
                fontWeight: 700,
                padding: '4px 11px',
                borderRadius: 999,
                background: isSuspendedByPayment ? '#fee2e2' : '#fef3c7',
                color: isSuspendedByPayment ? '#b91c1c' : '#b45309'
              }}>
                {isSuspendedByPayment
                  ? 'Cuenta suspendida por pago pendiente — Regulariza tu pago para reactivar el acceso'
                  : 'Pago pendiente para activar acceso'}
              </span>
            </div>
            <button
              type="button"
              onClick={logout}
              style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#334155' }}
            >
              Cerrar sesión
            </button>
          </div>
          <Suspense fallback={<WorkspaceSkeleton />}>
            <SaasBillingModule />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className={`canvas-layout ${isMobileMenuOpen ? 'mobile-menu-open' : ''}`}>

      {/* Mobile Toggle Button */}
      <button className="mobile-toggle" onClick={toggleMobileMenu}>
        {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
      </button>

      {/* Overlay for mobile */}
      {isMobileMenuOpen && <div className="mobile-overlay" onClick={closeMobileMenu} />}

      {/* Floating Sidebar */}
      <aside className={`floating-sidebar ${isMobileMenuOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <Link
            to={isSuperAdmin ? "/saas" : "/"}
            onClick={closeMobileMenu}
            className="brand sidebar-etereas-brand"
          >
            <svg className="sidebar-etereas-mark" viewBox="0 0 40 40" aria-hidden="true">
              <path fill="#60a5fa" d="M8 5h26l-6 8H8a4 4 0 0 1 0-8Z" />
              <path fill="#3b82f6" d="M8 16h22l-6 8H8a4 4 0 0 1 0-8Z" />
              <path fill="#2563eb" d="M8 27h26l-6 8H8a4 4 0 0 1 0-8Z" />
            </svg>
            <span className="sidebar-etereas-wordmark">ETEREAS</span>
            {isSuperAdmin && (
              <span className="sidebar-control-pill">CONTROL PLANE</span>
            )}
          </Link>
        </div>

        {(() => {
          const ROLE_LABELS = {
            owner: 'Propietario',
            admin: 'Administrador',
            administrador: 'Administrador',
            administradora: 'Administradora',
            receptionist: 'Recepcionista',
            recepcionista: 'Recepcionista',
            accountant: 'Contador',
            contador: 'Contador',
            stylist: 'Estilista',
            estilista: 'Estilista',
            client: 'Cliente',
            super_admin: 'Super Admin',
            superadmin: 'Super Admin',
            vendedor: 'Vendedor Comercial',
          };
          const rawRole = String(user?.role || '').trim().toLowerCase();
          const roleDisplay =
            user?.role_name ||
            ROLE_LABELS[rawRole] ||
            (user?.role ? String(user.role) : 'Usuario');
          const tenantDisplayName = isSuperAdmin
            ? (user?.nombre || user?.name || 'Etereas Platform')
            : (branding?.business_name || user?.tenant?.business_name || user?.tenant?.name || 'Mi empresa');
          const tenantInitial = tenantDisplayName.trim().charAt(0).toUpperCase() || 'E';

          return (
            <div className="sidebar-user sidebar-tenant-card">
              <div className="user-avatar tenant-avatar-box" aria-hidden="true">
                {!isSuperAdmin && branding?.logo_url ? (
                  <img
                    src={branding.logo_url}
                    alt={tenantDisplayName}
                    className="tenant-avatar-img"
                  />
                ) : (
                  <span>{tenantInitial}</span>
                )}
              </div>
              <div className="user-info tenant-info">
                <p className="user-name tenant-name" title={tenantDisplayName}>
                  {tenantDisplayName}
                </p>
                <p className="user-role tenant-role" title={roleDisplay}>
                  {roleDisplay}
                </p>
                {!isClient && (
                  <span style={{
                    display: 'inline-block',
                    marginTop: '0.25rem',
                    padding: '0.1rem 0.45rem',
                    borderRadius: '4px',
                    fontSize: '0.65rem',
                    fontWeight: 800,
                    letterSpacing: '0.03em',
                    maxWidth: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    background: isSuperAdmin ? 'rgba(59,130,246,0.2)' : (hasProPlan ? 'rgba(212,175,55,0.2)' : 'rgba(148,163,184,0.2)'),
                    color: isSuperAdmin ? '#60a5fa' : (hasProPlan ? '#fbbf24' : '#cbd5e1'),
                    border: `1px solid ${isSuperAdmin ? 'rgba(59,130,246,0.4)' : (hasProPlan ? 'rgba(212,175,55,0.4)' : 'rgba(148,163,184,0.3)')}`
                  }}>
                    {isSuperAdmin
                      ? 'CONTROL PLANE SAAS'
                      : hasProPlan
                        ? (membershipsAddon?.isLegacyTransition ? 'PLAN PRINCIPAL · TRANSICIÓN MEMBRESÍAS' : 'PLAN PRINCIPAL + MEMBRESÍAS')
                        : 'PLAN PRINCIPAL'}
                  </span>
                )}
              </div>
            </div>
          );
        })()}

        <nav className="sidebar-nav hide-scrollbar">
          {isSuperAdmin ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <div style={{ marginBottom: '0.75rem', paddingBottom: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                <p className="nav-group-title" style={{ color: '#60a5fa', letterSpacing: '0.05em' }}>CONTROL PLANE SAAS</p>
                <SidebarLink
                  to="/saas"
                  icon={Building2}
                  label="Empresas & Licencias"
                  active={location.pathname === '/saas' || location.pathname === '/saas/salones'}
                  onClick={closeMobileMenu}
                />
                <SidebarLink
                  to="/saas/planes"
                  icon={Package}
                  label="Plan Comercial"
                  active={location.pathname === '/saas/planes'}
                  onClick={closeMobileMenu}
                />
                <SidebarLink
                  to="/saas/facturacion"
                  icon={DollarSign}
                  label="Facturación SaaS"
                  active={location.pathname === '/saas/facturacion'}
                  onClick={closeMobileMenu}
                />
                <SidebarLink
                  to="/saas/pagos"
                  icon={CreditCard}
                  label="Pagos e Intentos"
                  active={location.pathname === '/saas/pagos'}
                  onClick={closeMobileMenu}
                />
                <SidebarLink
                  to="/saas/seguridad"
                  icon={Shield}
                  label="Seguridad y Auditoría"
                  active={location.pathname === '/saas/seguridad'}
                  onClick={closeMobileMenu}
                />
              </div>
            </div>
          ) : isClient ? (
            <>
              <p className="nav-group-title">Mi Pantalla</p>
              <SidebarLink to="/" icon={LayoutDashboard} label="Mi Panel" active={location.pathname === '/'} onClick={closeMobileMenu} />
              <SidebarLink to="/mis-servicios" icon={Sparkles} label="Mis Servicios" active={location.pathname === '/mis-servicios'} onClick={closeMobileMenu} />
              <SidebarLink to="/regalar" icon={Gift} label="Regalar" active={location.pathname === '/regalar'} onClick={closeMobileMenu} />
              <div style={{ position: 'relative' }}>
                <SidebarLink to="/encuesta" icon={Star} label="Encuesta" active={location.pathname === '/encuesta'} onClick={closeMobileMenu} />
              </div>
            </>
          ) : (
            <>
              {!isAccountant && (
                <>
                  <p className="nav-group-title">{t('menu.principal')}</p>
                  <SidebarLink to="/" icon={LayoutDashboard} label={t('menu.dashboard')} active={location.pathname === '/'} onClick={closeMobileMenu} />
                </>
              )}

              {/* Navegación directa para rol solo Clientes / Registro de Clientes */}
              {isClientOnlyProfile && hasClients && (
                <>
                  {canCreateClients && (
                    <SidebarLink
                      to="/registro-cliente"
                      icon={UserPlus}
                      label="Registrar Cliente"
                      active={location.pathname === '/registro-cliente'}
                      onClick={closeMobileMenu}
                    />
                  )}
                  {canViewClients && (
                    <SidebarLink
                      to="/clientes"
                      icon={Users}
                      label="Clientes"
                      active={isClientsActive}
                      onClick={closeMobileMenu}
                    />
                  )}
                </>
              )}

              {/* Menú Desplegable Ventas */}
              {!isClientOnlyProfile && !isAccountant && (isAdmin || canViewClients || (user?.permissions && (user.permissions.process_payments || user.permissions.record_visits || user.permissions.view_invoices || user.permissions.manage_discounts || user.permissions.manage_salons || user.permissions.manage_services || user.permissions.manage_clients || user.permissions.manage_inventory || user.permissions.manage_marketing))) && (
                <div style={{ margin: '0.2rem 0' }}>
                  <button
                    type="button"
                    onClick={() => setIsSalesOpen(!isSalesOpen)}
                    className={`nav-dropdown-header ${isSalesActive ? 'active' : ''}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <ShoppingCart size={18} strokeWidth={isSalesActive ? 2.5 : 2} style={{ color: isSalesActive ? '#10b981' : 'inherit' }} />
                      <span>Ventas</span>
                    </div>
                    {isSalesOpen ? <ChevronDown size={15} style={{ opacity: 0.7 }} /> : <ChevronRight size={15} style={{ opacity: 0.7 }} />}
                  </button>

                  {/* Submenú de Ventas */}
                  {isSalesOpen && (
                    <div style={{
                      marginLeft: '1.25rem',
                      paddingLeft: '0.65rem',
                      borderLeft: '2px solid rgba(16,185,129,0.4)',
                      marginTop: '0.35rem',
                      marginBottom: '0.35rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem'
                    }}>
                      {(isAdmin || (user?.permissions && (user.permissions.process_payments || user.permissions.record_visits))) && (
                        <SidebarLink
                          to="/visitas"
                          icon={Calendar}
                          label="Cobro y Ventas (POS)"
                          active={location.pathname === '/visitas'}
                          onClick={closeMobileMenu}
                        />
                      )}
                      {(isAdmin || (user?.permissions && (user.permissions.process_payments || user.permissions.manage_salons))) && (
                        <SidebarLink
                          to="/cajas"
                          icon={Wallet}
                          label="Cajas Registradoras"
                          active={location.pathname === '/cajas'}
                          onClick={closeMobileMenu}
                        />
                      )}
                      {(isAdmin || user?.permissions?.view_invoices) && (
                        <SidebarLink
                          to="/facturas"
                          icon={Receipt}
                          label="Historial de Facturas"
                          active={location.pathname === '/facturas'}
                          onClick={closeMobileMenu}
                        />
                      )}
                      {(isAdmin || (user?.permissions && user.permissions.manage_services)) && (
                        <SidebarLink
                          to="/servicios"
                          icon={Sparkles}
                          label="Catálogo"
                          active={location.pathname === '/servicios'}
                          onClick={closeMobileMenu}
                        />
                      )}
                      {hasClients && canViewClients && (
                        <SidebarLink
                          to="/clientes"
                          icon={Users}
                          label="Clientes"
                          active={isClientsActive}
                          onClick={closeMobileMenu}
                        />
                      )}
                      {(isAdmin || user?.permissions?.manage_inventory) && (
                        <SidebarLink
                          to="/inventario"
                          icon={Package}
                          label="Inventario"
                          active={location.pathname === '/inventario' || location.pathname === '/inventory'}
                          onClick={closeMobileMenu}
                        />
                      )}
                      {(isAdmin || user?.permissions?.manage_marketing) && (
                        <SidebarLink
                          to="/marketing"
                          icon={Mail}
                          label="Marketing"
                          active={location.pathname === '/marketing'}
                          onClick={closeMobileMenu}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Menú Desplegable Suscripciones (Exclusivo para Plan Pro) */}
              {hasProPlan && !isAccountant && (isAdmin || (user?.permissions && (
                user.permissions.view_contracts ||
                user.permissions.process_payments ||
                user.permissions.manage_surveys ||
                user.permissions.manage_plans ||
                user.permissions.manage_salons
              ))) && (
                  <div style={{ margin: '0.2rem 0' }}>
                    <button
                      type="button"
                      onClick={() => setIsSubscriptionsOpen(!isSubscriptionsOpen)}
                      className={`nav-dropdown-header ${isSubscriptionsActive ? 'active' : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <Crown size={18} strokeWidth={isSubscriptionsActive ? 2.5 : 2} style={{ color: '#d4af37' }} />
                        <span>Suscripciones</span>
                      </div>
                      {isSubscriptionsOpen ? <ChevronDown size={15} style={{ opacity: 0.7 }} /> : <ChevronRight size={15} style={{ opacity: 0.7 }} />}
                    </button>

                    {/* Submenú de Suscripciones */}
                    {isSubscriptionsOpen && (
                      <div style={{
                        marginLeft: '1.25rem',
                        paddingLeft: '0.65rem',
                        borderLeft: '2px solid rgba(212,175,55,0.4)',
                        marginTop: '0.35rem',
                        marginBottom: '0.35rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem'
                      }}>
                        {(isAdmin || user?.permissions?.view_contracts) && (
                          <SidebarLink
                            to="/contratos"
                            icon={FileSignature}
                            label="Contratos"
                            active={location.pathname === '/contratos'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {(isAdmin || user?.permissions?.process_payments) && (
                          <SidebarLink
                            to="/pagos"
                            icon={CreditCard}
                            label="Pagos"
                            active={location.pathname === '/pagos'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {(isAdmin || user?.permissions?.manage_surveys) && (
                          <SidebarLink
                            to="/encuesta"
                            icon={Star}
                            label="Encuestas"
                            active={location.pathname === '/encuesta'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {(isAdmin || user?.permissions?.manage_plans) && (
                          <SidebarLink
                            to="/planes"
                            icon={PieChart}
                            label="Planes de Membresía"
                            active={location.pathname === '/planes'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {(isAdmin || user?.permissions?.manage_salons) && (
                          <SidebarLink
                            to="/sucursales"
                            icon={MapPin}
                            label="Sucursales"
                            active={location.pathname === '/sucursales'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        <SidebarLink
                          to="/regalos"
                          icon={Gift}
                          label="Gift Cards"
                          active={location.pathname === '/regalos'}
                          onClick={closeMobileMenu}
                        />
                        <button
                          type="button"
                          onClick={() => { setIsGiftCardModalOpen(true); closeMobileMenu(); }}
                          className="nav-link"
                          style={{
                            width: '100%',
                            background: 'none',
                            border: 'none',
                            color: '#d4af37',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem',
                            textAlign: 'left',
                            padding: '0.5rem 0.75rem'
                          }}
                        >
                          <Gift size={18} />
                          <span>Validar Gift Card</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

              {/* Menú Desplegable Equipo */}
              {!isAccountant && (isAdmin || (user?.permissions && (user.permissions.manage_staff || user.permissions.manage_attendance || user?.role_name?.toLowerCase()?.includes('recep')))) && (
                <div style={{ margin: '0.2rem 0' }}>
                  <button
                    type="button"
                    onClick={() => setIsTeamOpen(!isTeamOpen)}
                    className={`nav-dropdown-header ${isTeamActive ? 'active' : ''}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <Users size={18} strokeWidth={isTeamActive ? 2.5 : 2} style={{ color: isTeamActive ? '#38bdf8' : 'inherit' }} />
                      <span>Equipo</span>
                    </div>
                    {isTeamOpen ? <ChevronDown size={15} style={{ opacity: 0.7 }} /> : <ChevronRight size={15} style={{ opacity: 0.7 }} />}
                  </button>

                  {/* Submenú de Equipo */}
                  {isTeamOpen && (
                    <div style={{
                      marginLeft: '1.25rem',
                      paddingLeft: '0.65rem',
                      borderLeft: '2px solid rgba(56,189,248,0.4)',
                      marginTop: '0.35rem',
                      marginBottom: '0.35rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.25rem'
                    }}>
                      {(isAdmin || user?.permissions?.manage_staff) && (
                        <SidebarLink
                          to="/equipo"
                          icon={Users}
                          label="Personal"
                          active={location.pathname === '/equipo'}
                          onClick={closeMobileMenu}
                        />
                      )}
                      {(isAdmin || user?.permissions?.manage_attendance || user?.role_name?.toLowerCase()?.includes('recep')) && (
                        <SidebarLink
                          to="/admin/asistencia"
                          icon={Clock}
                          label="Control de Asistencia"
                          active={location.pathname === '/admin/asistencia'}
                          onClick={closeMobileMenu}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {!isAccountant && (isAdmin ||
            user?.permissions?.manage_staff ||
            user?.permissions?.view_analytics ||
            user?.permissions?.manage_salons ||
            user?.permissions?.manage_marketing ||
            user?.permissions?.manage_security ||
            user?.permissions?.manage_commissions ||
            user?.role_name?.toLowerCase()?.includes('recep')) && (
              <>
                <p className="nav-group-title">{t('menu.admin')}</p>

                {/* Menú Desplegable Administración */}
                {(isAdmin || canViewSecurity || hasUiPermission(user, 'branches.manage')) && (
                  <div style={{ margin: '0.2rem 0' }}>
                    <button
                      type="button"
                      onClick={() => setIsAdministrationOpen(!isAdministrationOpen)}
                      className={`nav-dropdown-header ${isAdministrationActive ? 'active' : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <Shield size={18} strokeWidth={isAdministrationActive ? 2.5 : 2} style={{ color: isAdministrationActive ? '#a855f7' : 'inherit' }} />
                        <span>Administración</span>
                      </div>
                      {isAdministrationOpen ? <ChevronDown size={15} style={{ opacity: 0.7 }} /> : <ChevronRight size={15} style={{ opacity: 0.7 }} />}
                    </button>

                    {/* Submenú de Administración */}
                    {isAdministrationOpen && (
                      <div style={{
                        marginLeft: '1.25rem',
                        paddingLeft: '0.65rem',
                        borderLeft: '2px solid rgba(168,85,247,0.4)',
                        marginTop: '0.35rem',
                        marginBottom: '0.35rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem'
                      }}>
                        {(isAdmin || user?.permissions?.manage_security) && (
                          <SidebarLink
                            to="/seguridad?tab=users"
                            icon={UserCheck}
                            label="Usuarios"
                            active={location.pathname === '/seguridad' && (!location.search || location.search.includes('tab=users'))}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {(isAdmin || user?.permissions?.manage_security) && (
                          <SidebarLink
                            to="/seguridad?tab=roles"
                            icon={Key}
                            label="Roles y Permisos"
                            active={location.pathname === '/seguridad' && location.search.includes('tab=roles')}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {(isAdmin || user?.permissions?.manage_security) && (
                          <SidebarLink
                            to="/seguridad?tab=pin_settings"
                            icon={Shield}
                            label="Seguridad & PIN"
                            active={location.pathname === '/seguridad' && (location.search.includes('tab=pin_settings') || location.search.includes('tab=security') || location.search.includes('tab=monitoring') || location.search.includes('tab=access_control'))}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {isAdmin && (
                          <SidebarLink
                            to="/sucursales"
                            icon={MapPin}
                            label="Sucursales"
                            active={location.pathname === '/sucursales'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {isAdmin && (
                          <SidebarLink
                            to="/personalizacion"
                            icon={Palette}
                            label="Personalización & Plan"
                            active={location.pathname === '/personalizacion'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {isOwner && (
                          <SidebarLink
                            to="/facturacion-saas"
                            icon={CreditCard}
                            label="Mi suscripción"
                            active={location.pathname === '/facturacion-saas' || location.pathname === '/billing'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {isAdmin && (
                          <SidebarLink
                            to="/configuracion"
                            icon={Settings}
                            label="Configuración"
                            active={location.pathname === '/configuracion'}
                            onClick={closeMobileMenu}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Menú Desplegable Nómina */}
                {canViewPayroll && (
                  <div style={{ margin: '0.2rem 0' }}>
                    <button
                      type="button"
                      onClick={() => setIsPayrollOpen(!isPayrollOpen)}
                      className={`nav-dropdown-header ${isPayrollActive ? 'active' : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <Wallet size={18} strokeWidth={isPayrollActive ? 2.5 : 2} />
                        <span>Nómina</span>
                      </div>
                      {isPayrollOpen ? <ChevronDown size={15} style={{ opacity: 0.7 }} /> : <ChevronRight size={15} style={{ opacity: 0.7 }} />}
                    </button>

                    {/* Submenú de Nómina */}
                    {isPayrollOpen && (
                      <div style={{
                        marginLeft: '1.25rem',
                        paddingLeft: '0.65rem',
                        borderLeft: '2px solid rgba(255,255,255,0.15)',
                        marginTop: '0.35rem',
                        marginBottom: '0.35rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem'
                      }}>
                        <SidebarLink
                          to="/nomina"
                          icon={DollarSign}
                          label="Procesar Nómina"
                          active={location.pathname === '/nomina' && (!location.search || location.search.includes('tab=payroll'))}
                          onClick={closeMobileMenu}
                        />
                        <SidebarLink
                          to="/nomina/historial"
                          icon={History}
                          label="Historial de Nóminas"
                          active={location.pathname === '/nomina/historial' || (location.pathname === '/nomina' && (location.search.includes('tab=historial') || location.search.includes('tab=historical')))}
                          onClick={closeMobileMenu}
                        />
                        <SidebarLink
                          to="/nomina/regalias"
                          icon={Sparkles}
                          label="Regalías del Año"
                          active={location.pathname === '/nomina/regalias' || (location.pathname === '/nomina' && location.search.includes('tab=regalias'))}
                          onClick={closeMobileMenu}
                        />
                        {(isAdmin || (user?.permissions && (user.permissions.manage_commissions || user.permissions.manage_staff))) && (
                          <SidebarLink
                            to="/comisiones"
                            icon={Percent}
                            label="Comisiones"
                            active={location.pathname === '/comisiones'}
                            onClick={closeMobileMenu}
                          />
                        )}
                        {(isAdmin || (user?.permissions && (user.permissions.manage_staff || user.permissions.manage_commissions))) && (
                          <SidebarLink
                            to="/descuentos-empleados"
                            icon={BadgePercent}
                            label="Descuentos Empleados"
                            active={location.pathname === '/descuentos-empleados'}
                            onClick={closeMobileMenu}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )}


                {/* Menú Desplegable Inteligencia de Negocios (BI) */}
                {canViewAnalytics && (
                  <div style={{ margin: '0.2rem 0' }}>
                    <button
                      type="button"
                      onClick={() => setIsBiOpen(!isBiOpen)}
                      className={`nav-dropdown-header ${isBiActive ? 'active' : ''}`}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <TrendingUp size={18} strokeWidth={isBiActive ? 2.5 : 2} />
                        <span>Inteligencia de Negocios</span>
                      </div>
                      {isBiOpen ? <ChevronDown size={15} style={{ opacity: 0.7 }} /> : <ChevronRight size={15} style={{ opacity: 0.7 }} />}
                    </button>

                    {/* Submenú de Inteligencia de Negocios - Solo Tablero BI Ejecutivo */}
                    {isBiOpen && (
                      <div style={{
                        marginLeft: '1.25rem',
                        paddingLeft: '0.65rem',
                        borderLeft: '2px solid rgba(255,255,255,0.15)',
                        marginTop: '0.35rem',
                        marginBottom: '0.35rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem'
                      }}>
                        <SidebarLink
                          to="/analitica?tab=bi_executive"
                          icon={Sparkles}
                          label="Tablero BI Ejecutivo"
                          active={location.pathname === '/analitica' && (location.search.includes('tab=bi_executive') || !location.search)}
                          onClick={closeMobileMenu}
                        />
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

          {/* Módulo Contable controlado por permisos granulares de Contabilidad */}
          {!isSuperAdmin && !isClient && canAccessAccounting && (
            <>
              {isAccountant && <p className="nav-group-title">Módulo Contable</p>}
              {/* Menú Desplegable Contabilidad */}
              <div style={{ margin: '0.2rem 0' }}>
                <button
                  type="button"
                  onClick={() => setIsAccountingOpen(!isAccountingOpen)}
                  className={`nav-dropdown-header ${isAccountingActive ? 'active' : ''}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <Landmark size={18} strokeWidth={isAccountingActive ? 2.5 : 2} />
                    <span>Contabilidad</span>
                  </div>
                  {isAccountingOpen ? <ChevronDown size={15} style={{ opacity: 0.7 }} /> : <ChevronRight size={15} style={{ opacity: 0.7 }} />}
                </button>

                {/* Submenú de Contabilidad */}
                {isAccountingOpen && (
                  <div style={{
                    marginLeft: '1.25rem',
                    paddingLeft: '0.65rem',
                    borderLeft: '2px solid rgba(255,255,255,0.15)',
                    marginTop: '0.35rem',
                    marginBottom: '0.35rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.25rem'
                  }}>
                    {(isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.sequences.manage')) && (
                      <SidebarLink
                        to="/secuencias-dgii"
                        icon={Receipt}
                        label="Secuencias DGII e-CF"
                        active={location.pathname === '/secuencias-dgii'}
                        onClick={closeMobileMenu}
                      />
                    )}
                    {(isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.credit_notes.manage')) && (
                      <SidebarLink
                        to="/contabilidad/notas-credito"
                        icon={ArrowDownLeft}
                        label="Notas de Crédito"
                        active={location.pathname === '/contabilidad/notas-credito' || location.pathname === '/notas-credito'}
                        onClick={closeMobileMenu}
                      />
                    )}
                    {(isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.export')) && (
                      <SidebarLink
                        to="/contabilidad/reporte-607"
                        icon={FileSpreadsheet}
                        label="Reporte 607 DGII"
                        active={location.pathname === '/contabilidad/reporte-607' || location.pathname === '/reporte-607'}
                        onClick={closeMobileMenu}
                      />
                    )}
                    {(isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.purchases_606.manage', 'accounting.export')) && (
                      <SidebarLink
                        to="/contabilidad/reporte-606"
                        icon={FileSpreadsheet}
                        label="Reporte 606 DGII"
                        active={location.pathname === '/contabilidad/reporte-606' || location.pathname === '/reporte-606'}
                        onClick={closeMobileMenu}
                      />
                    )}
                    {(isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.it1.manage', 'accounting.export')) && (
                      <SidebarLink
                        to="/contabilidad/itbis-it1"
                        icon={Landmark}
                        label="ITBIS (IT-1)"
                        active={location.pathname === '/contabilidad/itbis-it1' || location.pathname === '/itbis-it1'}
                        onClick={closeMobileMenu}
                      />
                    )}
                    {(isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.expenses.manage', 'accounting.expenses.pay', 'accounting.expenses.void')) && (
                      <SidebarLink
                        to="/contabilidad/egresos"
                        icon={ArrowDownCircle}
                        label="Egresos"
                        active={location.pathname === '/contabilidad/egresos' || location.pathname === '/egresos'}
                        onClick={closeMobileMenu}
                      />
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </nav>

        <div className="sidebar-footer" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          {!isClient && (
            <button
              type="button"
              onClick={() => {
                closeMobileMenu();
                setIsChangePasswordOpen(true);
              }}
              className="logout-btn"
              style={{ opacity: 0.9 }}
            >
              <Key size={17} />
              <span>Cambiar contraseña</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              closeMobileMenu();
              setIsReportIssueOpen(true);
            }}
            className="logout-btn"
            style={{ opacity: 0.9 }}
          >
            <LifeBuoy size={17} />
            <span>Reporte de incidente</span>
          </button>
          <button onClick={handleLogout} className="logout-btn">
            <LogOut size={18} />
            <span>{t('btn.logout')}</span>
          </button>
        </div>
        <ReportIssueModal isOpen={isReportIssueOpen} onClose={() => setIsReportIssueOpen(false)} />
        <ChangePasswordModal isOpen={isChangePasswordOpen} onClose={() => setIsChangePasswordOpen(false)} />
      </aside>

      {/* Main Content Area */}
      <main className="main-surface">

        <div
          className="content-area hide-scrollbar"
          style={{
            background: '#ffffff',
            padding: (location.pathname === '/visitas' || (location.pathname === '/' && isReceptionProfile))
              ? '0'
              : location.pathname.startsWith('/saas')
                ? '0.75rem 1rem'
                : (location.pathname === '/' ? '1.25rem 2rem 2rem 2rem' : '2rem')
          }}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -5 }}
              transition={{ duration: 0.15 }}
              className="content-wrapper"
              style={{
                minHeight: '100%',
                maxWidth: (location.pathname === '/visitas' || (location.pathname === '/' && isReceptionProfile) || location.pathname.startsWith('/saas')) ? '100%' : undefined,
                margin: (location.pathname === '/visitas' || (location.pathname === '/' && isReceptionProfile) || location.pathname.startsWith('/saas')) ? '0' : '0 auto'
              }}
            >
              <Suspense fallback={<WorkspaceSkeleton />}>
                <Routes location={location}>
                  <Route path="/" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <ClientDashboard /> : (isAccountant ? <Navigate to="/egresos" replace /> : (isReceptionProfile ? <ReceptionDashboard /> : <Dashboard />)))} />
                  <Route path="/dashboard" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <ClientDashboard /> : (isAccountant ? <Navigate to="/egresos" replace /> : (isReceptionProfile ? <ReceptionDashboard /> : <Dashboard />)))} />
                  <Route path="/dashboard/*" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <ClientDashboard /> : (isAccountant ? <Navigate to="/egresos" replace /> : (isReceptionProfile ? <ReceptionDashboard /> : <Dashboard />)))} />
                  <Route path="/registro" element={<Navigate to={isSuperAdmin ? "/saas" : "/"} replace />} />
                  <Route path="/login" element={<Navigate to={isSuperAdmin ? "/saas" : "/"} replace />} />
                  <Route path="/iniciar-sesion" element={<Navigate to={isSuperAdmin ? "/saas" : "/"} replace />} />
                  <Route path="/saas" element={isSuperAdmin ? <SuperAdminDashboard initialTab="tenants" /> : <Navigate to="/" replace />} />
                  <Route path="/saas/salones" element={isSuperAdmin ? <SuperAdminDashboard initialTab="tenants" /> : <Navigate to="/" replace />} />
                  <Route path="/saas/planes" element={isSuperAdmin ? <SuperAdminDashboard initialTab="plans" /> : <Navigate to="/" replace />} />
                  <Route path="/saas/facturacion" element={isSuperAdmin ? <SuperAdminDashboard initialTab="invoices" /> : <Navigate to="/" replace />} />
                  <Route path="/saas/pagos" element={isSuperAdmin ? <SuperAdminDashboard initialTab="payments" /> : <Navigate to="/" replace />} />
                  <Route path="/saas/seguridad" element={isSuperAdmin ? <SuperAdminDashboard initialTab="security" /> : <Navigate to="/" replace />} />
                  <Route path="/facturacion" element={<Navigate to={isSuperAdmin ? "/saas" : "/visitas"} replace />} />
                  <Route path="/personalizacion" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAdmin ? <TenantCustomizationModule /> : <Navigate to="/" replace />)} />
                  <Route path="/registro-cliente" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : (!canCreateClients ? <Navigate to="/" replace /> : (!hasClients ? <FeatureForbiddenGate featureName="El registro de Clientas" /> : <ClientRegistration />)))} />
                  <Route path="/lista-clientes" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : (!canViewClients ? <Navigate to="/" replace /> : (!hasClients ? <FeatureForbiddenGate featureName="El directorio CRM de Clientas" /> : <ClientProfile />)))} />
                  <Route path="/clientes" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : (!canViewClients ? <Navigate to="/" replace /> : (!hasClients ? <FeatureForbiddenGate featureName="El directorio CRM de Clientas" /> : <ClientProfile />)))} />
                  <Route path="/visitas" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAccountant ? <Navigate to="/egresos" replace /> : (isClient ? <Navigate to="/" /> : ((isAdmin || user?.permissions?.process_payments || user?.permissions?.record_visits) ? <VisitRecorder /> : <Navigate to="/" replace />)))} />
                  <Route path="/cajas" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAccountant ? <Navigate to="/egresos" replace /> : ((isAdmin || user?.permissions?.process_payments || user?.permissions?.manage_salons) ? <CashRegistersModule /> : <Navigate to="/" replace />))} />
                  <Route path="/facturas" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAccountant ? <Navigate to="/egresos" replace /> : ((isAdmin || user?.permissions?.view_invoices) ? <InvoiceHistory /> : <Navigate to="/" replace />))} />
                  <Route path="/descuentos-empleados" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || (user?.permissions && (user.permissions.manage_staff || user.permissions.manage_commissions))) ? <EmployeeDiscountsModule /> : <Navigate to="/" replace />)} />
                  <Route path="/servicios" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : ((isAdmin || user?.permissions?.manage_services) ? <ServiceManagement /> : <Navigate to="/" replace />))} />
                  <Route path="/inventario" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : ((isAdmin || user?.permissions?.manage_inventory) ? <InventoryModule /> : <Navigate to="/" replace />))} />
                  <Route path="/inventory" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : ((isAdmin || user?.permissions?.manage_inventory) ? <InventoryModule /> : <Navigate to="/" replace />))} />
                  <Route path="/billing" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isOwner ? <SaasBillingModule /> : <Navigate to="/" replace />)} />
                  <Route path="/facturacion-saas" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isOwner ? <SaasBillingModule /> : <Navigate to="/" replace />)} />
                  <Route path="/mi-suscripcion" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isOwner ? <SaasBillingModule /> : <Navigate to="/" replace />)} />
                  <Route path="/comisiones" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : ((isAdmin || user?.permissions?.manage_commissions) ? <CommissionManagement /> : <Navigate to="/" replace />))} />
                  <Route path="/encuesta" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || (user?.permissions && user.permissions.manage_surveys)) ? <AdminSurveys /> : <SatisfactionSurvey />)} />
                  <Route path="/regalos" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAdmin ? <AdminGiftCards /> : <GiftCertificates />)} />
                  <Route path="/regalar" element={isSuperAdmin ? <Navigate to="/saas" replace /> : <GiftCertificates />} />
                  <Route path="/mis-servicios" element={isSuperAdmin ? <Navigate to="/saas" replace /> : <ClientServices />} />
                  <Route path="/activar" element={<ActivateAccount />} />
                  <Route path="/restablecer-contrasena" element={<ResetPassword />} />
                  <Route path="/equipo" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAccountant ? <Navigate to="/egresos" replace /> : ((isAdmin || user?.permissions?.manage_staff) ? <StaffModule /> : <Navigate to="/" />))} />
                  <Route path="/nomina" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAccountant ? <Navigate to="/egresos" replace /> : ((isAdmin || user?.permissions?.manage_payroll || user?.permissions?.['payroll.view'] || user?.permissions?.['payroll.generate'] || user?.permissions?.['payroll.approve'] || user?.permissions?.['payroll.pay']) ? <PayrollModule /> : <Navigate to="/" />))} />
                  <Route path="/nomina/historial" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.manage_payroll || user?.permissions?.['payroll.view'] || user?.permissions?.['payroll.generate'] || user?.permissions?.['payroll.approve'] || user?.permissions?.['payroll.pay']) ? <PayrollModule initialTab="historical" /> : <Navigate to="/" />)} />
                  <Route path="/nomina/regalias" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.manage_payroll || user?.permissions?.['payroll.view'] || user?.permissions?.['payroll.generate'] || user?.permissions?.['payroll.approve'] || user?.permissions?.['payroll.pay']) ? <PayrollModule initialTab="regalias" /> : <Navigate to="/" />)} />
                  <Route path="/seguridad" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAccountant ? <Navigate to="/egresos" replace /> : ((isAdmin || user?.permissions?.manage_security) ? <SecurityModule /> : <Navigate to="/" />))} />
                  <Route path="/sucursales" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.manage_salons) ? <SalonsModule /> : <Navigate to="/" />)} />
                  <Route path="/membresias" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (!(isAdmin || user?.permissions?.manage_plans) ? <Navigate to="/" replace /> : (!hasProPlan ? <FeatureForbiddenGate featureName="El add-on de Suscripciones y Membresías B2C" /> : <PlansModule />))} />
                  <Route path="/planes" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (!(isAdmin || user?.permissions?.manage_plans) ? <Navigate to="/" replace /> : (!hasProPlan ? <FeatureForbiddenGate featureName="El add-on de Suscripciones y Membresías B2C" /> : <PlansModule />))} />
                  <Route path="/pagos" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (!(isAdmin || user?.permissions?.process_payments) ? <Navigate to="/" replace /> : (!hasProPlan ? <FeatureForbiddenGate featureName="El add-on de Cobros Recurrentes de Membresías" /> : <Payments />))} />
                  <Route path="/marketing" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.manage_marketing) ? <MarketingModule /> : <Navigate to="/" replace />)} />
                  <Route path="/analitica" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.view_analytics) ? <AnalyticsContainer /> : <Navigate to="/" />)} />
                  <Route path="/bi" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.view_analytics) ? <Navigate to="/analitica?tab=bi_executive" replace /> : <Navigate to="/" />)} />
                  <Route path="/inteligencia-negocios" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.view_analytics) ? <Navigate to="/analitica?tab=bi_executive" replace /> : <Navigate to="/" />)} />
                  <Route path="/contabilidad" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (canAccessAccounting ? <Navigate to="/egresos" replace /> : <Navigate to="/" />)} />
                  <Route path="/secuencias-dgii" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.sequences.manage')) ? <DgiiSequencesModule /> : <Navigate to="/" />)} />
                  <Route path="/contabilidad/notas-credito" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.credit_notes.manage')) ? <CreditNotesModule /> : <Navigate to="/" />)} />
                  <Route path="/notas-credito" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.credit_notes.manage')) ? <CreditNotesModule /> : <Navigate to="/" />)} />
                  <Route path="/contabilidad/reporte-607" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.export')) ? <Reporte607Module /> : <Navigate to="/" />)} />
                  <Route path="/reporte-607" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.export')) ? <Reporte607Module /> : <Navigate to="/" />)} />
                  <Route path="/contabilidad/reporte-606" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.purchases_606.manage', 'accounting.export')) ? <Reporte606Module /> : <Navigate to="/" />)} />
                  <Route path="/reporte-606" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.purchases_606.manage', 'accounting.export')) ? <Reporte606Module /> : <Navigate to="/" />)} />
                  <Route path="/contabilidad/itbis-it1" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.it1.manage', 'accounting.export')) ? <ReporteIT1Module /> : <Navigate to="/" />)} />
                  <Route path="/itbis-it1" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.it1.manage', 'accounting.export')) ? <ReporteIT1Module /> : <Navigate to="/" />)} />
                  <Route path="/contabilidad/egresos" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.expenses.manage', 'accounting.expenses.pay', 'accounting.expenses.void')) ? <ExpensesModule /> : <Navigate to="/" />)} />
                  <Route path="/egresos" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || isAccountant || hasUiPermission(user, 'accounting.view', 'accounting.expenses.manage', 'accounting.expenses.pay', 'accounting.expenses.void')) ? <ExpensesModule /> : <Navigate to="/" />)} />
                  <Route path="/configuracion" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isAdmin ? <SettingsModule /> : <Navigate to="/" />)} />
                  <Route path="/contratos" element={isSuperAdmin ? <Navigate to="/saas" replace /> : (isClient ? <Navigate to="/" replace /> : (!(isAdmin || user?.permissions?.view_contracts) ? <Navigate to="/" replace /> : (!hasProPlan ? <FeatureForbiddenGate featureName="El add-on de Contratos Digitales de Membresías" /> : <DigitalContract />)))} />
                  <Route path="/admin/asistencia" element={isSuperAdmin ? <Navigate to="/saas" replace /> : ((isAdmin || user?.permissions?.manage_attendance || user?.role?.toLowerCase() === 'recepcion' || user?.role?.toLowerCase() === 'recepcionista' || user?.role_name?.toLowerCase()?.includes('recep')) ? <AttendanceLogs /> : <Navigate to="/" />)} />
                  <Route path="/test-cardnet" element={<CardNetTest />} />
                  {/* Public marketing pages inside logged-in dashboard wrapper */}
                  <Route path="/plan-de-belleza" element={<PlanBelleza />} />
                  <Route path="/como-funciona" element={<ComoFunciona />} />
                  <Route path="/beneficios" element={<Beneficios />} />
                  <Route path="/salones" element={<Salones />} />
                  <Route path="/salones/:slug" element={<SalonDetalle />} />
                  <Route path="/preguntas-frecuentes" element={<PreguntasFrecuentes />} />
                  <Route path="/contacto" element={<Contacto />} />
                  <Route path="/terminos-y-condiciones" element={<Legal page="terms" />} />
                  <Route path="/politica-de-privacidad" element={<Legal page="privacy" />} />
                  <Route path="/cancelacion-y-reembolsos" element={<Legal page="refunds" />} />
                  {/* 404 Catch-All Route */}
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <GiftCardValidator
        isOpen={isGiftCardModalOpen}
        onClose={() => setIsGiftCardModalOpen(false)}
      />

      <ReceptionMotivationalModal
        isOpen={isMotivationalModalOpen}
        onClose={() => setIsMotivationalModalOpen(false)}
        userName={user?.nombre || user?.name || 'Recepción'}
        salonName={user?.salon_name || 'Membresía'}
      />
    </div>
  );
};


const NotificationBell = () => {
  const { persistentNotifications, removePersistent, markAllRead } = useNotification();
  const [isOpen, setIsOpen] = useState(false);
  const unreadCount = persistentNotifications.filter(n => !n.read).length;

  return (
    <div style={{ position: 'relative' }}>
      <button className="icon-btn" onClick={() => { setIsOpen(!isOpen); if (!isOpen) markAllRead(); }}>
        <Bell size={18} />
        {unreadCount > 0 && (
          <span style={{ position: 'absolute', top: '-2px', right: '-2px', background: '#ef4444', color: 'white', fontSize: '9px', fontWeight: 900, width: '16px', height: '16px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid white' }}>
            {unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {isOpen && (
          <>
            <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 998 }} onClick={() => setIsOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              style={{ position: 'absolute', top: '100%', right: 0, marginTop: '1rem', width: '320px', background: 'white', borderRadius: '16px', boxShadow: '0 20px 40px rgba(0,0,0,0.15)', border: '1px solid var(--border-subtle)', zIndex: 999, overflow: 'hidden' }}
            >
              <div style={{ padding: '1rem', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-canvas)' }}>
                <h4 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 800 }}>Notificaciones</h4>
                <button onClick={() => markAllRead()} style={{ background: 'none', border: 'none', color: 'var(--text-primary)', fontSize: '0.65rem', fontWeight: 700, cursor: 'pointer' }}>Leído</button>
              </div>
              <div style={{ maxHeight: '350px', overflowY: 'auto' }}>
                {persistentNotifications.length > 0 ? persistentNotifications.map(n => (
                  <div key={n.id} style={{ padding: '1rem', borderBottom: '1px solid var(--border-subtle)', display: 'flex', gap: '0.75rem', background: n.read ? 'white' : '#f8fafc' }}>
                    <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: n.type === 'success' ? '#f0fdf4' : n.type === 'error' ? '#fff1f2' : '#f0f9ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Bell size={14} color={n.type === 'success' ? '#10b981' : n.type === 'error' ? '#ef4444' : '#0ea5e9'} />
                    </div>
                    <div style={{ flex: 1 }}>
                      <p style={{ margin: '0 0 0.2rem 0', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3 }}>{n.message}</p>
                      <p style={{ margin: 0, fontSize: '0.65rem', color: 'var(--text-secondary)' }}>{new Date(n.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                  </div>
                )) : (
                  <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    <p style={{ fontSize: '0.8rem' }}>No hay alertas</p>
                  </div>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};

const DemoBanner = () => {
  const [isDemo, setIsDemo] = useState(() => {
    return typeof window !== 'undefined' && (
      Boolean(import.meta.env.VITE_DEMO_MODE) ||
      Boolean(window.__SALON_PRO_DEMO__)
    );
  });

  useEffect(() => {
    if (isDemo) return;
    let isMounted = true;
    fetch('/api/demo/status')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (isMounted && data?.isDemo) {
          setIsDemo(true);
        }
      })
      .catch(() => { });
    return () => { isMounted = false; };
  }, [isDemo]);

  if (!isDemo) return null;

  return (
    <aside
      role="banner"
      aria-label="Aviso de Modo Demostración"
      style={{
        backgroundColor: '#dc2626',
        color: '#ffffff',
        textAlign: 'center',
        padding: '0.45rem 1rem',
        fontSize: '0.8rem',
        fontWeight: 800,
        letterSpacing: '0.04em',
        position: 'sticky',
        top: 0,
        zIndex: 9999999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.75rem',
        boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
        borderBottom: '1px solid rgba(255,255,255,0.2)'
      }}
    >
      <span aria-hidden="true" style={{ fontSize: '1rem' }}>⚠️</span>
      <span>DEMO LOCAL — DATOS NO PERSISTENTES</span>
      <span style={{
        fontSize: '0.65rem',
        background: 'rgba(0,0,0,0.25)',
        padding: '2px 8px',
        borderRadius: '999px',
        border: '1px solid rgba(255,255,255,0.3)'
      }}>
        MEMORIA VOLÁTIL (ZERO POSTGRESQL)
      </span>
    </aside>
  );
};

const App = () => (
  <ErrorBoundary>
    <NotificationProvider>
      <AuthProvider>
        <LanguageProvider>
          <Router>
            <EntitlementsProvider>
              <TenantBrandingProvider>
                <DemoBanner />
                <AppContent />
              </TenantBrandingProvider>
            </EntitlementsProvider>
          </Router>
        </LanguageProvider>
      </AuthProvider>
    </NotificationProvider>
  </ErrorBoundary>
);

export default App;
