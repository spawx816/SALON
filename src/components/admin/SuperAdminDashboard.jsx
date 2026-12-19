import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Building2, Users, Layers, ShieldCheck, Plus, CheckCircle2,
  XCircle, ToggleLeft, ToggleRight, Search, RefreshCw, Sparkles,
  Store, AlertCircle, FileText, Database, ArrowUpRight, DollarSign,
  Package, Crown, Check, X, Edit3, Settings, ShieldAlert, ChevronRight, CreditCard, Mail, Send,
  Shield, Lock, Unlock, KeyRound
} from 'lucide-react';
import { dataService } from '../../utils/dataService';

export default function SuperAdminDashboard({ initialTab = 'tenants' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState(initialTab || 'tenants'); // 'tenants' | 'plans' | 'invoices' | 'payments' | 'security' | 'branches' | 'contacts' | 'addon-requests' | 'pricing-settings' | 'email' | 'vendedores'

  useEffect(() => {
    const queryTab = new URLSearchParams(location.search).get('tab');
    const validQueryTabs = ['tenants', 'plans', 'invoices', 'payments', 'security', 'branches', 'contacts', 'addon-requests', 'pricing-settings', 'email', 'vendedores'];
    if (queryTab && validQueryTabs.includes(queryTab)) {
      setActiveTab(queryTab);
    } else if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, location.search]);
  const [metrics, setMetrics] = useState({
    total_tenants: 0,
    active_tenants: 0,
    suspended_tenants: 0,
    cancelling_tenants: 0,
    total_branches: 0,
    total_users: 0,
    mrr: 0,
    mrr_by_currency: {}
  });
  const [tenants, setTenants] = useState([]);
  const [plans, setPlans] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [paymentAttempts, setPaymentAttempts] = useState([]);
  const [paymentAttemptsSummary, setPaymentAttemptsSummary] = useState({
    total: 0,
    approved: 0,
    declined: 0,
    abandoned_or_pending: 0,
    needs_attention: 0,
    approved_total_dop: 0,
    approved_total_usd: 0,
  });
  const [branches, setBranches] = useState([]);
  const [contactMessages, setContactMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState('');
  const [actionMessage, setActionMessage] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);

  // Filtros y paginación
  const [tenantPage, setTenantPage] = useState(1);
  const [subStatusFilter, setSubStatusFilter] = useState('all');
  const [invStatusFilter, setInvStatusFilter] = useState('all');
  const [billingSearch, setBillingSearch] = useState('');
  const [subPage, setSubPage] = useState(1);
  const [invPage, setInvPage] = useState(1);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');
  const [paymentSourceFilter, setPaymentSourceFilter] = useState('all');
  const [paymentTenantFilter, setPaymentTenantFilter] = useState('all');
  const [paymentPage, setPaymentPage] = useState(1);
  const [selectedPaymentAttempt, setSelectedPaymentAttempt] = useState(null);
  const [branchPage, setBranchPage] = useState(1);
  const [branchSearch, setBranchSearch] = useState('');
  const [branchStatusFilter, setBranchStatusFilter] = useState('all');
  const [contactSearch, setContactSearch] = useState('');
  const [contactPage, setContactPage] = useState(1);
  const [tenantStatusFilter, setTenantStatusFilter] = useState('all'); // 'all' | 'active' | 'cancelling' | 'pending' | 'past_due' | 'suspended' | 'cancelled'
  const [addonRequests, setAddonRequests] = useState([]);
  const PAGE_SIZE = 10;

  // Modales
  const [isNewTenantModalOpen, setIsNewTenantModalOpen] = useState(false);
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [vendedorPasswordModal, setVendedorPasswordModal] = useState(null); // { vendedor, password, confirmPassword, saving, error }
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Seguridad y Auditoría Control Plane (lazy loaded)
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityError, setSecurityError] = useState('');
  const [securityLoaded, setSecurityLoaded] = useState(false);
  const [loginAttempts, setLoginAttempts] = useState([]);
  const [blockedIps, setBlockedIps] = useState([]);
  const [blockedAccounts, setBlockedAccounts] = useState([]);
  const [platformAuditLogs, setPlatformAuditLogs] = useState([]);
  const [securitySearch, setSecuritySearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [unblockingKey, setUnblockingKey] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null); // { title, description, requireReason, reason, onConfirm }
  const [graceModal, setGraceModal] = useState(null); // { tenantId, businessName, additionalDays, reason }
  const [dgiiModalTenant, setDgiiModalTenant] = useState(null);
  const [dgiiConfigMeta, setDgiiConfigMeta] = useState(null);
  const [dgiiForm, setDgiiForm] = useState({
    enabled: false,
    environment: 'disabled',
    rnc_emisor: '',
    razon_social: '',
    nombre_comercial: '',
    sucursal_code: '01',
    direccion_emisor: '',
    municipio: '',
    provincia: '',
    telefono_emisor: '',
    correo_emisor: '',
    reception_slug: '',
    cert_password: '',
    cert_p12_base64: '',
    cert_filename: '',
    clear_certificate: false,
  });
  const [dgiiLoading, setDgiiLoading] = useState(false);
  const [dgiiSaving, setDgiiSaving] = useState(false);
  const [dgiiTesting, setDgiiTesting] = useState(false);
  const [dgiiTestResult, setDgiiTestResult] = useState(null);
  const [dgiiError, setDgiiError] = useState('');
  const [dgiiMessage, setDgiiMessage] = useState('');

  const handleOpenDgiiModal = async (tenant) => {
    setDgiiModalTenant(tenant);
    setDgiiConfigMeta(null);
    setDgiiTestResult(null);
    setDgiiError('');
    setDgiiMessage('');
    setDgiiLoading(true);
    try {
      const meta = await dataService.getTenantDgiiConfig(tenant.id);
      setDgiiConfigMeta(meta);
      setDgiiForm({
        enabled: Boolean(meta.enabled),
        environment: meta.environment || 'disabled',
        rnc_emisor: meta.rnc_emisor || '',
        razon_social: meta.razon_social || tenant.business_name || '',
        nombre_comercial: meta.nombre_comercial || tenant.business_name || '',
        sucursal_code: meta.sucursal_code || '01',
        direccion_emisor: meta.direccion_emisor || '',
        municipio: meta.municipio || '',
        provincia: meta.provincia || '',
        telefono_emisor: meta.telefono_emisor || '',
        correo_emisor: meta.correo_emisor || '',
        reception_slug: meta.reception_slug || tenant.slug || '',
        cert_password: '',
        cert_p12_base64: '',
        cert_filename: '',
        clear_certificate: false,
      });
    } catch (err) {
      setDgiiError(err?.message || 'No se pudo cargar la configuración e-CF de esta empresa.');
    } finally {
      setDgiiLoading(false);
    }
  };

  const handleDgiiP12File = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 380 * 1024) {
      setDgiiError('El archivo .p12/.pfx excede el tamaño máximo permitido (380 KB).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setDgiiForm((prev) => ({
        ...prev,
        cert_p12_base64: base64,
        cert_filename: file.name,
        clear_certificate: false,
      }));
      setDgiiError('');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveDgiiConfig = async (e) => {
    e.preventDefault();
    if (!dgiiModalTenant) return;
    setDgiiSaving(true);
    setDgiiError('');
    setDgiiMessage('');
    try {
      const payload = { ...dgiiForm };
      if (!payload.cert_p12_base64) delete payload.cert_p12_base64;
      if (!payload.cert_filename) delete payload.cert_filename;
      if (!payload.cert_password) delete payload.cert_password;
      const res = await dataService.updateTenantDgiiConfig(dgiiModalTenant.id, payload);
      setDgiiConfigMeta(res.config);
      setDgiiForm((prev) => ({
        ...prev,
        enabled: Boolean(res.config?.enabled),
        environment: res.config?.environment || prev.environment,
        reception_slug: res.config?.reception_slug || prev.reception_slug,
        cert_password: '',
        cert_p12_base64: '',
        cert_filename: '',
        clear_certificate: false,
      }));
      setDgiiMessage(res.message || 'Configuración e-CF guardada correctamente.');
      await loadAllData();
    } catch (err) {
      setDgiiError(err?.message || 'Error guardando la configuración e-CF.');
    } finally {
      setDgiiSaving(false);
    }
  };

  const handleTestDgiiConfig = async () => {
    if (!dgiiModalTenant) return;
    setDgiiTesting(true);
    setDgiiError('');
    setDgiiTestResult(null);
    try {
      const res = await dataService.testTenantDgiiConfig(dgiiModalTenant.id);
      setDgiiTestResult(res.result);
    } catch (err) {
      setDgiiError(err?.message || 'Error probando el certificado digital.');
    } finally {
      setDgiiTesting(false);
    }
  };

  const copyToClipboard = (text, label) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => {
      setDgiiMessage(`${label} copiado al portapapeles.`);
    }).catch(() => {});
  };

  // Formulario nueva empresa
  const [tenantFormData, setTenantFormData] = useState({
    business_name: '',
    legal_name: '',
    rnc: '',
    slug: '',
    email: '',
    phone: '',
    currency: 'DOP',
    plan_id: '',
    licensed_branches: 1,
    extra_user_seats: 0,
    has_memberships: false,
    send_payment_link: true,
    owner_name: '',
    owner_password: ''
  });

  // Formulario constructor de planes
  const [planFormData, setPlanFormData] = useState({
    name: '',
    code: '',
    description: '',
    price_per_branch: 99.00,
    users_per_branch: 3,
    extra_user_price: 30.00,
    billing_cycle: 'monthly',
    is_public: true,
    is_active: true,
    included_features: {
      pos: true,
      inventory: true,
      payroll: true,
      attendance: true,
      dgii_ecf: true,
      reports: true,
      services_catalog: true,
      clients: true,
      cash_registers: true,
      memberships: false // Desacoplado por defecto, Add-on
    }
  });

  // Tasa de cambio manual USD -> DOP (exclusivo SuperAdmin)
  const [fxRateData, setFxRateData] = useState({ current: null, history: [] });
  const [fxRateInput, setFxRateInput] = useState('');
  const [fxReasonInput, setFxReasonInput] = useState('');
  const [fxSaving, setFxSaving] = useState(false);
  const [fxError, setFxError] = useState('');
  const [fxSuccess, setFxSuccess] = useState('');

  // Correo del Sistema (SMTP Global de Plataforma)
  const [emailSettings, setEmailSettings] = useState({
    smtp_host: '',
    smtp_port: 587,
    smtp_user: '',
    smtp_pass: '',
    smtp_from: 'Etereas',
    smtp_secure: false,
    has_password: false,
  });
  const [emailTestTo, setEmailTestTo] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailTesting, setEmailTesting] = useState(false);

  // Parámetros Comerciales y Precios SaaS (SuperAdmin)
  const [pricingSettings, setPricingSettings] = useState({
    principal_price_usd: 99,
    principal_reference_price_usd: 149,
    principal_branches_included: 1,
    extra_branch_price_usd: 99,
    users_per_branch: 3,
    extra_user_price_usd: 30,
    memberships_addon_price_usd: 99,
    memberships_addon_branches_per_block: 1,
    updated_by_email: null,
    updated_at: null,
  });
  const [pricingSaving, setPricingSaving] = useState(false);

  // Vendedores de Plataforma
  const [vendedores, setVendedores] = useState([]);
  const [vendedoresLoading, setVendedoresLoading] = useState(false);
  const [newVendedor, setNewVendedor] = useState({ name: '', email: '', password: '' });
  const [creatingVendedor, setCreatingVendedor] = useState(false);
  const [vendedorError, setVendedorError] = useState('');

  const loadVendedores = async () => {
    setVendedoresLoading(true);
    try {
      const res = await fetch('/api/saas/vendedores', { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.vendedores)) {
        setVendedores(data.vendedores);
      }
    } catch (_) {
      // ignore
    } finally {
      setVendedoresLoading(false);
    }
  };

  useEffect(() => {
    loadVendedores();
  }, []);

  const handleCreateVendedor = async (e) => {
    e.preventDefault();
    setVendedorError('');
    setCreatingVendedor(true);
    try {
      const res = await fetch('/api/saas/vendedores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(newVendedor),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo crear el vendedor.');
      setNewVendedor({ name: '', email: '', password: '' });
      showNotification(`Vendedor "${data.vendedor?.name || newVendedor.name}" creado exitosamente.`);
      await loadVendedores();
    } catch (err) {
      setVendedorError(err.message);
    } finally {
      setCreatingVendedor(false);
    }
  };

  const handleToggleVendedorStatus = async (v) => {
    const nextActive = !Boolean(v.is_active);
    try {
      const res = await fetch(`/api/saas/vendedores/${v.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ is_active: nextActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el estado.');
      showNotification(`Vendedor ${nextActive ? 'activado' : 'desactivado'} correctamente.`);
      await loadVendedores();
    } catch (err) {
      showError(err.message);
    }
  };

  const handleResetVendedorPassword = (v) => {
    setVendedorPasswordModal({
      vendedor: v,
      password: '',
      confirmPassword: '',
      saving: false,
      error: '',
    });
  };

  const handleSubmitVendedorPassword = async (e) => {
    e.preventDefault();
    if (!vendedorPasswordModal?.vendedor) return;
    const { vendedor, password, confirmPassword } = vendedorPasswordModal;
    if (!password || password.length < 6) {
      setVendedorPasswordModal(prev => ({ ...prev, error: 'La contraseña debe tener al menos 6 caracteres.' }));
      return;
    }
    if (password !== confirmPassword) {
      setVendedorPasswordModal(prev => ({ ...prev, error: 'Las contraseñas no coinciden.' }));
      return;
    }
    setVendedorPasswordModal(prev => ({ ...prev, saving: true, error: '' }));
    try {
      const res = await fetch(`/api/saas/vendedores/${vendedor.id}/password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo cambiar la contraseña.');
      setVendedorPasswordModal(null);
      showNotification(`Contraseña de ${vendedor.name} actualizada correctamente.`);
    } catch (err) {
      setVendedorPasswordModal(prev => ({ ...prev, saving: false, error: err.message || 'No se pudo cambiar la contraseña.' }));
    }
  };

  const loadSecurityData = async () => {
    setSecurityLoading(true);
    setSecurityError('');
    try {
      const [attemptsRes, auditRes] = await Promise.all([
        dataService.getSaasSecurityLoginAttempts(150),
        dataService.getSaasSecurityAuditLogs(150),
      ]);
      setLoginAttempts(Array.isArray(attemptsRes?.attempts) ? attemptsRes.attempts : []);
      setBlockedIps(Array.isArray(attemptsRes?.blockedIps) ? attemptsRes.blockedIps : []);
      setBlockedAccounts(Array.isArray(attemptsRes?.blockedAccounts) ? attemptsRes.blockedAccounts : []);
      setPlatformAuditLogs(Array.isArray(auditRes) ? auditRes : (Array.isArray(auditRes?.logs) ? auditRes.logs : []));
      setSecurityLoaded(true);
    } catch (err) {
      setSecurityError(err.message || 'No se pudo cargar la información de seguridad y auditoría.');
    } finally {
      setSecurityLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'security' && !securityLoaded && !securityLoading) {
      loadSecurityData();
    }
  }, [activeTab, securityLoaded, securityLoading]);

  const handleUnblockIp = async (ip) => {
    setUnblockingKey(`ip:${ip}`);
    try {
      const res = await dataService.unblockSaasIp(ip);
      showNotification(res?.message || `IP ${ip} desbloqueada correctamente.`);
      await loadSecurityData();
    } catch (err) {
      showError(err.message || 'Error al desbloquear IP.');
    } finally {
      setUnblockingKey(null);
    }
  };

  const handleUnblockAccount = async (accountIdentifier) => {
    setUnblockingKey(`acc:${accountIdentifier}`);
    try {
      const res = await dataService.unblockSaasAccount(accountIdentifier);
      showNotification(res?.message || `Cuenta ${accountIdentifier} desbloqueada correctamente.`);
      await loadSecurityData();
    } catch (err) {
      showError(err.message || 'Error al desbloquear cuenta.');
    } finally {
      setUnblockingKey(null);
    }
  };

  const selectTab = (tabKey) => {
    setActiveTab(tabKey);
    if (tabKey === 'tenants') navigate('/saas/salones');
    else if (tabKey === 'plans') navigate('/saas/planes');
    else if (tabKey === 'invoices') navigate('/saas/facturacion');
    else if (tabKey === 'payments') navigate('/saas/pagos');
    else if (tabKey === 'security') navigate('/saas/seguridad');
    else navigate(`/saas?tab=${encodeURIComponent(tabKey)}`);
    if (tabKey === 'vendedores') {
      loadVendedores();
    } else if (tabKey === 'security') {
      loadSecurityData();
    }
  };

  const formatMembershipsPricingSummary = () => {
    const price = Number(pricingSettings.memberships_addon_price_usd ?? 99);
    const perBlock = Math.max(1, parseInt(pricingSettings.memberships_addon_branches_per_block, 10) || 1);
    return perBlock === 1
      ? `US$${price}/mes por sucursal habilitada`
      : `US$${price}/mes por bloque de hasta ${perBlock} sucursales`;
  };

  const fetchData = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [mRes, tRes, pRes, sRes, iRes, bRes, cRes, arRes, paRes] = await Promise.allSettled([
        dataService.getSaasMetrics(),
        dataService.getSaasTenants(),
        dataService.getSaasPlans(false),
        dataService.getSaasPlatformSubscriptions(),
        dataService.getSaasPlatformInvoices(),
        dataService.getSaasBranches(),
        dataService.getContactMessages(),
        dataService.getSaasAddonRequests(),
        dataService.getSaasPaymentAttempts({ limit: 300 })
      ]);

      const failures = [];
      if (mRes.status === 'fulfilled' && mRes.value) setMetrics(mRes.value);
      else if (mRes.status === 'rejected') failures.push(`Métricas: ${mRes.reason?.message}`);

      if (tRes.status === 'fulfilled' && Array.isArray(tRes.value)) setTenants(tRes.value);
      else if (tRes.status === 'rejected') failures.push(`Empresas: ${tRes.reason?.message}`);

      if (pRes.status === 'fulfilled' && Array.isArray(pRes.value)) {
        setPlans(pRes.value);
        const defPlan =
          pRes.value.find(p => String(p.code || '').trim().toUpperCase() === 'PRINCIPAL') ||
          pRes.value.find(p => p.is_public) ||
          pRes.value[0];
        if (defPlan?.id) {
          setTenantFormData(prev => (prev.plan_id ? prev : { ...prev, plan_id: String(defPlan.id) }));
        }
      }
      else if (pRes.status === 'rejected') failures.push(`Planes: ${pRes.reason?.message}`);

      if (sRes.status === 'fulfilled') setSubscriptions(Array.isArray(sRes.value?.subscriptions) ? sRes.value.subscriptions : []);
      else if (sRes.status === 'rejected') failures.push(`Suscripciones: ${sRes.reason?.message}`);

      if (iRes.status === 'fulfilled') setInvoices(Array.isArray(iRes.value?.invoices) ? iRes.value.invoices : []);
      else if (iRes.status === 'rejected') failures.push(`Facturas: ${iRes.reason?.message}`);

      if (bRes.status === 'fulfilled') setBranches(Array.isArray(bRes.value?.branches) ? bRes.value.branches : []);
      else if (bRes.status === 'rejected') failures.push(`Sedes: ${bRes.reason?.message}`);

      if (cRes.status === 'fulfilled') setContactMessages(Array.isArray(cRes.value) ? cRes.value : (cRes.value?.messages || []));
      else if (cRes.status === 'rejected') failures.push(`Contactos: ${cRes.reason?.message}`);

      if (arRes.status === 'fulfilled') setAddonRequests(Array.isArray(arRes.value?.requests) ? arRes.value.requests : []);
      else if (arRes.status === 'rejected') failures.push(`Solicitudes Add-on: ${arRes.reason?.message}`);

      if (paRes.status === 'fulfilled' && paRes.value) {
        setPaymentAttempts(Array.isArray(paRes.value.attempts) ? paRes.value.attempts : []);
        if (paRes.value.summary) setPaymentAttemptsSummary(paRes.value.summary);
      } else if (paRes.status === 'rejected') {
        failures.push(`Intentos de pago: ${paRes.reason?.message}`);
      }

      try {
        const pricingCfg = await dataService.getSaasPricingSettings();
        if (pricingCfg?.settings) {
          setPricingSettings({
            principal_price_usd: Number(pricingCfg.settings.principal_price_usd ?? 99),
            principal_reference_price_usd: Number(pricingCfg.settings.principal_reference_price_usd ?? 149),
            principal_branches_included: Number(pricingCfg.settings.principal_branches_included ?? 1),
            extra_branch_price_usd: Number(pricingCfg.settings.extra_branch_price_usd ?? 99),
            users_per_branch: Number(pricingCfg.settings.users_per_branch ?? 3),
            extra_user_price_usd: Number(pricingCfg.settings.extra_user_price_usd ?? 30),
            memberships_addon_price_usd: Number(pricingCfg.settings.memberships_addon_price_usd ?? 99),
            memberships_addon_branches_per_block: Number(pricingCfg.settings.memberships_addon_branches_per_block ?? 1),
            updated_by_email: pricingCfg.settings.updated_by_email || null,
            updated_at: pricingCfg.settings.updated_at || null,
          });
        }
      } catch {
        // Ignore non-blocking pricing settings fetch failure
      }

      try {
        const smtpCfg = await dataService.getSaasEmailSettings();
        if (smtpCfg) {
          setEmailSettings({
            smtp_host: smtpCfg.smtp_host || '',
            smtp_port: smtpCfg.smtp_port || 587,
            smtp_user: smtpCfg.smtp_user || '',
            smtp_pass: '',
            smtp_from: smtpCfg.smtp_from || 'Etereas',
            smtp_secure: Boolean(smtpCfg.smtp_secure || Number(smtpCfg.smtp_port) === 465),
            has_password: Boolean(smtpCfg.has_password),
          });
        }
      } catch {
        // Ignore non-blocking email settings fetch failure
      }

      try {
        const fxRes = await fetch('/api/saas/fx-rate', { credentials: 'include' });
        if (fxRes.ok) {
          const fxJson = await fxRes.json();
          setFxRateData({
            current: fxJson.current || null,
            history: Array.isArray(fxJson.history) ? fxJson.history : [],
          });
          if (fxJson.current?.rateFormatted) {
            setFxRateInput(String(fxJson.current.rateFormatted));
          }
        }
      } catch (_) {
        // No bloquear el dashboard si el endpoint FX aún no está disponible
      }

      if (failures.length > 0) {
        setLoadError(failures.join(' | '));
      }
    } catch (err) {
      setLoadError(err.message || 'Error al cargar datos de SaaS');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const showNotification = (msg) => {
    setErrorMessage(null);
    setActionMessage(msg);
    setTimeout(() => setActionMessage(null), 4000);
  };

  const showError = (msg) => {
    setErrorMessage(msg);
    setTimeout(() => setErrorMessage(null), 6000);
  };

  const [generatedPaymentLink, setGeneratedPaymentLink] = useState(null);
  const [generatingPaymentLinkId, setGeneratingPaymentLinkId] = useState(null);

  const handleSaveFxRate = async (e) => {
    e.preventDefault();
    setFxError('');
    setFxSuccess('');
    const normalized = String(fxRateInput || '').trim().replace(',', '.');
    if (!/^\d+(?:\.\d{1,4})?$/.test(normalized) || Number(normalized) <= 0) {
      setFxError('Ingresa una tasa positiva válida con hasta 4 decimales (ej. 60 o 60.2500).');
      return;
    }
    setFxSaving(true);
    try {
      const res = await fetch('/api/saas/fx-rate', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rate: normalized,
          reason: fxReasonInput.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo actualizar la tasa de cambio.');
      }
      setFxRateData((prev) => ({
        current: data.current || prev.current,
        history: data.historyEntry ? [data.historyEntry, ...(prev.history || [])] : prev.history,
      }));
      if (data.current?.rateFormatted) {
        setFxRateInput(String(data.current.rateFormatted));
      }
      setFxReasonInput('');
      setFxSuccess(`Tasa actualizada a RD$${data.current?.rateFormatted || normalized} por US$1.`);
    } catch (err) {
      setFxError(err.message || 'Error al guardar la tasa USD → DOP.');
    } finally {
      setFxSaving(false);
    }
  };

  const handleGeneratePaymentLink = async (tenant) => {
    setGeneratingPaymentLinkId(tenant.id);
    try {
      const licensedBranchesCount = Math.max(1, Number(tenant.licensed_branches ?? tenant.branches_count ?? 1));
      const wantsPaidAddon = Boolean(tenant.has_memberships && tenant.memberships_source !== 'legacy_pro_transition');
      const res = await fetch(`/api/saas/tenants/${tenant.id}/payment-links`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchesCount: licensedBranchesCount,
          extraUsersCount: Math.max(0, Number(tenant.extra_user_seats || 0)),
          wantsMembershipsAddon: wantsPaidAddon,
          addonBranchesCount: wantsPaidAddon
            ? Math.max(1, Number(tenant.memberships_enabled_branch_count || licensedBranchesCount))
            : 0,
          note: 'Enlace de pago generado desde consola SuperAdmin',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo generar el enlace de pago');
      }
      const targetOwnerEmail = data.ownerEmail || tenant.owner_email || tenant.email || '';
      const paymentCheckoutUrl = data.paymentUrl || (data.paymentPath ? `${window.location.origin}${data.paymentPath}` : null);
      const loginFallbackUrl = targetOwnerEmail
        ? `${window.location.origin}/login?email=${encodeURIComponent(targetOwnerEmail)}`
        : `${window.location.origin}/login`;
      setGeneratedPaymentLink({
        tenantName: data.tenantName || tenant.business_name,
        ownerEmail: targetOwnerEmail,
        orderNumber: data.order?.order_number,
        totalMinor: data.order?.total_minor,
        currency: data.order?.currency || 'USD',
        url: paymentCheckoutUrl || loginFallbackUrl,
        loginUrl: loginFallbackUrl,
        isPaymentCheckout: Boolean(paymentCheckoutUrl),
        generatedPassword: null,
        emailSent: Boolean(data.emailSent),
      });
      showNotification(
        data.emailSent
          ? `Enlace de pago generado y enviado por correo a ${data.ownerEmail || tenant.owner_email || tenant.business_name}.`
          : `Enlace de pago generado para ${tenant.business_name}.`
      );
    } catch (err) {
      showError(err.message);
    } finally {
      setGeneratingPaymentLinkId(null);
    }
  };

  // Toggle Add-on / Module
  const handleToggleModule = (tenantId, currentTenant, moduleName) => {
    const updatedValue = !currentTenant[moduleName];
    if (moduleName === 'has_memberships') {
      const tenantBranches = Array.isArray(currentTenant.tenant_branches) ? currentTenant.tenant_branches : [];
      const activeBranches = tenantBranches.filter(b => b.is_active !== false);
      const defaultSelectedIds = activeBranches.length > 0
        ? activeBranches.map(b => b.id)
        : tenantBranches.map(b => b.id);

      setConfirmModal({
        title: updatedValue ? 'Activar Add-on Suscripciones/Membresías' : 'Desactivar Add-on Suscripciones/Membresías',
        description: updatedValue
          ? `Se habilitará el add-on B2C (${formatMembershipsPricingSummary()}) para "${currentTenant.business_name}".`
          : `Se desactivará el add-on B2C para "${currentTenant.business_name}". Los datos e historial se conservarán intactos.`,
        requireReason: true,
        reason: updatedValue ? 'Activación comercial desde Control Plane' : 'Desactivación desde Control Plane',
        branchOptions: updatedValue ? tenantBranches : null,
        selectedBranchIds: updatedValue ? defaultSelectedIds : [],
        onConfirm: async (reason, selectedBranchIds) => {
          const payload = {
            enabled: updatedValue,
            reason: reason || 'Cambio desde Control Plane',
            source: 'commercial_addon',
          };
          if (updatedValue && Array.isArray(tenantBranches) && tenantBranches.length > 0) {
            payload.branchIds = selectedBranchIds;
          }
          const res = await dataService.setTenantAddon(tenantId, 'memberships', payload);
          const addon = res?.addon || {};
          setTenants(prev => prev.map(row => (
            row.id === tenantId
              ? {
                ...row,
                has_memberships: Boolean(addon.active ?? updatedValue),
                memberships_source: addon.source || (updatedValue ? 'commercial_addon' : 'none'),
                memberships_reason: addon.reason || null,
                memberships_expires_at: addon.expiresAt || null,
                memberships_branch_ids: Array.isArray(addon.branchIds) ? addon.branchIds : [],
                memberships_branches: Array.isArray(addon.branches) ? addon.branches : [],
                memberships_enabled_branch_count: Number(addon.enabledBranchCount || 0),
                memberships_is_legacy_transition: Boolean(addon.isLegacyTransition)
              }
              : row
          )));
          showNotification(`Add-on de Membresías ${addon.active ? 'activado' : 'desactivado'}.`);
          await fetchData();
        }
      });
      return;
    }

    (async () => {
      try {
        await dataService.updateTenantModules(tenantId, {
          modules_config: { dgii_ecf: updatedValue }
        });
        showNotification(`Módulo "${moduleName}" actualizado.`);
        setTenants(prev => prev.map(t => t.id === tenantId ? { ...t, [moduleName]: updatedValue } : t));
      } catch (err) {
        showError(`Error al actualizar módulo: ${err.message}`);
      }
    })();
  };

  // Toggle Tenant Status with Confirmation Modal
  const handleToggleStatus = (tenantId, currentStatus, businessName, explicitTargetStatus = null) => {
    const isCurrentlyActive = currentStatus === 'active';
    const isPendingPayment = currentStatus === 'pending';
    const newStatus = explicitTargetStatus || (isCurrentlyActive ? 'suspended' : 'active');
    setConfirmModal({
      title: newStatus === 'suspended'
        ? `Suspender a "${businessName || 'Empresa'}"`
        : isPendingPayment
          ? `Activar manualmente a "${businessName || 'Empresa'}"`
          : `Reactivar a "${businessName || 'Empresa'}"`,
      description: newStatus === 'suspended'
        ? 'La suscripción pasará a estado suspendido de inmediato, desactivará la auto-renovación y bloqueará el acceso operativo de la empresa.'
        : isPendingPayment
          ? 'Atención: esta empresa aún figura como pendiente de pago inicial en CardNet. Si la activas manualmente, podrá operar sin haber completado su enlace de pago ni registrado tarjeta.'
          : 'La suscripción volverá a estado activo, se cancelará cualquier proceso de baja pendiente y se reactivará la auto-renovación.',
      requireReason: true,
      reason: newStatus === 'suspended'
        ? 'Suspensión administrativa desde Control Plane'
        : isPendingPayment
          ? 'Activación administrativa manual desde Control Plane'
          : 'Reactivación administrativa desde Control Plane',
      onConfirm: async (reason) => {
        await dataService.updateTenantStatus(tenantId, newStatus, reason);
        showNotification(`Estado de la empresa cambiado a "${newStatus === 'active' ? 'Activo' : 'Suspendido'}".`);
        fetchData();
      }
    });
  };

  // Ajuste rápido de sucursales autorizadas
  const handleAdjustBranches = async (tenant, delta) => {
    const newBranches = Math.max(1, (parseInt(tenant.licensed_branches, 10) || 1) + delta);
    try {
      const res = await dataService.updateTenantLicensing(tenant.id, { licensed_branches: newBranches });
      showNotification(`Licencias de sucursal de "${tenant.business_name}" actualizadas a ${newBranches}.`);
      setTenants(prev => prev.map(t => {
        if (t.id !== tenant.id) return t;
        const computedMaxUsers = res.max_users ?? ((newBranches * (parseInt(t.plan_users_per_branch, 10) || 3)) + (parseInt(t.extra_user_seats, 10) || 0));
        return {
          ...t,
          licensed_branches: res.licensed_branches ?? newBranches,
          max_branches: res.max_branches ?? newBranches,
          max_users: computedMaxUsers,
          max_allowed_users: computedMaxUsers
        };
      }));
      dataService.getSaasMetrics().then(setMetrics).catch(() => {});
    } catch (err) {
      showError(`Error al ajustar sucursales: ${err.message}`);
    }
  };

  // Ajuste rápido de asientos extra de usuarios
  const handleAdjustSeats = async (tenant, delta) => {
    const newSeats = Math.max(0, (parseInt(tenant.extra_user_seats, 10) || 0) + delta);
    try {
      const res = await dataService.updateTenantLicensing(tenant.id, { extra_user_seats: newSeats });
      showNotification(`Asientos adicionales de "${tenant.business_name}" actualizados a ${newSeats}.`);
      setTenants(prev => prev.map(t => {
        if (t.id !== tenant.id) return t;
        const computedMaxUsers = res.max_users ?? (((parseInt(t.licensed_branches, 10) || 1) * (parseInt(t.plan_users_per_branch, 10) || 3)) + newSeats);
        return {
          ...t,
          extra_user_seats: res.extra_user_seats ?? newSeats,
          max_users: computedMaxUsers,
          max_allowed_users: computedMaxUsers
        };
      }));
      dataService.getSaasMetrics().then(setMetrics).catch(() => {});
    } catch (err) {
      showError(`Error al ajustar asientos: ${err.message}`);
    }
  };

  const getDefaultPrincipalPlan = (plansList = plans) => {
    if (!Array.isArray(plansList) || plansList.length === 0) return null;
    return (
      plansList.find(p => String(p.code || '').trim().toUpperCase() === 'PRINCIPAL') ||
      plansList.find(p => p.is_public) ||
      plansList[0]
    );
  };

  // Cambiar Plan de un Inquilino
  const handleChangeTenantPlan = async (tenantId, newPlanId) => {
    if (!newPlanId) return;
    try {
      const res = await dataService.updateTenantLicensing(tenantId, { plan_id: parseInt(newPlanId, 10) });
      const targetPlan = plans.find(p => p.id === parseInt(newPlanId, 10));
      const resolvedName = res?.plan_name || targetPlan?.name || 'Nuevo Plan';
      showNotification(`Plan cambiado a "${resolvedName}".`);
      setTenants(prev => prev.map(t => {
        if (t.id === tenantId) {
          const uPerBranch = parseInt(targetPlan?.users_per_branch) || 3;
          const computedMaxUsers = Number(res?.max_users) || (((parseInt(t.licensed_branches) || 1) * uPerBranch) + (parseInt(t.extra_user_seats) || 0));
          return {
            ...t,
            plan_id: res?.plan_id ?? targetPlan?.id,
            plan_name: resolvedName,
            plan_code: res?.plan_code ?? targetPlan?.code,
            plan_users_per_branch: uPerBranch,
            plan_price_per_branch: res?.plan_price_per_branch ?? targetPlan?.price_per_branch,
            plan_is_public: res?.plan_is_public ?? targetPlan?.is_public,
            max_users: computedMaxUsers,
            max_allowed_users: computedMaxUsers
          };
        }
        return t;
      }));
      dataService.getSaasMetrics().then(setMetrics).catch(() => {});
    } catch (err) {
      showError(`Error al cambiar plan: ${err.message}`);
    }
  };

  // Toggle Grandfathering / Disponibilidad Pública de un Plan
  const handleTogglePlanPublic = async (plan) => {
    const newPublicState = !plan.is_public;
    try {
      await dataService.updateSaasPlan(plan.id, { is_public: newPublicState });
      showNotification(
        newPublicState
          ? `Plan "${plan.name}" ahora está PÚBLICO para nuevos clientes.`
          : `Plan "${plan.name}" RETIRADO (Grandfathered). Las empresas que ya lo contrataron lo conservan intacto.`
      );
      setPlans(prev => prev.map(p => p.id === plan.id ? { ...p, is_public: newPublicState } : p));
    } catch (err) {
      showError(`Error al cambiar disponibilidad del plan: ${err.message}`);
    }
  };

  // Crear o Editar Plan
  const handleSavePlan = async (e) => {
    e.preventDefault();
    if (!planFormData.name || !planFormData.code) {
      showError('Nombre y código único son requeridos.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingPlan) {
        await dataService.updateSaasPlan(editingPlan.id, planFormData);
        showNotification(`Plan "${planFormData.name}" actualizado con éxito.`);
      } else {
        await dataService.createSaasPlan(planFormData);
        showNotification(`Nuevo Plan "${planFormData.name}" creado con éxito.`);
      }
      setIsPlanModalOpen(false);
      setEditingPlan(null);
      fetchData();
    } catch (err) {
      showError(`Error al guardar plan: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Crear Nueva empresa (Contrato canónico alineado con backend + clave autogenerada + correo bienvenida)
  const handleCreateTenant = async (e) => {
    e.preventDefault();
    if (!tenantFormData.business_name || !tenantFormData.email) {
      showError('Por favor complete el nombre comercial y el correo electrónico del propietario.');
      return;
    }

    setIsSubmitting(true);
    const defaultPlan = getDefaultPrincipalPlan();
    const resolvedPlanId = tenantFormData.plan_id ? parseInt(tenantFormData.plan_id, 10) : (defaultPlan?.id || undefined);
    try {
      const created = await dataService.createSaasTenant({
        business_name: tenantFormData.business_name,
        slug: tenantFormData.slug || undefined,
        owner_name: tenantFormData.owner_name || 'Propietario',
        owner_email: tenantFormData.email,
        owner_phone: tenantFormData.phone || '',
        admin_password: tenantFormData.owner_password ? tenantFormData.owner_password : undefined,
        rnc: tenantFormData.rnc || '',
        plan_id: resolvedPlanId,
        licensed_branches: parseInt(tenantFormData.licensed_branches, 10) || 1,
        extra_user_seats: parseInt(tenantFormData.extra_user_seats, 10) || 0,
        wants_memberships_addon: Boolean(tenantFormData.has_memberships),
        generate_payment_link: Boolean(tenantFormData.send_payment_link),
        status: tenantFormData.send_payment_link ? 'pending' : 'active'
      });
      if (created?.paymentPath || created?.paymentUrl || created?.generated_password) {
        const paymentCheckoutUrl = created?.paymentUrl || (created?.paymentPath ? `${window.location.origin}${created.paymentPath}` : null);
        const loginFallbackUrl = tenantFormData.email
          ? `${window.location.origin}/login?email=${encodeURIComponent(tenantFormData.email)}`
          : `${window.location.origin}/login`;
        setGeneratedPaymentLink({
          tenantName: tenantFormData.business_name,
          ownerEmail: tenantFormData.email,
          orderNumber: created?.order?.order_number || null,
          totalMinor: created?.order?.total_minor || null,
          currency: created?.order?.currency || 'DOP',
          url: paymentCheckoutUrl || loginFallbackUrl,
          loginUrl: loginFallbackUrl,
          isPaymentCheckout: Boolean(paymentCheckoutUrl),
          generatedPassword: created?.generated_password || null,
          emailSent: Boolean(created?.emailSent),
        });
      }
      showNotification(
        created?.emailSent
          ? `¡Empresa creada! Se envió el correo de bienvenida con credenciales${created?.paymentPath ? ' y link directo de pago' : ''} a ${tenantFormData.email}.`
          : '¡Empresa creada exitosamente!'
      );
      setIsNewTenantModalOpen(false);
      setTenantFormData({
        business_name: '',
        legal_name: '',
        rnc: '',
        slug: '',
        email: '',
        phone: '',
        currency: 'DOP',
        plan_id: defaultPlan?.id ? String(defaultPlan.id) : '',
        licensed_branches: 1,
        extra_user_seats: 0,
        has_memberships: false,
        send_payment_link: true,
        owner_name: '',
        owner_password: ''
      });
      fetchData();
    } catch (err) {
      showError(`Error al crear empresa: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitGraceExtension = async (e) => {
    e.preventDefault();
    if (!graceModal) return;
    setIsSubmitting(true);
    try {
      await dataService.extendSaasGracePeriod({
        tenantId: graceModal.tenantId,
        additionalDays: parseInt(graceModal.additionalDays, 10) || 5,
        reason: graceModal.reason
      });
      showNotification(`Período de gracia extendido para "${graceModal.businessName}".`);
      setGraceModal(null);
      fetchData();
    } catch (err) {
      showError(`Error al extender gracia: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditPlanModal = (plan) => {
    const rawFeatures = typeof plan.included_features === 'object' && plan.included_features !== null
      ? plan.included_features
      : {};
    const normalizedFeatures = {
      pos: true,
      inventory: true,
      payroll: true,
      attendance: true,
      dgii_ecf: true,
      reports: true,
      services_catalog: true,
      ...rawFeatures,
      cash_registers: Boolean(rawFeatures.cash_registers ?? rawFeatures.cajas ?? true),
      clients: Boolean(rawFeatures.clients ?? true),
      memberships: false
    };
    delete normalizedFeatures.cajas;

    setEditingPlan(plan);
    setPlanFormData({
      name: plan.name,
      code: plan.code,
      description: plan.description || '',
      price_per_branch: plan.price_per_branch ?? plan.price_monthly ?? plan.price ?? '',
      users_per_branch: parseInt(plan.users_per_branch, 10) || 3,
      extra_user_price: plan.extra_user_price ?? '',
      billing_cycle: plan.billing_cycle || 'monthly',
      is_public: Boolean(plan.is_public),
      is_active: Boolean(plan.is_active),
      included_features: normalizedFeatures
    });
    setIsPlanModalOpen(true);
  };

  const openNewPlanModal = () => {
    setEditingPlan(null);
    setPlanFormData({
      name: '',
      code: '',
      description: '',
      price_per_branch: 99.00,
      users_per_branch: 3,
      extra_user_price: 30.00,
      billing_cycle: 'monthly',
      is_public: true,
      is_active: true,
      included_features: {
        pos: true,
        inventory: true,
        payroll: true,
        attendance: true,
        dgii_ecf: true,
        reports: true,
        services_catalog: true,
        clients: true,
        cash_registers: true,
        memberships: false // Membresías desacoplado por defecto
      }
    });
    setIsPlanModalOpen(true);
  };

  const formatShortDate = (iso) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('es-DO', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'America/Santo_Domingo',
    });
  };

  const getTenantLifecycleInfo = (t) => {
    const st = String(t?.status || '').toLowerCase();
    const subSt = String(t?.subscription_status || '').toLowerCase();
    const periodEndMs = t?.subscription_period_end ? new Date(t.subscription_period_end).getTime() : NaN;
    const hasFuturePeriodEnd = Number.isFinite(periodEndMs) && periodEndMs > Date.now();
    const isCancelling = Boolean(
      t?.is_cancelling_at_period_end ||
      ((t?.cancel_at_period_end || ['cancelled', 'canceled'].includes(subSt)) && hasFuturePeriodEnd && st !== 'suspended')
    );
    const isCancelled = Boolean(
      t?.is_effectively_cancelled ||
      ((['cancelled', 'canceled'].includes(subSt) || st === 'cancelled') && !hasFuturePeriodEnd)
    );
    return { st, subSt, isCancelling, isCancelled, hasFuturePeriodEnd };
  };

  const filteredTenants = tenants.filter(t => {
    const { st, isCancelling, isCancelled } = getTenantLifecycleInfo(t);
    if (tenantStatusFilter !== 'all') {
      if (tenantStatusFilter === 'cancelling' && !isCancelling) return false;
      else if (tenantStatusFilter === 'cancelled' && !isCancelled) return false;
      else if (tenantStatusFilter === 'active' && (st !== 'active' || isCancelling || isCancelled)) return false;
      else if (!['cancelling', 'cancelled', 'active'].includes(tenantStatusFilter) && st !== tenantStatusFilter) return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      t.business_name?.toLowerCase().includes(q) ||
      t.slug?.toLowerCase().includes(q) ||
      t.email?.toLowerCase().includes(q) ||
      t.owner_email?.toLowerCase().includes(q) ||
      t.owner_name?.toLowerCase().includes(q) ||
      t.vendedor_name?.toLowerCase().includes(q) ||
      t.vendedor_email?.toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ padding: '0.75rem 0.5rem', maxWidth: '100%', margin: '0 auto', color: '#1e293b' }}>

      {/* Executive Hero Header */}
      <div style={{
        background: 'linear-gradient(135deg, #090d16 0%, #1e293b 100%)',
        borderRadius: '20px',
        padding: '2rem 2.25rem',
        color: '#ffffff',
        marginBottom: '2rem',
        boxShadow: '0 10px 30px -5px rgba(15, 23, 42, 0.35)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '1.5rem',
        border: '1px solid rgba(255,255,255,0.08)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.4rem', flexWrap: 'wrap' }}>
            <span style={{
              background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
              color: '#ffffff',
              padding: '0.25rem 0.65rem',
              borderRadius: '6px',
              fontSize: '0.72rem',
              fontWeight: '800',
              letterSpacing: '0.05em'
            }}>
              SUPERADMIN PLATAFORMA SAAS
            </span>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              background: 'rgba(16,185,129,0.15)',
              border: '1px solid rgba(16,185,129,0.3)',
              color: '#34d399',
              fontSize: '0.78rem',
              fontWeight: '700',
              padding: '0.2rem 0.6rem',
              borderRadius: '6px'
            }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', display: 'inline-block', boxShadow: '0 0 8px #10b981' }}></span>
              Base de datos PostgreSQL activa
            </span>
          </div>
          <h1 style={{ fontSize: '1.85rem', fontWeight: '900', margin: '0.2rem 0 0', color: '#ffffff', letterSpacing: '-0.02em' }}>
            Control Central SaaS, Planes & Licencias
          </h1>
          <p style={{ margin: '0.4rem 0 0', color: '#cbd5e1', fontSize: '0.9rem', maxWidth: '750px', lineHeight: '1.5' }}>
            Modelo comercial único: <strong>Plan Principal</strong> (POS, Facturación, Inventario Avanzado, Empleados, Nómina, Marketing y Clientes/CRM) + <strong>Add-on opcional de Suscripciones/Membresías B2C</strong> (Contratos digitales y Cobros recurrentes).
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            onClick={fetchData}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.2)',
              color: '#ffffff',
              borderRadius: '10px',
              padding: '0.65rem 1.15rem',
              fontSize: '0.85rem',
              fontWeight: '700',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Refrescar
          </button>

          <button
            onClick={openNewPlanModal}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
              border: 'none',
              color: '#ffffff',
              borderRadius: '10px',
              padding: '0.65rem 1.25rem',
              fontWeight: '800',
              fontSize: '0.875rem',
              cursor: 'pointer',
              boxShadow: '0 4px 16px rgba(59,130,246,0.35)'
            }}
          >
            <Plus size={18} strokeWidth={2.5} />
            Crear Plan SaaS
          </button>

          <button
            onClick={() => {
              const defPlan = getDefaultPrincipalPlan();
              if (defPlan?.id) {
                setTenantFormData(prev => ({ ...prev, plan_id: prev.plan_id || String(defPlan.id) }));
              }
              setIsNewTenantModalOpen(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: 'linear-gradient(135deg, #10b981, #059669)',
              border: 'none',
              color: '#ffffff',
              borderRadius: '10px',
              padding: '0.65rem 1.35rem',
              fontWeight: '800',
              fontSize: '0.875rem',
              cursor: 'pointer',
              boxShadow: '0 4px 16px rgba(16,185,129,0.35)'
            }}
          >
            <Plus size={18} strokeWidth={2.5} />
            Dar de Alta Empresa
          </button>
        </div>
      </div>

      {actionMessage && (
        <div style={{
          background: '#ecfdf5',
          border: '1px solid #10b981',
          color: '#065f46',
          padding: '0.9rem 1.25rem',
          borderRadius: '12px',
          marginBottom: '2rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem',
          fontWeight: '600',
          fontSize: '0.9rem',
          boxShadow: '0 2px 10px rgba(16,185,129,0.1)'
        }}>
          <CheckCircle2 size={20} color="#10b981" />
          {actionMessage}
        </div>
      )}

      {generatedPaymentLink && (
        <div style={{
          background: '#eff6ff',
          border: '1px solid #93c5fd',
          color: '#1e3a8a',
          padding: '1rem 1.25rem',
          borderRadius: '12px',
          marginBottom: '1.5rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          flexWrap: 'wrap'
        }}>
          <div style={{ fontSize: '0.88rem' }}>
            <div style={{ fontWeight: '700' }}>
              {generatedPaymentLink.orderNumber
                ? `Enlace de pago generado para ${generatedPaymentLink.tenantName} (Orden #${generatedPaymentLink.orderNumber})`
                : `Accesos generados para ${generatedPaymentLink.tenantName}`}
            </div>
            {generatedPaymentLink.emailSent && (
              <div style={{ marginTop: '3px', fontSize: '0.8rem', color: '#15803d', fontWeight: '700' }}>
                ✓ Correo enviado automáticamente a {generatedPaymentLink.ownerEmail}
              </div>
            )}
            {generatedPaymentLink.generatedPassword && (
              <div style={{ marginTop: '4px', fontSize: '0.82rem', color: '#0f172a' }}>
                Usuario: <strong>{generatedPaymentLink.ownerEmail}</strong> · Clave temporal: <code>{generatedPaymentLink.generatedPassword}</code>
              </div>
            )}
            <div style={{ marginTop: '4px', wordBreak: 'break-all' }}>
              {generatedPaymentLink.isPaymentCheckout && (
                <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: '#1d4ed8', marginBottom: '2px' }}>
                  Enlace directo de pago CardNet:
                </span>
              )}
              <code>{generatedPaymentLink.url}</code>
            </div>
            {generatedPaymentLink.isPaymentCheckout && generatedPaymentLink.loginUrl && generatedPaymentLink.loginUrl !== generatedPaymentLink.url && (
              <div style={{ marginTop: '4px', fontSize: '0.76rem', color: '#475569', wordBreak: 'break-all' }}>
                Acceso panel: <code>{generatedPaymentLink.loginUrl}</code>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(generatedPaymentLink.url);
                showNotification('Enlace copiado al portapapeles.');
              }}
              style={{
                background: '#2563eb',
                color: '#fff',
                border: 'none',
                borderRadius: '8px',
                padding: '0.45rem 0.9rem',
                fontWeight: '700',
                fontSize: '0.8rem',
                cursor: 'pointer'
              }}
            >
              Copiar enlace
            </button>
            <button
              type="button"
              onClick={() => setGeneratedPaymentLink(null)}
              style={{
                background: '#ffffff',
                color: '#334155',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '0.45rem 0.75rem',
                fontWeight: '600',
                fontSize: '0.8rem',
                cursor: 'pointer'
              }}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {errorMessage && (
        <div style={{
          background: '#fef2f2',
          border: '1px solid #fecaca',
          color: '#b91c1c',
          padding: '0.9rem 1.25rem',
          borderRadius: '12px',
          marginBottom: '1rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          fontWeight: '600',
          fontSize: '0.9rem'
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertCircle size={18} color="#dc2626" />
            {errorMessage}
          </span>
          <button onClick={() => setErrorMessage(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b91c1c', fontWeight: '800' }}>✕</button>
        </div>
      )}

      {loadError && (
        <div style={{
          background: '#fffbeb',
          border: '1px solid #fde68a',
          color: '#92400e',
          padding: '0.9rem 1.25rem',
          borderRadius: '12px',
          marginBottom: '1.25rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          fontSize: '0.85rem',
          fontWeight: '600'
        }}>
          <span>Advertencia al cargar módulos del panel: {loadError}</span>
          <button
            onClick={fetchData}
            style={{ background: '#f59e0b', color: '#fff', border: 'none', borderRadius: '8px', padding: '0.4rem 0.85rem', cursor: 'pointer', fontWeight: '700' }}
          >
            Reintentar
          </button>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>

        {/* Card 1: Empresas Registradas */}
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.35rem', boxShadow: '0 4px 16px rgba(0,0,0,0.03)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: '800', textTransform: 'uppercase', color: '#64748b' }}>Empresas Registradas</span>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Building2 size={18} color="#2563eb" strokeWidth={2.5} />
            </div>
          </div>
          <div style={{ fontSize: '2rem', fontWeight: '900', color: '#0f172a' }}>{metrics.total_tenants ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.2rem' }}>Base Multi-tenant</div>
        </div>

        {/* Card 2: Empresas Activas */}
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.35rem', boxShadow: '0 4px 16px rgba(0,0,0,0.03)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: '800', textTransform: 'uppercase', color: '#64748b' }}>Empresas Activas</span>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#ecfdf5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckCircle2 size={18} color="#059669" strokeWidth={2.5} />
            </div>
          </div>
          <div style={{ fontSize: '2rem', fontWeight: '900', color: '#059669' }}>{metrics.active_tenants ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.2rem' }}>
            Sin suspensión ({metrics.suspended_tenants ?? 0} suspendidas{Number(metrics.cancelling_tenants || 0) > 0 ? ` · ${metrics.cancelling_tenants} en cancelación` : ''})
          </div>
        </div>

        {/* Card 3: Sucursales Conectadas (Control Plane) */}
        <div
          onClick={() => selectTab('branches')}
          style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.35rem', boxShadow: '0 4px 16px rgba(0,0,0,0.03)', cursor: 'pointer' }}
          title="Ver directorio global de sedes físicas"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: '800', textTransform: 'uppercase', color: '#64748b' }}>Sedes Físicas</span>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#fffbeb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Store size={18} color="#d97706" strokeWidth={2.5} />
            </div>
          </div>
          <div style={{ fontSize: '2rem', fontWeight: '900', color: '#0f172a' }}>{metrics.total_branches ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: '#d97706', marginTop: '0.2rem', fontWeight: '700' }}>Ver sedes globales →</div>
        </div>

        {/* Card 4: Usuarios en Plataforma */}
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.35rem', boxShadow: '0 4px 16px rgba(0,0,0,0.03)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: '800', textTransform: 'uppercase', color: '#64748b' }}>Usuarios Globales</span>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#faf5ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Users size={18} color="#7c3aed" strokeWidth={2.5} />
            </div>
          </div>
          <div style={{ fontSize: '2rem', fontWeight: '900', color: '#0f172a' }}>{metrics.total_users ?? 0}</div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.2rem' }}>Dueños, cajeros y estilistas</div>
        </div>

        {/* Card 5: MRR Recurrente por Moneda */}
        <div style={{ background: 'linear-gradient(135deg, #064e3b, #047857)', borderRadius: '16px', padding: '1.35rem', color: '#ffffff', boxShadow: '0 4px 16px rgba(6,78,59,0.2)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: '800', textTransform: 'uppercase', color: '#a7f3d0' }}>MRR Recurrente</span>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <DollarSign size={18} color="#ffffff" strokeWidth={2.5} />
            </div>
          </div>
          <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#ffffff', lineHeight: 1.2 }}>
            {Object.keys(metrics.mrr_by_currency || {}).length > 0
              ? Object.entries(metrics.mrr_by_currency).map(([curr, val]) => (
                <div key={curr}>{curr === 'USD' ? 'US$' : `${curr} `}{Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              ))
              : `US$${Number(metrics.mrr || 0).toFixed(2)}`}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#d1fae5', marginTop: '0.25rem' }}>Plan + Sedes + Asientos + Add-ons</div>
        </div>

      </div>

      {/* Tabs Selector Bar */}
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', borderBottom: '2px solid #e2e8f0', paddingBottom: '0.5rem', flexWrap: 'wrap' }}>
        <button
          onClick={() => selectTab('tenants')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.7rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'tenants' ? '#0f172a' : 'transparent',
            color: activeTab === 'tenants' ? '#ffffff' : '#64748b'
          }}
        >
          <Building2 size={17} />
          Empresas ({tenants.length})
        </button>

        <button
          onClick={() => selectTab('plans')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.7rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'plans' ? '#0f172a' : 'transparent',
            color: activeTab === 'plans' ? '#ffffff' : '#64748b'
          }}
        >
          <Package size={17} />
          Plan Comercial ({plans.length})
        </button>

        <button
          onClick={() => selectTab('invoices')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.7rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'invoices' ? '#0f172a' : 'transparent',
            color: activeTab === 'invoices' ? '#ffffff' : '#64748b'
          }}
        >
          <FileText size={17} />
          Facturación SaaS ({subscriptions.length})
        </button>

        <button
          onClick={() => selectTab('payments')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.7rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'payments' ? '#0f172a' : 'transparent',
            color: activeTab === 'payments' ? '#ffffff' : '#64748b'
          }}
        >
          <CreditCard size={17} />
          Pagos e Intentos ({paymentAttemptsSummary.total || paymentAttempts.length})
        </button>

        <button
          onClick={() => selectTab('branches')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.7rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'branches' ? '#0f172a' : 'transparent',
            color: activeTab === 'branches' ? '#ffffff' : '#64748b'
          }}
        >
          <Store size={17} />
          Sedes Físicas ({branches.length})
        </button>

        <button
          onClick={() => selectTab('contacts')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.7rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'contacts' ? '#0f172a' : 'transparent',
            color: activeTab === 'contacts' ? '#ffffff' : '#64748b'
          }}
        >
          <ShieldAlert size={17} />
          Mensajes Contacto ({contactMessages.length})
        </button>
        <button
          onClick={() => selectTab('addon-requests')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.6rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'addon-requests' ? '#0f172a' : 'transparent',
            color: activeTab === 'addon-requests' ? '#ffffff' : '#64748b'
          }}
        >
          <CreditCard size={17} />
          Solicitudes Add-on ({addonRequests.filter(r => !r.is_fulfilled).length})
        </button>
        <button
          onClick={() => selectTab('pricing-settings')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.6rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'pricing-settings' ? '#0f172a' : 'transparent',
            color: activeTab === 'pricing-settings' ? '#ffffff' : '#64748b'
          }}
        >
          <Settings size={17} />
          Parámetros Comerciales
        </button>
        <button
          onClick={() => selectTab('email')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.6rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'email' ? '#0f172a' : 'transparent',
            color: activeTab === 'email' ? '#ffffff' : '#64748b'
          }}
        >
          <Mail size={17} />
          Correo del Sistema
        </button>
        <button
          onClick={() => selectTab('vendedores')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.6rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'vendedores' ? '#0f172a' : 'transparent',
            color: activeTab === 'vendedores' ? '#ffffff' : '#64748b'
          }}
        >
          <Users size={17} />
          Vendedores ({vendedores.length})
        </button>
        <button
          onClick={() => selectTab('security')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.6rem 1.25rem',
            borderRadius: '10px',
            border: 'none',
            fontSize: '0.9rem',
            fontWeight: '800',
            cursor: 'pointer',
            background: activeTab === 'security' ? '#0f172a' : 'transparent',
            color: activeTab === 'security' ? '#ffffff' : '#64748b'
          }}
        >
          <Shield size={17} />
          Seguridad y Auditoría
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: SALONES INQUILINOS Y GESTIÓN DE LICENCIAS */}
      {/* ========================================================================= */}
      {activeTab === 'tenants' && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
          <div style={{ padding: '1.5rem 1.75rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: '800', margin: 0, color: '#0f172a' }}>
                Directorio de Empresas Inquilinos & Control de Licencias
              </h2>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: '#64748b' }}>
                Controla la asignación de planes, licencias por sucursal física, asientos de usuarios y activación de add-ons.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                value={tenantStatusFilter}
                onChange={(e) => { setTenantStatusFilter(e.target.value); setTenantPage(1); }}
                style={{
                  background: '#f8fafc',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: '10px',
                  padding: '0.58rem 0.8rem',
                  color: '#0f172a',
                  fontSize: '0.84rem',
                  fontWeight: '700',
                  outline: 'none',
                  cursor: 'pointer'
                }}
              >
                <option value="all">Todos los estados</option>
                <option value="active">Activos</option>
                <option value="cancelling">En proceso de cancelación</option>
                <option value="pending">Pendiente de pago</option>
                <option value="past_due">Pago vencido</option>
                <option value="suspended">Suspendidos</option>
                <option value="cancelled">Cancelados</option>
              </select>

              <div style={{ position: 'relative', width: '300px' }}>
                <Search size={17} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                <input
                  type="text"
                  placeholder="Buscar por empresa, correo o vendedor..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setTenantPage(1); }}
                  style={{
                    width: '100%',
                    background: '#f8fafc',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: '10px',
                    padding: '0.6rem 0.85rem 0.6rem 2.4rem',
                    color: '#0f172a',
                    fontSize: '0.875rem',
                    fontWeight: '500',
                    outline: 'none'
                  }}
                />
              </div>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0', color: '#475569', fontSize: '0.71rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  <th style={{ padding: '0.75rem 0.55rem 0.75rem 0.85rem', fontWeight: '800' }}>Empresa / Inquilino</th>
                  <th style={{ padding: '0.75rem 0.55rem', fontWeight: '800' }}>Vendedor</th>
                  <th style={{ padding: '0.75rem 0.55rem', fontWeight: '800' }}>Plan Contratado</th>
                  <th style={{ padding: '0.75rem 0.55rem', fontWeight: '800' }}>Sedes</th>
                  <th style={{ padding: '0.75rem 0.55rem', fontWeight: '800' }}>Usuarios</th>
                  <th style={{ padding: '0.75rem 0.55rem', textAlign: 'center', fontWeight: '800' }}>
                    <span title="Add-on de Suscripciones y Membresías B2C">💎 Membresías B2C</span>
                  </th>
                  <th style={{ padding: '0.75rem 0.55rem', textAlign: 'center', fontWeight: '800' }}>
                    <span title="Facturación electrónica DGII República Dominicana">🧾 DGII e-CF</span>
                  </th>
                  <th style={{ padding: '0.75rem 0.55rem', textAlign: 'center', fontWeight: '800' }}>Estado</th>
                  <th style={{ padding: '0.75rem 0.85rem 0.75rem 0.55rem', textAlign: 'right', fontWeight: '800' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan="9" style={{ textAlign: 'center', padding: '3.5rem 1rem', color: '#64748b' }}>
                      {loading ? 'Cargando empresas desde PostgreSQL...' : 'No se encontraron empresas registradas.'}
                    </td>
                  </tr>
                ) : (
                  filteredTenants.slice((tenantPage - 1) * PAGE_SIZE, tenantPage * PAGE_SIZE).map((t) => {
                    const currentBranches = parseInt(t.branches_count ?? t.branch_count ?? 1, 10);
                    const licensedBranches = parseInt(t.licensed_branches ?? t.max_branches ?? 1, 10);
                    const currentUsers = parseInt(t.users_count ?? t.user_count ?? 1, 10);
                    const usersPerBranch = parseInt(t.plan_users_per_branch || 3, 10);
                    const maxAllowedUsers = parseInt(t.max_allowed_users ?? ((licensedBranches * usersPerBranch) + (parseInt(t.extra_user_seats, 10) || 0)), 10);
                    const isBranchesAtLimit = currentBranches >= licensedBranches;
                    const isUsersAtLimit = currentUsers >= maxAllowedUsers;
                    const extraUserRate = t.plan_extra_user_price ? `US$${Number(t.plan_extra_user_price).toFixed(2)}/mes` : 'según tarifa vigente';

                    return (
                      <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>

                        {/* Empresa */}
                        <td style={{ padding: '0.8rem 0.55rem 0.8rem 0.85rem', minWidth: '195px', maxWidth: '250px' }}>
                          <div style={{ fontWeight: '800', color: '#0f172a', fontSize: '0.88rem', lineHeight: 1.25 }}>
                            {t.business_name}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.2rem', flexWrap: 'wrap' }}>
                            <span style={{ background: '#eff6ff', color: '#0284c7', padding: '0.12rem 0.4rem', borderRadius: '4px', fontSize: '0.7rem', fontWeight: '700', wordBreak: 'break-word' }}>
                              @{t.slug}
                            </span>
                            <span style={{ color: '#64748b', fontSize: '0.7rem', wordBreak: 'break-word' }}>
                              {t.email}
                            </span>
                          </div>
                          {(() => {
                            const { isCancelling } = getTenantLifecycleInfo(t);
                            const activatedStr = formatShortDate(t.activated_at || t.subscription_started_at || t.created_at);
                            const periodEndStr = formatShortDate(t.subscription_period_end);
                            if (!activatedStr && !periodEndStr) return null;
                            return (
                              <div style={{ marginTop: '0.24rem', fontSize: '0.68rem', color: '#64748b', display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                                {activatedStr && <span>Activada: <strong style={{ color: '#334155' }}>{activatedStr}</strong></span>}
                                {periodEndStr && (
                                  <span style={{ color: isCancelling ? '#c2410c' : '#64748b' }}>
                                    · {isCancelling ? 'Acceso hasta' : 'Renueva'}: <strong>{periodEndStr}</strong>
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Vendedor que gestionó el alta */}
                        <td style={{ padding: '0.8rem 0.55rem' }}>
                          {(() => {
                            const roleLower = String(t.vendedor_role || '').toLowerCase();
                            if (t.vendedor_name && roleLower === 'vendedor') {
                              return (
                                <div>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', padding: '0.15rem 0.45rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '800' }}>
                                    {t.vendedor_name}
                                  </div>
                                  {t.vendedor_email && (
                                    <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: '0.18rem', wordBreak: 'break-word', maxWidth: '130px' }}>
                                      {t.vendedor_email}
                                    </div>
                                  )}
                                </div>
                              );
                            }
                            if (roleLower === 'superadmin' || t.created_by_user_id === 'superadmin') {
                              return (
                                <span style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', color: '#475569', padding: '0.15rem 0.45rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700' }}>
                                  SuperAdmin
                                </span>
                              );
                            }
                            return (
                              <span style={{ color: '#94a3b8', fontSize: '0.72rem', fontWeight: '600' }}>
                                Directo / Web
                              </span>
                            );
                          })()}
                        </td>

                        {/* Plan Contratado con Selector */}
                        <td style={{ padding: '0.8rem 0.55rem' }}>
                          <select
                            value={t.plan_id || getDefaultPrincipalPlan()?.id || ''}
                            onChange={(e) => handleChangeTenantPlan(t.id, e.target.value)}
                            style={{
                              background: '#f8fafc',
                              border: '1.5px solid #cbd5e1',
                              borderRadius: '8px',
                              padding: '0.3rem 0.45rem',
                              fontSize: '0.77rem',
                              fontWeight: '700',
                              color: '#0f172a',
                              cursor: 'pointer',
                              outline: 'none',
                              maxWidth: '165px',
                              width: '100%'
                            }}
                          >
                            {plans.filter(p => p.is_active !== false || p.id === t.plan_id).map(p => (
                              <option key={p.id} value={p.id}>
                                {p.name} (${p.price_per_branch}/sede) {!p.is_public ? '[Heredado]' : ''}
                              </option>
                            ))}
                          </select>
                          <div style={{ marginTop: '0.25rem', display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                            {!t.plan_is_public && (
                              <span style={{ background: '#fef3c7', color: '#b45309', padding: '0.1rem 0.4rem', borderRadius: '4px', fontSize: '0.68rem', fontWeight: '800' }}>
                                Plan Grandfathered
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Sedes Licenciadas */}
                        <td style={{ padding: '0.8rem 0.55rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{
                              background: isBranchesAtLimit ? '#fef3c7' : '#ecfdf5',
                              border: `1px solid ${isBranchesAtLimit ? '#fde68a' : '#a7f3d0'}`,
                              color: isBranchesAtLimit ? '#b45309' : '#047857',
                              padding: '0.16rem 0.45rem',
                              borderRadius: '8px',
                              fontSize: '0.74rem',
                              fontWeight: '800',
                              whiteSpace: 'nowrap'
                            }}>
                              {currentBranches} / {licensedBranches} {licensedBranches === 1 ? 'sede' : 'sedes'}
                            </span>
                            <div style={{ display: 'flex', gap: '0.18rem' }}>
                              <button
                                onClick={() => handleAdjustBranches(t, -1)}
                                disabled={licensedBranches <= 1}
                                title="Reducir 1 licencia de sede"
                                style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: licensedBranches <= 1 ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: '0.8rem' }}
                              >
                                -
                              </button>
                              <button
                                onClick={() => handleAdjustBranches(t, 1)}
                                title="Agregar 1 licencia adicional de sede"
                                style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.8rem' }}
                              >
                                +
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: '0.22rem' }}>
                            {licensedBranches} × {usersPerBranch} = {licensedBranches * usersPerBranch} base
                          </div>
                        </td>

                        {/* Asientos de Usuarios */}
                        <td style={{ padding: '0.8rem 0.55rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                            <span style={{
                              background: isUsersAtLimit ? '#fef2f2' : '#f0fdf4',
                              border: `1px solid ${isUsersAtLimit ? '#fecaca' : '#bbf7d0'}`,
                              color: isUsersAtLimit ? '#b91c1c' : '#15803d',
                              padding: '0.16rem 0.45rem',
                              borderRadius: '8px',
                              fontSize: '0.74rem',
                              fontWeight: '800',
                              whiteSpace: 'nowrap'
                            }}>
                              {currentUsers} / {maxAllowedUsers} usuarios
                            </span>
                            <div style={{ display: 'flex', gap: '0.18rem' }}>
                              <button
                                onClick={() => handleAdjustSeats(t, -1)}
                                disabled={(parseInt(t.extra_user_seats) || 0) <= 0}
                                title="Quitar 1 asiento adicional"
                                style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: (parseInt(t.extra_user_seats) || 0) <= 0 ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: '0.8rem' }}
                              >
                                -
                              </button>
                              <button
                                onClick={() => handleAdjustSeats(t, 1)}
                                title={`Agregar 1 asiento adicional (${extraUserRate})`}
                                style={{ width: '22px', height: '22px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.8rem' }}
                              >
                                +
                              </button>
                            </div>
                          </div>
                          <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: '0.22rem' }}>
                            {t.extra_user_seats > 0 ? `+${t.extra_user_seats} extra` : 'Solo base'}
                          </div>
                        </td>

                        {/* Switch Membresías (Add-on) */}
                        <td style={{ padding: '0.8rem 0.55rem', textAlign: 'center' }}>
                          {(() => {
                            const isLegacy = Boolean(t.has_memberships && t.memberships_source === 'legacy_pro_transition');
                            const branchCount = Number(t.memberships_enabled_branch_count || 0);
                            const label = !t.has_memberships
                              ? 'No contratado'
                              : isLegacy
                                ? 'Transición PRO'
                                : branchCount > 0
                                  ? `Activo (${branchCount} ${branchCount === 1 ? 'sede' : 'sedes'})`
                                  : 'Activo';
                            const tooltip = !t.has_memberships
                              ? 'Activar Add-on de Membresías B2C'
                              : isLegacy
                                ? `${t.memberships_reason || 'Permiso heredado de transición'} · Clic para desactivar`
                                : `${(t.memberships_branches || []).map(b => b.name).join(', ') || 'Add-on activo'} · Clic para desactivar`;

                            return (
                              <button
                                onClick={() => handleToggleModule(t.id, t, 'has_memberships')}
                                title={tooltip}
                                style={{
                                  background: !t.has_memberships ? '#f8fafc' : isLegacy ? '#fffbeb' : '#ecfdf5',
                                  border: `1.5px solid ${!t.has_memberships ? '#cbd5e1' : isLegacy ? '#f59e0b' : '#10b981'}`,
                                  color: !t.has_memberships ? '#64748b' : isLegacy ? '#b45309' : '#047857',
                                  padding: '0.26rem 0.55rem',
                                  borderRadius: '20px',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.3rem',
                                  fontSize: '0.72rem',
                                  fontWeight: '700',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {t.has_memberships
                                  ? <ToggleRight size={15} color={isLegacy ? '#f59e0b' : '#10b981'} />
                                  : <ToggleLeft size={15} color="#94a3b8" />}
                                {label}
                              </button>
                            );
                          })()}
                        </td>

                        {/* Switch DGII e-CF */}
                        <td style={{ padding: '0.8rem 0.55rem', textAlign: 'center' }}>
                          {(() => {
                            const ds = t.dgii_status || {};
                            const isLive = Boolean(ds.enabled);
                            const envLabel = ds.environment === 'prod'
                              ? 'e-CF Prod'
                              : ds.environment === 'cert'
                                ? 'e-CF Cert'
                                : ds.environment === 'test'
                                  ? 'e-CF Test'
                                  : 'Inactivo';
                            const expiringSoon = Boolean(ds.cert_expiring_soon && !ds.cert_expired);
                            return (
                              <button
                                onClick={() => handleOpenDgiiModal(t)}
                                title="Configurar Facturación Electrónica DGII (e-CF)"
                                style={{
                                  background: ds.cert_expired
                                    ? '#fef2f2'
                                    : expiringSoon
                                      ? '#fffbeb'
                                      : isLive
                                        ? '#eff6ff'
                                        : '#f8fafc',
                                  border: `1.5px solid ${ds.cert_expired ? '#ef4444' : expiringSoon ? '#f59e0b' : isLive ? '#3b82f6' : '#cbd5e1'}`,
                                  color: ds.cert_expired ? '#b91c1c' : expiringSoon ? '#b45309' : isLive ? '#1d4ed8' : '#64748b',
                                  padding: '0.26rem 0.55rem',
                                  borderRadius: '20px',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.3rem',
                                  fontSize: '0.72rem',
                                  fontWeight: '700',
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {isLive ? <ToggleRight size={15} color="#3b82f6" /> : <ToggleLeft size={15} color="#94a3b8" />}
                                {envLabel}
                              </button>
                            );
                          })()}
                        </td>

                        {/* Estado */}
                        <td style={{ padding: '0.8rem 0.55rem', textAlign: 'center' }}>
                          {(() => {
                            const { st, isCancelling, isCancelled } = getTenantLifecycleInfo(t);
                            const periodEndStr = formatShortDate(t.subscription_period_end);
                            const cancelDateStr = formatShortDate(t.cancelled_requested_at || t.subscription_updated_at);
                            const badgeCfg = isCancelling
                              ? { label: 'En proceso de cancelación', bg: '#fff7ed', border: '#fb923c', color: '#c2410c' }
                              : isCancelled
                                ? { label: 'Cancelado', bg: '#f1f5f9', border: '#cbd5e1', color: '#475569' }
                                : st === 'active'
                                  ? { label: 'Activo', bg: '#ecfdf5', border: '#a7f3d0', color: '#047857' }
                                  : st === 'pending'
                                    ? { label: 'Pendiente de pago', bg: '#fffbeb', border: '#fde68a', color: '#b45309' }
                                    : st === 'past_due'
                                      ? { label: 'Pago vencido', bg: '#fff7ed', border: '#fed7aa', color: '#c2410c' }
                                      : { label: 'Suspendido', bg: '#fff1f2', border: '#fecdd3', color: '#be123c' };
                            return (
                              <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem' }}>
                                <span
                                  title={isCancelling && t.cancel_reason ? t.cancel_reason : undefined}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.3rem',
                                    padding: '0.22rem 0.55rem',
                                    borderRadius: '20px',
                                    fontSize: '0.71rem',
                                    fontWeight: '800',
                                    background: badgeCfg.bg,
                                    border: `1px solid ${badgeCfg.border}`,
                                    color: badgeCfg.color,
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {badgeCfg.label}
                                </span>
                                {isCancelling && (
                                  <span style={{ fontSize: '0.66rem', color: '#9a3412', fontWeight: '600', lineHeight: 1.25, textAlign: 'center' }}>
                                    {periodEndStr ? `Hasta ${periodEndStr}` : ''}
                                    {cancelDateStr ? `${periodEndStr ? ' · ' : ''}Cancelada ${cancelDateStr}` : ''}
                                  </span>
                                )}
                                {!isCancelling && !isCancelled && st === 'active' && t.auto_renew === false && (
                                  <span style={{ fontSize: '0.66rem', color: '#64748b', fontWeight: '600', lineHeight: 1.25, textAlign: 'center' }}>
                                    Sin auto-renovación
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Acciones */}
                        <td style={{ padding: '0.8rem 0.85rem 0.8rem 0.55rem', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'stretch', minWidth: '112px' }}>
                            <button
                              type="button"
                              onClick={() => handleGeneratePaymentLink(t)}
                              disabled={generatingPaymentLinkId === t.id}
                              style={{
                                background: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                color: '#1d4ed8',
                                borderRadius: '8px',
                                padding: '0.28rem 0.55rem',
                                cursor: 'pointer',
                                fontSize: '0.72rem',
                                fontWeight: '700',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {generatingPaymentLinkId === t.id ? 'Generando...' : 'Enlace de pago'}
                            </button>
                            {(() => {
                              const { isCancelling } = getTenantLifecycleInfo(t);
                              if (isCancelling) {
                                return (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleStatus(t.id, t.status, t.business_name, 'active')}
                                      style={{
                                        background: '#ecfdf5',
                                        border: '1px solid #a7f3d0',
                                        color: '#059669',
                                        borderRadius: '8px',
                                        padding: '0.28rem 0.55rem',
                                        cursor: 'pointer',
                                        fontSize: '0.72rem',
                                        fontWeight: '700',
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      Reactivar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleStatus(t.id, t.status, t.business_name, 'suspended')}
                                      style={{
                                        background: '#fff1f2',
                                        border: '1px solid #fecdd3',
                                        color: '#e11d48',
                                        borderRadius: '8px',
                                        padding: '0.28rem 0.55rem',
                                        cursor: 'pointer',
                                        fontSize: '0.72rem',
                                        fontWeight: '700',
                                        whiteSpace: 'nowrap'
                                      }}
                                    >
                                      Suspender ahora
                                    </button>
                                  </>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={() => handleToggleStatus(t.id, t.status, t.business_name)}
                                  style={{
                                    background: t.status === 'active' ? '#fff1f2' : '#ecfdf5',
                                    border: `1px solid ${t.status === 'active' ? '#fecdd3' : '#a7f3d0'}`,
                                    color: t.status === 'active' ? '#e11d48' : '#059669',
                                    borderRadius: '8px',
                                    padding: '0.28rem 0.55rem',
                                    cursor: 'pointer',
                                    fontSize: '0.72rem',
                                    fontWeight: '700',
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {t.status === 'active' ? 'Suspender' : t.status === 'pending' ? 'Activar manual' : 'Reactivar'}
                                </button>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {filteredTenants.length > PAGE_SIZE && (
            <div style={{ padding: '0.9rem 1.5rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', color: '#475569' }}>
              <span>Mostrando página {tenantPage} de {Math.ceil(filteredTenants.length / PAGE_SIZE)} ({filteredTenants.length} empresas)</span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button disabled={tenantPage <= 1} onClick={() => setTenantPage(p => Math.max(1, p - 1))} style={{ padding: '0.35rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: tenantPage <= 1 ? 'not-allowed' : 'pointer' }}>Anterior</button>
                <button disabled={tenantPage >= Math.ceil(filteredTenants.length / PAGE_SIZE)} onClick={() => setTenantPage(p => p + 1)} style={{ padding: '0.35rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: tenantPage >= Math.ceil(filteredTenants.length / PAGE_SIZE) ? 'not-allowed' : 'pointer' }}>Siguiente</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: CONSTRUCTOR DE PLANES SAAS & GRANDFATHERING */}
      {/* ========================================================================= */}
      {activeTab === 'plans' && (
        <div>
          {/* Explanation Banner */}
          <div style={{
            background: 'linear-gradient(135deg, #f8fafc, #eff6ff)',
            border: '1.5px solid #bfdbfe',
            borderRadius: '16px',
            padding: '1.25rem 1.75rem',
            marginBottom: '2rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#dbeafe', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Crown size={22} color="#1d4ed8" />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: '#1e3a8a' }}>
                  Política de Grandfathering & Add-ons Modular
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: '#3b82f6', maxWidth: '850px' }}>
                  Cuando retiras un plan marcándolo como <strong>No Público</strong>, ningún nuevo cliente podrá contratarlo, pero todas las empresas existentes que lo adquirieron conservan su plan y tarifas para siempre. Las <strong>Membresías</strong> se venden como un Add-on aparte del plan base.
                </p>
              </div>
            </div>
            <button
              onClick={openNewPlanModal}
              style={{
                background: '#1d4ed8',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                padding: '0.65rem 1.25rem',
                fontSize: '0.85rem',
                fontWeight: '800',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                boxShadow: '0 4px 12px rgba(29, 78, 216, 0.25)'
              }}
            >
              <Plus size={16} strokeWidth={2.5} />
              Crear Nuevo Plan
            </button>
          </div>

          {/* Cards Grid de Planes */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
            {plans.map((p) => {
              const features = typeof p.included_features === 'object' && p.included_features !== null
                ? p.included_features
                : {};

              return (
                <div
                  key={p.id}
                  style={{
                    background: '#ffffff',
                    border: p.is_public ? '2px solid #3b82f6' : '1.5px solid #cbd5e1',
                    borderRadius: '18px',
                    padding: '1.75rem',
                    boxShadow: p.is_public ? '0 8px 25px rgba(59,130,246,0.12)' : '0 4px 16px rgba(0,0,0,0.03)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    position: 'relative'
                  }}
                >
                  <div>
                    {/* Header Card */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '900', color: '#0f172a' }}>
                          {p.name}
                        </h3>
                        <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.15rem' }}>
                          Código: <code>{p.code}</code>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#0f172a' }}>
                          ${parseFloat(p.price_per_branch || p.price || 99).toFixed(2)}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: '600' }}>
                          / mes por sucursal
                        </div>
                      </div>
                    </div>

                    <p style={{ fontSize: '0.825rem', color: '#64748b', lineHeight: '1.5', minHeight: '38px', marginBottom: '1rem' }}>
                      {p.description || 'Plan modular con licencias asignables por sucursal física.'}
                    </p>

                    {/* Status Badges */}
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
                      <span style={{
                        background: p.is_public ? '#ecfdf5' : '#fef3c7',
                        border: `1px solid ${p.is_public ? '#a7f3d0' : '#fde68a'}`,
                        color: p.is_public ? '#047857' : '#b45309',
                        padding: '0.2rem 0.6rem',
                        borderRadius: '6px',
                        fontSize: '0.72rem',
                        fontWeight: '800'
                      }}>
                        {p.is_public ? '🟢 Público (Nuevas Ventas)' : '🟠 Grandfathered (Retirado)'}
                      </span>

                      <span style={{
                        background: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        color: '#1d4ed8',
                        padding: '0.2rem 0.6rem',
                        borderRadius: '6px',
                        fontSize: '0.72rem',
                        fontWeight: '800'
                      }}>
                        {p.active_subscribers_count || 0} {(parseInt(p.active_subscribers_count) === 1) ? 'empresa' : 'empresas'}
                      </span>

                      <span style={{
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        color: '#475569',
                        padding: '0.2rem 0.6rem',
                        borderRadius: '6px',
                        fontSize: '0.72rem',
                        fontWeight: '700'
                      }}>
                        {p.users_per_branch || 3} usuarios base / sede
                      </span>
                    </div>

                    {/* Feature Flags Checklist */}
                    <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '1rem', marginBottom: '1.5rem' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: '800', textTransform: 'uppercase', color: '#94a3b8', marginBottom: '0.65rem' }}>
                        Módulos Incluidos en este Plan
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', fontSize: '0.78rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.pos ? '#0f172a' : '#94a3b8' }}>
                          {features.pos ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          POS & Ventas
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.inventory ? '#0f172a' : '#94a3b8' }}>
                          {features.inventory ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          Control Inventario
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.payroll ? '#0f172a' : '#94a3b8' }}>
                          {features.payroll ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          Nómina & Comisiones
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.attendance ? '#0f172a' : '#94a3b8' }}>
                          {features.attendance ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          Kiosco Asistencia
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.dgii_ecf ? '#0f172a' : '#94a3b8' }}>
                          {features.dgii_ecf ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          DGII e-CF
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.reports ? '#0f172a' : '#94a3b8' }}>
                          {features.reports ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          Reportes Analítica
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: (features.cash_registers ?? features.cajas) ? '#0f172a' : '#94a3b8' }}>
                          {(features.cash_registers ?? features.cajas) ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          Control de Cajas
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.services_catalog ? '#0f172a' : '#94a3b8' }}>
                          {features.services_catalog ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          Catálogo Servicios
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: features.clients ? '#0f172a' : '#94a3b8' }}>
                          {features.clients ? <Check size={14} color="#10b981" /> : <X size={14} color="#cbd5e1" />}
                          Clientes / CRM
                        </div>
                      </div>

                      {/* Membresías Add-on Callout */}
                      <div style={{
                        marginTop: '0.75rem',
                        padding: '0.5rem 0.75rem',
                        borderRadius: '8px',
                        background: features.memberships ? '#fdf2f8' : '#f8fafc',
                        border: `1px solid ${features.memberships ? '#fbcfe8' : '#e2e8f0'}`,
                        fontSize: '0.75rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between'
                      }}>
                        <span style={{ fontWeight: '700', color: features.memberships ? '#db2777' : '#64748b' }}>
                          🎟️ Suscripciones y Membresías
                        </span>
                        <span style={{ fontWeight: '800', color: features.memberships ? '#db2777' : '#94a3b8' }}>
                          {features.memberships
                            ? 'Incluido en Plan'
                            : pricingSettings.memberships_addon_branches_per_block === 1
                              ? `Add-on US$${pricingSettings.memberships_addon_price_usd}/mes por sucursal + implementación`
                              : `Add-on US$${pricingSettings.memberships_addon_price_usd}/mes c/${pricingSettings.memberships_addon_branches_per_block} suc. + implementación`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions Footer */}
                  <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '1rem', display: 'flex', gap: '0.6rem' }}>
                    <button
                      onClick={() => handleTogglePlanPublic(p)}
                      style={{
                        flex: 1,
                        background: p.is_public ? '#fffbeb' : '#eff6ff',
                        border: `1px solid ${p.is_public ? '#fde68a' : '#bfdbfe'}`,
                        color: p.is_public ? '#b45309' : '#1d4ed8',
                        padding: '0.55rem',
                        borderRadius: '8px',
                        fontSize: '0.78rem',
                        fontWeight: '800',
                        cursor: 'pointer'
                      }}
                    >
                      {p.is_public ? 'Retirar (Grandfather)' : 'Publicar para Venta'}
                    </button>

                    <button
                      onClick={() => openEditPlanModal(p)}
                      style={{
                        background: '#f8fafc',
                        border: '1px solid #cbd5e1',
                        color: '#0f172a',
                        padding: '0.55rem 0.85rem',
                        borderRadius: '8px',
                        fontSize: '0.78rem',
                        fontWeight: '700',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.35rem'
                      }}
                    >
                      <Edit3 size={14} />
                      Editar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: FACTURACIÓN SAAS & SUSCRIPCIONES DE PLATAFORMA (/saas/facturacion) */}
      {/* ========================================================================= */}
      {activeTab === 'invoices' && (() => {
        const q = billingSearch.trim().toLowerCase();
        const isSubCancelling = (s) => {
          const subSt = String(s.status || '').toLowerCase();
          const tSt = String(s.tenant_status || '').toLowerCase();
          return Boolean(s.cancel_at_period_end) || (subSt === 'cancelled' && tSt === 'active');
        };
        const getSubBadge = (s) => {
          const st = String(s.status || '').toLowerCase();
          if (isSubCancelling(s)) return { label: 'En proceso de cancelación', bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' };
          if (st === 'active') return { label: 'Activo', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' };
          if (st === 'pending' || st === 'pending_payment') return { label: 'Pendiente de pago', bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
          if (st === 'past_due') return { label: 'Pago vencido', bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' };
          if (st === 'suspended') return { label: 'Suspendido', bg: '#fff1f2', color: '#be123c', border: '#fecdd3' };
          if (st === 'cancelled' || st === 'expired') return { label: 'Cancelado', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
          return { label: st || 'Desconocido', bg: '#f8fafc', color: '#475569', border: '#e2e8f0' };
        };
        const getInvBadge = (status) => {
          const st = String(status || '').toLowerCase();
          if (st === 'paid') return { label: 'Pagada', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' };
          if (st === 'open' || st === 'pending') return { label: 'Pendiente', bg: '#fffbeb', color: '#b45309', border: '#fde68a' };
          if (st === 'past_due') return { label: 'Vencida', bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' };
          if (st === 'void' || st === 'cancelled') return { label: 'Anulada', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
          return { label: st || '—', bg: '#f8fafc', color: '#475569', border: '#e2e8f0' };
        };
        const filteredSubs = subscriptions.filter((s) => {
          const st = String(s.status || '').toLowerCase();
          const cancelling = isSubCancelling(s);
          let matchesStatus = true;
          if (subStatusFilter === 'cancelling') matchesStatus = cancelling;
          else if (subStatusFilter === 'pending') matchesStatus = st === 'pending' || st === 'pending_payment';
          else if (subStatusFilter === 'active') matchesStatus = st === 'active' && !cancelling;
          else if (subStatusFilter === 'cancelled') matchesStatus = (st === 'cancelled' || st === 'expired') && !cancelling;
          else if (subStatusFilter !== 'all') matchesStatus = st === subStatusFilter;
          const matchesSearch = !q || (s.business_name || s.salon_name || '').toLowerCase().includes(q) || (s.plan_code || '').toLowerCase().includes(q);
          return matchesStatus && matchesSearch;
        });
        const filteredInvs = invoices.filter((inv) => {
          const matchesStatus = invStatusFilter === 'all' || String(inv.status).toLowerCase() === invStatusFilter;
          const matchesSearch = !q || (inv.business_name || '').toLowerCase().includes(q) || (inv.invoice_number || String(inv.id) || '').toLowerCase().includes(q);
          return matchesStatus && matchesSearch;
        });
        const pagedSubs = filteredSubs.slice((subPage - 1) * PAGE_SIZE, subPage * PAGE_SIZE);
        const pagedInvs = filteredInvs.slice((invPage - 1) * PAGE_SIZE, invPage * PAGE_SIZE);

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '14px', padding: '1rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <div style={{ fontWeight: '800', color: '#1e3a8a', fontSize: '0.95rem' }}>Facturación B2B de Plataforma (Etereas → Empresas)</div>
                <div style={{ fontSize: '0.82rem', color: '#1e40af', marginTop: '0.15rem' }}>
                  Facturación recurrente y cobros SaaS procesados mediante CardNet (tasa USD → DOP aplicable a nuevas órdenes).
                </div>
              </div>
              <input
                type="text"
                placeholder="Buscar por empresa, plan o factura..."
                value={billingSearch}
                onChange={(e) => { setBillingSearch(e.target.value); setSubPage(1); setInvPage(1); }}
                style={{ padding: '0.55rem 0.9rem', borderRadius: '10px', border: '1px solid #93c5fd', background: '#fff', minWidth: '250px', fontSize: '0.85rem' }}
              />
            </div>

            {/* Tasa de cambio manual USD -> DOP */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem 1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: '#0f172a' }}>
                    Tasa de cambio USD → DOP
                  </h2>
                  <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.2rem' }}>
                    Define manualmente el tipo de cambio aplicado a nuevos cobros SaaS en CardNet (pesos dominicanos). No afecta órdenes ni facturas previas.
                  </div>
                </div>
                {fxRateData.current ? (
                  <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '0.6rem 1rem', textAlign: 'right' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#166534', textTransform: 'uppercase' }}>Tasa vigente</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: '800', color: '#14532d' }}>
                      RD${fxRateData.current.rateFormatted} / US$1
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#15803d', marginTop: '0.15rem' }}>
                      Actualizada: {fxRateData.current.updatedAt ? new Date(fxRateData.current.updatedAt).toLocaleString('es-DO') : '—'}
                      {fxRateData.current.updatedByEmail ? ` · por ${fxRateData.current.updatedByEmail}` : ''}
                    </div>
                  </div>
                ) : (
                  <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', padding: '0.6rem 1rem', color: '#991b1b', fontSize: '0.82rem', fontWeight: '700' }}>
                    Sin tasa configurada — los nuevos cobros CardNet están bloqueados hasta definir una tasa válida.
                  </div>
                )}
              </div>

              <form onSubmit={handleSaveFxRate} style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div style={{ minWidth: '180px' }}>
                  <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.3rem' }}>
                    Nueva tasa (RD$ por US$1)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="60.0000"
                    value={fxRateInput}
                    onChange={(e) => setFxRateInput(e.target.value)}
                    style={{ width: '100%', padding: '0.55rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontWeight: '700' }}
                  />
                </div>
                <div style={{ flex: 1, minWidth: '220px' }}>
                  <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: '700', color: '#334155', marginBottom: '0.3rem' }}>
                    Motivo / referencia (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Actualización semanal de referencia"
                    value={fxReasonInput}
                    onChange={(e) => setFxReasonInput(e.target.value)}
                    style={{ width: '100%', padding: '0.55rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.88rem' }}
                  />
                </div>
                <button
                  type="submit"
                  disabled={fxSaving}
                  style={{
                    padding: '0.6rem 1.15rem',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#0f172a',
                    color: '#ffffff',
                    fontWeight: '700',
                    fontSize: '0.86rem',
                    cursor: fxSaving ? 'not-allowed' : 'pointer',
                    opacity: fxSaving ? 0.65 : 1,
                  }}
                >
                  {fxSaving ? 'Guardando...' : 'Actualizar tasa'}
                </button>
              </form>

              {fxError && (
                <div style={{ marginTop: '0.75rem', padding: '0.55rem 0.85rem', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: '0.82rem' }}>
                  {fxError}
                </div>
              )}
              {fxSuccess && (
                <div style={{ marginTop: '0.75rem', padding: '0.55rem 0.85rem', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', fontSize: '0.82rem' }}>
                  {fxSuccess}
                </div>
              )}

              {Array.isArray(fxRateData.history) && fxRateData.history.length > 0 && (
                <div style={{ marginTop: '1rem', overflowX: 'auto', borderTop: '1px solid #f1f5f9', paddingTop: '0.85rem' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: '800', color: '#475569', marginBottom: '0.5rem', textTransform: 'uppercase' }}>
                    Historial de cambios ({fxRateData.history.length})
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', color: '#64748b', borderBottom: '1px solid #e2e8f0' }}>
                        <th style={{ padding: '0.45rem 0.6rem' }}>Fecha</th>
                        <th style={{ padding: '0.45rem 0.6rem' }}>Valor anterior</th>
                        <th style={{ padding: '0.45rem 0.6rem' }}>Valor nuevo</th>
                        <th style={{ padding: '0.45rem 0.6rem' }}>Administrador</th>
                        <th style={{ padding: '0.45rem 0.6rem' }}>Motivo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fxRateData.history.slice(0, 10).map((h) => (
                        <tr key={h.id} style={{ borderBottom: '1px solid #f8fafc', color: '#0f172a' }}>
                          <td style={{ padding: '0.45rem 0.6rem', whiteSpace: 'nowrap' }}>
                            {h.createdAt ? new Date(h.createdAt).toLocaleString('es-DO') : '—'}
                          </td>
                          <td style={{ padding: '0.45rem 0.6rem', color: '#64748b' }}>
                            {h.previousRateFormatted ? `RD$${h.previousRateFormatted}` : 'Inicial'}
                          </td>
                          <td style={{ padding: '0.45rem 0.6rem', fontWeight: '700' }}>
                            RD${h.newRateFormatted}
                          </td>
                          <td style={{ padding: '0.45rem 0.6rem' }}>
                            {h.actorEmail || (h.actorUserId ? `ID ${h.actorUserId}` : 'Sistema')}
                          </td>
                          <td style={{ padding: '0.45rem 0.6rem', color: '#475569' }}>
                            {h.reason || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Suscripciones SaaS */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
              <div style={{ padding: '1.15rem 1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: '#0f172a' }}>Suscripciones SaaS ({filteredSubs.length})</h2>
                <select
                  value={subStatusFilter}
                  onChange={(e) => { setSubStatusFilter(e.target.value); setSubPage(1); }}
                  style={{ padding: '0.4rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: '600' }}
                >
                  <option value="all">Todos los estados</option>
                  <option value="active">Activas</option>
                  <option value="cancelling">En proceso de cancelación</option>
                  <option value="past_due">Pago vencido</option>
                  <option value="suspended">Suspendidas</option>
                  <option value="cancelled">Canceladas</option>
                  <option value="pending">Pendientes de pago</option>
                </select>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '0.85rem 1.25rem' }}>Empresa</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Plan / Ciclo</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Estado Comercial</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Fin de Período</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Gracia Hasta</th>
                      <th style={{ padding: '0.85rem 1.25rem', textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedSubs.length === 0 ? (
                      <tr><td colSpan={6} style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>No hay suscripciones SaaS para los filtros seleccionados.</td></tr>
                    ) : pagedSubs.map((s) => {
                      const sb = getSubBadge(s);
                      return (
                      <tr key={s.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.85rem 1.25rem', fontWeight: '700', color: '#0f172a' }}>{s.business_name || s.salon_name || s.tenant_id}</td>
                        <td style={{ padding: '0.85rem 1rem' }}>{s.plan_code} · {s.billing_cycle || 'monthly'} ({s.currency || 'USD'})</td>
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <span style={{ padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: '700', background: sb.bg, color: sb.color, border: `1px solid ${sb.border}`, whiteSpace: 'nowrap' }}>
                            {sb.label}
                          </span>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', color: '#475569' }}>{s.current_period_end ? new Date(s.current_period_end).toLocaleDateString() : '—'}</td>
                        <td style={{ padding: '0.85rem 1rem', color: '#475569' }}>{s.grace_period_until ? new Date(s.grace_period_until).toLocaleDateString() : '—'}</td>
                        <td style={{ padding: '0.85rem 1.25rem', textAlign: 'right' }}>
                          <button
                            onClick={() => setGraceModal({ tenantId: s.tenant_id, businessName: s.business_name || s.salon_name || s.tenant_id, additionalDays: 5, reason: '' })}
                            style={{ padding: '0.35rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', cursor: 'pointer', fontWeight: '700', fontSize: '0.78rem' }}
                          >
                            Extender gracia
                          </button>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredSubs.length > PAGE_SIZE && (
                <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                  <span>Página {subPage} de {Math.ceil(filteredSubs.length / PAGE_SIZE)}</span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button disabled={subPage <= 1} onClick={() => setSubPage(p => p - 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}>Anterior</button>
                    <button disabled={subPage >= Math.ceil(filteredSubs.length / PAGE_SIZE)} onClick={() => setSubPage(p => p + 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}>Siguiente</button>
                  </div>
                </div>
              )}
            </div>

            {/* Facturas SaaS */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
              <div style={{ padding: '1.15rem 1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: '#0f172a' }}>Facturas SaaS de Plataforma ({filteredInvs.length})</h2>
                <select
                  value={invStatusFilter}
                  onChange={(e) => { setInvStatusFilter(e.target.value); setInvPage(1); }}
                  style={{ padding: '0.4rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: '600' }}
                >
                  <option value="all">Todos los estados</option>
                  <option value="paid">Pagadas</option>
                  <option value="open">Pendientes (open)</option>
                  <option value="past_due">Vencidas</option>
                  <option value="void">Anuladas</option>
                </select>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '0.85rem 1.25rem' }}>Factura #</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Empresa</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Monto</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Estado</th>
                      <th style={{ padding: '0.85rem 1rem' }}>Emisión</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedInvs.length === 0 ? (
                      <tr><td colSpan={5} style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Aún no existen facturas SaaS emitidas para los filtros seleccionados.</td></tr>
                    ) : pagedInvs.map((inv) => {
                      const ib = getInvBadge(inv.status);
                      return (
                      <tr key={inv.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.85rem 1.25rem', fontWeight: '700' }}>{inv.invoice_number || inv.id}</td>
                        <td style={{ padding: '0.85rem 1rem' }}>{inv.business_name || inv.tenant_id}</td>
                        <td style={{ padding: '0.85rem 1rem', fontWeight: '700' }}>
                          {inv.currency || 'USD'}{' '}
                          {Number(
                            inv.total_amount ?? (inv.total_minor != null ? Number(inv.total_minor) / 100 : (inv.amount ?? 0))
                          ).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <span style={{ padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: '700', background: ib.bg, color: ib.color, border: `1px solid ${ib.border}`, whiteSpace: 'nowrap' }}>
                            {ib.label}
                          </span>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', color: '#475569' }}>{inv.created_at ? new Date(inv.created_at).toLocaleDateString() : '—'}</td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredInvs.length > PAGE_SIZE && (
                <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                  <span>Página {invPage} de {Math.ceil(filteredInvs.length / PAGE_SIZE)}</span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button disabled={invPage <= 1} onClick={() => setInvPage(p => p - 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}>Anterior</button>
                    <button disabled={invPage >= Math.ceil(filteredInvs.length / PAGE_SIZE)} onClick={() => setInvPage(p => p + 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}>Siguiente</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB: PAGOS E INTENTOS DE COBRO SAAS (/saas/pagos) */}
      {/* ========================================================================= */}
      {activeTab === 'payments' && (() => {
        const PAYMENTS_PAGE_SIZE = 15;
        const SOURCE_LABELS = {
          superadmin_payment_link: 'Enlace de pago',
          self_service: 'Autoservicio',
          branch_addon: 'Sucursal adicional',
          addon_memberships: 'Add-on Membresías',
          extra_seats: 'Asientos extra',
          renewal_auto: 'Renovación auto',
          renewal_or_direct: 'Pago directo / Renovación',
        };
        const getStatusBadge = (st) => {
          const s = String(st || '').toLowerCase();
          if (s === 'approved' || s === 'paid' || s === 'success') {
            return { label: 'Aprobado', bg: '#ecfdf5', border: '#a7f3d0', color: '#047857' };
          }
          if (s === 'declined' || s === 'failed' || s === 'failed_final') {
            return { label: 'Rechazado', bg: '#fef2f2', border: '#fecaca', color: '#b91c1c' };
          }
          if (s === 'processing') {
            return { label: 'Sin completar / Proceso', bg: '#fffbeb', border: '#fde68a', color: '#b45309' };
          }
          if (s === 'pending_payment' || s === 'pending') {
            return { label: 'Pendiente de pago', bg: '#eff6ff', border: '#bfdbfe', color: '#1d4ed8' };
          }
          if (s === 'cancelled') {
            return { label: 'Cancelado', bg: '#f1f5f9', border: '#cbd5e1', color: '#475569' };
          }
          if (s === 'expired') {
            return { label: 'Expirado', bg: '#f1f5f9', border: '#cbd5e1', color: '#64748b' };
          }
          if (s === 'unknown_timeout' || s === 'reconciling' || s === 'retry_scheduled') {
            return { label: s === 'retry_scheduled' ? 'Reintento prog.' : 'Requiere atención', bg: '#fff7ed', border: '#fdba74', color: '#c2410c' };
          }
          return { label: st || 'Desconocido', bg: '#f8fafc', border: '#cbd5e1', color: '#475569' };
        };
        const formatDoDateTime = (val) => {
          if (!val) return '—';
          try {
            return new Date(val).toLocaleString('es-DO', {
              timeZone: 'America/Santo_Domingo',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            });
          } catch {
            return String(val);
          }
        };
        const formatMoney = (amount, currency = 'DOP') => {
          const cur = String(currency || 'DOP').toUpperCase();
          const num = Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          return cur === 'USD' ? `US$${num}` : `RD$${num}`;
        };

        const tenantOptionsMap = new Map();
        paymentAttempts.forEach((a) => {
          if (a.tenant_id && !tenantOptionsMap.has(String(a.tenant_id))) {
            tenantOptionsMap.set(String(a.tenant_id), a.business_name || a.tenant_id);
          }
        });
        const tenantOptions = Array.from(tenantOptionsMap.entries()).sort((a, b) => a[1].localeCompare(b[1]));

        const pq = paymentSearch.trim().toLowerCase();
        const filteredAttempts = paymentAttempts.filter((a) => {
          if (paymentTenantFilter !== 'all' && String(a.tenant_id) !== paymentTenantFilter) return false;
          if (paymentSourceFilter !== 'all' && a.source !== paymentSourceFilter) return false;
          if (paymentStatusFilter !== 'all') {
            const st = String(a.status || '').toLowerCase();
            if (paymentStatusFilter === 'abandoned_pending') {
              if (!['processing', 'pending_payment', 'cancelled', 'expired', 'pending'].includes(st)) return false;
            } else if (paymentStatusFilter === 'declined') {
              if (!['declined', 'failed_final', 'failed'].includes(st)) return false;
            } else if (paymentStatusFilter === 'attention') {
              if (!['unknown_timeout', 'retry_scheduled', 'reconciling'].includes(st) && !a.requires_reconciliation) return false;
            } else if (paymentStatusFilter === 'cancelled_expired') {
              if (!['cancelled', 'expired'].includes(st)) return false;
            } else if (st !== paymentStatusFilter) {
              return false;
            }
          }
          if (!pq) return true;
          return [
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
            .some((v) => String(v).toLowerCase().includes(pq));
        });

        const totalPages = Math.max(1, Math.ceil(filteredAttempts.length / PAYMENTS_PAGE_SIZE));
        const safePage = Math.min(paymentPage, totalPages);
        const pagedAttempts = filteredAttempts.slice((safePage - 1) * PAYMENTS_PAGE_SIZE, safePage * PAYMENTS_PAGE_SIZE);

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* KPI Summary Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.9rem' }}>
              <button
                type="button"
                onClick={() => { setPaymentStatusFilter('all'); setPaymentPage(1); }}
                style={{
                  textAlign: 'left',
                  background: '#ffffff',
                  border: paymentStatusFilter === 'all' ? '2px solid #0f172a' : '1px solid #e2e8f0',
                  borderRadius: '14px',
                  padding: '1rem 1.15rem',
                  cursor: 'pointer',
                  boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                }}
              >
                <div style={{ fontSize: '0.73rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>Total Intentos</div>
                <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#0f172a', marginTop: '0.2rem' }}>{paymentAttemptsSummary.total}</div>
                <div style={{ fontSize: '0.73rem', color: '#64748b', marginTop: '0.15rem' }}>Órdenes, pagos y renovaciones</div>
              </button>

              <button
                type="button"
                onClick={() => { setPaymentStatusFilter('approved'); setPaymentPage(1); }}
                style={{
                  textAlign: 'left',
                  background: '#ecfdf5',
                  border: paymentStatusFilter === 'approved' ? '2px solid #047857' : '1px solid #a7f3d0',
                  borderRadius: '14px',
                  padding: '1rem 1.15rem',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontSize: '0.73rem', fontWeight: '800', color: '#047857', textTransform: 'uppercase' }}>Aprobados</div>
                <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#065f46', marginTop: '0.2rem' }}>{paymentAttemptsSummary.approved}</div>
                <div style={{ fontSize: '0.73rem', color: '#047857', marginTop: '0.15rem', fontWeight: '700' }}>
                  RD${Number(paymentAttemptsSummary.approved_total_dop || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  {Number(paymentAttemptsSummary.approved_total_usd || 0) > 0 && ` · US$${Number(paymentAttemptsSummary.approved_total_usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                </div>
              </button>

              <button
                type="button"
                onClick={() => { setPaymentStatusFilter('declined'); setPaymentPage(1); }}
                style={{
                  textAlign: 'left',
                  background: '#fef2f2',
                  border: paymentStatusFilter === 'declined' ? '2px solid #b91c1c' : '1px solid #fecaca',
                  borderRadius: '14px',
                  padding: '1rem 1.15rem',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontSize: '0.73rem', fontWeight: '800', color: '#b91c1c', textTransform: 'uppercase' }}>Rechazados / Fallidos</div>
                <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#991b1b', marginTop: '0.2rem' }}>{paymentAttemptsSummary.declined}</div>
                <div style={{ fontSize: '0.73rem', color: '#b91c1c', marginTop: '0.15rem' }}>Fondos, límites o rechazo banco</div>
              </button>

              <button
                type="button"
                onClick={() => { setPaymentStatusFilter('abandoned_pending'); setPaymentPage(1); }}
                style={{
                  textAlign: 'left',
                  background: '#fffbeb',
                  border: paymentStatusFilter === 'abandoned_pending' ? '2px solid #b45309' : '1px solid #fde68a',
                  borderRadius: '14px',
                  padding: '1rem 1.15rem',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontSize: '0.73rem', fontWeight: '800', color: '#b45309', textTransform: 'uppercase' }}>Abandonados / Pendientes</div>
                <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#92400e', marginTop: '0.2rem' }}>{paymentAttemptsSummary.abandoned_or_pending}</div>
                <div style={{ fontSize: '0.73rem', color: '#b45309', marginTop: '0.15rem' }}>
                  Sin confirmar, expirados o en espera
                  {paymentAttemptsSummary.needs_attention > 0 ? ` · ${paymentAttemptsSummary.needs_attention} req. atención` : ''}
                </div>
              </button>
            </div>

            {/* Filter Toolbar + Table Card */}
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
              <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: '800', color: '#0f172a' }}>
                    Auditoría de Pagos e Intentos ({filteredAttempts.length})
                  </h2>
                  <p style={{ margin: '0.15rem 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                    Detalle exacto de cada intento de cobro SaaS en CardNet: aprobaciones, códigos de rechazo, abandonos y enlaces pendientes.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="text"
                    placeholder="Buscar empresa, orden, código, motivo..."
                    value={paymentSearch}
                    onChange={(e) => { setPaymentSearch(e.target.value); setPaymentPage(1); }}
                    style={{ padding: '0.45rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', minWidth: '215px', background: '#f8fafc' }}
                  />
                  <select
                    value={paymentStatusFilter}
                    onChange={(e) => { setPaymentStatusFilter(e.target.value); setPaymentPage(1); }}
                    style={{ padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: '600', background: '#fff' }}
                  >
                    <option value="all">Todos los estados</option>
                    <option value="approved">Aprobados</option>
                    <option value="declined">Rechazados / Fallidos</option>
                    <option value="processing">En proceso / Sin completar</option>
                    <option value="pending_payment">Pendientes de pago</option>
                    <option value="abandoned_pending">Abandonados o Pendientes</option>
                    <option value="cancelled_expired">Cancelados / Expirados</option>
                    <option value="attention">Timeout / Requiere atención</option>
                  </select>
                  <select
                    value={paymentSourceFilter}
                    onChange={(e) => { setPaymentSourceFilter(e.target.value); setPaymentPage(1); }}
                    style={{ padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: '600', background: '#fff' }}
                  >
                    <option value="all">Todos los orígenes</option>
                    <option value="superadmin_payment_link">Enlace de pago</option>
                    <option value="self_service">Autoservicio / Onboarding</option>
                    <option value="branch_addon">Sucursal adicional</option>
                    <option value="addon_memberships">Add-on Membresías B2C</option>
                    <option value="extra_seats">Asientos extra</option>
                    <option value="renewal_auto">Renovación automática</option>
                  </select>
                  <select
                    value={paymentTenantFilter}
                    onChange={(e) => { setPaymentTenantFilter(e.target.value); setPaymentPage(1); }}
                    style={{ padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: '600', background: '#fff', maxWidth: '185px' }}
                  >
                    <option value="all">Todas las empresas</option>
                    {tenantOptions.map(([id, name]) => (
                      <option key={id} value={id}>{name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={fetchData}
                    title="Actualizar intentos de pago"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.45rem 0.7rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: '700', fontSize: '0.78rem', cursor: 'pointer' }}
                  >
                    <RefreshCw size={14} />
                    Actualizar
                  </button>
                </div>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0', color: '#475569', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                      <th style={{ padding: '0.7rem 0.55rem 0.7rem 0.85rem', fontWeight: '800' }}>Fecha (RD)</th>
                      <th style={{ padding: '0.7rem 0.55rem', fontWeight: '800' }}>Empresa / Orden</th>
                      <th style={{ padding: '0.7rem 0.55rem', fontWeight: '800' }}>Concepto / Origen</th>
                      <th style={{ padding: '0.7rem 0.55rem', fontWeight: '800', textAlign: 'right' }}>Monto</th>
                      <th style={{ padding: '0.7rem 0.55rem', fontWeight: '800', textAlign: 'center' }}>Estado</th>
                      <th style={{ padding: '0.7rem 0.55rem', fontWeight: '800' }}>Qué pasó (Diagnóstico)</th>
                      <th style={{ padding: '0.7rem 0.85rem 0.7rem 0.55rem', fontWeight: '800', textAlign: 'right' }}>Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAttempts.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ padding: '2.5rem 1rem', textAlign: 'center', color: '#64748b' }}>
                          {loading ? 'Cargando intentos de pago...' : 'No hay intentos de cobro para los filtros seleccionados.'}
                        </td>
                      </tr>
                    ) : pagedAttempts.map((a) => {
                      const badge = getStatusBadge(a.status);
                      const isCodeOk = a.response_code === '00';
                      const srcLabel = SOURCE_LABELS[a.source] || a.source || '—';
                      const usdMinor = a.metadata?.fx_snapshot?.usd_total_minor;
                      const usdRef = usdMinor != null && a.currency !== 'USD' ? Number(usdMinor) / 100 : null;
                      return (
                        <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.72rem 0.55rem 0.72rem 0.85rem', whiteSpace: 'nowrap', color: '#334155', fontSize: '0.74rem' }}>
                            {formatDoDateTime(a.created_at)}
                          </td>
                          <td style={{ padding: '0.72rem 0.55rem', minWidth: '170px', maxWidth: '220px' }}>
                            <div style={{ fontWeight: '800', color: '#0f172a', fontSize: '0.82rem', lineHeight: 1.25 }}>{a.business_name}</div>
                            <div style={{ fontSize: '0.69rem', color: '#64748b', marginTop: '0.18rem', wordBreak: 'break-word' }}>
                              {a.order_number ? `#${a.order_number}` : ''}
                              {a.invoice_number ? `${a.order_number ? ' · ' : ''}${a.invoice_number}` : ''}
                            </div>
                          </td>
                          <td style={{ padding: '0.72rem 0.55rem' }}>
                            <span style={{ display: 'inline-block', background: '#f1f5f9', border: '1px solid #e2e8f0', color: '#334155', padding: '0.14rem 0.45rem', borderRadius: '6px', fontSize: '0.7rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                              {srcLabel}
                            </span>
                            <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: '0.18rem' }}>
                              {a.branches_count ? `${a.branches_count} ${a.branches_count === 1 ? 'sede' : 'sedes'}` : (a.plan_code || '')}
                              {a.extra_users_count > 0 ? ` · +${a.extra_users_count} usr` : ''}
                              {a.memberships_addon_enabled ? ' · Add-on B2C' : ''}
                            </div>
                          </td>
                          <td style={{ padding: '0.72rem 0.55rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: '800', color: '#0f172a', fontSize: '0.82rem' }}>{formatMoney(a.amount, a.currency)}</div>
                            {usdRef != null && (
                              <div style={{ fontSize: '0.67rem', color: '#64748b' }}>≈ US${usdRef.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                            )}
                          </td>
                          <td style={{ padding: '0.72rem 0.55rem', textAlign: 'center' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', padding: '0.18rem 0.5rem', borderRadius: '999px', fontSize: '0.69rem', fontWeight: '800', background: badge.bg, border: `1px solid ${badge.border}`, color: badge.color, whiteSpace: 'nowrap' }}>
                              {badge.label}
                            </span>
                          </td>
                          <td style={{ padding: '0.72rem 0.55rem', maxWidth: '330px' }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.35rem', flexWrap: 'wrap' }}>
                              {a.response_code && (
                                <span style={{
                                  padding: '0.08rem 0.38rem',
                                  borderRadius: '4px',
                                  fontSize: '0.67rem',
                                  fontWeight: '800',
                                  background: isCodeOk ? '#dcfce7' : '#fee2e2',
                                  color: isCodeOk ? '#166534' : '#991b1b',
                                  whiteSpace: 'nowrap',
                                }}>
                                  Cód. {a.response_code}
                                </span>
                              )}
                              <span style={{ fontSize: '0.74rem', color: '#1e293b', lineHeight: 1.35, fontWeight: '600' }}>
                                {a.diagnosis}
                              </span>
                            </div>
                            {(a.authorization_code || a.masked_card || a.reconcile_attempts > 0) && (
                              <div style={{ fontSize: '0.67rem', color: '#64748b', marginTop: '0.18rem' }}>
                                {a.authorization_code ? `Auth: ${a.authorization_code}` : ''}
                                {a.masked_card ? `${a.authorization_code ? ' · ' : ''}${a.masked_card}` : ''}
                                {a.reconcile_attempts > 0 ? `${(a.authorization_code || a.masked_card) ? ' · ' : ''}Conciliaciones: ${a.reconcile_attempts}` : ''}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.72rem 0.85rem 0.72rem 0.55rem', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={() => setSelectedPaymentAttempt(a)}
                              style={{ padding: '0.26rem 0.6rem', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: '700', fontSize: '0.72rem', cursor: 'pointer', whiteSpace: 'nowrap' }}
                            >
                              Ver
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filteredAttempts.length > PAYMENTS_PAGE_SIZE && (
                <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', color: '#475569' }}>
                  <span>Página {safePage} de {totalPages} ({filteredAttempts.length} intentos)</span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button disabled={safePage <= 1} onClick={() => setPaymentPage((p) => Math.max(1, p - 1))} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: safePage <= 1 ? 'not-allowed' : 'pointer' }}>Anterior</button>
                    <button disabled={safePage >= totalPages} onClick={() => setPaymentPage((p) => Math.min(totalPages, p + 1))} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: safePage >= totalPages ? 'not-allowed' : 'pointer' }}>Siguiente</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB 4: SEDES FÍSICAS GLOBALES (CONTROL PLANE) */}
      {/* ========================================================================= */}
      {activeTab === 'branches' && (() => {
        const bq = branchSearch.trim().toLowerCase();
        const filteredBranches = branches.filter((b) => {
          const matchesStatus =
            branchStatusFilter === 'all' ||
            (branchStatusFilter === 'active' ? b.is_active !== false : b.is_active === false);
          if (!matchesStatus) return false;
          if (!bq) return true;
          return (
            String(b.tenant_name || '').toLowerCase().includes(bq) ||
            String(b.name || '').toLowerCase().includes(bq) ||
            String(b.address || '').toLowerCase().includes(bq)
          );
        });
        const pagedBranches = filteredBranches.slice((branchPage - 1) * PAGE_SIZE, branchPage * PAGE_SIZE);
        return (
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>Directorio Global de Sedes Físicas ({filteredBranches.length})</h2>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: '#64748b' }}>Vista administrativa de Control Plane para verificar sedes por inquilino sin acceso operativo interno.</p>
              </div>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  value={branchStatusFilter}
                  onChange={(e) => { setBranchStatusFilter(e.target.value); setBranchPage(1); }}
                  style={{ padding: '0.45rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', fontWeight: '600', background: '#f8fafc' }}
                >
                  <option value="all">Todas las sedes</option>
                  <option value="active">Activas</option>
                  <option value="inactive">Inactivas</option>
                </select>
                <div style={{ position: 'relative' }}>
                  <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    placeholder="Buscar empresa, sede o dirección..."
                    value={branchSearch}
                    onChange={(e) => { setBranchSearch(e.target.value); setBranchPage(1); }}
                    style={{ padding: '0.45rem 0.85rem 0.45rem 2.1rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', minWidth: '230px' }}
                  />
                </div>
              </div>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                    <th style={{ padding: '0.85rem 1.25rem' }}>Empresa Inquilino</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Sede</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Dirección</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Tipo</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedBranches.length === 0 ? (
                    <tr><td colSpan={5} style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>No hay sedes físicas que coincidan con el filtro.</td></tr>
                  ) : pagedBranches.map((b) => (
                    <tr key={b.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.85rem 1.25rem', fontWeight: '700', color: '#0f172a' }}>{b.tenant_name}</td>
                      <td style={{ padding: '0.85rem 1rem' }}>{b.name}</td>
                      <td style={{ padding: '0.85rem 1rem', color: '#475569' }}>{b.address || '—'}</td>
                      <td style={{ padding: '0.85rem 1rem' }}>{b.is_main ? 'Principal' : 'Sucursal'}</td>
                      <td style={{ padding: '0.85rem 1rem' }}>
                        <span style={{
                          padding: '0.2rem 0.6rem',
                          borderRadius: '999px',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          background: b.is_active ? '#ecfdf5' : '#f1f5f9',
                          color: b.is_active ? '#047857' : '#64748b',
                          border: `1px solid ${b.is_active ? '#a7f3d0' : '#cbd5e1'}`,
                        }}>
                          {b.is_active ? 'Activa' : 'Inactiva'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredBranches.length > PAGE_SIZE && (
              <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                <span>Página {branchPage} de {Math.ceil(filteredBranches.length / PAGE_SIZE)} ({filteredBranches.length} sedes)</span>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button disabled={branchPage <= 1} onClick={() => setBranchPage(p => Math.max(1, p - 1))} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: branchPage <= 1 ? 'not-allowed' : 'pointer' }}>Anterior</button>
                  <button disabled={branchPage >= Math.ceil(filteredBranches.length / PAGE_SIZE)} onClick={() => setBranchPage(p => p + 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: branchPage >= Math.ceil(filteredBranches.length / PAGE_SIZE) ? 'not-allowed' : 'pointer' }}>Siguiente</button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB 5: BANDEJA DE MENSAJES DE CONTACTO */}
      {/* ========================================================================= */}
      {activeTab === 'contacts' && (() => {
        const cq = contactSearch.trim().toLowerCase();
        const filteredContacts = contactMessages.filter((m) => {
          if (!cq) return true;
          const senderName = String(m.nombre || m.name || '').toLowerCase();
          const senderEmail = String(m.email || '').toLowerCase();
          const senderMsg = String(m.mensaje || m.message || '').toLowerCase();
          return senderName.includes(cq) || senderEmail.includes(cq) || senderMsg.includes(cq);
        });
        const pagedContacts = filteredContacts.slice((contactPage - 1) * PAGE_SIZE, contactPage * PAGE_SIZE);
        return (
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>Bandeja de Mensajes de Contacto ({filteredContacts.length})</h2>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: '#64748b' }}>Consultas comerciales enviadas desde el landing de Etereas.</p>
              </div>
              <input
                type="text"
                placeholder="Buscar por nombre, correo o mensaje..."
                value={contactSearch}
                onChange={(e) => { setContactSearch(e.target.value); setContactPage(1); }}
                style={{ padding: '0.55rem 0.9rem', borderRadius: '10px', border: '1px solid #cbd5e1', minWidth: '250px', fontSize: '0.85rem' }}
              />
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                    <th style={{ padding: '0.85rem 1.25rem' }}>Remitente</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Correo / Teléfono</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Mensaje</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Fecha</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedContacts.length === 0 ? (
                    <tr><td colSpan={4} style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>No hay mensajes de contacto registrados.</td></tr>
                  ) : pagedContacts.map((m) => (
                    <tr key={m.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.85rem 1.25rem', fontWeight: '700', color: '#0f172a' }}>{m.nombre || m.name || 'Sin nombre'}</td>
                      <td style={{ padding: '0.85rem 1rem', color: '#475569' }}>{m.email || '—'} {(m.telefono || m.phone) ? `· ${m.telefono || m.phone}` : ''}</td>
                      <td style={{ padding: '0.85rem 1rem', color: '#334155', maxWidth: '420px' }}>{m.mensaje || m.message || '—'}</td>
                      <td style={{ padding: '0.85rem 1rem', color: '#64748b' }}>{m.created_at ? new Date(m.created_at).toLocaleString() : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredContacts.length > PAGE_SIZE && (
              <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                <span>Página {contactPage} de {Math.ceil(filteredContacts.length / PAGE_SIZE)}</span>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button disabled={contactPage <= 1} onClick={() => setContactPage(p => p - 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}>Anterior</button>
                  <button disabled={contactPage >= Math.ceil(filteredContacts.length / PAGE_SIZE)} onClick={() => setContactPage(p => p + 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}>Siguiente</button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB 6: SOLICITUDES DE ADD-ON MEMBRESÍAS B2C */}
      {/* ========================================================================= */}
      {activeTab === 'addon-requests' && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
          <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #e2e8f0' }}>
            <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>
              Solicitudes de Add-on Membresías B2C ({addonRequests.length})
            </h2>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: '#64748b' }}>
              Solicitudes enviadas por propietarios desde Mi suscripción. La activación aplica únicamente a las sucursales seleccionadas.
            </p>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '0.75rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '0.85rem 1.25rem' }}>Empresa</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Sucursales solicitadas</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Mensualidad</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Nota</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Estado</th>
                  <th style={{ padding: '0.85rem 1rem' }}>Fecha</th>
                  <th style={{ padding: '0.85rem 1.25rem', textAlign: 'right' }}>Acción</th>
                </tr>
              </thead>
              <tbody>
                {addonRequests.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
                      No hay solicitudes de add-on registradas.
                    </td>
                  </tr>
                ) : addonRequests.map((reqItem) => {
                  const reqBranchIds = (reqItem.requested_branches || []).map(b => b.id);
                  return (
                    <tr key={reqItem.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.85rem 1.25rem' }}>
                        <div style={{ fontWeight: '700', color: '#0f172a' }}>{reqItem.business_name}</div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{reqItem.tenant_email}</div>
                      </td>
                      <td style={{ padding: '0.85rem 1rem', color: '#334155' }}>
                        {reqItem.requested_branches?.length > 0
                          ? reqItem.requested_branches.map(b => b.name).join(', ')
                          : 'Sin detalle de sucursales'}
                      </td>
                      <td style={{ padding: '0.85rem 1rem', fontWeight: '700', color: '#0f172a' }}>
                        US${Number(reqItem.monthly_usd || 0).toFixed(2)}/mes
                      </td>
                      <td style={{ padding: '0.85rem 1rem', color: '#475569', maxWidth: '280px' }}>{reqItem.note || '—'}</td>
                      <td style={{ padding: '0.85rem 1rem' }}>
                        <span style={{
                          padding: '0.2rem 0.6rem',
                          borderRadius: '999px',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          background: reqItem.is_fulfilled ? '#ecfdf5' : '#fef3c7',
                          color: reqItem.is_fulfilled ? '#047857' : '#92400e'
                        }}>
                          {reqItem.is_fulfilled ? 'Activado' : 'Pendiente'}
                        </span>
                      </td>
                      <td style={{ padding: '0.85rem 1rem', color: '#64748b', fontSize: '0.8rem' }}>
                        {reqItem.created_at ? new Date(reqItem.created_at).toLocaleString() : '—'}
                      </td>
                      <td style={{ padding: '0.85rem 1.25rem', textAlign: 'right' }}>
                        {!reqItem.is_fulfilled && (
                          <button
                            onClick={() => {
                              const tenantRow = tenants.find(t => t.id === reqItem.tenant_id);
                              const branchOptions = tenantRow?.tenant_branches || reqItem.requested_branches || [];
                              setConfirmModal({
                                title: `Activar Add-on para "${reqItem.business_name}"`,
                                description: 'Se activará el add-on Suscripciones/Membresías B2C para las sucursales solicitadas.',
                                requireReason: true,
                                reason: `Activación según solicitud (${reqItem.requested_branches?.map(b => b.name).join(', ') || '1+ sucursales'})`,
                                branchOptions,
                                selectedBranchIds: reqBranchIds.length > 0 ? reqBranchIds : branchOptions.map(b => b.id),
                                onConfirm: async (reason, selectedBranchIds) => {
                                  await dataService.setTenantAddon(reqItem.tenant_id, 'memberships', {
                                    enabled: true,
                                    branchIds: selectedBranchIds,
                                    ...(reqItem.requested_blocks ? { acquiredBlocks: reqItem.requested_blocks } : {}),
                                    reason: reason || 'Activación desde bandeja de solicitudes',
                                    source: 'commercial_addon'
                                  });
                                  showNotification('Add-on de Membresías activado para las sucursales seleccionadas.');
                                  await fetchData();
                                }
                              });
                            }}
                            style={{
                              padding: '0.45rem 0.85rem',
                              borderRadius: '8px',
                              border: 'none',
                              background: '#059669',
                              color: '#fff',
                              fontWeight: '700',
                              fontSize: '0.78rem',
                              cursor: 'pointer'
                            }}
                          >
                            Activar add-on
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: CORREO DEL SISTEMA (SMTP GLOBAL DE PLATAFORMA) */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* TAB VENDEDORES: CREACIÓN Y GESTIÓN DE USUARIOS VENDEDORES */}
      {/* ========================================================================= */}
      {activeTab === 'vendedores' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Formulario crear vendedor */}
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.5rem 1.75rem', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
            <h2 style={{ fontSize: '1.15rem', fontWeight: '800', margin: '0 0 0.35rem', color: '#0f172a' }}>
              Crear Usuario Vendedor
            </h2>
            <p style={{ margin: '0 0 1.15rem', fontSize: '0.85rem', color: '#64748b' }}>
              Los vendedores pueden iniciar sesión en el Portal de Ventas para crear nuevas empresas y enviarles un enlace de pago con CardNet (activación automática y tarjeta registrada para cobro recurrente).
            </p>

            {vendedorError && (
              <div style={{ marginBottom: '1rem', padding: '0.7rem 0.95rem', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.83rem', fontWeight: 700 }}>
                {vendedorError}
              </div>
            )}

            <form onSubmit={handleCreateVendedor} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.85rem', alignItems: 'end' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.3rem' }}>
                  Nombre completo *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Carlos Méndez"
                  value={newVendedor.name}
                  onChange={(e) => setNewVendedor({ ...newVendedor, name: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.3rem' }}>
                  Correo electrónico *
                </label>
                <input
                  type="email"
                  required
                  placeholder="vendedor@etereasapp.com"
                  value={newVendedor.email}
                  onChange={(e) => setNewVendedor({ ...newVendedor, email: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.3rem' }}>
                  Contraseña inicial *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Mínimo 6 caracteres"
                  value={newVendedor.password}
                  onChange={(e) => setNewVendedor({ ...newVendedor, password: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
                />
              </div>
              <button
                type="submit"
                disabled={creatingVendedor}
                style={{
                  padding: '0.7rem 1.2rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#2563eb',
                  color: '#ffffff',
                  fontSize: '0.88rem',
                  fontWeight: 800,
                  cursor: creatingVendedor ? 'not-allowed' : 'pointer',
                  height: '42px'
                }}
              >
                {creatingVendedor ? 'Creando...' : '+ Crear Vendedor'}
              </button>
            </form>
          </div>

          {/* Listado de vendedores */}
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
            <div style={{ padding: '1.25rem 1.75rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>
                Equipo de Vendedores ({vendedores.length})
              </h3>
              <button
                type="button"
                onClick={loadVendedores}
                style={{ padding: '0.45rem 0.9rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', color: '#334155' }}
              >
                Actualizar
              </button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', color: '#475569', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                    <th style={{ padding: '0.85rem 1.25rem' }}>Vendedor</th>
                    <th style={{ padding: '0.85rem 1rem' }}>Correo</th>
                    <th style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>Empresas Creadas</th>
                    <th style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>Activas (Pagadas)</th>
                    <th style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>Estado</th>
                    <th style={{ padding: '0.85rem 1.25rem', textAlign: 'right' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {vendedoresLoading ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>
                        Cargando vendedores...
                      </td>
                    </tr>
                  ) : vendedores.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '1.75rem', textAlign: 'center', color: '#64748b' }}>
                        No hay vendedores creados todavía. Crea el primero usando el formulario de arriba.
                      </td>
                    </tr>
                  ) : (
                    vendedores.map((v) => (
                      <tr key={v.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.85rem 1.25rem', fontWeight: 700, color: '#0f172a' }}>{v.name}</td>
                        <td style={{ padding: '0.85rem 1rem', color: '#334155' }}>{v.email}</td>
                        <td style={{ padding: '0.85rem 1rem', textAlign: 'center', fontWeight: 800, color: '#0f172a' }}>{Number(v.tenants_created || 0)}</td>
                        <td style={{ padding: '0.85rem 1rem', textAlign: 'center', fontWeight: 800, color: '#16a34a' }}>{Number(v.tenants_active || 0)}</td>
                        <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                          <span style={{
                            display: 'inline-block',
                            padding: '3px 10px',
                            borderRadius: '999px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            background: v.is_active ? '#dcfce7' : '#fee2e2',
                            color: v.is_active ? '#166534' : '#991b1b',
                          }}>
                            {v.is_active ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                        <td style={{ padding: '0.85rem 1.25rem', textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '0.45rem' }}>
                            <button
                              type="button"
                              onClick={() => handleResetVendedorPassword(v)}
                              style={{ padding: '0.4rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', color: '#334155', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                              Cambiar clave
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleVendedorStatus(v)}
                              style={{
                                padding: '0.4rem 0.75rem',
                                borderRadius: '8px',
                                border: `1px solid ${v.is_active ? '#fecaca' : '#bbf7d0'}`,
                                background: v.is_active ? '#fef2f2' : '#f0fdf4',
                                color: v.is_active ? '#b91c1c' : '#166534',
                                fontSize: '0.78rem',
                                fontWeight: 700,
                                cursor: 'pointer'
                              }}
                            >
                              {v.is_active ? 'Desactivar' : 'Activar'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'pricing-settings' && (() => {
        const basePrice = Number(pricingSettings.principal_price_usd || 0);
        const includedBranches = Math.max(1, parseInt(pricingSettings.principal_branches_included, 10) || 1);
        const extraBranchPrice = Number(pricingSettings.extra_branch_price_usd || 0);
        const addonPrice = Number(pricingSettings.memberships_addon_price_usd || 0);
        const addonBranchesPerUnit = Math.max(1, parseInt(pricingSettings.memberships_addon_branches_per_block, 10) || 1);

        const calcPreview = (count, withAddon) => {
          const extra = Math.max(0, count - includedBranches);
          const planTotal = basePrice + extra * extraBranchPrice;
          const addonUnits = withAddon ? Math.ceil(count / addonBranchesPerUnit) : 0;
          const addonTotal = addonUnits * addonPrice;
          return { planTotal, addonTotal, grandTotal: planTotal + addonTotal };
        };

        return (
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.75rem', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Settings size={20} color="#0f172a" />
                  Parámetros Comerciales y Precios de Suscripción
                </h2>
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.88rem', color: '#64748b', maxWidth: '780px' }}>
                  Configura el número de sucursales incluidas en la suscripción base, el costo por cada sucursal adicional, usuarios incluidos y tarifas del add-on de membresías. Los cambios aplican de inmediato en la Landing, el panel de Vendedores, checkout y renovaciones.
                </p>
              </div>
              {pricingSettings.updated_at && (
                <div style={{ fontSize: '0.78rem', color: '#64748b', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.55rem 0.85rem' }}>
                  Última actualización: <strong>{new Date(pricingSettings.updated_at).toLocaleString('es-DO')}</strong>
                  {pricingSettings.updated_by_email ? ` · ${pricingSettings.updated_by_email}` : ''}
                </div>
              )}
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPricingSaving(true);
                setErrorMessage(null);
                try {
                  const res = await dataService.updateSaasPricingSettings({
                    principal_price_usd: Number(pricingSettings.principal_price_usd),
                    principal_reference_price_usd: Number(pricingSettings.principal_reference_price_usd || 0),
                    principal_branches_included: parseInt(pricingSettings.principal_branches_included, 10) || 1,
                    extra_branch_price_usd: Number(pricingSettings.extra_branch_price_usd),
                    users_per_branch: parseInt(pricingSettings.users_per_branch, 10) || 3,
                    extra_user_price_usd: Number(pricingSettings.extra_user_price_usd || 0),
                    memberships_addon_price_usd: Number(pricingSettings.memberships_addon_price_usd || 0),
                    memberships_addon_branches_per_block: parseInt(pricingSettings.memberships_addon_branches_per_block, 10) || 1,
                  });
                  if (res?.settings) {
                    setPricingSettings(res.settings);
                  }
                  showNotification('Parámetros comerciales guardados correctamente.');
                  await fetchData();
                } catch (err) {
                  showError(err.message || 'No se pudieron guardar los parámetros comerciales.');
                } finally {
                  setPricingSaving(false);
                }
              }}
            >
              {/* Bloque 1: Plan Principal y Sucursales */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '14px', padding: '1.25rem', marginBottom: '1.25rem', background: '#f8fafc' }}>
                <h3 style={{ margin: '0 0 1rem', fontSize: '0.98rem', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Building2 size={17} color="#2563eb" />
                  Suscripción Base (Plan Principal) y Sucursales
                </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Sucursales incluidas en la suscripción
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      step="1"
                      required
                      value={pricingSettings.principal_branches_included}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, principal_branches_included: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                    <span style={{ display: 'block', fontSize: '0.73rem', color: '#64748b', marginTop: '0.25rem' }}>
                      Por defecto: 1 sucursal incluida en la suscripción base.
                    </span>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Precio suscripción base (US$/mes)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100000"
                      step="0.01"
                      required
                      value={pricingSettings.principal_price_usd}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, principal_price_usd: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                    <span style={{ display: 'block', fontSize: '0.73rem', color: '#64748b', marginTop: '0.25rem' }}>
                      Tarifa mensual del Plan Principal.
                    </span>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Precio por sucursal adicional (US$/mes)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100000"
                      step="0.01"
                      required
                      value={pricingSettings.extra_branch_price_usd}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, extra_branch_price_usd: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                    <span style={{ display: 'block', fontSize: '0.73rem', color: '#64748b', marginTop: '0.25rem' }}>
                      Cargo mensual por cada sede adicional sobre las incluidas.
                    </span>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Precio de referencia tachado (US$/mes)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="0.01"
                      value={pricingSettings.principal_reference_price_usd}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, principal_reference_price_usd: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                    <span style={{ display: 'block', fontSize: '0.73rem', color: '#64748b', marginTop: '0.25rem' }}>
                      Opcional: se muestra tachado en la Landing si es mayor al precio base.
                    </span>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Usuarios incluidos por sucursal
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="500"
                      step="1"
                      required
                      value={pricingSettings.users_per_branch}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, users_per_branch: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Precio por usuario adicional (US$/mes)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="0.01"
                      required
                      value={pricingSettings.extra_user_price_usd}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, extra_user_price_usd: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                  </div>
                </div>
              </div>

              {/* Bloque 2: Add-on Membresías B2C */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '14px', padding: '1.25rem', marginBottom: '1.25rem', background: '#f8fafc' }}>
                <h3 style={{ margin: '0 0 1rem', fontSize: '0.98rem', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <CreditCard size={17} color="#7c3aed" />
                  Add-on Suscripciones y Membresías B2C
                </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Precio mensual del Add-on (US$/mes)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="0.01"
                      required
                      value={pricingSettings.memberships_addon_price_usd}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, memberships_addon_price_usd: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                      Sucursales cubiertas por unidad del Add-on
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      step="1"
                      required
                      value={pricingSettings.memberships_addon_branches_per_block}
                      onChange={(e) => setPricingSettings((p) => ({ ...p, memberships_addon_branches_per_block: e.target.value }))}
                      style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.92rem', background: '#ffffff' }}
                    />
                    <span style={{ display: 'block', fontSize: '0.73rem', color: '#64748b', marginTop: '0.25rem' }}>
                      Valor <strong>1</strong> = US${addonPrice}/mes por cada sucursal habilitada (+US${addonPrice} por sucursal adicional).
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloque 3: Vista Previa de Cálculo */}
              <div style={{ border: '1px solid #bfdbfe', borderRadius: '14px', padding: '1.15rem 1.25rem', marginBottom: '1.5rem', background: '#eff6ff' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: '800', color: '#1e3a8a', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  Vista previa de facturación mensual (USD)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
                  {[1, 2, 3].map((n) => {
                    const solo = calcPreview(n, false);
                    const conAddon = calcPreview(n, true);
                    return (
                      <div key={n} style={{ background: '#ffffff', border: '1px solid #dbeafe', borderRadius: '10px', padding: '0.85rem 1rem' }}>
                        <div style={{ fontSize: '0.82rem', fontWeight: '800', color: '#0f172a', marginBottom: '0.35rem' }}>
                          {n} {n === 1 ? 'Sucursal' : 'Sucursales'}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#334155', display: 'flex', justifyContent: 'space-between' }}>
                          <span>Plan Principal:</span>
                          <strong>US${solo.planTotal.toFixed(2)}/mes</strong>
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#2563eb', display: 'flex', justifyContent: 'space-between', marginTop: '0.2rem' }}>
                          <span>+ Membresías ({n} suc.):</span>
                          <strong>US${conAddon.grandTotal.toFixed(2)}/mes</strong>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button
                  type="submit"
                  disabled={pricingSaving}
                  style={{
                    background: '#0f172a',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '0.75rem 1.5rem',
                    fontSize: '0.9rem',
                    fontWeight: '800',
                    cursor: pricingSaving ? 'not-allowed' : 'pointer',
                    opacity: pricingSaving ? 0.7 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem'
                  }}
                >
                  <CheckCircle2 size={17} />
                  {pricingSaving ? 'Guardando parámetros...' : 'Guardar Parámetros Comerciales'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {activeTab === 'email' && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.75rem', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
          <div style={{ marginBottom: '1.5rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: '#0f172a' }}>
              Configuración Global de Correo (SMTP del Sistema)
            </h2>
            <p style={{ margin: '0.35rem 0 0', fontSize: '0.88rem', color: '#64748b' }}>
              Se utiliza para enviar correos transaccionales del sistema: recuperación de contraseña, correos de bienvenida, activaciones y facturas cuando un salón no tiene SMTP propio.
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setEmailSaving(true);
              setErrorMessage(null);
              try {
                await dataService.updateSaasEmailSettings(emailSettings);
                showNotification('Configuración SMTP del sistema guardada correctamente.');
                setEmailSettings((prev) => ({ ...prev, smtp_pass: '', has_password: true }));
              } catch (err) {
                setErrorMessage(err.message || 'No se pudo guardar la configuración SMTP.');
              } finally {
                setEmailSaving(false);
              }
            }}
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}
          >
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                Servidor SMTP (Host)
              </label>
              <input
                type="text"
                required
                placeholder="smtp.hostinger.com / smtp.gmail.com"
                value={emailSettings.smtp_host}
                onChange={(e) => setEmailSettings((p) => ({ ...p, smtp_host: e.target.value }))}
                style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                Puerto SMTP
              </label>
              <input
                type="number"
                required
                placeholder="587 o 465"
                value={emailSettings.smtp_port}
                onChange={(e) => setEmailSettings((p) => ({ ...p, smtp_port: Number(e.target.value) || 587 }))}
                style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                Usuario / Correo SMTP
              </label>
              <input
                type="text"
                required
                placeholder="notificaciones@etereasapp.com"
                value={emailSettings.smtp_user}
                onChange={(e) => setEmailSettings((p) => ({ ...p, smtp_user: e.target.value }))}
                style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                Contraseña SMTP {emailSettings.has_password ? '(guardada — dejar vacío para mantener)' : ''}
              </label>
              <input
                type="password"
                required={!emailSettings.has_password}
                placeholder={emailSettings.has_password ? '••••••••••••' : 'Contraseña o App Password'}
                value={emailSettings.smtp_pass}
                onChange={(e) => setEmailSettings((p) => ({ ...p, smtp_pass: e.target.value }))}
                style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                Nombre del Remitente
              </label>
              <input
                type="text"
                placeholder="Etereas"
                value={emailSettings.smtp_from}
                onChange={(e) => setEmailSettings((p) => ({ ...p, smtp_from: e.target.value }))}
                style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', paddingTop: '1.5rem' }}>
              <input
                id="superadmin-smtp-secure"
                type="checkbox"
                checked={Boolean(emailSettings.smtp_secure)}
                onChange={(e) => setEmailSettings((p) => ({ ...p, smtp_secure: e.target.checked }))}
                style={{ width: '16px', height: '16px' }}
              />
              <label htmlFor="superadmin-smtp-secure" style={{ fontSize: '0.88rem', fontWeight: '600', color: '#334155', cursor: 'pointer' }}>
                Usar SSL/TLS directo (puerto 465)
              </label>
            </div>

            <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
              <button
                type="submit"
                disabled={emailSaving}
                style={{
                  padding: '0.75rem 1.5rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0f172a',
                  color: '#ffffff',
                  fontWeight: '800',
                  fontSize: '0.9rem',
                  cursor: emailSaving ? 'not-allowed' : 'pointer',
                  opacity: emailSaving ? 0.7 : 1,
                }}
              >
                {emailSaving ? 'Guardando...' : 'Guardar Configuración SMTP'}
              </button>
            </div>
          </form>

          <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid #e2e8f0' }}>
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>
              Enviar Correo de Prueba
            </h3>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="email"
                placeholder="tu-correo@ejemplo.com"
                value={emailTestTo}
                onChange={(e) => setEmailTestTo(e.target.value)}
                style={{ flex: '1 1 260px', maxWidth: '360px', padding: '0.65rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
              />
              <button
                type="button"
                disabled={emailTesting || !emailTestTo}
                onClick={async () => {
                  setEmailTesting(true);
                  setErrorMessage(null);
                  try {
                    const resp = await dataService.testSaasEmailSettings({ ...emailSettings, test_email: emailTestTo });
                    showNotification(resp?.message || `Correo de prueba enviado a ${emailTestTo}.`);
                  } catch (err) {
                    setErrorMessage(err.message || 'Fallo al enviar correo de prueba.');
                  } finally {
                    setEmailTesting(false);
                  }
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.65rem 1.25rem',
                  borderRadius: '10px',
                  border: '1px solid #0f172a',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontWeight: '700',
                  fontSize: '0.88rem',
                  cursor: emailTesting || !emailTestTo ? 'not-allowed' : 'pointer',
                  opacity: emailTesting || !emailTestTo ? 0.6 : 1,
                }}
              >
                <Send size={15} />
                {emailTesting ? 'Enviando...' : 'Probar Envío'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: SEGURIDAD Y AUDITORÍA DE PLATAFORMA (/saas/seguridad) */}
      {/* ========================================================================= */}
      {activeTab === 'security' && (() => {
        const sq = securitySearch.trim().toLowerCase();
        const aq = auditSearch.trim().toLowerCase();
        const filteredAttempts = loginAttempts.filter((item) => {
          if (!sq) return true;
          return (
            String(item.email_or_cedula || '').toLowerCase().includes(sq) ||
            String(item.ip_address || '').toLowerCase().includes(sq) ||
            String(item.status || '').toLowerCase().includes(sq)
          );
        });
        const filteredAudit = platformAuditLogs.filter((log) => {
          if (!aq) return true;
          return (
            String(log.action || '').toLowerCase().includes(aq) ||
            String(log.user_name || '').toLowerCase().includes(aq) ||
            String(log.details || '').toLowerCase().includes(aq) ||
            String(log.ip_address || '').toLowerCase().includes(aq)
          );
        });
        const pagedAudit = filteredAudit.slice((auditPage - 1) * PAGE_SIZE, auditPage * PAGE_SIZE);
        const fmtSecDt = (iso) => {
          if (!iso) return '—';
          try {
            return new Date(iso).toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo' });
          } catch {
            return String(iso);
          }
        };

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div style={{ background: '#0f172a', color: '#fff', borderRadius: '16px', padding: '1.25rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '800', fontSize: '1.05rem' }}>
                  <Shield size={20} color="#60a5fa" />
                  Seguridad y Auditoría del Control Plane
                </div>
                <div style={{ fontSize: '0.82rem', color: '#cbd5e1', marginTop: '0.25rem' }}>
                  Monitoreo de bloqueos por fuerza bruta, intentos de inicio de sesión y bitácora de acciones administrativas de plataforma.
                </div>
              </div>
              <button
                type="button"
                onClick={loadSecurityData}
                disabled={securityLoading}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.22)', color: '#fff', borderRadius: '10px', padding: '0.55rem 1rem', fontSize: '0.84rem', fontWeight: '700', cursor: securityLoading ? 'not-allowed' : 'pointer' }}
              >
                <RefreshCw size={15} className={securityLoading ? 'animate-spin' : ''} />
                {securityLoading ? 'Actualizando...' : 'Actualizar'}
              </button>
            </div>

            {securityError && (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: '12px', padding: '0.85rem 1rem', fontSize: '0.85rem', fontWeight: '600' }}>
                {securityError}
              </div>
            )}

            {/* KPIs rápidos */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '1rem 1.25rem' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>IPs Bloqueadas</div>
                <div style={{ fontSize: '1.7rem', fontWeight: '900', color: blockedIps.length > 0 ? '#dc2626' : '#059669' }}>{blockedIps.length}</div>
              </div>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '1rem 1.25rem' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>Cuentas Bloqueadas</div>
                <div style={{ fontSize: '1.7rem', fontWeight: '900', color: blockedAccounts.length > 0 ? '#d97706' : '#059669' }}>{blockedAccounts.length}</div>
              </div>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '1rem 1.25rem' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>Intentos Recientes</div>
                <div style={{ fontSize: '1.7rem', fontWeight: '900', color: '#0f172a' }}>{loginAttempts.length}</div>
              </div>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '1rem 1.25rem' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase' }}>Eventos de Auditoría</div>
                <div style={{ fontSize: '1.7rem', fontWeight: '900', color: '#1d4ed8' }}>{platformAuditLogs.length}</div>
              </div>
            </div>

            {/* IPs & Cuentas bloqueadas */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
                <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '800', color: '#0f172a' }}>
                  <Lock size={16} color="#dc2626" />
                  IPs Bloqueadas Activas ({blockedIps.length})
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                        <th style={{ padding: '0.7rem 1rem' }}>IP</th>
                        <th style={{ padding: '0.7rem 0.75rem' }}>Motivo / Expira</th>
                        <th style={{ padding: '0.7rem 1rem', textAlign: 'right' }}>Acción</th>
                      </tr>
                    </thead>
                    <tbody>
                      {blockedIps.length === 0 ? (
                        <tr><td colSpan={3} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>No hay IPs bloqueadas actualmente.</td></tr>
                      ) : blockedIps.map((b) => (
                        <tr key={b.id || b.ip_address} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.7rem 1rem', fontWeight: '700', fontFamily: 'monospace' }}>{b.ip_address}</td>
                          <td style={{ padding: '0.7rem 0.75rem', color: '#475569' }}>
                            <div>{b.reason || 'Demasiados intentos'}</div>
                            <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Hasta: {b.blocked_until ? fmtSecDt(b.blocked_until) : 'Manual'}</div>
                          </td>
                          <td style={{ padding: '0.7rem 1rem', textAlign: 'right' }}>
                            <button
                              type="button"
                              disabled={unblockingKey === `ip:${b.ip_address}`}
                              onClick={() => handleUnblockIp(b.ip_address)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.65rem', borderRadius: '8px', border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#047857', fontWeight: '700', fontSize: '0.74rem', cursor: 'pointer' }}
                            >
                              <Unlock size={13} />
                              {unblockingKey === `ip:${b.ip_address}` ? '...' : 'Desbloquear'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
                <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: '800', color: '#0f172a' }}>
                  <Lock size={16} color="#d97706" />
                  Cuentas Bloqueadas Activas ({blockedAccounts.length})
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                        <th style={{ padding: '0.7rem 1rem' }}>Cuenta</th>
                        <th style={{ padding: '0.7rem 0.75rem' }}>Intentos / Expira</th>
                        <th style={{ padding: '0.7rem 1rem', textAlign: 'right' }}>Acción</th>
                      </tr>
                    </thead>
                    <tbody>
                      {blockedAccounts.length === 0 ? (
                        <tr><td colSpan={3} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>No hay cuentas bloqueadas actualmente.</td></tr>
                      ) : blockedAccounts.map((acc) => (
                        <tr key={acc.id || acc.account_identifier} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.7rem 1rem', fontWeight: '700' }}>
                            <div>{acc.account_identifier}</div>
                            {acc.last_ip && <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontFamily: 'monospace' }}>IP: {acc.last_ip}</div>}
                          </td>
                          <td style={{ padding: '0.7rem 0.75rem', color: '#475569' }}>
                            <div>{acc.attempts_count ?? 0} intentos · Strike {acc.strike_count ?? 1}</div>
                            <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Hasta: {acc.blocked_until ? fmtSecDt(acc.blocked_until) : 'Manual'}</div>
                          </td>
                          <td style={{ padding: '0.7rem 1rem', textAlign: 'right' }}>
                            <button
                              type="button"
                              disabled={unblockingKey === `acc:${acc.account_identifier}`}
                              onClick={() => handleUnblockAccount(acc.account_identifier)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.65rem', borderRadius: '8px', border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#047857', fontWeight: '700', fontSize: '0.74rem', cursor: 'pointer' }}
                            >
                              <Unlock size={13} />
                              {unblockingKey === `acc:${acc.account_identifier}` ? '...' : 'Desbloquear'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Intentos recientes de login */}
            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
              <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>Intentos de Inicio de Sesión Recientes ({filteredAttempts.length})</h3>
                <input
                  type="text"
                  placeholder="Filtrar por correo, cédula o IP..."
                  value={securitySearch}
                  onChange={(e) => setSecuritySearch(e.target.value)}
                  style={{ padding: '0.45rem 0.85rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', minWidth: '240px' }}
                />
              </div>
              <div style={{ overflowX: 'auto', maxHeight: '340px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '0.7rem 1rem' }}>Fecha (RD)</th>
                      <th style={{ padding: '0.7rem 1rem' }}>Cuenta</th>
                      <th style={{ padding: '0.7rem 1rem' }}>IP</th>
                      <th style={{ padding: '0.7rem 1rem' }}>Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAttempts.length === 0 ? (
                      <tr><td colSpan={4} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{securityLoading ? 'Cargando intentos...' : 'Sin intentos registrados para el filtro.'}</td></tr>
                    ) : filteredAttempts.slice(0, 50).map((att) => {
                      const ok = String(att.status || '').toLowerCase() === 'success';
                      return (
                        <tr key={att.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.65rem 1rem', whiteSpace: 'nowrap', color: '#475569' }}>{fmtSecDt(att.attempted_at || att.created_at)}</td>
                          <td style={{ padding: '0.65rem 1rem', fontWeight: '600', color: '#0f172a' }}>{att.email_or_cedula || '—'}</td>
                          <td style={{ padding: '0.65rem 1rem', fontFamily: 'monospace', color: '#475569' }}>{att.ip_address || '—'}</td>
                          <td style={{ padding: '0.65rem 1rem' }}>
                            <span style={{ padding: '0.18rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: '700', background: ok ? '#ecfdf5' : '#fef2f2', color: ok ? '#047857' : '#dc2626', border: `1px solid ${ok ? '#a7f3d0' : '#fecaca'}` }}>
                              {ok ? 'Exitoso' : 'Fallido'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Auditoría de plataforma */}
            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
              <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: '#0f172a' }}>Auditoría del Control Plane ({filteredAudit.length})</h3>
                <input
                  type="text"
                  placeholder="Filtrar por acción, usuario o detalle..."
                  value={auditSearch}
                  onChange={(e) => { setAuditSearch(e.target.value); setAuditPage(1); }}
                  style={{ padding: '0.45rem 0.85rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', minWidth: '250px' }}
                />
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '0.7rem 1rem' }}>Fecha (RD)</th>
                      <th style={{ padding: '0.7rem 1rem' }}>Usuario</th>
                      <th style={{ padding: '0.7rem 1rem' }}>Acción</th>
                      <th style={{ padding: '0.7rem 1rem' }}>Detalle</th>
                      <th style={{ padding: '0.7rem 1rem' }}>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAudit.length === 0 ? (
                      <tr><td colSpan={5} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{securityLoading ? 'Cargando auditoría...' : 'Sin registros de auditoría para el filtro.'}</td></tr>
                    ) : pagedAudit.map((log) => (
                      <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.65rem 1rem', whiteSpace: 'nowrap', color: '#475569' }}>{fmtSecDt(log.created_at)}</td>
                        <td style={{ padding: '0.65rem 1rem', fontWeight: '600', color: '#0f172a' }}>{log.user_name || log.user_id || 'SuperAdmin'}</td>
                        <td style={{ padding: '0.65rem 1rem' }}>
                          <code style={{ fontSize: '0.72rem', background: '#eff6ff', color: '#1d4ed8', padding: '0.15rem 0.4rem', borderRadius: '6px', fontWeight: '700' }}>{log.action}</code>
                        </td>
                        <td style={{ padding: '0.65rem 1rem', color: '#334155', maxWidth: '380px', wordBreak: 'break-word' }}>{log.details || '—'}</td>
                        <td style={{ padding: '0.65rem 1rem', fontFamily: 'monospace', color: '#64748b', whiteSpace: 'nowrap' }}>{log.ip_address || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredAudit.length > PAGE_SIZE && (
                <div style={{ padding: '0.75rem 1.25rem', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                  <span>Página {auditPage} de {Math.ceil(filteredAudit.length / PAGE_SIZE)} ({filteredAudit.length} eventos)</span>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button disabled={auditPage <= 1} onClick={() => setAuditPage(p => Math.max(1, p - 1))} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: auditPage <= 1 ? 'not-allowed' : 'pointer' }}>Anterior</button>
                    <button disabled={auditPage >= Math.ceil(filteredAudit.length / PAGE_SIZE)} onClick={() => setAuditPage(p => p + 1)} style={{ padding: '0.3rem 0.7rem', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: auditPage >= Math.ceil(filteredAudit.length / PAGE_SIZE) ? 'not-allowed' : 'pointer' }}>Siguiente</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* MODAL DE CONFIRMACIÓN PARA ACCIONES CRÍTICAS */}
      {confirmModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: '16px', maxWidth: '440px', width: '100%', padding: '1.5rem', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}>
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>{confirmModal.title}</h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.88rem', color: '#475569', lineHeight: 1.5 }}>{confirmModal.description}</p>
            {confirmModal.requireReason && (
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>Motivo de auditoría</label>
                <input
                  type="text"
                  value={confirmModal.reason || ''}
                  onChange={(e) => setConfirmModal(prev => ({ ...prev, reason: e.target.value }))}
                  style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem' }}
                />
              </div>
            )}
            {Array.isArray(confirmModal.branchOptions) && confirmModal.branchOptions.length > 0 && (
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                  Sucursales habilitadas ({formatMembershipsPricingSummary()})
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '140px', overflowY: 'auto', padding: '0.5rem', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                  {confirmModal.branchOptions.map(b => {
                    const checked = (confirmModal.selectedBranchIds || []).includes(b.id);
                    return (
                      <label key={b.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', color: '#0f172a', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const isChecked = e.target.checked;
                            setConfirmModal(prev => {
                              const current = Array.isArray(prev.selectedBranchIds) ? prev.selectedBranchIds : [];
                              const next = isChecked
                                ? [...new Set([...current, b.id])]
                                : current.filter(id => id !== b.id);
                              return { ...prev, selectedBranchIds: next };
                            });
                          }}
                        />
                        <span>{b.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button onClick={() => setConfirmModal(null)} style={{ padding: '0.55rem 1rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: '700' }}>Cancelar</button>
              <button
                onClick={async () => {
                  const fn = confirmModal.onConfirm;
                  const r = confirmModal.reason;
                  const selectedIds = confirmModal.selectedBranchIds;
                  setConfirmModal(null);
                  try { await fn(r, selectedIds); } catch (err) { showError(err.message); }
                }}
                style={{ padding: '0.55rem 1rem', borderRadius: '8px', border: 'none', background: '#0f172a', color: '#fff', cursor: 'pointer', fontWeight: '700' }}
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EXTENDER PERÍODO DE GRACIA */}
      {graceModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <form onSubmit={handleSubmitGraceExtension} style={{ background: '#fff', borderRadius: '16px', maxWidth: '440px', width: '100%', padding: '1.5rem', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}>
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>Extender Gracia — {graceModal.businessName}</h3>
            <div style={{ marginBottom: '0.85rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.3rem' }}>Días adicionales (1 - 90)</label>
              <input
                type="number"
                min={1}
                max={90}
                required
                value={graceModal.additionalDays}
                onChange={(e) => setGraceModal(prev => ({ ...prev, additionalDays: e.target.value }))}
                style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
              />
            </div>
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.3rem' }}>Motivo obligatorio</label>
              <input
                type="text"
                required
                minLength={3}
                placeholder="Ej: Acuerdo de pago confirmado"
                value={graceModal.reason}
                onChange={(e) => setGraceModal(prev => ({ ...prev, reason: e.target.value }))}
                style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button type="button" onClick={() => setGraceModal(null)} style={{ padding: '0.55rem 1rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: '700' }}>Cancelar</button>
              <button type="submit" disabled={isSubmitting} style={{ padding: '0.55rem 1rem', borderRadius: '8px', border: 'none', background: '#059669', color: '#fff', cursor: 'pointer', fontWeight: '700' }}>
                {isSubmitting ? 'Guardando...' : 'Extender Gracia'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CONSTRUCTOR DE PLAN SAAS (CREAR / EDITAR) */}
      {/* ========================================================================= */}
      {isPlanModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '20px',
            width: '100%',
            maxWidth: '650px',
            padding: '2rem',
            maxHeight: '90vh',
            overflowY: 'auto',
            boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.25)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.75rem' }}>
              <div>
                <h3 style={{ fontSize: '1.3rem', fontWeight: '900', margin: 0, color: '#0f172a' }}>
                  {editingPlan ? 'Editar Plan SaaS' : 'Nuevo Plan SaaS'}
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.825rem', color: '#64748b' }}>
                  Define el precio por sucursal, asientos base y activa/desactiva módulos específicos.
                </p>
              </div>
              <button
                onClick={() => setIsPlanModalOpen(false)}
                style={{ background: '#f1f5f9', border: 'none', color: '#64748b', cursor: 'pointer', width: '32px', height: '32px', borderRadius: '50%', fontWeight: 'bold' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSavePlan} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                    Nombre Comercial del Plan *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Plan Crecimiento Pro"
                    value={planFormData.name}
                    onChange={(e) => {
                      const n = e.target.value;
                      const code = n.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
                      setPlanFormData({ ...planFormData, name: n, code: editingPlan ? planFormData.code : code });
                    }}
                    style={{ width: '100%', background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.6rem 0.85rem', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                    Código / Slug Único *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingPlan)}
                    placeholder="plan-crecimiento-pro"
                    value={planFormData.code}
                    onChange={(e) => setPlanFormData({ ...planFormData, code: e.target.value.toLowerCase() })}
                    style={{ width: '100%', background: editingPlan ? '#f1f5f9' : '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.6rem 0.85rem', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                  Descripción para Clientes
                </label>
                <input
                  type="text"
                  placeholder="Resumen de qué incluye el plan..."
                  value={planFormData.description}
                  onChange={(e) => setPlanFormData({ ...planFormData, description: e.target.value })}
                  style={{ width: '100%', background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.6rem 0.85rem', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>

              {/* Precios y Cuotas por Sucursal */}
              <div style={{ background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '12px', padding: '1.1rem' }}>
                <div style={{ fontSize: '0.85rem', fontWeight: '800', color: '#0f172a', marginBottom: String(planFormData.code || '').toUpperCase() === 'PRINCIPAL' ? '0.35rem' : '0.75rem' }}>
                  Tarifas y Capacidad por Sucursal Física
                </div>
                {String(planFormData.code || '').toUpperCase() === 'PRINCIPAL' && (
                  <div style={{ fontSize: '0.74rem', color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '0.45rem 0.65rem', marginBottom: '0.75rem' }}>
                    Los cambios de tarifa, usuarios base o asiento extra del <strong>Plan Principal</strong> se sincronizan automáticamente con <strong>Parámetros Comerciales</strong>.
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', color: '#64748b', marginBottom: '0.3rem' }}>
                      Precio / Sucursal ($USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={planFormData.price_per_branch}
                      onChange={(e) => setPlanFormData({ ...planFormData, price_per_branch: e.target.value })}
                      style={{ width: '100%', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.5rem 0.75rem', fontSize: '0.875rem', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', color: '#64748b', marginBottom: '0.3rem' }}>
                      Usuarios Base por Sede
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={planFormData.users_per_branch}
                      onChange={(e) => setPlanFormData({ ...planFormData, users_per_branch: parseInt(e.target.value) || 3 })}
                      style={{ width: '100%', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.5rem 0.75rem', fontSize: '0.875rem', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '600', color: '#64748b', marginBottom: '0.3rem' }}>
                      Precio Asiento Extra ($USD)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Pendiente de cotización"
                      value={planFormData.extra_user_price}
                      onChange={(e) => setPlanFormData({ ...planFormData, extra_user_price: e.target.value })}
                      style={{ width: '100%', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.5rem 0.75rem', fontSize: '0.875rem', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              </div>

              {/* Feature Flags Selector */}
              <div style={{ background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: '12px', padding: '1.1rem' }}>
                <div style={{ fontSize: '0.85rem', fontWeight: '800', color: '#0f172a', marginBottom: '0.65rem' }}>
                  Módulos y Feature Flags Habilitados
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                  {[
                    { key: 'pos', label: 'Punto de Venta (POS) & Tickets' },
                    { key: 'inventory', label: 'Control de Inventario y Stock' },
                    { key: 'payroll', label: 'Nómina & Comisiones' },
                    { key: 'attendance', label: 'Kiosco Asistencia & Ponches' },
                    { key: 'dgii_ecf', label: 'Facturación DGII e-CF' },
                    { key: 'reports', label: 'Reportes y Analítica' },
                    { key: 'cash_registers', label: 'Control de Cajas (Apertura y Cierre)' },
                    { key: 'services_catalog', label: 'Catálogo de Servicios' },
                    { key: 'clients', label: 'Directorio de Clientes / CRM' },
                    { key: 'memberships', label: `Suscripciones y Membresías (Add-on independiente ${formatMembershipsPricingSummary()})`, lockedOff: true }
                  ].map(f => (
                    <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: f.lockedOff ? '#94a3b8' : '#334155', cursor: f.lockedOff ? 'not-allowed' : 'pointer' }}>
                      <input
                        type="checkbox"
                        disabled={Boolean(f.lockedOff)}
                        checked={f.lockedOff ? false : Boolean(planFormData.included_features?.[f.key])}
                        onChange={(e) => {
                          if (f.lockedOff) return;
                          setPlanFormData({
                            ...planFormData,
                            included_features: {
                              ...planFormData.included_features,
                              [f.key]: e.target.checked
                            }
                          });
                        }}
                        style={{ accentColor: '#2563eb', width: '16px', height: '16px' }}
                      />
                      <span>{f.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Grandfathering Toggle */}
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', background: '#eff6ff', padding: '0.85rem', borderRadius: '10px', border: '1px solid #bfdbfe' }}>
                <input
                  type="checkbox"
                  checked={planFormData.is_public}
                  onChange={(e) => setPlanFormData({ ...planFormData, is_public: e.target.checked })}
                  style={{ accentColor: '#1d4ed8', width: '18px', height: '18px' }}
                />
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: '800', color: '#1e3a8a' }}>
                    Plan Público para Nuevos Clientes
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#3b82f6' }}>
                    Si se desactiva, el plan queda <strong>Retirado (Grandfathered)</strong>. Solo las empresas que ya lo tenían contratado podrán seguir utilizándolo.
                  </div>
                </div>
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setIsPlanModalOpen(false)}
                  style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', color: '#64748b', padding: '0.65rem 1.25rem', borderRadius: '10px', fontWeight: '700', cursor: 'pointer' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', border: 'none', color: '#ffffff', padding: '0.65rem 1.5rem', borderRadius: '10px', fontWeight: '800', cursor: 'pointer' }}
                >
                  {isSubmitting ? 'Guardando...' : (editingPlan ? 'Actualizar Plan' : 'Crear Plan')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ALTA DE NUEVO SALÓN */}
      {/* ========================================================================= */}
      {isNewTenantModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '20px',
            width: '100%',
            maxWidth: '580px',
            padding: '2rem',
            maxHeight: '90vh',
            overflowY: 'auto',
            boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.25)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.75rem' }}>
              <div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: '800', margin: 0, color: '#0f172a' }}>
                  Dar de Alta Nueva Empresa Inquilino
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Registra una empresa y asígnale su plan base comercial y licencias de sucursal.
                </p>
              </div>
              <button
                onClick={() => setIsNewTenantModalOpen(false)}
                style={{ background: '#f1f5f9', border: 'none', color: '#64748b', cursor: 'pointer', width: '32px', height: '32px', borderRadius: '50%', fontWeight: 'bold' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateTenant} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                  Nombre Comercial de la empresa *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Spa & Beauty Palace"
                  value={tenantFormData.business_name}
                  onChange={(e) => {
                    const name = e.target.value;
                    const autoSlug = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
                    setTenantFormData({ ...tenantFormData, business_name: name, slug: autoSlug });
                  }}
                  style={{ width: '100%', background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.65rem 0.85rem', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                    Slug / Subdominio *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="spa-beauty-palace"
                    value={tenantFormData.slug}
                    onChange={(e) => setTenantFormData({ ...tenantFormData, slug: e.target.value.toLowerCase() })}
                    style={{ width: '100%', background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.65rem 0.85rem', fontSize: '0.9rem', color: '#0284c7', fontWeight: '700', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                    Plan SaaS Inicial *
                  </label>
                  <select
                    value={tenantFormData.plan_id || getDefaultPrincipalPlan()?.id || ''}
                    onChange={(e) => setTenantFormData({ ...tenantFormData, plan_id: e.target.value })}
                    style={{ width: '100%', background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.65rem 0.85rem', fontSize: '0.85rem', fontWeight: '700', outline: 'none', boxSizing: 'border-box' }}
                  >
                    {plans
                      .filter(p => p.is_active !== false)
                      .slice()
                      .sort((a, b) => {
                        const aP = String(a.code || '').trim().toUpperCase() === 'PRINCIPAL' ? 0 : 1;
                        const bP = String(b.code || '').trim().toUpperCase() === 'PRINCIPAL' ? 0 : 1;
                        return aP - bP;
                      })
                      .map(p => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name} (${p.price_per_branch}/sede){String(p.code || '').trim().toUpperCase() === 'PRINCIPAL' ? ' (Por defecto)' : ''}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                    Correo Contacto *
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="contacto@spabeauty.com"
                    value={tenantFormData.email}
                    onChange={(e) => setTenantFormData({ ...tenantFormData, email: e.target.value })}
                    style={{ width: '100%', background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.65rem 0.85rem', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: '700', color: '#334155', marginBottom: '0.35rem' }}>
                    Teléfono
                  </label>
                  <input
                    type="text"
                    placeholder="(809) 555-0199"
                    value={tenantFormData.phone}
                    onChange={(e) => setTenantFormData({ ...tenantFormData, phone: e.target.value })}
                    style={{ width: '100%', background: '#f8fafc', border: '1.5px solid #cbd5e1', borderRadius: '8px', padding: '0.65rem 0.85rem', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              {/* Cuenta del Dueño */}
              <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.825rem', fontWeight: '800', color: '#0f172a', marginBottom: '0.35rem' }}>
                  👤 Administrador / Dueño Inicial
                </div>
                <p style={{ margin: '0 0 0.65rem', fontSize: '0.76rem', color: '#64748b' }}>
                  Si dejas la contraseña vacía, el sistema genera una clave segura automáticamente y la envía por correo con toda la información.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div>
                    <input
                      type="text"
                      placeholder="Nombre del Dueño"
                      value={tenantFormData.owner_name}
                      onChange={(e) => setTenantFormData({ ...tenantFormData, owner_name: e.target.value })}
                      style={{ width: '100%', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.5rem 0.75rem', fontSize: '0.85rem', boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <input
                      type="password"
                      placeholder="Clave automática (opcional)"
                      value={tenantFormData.owner_password}
                      onChange={(e) => setTenantFormData({ ...tenantFormData, owner_password: e.target.value })}
                      style={{ width: '100%', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.5rem 0.75rem', fontSize: '0.85rem', boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              </div>

              {/* Add-ons y Enlace de Pago */}
              <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.825rem', fontWeight: '800', color: '#0f172a', marginBottom: '0.6rem' }}>
                  Activación y Módulos Add-on
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', fontSize: '0.825rem', color: '#1e3a8a', fontWeight: '700' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(tenantFormData.send_payment_link)}
                      onChange={(e) => setTenantFormData({ ...tenantFormData, send_payment_link: e.target.checked })}
                      style={{ accentColor: '#2563eb', width: '16px', height: '16px' }}
                    />
                    <span>💳 Crear pendiente de pago y enviar link directo CardNet por correo</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', fontSize: '0.825rem', color: '#334155' }}>
                    <input
                      type="checkbox"
                      checked={tenantFormData.has_memberships}
                      onChange={(e) => setTenantFormData({ ...tenantFormData, has_memberships: e.target.checked })}
                      style={{ accentColor: '#10b981', width: '16px', height: '16px' }}
                    />
                    <span>🎟️ Activar Add-on Suscripciones/Membresías B2C</span>
                  </label>
                  <div style={{ fontSize: '0.76rem', color: '#475569', background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.5rem 0.75rem', lineHeight: 1.4 }}>
                    🧾 <strong>Facturación Electrónica DGII (e-CF):</strong> se configura con RNC y certificado <code>.p12</code> desde el botón <strong>DGII e-CF</strong> una vez creada la empresa.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setIsNewTenantModalOpen(false)}
                  style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', color: '#64748b', padding: '0.65rem 1.25rem', borderRadius: '10px', fontWeight: '600', cursor: 'pointer' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{ background: 'linear-gradient(135deg, #10b981, #059669)', border: 'none', color: '#ffffff', padding: '0.65rem 1.5rem', borderRadius: '10px', fontWeight: '700', cursor: 'pointer' }}
                >
                  {isSubmitting ? 'Creando...' : 'Dar de Alta Empresa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIGURACIÓN FACTURACIÓN ELECTRÓNICA MULTI-TENANT (DGII e-CF) */}
      {dgiiModalTenant && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '18px', width: '100%', maxWidth: '760px', maxHeight: '92vh', overflowY: 'auto', padding: '1.5rem', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.75rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', color: '#0f172a' }}>
                  Facturación Electrónica DGII (e-CF) — {dgiiModalTenant.business_name}
                </h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Certificado digital (.p12), datos fiscales y URLs de recepción aislados para esta empresa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDgiiModalTenant(null)}
                style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.35rem 0.65rem', cursor: 'pointer', fontWeight: '700', color: '#475569' }}
              >
                ✕
              </button>
            </div>

            {dgiiError && (
              <div style={{ marginBottom: '0.85rem', padding: '0.7rem 0.9rem', borderRadius: '10px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.82rem', fontWeight: '600' }}>
                {dgiiError}
              </div>
            )}
            {dgiiMessage && (
              <div style={{ marginBottom: '0.85rem', padding: '0.7rem 0.9rem', borderRadius: '10px', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: '0.82rem', fontWeight: '600' }}>
                {dgiiMessage}
              </div>
            )}

            {dgiiLoading ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Cargando configuración e-CF...</div>
            ) : (
              <form onSubmit={handleSaveDgiiConfig} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* Estado y Ambiente */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem', background: '#f8fafc', padding: '0.85rem', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: '700', color: '#0f172a', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={dgiiForm.enabled}
                      onChange={(e) => setDgiiForm((prev) => ({
                        ...prev,
                        enabled: e.target.checked,
                        environment: e.target.checked && prev.environment === 'disabled' ? 'test' : prev.environment,
                      }))}
                      style={{ width: '16px', height: '16px' }}
                    />
                    Habilitar e-CF para esta empresa
                  </label>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Ambiente DGII</label>
                    <select
                      value={dgiiForm.environment}
                      onChange={(e) => setDgiiForm((prev) => ({ ...prev, environment: e.target.value }))}
                      style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                    >
                      <option value="disabled">Deshabilitado</option>
                      <option value="test">Pruebas (TesteCF)</option>
                      <option value="cert">Certificación (CerteCF)</option>
                      <option value="prod">Producción (eCF)</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Slug de recepción (/fe/:slug/...)</label>
                    <input
                      type="text"
                      value={dgiiForm.reception_slug}
                      onChange={(e) => setDgiiForm((prev) => ({ ...prev, reception_slug: e.target.value }))}
                      placeholder="mi-empresa"
                      style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                    />
                  </div>
                </div>

                {/* Datos Fiscales del Emisor */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.7rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>RNC / Cédula Emisor *</label>
                    <input type="text" value={dgiiForm.rnc_emisor} onChange={(e) => setDgiiForm((p) => ({ ...p, rnc_emisor: e.target.value }))} placeholder="101000000" style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Razón Social</label>
                    <input type="text" value={dgiiForm.razon_social} onChange={(e) => setDgiiForm((p) => ({ ...p, razon_social: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Nombre Comercial</label>
                    <input type="text" value={dgiiForm.nombre_comercial} onChange={(e) => setDgiiForm((p) => ({ ...p, nombre_comercial: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Código Sucursal</label>
                    <input type="text" value={dgiiForm.sucursal_code} onChange={(e) => setDgiiForm((p) => ({ ...p, sucursal_code: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Dirección Emisor</label>
                    <input type="text" value={dgiiForm.direccion_emisor} onChange={(e) => setDgiiForm((p) => ({ ...p, direccion_emisor: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Municipio</label>
                    <input type="text" value={dgiiForm.municipio} onChange={(e) => setDgiiForm((p) => ({ ...p, municipio: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Provincia</label>
                    <input type="text" value={dgiiForm.provincia} onChange={(e) => setDgiiForm((p) => ({ ...p, provincia: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Teléfono</label>
                    <input type="text" value={dgiiForm.telefono_emisor} onChange={(e) => setDgiiForm((p) => ({ ...p, telefono_emisor: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>Correo Emisor</label>
                    <input type="email" value={dgiiForm.correo_emisor} onChange={(e) => setDgiiForm((p) => ({ ...p, correo_emisor: e.target.value }))} style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }} />
                  </div>
                </div>

                {/* Certificado Digital (.p12/.pfx) cifrado AES-256-GCM */}
                <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '12px', padding: '0.9rem' }}>
                  <div style={{ fontSize: '0.86rem', fontWeight: '800', color: '#0f172a', marginBottom: '0.5rem' }}>
                    Certificado Digital (.p12 / .pfx) — Cifrado AES-256-GCM
                  </div>
                  {dgiiConfigMeta?.has_cert && !dgiiForm.clear_certificate ? (
                    <div style={{ marginBottom: '0.65rem', padding: '0.55rem 0.75rem', borderRadius: '8px', background: dgiiConfigMeta.cert_expired ? '#fef2f2' : (dgiiConfigMeta.cert_expiring_soon ? '#fffbeb' : '#ecfdf5'), border: `1px solid ${dgiiConfigMeta.cert_expired ? '#fecaca' : (dgiiConfigMeta.cert_expiring_soon ? '#fde68a' : '#a7f3d0')}`, fontSize: '0.79rem', color: '#0f172a', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div>
                        <strong>Cargado:</strong> {dgiiConfigMeta.cert_filename || 'certificado.p12'}
                        {dgiiConfigMeta.cert_subject ? ` · Titular: ${dgiiConfigMeta.cert_subject}` : ''}
                        {dgiiConfigMeta.cert_expires_at ? ` · Vence: ${String(dgiiConfigMeta.cert_expires_at).slice(0, 10)} (${dgiiConfigMeta.cert_days_remaining} días)` : ''}
                      </div>
                      <button
                        type="button"
                        onClick={() => setDgiiForm((p) => ({ ...p, clear_certificate: true }))}
                        style={{ background: '#fff', border: '1px solid #fecaca', color: '#dc2626', borderRadius: '6px', padding: '0.2rem 0.55rem', fontSize: '0.72rem', fontWeight: '700', cursor: 'pointer' }}
                      >
                        Eliminar cert.
                      </button>
                    </div>
                  ) : (
                    <div style={{ marginBottom: '0.55rem', fontSize: '0.78rem', color: '#64748b' }}>
                      {dgiiForm.clear_certificate ? 'El certificado actual se eliminará al guardar.' : 'Aún no hay certificado digital cargado para esta empresa.'}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.65rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>
                        {dgiiConfigMeta?.has_cert ? 'Reemplazar archivo .p12 / .pfx' : 'Subir archivo .p12 / .pfx'}
                      </label>
                      <input type="file" accept=".p12,.pfx" onChange={handleDgiiP12File} style={{ fontSize: '0.8rem', width: '100%' }} />
                      {dgiiForm.cert_filename && (
                        <div style={{ fontSize: '0.72rem', color: '#0369a1', marginTop: '0.2rem' }}>Listo para subir: {dgiiForm.cert_filename}</div>
                      )}
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: '700', color: '#475569', marginBottom: '0.2rem' }}>
                        Contraseña del certificado {dgiiForm.cert_p12_base64 ? '*' : '(solo si reemplazas)'}
                      </label>
                      <input
                        type="password"
                        value={dgiiForm.cert_password}
                        onChange={(e) => setDgiiForm((p) => ({ ...p, cert_password: e.target.value }))}
                        placeholder="••••••••"
                        style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                      />
                    </div>
                  </div>
                </div>

                {/* URLs de Recepción DGII de esta empresa */}
                {dgiiConfigMeta?.reception_urls && (
                  <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.85rem' }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: '800', color: '#1e3a8a', marginBottom: '0.45rem' }}>
                      URLs de Recepción DGII exclusivas para esta empresa
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.74rem', color: '#1e40af' }}>
                      {[
                        ['Semilla', dgiiConfigMeta.reception_urls.semilla],
                        ['Validación Cert.', dgiiConfigMeta.reception_urls.validacion_certificado],
                        ['Recepción e-CF', dgiiConfigMeta.reception_urls.recepcion_ecf],
                        ['Aprob. Comercial', dgiiConfigMeta.reception_urls.aprobacion_comercial],
                      ].map(([label, url]) => (
                        <div key={label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#fff', padding: '0.3rem 0.55rem', borderRadius: '6px', border: '1px solid #dbeafe' }}>
                          <strong style={{ minWidth: '105px' }}>{label}:</strong>
                          <code style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{url}</code>
                          <button type="button" onClick={() => copyToClipboard(url, label)} style={{ background: '#dbeafe', border: 'none', color: '#1d4ed8', borderRadius: '5px', padding: '0.18rem 0.45rem', fontSize: '0.7rem', fontWeight: '700', cursor: 'pointer' }}>
                            Copiar
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Resultado de Prueba */}
                {dgiiTestResult && (
                  <div style={{ padding: '0.75rem 0.9rem', borderRadius: '10px', background: dgiiTestResult.dgii_auth_ok === false ? '#fffbeb' : '#ecfdf5', border: `1px solid ${dgiiTestResult.dgii_auth_ok === false ? '#fde68a' : '#a7f3d0'}`, fontSize: '0.8rem', color: '#0f172a' }}>
                    <strong>Certificado OK:</strong> {dgiiTestResult.subject || 'X.509 válido'} · Vence: {dgiiTestResult.expires_at ? String(dgiiTestResult.expires_at).slice(0, 10) : 'N/A'} ({dgiiTestResult.days_remaining} días).
                    <div style={{ marginTop: '0.2rem' }}>{dgiiTestResult.dgii_auth_message}</div>
                  </div>
                )}

                {/* Últimas Transmisiones */}
                {Array.isArray(dgiiConfigMeta?.recent_transmissions) && dgiiConfigMeta.recent_transmissions.length > 0 && (
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden' }}>
                    <div style={{ background: '#f8fafc', padding: '0.45rem 0.75rem', fontSize: '0.78rem', fontWeight: '800', color: '#334155' }}>
                      Últimas transmisiones e-CF ({dgiiConfigMeta.recent_transmissions.length})
                    </div>
                    <div style={{ maxHeight: '140px', overflowY: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem' }}>
                        <tbody>
                          {dgiiConfigMeta.recent_transmissions.map((tx) => (
                            <tr key={tx.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '0.35rem 0.65rem', fontFamily: 'monospace', fontWeight: '700' }}>{tx.encf}</td>
                              <td style={{ padding: '0.35rem 0.65rem', color: '#475569' }}>{tx.direction}</td>
                              <td style={{ padding: '0.35rem 0.65rem', fontWeight: '700', color: tx.status === 'error' ? '#dc2626' : '#059669' }}>{tx.status}</td>
                              <td style={{ padding: '0.35rem 0.65rem', color: '#64748b' }}>{tx.track_id || tx.error_message || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', paddingTop: '0.5rem', borderTop: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={handleTestDgiiConfig}
                    disabled={dgiiTesting || !dgiiConfigMeta?.has_cert}
                    style={{ background: '#eff6ff', border: '1px solid #93c5fd', color: '#1d4ed8', padding: '0.6rem 1rem', borderRadius: '10px', fontWeight: '700', cursor: dgiiTesting || !dgiiConfigMeta?.has_cert ? 'not-allowed' : 'pointer', fontSize: '0.82rem' }}
                  >
                    {dgiiTesting ? 'Probando...' : 'Probar Certificado / DGII'}
                  </button>
                  <div style={{ display: 'flex', gap: '0.6rem' }}>
                    <button
                      type="button"
                      onClick={() => setDgiiModalTenant(null)}
                      style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', color: '#475569', padding: '0.6rem 1.1rem', borderRadius: '10px', fontWeight: '700', cursor: 'pointer', fontSize: '0.82rem' }}
                    >
                      Cerrar
                    </button>
                    <button
                      type="submit"
                      disabled={dgiiSaving}
                      style={{ background: '#0f172a', border: 'none', color: '#ffffff', padding: '0.6rem 1.35rem', borderRadius: '10px', fontWeight: '700', cursor: 'pointer', fontSize: '0.82rem' }}
                    >
                      {dgiiSaving ? 'Guardando...' : 'Guardar Configuración e-CF'}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal Detalle de Intento de Pago */}
      {selectedPaymentAttempt && (() => {
        const a = selectedPaymentAttempt;
        const st = String(a.status || '').toLowerCase();
        const isOk = st === 'approved' || st === 'paid' || st === 'success';
        const isErr = st === 'declined' || st === 'failed' || st === 'failed_final';
        const diagBg = isOk ? '#ecfdf5' : isErr ? '#fef2f2' : '#fffbeb';
        const diagBorder = isOk ? '#a7f3d0' : isErr ? '#fecaca' : '#fde68a';
        const diagColor = isOk ? '#065f46' : isErr ? '#991b1b' : '#92400e';
        const fmtDt = (v) => {
          if (!v) return '—';
          try {
            return new Date(v).toLocaleString('es-DO', {
              timeZone: 'America/Santo_Domingo',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: true,
            });
          } catch {
            return String(v);
          }
        };
        const fmtMoney = (amt, cur = 'DOP') => {
          const c = String(cur || 'DOP').toUpperCase();
          const n = Number(amt || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          return c === 'USD' ? `US$${n}` : `RD$${n}`;
        };
        const SOURCE_LABELS = {
          superadmin_payment_link: 'Enlace de pago (SuperAdmin / Vendedor)',
          self_service: 'Autoservicio / Onboarding',
          branch_addon: 'Sucursal adicional',
          addon_memberships: 'Add-on Membresías B2C',
          extra_seats: 'Asientos de usuarios extra',
          renewal_auto: 'Renovación automática',
          renewal_or_direct: 'Pago directo / Renovación',
        };
        const fx = a.metadata?.fx_snapshot || null;
        return (
          <div
            onClick={() => setSelectedPaymentAttempt(null)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ background: '#ffffff', borderRadius: '18px', width: '100%', maxWidth: '660px', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 24px 48px rgba(15,23,42,0.28)', border: '1px solid #e2e8f0' }}
            >
              <div style={{ padding: '1.15rem 1.4rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
                <div>
                  <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Detalle de Intento de Cobro
                  </div>
                  <h3 style={{ margin: '0.15rem 0 0', fontSize: '1.15rem', fontWeight: '900', color: '#0f172a' }}>
                    {a.business_name}
                  </h3>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.2rem' }}>
                    {a.order_number ? `Orden #${a.order_number}` : ''}
                    {a.invoice_number ? `${a.order_number ? ' · ' : ''}Factura ${a.invoice_number}` : ''}
                    {a.tenant_email ? ` · ${a.tenant_email}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPaymentAttempt(null)}
                  style={{ background: '#f1f5f9', border: 'none', borderRadius: '8px', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#475569' }}
                >
                  <X size={18} />
                </button>
              </div>

              <div style={{ padding: '1.25rem 1.4rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* Diagnóstico destacado */}
                <div style={{ background: diagBg, border: `1px solid ${diagBorder}`, borderRadius: '12px', padding: '0.9rem 1rem' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: '800', color: diagColor, textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                    Qué pasó en este intento
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: '700', color: diagColor, lineHeight: 1.4 }}>
                    {a.diagnosis}
                  </div>
                  {(a.response_code || a.response_message || a.last_error) && (
                    <div style={{ marginTop: '0.45rem', fontSize: '0.76rem', color: '#334155', display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                      {a.response_code && <div><strong>Código pasarela:</strong> {a.response_code}</div>}
                      {a.response_message && <div><strong>Mensaje CardNet:</strong> {a.response_message}</div>}
                      {a.last_error && a.last_error !== a.response_message && <div><strong>Último error técnico:</strong> {a.last_error}</div>}
                    </div>
                  )}
                </div>

                {/* Grid de datos */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '0.75rem', fontSize: '0.8rem' }}>
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.75rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>Monto y Tasa FX</div>
                    <div style={{ fontWeight: '900', fontSize: '1.05rem', color: '#0f172a' }}>{fmtMoney(a.amount, a.currency)}</div>
                    {fx && fx.usd_total_minor != null && (
                      <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '0.2rem' }}>
                        Base: US${(Number(fx.usd_total_minor) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        {fx.rate_formatted ? ` @ RD$${fx.rate_formatted}` : ''}
                      </div>
                    )}
                    <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.2rem' }}>
                      Estado crudo: <strong>{a.raw_status || a.status}</strong>
                    </div>
                  </div>

                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.75rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>Origen y Paquete</div>
                    <div style={{ fontWeight: '700', color: '#0f172a' }}>{SOURCE_LABELS[a.source] || a.source}</div>
                    <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '0.2rem' }}>
                      Plan: {a.plan_code || '—'} · Ciclo: {a.billing_cycle || 'monthly'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: '0.15rem' }}>
                      {a.branches_count != null ? `Sedes: ${a.branches_count}` : 'Sedes: —'}
                      {` · Usuarios extra: ${a.extra_users_count || 0}`}
                      {a.memberships_addon_enabled ? ' · Add-on Membresías: Sí' : ''}
                    </div>
                  </div>

                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.75rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>Pasarela / Tarjeta</div>
                    <div style={{ color: '#334155' }}><strong>Proveedor:</strong> {a.gateway_provider || '—'}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}><strong>Autorización:</strong> {a.authorization_code || '—'}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}><strong>Referencia:</strong> {a.gateway_reference || '—'}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}><strong>Tarjeta:</strong> {a.masked_card || '—'}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}>
                      <strong>Auto-renovación:</strong> {a.auto_renew_enabled == null ? '—' : a.auto_renew_enabled ? 'Sí' : 'No'}
                    </div>
                  </div>

                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.75rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: '800', color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>Línea de Tiempo (RD)</div>
                    <div style={{ color: '#334155' }}><strong>Creado:</strong> {fmtDt(a.created_at)}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}><strong>Pagado:</strong> {fmtDt(a.paid_at)}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}><strong>Activado:</strong> {fmtDt(a.activated_at)}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}><strong>Expira:</strong> {fmtDt(a.expires_at)}</div>
                    <div style={{ color: '#334155', marginTop: '0.15rem' }}><strong>Actualizado:</strong> {fmtDt(a.updated_at)}</div>
                  </div>
                </div>

                {(a.metadata?.note || a.metadata?.createdByRole || a.reconcile_attempts > 0 || a.attempt_number > 1) && (
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.76rem', color: '#334155' }}>
                    {a.metadata?.note && <div><strong>Nota:</strong> {a.metadata.note}</div>}
                    {a.metadata?.createdByRole && <div><strong>Creado por rol:</strong> {a.metadata.createdByRole}</div>}
                    <div><strong>Intento #:</strong> {a.attempt_number || 1} · <strong>Conciliaciones:</strong> {a.reconcile_attempts || 0}</div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedPaymentAttempt(null)}
                    style={{ background: '#0f172a', border: 'none', color: '#ffffff', padding: '0.55rem 1.2rem', borderRadius: '10px', fontWeight: '700', fontSize: '0.82rem', cursor: 'pointer' }}
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: RESTABLECER CONTRASEÑA DE VENDEDOR */}
      {vendedorPasswordModal && (
        <div
          onClick={() => !vendedorPasswordModal.saving && setVendedorPasswordModal(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitVendedorPassword}
            style={{ background: '#ffffff', borderRadius: '16px', width: '100%', maxWidth: '420px', padding: '1.5rem', boxShadow: '0 24px 48px rgba(15,23,42,0.28)', border: '1px solid #e2e8f0' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: '800', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <KeyRound size={18} color="#1d4ed8" />
                  Restablecer contraseña
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  {vendedorPasswordModal.vendedor?.name} ({vendedorPasswordModal.vendedor?.email})
                </p>
              </div>
              <button
                type="button"
                disabled={vendedorPasswordModal.saving}
                onClick={() => setVendedorPasswordModal(null)}
                style={{ background: '#f1f5f9', border: 'none', borderRadius: '8px', width: '30px', height: '30px', cursor: 'pointer', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={16} />
              </button>
            </div>
            {vendedorPasswordModal.error && (
              <div style={{ marginBottom: '0.85rem', padding: '0.6rem 0.8rem', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.8rem', fontWeight: '600' }}>
                {vendedorPasswordModal.error}
              </div>
            )}
            <div style={{ marginBottom: '0.85rem' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '0.3rem' }}>
                Nueva contraseña (mínimo 6 caracteres)
              </label>
              <input
                type="password"
                required
                minLength={6}
                autoFocus
                value={vendedorPasswordModal.password}
                onChange={(e) => setVendedorPasswordModal(prev => ({ ...prev, password: e.target.value, error: '' }))}
                style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ marginBottom: '1.15rem' }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#334155', marginBottom: '0.3rem' }}>
                Confirmar nueva contraseña
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={vendedorPasswordModal.confirmPassword}
                onChange={(e) => setVendedorPasswordModal(prev => ({ ...prev, confirmPassword: e.target.value, error: '' }))}
                style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.88rem', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button
                type="button"
                disabled={vendedorPasswordModal.saving}
                onClick={() => setVendedorPasswordModal(null)}
                style={{ padding: '0.55rem 1rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', cursor: 'pointer', fontWeight: '700', fontSize: '0.82rem' }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={vendedorPasswordModal.saving}
                style={{ padding: '0.55rem 1.1rem', borderRadius: '8px', border: 'none', background: '#0f172a', color: '#fff', cursor: vendedorPasswordModal.saving ? 'not-allowed' : 'pointer', fontWeight: '700', fontSize: '0.82rem' }}
              >
                {vendedorPasswordModal.saving ? 'Guardando...' : 'Actualizar contraseña'}
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
