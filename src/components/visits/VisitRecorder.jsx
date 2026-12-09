import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import {
  Search, Calendar, Scissors, Clock as ClockIcon, Mail, Save, UserCheck, Star,
  Lock as LockIcon, ArrowLeft, PlusCircle, Printer, CheckCircle2, ShieldAlert,
  Banknote, CreditCard, Landmark, Gift, Layers, Percent, AlertTriangle, AlertCircle, ChevronDown, ChevronUp, ChevronRight, ChevronLeft, RefreshCw, X, XCircle,
  UserPlus, Phone, Cake, TrendingUp, Sparkles, History, Pencil, Edit3, Plus, User, Receipt, Zap, Eye, ArrowRight, Trash2, Wallet, FileText
} from 'lucide-react';
import { dataService } from '../../utils/dataService';
import { useTranslation } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../context/EntitlementsContext';
import DigitalContract from '../contracts/DigitalContract';
import ReceptionMotivationalModal from '../common/ReceptionMotivationalModal';
import ElectronicInvoicePrintModal from '../common/ElectronicInvoicePrintModal';
import ThermalTicketModal from './ThermalTicketModal';
import TurnTicketModal from '../print/TurnTicketModal';
import CajaInvoicesModal from './CajaInvoicesModal';
import CashRegisterClosePrintModal from './CashRegisterClosePrintModal';
import { QRCodeSVG } from '../../utils/qrCodeGenerator';

const LAVADO_SENCILLO_PRICE = 200; // Precio fijo para Lavado Sencillo en tickets de empleado
const isLavadoSencillo = (nombre) => {
  const n = (nombre || '').toLowerCase();
  return n.includes('lavado sencillo') || n === 'lava pelo' || n.includes('lava pelo');
};

// Helper: Detección de ventana de cumpleaños:
// Se habilita el MISMO día de cumpleaños (día 0) y los 6 días posteriores (7 días en total).
// NO se habilita antes de la fecha de cumpleaños.
const checkClientBirthday = (client) => {
  if (!client) return false;
  const dobStr = client.fecha_nacimiento || client.fechaNacimiento || client.dob;
  if (!dobStr) return false;
  try {
    const cleanStr = String(dobStr).split('T')[0];
    const parts = cleanStr.includes('-') ? cleanStr.split('-') : cleanStr.split('/');
    let month = 0;
    let day = 1;
    if (parts.length >= 3) {
      if (parts[0].length === 4) {
        month = parseInt(parts[1], 10) - 1;
        day = parseInt(parts[2], 10);
      } else {
        day = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10) - 1;
      }
    }
    if (isNaN(month) || isNaN(day)) return false;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const bdayThisYear = new Date(today.getFullYear(), month, day);
    bdayThisYear.setHours(0, 0, 0, 0);

    const diffFromBday = Math.round((today - bdayThisYear) / (1000 * 60 * 60 * 24));
    return (diffFromBday >= 0 && diffFromBday <= 6);
  } catch (e) {
    return false;
  }
};

