import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  Receipt,
  Users,
  Clock,
  FileSpreadsheet,
  BarChart3,
  LineChart,
  Eye,
  EyeOff,
  Check,
  X,
  Plus,
  Minus,
  Menu,
  ChevronRight,
  ChevronDown,
  Home,
  UserCheck,
  CreditCard,
  Package,
  Settings,
  Bell,
  User,
  Coins
} from 'lucide-react';
import { validateName, cleanPhone } from '../utils/formUtils';
import { useDocumentMetadata } from '../hooks/useDocumentMetadata';
import { executeCardnetCheckout, formatOrderMoney } from '../components/saas/SaasCheckoutPanel';
import { TermsDocumentContent } from '../components/common/TermsDocumentContent';
import './LandingEtereas.css';

const CANONICAL_FALLBACK_PLANS = [
  {
    id: 1,
    code: 'principal',
    name: 'Plan Principal',
    price_monthly: null,
    reference_price_monthly: 149,
    extra_user_price: null,
    users_included: 3,
    branches_included: 1,
    description:
      'Operación integral para tu empresa: POS, cajas, Clientes/CRM, inventario avanzado multisucursal, asistencia, nómina, comisiones, marketing y reportes DGII. Añade el módulo de Suscripciones/Membresías B2C cuando lo necesites.'
  }
];

const MODULES_LIST = [
  {
    kicker: '01 · VENTAS Y FACTURACIÓN',
    title: 'Vende y factura desde un mismo lugar.',
    desc: 'Gestiona ventas, cobros, cierres de caja, facturación y gestión de comprobantes, secuencias fiscales, notas de crédito automáticas, egresos y reportes operativos (606, 607 e ITBIS). Integración de facturación electrónica DGII: contratación y habilitación por separado.',
    flow: 'Ventas → Comisiones y reportes',
    Icon: Receipt
  },
  {
    kicker: '02 · RECURSOS HUMANOS Y CLIENTES',
    title: 'Organiza tu equipo y tu CRM.',
    desc: 'Centraliza la información de tus empleados, horarios, novedades y el directorio CRM de clientes incluido en el Plan Principal.',
    flow: 'Equipo y CRM → Información centralizada',
    Icon: Users
  },
  {
    kicker: '03 · CONTROL DE ASISTENCIA',
    title: 'Del ponche facial al cálculo.',
    desc: 'Registra ponches con foto facial y calcula horas extra, tardanzas y ausencias según los horarios y reglas configuradas.',
    flow: 'Asistencia → Planilla de pago',
    Icon: Clock
  },
  {
    kicker: '04 · NÓMINA AUTOMÁTICA',
    title: 'Cada cálculo llega a tu nómina.',
    desc: 'Integra asistencia, comisiones y descuentos para alimentar automáticamente la planilla de pago. Gestiona regalías e históricos.',
    flow: 'Comisiones + Asistencia → Nómina',
    Icon: FileSpreadsheet
  },
  {
    kicker: '05 · CONTABILIDAD',
    title: 'Tus finanzas, mejor organizadas.',
    desc: 'Organiza la información contable y los gastos operativos de tu empresa para dar seguimiento claro a tus finanzas.',
    flow: 'Operación → Control contable',
    Icon: BarChart3
  },
  {
    kicker: '06 · INTELIGENCIA DE NEGOCIOS',
    title: 'Información para tomar decisiones.',
    desc: 'Consulta reportes estratégicos de ventas, clientes y costos, además de analítica de membresías si activas el módulo adicional.',
    flow: 'Datos → Decisiones estratégicas',
    Icon: LineChart
  }
];

const CHART_DATA = {
  week: {
    total: 'RD$ 248,500',
    yLabels: ['60 mil', '30 mil', '0'],
    bars: [
      { label: 'Lun', pct: 46, value: 'RD$ 27,600' },
      { label: 'Mar', pct: 62, value: 'RD$ 37,200' },
      { label: 'Mié', pct: 48, value: 'RD$ 28,800' },
      { label: 'Jue', pct: 70, value: 'RD$ 42,000' },
      { label: 'Vie', pct: 56, value: 'RD$ 33,600' },
      { label: 'Sáb', pct: 88, value: 'RD$ 52,800', peak: true },
      { label: 'Dom', pct: 44, value: 'RD$ 26,500' }
    ]
  },
  month: {
    total: 'RD$ 1,042,800',
    yLabels: ['250 mil', '125 mil', '0'],
    bars: [
      { label: 'S1', pct: 64, value: 'RD$ 160,000' },
      { label: 'S2', pct: 72, value: 'RD$ 180,000' },
      { label: 'S3', pct: 58, value: 'RD$ 145,000' },
      { label: 'S4', pct: 86, value: 'RD$ 215,000', peak: true },
      { label: 'S5', pct: 68, value: 'RD$ 170,000' },
      { label: 'S6', pct: 40, value: 'RD$ 100,000' },
      { label: 'S7', pct: 29, value: 'RD$ 72,800' }
    ]
  }
};

const EtereasLogoMark = ({ className = 'et-brand-symbol' }) => (
  <svg className={className} viewBox="0 0 40 40" aria-hidden="true">
    <path fill="#2563eb" d="M8 5h26l-6 8H8a4 4 0 0 1 0-8Z" />
    <path fill="#5a55ed" d="M8 16h22l-6 8H8a4 4 0 0 1 0-8Z" />
    <path fill="#8b62f2" d="M8 27h26l-6 8H8a4 4 0 0 1 0-8Z" />
  </svg>
);