// Helper to calculate days until client's birthday & eligibility for birthday gift
const getBirthdayCountdown = (client) => {
  const dobStr = client?.fecha_nacimiento || client?.fechaNacimiento || client?.dob;
  if (dobStr) {
    try {
      const cleanStr = String(dobStr).split('T')[0];
      const parts = cleanStr.includes('-') ? cleanStr.split('-') : cleanStr.split('/');
      let month = 0;
      let day = 1;
      if (parts.length >= 3) {
        if (parts[0].length === 4) {
          month = parseInt(parts[1], 10) - 1;
          day = parseInt(parts[2], 10);
        } else {
          day = parseInt(parts[0], 10);
          month = parseInt(parts[1], 10) - 1;
        }
      }
      if (isNaN(month) || isNaN(day)) {
        return { isToday: false, isAvailable: false, label: 'Cumpleaños no registrado', text: 'Cumpleaños no registrado', diffDays: null };
      }

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const bdayThisYear = new Date(today.getFullYear(), month, day);
      bdayThisYear.setHours(0, 0, 0, 0);

      const diffFromBday = Math.round((today - bdayThisYear) / (1000 * 60 * 60 * 24));

      // Ventana de elegibilidad: Se habilita el MISMO día del cumpleaños (0) y dura 7 días en total (0 a 6)
      // Antes del cumpleaños (diffFromBday < 0) NO está habilitado
      const isEligibleWindow = (diffFromBday >= 0 && diffFromBday <= 6);

      let nextBday = new Date(today.getFullYear(), month, day);
      nextBday.setHours(0, 0, 0, 0);
      if (today > nextBday && !isEligibleWindow) {
        nextBday.setFullYear(today.getFullYear() + 1);
      }
      const diffDays = Math.round((nextBday - today) / (1000 * 60 * 60 * 24));

      if (diffFromBday === 0) {
        return { isToday: true, isAvailable: true, label: '¡Felicidades en su día! 🎂🎉', text: '¡Hoy es su cumpleaños! 🎉', diffDays: 0 };
      }
      if (isEligibleWindow) {
        const daysLeft = 7 - diffFromBday;
        return { isToday: false, isAvailable: true, label: '¡Semana de cumpleaños disponible! 🎁', text: `Semana de cumpleaños (${daysLeft} días restantes)`, diffDays: 0 };
      }
      if (diffDays > 0) {
        return { isToday: false, isAvailable: false, label: `Faltan ${diffDays} días para su cumpleaños`, text: `Cumpleaños en ${diffDays} días`, diffDays };
      }
      return { isToday: false, isAvailable: false, label: `Cumpleaños en ${diffDays} días`, text: `Cumpleaños en ${diffDays} días`, diffDays };
    } catch (e) { }
  }
  return { isToday: false, isAvailable: false, label: 'Cumpleaños no registrado', text: 'Cumpleaños no registrado', diffDays: null };
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuidString = (val) => typeof val === 'string' && UUID_REGEX.test(val.trim());
const createUiLineId = () => `ui-line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const VisitRecorder = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { user: currentUser } = useAuth();
  const { hasMembershipsAddon, hasFeature } = useEntitlements();
  const checkoutInFlightRef = useRef(false);
  const pendingDirectTicketIdRef = useRef(null);

  // `hasProPlan` = add-on de Suscripciones/Membresías B2C activo. Clientes/CRM está incluido en Plan Principal.
  const userRoleLower = String(currentUser?.role || currentUser?.rol || '').toLowerCase();
  const isSuperAdmin = userRoleLower === 'superadmin';
  const canSwitchBranch = Boolean(
    isSuperAdmin ||
    ['owner', 'propietario', 'admin', 'administrador'].includes(userRoleLower) ||
    !currentUser?.salon_id
  );
  const hasProPlan = Boolean(
    isSuperAdmin ||
    hasMembershipsAddon ||
    hasFeature('memberships')
  );

  const [salonId, setSalonId] = useState(currentUser?.salon_id || '');
  const [salonsList, setSalonsList] = useState([]);

  // Load Salons list on mount
  useEffect(() => {
    dataService.getSalons().then(list => {
      if (Array.isArray(list) && list.length > 0) {
        setSalonsList(list);
        setSalonId(prev => {
          if (prev !== '' && prev !== null && prev !== undefined && list.some(s => String(s.id) === String(prev))) {
            return prev;
          }
          return list[0].id;
        });
      }
    }).catch(err => console.error('Error cargando sucursales:', err));
  }, []);

  // Pending Tickets & Workflow State
  const [pendingTickets, setPendingTickets] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [isTicketExpanded, setIsTicketExpanded] = useState(false);
  const [showPendingTicketsModal, setShowPendingTicketsModal] = useState(false);
  const [ticketSearchTerm, setTicketSearchTerm] = useState('');

  // Form & Line Items
  const [clientFound, setClientFound] = useState(null);
  const [lineItems, setLineItems] = useState([]);
  const [availableServices, setAvailableServices] = useState([]);
  const [quickAccessServices, setQuickAccessServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [servicesError, setServicesError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [activePlans, setActivePlans] = useState([]);
  const [clientContracts, setClientContracts] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState('none');
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);

  // Filtrar empleados delimitados a la localidad / sucursal activa
  const salonEmployees = useMemo(() => {
    if (!Array.isArray(employees) || employees.length === 0) return [];
    const filtered = employees.filter(emp => {
      if (!emp.salon_id) return false;
      return String(emp.salon_id) === String(salonId);
    });
    return filtered.length > 0 ? filtered : employees;
  }, [employees, salonId]);

  // Digital Contract Onboarding Modal State
  const [showContractModal, setShowContractModal] = useState(false);
  const [showDetailedBreakdown, setShowDetailedBreakdown] = useState(false);

  // Favorites Horizontal Carousel Ref & Handlers
  const favoritesScrollRef = useRef(null);
  const scrollFavorites = (direction) => {
    if (favoritesScrollRef.current) {
      const scrollAmount = direction === 'left' ? -240 : 240;
      favoritesScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };
  const handleFavoritesWheel = (e) => {
    if (favoritesScrollRef.current && e.deltaY !== 0) {
      favoritesScrollRef.current.scrollLeft += e.deltaY;
    }
  };

  // Modals & Client Search for Ticket Generation
  const [showNewTicketModal, setShowNewTicketModal] = useState(false);
  const [ticketType, setTicketType] = useState('general');
  const [newTicketCedula, setNewTicketCedula] = useState('');
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showTurnTicketModal, setShowTurnTicketModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [printableTicketData, setPrintableTicketData] = useState(null);
  const [showInvoicePrintModal, setShowInvoicePrintModal] = useState(false);
  const [printableInvoiceData, setPrintableInvoiceData] = useState(null);
  const [autoPrintInvoice, setAutoPrintInvoice] = useState(false);
  const [activeTicketMode, setActiveTicketMode] = useState('ticket_venta');
  const [showCloseRegisterPrintModal, setShowCloseRegisterPrintModal] = useState(false);
  const [closeRegisterPrintData, setCloseRegisterPrintData] = useState(null);
  const [isCreditoFiscal, setIsCreditoFiscal] = useState(false);
  const [selectedComprobanteType, setSelectedComprobanteType] = useState('B02');
  const [clientRncInput, setClientRncInput] = useState('');
  const [clientRazonSocialInput, setClientRazonSocialInput] = useState('');
  const [allClients, setAllClients] = useState([]);
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [modalClientSearchTerm, setModalClientSearchTerm] = useState('');
  const [modalClientSearchResults, setModalClientSearchResults] = useState([]);
  const [modalClientSearching, setModalClientSearching] = useState(false);
  const [selectedClientForTicket, setSelectedClientForTicket] = useState(null);
  const [ticketClientMembership, setTicketClientMembership] = useState(null);
  const [loadingTicketMembership, setLoadingTicketMembership] = useState(false);
  const [newTicketClientName, setNewTicketClientName] = useState('');
  const [selectedEmployeeForTicket, setSelectedEmployeeForTicket] = useState(null);

  // DGII Sequences Availability & Exhaustion Blocking
  const [sequenceAvailability, setSequenceAvailability] = useState(null);
  const [showBlockedSequenceModal, setShowBlockedSequenceModal] = useState(false);
  const [blockedSequenceInfo, setBlockedSequenceInfo] = useState(null);

  const resolveDefaultConsumoType = (seqRes) => {
    const byType = seqRes?.byType || {};
    if (seqRes?.dgiiElectronicEnabled && byType.E32?.available) return 'E32';
    if (byType.B02) return 'B02';
    const seqs = Array.isArray(seqRes?.sequences) ? seqRes.sequences.filter((s) => !s.is_electronic) : [];
    const consumoSeq = seqs.find((s) => s.tipo_comprobante === 'B02');
    if (consumoSeq) return 'B02';
    return 'B02';
  };

  const fetchSequenceAvailability = async () => {
    try {
      const res = await dataService.getSequenceAvailability();
      if (res && (res.success || res.byType || Array.isArray(res.sequences))) {
        setSequenceAvailability(res);
        setSelectedComprobanteType((prev) => {
          if (!prev || prev === 'NONE') return resolveDefaultConsumoType(res);
          return prev;
        });
      }
    } catch (err) {
      console.warn('Error al consultar disponibilidad de secuencias de comprobantes:', err);
    }
  };

  const fetchActiveTicketMode = async () => {
    try {
      const q = salonId && salonId !== 'default' ? `?branch_id=${encodeURIComponent(salonId)}` : '';
      const res = await fetch(`/api/print-templates${q}`, { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.active_ticket_mode) {
        setActiveTicketMode(data.active_ticket_mode);
      }
    } catch {
      // Fallback silencioso a ticket_venta (Pre-cuenta)
    }
  };

  // Auto-disparo automático de impresión al abrir el ticket térmico
  useEffect(() => {
    if (showPrintModal && printableTicketData) {
      const timer = setTimeout(() => {
        window.print();
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [showPrintModal, printableTicketData]);

  // Pricing & Admin Auth
  const [showAdminPinModal, setShowAdminPinModal] = useState(false);
  const [adminPin, setAdminPin] = useState('');
  const [pendingDiscountItem, setPendingDiscountItem] = useState(null);
  const [isAdminAuthorized, setIsAdminAuthorized] = useState(false);
  const [employeeDiscountApplied, setEmployeeDiscountApplied] = useState(false); // tracks if 20% employee discount was applied
  const [currentSecurityRequestId, setCurrentSecurityRequestId] = useState(null);
  const [currentSecurityAuthCode, setCurrentSecurityAuthCode] = useState('');
  const [isVerifyingAdminPin, setIsVerifyingAdminPin] = useState(false);
  const [securityEmailInfo, setSecurityEmailInfo] = useState(null);
  const [sendingSecurityOtp, setSendingSecurityOtp] = useState(false);
  const lastAuthorizedAdminPinRef = React.useRef('');

  // Nómina checkout (employee payroll deduction)
  const [showNominaModal, setShowNominaModal] = useState(false);
  const [nominaOtpSent, setNominaOtpSent] = useState(false);
  const [nominaOtpValue, setNominaOtpValue] = useState('');
  const [nominaOtpSending, setNominaOtpSending] = useState(false);
  const [nominaOtpVerifying, setNominaOtpVerifying] = useState(false);
  const [nominaOtpError, setNominaOtpError] = useState('');

  // Detección de cliente empleado, invitado y planes activos
  const isEmployeeClient = Boolean(
    clientFound?.is_employee ||
    clientFound?.isEmployee ||
    clientFound?.tipo === 'Empleado' ||
    employeeDiscountApplied ||
    String(clientFound?.id || '').startsWith('EMP-') ||
    clientFound?.id === 'EMPLEADO' ||
    selectedTicket?.ticket_type === 'empleado' ||
    selectedTicket?.is_employee === true ||
    String(selectedTicket?.client_id || '').startsWith('EMP-') ||
    selectedTicket?.client_id === 'EMPLEADO' ||
    selectedTicket?.client_id === 'Colaborador' ||
    selectedTicket?.draft_data?.isEmployeeTicket === true ||
    (typeof selectedTicket?.draft_data === 'string' && selectedTicket.draft_data.includes('"isEmployeeTicket":true'))
  );

  const isGuestClient = Boolean(
    !isEmployeeClient && (
      !clientFound ||
      clientFound?.id === 'INVITADO' ||
      clientFound?.es_invitado ||
      selectedTicket?.client_id === 'INVITADO' ||
      String(clientFound?.id || '').startsWith('INVITADO')
    )
  );

  // Scope principal: Detección de estado del cliente y suspensión (declarado antes de hasActivePlan para evitar TDZ)
  const isPendingPayment = Boolean(
    !isEmployeeClient && !isGuestClient && (
      clientFound?.status === 'Pending_Payment' ||
      clientFound?.status === 'Pending_Retry' ||
      clientFound?.status === 'Suspended' ||
      clientFound?.status === 'Past_Due' ||
      clientFound?.status === 'Suspendido' ||
      clientFound?.status === 'Pendiente' ||
      clientFound?.clientStatus === 'Pending_Payment' ||
      clientFound?.clientStatus === 'Pending_Retry' ||
      clientFound?.clientStatus === 'Suspended' ||
      (clientContracts && clientContracts.length > 0 && clientContracts.some(c =>
        c.status === 'Pending_Payment' ||
        c.status === 'Pending_Retry' ||
        c.status === 'Suspended' ||
        c.status === 'Past_Due' ||
        c.status === 'Suspendido' ||
        c.status === 'Pendiente' ||
        (Number(c.retry_count) > 0 && c.status !== 'Active' && c.status !== 'Cancelled')
      ) && (!activePlans || activePlans.length === 0))
    )
  );
  const suspendedContract = (clientContracts || []).find(c =>
    c.status === 'Pending_Payment' ||
    c.status === 'Pending_Retry' ||
    c.status === 'Suspended' ||
    c.status === 'Past_Due' ||
    c.status === 'Suspendido' ||
    c.status === 'Pendiente' ||
    Number(c.retry_count) > 0
  ) || null;
  const isContractCancelled = Boolean(
    !isEmployeeClient && !isGuestClient && !isPendingPayment && (
      clientFound?.status === 'Cancelled' ||
      clientFound?.status === 'Cancelado' ||
      clientFound?.clientStatus === 'Cancelled' ||
      clientFound?.clientStatus === 'Cancelado' ||
      (clientContracts && clientContracts.length > 0 && clientContracts.some(c => c.status === 'Cancelled' || c.status === 'Cancelado') && (!activePlans || activePlans.length === 0))
    )
  );
  const cancelledContract = (clientContracts || []).find(c => c.status === 'Cancelled' || c.status === 'Cancelado') || null;

  const hasActivePlan = Boolean(!isGuestClient && !isEmployeeClient && !isPendingPayment && activePlans && activePlans.length > 0);

  // Birthday discount tracking
  const [birthdayDiscountActive, setBirthdayDiscountActive] = useState(false);

  // Sincronizar automáticamente 15% de descuento en servicios adicionales cuando cumpleaños esté hábil
  useEffect(() => {
    if (!clientFound || isEmployeeClient) {
      setBirthdayDiscountActive(false);
      return;
    }
    const isBday = checkClientBirthday(clientFound);
    setBirthdayDiscountActive(isBday);

    if (isBday) {
      setLineItems(prevItems => {
        if (!prevItems || prevItems.length === 0) return prevItems;
        let modified = false;
        const updated = prevItems.map(item => {
          if (item.isPlanWash || item.precioBase === 0 || isLavadoSencillo(item.nombre)) return item;
          const p = Number(item.precioAplicado !== undefined ? item.precioAplicado : item.precioBase) || 0;
          const qty = Number(item.cantidad) || 1;
          const expectedDesc = Number((p * qty * 0.15).toFixed(2));
          if (item.descuentoPercent !== '15' || item.descuento !== expectedDesc) {
            modified = true;
            return {
              ...item,
              descuentoPercent: '15',
              descuento: expectedDesc
            };
          }
          return item;
        });
        return modified ? updated : prevItems;
      });
    }
  }, [clientFound, isEmployeeClient]);

  // Cargar rápidamente el estado de membresía y lavados disponibles del cliente en modal de ticket (sincronizado con ClientProfile)
  const loadTicketClientMembership = async (client) => {
    if (!client || !hasProPlan) {
      setTicketClientMembership(null);
      return;
    }
    setLoadingTicketMembership(true);
    try {
      const peel = (data) => {
        let current = data;
        let limit = 0;
        while (typeof current === 'string' && limit < 5) {
          try {
            const p = JSON.parse(current);
            if (p === current) break;
            current = p;
            limit++;
          } catch { break; }
        }
        return current;
      };

      const parseDate = (d) => {
        if (!d) return 0;
        if (d instanceof Date) return d.getTime();
        const dateStr = String(d).endsWith('Z') ? String(d) : String(d).replace(' ', 'T') + 'Z';
        const time = new Date(dateStr).getTime();
        return isNaN(time) ? new Date(d).getTime() : time;
      };

      // 1. Obtener contratos, planes y visitas en paralelo
      let contracts = [];
      if (client.id) contracts = await dataService.getContractByClient(client.id);
      if ((!contracts || contracts.length === 0) && client.cedula) contracts = await dataService.getContractByClient(String(client.cedula).trim());
      if ((!contracts || contracts.length === 0) && (client.nombre || client.name)) contracts = await dataService.getContractByClient(client.nombre || client.name);

      const [allPlans, pastVisits] = await Promise.all([
        dataService.getPlans().catch(() => []) || [],
        client.id ? (dataService.getVisitsByClient(client.id).catch(() => []) || []) : (client.cedula ? (dataService.getVisitsByClient(String(client.cedula).trim()).catch(() => []) || []) : [])
      ]);

      const contractList = Array.isArray(contracts) ? contracts : [];

      // Prioridad: Active -> Pending_Retry -> Suspended -> Cancelled -> otros
      let chosenContract = contractList.find(c => c.status === 'Active' || c.status === 'Activo');
      if (!chosenContract) {
        chosenContract = contractList.find(c => c.status === 'Pending_Retry');
      }
      if (!chosenContract) {
        chosenContract = contractList.find(c => c.status === 'Suspended' || c.status === 'Suspendido');
      }
      if (!chosenContract) {
        chosenContract = contractList[0] || null;
      }

      if (!chosenContract) {
        setTicketClientMembership({
          hasContract: false,
          statusLabel: 'Sin Membresía Activa',
          statusColor: '#64748b',
          statusBg: '#f8fafc',
          statusBorder: '#e2e8f0',
          washesAvailable: 0,
          totalAvailableCount: 0,
          servicesList: [],
          planName: null
        });
        return;
      }

      // Determinar etiqueta y colores
      let statusLabel = 'Membresía Activa';
      let statusColor = '#047857';
      let statusBg = '#f0fdf4';
      let statusBorder = '#86efac';

      const s = (chosenContract.status || '').toLowerCase();
      if (s === 'pending_retry') {
        statusLabel = 'Membresía Suspendida (Cobro Pendiente)';
        statusColor = '#d97706';
        statusBg = '#fffbeb';
        statusBorder = '#fde68a';
      } else if (s.includes('suspend')) {
        statusLabel = 'Membresía Suspendida';
        statusColor = '#dc2626';
        statusBg = '#fef2f2';
        statusBorder = '#fca5a5';
      } else if (s.includes('cancel')) {
        statusLabel = 'Membresía Cancelada';
        statusColor = '#dc2626';
        statusBg = '#fef2f2';
        statusBorder = '#fca5a5';
      } else if (s !== 'active' && s !== 'activo') {
        statusLabel = `Membresía ${chosenContract.status}`;
        statusColor = '#64748b';
        statusBg = '#f8fafc';
        statusBorder = '#cbd5e1';
      }

      // Cálculo de ciclo idéntico a ClientProfile.jsx
      const lastBillingTime = parseDate(chosenContract.last_billed_date || chosenContract.created_at || chosenContract.signed_at);
      const threshold = lastBillingTime > 0 ? lastBillingTime - 60000 : 0;
      const cycleVisits = (pastVisits || []).filter(v => parseDate(v.visited_at) >= threshold);

      const usageMap = {};
      let totalCycleWashesUsed = 0;
      let totalCyclePromoUsed = 0;

      cycleVisits.forEach(v => {
        let sList = v.servicios || [];
        if (typeof sList === 'string') {
          try { sList = JSON.parse(sList); } catch { sList = sList.split(',').map(x => x.trim()); }
        }
        let visitWashCount = 0;
        let visitPromoCount = 0;

        if (Array.isArray(sList) && sList.length > 0) {
          sList.forEach(srv => {
            if (typeof srv === 'string') {
              const cleanS = srv.trim();
              usageMap[cleanS] = (usageMap[cleanS] || 0) + 1;
              const noNum = cleanS.replace(/^\d+\s*/, '').trim();
              if (noNum && noNum !== cleanS) {
                usageMap[noNum] = (usageMap[noNum] || 0) + 1;
              }
              if (cleanS.toLowerCase().includes('lavado')) {
                visitWashCount++;
              }
              if (cleanS.toLowerCase().includes('tratamiento') || cleanS.toLowerCase().includes('promo') || cleanS.toLowerCase().includes('extra')) {
                visitPromoCount++;
              }
            }
          });
        }
        // items_detail
        try {
          if (v.items_detail) {
            const parsed = typeof v.items_detail === 'string' ? JSON.parse(v.items_detail) : v.items_detail;
            if (Array.isArray(parsed)) {
              parsed.forEach(i => {
                const iName = (i.nombre || i.servicio || '').toLowerCase();
                const qty = Number(i.cantidad) || 1;
                if (i.isPlanWash || iName.includes('plan beauty') || iName.includes('lavado')) {
                  usageMap['Lavados y Secados'] = (usageMap['Lavados y Secados'] || 0) + qty;
                  usageMap['Lavado y Secado'] = (usageMap['Lavado y Secado'] || 0) + qty;
                  if (visitWashCount === 0) visitWashCount += qty;
                }
                if (iName.includes('promo') || iName.includes('tratamiento')) {
                  if (visitPromoCount === 0) visitPromoCount += qty;
                }
              });
            }
          }
        } catch (e) { }

        totalCycleWashesUsed += visitWashCount;
        totalCyclePromoUsed += visitPromoCount;
      });

      // Lógica de Promo y Snapshots idéntica a ClientProfile.jsx
      const signedAt = new Date(chosenContract.created_at || chosenContract.signed_at || new Date());
      const promoDuration = Number(chosenContract.contract_promo_duration) || 0;
      const promoExpiry = new Date(signedAt);
      promoExpiry.setMonth(promoExpiry.getMonth() + promoDuration);
      const isPromoActive = promoDuration > 0 && new Date() < promoExpiry;

      const baseSnapshot = peel(chosenContract.contract_services) || [];
      const promoSnapshot = peel(chosenContract.contract_promo_services) || [];
      const baseArray = Array.isArray(baseSnapshot) ? baseSnapshot : [];
      const promoArray = Array.isArray(promoSnapshot) ? promoSnapshot : [];

      const matchedPlan = (allPlans || []).find(p => p.id === chosenContract.plan_id || String(p.id) === String(chosenContract.plan_id));

      let effectiveServices = [];
      if (isPromoActive) {
        effectiveServices = [...baseArray, ...promoArray];
      } else {
        effectiveServices = baseArray.length > 0 ? baseArray : (matchedPlan?.services || []);
      }
      if (!Array.isArray(effectiveServices)) effectiveServices = [];

      let totalAvailableCount = 0;
      let primaryWashAvailable = 0;
      const servicesList = effectiveServices.filter(s => s && typeof s === 'string' && s.trim().length > 0).map(service => {
        const lower = (service || '').toLowerCase();
        let quota = 1;
        let baseName = service;
        let isUnlimited = false;

        if (lower.includes('ilimitad')) {
          isUnlimited = true;
          baseName = service.replace(/ilimitad[oa]s?/i, '').trim();
        } else {
          const match = service.match(/^(\d+)\s*(.*)$/);
          if (match) {
            quota = parseInt(match[1], 10);
            baseName = match[2] || service;
          }
        }

        const isWash = lower.includes('lavado');
        const isPromoBenefit = lower.includes('promo') || lower.includes('extra') || lower.includes('tratamiento');

        let currentUsage = usageMap[service] || usageMap[baseName] || usageMap[(baseName || '').trim()] || 0;

        if (isWash && !isPromoBenefit) {
          currentUsage = Math.max(currentUsage, Math.min(quota, totalCycleWashesUsed));
        } else if (isPromoBenefit) {
          const excessWashes = Math.max(0, totalCycleWashesUsed - 4);
          currentUsage = Math.max(currentUsage, totalCyclePromoUsed, excessWashes);
        }

        const available = isUnlimited ? 999 : Math.max(0, quota - currentUsage);

        if (!isUnlimited) {
          totalAvailableCount += available;
        }

        if (lower.includes('lavado') || lower.includes('secado')) {
          primaryWashAvailable += (isUnlimited ? 999 : available);
        }

        return {
          service,
          name: baseName,
          quota,
          currentUsage,
          available,
          isUnlimited,
          isPromo: promoArray.includes(service)
        };
      });

      setTicketClientMembership({
        hasContract: true,
        contract: chosenContract,
        status: chosenContract.status,
        statusLabel,
        statusColor,
        statusBg,
        statusBorder,
        isPromoActive,
        promoExpiry,
        servicesList,
        totalAvailableCount,
        washesAvailable: primaryWashAvailable,
        planName: chosenContract.planTitle || chosenContract.plan_name || matchedPlan?.title || 'Membresía'
      });
    } catch (err) {
      console.error('Error loading ticket client membership:', err);
      setTicketClientMembership(null);
    } finally {
      setLoadingTicketMembership(false);
    }
  };

  // Modal: Frases Motivacionales de Recepción (Pantalla al abrir caja y rotación 30 min)
  const [showMotivationalModal, setShowMotivationalModal] = useState(false);

  // Aplicar 20% de descuento a todos los servicios adicionales para socias Membresía
  const handleApply20PercentPlanDiscount = () => {
    if (!lineItems || lineItems.length === 0) {
      alert('Agrega servicios adicionales a la lista para aplicar el 20% de descuento de socia Membresía.');
      return;
    }
    const updated = lineItems.map(item => {
      if (item.isPlanWash || item.precioBase === 0) return item;
      const baseTotal = (Number(item.precioAplicado !== undefined ? item.precioAplicado : item.precioBase) || 0) * (Number(item.cantidad) || 1);
      const discountVal = Number((baseTotal * 0.20).toFixed(2));
      return {
        ...item,
        descuentoPercent: '20',
        descuento: discountVal
      };
    });
    setLineItems(updated);
  };

  // Aplicar 20% de descuento global a todos los servicios para empleados (excepto Lavado Sencillo que va a $200)

  const handleApply20PercentEmployeeDiscount = () => {
    if (!lineItems || lineItems.length === 0) {
      alert('Agrega servicios a la lista para aplicar el 20% de descuento de colaborador.');
      return;
    }
    const updated = lineItems.map(item => {
      if (item.isPlanWash || item.precioBase === 0) return item;
      // Lavado Sencillo: precio fijo $200 sin aplicar 20%
      if (isLavadoSencillo(item.nombre)) {
        return {
          ...item,
          precioAplicado: LAVADO_SENCILLO_PRICE,
          descuento: 0,
          descuentoPercent: '0'
        };
      }
      const baseTotal = (Number(item.precioAplicado !== undefined ? item.precioAplicado : item.precioBase) || 0) * (Number(item.cantidad) || 1);
      const discountVal = Number((baseTotal * 0.20).toFixed(2));
      return {
        ...item,
        descuentoPercent: '20',
        descuento: discountVal
      };
    });
    setLineItems(updated);
    setEmployeeDiscountApplied(true);
  };

  // Modal: Facturas de la Caja Activa
  const [showCajaInvoicesModal, setShowCajaInvoicesModal] = useState(false);
  const [cajaInvoices, setCajaInvoices] = useState([]);
  const [loadingCajaInvoices, setLoadingCajaInvoices] = useState(false);
  const [emailSendingId, setEmailSendingId] = useState(null);

  const handleOpenCajaInvoices = async () => {
    if (!activeRegister) {
      alert('🔒 No hay una caja abierta actualmente. Abre una caja de jornada para ver sus facturas.');
      return;
    }
    setShowCajaInvoicesModal(true);
    setLoadingCajaInvoices(true);
    try {
      const invs = await dataService.getCashRegisterInvoices(activeRegister.id);
      setCajaInvoices(invs);
    } catch (err) {
      console.error('Error cargando facturas de la caja:', err);
    } finally {
      setLoadingCajaInvoices(false);
    }
  };

  const handleSendEmailInvoice = async (visit) => {
    const defaultEmail = visit.client_email || visit.email || clientFound?.email || '';
    const emailToUse = window.prompt('Confirma o ingresa el correo electrónico para enviar la factura:', defaultEmail);
    if (!emailToUse || !emailToUse.trim()) return;

    setEmailSendingId(visit.id);
    try {
      const res = await dataService.sendInvoiceEmail(visit.id, emailToUse.trim());
      if (res.success) {
        alert(res.message || '✅ Factura enviada exitosamente por correo electrónico.');
      } else {
        alert('Error enviando factura: ' + (res.error || 'Desconocido'));
      }
    } catch (err) {
      alert('Error al enviar correo: ' + err.message);
    } finally {
      setEmailSendingId(null);
    }
  };

  // OTP Verification for Membresía Consumption
  const [showOtpVerificationModal, setShowOtpVerificationModal] = useState(false);
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [pendingPlanService, setPendingPlanService] = useState(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [adminCodeBypass, setAdminCodeBypass] = useState(false);
  const [adminBypassPin, setAdminBypassPin] = useState('');
  const [otpSentEmail, setOtpSentEmail] = useState('');
  const [adminOtpCode, setAdminOtpCode] = useState('');

  // Payment & Cash Register
  const [activeRegister, setActiveRegister] = useState(null);
  const [showRegisterOpenModal, setShowRegisterOpenModal] = useState(false);
  const [registerInitialAmount, setRegisterInitialAmount] = useState('1000.00');
  const [showRegisterDetailsModal, setShowRegisterDetailsModal] = useState(false);
  const [closeRegisterAmount, setCloseRegisterAmount] = useState('');
  const [closeRegisterNotes, setCloseRegisterNotes] = useState('');
  const [showConfirmCloseModal, setShowConfirmCloseModal] = useState(false);

  // Real-Time Cash Movements States
  const [registerMovements, setRegisterMovements] = useState([]);
  const [registerSummary, setRegisterSummary] = useState(null);
  const [registerSummaryLoading, setRegisterSummaryLoading] = useState(false);
  const [registerSummaryError, setRegisterSummaryError] = useState('');
  const [movementActiveTab, setMovementActiveTab] = useState('resumen');
  const [newMovementType, setNewMovementType] = useState('Gasto_Imprevisto');
  const [newMovementAmount, setNewMovementAmount] = useState('');
  const [newMovementConcept, setNewMovementConcept] = useState('');
  const [movementEmployeeId, setMovementEmployeeId] = useState('');

  // Helper to obtain active logged in user or cashier
  const getLoggedUserName = () => {
    return (
      currentUser?.nombre ||
      currentUser?.name ||
      currentUser?.username ||
      activeRegister?.employee_name ||
      (() => {
        try {
          const saved = JSON.parse(localStorage.getItem('salon_pro_user') || localStorage.getItem('user') || '{}');
          return saved?.nombre || saved?.name || saved?.username || '';
        } catch (e) {
          return '';
        }
      })() ||
      'Administrador'
    );
  };

  // Invoice Voiding / Anulación (Section 16 Audit)
  const [showVoidModal, setShowVoidModal] = useState(false);
  const [targetVisitToVoid, setTargetVisitToVoid] = useState(null);
  const [voidReasonCategory, setVoidReasonCategory] = useState('Error de cobro / método de pago');
  const [voidCustomReason, setVoidCustomReason] = useState('');
  const [voidUser, setVoidUser] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('salon_pro_user') || localStorage.getItem('user') || '{}');
      return saved?.nombre || saved?.name || saved?.username || '';
    } catch (e) {
      return '';
    }
  });
  const [isSubmittingVoid, setIsSubmittingVoid] = useState(false);
  const [expandedVisitId, setExpandedVisitId] = useState(null);

  const handleOpenVoidModal = (visit) => {
    setTargetVisitToVoid(visit);
    setVoidReasonCategory('Error de cobro / método de pago');
    setVoidCustomReason('');
    setVoidUser(getLoggedUserName());
    setShowVoidModal(true);
  };

  useEffect(() => {
    if (!voidUser) {
      const autoUser = getLoggedUserName();
      if (autoUser) {
        setVoidUser(autoUser);
      }
    }
  }, [currentUser, activeRegister]);

  const [paymentMethod, setPaymentMethod] = useState('Efectivo');
  const [montoRecibido, setMontoRecibido] = useState('');
  const [selectedEmployeeForConsumption, setSelectedEmployeeForConsumption] = useState('');
  const [consumePlanWash, setConsumePlanWash] = useState(true);

  // Global Discount States
  const [globalDiscountType, setGlobalDiscountType] = useState('percentage');
  const [globalDiscountValue, setGlobalDiscountValue] = useState('0.00');
  const [isDiscountOpen, setIsDiscountOpen] = useState(true);

  // Client Profile Modals (Plan Details & Recommendations)
  const [showPlanDetailsModal, setShowPlanDetailsModal] = useState(false);
  const [showRecommendationsModal, setShowRecommendationsModal] = useState(false);

  // General / Guest Client Custom Naming States
  const [quickGeneralName, setQuickGeneralName] = useState('');
  const [isEditingGeneralName, setIsEditingGeneralName] = useState(false);
  const [tempGeneralName, setTempGeneralName] = useState('');

  const handleSaveGeneralName = () => {
    setQuickGeneralName(tempGeneralName.trim());
    setIsEditingGeneralName(false);
  };

  const getLastVisitText = () => {
    if (clientVisitsHistory && clientVisitsHistory.length > 0) {
      const last = clientVisitsHistory[0];
      const vDate = last.visited_at || last.created_at || last.fecha;
      if (vDate) {
        const visitDateObj = new Date(vDate);
        if (!isNaN(visitDateObj.getTime())) {
          const now = new Date();
          now.setHours(0, 0, 0, 0);
          const vDateOnly = new Date(visitDateObj);
          vDateOnly.setHours(0, 0, 0, 0);

          const diffDays = Math.round((now - vDateOnly) / (1000 * 60 * 60 * 24));
          if (diffDays === 0) return 'Última visita hoy';
          if (diffDays === 1) return 'Última visita ayer';
          if (diffDays > 1 && diffDays <= 30) return `Última visita hace ${diffDays} días`;
          return `Última visita: ${visitDateObj.toLocaleDateString('es-DO', { day: '2-digit', month: 'short', year: 'numeric' })}`;
        }
      }
    }
    return 'Primera visita (Sin historial)';
  };

  const getRenewalDateText = () => {
    if (activePlans && activePlans.length > 0) {
      const plan = activePlans[0];
      if (plan?.next_billing_date) {
        return new Date(plan.next_billing_date).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' });
      }
      if (plan?.end_date) return plan.end_date;
      return 'En ciclo activo';
    }
    const cancelledContract = (clientContracts || []).find(c => c.status === 'Cancelled' || c.status === 'Cancelado');
    if (clientFound?.status === 'Cancelled' || clientFound?.status === 'Cancelado' || cancelledContract) {
      const cDate = cancelledContract?.next_billing_date || cancelledContract?.last_billed_date || cancelledContract?.signed_at;
      return cDate
        ? `Cancelada el ${new Date(cDate).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' })}`
        : 'Suscripción Cancelada';
    }
    return 'Sin suscripción activa';
  };

  const getBenefitsDetails = () => {
    if (!activePlans || activePlans.length === 0) {
      return {
        totalBenefitsAvailable: 0,
        regularWashesCount: 0,
        extraBenefitsCount: 0,
        totalAllowedWashes: 4,
        baseUsed: 0,
        promoUsed: 0,
        isPromoActive: false
      };
    }

    const plan = activePlans[0];
    const contract = (clientContracts || []).find(c => c.status === 'Active' || c.status === 'Activo' || c.status === 'Pending_Retry') || clientContracts?.[0];

    // Source of visits: prefer clientVisitsHistory if populated, fallback to plan.pastVisits
    const visitsSource = (Array.isArray(clientVisitsHistory) && clientVisitsHistory.length > 0)
      ? clientVisitsHistory
      : (Array.isArray(plan?.pastVisits) && plan.pastVisits.length > 0 ? plan.pastVisits : []);

    const parseDate = (d) => {
      if (!d) return 0;
      if (d instanceof Date) return d.getTime();
      const dateStr = String(d).endsWith('Z') ? String(d) : String(d).replace(' ', 'T') + 'Z';
      const time = new Date(dateStr).getTime();
      return isNaN(time) ? new Date(d).getTime() : time;
    };

    const lastBillingTime = parseDate(contract?.last_billed_date || plan?.last_billed_date || contract?.created_at || contract?.signed_at);
    const threshold = lastBillingTime > 0 ? lastBillingTime - 60000 : 0;
    const cycleVisits = visitsSource.filter(v => parseDate(v.visited_at) >= threshold);

    const usageMap = {};
    let totalCycleWashesUsed = 0;
    let totalCyclePromoUsed = 0;

    cycleVisits.forEach(v => {
      let sList = v.servicios || [];
      if (typeof sList === 'string') {
        try { sList = JSON.parse(sList); } catch { sList = sList.split(',').map(x => x.trim()); }
      }
      let visitWashCount = 0;
      let visitPromoCount = 0;

      if (Array.isArray(sList) && sList.length > 0) {
        sList.forEach(s => {
          if (typeof s === 'string') {
            const cleanS = s.trim();
            usageMap[cleanS] = (usageMap[cleanS] || 0) + 1;
            const noNum = cleanS.replace(/^\d+\s*/, '').trim();
            if (noNum && noNum !== cleanS) {
              usageMap[noNum] = (usageMap[noNum] || 0) + 1;
            }
            if (cleanS.toLowerCase().includes('lavado')) {
              visitWashCount++;
            }
            if (cleanS.toLowerCase().includes('tratamiento') || cleanS.toLowerCase().includes('promo') || cleanS.toLowerCase().includes('extra')) {
              visitPromoCount++;
            }
          }
        });
      }
      try {
        if (v.items_detail) {
          const parsed = typeof v.items_detail === 'string' ? JSON.parse(v.items_detail) : v.items_detail;
          if (Array.isArray(parsed)) {
            parsed.forEach(i => {
              const iName = (i.nombre || i.servicio || '').toLowerCase();
              const qty = Number(i.cantidad) || 1;
              if (i.isPlanWash || iName.includes('plan beauty') || iName.includes('lavado')) {
                usageMap['Lavados y Secados'] = (usageMap['Lavados y Secados'] || 0) + qty;
                usageMap['Lavado y Secado'] = (usageMap['Lavado y Secado'] || 0) + qty;
                if (visitWashCount === 0) visitWashCount += qty;
              }
              if (iName.includes('promo') || iName.includes('tratamiento')) {
                if (visitPromoCount === 0) visitPromoCount += qty;
              }
            });
          }
        }
      } catch (e) { }

      totalCycleWashesUsed += visitWashCount;
      totalCyclePromoUsed += visitPromoCount;
    });

    const peel = (data) => {
      let current = data;
      let limit = 0;
      while (typeof current === 'string' && limit < 5) {
        try {
          const p = JSON.parse(current);
          if (p === current) break;
          current = p;
          limit++;
        } catch { break; }
      }
      return current;
    };

    const signedAt = new Date(contract?.created_at || contract?.signed_at || plan?.created_at || new Date());
    const promoDuration = Number(contract?.contract_promo_duration ?? plan?.contract_promo_duration ?? 0);
    const promoExpiry = new Date(signedAt);
    promoExpiry.setMonth(promoExpiry.getMonth() + promoDuration);
    const isPromoActive = promoDuration > 0 && new Date() < promoExpiry;

    const baseSnapshot = peel(contract?.contract_services) || plan.baseServices || plan.services || [];
    const promoSnapshot = peel(contract?.contract_promo_services) || plan.promoServices || [];
    const baseArray = Array.isArray(baseSnapshot) ? baseSnapshot : [];
    const promoArray = Array.isArray(promoSnapshot) ? promoSnapshot : [];

    let totalAllowedWashes = 4;
    const baseWashEntry = baseArray.find(s => typeof s === 'string' && s.toLowerCase().includes('lavado')) || '4 Lavados y Secados';
    if (baseWashEntry) {
      const match = String(baseWashEntry).match(/^(\d+)\s*(.*)$/);
      if (match) {
        totalAllowedWashes = parseInt(match[1], 10) || 4;
      }
    }

    const baseUsed = Math.min(totalAllowedWashes, totalCycleWashesUsed);

    // Current ticket in-cart plan wash count (if user already added it to lineItems)
    const currentTicketPlanWashCount = (lineItems || []).filter(i => i.isPlanWash || (i.nombre && i.nombre.includes('Plan Beauty'))).length;
    const remainingBaseWashes = Math.max(0, totalAllowedWashes - baseUsed - currentTicketPlanWashCount);

    let totalPromoAllowed = 0;
    let promoUsed = 0;
    if (isPromoActive && promoArray.length > 0) {
      promoArray.forEach(pService => {
        if (typeof pService === 'string') {
          let pQuota = 1;
          let pBaseName = pService;
          const pMatch = pService.match(/^(\d+)\s*(.*)$/);
          if (pMatch) {
            pQuota = parseInt(pMatch[1], 10) || 1;
            pBaseName = pMatch[2];
          }
          totalPromoAllowed += pQuota;
          const pCount = usageMap[pService] || usageMap[pBaseName] || usageMap[(pBaseName || '').trim()] || 0;
          promoUsed += pCount;
        }
      });
    }

    // Lifetime check for welcome promo gifts (Opción A: Lavado extra, Opción B: Tratamiento profundo)
    const contractStartTime = parseDate(contract?.signed_at || contract?.created_at);
    const allContractVisits = contractStartTime > 0
      ? visitsSource.filter(v => parseDate(v.visited_at) >= (contractStartTime - 60000))
      : visitsSource;

    let lifetimePromoUsed = 0;
    allContractVisits.forEach(v => {
      let visitPromoCount = 0;
      let sList = v.servicios || [];
      if (typeof sList === 'string') {
        try { sList = JSON.parse(sList); } catch { sList = sList.split(',').map(x => x.trim()); }
      }
      if (Array.isArray(sList) && sList.length > 0) {
        sList.forEach(s => {
          if (typeof s === 'string' && (s.toLowerCase().includes('promo') || s.toLowerCase().includes('regalo'))) {
            visitPromoCount++;
          }
        });
      }
      try {
        if (v.items_detail) {
          const parsed = typeof v.items_detail === 'string' ? JSON.parse(v.items_detail) : v.items_detail;
          if (Array.isArray(parsed)) {
            parsed.forEach(i => {
              const iName = (i.nombre || i.servicio || '').toLowerCase();
              if (i.isPromoGift || iName.includes('regalo membresía') || iName.includes('membresía promo') || (i.service_id && String(i.service_id).includes('promo'))) {
                visitPromoCount += (Number(i.cantidad) || 1);
              }
            });
          }
        }
      } catch (_) { }
      lifetimePromoUsed += visitPromoCount;
    });

    // In-cart promo gifts in current lineItems
    const inCartPromoCount = (lineItems || []).filter(i => i.isPromoGift || (i.nombre && i.nombre.includes('Regalo Membresía'))).length;

    // Excess washes beyond base quota also consume promo wash
    const excessWashes = Math.max(0, totalCycleWashesUsed - totalAllowedWashes);
    promoUsed = Math.max(promoUsed, totalCyclePromoUsed, lifetimePromoUsed, excessWashes);

    const remainingPromoServices = Math.max(0, totalPromoAllowed - promoUsed - inCartPromoCount);
    const totalBenefitsAvailable = isPendingPayment ? 0 : (remainingBaseWashes + remainingPromoServices);

    if (isPendingPayment) {
      return {
        totalBenefitsAvailable: 0,
        regularWashesCount: 0,
        extraBenefitsCount: 0,
        totalAllowedWashes,
        baseUsed,
        promoUsed,
        isPromoActive
      };
    }

    return {
      totalBenefitsAvailable,
      regularWashesCount: remainingBaseWashes,
      extraBenefitsCount: remainingPromoServices,
      totalAllowedWashes,
      baseUsed,
      promoUsed,
      isPromoActive
    };
  };

  const getRegularWashesCount = () => {
    return getBenefitsDetails().regularWashesCount;
  };

  const getExtraBenefitsCount = () => {
    return getBenefitsDetails().extraBenefitsCount;
  };

  const getBenefitsCount = () => {
    return getBenefitsDetails().totalBenefitsAvailable;
  };

  const getTotalBenefitsCount = () => {
    return getBenefitsDetails().totalAllowedWashes;
  };

  const getClientAvatar = (client) => {
    if (client?.avatar) return client.avatar;
    if (client?.selfie_photo) return client.selfie_photo;
    if (client?.foto) return client.foto;
    if (client?.photo_url) return client.photo_url;
    if (client?.profile_photo) return client.profile_photo;

    // Check if current client or selected ticket matches an employee
    const rawEmpId = String(selectedTicket?.client_id || '').replace('EMP-', '') || String(client?.id || '').replace('EMP-', '');
    const clientName = client?.nombre || client?.name || selectedTicket?.client_name || '';
    const empObj = employees.find(e =>
      (rawEmpId && String(e.id) === String(rawEmpId)) ||
      (clientName && (e.nombre?.toLowerCase().trim() === clientName.toLowerCase().trim() || e.name?.toLowerCase().trim() === clientName.toLowerCase().trim()))
    );
    if (empObj) {
      const empPhoto = empObj.profile_photo || empObj.foto || empObj.photo_url || empObj.avatar || empObj.selfie_photo;
      if (empPhoto) return empPhoto;
    }

    const cPhoto = (clientContracts || []).find(c => c.selfie_photo || c.foto || c.photo_url);
    if (cPhoto) return cPhoto.selfie_photo || cPhoto.foto || cPhoto.photo_url;
    return 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80';
  };

  // Dynamic Applied Payments State (Multi-Tender)
  const [appliedPayments, setAppliedPayments] = useState([]);
  const [giftCardCode, setGiftCardCode] = useState('');
  const [giftCardInfo, setGiftCardInfo] = useState(null);
  const [giftCardLoading, setGiftCardLoading] = useState(false);
  const [giftCardError, setGiftCardError] = useState('');

  // OTP State
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);

  // Client Visits History State
  const [clientVisitsHistory, setClientVisitsHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadClientVisitsHistory = async (clientIdOrName) => {
    if (!clientIdOrName) return;
    setLoadingHistory(true);
    try {
      const visits = await dataService.getVisitsByClient(clientIdOrName);
      setClientVisitsHistory(Array.isArray(visits) ? visits : []);
    } catch (err) {
      console.error('Error loading client visits history:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  // Load Pending Tickets, Employees, Cash Register, Top Services and Clients on Mount
  useEffect(() => {
    fetchPendingTickets();
    fetchEmployees();
    fetchActiveRegister();
    fetchClients();
    fetchTopServices();
    fetchSequenceAvailability();
    fetchActiveTicketMode();
  }, [salonId]);

  const fetchTopServices = async () => {
    setServicesLoading(true);
    setServicesError(null);
    try {
      const [servs, top] = await Promise.all([
        dataService.getServices(false, salonId),
        dataService.getTopServices(salonId, 20).catch(() => [])
      ]);

      const activeCatalog = (Array.isArray(servs) ? servs : []).filter(s =>
        s && (s.activo === 1 || s.activo === true || s.is_active !== false) && s.deleted_at == null
      );
      setAvailableServices(activeCatalog);

      const activeTop = (Array.isArray(top) ? top : []).filter(t =>
        t && (t.activo === 1 || t.activo === true || t.is_active !== false) &&
        activeCatalog.some(s => Number(s.id) === Number(t.id))
      );

      setQuickAccessServices(activeTop.length > 0 ? activeTop : activeCatalog);
    } catch (e) {
      console.error('Error cargando servicios catálogo:', e);
      setServicesError(e.message || 'Error al cargar servicios del catálogo.');
      setAvailableServices([]);
      setQuickAccessServices([]);
    } finally {
      setServicesLoading(false);
    }
  };

  const fetchClients = async () => {
    // Clientes/CRM está incluido en BASE y PRO: la autorización de plan la impone el backend (`clients`).
    // Los beneficios de membresía siguen siendo exclusivos de `hasProPlan` en la UI del ticket.
    if (isSuperAdmin) {
      setAllClients([]);
      return;
    }
    try {
      const data = await dataService.getClients();
      if (Array.isArray(data) && data.length > 0) {
        setAllClients(data);
        return;
      }
    } catch (e) {
      console.warn('dataService.getClients failed, attempting fallback direct fetch...', e);
    }

    try {
      const res = await fetch('/api/clients?limit=100', { credentials: 'include' });
      if (res.ok) {
        const fallbackData = await res.json();
        if (Array.isArray(fallbackData)) {
          setAllClients(fallbackData);
        } else if (Array.isArray(fallbackData?.items)) {
          setAllClients(fallbackData.items);
        }
      }
    } catch (err2) {
      console.error('Error in fetchClients fallback:', err2);
    }
  };

  // Refrescar lista de clientes al abrir el modal de nuevo ticket y buscar en vivo contra /api/clients/search
  useEffect(() => {
    if (showNewTicketModal) {
      fetchClients();
    } else {
      setModalClientSearchResults([]);
      setModalClientSearching(false);
    }
  }, [showNewTicketModal]);

  useEffect(() => {
    if (!showNewTicketModal || ticketType !== 'plan_beauty' || selectedClientForTicket) {
      setModalClientSearchResults([]);
      setModalClientSearching(false);
      return;
    }
    const term = modalClientSearchTerm.trim();
    if (term.length < 2) {
      setModalClientSearchResults([]);
      setModalClientSearching(false);
      return;
    }
    let cancelled = false;
    setModalClientSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/clients/search?q=${encodeURIComponent(term)}&limit=15`, {
          credentials: 'include'
        });
        if (!res.ok) throw new Error('Search failed');
        const data = await res.json();
        const items = Array.isArray(data?.items) ? data.items : (Array.isArray(data) ? data : []);
        if (!cancelled) setModalClientSearchResults(items);
      } catch {
        if (!cancelled) setModalClientSearchResults([]);
      } finally {
        if (!cancelled) setModalClientSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showNewTicketModal, ticketType, modalClientSearchTerm, selectedClientForTicket]);

  const fetchPendingTickets = async () => {
    try {
      const tickets = await dataService.getPendingVisits(salonId);
      const list = Array.isArray(tickets) ? tickets : [];
      setPendingTickets(list);
    } catch (e) {
      console.error('Error cargando tickets pendientes:', e);
    }
  };

  // Debounced auto-save draft for active ticket
  useEffect(() => {
    if (!selectedTicket?.id) return;
    const timer = setTimeout(async () => {
      try {
        const currentTotal = calculateTotal();
        const draftPayload = {
          draft_data: { lineItems, selectedPlanId },
          items_detail: lineItems,
          total: currentTotal,
          servicios: lineItems.map(i => i.nombre),
          empleado_peluquera: lineItems[0]?.empleado || 'N/A'
        };
        await dataService.saveDraftTicket(selectedTicket.id, draftPayload);
      } catch (e) {
        console.warn('Auto-save draft error:', e);
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [lineItems, selectedPlanId, selectedTicket?.id]);

  const fetchEmployees = async () => {
    try {
      const data = await dataService.getEmployees();
      setEmployees(data);
    } catch (e) {
      console.error('Error cargando empleados:', e);
    }
  };

  const fetchActiveRegister = async () => {
    try {
      const reg = await dataService.getActiveCashRegister(salonId);
      setActiveRegister(reg);
      if (reg?.id) {
        await fetchRegisterMovements(reg.id);
      }
      if (window.location.search.includes('action=caja')) {
        if (reg) {
          setShowRegisterDetailsModal(true);
        } else {
          setShowRegisterOpenModal(true);
        }
      }
    } catch (e) {
      console.error('Error cargando caja activa:', e);
    }
  };

  const handleCreateNewTicket = async (e) => {
    e.preventDefault();
    if (loading) return;
    if (!activeRegister) {
      alert('🔒 DEBE ABRIR LA CAJA DE JORNADA PRIMERO\n\nNo se pueden generar nuevos tickets de servicio si no existe una caja abierta para el turno actual.');
      setShowNewTicketModal(false);
      setShowRegisterOpenModal(true);
      return;
    }

    let finalName = '';
    let clientId = 'INVITADO';
    let cedula = '';

    if (ticketType === 'general') {
      finalName = newTicketClientName.trim() || 'Cliente General';
      clientId = 'INVITADO';
    } else if (ticketType === 'plan_beauty') {
      finalName = selectedClientForTicket ? (selectedClientForTicket.nombre || selectedClientForTicket.name) : modalClientSearchTerm.trim();
      clientId = selectedClientForTicket ? selectedClientForTicket.id : 'INVITADO';
      cedula = selectedClientForTicket ? selectedClientForTicket.cedula : newTicketCedula;
    } else if (ticketType === 'empleado') {
      finalName = selectedEmployeeForTicket ? (selectedEmployeeForTicket.nombre || selectedEmployeeForTicket.name) : 'Empleado';
      clientId = selectedEmployeeForTicket ? `EMP-${selectedEmployeeForTicket.id}` : 'EMPLEADO';
    }

    if (!finalName) {
      alert('Por favor especifique el nombre para generar el ticket.');
      return;
    }

    setLoading(true);
    try {
      if (ticketType === 'plan_beauty' && !selectedClientForTicket && cedula) {
        const found = await dataService.findClientByCedula(cedula);
        if (found) clientId = found.id;
      }

      const res = await dataService.createPendingTicket({
        clientId,
        clientName: finalName,
        servicios: [],
        empleadoPeluquera: 'Sin asignar',
        salon_id: salonId,
        draft_data: {
          isEmployeeTicket: ticketType === 'empleado',
          employeeId: selectedEmployeeForTicket?.id || '',
          employeeName: finalName
        }
      });

      setShowNewTicketModal(false);
      setNewTicketClientName('');
      setNewTicketCedula('');
      setClientSearchTerm('');
      setModalClientSearchTerm('');
      const currentMembership = ticketClientMembership;
      setSelectedClientForTicket(null);
      setTicketClientMembership(null);
      setSelectedEmployeeForTicket(null);
      await fetchPendingTickets();

      // Detect if client has active Membresía or Birthday
      const isClientBday = checkClientBirthday(selectedClientForTicket);
      let isPlanActive = Boolean(hasProPlan && currentMembership?.hasContract && (currentMembership?.status === 'Active' || currentMembership?.status === 'Activo'));
      let washesAvailable = currentMembership?.washesAvailable !== undefined
        ? String(currentMembership.washesAvailable)
        : '____';
      if (hasProPlan && selectedClientForTicket?.id && washesAvailable === '____') {
        try {
          const contracts = await dataService.getContractByClient(selectedClientForTicket.id);
          const activeC = (Array.isArray(contracts) ? contracts : []).filter(c => c.status === 'Active' || c.status === 'Activo');
          if (activeC.length > 0) {
            isPlanActive = true;
            const pastV = await dataService.getVisitsByClient(selectedClientForTicket.id).catch(() => []) || [];
            const lastB = activeC[0].last_billed_date ? new Date(activeC[0].last_billed_date).getTime() - 60000 : 0;
            const cycleV = pastV.filter(v => new Date(v.visited_at).getTime() >= lastB);
            let usedW = 0;
            cycleV.forEach(v => {
              let sList = v.servicios || [];
              if (typeof sList === 'string') {
                try { sList = JSON.parse(sList); } catch { sList = sList.split(',').map(x => x.trim()); }
              }
              if (Array.isArray(sList) && sList.some(s => typeof s === 'string' && s.toLowerCase().includes('lavado'))) {
                usedW++;
              }
            });
            washesAvailable = String(Math.max(0, 4 - usedW));
          }
        } catch (e) { }
      }

      // Trigger Physical Ticket Print Layout (solo tras persistencia confirmada en backend)
      const persistedTicketNumber = res.ticket_number || res.ticketNumber;
      const activeBranchName = salonsList.find((s) => String(s.id) === String(salonId))?.name || 'Sucursal Principal';
      setPrintableTicketData({
        ticketNumber: persistedTicketNumber,
        salonName: res.salonName || res.salon_name || activeBranchName,
        clientName: finalName,
        receptionistName: currentUser?.nombre || currentUser?.name || 'Staff Recepción',
        isPlanBeauty: isPlanActive,
        planWashesAvailable: washesAvailable,
        isBirthday: isClientBday,
        dateFormatted: new Date().toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        timeFormatted: new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: true }),
        createdAt: new Date().toLocaleDateString('es-DO') + ' ' + new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: true })
      });
      setShowPrintModal(true);
      setTimeout(() => {
        try { window.print(); } catch (e) { }
      }, 350);

      // Ticket created successfully and sent to pending list (No auto-selection)
      await fetchPendingTickets();
    } catch (err) {
      alert('Error creando ticket: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDiscardTicket = async (e, ticketId) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!window.confirm('¿Seguro que deseas descartar este ticket pendiente?')) return;
    setLoading(true);
    try {
      await dataService.deletePendingTicket(ticketId);
      if (selectedTicket?.id === ticketId) {
        setSelectedTicket(null);
        setLineItems([]);
        setClientFound(null);
        setMontoRecibido('');
        setGlobalDiscountValue('');
      }
      await fetchPendingTickets();
    } catch (err) {
      alert('Error descartando ticket: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDiscardAllTickets = async () => {
    if (!window.confirm('⚠️ ¿Seguro que deseas eliminar TODOS los tickets pendientes de atención? Esta acción vaciará la lista por completo.')) return;
    setLoading(true);
    try {
      await dataService.clearAllPendingTickets(salonId || 'all');
      setSelectedTicket(null);
      setLineItems([]);
      setClientFound(null);
      setMontoRecibido('');
      setGlobalDiscountValue('');
      await fetchPendingTickets();
    } catch (err) {
      alert('Error eliminando todos los tickets: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  const resetPosToBlankState = () => {
    pendingDirectTicketIdRef.current = null;
    setSelectedTicket(null);
    setLineItems([]);
    setAppliedPayments([]);
    setMontoRecibido('');
    setGlobalDiscountValue('');
    setClientFound(null);
    setClientContracts([]);
    setActivePlans([]);
    setClientVisitsHistory([]);
    setClientSearchTerm('');
    setIsEditingGeneralName(false);
    setIsTicketExpanded(false);
    setEmployeeDiscountApplied(false);
    setSelectedEmployeeForConsumption(null);
    setConsumePlanWash(false);
    setIsAdminAuthorized(false);
    setPendingDiscountItem(null);
    setAdminPin('');
    setAdminOtpCode('');
    setSecurityEmailInfo(null);
    lastAuthorizedAdminPinRef.current = '';
    setIsCreditoFiscal(false);
    setSelectedComprobanteType(resolveDefaultConsumoType(sequenceAvailability));
    setClientRncInput('');
    setClientRazonSocialInput('');
  };

  const handleStartBlankTicket = () => {
    resetPosToBlankState();
  };

  // Direct Client Selection from Search
  const handleSelectClient = async (client) => {
    setClientFound(client);
    setClientSearchTerm('');
    setEmployeeDiscountApplied(false);
    setBirthdayDiscountActive(false);
    if (client.cedula) {
      setClientRncInput(client.cedula);
    }
    if (client.nombre || client.name) {
      setClientRazonSocialInput(client.nombre || client.name);
    }
    await loadClientPlanData(client.id, client.nombre || client.name, null, client);
    await loadClientVisitsHistory(client.id || client.cedula || client.nombre || client.name);

    // Check birthday discount (7-day window)
    const isBday = checkClientBirthday(client);
    setBirthdayDiscountActive(isBday);
  };

  // Instant Custom General Client Selection
  const handleQuickGeneralClient = (nameToUse) => {
    const finalName = (nameToUse || clientSearchTerm || 'Cliente General').trim();
    setClientFound({
      id: 'INVITADO',
      nombre: finalName || 'Cliente General',
      name: finalName || 'Cliente General',
      es_invitado: true
    });
    setActivePlans([]);
    setClientVisitsHistory([]);
    setClientSearchTerm('');
  };

  // Open Ticket into Billing View & Collapse List
  const handleSelectTicket = async (ticket) => {
    if (!ticket) return;
    setSelectedTicket(ticket);
    setIsTicketExpanded(true);
    setIsCreditoFiscal(false);
    setSelectedComprobanteType(resolveDefaultConsumoType(sequenceAvailability));
    setClientRncInput(ticket.rnc_cliente || ticket.client_cedula || '');
    setClientRazonSocialInput(ticket.rzn_soc_cliente || ticket.client_name || '');

    let draft = {};
    try {
      if (ticket.draft_data) {
        draft = typeof ticket.draft_data === 'string' ? JSON.parse(ticket.draft_data) : ticket.draft_data;
      }
    } catch (e) { }

    let items = [];
    try {
      if (ticket.items_detail) {
        items = typeof ticket.items_detail === 'string' ? JSON.parse(ticket.items_detail) : ticket.items_detail;
      }
    } catch (e) { }

    let rawItems = (Array.isArray(items) && items.length > 0) ? items : (draft.lineItems || []);

    if ((!rawItems || rawItems.length === 0) && ticket.servicios) {
      let rawServicios = [];
      try {
        rawServicios = typeof ticket.servicios === 'string' ? JSON.parse(ticket.servicios) : ticket.servicios;
      } catch (e) { }
      if (Array.isArray(rawServicios)) {
        rawItems = rawServicios
          .filter(s => {
            const sName = typeof s === 'string' ? s : (s.nombre || s.name || s.servicio || '');
            return sName && sName !== 'Ticket en Construcción' && sName !== 'Servicio en preparación';
          })
          .map((s, idx) => {
            const sName = typeof s === 'string' ? s : (s.nombre || s.name || s.servicio || 'Servicio');
            const matchedCatalog = (availableServices || []).find(as => (as.nombre || '').toLowerCase() === sName.toLowerCase());
            const price = typeof s === 'object' && s.precio ? Number(s.precio) : (matchedCatalog?.precio || 500);
            return {
              id: `item-${Date.now()}-${idx}`,
              nombre: sName,
              name: sName,
              servicio: sName,
              precio: price,
              precioBase: price,
              precioAplicado: price,
              cantidad: 1,
              descuento: 0,
              aplica_itbis: matchedCatalog?.aplica_itbis || 0,
              empleado_id: ticket.empleado_peluquera_id || ticket.empleado_peluquera || '',
              empleado_nombre: ticket.empleado_peluquera || ''
            };
          });
      }
    }

    let sanitizedItems = (Array.isArray(rawItems) ? rawItems : [])
      .filter(it => {
        const n = it.nombre || it.name || it.servicio || '';
        return n && n !== 'Ticket en Construcción' && n !== 'Servicio en preparación';
      })
      .map((it, idx) => {
        const p = Number(it.precioAplicado || it.precioBase || it.precio || 0);
        const itemName = it.nombre || it.name || it.servicio || 'Servicio';
        const isProd =
          String(it.item_type || it.tipo_item || '').trim().toUpperCase() === 'PRODUCTO' ||
          Boolean(it.is_product) ||
          Boolean(it.product_id);
        const catalogUuid =
          (it.product_id && isUuidString(String(it.product_id)) ? String(it.product_id).trim() : null) ||
          (it.service_id && isUuidString(String(it.service_id)) ? String(it.service_id).trim() : null) ||
          (it.id && isUuidString(String(it.id)) ? String(it.id).trim() : null) ||
          (() => {
            const found = availableServices.find(
              (s) => (s.nombre || '').trim().toLowerCase() === itemName.trim().toLowerCase()
            );
            return found?.id && isUuidString(String(found.id)) ? String(found.id).trim() : null;
          })();
        return {
          ...it,
          ui_line_id: it.ui_line_id || createUiLineId(),
          id: catalogUuid || undefined,
          service_id: catalogUuid || (it.isPlanWash ? it.service_id : null),
          product_id: isProd ? catalogUuid : undefined,
          nombre: itemName,
          precioBase: Number(it.precioBase !== undefined ? it.precioBase : p),
          precioAplicado: Number(it.precioAplicado !== undefined ? it.precioAplicado : p),
          cantidad: Number(it.cantidad || 1),
          descuento: Number(it.descuento || 0),
          aplica_itbis: it.aplica_itbis === 1 || it.aplica_itbis === true ? 1 : 0,
          empleado_id: it.empleado_id || it.empleado || '',
          empleado_nombre: it.empleado_nombre || it.empleado || ''
        };
      });

    // Automatic Employee / Membresía / Guest Detection (Strict check to prevent ID collision with clients)
    const isEmpTicket = Boolean(
      String(ticket.client_id || '').startsWith('EMP-') ||
      ticket.client_id === 'EMPLEADO' ||
      ticket.ticket_type === 'empleado' ||
      ticket.draft_data?.isEmployeeTicket === true ||
      (typeof ticket.draft_data === 'string' && ticket.draft_data.includes('"isEmployeeTicket":true'))
    );

    if (isEmpTicket) {
      setEmployeeDiscountApplied(true);
      setBirthdayDiscountActive(false);
      const rawEmpId = String(ticket.client_id || '').replace('EMP-', '');
      const matchedEmp = employees.find(e => String(e.id) === rawEmpId || (e.nombre && e.nombre === ticket.client_name));
      const empPhoto = matchedEmp?.profile_photo || matchedEmp?.foto || matchedEmp?.photo_url || matchedEmp?.avatar || matchedEmp?.selfie_photo;
      setClientFound({
        id: ticket.client_id || 'EMPLEADO',
        nombre: matchedEmp?.nombre || ticket.client_name || 'Colaborador',
        name: matchedEmp?.nombre || ticket.client_name || 'Colaborador',
        avatar: empPhoto || null,
        profile_photo: empPhoto || null,
        foto: empPhoto || null,
        is_employee: true,
        tipo: 'Empleado',
        posicion: matchedEmp?.rol || matchedEmp?.posicion || 'Colaborador'
      });
      setActivePlans([]);
      setClientVisitsHistory([]);

      // Auto-apply 20% discount to all services for employee ticket, except Lavado Sencillo which is fixed at $200
      sanitizedItems = sanitizedItems.map(it => {
        if (it.isPlanWash || it.precioBase === 0) return it;
        // Lavado Sencillo: fixed at $200, no 20% discount
        if (isLavadoSencillo(it.nombre)) {
          return {
            ...it,
            precioAplicado: LAVADO_SENCILLO_PRICE,
            descuento: 0,
            descuentoPercent: '0'
          };
        }
        const p = Number(it.precioAplicado !== undefined ? it.precioAplicado : it.precioBase) || 0;
        return {
          ...it,
          descuentoPercent: '20',
          descuento: Number((p * (it.cantidad || 1) * 0.20).toFixed(2))
        };
      });
    } else {
      setEmployeeDiscountApplied(false);
      const isGuest = !ticket.client_id || ticket.client_id === 'INVITADO' || String(ticket.client_id).startsWith('INVITADO');
      let targetClient = null;

      if (!isGuest && ticket.client_id) {
        const match = (allClients || []).find(c => String(c.id) === String(ticket.client_id) || (c.cedula && c.cedula === ticket.client_cedula) || (c.nombre || c.name) === ticket.client_name);
        targetClient = match || { id: ticket.client_id, nombre: ticket.client_name || 'Cliente' };
        setClientFound(targetClient);
        await loadClientPlanData(targetClient.id || ticket.client_id, targetClient.nombre || ticket.client_name, ticket, targetClient);
        await loadClientVisitsHistory(targetClient.id || targetClient.cedula || ticket.client_id || ticket.client_name);
      } else {
        targetClient = { id: 'INVITADO', nombre: ticket.client_name || 'Cliente General', name: ticket.client_name || 'Cliente General', es_invitado: true };
        setClientFound(targetClient);
        setActivePlans([]);
        setClientVisitsHistory([]);
      }

      // Detect birthday discount on selected client
      const isBday = checkClientBirthday(targetClient);
      setBirthdayDiscountActive(isBday);

      // Clean up any stray employee discount previously set by mistake, and apply birthday discount if active
      sanitizedItems = sanitizedItems.map(it => {
        if (it.isPlanWash || it.precioBase === 0) return it;
        const p = Number(it.precioAplicado !== undefined ? it.precioAplicado : it.precioBase) || 0;
        if (it.descuentoPercent === '20') {
          const bdayDesc = isBday ? Number((p * (it.cantidad || 1) * 0.15).toFixed(2)) : 0;
          return {
            ...it,
            descuentoPercent: isBday ? '15' : '0',
            descuento: bdayDesc
          };
        } else if (isBday && (!it.descuento || it.descuento === 0)) {
          const bdayDesc = Number((p * (it.cantidad || 1) * 0.15).toFixed(2));
          return {
            ...it,
            descuentoPercent: '15',
            descuento: bdayDesc
          };
        }
        return it;
      });
    }

    setLineItems(sanitizedItems);
  };

  const loadClientPlanData = async (clientId, clientName, ticketObj = null, customClient = null) => {
    try {
      const clientQueryId = (clientId && clientId !== 'INVITADO' && !String(clientId).startsWith('INVITADO'))
        ? clientId
        : (customClient?.id && customClient.id !== 'INVITADO' ? customClient.id : null);
      const clientQueryCedula = customClient?.cedula || clientFound?.cedula || ticketObj?.client_cedula;
      const clientQueryName = clientName || customClient?.nombre || customClient?.name || clientFound?.nombre || ticketObj?.client_name;

      if (!clientQueryId && !clientQueryCedula && !clientQueryName) {
        setActivePlans([]);
        setClientContracts([]);
        return;
      }

      // Multi-stage contract lookup strictly for registered client ID or Cedula or Name
      let contractsFound = [];
      if (clientQueryId) {
        contractsFound = await dataService.getContractByClient(clientQueryId);
      }
      if ((!contractsFound || contractsFound.length === 0) && clientQueryCedula) {
        contractsFound = await dataService.getContractByClient(String(clientQueryCedula).trim());
      }
      if ((!contractsFound || contractsFound.length === 0) && clientQueryName) {
        contractsFound = await dataService.getContractByClient(clientQueryName);
      }
      if ((!contractsFound || contractsFound.length === 0) && ticketObj?.plan_beauty_id) {
        contractsFound = await dataService.getContractByClient(ticketObj.plan_beauty_id);
      }

      setClientContracts(contractsFound || []);

      // Filter strictly Active contracts (exclude Pending_Payment, Pending_Retry, Past_Due, Suspended)
      const activeContracts = (Array.isArray(contractsFound) ? contractsFound : []).filter(
        c => (c.status === 'Active' || c.status === 'Activo') &&
          c.status !== 'Pending_Retry' &&
          c.status !== 'Pending_Payment' &&
          c.status !== 'Past_Due' &&
          c.status !== 'Suspended' &&
          c.status !== 'Suspendido'
      );

      let pastVisits = [];
      if (clientQueryId) {
        pastVisits = await dataService.getVisitsByClient(clientQueryId).catch(() => []) || [];
      }
      if ((!pastVisits || pastVisits.length === 0) && clientQueryCedula) {
        pastVisits = await dataService.getVisitsByClient(String(clientQueryCedula).trim()).catch(() => []) || [];
      }
      if ((!pastVisits || pastVisits.length === 0) && clientQueryName) {
        pastVisits = await dataService.getVisitsByClient(clientQueryName).catch(() => []) || [];
      }

      // Immediately synchronize clientVisitsHistory in state
      if (pastVisits && pastVisits.length > 0) {
        setClientVisitsHistory(pastVisits);
      }

      const allPlans = await dataService.getPlans().catch(() => []) || [];

      const peel = (data) => {
        let current = data;
        let limit = 0;
        while (typeof current === 'string' && limit < 5) {
          try {
            const p = JSON.parse(current);
            if (p === current) break;
            current = p;
            limit++;
          } catch { break; }
        }
        return current;
      };

      const parseDate = (d) => {
        if (!d) return 0;
        if (d instanceof Date) return d.getTime();
        const dateStr = String(d).endsWith('Z') ? String(d) : String(d).replace(' ', 'T') + 'Z';
        const time = new Date(dateStr).getTime();
        return isNaN(time) ? new Date(d).getTime() : time;
      };

      let planesConContrato = activeContracts.map(contract => {
        const matchedPlan = allPlans.find(p => p.id === contract.plan_id || String(p.id) === String(contract.plan_id));
        const baseSnapshot = peel(contract.contract_services) || matchedPlan?.services || [];
        const promoSnapshot = peel(contract.contract_promo_services) || matchedPlan?.promo_services || [];
        const baseArray = Array.isArray(baseSnapshot) ? baseSnapshot : [];
        const promoArray = Array.isArray(promoSnapshot) ? promoSnapshot : [];

        // Snapshot & Promo Logic
        const signedAt = new Date(contract.created_at || contract.signed_at || contract.start_date || new Date());
        const promoDuration = Number(contract.contract_promo_duration) || 0;
        const promoExpiry = new Date(signedAt);
        promoExpiry.setMonth(promoExpiry.getMonth() + promoDuration);
        const isPromoActive = promoDuration > 0 && new Date() < promoExpiry;

        const allServices = isPromoActive
          ? [...baseArray, ...promoArray]
          : (baseArray.length > 0 ? baseArray : (matchedPlan?.services || []));

        const lastBillingTime = parseDate(contract.last_billed_date || contract.created_at || contract.signed_at);
        const threshold = lastBillingTime > 0 ? lastBillingTime - 60000 : 0;

        // Filter visits in the current billing cycle
        const cycleVisits = pastVisits.filter(v => parseDate(v.visited_at) >= threshold);

        // Build usageMap exactly as ClientProfile and ClientDashboard
        const usageMap = {};
        let totalCycleWashesUsed = 0;
        let totalCyclePromoUsed = 0;

        cycleVisits.forEach(v => {
          let sList = v.servicios || [];
          if (typeof sList === 'string') {
            try { sList = JSON.parse(sList); } catch { sList = sList.split(',').map(x => x.trim()); }
          }
          let visitWashCount = 0;
          let visitPromoCount = 0;

          if (Array.isArray(sList) && sList.length > 0) {
            sList.forEach(s => {
              if (typeof s === 'string') {
                const cleanS = s.trim();
                usageMap[cleanS] = (usageMap[cleanS] || 0) + 1;
                const noNum = cleanS.replace(/^\d+\s*/, '').trim();
                if (noNum && noNum !== cleanS) {
                  usageMap[noNum] = (usageMap[noNum] || 0) + 1;
                }
                if (cleanS.toLowerCase().includes('lavado')) {
                  visitWashCount++;
                }
                if (cleanS.toLowerCase().includes('tratamiento') || cleanS.toLowerCase().includes('promo') || cleanS.toLowerCase().includes('extra')) {
                  visitPromoCount++;
                }
              }
            });
          }
          // Also count items_detail if present
          try {
            if (v.items_detail) {
              const parsed = typeof v.items_detail === 'string' ? JSON.parse(v.items_detail) : v.items_detail;
              if (Array.isArray(parsed)) {
                parsed.forEach(i => {
                  const iName = (i.nombre || i.servicio || '').toLowerCase();
                  const qty = Number(i.cantidad) || 1;
                  if (i.isPlanWash || iName.includes('plan beauty') || iName.includes('lavado')) {
                    usageMap['Lavados y Secados'] = (usageMap['Lavados y Secados'] || 0) + qty;
                    usageMap['Lavado y Secado'] = (usageMap['Lavado y Secado'] || 0) + qty;
                    if (visitWashCount === 0) visitWashCount += qty;
                  }
                  if (iName.includes('promo') || iName.includes('tratamiento')) {
                    if (visitPromoCount === 0) visitPromoCount += qty;
                  }
                });
              }
            }
          } catch (e) { }

          totalCycleWashesUsed += visitWashCount;
          totalCyclePromoUsed += visitPromoCount;
        });

        // Determine base wash quota and used count
        let totalAllowedWashes = 4;
        const baseWashEntry = baseArray.find(s => typeof s === 'string' && s.toLowerCase().includes('lavado')) || '4 Lavados y Secados';
        if (baseWashEntry) {
          const match = String(baseWashEntry).match(/^(\d+)\s*(.*)$/);
          if (match) {
            totalAllowedWashes = parseInt(match[1], 10) || 4;
          }
        }
        const baseUsed = Math.min(totalAllowedWashes, totalCycleWashesUsed);
        const remainingBaseWashes = Math.max(0, totalAllowedWashes - baseUsed);

        // Determine promo / extra treatments quota & used count
        let totalPromoAllowed = 0;
        let promoUsed = 0;
        if (isPromoActive && promoArray.length > 0) {
          promoArray.forEach(pService => {
            if (typeof pService === 'string') {
              let pQuota = 1;
              let pBaseName = pService;
              const pMatch = pService.match(/^(\d+)\s*(.*)$/);
              if (pMatch) {
                pQuota = parseInt(pMatch[1], 10) || 1;
                pBaseName = pMatch[2];
              }
              totalPromoAllowed += pQuota;
              const pCount = usageMap[pService] || usageMap[pBaseName] || usageMap[(pBaseName || '').trim()] || 0;
              promoUsed += pCount;
            }
          });
        }
        const excessWashes = Math.max(0, totalCycleWashesUsed - totalAllowedWashes);
        promoUsed = Math.max(promoUsed, totalCyclePromoUsed, excessWashes);

        const remainingPromoServices = Math.max(0, totalPromoAllowed - promoUsed);
        const totalBenefitsAvailable = remainingBaseWashes + remainingPromoServices;

        const formattedExpiry = contract.next_billing_date
          ? new Date(contract.next_billing_date).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' })
          : (contract.end_date ? new Date(contract.end_date).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : '23 Sep 2026');

        return {
          ...matchedPlan,
          id: contract.plan_id || '1',
          contract_id: contract.id,
          title: contract.planTitle || matchedPlan?.title || 'Membresía',
          services: allServices.length > 0 ? allServices : ['Lavado y Secado', 'Tratamiento Profundo'],
          baseServices: baseArray,
          promoServices: promoArray,
          pastVisits,
          cycleVisitsCount: baseUsed,
          used_washes: baseUsed,
          total_washes: totalAllowedWashes,
          remaining_base_washes: remainingBaseWashes,
          remaining_washes: remainingBaseWashes,
          total_promo_allowed: totalPromoAllowed,
          promo_used: promoUsed,
          remaining_promo_services: remainingPromoServices,
          total_benefits_available: totalBenefitsAvailable,
          end_date: formattedExpiry,
          next_billing_date: contract.next_billing_date,
          isPromoActive
        };
      });

      // If no active contracts were found, check if ticket specifies a plan
      if (planesConContrato.length === 0 && ticketObj?.plan_beauty_id) {
        planesConContrato = [{
          id: ticketObj.plan_beauty_id,
          title: 'Membresía',
          services: ['Lavado y Secado', 'Tratamiento Profundo'],
          used_washes: 0,
          total_washes: 4,
          remaining_base_washes: 4,
          remaining_washes: 4,
          total_promo_allowed: 1,
          promo_used: 0,
          remaining_promo_services: 1,
          total_benefits_available: 5,
          end_date: '23 Sep 2026',
          isPromoActive: true
        }];
      }

      setActivePlans(planesConContrato);

      // Set Selfie Photo from Contract as Client Profile Avatar if available (from any contract)
      const contractWithPhoto = (contractsFound || []).find(c => c.selfie_photo || c.foto || c.photo_url);
      if (contractWithPhoto && (contractWithPhoto.selfie_photo || contractWithPhoto.foto || contractWithPhoto.photo_url)) {
        const photo = contractWithPhoto.selfie_photo || contractWithPhoto.foto || contractWithPhoto.photo_url;
        setClientFound(prev => (prev ? {
          ...prev,
          avatar: photo,
          selfie_photo: photo
        } : prev));
      }

      if (planesConContrato.length > 0) {
        setSelectedPlanId(planesConContrato[0].id.toString());
      } else {
        setSelectedPlanId('none');
      }
    } catch (err) {
      console.error('Error in loadClientPlanData:', err);
      setActivePlans([]);
      setSelectedPlanId('none');
    }
  };

  // Smart dynamic recommendations based on client's real past consumption history
  const getSmartRecommendations = (customClient = null, customHistory = null) => {
    const activeClient = customClient || clientFound || selectedTicket;
    const historyToUse = customHistory || (customClient && customClient !== clientFound ? [] : clientVisitsHistory);

    // 1. Gather services from actual past visits
    const pastServicesMap = new Map();
    if (Array.isArray(historyToUse)) {
      historyToUse.forEach(v => {
        let items = [];
        try {
          if (v.items_detail) {
            items = typeof v.items_detail === 'string' ? JSON.parse(v.items_detail) : v.items_detail;
          } else if (v.servicios) {
            const raw = typeof v.servicios === 'string' ? JSON.parse(v.servicios) : v.servicios;
            if (Array.isArray(raw)) items = raw.map(s => (typeof s === 'string' ? { nombre: s, precio: 600 } : s));
          }
        } catch (e) { }

        if (Array.isArray(items)) {
          items.forEach(it => {
            const sName = it.nombre || it.servicio || it.name;
            if (!sName || sName.toLowerCase().includes('plan beauty') || sName.toLowerCase().includes('lavado')) return;
            if (!pastServicesMap.has(sName)) {
              pastServicesMap.set(sName, {
                nombre: sName,
                precio: it.precioAplicado || it.precio || it.precioBase || 600,
                lastSeen: v.visited_at,
                count: 1
              });
            } else {
              const prev = pastServicesMap.get(sName);
              prev.count += 1;
            }
          });
        }
      });
    }

    const recommendations = [];
    pastServicesMap.forEach((val, key) => {
      let timeLabel = 'Servicio habitual';
      if (val.lastSeen) {
        const days = Math.max(1, Math.round((Date.now() - new Date(val.lastSeen).getTime()) / (1000 * 60 * 60 * 24)));
        if (days <= 7) timeLabel = 'Hace 1 sem';
        else if (days <= 30) timeLabel = `Hace ${Math.round(days / 7)} sem`;
        else timeLabel = `Hace ${Math.round(days / 30)} meses`;
      }
      recommendations.push({
        id: `rec-${key}`,
        nombre: val.nombre,
        precio: val.precio,
        tiempo: timeLabel,
        isFromHistory: true
      });
    });

    // 2. If client has fewer than 3 past unique services, complement with top catalog services
    if (recommendations.length < 3 && Array.isArray(availableServices) && availableServices.length > 0) {
      const topDefaults = availableServices.filter(s =>
        s && s.nombre && !s.nombre.toLowerCase().includes('lavado') && !recommendations.some(r => r.nombre.toLowerCase() === s.nombre.toLowerCase())
      );
      topDefaults.slice(0, 3 - recommendations.length).forEach(s => {
        recommendations.push({
          id: `top-${s.id || s.nombre}`,
          nombre: s.nombre,
          precio: s.precio || s.precioBase || 600,
          tiempo: 'Sugerido',
          isFromHistory: false
        });
      });
    }

    return recommendations.slice(0, 3);
  };

  // Auto-Save Draft on "Volver Atrás"
  const handleVolverAtras = async () => {
    if (!selectedTicket) {
      setIsTicketExpanded(false);
      return;
    }

    setLoading(true);
    try {
      const currentTotal = calculateTotal();
      const draftPayload = {
        draft_data: { lineItems, selectedPlanId },
        items_detail: lineItems,
        total: currentTotal,
        servicios: lineItems.map(i => i.nombre),
        empleado_peluquera: lineItems[0]?.empleado || 'N/A'
      };

      await dataService.saveDraftTicket(selectedTicket.id, draftPayload);
      await fetchPendingTickets();
    } catch (e) {
      console.error('Error guardando borrador:', e);
    } finally {
      setLoading(false);
      setIsTicketExpanded(false); // Re-expand ticket queue
      setSelectedTicket(null);
    }
  };

  // Automatically Create/Assign Ticket on Client Selection from Search
  const handleSelectClientAndInitTicket = async (clientObj) => {
    setClientFound(clientObj);
    await loadClientPlanData(clientObj.id, clientObj.nombre || clientObj.name);
    setClientSearchTerm('');

    try {
      const res = await dataService.createPendingTicket({
        clientId: clientObj.id,
        clientName: clientObj.nombre || clientObj.name,
        servicios: ['Servicio en preparación'],
        empleadoPeluquera: 'Sin asignar',
        salon_id: salonId
      });

      const activeBranchName = salonsList.find((s) => String(s.id) === String(salonId))?.name || 'Sucursal Principal';
      const newTicketObj = {
        id: res.id,
        ticket_number: res.ticketNumber || `#${Math.floor(100000 + Math.random() * 900000)}`,
        salon_name: res.salonName || res.salon_name || activeBranchName,
        client_id: clientObj.id,
        client_name: clientObj.nombre || clientObj.name,
        visited_at: new Date().toISOString(),
        servicios: [],
        status: 'En Edición'
      };

      const isClientBday = checkClientBirthday(clientObj);
      let isPlanActive = false;
      let washesAvailable = '____';
      if (clientObj?.id) {
        try {
          const contracts = await dataService.getContractByClient(clientObj.id);
          const activeC = (Array.isArray(contracts) ? contracts : []).filter(c => c.status === 'Active' || c.status === 'Activo');
          if (activeC.length > 0) {
            isPlanActive = true;
            const pastV = await dataService.getVisitsByClient(clientObj.id).catch(() => []) || [];
            const lastB = activeC[0].last_billed_date ? new Date(activeC[0].last_billed_date).getTime() - 60000 : 0;
            const cycleV = pastV.filter(v => new Date(v.visited_at).getTime() >= lastB);
            let usedW = 0;
            cycleV.forEach(v => {
              let sList = v.servicios || [];
              if (typeof sList === 'string') {
                try { sList = JSON.parse(sList); } catch { sList = sList.split(',').map(x => x.trim()); }
              }
              if (Array.isArray(sList) && sList.some(s => typeof s === 'string' && s.toLowerCase().includes('lavado'))) {
                usedW++;
              }
            });
            washesAvailable = String(Math.max(0, 4 - usedW));
          }
        } catch (e) { }
      }

      setPrintableTicketData({
        ticketNumber: res.ticketNumber || `#${Math.floor(100000 + Math.random() * 900000)}`,
        salonName: res.salonName || res.salon_name || activeBranchName,
        clientName: clientObj.nombre || clientObj.name,
        receptionistName: currentUser?.nombre || currentUser?.name || 'Staff Recepción',
        isPlanBeauty: isPlanActive,
        planWashesAvailable: washesAvailable,
        isBirthday: isClientBday,
        dateFormatted: new Date().toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        timeFormatted: new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: true }),
        createdAt: new Date().toLocaleDateString('es-DO') + ' ' + new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: true })
      });
      setShowPrintModal(true);
    } catch (err) {
      console.error('Error creating ticket on client select:', err);
    }
  };

  // Handle Facturar Plan Service with OTP Security
  const handleStartFacturarPlanService = async (serviceObj) => {
    if (!clientFound) {
      alert('Por favor seleccione un cliente primero.');
      return;
    }
    setPendingPlanService(serviceObj);
    setOtpCodeInput('');
    setAdminCodeBypass(false);
    setAdminBypassPin('');
    setOtpSentEmail('');
    setShowOtpVerificationModal(true);
    setOtpSending(true);

    try {
      const cId = clientFound?.id || selectedTicket?.client_id;
      const cEmail = clientFound?.email || selectedTicket?.client_email;
      const res = await dataService.generateOTP(cId, cEmail);
      if (res?.email) setOtpSentEmail(res.email);
      if (res?.code) setAdminOtpCode(res.code);
      if (res && res.error) {
        console.warn('Error sending OTP:', res.error);
      }
    } catch (err) {
      console.error('Error generating OTP for client:', err);
    } finally {
      setOtpSending(false);
    }
  };

  const handleResendOtpCode = async () => {
    const cId = clientFound?.id || selectedTicket?.client_id;
    const cEmail = clientFound?.email || selectedTicket?.client_email;
    setOtpSending(true);
    try {
      const res = await dataService.generateOTP(cId, cEmail);
      if (res && res.error) {
        alert('Error al reenviar código: ' + res.error);
      } else {
        setOtpCodeInput('');
        if (res?.email) setOtpSentEmail(res.email);
        if (res?.code) setAdminOtpCode(res.code);
        const targetEmail = res?.email || cEmail || clientFound?.email || selectedTicket?.client_email;
        alert(`✉️ Nuevo código de seguridad enviado ${targetEmail ? `al correo (${targetEmail})` : 'al correo del cliente'}.`);
      }
    } catch (err) {
      alert('Error enviando código: ' + err.message);
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtpAndAddPlanService = async () => {
    const cleanBypass = (adminBypassPin || '').trim();
    const cleanOtp = (otpCodeInput || '').trim();
    const clean = adminCodeBypass ? cleanBypass : cleanOtp;

    if (!clean) {
      alert(adminCodeBypass ? 'Por favor ingrese la clave gerencial o PIN.' : 'Por favor ingrese el código de verificación.');
      return;
    }

    const masterPins = ['2026', '1234', '8888', '0000'];

    // 1. Coincidencia directa con PIN Maestro Administrador
    if (masterPins.includes(clean)) {
      setShowOtpVerificationModal(false);
      setPendingPlanService(null);
      await executeCheckout();
      return;
    }

    // 2. Coincidencia directa con código de seguridad generado en pantalla para esta sesión
    if (adminOtpCode && clean === String(adminOtpCode).trim()) {
      setShowOtpVerificationModal(false);
      setPendingPlanService(null);
      await executeCheckout();
      return;
    }

    // 3. Coincidencia directa con código activo del Monitor de Seguridad
    if (currentSecurityAuthCode && clean === String(currentSecurityAuthCode).trim()) {
      setShowOtpVerificationModal(false);
      setPendingPlanService(null);
      await executeCheckout();
      return;
    }

    setOtpVerifying(true);
    try {
      const clientId = clientFound?.id || selectedTicket?.client_id || '1779838957032';

      // 4. Si está en modo Clave Gerencial, intentar verificar contra el endpoint de autorización de seguridad
      if (adminCodeBypass) {
        try {
          const secRes = await dataService.verifySecurityAuth({ pin: clean });
          if (secRes && (secRes.valid || secRes.success)) {
            setShowOtpVerificationModal(false);
            setPendingPlanService(null);
            await executeCheckout();
            return;
          }
        } catch (secErr) {
          console.warn('verifySecurityAuth error:', secErr);
        }
      }

      // 5. Verificación estándar de OTP
      await dataService.verifyOTP(clientId, clean);

      setShowOtpVerificationModal(false);
      setPendingPlanService(null);
      await executeCheckout();
    } catch (err) {
      if (adminCodeBypass) {
        alert('Clave gerencial o PIN incorrecto. (PINs autorizados: 2026, 1234, 8888, o el código de 6 dígitos mostrado en pantalla)');
      } else {
        alert('Código incorrecto o vencido: ' + (err.message || 'Intente nuevamente'));
      }
    } finally {
      setOtpVerifying(false);
    }
  };

  // Membresía Wash Direct Redemption (RD$ 0.00 Included) & Welcome Promo Gift
  const addPlanWashToTicket = (isPromoTreatment = false) => {
    if (isPendingPayment) {
      alert('Membresía con cobro pendiente. Regularice el pago para utilizar sus beneficios.');
      return;
    }

    const regWashes = getRegularWashesCount();
    const extraWashes = getExtraBenefitsCount();
    const totalAvail = getBenefitsCount();

    if (!hasActivePlan || totalAvail <= 0) {
      alert('El cliente no tiene beneficios disponibles en su Membresía para este ciclo.');
      return;
    }
    const alreadyHasPlanWash = lineItems.some(i => i.isPlanWash || (i.nombre && (i.nombre.includes('Plan Beauty') || i.nombre.includes('Regalo Plan Beauty'))));
    if (alreadyHasPlanWash) {
      alert('ℹ️ Ya se ha incluido un beneficio de Membresía en esta factura.');
      return;
    }

    if (isPromoTreatment) {
      if (extraWashes <= 0) {
        alert('ℹ️ No tiene disponibles tratamientos profundos de regalo en su membresía.');
        return;
      }
      const newPromoTreatmentItem = {
        ui_line_id: createUiLineId(),
        service_id: 'plan-beauty-treatment-promo',
        nombre: 'Tratamiento Profundo (Regalo Membresía)',
        precioBase: 0,
        precioAplicado: 0,
        descuento: 0,
        cantidad: 1,
        empleado: '',
        empleado_id: '',
        empleado_nombre: '',
        isPlanWash: true,
        isPromoGift: true
      };
      setLineItems([newPromoTreatmentItem, ...lineItems]);
      return;
    }

    const isExtra = regWashes <= 0 && extraWashes > 0;
    const washTitle = isExtra
      ? 'Lavado Extra (Regalo Membresía)'
      : 'Lavado y Secado (Membresía)';

    const newWashItem = {
      ui_line_id: createUiLineId(),
      service_id: isExtra ? 'plan-beauty-promo' : 'plan-beauty-wash',
      nombre: washTitle,
      precioBase: 0,
      precioAplicado: 0,
      descuento: 0,
      cantidad: 1,
      empleado: '',
      empleado_id: '',
      empleado_nombre: '',
      isPlanWash: true,
      isPromoGift: isExtra
    };

    setLineItems([newWashItem, ...lineItems]);
  };

  // Line Items Controls (Price rules & Intelligent matching)
  const addServiceToLineItems = (service) => {
    if (!clientFound && !selectedTicket) {
      alert('⚠️ Debe seleccionar o colocar un perfil de cliente antes de agregar servicios.');
      return;
    }

    const isWash = (service.nombre || '').toLowerCase().includes('lavado');
    const availableBenefits = getBenefitsCount();
    const hasPlanWashAvailable = Boolean(hasActivePlan && availableBenefits > 0);
    const alreadyHasPlanWash = lineItems.some(i => i.isPlanWash || (i.nombre && i.nombre.includes('Plan Beauty')));

    const match = availableServices.find(s =>
      (s.id && s.id === service.id) ||
      (s.nombre || '').toLowerCase().trim() === (service.nombre || '').toLowerCase().trim() ||
      (s.nombre || '').toLowerCase().includes((service.nombre || '').toLowerCase())
    );
    const catalogItem = match || service;
    const isPhysicalProduct =
      String(catalogItem?.item_type || catalogItem?.tipo_item || '').trim().toUpperCase() === 'PRODUCTO' ||
      String(catalogItem?.tipo_item || '').trim().toLowerCase() === 'producto';
    const tracksStock = isPhysicalProduct && catalogItem?.track_stock !== false;

    if (tracksStock) {
      const availableStock = Number(catalogItem?.current_stock ?? 0);
      const currentInCart = (lineItems || []).reduce((acc, it) => {
        const sameId = catalogItem?.id && it.service_id && String(it.service_id) === String(catalogItem.id);
        const sameName = (it.nombre || '').trim().toLowerCase() === (catalogItem?.nombre || '').trim().toLowerCase();
        return (sameId || sameName) ? acc + (Number(it.cantidad) || 1) : acc;
      }, 0);
      if (availableStock <= 0 || currentInCart + 1 > availableStock) {
        alert('No hay inventario disponible');
        return;
      }
    }

    const realPrice = match?.precio || match?.precioBase || service.precio || service.precioBase || 600;
    const realName = match?.nombre || service.nombre;

    const isCoveredByPlan = isWash && hasPlanWashAvailable && !alreadyHasPlanWash;
    const isEmployee = isEmployeeClient;
    const isLavadoSencilloItem = isLavadoSencillo(realName);
    const isBirthday = (birthdayDiscountActive || checkClientBirthday(clientFound)) && !isEmployee && !isCoveredByPlan && !isLavadoSencilloItem;

    // Employee: Lavado Sencillo fixed at $200, no 20% discount on it
    const basePrice = isCoveredByPlan ? 0 : (isEmployee && isLavadoSencilloItem ? LAVADO_SENCILLO_PRICE : realPrice);

    let autoDiscountVal = 0;
    let autoDiscountPercent = '0';

    if (isEmployee && !isCoveredByPlan && !isLavadoSencilloItem) {
      autoDiscountPercent = '20';
      autoDiscountVal = Number((basePrice * 0.20).toFixed(2));
    } else if (isBirthday) {
      autoDiscountPercent = '15';
      autoDiscountVal = Number((basePrice * 0.15).toFixed(2));
    }

    const appliesItbis = match?.aplica_itbis !== undefined
      ? (Number(match.aplica_itbis) === 1 || match.aplica_itbis === true ? 1 : 0)
      : (service.aplica_itbis !== undefined
        ? (Number(service.aplica_itbis) === 1 || service.aplica_itbis === true ? 1 : 0)
        : (Number(catalogItem?.tax_rate || 0) > 0 ? 1 : 0));

    const catalogEntityId =
      (match?.id && isUuidString(String(match.id)) ? String(match.id).trim() : null) ||
      (service?.id && isUuidString(String(service.id)) ? String(service.id).trim() : null);

    const newItem = {
      ui_line_id: createUiLineId(),
      id: catalogEntityId || undefined,
      service_id: catalogEntityId,
      product_id: isPhysicalProduct ? catalogEntityId : undefined,
      nombre: isCoveredByPlan ? `${realName} (Membresía)` : realName,
      categoria: catalogItem?.categoria || catalogItem?.commission_category_nombre || 'General',
      item_type: isPhysicalProduct ? 'PRODUCTO' : 'SERVICIO',
      tipo_item: isPhysicalProduct ? 'Producto' : 'Servicio',
      track_stock: tracksStock,
      current_stock: tracksStock ? Number(catalogItem?.current_stock ?? 0) : null,
      precioBase: basePrice,
      precioAplicado: basePrice,
      cantidad: 1,
      empleado: '',
      empleado_id: '',
      empleado_nombre: '',
      descuento: autoDiscountVal,
      descuentoPercent: autoDiscountPercent,
      isPlanWash: isCoveredByPlan,
      aplica_itbis: appliesItbis,
      tax_rate: appliesItbis ? (Number(catalogItem?.tax_rate) > 0 ? Number(catalogItem.tax_rate) : 0.18) : 0,
      tax_mode: catalogItem?.tax_mode || 'exclusive'
    };
    setLineItems([...lineItems, newItem]);
  };

  const updateQuantity = (index, delta) => {
    const updated = [...lineItems];
    const item = updated[index];

    // Regla Membresía: Incluye 1 solo lavado por facturación. Si se eleva a 2, el segundo se cobra a precio regular estándar (RD$ 600).
    if (item.isPlanWash && delta > 0) {
      const cleanName = item.nombre.replace(' (Membresía)', '').trim();
      const matchedSrv = availableServices.find(s => isLavadoSencillo(s.nombre));
      const regularPrice = matchedSrv ? (parseFloat(matchedSrv.precio) || 600) : 600;
      const secondWash = {
        ui_line_id: createUiLineId(),
        id: matchedSrv?.id && isUuidString(String(matchedSrv.id)) ? String(matchedSrv.id).trim() : undefined,
        service_id: matchedSrv?.id && isUuidString(String(matchedSrv.id)) ? String(matchedSrv.id).trim() : null,
        nombre: `${cleanName} (Adicional)`,
        precioBase: regularPrice,
        precioAplicado: regularPrice,
        cantidad: 1,
        empleado: item.empleado || '',
        empleado_id: item.empleado_id || '',
        empleado_nombre: item.empleado_nombre || '',
        descuento: birthdayDiscountActive ? Number((regularPrice * 0.15).toFixed(2)) : 0,
        descuentoPercent: birthdayDiscountActive ? '15' : '0',
        isPlanWash: false,
        aplica_itbis: matchedSrv?.aplica_itbis ? 1 : 0
      };
      setLineItems([...lineItems, secondWash]);
      alert('ℹ️ Membresía incluye 1 solo lavado en cada facturación.\nEl lavado adicional se ha agregado automáticamente a precio regular (RD$ ' + regularPrice.toLocaleString('es-DO', { minimumFractionDigits: 2 }) + ').');
      return;
    }

    if (delta > 0) {
      const matchedCatalog = availableServices.find(s =>
        (s.id && item.service_id && String(s.id) === String(item.service_id)) ||
        (s.nombre || '').trim().toLowerCase() === (item.nombre || '').trim().toLowerCase()
      );
      const isPhysicalProduct =
        String(item.item_type || matchedCatalog?.item_type || item.tipo_item || matchedCatalog?.tipo_item || '').trim().toUpperCase() === 'PRODUCTO' ||
        String(item.tipo_item || matchedCatalog?.tipo_item || '').trim().toLowerCase() === 'producto';
      const tracksStock = isPhysicalProduct && (item.track_stock ?? matchedCatalog?.track_stock) !== false;
      if (tracksStock) {
        const availableStock = Number(matchedCatalog?.current_stock ?? item.current_stock ?? 0);
        const totalInCart = updated.reduce((acc, it) => {
          const sameId = item.service_id && it.service_id && String(it.service_id) === String(item.service_id);
          const sameName = (it.nombre || '').trim().toLowerCase() === (item.nombre || '').trim().toLowerCase();
          return (sameId || sameName) ? acc + (Number(it.cantidad) || 1) : acc;
        }, 0);
        if (availableStock <= 0 || totalInCart + delta > availableStock) {
          alert('No hay inventario disponible');
          return;
        }
      }
    }

    const newQty = Math.max(1, (item.cantidad || 1) + delta);
    updated[index].cantidad = newQty;
    const pct = parseFloat(updated[index].descuentoPercent) || 0;
    if (pct > 0) {
      const p = Number(updated[index].precioAplicado !== undefined ? updated[index].precioAplicado : updated[index].precioBase) || 0;
      updated[index].descuento = Number((p * newQty * (pct / 100)).toFixed(2));
    }
    setLineItems(updated);
  };

  const handleEmployeeChange = (index, empVal) => {
    const updated = [...lineItems];
    if (!empVal) {
      updated[index].empleado = '';
      updated[index].empleado_id = '';
      updated[index].empleado_nombre = '';
    } else {
      const emp = employees.find(e => String(e.id) === String(empVal) || e.nombre === empVal);
      updated[index].empleado = emp ? emp.nombre : empVal;
      updated[index].empleado_id = emp ? emp.id : empVal;
      updated[index].empleado_nombre = emp ? emp.nombre : empVal;
    }
    setLineItems(updated);
  };

  const sendSecurityOtpRequest = async (discountOrPriceItem) => {
    setSendingSecurityOtp(true);
    try {
      let sName = 'Autorización de Descuento / Ajuste de Precio';
      if (discountOrPriceItem?.type === 'discount') {
        const it = lineItems[discountOrPriceItem.index];
        sName = `Descuento ${discountOrPriceItem.pct}% en ${it?.nombre || 'Servicio'}`;
      } else if (discountOrPriceItem?.type === 'price') {
        const it = lineItems[discountOrPriceItem.index];
        sName = `Precio RD$ ${discountOrPriceItem.val} (Base RD$ ${discountOrPriceItem.previousPrice || it?.precioBase}) en ${it?.nombre || 'Servicio'}`;
      }

      const clientDisplayName = clientFound?.nombre || selectedTicket?.client_name || 'Cliente General (Recepción POS)';
      const staffDisplayName = getLoggedUserName() || 'Caja Recepción';

      const res = await dataService.requestSecurityAuth({
        clientId: clientFound?.id || selectedTicket?.client_id || 'POS',
        clientName: clientDisplayName,
        serviceName: sName,
        staffName: staffDisplayName,
        type: 'discount_price'
      });

      if (res?.requestId) {
        setCurrentSecurityRequestId(res.requestId);
      }
      if (res?.code) {
        setCurrentSecurityAuthCode(res.code);
      } else {
        setCurrentSecurityAuthCode('');
      }
      setSecurityEmailInfo({
        emailSent: Boolean(res?.emailSent),
        maskedRecipients: Array.isArray(res?.maskedRecipients) ? res.maskedRecipients : [],
        warning: res?.emailWarning || null,
      });
    } catch (err) {
      console.warn('Error auto-generating security request:', err);
      setSecurityEmailInfo({
        emailSent: false,
        maskedRecipients: [],
        warning: err.message || 'No se pudo enviar la solicitud',
      });
    } finally {
      setSendingSecurityOtp(false);
    }
  };

  const triggerAdminPinModal = async (discountOrPriceItem) => {
    setPendingDiscountItem(discountOrPriceItem);
    setSecurityEmailInfo(null);
    setShowAdminPinModal(true);
    await sendSecurityOtpRequest(discountOrPriceItem);
  };

  const handleDiscountChange = (index, discountPercent) => {
    const pct = parseFloat(discountPercent) || 0;
    const item = lineItems[index];
    const isThisItemAuthorized = item?.isDiscountAuthorized && item?.authorizedDiscountPct === pct;

    // Exigir siempre código PIN de administrador cuando se intente modificar manualmente el descuento
    if (pct > 0 && !isThisItemAuthorized) {
      triggerAdminPinModal({
        type: 'discount',
        index,
        pct,
        previousPct: item?.descuentoPercent || 0,
        previousDiscount: item?.descuento || 0
      });
      return;
    }
    const updated = [...lineItems];
    const targetItem = updated[index];
    if (targetItem) {
      const discountAmt = (targetItem.precioBase * targetItem.cantidad) * (pct / 100);
      targetItem.descuento = discountAmt;
      targetItem.descuentoPercent = pct;
      if (pct === 0) {
        targetItem.isDiscountAuthorized = false;
        targetItem.authorizedDiscountPct = 0;
      }
      setLineItems(updated);
    }
  };

  // Price change with 2.5s delay before triggering admin auth modal (ONLY when reducing price below base)
  const priceChangeTimerRef = React.useRef(null);
  const handlePriceChange = (index, newPrice) => {
    const val = parseFloat(newPrice);
    if (isNaN(val)) return;
    const item = lineItems[index];
    if (!item) return;

    // Save current base price to revert if cancelled
    const previousPrice = item.precioBase;

    // Update displayed value immediately
    const updated = [...lineItems];
    updated[index].precioAplicado = val;
    setLineItems(updated);

    // If price is EQUAL OR HIGHER than base price, it is 100% allowed without any PIN
    if (val >= item.precioBase) {
      if (priceChangeTimerRef.current) {
        clearTimeout(priceChangeTimerRef.current);
        priceChangeTimerRef.current = null;
      }
      if (pendingDiscountItem?.type === 'price' && pendingDiscountItem.index === index) {
        setShowAdminPinModal(false);
        setPendingDiscountItem(null);
      }
      return;
    }

    const isThisItemPriceAuthorized = item?.isPriceAuthorized && item?.authorizedPrice === val;

    // ONLY if strictly BELOW base price and not yet authorized for this specific item, debounce 2500ms before showing auth modal
    if (val < item.precioBase && !isThisItemPriceAuthorized) {
      // Lavado Sencillo for employee is 200 by business rule - no PIN needed
      if (isEmployeeClient && isLavadoSencillo(item.nombre) && val >= LAVADO_SENCILLO_PRICE) {
        return;
      }
      if (priceChangeTimerRef.current) clearTimeout(priceChangeTimerRef.current);
      priceChangeTimerRef.current = setTimeout(() => {
        setLineItems(currentItems => {
          const currentItem = currentItems[index];
          if (currentItem && currentItem.precioAplicado < currentItem.precioBase && !(currentItem.isPriceAuthorized && currentItem.authorizedPrice === currentItem.precioAplicado)) {
            triggerAdminPinModal({
              type: 'price',
              index,
              val: currentItem.precioAplicado,
              previousPrice: currentItem.precioBase
            });
          }
          return currentItems;
        });
      }, 2500);
    }
  };

  const cancelAdminPin = () => {
    if (priceChangeTimerRef.current) clearTimeout(priceChangeTimerRef.current);
    if (pendingDiscountItem) {
      const updated = [...lineItems];
      if (pendingDiscountItem.type === 'price') {
        const { index, previousPrice } = pendingDiscountItem;
        if (updated[index]) {
          updated[index].precioAplicado = previousPrice !== undefined ? previousPrice : updated[index].precioBase;
          updated[index].isPriceAuthorized = false;
          setLineItems(updated);
        }
      } else if (pendingDiscountItem.type === 'discount') {
        const { index, previousPct, previousDiscount } = pendingDiscountItem;
        if (updated[index]) {
          updated[index].descuentoPercent = previousPct || 0;
          updated[index].descuento = previousDiscount || 0;
          updated[index].isDiscountAuthorized = Boolean(previousPct > 0);
          setLineItems(updated);
        }
      }
    } else {
      // Revert any unauthorized below-base item prices
      const updated = lineItems.map(it => {
        if (it.precioAplicado !== undefined && it.precioAplicado < it.precioBase && !it.isPriceAuthorized) {
          return { ...it, precioAplicado: it.precioBase };
        }
        return it;
      });
      setLineItems(updated);
    }
    setShowAdminPinModal(false);
    setPendingDiscountItem(null);
    setAdminPin('');
    setCurrentSecurityRequestId(null);
    setCurrentSecurityAuthCode('');
  };

  const verifyAdminPin = async () => {
    const clean = (adminPin || '').trim();
    if (!clean) return;
    setIsVerifyingAdminPin(true);

    try {
      const res = await dataService.verifySecurityAuth({
        pin: clean,
        requestId: currentSecurityRequestId
      });

      if (res?.valid) {
        lastAuthorizedAdminPinRef.current = clean;
        setShowAdminPinModal(false);
        if (pendingDiscountItem) {
          const updated = [...lineItems];
          if (pendingDiscountItem.type === 'discount') {
            const { index, pct } = pendingDiscountItem;
            const item = updated[index];
            if (item) {
              const discountAmt = (item.precioBase * item.cantidad) * (pct / 100);
              updated[index].descuento = discountAmt;
              updated[index].descuentoPercent = pct;
              updated[index].isDiscountAuthorized = true;
              updated[index].authorizedDiscountPct = pct;
            }
          } else if (pendingDiscountItem.type === 'price' || pendingDiscountItem.val !== undefined) {
            const { index, val } = pendingDiscountItem;
            if (updated[index]) {
              updated[index].precioAplicado = val;
              updated[index].isPriceAuthorized = true;
              updated[index].authorizedPrice = val;
            }
          }
          setLineItems(updated);
          setPendingDiscountItem(null);
        }
        setAdminPin('');
        setCurrentSecurityRequestId(null);
        setCurrentSecurityAuthCode('');
        setSecurityEmailInfo(null);
      } else {
        alert('❌ Clave o Código de Autorización incorrecto o expirado.');
      }
    } catch (err) {
      alert(err?.message || '❌ Clave o Código de Autorización incorrecto o expirado.');
    } finally {
      setIsVerifyingAdminPin(false);
    }
  };

  const handleItbisChange = (index, val) => {
    const updated = [...lineItems];
    updated[index].aplica_itbis = parseInt(val, 10) === 1 ? 1 : 0;
    setLineItems(updated);
  };

  const removeLineItem = (index) => {
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  // Calculate Membresía discount when consumePlanWash is ON and client has active plan with available quota
  const calculatePlanDiscount = () => {
    if (!consumePlanWash || !activePlans || activePlans.length === 0) return 0;
    const availableBenefits = getBenefitsCount();
    if (availableBenefits <= 0) return 0;

    // If an item is already marked as isPlanWash with 0 price, no additional discount is needed
    if (lineItems.some(i => i.isPlanWash && (i.precioAplicado === 0 || i.precioBase === 0))) {
      return 0;
    }

    // Find the first wash/covered item in line items
    const washItem = lineItems.find(item =>
      !item.isPlanWash &&
      ((item.nombre || '').toLowerCase().includes('lavado') ||
        (item.nombre || '').toLowerCase().includes('secado') ||
        String(item.service_id).includes('plan') ||
        item.id === 'plan-washes' ||
        item.id === 'plan-treatment')
    );
    if (washItem) {
      return (washItem.precioAplicado * 1);
    }
    // If paymentMethod is Membresía and items exist, cover the first item only if benefits available
    if (paymentMethod === 'Plan Beauty' && lineItems.length > 0) {
      return (lineItems[0].precioAplicado * 1);
    }
    return 0;
  };

  const grossSubtotal = lineItems.reduce((acc, item) => acc + (item.precioAplicado * item.cantidad), 0);
  const manualDiscounts = lineItems.reduce((acc, item) => acc + (item.descuento || 0), 0);
  const planDiscountAmount = calculatePlanDiscount();
  const parsedGlobalDiscount = parseFloat(globalDiscountValue) || 0;
  const globalDiscountAmount = globalDiscountType === 'percentage'
    ? (grossSubtotal * parsedGlobalDiscount) / 100
    : parsedGlobalDiscount;
  const totalDiscounts = manualDiscounts + planDiscountAmount + globalDiscountAmount;

  // Calculate ITBIS dynamically: Exempt items (aplica_itbis === 0) do not compute ITBIS
  const itbisAmount = lineItems.reduce((acc, item) => {
    const itemAppliesItbis = item.aplica_itbis === 1 || item.aplica_itbis === true;
    if (!itemAppliesItbis || item.isPlanWash || item.precioBase === 0) return acc;

    const itemGross = item.precioAplicado * item.cantidad;
    const itemManualDisc = item.descuento || 0;
    const itemPropDiscount = grossSubtotal > 0
      ? (itemGross / grossSubtotal) * (planDiscountAmount + globalDiscountAmount)
      : 0;
    const itemTaxable = Math.max(0, itemGross - itemManualDisc - itemPropDiscount);
    return acc + (itemTaxable * 0.18);
  }, 0);

  const taxableSubtotal = Math.max(0, grossSubtotal - totalDiscounts);
  const finalTotalAmount = taxableSubtotal + itbisAmount;
  const totalAmount = finalTotalAmount;

  const calculateTotal = () => finalTotalAmount;

  // Real-Time Dynamic Multi-Tender Calculations
  const totalAppliedSum = appliedPayments.reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0);
  const cashAppliedSum = appliedPayments.filter(p => p.method === 'Efectivo').reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0);
  const nonCashAppliedSum = appliedPayments.filter(p => p.method !== 'Efectivo').reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0);

  const neededForCashPortion = Math.max(0, finalTotalAmount - nonCashAppliedSum);
  const cambioAmount = Math.max(0, cashAppliedSum - neededForCashPortion);
  const effectiveCashCovered = Math.min(cashAppliedSum, neededForCashPortion);
  const pendienteAmount = Math.max(0, finalTotalAmount - (nonCashAppliedSum + effectiveCashCovered));
  const hasPlanWashInItems = lineItems.some(i => i.isPlanWash || (i.nombre && i.nombre.includes('Plan Beauty')));
  const hasAvailablePlanBenefits = getBenefitsCount() > 0;
  const isPlanZeroTotal = finalTotalAmount === 0 && lineItems.length > 0 && (hasPlanWashInItems || (hasActivePlan && hasAvailablePlanBenefits));
  const isFinalizeEnabled = lineItems.length > 0 && (isPlanZeroTotal || (pendienteAmount <= 0.01 && appliedPayments.length > 0));

  // Initialize default single cash payment in blank so cashier types, or Membresía if covered
  useEffect(() => {
    const hasPlanWash = lineItems.some(i => i.isPlanWash || (i.nombre && i.nombre.includes('Plan Beauty')));
    const hasBenefits = getBenefitsCount() > 0;
    if (finalTotalAmount === 0 && lineItems.length > 0 && (hasPlanWash || (hasActivePlan && hasBenefits))) {
      if (!appliedPayments.some(p => p.method === 'Plan Beauty')) {
        setAppliedPayments([
          {
            id: `pay-plan-beauty-${Date.now()}`,
            method: 'Plan Beauty',
            amount: '0',
            giftCardCode: '',
            giftCardInfo: null
          }
        ]);
      }
    } else if (appliedPayments.length === 0 && finalTotalAmount > 0) {
      setAppliedPayments([
        {
          id: `pay-default-${Date.now()}`,
          method: 'Efectivo',
          amount: '',
          giftCardCode: '',
          giftCardInfo: null
        }
      ]);
    } else if (finalTotalAmount > 0 && appliedPayments.some(p => p.method === 'Plan Beauty')) {
      // Remove automatic 0 Membresía payment method if total is now > 0
      setAppliedPayments(prev => prev.filter(p => p.method !== 'Plan Beauty'));
    }
  }, [finalTotalAmount, lineItems, hasActivePlan]);

  // Handlers for Applied Payments Multi-Tender Selection
  const handleToggleMethod = (methodName) => {
    const exists = appliedPayments.find(p => p.method === methodName);
    if (exists) {
      setAppliedPayments(prev => prev.filter(p => p.method !== methodName));
    } else {
      const newPayment = {
        id: `pay-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        method: methodName,
        amount: '',
        giftCardCode: '',
        giftCardInfo: null
      };
      setAppliedPayments(prev => [...prev, newPayment]);
    }
  };

  const handleAddAppliedPayment = handleToggleMethod;

  const handleUpdatePaymentAmount = (paymentId, newAmount) => {
    setAppliedPayments(prev => prev.map(p => {
      if (p.id === paymentId) {
        return { ...p, amount: newAmount };
      }
      return p;
    }));
  };

  const handleRemoveAppliedPayment = (paymentId) => {
    setAppliedPayments(prev => prev.filter(p => p.id !== paymentId));
  };

  const handleVerifyAppliedGiftCard = async (paymentId, code) => {
    if (!code || !code.trim()) return;
    try {
      const res = await dataService.verifyGiftCard(code.trim());
      if (res && res.valid) {
        const bal = Number(res.balance || 0);
        const maxCover = Math.min(bal, pendienteAmount > 0 ? pendienteAmount : finalTotalAmount);
        setAppliedPayments(prev => prev.map(p => {
          if (p.id === paymentId) {
            return {
              ...p,
              giftCardCode: code.trim(),
              giftCardInfo: res,
              amount: maxCover > 0 ? maxCover.toString() : p.amount
            };
          }
          return p;
        }));
      } else {
        alert(res?.message || 'Código de Gift Card no válido o sin balance.');
      }
    } catch (e) {
      alert('Error verificando Gift Card: ' + e.message);
    }
  };

  const handleCotizarProforma = () => {
    if (lineItems.length === 0) {
      alert('⚠️ Agrega al menos un servicio antes de generar una cotización o proforma.');
      return;
    }
    const cName = clientFound?.nombre || clientFound?.name || selectedTicket?.client_name || 'Cliente General';
    const activeBranchName = salonsList.find((s) => String(s.id) === String(salonId))?.name || 'Sucursal Principal';
    setPrintableTicketData({
      ticketNumber: selectedTicket?.ticket_number || `COT-${Date.now().toString().slice(-4)}`,
      salonName: selectedTicket?.salon_name || selectedTicket?.salon_nombre || activeBranchName,
      clientName: cName,
      isProforma: true,
      totalAmount: finalTotalAmount,
      items: lineItems,
      createdAt: new Date().toLocaleDateString('es-DO') + ' ' + new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' })
    });
    setShowPrintModal(true);
  };

  // Real-Time Devuelta calculation (legacy fallback)
  const devueltaAmount = cambioAmount;

  // Single Cash Register Open Check before checkout
  const handleOpenCashRegister = async () => {
    const parsedInitial = Number(registerInitialAmount);
    if (registerInitialAmount === '' || registerInitialAmount === null || !Number.isFinite(parsedInitial) || parsedInitial < 0) {
      alert('Por favor ingresa un monto inicial válido mayor o igual a 0.');
      return;
    }
    setLoading(true);
    try {
      const res = await dataService.openCashRegister({
        salon_id: salonId,
        employee_id: currentUser?.id || 'EMP',
        employee_name: currentUser?.nombre || 'Cajero',
        opening_balance: parsedInitial,
        monto_inicial: parsedInitial
      });
      if (!res || res.error) {
        throw new Error(res?.error || 'No se recibió confirmación válida del servidor al abrir la caja.');
      }
      const resolvedRegister = res.register || res;
      const resolvedId = resolvedRegister?.id || res?.id || res?.registerId;
      if (!resolvedId) {
        throw new Error('El servidor no devolvió un identificador UUID válido para la caja abierta.');
      }
      setActiveRegister({
        ...resolvedRegister,
        id: resolvedId,
        register_number: resolvedRegister?.register_number || res?.registerNumber || `CAJA-${String(resolvedId).slice(0, 8).toUpperCase()}`,
        opening_balance: resolvedRegister?.opening_balance ?? parsedInitial,
        monto_inicial: resolvedRegister?.monto_inicial ?? parsedInitial
      });
      await fetchActiveRegister();
      setShowRegisterOpenModal(false);
    } catch (e) {
      alert('Error abriendo caja: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCloseCashRegister = async () => {
    if (!activeRegister) return;
    let targetRegisterId = activeRegister?.id || activeRegister?.register?.id || activeRegister?.registerId;
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!targetRegisterId || !uuidPattern.test(String(targetRegisterId))) {
      const refreshed = await dataService.getActiveCashRegister(salonId).catch(() => null);
      if (refreshed?.id && uuidPattern.test(String(refreshed.id))) {
        targetRegisterId = refreshed.id;
        setActiveRegister(refreshed);
      } else {
        alert('Error cerrando caja: No se encontró un identificador UUID válido para la caja activa. Recargue el estado de la caja.');
        return;
      }
    }
    const declared = parseFloat(closeRegisterAmount);
    if (isNaN(declared) || closeRegisterAmount === '' || declared < 0) {
      alert('Por favor ingresa el monto de dinero contado físicamente en caja.');
      return;
    }
    const expected = registerSummary?.montoEstimadoEnCaja !== undefined
      ? Number(registerSummary.montoEstimadoEnCaja)
      : Number(activeRegister.expected_cash ?? activeRegister.monto_inicial ?? activeRegister.opening_balance ?? 0);
    const diff = declared - expected;
    if (diff < -0.01) {
      alert(`⛔ NO SE PUEDE CERRAR LA CAJA CON UN FALTANTE DE EFECTIVO.\n\nEfectivo Esperado: RD$ ${expected.toLocaleString('es-DO', { minimumFractionDigits: 2 })}\nDinero Contado: RD$ ${declared.toLocaleString('es-DO', { minimumFractionDigits: 2 })}\nFaltante: - RD$ ${Math.abs(diff).toLocaleString('es-DO', { minimumFractionDigits: 2 })}\n\nPor favor revise las transacciones, gastos o justifique los movimientos antes de cerrar.`);
      return;
    }
    setLoading(true);
    try {
      const cleanNotes = closeRegisterNotes.trim();
      const res = await dataService.closeCashRegister(targetRegisterId, {
        closing_balance: declared,
        monto_final: declared,
        notes: cleanNotes,
        observaciones: cleanNotes
      });
      if (!res || res.error || res.success === false) {
        throw new Error(res?.error || 'El servidor rechazó el cierre de caja.');
      }
      const diffVal = Number(res.difference ?? res.diferencia ?? res.summary?.diferencia ?? 0);
      const prestamosCount = res.summary?.prestamosRegistrados || 0;
      const diffText = diffVal === 0 ? '🟢 Cuadre Perfecto (Sin diferencia)' : diffVal > 0 ? `🔷 Sobrante: + RD$ ${diffVal.toFixed(2)}` : `🔴 Faltante: - RD$ ${Math.abs(diffVal).toFixed(2)}`;
      const prestamosText = prestamosCount > 0 ? `\n\n🤝 Se registraron ${prestamosCount} préstamo(s) a empleadas automáticamente como Descuento / Deducción en nómina.` : '';

      const closedRegId = targetRegisterId;
      await fetchActiveRegister();
      setActiveRegister(null);
      setShowConfirmCloseModal(false);
      setShowRegisterDetailsModal(false);
      setCloseRegisterAmount('');
      setCloseRegisterNotes('');

      // Desplegar reporte oficial de arqueo y cierre de caja para impresión
      if (res?.report) {
        setCloseRegisterPrintData(res.report);
        setShowCloseRegisterPrintModal(true);
      } else {
        try {
          const reportRes = await dataService.getCashRegisterCloseReport(closedRegId);
          if (reportRes?.report) {
            setCloseRegisterPrintData(reportRes.report);
            setShowCloseRegisterPrintModal(true);
          } else {
            alert(`🔒 Arqueo y Cierre de Caja Finalizado Exitosamente.\n\n${diffText}${prestamosText}`);
          }
        } catch (_) {
          alert(`🔒 Arqueo y Cierre de Caja Finalizado Exitosamente.\n\n${diffText}${prestamosText}`);
        }
      }
    } catch (e) {
      alert('Error cerrando caja: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchRegisterMovements = async (regId) => {
    const idToUse = regId || activeRegister?.id;
    if (!idToUse) return;
    setRegisterSummaryLoading(true);
    setRegisterSummaryError('');
    try {
      const data = await dataService.getCashRegisterMovements(idToUse);
      if (data?.error) {
        throw new Error(data.error);
      }
      setRegisterMovements(data.movements || []);
      setRegisterSummary(data.summary || null);
    } catch (e) {
      console.error('Error cargando movimientos de caja:', e);
      setRegisterSummaryError(e?.message || 'No se pudo cargar el resumen de caja.');
    } finally {
      setRegisterSummaryLoading(false);
    }
  };

  const handleSaveManualMovement = async (e) => {
    e.preventDefault();
    if (!activeRegister) return;
    const amt = parseFloat(newMovementAmount);
    if (isNaN(amt) || amt <= 0) {
      alert('Por favor ingresa un monto válido mayor a 0.');
      return;
    }
    if (newMovementType === 'Prestamo_Empleado' && !movementEmployeeId) {
      alert('Por favor selecciona el empleado beneficiario del préstamo.');
      return;
    }
    if (!newMovementConcept.trim()) {
      alert('Por favor especifica las observaciones o concepto del movimiento.');
      return;
    }

    const selectedEmp = employees.find(emp => String(emp.id) === String(movementEmployeeId));

    setLoading(true);
    try {
      const rawMoveText = newMovementConcept.trim();
      const formattedMoveConcept = selectedEmp
        ? `[Préstamo: ${selectedEmp.nombre || selectedEmp.name}] ${rawMoveText}`
        : (newMovementType === 'Gasto_Imprevisto'
          ? (rawMoveText.startsWith('[Gasto Imprevisto]') ? rawMoveText : `[Gasto Imprevisto] ${rawMoveText}`)
          : rawMoveText);
      await dataService.addCashRegisterMovement(activeRegister.id, {
        type: newMovementType,
        amount: amt,
        concept: formattedMoveConcept,
        employee_id: selectedEmp ? selectedEmp.id : null,
        employee_name: selectedEmp ? (selectedEmp.nombre || selectedEmp.name) : null,
        user_id: currentUser?.id || 'EMP',
        user_name: currentUser?.nombre || 'Cajero'
      });
      alert('✅ Movimiento de caja registrado exitosamente.');
      setNewMovementAmount('');
      setNewMovementConcept('');
      setMovementEmployeeId('');
      await fetchRegisterMovements(activeRegister.id);
      setMovementActiveTab('resumen');
    } catch (err) {
      alert('Error registrando movimiento: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // Verification for Gift Card
  const handleVerifyGiftCard = async (overrideCode = null) => {
    const codeToTest = overrideCode || giftCardCode;
    if (!codeToTest || !codeToTest.trim()) {
      setGiftCardError('Por favor ingresa el código de la Gift Card');
      setGiftCardInfo(null);
      return;
    }

    setGiftCardLoading(true);
    setGiftCardError('');
    try {
      const card = await dataService.verifyGiftCardCode(codeToTest);
      if (!card) {
        setGiftCardError('Código de Gift Card no encontrado en el sistema.');
        setGiftCardInfo(null);
      } else if (card.status !== 'Active' && card.status !== 'Partially_Redeemed') {
        setGiftCardError(`Esta Gift Card no está activa (Estado actual: ${card.status}).`);
        setGiftCardInfo(null);
      } else if (Number(card.balance) <= 0) {
        setGiftCardError('Esta Gift Card ya no posee balance disponible (RD$ 0.00).');
        setGiftCardInfo(null);
      } else {
        setGiftCardInfo(card);
        setGiftCardError('');
      }
    } catch (e) {
      setGiftCardError('Error al verificar Gift Card: ' + e.message);
      setGiftCardInfo(null);
    } finally {
      setGiftCardLoading(false);
    }
  };

  const handleSaveAndPrintPrecuenta = async () => {
    if (lineItems.length === 0) {
      alert('⚠️ Agrega al menos un servicio para generar la precuenta.');
      return;
    }
    setLoading(true);
    try {
      if (!selectedTicket?.id && !pendingDirectTicketIdRef.current) {
        pendingDirectTicketIdRef.current = `TKT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      }
      const ticketIdToUse = selectedTicket?.id || pendingDirectTicketIdRef.current;
      const finalClientName = clientFound?.nombre || clientFound?.name || selectedTicket?.client_name || 'Cliente General';
      const finalClientId = clientFound?.id || selectedTicket?.client_id || 'INVITADO';

      const canonicalLineItems = lineItems.map((it) => {
        const isProd =
          String(it.item_type || it.tipo_item || '').trim().toUpperCase() === 'PRODUCTO' ||
          Boolean(it.is_product) ||
          Boolean(it.product_id);
        const resolvedUuid =
          (it.product_id && isUuidString(String(it.product_id)) ? String(it.product_id).trim() : null) ||
          (it.service_id && isUuidString(String(it.service_id)) ? String(it.service_id).trim() : null) ||
          (it.id && isUuidString(String(it.id)) ? String(it.id).trim() : null);
        const { ui_line_id, ...rest } = it;
        return {
          ...rest,
          ui_line_id: ui_line_id || createUiLineId(),
          id: resolvedUuid || undefined,
          service_id: resolvedUuid || (it.isPlanWash ? it.service_id : null),
          product_id: isProd ? resolvedUuid : undefined
        };
      });

      const res = await dataService.savePrecuenta({
        id: ticketIdToUse,
        ticketId: ticketIdToUse,
        total: finalTotalAmount,
        items_detail: canonicalLineItems,
        client_id: finalClientId,
        client_name: finalClientName,
        salon_id: salonId,
        metodo_pago: 'Precuenta'
      });

      const ticketNum = res?.ticket_number || selectedTicket?.ticket_number || 'PREC-0001';

      setPrintableTicketData({
        id: ticketIdToUse,
        ticket_number: ticketNum,
        client_name: finalClientName,
        client_id: finalClientId,
        items_detail: lineItems,
        servicios: lineItems.map(i => i.nombre),
        total: finalTotalAmount,
        isPrecuenta: true,
        receptionist: currentUser?.nombre || currentUser?.name || 'Recepción',
        created_at: new Date().toISOString()
      });

      setShowPrintModal(true);
      await fetchPendingTickets();
    } catch (err) {
      alert('Error al generar precuenta: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // Finalize Billing / Checkout with Strict Validations
  const handleFinalizeCheckout = async () => {
    if (checkoutInFlightRef.current || loading) return;
    if (!activeRegister) {
      setShowRegisterOpenModal(true);
      return;
    }

    if (lineItems.length === 0) {
      alert('⚠️ No se han agregado servicios a esta factura. Por favor selecciona al menos un servicio antes de facturar.');
      return;
    }

    const hasPlanWash = lineItems.some(i => i.isPlanWash || (i.nombre && i.nombre.includes('Plan Beauty')));
    const isPlanZero = finalTotalAmount === 0 && (hasPlanWash || (hasActivePlan && getBenefitsCount() > 0));

    if (!isPlanZero && appliedPayments.length === 0) {
      alert('⚠️ Debes aplicar al menos un método de pago en la sección "Aplicar Pago" antes de finalizar la factura.');
      return;
    }

    if (!isPlanZero && pendienteAmount > 0.01) {
      alert(`⚠️ Aún queda un monto pendiente de RD$ ${pendienteAmount.toLocaleString('es-DO', { minimumFractionDigits: 2 })}. Por favor completa los pagos aplicados hasta que Pendiente sea RD$ 0.`);
      return;
    }

    // Ensure each item with unauthorized discount or reduced price is authorized individually
    // Employee discounts (20% or $200 lavado), birthday discounts (15%), or plan discounts paying via regular methods do NOT require admin PIN
    if (!isEmployeeClient && !employeeDiscountApplied) {
      let unauthorizedItemInfo = null;

      for (let idx = 0; idx < lineItems.length; idx++) {
        const item = lineItems[idx];
        if (item.precioAplicado !== undefined && item.precioAplicado < item.precioBase && !item.isPriceAuthorized) {
          unauthorizedItemInfo = {
            type: 'price',
            index: idx,
            val: item.precioAplicado,
            previousPrice: item.precioBase
          };
          break;
        }

        const pct = parseFloat(item.descuentoPercent) || 0;
        if ((pct > 0 || (item.descuento && item.descuento > 0)) && !item.isDiscountAuthorized) {
          if (birthdayDiscountActive && (pct === 15 || Math.abs(pct - 15) < 0.1)) continue;
          if (activePlans && activePlans.length > 0 && (pct === 20 || Math.abs(pct - 20) < 0.1)) continue;

          unauthorizedItemInfo = {
            type: 'discount',
            index: idx,
            pct: pct,
            previousPct: 0,
            previousDiscount: 0
          };
          break;
        }
      }

      if (unauthorizedItemInfo) {
        if (priceChangeTimerRef.current) clearTimeout(priceChangeTimerRef.current);
        alert('⚠️ Se requiere Autorización de Administrador individual para cada descuento o precio reducido aplicado.');
        triggerAdminPinModal(unauthorizedItemInfo);
        return;
      }
    }

    // Check if invoice includes a Membresía wash that requires client email OTP verification
    if (hasPlanWash) {
      const cId = clientFound?.id || selectedTicket?.client_id;
      const cEmail = clientFound?.email || selectedTicket?.client_email;

      setOtpCodeInput('');
      setAdminCodeBypass(false);
      setAdminBypassPin('');
      setOtpSentEmail('');
      setShowOtpVerificationModal(true);
      setOtpSending(true);

      try {
        const res = await dataService.generateOTP(cId, cEmail);
        if (res?.email) setOtpSentEmail(res.email);
        if (res?.code) {
          setAdminOtpCode(res.code);
          console.log(`[OTP Security Code]: ${res.code}`);
        }
      } catch (err) {
        console.error('Error generating OTP for client:', err);
      } finally {
        setOtpSending(false);
      }
      return;
    }

    // If user marked Credito Fiscal checkbox, validate that RNC/Cedula is filled and ensure Razón Social
    const requiresRnc = selectedComprobanteType === 'B01' || isCreditoFiscal;
    if (requiresRnc) {
      if (!clientRncInput.trim()) {
        alert('⚠️ Por favor ingresa el RNC o Cédula del receptor para emitir la Factura con Crédito Fiscal (B01).');
        return;
      }
      if (!clientRazonSocialInput.trim()) {
        const fallbackName = clientFound?.nombre || selectedTicket?.client_name;
        if (fallbackName && fallbackName.trim().length >= 3 && !['cliente general', 'invitado'].includes(fallbackName.trim().toLowerCase())) {
          setClientRazonSocialInput(fallbackName.trim());
        } else {
          alert('⚠️ Por favor ingresa la Razón Social del receptor para emitir la Factura de Crédito Fiscal (B01).');
          return;
        }
      }
    }

    const hasPlanWashCheck = lineItems.some(i => i.isPlanWash || (i.nombre && i.nombre.includes('Plan Beauty')));
    const isPlanCanjeCheck = (finalTotalAmount === 0 || (appliedPayments.length === 1 && appliedPayments[0].method === 'Plan Beauty') || (hasPlanWashCheck && finalTotalAmount === 0)) && !requiresRnc;
    const seqMap = sequenceAvailability?.byType || {};
    const ncfTypeToUse = isPlanCanjeCheck
      ? 'NONE'
      : (isCreditoFiscal
        ? 'B01'
        : (selectedComprobanteType && selectedComprobanteType !== 'NONE'
          ? selectedComprobanteType
          : resolveDefaultConsumoType(sequenceAvailability)));

    // Obligatoriedad de comprobantes fiscales configurados y disponibles (al menos Serie B / Consumo B02)
    if (!isPlanCanjeCheck) {
      const targetSeq = seqMap[ncfTypeToUse];
      if (!targetSeq || !targetSeq.available || targetSeq.isExhausted || targetSeq.isExpired) {
        const noSeqConfigured = !targetSeq;
        setBlockedSequenceInfo({
          tipo_comprobante: ncfTypeToUse,
          nombre_comprobante: targetSeq?.nombre_comprobante || (ncfTypeToUse === 'B01' ? 'Factura de Crédito Fiscal (B01)' : 'Factura de Consumo (B02)'),
          message: noSeqConfigured
            ? `Es obligatorio contar con comprobantes fiscales configurados (al menos Serie B / ${ncfTypeToUse}) para facturar y alimentar el Reporte 607.\n\nPor favor agregue una secuencia activa en Administración → Comprobantes Fiscales.`
            : targetSeq.isExpired
              ? 'La secuencia configurada para este tipo de comprobante está vencida.\n\nNotifique al administrador para registrar una nueva secuencia vigente.'
              : 'No hay comprobantes disponibles en la secuencia configurada.\n\nSe agotaron los números del rango autorizado para este tipo de factura.\n\nFavor de notificar al administrador para agregar una nueva secuencia.'
        });
        setShowBlockedSequenceModal(true);
        return;
      }
    }

    await executeCheckout(null, ncfTypeToUse, requiresRnc ? clientRncInput.trim() : '', requiresRnc ? clientRazonSocialInput.trim() : '');
  };

  const executeCheckout = async (customPayments = null, chosenNcfType = null, customRnc = null, customRazonSocial = null) => {
    if (checkoutInFlightRef.current) return;
    checkoutInFlightRef.current = true;
    setLoading(true);
    try {
      const activePayments = customPayments || appliedPayments;
      let empCons = null;
      let gcRedemption = null;

      // Check for Gift Card in applied payments
      const gcItem = activePayments.find(p => p.method === 'Gift Card');
      if (gcItem && gcItem.giftCardInfo) {
        gcRedemption = {
          code: gcItem.giftCardCode || gcItem.giftCardInfo.code,
          amount_redeemed: parseFloat(gcItem.amount) || 0
        };
      }

      // Check for Employee Payroll Consumption
      const empItem = activePayments.find(p => p.method === 'Consumo Empleado' || p.method === 'Nomina' || p.method === 'Descuento Nómina');
      if (empItem) {
        const rawEmpId = String(selectedTicket?.client_id || '').replace('EMP-', '') || String(clientFound?.id || '').replace('EMP-', '') || selectedEmployeeForConsumption;
        const empObj = employees.find(e => String(e.id) === String(rawEmpId) || e.nombre === (clientFound?.nombre || clientFound?.name));
        empCons = {
          employee_id: empObj?.id || rawEmpId || 'EMP',
          employee_name: empObj?.nombre || clientFound?.nombre || clientFound?.name || selectedTicket?.client_name || 'Empleado',
          monto: parseFloat(empItem?.amount) || finalTotalAmount,
          servicios: lineItems.map(i => i.nombre),
          salon_id: salonId
        };
      }

      const hasPlanWash = lineItems.some(i => i.isPlanWash || (i.nombre && i.nombre.includes('Plan Beauty')));
      const sanitizedAppliedPayments = activePayments.map(p => {
        if (p.method === 'Efectivo') {
          const netCash = activePayments.length === 1 ? finalTotalAmount : effectiveCashCovered;
          return { ...p, amount: netCash };
        } else if (activePayments.length === 1) {
          return { ...p, amount: finalTotalAmount };
        }
        return p;
      });

      let finalMetodoPago = 'Efectivo';
      let finalMontoRecibido = finalTotalAmount;
      let finalDevuelta = cambioAmount;

      if (finalTotalAmount === 0 && (hasPlanWash || hasActivePlan || activePayments.some(p => p.method === 'Plan Beauty'))) {
        finalMetodoPago = 'Plan Beauty';
        finalMontoRecibido = 0;
        finalDevuelta = 0;
      } else if (activePayments.some(p => p.method === 'Nomina')) {
        finalMetodoPago = 'Nomina';
        finalMontoRecibido = finalTotalAmount;
      } else if (sanitizedAppliedPayments.length === 1) {
        finalMetodoPago = sanitizedAppliedPayments[0].method;
        finalMontoRecibido = parseFloat(activePayments[0].amount) || finalTotalAmount;
      } else if (sanitizedAppliedPayments.length > 1) {
        finalMetodoPago = 'Mixto (' + sanitizedAppliedPayments.map(p => `${p.method}: RD$ ${(parseFloat(p.amount) || 0).toFixed(2)}`).join(' + ') + ')';
        finalMontoRecibido = totalAppliedSum;
      }

      if (!selectedTicket?.id && !pendingDirectTicketIdRef.current) {
        pendingDirectTicketIdRef.current = `TKT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      }
      const ticketIdToUse = selectedTicket?.id || pendingDirectTicketIdRef.current;
      const finalClientName = clientFound?.nombre || clientFound?.name || selectedTicket?.client_name || 'Cliente General';
      const finalClientId = clientFound?.id || selectedTicket?.client_id || 'INVITADO';

      const canonicalLineItems = lineItems.map((it) => {
        const isProd =
          String(it.item_type || it.tipo_item || '').trim().toUpperCase() === 'PRODUCTO' ||
          Boolean(it.is_product) ||
          Boolean(it.product_id);
        const resolvedUuid =
          (it.product_id && isUuidString(String(it.product_id)) ? String(it.product_id).trim() : null) ||
          (it.service_id && isUuidString(String(it.service_id)) ? String(it.service_id).trim() : null) ||
          (it.id && isUuidString(String(it.id)) ? String(it.id).trim() : null);
        const { ui_line_id, ...rest } = it;
        return {
          ...rest,
          ui_line_id: ui_line_id || createUiLineId(),
          id: resolvedUuid || undefined,
          service_id: resolvedUuid || (it.isPlanWash ? it.service_id : null),
          product_id: isProd ? resolvedUuid : undefined
        };
      });

      const isPlanRedemptionCheck = (
        finalTotalAmount === 0 ||
        (activePayments.length === 1 && (activePayments[0].method === 'Plan Beauty' || activePayments[0].method === 'Plan')) ||
        (hasPlanWash && finalTotalAmount === 0) ||
        finalMetodoPago === 'Plan Beauty'
      ) && !isCreditoFiscal;

      const defaultCommercialType = isCreditoFiscal
        ? 'B01'
        : (selectedComprobanteType && selectedComprobanteType !== 'NONE'
          ? selectedComprobanteType
          : resolveDefaultConsumoType(sequenceAvailability));
      const ncfTypeToSend = isPlanRedemptionCheck ? 'NONE' : (chosenNcfType !== null && chosenNcfType !== undefined ? chosenNcfType : defaultCommercialType);
      const rncToSend = customRnc !== null && customRnc !== undefined ? customRnc : (isCreditoFiscal ? clientRncInput.trim() : '');
      const razonSocialToSend = customRazonSocial !== null && customRazonSocial !== undefined ? customRazonSocial : (isCreditoFiscal ? clientRazonSocialInput.trim() : '');

      let checkoutRes = null;
      try {
        checkoutRes = await dataService.checkoutTicket(ticketIdToUse, {
          subtotal: grossSubtotal,
          descuento: totalDiscounts,
          itbis: itbisAmount,
          total: finalTotalAmount,
          monto_recibido: finalMontoRecibido,
          devuelta: finalDevuelta,
          metodo_pago: finalMetodoPago,
          items_detail: canonicalLineItems,
          applied_payments: sanitizedAppliedPayments,
          client_id: finalClientId,
          client_name: finalClientName,
          salon_id: salonId,
          cash_register_id: activeRegister?.id || null,
          employee_consumption: empCons,
          gift_card_redemption: gcRedemption,
          ncf_type: ncfTypeToSend,
          rnc_cliente: rncToSend,
          rzn_soc_cliente: razonSocialToSend,
          admin_pin: lastAuthorizedAdminPinRef.current || undefined
        });
      } catch (err) {
        const isAlreadyBilled = err.code === 'VISIT_ALREADY_BILLED' || err.data?.code === 'VISIT_ALREADY_BILLED';
        if (isAlreadyBilled) {
          alert(`⚠️ ${err.data?.message || err.message || 'Esta visita ya fue facturada previamente.'}\n\nComprobante e-NCF: ${err.data?.ncf || 'Emitido'}\nEl POS se reiniciará para la siguiente clienta.`);
          resetPosToBlankState();
          await fetchPendingTickets();
          return;
        }

        const isFiscalRejection = (err.status === 409 && !isAlreadyBilled) ||
          err.code === 'FISCAL_SEQUENCES_EXHAUSTED' ||
          err.code === 'NCF_SEQUENCE_EXHAUSTED' ||
          err.code === 'NCF_SEQUENCE_EXPIRED' ||
          err.code === 'NCF_SEQUENCE_NOT_CONFIGURED' ||
          err.code === 'NCF_ECF_INTEGRATION_REQUIRED' ||
          err.code === 'LOTE_AGOTADO' ||
          err.code === 'LOTE_VENCIDO' ||
          err.code === 'LOTE_INACTIVO' ||
          err.code === 'LOTE_NO_AUTORIZADO' ||
          err.code === 'LOTE_INEXISTENTE' ||
          err.code === 'ERROR_CORRESPONDENCIA_TIPO' ||
          (err.data && (err.data.code === 'FISCAL_SEQUENCES_EXHAUSTED' || String(err.data.code || '').startsWith('LOTE_') || String(err.data.code || '').startsWith('NCF_')));

        if (isFiscalRejection) {
          setBlockedSequenceInfo({
            tipo_comprobante: err.data?.tipo_comprobante || ncfTypeToSend,
            nombre_comprobante: err.data?.nombre_comprobante || (ncfTypeToSend === 'E31' ? 'Factura de Crédito Fiscal Electrónico (E31)' : 'Factura de Consumo Electrónica (E32)'),
            message: err.data?.message || err.message,
            code: err.data?.code || err.code,
            ticket_id: ticketIdToUse,
            ticket_number: err.data?.ticket_number || selectedTicket?.ticket_number
          });
          setShowBlockedSequenceModal(true);
          await fetchSequenceAvailability();
          await fetchPendingTickets();
          return;
        }
        throw err;
      }

      // Refresh active cash register movements immediately
      if (activeRegister?.id) {
        await fetchRegisterMovements(activeRegister.id);
      }

      // Update remaining washes balance immediately
      if (hasPlanWash && activePlans.length > 0) {
        const updatedPlans = [...activePlans];
        updatedPlans[0] = {
          ...updatedPlans[0],
          remaining_washes: Math.max(0, (updatedPlans[0].remaining_washes ?? 4) - 1),
          used_washes: (updatedPlans[0].used_washes || 0) + 1
        };
        setActivePlans(updatedPlans);
      }

      await loadClientVisitsHistory(finalClientId || finalClientName);

      const finalizedInvoiceObj = {
        id: checkoutRes?.id || ticketIdToUse,
        ticket_number: checkoutRes?.ticket_number || selectedTicket?.ticket_number || ticketIdToUse,
        status: 'Facturado',
        visited_at: new Date().toISOString(),
        client_id: finalClientId,
        client_name: finalClientName,
        rnc_cliente: rncToSend,
        rzn_soc_cliente: razonSocialToSend,
        metodo_pago: finalMetodoPago,
        applied_payments: sanitizedAppliedPayments,
        monto_recibido: finalMontoRecibido,
        devuelta: finalDevuelta,
        items_detail: canonicalLineItems,
        subtotal: checkoutRes?.subtotal ?? grossSubtotal,
        descuento: checkoutRes?.descuento ?? totalDiscounts,
        itbis: checkoutRes?.itbis ?? itbisAmount,
        total: checkoutRes?.total ?? finalTotalAmount,
        ncf: checkoutRes?.ncf || null,
        ncf_type: ncfTypeToSend !== 'NONE' ? ncfTypeToSend : null,
        ncf_name: checkoutRes?.ncf_name || null,
        dgii_track_id: checkoutRes?.track_id || null,
        codigo_seguridad_ecf: checkoutRes?.codigo_seguridad || null,
        branch_name: salonsList.find((s) => String(s.id) === String(salonId))?.name || '',
      };

      setShowOtpVerificationModal(false);
      setShowOtpModal(false);
      resetPosToBlankState();
      setPrintableInvoiceData(finalizedInvoiceObj);
      setAutoPrintInvoice(true);
      setShowInvoicePrintModal(true);

      await fetchSequenceAvailability();
      await fetchPendingTickets();
      await fetchTopServices();
    } catch (err) {
      alert('Error al finalizar factura: ' + err.message);
    } finally {
      checkoutInFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleConfirmVoidVisit = async () => {
    if (!targetVisitToVoid) return;
    const finalReason = voidReasonCategory === 'Otro' ? voidCustomReason.trim() : `${voidReasonCategory}${voidCustomReason ? `: ${voidCustomReason.trim()}` : ''}`;
    if (!finalReason) {
      alert('Por favor indica el motivo de la anulación.');
      return;
    }

    setIsSubmittingVoid(true);
    try {
      await dataService.voidVisit(targetVisitToVoid.id, {
        reason: finalReason,
        voided_by: voidUser.trim() || getLoggedUserName()
      });

      alert(`✅ Factura #${targetVisitToVoid.ticket_number || targetVisitToVoid.id} anulada exitosamente.\n\nSe ha generado el registro inmutable de auditoría y ajustado el cuadre de caja.`);
      setShowVoidModal(false);
      setTargetVisitToVoid(null);
      setVoidCustomReason('');

      // Refresh history & tickets
      if (clientFound?.id || clientFound?.nombre) {
        await loadClientVisitsHistory(clientFound.id || clientFound.nombre);
      }
      await fetchPendingTickets();
      if (activeRegister) {
        await fetchRegisterMovements(activeRegister.id);
        const invs = await dataService.getCashRegisterInvoices(activeRegister.id).catch(() => []);
        setCajaInvoices(invs);
      }
    } catch (err) {
      alert('Error al anular factura: ' + err.message);
    } finally {
      setIsSubmittingVoid(false);
    }
  };

  // Scope principal hoisted to line 290 to prevent TDZ

  return (
    <div style={{ maxWidth: '100%', width: '100%', margin: '0 auto', padding: '0', boxSizing: 'border-box', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', background: '#ffffff', minHeight: '100%' }}>

      {/* HEADER / PAGE CONTROL BAR - CLEAN & ORGANIZED */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1.25rem', width: '100%', boxSizing: 'border-box', gap: '0.75rem', flexWrap: 'wrap', borderBottom: '1px solid #e4e4e7', background: '#ffffff' }}>
        {/* BRANCH / LOCALIDAD SELECTOR */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', background: '#f8fafc', padding: '0.4rem 0.75rem', borderRadius: '12px', border: '1.5px solid #cbd5e1' }}>
          <span style={{ fontSize: '0.9rem' }}>🏢</span>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: '0.625rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Sucursal
            </span>
            <select
              value={String(salonId ?? '')}
              onChange={(e) => {
                const selectedVal = e.target.value;
                const matched = salonsList.find(s => String(s.id) === String(selectedVal));
                const newId = matched ? matched.id : selectedVal;
                setSalonId(newId);
                setSelectedTicket(null);
                setLineItems([]);
                setClientFound(null);
              }}
              disabled={!canSwitchBranch}
              style={{
                background: 'transparent',
                border: 'none',
                fontSize: '0.85rem',
                fontWeight: 800,
                color: '#0f172a',
                cursor: canSwitchBranch ? 'pointer' : 'default',
                outline: 'none',
                padding: 0
              }}
            >
              {salonsList.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeRegister ? (
          <div
            onClick={async () => {
              if (activeRegister?.id) {
                await fetchRegisterMovements(activeRegister.id);
              }
              setShowRegisterDetailsModal(true);
            }}
            style={{ background: '#065f46', border: '1.5px solid #10b981', padding: '0.5rem 1rem', borderRadius: '12px', color: '#ffffff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.6rem' }}
            title="Haz clic para ver detalles de la caja o realizar el cierre manual"
          >
            <CheckCircle2 size={18} style={{ color: '#34d399' }} />
            <div>
              <span style={{ display: 'block', fontSize: '0.65rem', color: '#a7f3d0', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>
                Caja Activa
              </span>
              <span style={{ fontSize: '0.85rem', fontWeight: 800 }}>{activeRegister.register_number || 'Jornada Abierta'}</span>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setShowRegisterOpenModal(true)}
            style={{ background: '#be185d', color: '#ffffff', border: 'none', padding: '0.65rem 1.25rem', borderRadius: '12px', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          >
            <LockIcon size={16} />
            <span>Abrir Caja de Jornada</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowPendingTicketsModal(true)}
          style={{
            background: pendingTickets.length > 0 ? '#fff1f2' : '#ffffff',
            color: pendingTickets.length > 0 ? '#be185d' : '#475569',
            border: `1.5px solid ${pendingTickets.length > 0 ? '#fbcfe8' : '#cbd5e1'}`,
            padding: '0.65rem 1.1rem',
            borderRadius: '12px',
            fontWeight: 800,
            fontSize: '0.85rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            boxShadow: '0 2px 6px rgba(0,0,0,0.03)'
          }}
          title="Ver tickets pendientes en atención"
        >
          <span style={{ fontSize: '1rem' }}>🎫</span>
          <span>Tickets Pendientes</span>
          <span style={{
            background: pendingTickets.length > 0 ? '#be185d' : '#94a3b8',
            color: '#ffffff',
            fontSize: '0.75rem',
            fontWeight: 900,
            padding: '2px 7px',
            borderRadius: '20px',
            marginLeft: '2px'
          }}>
            {pendingTickets.length}
          </span>
        </button>

        <button
          type="button"
          onClick={handleOpenCajaInvoices}
          style={{ background: '#0f172a', color: '#ffffff', border: 'none', padding: '0.65rem 1.1rem', borderRadius: '12px', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.45rem', boxShadow: '0 2px 6px rgba(15,23,42,0.18)' }}
          title="Ver las facturas emitidas únicamente en la caja abierta actual"
        >
          <Receipt size={16} />
          <span>Ver Facturas</span>
        </button>

        <button
          onClick={() => {
            if (activeTicketMode === 'ticket_turno') {
              setShowTurnTicketModal(true);
              return;
            }
            if (!activeRegister) {
              alert('🔒 DEBE ABRIR LA CAJA DE JORNADA PRIMERO\n\nNo se pueden generar nuevos tickets si no existe una caja abierta en esta sucursal.');
              setShowRegisterOpenModal(true);
              return;
            }
            setShowNewTicketModal(true);
          }}
          style={{ background: '#be185d', color: '#ffffff', border: 'none', padding: '0.65rem 1.25rem', borderRadius: '12px', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem', boxShadow: '0 4px 12px rgba(190,24,93,0.25)' }}
        >
          <PlusCircle size={18} />
          <span>+ Generar Nuevo Ticket</span>
        </button>
      </div>

      {/* PERSISTENT ADMINISTRATIVE ALERTS FOR DGII SEQUENCES */}
      {sequenceAvailability?.alerts && sequenceAvailability.alerts.length > 0 && (
        <div style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.4rem', background: '#ffffff', borderBottom: '1px solid #f1f5f9' }}>
          {sequenceAvailability.alerts.map((al, idx) => {
            const isExhausted = al.level === 'exhausted';
            const isCritical = al.level?.startsWith('critical') || al.level === 'critical_2' || al.level === 'critical_5';
            const bg = isExhausted ? '#fef2f2' : (isCritical ? '#fff7ed' : '#fefce8');
            const border = isExhausted ? '#f87171' : (isCritical ? '#fdba74' : '#fde047');
            const color = isExhausted ? '#991b1b' : (isCritical ? '#9a3412' : '#854d0e');
            const icon = isExhausted ? <ShieldAlert size={18} style={{ color: '#dc2626', flexShrink: 0 }} /> : <AlertTriangle size={18} style={{ color: isCritical ? '#ea580c' : '#ca8a04', flexShrink: 0 }} />;

            return (
              <div
                key={idx}
                style={{
                  background: bg,
                  border: `1.5px solid ${border}`,
                  borderRadius: '10px',
                  padding: '0.55rem 0.9rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.03)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  {icon}
                  <span style={{ fontSize: '0.825rem', fontWeight: 800, color: color }}>
                    {al.message}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 900, background: '#ffffff', color: color, padding: '2px 8px', borderRadius: '6px', border: `1px solid ${border}` }}>
                    {al.disponibles} restantes
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MAIN 3-COLUMN LAYOUT WITH SEAMLESS WHITE BACKGROUND & SINGLE DIVIDING LINES */}
      <div style={{ display: 'grid', gridTemplateColumns: '320px minmax(0, 1fr) 340px', gap: 0, alignItems: 'stretch', width: '100%', height: 'calc(100vh - 120px)', minHeight: '620px', boxSizing: 'border-box', background: '#ffffff' }}>

        {/* ================= COLUMN 1: CLIENT SEARCH & DETAILED PROFILE ================= */}
        {(() => {
          const currentClientName = clientFound?.nombre || clientFound?.name || selectedTicket?.client_name || '';
          const isClientSelected = Boolean(clientFound || selectedTicket);
          const avatarUrl = getClientAvatar(clientFound);
          const birthdayInfo = getBirthdayCountdown(clientFound);
          const renewalDate = getRenewalDateText();
          const lastVisitText = getLastVisitText();
          const benefitsCount = getBenefitsCount();
          const isGuestClient = Boolean(
            !isEmployeeClient && (
              !clientFound ||
              clientFound?.id === 'INVITADO' ||
              clientFound?.es_invitado ||
              selectedTicket?.client_id === 'INVITADO' ||
              String(clientFound?.id || '').startsWith('INVITADO')
            )
          );
          const hasActivePlan = Boolean(!isGuestClient && !isEmployeeClient && activePlans && activePlans.length > 0);
          const isPendingPayment = Boolean(
            !isGuestClient && !isEmployeeClient && (
              clientFound?.status === 'Pending_Payment' ||
              clientFound?.status === 'Pending_Retry' ||
              clientFound?.status === 'Suspended' ||
              clientFound?.status === 'Past_Due' ||
              clientFound?.status === 'Suspendido' ||
              clientFound?.status === 'Pendiente' ||
              (clientContracts && clientContracts.length > 0 && clientContracts.some(c =>
                c.status === 'Pending_Payment' ||
                c.status === 'Pending_Retry' ||
                c.status === 'Suspended' ||
                c.status === 'Past_Due' ||
                c.status === 'Suspendido' ||
                c.status === 'Pendiente'
              ) && (!activePlans || activePlans.length === 0))
            )
          );
          const isContractCancelled = Boolean(
            !isGuestClient && !isEmployeeClient && !isPendingPayment && (
              clientFound?.status === 'Cancelled' ||
              clientFound?.status === 'Cancelado' ||
              (clientContracts && clientContracts.length > 0 && clientContracts.some(c => c.status === 'Cancelled' || c.status === 'Cancelado') && (!activePlans || activePlans.length === 0))
            )
          );

          return (
            <div style={{ background: '#ffffff', borderRight: '1px solid #e4e4e7', padding: '1.25rem', width: '100%', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '0.85rem', overflowY: 'auto' }}>

              {/* TOP HEADER & SEARCH */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>
                  Cliente
                </h3>
                {isClientSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      setClientFound(null);
                      setSelectedTicket(null);
                      setLineItems([]);
                      setAppliedPayments([]);
                      setActivePlans([]);
                      setClientContracts([]);
                      setClientVisitsHistory([]);
                      setIsEditingGeneralName(false);
                      setClientSearchTerm('');
                      setMontoRecibido('');
                      setPendingDiscountItem(null);
                      setIsAdminAuthorized(false);
                      setIsCreditoFiscal(false);
                      setSelectedComprobanteType(resolveDefaultConsumoType(sequenceAvailability));
                      setClientRncInput('');
                      setClientRazonSocialInput('');
                    }}
                    style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', color: '#64748b', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', borderRadius: '8px', padding: '0.25rem 0.6rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                    title="Cambiar cliente"
                  >
                    <span>Cambiar</span>
                    <X size={14} />
                  </button>
                )}
              </div>

              {!isClientSelected ? (
                /* EMPTY STATE: NO CLIENT SELECTED */
                <div style={{
                  padding: '3rem 1rem',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.85rem',
                  flex: 1,
                  background: '#fafafa',
                  borderRadius: '20px',
                  border: '1.5px dashed #e4e4e7',
                  margin: '0.5rem 0'
                }}>
                  <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#f4f4f5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.8rem' }}>
                    🎫
                  </div>
                  <div>
                    <h4 style={{ margin: '0 0 0.35rem', fontSize: '0.95rem', fontWeight: 800, color: '#0f172a' }}>
                      Sin cliente seleccionado
                    </h4>
                    <p style={{ margin: 0, fontSize: '0.775rem', color: '#64748b', lineHeight: 1.4 }}>
                      {activeTicketMode === 'ticket_turno'
                        ? 'Selecciona un cliente para facturar en caja o usa + Generar Nuevo Ticket arriba para emitir un Ticket de Turno.'
                        : <>Selecciona un ticket pendiente o presiona <strong>+ Generar Nuevo Ticket</strong> en la barra superior.</>}
                    </p>
                    {activeTicketMode === 'ticket_turno' && (
                      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                        <button
                          type="button"
                          onClick={() => {
                            if (!activeRegister) {
                              alert('🔒 DEBE ABRIR LA CAJA DE JORNADA PRIMERO\n\nNo se puede iniciar cobro si no existe una caja abierta en esta sucursal.');
                              setShowRegisterOpenModal(true);
                              return;
                            }
                            setClientFound({ id: 'INVITADO', nombre: 'Cliente General', name: 'Cliente General', es_invitado: true });
                            setIsCreditoFiscal(false);
                            setSelectedComprobanteType(resolveDefaultConsumoType(sequenceAvailability));
                          }}
                          style={{ padding: '0.5rem 0.85rem', borderRadius: '10px', border: 'none', background: '#09090b', color: '#ffffff', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Cobro Rápido (Cliente General)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!activeRegister) {
                              alert('🔒 DEBE ABRIR LA CAJA DE JORNADA PRIMERO\n\nNo se puede iniciar cobro si no existe una caja abierta en esta sucursal.');
                              setShowRegisterOpenModal(true);
                              return;
                            }
                            setShowNewTicketModal(true);
                          }}
                          style={{ padding: '0.5rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Buscar / Seleccionar Cliente
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div style={{
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '24px',
                  padding: '1.25rem 1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  boxShadow: '0 4px 15px rgba(0,0,0,0.03)',
                  boxSizing: 'border-box',
                  width: '100%'
                }}>

                  {/* AVATAR */}
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.35rem' }}>
                    <div style={{
                      width: '72px',
                      height: '72px',
                      borderRadius: '50%',
                      background: '#fdf2f8',
                      border: '2.5px solid #fbcfe8',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      boxShadow: '0 4px 12px rgba(190, 24, 93, 0.1)'
                    }}>
                      {avatarUrl ? (
                        <img src={avatarUrl} alt={currentClientName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <User size={34} color="#be185d" />
                      )}
                    </div>
                  </div>

                  {/* CLIENT NAME & EDIT ACTION FOR GENERAL CLIENTS */}
                  {isEditingGeneralName ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center', marginBottom: '0.2rem' }}>
                      <input
                        type="text"
                        value={tempGeneralName}
                        onChange={(e) => setTempGeneralName(e.target.value)}
                        placeholder="Nombre cliente..."
                        autoFocus
                        style={{
                          fontSize: '0.95rem',
                          fontWeight: 800,
                          padding: '0.25rem 0.5rem',
                          borderRadius: '8px',
                          border: '1.5px solid #be185d',
                          outline: 'none',
                          textAlign: 'center',
                          width: '180px'
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleSaveGeneralName}
                        style={{ background: '#be185d', border: 'none', color: '#ffffff', borderRadius: '8px', padding: '0.3rem 0.6rem', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', textAlign: 'center', marginBottom: '0.15rem' }}>
                      <h4 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0f172a', wordBreak: 'break-word', lineHeight: 1.2 }}>
                        {currentClientName || 'Cliente General'}
                      </h4>
                      {isGuestClient && (
                        <button
                          type="button"
                          onClick={() => {
                            setTempGeneralName(currentClientName || '');
                            setIsEditingGeneralName(true);
                          }}
                          title="Editar nombre"
                          style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', borderRadius: '6px', padding: '3px 5px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                        >
                          <Edit3 size={12} />
                        </button>
                      )}
                    </div>
                  )}

                  {/* PLAN STATUS PILL BADGE */}
                  <div style={{ textAlign: 'center', marginBottom: '0.25rem' }}>
                    <div style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      background: isEmployeeClient
                        ? '#eff6ff'
                        : (isGuestClient
                          ? '#f1f5f9'
                          : (hasActivePlan
                            ? '#fdf4ff'
                            : (!isGuestClient && isPendingPayment
                              ? '#fffbeb'
                              : (!isGuestClient && isContractCancelled
                                ? '#fee2e2'
                                : '#f8fafc')))),
                      border: isEmployeeClient
                        ? '1px solid #bfdbfe'
                        : (isGuestClient
                          ? '1px solid #e2e8f0'
                          : (hasActivePlan
                            ? '1px solid #fce7f3'
                            : (!isGuestClient && isPendingPayment
                              ? '1.5px solid #fde68a'
                              : (!isGuestClient && isContractCancelled
                                ? '1.5px solid #fca5a5'
                                : '1px solid #e2e8f0')))),
                      color: isEmployeeClient
                        ? '#1d4ed8'
                        : (isGuestClient
                          ? '#475569'
                          : (hasActivePlan
                            ? '#c026d3'
                            : (!isGuestClient && isPendingPayment
                              ? '#b45309'
                              : (!isGuestClient && isContractCancelled
                                ? '#dc2626'
                                : '#64748b')))),
                      fontSize: '0.8rem',
                      fontWeight: 800,
                      padding: '0.3rem 0.9rem',
                      borderRadius: '9999px'
                    }}>
                      {isEmployeeClient && <span style={{ fontSize: '0.85rem' }}>💼</span>}
                      {isGuestClient && <span style={{ fontSize: '0.85rem' }}>👤</span>}
                      {hasActivePlan && <span style={{ fontSize: '0.85rem' }}>✨</span>}
                      {!isGuestClient && isPendingPayment && !hasActivePlan && <span style={{ fontSize: '0.85rem' }}>⚠️</span>}
                      {!isGuestClient && isContractCancelled && !isPendingPayment && !hasActivePlan && <span style={{ fontSize: '0.85rem' }}>🚫</span>}
                      {!isEmployeeClient && !isGuestClient && !hasActivePlan && !isPendingPayment && !isContractCancelled && <span style={{ fontSize: '0.85rem' }}>👤</span>}
                      <span>
                        {isEmployeeClient
                          ? 'Colaborador / Empleado'
                          : (isGuestClient
                            ? 'Cliente General'
                            : (hasActivePlan
                              ? 'Membresía Activo'
                              : (!isGuestClient && isPendingPayment
                                ? 'Suspendido falta de pago'
                                : (!isGuestClient && isContractCancelled
                                  ? 'Suscripción Cancelada'
                                  : 'Cliente Registrado'))))}
                      </span>
                    </div>
                  </div>

                  {hasProPlan ? (
                    <>
                      {/* MIDDLE CARD: BENEFICIOS DISPONIBLES & VER DETALLES */}
                      <div style={{
                        background: isGuestClient ? '#f8fafc' : (isPendingPayment ? '#fffbeb' : (isContractCancelled ? '#fff5f5' : '#fbf8fe')),
                        border: isGuestClient ? '1px solid #e2e8f0' : (isPendingPayment ? '1.5px solid #fde68a' : (isContractCancelled ? '1.5px solid #fecaca' : '1px solid #f3e8ff')),
                        borderRadius: '20px',
                        padding: '1.25rem 1rem',
                        margin: '1.1rem 0 0.85rem 0',
                        textAlign: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}>
                        <span style={{
                          fontSize: '2.85rem',
                          fontWeight: 900,
                          color: isGuestClient ? '#64748b' : (isPendingPayment ? '#d97706' : (isContractCancelled ? '#dc2626' : '#9333ea')),
                          lineHeight: 1
                        }}>
                          {isGuestClient ? 0 : benefitsCount}
                        </span>

                        <span style={{
                          fontSize: '0.725rem',
                          fontWeight: 800,
                          color: isGuestClient ? '#64748b' : (isPendingPayment ? '#b45309' : (isContractCancelled ? '#b91c1c' : '#6b7280')),
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase'
                        }}>
                          {isGuestClient ? 'SIN MEMBRESÍA ACTIVO' : (isPendingPayment ? 'BENEFICIOS DISPONIBLES (SUSPENDIDO)' : (isContractCancelled ? 'BENEFICIOS DISPONIBLES (CANCELADO)' : (benefitsCount === 1 ? 'BENEFICIO DISPONIBLE' : 'BENEFICIOS DISPONIBLES')))}
                        </span>

                        <button
                          type="button"
                          onClick={() => setShowPlanDetailsModal(true)}
                          style={{
                            marginTop: '0.55rem',
                            background: '#ffffff',
                            border: isGuestClient ? '1.5px solid #cbd5e1' : (isPendingPayment ? '1.5px solid #f59e0b' : (isContractCancelled ? '1.5px solid #f87171' : '1.5px solid #a855f7')),
                            color: isGuestClient ? '#64748b' : (isPendingPayment ? '#d97706' : (isContractCancelled ? '#dc2626' : '#7c3aed')),
                            padding: '0.45rem 1.35rem',
                            borderRadius: '9999px',
                            fontSize: '0.825rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            boxShadow: isGuestClient ? '0 2px 6px rgba(0, 0, 0, 0.05)' : (isPendingPayment ? '0 2px 6px rgba(245, 158, 11, 0.12)' : (isContractCancelled ? '0 2px 6px rgba(239, 68, 68, 0.12)' : '0 2px 6px rgba(168, 85, 247, 0.12)')),
                            transition: 'all 0.15s ease'
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = isGuestClient ? '#64748b' : (isPendingPayment ? '#d97706' : (isContractCancelled ? '#dc2626' : '#7c3aed'));
                            e.currentTarget.style.color = '#ffffff';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = '#ffffff';
                            e.currentTarget.style.color = isGuestClient ? '#64748b' : (isPendingPayment ? '#d97706' : (isContractCancelled ? '#dc2626' : '#7c3aed'));
                          }}
                        >
                          <Eye size={16} />
                          <span>{isGuestClient ? 'Ver detalles' : (isPendingPayment ? 'Ver detalle de suspensión' : (isContractCancelled ? 'Ver detalle de cancelación' : 'Ver detalles'))}</span>
                        </button>
                      </div>

                      {/* DETAIL LIST ROW 1: ESTADO DEL PLAN */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.85rem',
                        padding: '0.85rem 0.25rem',
                        borderTop: '1px solid #f3f4f6'
                      }}>
                        <div style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          background: isGuestClient ? '#f1f5f9' : (hasActivePlan ? '#dcfce7' : (isPendingPayment ? '#fef3c7' : (isContractCancelled ? '#fee2e2' : '#f1f5f9'))),
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}>
                          {isGuestClient ? (
                            <AlertCircle size={22} color="#64748b" />
                          ) : hasActivePlan ? (
                            <CheckCircle2 size={22} color="#16a34a" />
                          ) : isPendingPayment ? (
                            <AlertTriangle size={22} color="#d97706" />
                          ) : isContractCancelled ? (
                            <XCircle size={22} color="#dc2626" />
                          ) : (
                            <AlertCircle size={22} color="#64748b" />
                          )}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: '0.925rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>
                            {isGuestClient ? 'Sin suscripción activa' : (hasActivePlan ? 'Beneficios renovados' : (isPendingPayment ? 'Suspendido falta de pago' : (isContractCancelled ? 'Suscripción Cancelada' : 'Sin suscripción activa')))}
                          </span>
                          <span style={{ fontSize: '0.8rem', color: isGuestClient ? '#64748b' : (isPendingPayment ? '#b45309' : (isContractCancelled ? '#dc2626' : '#64748b')), fontWeight: (!isGuestClient && (isPendingPayment || isContractCancelled)) ? 700 : 500, marginTop: '2px' }}>
                            {isGuestClient ? 'Cliente General / No registrado' : ((isPendingPayment || isContractCancelled || hasActivePlan) ? renewalDate : 'Sin membresía activa')}
                          </span>
                        </div>
                      </div>

                      {/* DETAIL LIST ROW 2: CUMPLEAÑOS */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.85rem',
                        padding: '0.85rem 0.25rem',
                        borderTop: '1px solid #f3f4f6'
                      }}>
                        <div style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          background: '#ffe4e6',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}>
                          <Cake size={20} color="#e11d48" />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: '0.925rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>
                            {birthdayInfo.text || 'Cumpleaños en 14 días'}
                          </span>
                        </div>
                      </div>

                      {/* DETAIL LIST ROW 3: ÚLTIMA VISITA */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.85rem',
                        padding: '0.85rem 0.25rem',
                        borderTop: '1px solid #f3f4f6'
                      }}>
                        <div style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          background: '#e0f2fe',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}>
                          <ClockIcon size={20} color="#0284c7" />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: '0.925rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>
                            {lastVisitText}
                          </span>
                        </div>
                      </div>

                      {/* FOOTER ACTION: REGISTER GENERAL CLIENT FORMALLY */}
                      {isGuestClient && (
                        <div style={{ marginTop: '0.85rem', paddingTop: '0.75rem', borderTop: '1px solid #f3f4f6' }}>
                          <button
                            type="button"
                            onClick={() => navigate(`/registro-cliente?name=${encodeURIComponent(currentClientName || '')}`)}
                            style={{
                              width: '100%',
                              background: '#be185d',
                              border: 'none',
                              color: '#ffffff',
                              borderRadius: '12px',
                              padding: '0.65rem 0.85rem',
                              fontWeight: 800,
                              fontSize: '0.825rem',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.4rem',
                              boxShadow: '0 4px 12px rgba(190, 24, 93, 0.25)'
                            }}
                          >
                            <UserPlus size={16} />
                            <span>+ Registrar Nuevo Cliente</span>
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '16px',
                      padding: '1rem',
                      marginTop: '1rem',
                      textAlign: 'center'
                    }}>
                      <span style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>
                        {isEmployeeClient ? 'Facturación a Colaborador' : 'Facturación Directa POS'}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                        {isEmployeeClient ? 'Descuento de empleado habilitado' : 'Consumidor Final / Atención Rápida'}
                      </span>
                    </div>
                  )}

                </div>
              )}

            </div>
          );
        })()}

        {/* ================= COLUMN 2: SERVICES CATALOG & SELECTED LINE ITEMS ================= */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0, minWidth: 0, overflow: 'hidden', width: '100%', height: '100%', boxSizing: 'border-box', borderRight: '1px solid #e4e4e7', background: '#ffffff' }}>

          {/* TOP SECTION: AGREGA SERVICIOS (SEARCH DRIVEN + QUICK ACCESS) */}
          <div style={{ background: '#ffffff', borderBottom: '1px solid #e4e4e7', padding: '1rem 1.25rem', width: '100%', boxSizing: 'border-box', flexShrink: 0 }}>
            <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '0.95rem', fontWeight: 800, color: '#18181b' }}>
              Agrega servicios
            </h3>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                placeholder="Buscar servicio por nombre..."
                value={searchTerm}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setTimeout(() => setIsSearchFocused(false), 250)}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ width: '100%', padding: '0.65rem 2.2rem 0.65rem 0.85rem', borderRadius: '12px', border: isSearchFocused ? '2px solid #be185d' : '1px solid #cbd5e1', fontSize: '0.85rem', fontWeight: 600, outline: 'none', background: '#ffffff', transition: 'all 0.2s ease' }}
              />
              <Search size={18} style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: isSearchFocused ? '#be185d' : '#94a3b8' }} />

              {/* DROPDOWN SERVICES LIST - ONLY SHOWN WHEN SEARCHING / FOCUSED */}
              {(isSearchFocused || searchTerm.trim().length > 0) && (
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '14px', marginTop: '6px', zIndex: 100, maxHeight: '260px', overflowY: 'auto', boxShadow: '0 15px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)' }}>
                  {availableServices
                    .filter(s => !searchTerm.trim() || (s.nombre || '').toLowerCase().includes(searchTerm.toLowerCase()))
                    .map((s, idx) => (
                      <div
                        key={s.id || idx}
                        onMouseDown={() => {
                          addServiceToLineItems(s);
                          setSearchTerm('');
                        }}
                        style={{ padding: '0.75rem 1rem', cursor: 'pointer', borderBottom: '1px solid #f1f5f9', fontSize: '0.825rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                      >
                        <div>
                          <strong style={{ color: '#0f172a', display: 'block', fontWeight: 700 }}>{s.nombre}</strong>
                          <span style={{ fontSize: '0.725rem', color: '#64748b' }}>
                            {s.categoria || 'Servicio'} {s.aplica_itbis === 0 ? '(Exento ITBIS)' : '(18% ITBIS)'}
                          </span>
                        </div>
                        <strong style={{ color: '#be185d', fontSize: '0.9rem', fontWeight: 800 }}>
                          RD$ {(s.precio || s.precioBase || 0).toLocaleString('es-DO')}
                        </strong>
                      </div>
                    ))}
                  {availableServices.filter(s => !searchTerm.trim() || (s.nombre || '').toLowerCase().includes(searchTerm.toLowerCase())).length === 0 && (
                    <div style={{ padding: '1rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.8rem' }}>
                      No se encontraron servicios con ese nombre.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* QUICK ACCESS CHIPS: PRODUCTOS Y SERVICIOS MÁS USADOS */}
            <div style={{ marginTop: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.45rem' }}>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Zap size={13} style={{ color: '#be185d' }} /> Acceso rápido (Más usados)
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <button
                    type="button"
                    onClick={() => scrollFavorites('left')}
                    style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '50%', width: '22px', height: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#475569', cursor: 'pointer', padding: 0 }}
                    title="Desplazar a la izquierda"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollFavorites('right')}
                    style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '50%', width: '22px', height: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#475569', cursor: 'pointer', padding: 0 }}
                    title="Desplazar a la derecha"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
              <div
                ref={favoritesScrollRef}
                onWheel={(e) => {
                  if (favoritesScrollRef.current) {
                    favoritesScrollRef.current.scrollLeft += (e.deltaY || e.deltaX) * 1.2;
                  }
                }}
                className="hide-scrollbar"
                style={{
                  display: 'flex',
                  gap: '0.45rem',
                  overflowX: 'auto',
                  paddingBottom: '0.35rem',
                  scrollBehavior: 'smooth',
                  WebkitOverflowScrolling: 'touch',
                  touchAction: 'pan-x',
                  width: '100%',
                  maxWidth: '100%'
                }}
              >
                {servicesLoading ? (
                  <span style={{ fontSize: '0.78rem', color: '#64748b', padding: '0.4rem 0' }}>Cargando accesos rápidos...</span>
                ) : servicesError ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', color: '#dc2626', padding: '0.4rem 0' }}>
                    <span>Error al cargar servicios del catálogo.</span>
                    <button type="button" onClick={fetchTopServices} style={{ textDecoration: 'underline', background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontWeight: 700 }}>Reintentar</button>
                  </div>
                ) : (quickAccessServices.length === 0 && availableServices.length === 0) ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', color: '#64748b', padding: '0.4rem 0' }}>
                    <span>Agrega servicios al Catálogo para configurar tus accesos rápidos.</span>
                    <Link to="/servicios" style={{ color: '#9333ea', textDecoration: 'underline', fontWeight: 700 }}>
                      Ir al Catálogo
                    </Link>
                  </div>
                ) : (
                  (quickAccessServices.length > 0 ? quickAccessServices : availableServices).slice(0, 20).map((srv, idx) => {
                    const nameLower = (srv.nombre || '').toLowerCase();
                    let iconEmoji = '✨';
                    if (nameLower.includes('lavado')) iconEmoji = '🧴';
                    else if (nameLower.includes('corte')) iconEmoji = '✂️';
                    else if (nameLower.includes('tinte')) iconEmoji = '🎨';
                    else if (nameLower.includes('tratamiento') || nameLower.includes('ampolla')) iconEmoji = '💆‍♀️';
                    else if (nameLower.includes('manicura') || nameLower.includes('uñas')) iconEmoji = '💅';
                    else if (nameLower.includes('pedicura')) iconEmoji = '🦶';
                    else if (nameLower.includes('maquillaje')) iconEmoji = '💄';
                    else if (nameLower.includes('shampoo') || nameLower.includes('aceite') || nameLower.includes('crema')) iconEmoji = '🛍️';

                    return (
                      <button
                        key={srv.id || idx}
                        type="button"
                        onClick={() => addServiceToLineItems(srv)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          padding: '0.45rem 0.85rem',
                          borderRadius: '99px',
                          background: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          color: '#0f172a',
                          fontSize: '0.775rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          transition: 'all 0.15s ease',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                          flexShrink: 0
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = '#be185d';
                          e.currentTarget.style.color = '#ffffff';
                          e.currentTarget.style.borderColor = '#be185d';
                          e.currentTarget.style.transform = 'translateY(-1px)';
                          e.currentTarget.style.boxShadow = '0 4px 8px -1px rgba(190, 24, 93, 0.25)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = '#f8fafc';
                          e.currentTarget.style.color = '#0f172a';
                          e.currentTarget.style.borderColor = '#cbd5e1';
                          e.currentTarget.style.transform = 'translateY(0)';
                          e.currentTarget.style.boxShadow = '0 1px 2px rgba(0,0,0,0.03)';
                        }}
                      >
                        <span style={{ fontSize: '0.85rem' }}>{iconEmoji}</span>
                        <span>{srv.nombre}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* BOTTOM SECTION: SERVICIOS SELECCIONADOS TABLE WITH INTERNAL SCROLLBAR */}
          <div style={{ background: '#ffffff', padding: '1.25rem', flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800, color: '#18181b' }}>
                  Servicios seleccionados ({lineItems.length})
                </h3>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                {/* INDICADOR 20% DESCUENTO EMPLEADO (SOLO CUANDO EL TICKET ES DE UN EMPLEADO) */}
                {isEmployeeClient && lineItems.length > 0 && (
                  <div
                    style={{
                      background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)',
                      border: '1.5px solid #3b82f6',
                      color: '#1d4ed8',
                      padding: '0.35rem 0.85rem',
                      borderRadius: '8px',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      boxShadow: '0 2px 5px rgba(59,130,246,0.12)'
                    }}
                    title="Beneficio de colaborador: 20% de descuento aplicado automáticamente en todos los servicios"
                  >
                    <Percent size={13} color="#1d4ed8" />
                    <span>20% Desc. Empleado (Automático)</span>
                  </div>
                )}
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', minHeight: 0, border: '1px solid #f4f4f5', borderRadius: '12px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead style={{ position: 'sticky', top: 0, background: '#ffffff', zIndex: 5 }}>
                  <tr style={{ borderBottom: '1px solid #e4e4e7', textAlign: 'left', color: '#71717a', fontSize: '0.7rem', textTransform: 'uppercase' }}>
                    <th style={{ padding: '0.45rem 0.6rem', fontWeight: 700 }}>Servicio</th>
                    <th style={{ padding: '0.45rem 0.6rem', fontWeight: 700 }}>Empleado</th>
                    <th style={{ padding: '0.45rem 0.6rem', fontWeight: 700, textAlign: 'right' }}>Precio</th>
                    <th style={{ padding: '0.45rem 0.6rem', fontWeight: 700, textAlign: 'center' }}>Cant.</th>
                    <th style={{ padding: '0.45rem 0.6rem', fontWeight: 700, textAlign: 'center' }}>ITBIS</th>
                    <th style={{ padding: '0.45rem 0.6rem', fontWeight: 700, textAlign: 'center' }}>Desc.</th>
                    <th style={{ padding: '0.45rem 0.6rem', fontWeight: 700, textAlign: 'right' }}>Total</th>
                    <th style={{ padding: '0.45rem 0.4rem', width: '26px' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {lineItems.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ padding: '2rem', textAlign: 'center', color: '#a1a1aa' }}>
                        No hay servicios agregados. Selecciona del catálogo o favoritos arriba.
                      </td>
                    </tr>
                  ) : (
                    lineItems.map((item, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid #f4f4f5' }}>
                        <td style={{ padding: '0.65rem', verticalAlign: 'middle' }}>
                          <strong style={{ color: '#18181b', display: 'block', fontSize: '0.8rem', fontWeight: 600 }}>{item.nombre}</strong>
                        </td>
                        <td style={{ padding: '0.65rem', verticalAlign: 'middle' }}>
                          <select
                            value={item.empleado_id || item.empleado || ''}
                            onChange={(e) => handleEmployeeChange(idx, e.target.value)}
                            style={{
                              padding: '0.35rem 0.45rem',
                              borderRadius: '8px',
                              border: !item.empleado_id && !item.empleado ? '1.5px dashed #cbd5e1' : '1px solid #e4e4e7',
                              fontSize: '0.75rem',
                              background: !item.empleado_id && !item.empleado ? '#fff7ed' : '#ffffff',
                              color: !item.empleado_id && !item.empleado ? '#9a3412' : '#0f172a',
                              fontWeight: 700,
                              width: '120px',
                              cursor: 'pointer',
                              outline: 'none'
                            }}
                          >
                            <option value="">Seleccionar...</option>
                            {salonEmployees.map(emp => (
                              <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                            ))}
                          </select>
                        </td>
                        <td style={{ padding: '0.65rem', textAlign: 'right', verticalAlign: 'middle', fontWeight: 600, color: '#18181b', whiteSpace: 'nowrap' }}>
                          {item.isPlanWash || item.precioBase === 0 ? (
                            <span style={{ color: '#be185d', fontWeight: 800, fontSize: '0.725rem', background: '#fdf2f8', padding: '2px 7px', borderRadius: '6px' }}>
                              Incluido
                            </span>
                          ) : (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                              <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>RD$</span>
                              <input
                                type="number"
                                min="0"
                                value={item.precioAplicado !== undefined ? item.precioAplicado : item.precioBase}
                                onChange={(e) => handlePriceChange(idx, e.target.value)}
                                style={{
                                  width: '78px',
                                  padding: '0.25rem 0.35rem',
                                  borderRadius: '6px',
                                  border: '1px solid #cbd5e1',
                                  fontSize: '0.8rem',
                                  fontWeight: 800,
                                  textAlign: 'right',
                                  color: '#0f172a',
                                  background: '#ffffff',
                                  outline: 'none'
                                }}
                                title={`Precio base: RD$ ${item.precioBase}. Subir precio es libre, bajar precio requiere autorización.`}
                              />
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '0.65rem', textAlign: 'center', verticalAlign: 'middle' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', background: '#f4f4f5', borderRadius: '6px', padding: '2px 5px', gap: '5px' }}>
                            <button onClick={() => updateQuantity(idx, -1)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 800, fontSize: '0.8rem' }}>-</button>
                            <span style={{ fontWeight: 800, fontSize: '0.775rem', minWidth: '12px' }}>{item.cantidad}</span>
                            <button onClick={() => updateQuantity(idx, 1)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 800, fontSize: '0.8rem' }}>+</button>
                          </div>
                        </td>
                        <td style={{ padding: '0.65rem', textAlign: 'center', verticalAlign: 'middle' }}>
                          {item.isPlanWash || item.precioBase === 0 ? (
                            <span style={{ color: '#94a3b8', fontSize: '0.725rem', fontWeight: 700 }}>Exento</span>
                          ) : (
                            <select
                              value={item.aplica_itbis === 1 || item.aplica_itbis === true ? '1' : '0'}
                              onChange={(e) => handleItbisChange(idx, e.target.value)}
                              style={{
                                padding: '0.25rem 0.35rem',
                                borderRadius: '6px',
                                border: item.aplica_itbis === 1 || item.aplica_itbis === true ? '1px solid #fbcfe8' : '1px solid #e4e4e7',
                                background: item.aplica_itbis === 1 || item.aplica_itbis === true ? '#fdf2f8' : '#f8fafc',
                                color: item.aplica_itbis === 1 || item.aplica_itbis === true ? '#be185d' : '#64748b',
                                fontSize: '0.725rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                outline: 'none'
                              }}
                            >
                              <option value="0">Exento</option>
                              <option value="1">18% ITBIS</option>
                            </select>
                          )}
                        </td>
                        <td style={{ padding: '0.65rem', textAlign: 'center', verticalAlign: 'middle' }}>
                          {item.isPlanWash || item.precioBase === 0 ? (
                            <span style={{ color: '#94a3b8', fontSize: '0.8rem', fontWeight: 700 }}>-</span>
                          ) : (
                            <select
                              value={item.descuentoPercent !== undefined ? String(item.descuentoPercent) : (item.descuento > 0 && item.precioBase > 0 ? String(Math.round(item.descuento / ((item.precioAplicado !== undefined ? item.precioAplicado : item.precioBase) * (item.cantidad || 1)) * 100)) : "0")}
                              onChange={(e) => handleDiscountChange(idx, e.target.value)}
                              style={{
                                padding: '0.25rem 0.35rem',
                                borderRadius: '6px',
                                border: (item.descuentoPercent && Number(item.descuentoPercent) > 0) ? '1.5px solid #3b82f6' : '1px solid #e4e4e7',
                                background: (item.descuentoPercent && Number(item.descuentoPercent) > 0) ? '#eff6ff' : '#ffffff',
                                color: (item.descuentoPercent && Number(item.descuentoPercent) > 0) ? '#1d4ed8' : '#0f172a',
                                fontWeight: (item.descuentoPercent && Number(item.descuentoPercent) > 0) ? 800 : 500,
                                fontSize: '0.725rem',
                                cursor: 'pointer'
                              }}
                            >
                              <option value="0">0%</option>
                              <option value="5">5%</option>
                              <option value="10">10%</option>
                              <option value="15">15%</option>
                              <option value="20">20%</option>
                              <option value="25">25%</option>
                              <option value="50">50%</option>
                            </select>
                          )}
                        </td>
                        <td style={{ padding: '0.65rem', textAlign: 'right', verticalAlign: 'middle', fontWeight: 800, color: '#18181b', whiteSpace: 'nowrap' }}>
                          {item.isPlanWash || item.precioBase === 0 ? (
                            <span style={{ color: '#be185d', fontWeight: 800 }}>RD$ 0.00</span>
                          ) : (
                            `RD$ ${(((Number(item.precioAplicado || item.precioBase || 0) * (Number(item.cantidad) || 1)) - (Number(item.descuento) || 0))).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`
                          )}
                        </td>
                        <td style={{ padding: '0.65rem', textAlign: 'center', verticalAlign: 'middle' }}>
                          <button onClick={() => removeLineItem(idx)} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer' }}>
                            <X size={15} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* ADD NOTE BUTTON */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.75rem', flexShrink: 0 }}>
              <button
                onClick={() => {
                  const note = prompt('Ingrese una nota para este ticket:', '');
                  if (note) alert(`Nota agregada: ${note}`);
                }}
                style={{ background: '#ffffff', border: '1px solid #e4e4e7', borderRadius: '8px', padding: '0.35rem 0.75rem', fontSize: '0.75rem', fontWeight: 700, color: '#18181b', cursor: 'pointer' }}
              >
                + Agregar nota
              </button>
            </div>
          </div>
        </div>

        {/* ================= COLUMN 3: INVOICE SUMMARY & PAYMENT METHODS ================= */}
        <div style={{ background: '#ffffff', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1.1rem', height: '100%', boxSizing: 'border-box', overflowY: 'auto' }}>

          {/* FACTURA HEADER — muestra foto empleado si es ticket de colaborador */}
          <div style={{ borderBottom: '1px solid #e4e4e7', paddingBottom: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              {isEmployeeClient && (() => {
                const empId = String(selectedTicket?.client_id || '').replace('EMP-', '') || String(clientFound?.id || '').replace('EMP-', '');
                const empObj = employees.find(e => String(e.id) === empId || e.nombre === (clientFound?.nombre || clientFound?.name));
                return empObj?.profile_photo ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{ width: '38px', height: '38px', borderRadius: '50%', overflow: 'hidden', border: '2px solid #3b82f6', flexShrink: 0 }}>
                      <img src={empObj.profile_photo} alt={empObj.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 900, color: '#18181b' }}>
                        Factura {selectedTicket?.ticket_number || 'SD-NUEVA'}
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.7rem', color: '#3b82f6', fontWeight: 700 }}>Colaborador: {empObj.nombre}</p>
                    </div>
                  </div>
                ) : (
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#18181b' }}>
                    Factura {selectedTicket?.ticket_number || 'SD-NUEVA'}
                  </h3>
                );
              })() || (
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#18181b' }}>
                    Factura {selectedTicket?.ticket_number || 'SD-NUEVA'}
                  </h3>
                )}
              <span style={{ fontSize: '0.9rem', color: '#71717a', cursor: 'pointer' }}>⚙️</span>
            </div>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.725rem', color: '#71717a' }}>
              Fecha: {new Date().toLocaleDateString('es-DO')} | {new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>

          {/* FINANCIAL SUB-TOTALS */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.8rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#71717a' }}>
              <span>Subtotal servicios</span>
              <strong style={{ color: '#18181b' }}>RD$ {grossSubtotal.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#71717a' }}>
              <span>Productos</span>
              <strong style={{ color: '#18181b' }}>RD$ 0.00</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: totalDiscounts > 0 ? '#ef4444' : '#71717a' }}>
              <span>Descuentos {planDiscountAmount > 0 ? '(Membresía)' : ''}</span>
              <strong style={{ color: totalDiscounts > 0 ? '#ef4444' : '#71717a' }}>
                - RD$ {totalDiscounts.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#71717a' }}>
              <span>ITBIS (18%)</span>
              <strong style={{ color: '#18181b' }}>RD$ {itbisAmount.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '0.4rem', paddingTop: '0.65rem', borderTop: '1px solid #e4e4e7' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#18181b' }}>TOTAL</span>
              <span style={{ fontSize: '1.45rem', fontWeight: 900, color: '#e11d48', letterSpacing: '-0.5px', whiteSpace: 'nowrap' }}>
                RD$ {finalTotalAmount.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          {/* PAYMENT METHOD CARDS GRID (ORIGINAL FORMAT) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h4 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 800, color: '#0f172a' }}>
                Método de pago
              </h4>
              {appliedPayments.length > 1 && (
                <span style={{ fontSize: '0.725rem', fontWeight: 800, color: '#059669', background: '#ecfdf5', padding: '2px 8px', borderRadius: '6px' }}>
                  {appliedPayments.length} Métodos Activos
                </span>
              )}
            </div>

            {/* ROW 1: Efectivo, Tarjeta, Transferencia */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
              {[
                { key: 'Efectivo', label: 'Efectivo', icon: Banknote },
                { key: 'Tarjeta', label: 'Tarjeta', icon: CreditCard },
                { key: 'Transferencia', label: 'Transferencia', icon: Landmark }
              ].map(({ key, label, icon: Icon }) => {
                const isSelected = appliedPayments.some(p => p.method === key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleToggleMethod(key)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem',
                      padding: '0.75rem 0.35rem',
                      borderRadius: '12px',
                      border: isSelected ? '1.5px solid #10b981' : '1px solid #e2e8f0',
                      background: isSelected ? '#f0fdf4' : '#ffffff',
                      color: isSelected ? '#059669' : '#475569',
                      fontWeight: isSelected ? 700 : 600,
                      fontSize: '0.775rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: isSelected ? '0 2px 8px rgba(16, 185, 129, 0.12)' : 'none'
                    }}
                  >
                    <Icon size={20} color={isSelected ? '#10b981' : '#64748b'} strokeWidth={2} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* ROW 2: Gift Card */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '0.5rem' }}>
              {[
                { key: 'Gift Card', label: 'Gift Card', icon: Gift }
              ].map(({ key, label, icon: Icon }) => {
                const isSelected = appliedPayments.some(p => p.method === key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleToggleMethod(key)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem',
                      padding: '0.65rem 0.35rem',
                      borderRadius: '12px',
                      border: isSelected ? '1.5px solid #10b981' : '1px solid #e2e8f0',
                      background: isSelected ? '#f0fdf4' : '#ffffff',
                      color: isSelected ? '#059669' : '#475569',
                      fontWeight: isSelected ? 700 : 600,
                      fontSize: '0.775rem',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      boxShadow: isSelected ? '0 2px 8px rgba(16, 185, 129, 0.12)' : 'none'
                    }}
                  >
                    <Icon size={18} color={isSelected ? '#10b981' : '#64748b'} strokeWidth={2} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* DYNAMIC APPLIED PAYMENTS BREAKDOWN (EXACT CARD DESIGN AS SCREENSHOT) */}
            {appliedPayments.length === 0 ? (
              <div style={{
                background: '#f8fafc',
                border: '1.5px dashed #cbd5e1',
                borderRadius: '12px',
                padding: '0.85rem',
                textAlign: 'center',
                color: '#64748b',
                fontSize: '0.775rem',
                fontWeight: 600
              }}>
                Selecciona al menos un método de pago arriba.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginTop: '0.15rem' }}>
                {appliedPayments.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '14px',
                      padding: '0.75rem 0.85rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                        <span style={{ fontSize: '0.95rem' }}>
                          {item.method === 'Efectivo' ? '💵' : item.method === 'Tarjeta' ? '💳' : item.method === 'Transferencia' ? '🏦' : '🎁'}
                        </span>
                        <strong style={{ fontSize: '0.825rem', fontWeight: 800, color: '#0f172a' }}>
                          {item.method}
                        </strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAppliedPayment(item.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#e11d48',
                          cursor: 'pointer',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: '2px',
                          padding: '2px 6px',
                          borderRadius: '6px'
                        }}
                      >
                        ✕ Quitar
                      </button>
                    </div>

                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <span style={{
                        position: 'absolute',
                        left: '12px',
                        fontSize: '0.875rem',
                        fontWeight: 800,
                        color: '#0f172a',
                        pointerEvents: 'none'
                      }}>
                        RD$
                      </span>
                      <input
                        type="number"
                        value={item.amount}
                        onChange={(e) => handleUpdatePaymentAmount(item.id, e.target.value)}
                        placeholder="0"
                        style={{
                          width: '100%',
                          padding: '0.6rem 0.85rem 0.6rem 3rem',
                          borderRadius: '10px',
                          border: '1.5px solid #cbd5e1',
                          fontSize: '1rem',
                          fontWeight: 800,
                          color: '#0f172a',
                          background: '#ffffff',
                          outline: 'none',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>

                    {item.method === 'Gift Card' && (
                      <div style={{ marginTop: '0.2rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <input
                            type="text"
                            placeholder="Código Gift Card"
                            value={item.giftCardCode || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setAppliedPayments(prev => prev.map(p => p.id === item.id ? { ...p, giftCardCode: val } : p));
                            }}
                            style={{ flex: 1, padding: '0.4rem 0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.78rem', fontWeight: 600 }}
                          />
                          <button
                            type="button"
                            onClick={() => handleVerifyAppliedGiftCard(item.id, item.giftCardCode)}
                            style={{ padding: '0.4rem 0.75rem', borderRadius: '8px', background: '#059669', color: '#fff', border: 'none', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer' }}
                          >
                            Verificar
                          </button>
                        </div>
                        {item.giftCardInfo && (
                          <span style={{ color: '#059669', fontWeight: 700, fontSize: '0.725rem' }}>
                            ✓ Balance disponible: RD$ {Number(item.giftCardInfo.balance || 0).toFixed(2)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* FINANCIAL SUMMARY: PENDIENTE & CAMBIO */}
          <div style={{ borderTop: '1px dashed #e2e8f0', margin: '0.4rem 0 0', paddingTop: '0.65rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
              <span style={{ fontWeight: 800, color: '#1e293b' }}>Pendiente</span>
              <strong style={{ fontWeight: 900, color: pendienteAmount > 0.01 ? '#e11d48' : '#18181b', fontSize: '0.95rem' }}>
                RD$ {pendienteAmount.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
              <span style={{ fontWeight: 800, color: '#1e293b' }}>Cambio / Devuelta</span>
              <strong style={{ fontWeight: 900, color: cambioAmount > 0.01 ? '#166534' : '#18181b', fontSize: '0.95rem' }}>
                RD$ {cambioAmount.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>
            </div>
          </div>

          {/* SELECTOR DE COMPROBANTE FISCAL (CONSUMO B02 POR DEFECTO, SECUENCIAS OBLIGATORIAS) */}
          {((finalTotalAmount === 0 || (appliedPayments.length === 1 && appliedPayments[0].method === 'Plan Beauty')) && !isCreditoFiscal) ? null : (() => {
            const byTypeObj = sequenceAvailability?.byType || {};
            const allowEcf = Boolean(sequenceAvailability?.dgiiElectronicEnabled);
            const uniqueTypes = Object.entries(byTypeObj)
              .filter(([code, info]) => info && (allowEcf || !String(code).toUpperCase().startsWith('E')))
              .map(([code, info]) => ({
                tipo_comprobante: code,
                nombre_comprobante: info.nombre_comprobante || code,
                cantidad_disponible: info.remaining ?? info.cantidad_disponible ?? 0,
                is_vencido: Boolean(info.isExpired ?? info.is_vencido),
                is_agotado: Boolean(info.isExhausted ?? info.is_agotado),
              }));
            const defaultTypeCode = allowEcf && byTypeObj.E32 ? 'E32' : 'B02';
            const hasConsumoConfigured = uniqueTypes.some((s) => s.tipo_comprobante === defaultTypeCode || s.tipo_comprobante === 'B02');
            const showRncFields = selectedComprobanteType === 'B01' || selectedComprobanteType === 'E31' || isCreditoFiscal;
            return (
              <div style={{ margin: '0.45rem 0 0.15rem', padding: '0.6rem 0.75rem', borderRadius: '10px', background: uniqueTypes.length > 0 ? '#eff6ff' : '#fef2f2', border: `1.5px solid ${uniqueTypes.length > 0 ? '#3b82f6' : '#f87171'}`, transition: 'all 0.15s ease' }}>
                <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: '#334155', marginBottom: '0.3rem', textTransform: 'uppercase' }}>
                  Tipo de Comprobante Fiscal
                </label>
                <select
                  value={selectedComprobanteType === 'NONE' ? defaultTypeCode : selectedComprobanteType}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedComprobanteType(val);
                    const isB01 = val === 'B01' || val === 'E31';
                    setIsCreditoFiscal(isB01);
                    if (isB01) {
                      if (clientFound?.cedula && !clientRncInput) setClientRncInput(clientFound.cedula);
                      if ((clientFound?.nombre || clientFound?.name) && !clientRazonSocialInput) setClientRazonSocialInput(clientFound?.nombre || clientFound?.name);
                    }
                  }}
                  style={{ width: '100%', padding: '0.45rem 0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.78rem', fontWeight: 700, background: '#ffffff', color: '#0f172a' }}
                >
                  {!hasConsumoConfigured && (
                    <option value={defaultTypeCode}>{defaultTypeCode} - Factura de Consumo (Requerida · Sin secuencia activa)</option>
                  )}
                  {uniqueTypes.map((seq) => (
                    <option key={seq.tipo_comprobante} value={seq.tipo_comprobante}>
                      {seq.tipo_comprobante} - {seq.nombre_comprobante} ({seq.cantidad_disponible} disp.{seq.is_vencido ? ' · Vencida' : seq.is_agotado ? ' · Agotada' : ''})
                    </option>
                  ))}
                </select>
                {uniqueTypes.length === 0 && (
                  <span style={{ display: 'block', marginTop: '0.3rem', fontSize: '0.68rem', color: '#b91c1c', fontWeight: 600 }}>
                    ⚠️ Debe registrar comprobantes fiscales (al menos B02 Consumo) en Administración → Comprobantes Fiscales para poder facturar.
                  </span>
                )}

                {showRncFields && (
                  <div style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px dashed #bfdbfe', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: '#1e40af', marginBottom: '2px' }}>
                        RNC / Cédula Receptor *
                      </label>
                      <input
                        type="text"
                        placeholder="Ej: 000000000 o 001-0000000-0"
                        value={clientRncInput}
                        onChange={(e) => setClientRncInput(e.target.value)}
                        style={{ width: '100%', padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid #93c5fd', fontSize: '0.8rem', boxSizing: 'border-box', background: '#ffffff' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.7rem', fontWeight: 800, color: '#1e40af', marginBottom: '2px' }}>
                        Razón Social / Nombre Comercial * (Requerido para B01)
                      </label>
                      <input
                        type="text"
                        placeholder="Ej: Empresa SRL o Nombre"
                        value={clientRazonSocialInput}
                        onChange={(e) => setClientRazonSocialInput(e.target.value)}
                        style={{ width: '100%', padding: '0.4rem 0.6rem', borderRadius: '6px', border: '1px solid #93c5fd', fontSize: '0.8rem', boxSizing: 'border-box', background: '#ffffff' }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* FINAL ACTION BUTTONS */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
            <button
              type="button"
              onClick={handleFinalizeCheckout}
              disabled={!isFinalizeEnabled || loading}
              style={{
                width: '100%',
                background: isFinalizeEnabled ? '#e11d48' : '#fda4af',
                color: '#ffffff',
                border: 'none',
                padding: '0.85rem',
                borderRadius: '12px',
                fontWeight: 800,
                fontSize: '0.9rem',
                cursor: isFinalizeEnabled && !loading ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem',
                boxShadow: isFinalizeEnabled ? '0 4px 12px rgba(225,29,72,0.25)' : 'none',
                transition: 'all 0.15s ease',
                opacity: isFinalizeEnabled ? 1 : 0.65
              }}
            >
              <span>› FINALIZAR FACTURA</span>
              <Printer size={17} />
            </button>

            {/* CARGAR A NÓMINA — solo visible en tickets de empleado */}
            {isEmployeeClient && (
              <button
                type="button"
                onClick={async () => {
                  if (lineItems.length === 0) {
                    alert('Agrega al menos un servicio antes de cargar a nómina.');
                    return;
                  }
                  // Start nomina OTP flow
                  setNominaOtpSent(false);
                  setNominaOtpValue('');
                  setNominaOtpError('');
                  setShowNominaModal(true);
                  // Send OTP to employee email
                  setNominaOtpSending(true);
                  try {
                    const empId = String(selectedTicket?.client_id || '').replace('EMP-', '') || String(clientFound?.id || '').replace('EMP-', '');
                    const empObj = employees.find(e => String(e.id) === empId || e.nombre === (clientFound?.nombre || clientFound?.name));
                    const email = empObj?.email || clientFound?.email || '';
                    const res = await fetch('/api/nomina-otp', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ employee_id: empObj?.id || empId, email, amount: finalTotalAmount })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.ok && data.success) {
                      setNominaOtpSent(true);
                    } else {
                      setNominaOtpError(data.error || 'Error enviando código de autorización al correo.');
                    }
                  } catch (err) {
                    setNominaOtpError(err.message || 'Error de comunicación con el servidor.');
                  } finally {
                    setNominaOtpSending(false);
                  }
                }}
                style={{
                  width: '100%',
                  background: 'linear-gradient(135deg, #1e40af 0%, #2563eb 100%)',
                  color: '#ffffff',
                  border: 'none',
                  padding: '0.75rem',
                  borderRadius: '12px',
                  fontWeight: 800,
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.4rem',
                  boxShadow: '0 4px 12px rgba(37,99,235,0.25)'
                }}
              >
                <span>Cargar a Nómina (Descuento)</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCotizarProforma}
              style={{
                width: '100%',
                background: '#ffffff',
                color: '#18181b',
                border: '1px solid #e4e4e7',
                padding: '0.65rem',
                borderRadius: '12px',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.4rem'
              }}
            >
              COTIZAR / PROFORMA
            </button>
          </div>

        </div>
      </div>

      {/* FIXED BOTTOM TOOLBAR */}
      <div style={{ position: 'fixed', bottom: 0, left: '260px', right: 0, background: '#ffffff', borderTop: '1px solid #e4e4e7', padding: '0.55rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 90, fontSize: '0.75rem', color: '#64748b' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <span>⌨️ Atajos de teclado: <strong style={{ color: '#18181b' }}>F1 Ver atajos</strong></span>
          <span>📄 Última factura: <strong style={{ color: '#18181b' }}>{clientVisitsHistory[0]?.ticket_number || 'SD-0290'}</strong></span>
          <span
            onClick={() => {
              if (selectedTicket || clientFound || clientVisitsHistory.length > 0) {
                setPrintableTicketData({
                  ticketNumber: selectedTicket?.ticket_number || clientVisitsHistory[0]?.ticket_number || 'SD-0290',
                  salonName: selectedTicket?.salon_name || selectedTicket?.salon_nombre || salonsList.find((s) => String(s.id) === String(salonId))?.name || 'Sucursal Principal',
                  clientName: clientFound?.nombre || selectedTicket?.client_name || 'Cliente General',
                  createdAt: new Date().toLocaleDateString('es-DO') + ' ' + new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' })
                });
                setShowPrintModal(true);
              } else {
                alert('Selecciona un cliente o ticket activo para reimprimir.');
              }
            }}
            style={{ cursor: 'pointer', color: '#be185d', fontWeight: 700 }}
          >
            🖨️ Reimprimir
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <span>🔒 Abrir caja: <strong style={{ color: '#18181b' }}>RD$2,500.00</strong></span>
          <span>🔄 Sincronizar: <strong style={{ color: '#166534' }}>✓ Actualizado</strong></span>
        </div>
      </div>

      {/* MODAL: CARGAR A NÓMINA — OTP por correo del empleado */}
      {showNominaModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15,23,42,0.7)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem' }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '460px', borderRadius: '24px', padding: '2rem', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)', position: 'relative' }}>
            <button onClick={() => { setShowNominaModal(false); setNominaOtpSent(false); setNominaOtpValue(''); setNominaOtpError(''); }}
              style={{ position: 'absolute', top: '1rem', right: '1rem', background: '#f1f5f9', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <X size={16} />
            </button>

            {/* Header */}
            <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '16px', background: '#eff6ff', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.85rem', fontSize: '1.75rem' }}>
                📄
              </div>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#0f172a' }}>Cargar a Nómina</h3>
              <p style={{ margin: '0.3rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                RD$ {finalTotalAmount.toLocaleString('es-DO', { minimumFractionDigits: 2 })} será descontado de la próxima nómina del colaborador.
              </p>
            </div>

            {nominaOtpSending && (
              <div style={{ textAlign: 'center', padding: '1rem', color: '#3b82f6', fontWeight: 700, fontSize: '0.85rem' }}>
                Enviando c&oacute;digo al correo del colaborador...
              </div>
            )}

            {!nominaOtpSending && !nominaOtpSent && nominaOtpError && (
              <div style={{ background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '10px', padding: '0.75rem 1rem', marginBottom: '1rem', fontSize: '0.8rem', color: '#be123c', fontWeight: 700 }}>
                {nominaOtpError}
              </div>
            )}

            {!nominaOtpSending && nominaOtpSent && (
              <div>
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '0.75rem 1rem', marginBottom: '1.25rem', fontSize: '0.78rem', color: '#166534', fontWeight: 700, textAlign: 'center' }}>
                  Codigo enviado al correo del colaborador. Ingresa el codigo para confirmar.
                </div>
                <p style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.6rem' }}>
                  C&oacute;digo de Autorizaci&oacute;n (6 d&iacute;gitos)
                </p>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="0 0 0 0 0 0"
                  value={nominaOtpValue}
                  onChange={e => setNominaOtpValue(e.target.value.replace(/\D/g, ''))}
                  style={{ width: '100%', height: '56px', background: '#f8fafc', border: '2px solid #3b82f6', borderRadius: '14px', color: '#0f172a', fontSize: '1.6rem', fontWeight: 800, textAlign: 'center', letterSpacing: '0.5em', outline: 'none', boxSizing: 'border-box', marginBottom: '0.75rem' }}
                />
                {nominaOtpError && <p style={{ color: '#e11d48', fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.5rem' }}>{nominaOtpError}</p>}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '0.75rem', marginTop: '0.5rem' }}>
                  <button
                    onClick={() => { setShowNominaModal(false); setNominaOtpSent(false); setNominaOtpValue(''); setNominaOtpError(''); }}
                    style={{ height: '48px', background: '#f1f5f9', color: '#475569', border: 'none', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Cancelar
                  </button>
                  <button
                    disabled={nominaOtpVerifying || nominaOtpValue.length < 6}
                    onClick={async () => {
                      if (nominaOtpValue.length < 6) return;
                      setNominaOtpVerifying(true);
                      setNominaOtpError('');
                      try {
                        const empId = String(selectedTicket?.client_id || '').replace('EMP-', '') || String(clientFound?.id || '').replace('EMP-', '');
                        const empObj = employees.find(e => String(e.id) === empId || e.nombre === (clientFound?.nombre || clientFound?.name));
                        const res = await fetch('/api/verify-nomina-otp', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ employee_id: empObj?.id || empId, pin: nominaOtpValue })
                        });
                        const data = await res.json().catch(() => ({}));
                        if (res.ok && data.success) {
                          setShowNominaModal(false);
                          // Execute checkout with nomina payment method
                          const nomina_payment = [{ id: `pay-nomina-${Date.now()}`, method: 'Nomina', amount: finalTotalAmount }];
                          setAppliedPayments(nomina_payment);
                          await executeCheckout(nomina_payment);
                        } else {
                          setNominaOtpError(data.error || 'Código incorrecto. Intenta nuevamente.');
                        }
                      } catch (err) {
                        setNominaOtpError(err.message || 'Error de comunicación con el servidor.');
                      } finally {
                        setNominaOtpVerifying(false);
                      }
                    }}
                    style={{ height: '48px', background: nominaOtpValue.length < 6 ? '#93c5fd' : '#1d4ed8', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 800, cursor: nominaOtpValue.length < 6 ? 'not-allowed' : 'pointer' }}
                  >
                    {nominaOtpVerifying ? 'Verificando...' : 'Confirmar Cargo'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: GENERAR NUEVO TICKET CON BÚSQUEDA INTEGRADA Y TABS */}
      {showNewTicketModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem' }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '560px', borderRadius: '24px', padding: '1.75rem', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', position: 'relative' }}>

            {/* HEADER WITH CLOSE BUTTON */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#fdf2f8', border: '1px solid #fbcfe8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.25rem', color: '#be185d' }}>
                  🎟️
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: '#0f172a' }}>
                    Generar ticket de servicio
                  </h3>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                    Selecciona el tipo de ticket y completa la información para generar e imprimir.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNewTicketModal(false);
                  setSelectedClientForTicket(null);
                  setTicketClientMembership(null);
                }}
                style={{ background: '#f1f5f9', border: 'none', width: '32px', height: '32px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateNewTicket}>
              {/* TIPO DE TICKET SELECTOR (2 O 3 TABS SEGÚN PLAN SAAS) */}
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 800, color: '#64748b', marginBottom: '0.5rem', letterSpacing: '0.5px' }}>
                  TIPO DE TICKET
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem' }}>

                  {/* TAB 1: CLIENTE GENERAL */}
                  <div
                    onClick={() => {
                      setTicketType('general');
                      setSelectedClientForTicket(null);
                      setTicketClientMembership(null);
                      setSelectedEmployeeForTicket(null);
                    }}
                    style={{
                      padding: '0.85rem 0.6rem', borderRadius: '14px', cursor: 'pointer',
                      border: ticketType === 'general' ? '2px solid #ec4899' : '1.5px solid #e2e8f0',
                      background: ticketType === 'general' ? '#fff5f8' : '#ffffff',
                      boxShadow: ticketType === 'general' ? '0 4px 12px rgba(236,72,153,0.12)' : 'none',
                      transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.5rem'
                    }}
                  >
                    <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: ticketType === 'general' ? '#fbcfe8' : '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1rem', flexShrink: 0 }}>
                      👤
                    </div>
                    <div style={{ overflow: 'hidden' }}>
                      <strong style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: ticketType === 'general' ? '#be185d' : '#0f172a', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                        Cliente general
                      </strong>
                      <span style={{ fontSize: '0.68rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                        Ticket sin perfil
                      </span>
                    </div>
                  </div>

                  {/* TAB 2: CLIENTE REGISTRADO / MEMBRESÍA (DISPONIBLE EN TODOS LOS PLANES) */}
                  <div
                    onClick={() => {
                      setTicketType('plan_beauty');
                      setSelectedEmployeeForTicket(null);
                    }}
                    style={{
                      padding: '0.85rem 0.6rem', borderRadius: '14px', cursor: 'pointer',
                      border: ticketType === 'plan_beauty' ? '2px solid #ec4899' : '1.5px solid #e2e8f0',
                      background: ticketType === 'plan_beauty' ? '#fff5f8' : '#ffffff',
                      boxShadow: ticketType === 'plan_beauty' ? '0 4px 12px rgba(236,72,153,0.12)' : 'none',
                      transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.5rem'
                    }}
                  >
                    <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: ticketType === 'plan_beauty' ? '#fbcfe8' : '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1rem', flexShrink: 0 }}>
                      {hasProPlan ? '💎' : '🪪'}
                    </div>
                    <div style={{ overflow: 'hidden' }}>
                      <strong style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: ticketType === 'plan_beauty' ? '#be185d' : '#0f172a', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                        {hasProPlan ? 'Cliente / Membresía' : 'Cliente registrado'}
                      </strong>
                      <span style={{ fontSize: '0.68rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                        Buscar perfil
                      </span>
                    </div>
                  </div>

                  {/* TAB 3: EMPLEADO */}
                  <div
                    onClick={() => {
                      setTicketType('empleado');
                      setSelectedClientForTicket(null);
                      setTicketClientMembership(null);
                    }}
                    style={{
                      padding: '0.85rem 0.6rem', borderRadius: '14px', cursor: 'pointer',
                      border: ticketType === 'empleado' ? '2px solid #ec4899' : '1.5px solid #e2e8f0',
                      background: ticketType === 'empleado' ? '#fff5f8' : '#ffffff',
                      boxShadow: ticketType === 'empleado' ? '0 4px 12px rgba(236,72,153,0.12)' : 'none',
                      transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', gap: '0.5rem'
                    }}
                  >
                    <div style={{ width: '32px', height: '32px', borderRadius: '10px', background: ticketType === 'empleado' ? '#fbcfe8' : '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1rem', flexShrink: 0 }}>
                      💼
                    </div>
                    <div style={{ overflow: 'hidden' }}>
                      <strong style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: ticketType === 'empleado' ? '#be185d' : '#0f172a', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                        Empleado
                      </strong>
                      <span style={{ fontSize: '0.68rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                        Descuento nómina
                      </span>
                    </div>
                  </div>

                </div>
              </div>

              {/* INNER FORM PANEL BASED ON SELECTED TAB */}
              <div style={{ background: '#fdfbfd', border: '1px solid #f1f5f9', borderRadius: '18px', padding: '1.25rem', marginBottom: '1.25rem' }}>
                {ticketType === 'general' && (
                  <div>
                    <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
                      <div style={{ width: '52px', height: '52px', borderRadius: '50%', background: '#fdf2f8', border: '1px solid #fbcfe8', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.5rem', fontSize: '1.4rem' }}>
                        👤
                      </div>
                      <h4 style={{ margin: '0 0 0.2rem', fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                        Cliente general
                      </h4>
                      <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                        Escribe el nombre del cliente como aparecerá en el ticket.
                      </p>
                    </div>

                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 800, color: '#64748b', marginBottom: '0.4rem', letterSpacing: '0.5px' }}>
                        NOMBRE DEL CLIENTE
                      </label>
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', fontSize: '1rem', color: '#ec4899' }}>
                          👤
                        </span>
                        <input
                          type="text"
                          required
                          placeholder="Ej: María Rodríguez"
                          value={newTicketClientName}
                          onChange={(e) => setNewTicketClientName(e.target.value)}
                          style={{ width: '100%', padding: '0.75rem 1rem 0.75rem 2.6rem', borderRadius: '12px', border: '2px solid #ec4899', fontSize: '0.9rem', fontWeight: 600, color: '#0f172a', outline: 'none', background: '#ffffff' }}
                        />
                      </div>
                    </div>

                    <div style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', borderRadius: '12px', padding: '0.65rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#be185d', fontSize: '0.775rem', fontWeight: 600 }}>
                      <span>ⓘ</span>
                      <span>Este ticket no se asociará a ningún perfil de cliente.</span>
                    </div>
                  </div>
                )}

                {ticketType === 'plan_beauty' && (
                  <div>
                    <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
                      <div style={{ width: '52px', height: '52px', borderRadius: '50%', background: '#faf5ff', border: '1px solid #e9d5ff', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.5rem', fontSize: '1.4rem' }}>
                        {hasProPlan ? '💎' : '🪪'}
                      </div>
                      <h4 style={{ margin: '0 0 0.2rem', fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                        {hasProPlan ? 'Cliente registrado / Membresía' : 'Cliente registrado'}
                      </h4>
                      <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                        Busca un perfil de cliente registrado por nombre, cédula o teléfono.
                      </p>
                    </div>

                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 800, color: '#64748b', marginBottom: '0.4rem', letterSpacing: '0.5px' }}>
                        BUSCAR CLIENTE REGISTRADO (CÉDULA, NOMBRE O TELÉFONO)
                      </label>
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', fontSize: '1rem', color: '#a855f7' }}>
                          🔍
                        </span>
                        <input
                          type="text"
                          placeholder="Escribe para buscar cliente..."
                          value={modalClientSearchTerm}
                          onChange={(e) => {
                            setModalClientSearchTerm(e.target.value);
                            setSelectedClientForTicket(null);
                            setTicketClientMembership(null);
                          }}
                          style={{ width: '100%', padding: '0.75rem 1rem 0.75rem 2.6rem', borderRadius: '12px', border: '2px solid #a855f7', fontSize: '0.9rem', fontWeight: 600, color: '#0f172a', outline: 'none', background: '#ffffff' }}
                        />

                        {modalClientSearchTerm.trim().length > 0 && !selectedClientForTicket && (() => {
                          const term = modalClientSearchTerm.trim().toLowerCase();
                          const localMatches = allClients.filter(c => {
                            const n = (c.nombre || c.name || '').toLowerCase();
                            const cd = (c.cedula || '').toLowerCase();
                            const ph = (c.telefono || c.phone || '').toLowerCase();
                            return n.includes(term) || cd.includes(term) || ph.includes(term);
                          });
                          const mergedMap = new Map();
                          [...modalClientSearchResults, ...localMatches].forEach(c => {
                            if (c && c.id && !mergedMap.has(String(c.id))) {
                              mergedMap.set(String(c.id), c);
                            }
                          });
                          const matches = Array.from(mergedMap.values()).slice(0, 10);

                          return (
                            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '12px', maxHeight: '210px', overflowY: 'auto', zIndex: 10, boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)', marginTop: '4px' }}>
                              {modalClientSearching && matches.length === 0 ? (
                                <div style={{ padding: '0.75rem 0.85rem', fontSize: '0.82rem', color: '#64748b' }}>
                                  Buscando clientes...
                                </div>
                              ) : matches.length === 0 ? (
                                <div style={{ padding: '0.75rem 0.85rem', fontSize: '0.82rem', color: '#64748b' }}>
                                  No se encontraron clientes registrados con ese criterio.
                                </div>
                              ) : (
                                matches.map((cli) => (
                                  <div
                                    key={cli.id}
                                    onClick={() => {
                                      setSelectedClientForTicket(cli);
                                      setModalClientSearchTerm(cli.nombre || cli.name);
                                      setNewTicketClientName(cli.nombre || cli.name);
                                      setNewTicketCedula(cli.cedula || '');
                                      if (hasProPlan) loadTicketClientMembership(cli);
                                    }}
                                    style={{ padding: '0.6rem 0.8rem', borderBottom: '1px solid #f1f5f9', cursor: 'pointer', fontSize: '0.85rem' }}
                                    className="hover-lift"
                                  >
                                    <strong style={{ color: '#0f172a' }}>{cli.nombre || cli.name}</strong>
                                    <span style={{ color: '#64748b', fontSize: '0.75rem', marginLeft: '0.5rem' }}>
                                      {cli.cedula ? `Cédula: ${cli.cedula}` : ''} {(cli.telefono || cli.phone) ? `Tel: ${cli.telefono || cli.phone}` : ''}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {selectedClientForTicket && (
                      <div
                        style={{
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          borderRadius: '12px',
                          marginBottom: '0.85rem',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                          overflow: 'hidden',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        {/* Header superior: Cliente Seleccionado */}
                        <div
                          style={{
                            background: '#f8fafc',
                            padding: '0.5rem 0.85rem',
                            borderBottom: '1px solid #f1f5f9',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem'
                          }}
                        >
                          <div
                            style={{
                              width: '18px',
                              height: '18px',
                              borderRadius: '50%',
                              background: '#22c55e',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#ffffff',
                              flexShrink: 0
                            }}
                          >
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          </div>
                          <h4 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em' }}>
                            Cliente Seleccionado
                          </h4>
                        </div>

                        {/* Cuerpo de la tarjeta */}
                        <div style={{ padding: '0.65rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          {/* Fila del cliente: Avatar + Nombre + Botón Cambiar */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', overflow: 'hidden' }}>
                              <div
                                style={{
                                  width: '30px',
                                  height: '30px',
                                  borderRadius: '50%',
                                  background: '#e2e8f0',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: '#64748b',
                                  flexShrink: 0
                                }}
                              >
                                <User size={16} color="#64748b" />
                              </div>
                              <span
                                style={{
                                  fontSize: '0.92rem',
                                  fontWeight: 700,
                                  color: '#0f172a',
                                  whiteSpace: 'nowrap',
                                  textOverflow: 'ellipsis',
                                  overflow: 'hidden',
                                  letterSpacing: '-0.01em'
                                }}
                              >
                                {selectedClientForTicket.nombre || selectedClientForTicket.name}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedClientForTicket(null);
                                setModalClientSearchTerm('');
                                setTicketClientMembership(null);
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: '#0284c7',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.15rem',
                                cursor: 'pointer',
                                padding: '0.15rem 0.3rem',
                                transition: 'all 0.15s'
                              }}
                            >
                              <span>Cambiar</span>
                              <span style={{ fontSize: '1rem', fontWeight: 700, lineHeight: 1 }}>›</span>
                            </button>
                          </div>

                          {/* Línea divisoria sutil */}
                          <div style={{ height: '1px', background: '#f1f5f9' }}></div>

                          {/* Estado de Membresía y Lavados Disponibles */}
                          {loadingTicketMembership ? (
                            <div style={{ padding: '0.2rem 0', display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#64748b', fontSize: '0.8rem', fontWeight: 600 }}>
                              <span style={{ display: 'inline-block' }}>⏳</span> Verificando membresía...
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                              {/* Fila: Estado de membresía */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <div
                                  style={{
                                    width: '10px',
                                    height: '10px',
                                    borderRadius: '50%',
                                    background: (!ticketClientMembership || !ticketClientMembership.hasContract)
                                      ? '#94a3b8'
                                      : (ticketClientMembership?.statusColor === '#dc2626' ? '#ef4444' : (ticketClientMembership?.statusColor === '#d97706' ? '#f59e0b' : '#22c55e')),
                                    flexShrink: 0
                                  }}
                                ></div>
                                <span
                                  style={{
                                    fontSize: '0.82rem',
                                    fontWeight: 600,
                                    color: ticketClientMembership?.statusColor || '#047857',
                                    letterSpacing: '-0.01em'
                                  }}
                                >
                                  {ticketClientMembership ? ticketClientMembership.statusLabel : 'Membresía Activa'}
                                </span>
                              </div>

                              {/* Fila: Lavados disponibles con icono de cabello solicitado */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <img
                                  src="/beauty-hair-logo.png"
                                  alt="Lavados"
                                  style={{
                                    width: '15px',
                                    height: '15px',
                                    objectFit: 'contain',
                                    flexShrink: 0
                                  }}
                                />
                                <span
                                  style={{
                                    fontSize: '0.85rem',
                                    fontWeight: 700,
                                    color: '#1e293b',
                                    letterSpacing: '-0.01em'
                                  }}
                                >
                                  Lavados disponibles: {ticketClientMembership ? ticketClientMembership.washesAvailable : '...'}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* RECOMENDACIONES PERSONALIZADAS EN MODAL DE TICKET */}
                    {selectedClientForTicket && (
                      <div style={{ background: '#fdf4ff', border: '1px solid #f0abfc', padding: '0.75rem', borderRadius: '12px', marginBottom: '1rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.45rem' }}>
                          <span style={{ fontSize: '0.95rem' }}>✨</span>
                          <strong style={{ color: '#86198f', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            Servicios recomendados para sugerir:
                          </strong>
                        </div>
                        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                          {getSmartRecommendations(selectedClientForTicket).map((rec, idx) => (
                            <div key={idx} style={{ background: '#ffffff', border: '1px solid #e879f9', borderRadius: '8px', padding: '0.35rem 0.65rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
                              <span style={{ fontWeight: 700, color: '#0f172a' }}>{rec.nombre}</span>
                              <span style={{ fontWeight: 800, color: '#be185d' }}>RD$ {(rec.precio || 600).toLocaleString('es-DO')}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div style={{ background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: '12px', padding: '0.65rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#7e22ce', fontSize: '0.775rem', fontWeight: 600 }}>
                      <span>ⓘ</span>
                      <span>Este ticket se asociará al perfil y membresía del cliente seleccionado.</span>
                    </div>
                  </div>
                )}

                {ticketType === 'empleado' && (
                  <div>
                    <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
                      <div style={{ width: '52px', height: '52px', borderRadius: '50%', background: '#eff6ff', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.5rem', fontSize: '1.4rem' }}>
                        💼
                      </div>
                      <h4 style={{ margin: '0 0 0.2rem', fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                        Empleado
                      </h4>
                      <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                        Selecciona el empleado para consumo o descuento por nómina.
                      </p>
                    </div>

                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.725rem', fontWeight: 800, color: '#64748b', marginBottom: '0.4rem', letterSpacing: '0.5px' }}>
                        SELECCIONAR EMPLEADO
                      </label>
                      <select
                        value={selectedEmployeeForTicket?.id || ''}
                        onChange={(e) => {
                          const emp = salonEmployees.find(emp => String(emp.id) === String(e.target.value)) || employees.find(emp => String(emp.id) === String(e.target.value));
                          setSelectedEmployeeForTicket(emp || null);
                        }}
                        style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: '12px', border: '2px solid #3b82f6', fontSize: '0.9rem', fontWeight: 600, color: '#0f172a', outline: 'none', background: '#ffffff' }}
                      >
                        <option value="">-- Selecciona un Empleado --</option>
                        {salonEmployees.map(emp => (
                          <option key={emp.id} value={emp.id}>
                            {emp.nombre || emp.name} {emp.cargo ? `(${emp.cargo})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.65rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#1d4ed8', fontSize: '0.775rem', fontWeight: 600 }}>
                      <span>ⓘ</span>
                      <span>Se aplicará el descuento correspondiente según la política de empleados.</span>
                    </div>
                  </div>
                )}
              </div>

              {/* FOOTER BUTTONS */}
              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewTicketModal(false);
                    setSelectedClientForTicket(null);
                    setTicketClientMembership(null);
                  }}
                  style={{ flex: 1, padding: '0.8rem', borderRadius: '14px', border: '1px solid #cbd5e1', background: '#ffffff', color: '#475569', fontWeight: 700, fontSize: '0.875rem', cursor: 'pointer' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{ flex: 1.5, padding: '0.8rem', borderRadius: '14px', border: 'none', background: 'linear-gradient(135deg, #f43f5e 0%, #8b5cf6 100%)', color: '#ffffff', fontWeight: 800, fontSize: '0.875rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', boxShadow: '0 4px 14px rgba(244, 63, 94, 0.35)', opacity: loading ? 0.7 : 1 }}
                >
                  <span>🖨️</span>
                  <span>{loading ? 'Generando...' : 'Generar e imprimir ticket'}</span>
                </button>
              </div>
            </form>

          </div>
        </div>
      )}

      {/* MODAL: APERTURA DE CAJA OBLIGATORIA (REGLA CAJA ÚNICA) */}
      {showRegisterOpenModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '420px', borderRadius: '16px', padding: '1.5rem' }}>
            <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
              <LockIcon size={36} style={{ color: '#be185d', marginBottom: '0.5rem' }} />
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>Apertura Obligatoria de Caja</h3>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>Se requiere 1 sola caja abierta para procesar facturas en el turno</p>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                Fondo Inicial de Caja (RD$):
              </label>
              <input
                type="number"
                value={registerInitialAmount}
                onChange={(e) => setRegisterInitialAmount(e.target.value)}
                style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700, textAlign: 'center', fontSize: '1.1rem' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                onClick={() => setShowRegisterOpenModal(false)}
                style={{ flex: 1, padding: '0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700 }}
              >
                Cancelar
              </button>
              <button
                onClick={handleOpenCashRegister}
                disabled={loading}
                style={{ flex: 1, padding: '0.65rem', borderRadius: '8px', border: 'none', background: '#10b981', color: '#ffffff', fontWeight: 800 }}
              >
                Confirmar Apertura
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: AUTORIZACIÓN PIN ADMINISTRADOR (DESCUENTO / PRECIO BASE) */}
      {showAdminPinModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '420px', borderRadius: '20px', padding: '1.75rem', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
            <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '16px', background: '#fdf2f8', color: '#be185d', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.75rem' }}>
                <ShieldAlert size={32} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: '#0f172a' }}>Autorización de Administrador</h3>
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.825rem', color: '#64748b' }}>
                {pendingDiscountItem?.type === 'price'
                  ? 'Se requiere PIN de administrador o código del Monitor de Seguridad para autorizar un precio menor al base.'
                  : 'Se requiere PIN de administrador o código del Monitor de Seguridad para autorizar este descuento.'}
              </p>

              <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.45rem' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: sendingSecurityOtp ? '#eff6ff' : securityEmailInfo?.emailSent ? '#f0fdf4' : '#fffbeb', border: `1px solid ${sendingSecurityOtp ? '#bfdbfe' : securityEmailInfo?.emailSent ? '#bbf7d0' : '#fde68a'}`, padding: '5px 12px', borderRadius: '99px', fontSize: '0.75rem', color: sendingSecurityOtp ? '#1d4ed8' : securityEmailInfo?.emailSent ? '#15803d' : '#b45309', fontWeight: 700 }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: sendingSecurityOtp ? '#2563eb' : securityEmailInfo?.emailSent ? '#16a34a' : '#d97706', display: 'inline-block' }}></span>
                  <span>
                    {sendingSecurityOtp
                      ? 'Enviando código OTP al correo de administración...'
                      : securityEmailInfo?.emailSent
                        ? `Código OTP enviado a: ${securityEmailInfo.maskedRecipients.join(', ')}`
                        : 'Código disponible en Monitor de Seguridad (o usa PIN Maestro)'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={sendingSecurityOtp}
                  onClick={() => sendSecurityOtpRequest(pendingDiscountItem)}
                  style={{ background: 'transparent', border: 'none', color: '#2563eb', fontSize: '0.76rem', fontWeight: 700, cursor: sendingSecurityOtp ? 'not-allowed' : 'pointer', textDecoration: 'underline' }}
                >
                  {sendingSecurityOtp ? 'Enviando...' : '🔄 Reenviar código al correo del administrador'}
                </button>
              </div>
            </div>

            {/* VISTA ADMINISTRADOR: CÓDIGO GENERADO VISIBLE DIRECTAMENTE */}
            {(currentUser?.role_id === 1 || currentUser?.role === 'admin' || currentUser?.role === 'SuperAdmin' || currentUser?.tipo === 'admin' || currentUser?.email === 'admin@planbeauty.com') && currentSecurityAuthCode && (
              <div style={{ background: '#fdf2f8', border: '1.5px dashed #f472b6', borderRadius: '14px', padding: '0.75rem 1rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 2px 8px rgba(244,114,182,0.15)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', textAlign: 'left' }}>
                  <span style={{ fontSize: '1.3rem' }}>🛡️</span>
                  <div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#9d174d' }}>Vista Administrador:</div>
                    <div style={{ fontSize: '0.7rem', color: '#be185d' }}>Código de autorización activo</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '1.25rem', fontWeight: 900, color: '#9d174d', letterSpacing: '3px', background: '#ffffff', padding: '4px 12px', borderRadius: '8px', border: '1px solid #fbcfe8' }}>
                    {currentSecurityAuthCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAdminPin(currentSecurityAuthCode)}
                    style={{ background: '#be185d', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '0.775rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 2px 5px rgba(190,24,93,0.25)' }}
                  >
                    Usar
                  </button>
                </div>
              </div>
            )}

            <div style={{ marginBottom: '1.25rem' }}>
              <input
                type="password"
                placeholder="Código de 6 dígitos o PIN Admin"
                value={adminPin}
                onChange={(e) => setAdminPin(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') verifyAdminPin();
                  if (e.key === 'Escape') cancelAdminPin();
                }}
                disabled={isVerifyingAdminPin}
                style={{ width: '100%', padding: '0.75rem', borderRadius: '12px', border: '1.5px solid #cbd5e1', fontWeight: 800, textAlign: 'center', fontSize: '1.3rem', letterSpacing: '4px', outline: 'none' }}
                autoFocus
              />
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={cancelAdminPin}
                disabled={isVerifyingAdminPin}
                style={{ flex: 1, padding: '0.75rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 800, color: '#475569', cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={verifyAdminPin}
                disabled={isVerifyingAdminPin || !adminPin.trim()}
                style={{ flex: 1, padding: '0.75rem', borderRadius: '12px', border: 'none', background: '#be185d', color: '#ffffff', fontWeight: 900, cursor: isVerifyingAdminPin ? 'not-allowed' : 'pointer', boxShadow: '0 4px 12px rgba(190,24,93,0.35)' }}
              >
                {isVerifyingAdminPin ? 'Verificando...' : 'Autorizar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: OTP EMAIL EMPLEADO */}
      {showOtpModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '400px', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
            <Mail size={36} style={{ color: '#be185d', marginBottom: '0.5rem' }} />
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>Verificación OTP por Correo</h3>
            <p style={{ margin: '0.25rem 0 1rem', fontSize: '0.8rem', color: '#64748b' }}>Ingresa el código enviado al correo del colaborador</p>

            <input
              type="text"
              placeholder="000000"
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              style={{ width: '100%', padding: '0.6rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 800, textAlign: 'center', fontSize: '1.4rem', letterSpacing: '6px', marginBottom: '1.25rem' }}
            />

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                onClick={() => setShowOtpModal(false)}
                style={{ flex: 1, padding: '0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700 }}
              >
                Cancelar
              </button>
              <button
                onClick={() => executeCheckout()}
                disabled={loading || otpCode.length < 4}
                style={{ flex: 1, padding: '0.65rem', borderRadius: '8px', border: 'none', background: '#10b981', color: '#ffffff', fontWeight: 800 }}
              >
                Confirmar Consumo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TICKET DE TURNO (SIN COBRO NI FACTURA) */}
      <TurnTicketModal
        isOpen={showTurnTicketModal}
        onClose={() => setShowTurnTicketModal(false)}
        branchId={salonId || currentUser?.branch_id || 'default'}
        simpleMode
      />

      {/* MODAL: IMPRESIÓN DEL TICKET FÍSICO 80MM (HOMOLOGADO AL SALÓN - PRE-CUENTA) */}
      {showPrintModal && printableTicketData && (
        <ThermalTicketModal
          isOpen
          onClose={() => setShowPrintModal(false)}
          printableTicketData={printableTicketData}
          currentUser={currentUser}
        />
      )}

      {/* MODAL: FACTURA ELECTRÓNICA OFICIAL (REPRESENTACIÓN IMPRESA DGII) */}
      {showInvoicePrintModal && printableInvoiceData && (
        <ElectronicInvoicePrintModal
          invoice={printableInvoiceData}
          isOpen={showInvoicePrintModal}
          autoPrint={autoPrintInvoice}
          onClose={() => {
            setShowInvoicePrintModal(false);
            setAutoPrintInvoice(false);
          }}
        />
      )}

      {/* MODAL: VER HISTORIAL COMPLETO DEL CLIENTE */}
      {showHistoryModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1060 }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '560px', borderRadius: '16px', padding: '1.5rem', maxHeight: '80vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.75rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
                📋 Historial Completo de Visitas {'&'} Facturación
              </h3>
              <button onClick={() => setShowHistoryModal(false)} style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ overflowY: 'auto', flex: 1, paddingRight: '0.5rem' }}>
              <div style={{ background: '#f8fafc', padding: '0.875rem', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '1rem' }}>
                <strong style={{ color: '#0f172a', fontSize: '0.95rem' }}>{clientFound?.nombre || selectedTicket?.client_name}</strong>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Cédula: {clientFound?.cedula || selectedTicket?.client_id || 'Sin cédula'} | Tel: {clientFound?.telefono || clientFound?.phone || '8097667889'}
                </p>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                <h4 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                  Registro de Visitas Previas ({clientVisitsHistory.length})
                </h4>
                <button
                  onClick={() => loadClientVisitsHistory(clientFound?.id || clientFound?.nombre)}
                  style={{ background: 'none', border: 'none', color: '#be185d', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                >
                  🔄 Actualizar
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {loadingHistory ? (
                  <div style={{ textAlign: 'center', padding: '2rem', color: '#64748b', fontSize: '0.85rem' }}>
                    Cargando historial de visitas...
                  </div>
                ) : clientVisitsHistory.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '2rem', background: '#f8fafc', borderRadius: '12px', border: '1px dashed #cbd5e1', color: '#64748b', fontSize: '0.85rem' }}>
                    No se registran visitas previas en el sistema para este cliente.
                  </div>
                ) : (
                  clientVisitsHistory.map((visit, index) => {
                    let sNames = [];
                    if (visit.items_detail) {
                      try {
                        const parsed = typeof visit.items_detail === 'string' ? JSON.parse(visit.items_detail) : visit.items_detail;
                        if (Array.isArray(parsed) && parsed.length > 0) {
                          sNames = parsed.map(i => i.nombre || i.service_name || i.servicio).filter(Boolean);
                        }
                      } catch (e) { }
                    }

                    if (sNames.length === 0 && visit.servicios) {
                      try {
                        if (Array.isArray(visit.servicios)) sNames = visit.servicios;
                        else if (typeof visit.servicios === 'string' && visit.servicios.startsWith('[')) sNames = JSON.parse(visit.servicios);
                        else if (visit.servicios && visit.servicios !== 'Servicio en preparación') sNames = [String(visit.servicios)];
                      } catch (e) { }
                    }

                    const displayServiceText = sNames.length > 0 ? sNames.join(' + ') : 'Servicios Varios / Lavado';
                    const isPlanRedemption = (visit.metodo_pago && visit.metodo_pago.toLowerCase().includes('plan')) || Number(visit.total) === 0;
                    const isVoided = visit.status === 'Anulado';

                    const itemsList = (() => {
                      if (!visit.items_detail) return [];
                      try {
                        const parsed = typeof visit.items_detail === 'string' ? JSON.parse(visit.items_detail) : visit.items_detail;
                        return Array.isArray(parsed) ? parsed : [];
                      } catch (e) {
                        return [];
                      }
                    })();

                    const staffNamesList = (() => {
                      const names = new Set();
                      const isInvalidName = (n) => !n || ['n/a', 'sin asignar', 'no asignado', 'null', 'undefined', 'general', ''].includes(String(n).trim().toLowerCase());
                      if (!isInvalidName(visit.empleado_peluquera)) names.add(visit.empleado_peluquera.trim());
                      if (!isInvalidName(visit.empleado_manicurista)) names.add(visit.empleado_manicurista.trim());
                      itemsList.forEach(item => {
                        const emp = item.empleado_nombre || item.employee_name || item.empleado;
                        if (!isInvalidName(emp)) names.add(String(emp).trim());
                      });
                      return Array.from(names);
                    })();

                    const vDate = new Date(visit.visited_at || Date.now());
                    const formattedDate = vDate.toLocaleDateString('es-DO');
                    const formattedTime = vDate.toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' });
                    const recAmt = Number(visit.monto_recibido || 0);
                    const devAmt = Number(visit.devuelta || 0);
                    const isExpanded = expandedVisitId === (visit.id || index);

                    return (
                      <div
                        key={visit.id || index}
                        style={{
                          background: isVoided ? '#fef2f2' : '#ffffff',
                          border: isVoided ? '1px solid #fecaca' : '1px solid #e2e8f0',
                          padding: '0.85rem 1.1rem',
                          borderRadius: '14px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.55rem',
                          boxShadow: '0 2px 6px rgba(0,0,0,0.03)'
                        }}
                      >
                        {/* HEADER: Ticket Number & Total / Badges */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div style={{ flex: 1, paddingRight: '0.5rem' }}>
                            <strong style={{ fontSize: '0.9rem', color: isVoided ? '#991b1b' : '#0f172a', display: 'block', textDecoration: isVoided ? 'line-through' : 'none', fontWeight: 800 }}>
                              {visit.ticket_number || `Ticket #${String(visit.id).slice(-4)}`} - {displayServiceText}
                            </strong>
                            <span style={{ fontSize: '0.735rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.15rem' }}>
                              <span>📅 {formattedDate}</span>
                              <span>•</span>
                              <span>⌚ {formattedTime}</span>
                              <span>•</span>
                              <span>🏬 {visit.salon_name || visit.salon_nombre || salonsList.find((s) => String(s.id) === String(visit.salon_id))?.name || 'Principal'}</span>
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                            {isVoided ? (
                              <span style={{ background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5', padding: '3px 8px', borderRadius: '6px', fontSize: '0.725rem', fontWeight: 800 }}>
                                🚫 ANULADA
                              </span>
                            ) : isPlanRedemption ? (
                              <span style={{ background: '#fdf2f8', color: '#be185d', border: '1px solid #fbcfe8', padding: '3px 8px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                💎 Membresía (RD$ 0.00)
                              </span>
                            ) : (
                              <span style={{ background: '#dcfce7', color: '#15803d', border: '1px solid #bbf7d0', padding: '4px 10px', borderRadius: '8px', fontSize: '0.825rem', fontWeight: 900 }}>
                                RD$ {Number(visit.total || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                              </span>
                            )}

                            {!isVoided && (
                              <button
                                type="button"
                                onClick={() => handleOpenVoidModal(visit)}
                                style={{ background: '#fff1f2', color: '#be185d', border: '1px solid #fbcfe8', padding: '4px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem' }}
                                title="Anular esta factura con trazabilidad de auditoría"
                              >
                                <XCircle size={12} />
                                Anular
                              </button>
                            )}
                          </div>
                        </div>

                        {/* DETALLES DE CLIENTE, PAGO Y PERSONAL QUE ATENDIÓ */}
                        <div style={{ background: isVoided ? '#fff5f5' : '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '10px', padding: '0.55rem 0.75rem', fontSize: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.3rem', color: '#475569' }}>
                          {/* CLIENTE */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.25rem' }}>
                            <span style={{ fontWeight: 700, color: '#334155' }}>👤 Cliente:</span>
                            <span style={{ fontWeight: 800, color: '#0f172a' }}>
                              {visit.client_name || clientFound?.nombre || 'Cliente General'}
                            </span>
                          </div>

                          {/* PERSONAL */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <span style={{ fontWeight: 700, color: '#334155' }}>💇‍♀️ Atendido por:</span>
                            <span style={{ fontWeight: 600, color: '#0f172a' }}>
                              {staffNamesList.length > 0 ? staffNamesList.join(', ') : 'Personal de la empresa'}
                            </span>
                          </div>

                          {/* PAGO Y DEVUELTA */}
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem', borderTop: '1px solid #e2e8f0', paddingTop: '0.25rem', marginTop: '0.1rem' }}>
                            <span>💳 Método: <strong style={{ color: '#0f172a' }}>{visit.metodo_pago || 'Efectivo'}</strong></span>
                            {recAmt > 0 && (
                              <span>💵 Recibido: <strong style={{ color: '#0f172a' }}>RD$ {recAmt.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></span>
                            )}
                            {devAmt > 0 && (
                              <span>🔄 Devuelta/Cambio: <strong style={{ color: '#059669' }}>RD$ {devAmt.toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></span>
                            )}
                          </div>

                          {isVoided && (
                            <div style={{ color: '#dc2626', fontWeight: 600, borderTop: '1px dashed #fecaca', paddingTop: '0.25rem', marginTop: '0.1rem' }}>
                              Motivo de anulación: {visit.void_reason || 'Sin motivo'} (Autorizó: {visit.voided_by || 'Admin'})
                            </div>
                          )}
                        </div>

                        {/* BOTÓN DESGLOSE DE SERVICIOS */}
                        {itemsList.length > 0 && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setExpandedVisitId(isExpanded ? null : (visit.id || index))}
                              style={{ background: 'transparent', border: 'none', color: '#be185d', fontSize: '0.725rem', fontWeight: 700, cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                            >
                              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              <span>{isExpanded ? 'Ocultar desglose de servicios' : `Ver desglose detallado (${itemsList.length} ítems)`}</span>
                            </button>

                            {isExpanded && (
                              <div style={{ marginTop: '0.5rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.5rem', overflowX: 'auto' }}>
                                <table style={{ width: '100%', fontSize: '0.725rem', borderCollapse: 'collapse', textAlign: 'left' }}>
                                  <thead>
                                    <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b' }}>
                                      <th style={{ padding: '0.3rem' }}>Servicio</th>
                                      <th style={{ padding: '0.3rem' }}>Atendido Por</th>
                                      <th style={{ padding: '0.3rem', textAlign: 'right' }}>Precio</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {itemsList.map((item, iIdx) => (
                                      <tr key={iIdx} style={{ borderBottom: iIdx === itemsList.length - 1 ? 'none' : '1px solid #f1f5f9' }}>
                                        <td style={{ padding: '0.3rem', fontWeight: 700, color: '#0f172a' }}>
                                          {item.nombre || item.service_name || item.servicio}
                                        </td>
                                        <td style={{ padding: '0.3rem', color: '#475569' }}>
                                          {item.empleado_nombre || item.employee_name || item.empleado || 'Personal Empresa'}
                                        </td>
                                        <td style={{ padding: '0.3rem', textAlign: 'right', fontWeight: 800, color: '#059669' }}>
                                          RD$ {Number(item.precioAplicado || item.precio || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div style={{ marginTop: '1.25rem', paddingTop: '0.75rem', borderTop: '1px solid #f1f5f9', textAlign: 'right' }}>
              <button
                onClick={() => setShowHistoryModal(false)}
                style={{ background: '#000000', color: '#ffffff', border: 'none', padding: '0.65rem 1.5rem', borderRadius: '8px', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer' }}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE ANULACIÓN DE FACTURA (SECCIÓN 16 AUDITORÍA) */}
      {showVoidModal && targetVisitToVoid && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '500px', borderRadius: '20px', padding: '1.75rem', boxShadow: '0 20px 40px rgba(0,0,0,0.2)', border: '1px solid #cbd5e1' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '0.5rem', borderRadius: '12px', color: '#dc2626' }}>
                  <AlertTriangle size={24} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                    Anular Factura #{targetVisitToVoid.ticket_number || targetVisitToVoid.id}
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                    Trazabilidad de Auditoría Inmutable (Sección 16)
                  </span>
                </div>
              </div>
              <button onClick={() => setShowVoidModal(false)} style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '12px', padding: '0.85rem', marginBottom: '1.25rem', fontSize: '0.8rem', color: '#9f1239', lineHeight: 1.4 }}>
              <strong>⚠️ ADVERTENCIA DE CONTROL FINANCIERO:</strong>
              <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.2rem' }}>
                <li>La factura se marcará como <strong>ANULADA</strong> sin borrar sus datos.</li>
                <li>Se registrará automáticamente la reversión en la caja activa.</li>
                <li>Las comisiones de los empleados asociados quedarán anuladas.</li>
              </ul>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                  Motivo Principal de Anulación *
                </label>
                <select
                  value={voidReasonCategory}
                  onChange={(e) => setVoidReasonCategory(e.target.value)}
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none', background: '#f8fafc' }}
                >
                  <option value="Error de cobro / método de pago">Error de cobro / método de pago</option>
                  <option value="Cobro duplicado">Cobro duplicado</option>
                  <option value="Error en digitación de servicios">Error en digitación de servicios</option>
                  <option value="Cliente solicitó cancelación del servicio">Cliente solicitó cancelación del servicio</option>
                  <option value="Otro">Otro (Especificar en detalle)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                  Detalles Adicionales del Motivo
                </label>
                <textarea
                  rows={3}
                  value={voidCustomReason}
                  onChange={(e) => setVoidCustomReason(e.target.value)}
                  placeholder="Escribe aquí los detalles del error o aclaración contable..."
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none', resize: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>
                  Usuario / Autorizado por
                </label>
                <input
                  type="text"
                  value={voidUser || getLoggedUserName()}
                  readOnly
                  disabled
                  placeholder="Ej: Administrator / Nombre Cajero"
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none', background: '#f1f5f9', color: '#475569', cursor: 'not-allowed', fontWeight: 700 }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
              <button
                type="button"
                onClick={() => setShowVoidModal(false)}
                disabled={isSubmittingVoid}
                style={{ background: '#f1f5f9', color: '#475569', border: 'none', padding: '0.65rem 1.25rem', borderRadius: '10px', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmVoidVisit}
                disabled={isSubmittingVoid}
                style={{ background: '#dc2626', color: '#ffffff', border: 'none', padding: '0.65rem 1.25rem', borderRadius: '10px', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', boxShadow: '0 4px 12px rgba(220, 38, 38, 0.25)' }}
              >
                {isSubmittingVoid ? 'Anulando...' : 'Confirmar Anulación de Factura'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CAJA DE JORNADA (REDESIGNED TO MATCH EXACT SPECIFICATION) */}
      {showRegisterDetailsModal && activeRegister && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1070, padding: '1rem' }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '680px', borderRadius: '24px', padding: '1.75rem', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', maxHeight: '92vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>

            {/* HEADER */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '14px', background: '#fdf2f8', border: '1px solid #fbcfe8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#be185d' }}>
                  <LockIcon size={20} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: '#0f172a' }}>
                      Caja de Jornada
                    </h2>
                    <span style={{ background: '#f3e8ff', color: '#7e22ce', fontSize: '0.725rem', fontWeight: 800, padding: '3px 10px', borderRadius: '99px' }}>
                      {activeRegister.register_number || `CAJA-SD-20260827-3547`}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.2rem' }}>
                    <span style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600 }}>
                      {activeRegister.salon_name || 'Empresa Principal'} • Apertura: {new Date(activeRegister.opened_at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span style={{ background: '#dcfce7', color: '#15803d', fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '99px', textTransform: 'uppercase' }}>
                      ABIERTA
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowRegisterDetailsModal(false)}
                style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', cursor: 'pointer', transition: 'all 0.15s ease' }}
                title="Cerrar ventana"
              >
                <X size={16} />
              </button>
            </div>

            {/* NAVIGATION TABS */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #e2e8f0', marginBottom: '1.25rem', marginTop: '0.5rem' }}>
              {[
                { id: 'resumen', label: 'Desglose de ingresos', icon: '🍰' },
                { id: 'nuevo', label: 'Registrar movimiento', icon: '📷' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMovementActiveTab(tab.id)}
                  style={{
                    padding: '0.85rem 0.5rem',
                    border: 'none',
                    borderBottom: movementActiveTab === tab.id ? '2px solid #be185d' : '2px solid transparent',
                    background: 'transparent',
                    color: movementActiveTab === tab.id ? '#be185d' : '#64748b',
                    fontWeight: movementActiveTab === tab.id ? 800 : 600,
                    fontSize: '0.825rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <span>{tab.icon}</span>
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* TAB 1: DESGLOSE DE INGRESOS */}
            {movementActiveTab === 'resumen' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>

                {/* SECTION 1: INGRESOS DE LA JORNADA */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                    <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 900, color: '#0f172a' }}>
                      Ingresos de la jornada
                    </h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={async () => {
                          if (activeRegister?.id) await fetchRegisterMovements(activeRegister.id);
                        }}
                        style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', borderRadius: '8px', padding: '0.25rem 0.6rem', fontSize: '0.725rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                        title="Recargar ingresos y movimientos de caja"
                      >
                        <RefreshCw size={12} />
                        <span>Recargar</span>
                      </button>
                      <span style={{ fontSize: '0.75rem', color: '#be185d', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        🕒 Actualizado en tiempo real
                      </span>
                    </div>
                  </div>

                  {registerSummaryError && (
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '12px', padding: '0.75rem 1rem', marginBottom: '0.85rem', fontSize: '0.8rem', fontWeight: 700 }}>
                      ⚠️ {registerSummaryError} (los montos mostrados pueden no estar actualizados; pulsa Recargar).
                    </div>
                  )}
                  {registerSummaryLoading && !registerSummary && (
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', color: '#475569', borderRadius: '12px', padding: '0.75rem 1rem', marginBottom: '0.85rem', fontSize: '0.8rem', fontWeight: 600 }}>
                      Cargando desglose canónico de caja...
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                    {/* CARD LEFT: DINERO RECIBIDO */}
                    <div style={{ border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem', background: '#ffffff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                      <div>
                        <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.75rem', fontWeight: 800, color: '#16a34a', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          💵 DINERO RECIBIDO
                        </h4>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.8rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: '#475569' }}>💵 Efectivo en ventas</span>
                            <strong style={{ color: '#0f172a' }}>RD$ {(registerSummary?.efectivoTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: '#475569' }}>💳 Tarjeta</span>
                            <strong style={{ color: '#0f172a' }}>RD$ {(registerSummary?.tarjetaTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: '#475569' }}>🏦 Transferencia</span>
                            <strong style={{ color: '#0f172a' }}>RD$ {(registerSummary?.transferenciaTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: '#475569' }}>🎁 Gift Card</span>
                            <strong style={{ color: '#0f172a' }}>RD$ {(registerSummary?.giftCardTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          {(registerSummary?.otrosTotal || 0) > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ color: '#475569' }}>🧾 Otros medios</span>
                              <strong style={{ color: '#0f172a' }}>RD$ {(registerSummary?.otrosTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '0.75rem', marginTop: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#166534' }}>Total dinero recibido</span>
                        <strong style={{ fontSize: '0.9rem', fontWeight: 900, color: '#15803d' }}>
                          RD$ {(registerSummary?.totalDineroRecibido ?? ((registerSummary?.efectivoTotal || 0) + (registerSummary?.tarjetaTotal || 0) + (registerSummary?.transferenciaTotal || 0) + (registerSummary?.giftCardTotal || 0) + (registerSummary?.otrosTotal || 0))).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                        </strong>
                      </div>
                    </div>

                    {/* CARD RIGHT: OPERACIONES SIN INGRESO MONETARIO */}
                    <div style={{ border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem', background: '#ffffff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                      <div>
                        <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.75rem', fontWeight: 800, color: '#ea580c', textTransform: 'uppercase', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          ⚙️ OPERACIONES SIN INGRESO MONETARIO
                        </h4>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.8rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: '#475569' }}>💎 Membresía (Cantidad)</span>
                            <strong style={{ color: '#be185d', fontWeight: 800 }}>
                              {registerSummary?.planBeautyCount || 0} atenciones
                            </strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ color: '#475569' }}>👤 Consumo empleados</span>
                            <strong style={{ color: '#0f172a' }}>RD$ {(registerSummary?.consumoTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong>
                          </div>
                        </div>
                      </div>

                      <div style={{ background: '#fff7ed', border: '1px solid #ffedd5', borderRadius: '12px', padding: '0.75rem', marginTop: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#9a3412' }}>Total sin ingreso monetario</span>
                        <strong style={{ fontSize: '0.9rem', fontWeight: 900, color: '#c2410c' }}>
                          RD$ {(registerSummary?.totalSinIngreso ?? (registerSummary?.consumoTotal || 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                {/* SECTION 2: CAJA ESPERADA (EFECTIVO EN CAJA) — RESPONSIVE SIN DESBORDAMIENTO HORIZONTAL */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', background: '#faf5ff' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#f3e8ff', color: '#7e22ce', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem' }}>
                        👛
                      </div>
                      <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 900, color: '#0f172a' }}>
                        Caja esperada (solo efectivo físico)
                      </h4>
                    </div>
                    <span style={{ fontSize: '0.72rem', color: '#6b21a8', fontWeight: 600 }}>
                      Inicial + Efectivo + Entradas − Gastos − Retiros
                    </span>
                  </div>

                  {/* COMPONENTES EN GRID RESPONSIVE (SIN SCROLL HORIZONTAL) */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))', gap: '0.55rem', marginBottom: '0.75rem' }}>
                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.6rem 0.7rem', borderRadius: '12px', textAlign: 'center' }}>
                      <span style={{ fontSize: '0.675rem', color: '#64748b', fontWeight: 700, display: 'block' }}>Fondo inicial</span>
                      <strong style={{ fontSize: '0.85rem', color: '#0f172a', fontWeight: 800 }}>
                        RD$ {Number(registerSummary?.montoInicial ?? activeRegister.monto_inicial ?? 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                      </strong>
                    </div>

                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.6rem 0.7rem', borderRadius: '12px', textAlign: 'center' }}>
                      <span style={{ fontSize: '0.675rem', color: '#64748b', fontWeight: 700, display: 'block' }}>+ Ventas efectivo</span>
                      <strong style={{ fontSize: '0.85rem', color: '#0f172a', fontWeight: 800 }}>
                        RD$ {(registerSummary?.efectivoTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                      </strong>
                    </div>

                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.6rem 0.7rem', borderRadius: '12px', textAlign: 'center' }}>
                      <span style={{ fontSize: '0.675rem', color: '#16a34a', fontWeight: 700, display: 'block' }}>+ Entradas</span>
                      <strong style={{ fontSize: '0.85rem', color: '#16a34a', fontWeight: 800 }}>
                        RD$ {(registerSummary?.entradasTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                      </strong>
                    </div>

                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.6rem 0.7rem', borderRadius: '12px', textAlign: 'center' }}>
                      <span style={{ fontSize: '0.675rem', color: '#dc2626', fontWeight: 700, display: 'block' }}>− Gastos</span>
                      <strong style={{ fontSize: '0.85rem', color: '#dc2626', fontWeight: 800 }}>
                        RD$ {(registerSummary?.gastosTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                      </strong>
                    </div>

                    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.6rem 0.7rem', borderRadius: '12px', textAlign: 'center' }}>
                      <span style={{ fontSize: '0.675rem', color: '#dc2626', fontWeight: 700, display: 'block' }}>− Retiros</span>
                      <strong style={{ fontSize: '0.85rem', color: '#dc2626', fontWeight: 800 }}>
                        RD$ {(registerSummary?.retirosTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                      </strong>
                    </div>
                  </div>

                  {/* RESULTADO SIEMPRE VISIBLE */}
                  <div style={{ background: '#ffffff', border: '1.5px solid #c084fc', borderRadius: '14px', padding: '0.85rem 1.1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <span style={{ fontSize: '0.75rem', color: '#7e22ce', fontWeight: 800, textTransform: 'uppercase', display: 'block' }}>Total efectivo esperado en caja</span>
                      <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Las ventas con tarjeta, transferencia y gift card no suman al efectivo físico.</span>
                    </div>
                    <strong style={{ fontSize: '1.25rem', color: '#6b21a8', fontWeight: 900 }}>
                      RD$ {Number(registerSummary?.montoEstimadoEnCaja ?? registerSummary?.expected_cash ?? activeRegister.expected_cash ?? activeRegister.monto_inicial ?? 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                    </strong>
                  </div>

                  <div style={{ textAlign: 'center', marginTop: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setShowDetailedBreakdown(!showDetailedBreakdown)}
                      style={{ background: 'transparent', border: 'none', color: '#7e22ce', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {showDetailedBreakdown ? 'Ocultar desglose ▲' : 'Ver desglose detallado ∨'}
                    </button>
                  </div>

                  {showDetailedBreakdown && (
                    <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px dashed #d8b4fe', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.75rem', color: '#475569' }}>
                      <div>💵 Monto Inicial de Apertura: <strong>RD$ {Number(registerSummary?.montoInicial ?? activeRegister.monto_inicial ?? 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></div>
                      <div>🛒 Total Ventas en Efectivo: <strong>+ RD$ {(registerSummary?.efectivoTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></div>
                      <div>📥 Entradas Adicionales de Caja: <strong>+ RD$ {(registerSummary?.entradasTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></div>
                      <div>💸 Gastos Imprevistos en Efectivo: <strong>- RD$ {(registerSummary?.gastosTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></div>
                      {(registerSummary?.prestamosTotal > 0) && (
                        <div>🤝 De los cuales Préstamos a Empleadas: <strong style={{ color: '#be185d' }}>- RD$ {(registerSummary.prestamosTotal).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong> <span style={{ fontSize: '0.68rem', color: '#be185d', fontWeight: 600 }}>(se aplicarán a nómina como descuento)</span></div>
                      )}
                      <div>📤 Retiros de Efectivo / Sangrías: <strong>- RD$ {(registerSummary?.retirosTotal || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</strong></div>
                    </div>
                  )}
                </div>

                {/* SECTION 3: ARQUEO DE CAJA */}
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', background: '#ffffff' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                    <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#f5f3ff', color: '#6d28d9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem' }}>
                      🛡️
                    </div>
                    <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 900, color: '#0f172a' }}>
                      Arqueo de caja
                    </h4>
                  </div>
                  <p style={{ margin: '0 0 1rem 0', fontSize: '0.75rem', color: '#64748b' }}>
                    Ingresa el efectivo contado para verificar la diferencia.
                  </p>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.3fr 1.1fr', gap: '1rem', alignItems: 'center' }}>
                    {/* EFECTIVO ESPERADO */}
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '0.85rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700, display: 'block' }}>Efectivo esperado</span>
                        <strong style={{ fontSize: '1.05rem', color: '#0f172a', fontWeight: 900 }}>
                          RD$ {(registerSummary?.montoEstimadoEnCaja || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                        </strong>
                      </div>
                      <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#f3e8ff', color: '#7e22ce', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1rem' }}>
                        🧮
                      </div>
                    </div>

                    {/* EFECTIVO CONTADO INPUT */}
                    <div style={{ background: '#ffffff', border: '1.5px solid #cbd5e1', borderRadius: '14px', padding: '0.65rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748b' }}>RD$</span>
                      <input
                        type="number"
                        placeholder="0.00"
                        value={closeRegisterAmount}
                        onChange={(e) => setCloseRegisterAmount(e.target.value)}
                        style={{ width: '100%', border: 'none', outline: 'none', fontSize: '1.15rem', fontWeight: 900, textAlign: 'right', color: '#0f172a', background: 'transparent' }}
                      />
                    </div>

                    {/* DIFERENCIA */}
                    {(() => {
                      const declared = parseFloat(closeRegisterAmount) || 0;
                      const expected = registerSummary?.montoEstimadoEnCaja !== undefined
                        ? Number(registerSummary.montoEstimadoEnCaja)
                        : Number(activeRegister.monto_inicial || 0);
                      const diff = closeRegisterAmount === '' ? 0 : declared - expected;
                      const isSquare = Math.abs(diff) < 0.01;
                      const isShortage = closeRegisterAmount !== '' && diff < -0.01;
                      return (
                        <div style={{ background: isSquare ? '#f0fdf4' : (isShortage ? '#fef2f2' : '#f0f9ff'), border: `1.5px solid ${isSquare ? '#bbf7d0' : (isShortage ? '#fca5a5' : '#bae6fd')}`, borderRadius: '14px', padding: '0.85rem 1rem' }}>
                          <span style={{ fontSize: '0.7rem', color: isSquare ? '#166534' : (isShortage ? '#991b1b' : '#0369a1'), fontWeight: 700, display: 'block' }}>Diferencia</span>
                          <strong style={{ fontSize: '1.05rem', color: isSquare ? '#15803d' : (isShortage ? '#dc2626' : '#0284c7'), fontWeight: 900, display: 'block' }}>
                            {diff >= 0 ? '+' : ''} RD$ {diff.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                          </strong>
                          <span style={{ fontSize: '0.675rem', fontWeight: 800, color: isSquare ? '#15803d' : (isShortage ? '#dc2626' : '#0284c7'), display: 'flex', alignItems: 'center', gap: '0.2rem', marginTop: '2px' }}>
                            {isSquare ? '✔ Caja cuadrada' : (isShortage ? '⛔ Faltante en caja (Cierre bloqueado)' : '🔷 Sobrante en caja')}
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  {(() => {
                    const declared = parseFloat(closeRegisterAmount) || 0;
                    const expected = registerSummary?.montoEstimadoEnCaja !== undefined
                      ? Number(registerSummary.montoEstimadoEnCaja)
                      : Number(activeRegister.monto_inicial || 0);
                    const diff = closeRegisterAmount === '' ? 0 : declared - expected;
                    const isShortage = closeRegisterAmount !== '' && diff < -0.01;
                    if (isShortage) {
                      return (
                        <div style={{ background: '#fef2f2', border: '1.5px solid #ef4444', borderRadius: '10px', padding: '0.65rem 0.85rem', marginTop: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: '#b91c1c', fontWeight: 700 }}>
                          <span>⛔</span>
                          <span><strong>Bloqueado:</strong> No se permite cerrar la caja con un faltante de efectivo (- RD$ {Math.abs(diff).toLocaleString('es-DO', { minimumFractionDigits: 2 })}). Revise los movimientos.</span>
                        </div>
                      );
                    }
                    return (
                      <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', padding: '0.65rem 0.85rem', marginTop: '1rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.725rem', color: '#0369a1', fontWeight: 600 }}>
                        <span>ℹ</span>
                        <span>Si la diferencia es distinta de 0, deberás indicar el motivo antes de cerrar la caja.</span>
                      </div>
                    );
                  })()}
                </div>

              </div>
            )}

            {/* TAB 2: REGISTRAR MOVIMIENTO */}
            {movementActiveTab === 'nuevo' && (
              <form onSubmit={handleSaveManualMovement} style={{ padding: '0.5rem 0' }}>
                <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.9rem', fontWeight: 900, color: '#0f172a' }}>
                  📷 Registrar movimiento manual de caja
                </h4>

                <div style={{ marginBottom: '0.875rem' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.3rem' }}>
                    Tipo de movimiento:
                  </label>
                  <select
                    value={newMovementType}
                    onChange={(e) => {
                      setNewMovementType(e.target.value);
                      if (e.target.value === 'Prestamo_Empleado' && !newMovementConcept) {
                        setNewMovementConcept('Préstamo / Adelanto de nómina');
                      }
                    }}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem' }}
                  >
                    <option value="Gasto_Imprevisto">💸 Gasto imprevisto (Salida de dinero)</option>
                    <option value="Prestamo_Empleado">🤝 Préstamo a empleado (Salida de dinero / Gasto)</option>
                    <option value="Retiro_Efectivo">📤 Retiro de efectivo / Sangría (Salida de caja)</option>
                    <option value="Entrada_Adicional">📥 Entrada adicional (Ingreso a caja)</option>
                  </select>
                </div>

                {/* SELECTOR DE EMPLEADO (SI ES PRÉSTAMO) */}
                {newMovementType === 'Prestamo_Empleado' && (
                  <div style={{ marginBottom: '0.875rem', background: '#fdf2f8', border: '1.5px solid #fbcfe8', borderRadius: '14px', padding: '0.85rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                      <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#be185d' }}>
                        Empleado beneficiario del préstamo *:
                      </label>
                      <span style={{ fontSize: '0.7rem', color: '#be185d', fontWeight: 700 }}>
                        {salonEmployees.length} empleados en sucursal
                      </span>
                    </div>
                    <select
                      value={movementEmployeeId}
                      onChange={(e) => setMovementEmployeeId(e.target.value)}
                      required={newMovementType === 'Prestamo_Empleado'}
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1.5px solid #be185d', fontWeight: 700, fontSize: '0.85rem', background: '#ffffff' }}
                    >
                      <option value="">-- Seleccionar Empleado --</option>
                      {salonEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.nombre || emp.name} {emp.rol ? `· (${emp.rol})` : ''} {emp.cedula ? `· [${emp.cedula}]` : ''}
                        </option>
                      ))}
                    </select>
                    <span style={{ fontSize: '0.72rem', color: '#831843', marginTop: '4px', display: 'block' }}>
                      💡 Este préstamo se registrará como salida de caja y quedará vinculado al expediente del empleado.
                    </span>
                  </div>
                )}

                <div style={{ marginBottom: '0.875rem' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.3rem' }}>
                    Monto (RD$):
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={newMovementAmount}
                    onChange={(e) => setNewMovementAmount(e.target.value)}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 800, fontSize: '1.05rem' }}
                    required
                  />
                </div>

                <div style={{ marginBottom: '1.25rem' }}>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.3rem' }}>
                    Observaciones / Concepto:
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Ej: Préstamo para emergencia médica / adelanto de quincena..."
                    value={newMovementConcept}
                    onChange={(e) => setNewMovementConcept(e.target.value)}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 600, fontSize: '0.85rem' }}
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  style={{ width: '100%', padding: '0.85rem', borderRadius: '12px', border: 'none', background: '#be185d', color: '#ffffff', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer' }}
                >
                  💾 Guardar movimiento en caja
                </button>
              </form>
            )}



            {/* FOOTER ACTIONS */}
            <div style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid #f1f5f9', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setShowRegisterDetailsModal(false)}
                  style={{ width: '130px', padding: '0.85rem 1rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, color: '#334155', cursor: 'pointer', fontSize: '0.875rem' }}
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      setLoading(true);
                      const rep = await dataService.getCashRegisterCloseReport(activeRegister.id);
                      if (rep?.report) {
                        setCloseRegisterPrintData(rep.report);
                        setShowCloseRegisterPrintModal(true);
                      } else {
                        alert('No se pudo cargar el arqueo.');
                      }
                    } catch (e) {
                      alert('Error: ' + e.message);
                    } finally {
                      setLoading(false);
                    }
                  }}
                  disabled={loading}
                  style={{
                    padding: '0.85rem 1.1rem',
                    borderRadius: '12px',
                    border: '1.5px solid #cbd5e1',
                    background: '#f8fafc',
                    fontWeight: 800,
                    color: '#0f172a',
                    cursor: 'pointer',
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                  title="Imprimir arqueo actual antes de cerrar"
                >
                  <Printer size={16} />
                  <span>Imprimir Arqueo</span>
                </button>
                <button
                  type="button"
                  onClick={handleCloseCashRegister}
                  disabled={loading || closeRegisterAmount === '' || ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01}
                  style={{
                    flex: 1,
                    minWidth: '220px',
                    padding: '0.85rem 1.25rem',
                    borderRadius: '12px',
                    border: 'none',
                    background: ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01 ? '#94a3b8' : 'linear-gradient(to right, #be185d, #7c3aed)',
                    color: '#ffffff',
                    fontWeight: 800,
                    fontSize: '0.9rem',
                    cursor: ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01 ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    boxShadow: '0 4px 14px rgba(190, 24, 93, 0.35)',
                    opacity: (loading || closeRegisterAmount === '' || ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01) ? 0.6 : 1
                  }}
                >
                  <LockIcon size={18} />
                  <span>{((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01 ? 'Cierre bloqueado por faltante' : '🖨️ Cerrar e Imprimir Arqueo (Sobre 80mm)'}</span>
                </button>
              </div>
              <span style={{ fontSize: '0.725rem', color: '#64748b', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', fontWeight: 500 }}>
                🔒 Una vez cerrada, esta jornada no podrá recibir nuevos movimientos.
              </span>
            </div>

          </div>
        </div>
      )}

      {/* MODAL CIERRE Y ARQUEO DE CAJA */}
      {showConfirmCloseModal && activeRegister && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '520px', borderRadius: '20px', padding: '1.75rem', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
              <LockIcon size={38} style={{ color: '#dc2626', marginBottom: '0.4rem' }} />
              <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
                Arqueo y Cierre de Caja de Jornada
              </h3>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                Caja {activeRegister.register_number} • Cajero: {activeRegister.employee_name || currentUser?.nombre || 'Cajero Principal'}
              </p>
            </div>

            {/* PRE-CLOSING AUDIT SUMMARY BOX */}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '1rem', marginBottom: '1.25rem' }}>
              <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                📊 Resumen Previo al Cierre:
              </h4>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', fontSize: '0.78rem' }}>
                <div>💵 Efectivo: <strong>RD$ {(registerSummary?.efectivoTotal || 0).toFixed(2)}</strong></div>
                <div>💳 Tarjeta: <strong>RD$ {(registerSummary?.tarjetaTotal || 0).toFixed(2)}</strong></div>
                <div>🏦 Transferencia: <strong>RD$ {(registerSummary?.transferenciaTotal || 0).toFixed(2)}</strong></div>
                <div>🎁 Gift Card: <strong>RD$ {(registerSummary?.giftCardTotal || 0).toFixed(2)}</strong></div>
                <div>✨ Membresía: <strong>RD$ {(registerSummary?.planBeautyTotal || 0).toFixed(2)}</strong></div>
                <div>👤 Consumo Empleados: <strong>RD$ {(registerSummary?.consumoTotal || 0).toFixed(2)}</strong></div>
              </div>

              <div style={{ marginTop: '0.6rem', paddingTop: '0.5rem', borderTop: '1px dashed #cbd5e1', display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#dc2626', fontWeight: 700 }}>💸 Total Salidas / Gastos de Caja:</span>
                  <strong style={{ color: '#dc2626' }}>- RD$ {(registerSummary?.gastosTotal || 0).toFixed(2)}</strong>
                </div>
                {(registerSummary?.prestamosTotal > 0) && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#be185d', paddingLeft: '0.5rem' }}>
                    <span>🤝 Incluye Préstamos a Empleadas:</span>
                    <strong>- RD$ {(registerSummary.prestamosTotal).toFixed(2)}</strong>
                  </div>
                )}
                {(registerSummary?.prestamosTotal > 0) && (
                  <div style={{ fontSize: '0.7rem', color: '#9d174d', background: '#fdf2f8', border: '1px dashed #fbcfe8', borderRadius: '6px', padding: '0.35rem 0.5rem', marginTop: '0.2rem' }}>
                    ℹ Al cerrar la caja, los préstamos a empleadas se registrarán automáticamente como <strong>Descuentos de Nómina</strong> pendientes de cobro.
                  </div>
                )}
              </div>

              <div style={{ marginTop: '0.4rem', paddingTop: '0.4rem', borderTop: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                <span style={{ color: '#0f172a', fontWeight: 800 }}>💰 Monto Total Esperado en Caja:</span>
                <strong style={{ color: '#166534', fontSize: '1rem', fontWeight: 900 }}>
                  RD$ {(registerSummary?.montoEstimadoEnCaja || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                </strong>
              </div>
            </div>

            {/* INPUT: CASH COUNTED PHYSICALLY */}
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.3rem' }}>
                💵 Dinero Contado Físicamente en Caja (RD$):
              </label>
              <input
                type="number"
                placeholder="0.00"
                value={closeRegisterAmount}
                onChange={(e) => setCloseRegisterAmount(e.target.value)}
                style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '2px solid #cbd5e1', fontWeight: 900, fontSize: '1.2rem', textAlign: 'center', color: '#0f172a' }}
              />
            </div>

            {/* LIVE DIFFERENCE CALCULATION FEEDBACK */}
            {closeRegisterAmount !== '' && (() => {
              const declared = parseFloat(closeRegisterAmount) || 0;
              const expected = registerSummary?.montoEstimadoEnCaja !== undefined
                ? Number(registerSummary.montoEstimadoEnCaja)
                : Number(activeRegister.monto_inicial || 0);
              const diff = declared - expected;
              const isShortage = diff < -0.01;
              return (
                <div style={{
                  padding: '0.75rem',
                  borderRadius: '10px',
                  marginBottom: '1rem',
                  textAlign: 'center',
                  background: Math.abs(diff) < 0.01 ? '#f0fdf4' : diff > 0 ? '#f0f9ff' : '#fef2f2',
                  border: `1.5px solid ${Math.abs(diff) < 0.01 ? '#86efac' : diff > 0 ? '#bae6fd' : '#f87171'}`
                }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', display: 'block' }}>
                    {Math.abs(diff) < 0.01 ? '🟢 CUADRE PERFECTO' : diff > 0 ? '🔷 SOBRANTE DE CAJA' : '🔴 FALTANTE DE CAJA (CIERRE BLOQUEADO)'}
                  </span>
                  <div style={{ fontSize: '1.15rem', fontWeight: 900, color: Math.abs(diff) < 0.01 ? '#15803d' : diff > 0 ? '#0369a1' : '#dc2626' }}>
                    Diferencia: {diff >= 0 ? '+' : ''} RD$ {diff.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                  </div>
                  {isShortage && (
                    <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: '#b91c1c', fontWeight: 700 }}>
                      ⛔ No se puede cerrar la caja con faltante de efectivo.
                    </div>
                  )}
                </div>
              );
            })()}

            {/* INPUT: CLOSING NOTES / OBSERVATIONS */}
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.3rem' }}>
                📝 Observaciones del Cierre:
              </label>
              <textarea
                rows={2}
                placeholder="Notas de arqueo, justificación de sobrante/faltante u observaciones del turno..."
                value={closeRegisterNotes}
                onChange={(e) => setCloseRegisterNotes(e.target.value)}
                style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 600, fontSize: '0.85rem' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                onClick={() => setShowConfirmCloseModal(false)}
                style={{ flex: 1, padding: '0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer', color: '#475569' }}
              >
                Cancelar
              </button>
              <button
                onClick={handleCloseCashRegister}
                disabled={loading || closeRegisterAmount === '' || ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01}
                style={{
                  flex: 1,
                  padding: '0.75rem',
                  borderRadius: '10px',
                  border: 'none',
                  background: ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01 ? '#94a3b8' : '#dc2626',
                  color: '#ffffff',
                  fontWeight: 800,
                  cursor: ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01 ? 'not-allowed' : 'pointer',
                  opacity: (loading || closeRegisterAmount === '' || ((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01) ? 0.6 : 1
                }}
              >
                {((parseFloat(closeRegisterAmount) || 0) - (registerSummary?.montoEstimadoEnCaja !== undefined ? Number(registerSummary.montoEstimadoEnCaja) : Number(activeRegister.monto_inicial || 0))) < -0.01 ? 'Bloqueado por faltante' : '🖨️ Cerrar e Imprimir Cuadre (Sobre 80mm)'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ================= MODAL: OTP SECURITY CODE VERIFICATION ================= */}
      {showOtpVerificationModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '20px', width: '100%', maxWidth: '440px', padding: '1.75rem', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)' }}>

            {/* MODAL HEADER */}
            <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#fdf2f8', border: '2px solid #fbcfe8', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.75rem', fontSize: '1.5rem' }}>
                🔐
              </div>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0f172a' }}>
                Verificación de Seguridad
              </h3>
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.8rem', color: '#64748b', lineHeight: 1.4 }}>
                Autorizar consumo de <strong style={{ color: '#0f172a' }}>{pendingPlanService?.nombre}</strong>
              </p>
            </div>

            {/* CLIENT EMAIL NOTICE */}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '0.75rem', marginBottom: '1.25rem', textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: '#64748b', display: 'block', marginBottom: '0.15rem' }}>
                Código enviado al correo registrado:
              </span>
              <strong style={{ fontSize: '0.85rem', color: '#be185d', wordBreak: 'break-all' }}>
                ✉️ {otpSentEmail || clientFound?.email || selectedTicket?.client_email || '(Sin correo registrado)'}
              </strong>
            </div>

            {/* VISTA ADMINISTRADOR: CÓDIGO VISIBLE DIRECTAMENTE PARA PRUEBAS/SOPORTE */}
            {(currentUser?.role_id === 1 || currentUser?.role === 'admin' || currentUser?.role === 'SuperAdmin' || currentUser?.tipo === 'admin' || currentUser?.email === 'admin@planbeauty.com') && adminOtpCode && (
              <div style={{ background: '#fdf2f8', border: '1.5px dashed #f472b6', borderRadius: '12px', padding: '0.65rem 0.85rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 2px 5px rgba(244,114,182,0.12)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', textAlign: 'left' }}>
                  <span style={{ fontSize: '1.2rem' }}>🛡️</span>
                  <div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#9d174d' }}>Vista Administrador:</div>
                    <div style={{ fontSize: '0.68rem', color: '#be185d' }}>Código generado para verificación</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '1.15rem', fontWeight: 900, color: '#9d174d', letterSpacing: '3px', background: '#ffffff', padding: '3px 10px', borderRadius: '8px', border: '1px solid #fbcfe8' }}>
                    {adminOtpCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpCodeInput(adminOtpCode);
                      setAdminBypassPin(adminOtpCode);
                    }}
                    style={{ background: '#be185d', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '5px 10px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    Usar
                  </button>
                </div>
              </div>
            )}

            {!adminCodeBypass ? (
              <>
                {/* OTP INPUT */}
                <div style={{ marginBottom: '1.25rem' }}>
                  <label style={{ display: 'block', fontSize: '0.775rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.4rem', textAlign: 'center' }}>
                    INGRESE EL CÓDIGO DE 6 DÍGITOS
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    placeholder="------"
                    value={otpCodeInput}
                    onChange={(e) => setOtpCodeInput(e.target.value.replace(/[^0-9]/g, ''))}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleVerifyOtpAndAddPlanService(); }}
                    autoFocus
                    style={{ width: '100%', padding: '0.75rem', borderRadius: '12px', border: '2px solid #be185d', fontSize: '1.75rem', fontWeight: 900, textAlign: 'center', letterSpacing: '8px', color: '#0f172a', outline: 'none', background: '#fff' }}
                  />
                </div>

                {/* HELPER ACTIONS */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', fontSize: '0.75rem' }}>
                  <button
                    onClick={handleResendOtpCode}
                    disabled={otpSending}
                    style={{ background: 'none', border: 'none', color: '#be185d', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                  >
                    {otpSending ? 'Enviando...' : '🔄 Reenviar código'}
                  </button>
                  <button
                    onClick={() => setAdminCodeBypass(true)}
                    style={{ background: 'none', border: 'none', color: '#64748b', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                  >
                    🔑 Clave Gerencial
                  </button>
                </div>
              </>
            ) : (
              /* GERENCIAL PIN BYPASS FORM */
              <div style={{ marginBottom: '1.25rem', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', padding: '0.85rem' }}>
                <label style={{ display: 'block', fontSize: '0.775rem', fontWeight: 800, color: '#991b1b', marginBottom: '0.4rem', textAlign: 'center' }}>
                  CLAVE DE AUTORIZACIÓN GERENCIAL
                </label>
                <input
                  type="password"
                  placeholder="PIN Gerencial (ej. 2026) o Código"
                  value={adminBypassPin}
                  onChange={(e) => setAdminBypassPin(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleVerifyOtpAndAddPlanService(); }}
                  autoFocus
                  style={{ width: '100%', padding: '0.6rem', borderRadius: '10px', border: '1px solid #f87171', fontSize: '1.2rem', fontWeight: 800, textAlign: 'center', outline: 'none', color: '#991b1b' }}
                />
                {adminOtpCode && (
                  <button
                    type="button"
                    onClick={() => setAdminBypassPin(adminOtpCode)}
                    style={{ background: '#fee2e2', border: '1px dashed #f87171', color: '#991b1b', fontSize: '0.725rem', fontWeight: 800, borderRadius: '8px', padding: '5px 8px', marginTop: '0.45rem', width: '100%', cursor: 'pointer' }}
                  >
                    💡 Usar código generado: {adminOtpCode}
                  </button>
                )}
                <button
                  onClick={() => setAdminCodeBypass(false)}
                  style={{ background: 'none', border: 'none', color: '#dc2626', fontSize: '0.725rem', fontWeight: 700, cursor: 'pointer', marginTop: '0.5rem', width: '100%', textAlign: 'center' }}
                >
                  ← Volver a código por correo
                </button>
              </div>
            )}

            {/* ACTION BUTTONS */}
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                onClick={() => {
                  setShowOtpVerificationModal(false);
                  setPendingPlanService(null);
                }}
                style={{ flex: 1, padding: '0.75rem', borderRadius: '12px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer', color: '#475569', fontSize: '0.85rem' }}
              >
                Cancelar
              </button>
              <button
                onClick={handleVerifyOtpAndAddPlanService}
                disabled={otpVerifying || (!adminCodeBypass ? otpCodeInput.trim().length < 4 : adminBypassPin.trim().length < 4)}
                style={{ flex: 1.3, padding: '0.75rem', borderRadius: '12px', border: 'none', background: '#000000', color: '#ffffff', fontWeight: 900, cursor: 'pointer', fontSize: '0.85rem', opacity: (otpVerifying || (!adminCodeBypass ? otpCodeInput.trim().length < 4 : adminBypassPin.trim().length < 4)) ? 0.6 : 1 }}
              >
                {otpVerifying ? 'Verificando...' : 'Verificar y Facturar'}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ================= MODAL: PENDING TICKETS IN QUEUE ================= */}
      {showPendingTicketsModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1.25rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '24px', width: '100%', maxWidth: '780px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', overflow: 'hidden' }}>

            {/* MODAL HEADER */}
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: '38px', height: '38px', borderRadius: '12px', background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem', fontWeight: 800 }}>
                  🎫
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#0f172a' }}>
                      Tickets Pendientes en Atención
                    </h3>
                    <span style={{ background: '#be185d', color: '#ffffff', fontSize: '0.725rem', fontWeight: 900, padding: '2px 8px', borderRadius: '20px' }}>
                      {pendingTickets.length} {pendingTickets.length === 1 ? 'ticket' : 'tickets'}
                    </span>
                  </div>
                  <p style={{ margin: '0.15rem 0 0', fontSize: '0.775rem', color: '#64748b' }}>
                    Selecciona una atención en curso para abrir su factura o inicia una nueva
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowPendingTicketsModal(false)}
                style={{ background: '#e2e8f0', border: 'none', color: '#64748b', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontWeight: 800, fontSize: '0.9rem' }}
              >
                ✕
              </button>
            </div>

            {/* ACTION BAR INSIDE MODAL */}
            <div style={{ padding: '0.75rem 1.5rem', background: '#ffffff', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => {
                  handleStartBlankTicket();
                  setShowPendingTicketsModal(false);
                }}
                style={{ background: '#0f172a', color: '#ffffff', border: 'none', padding: '0.5rem 1rem', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <span>+ Factura Directa / En Blanco</span>
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={fetchPendingTickets}
                  style={{ background: '#f8fafc', border: '1px solid #cbd5e1', padding: '0.5rem 0.85rem', borderRadius: '10px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', color: '#475569', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                  <span>Refrescar Lista</span>
                </button>
              </div>
            </div>

            {/* SEARCH INPUT BAR INSIDE MODAL */}
            <div style={{ padding: '0.65rem 1.5rem', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input
                  type="text"
                  placeholder="🔍 Escribe el # de ticket (ej: SD-0310) o nombre de cliente..."
                  value={ticketSearchTerm}
                  onChange={(e) => setTicketSearchTerm(e.target.value)}
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '0.6rem 2.2rem 0.6rem 2.25rem',
                    borderRadius: '10px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    outline: 'none',
                    background: '#ffffff',
                    boxSizing: 'border-box'
                  }}
                />
                {ticketSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setTicketSearchTerm('')}
                    style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: '#cbd5e1', border: 'none', color: '#475569', borderRadius: '50%', width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 800 }}
                    title="Limpiar búsqueda"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* MODAL BODY (TICKETS LIST GRID) */}
            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1, background: '#f8fafc' }}>
              {(() => {
                const searchLower = ticketSearchTerm.toLowerCase().trim();
                const searchDigits = searchLower.replace(/\D/g, '');

                const filteredTickets = pendingTickets.filter(t => {
                  if (!searchLower) return true;
                  const tNum = (t.ticket_number || `SD-${String(t.id).slice(-4)}`).toLowerCase();
                  const cName = (t.client_name || '').toLowerCase();
                  const tId = String(t.id || '').toLowerCase();

                  return (
                    tNum.includes(searchLower) ||
                    cName.includes(searchLower) ||
                    tId.includes(searchLower) ||
                    (searchDigits.length > 0 && tNum.includes(searchDigits))
                  );
                });

                if (pendingTickets.length === 0) {
                  return (
                    <div style={{ background: '#ffffff', border: '2px dashed #cbd5e1', borderRadius: '16px', padding: '2.5rem 1.5rem', textAlign: 'center', color: '#64748b' }}>
                      <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>✨</div>
                      <h4 style={{ margin: '0 0 0.35rem', color: '#1e293b', fontWeight: 800, fontSize: '1rem' }}>No hay tickets en espera</h4>
                      <p style={{ margin: 0, fontSize: '0.825rem', color: '#64748b' }}>
                        Todas las atenciones de la sucursal se encuentran facturadas y cerradas.
                      </p>
                    </div>
                  );
                }

                if (filteredTickets.length === 0) {
                  return (
                    <div style={{ background: '#ffffff', border: '2px dashed #fca5a5', borderRadius: '16px', padding: '2rem 1.5rem', textAlign: 'center', color: '#991b1b' }}>
                      <div style={{ fontSize: '2.2rem', marginBottom: '0.35rem' }}>🔍</div>
                      <h4 style={{ margin: '0 0 0.35rem', fontWeight: 800, fontSize: '0.95rem' }}>No se encontró ningún ticket</h4>
                      <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: '#7f1d1d' }}>
                        No hay coincidencias para "{ticketSearchTerm}"
                      </p>
                      <button
                        type="button"
                        onClick={() => setTicketSearchTerm('')}
                        style={{ background: '#be185d', color: '#ffffff', border: 'none', padding: '0.45rem 1rem', borderRadius: '8px', fontSize: '0.775rem', fontWeight: 800, cursor: 'pointer' }}
                      >
                        Limpiar búsqueda
                      </button>
                    </div>
                  );
                }

                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.85rem' }}>
                    {filteredTickets.map((t) => {
                      const isSelected = selectedTicket?.id === t.id;
                      let totalAmt = Number(t.total || 0);

                      return (
                        <div
                          key={t.id}
                          onClick={() => {
                            handleSelectTicket(t);
                            setShowPendingTicketsModal(false);
                          }}
                          style={{
                            background: isSelected ? 'linear-gradient(135deg, #fff1f2, #ffffff)' : '#ffffff',
                            border: `1.5px solid ${isSelected ? '#be185d' : '#e2e8f0'}`,
                            borderRadius: '16px',
                            padding: '0.9rem',
                            cursor: 'pointer',
                            boxShadow: isSelected ? '0 4px 14px rgba(190,24,93,0.15)' : '0 2px 6px rgba(0,0,0,0.03)',
                            transition: 'all 0.15s ease',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.5rem'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.85rem', fontWeight: 900, color: isSelected ? '#be185d' : '#0f172a' }}>
                              🎫 {t.ticket_number || `SD-${String(t.id).slice(-4)}`}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                              <span style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', padding: '1px 6px', borderRadius: '6px', fontSize: '0.625rem', fontWeight: 800 }}>
                                En Atención
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDiscardTicket(e, t.id);
                                }}
                                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '2px', borderRadius: '4px', display: 'flex', alignItems: 'center' }}
                                title="Descartar ticket"
                              >
                                <XCircle size={15} />
                              </button>
                            </div>
                          </div>

                          <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 800, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            👤 {t.client_name || 'Invitado / General'}
                          </p>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.725rem', color: '#64748b', borderTop: '1px solid #f1f5f9', paddingTop: '0.45rem', marginTop: '0.2rem' }}>
                            <span>🕒 {new Date(t.visited_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            <strong style={{ color: totalAmt > 0 ? '#15803d' : '#be185d', fontWeight: 900, fontSize: '0.825rem' }}>
                              {totalAmt > 0 ? `RD$ ${totalAmt.toLocaleString('es-DO', { minimumFractionDigits: 2 })}` : 'En proceso'}
                            </strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* MODAL FOOTER */}
            <div style={{ padding: '0.85rem 1.5rem', background: '#ffffff', borderTop: '1px solid #e2e8f0', textAlign: 'right' }}>
              <button
                type="button"
                onClick={() => setShowPendingTicketsModal(false)}
                style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.825rem', fontWeight: 700, color: '#475569', cursor: 'pointer' }}
              >
                Cerrar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ================= MODAL: PLAN DETAILS MODAL ================= */}
      {showPlanDetailsModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1.25rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '24px', width: '100%', maxWidth: '460px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', overflow: 'hidden', border: '1px solid #e2e8f0' }}>

            {/* MODAL HEADER */}
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ffffff' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: isPendingPayment ? '#b45309' : (isContractCancelled ? '#991b1b' : '#0f172a'), letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                  {(isPendingPayment || isContractCancelled) ? 'ESTADO DE SUSCRIPCIÓN' : 'DETALLE MEMBRESÍA'}
                </h3>
                {isPendingPayment && (
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, background: '#fef3c7', color: '#b45309', padding: '2px 8px', borderRadius: '8px', border: '1px solid #fde68a' }}>
                    SUSPENDIDO FALTA DE PAGO
                  </span>
                )}
                {isContractCancelled && !isPendingPayment && (
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, background: '#fee2e2', color: '#dc2626', padding: '2px 8px', borderRadius: '8px', border: '1px solid #fecaca' }}>
                    CANCELADO
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowPlanDetailsModal(false)}
                style={{ background: '#f1f5f9', border: 'none', color: '#64748b', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontWeight: 800, fontSize: '0.9rem' }}
              >
                ✕
              </button>
            </div>

            {/* MODAL BODY */}
            <div style={{ padding: '1.5rem 1.75rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem', background: '#ffffff' }}>

              {isPendingPayment && (
                <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '14px', padding: '1rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '1.35rem', lineHeight: 1 }}>⚠️</span>
                  <div>
                    <div style={{ fontWeight: 800, color: '#b45309', fontSize: '0.95rem' }}>
                      Suscripción Suspendida por Falta de Pago
                    </div>
                    <div style={{ color: '#92400e', fontSize: '0.85rem', marginTop: '4px', lineHeight: 1.4 }}>
                      Este cliente tiene su cobro recurrente pendiente o fallido. No dispone de beneficios bonificados hasta regularizar su suscripción. Todos los servicios deben facturarse a su tarifa regular.
                    </div>
                  </div>
                </div>
              )}

              {isContractCancelled && !isPendingPayment && (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '14px', padding: '1rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                  <span style={{ fontSize: '1.35rem', lineHeight: 1 }}>🚫</span>
                  <div>
                    <div style={{ fontWeight: 800, color: '#991b1b', fontSize: '0.95rem' }}>
                      Suscripción Membresía Cancelada
                    </div>
                    <div style={{ color: '#b91c1c', fontSize: '0.85rem', marginTop: '4px', lineHeight: 1.4 }}>
                      Este cliente no tiene una membresía activa. Todos los servicios deben facturarse a su tarifa regular.
                    </div>
                  </div>
                </div>
              )}

              {/* SECTION: BENEFICIOS DISPONIBLES */}
              <div>
                <h4 style={{ margin: '0 0 0.85rem 0', fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                  Beneficios disponibles
                </h4>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {/* ITEM 1: LAVADOS Y SECADOS */}
                  {(() => {
                    const regCount = getRegularWashesCount();
                    const totalAllowed = getTotalBenefitsCount();
                    const isAvailable = regCount > 0 && !isPendingPayment && !isContractCancelled;

                    return (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div style={{ width: '22px', height: '22px', borderRadius: '6px', background: isAvailable ? '#10b981' : '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffffff', fontSize: '13px', fontWeight: 900, flexShrink: 0 }}>
                          {isAvailable ? '✓' : '✕'}
                        </div>
                        <span style={{ fontSize: '0.95rem', fontWeight: 700, color: isAvailable ? '#1e293b' : '#64748b' }}>
                          {isPendingPayment
                            ? '0/4 Lavados y Secados (Suspendido)'
                            : (isContractCancelled
                              ? '0/4 Lavados y Secados (Cancelado)'
                              : (regCount > 0
                                ? `${regCount}/${totalAllowed} Lavados y Secados`
                                : `0/${totalAllowed} Lavados y Secados (Agotados en este ciclo)`))}
                        </span>
                      </div>
                    );
                  })()}

                  {/* ITEM 2: EXTRA O TRATAMIENTO */}
                  {(() => {
                    const extraCount = getExtraBenefitsCount();
                    const isAvailable = extraCount > 0 && !isPendingPayment && !isContractCancelled;

                    return (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div style={{ width: '22px', height: '22px', borderRadius: '6px', background: isAvailable ? '#10b981' : '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffffff', fontSize: '13px', fontWeight: 900, flexShrink: 0 }}>
                          {isAvailable ? '✓' : '✕'}
                        </div>
                        <span style={{ fontSize: '0.95rem', fontWeight: 700, color: isAvailable ? '#1e293b' : '#64748b' }}>
                          {(isPendingPayment || isContractCancelled)
                            ? 'Sin tratamientos bonificados'
                            : (extraCount > 0
                              ? `${extraCount}/1 Lavado y secado extra o 1 uso de tratamiento profundo`
                              : '0/1 Lavado y secado extra o tratamiento profundo (Agotado)')}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* SECTION: REGALOS */}
              <div style={{ paddingTop: '0.35rem' }}>
                <h4 style={{ margin: '0 0 0.85rem 0', fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                  Regalos
                </h4>

                {(() => {
                  const bday = getBirthdayCountdown(clientFound);
                  if (bday.isAvailable) {
                    return (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <span style={{ fontSize: '1.35rem', lineHeight: 1 }}>🎁</span>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#15803d' }}>
                            Regalo de cumpleaños disponible
                          </span>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#16a34a' }}>
                            {bday.isToday ? '¡Disponible hoy por su cumpleaños! 🎂' : '¡Disponible esta semana por cumpleaños! 🎉'}
                          </span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', opacity: 0.75 }}>
                      <span style={{ fontSize: '1.35rem', lineHeight: 1, filter: 'grayscale(1)' }}>🎁</span>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontSize: '0.95rem', fontWeight: 700, color: '#64748b' }}>
                          Regalo de cumpleaños no disponible
                        </span>
                        <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#94a3b8' }}>
                          {bday.diffDays !== null ? `Faltan ${bday.diffDays} días para su fecha de cumpleaños` : 'Fecha de cumpleaños no registrada'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* SECTION: ESTADO DE SUSCRIPCIÓN */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', paddingTop: '0.35rem' }}>
                <div style={{ width: '22px', height: '22px', borderRadius: '6px', background: isContractCancelled ? '#fee2e2' : '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', color: isContractCancelled ? '#dc2626' : '#ffffff', fontSize: '13px', fontWeight: 900, flexShrink: 0, marginTop: '2px' }}>
                  {isContractCancelled ? '✕' : '✓'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: '0.95rem', fontWeight: 800, color: isContractCancelled ? '#991b1b' : '#0f172a', lineHeight: 1.2 }}>
                    {isContractCancelled ? 'Suscripción Cancelada' : 'Beneficios renovados'}
                  </span>
                  <span style={{ fontSize: '0.875rem', color: '#64748b', fontWeight: 600, marginTop: '3px' }}>
                    {getRenewalDateText()}
                  </span>
                </div>
              </div>

            </div>

            {/* MODAL FOOTER */}
            <div style={{ padding: '1rem 1.5rem', background: '#f8fafc', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: (hasActivePlan && getBenefitsCount() > 0) ? 'space-between' : 'flex-end', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              {isPendingPayment ? (
                <div style={{ color: '#b45309', fontWeight: 800, fontSize: '0.85rem' }}>
                  ⚠️ Membresía con cobro pendiente. Regularice el pago para utilizar sus beneficios.
                </div>
              ) : (
                hasActivePlan && (
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {getRegularWashesCount() > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          addPlanWashToTicket(false);
                          setShowPlanDetailsModal(false);
                        }}
                        style={{ background: '#be185d', color: '#ffffff', border: 'none', padding: '0.65rem 1rem', borderRadius: '12px', fontSize: '0.825rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                      >
                        <span>+ Canjear Lavado</span>
                      </button>
                    )}
                    {getExtraBenefitsCount() > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            addPlanWashToTicket(true);
                            setShowPlanDetailsModal(false);
                          }}
                          style={{ background: '#7c3aed', color: '#ffffff', border: 'none', padding: '0.65rem 1rem', borderRadius: '12px', fontSize: '0.825rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                        >
                          <span>🎁 Regalo: Tratamiento</span>
                        </button>
                        {getRegularWashesCount() <= 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              addPlanWashToTicket(false);
                              setShowPlanDetailsModal(false);
                            }}
                            style={{ background: '#ca8a04', color: '#ffffff', border: 'none', padding: '0.65rem 1rem', borderRadius: '12px', fontSize: '0.825rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                          >
                            <span>🎁 Regalo: Lavado Extra</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )
              )}
              <button
                type="button"
                onClick={() => setShowPlanDetailsModal(false)}
                style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '0.65rem 1.25rem', borderRadius: '12px', fontSize: '0.825rem', fontWeight: 700, color: '#475569', cursor: 'pointer' }}
              >
                Cerrar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ================= MODAL: SMART RECOMMENDATIONS MODAL ================= */}
      {showRecommendationsModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '1.25rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '24px', width: '100%', maxWidth: '520px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', overflow: 'hidden' }}>

            {/* MODAL HEADER */}
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#faf5ff' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <div style={{ width: '38px', height: '38px', borderRadius: '12px', background: '#f3e8ff', color: '#9333ea', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Sparkles size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                    Recomendaciones Personalizadas
                  </h3>
                  <p style={{ margin: '0.15rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                    Basado en las preferencias y consumos de {clientFound?.nombre || clientFound?.name || 'Cliente'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowRecommendationsModal(false)}
                style={{ background: '#f1f5f9', border: 'none', color: '#64748b', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontWeight: 800, fontSize: '0.9rem' }}
              >
                ✕
              </button>
            </div>

            {/* MODAL BODY */}
            <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {getSmartRecommendations().map((rec, idx) => (
                <div
                  key={rec.id || idx}
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #f1f5f9',
                    borderRadius: '16px',
                    padding: '0.9rem 1rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.02)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                      <strong style={{ color: '#0f172a', fontSize: '0.9rem' }}>{rec.nombre}</strong>
                      <span style={{ background: '#fdf4ff', color: '#9333ea', fontSize: '0.675rem', fontWeight: 700, padding: '2px 7px', borderRadius: '6px' }}>
                        {rec.tiempo || 'Recomendado'}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#be185d', marginTop: '0.2rem', display: 'block' }}>
                      RD$ {(rec.precio || 600).toLocaleString('es-DO')}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      addServiceToLineItems(rec);
                      setShowRecommendationsModal(false);
                    }}
                    style={{
                      background: '#7c3aed',
                      color: '#ffffff',
                      border: 'none',
                      padding: '0.5rem 0.95rem',
                      borderRadius: '10px',
                      fontSize: '0.775rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      boxShadow: '0 2px 6px rgba(124, 58, 237, 0.25)',
                      flexShrink: 0
                    }}
                  >
                    <Plus size={14} />
                    <span>+ Agregar</span>
                  </button>
                </div>
              ))}
            </div>

            {/* MODAL FOOTER */}
            <div style={{ padding: '0.85rem 1.5rem', background: '#f8fafc', borderTop: '1px solid #e2e8f0', textAlign: 'right' }}>
              <button
                type="button"
                onClick={() => setShowRecommendationsModal(false)}
                style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.825rem', fontWeight: 700, color: '#475569', cursor: 'pointer' }}
              >
                Cerrar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ================= MODAL: SECUENCIAS FISCALES AGOTADAS ================= */}
      {showBlockedSequenceModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1060, padding: '1.25rem' }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '540px', borderRadius: '20px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)', overflow: 'hidden', border: '2px solid #ef4444' }}>
            <div style={{ background: '#ef4444', color: '#ffffff', padding: '1.2rem 1.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <ShieldAlert size={26} />
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900 }}>BLOQUEO POR AGOTAMIENTO DE SECUENCIAS FISCALES</h3>
                <span style={{ fontSize: '0.75rem', opacity: 0.9 }}>DGII — e-NCF {blockedSequenceInfo?.tipo_comprobante || 'Fiscal'}</span>
              </div>
            </div>
            <div style={{ padding: '1.5rem', color: '#1e293b' }}>
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', padding: '1rem', marginBottom: '1.25rem' }}>
                <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: '1.6', fontWeight: 700, color: '#991b1b', whiteSpace: 'pre-line' }}>
                  {blockedSequenceInfo?.message || `No hay comprobantes fiscales disponibles.\n\nSe agotaron las secuencias autorizadas para este tipo de factura.\n\nFavor de notificar al administrador para agregar nuevas secuencias fiscales.\n\nPuede guardar o imprimir una precuenta, pero no finalizar la factura ni registrar el cobro.`}
                </p>
                {blockedSequenceInfo?.code && (
                  <div style={{ marginTop: '0.65rem', paddingTop: '0.5rem', borderTop: '1px dashed #fca5a5', fontSize: '0.75rem', fontWeight: 800, color: '#b91c1c' }}>
                    Motivo técnico: <span style={{ fontFamily: 'monospace', background: '#fee2e2', padding: '0.15rem 0.4rem', borderRadius: '4px' }}>[{blockedSequenceInfo.code}]</span>
                  </div>
                )}
              </div>
              <div style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '1.5rem', background: '#f8fafc', padding: '0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span><strong>Tipo de comprobante solicitado:</strong></span>
                  <span>{blockedSequenceInfo?.nombre_comprobante || blockedSequenceInfo?.tipo_comprobante || 'Factura Fiscal'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span><strong>Estado de venta:</strong></span>
                  <span style={{ color: '#d97706', fontWeight: 700 }}>Pendiente (No cobrada ni facturada)</span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setShowBlockedSequenceModal(false)}
                  style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', padding: '0.65rem 1.1rem', borderRadius: '10px', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}
                >
                  Continuar Editando
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setShowBlockedSequenceModal(false);
                    await handleSaveAndPrintPrecuenta();
                  }}
                  style={{ background: '#be185d', color: '#ffffff', border: 'none', padding: '0.65rem 1.25rem', borderRadius: '10px', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem', boxShadow: '0 4px 10px rgba(190, 24, 93, 0.3)' }}
                >
                  <Printer size={16} />
                  <span>Imprimir Precuenta</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: DIGITAL CONTRACT ONBOARDING ================= */}
      {showContractModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1040, padding: '1.25rem' }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '1050px', maxHeight: '92vh', borderRadius: '24px', overflowY: 'auto', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', padding: '2rem', boxSizing: 'border-box', position: 'relative' }}>
            <DigitalContract
              initialClient={clientFound}
              isModal={true}
              onClose={() => setShowContractModal(false)}
              onContractCreated={async () => {
                setShowContractModal(false);
                if (clientFound) {
                  await loadClientPlanData(clientFound.id, clientFound.nombre || clientFound.name);
                }
              }}
            />
          </div>
        </div>
      )}

      {/* ================= MODAL: FACTURAS DE LA CAJA ACTIVA ================= */}
      <CajaInvoicesModal
        isOpen={showCajaInvoicesModal}
        onClose={() => setShowCajaInvoicesModal(false)}
        activeRegister={activeRegister}
        loadingCajaInvoices={loadingCajaInvoices}
        cajaInvoices={cajaInvoices}
        emailSendingId={emailSendingId}
        onPrintInvoice={(inv) => {
          setPrintableInvoiceData(inv);
          setShowInvoicePrintModal(true);
        }}
        onSendEmailInvoice={(inv) => handleSendEmailInvoice(inv)}
        onOpenVoidModal={(inv) => handleOpenVoidModal(inv)}
      />

      {/* MODAL / PANTALLA MOTIVACIONAL DE RECEPCIÓN (AL ABRIR CAJA O ROTACIÓN 30 MIN) */}
      <ReceptionMotivationalModal
        isOpen={showMotivationalModal}
        onClose={() => setShowMotivationalModal(false)}
        userName={currentUser?.nombre || currentUser?.name || 'Recepción'}
        salonName={salonsList.find(s => String(s.id) === String(salonId))?.name || 'Sistema de Gestión'}
      />

      {/* MODAL DE IMPRESIÓN OFICIAL DE CIERRE Y ARQUEO DE CAJA */}
      {showCloseRegisterPrintModal && closeRegisterPrintData && (
        <CashRegisterClosePrintModal
          isOpen={showCloseRegisterPrintModal}
          onClose={() => {
            setShowCloseRegisterPrintModal(false);
            setCloseRegisterPrintData(null);
          }}
          reportData={closeRegisterPrintData}
        />
      )}

    </div>
  );
};

export default VisitRecorder;