const Landing = ({ initialIsLogin = true, initialAuthModal = false }) => {
  const { login, sessionTerminatedReason } = useAuth();

  const isStagingHost =
    typeof window !== 'undefined' && window.location.hostname.startsWith('staging.');
  const isAuthShortcutRoute =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/login' || window.location.pathname === '/registro');

  useDocumentMetadata({
    title: isAuthShortcutRoute
      ? (initialIsLogin ? 'Iniciar Sesión | Etereas' : 'Crear Cuenta | Etereas')
      : 'Etereas — Software de Gestión Empresarial, POS, Nómina y Asistencia Facial en RD',
    description:
      'Etereas es la plataforma SaaS todo en uno para empresas en República Dominicana: facturación POS y comprobantes DGII, nómina automática, ponche con reconocimiento facial, inventario y CRM.',
    canonicalUrl: 'https://etereasapp.com/',
    robots: (isStagingHost || isAuthShortcutRoute)
      ? 'noindex, follow'
      : 'index, follow, max-image-preview:large, max-snippet:-1'
  });

  // Navigation & UI state
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [extraModulesOpen, setExtraModulesOpen] = useState(false);
  const [chartPeriod, setChartPeriod] = useState('week');
  const [activeBarIdx, setActiveBarIdx] = useState(null);

  // Plans & configurator state (Plan Principal + Add-on Membresías B2C)
  const [saasPlans, setSaasPlans] = useState(CANONICAL_FALLBACK_PLANS);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState(false);
  const [selectedPlanCode, setSelectedPlanCode] = useState('principal');
  const [branchesCount, setBranchesCount] = useState(1);
  const [extraUsersCount, setExtraUsersCount] = useState(0);
  const [wantsMembershipsAddon, setWantsMembershipsAddon] = useState(false);
  const [addonBranchesCount, setAddonBranchesCount] = useState(1);
  const [planDetailsOpen, setPlanDetailsOpen] = useState(false);

  // Hero login form state (real AuthContext login, supports ?email= prefill from welcome email)
  const [email, setEmail] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('email') || '').trim();
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Onboarding modal state (3-step registration -> POST /api/public/onboarding)
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(
    Boolean(initialAuthModal && !initialIsLogin)
  );
  const [regStep, setRegStep] = useState(1);
  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [rnc, setRnc] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showOwnerPassword, setShowOwnerPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [authorizeRecurring, setAuthorizeRecurring] = useState(false);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState(false);
  const [pendingOrder, setPendingOrder] = useState(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutVerifying, setCheckoutVerifying] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState('');

  // Forgot / Reset password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotStep, setForgotStep] = useState(1);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotTenant, setForgotTenant] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('tenant') || params.get('salon') || '').trim();
    } catch {
      return '';
    }
  });
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState(false);

  // Activation modal state
  const [showActivation, setShowActivation] = useState(false);
  const [pendingClientId, setPendingClientId] = useState(null);
  const [activationCode, setActivationCode] = useState('');
  const [activationError, setActivationError] = useState('');
  const [showTermsModal, setShowTermsModal] = useState(false);

  const loginInputRef = useRef(null);
  const activeModalRef = useRef(null);
  const lastTriggerRef = useRef(null);
  const termsTriggerRef = useRef(null);
  const termsModalRef = useRef(null);

  // Focus & scroll login card into view when navigating directly to /login
  useEffect(() => {
    if (initialAuthModal && initialIsLogin) {
      setTimeout(() => {
        const el = document.getElementById('acceso');
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (email) {
          document.getElementById('et-login-password')?.focus();
        } else {
          loginInputRef.current?.focus();
        }
      }, 80);
    } else if (initialAuthModal && !initialIsLogin) {
      setIsRegisterModalOpen(true);
    }
  }, [initialAuthModal, initialIsLogin]);

  // Scroll to hash target when arriving from secondary public pages (e.g. /#integracion, /#planes)
  useEffect(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    if (hash && hash.length > 1) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
      }
    }
  }, []);

  // Load canonical plans from backend
  const loadPlans = useCallback(async () => {
    setPlansLoading(true);
    setPlansError(false);
    try {
      const res = await fetch('/api/saas/plans?public_only=true', { cache: 'no-store' });
      if (!res.ok) {
        setPlansError(true);
        return;
      }
      const data = await res.json();
      const rows = Array.isArray(data) ? data : Array.isArray(data?.plans) ? data.plans : [];
      if (rows.length > 0) {
        const parseNullablePrice = (val) => {
          if (val === null || val === undefined || String(val).trim() === '') return null;
          const n = Number(val);
          return Number.isFinite(n) && n >= 0 ? n : null;
        };

        const normalized = rows
          .filter((p) => ['principal', 'base', 'pro'].includes(String(p.code || '').toLowerCase()))
          .map((p) => {
            const rawPrice = p.price_monthly ?? p.price_per_branch ?? p.price;
            const membershipsAddon = Array.isArray(p.addons)
              ? p.addons.find((a) => String(a.code || '').toLowerCase() === 'memberships')
              : null;
            return {
              ...p,
              code: String(p.code).toLowerCase(),
              price_monthly: parseNullablePrice(rawPrice),
              reference_price_monthly: parseNullablePrice(p.reference_price_monthly) ?? 149,
              extra_user_price: parseNullablePrice(p.extra_user_price),
              users_included: Number(p.users_per_branch ?? p.users_included ?? 3),
              branches_included: Number(p.branches_included ?? p.max_branches ?? 1),
              extra_branch_price: parseNullablePrice(p.extra_branch_price ?? rawPrice) ?? 99,
              addon_memberships_price: parseNullablePrice(membershipsAddon?.price_per_branch) ?? 99,
              addon_branches_per_block: Math.max(1, Number(membershipsAddon?.branches_per_block ?? 1))
            };
          });
        if (normalized.length > 0) {
          setSaasPlans(normalized);
        }
      }
    } catch {
      setPlansError(true);
    } finally {
      setPlansLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const closeTermsModal = useCallback(() => {
    setShowTermsModal(false);
    if (termsTriggerRef.current && typeof termsTriggerRef.current.focus === 'function') {
      setTimeout(() => termsTriggerRef.current?.focus(), 20);
    }
  }, []);

  const closeAllModals = useCallback(() => {
    setShowTermsModal(false);
    setIsRegisterModalOpen(false);
    setShowForgotModal(false);
    setShowActivation(false);
    setRegError('');
    setForgotError('');
    setActivationError('');
    if (lastTriggerRef.current && typeof lastTriggerRef.current.focus === 'function') {
      setTimeout(() => lastTriggerRef.current?.focus(), 20);
    }
  }, []);

  // Restaurar scroll al cerrar modales
  useEffect(() => {
    if (!showTermsModal) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeBtn = termsModalRef.current?.querySelector('button');
    closeBtn?.focus();
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeTermsModal();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [showTermsModal, closeTermsModal]);

  // Keyboard Trap & Escape for active modal
  useEffect(() => {
    const isAnyOpen = isRegisterModalOpen || showForgotModal || showActivation;
    const container = activeModalRef.current;
    if (!isAnyOpen || !container || showTermsModal) return undefined;

    const focusableSel =
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])';
    const firstInput = container.querySelector('input:not([disabled]), button:not([disabled])');
    firstInput?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAllModals();
        return;
      }
      if (e.key === 'Tab') {
        const items = container.querySelectorAll(focusableSel);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRegisterModalOpen, showForgotModal, showActivation, showTermsModal, closeAllModals]);

  const openOnboardingModal = (planCode = selectedPlanCode, triggerEl = null) => {
    if (triggerEl) {
      lastTriggerRef.current = triggerEl;
    } else if (document.activeElement instanceof HTMLElement) {
      lastTriggerRef.current = document.activeElement;
    }
    setSelectedPlanCode(planCode === 'pro' ? 'pro' : 'base');
    setRegStep(1);
    setRegError('');
    setRegSuccess(false);
    setAcceptTerms(false);
    setAuthorizeRecurring(false);
    setIsRegisterModalOpen(true);
    setMobileMenuOpen(false);
  };

  const focusLoginCard = () => {
    setMobileMenuOpen(false);
    const el = document.getElementById('acceso');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => loginInputRef.current?.focus(), 250);
  };

  // Real login submission
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoginError('');
    if (!email.trim() || !password) {
      setLoginError('Ingresa tu usuario o correo y tu contraseña.');
      return;
    }
    setLoginLoading(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      if (err?.status === 'Pendiente') {
        setPendingClientId(err.id);
        setShowActivation(true);
      } else {
        const msg = err?.message || '';
        if (!msg || msg === 'Failed to fetch' || err?.name === 'TypeError') {
          setLoginError('Error de conexión con el servidor.');
        } else {
          setLoginError(msg);
        }
      }
    } finally {
      setLoginLoading(false);
    }
  };

  // Real 3-step onboarding submission
  const handleRegisterStep = async (e) => {
    e.preventDefault();
    setRegError('');

    if (regStep === 1) {
      if (!validateName(ownerName)) {
        setRegError('Ingresa tu nombre y apellido reales.');
        return;
      }
      if (!regEmail.trim() || !regEmail.includes('@')) {
        setRegError('Ingresa un correo electrónico válido.');
        return;
      }
      const digits = cleanPhone(telefono);
      if (digits.length < 10) {
        setRegError('Ingresa un teléfono válido de al menos 10 dígitos.');
        return;
      }
      setRegStep(2);
      return;
    }

    if (regStep === 2) {
      if (!businessName.trim() || businessName.trim().length < 3) {
        setRegError('Ingresa el nombre comercial de tu empresa o empresa.');
        return;
      }
      if (!ownerPassword || ownerPassword.length < 8) {
        setRegError('Define una contraseña de acceso de al menos 8 caracteres.');
        return;
      }
      setRegStep(3);
      return;
    }

    if (!acceptTerms) {
      setRegError('Debes aceptar los términos y condiciones del servicio para continuar.');
      return;
    }

    setRegLoading(true);
    try {
      const res = await fetch('/api/public/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          business_name: businessName.trim(),
          owner_name: ownerName.trim(),
          owner_email: regEmail.trim(),
          owner_phone: telefono.trim(),
          admin_password: ownerPassword,
          rnc: rnc.trim() || null,
          address: 'Principal',
          requested_plan: selectedPlanCode,
          branches_count: branchesCount,
          extra_users_count: extraUsersCount,
          wants_memberships_addon: wantsMembershipsAddon,
          addon_branches_count: wantsMembershipsAddon ? Math.min(addonBranchesCount, branchesCount) : 0,
          accept_terms: acceptTerms,
          authorize_recurring: Boolean(authorizeRecurring),
          terms_version: 'v2026.1'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo completar el registro.');
      if (data?.user && typeof window !== 'undefined') {
        localStorage.setItem('salon_pro_user', JSON.stringify(data.user));
      }
      setCheckoutErr('');
      setCheckoutBusy(false);
      setPendingOrder(data?.order || null);
      setRegSuccess(true);
    } catch (err) {
      setRegError(err.message || 'Error al registrar el espacio de trabajo.');
    } finally {
      setRegLoading(false);
    }
  };

  // Forgot & Reset Password (Email Link Flow + Safe JSON)
  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setForgotError('');
    setForgotLoading(true);
    try {
      const forgotPayload = { emailOrCedula: forgotEmail.trim() };
      if (forgotTenant.trim()) {
        forgotPayload.tenant_slug = forgotTenant.trim();
      }
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(forgotPayload)
      });
      const raw = await res.text();
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
      if (!res.ok) throw new Error(data.error || `No se pudo procesar la solicitud (HTTP ${res.status}).`);
      setForgotStep(2);
    } catch (err) {
      setForgotError(err.message);
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setForgotError('');
    setForgotLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailOrCedula: forgotEmail.trim(),
          code: resetCode.trim(),
          newPassword
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Código inválido o expirado.');
      setForgotSuccess(true);
      setTimeout(() => {
        setShowForgotModal(false);
        setForgotSuccess(false);
        setForgotStep(1);
        setForgotEmail('');
        setResetCode('');
        setNewPassword('');
        focusLoginCard();
      }, 2000);
    } catch (err) {
      setForgotError(err.message);
    } finally {
      setForgotLoading(false);
    }
  };

  // Account activation
  const handleActivate = async (e) => {
    e.preventDefault();
    setActivationError('');
    try {
      const res = await fetch('/api/auth/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: pendingClientId, code: activationCode.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Código de activación incorrecto.');
      setShowActivation(false);
      setActivationCode('');
      focusLoginCard();
    } catch (err) {
      setActivationError(err.message);
    }
  };

  // Active plan metadata derived strictly from canonical catalog (Plan Principal + Add-on opcional)
  const activePlan =
    saasPlans.find((p) => String(p.code).toLowerCase() === 'principal') ||
    saasPlans[0] ||
    CANONICAL_FALLBACK_PLANS[0];

  const unitPrice = activePlan.price_monthly !== null && activePlan.price_monthly !== undefined && Number(activePlan.price_monthly) > 0
    ? Number(activePlan.price_monthly)
    : null;
  const referenceUnitPrice =
    unitPrice !== null &&
      activePlan.reference_price_monthly !== null &&
      activePlan.reference_price_monthly !== undefined &&
      Number(activePlan.reference_price_monthly) > unitPrice
      ? Number(activePlan.reference_price_monthly)
      : null;
  const savingsPerMonth =
    referenceUnitPrice !== null && unitPrice !== null
      ? Number((referenceUnitPrice - unitPrice).toFixed(2))
      : null;
  const extraUserPrice = activePlan.extra_user_price !== null && activePlan.extra_user_price !== undefined && Number(activePlan.extra_user_price) > 0
    ? Number(activePlan.extra_user_price)
    : null;
  const usersPerBranch = Number(activePlan.users_included ?? activePlan.users_per_branch ?? 3);
  const branchesIncluded = Math.max(1, Number(activePlan.branches_included ?? 1));
  const extraBranchPrice = Number(activePlan.extra_branch_price ?? unitPrice ?? 99);
  const addonUnitPrice = Number(activePlan.addon_memberships_price ?? 99);
  const addonBranchesPerBlock = Math.max(1, Number(activePlan.addon_branches_per_block ?? 1));
  const effectiveAddonBranches = wantsMembershipsAddon
    ? Math.max(1, Math.min(addonBranchesCount, branchesCount))
    : 0;
  const extraBranchesCount = Math.max(0, branchesCount - branchesIncluded);
  const branchesSubtotal = unitPrice !== null
    ? Number((unitPrice + extraBranchesCount * extraBranchPrice).toFixed(2))
    : null;
  const extraUsersPendingQuote = extraUsersCount > 0 && extraUserPrice === null;
  const extraUsersSubtotal = extraUsersCount === 0
    ? 0
    : extraUserPrice !== null
      ? Number((extraUsersCount * extraUserPrice).toFixed(2))
      : null;
  const addonBlocksCount = wantsMembershipsAddon
    ? Math.max(1, Math.ceil(effectiveAddonBranches / addonBranchesPerBlock))
    : 0;
  const addonMonthlySubtotal = wantsMembershipsAddon
    ? Number((addonBlocksCount * addonUnitPrice).toFixed(2))
    : 0;
  const totalEstimatedMonthly =
    branchesSubtotal !== null && !extraUsersPendingQuote
      ? Number((branchesSubtotal + (extraUsersSubtotal || 0) + addonMonthlySubtotal).toFixed(2))
      : null;

  const incFeatures = activePlan.included_features || {};
  const planFeaturesList = [
    { label: 'Facturación y gestión de comprobantes (POS)', included: incFeatures.pos !== false },
    { label: 'Control de Cajas (apertura y cierre)', included: (incFeatures.cash_registers ?? incFeatures.cajas) !== false },
    { label: 'Clientes / CRM y fichas técnicas', included: incFeatures.clients !== false },
    { label: 'Recursos humanos', included: true },
    { label: 'Control de asistencia facial', included: incFeatures.attendance !== false },
    { label: 'Nómina y comisiones', included: incFeatures.payroll !== false },
    { label: 'Inventario avanzado multisucursal', included: incFeatures.inventory !== false },
    { label: 'Reportes operativos y fiscales (606, 607 e ITBIS), secuencias fiscales, notas de crédito automáticas y egresos', included: incFeatures.dgii_ecf !== false },
    { label: `${usersPerBranch} usuarios incluidos por sucursal`, included: true },
    { label: 'Soporte en línea', included: true }
  ];

  const activeChart = CHART_DATA[chartPeriod];

  return (
    <div id="top" className="etereas-landing">
      {/* Header */}
      <header className="et-header">
        <div className="et-container et-header-inner">
          <a href="#top" className="et-brand" aria-label="Etereas Inicio">
            <EtereasLogoMark />
            <span>etereas.</span>
          </a>

          <nav className="et-nav" aria-label="Navegación principal">
            <a href="#integracion" className="et-nav-link">
              La plataforma
            </a>
            <a href="#planes" className="et-nav-link">
              Plan y precio
            </a>
            <button type="button" className="et-nav-link" onClick={focusLoginCard}>
              Iniciar sesión
            </button>
            <button
              type="button"
              className="et-btn-primary"
              onClick={(e) => openOnboardingModal(selectedPlanCode, e.currentTarget)}
            >
              Contratar →
            </button>
          </nav>

          <div className="et-mobile-controls">
            <button type="button" className="et-mobile-login-pill" onClick={focusLoginCard}>
              Iniciar sesión
            </button>
            <button
              type="button"
              className="et-mobile-menu-btn"
              aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        <div className={`et-mobile-drawer ${mobileMenuOpen ? 'open' : ''}`}>
          <a href="#integracion" onClick={() => setMobileMenuOpen(false)}>
            La plataforma
          </a>
          <a href="#planes" onClick={() => setMobileMenuOpen(false)}>
            Plan y precio
          </a>
          <button type="button" className="et-drawer-link" onClick={focusLoginCard}>
            Iniciar sesión
          </button>
          <Link to="/contacto" onClick={() => setMobileMenuOpen(false)}>
            Solicitar demostración
          </Link>
          <button
            type="button"
            className="et-btn-primary"
            onClick={(e) => openOnboardingModal(selectedPlanCode, e.currentTarget)}
          >
            Contratar →
          </button>
        </div>
      </header>

      <main>
        {/* 1. Hero + Connected Login Card */}
        <section className="et-hero">
          <div className="et-container et-hero-grid">
            <div>
              <p className="et-eyebrow">SOFTWARE DE GESTIÓN EMPRESARIAL</p>
              <h1 className="et-hero-title">
                Toda tu empresa.
                <br />
                <span className="et-accent-text">
                  Una sola
                  <br />
                  plataforma.
                </span>
              </h1>
              <p className="et-hero-lead">
                Facturación, control de asistencia facial, CRM de clientes y nómina conectadas. Menos trabajo
                manual. Más control de tu negocio.
              </p>

              <div className="et-hero-ctas">
                <button
                  type="button"
                  className="et-btn-primary"
                  onClick={(e) => openOnboardingModal(selectedPlanCode, e.currentTarget)}
                >
                  Contratar ETEREAS →
                </button>
                <a href="#integracion" className="et-btn-ghost">
                  Conocer la plataforma ↓
                </a>
              </div>

              <div className="et-hero-offer">
                <span className="et-offer-badge">PLAN PRINCIPAL</span>
                <span>
                  Operación integral por sucursal ·{' '}
                  <strong className="et-offer-price">Módulo opcional de membresías</strong>
                </span>
                <span className="et-hero-offer-sub">
                  3 usuarios incluidos por sucursal · Clientes CRM e inventario avanzado incluidos
                </span>
              </div>
            </div>

            <div id="acceso" className="et-login-card" aria-labelledby="login-card-title">
              <div className="et-login-brand">
                <EtereasLogoMark className="et-brand-symbol" />
                <span>MI ETEREAS</span>
              </div>
              <h2 id="login-card-title">Tu empresa te espera.</h2>
              <p className="et-login-subtitle">Entra a tu espacio de trabajo.</p>

              {(sessionTerminatedReason || loginError) && (
                <div className="et-alert-error" role="alert" data-testid="session-terminated-alert">
                  {loginError || sessionTerminatedReason}
                </div>
              )}

              <form onSubmit={handleLoginSubmit} noValidate>
                <div className="et-field">
                  <label htmlFor="et-login-email">Usuario o correo</label>
                  <input
                    ref={loginInputRef}
                    id="et-login-email"
                    type="text"
                    className="et-input"
                    placeholder="Usuario o correo asignado"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    required
                  />
                </div>

                <div className="et-field">
                  <label htmlFor="et-login-password">Contraseña</label>
                  <div className="et-input-wrap">
                    <input
                      id="et-login-password"
                      type={showPassword ? 'text' : 'password'}
                      className="et-input has-toggle"
                      placeholder="Tu contraseña"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      className="et-pass-toggle"
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="et-btn-primary et-login-submit"
                  disabled={loginLoading}
                >
                  {loginLoading ? 'Ingresando...' : 'Iniciar sesión →'}
                </button>
              </form>

              <div className="et-login-meta">
                <button
                  type="button"
                  className="et-inline-link"
                  onClick={() => {
                    lastTriggerRef.current = document.activeElement;
                    setShowForgotModal(true);
                  }}
                >
                  ¿Olvidaste tu contraseña?
                </button>
                <span>
                  ¿Aún no tienes espacio?{' '}
                  <button
                    type="button"
                    className="et-inline-link"
                    onClick={(e) => openOnboardingModal(selectedPlanCode, e.currentTarget)}
                  >
                    Registrar empresa →
                  </button>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Payroll & Operations Showcase */}
        <section id="integracion" className="et-showcase-section" aria-label="Del ponche facial a la nómina">
          <div className="et-showcase-top">
            <div className="et-container">
              <div className="et-showcase-grid">
                <div className="et-showcase-copy">
                  <h2>
                    Del ponche facial a la nómina
                  </h2>
                  <p>
                    Integra asistencia, horas extra y comisiones en tu nómina.
                  </p>
                </div>

                <div className="et-showcase-visual-wrap">
                  <div className="et-mockup-window" aria-label="Vista ilustrativa del resumen de nómina">
                    <aside className="et-mockup-sidebar">
                      <div className="et-mockup-brand">
                        <span className="et-mockup-bars" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span className="et-mockup-wordmark">
                          etereas<span>.</span>
                        </span>
                      </div>
                      <nav className="et-mockup-nav" aria-label="Menú ilustrativo">
                        <div className="et-mockup-nav-item"><Home size={13} /><span>Inicio</span></div>
                        <div className="et-mockup-nav-item"><UserCheck size={13} /><span>Asistencia</span></div>
                        <div className="et-mockup-nav-item is-active"><CreditCard size={13} /><span>Nómina</span></div>
                        <div className="et-mockup-nav-item"><Receipt size={13} /><span>Facturación</span></div>
                        <div className="et-mockup-nav-item"><Package size={13} /><span>Inventario</span></div>
                        <div className="et-mockup-nav-item"><BarChart3 size={13} /><span>Reportes</span></div>
                        <div className="et-mockup-nav-item"><Settings size={13} /><span>Configuración</span></div>
                      </nav>
                    </aside>

                    <div className="et-mockup-main">
                      <div className="et-mockup-topbar">
                        <Bell size={15} color="#475569" />
                        <span className="et-mockup-avatar">
                          <User size={13} color="#64748b" />
                        </span>
                      </div>
                      <div className="et-mockup-body">
                        <div className="et-mockup-title">Resumen de nómina</div>
                        <div className="et-mockup-period-pill">
                          <span>Período: Ene 2025</span>
                          <ChevronDown size={13} color="#475569" />
                        </div>
                        <div className="et-mockup-metrics-card">
                          <div className="et-mockup-metric-row">
                            <div className="et-mockup-metric-left">
                              <span className="et-mockup-metric-icon"><Clock size={14} color="#2563eb" /></span>
                              <span>Tardanzas</span>
                            </div>
                            <strong>12</strong>
                          </div>
                          <div className="et-mockup-metric-row">
                            <div className="et-mockup-metric-left">
                              <span className="et-mockup-metric-icon"><Plus size={14} color="#2563eb" /></span>
                              <span>Horas extra</span>
                            </div>
                            <strong>28.5 h</strong>
                          </div>
                          <div className="et-mockup-metric-row">
                            <div className="et-mockup-metric-left">
                              <span className="et-mockup-metric-icon"><Coins size={14} color="#2563eb" /></span>
                              <span>Comisiones</span>
                            </div>
                            <strong>US$1,250.00</strong>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="et-showcase-caption">Vista ilustrativa del sistema</div>
                </div>
              </div>
            </div>
          </div>

          <div className="et-showcase-pillars-bar">
            <div className="et-container">
              <div className="et-showcase-pillars">
                <div className="et-showcase-pillar">
                  <div className="et-pillar-icon"><Receipt size={24} color="#1d4ed8" /></div>
                  <h3>Vende y factura</h3>
                  <p>POS, caja e inventario</p>
                </div>
                <div className="et-showcase-pillar">
                  <div className="et-pillar-icon"><Users size={24} color="#1d4ed8" /></div>
                  <h3>Gestiona tu equipo</h3>
                  <p>RR. HH., asistencia, comisiones y nómina</p>
                </div>
                <div className="et-showcase-pillar">
                  <div className="et-pillar-icon"><BarChart3 size={24} color="#1d4ed8" /></div>
                  <h3>Revisa tus resultados</h3>
                  <p>Contabilidad e Inteligencia de negocios</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Pricing & Plan Configurator (BASE & PRO Canonical) */}
        <section id="planes" className="et-pricing-section" aria-labelledby="pricing-heading">
          <div className="et-container">
            <div className="et-pricing-head">
              <p className="et-eyebrow">ELIGE TU ALCANCE. CONECTA TU EMPRESA.</p>
              <h2 id="pricing-heading" className="et-section-h2">
                Un solo plan.
                <br />
                Toda tu operación.
              </h2>
              <p className="et-sub">
                Comienza con el Plan Principal con todas las herramientas operativas y añade el módulo
                de Suscripciones y Membresías B2C cuando tu empresa lo requiera.
              </p>
            </div>

            <div className="et-pricing-card">
              <div className="et-pricing-left">
                <p className="et-eyebrow" style={{ marginBottom: '6px' }}>
                  PLAN ETEREAS
                </p>
                <h3 className="et-plan-name">
                  ETEREAS
                </h3>

                {!plansLoading && !plansError && unitPrice !== null && referenceUnitPrice !== null && savingsPerMonth > 0 && (
                  <div className="et-price-compare-row">
                    <span className="et-price-strike">US${referenceUnitPrice} / mes</span>
                    <span className="et-price-save-badge">Ahorra US${savingsPerMonth} / mes</span>
                  </div>
                )}

                <div className="et-price-row">
                  {plansLoading ? (
                    <span className="et-price-unit">Cargando tarifa vigente...</span>
                  ) : plansError ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-start' }}>
                      <span style={{ fontSize: '14px', fontWeight: 600, color: '#b91c1c' }}>
                        No se pudo cargar la tarifa vigente.
                      </span>
                      <button
                        type="button"
                        onClick={loadPlans}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#0f172a',
                          fontSize: '13px',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : unitPrice !== null ? (
                    <>
                      <span className="et-price-big" style={{ color: '#2563eb' }}>US${unitPrice}</span>
                      <span className="et-price-unit">/ mes por sucursal</span>
                    </>
                  ) : (
                    <span className="et-price-big" style={{ fontSize: '28px', color: '#2563eb' }}>
                      Tarifa a consultar
                    </span>
                  )}
                </div>

                <p style={{ fontSize: '12.5px', color: '#64748b', margin: '4px 0 14px' }}>
                  Pago automático cada 30 días, por adelantado.
                </p>

                <p className="et-plan-desc" style={{ marginBottom: '18px' }}>
                  Todo lo que conecta tu operación.
                </p>

                <ul className="et-check-list">
                  {planFeaturesList.filter((item) => item.included).map((item) => (
                    <li key={item.label}>
                      <Check size={15} color="#2563eb" style={{ flexShrink: 0, marginTop: 2 }} />
                      <span>{item.label}</span>
                    </li>
                  ))
                  }
                </ul>

                <button
                  type="button"
                  className="et-details-btn"
                  aria-expanded={planDetailsOpen}
                  onClick={() => setPlanDetailsOpen((v) => !v)}
                >
                  <ChevronRight
                    size={14}
                    style={{
                      transform: planDetailsOpen ? 'rotate(90deg)' : 'none',
                      transition: 'transform 0.15s ease'
                    }}
                  />
                  Ver qué incluye el plan
                </button>

                {planDetailsOpen && (
                  <div className="et-details-box">
                    El Plan Principal incluye {branchesIncluded} {branchesIncluded === 1 ? 'sucursal' : 'sucursales'} con POS, cajas, facturación y gestión de comprobantes, Clientes/CRM,
                    inventario avanzado multisucursal, control de asistencia facial, nómina, comisiones, marketing,
                    secuencias fiscales, notas de crédito automáticas, egresos y reportes (606, 607 e ITBIS). Cada sucursal adicional tiene un costo de US${extraBranchPrice}/mes. Integración de facturación electrónica DGII: contratación y habilitación
                    por separado. El módulo adicional de Suscripciones y Membresías B2C tiene un costo de US${addonUnitPrice}/mes
                    {addonBranchesPerBlock === 1
                      ? ' por sucursal habilitada'
                      : ` por bloque de hasta ${addonBranchesPerBlock} sucursales`} + implementación e integración con pasarela de pago (cotización por separado).
                  </div>
                )}

                <p className="et-legal-note">
                  Condiciones comerciales según acuerdo vigente. Integración de facturación electrónica DGII:
                  contratación y habilitación por separado. Equipo biométrico e impuestos locales según alcance
                  de contratación.
                </p>
              </div>

              <div className="et-pricing-right">
                <div>
                  <p className="et-eyebrow" style={{ marginBottom: '6px' }}>
                    A TU MEDIDA
                  </p>
                  <h3 className="et-plan-name" style={{ fontSize: '21px', marginBottom: '22px' }}>
                    Configura tu plan
                  </h3>

                  <div className="et-stepper-group">
                    <span className="et-stepper-label">Sucursales</span>
                    <div className="et-stepper">
                      <button
                        type="button"
                        className="et-stepper-btn"
                        aria-label="Disminuir sucursales"
                        disabled={branchesCount <= 1}
                        onClick={() => {
                          const next = Math.max(1, branchesCount - 1);
                          setBranchesCount(next);
                          setAddonBranchesCount((prev) => Math.min(prev, next));
                        }}
                      >
                        −
                      </button>
                      <span className="et-stepper-val">{branchesCount}</span>
                      <button
                        type="button"
                        className="et-stepper-btn"
                        aria-label="Aumentar sucursales"
                        onClick={() => setBranchesCount((b) => b + 1)}
                      >
                        +
                      </button>
                    </div>
                    <div className="et-stepper-hint">
                      Incluye {branchesIncluded} {branchesIncluded === 1 ? 'sucursal' : 'sucursales'} · Sucursal adicional: US${extraBranchPrice}/mes · {branchesCount * usersPerBranch} usuarios incluidos ({usersPerBranch} por
                      sucursal)
                    </div>
                  </div>

                  <div className="et-stepper-group">
                    <span className="et-stepper-label">Usuarios adicionales en total</span>
                    <div className="et-stepper">
                      <button
                        type="button"
                        className="et-stepper-btn"
                        aria-label="Disminuir usuarios adicionales"
                        disabled={extraUsersCount <= 0}
                        onClick={() => setExtraUsersCount((u) => Math.max(0, u - 1))}
                      >
                        −
                      </button>
                      <span className="et-stepper-val">{extraUsersCount}</span>
                      <button
                        type="button"
                        className="et-stepper-btn"
                        aria-label="Aumentar usuarios adicionales"
                        onClick={() => setExtraUsersCount((u) => u + 1)}
                      >
                        +
                      </button>
                    </div>
                    {extraUserPrice !== null ? (
                      <div className="et-stepper-hint">
                        US${extraUserPrice}/mes por cada usuario adicional
                      </div>
                    ) : !plansLoading && !plansError ? (
                      <div className="et-stepper-hint" style={{ color: '#b45309' }}>
                        Tarifa por usuario adicional pendiente de cotización
                      </div>
                    ) : null}
                  </div>

                  <div
                    style={{
                      marginTop: '16px',
                      padding: '12px 14px',
                      borderRadius: '10px',
                      border: wantsMembershipsAddon ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
                      background: wantsMembershipsAddon ? '#eff6ff' : '#ffffff',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={wantsMembershipsAddon}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setWantsMembershipsAddon(checked);
                          if (checked) {
                            setAddonBranchesCount((prev) => Math.max(1, Math.min(prev, branchesCount)));
                          }
                        }}
                        style={{ marginTop: '3px', flexShrink: 0 }}
                      />
                      <span style={{ flex: 1 }}>
                        <span style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                          Agregar membresías para mis clientes
                        </span>
                        <span style={{ display: 'block', fontSize: '11.5px', color: '#475569', marginTop: '3px', lineHeight: 1.45 }}>
                          {addonBranchesPerBlock === 1
                            ? `Elige en cuántas sucursales ofrecerás membresías a tus clientes. Solo US$${addonUnitPrice}/mes por cada sucursal habilitada. La implementación y la integración con la pasarela de pago se cotizan por separado.`
                            : `Elige en cuántas sucursales ofrecerás membresías a tus clientes. Cada bloque de hasta ${addonBranchesPerBlock} sucursales por tan solo US$${addonUnitPrice} al mes. La implementación y la integración con la pasarela de pago se cotizan por separado.`}
                        </span>
                      </span>
                    </label>

                    {wantsMembershipsAddon && (
                      <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #bfdbfe' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: '#1e293b' }}>
                            Sucursales con Membresías B2C
                          </span>
                          <div className="et-stepper" style={{ margin: 0 }}>
                            <button
                              type="button"
                              className="et-stepper-btn"
                              aria-label="Disminuir sucursales con membresías"
                              disabled={effectiveAddonBranches <= 1}
                              onClick={() => setAddonBranchesCount((n) => Math.max(1, n - 1))}
                            >
                              −
                            </button>
                            <span className="et-stepper-val">{effectiveAddonBranches}</span>
                            <button
                              type="button"
                              className="et-stepper-btn"
                              aria-label="Aumentar sucursales con membresías"
                              disabled={effectiveAddonBranches >= branchesCount}
                              onClick={() =>
                                setAddonBranchesCount((n) => Math.min(branchesCount, n + 1))
                              }
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '14px', marginBottom: '12px' }}>
                    <div className="et-subtotal-row" style={{ marginBottom: '6px' }}>
                      <span className="et-subtotal-label">
                        Plan Principal ({branchesCount} {branchesCount === 1 ? 'sucursal' : 'sucursales'})
                      </span>
                      <span className="et-subtotal-val">
                        {plansError
                          ? 'Error de carga'
                          : branchesSubtotal !== null
                            ? `US$${branchesSubtotal}/mes`
                            : 'A consultar'}
                      </span>
                    </div>

                    <div className="et-subtotal-row" style={{ marginBottom: '6px' }}>
                      <span className="et-subtotal-label">
                        Usuarios adicionales ({extraUsersCount})
                      </span>
                      <span
                        className="et-subtotal-val"
                        style={extraUsersPendingQuote ? { color: '#b45309', fontSize: '12.5px' } : undefined}
                      >
                        {extraUsersCount === 0
                          ? 'US$0/mes'
                          : extraUsersPendingQuote
                            ? 'Pendiente de cotización'
                            : `US$${extraUsersSubtotal}/mes`}
                      </span>
                    </div>

                    {wantsMembershipsAddon && (
                      <>
                        <div className="et-subtotal-row" style={{ marginBottom: '6px' }}>
                          <span className="et-subtotal-label">
                            {addonBranchesPerBlock === 1
                              ? `Suscripciones y Membresías (${addonBlocksCount} ${addonBlocksCount === 1 ? 'sucursal' : 'sucursales'})`
                              : `Suscripciones y Membresías (${addonBlocksCount} ${addonBlocksCount === 1 ? 'bloque' : 'bloques'} · hasta ${addonBlocksCount * addonBranchesPerBlock} sucursales)`}
                          </span>
                          <span className="et-subtotal-val" style={{ color: '#2563eb' }}>
                            US${addonMonthlySubtotal}/mes
                          </span>
                        </div>
                        <div className="et-subtotal-row" style={{ marginBottom: '8px', fontSize: '12px' }}>
                          <span className="et-subtotal-label">
                            Implementación e integración pasarela
                          </span>
                          <span className="et-subtotal-val" style={{ fontSize: '12px', color: '#475569' }}>
                            Cotización por separado
                          </span>
                        </div>
                      </>
                    )}

                    <div className="et-subtotal-row" style={{ paddingTop: '8px', borderTop: '1px dashed #cbd5e1' }}>
                      <span className="et-subtotal-label" style={{ fontWeight: 700, color: '#0f172a' }}>
                        Total mensual
                      </span>
                      <span className="et-subtotal-val" style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', textAlign: 'right' }}>
                        {plansError
                          ? 'Error al cargar'
                          : totalEstimatedMonthly !== null
                            ? `US$${totalEstimatedMonthly}/mes`
                            : branchesSubtotal !== null && extraUsersPendingQuote
                              ? `US$${Number((branchesSubtotal + addonMonthlySubtotal).toFixed(2))}/mes + usuarios por cotizar`
                              : wantsMembershipsAddon
                                ? `Plan a consultar + US$${addonMonthlySubtotal}/mes`
                                : 'A consultar'}
                      </span>
                    </div>
                    <p style={{ fontSize: '12px', color: '#64748b', margin: '4px 0 0', textAlign: 'right' }}>
                      Pago automático cada 30 días, por adelantado.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="et-btn-primary et-cta-full"
                    onClick={(e) => openOnboardingModal('principal', e.currentTarget)}
                  >
                    Registrar mi empresa →
                  </button>
                  <p className="et-cta-sub">Revisa tu selección antes de continuar.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Sales Insight */}
        <section className="et-section" aria-labelledby="insight-heading">
          <div className="et-container et-insight-grid">
            <div className="et-insight-copy">
              <p className="et-eyebrow">TUS RESULTADOS, A LA VISTA</p>
              <h2 id="insight-heading" className="et-section-h2">
                Tu negocio,
                <br />
                en perspectiva.
              </h2>
              <p className="et-body">
                Consulta tus ventas y compara períodos. La información de tu operación, lista para
                tomar decisiones.
              </p>
              <a href="#planes" className="et-text-link">
                Todo conectado en tu plan →
              </a>
            </div>

            <div className="et-chart-card">
              <div className="et-chart-top">
                <div>
                  <div className="et-chart-label">Resumen de ventas</div>
                  <div className="et-chart-value">{activeChart.total}</div>
                </div>
                <div className="et-period-toggle" role="group" aria-label="Período del gráfico">
                  <button
                    type="button"
                    className={`et-period-btn ${chartPeriod === 'week' ? 'active' : ''}`}
                    aria-pressed={chartPeriod === 'week'}
                    onClick={() => {
                      setChartPeriod('week');
                      setActiveBarIdx(null);
                    }}
                  >
                    Semana
                  </button>
                  <button
                    type="button"
                    className={`et-period-btn ${chartPeriod === 'month' ? 'active' : ''}`}
                    aria-pressed={chartPeriod === 'month'}
                    onClick={() => {
                      setChartPeriod('month');
                      setActiveBarIdx(null);
                    }}
                  >
                    Mes
                  </button>
                </div>
              </div>

              <div className="et-bars-wrap">
                <div className="et-y-axis" aria-hidden="true">
                  {activeChart.yLabels.map((lbl) => (
                    <span key={lbl}>{lbl}</span>
                  ))}
                </div>
                <div className="et-bars-grid">
                  {activeChart.bars.map((bar, idx) => (
                    <div key={bar.label} className="et-bar-col">
                      <button
                        type="button"
                        className={`et-bar ${bar.peak || activeBarIdx === idx ? 'peak' : ''}`}
                        style={{ height: `${bar.pct}%` }}
                        aria-label={`${bar.label}: ${bar.value}`}
                        onMouseEnter={() => setActiveBarIdx(idx)}
                        onMouseLeave={() => setActiveBarIdx(null)}
                        onFocus={() => setActiveBarIdx(idx)}
                      />
                      <span className="et-bar-day">{bar.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="et-chart-footer">
                <span>
                  <span className="et-legend-dot" />
                  {activeBarIdx !== null
                    ? `${activeChart.bars[activeBarIdx].label}: ${activeChart.bars[activeBarIdx].value}`
                    : 'Ventas registradas'}
                </span>
                <span>Datos ilustrativos · Explora el gráfico</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Pre-footer & Footer */}
      <div className="et-prefooter">
        ¿Quieres conocerlo antes?
        <Link to="/contacto">Solicitar demostración</Link>
      </div>

      <footer className="et-footer">
        <div className="et-container et-footer-inner">
          <a href="#top" className="et-brand" style={{ fontSize: '18px' }}>
            <EtereasLogoMark className="et-brand-symbol" />
            <span>etereas.</span>
          </a>

          <span>Software de gestión empresarial</span>

          <div className="et-footer-links">
            <Link to="/contacto">Contacto</Link>
            <Link to="/terminos-y-condiciones" state={{ from: '/' }}>Términos</Link>
            <Link to="/politica-de-privacidad" state={{ from: '/' }}>Privacidad</Link>
          </div>
        </div>
      </footer>

      {/* Onboarding / Registration Modal (POST /api/public/onboarding) */}
      {
        isRegisterModalOpen && (
          <div
            className="et-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reg-modal-title"
            onClick={(e) => e.target === e.currentTarget && closeAllModals()}
          >
            <div className="et-modal-card" ref={activeModalRef}>
              <button
                type="button"
                className="et-modal-close"
                aria-label="Cerrar ventana"
                onClick={closeAllModals}
              >
                <X size={18} />
              </button>

              {regSuccess ? (
                <div>
                  <div className="et-alert-success" role="status">
                    ¡Tu empresa <strong>{businessName}</strong> ha sido registrada!
                  </div>
                  <h2 id="reg-modal-title">Completa el pago para activar tu empresa</h2>
                  <p className="et-login-subtitle" style={{ marginBottom: 14 }}>
                    {checkoutVerifying
                      ? 'Tarjeta registrada en CardNet. Procesando cobro y esperando confirmación...'
                      : 'Tu cuenta está creada en espera de pago. No podrás ingresar al sistema operativo hasta confirmar tu pago seguro con CardNet.'}
                  </p>
                  {pendingOrder && (() => {
                    const fx = pendingOrder.metadata?.fx_snapshot || null;
                    const hasTax = Number(pendingOrder.tax_minor || 0) > 0;
                    return (
                      <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, marginBottom: 16, fontSize: 13 }}>
                        <div><strong>Orden:</strong> #{pendingOrder.order_number}</div>
                        <div>
                          <strong>Plan Principal:</strong> {pendingOrder.branches_count} sucursal(es)
                          {pendingOrder.extra_users_count > 0 ? ` · ${pendingOrder.extra_users_count} usuario(s) extra` : ''}
                          {pendingOrder.memberships_addon_enabled ? ` · Add-on Membresías (${pendingOrder.addon_branches_count} suc.)` : ''}
                        </div>
                        {fx?.usd?.total_minor && (
                          <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid #e2e8f0', color: '#475569' }}>
                            <div><strong>Importe en USD:</strong> {formatOrderMoney(fx.usd.total_minor, 'USD')} USD / mes</div>
                          </div>
                        )}
                        <div style={{ color: '#475569', marginTop: 4 }}>
                          <strong>Impuestos aplicables:</strong>{' '}
                          {hasTax && fx?.usd?.tax_minor ? formatOrderMoney(fx.usd.tax_minor, 'USD') : 'US$ 0.00 (Exento)'}
                        </div>
                        <div style={{ marginTop: 6, fontWeight: 700, color: '#0f172a', fontSize: 14 }}>
                          Total exacto a cobrar: {formatOrderMoney(fx?.usd?.total_minor || pendingOrder.total_minor, 'USD')} (USD)
                        </div>
                      </div>
                    );
                  })()}
                  <div
                    role="note"
                    style={{
                      background: '#fffbeb',
                      border: '1px solid #fcd34d',
                      color: '#92400e',
                      borderRadius: 10,
                      padding: '10px 12px',
                      marginBottom: 14,
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    Pago real. Se realizará un cargo a tu tarjeta.
                  </div>
                  {checkoutErr && (
                    <div className="et-alert-error" role="alert" style={{ marginBottom: 12 }}>
                      {checkoutErr}
                    </div>
                  )}
                  {pendingOrder ? (
                    <button
                      type="button"
                      className="et-btn-primary et-cta-full"
                      disabled={checkoutBusy || checkoutVerifying}
                      onClick={async () => {
                        setCheckoutBusy(true);
                        setCheckoutErr('');
                        try {
                          const res = await fetch(`/api/saas/billing/checkout/orders/${pendingOrder.id}/initiate-cardnet`, {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            throw new Error(data.error || 'No se pudo iniciar el checkout con CardNet.');
                          }
                          if (data?.order) setPendingOrder(data.order);
                          await executeCardnetCheckout({
                            orderId: pendingOrder.id,
                            order: data.order || pendingOrder,
                            checkout: data.checkout,
                            onCheckoutOpening: () => {
                              // Desmontar el modal/backdrop de Landing antes de abrir el iframe de CardNet (capa modal única)
                              setIsRegisterModalOpen(false);
                            },
                            onVerifying: () => {
                              setCheckoutVerifying(true);
                              setIsRegisterModalOpen(true);
                            },
                            onCheckoutClosed: async () => {
                              // Restaurar el resumen y consultar el estado real de la orden sin crear duplicados
                              setCheckoutVerifying(false);
                              setIsRegisterModalOpen(true);
                              try {
                                const ordRes = await fetch(`/api/saas/billing/checkout/orders/${pendingOrder.id}`, {
                                  credentials: 'include',
                                });
                                if (ordRes.ok) {
                                  const ordData = await ordRes.json();
                                  if (ordData?.order) setPendingOrder(ordData.order);
                                }
                              } catch {
                                // ignore network refresh error
                              }
                            },
                            onActivated: () => {
                              setCheckoutVerifying(false);
                              window.location.href = '/';
                            },
                            onError: (msg) => {
                              setCheckoutVerifying(false);
                              setIsRegisterModalOpen(true);
                              setCheckoutErr(msg);
                            },
                          });
                        } catch (err) {
                          setCheckoutErr(err.message);
                        } finally {
                          setCheckoutBusy(false);
                        }
                      }}
                    >
                      {checkoutVerifying
                        ? 'Verificando pago...'
                        : checkoutBusy
                          ? 'Conectando con CardNet...'
                          : 'Pagar ahora con CardNet →'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="et-btn-primary et-cta-full"
                      onClick={() => {
                        window.location.href = '/mi-suscripcion';
                      }}
                    >
                      Ir a completar pago →
                    </button>
                  )}
                </div>
              ) : (
                <form onSubmit={handleRegisterStep} noValidate>
                  <p className="et-eyebrow" style={{ marginBottom: 6 }}>
                    ALTA DE EMPRESA · PASO {regStep} DE 3
                  </p>
                  <h2 id="reg-modal-title">
                    {regStep === 1 ? 'Registrar mi empresa' : regStep === 2 ? 'Datos de la empresa' : 'Resumen y acceso'}
                  </h2>
                  <div className="et-stepper-bars" aria-hidden="true">
                    <div className={`et-stepper-bar ${regStep >= 1 ? 'active' : ''}`} />
                    <div className={`et-stepper-bar ${regStep >= 2 ? 'active' : ''}`} />
                    <div className={`et-stepper-bar ${regStep >= 3 ? 'active' : ''}`} />
                  </div>

                  {regError && (
                    <div className="et-alert-error" role="alert">
                      {regError}
                    </div>
                  )}

                  {regStep === 1 && (
                    <>
                      <div className="et-field">
                        <label htmlFor="reg-owner-name">Nombre y apellido del propietario</label>
                        <input
                          id="reg-owner-name"
                          type="text"
                          className="et-input"
                          value={ownerName}
                          onChange={(e) => setOwnerName(e.target.value)}
                          placeholder="Ej. Laura Méndez"
                          required
                        />
                      </div>
                      <div className="et-field">
                        <label htmlFor="reg-owner-email">Correo electrónico</label>
                        <input
                          id="reg-owner-email"
                          type="email"
                          className="et-input"
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="laura@empresa.com"
                          required
                        />
                      </div>
                      <div className="et-field">
                        <label htmlFor="reg-owner-phone">Teléfono</label>
                        <input
                          id="reg-owner-phone"
                          type="tel"
                          className="et-input"
                          value={telefono}
                          onChange={(e) => setTelefono(e.target.value)}
                          placeholder="809-555-0100"
                          required
                        />
                      </div>
                    </>
                  )}

                  {regStep === 2 && (
                    <>
                      <div className="et-field">
                        <label htmlFor="reg-business-name">Nombre comercial de tu empresa</label>
                        <input
                          id="reg-business-name"
                          type="text"
                          className="et-input"
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          placeholder="Ej. Estudio Central"
                          required
                        />
                      </div>
                      <div className="et-field-row-2">
                        <div className="et-field">
                          <label htmlFor="reg-plan">Plan inicial</label>
                          <select
                            id="reg-plan"
                            className="et-input"
                            value="principal"
                            disabled
                          >
                            <option value="principal">Plan Principal</option>
                          </select>
                        </div>
                        <div className="et-field">
                          <label htmlFor="reg-rnc">RNC / Cédula (opcional)</label>
                          <input
                            id="reg-rnc"
                            type="text"
                            className="et-input"
                            value={rnc}
                            onChange={(e) => setRnc(e.target.value)}
                            placeholder="Opcional"
                          />
                        </div>
                      </div>
                      <div className="et-field">
                        <label htmlFor="reg-password">Contraseña de acceso</label>
                        <div className="et-input-wrap">
                          <input
                            id="reg-password"
                            type={showOwnerPassword ? 'text' : 'password'}
                            className="et-input has-toggle"
                            value={ownerPassword}
                            onChange={(e) => setOwnerPassword(e.target.value)}
                            placeholder="Mínimo 8 caracteres"
                            required
                          />
                          <button
                            type="button"
                            className="et-pass-toggle"
                            aria-label={showOwnerPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                            onClick={() => setShowOwnerPassword((v) => !v)}
                          >
                            {showOwnerPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {regStep === 3 && (
                    <>
                      <div className="et-summary-box">
                        <div>
                          <strong>Empresa:</strong> {businessName}
                        </div>
                        <div>
                          <strong>Propietario:</strong> {ownerName} ({regEmail})
                        </div>
                        <div>
                          <strong>Plan inicial:</strong>{' '}
                          {wantsMembershipsAddon
                            ? `Plan Principal + Add-on Suscripciones y Membresías (${effectiveAddonBranches} sucursal(es) · US$${addonMonthlySubtotal}/mes + implementación por separado)`
                            : 'Plan Principal (sin adicionales contratados)'}
                        </div>
                        <div>
                          <strong>Configuración solicitada:</strong> {branchesCount} sucursal(es),{' '}
                          {extraUsersCount} usuario(s) extra
                          {totalEstimatedMonthly !== null
                            ? ` — Total US$${totalEstimatedMonthly}/mes`
                            : branchesSubtotal !== null && extraUsersPendingQuote
                              ? ` — US$${Number((branchesSubtotal + addonMonthlySubtotal).toFixed(2))}/mes + usuarios adicionales por cotizar`
                              : ''}
                        </div>
                      </div>
                      <label className="et-checkbox-row">
                        <input
                          type="checkbox"
                          checked={acceptTerms}
                          onChange={(e) => setAcceptTerms(e.target.checked)}
                        />
                        <span>
                          Acepto los{' '}
                          <button
                            type="button"
                            ref={termsTriggerRef}
                            onClick={() => setShowTermsModal(true)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: '#2563eb',
                              textDecoration: 'underline',
                              fontWeight: 600,
                              fontSize: 'inherit',
                              cursor: 'pointer'
                            }}
                          >
                            Términos y Condiciones
                          </button>{' '}
                          y la{' '}
                          <Link to="/politica-de-privacidad" state={{ from: '/' }}>
                            Política de Privacidad
                          </Link>
                          .
                        </span>
                      </label>
                      <label className="et-checkbox-row" style={{ marginTop: 8 }}>
                        <input
                          type="checkbox"
                          id="reg-authorize-recurring"
                          checked={authorizeRecurring}
                          onChange={(e) => setAuthorizeRecurring(e.target.checked)}
                        />
                        <span>
                          Autorizo de forma separada el cobro recurrente automático de mi suscripción según la periodicidad contratada. Puedo cancelar en cualquier momento desde Mi suscripción.
                        </span>
                      </label>
                    </>
                  )}

                  <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                    {regStep > 1 && (
                      <button
                        type="button"
                        className="et-mobile-login-pill"
                        style={{ flex: 1, height: 44 }}
                        onClick={() => setRegStep((s) => Math.max(1, s - 1))}
                      >
                        Atrás
                      </button>
                    )}
                    <button
                      type="submit"
                      className="et-btn-primary"
                      style={{ flex: 2, height: 44 }}
                      disabled={regLoading}
                    >
                      {regStep < 3
                        ? 'Continuar →'
                        : regLoading
                          ? 'Creando espacio...'
                          : 'Confirmar registro →'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )
      }

      {/* Forgot Password Modal */}
      {
        showForgotModal && (
          <div
            className="et-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="forgot-modal-title"
            onClick={(e) => e.target === e.currentTarget && closeAllModals()}
          >
            <div className="et-modal-card" ref={activeModalRef}>
              <button
                type="button"
                className="et-modal-close"
                aria-label="Cerrar recuperación"
                onClick={closeAllModals}
              >
                <X size={18} />
              </button>
              <h2 id="forgot-modal-title">Recuperar contraseña</h2>
              <p className="et-login-subtitle">
                {forgotStep === 1
                  ? 'Ingresa tu correo o cédula para recibir un enlace seguro de recuperación.'
                  : 'Revisa tu bandeja de entrada (y spam) para abrir el enlace de restablecimiento.'}
              </p>

              {forgotError && (
                <div className="et-alert-error" role="alert">
                  {forgotError}
                </div>
              )}
              {forgotSuccess && (
                <div className="et-alert-success" role="status">
                  Contraseña actualizada correctamente. Ya puedes iniciar sesión.
                </div>
              )}

              {forgotStep === 1 ? (
                <form onSubmit={handleForgotPassword}>
                  <div className="et-field">
                    <label htmlFor="forgot-email">Correo o cédula</label>
                    <input
                      id="forgot-email"
                      type="text"
                      className="et-input"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="et-field">
                    <label htmlFor="forgot-tenant">Salón o empresa (opcional)</label>
                    <input
                      id="forgot-tenant"
                      type="text"
                      className="et-input"
                      placeholder="Nombre o slug del salón si usas el mismo correo en varios"
                      value={forgotTenant}
                      onChange={(e) => setForgotTenant(e.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="et-btn-primary et-cta-full"
                    disabled={forgotLoading}
                  >
                    {forgotLoading ? 'Enviando...' : 'Enviar enlace de recuperación →'}
                  </button>
                </form>
              ) : (
                <div>
                  <div className="et-alert-success" role="status" style={{ marginBottom: '16px' }}>
                    Si la cuenta existe en el sistema, hemos enviado un enlace de recuperación a tu correo registrado.
                  </div>
                  <button
                    type="button"
                    className="et-btn-primary et-cta-full"
                    onClick={closeAllModals}
                  >
                    Entendido
                  </button>
                </div>
              )}
            </div>
          </div>
        )
      }

      {/* Activation Modal */}
      {
        showActivation && (
          <div
            className="et-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="activation-modal-title"
            onClick={(e) => e.target === e.currentTarget && closeAllModals()}
          >
            <div className="et-modal-card" ref={activeModalRef}>
              <button
                type="button"
                className="et-modal-close"
                aria-label="Cerrar activación"
                onClick={closeAllModals}
              >
                <X size={18} />
              </button>
              <h2 id="activation-modal-title">Activar cuenta</h2>
              <p className="et-login-subtitle">
                Ingresa el código de activación enviado a tu correo.
              </p>
              {activationError && (
                <div className="et-alert-error" role="alert">
                  {activationError}
                </div>
              )}
              <form onSubmit={handleActivate}>
                <div className="et-field">
                  <label htmlFor="activation-code">Código de activación</label>
                  <input
                    id="activation-code"
                    type="text"
                    className="et-input"
                    value={activationCode}
                    onChange={(e) => setActivationCode(e.target.value)}
                    required
                  />
                </div>
                <button type="submit" className="et-btn-primary et-cta-full">
                  Activar cuenta →
                </button>
              </form>
            </div>
          </div>
        )
      }

      {
        showTermsModal && (
          <div
            className="et-modal-backdrop"
            role="presentation"
            style={{ zIndex: 10050 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) closeTermsModal();
            }}
          >
            <div
              ref={termsModalRef}
              className="et-modal-card et-modal-terms"
              role="dialog"
              aria-modal="true"
              aria-labelledby="landing-terms-modal-title"
              tabIndex={-1}
              style={{
                maxWidth: '860px',
                width: '95vw',
                maxHeight: '88vh',
                display: 'flex',
                flexDirection: 'column',
                padding: 0,
                overflow: 'hidden',
                backgroundColor: '#ffffff',
                color: '#0f172a',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '18px 24px',
                  borderBottom: '1px solid #e2e8f0',
                  backgroundColor: '#ffffff',
                  flexShrink: 0,
                }}
              >
                <h2 id="landing-terms-modal-title" style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, color: '#0f172a' }}>
                  Términos y Condiciones de Uso de Etereas
                </h2>
                <button
                  type="button"
                  onClick={closeTermsModal}
                  aria-label="Cerrar Términos y Condiciones"
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    width: '34px',
                    height: '34px',
                    fontSize: '1.25rem',
                    lineHeight: 1,
                    color: '#0f172a',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  ×
                </button>
              </div>
              <div style={{ overflowY: 'auto', padding: '24px', flex: 1, backgroundColor: '#ffffff' }}>
                <TermsDocumentContent version="v2026.1" />
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: '12px',
                  padding: '14px 24px',
                  borderTop: '1px solid #e2e8f0',
                  backgroundColor: '#f8fafc',
                  flexShrink: 0,
                }}
              >
                <button
                  type="button"
                  onClick={closeTermsModal}
                  style={{
                    padding: '10px 20px',
                    fontWeight: 600,
                    fontSize: '0.9375rem',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    cursor: 'pointer',
                  }}
                >
                  ← Volver
                </button>
              </div>
            </div>
          </div>
        )
      }
    </div >
  );
};

export default Landing;
