import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { dataService } from '../../utils/dataService';
import { getCardNetErrorMessage } from '../../utils/cardnetErrors';
import { loadCardNetScript } from '../../utils/cardnetScriptLoader';
import { 
  FileSignature, Camera, ShieldCheck, Smartphone, Info, Search, UserCheck, CreditCard, 
  Calendar, TrendingUp, Scissors, Trash2, Edit2, Plus, ArrowLeft, RefreshCw, AlertTriangle, 
  User, Award, Mail, Phone, Settings, Users, DollarSign, MapPin, Banknote, Store, Star, 
  Sparkles, MessageCircle, LayoutGrid, List, ChevronLeft, ChevronRight, Cake, ArrowUpDown, 
  Filter, Eye, CheckCircle2, Building2, X as CloseIcon, FilePlus
} from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { motion, AnimatePresence } from 'framer-motion';
import { useNotification } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../context/EntitlementsContext';
import { hasUiPermission } from '../../utils/rbacCatalog';
import { Lock, CheckCircle, ShieldOff } from 'lucide-react';
import { formatName, getInitials } from '../../utils/formatters';

// Helpers para WhatsApp y Cumpleaños
const getWhatsAppUrl = (phone, clientName) => {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (!digits || digits.length < 7) return null;
  const cleanNumber = digits.length === 10 ? `1${digits}` : digits;
  const msg = encodeURIComponent(`¡Hola ${clientName || ''}! Te saludamos de Membresía / SalonPro.`);
  return `https://wa.me/${cleanNumber}?text=${msg}`;
};

// Skeleton Loader Box for asynchronous sections (CL-09)
const SkeletonBox = ({ width = '100%', height = '20px', borderRadius = '8px', style = {} }) => (
  <div 
    style={{
      width,
      height,
      borderRadius,
      background: 'linear-gradient(90deg, #f1f5f9 0%, #e2e8f0 50%, #f1f5f9 100%)',
      backgroundSize: '200% 100%',
      animation: 'pulse 1.5s ease-in-out infinite',
      ...style
    }}
  />
);

const isBirthdayThisWeek = (birthdayStr) => {
  if (!birthdayStr) return false;
  try {
    const today = new Date();
    const bday = new Date(birthdayStr);
    if (isNaN(bday.getTime())) return false;
    const bdayMonth = bday.getUTCMonth();
    const bdayDay = bday.getUTCDate();
    const thisYearBday = new Date(today.getFullYear(), bdayMonth, bdayDay);
    
    // Normalizar horas
    today.setHours(0, 0, 0, 0);
    thisYearBday.setHours(0, 0, 0, 0);
    
    const diffDays = Math.round((thisYearBday.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays >= 0 && diffDays <= 7;
  } catch {
    return false;
  }
};

const ClientProfile = () => {
  const { t } = useTranslation();
  const { showNotification } = useNotification();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [visitsCurrentPage, setVisitsCurrentPage] = useState(1);
  const VISITS_PER_PAGE = 10;
  const [client, setClient] = useState(null);
  const [allClients, setAllClients] = useState([]);
  const [visits, setVisits] = useState([]);
  const [payments, setPayments] = useState([]);
  const { user } = useAuth();
  const isAdmin = user?.role?.toLowerCase() === 'admin' || 
                  user?.role?.toLowerCase() === 'administrador' || 
                  user?.role_name?.toLowerCase() === 'administrador' ||
                  user?.role_name?.toLowerCase() === 'admin';
  const canCreateClient = isAdmin || hasUiPermission(user, 'clients.create', 'clients.edit');
  const canEditClient = isAdmin || hasUiPermission(user, 'clients.edit');
  
  // OTP & Staff States
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpValue, setOtpValue] = useState('');
  const [activeOtpCode, setActiveOtpCode] = useState(null);
  const [deductingService, setDeductingService] = useState(null);
  const [isVerifying, setIsVerifying] = useState(false);
  
  // List Controls & Filters
  const [listFilter, setListFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all, active, pending, cancelled, inactive
  const [salonFilter, setSalonFilter] = useState('all'); // all, or salon_id
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'
  // Clientes/CRM está en BASE y PRO; los paneles de membresía/contratos/tarjetas/cobros solo existen en PRO.
  const { hasFeature, loading: entitlementsLoading } = useEntitlements();
  const showMemberships = hasFeature('memberships');
  const [sortBy, setSortBy] = useState('name_asc'); // 'name_asc' | 'name_desc' | 'status' | 'empresa'
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(12);
  const [salonsList, setSalonsList] = useState([]);
  
  const [giftCards, setGiftCards] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [selectedStaff, setSelectedStaff] = useState({
    peluquera: '',
    lavaPelo: '',
    manicurista: ''
  });

  // Survey States
  const [showSurveyModal, setShowSurveyModal] = useState(false);
  const [pendingSurvey, setPendingSurvey] = useState(null);
  const [surveyForm, setSurveyForm] = useState({
    q1: 10, q2: 10, q3: 10, q4: 10, q5: 10, q6: ''
  });
  const [isSubmittingSurvey, setIsSubmittingSurvey] = useState(false);
  const [actionModal, setActionModal] = useState({ open: false, type: null, code: '', loading: false });

  useEffect(() => {
    const fetchAll = async () => {
      try {
        const clientsData = await dataService.getClients().catch(() => []);

        if (!Array.isArray(clientsData)) {
          setAllClients([]);
          return;
        }

        const mapped = clientsData.map(c => ({
          ...c,
          nombre: formatName(c.nombre),
          planName: c.planName || 'Sin Plan'
        }));

        setAllClients(mapped);
      } catch (err) {
        console.error("Error fetching clients in Profile:", err);
        setAllClients([]);
      }
    };
    const fetchEmployees = async () => {
      try {
        const data = await dataService.getEmployees();
        setEmployees(data || []);
      } catch (err) {
        console.error("Error fetching employees:", err);
      }
    };
    const fetchSalons = async () => {
      try {
        const data = await dataService.getSalons();
        setSalonsList(data || []);
      } catch (err) {
        console.error("Error fetching salons:", err);
      }
    };
    fetchAll();
    fetchEmployees();
    fetchSalons();
  }, []); // Load once on mount

  useEffect(() => {
    if (entitlementsLoading || !showMemberships) return;
    dataService.getPlans()
      .then((data) => setAllPlansList(data || []))
      .catch((err) => console.error('Error fetching plans catalog in Profile:', err));
  }, [entitlementsLoading, showMemberships]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const clientId = params.get('id');
    const cedula = params.get('cedula');
    const searchVal = params.get('search');

    if (clientId) {
      dataService.getClientById(clientId).then(found => {
        if (found) {
          selectClient(found);
          setSearchTerm(found.cedula || found.nombre || '');
        }
      }).catch(err => console.error('Error auto-loading client by ID:', err));
    } else if (cedula) {
      setSearchTerm(cedula);
      dataService.findClientByCedula(cedula).then(found => {
        if (found) {
          selectClient(found);
        }
      }).catch(err => console.error('Error auto-loading client by cedula:', err));
    } else if (searchVal) {
      setSearchTerm(searchVal);
      dataService.findClientByCedula(searchVal).then(found => {
        if (found) {
          selectClient(found);
        }
      }).catch(err => console.error('Error auto-loading client by search:', err));
    }
  }, [location.search]);

  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!searchTerm.trim()) {
      setClient(null);
      return;
    }
    const clean = searchTerm.trim().toLowerCase();
    
    // Primero buscar localmente en allClients (por cédula, nombre, teléfono o email)
    const localMatch = allClients.find(c => 
      (c.cedula && c.cedula.toLowerCase() === clean) ||
      (c.nombre && c.nombre.toLowerCase().includes(clean)) ||
      (c.telefono && String(c.telefono).includes(clean)) ||
      (c.email && c.email.toLowerCase().includes(clean))
    );

    if (localMatch) {
      await selectClient(localMatch);
      return;
    }

    // Si no está local, buscar en el servidor
    try {
      const found = await dataService.findClientByCedula(searchTerm);
      if (found) {
        await selectClient(found);
      } else {
        showNotification('No se encontró ningún cliente con ese criterio', 'warning');
      }
    } catch (err) {
      showNotification('Error al consultar cliente: ' + err.message, 'error');
    }
  };

  const [contracts, setContracts] = useState([]);
  const [activePlans, setActivePlans] = useState([]);
  const [allPlansList, setAllPlansList] = useState([]);
  const [pendingCharge, setPendingCharge] = useState(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [cardInfo, setCardInfo] = useState(null);
  const [allCards, setAllCards] = useState([]);
  const [editingCard, setEditingCard] = useState(null);
  const [editCardForm, setEditCardForm] = useState({ expiration: '', enable: true });
  
  // Get the primary active contract for display
  const contract = contracts.find(c => c.status === 'Active' || c.status === 'Pending_Retry') || contracts[0];

  const [isEditing, setIsEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const saveEditInFlightRef = useRef(false);
  const [editForm, setEditForm] = useState({ nombre: '', email: '', telefono: '', cedula: '', salon_id: 1 });
  
  // Card Update states
  const [isUpdatingCard, setIsUpdatingCard] = useState(false);
  const [cardnetLog, setCardnetLog] = useState('');
  const [isProcessingCard, setIsProcessingCard] = useState(false);
  const [useSimulatedModal, setUseSimulatedModal] = useState(false);

  // Salons list is initialized once on mount in the primary useEffect (fetchSalons)

  const selectClient = async (found) => {
    setCardInfo(null); // Reset state before new fetch
    setIsLoadingDetails(true);
    setVisitsCurrentPage(1);

    // Clear previous client sub-data immediately to prevent residual stale data (CL-09)
    setContracts([]);
    setActivePlans([]);
    setVisits([]);
    setPayments([]);
    setGiftCards([]);
    setAllCards([]);
    setPendingSurvey(null);
    const formattedFound = {
      ...found,
      nombre: formatName(found.nombre)
    };
    setClient(formattedFound);
    const initialBday = found.fecha_nacimiento ? String(found.fecha_nacimiento).split('T')[0] : '';
    setEditForm({
      nombre: formatName(found.nombre || ''),
      email: found.email || '',
      telefono: found.telefono || '',
      cedula: found.cedula || '',
      calle: found.calle || '',
      numero: found.numero || '',
      sector: found.sector || '',
      ciudad: found.ciudad || '',
      salon_id: found.salon_id || 1,
      fecha_nacimiento: initialBday
    });

    // Also fetch fresh client data from server in background to avoid any stale data
    if (found.id) {
      dataService.getClientById(found.id).then(freshClient => {
        if (freshClient) {
          setClient(prev => ({ ...prev, ...freshClient }));
          if (freshClient.fecha_nacimiento) {
            const freshBday = String(freshClient.fecha_nacimiento).split('T')[0];
            setEditForm(prev => ({ ...prev, fecha_nacimiento: freshBday }));
          }
        }
      }).catch(() => {});
    }

    let contractsFound = [];
    try {
      // Execute all independent API fetches in parallel for maximum speed
      const [
        visitsData,
        paymentsData,
        giftsData,
        cardsData,
        rawContracts,
        allPlans,
        pendingSurveyData
      ] = await Promise.all([
        dataService.getVisitsByClient(found.id).catch(() => []),
        showMemberships ? dataService.getPaymentsByClient(found.id).catch(() => []) : Promise.resolve([]),
        dataService.getGiftsByClient(found.id).catch(() => []),
        showMemberships ? dataService.getPaymentProfilesByClient(found.id).catch(() => []) : Promise.resolve([]),
        showMemberships ? dataService.getContractByClient(found.id).catch(() => []) : Promise.resolve([]),
        showMemberships
          ? ((allPlansList && allPlansList.length > 0) ? Promise.resolve(allPlansList) : dataService.getPlans().catch(() => []))
          : Promise.resolve([]),
        dataService.getPendingSurvey(found.id).catch(() => null)
      ]);

      contractsFound = Array.isArray(rawContracts) ? rawContracts : [];
      setVisits(visitsData || []);
      setPayments(paymentsData || []);
      setGiftCards(giftsData || []);
      setAllPlansList(allPlans || []);

      const cardList = Array.isArray(cardsData) ? cardsData : [];
      setAllCards(cardList);
      const activeCard = cardList.find(p => p.Enable === "1" || p.Enabled === true) || cardList[0] || null;
      setCardInfo(activeCard);

      if (Array.isArray(contractsFound)) {
        setContracts(contractsFound);
        const planesActivos = (allPlans || []).filter(p => contractsFound.some(c => c.plan_id === p.id && (c.status === 'Active' || c.status === 'Pending_Retry')));
        setActivePlans(planesActivos);
      } else {
        setContracts([]);
        setActivePlans([]);
      }

      setPendingSurvey(pendingSurveyData);
    } catch (e) {
      console.error("Error loading client details in parallel:", e);
    } finally {
      setIsLoadingDetails(false);
    }

    // Clear search to show the current selected one
    setSearchTerm(found.cedula);

    if (found.status === 'Cancelled' || contractsFound?.some(c => c.status === 'Cancelled')) {
      showNotification('ATENCIÓN: Este cliente tiene su contrato CANCELADO voluntariamente.', 'error');
    } else if (found.status === 'Inactive' || (contractsFound && contractsFound.some(c => c.status === 'Pending_Retry'))) {
      showNotification('AVISO: Cliente con cobro pendiente (tarjeta declinada por el banco).', 'warning');
    }
  };

  const handleManualPayment = async (targetContract, targetPlan) => {
    const c = targetContract || contract || (contracts && contracts[0]);
    if (!c) {
      showNotification('No se encontró ningún contrato para este cliente.', 'error');
      return;
    }

    const p = targetPlan 
      || (allPlansList || []).find(pl => pl.id === c.plan_id) 
      || (activePlans || []).find(pl => pl.id === c.plan_id) 
      || { price: c.contract_price || '1950.00', title: c.planTitle || 'Membresía' };
    
    const clientName = client?.nombre || 'la clienta';
    if (window.confirm(`¿Estás seguro de registrar un cobro en Efectivo/POS de RD$ ${parseFloat(p.price).toLocaleString()} para reactivar la membresía "${p.title}" de ${clientName}?`)) {
      try {
        await dataService.renewManualContract(client?.id, p.price);
        showNotification('¡Pago registrado exitosamente! La membresía fue reactivada.', 'success');
        // Reload fresh data
        await selectClient(client);
      } catch (e) {
        showNotification('Error: ' + e.message, 'error');
      }
    }
  };

  const handleSaveEdit = async () => {
    if (saveEditInFlightRef.current) return;
    saveEditInFlightRef.current = true;
    setSavingEdit(true);
    try {
      const cleanBday = editForm.fecha_nacimiento ? editForm.fecha_nacimiento.split('T')[0] : '';
      const formattedClientName = formatName(editForm.nombre);
      const payload = {
        ...editForm,
        nombre: formattedClientName,
        fecha_nacimiento: cleanBday,
        fechaNacimiento: cleanBday
      };
      await dataService.updateClient(client.id, payload);
      const updatedClient = { ...client, ...payload, nombre: formattedClientName, fecha_nacimiento: cleanBday };
      setClient(updatedClient);
      setAllClients(prev => (prev || []).map(c => (String(c.id) === String(client.id) || (c.cedula && c.cedula === client.cedula)) ? { ...c, ...payload, nombre: formattedClientName, fecha_nacimiento: cleanBday } : c));
      setIsEditing(false);
      showNotification('Perfil actualizado con éxito', 'success');
    } catch (e) {
      showNotification('Error al actualizar: ' + e.message, 'error');
    } finally {
      saveEditInFlightRef.current = false;
      setSavingEdit(false);
    }
  };

  const openCardNetUpdater = async () => {
    setCardnetLog('');
    setUseSimulatedModal(false);
    setIsUpdatingCard(true);
    setIsProcessingCard(true);

    try {
      console.log("[CARDNET] Iniciando sesión para actualización...");
      const customer = await dataService.cardnetCreateCustomer(client?.email, client?.id);

      const uniqueId = customer.uniqueId || customer.UniqueID || customer.fullResponse?.UniqueID;
      const customerId = customer.customerId || customer.CustomerId || customer.fullResponse?.CustomerId;

      if (!uniqueId) {
        throw new Error(customer.error || "No se pudo obtener sesión de CardNet.");
      }

      const public_key = customer.publicKey || customer.PublicKey || "J_eHXPYlDo9wlFpFXjgalm_I56ONV7HQ";
      const capture_url = customer.captureUrl || customer.CaptureURL || "https://labservicios.cardnet.com.do/servicios/tokens/v1/Capture";

      // Cargar dinámicamente la librería de CardNet con las credenciales de esta sesión
      await loadCardNetScript(public_key, capture_url);

      if (typeof window.PWCheckout === 'undefined') {
        throw new Error("SDK CardNet no se pudo inicializar.");
      }

      // PARCHE ANTI-CRASH PARA CARDNET EN PERFIL
      const patchCardnet = setInterval(() => {
          if (window.PWCheckout && window.PWCheckout.Iframe && window.PWCheckout.Iframe.Close) {
              clearInterval(patchCardnet);
              const originalClose = window.PWCheckout.Iframe.Close;
              window.PWCheckout.Iframe.Close = function () {
                  console.log("[CardNet Perfil] Intentando cerrar iframe...");
                  if (!document.getElementById(window.PWCheckout.Iframe.frameId)) {
                      console.warn("[CardNet Perfil] El Iframe ya no existe, ignorando cierre para evitar crash.");
                      return;
                  }
                  try {
                      originalClose.apply(this, arguments);
                      console.log("[CardNet Perfil] Cierre ejecutado.");
                  } catch (err) {
                      console.error("[CardNet Perfil] Error interno silenciado:", err);
                  }
              };
          }
      }, 100);

      window.PWCheckout.Bind("tokenCreated", async (token) => {
        if (token && token.TokenId) {
          clearInterval(patchCardnet);
          try {
            showNotification("Validando nueva tarjeta...");
            const res = await dataService.updatePaymentMethod(client.id, token.TokenId);
            if (res.success) {
              showNotification("¡Tarjeta actualizada con éxito!", "success");
              setIsUpdatingCard(false);
              await selectClient(client); // Refresh card info
              
              // Cierre limpio
              setTimeout(() => {
                try { if (window.PWCheckout?.Iframe) window.PWCheckout.Iframe.Close(); } catch(e) {}
              }, 500);
            } else {
              throw new Error(res.error || "Error al vincular.");
            }
          } catch (e) {
            setCardnetLog(e.message);
          }
        }
      });

      // Configurar propiedades correctas para el Iframe (sin imagen rota de Imgur)
      window.PWCheckout.SetProperties({
        "name": client.salon_name || "Membresía / SalonPro",
        "email": client.email || "correo@default.com",
        "button_label": "Guardar Tarjeta",
        "description": "Actualización de Método de Pago",
        "currency": "DOP",
        "amount": "0", 
        "lang": "ESP",
        "form_id": "checkout_form_fake_profile",
        "checkout_card": "1",
        "session_id": uniqueId,
        "autoSubmit": "false"
      });

      let cleanCaptureUrl = capture_url;
      if (!cleanCaptureUrl.endsWith('/')) cleanCaptureUrl += '/';
      const finalUrl = `${cleanCaptureUrl}?key=${public_key}&session_id=${uniqueId}`;
      
      setIsProcessingCard(false);
      window.PWCheckout.OpenIframeCustom(finalUrl, uniqueId);

    } catch (e) {
      console.warn("[CARDNET] Error en sesión real. Activando simulación local:", e.message);
      showNotification("Servidor de CardNet fuera de línea. Activando modo de simulación local de contingencia.", "warning");
      setUseSimulatedModal(true);
      setIsProcessingCard(false);
    }
  };

  const handleUpdateCard = async (card) => {
    try {
      showNotification('Actualizando configuración de tarjeta...');
      const res = await dataService.cardnetUpdateProfile(
        client.cardnet_customer_id, 
        card.PaymentProfileId, 
        editCardForm.expiration, 
        editCardForm.enable
      );
      
      if (res.error || (res.ErrorCode && res.ErrorCode !== "0")) {
        const friendlyMsg = getCardNetErrorMessage(res.details || res);
        showNotification(friendlyMsg, 'error');
        setCardnetLog(friendlyMsg);
        return;
      }
      
      // CardNet success can be ResponseCode "00", Status "Success", or returning the object with CustomerId/PaymentProfileId
      const isSuccess = res.ResponseCode === "00" || 
                        res.Status === "Success" || 
                        res.PaymentProfileId || 
                        res.CustomerId ||
                        res.Enabled !== undefined;

      if (isSuccess) {
        showNotification('Tarjeta actualizada correctamente', 'success');
        setEditingCard(null);
        await selectClient(client);
      } else {
        throw new Error(res.Message || res.error || 'Error al actualizar tarjeta');
      }
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleDeleteCard = async (card) => {
    if (!window.confirm(`¿Estás seguro de eliminar la tarjeta terminada en ${card.Last4}? Esta acción no se puede deshacer.`)) return;

    try {
      showNotification('Eliminando tarjeta...');
      const res = await dataService.cardnetDeleteProfile(client.cardnet_customer_id, card.PaymentProfileId);
      
      if (res.error || (res.ErrorCode && res.ErrorCode !== "0")) {
        const friendlyMsg = getCardNetErrorMessage(res.details || res);
        showNotification("Error al eliminar: " + friendlyMsg, "error");
        return;
      }

      const isSuccess = res.ResponseCode === "00" || 
                        res.Status === "Success" || 
                        res.PaymentProfileId || 
                        res.CustomerId;

      if (isSuccess) {
        showNotification('Tarjeta eliminada con éxito', 'success');
        
        // If this was the card used in the contract, unlink it locally too
        if (contract && contract.payment_profile_id === card.PaymentProfileId) {
          await dataService.unlinkCard(client.id);
        }
        
        await selectClient(client);
      } else {
        throw new Error(res.Message || 'Error al eliminar tarjeta');
      }
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleSetPrimaryCard = async (card) => {
    try {
      showNotification('Estableciendo tarjeta como principal...');
      const res = await dataService.setPrimaryCard(client.id, {
        paymentProfileId: card.PaymentProfileId,
        brand: card.Brand,
        last4: card.Last4,
        expiration: card.Expiration,
        token: card.Token
      });
      if (res.success) {
        showNotification('Tarjeta establecida como principal para cobros automáticos', 'success');
        await selectClient(client);
      } else {
        throw new Error(res.error || 'Error al cambiar tarjeta principal');
      }
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleCleanupDuplicates = async () => {
    try {
      showNotification('Depurando perfiles duplicados en CardNet...');
      const res = await dataService.cleanupDuplicateCards(client.id);
      if (res.success) {
        showNotification(res.message || 'Bóveda depurada con éxito', 'success');
        await selectClient(client);
      } else {
        throw new Error(res.error || 'Error al depurar bóveda');
      }
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const handleChargeCard = async (specificCard = null) => {
    // Evitar que el evento de clic de React sea tratado como un objeto de tarjeta válido
    const isValidCardObj = specificCard && (typeof specificCard === 'object') && ('PaymentProfileId' in specificCard);
    const cardToUse = isValidCardObj ? specificCard : cardInfo;
    
    if (!cardToUse || !cardToUse.PaymentProfileId) {
      showNotification('No hay una tarjeta seleccionada o configurada para realizar el cobro.', 'error');
      return;
    }

    const planForContract = activePlans.find(p => p.id === contract?.plan_id);
    const amount = planForContract ? planForContract.price : "0.00";

    setPendingCharge({
      card: cardToUse,
      amount: amount
    });
    setShowPaymentModal(true);
  };

  const handleSurveySubmit = async () => {
    setIsSubmittingSurvey(true);
    try {
      await dataService.submitSurvey(client.id, surveyForm);
      showNotification('¡Gracias por tu feedback! Tu opinión nos ayuda a mejorar.', 'success');
      setShowSurveyModal(false);
      setPendingSurvey(null);
    } catch (e) {
      showNotification('Error al enviar la encuesta: ' + e.message, 'error');
    } finally {
      setIsSubmittingSurvey(false);
    }
  };

  const handleSendSurveyEmail = async () => {
    if (!client?.email) {
      showNotification('La clienta no tiene un correo electrónico registrado.', 'error');
      return;
    }
    try {
      showNotification('Enviando encuesta de satisfacción por correo...', 'info');
      await dataService.sendSurvey(client.id, client.nombre, client.email);
      showNotification(`¡Encuesta enviada exitosamente a ${client.email}!`, 'success');
      const pending = await dataService.checkPendingSurvey(client.id);
      setPendingSurvey({ hasPending: pending });
    } catch (err) {
      showNotification('Error al enviar la encuesta: ' + err.message, 'error');
    }
  };

  const confirmAndStartOTP = async () => {
    if (!pendingCharge) return;
    const { amount } = pendingCharge;
    
    setShowPaymentModal(false);
    setDeductingService(`Cobro de RD$ ${parseFloat(amount).toLocaleString('en-US')}`);
    setShowOtpModal(true);
    setOtpValue('');
    setActiveOtpCode(null);

    showNotification("Generando código de seguridad para el cobro...", "info");
    const res = await dataService.generateOTP(client.id, client.email);
    if (res.error) {
      showNotification("Error al enviar código: " + res.error, "error");
    } else {
      showNotification("Código enviado al correo del cliente.", "success");
    }
  };

  const executeCharge = async (cardToUse, amount) => {
    try {
      showNotification('Procesando cobro en CardNet...');
      const res = await dataService.cardnetChargeProfile(
        client.cardnet_customer_id,
        cardToUse.PaymentProfileId,
        amount,
        `Cobro Verificado MEMBRESÍA - ${client.nombre}`,
        client.id
      );

      if (res.error) throw new Error(res.error);

      const isSuccess = res.ResponseCode === "00" || res.Status === "Approved" || res.AuthorizationCode;

      if (isSuccess) {
        showNotification(`¡Cobro de RD$ ${amount} aprobado con éxito!`, 'success');
        await selectClient(client); // Refresh history
      } else {
        throw new Error(res.Message || 'El cobro fue declinado por el banco.');
      }
    } catch (e) {
      showNotification(e.message, 'error');
    }
  };

  const totalVisits = visits.reduce((acc, v) => acc + (parseFloat(v.total) || 0), 0);
  const totalPayments = payments.filter(p => p.status === 'Aprobado').reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0);
  const totalSpent = totalVisits + totalPayments;

  // Process visits to show smart usage (e.g. "Lavados (Uso 1/4)")
  const processDisplayVisits = () => {
    const sorted = [...visits].sort((a, b) => new Date(a.visited_at) - new Date(b.visited_at));
    const usageMap = {};
    return sorted.map(v => {
      let rawServices = v.servicios || [];
      if (typeof rawServices === 'string') {
        try {
           rawServices = JSON.parse(rawServices);
        } catch(e) {
           rawServices = rawServices.split(',').map(s => s.trim());
        }
      }
      if (!Array.isArray(rawServices) || rawServices.length === 0) {
        if (v.items_detail) {
          try {
            const parsed = typeof v.items_detail === 'string' ? JSON.parse(v.items_detail) : v.items_detail;
            if (Array.isArray(parsed)) {
              rawServices = parsed.map(i => i.nombre || i.servicio || i.name).filter(Boolean);
            }
          } catch (e) {}
        }
      }
      if (!Array.isArray(rawServices)) rawServices = [];

      const formattedServices = rawServices.map(service => {
        const lower = (service || '').toLowerCase();
        let quota = 1;
        let baseName = service;
        
        if (lower.includes('ilimitad')) {
          quota = Infinity;
          baseName = service.replace(/ilimitad[oa]s?/i, '').trim();
        } else {
          const match = service.match(/^(\d+)\s+(.+)$/);
          if (match) {
            quota = parseInt(match[1], 10);
            baseName = match[2];
          }
        }

        if (!usageMap[service]) usageMap[service] = 0;
        usageMap[service]++;
        const currentUsage = usageMap[service];

        if (quota === 1 && !service.match(/^\d+/)) {
          return service;
        } else if (quota === Infinity) {
           return `${baseName} (Uso ${currentUsage}/∞)`;
        } else {
           return `${baseName} (Uso ${currentUsage}/${quota})`;
        }
      });
      return { ...v, displayServices: formattedServices.join(', ') || t('profile.history.fallback') };
    }).reverse();
  };

  const displayVisits = processDisplayVisits();

  // --- Advanced Behavioral Analytics Logic ---
  const calculateAnalytics = () => {
    if (!client) return null;
    
    const registrationDate = client.created_at ? new Date(client.created_at) : new Date();
    const today = new Date();
    const tToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const daysSinceReg = Math.max(1, Math.floor((tToday - new Date(registrationDate.getFullYear(), registrationDate.getMonth(), registrationDate.getDate())) / (1000 * 60 * 60 * 24)));
    
    // 1. BASE: Sorted visit dates (from oldest to newest for interval calculation)
    const sortedVisits = [...visits].sort((a, b) => new Date(a.visited_at) - new Date(b.visited_at));
    const totalVisitsCount = sortedVisits.length;
    
    if (totalVisitsCount < 2) {
      let daysSinceLastVisit = daysSinceReg;
      if (totalVisitsCount === 1) {
        const lastV = new Date(sortedVisits[0].visited_at);
        const tLastV = new Date(lastV.getFullYear(), lastV.getMonth(), lastV.getDate());
        daysSinceLastVisit = Math.floor((tToday - tLastV) / (1000 * 60 * 60 * 24));
      }

      return {
        memberSince: client.created_at ? registrationDate.toLocaleDateString() : 'N/A',
        daysAsMember: daysSinceReg,
        avgVisitsPerMonth: (totalVisitsCount / Math.max(1, daysSinceReg / 30.44)).toFixed(1),
        avgInterval: 0,
        frequencyType: 'N/A',
        trend: 'Estable',
        daysSinceLastVisit,
        riskLevel: 'Datos Insuficientes',
        riskColor: '#10b981', // Green by default
        predictedVisit: 'Datos insuficientes'
      };
    }

    // 2. FRECUENCIA: Interval calculation
    const intervals = [];
    for (let i = 1; i < sortedVisits.length; i++) {
      const diff = Math.floor((new Date(sortedVisits[i].visited_at) - new Date(sortedVisits[i-1].visited_at)) / (1000 * 60 * 60 * 24));
      intervals.push(diff);
    }
    
    const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    
    let frequencyType = 'Ocasional';
    if (avgInterval <= 7) frequencyType = 'Semanal';
    else if (avgInterval <= 15) frequencyType = 'Quincenal';

    // 3. TENDENCIA: Recent vs Old intervals
    const mid = Math.floor(intervals.length / 2);
    const oldIntervals = intervals.slice(0, mid);
    const recentIntervals = intervals.slice(mid);
    
    const oldAvg = oldIntervals.length > 0 ? oldIntervals.reduce((a,b)=>a+b,0)/oldIntervals.length : avgInterval;
    const recentAvg = recentIntervals.reduce((a,b)=>a+b,0)/recentIntervals.length;
    
    let trend = 'Estable';
    if (recentAvg < oldAvg - 1) trend = 'Aumentando (↑)';
    else if (recentAvg > oldAvg + 1) trend = 'Disminuyendo (↓)';

    // 4. DÍAS SIN VENIR
    const lastVisitDate = new Date(sortedVisits[totalVisitsCount - 1].visited_at);
    const tLastVisit = new Date(lastVisitDate.getFullYear(), lastVisitDate.getMonth(), lastVisitDate.getDate());
    const daysSinceLastVisit = Math.floor((tToday - tLastVisit) / (1000 * 60 * 60 * 24));

    // 5. ALERTAS
    let riskLevel = 'Normal';
    let riskColor = '#10b981'; // Green
    if (daysSinceLastVisit >= (avgInterval * 2)) {
      riskLevel = 'Riesgo Crítico';
      riskColor = '#ef4444'; // Red
    } else if (daysSinceLastVisit >= (avgInterval * 1.5)) {
      riskLevel = 'Alerta de Inactividad';
      riskColor = '#f59e0b'; // Amber
    }

    const predictedVisit = new Date(lastVisitDate.getTime() + (avgInterval * 24 * 60 * 60 * 1000));

    return {
      memberSince: client.created_at ? registrationDate.toLocaleDateString() : 'N/A',
      daysAsMember: daysSinceReg,
      avgVisitsPerMonth: (totalVisitsCount / Math.max(1, daysSinceReg / 30.44)).toFixed(1),
      avgInterval: Math.round(avgInterval),
      frequencyType,
      trend,
      daysSinceLastVisit,
      riskLevel,
      riskColor,
      predictedVisit: predictedVisit.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    };
  };

  const analytics = calculateAnalytics();

  const startDiscountFlow = async (serviceName) => {
    setDeductingService(serviceName);
    setShowOtpModal(true);
    setOtpValue('');
    setActiveOtpCode(null);
    
    showNotification("Generando código de seguridad...", "info");
    const res = await dataService.generateOTP(client.id, client.email);
    if (res.error) {
      showNotification("Error al enviar código: " + res.error, "error");
    } else {
      showNotification("Código enviado al correo del cliente.", "success");
    }
  };

  const fetchActiveOTP = async () => {
    if (!isAdmin) {
      showNotification("Solo los administradores tienen autorización para visualizar este código.", "warning");
      return;
    }
    if (contract?.id) {
      try {
        const cRes = await dataService.getActiveContractCode(contract.id, 'cancellation');
        if (cRes && cRes.code) {
          setActiveOtpCode(cRes.code);
          setActionModal(prev => ({ ...prev, activeCode: cRes.code }));
          return;
        }
      } catch (e) {}
    }
    const res = await dataService.getActiveOTP(client.id);
    if (res && res.code) {
      setActiveOtpCode(res.code);
      setActionModal(prev => ({ ...prev, activeCode: res.code }));
    } else {
      showNotification("No hay código activo actualmente.", "info");
    }
  };

  const handleRequestAdminCode = () => {
    showNotification("Solicitud de código enviada a la administración. Por favor, pídale el código de 6 dígitos al gerente.", "info");
    // This could send a real-time notification in a future update
    try {
      dataService.logCodeRequest(client.id, deductingService, user.nombre);
    } catch (e) { console.error(e); }
  };

  const handleVerifyOTP = async () => {
    if (!otpValue || otpValue.length < 6) return;
    setIsVerifying(true);
    try {
      if (pendingCharge) {
        // Verification for financial charge
        await dataService.verifyOTP(client.id, otpValue);
        await executeCharge(pendingCharge.card, pendingCharge.amount);
        setPendingCharge(null);
      } else {
        // Verification for service discount
        const visitData = {
          clientName: client.nombre,
          servicios: [deductingService],
          salon_id: client.salon_id,
          empleadoPeluquera: selectedStaff.peluquera,
          empleadoLavaPelo: selectedStaff.lavaPelo,
          empleadoManicurista: selectedStaff.manicurista
        };
        await dataService.verifyOTPAndDiscount(client.id, otpValue, visitData);
        showNotification("Servicio facturado con éxito.", "success");
        setSelectedStaff({ peluquera: '', lavaPelo: '', manicurista: '' }); // Reset staff
      }
      
      setShowOtpModal(false);
      // Refresh data
      await selectClient(client);
    } catch (e) {
      showNotification(e.message, "error");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRequestCancelCode = async () => {
    if (!contract) return;
    try {
      setActionModal({ ...actionModal, loading: true });
      const res = await dataService.requestContractCode(contract.id, 'cancellation');
      // Solo el Administrador recibe y pre-carga el código de cancelación
      const activeCode = isAdmin ? (res?.code || null) : null;
      setActionModal({ open: true, type: 'cancellation', code: '', activeCode, loading: false });
      if (isAdmin && activeCode) {
        setActiveOtpCode(activeCode);
      } else {
        setActiveOtpCode(null);
      }
      showNotification(`Código de cancelación enviado al correo de ${client.nombre}`, 'info');
    } catch (err) {
      showNotification(err.message, 'error');
      setActionModal({ ...actionModal, loading: false });
    }
  };

  const handleConfirmCancel = async () => {
    if (!actionModal.code || actionModal.code.length < 6) return showNotification('Por favor ingrese el código de 6 dígitos.', 'error');
    try {
      setActionModal({ ...actionModal, loading: true });
      await dataService.confirmContractAction(contract.id, actionModal.code, 'cancellation');
      showNotification('Plan cancelado exitosamente.', 'success');
      setActionModal({ open: false, type: null, code: '', loading: false });
      await selectClient(client);
    } catch (err) {
      showNotification(err.message, 'error');
      setActionModal({ ...actionModal, loading: false });
    }
  };

  const filteredList = allClients.filter(c => {
    const matchesSearch = (c.nombre || '').toLowerCase().includes(listFilter.toLowerCase()) || 
                          (c.telefono || '').includes(listFilter) || 
                          (c.cedula || '').includes(listFilter);
    if (statusFilter === 'active') return matchesSearch && c.planName !== 'Sin Plan';
    if (statusFilter === 'inactive') return matchesSearch && c.planName === 'Sin Plan';
    return matchesSearch;
  });

  const sourceStats = allClients.reduce((acc, c) => {
    const src = c.registration_source || 'Self';
    acc[src] = (acc[src] || 0) + 1;
    return acc;
  }, {});

  const renderSourceStat = (label, count, color) => {
    const percentage = allClients.length > 0 ? Math.round((count / allClients.length) * 100) : 0;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem', padding: '0 0.75rem', borderLeft: '1px solid #e2e8f0' }}>
        <p style={{ fontSize: '0.6rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>{label}</p>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
          <p style={{ fontSize: '1rem', fontWeight: 800, color: '#09090b' }}>{count}</p>
          <span style={{ fontSize: '0.7rem', fontWeight: 600, color }}>{percentage}%</span>
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="page-header" style={{ marginBottom: '2rem' }}>
        <div>
          <h2 className="page-title">{t('profile.title')}</h2>
          <p className="page-subtitle">{t('profile.subtitle')} </p>
        </div>
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {canCreateClient && (
          <button
            type="button"
            onClick={() => navigate('/registro-cliente')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              borderRadius: '12px',
              padding: '0.75rem 1.25rem',
              fontSize: '0.88rem',
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.15)'
            }}
          >
            <Plus size={18} />
            <span>Registrar Cliente</span>
          </button>
          )}
          <div className="surface-card" style={{ padding: '0.75rem 1.5rem', display: 'flex', alignItems: 'center', gap: '1.5rem', background: 'white', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.02)', borderRadius: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div style={{ background: '#f8fafc', color: '#0f172a', padding: '0.6rem', borderRadius: '12px', border: '1px solid #f1f5f9' }}>
                  <Users size={22} />
                </div>
                <div>
                  <p style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase', marginBottom: '0.1rem', letterSpacing: '0.05em' }}>Total Clientes</p>
                  <p style={{ fontSize: '1.5rem', fontWeight: 900, color: '#0f172a', lineHeight: 1 }}>{allClients.length}</p>
                </div>
              </div>
              
              <div style={{ display: 'flex', alignItems: 'center', background: '#f8fafc', padding: '0.5rem', borderRadius: '12px', border: '1px solid #f1f5f9' }}>
                {renderSourceStat('Web (Self)', sourceStats.Self || 0, '#10b981')}
                {renderSourceStat('Admin', sourceStats.Admin || 0, '#3b82f6')}
                {renderSourceStat('Recepción', sourceStats.Reception || 0, '#f59e0b')}
              </div>
            </div>
          </div>
        </div>
      </div>

      {client ? (
        <div>
          {/* Barra Superior al Consultar un Cliente */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', background: 'white', padding: '0.85rem 1.25rem', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 2px 6px rgba(0,0,0,0.02)', flexWrap: 'wrap', gap: '1rem' }}>
            {location.state?.from ? (
              <button 
                type="button" 
                className="btn-secondary" 
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderRadius: '10px', padding: '0.55rem 1.1rem', fontWeight: 800, fontSize: '0.82rem', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' }}
                onClick={() => navigate(location.state.from)}
              >
                <ArrowLeft size={16} />
                <span>Volver al Reporte</span>
              </button>
            ) : (
              <button 
                type="button" 
                className="btn-secondary" 
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderRadius: '10px', padding: '0.55rem 1.1rem', fontWeight: 800, fontSize: '0.82rem' }}
                onClick={() => { setClient(null); setSearchTerm(''); }}
              >
                <ArrowLeft size={16} />
                <span>Volver al Listado de Clientes</span>
              </button>
            )}
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>Expediente activo:</span>
              <span style={{ fontSize: '0.88rem', fontWeight: 900, color: '#0f172a', background: '#f8fafc', padding: '0.3rem 0.75rem', borderRadius: '8px', border: '1px solid #e2e8f0' }}>{formatName(client.nombre)}</span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1fr) 2fr', gap: '2rem', alignItems: 'start' }}>
          {/* Main Info Card */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
             <div className="surface-card" style={{ textAlign: 'center', position: 'relative' }}>
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '6px', background: 'var(--text-primary)' }}></div>
                
                {canEditClient && (
                <button 
                  onClick={() => {
                    if (!isEditing && client) {
                      setEditForm({
                        nombre: formatName(client.nombre || ''),
                        email: client.email || '',
                        telefono: client.telefono || '',
                        cedula: client.cedula || '',
                        calle: client.calle || '',
                        numero: client.numero || '',
                        sector: client.sector || '',
                        ciudad: client.ciudad || '',
                        salon_id: client.salon_id || 1,
                        fecha_nacimiento: client.fecha_nacimiento ? String(client.fecha_nacimiento).split('T')[0] : ''
                      });
                    }
                    setIsEditing(!isEditing);
                  }}
                  style={{ position: 'absolute', top: '15px', right: '15px', background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-secondary)', zIndex: 10 }}
                  title="Editar Perfil"
                >
                  <Settings size={16} />
                </button>
                )}

                <div style={{ width: '80px', height: '80px', background: '#f1f5f9', borderRadius: '50%', margin: '1rem auto', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#09090b', border: '1px solid #e2e8f0', fontSize: '1.75rem', fontWeight: 900 }}>
                  {client.nombre ? getInitials(client.nombre) : <User size={36} />}
                </div>

                {isEditing ? (
                  <div style={{ padding: '0 1rem 1rem' }}>
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textAlign: 'left', marginBottom: '0.25rem' }}>NOMBRE</label>
                      <input 
                        value={editForm.nombre} 
                        onChange={e => setEditForm({...editForm, nombre: e.target.value})}
                        className="input-field" 
                        style={{ fontSize: '0.9rem', padding: '0.5rem' }}
                      />
                    </div>
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textAlign: 'left', marginBottom: '0.25rem' }}>CÉDULA</label>
                      <input 
                        value={editForm.cedula} 
                        onChange={e => setEditForm({...editForm, cedula: e.target.value})}
                        className="input-field" 
                        style={{ fontSize: '0.9rem', padding: '0.5rem' }}
                      />
                    </div>
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textAlign: 'left', marginBottom: '0.25rem' }}>FECHA DE NACIMIENTO</label>
                      <input 
                        type="date"
                        value={editForm.fecha_nacimiento} 
                        onChange={e => setEditForm({...editForm, fecha_nacimiento: e.target.value})}
                        className="input-field" 
                        style={{ fontSize: '0.9rem', padding: '0.5rem' }}
                      />
                    </div>
                    <div className="grid-2">
                      <div style={{ textAlign: 'left' }}>
                        <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>TELÉFONO</label>
                        <input 
                          value={editForm.telefono} 
                          onChange={e => setEditForm({...editForm, telefono: e.target.value})}
                          className="input-field" 
                          style={{ fontSize: '0.8rem', padding: '0.5rem' }}
                        />
                      </div>
                      <div style={{ textAlign: 'left' }}>
                        <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>EMAIL</label>
                        <input 
                          value={editForm.email} 
                          onChange={e => setEditForm({...editForm, email: e.target.value})}
                          className="input-field" 
                          style={{ fontSize: '0.8rem', padding: '0.5rem' }}
                        />
                      </div>
                    </div>
                    <div style={{ marginTop: '1rem', textAlign: 'left' }}>
                      <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>DIRECCIÓN (CALLE Y No.)</label>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <input 
                          value={editForm.calle} 
                          onChange={e => setEditForm({...editForm, calle: e.target.value})}
                          className="input-field" 
                          style={{ fontSize: '0.8rem', padding: '0.5rem', flex: 3 }}
                          placeholder="Calle"
                        />
                        <input 
                          value={editForm.numero} 
                          onChange={e => setEditForm({...editForm, numero: e.target.value})}
                          className="input-field" 
                          style={{ fontSize: '0.8rem', padding: '0.5rem', flex: 1 }}
                          placeholder="No."
                        />
                      </div>
                    </div>
                    <div className="grid-2" style={{ marginTop: '1rem' }}>
                      <div style={{ textAlign: 'left' }}>
                        <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>SECTOR</label>
                        <input 
                          value={editForm.sector} 
                          onChange={e => setEditForm({...editForm, sector: e.target.value})}
                          className="input-field" 
                          style={{ fontSize: '0.8rem', padding: '0.5rem' }}
                        />
                      </div>
                      <div style={{ textAlign: 'left' }}>
                        <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>CIUDAD</label>
                        <input 
                          value={editForm.ciudad} 
                          onChange={e => setEditForm({...editForm, ciudad: e.target.value})}
                          className="input-field" 
                          style={{ fontSize: '0.8rem', padding: '0.5rem' }}
                        />
                      </div>
                    </div>
                    <div style={{ marginTop: '1rem', textAlign: 'left' }}>
                      <label style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>SUCURSAL / LOCALIDAD</label>
                      <select 
                        value={editForm.salon_id || 1} 
                        onChange={e => setEditForm({...editForm, salon_id: parseInt(e.target.value) || 1})}
                        className="input-field" 
                        style={{ fontSize: '0.85rem', padding: '0.5rem', width: '100%', background: 'white', cursor: 'pointer' }}
                      >
                        {salonsList.map(s => (
                          <option key={s.id} value={s.id}>{s.name || s.nombre}</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1.5rem' }}>
                      <button onClick={handleSaveEdit} disabled={savingEdit} className="btn-primary" style={{ flex: 1, padding: '0.5rem' }}>{savingEdit ? 'Guardando...' : 'Guardar'}</button>
                      <button onClick={() => setIsEditing(false)} className="btn-secondary" style={{ flex: 1, padding: '0.5rem' }}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '1.5rem', fontWeight: 900, fontFamily: "'Plus Jakarta Sans', sans-serif", margin: 0, color: '#0f172a' }}>{formatName(client.nombre)}</h3>
                      {pendingSurvey?.hasPending && (
                        <motion.div
                          initial={{ scale: 0.9, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          style={{ 
                            padding: '0.3rem 0.8rem', 
                            background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)', 
                            borderRadius: '100px', 
                            fontSize: '0.65rem', 
                            fontWeight: 900,
                            color: 'white',
                            border: 'none',
                            cursor: 'default',
                            boxShadow: '0 4px 12px rgba(245, 158, 11, 0.2)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.4rem'
                          }}
                        >
                          ENCUESTA PENDIENTE
                        </motion.div>
                      )}
                      {client.registration_source && (
                        <span style={{ 
                          padding: '0.2rem 0.6rem', 
                          background: client.registration_source === 'Self' ? '#ecfdf5' : '#eff6ff', 
                          color: client.registration_source === 'Self' ? '#059669' : '#2563eb', 
                          borderRadius: '100px', 
                          fontSize: '0.6rem', 
                          fontWeight: 800,
                          border: `1px solid ${client.registration_source === 'Self' ? '#10b981' : '#3b82f6'}`
                        }}>
                          {client.registration_source.toUpperCase()}
                        </span>
                      )}
                    </div>
                    
                    {(() => {
                      const isCancelled = client.status === 'Cancelled' || contract?.status === 'Cancelled';
                      const isSuspended = contract?.status === 'Suspended' || (contract?.retry_count >= 90);
                      const isPendingRetry = contract?.status === 'Pending_Retry' || (client.status === 'Inactive' && !isCancelled && !isSuspended);
                      const isActive = activePlans.length > 0 && client.status === 'Active' && (contract?.status === 'Active' || contract?.status === 'Activo');

                      if (isCancelled) {
                        return (
                          <div style={{ marginBottom: '1rem' }}>
                            <span style={{ 
                              fontSize: '0.9rem', 
                              fontWeight: 900, 
                              padding: '0.65rem 1.25rem', 
                              borderRadius: '12px', 
                              background: '#dc2626',
                              color: 'white',
                              textTransform: 'uppercase',
                              boxShadow: '0 10px 15px -3px rgba(220, 38, 38, 0.35)',
                              letterSpacing: '0.05em',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.5rem'
                            }}>
                              ✕ CONTRATO CANCELADO
                            </span>
                            <p style={{ fontSize: '0.75rem', color: '#dc2626', marginTop: '0.5rem', fontWeight: 700 }}>
                              Cancelado voluntariamente con código de seguridad. Tarjeta desvinculada.
                            </p>
                          </div>
                        );
                      }

                      if (isSuspended) {
                        return (
                          <div style={{ marginBottom: '1rem' }}>
                            <span style={{ 
                              fontSize: '0.85rem', 
                              fontWeight: 900, 
                              padding: '0.65rem 1.25rem', 
                              borderRadius: '12px', 
                              background: '#475569',
                              color: 'white',
                              textTransform: 'uppercase',
                              boxShadow: '0 10px 15px -3px rgba(71, 85, 105, 0.35)',
                              letterSpacing: '0.05em',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.5rem'
                            }}>
                              ⛔ SUSCRIPCIÓN SUSPENDIDA
                            </span>
                            <p style={{ fontSize: '0.75rem', color: '#475569', marginTop: '0.5rem', fontWeight: 700 }}>
                              Suscripción suspendida por pago pendiente (tarjeta declinada por el banco).
                            </p>
                          </div>
                        );
                      }

                      if (isPendingRetry) {
                        return (
                          <div style={{ marginBottom: '1rem' }}>
                            <span style={{ 
                              fontSize: '0.85rem', 
                              fontWeight: 900, 
                              padding: '0.65rem 1.25rem', 
                              borderRadius: '12px', 
                              background: '#d97706',
                              color: 'white',
                              textTransform: 'uppercase',
                              boxShadow: '0 10px 15px -3px rgba(217, 119, 6, 0.35)',
                              letterSpacing: '0.05em',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.5rem'
                            }}>
                              ⚠️ COBRO PENDIENTE
                            </span>
                            <p style={{ fontSize: '0.75rem', color: '#b45309', marginTop: '0.5rem', fontWeight: 700 }}>
                              Tarjeta declinada por el banco. Cobro pendiente de regularización.
                            </p>
                          </div>
                        );
                      }

                      if (isActive) {
                        return (
                          <span style={{ 
                            fontSize: '1rem', 
                            fontWeight: 900, 
                            padding: '0.75rem 1.5rem', 
                            borderRadius: '12px', 
                            background: '#10b981',
                            color: 'white',
                            textTransform: 'uppercase',
                            boxShadow: '0 10px 15px -3px rgba(16, 185, 129, 0.3)',
                            letterSpacing: '0.05em',
                            display: 'inline-block',
                            marginBottom: '1rem'
                          }}>
                            ✓ ACTIVO
                          </span>
                        );
                      }

                      return (
                        <span style={{ 
                          fontSize: '0.85rem', 
                          fontWeight: 800, 
                          padding: '0.6rem 1.2rem', 
                          borderRadius: '12px', 
                          background: '#f1f5f9',
                          color: '#64748b',
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                          display: 'inline-block',
                          marginBottom: '1rem',
                          border: '1px solid #cbd5e1'
                        }}>
                          ⚪ SIN SUSCRIPCIÓN ACTIVA
                        </span>
                      );
                    })()}
                    
                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>ID: {client.cedula}</p>

                    <div style={{ background: 'var(--bg-canvas)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-subtle)', marginBottom: '1.5rem', textAlign: 'left' }}>
                      <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Estatus de Membresía</p>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <p style={{ fontSize: '0.875rem', fontWeight: 700 }}>{analytics?.daysAsMember || 0} Días Inscrito</p>
                          <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Desde: {analytics?.memberSince}</p>
                        </div>
                        <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--brand-accent)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Award size={20} />
                        </div>
                      </div>
                    </div>

                    <div className="grid-2">
                      <div className="stat-box" style={{ textAlign: 'left' }}>
                        <p className="stat-label">{t('profile.phone')}</p>
                        <p className="stat-value" style={{ fontSize: '0.875rem' }}>{client.telefono}</p>
                      </div>
                      <div className="stat-box" style={{ textAlign: 'left' }}>
                        <p className="stat-label">{t('profile.email')}</p>
                        <p className="stat-value" style={{ fontSize: '0.875rem', wordBreak: 'break-all', lineHeight: 1.2 }} title={client.email}>{client.email}</p>
                      </div>
                    </div>

                    {client.email && (
                      <div style={{ marginTop: '0.5rem', textAlign: 'left' }}>
                        <button
                          type="button"
                          onClick={handleSendSurveyEmail}
                          style={{
                            width: '100%',
                            background: '#09090b',
                            color: 'white',
                            border: '1px solid #27272a',
                            borderRadius: '10px',
                            padding: '0.5rem 0.8rem',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.4rem',
                            transition: 'all 0.2s ease',
                            boxShadow: '0 2px 4px rgba(0,0,0,0.06)'
                          }}
                        >
                          <Mail size={13} /> {pendingSurvey?.hasPending ? 'Reenviar Encuesta por Correo' : 'Enviar Encuesta de Satisfacción'}
                        </button>
                      </div>
                    )}

                    <div className="grid-2" style={{ marginTop: '1rem' }}>
                      <div style={{ background: 'var(--bg-canvas)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-subtle)', textAlign: 'left' }}>
                        <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Fecha de Nacimiento</p>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <span style={{ fontSize: '1.1rem' }}>🎂</span>
                          <div>
                            <p style={{ fontSize: '0.8125rem', fontWeight: 700, margin: 0, color: client.fecha_nacimiento ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                              {(() => {
                                if (!client.fecha_nacimiento) return 'Sin fecha registrada';
                                try {
                                  const dateOnly = String(client.fecha_nacimiento).split('T')[0];
                                  const [yr, mo, dy] = dateOnly.split('-');
                                  if (yr && mo && dy) {
                                    const d = new Date(parseInt(yr, 10), parseInt(mo, 10) - 1, parseInt(dy, 10));
                                    return d.toLocaleDateString('es-DO', { day: 'numeric', month: 'long', year: 'numeric' });
                                  }
                                  return dateOnly;
                                } catch (e) {
                                  return String(client.fecha_nacimiento).split('T')[0];
                                }
                              })()}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div style={{ background: 'var(--bg-canvas)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-subtle)', textAlign: 'left' }}>
                        <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Sucursal Principal</p>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <div style={{ color: 'var(--text-primary)' }}><Store size={16} /></div>
                          <p style={{ fontSize: '0.8125rem', fontWeight: 700, margin: 0 }}>
                            {salonsList.find(s => s.id === (client.salon_id || 1))?.name || salonsList.find(s => s.id === (client.salon_id || 1))?.nombre || `Sucursal #${client.salon_id || 1}`}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div style={{ background: 'var(--bg-canvas)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-subtle)', textAlign: 'left', marginTop: '1rem' }}>
                      <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Dirección</p>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
                        <div style={{ color: 'var(--text-primary)', marginTop: '2px' }}><MapPin size={16} /></div>
                        <div>
                          <p style={{ fontSize: '0.8125rem', fontWeight: 700, marginBottom: '0.1rem' }}>
                            {client.calle || 'Sin calle'} {client.numero ? `#${client.numero}` : ''}
                          </p>
                          <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                            {client.sector || 'Sin sector'}{client.ciudad ? `, ${client.ciudad}` : ''}
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

            <div className="surface-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  <Award size={18} /> {t('profile.plan')}
                </h4>
                <button 
                  onClick={() => navigate('/contratos', { state: { clientCedula: client.cedula } })}
                  style={{ background: 'var(--text-primary)', color: 'white', border: 'none', borderRadius: '50%', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  title="Agregar nuevo plan"
                >
                  +
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {isLoadingDetails ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem 0' }}>
                    <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                      <SkeletonBox width="60%" height="18px" style={{ marginBottom: '0.5rem' }} />
                      <SkeletonBox width="40%" height="12px" />
                    </div>
                    <div style={{ background: 'var(--bg-canvas)', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
                      <SkeletonBox width="50%" height="14px" style={{ marginBottom: '0.5rem' }} />
                      <SkeletonBox width="100%" height="8px" />
                    </div>
                  </div>
                ) : activePlans.length > 0 ? (
                  activePlans.map(plan => {
                    const contract = contracts.find(c => c.plan_id === plan.id);
                    
                    // Usage calculation for the current cycle
                    const parseDate = (d) => {
                      if (!d) return 0;
                      if (d instanceof Date) return d.getTime();
                      const dateStr = String(d).endsWith('Z') ? String(d) : String(d).replace(' ', 'T') + 'Z';
                      const time = new Date(dateStr).getTime();
                      return isNaN(time) ? new Date(d).getTime() : time;
                    };
                    const lastBillingTime = parseDate(contract?.last_billed_date);
                    const threshold = lastBillingTime > 0 ? lastBillingTime - 60000 : 0;
                    const cycleVisits = visits.filter(v => parseDate(v.visited_at) >= threshold);
                    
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

                      // También inspeccionar items_detail si está presente
                      try {
                        if (v.items_detail) {
                          const parsed = typeof v.items_detail === 'string' ? JSON.parse(v.items_detail) : v.items_detail;
                          if (Array.isArray(parsed)) {
                            parsed.forEach(i => {
                              const iName = (i.nombre || i.servicio || '').toLowerCase();
                              const qty = Number(i.cantidad) || 1;
                              if (i.isPlanWash || iName.includes('plan beauty') || iName.includes('lavado')) {
                                if (visitWashCount === 0) visitWashCount += qty;
                              }
                              if (iName.includes('promo') || iName.includes('tratamiento')) {
                                if (visitPromoCount === 0) visitPromoCount += qty;
                              }
                            });
                          }
                        }
                      } catch (e) {}

                      totalCycleWashesUsed += visitWashCount;
                      totalCyclePromoUsed += visitPromoCount;
                    });

                    // Snapshot & Promo Logic
                    const signedAt = new Date(contract?.created_at || contract?.signed_at);
                    const promoDuration = contract?.contract_promo_duration || 0;
                    const promoExpiry = new Date(signedAt);
                    promoExpiry.setMonth(promoExpiry.getMonth() + promoDuration);
                    const isPromoActive = promoDuration > 0 && new Date() < promoExpiry;

                    // Función para limpiar/parsear JSON de servicios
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

                    let effectiveServices = [];
                    try {
                      // Los nombres reales en la tabla 'contracts' son contract_services y contract_promo_services
                      const baseSnapshot = peel(contract?.contract_services) || [];
                      const promoSnapshot = peel(contract?.contract_promo_services) || [];
                      
                      const baseArray = Array.isArray(baseSnapshot) ? baseSnapshot : [];
                      const promoArray = Array.isArray(promoSnapshot) ? promoSnapshot : [];

                      if (isPromoActive) {
                        // Unificamos ambos: Base + Promo
                        effectiveServices = [...baseArray, ...promoArray];
                      } else {
                        // Solo base si no hay promo activa
                        effectiveServices = baseArray.length > 0 ? baseArray : (plan.services || []);
                      }
                    } catch (e) {
                      effectiveServices = plan.services || [];
                    }
                    
                    if (!Array.isArray(effectiveServices)) effectiveServices = [];

                    return (
                      <div key={plan.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        <div style={{ 
                          background: isPromoActive ? '#f0fdf4' : (contract?.status === 'Pending_Retry' ? '#fffbeb' : (contract?.status === 'Cancelled' ? '#fef2f2' : '#ecfdf5')), 
                          border: isPromoActive ? '1px solid #166534' : (contract?.status === 'Pending_Retry' ? '1px solid #f59e0b' : (contract?.status === 'Cancelled' ? '1px solid #fca5a5' : '1px solid #a7f3d0')), 
                          padding: '1rem', 
                          borderRadius: 'var(--radius-md)' 
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <p style={{ fontWeight: 700, color: isPromoActive ? '#166534' : (contract?.status === 'Pending_Retry' ? '#d97706' : (contract?.status === 'Cancelled' ? '#dc2626' : '#059669')), marginBottom: '0.25rem', fontSize: '0.9rem' }}>{plan.title}</p>
                            {isPromoActive && <span style={{ fontSize: '0.6rem', background: '#166534', color: 'white', padding: '0.2rem 0.5rem', borderRadius: '99px', fontWeight: 900 }}>PROMO ACTIVA</span>}
                            {contract?.status === 'Pending_Retry' && <span style={{ fontSize: '0.65rem', background: '#d97706', color: 'white', padding: '0.2rem 0.6rem', borderRadius: '99px', fontWeight: 900 }}>COBRO PENDIENTE</span>}
                            {contract?.status === 'Cancelled' && <span style={{ fontSize: '0.65rem', background: '#dc2626', color: 'white', padding: '0.2rem 0.6rem', borderRadius: '99px', fontWeight: 900 }}>CANCELADO</span>}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.7rem', color: isPromoActive ? '#166534' : (contract?.status === 'Pending_Retry' ? '#b45309' : (contract?.status === 'Cancelled' ? '#991b1b' : '#059669')), fontWeight: 600, marginTop: '0.25rem' }}>
                            <span>{contract?.auto_billing_enabled ? 'Auto-cobro Activo' : 'Manual'}</span>
                            <span>{isPromoActive ? `Fin Promo: ${promoExpiry.toLocaleDateString()}` : (contract?.status === 'Pending_Retry' ? 'PAGO PENDIENTE (REINTENTANDO)' : (contract?.status === 'Cancelled' ? 'Contrato Cancelado' : 'Contrato Activo'))}</span>
                          </div>
                          {contract?.status === 'Pending_Retry' && (
                            <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px dashed #fcd34d', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '0.7rem', color: '#92400e', fontWeight: 600 }}>¿Clienta en empresa? Puedes cobrarle directamente:</span>
                              <button 
                                onClick={() => handleManualPayment(contract, plan)}
                                style={{ 
                                  background: '#059669', 
                                  color: 'white', 
                                  border: 'none', 
                                  padding: '0.35rem 0.75rem', 
                                  borderRadius: '6px', 
                                  fontSize: '0.7rem', 
                                  fontWeight: 800, 
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.3rem'
                                }}
                              >
                                💳 Cobrar y Reactivar
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Services included in this plan */}
                        {(contract?.status === 'Active' || contract?.status === 'Pending_Retry') && (
                          <div style={{ padding: '0.5rem 0' }}>
                            <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
                              Servicios del Plan y Beneficios
                            </p>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {(effectiveServices || []).filter(s => s && typeof s === 'string' && s.trim().length > 0).map((service, idx) => {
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
                              const percentage = isUnlimited ? 100 : Math.min(100, (currentUsage / quota) * 100);

                              return (
                                <div key={idx} style={{ background: 'var(--bg-canvas)', padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-subtle)' }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                                    <div>
                                      <span style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block' }}>{baseName}</span>
                                      <span style={{ fontSize: '0.7rem', fontWeight: 800, color: percentage >= 100 && !isUnlimited ? '#ef4444' : 'var(--text-primary)' }}>
                                        {currentUsage} / {isUnlimited ? '∞' : quota} usados ({isUnlimited ? 'Ilimitados' : Math.max(0, quota - currentUsage)} disponibles)
                                      </span>
                                    </div>
                                  </div>
                                  <div style={{ height: '4px', background: '#e2e8f0', borderRadius: '2px', overflow: 'hidden' }}>
                                    <div style={{ 
                                      height: '100%', 
                                      width: `${percentage}%`, 
                                      background: percentage >= 100 && !isUnlimited ? '#ef4444' : 'var(--text-primary)',
                                      transition: 'width 0.3s ease'
                                    }}></div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      </div>
                    );
                  })
                ) : (
                  contracts.some(c => c.status === 'Cancelled') ? (
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '1.25rem', borderRadius: 'var(--radius-md)', textAlign: 'left' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                        <p style={{ fontWeight: 800, color: '#991b1b', margin: 0, fontSize: '0.9rem' }}>
                          {contracts.find(c => c.status === 'Cancelled')?.planTitle || 'Membresía'}
                        </p>
                        <span style={{ fontSize: '0.65rem', background: '#dc2626', color: 'white', padding: '0.2rem 0.6rem', borderRadius: '99px', fontWeight: 900 }}>
                          ✕ CANCELADO
                        </span>
                      </div>
                      <p style={{ fontSize: '0.75rem', color: '#b91c1c', margin: '0 0 1rem 0', lineHeight: 1.4 }}>
                        El cliente canceló voluntariamente su membresía mediante código de seguridad OTP. La tarjeta fue desvinculada y no se generarán más cobros automáticos.
                      </p>
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => navigate('/contratos', { state: { clientCedula: client.cedula } })}
                          style={{
                            background: '#09090b',
                            color: 'white',
                            border: 'none',
                            padding: '0.6rem 1.2rem',
                            borderRadius: '8px',
                            fontSize: '0.75rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.4rem',
                            boxShadow: '0 2px 5px rgba(0,0,0,0.1)'
                          }}
                        >
                          <FilePlus size={14} /> Nueva Suscripción / Reactivar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', padding: '1rem', borderRadius: 'var(--radius-md)', textAlign: 'center' }}>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Sin planes activos</p>
                    </div>
                  )
                )}
              </div>

              {/* Payment Method Info */}
              {showMemberships && (
              <div style={{ marginTop: '1.5rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                    <CreditCard size={18} /> Método de Pago
                  </h4>
                  <button 
                    onClick={openCardNetUpdater}
                    style={{ background: 'transparent', color: 'var(--text-secondary)', border: 'none', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Añadir/Cambiar
                  </button>
                </div>
                
                {cardInfo ? (
                  <div style={{ background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', padding: '1.25rem', borderRadius: '16px', color: 'white', position: 'relative', overflow: 'hidden', marginBottom: '1.5rem' }}>
                    <div style={{ position: 'absolute', top: '-10px', right: '-10px', opacity: 0.1 }}>
                      <CreditCard size={100} />
                    </div>
                    <p style={{ fontSize: '0.7rem', opacity: 0.6, fontWeight: 600, letterSpacing: '0.1em', marginBottom: '0.5rem' }}>TARJETA ACTIVA PRINCIPAL</p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem' }}>
                      <div style={{ background: 'white', padding: '0.2rem 0.5rem', borderRadius: '4px', color: '#0f172a', fontWeight: 900, fontSize: '0.6rem' }}>
                        {cardInfo?.Brand?.toUpperCase() || 'CARD'}
                      </div>
                      <p style={{ fontSize: '1.1rem', fontWeight: 700, letterSpacing: '0.15em' }}>
                        •••• •••• •••• {cardInfo?.Last4 || '••••'}
                      </p>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                      <div>
                        <p style={{ fontSize: '0.5rem', opacity: 0.5, marginBottom: '0.2rem' }}>VENCE</p>
                        <p style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                          {cardInfo?.Expiration ? `${cardInfo.Expiration.slice(-2)}/${cardInfo.Expiration.slice(2, 4)}` : '--/--'}
                        </p>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#10b981', padding: '0.25rem 0.5rem', borderRadius: '4px', fontSize: '0.6rem', fontWeight: 800 }}>
                        <ShieldCheck size={12} /> ACTIVA
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ background: 'var(--bg-canvas)', border: '1px dashed var(--border-subtle)', padding: '1.5rem', borderRadius: '16px', textAlign: 'center', marginBottom: '1.5rem' }}>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600, margin: 0 }}>
                      Sin tarjeta activa para cobros automáticos.
                    </p>
                  </div>
                )}

                {/* Gestionar Tarjetas Section */}
                <div style={{ marginTop: '1.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                    <p style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', margin: 0, letterSpacing: '0.05em' }}>
                      Bóveda de Tarjetas Registradas
                    </p>
                    {client?.cardnet_customer_id && allCards.length > 1 && (
                      <button 
                        onClick={handleCleanupDuplicates}
                        title="Eliminar perfiles duplicados obsoletos de esta tarjeta en CardNet"
                        style={{ background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: '6px', fontSize: '0.65rem', fontWeight: 700, padding: '0.25rem 0.6rem', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                      >
                        <Sparkles size={11} color="#8b5cf6" /> Depurar Bóveda
                      </button>
                    )}
                  </div>
                  
                  {isLoadingDetails ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      <div style={{ background: 'var(--bg-canvas)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-subtle)' }}>
                        <SkeletonBox width="45%" height="16px" style={{ marginBottom: '0.4rem' }} />
                        <SkeletonBox width="30%" height="12px" />
                      </div>
                    </div>
                  ) : allCards.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                      {allCards.map(card => {
                        const isCurrentPrimary = card.IsPrimary || (cardInfo && (String(card.PaymentProfileId) === String(cardInfo.PaymentProfileId) || (card.Last4 === cardInfo.Last4 && card.Brand === cardInfo.Brand)));

                        return (
                          <div key={card.PaymentProfileId} style={{ background: 'var(--bg-canvas)', border: isCurrentPrimary ? '1px solid #10b981' : '1px solid var(--border-subtle)', borderRadius: '12px', padding: '1rem', transition: 'all 0.2s' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{ background: 'var(--text-primary)', color: 'white', padding: '0.25rem 0.4rem', borderRadius: '4px', fontSize: '0.55rem', fontWeight: 900 }}>
                                  {card.Brand}
                                </div>
                                <p style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0 }}>•••• {card.Last4}</p>
                                {isCurrentPrimary ? (
                                  <span style={{ fontSize: '0.6rem', background: '#d1fae5', color: '#065f46', padding: '0.15rem 0.5rem', borderRadius: '4px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <CheckCircle size={10} /> PRINCIPAL
                                  </span>
                                ) : (
                                  !card.Enable && <span style={{ fontSize: '0.6rem', background: '#fee2e2', color: '#991b1b', padding: '0.1rem 0.4rem', borderRadius: '4px', fontWeight: 800 }}>OFF</span>
                                )}
                              </div>
                              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                {!isCurrentPrimary && (
                                  <button 
                                    onClick={() => handleSetPrimaryCard(card)}
                                    title="Establecer como tarjeta principal para cobros automáticos"
                                    style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', padding: '0.25rem 0.5rem', borderRadius: '4px', fontSize: '0.6rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                                  >
                                    <Star size={10} color="#f59e0b" fill="#f59e0b" /> HACER PRINCIPAL
                                  </button>
                                )}
                                <button 
                                  onClick={() => handleChargeCard(card)}
                                  style={{ background: '#3b82f6', border: 'none', color: 'white', padding: '0.25rem 0.5rem', borderRadius: '4px', fontSize: '0.6rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                                >
                                  <DollarSign size={10} /> COBRAR
                                </button>
                                <button 
                                  onClick={() => {
                                    setEditingCard(card.PaymentProfileId);
                                    setEditCardForm({ expiration: card.Expiration, enable: card.Enable });
                                  }}
                                  title="Editar expiración o estado"
                                  style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.2rem' }}
                                >
                                  <Edit2 size={14} />
                                </button>
                                <button 
                                  onClick={() => handleDeleteCard(card)}
                                  title="Eliminar de la bóveda"
                                  style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '0.2rem' }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>

                            {editingCard === card.PaymentProfileId && (
                              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px dashed var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                <div style={{ display: 'flex', gap: '1rem' }}>
                                  <div style={{ flex: 1 }}>
                                    <label style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.25rem' }}>Expiración (YYYYMM)</label>
                                    <input 
                                      type="text" 
                                      className="input-field" 
                                      style={{ fontSize: '0.8rem', padding: '0.5rem' }}
                                      value={editCardForm.expiration || ''}
                                      onChange={e => setEditCardForm({ ...editCardForm, expiration: e.target.value })}
                                      placeholder="202812"
                                    />
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1rem' }}>
                                    <input 
                                      type="checkbox" 
                                      checked={editCardForm.enable}
                                      onChange={e => setEditCardForm({ ...editCardForm, enable: e.target.checked })}
                                    />
                                    <span style={{ fontSize: '0.75rem', fontWeight: 700 }}>Habilitada</span>
                                  </div>
                                </div>
                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                  <button className="btn-primary" style={{ padding: '0.4rem 1rem', fontSize: '0.75rem' }} onClick={() => handleUpdateCard(card)}>Guardar</button>
                                  <button className="btn-secondary" style={{ padding: '0.4rem 1rem', fontSize: '0.75rem' }} onClick={() => setEditingCard(null)}>Cancelar</button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div style={{ padding: '1rem', textAlign: 'center', background: 'var(--bg-canvas)', borderRadius: '12px', border: '1px solid var(--border-subtle)' }}>
                      <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: 0 }}>
                        No hay tarjetas registradas en la bóveda de este cliente.
                      </p>
                    </div>
                  )}
                </div>
              </div>
              )}
            </div>

            {/* Expediente Digital Section */}
            {contract && (contract.document_photo || contract.selfie_photo) && (
              <div className="card-surface" style={{ marginTop: '2rem' }}>
                <div className="card-header" style={{ padding: '1.25rem', borderBottom: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <div style={{ background: 'var(--bg-canvas)', padding: '0.5rem', borderRadius: '10px' }}>
                    <ShieldCheck size={20} />
                  </div>
                  <div>
                    <h3 style={{ fontSize: '0.875rem', fontWeight: 800, margin: 0 }}>Expediente Digital</h3>
                    <p style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', margin: 0 }}>Identidad Verificada del Cliente</p>
                  </div>
                </div>
                
                <div style={{ padding: '1.25rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    {contract?.document_photo && (
                      <div>
                        <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Documento de Identidad</p>
                        <div style={{ position: 'relative', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-subtle)', background: '#f8fafc' }}>
                          <img 
                           src={contract.document_photo} 
                           alt="Cédula" 
                           style={{ width: '100%', height: '140px', objectFit: 'cover', cursor: 'pointer' }} 
                           onClick={() => window.open(contract.document_photo, '_blank')} 
                          />
                        </div>
                      </div>
                    )}
                    {contract?.selfie_photo && (
                      <div>
                        <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Foto de Perfil (Selfie)</p>
                        <div style={{ position: 'relative', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-subtle)', background: '#f8fafc' }}>
                          <img 
                           src={contract.selfie_photo} 
                           alt="Selfie" 
                           style={{ width: '100%', height: '140px', objectFit: 'cover', cursor: 'pointer' }} 
                           onClick={() => window.open(contract.selfie_photo, '_blank')} 
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  
                  <div style={{ marginTop: '1.25rem', padding: '0.75rem', borderRadius: '10px', background: '#f0fdf4', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <ShieldCheck size={14} style={{ color: '#166534' }} />
                    <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#166534' }}>Contrato firmado y validado biométricamente</span>
                  </div>
                </div>
              </div>
            )}

            {/* Legal Status Alert */}
            {contracts.length === 0 && (
              <div style={{ background: '#fffbeb', border: '2px dashed #fcd34d', padding: '1.5rem', borderRadius: '16px', marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: '#b45309', fontWeight: 800 }}>
                  <ShieldCheck size={20} />
                  <span>Estado Legal Descubierto</span>
                </div>
                <p style={{ fontSize: '0.875rem', color: '#92400e', lineHeight: 1.5, fontWeight: 500 }}>
                  El cliente no ha firmado ningún contrato digital de acuerdos de Términos y Membresía de la empresa.
                </p>
                <button 
                  onClick={() => navigate('/contratos', { state: { clientCedula: client.cedula } })}
                  className="btn-primary" 
                  style={{ background: '#d97706', color: 'white', padding: '0.75rem 1.5rem', fontSize: '0.875rem', marginTop: '0.5rem' }}
                >
                  Iniciar Firma y Asignar Plan
                </button>
              </div>
            )}

            {contract && (contract.status === 'Active' || contract.status === 'Pending_Retry') && (
              <div className="surface-card" style={{ marginTop: '1.5rem', borderLeft: '4px solid #ef4444' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                  <h4 style={{ fontSize: '1rem', fontWeight: 800, margin: 0 }}>Gestión de Contrato</h4>
                  <div style={{ background: '#09090b', color: 'white', fontSize: '0.65rem', fontWeight: 800, padding: '0.25rem 0.6rem', borderRadius: '6px' }}>{contract.status.toUpperCase()}</div>
                </div>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {activePlans.find(p => p.id === contract.plan_id)?.servicios?.map((s, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.85rem 1rem', background: '#f8fafc', borderRadius: '12px', border: '1px solid #f1f5f9' }}>
                      <p style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>{s.title || s}</p>
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px dashed #e2e8f0' }}>
                   <button 
                     onClick={handleRequestCancelCode}
                     style={{ 
                       width: '100%', 
                       background: 'linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%)', 
                       color: '#991b1b', 
                       border: '1px solid #fecaca', 
                       padding: '1.2rem', 
                       borderRadius: '20px', 
                       fontSize: '0.85rem', 
                       fontWeight: 900, 
                       cursor: 'pointer',
                       letterSpacing: '1px',
                       transition: 'all 0.3s ease',
                       boxShadow: '0 4px 6px -1px rgba(153, 27, 27, 0.05)'
                     }}
                     onMouseEnter={(e) => {
                       e.currentTarget.style.transform = 'translateY(-2px)';
                       e.currentTarget.style.boxShadow = '0 10px 15px -3px rgba(153, 27, 27, 0.1)';
                     }}
                     onMouseLeave={(e) => {
                       e.currentTarget.style.transform = 'translateY(0)';
                       e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(153, 27, 27, 0.05)';
                     }}
                   >
                     CANCELAR MEMBRESÍA
                   </button>
                </div>
              </div>
            )}
          </div>

          {/* History & Payments */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div className="surface-card">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
                {/* Historical List */}
                <div>
                  <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem', fontFamily: "'Plus Jakarta Sans', sans-serif", fontWeight: 800, marginBottom: '1.5rem' }}>
                    <Calendar size={18} /> {t('profile.history')}
                  </h4>
                  {(() => {
                    const totalVisitsCount = displayVisits.length;
                    const totalVisitsPages = Math.max(1, Math.ceil(totalVisitsCount / VISITS_PER_PAGE));
                    const validVisitsPage = Math.min(Math.max(1, visitsCurrentPage), totalVisitsPages);
                    const paginatedVisits = displayVisits.slice((validVisitsPage - 1) * VISITS_PER_PAGE, validVisitsPage * VISITS_PER_PAGE);

                    return (
                      <>
                        <div className="history-list" style={{ maxHeight: '450px', overflowY: 'auto', paddingRight: '0.5rem' }}>
                          {isLoadingDetails ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.5rem 0' }}>
                              {[1, 2, 3, 4].map(idx => (
                                <div key={idx} style={{ padding: '0.75rem 0', borderBottom: '1px solid #f1f5f9', display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
                                  <SkeletonBox width="10px" height="10px" borderRadius="50%" style={{ marginTop: '0.3rem', flexShrink: 0 }} />
                                  <div style={{ flex: 1 }}>
                                    <SkeletonBox width="35%" height="12px" style={{ marginBottom: '0.35rem' }} />
                                    <SkeletonBox width="80%" height="14px" />
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : paginatedVisits.length > 0 ? (
                            paginatedVisits.map((v, i) => {
                              const vDate = v.visited_at ? new Date(v.visited_at) : null;
                              const formattedDate = vDate && !isNaN(vDate.getTime())
                                ? vDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase()
                                : 'FECHA NO REGISTRADA';
                              return (
                                <div key={v.id || i} style={{ padding: '0.75rem 0', borderBottom: '1px solid #f1f5f9', display: 'flex', gap: '1rem', alignItems: 'flex-start' }}>
                                  <div style={{ width: '10px', height: '10px', background: '#cbd5e1', borderRadius: '50%', marginTop: '0.3rem', flexShrink: 0 }}></div>
                                  <div>
                                    <p style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', marginBottom: '0.2rem' }}>{formattedDate}</p>
                                    <p style={{ fontSize: '0.875rem', fontWeight: 600, color: '#09090b', lineHeight: 1.3 }}>{v.displayServices}</p>
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                              {t('profile.history.empty')}
                            </div>
                          )}
                        </div>

                        {/* Controles de Paginación del Historial de Visitas (CL-11) */}
                        {!isLoadingDetails && totalVisitsPages > 1 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid #f1f5f9' }}>
                            <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 700 }}>
                              Pág. {validVisitsPage} de {totalVisitsPages} ({totalVisitsCount} visitas)
                            </span>
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                              <button
                                type="button"
                                onClick={() => setVisitsCurrentPage(prev => Math.max(prev - 1, 1))}
                                disabled={validVisitsPage === 1}
                                style={{
                                  padding: '0.35rem 0.65rem',
                                  borderRadius: '8px',
                                  border: '1px solid #e2e8f0',
                                  background: validVisitsPage === 1 ? '#f8fafc' : 'white',
                                  color: validVisitsPage === 1 ? '#94a3b8' : '#0f172a',
                                  fontWeight: 700,
                                  fontSize: '0.75rem',
                                  cursor: validVisitsPage === 1 ? 'not-allowed' : 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.2rem'
                                }}
                              >
                                <ChevronLeft size={14} />
                                <span>Ant.</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setVisitsCurrentPage(prev => Math.min(prev + 1, totalVisitsPages))}
                                disabled={validVisitsPage === totalVisitsPages}
                                style={{
                                  padding: '0.35rem 0.65rem',
                                  borderRadius: '8px',
                                  border: '1px solid #e2e8f0',
                                  background: validVisitsPage === totalVisitsPages ? '#f8fafc' : 'white',
                                  color: validVisitsPage === totalVisitsPages ? '#94a3b8' : '#0f172a',
                                  fontWeight: 700,
                                  fontSize: '0.75rem',
                                  cursor: validVisitsPage === totalVisitsPages ? 'not-allowed' : 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.2rem'
                                }}
                              >
                                <span>Sig.</span>
                                <ChevronRight size={14} />
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                {/* Behavioral Analytics */}
                <div style={{ borderLeft: '1px solid var(--border-subtle)', paddingLeft: '2rem' }}>
                   <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem', fontFamily: "'Plus Jakarta Sans', sans-serif", fontWeight: 800, marginBottom: '1.5rem' }}>
                    <TrendingUp size={18} /> Análisis de Comportamiento
                  </h4>
                  
                  {analytics ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                      {/* Alerta de Riesgo - Prioridad Alta */}
                      <div style={{ 
                        background: analytics.riskColor + '15', 
                        padding: '1.25rem', 
                        borderRadius: '16px', 
                        border: `1px solid ${analytics.riskColor}40`,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '1rem'
                      }}>
                        <div style={{ background: analytics.riskColor, color: 'white', padding: '0.5rem', borderRadius: '10px' }}>
                          <AlertTriangle size={20} />
                        </div>
                        <div>
                          <p style={{ fontSize: '0.85rem', fontWeight: 800, color: analytics.riskColor }}>{analytics.riskLevel}</p>
                          <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                            {analytics.daysSinceLastVisit} días desde la última visita
                          </p>
                        </div>
                      </div>

                      <div className="grid-2" style={{ gap: '1rem' }}>
                        <div style={{ background: 'var(--bg-canvas)', padding: '1rem', borderRadius: '16px', border: '1px solid var(--border-subtle)' }}>
                          <p style={{ fontSize: '0.6rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Frecuencia</p>
                          <p style={{ fontSize: '1rem', fontWeight: 800 }}>{analytics.frequencyType}</p>
                          <p style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Cada {analytics.avgInterval} días</p>
                        </div>
                        <div style={{ background: 'var(--bg-canvas)', padding: '1rem', borderRadius: '16px', border: '1px solid var(--border-subtle)' }}>
                          <p style={{ fontSize: '0.6rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Tendencia</p>
                          <p style={{ fontSize: '1rem', fontWeight: 800, color: analytics.trend.includes('↑') ? '#10b981' : analytics.trend.includes('↓') ? '#ef4444' : 'var(--text-primary)' }}>
                            {analytics.trend}
                          </p>
                          <p style={{ fontSize: '0.65rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Uso del servicio</p>
                        </div>
                      </div>

                      <div style={{ background: 'var(--bg-canvas)', padding: '1.25rem', borderRadius: '16px', border: '1px solid var(--border-subtle)' }}>
                        <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>Visitas Mensuales</p>
                        <p style={{ fontSize: '1.75rem', fontWeight: 800 }}>{analytics.avgVisitsPerMonth}</p>
                        <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Promedio de visitas al mes</p>
                      </div>

                      <div style={{ background: 'var(--text-primary)', padding: '1.25rem', borderRadius: '16px', color: 'white' }}>
                        <p style={{ fontSize: '0.65rem', fontWeight: 800, opacity: 0.7, textTransform: 'uppercase', marginBottom: '0.25rem' }}>Próxima Visita Estimada</p>
                        <p style={{ fontSize: '1.25rem', fontWeight: 800 }}>{analytics.predictedVisit}</p>
                        <p style={{ fontSize: '0.7rem', opacity: 0.6, fontWeight: 600 }}>Basado en patrones históricos</p>
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                      Necesitamos al menos 1 visita para generar estadísticas.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="surface-card" style={{ marginBottom: '1.5rem' }}>
              <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.25rem', fontFamily: "'Plus Jakarta Sans', sans-serif", fontWeight: 800, marginBottom: '1.5rem' }}>
                <FileSignature size={22} /> Documentos Legales y Contratos
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '250px', overflowY: 'auto', paddingRight: '0.5rem' }}>
                {contracts.length > 0 ? contracts.map((c, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem', background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: '10px' }}>
                    <div>
                      <p style={{ fontWeight: 700, fontSize: '0.875rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <FileSignature size={14} color="#64748b" /> Contrato #{c.id || c.contract_id || 'Digital'} - {c.planTitle || 'Membresía'}
                      </p>
                      <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        Firmado el: {new Date(c.created_at || c.signed_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div>
                      <span style={{ 
                        fontSize: '0.7rem', 
                        fontWeight: 800, 
                        background: c.status === 'Active' || c.status === 'Activo' ? '#d1fae5' : (c.status === 'Cancelled' ? '#fee2e2' : '#fef3c7'), 
                        color: c.status === 'Active' || c.status === 'Activo' ? '#059669' : (c.status === 'Cancelled' ? '#dc2626' : '#b45309'), 
                        padding: '0.25rem 0.5rem', 
                        borderRadius: '4px', 
                        border: `1px solid ${c.status === 'Active' || c.status === 'Activo' ? '#a7f3d0' : (c.status === 'Cancelled' ? '#fca5a5' : '#fde68a')}` 
                      }}>
                        {c.status === 'Active' || c.status === 'Activo' ? 'FIRMADO / ACTIVO' : (c.status === 'Cancelled' ? '✕ CANCELADO' : (c.status === 'Suspended' ? '🛑 SUSPENDIDO' : '⚠️ COBRO PENDIENTE'))}
                      </span>
                    </div>
                  </div>
                )) : (
                  <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                    El cliente no tiene contratos firmados.
                  </div>
                )}
              </div>
            </div>

            <div className="surface-card">
              <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.25rem', fontFamily: "'Plus Jakarta Sans', sans-serif", fontWeight: 800, marginBottom: '1.5rem' }}>
                <CreditCard size={22} /> {t('profile.finance')}
              </h4>
              <div className="grid-2" style={{ marginBottom: '1.5rem' }}>
                <div className="stat-box">
                  <p className="stat-label">{t('profile.finance.ltv')}</p>
                  <p className="stat-value" style={{ fontSize: '1.5rem' }}>RD$ {totalSpent.toLocaleString('en-US', {minimumFractionDigits: 2})}</p>
                </div>
                <div className="stat-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <p className="stat-label">Próximo Corte</p>
                      <p className="stat-value" style={{ 
                        fontSize: '1.2rem', 
                        color: contract?.status === 'Active' ? '#059669' : 
                               contract?.status === 'Pending_Retry' ? '#d97706' : 
                               contract?.status === 'Suspended' ? '#dc2626' : 'var(--text-secondary)' 
                      }}>
                        {contract?.status === 'Pending_Retry' && contract?.next_retry_date ? (
                          <>
                            {(() => {
                              try {
                                const d = new Date(contract.next_retry_date);
                                return d.toLocaleString('es-DO', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: true
                                });
                              } catch (e) {
                                return contract.next_retry_date;
                              }
                            })()}
                            <span style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800, marginTop: '0.2rem' }}>
                              COBRO PENDIENTE
                            </span>
                          </>
                        ) : contract?.next_billing_date ? (
                          <>
                            {(() => {
                              try {
                                const d = new Date(contract.next_billing_date);
                                if (isNaN(d.getTime()) && typeof contract.next_billing_date === 'string') {
                                  const [y, m, day] = contract.next_billing_date.split(/[-T ]/);
                                  return `${day}/${m}/${y}`;
                                }
                                return d.toLocaleDateString();
                              } catch (e) {
                                return contract.next_billing_date;
                              }
                            })()}
                            {contract?.status === 'Suspended' && (
                              <span style={{ display: 'block', fontSize: '0.65rem', fontWeight: 800 }}>SUSPENDIDO</span>
                            )}
                          </>
                        ) : 'No aplica'}
                      </p>
                    </div>
                    {contract && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        <button onClick={() => handleChargeCard()} className="btn-primary" style={{ padding: '0.5rem 1rem', fontSize: '0.75rem', borderRadius: '8px' }}>
                          Cobrar Tarjeta
                        </button>
                        <button 
                          onClick={() => handleManualPayment(contract, null)} 
                          className="btn-secondary" 
                          style={{ padding: '0.5rem 1rem', fontSize: '0.75rem', borderRadius: '8px' }}
                        >
                          Pagar Efectivo
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Payments History List */}
              {showMemberships && (<>
              <h4 style={{ fontSize: '0.875rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)', marginBottom: '1rem' }}>Historial de Transacciones</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '250px', overflowY: 'auto', paddingRight: '0.5rem' }}>
                {isLoadingDetails ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {[1, 2].map(idx => (
                      <div key={idx} style={{ padding: '1rem', background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: '12px' }}>
                        <SkeletonBox width="55%" height="16px" style={{ marginBottom: '0.4rem' }} />
                        <SkeletonBox width="35%" height="12px" />
                      </div>
                    ))}
                  </div>
                ) : payments.length > 0 ? payments.map((p, i) => {
                  const isCash = p.method && p.method.includes('Efectivo');
                  return (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: '12px' }}>
                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                      <div style={{ width: '36px', height: '36px', background: 'white', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}>
                        {isCash ? <Banknote size={18} /> : <CreditCard size={18} />}
                      </div>
                      <div>
                        <p style={{ fontWeight: 700, fontSize: '0.875rem' }}>{p.description || (isCash ? 'Pago en Efectivo (Manual)' : 'Pago de suscripción (Automático)')}</p>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.1rem' }}>
                          <span>{new Date(p.created_at).toLocaleDateString()}</span>
                          <span>•</span>
                          <span style={{ color: isCash ? '#059669' : '#2563eb', fontWeight: 700 }}>
                            {isCash ? 'Efectivo' : 'CardNet'}: {p.gateway_ref || p.id.split('-').pop().toUpperCase()}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <p style={{ fontWeight: 800, fontSize: '0.9rem' }}>RD$ {parseFloat(p.amount).toLocaleString()}</p>
                      <div style={{ marginTop: '0.25rem' }}>
                        {p.status === 'Aprobado' ? (
                          <span style={{ fontSize: '0.6rem', fontWeight: 800, color: '#10b981' }}>COMPLETADO</span>
                        ) : (
                          <span style={{ fontSize: '0.6rem', fontWeight: 800, color: '#ef4444' }}>FALLIDO</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}) : (
                  <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                    Aún no hay transacciones registradas.
                  </div>
                )}
              </div>
              </>)}

              {/* Gift Cards History */}
              <h4 style={{ fontSize: '0.875rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)', margin: '2rem 0 1rem' }}>Tarjetas de Regalo Compradas</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '250px', overflowY: 'auto', paddingRight: '0.5rem', marginBottom: '2rem' }}>
                {giftCards.length > 0 ? giftCards.map((g, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-canvas)', border: '1px solid var(--border-subtle)', borderRadius: '12px' }}>
                    <div>
                      <p style={{ fontWeight: 800, fontSize: '0.875rem', color: 'var(--text-primary)', marginBottom: '0.2rem' }}>{g.code}</p>
                      <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Para: {g.recipient_name} • {new Date(g.created_at).toLocaleDateString()}</p>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <p style={{ fontWeight: 800, fontSize: '0.875rem', color: '#d4af37' }}>RD$ {parseFloat(g.balance).toLocaleString()}</p>
                      <span style={{ fontSize: '0.65rem', fontWeight: 800, color: g.status === 'Active' ? '#10b981' : '#64748b' }}>{g.status.toUpperCase()}</span>
                    </div>
                  </div>
                )) : (
                  <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                    No hay tarjetas de regalo compradas.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      ) : (
        <div>
          {/* Header de la Sección de Listado */}
          <div style={{ background: 'white', padding: '1.5rem', borderRadius: '20px', border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(0,0,0,0.03)', marginBottom: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 900, color: '#0f172a', margin: '0 0 0.25rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Users size={20} color="#2563eb" />
                  Listado General de Clientes
                </h3>
                <p style={{ fontSize: '0.8rem', color: '#64748b', margin: 0 }}>
                  Explora, filtra y gestiona el historial de clientes por estatus, sucursal y membresía.
                </p>
              </div>

              {/* Selector de Modo de Vista (Tarjetas / Tabla Pro) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#f8fafc', padding: '0.35rem', borderRadius: '14px', border: '1px solid #e2e8f0' }}>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.5rem 0.9rem',
                    borderRadius: '10px',
                    border: 'none',
                    background: viewMode === 'grid' ? '#0f172a' : 'transparent',
                    color: viewMode === 'grid' ? 'white' : '#64748b',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <LayoutGrid size={15} />
                  <span>Tarjetas</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.5rem 0.9rem',
                    borderRadius: '10px',
                    border: 'none',
                    background: viewMode === 'table' ? '#0f172a' : 'transparent',
                    color: viewMode === 'table' ? 'white' : '#64748b',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <List size={15} />
                  <span>Tabla Pro</span>
                </button>
              </div>
            </div>

            {/* Barra de Filtros Multifunción */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', paddingTop: '1rem', borderTop: '1px solid #f1f5f9' }}>
              
              {/* Pills de Estatus */}
              <div style={{ display: 'flex', background: '#f1f5f9', padding: '0.3rem', borderRadius: '12px', border: '1px solid #e2e8f0', gap: '0.2rem', flexWrap: 'wrap' }}>
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'active', label: 'Activos', count: allClients.filter(c => (c.status === 'Active' || c.contract_status === 'Active' || c.contract_status === 'Activo') && c.planName && c.planName !== 'Sin Plan').length },
                  { id: 'pending', label: 'Cobro Pendiente', count: allClients.filter(c => c.contract_status === 'Pending_Retry' || (c.status === 'Inactive' && c.contract_status !== 'Cancelled')).length },
                  { id: 'cancelled', label: 'Cancelados', count: allClients.filter(c => c.status === 'Cancelled' || c.contract_status === 'Cancelled').length },
                  { id: 'inactive', label: 'Sin Plan' }
                ].filter(p => showMemberships || p.id === 'all' || p.id === 'active').map(p => (
                  <button
                    key={p.id}
                    onClick={() => { setStatusFilter(p.id); setCurrentPage(1); }}
                    style={{
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: 'none',
                      background: statusFilter === p.id ? 'white' : 'transparent',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      color: statusFilter === p.id ? '#0f172a' : '#64748b',
                      boxShadow: statusFilter === p.id ? '0 2px 5px rgba(0,0,0,0.06)' : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span>{p.label}</span>
                    {p.count !== undefined && (
                      <span style={{ 
                        fontSize: '0.65rem', 
                        padding: '1px 5px', 
                        borderRadius: '99px', 
                        background: p.id === 'active' ? '#dcfce7' : (p.id === 'pending' ? '#fef3c7' : (p.id === 'cancelled' ? '#fee2e2' : '#e2e8f0')),
                        color: p.id === 'active' ? '#166534' : (p.id === 'pending' ? '#b45309' : (p.id === 'cancelled' ? '#991b1b' : '#475569')),
                        fontWeight: 900
                      }}>
                        {p.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Filtros secundarios: Sucursal, Ordenamiento y Buscador */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', flex: 1, justifyContent: 'flex-end' }}>
                
                {/* Selector de Sucursal */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#f8fafc', padding: '0.4rem 0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1' }}>
                  <Store size={14} color="#64748b" />
                  <select
                    value={salonFilter}
                    onChange={(e) => { setSalonFilter(e.target.value); setCurrentPage(1); }}
                    style={{ border: 'none', background: 'transparent', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', outline: 'none', cursor: 'pointer' }}
                  >
                    <option value="all">Todas las Sedes</option>
                    {salonsList.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>

                {/* Selector de Orden */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#f8fafc', padding: '0.4rem 0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1' }}>
                  <ArrowUpDown size={14} color="#64748b" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    style={{ border: 'none', background: 'transparent', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', outline: 'none', cursor: 'pointer' }}
                  >
                    <option value="name_asc">Nombre (A - Z)</option>
                    <option value="name_desc">Nombre (Z - A)</option>
                    <option value="status">Por Estado</option>
                    <option value="empresa">Por Sede</option>
                  </select>
                </div>

                {/* Buscador de Texto Rápido Unificado */}
                <div className="search-input-wrapper" style={{ width: '300px', margin: 0, position: 'relative' }}>
                  <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                  <input
                    placeholder="Buscar por nombre, cédula o teléfono..."
                    value={listFilter}
                    onChange={(e) => { setListFilter(e.target.value); setCurrentPage(1); }}
                    style={{ width: '100%', padding: '0.55rem 2rem 0.55rem 2.25rem', fontSize: '0.82rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#f8fafc' }}
                  />
                  {listFilter && (
                    <button 
                      type="button" 
                      onClick={() => setListFilter('')} 
                      style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', display: 'flex', alignItems: 'center' }}
                    >
                      <CloseIcon size={14} />
                    </button>
                  )}
                </div>

              </div>

            </div>

          </div>

          {/* Renderizado de Datos Filtrados y Paginados */}
          {(() => {
            const salonMap = {};
            salonsList.forEach(s => { salonMap[s.id] = s.name; });

            // 1. Filtrado
            const filtered = allClients.filter(c => {
              // Búsqueda de texto (unificada con buscador rápido y general)
              const query = (listFilter || '').toLowerCase().trim();
              if (query) {
                const matchName = c.nombre && c.nombre.toLowerCase().includes(query);
                const matchPhone = c.telefono && String(c.telefono).includes(query);
                const matchCedula = c.cedula && String(c.cedula).toLowerCase().includes(query);
                const matchEmail = c.email && c.email.toLowerCase().includes(query);
                if (!matchName && !matchPhone && !matchCedula && !matchEmail) return false;
              }

              // Filtro por Sucursal
              if (salonFilter !== 'all') {
                if (String(c.salon_id) !== String(salonFilter)) return false;
              }

              // Filtro por Estado
              const isCancelled = c.status === 'Cancelled' || c.contract_status === 'Cancelled';
              const isPendingRetry = c.contract_status === 'Pending_Retry' || (c.status === 'Inactive' && !isCancelled);
              const isActive = (c.status === 'Active' || c.contract_status === 'Active' || c.contract_status === 'Activo') && c.planName && c.planName !== 'Sin Plan';

              if (statusFilter === 'active') return isActive;
              if (statusFilter === 'pending') return isPendingRetry;
              if (statusFilter === 'cancelled') return isCancelled;
              if (statusFilter === 'inactive') return !isActive && !isPendingRetry && !isCancelled;

              return true;
            });

            // 2. Ordenamiento
            const sorted = [...filtered].sort((a, b) => {
              if (sortBy === 'name_asc') return (a.nombre || '').localeCompare(b.nombre || '');
              if (sortBy === 'name_desc') return (b.nombre || '').localeCompare(a.nombre || '');
              if (sortBy === 'status') return (a.status || '').localeCompare(b.status || '');
              if (sortBy === 'empresa') return String(a.salon_id || '').localeCompare(String(b.salon_id || ''));
              return 0;
            });

            // 3. Paginación
            const totalItems = sorted.length;
            const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
            const validPage = Math.min(Math.max(1, currentPage), totalPages);
            const startIndex = (validPage - 1) * itemsPerPage;
            const pageItems = sorted.slice(startIndex, startIndex + itemsPerPage);

            return (
              <div>
                
                {/* Resumen de Resultados */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', padding: '0 0.5rem' }}>
                  <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                    Mostrando <strong style={{ color: '#0f172a' }}>{totalItems > 0 ? startIndex + 1 : 0}</strong> a <strong style={{ color: '#0f172a' }}>{Math.min(startIndex + itemsPerPage, totalItems)}</strong> de <strong style={{ color: '#0f172a' }}>{totalItems}</strong> clientes
                  </span>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Por página:</span>
                    <select
                      value={itemsPerPage}
                      onChange={(e) => { setItemsPerPage(Number(e.target.value)); setCurrentPage(1); }}
                      style={{ padding: '0.25rem 0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.75rem', fontWeight: 700, background: 'white' }}
                    >
                      <option value={12}>12</option>
                      <option value={24}>24</option>
                      <option value={48}>48</option>
                    </select>
                  </div>
                </div>

                {pageItems.length === 0 ? (
                  <div className="surface-card" style={{ padding: '4rem', textAlign: 'center', borderRadius: '20px', background: 'white' }}>
                    <Users size={48} style={{ margin: '0 auto 1.25rem', color: '#94a3b8', opacity: 0.4 }} />
                    <h4 style={{ fontSize: '1.1rem', fontWeight: 800, margin: '0 0 0.5rem 0' }}>No se encontraron clientes</h4>
                    <p style={{ fontSize: '0.85rem', color: '#64748b', margin: 0 }}>Intenta ajustar los filtros de búsqueda o el estatus seleccionado.</p>
                  </div>
                ) : viewMode === 'table' ? (
                  
                  /* VISTA: TABLA PRO INTERACTIVA */
                  <div className="surface-card" style={{ padding: 0, overflow: 'hidden', borderRadius: '20px', background: 'white', border: '1px solid #e2e8f0', boxShadow: '0 4px 14px rgba(0,0,0,0.03)' }}>
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                            <th style={{ padding: '1rem 1.25rem', fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Cliente</th>
                            <th style={{ padding: '1rem 1.25rem', fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Sede</th>
                            {showMemberships && (
                            <th style={{ padding: '1rem 1.25rem', fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Membresía / Plan</th>
                            )}
                            <th style={{ padding: '1rem 1.25rem', fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contacto</th>
                            <th style={{ padding: '1rem 1.25rem', fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Cumpleaños</th>
                            <th style={{ padding: '1rem 1.25rem', fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: 'right' }}>Acción</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageItems.map(c => {
                            const isCancelled = c.status === 'Cancelled' || c.contract_status === 'Cancelled';
                            const isSuspended = c.contract_status === 'Suspended' || (c.retry_count >= 90);
                            const isPendingRetry = c.contract_status === 'Pending_Retry' || (c.status === 'Inactive' && !isCancelled && !isSuspended);
                            const isActive = (c.status === 'Active' || c.contract_status === 'Active' || c.contract_status === 'Activo') && c.planName && c.planName !== 'Sin Plan';
                            const isBday = isBirthdayThisWeek(c.fecha_nacimiento);
                            const salonName = salonMap[c.salon_id] || c.salon_name || 'Sin Sede';
                            const waUrl = getWhatsAppUrl(c.telefono, c.nombre);

                            return (
                              <tr 
                                key={c.id} 
                                style={{ borderBottom: '1px solid #f1f5f9', transition: 'background 0.15s ease', cursor: 'pointer' }}
                                onClick={() => selectClient(c)}
                                onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                                onMouseLeave={(e) => e.currentTarget.style.background = 'white'}
                              >
                                {/* Columna Cliente */}
                                <td style={{ padding: '1rem 1.25rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                                    <div style={{ 
                                      width: '40px', height: '40px', borderRadius: '12px', 
                                      background: isActive ? '#eff6ff' : (isPendingRetry ? '#fffbeb' : (isCancelled ? '#fee2e2' : '#f1f5f9')),
                                      color: isActive ? '#1d4ed8' : (isPendingRetry ? '#d97706' : (isCancelled ? '#dc2626' : '#475569')),
                                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.85rem', flexShrink: 0
                                    }}>
                                      {getInitials(c.nombre)}
                                    </div>
                                    <div>
                                      <p style={{ margin: 0, fontWeight: 800, fontSize: '0.88rem', color: '#0f172a' }}>{formatName(c.nombre)}</p>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.15rem' }}>
                                        <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>ID: {c.cedula}</span>
                                        {c.registration_source && (
                                          <span style={{ 
                                            fontSize: '0.6rem', fontWeight: 800, 
                                            background: c.registration_source === 'Self' ? '#f0fdf4' : '#eff6ff', 
                                            color: c.registration_source === 'Self' ? '#166534' : '#1d4ed8',
                                            padding: '1px 5px', borderRadius: '4px', border: `1px solid ${c.registration_source === 'Self' ? '#bbf7d0' : '#bfdbfe'}`
                                          }}>
                                            {c.registration_source.toUpperCase()}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </td>

                                {/* Columna Sede */}
                                <td style={{ padding: '1rem 1.25rem' }}>
                                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                    <Store size={13} color="#2563eb" />
                                    {salonName}
                                  </span>
                                </td>

                                {/* Columna Membresía */}
                                {showMemberships && (
                                <td style={{ padding: '1rem 1.25rem' }}>
                                  {isActive ? (
                                    <span style={{ background: '#f0fdf4', color: '#166534', border: '1px solid #bbf7d0', padding: '0.25rem 0.65rem', borderRadius: '99px', fontSize: '0.72rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                      <span style={{ width: '6px', height: '6px', background: '#22c55e', borderRadius: '50%' }}></span>
                                      {c.planName || 'Membresía'}
                                    </span>
                                  ) : isPendingRetry ? (
                                    <span style={{ background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', padding: '0.25rem 0.65rem', borderRadius: '99px', fontSize: '0.72rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                      <AlertTriangle size={12} color="#d97706" />
                                      Cobro Pendiente
                                    </span>
                                  ) : isCancelled ? (
                                    <span style={{ background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', padding: '0.25rem 0.65rem', borderRadius: '99px', fontSize: '0.72rem', fontWeight: 800 }}>
                                      ✕ Cancelado
                                    </span>
                                  ) : (
                                    <span style={{ background: '#f8fafc', color: '#64748b', border: '1px solid #e2e8f0', padding: '0.25rem 0.65rem', borderRadius: '99px', fontSize: '0.72rem', fontWeight: 700 }}>
                                      Sin Suscripción
                                    </span>
                                  )}
                                </td>
                                )}

                                {/* Columna Contacto */}
                                <td style={{ padding: '1rem 1.25rem' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0f172a' }}>{c.telefono || 'Sin tel'}</span>
                                      {waUrl && (
                                        <a
                                          href={waUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          title="Escribir por WhatsApp"
                                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', padding: '0.15rem 0.45rem', borderRadius: '6px', background: '#dcfce7', color: '#15803d', fontSize: '0.68rem', fontWeight: 800, textDecoration: 'none' }}
                                        >
                                          <MessageCircle size={11} /> WA
                                        </a>
                                      )}
                                    </div>
                                    <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{c.email || 'Sin correo'}</span>
                                  </div>
                                </td>

                                {/* Columna Cumpleaños */}
                                <td style={{ padding: '1rem 1.25rem' }}>
                                  {c.fecha_nacimiento ? (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                      <span style={{ fontSize: '0.75rem', color: '#475569', fontWeight: 600 }}>
                                        {new Date(c.fecha_nacimiento).toLocaleDateString('es-DO', { month: 'short', day: 'numeric' })}
                                      </span>
                                      {isBday && (
                                        <span title="Semana de Cumpleaños (15% Desc)" style={{ background: '#fdf2f8', color: '#db2777', border: '1px solid #fbcfe8', padding: '0.15rem 0.4rem', borderRadius: '6px', fontSize: '0.65rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                                          <Cake size={11} /> -15%
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>No reg.</span>
                                  )}
                                </td>

                                {/* Columna Acción */}
                                <td style={{ padding: '1rem 1.25rem', textAlign: 'right' }}>
                                  <button
                                    onClick={() => selectClient(c)}
                                    className="btn-secondary"
                                    style={{ padding: '0.45rem 0.85rem', borderRadius: '10px', fontSize: '0.75rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                                  >
                                    <Eye size={13} />
                                    <span>Ver Ficha</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                ) : (

                  /* VISTA: MODO TARJETAS (GRID) */
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1.5rem' }}>
                    {pageItems.map(c => {
                      const isCancelled = c.status === 'Cancelled' || c.contract_status === 'Cancelled';
                      const isSuspended = c.contract_status === 'Suspended' || (c.retry_count >= 90);
                      const isPendingRetry = c.contract_status === 'Pending_Retry' || (c.status === 'Inactive' && !isCancelled && !isSuspended);
                      const isActive = (c.status === 'Active' || c.contract_status === 'Active' || c.contract_status === 'Activo') && c.planName && c.planName !== 'Sin Plan';
                      const isBday = isBirthdayThisWeek(c.fecha_nacimiento);
                      const salonName = salonMap[c.salon_id] || c.salon_name || 'Sin Sede';
                      const waUrl = getWhatsAppUrl(c.telefono, c.nombre);

                      let topBarColor = '#cbd5e1';
                      let boxBg = '#f8fafc';
                      let boxBorder = '#e2e8f0';
                      let titleColor = '#64748b';
                      let titleText = 'MEMBRESÍA';
                      let valueColor = '#94a3b8';
                      let valueText = 'Sin Suscripción';

                      if (isCancelled) {
                        topBarColor = '#dc2626';
                        boxBg = '#fef2f2';
                        boxBorder = '#fecaca';
                        titleColor = '#dc2626';
                        titleText = '✕ ESTADO DE MEMBRESÍA';
                        valueColor = '#991b1b';
                        valueText = `✕ Cancelado (${c.planName || 'Membresía'})`;
                      } else if (isSuspended) {
                        topBarColor = '#7f1d1d';
                        boxBg = '#fef2f2';
                        boxBorder = '#f87171';
                        titleColor = '#991b1b';
                        titleText = '🛑 ESTADO DE MEMBRESÍA';
                        valueColor = '#7f1d1d';
                        valueText = 'Suspendido por Mora';
                      } else if (isPendingRetry) {
                        topBarColor = '#f59e0b';
                        boxBg = '#fffbeb';
                        boxBorder = '#fde68a';
                        titleColor = '#d97706';
                        titleText = '⚠️ COBRO PENDIENTE';
                        valueColor = '#b45309';
                        valueText = `Tarjeta declinada (${c.planName || 'Membresía'})`;
                      } else if (isActive) {
                        topBarColor = '#10b981';
                        boxBg = '#f0fdf4';
                        boxBorder = '#bbf7d0';
                        titleColor = '#166534';
                        titleText = '✓ MEMBRESÍA ACTIVA';
                        valueColor = '#14532d';
                        valueText = `${c.planName}`;
                      }

                      return (
                        <div
                          key={c.id}
                          className="surface-card client-list-card"
                          style={{
                            cursor: 'pointer',
                            transition: 'all 0.2s ease',
                            position: 'relative',
                            overflow: 'hidden',
                            borderRadius: '20px',
                            background: 'white',
                            border: '1px solid #e2e8f0',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.03)',
                            padding: '1.75rem',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between'
                          }}
                          onClick={() => selectClient(c)}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.transform = 'translateY(-3px)';
                            e.currentTarget.style.boxShadow = '0 12px 24px -4px rgba(0,0,0,0.08)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.transform = 'translateY(0)';
                            e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.03)';
                          }}
                        >
                          <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '5px', background: topBarColor }}></div>

                          <div>
                            {/* Header de la Tarjeta */}
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.9rem', marginBottom: '1.25rem' }}>
                              <div style={{
                                width: '50px',
                                height: '50px',
                                borderRadius: '14px',
                                background: isCancelled ? '#fee2e2' : (isPendingRetry ? '#fef3c7' : (isActive ? '#eff6ff' : '#f8fafc')),
                                border: '1px solid #e2e8f0',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: isCancelled ? '#dc2626' : (isPendingRetry ? '#d97706' : (isActive ? '#1d4ed8' : '#0f172a')),
                                fontSize: '1.1rem',
                                fontWeight: 900,
                                flexShrink: 0
                              }}>
                                {getInitials(c.nombre)}
                              </div>

                              <div style={{ flex: 1, minWidth: 0 }}>
                                <h4 style={{ fontWeight: 900, fontSize: '1.05rem', color: '#09090b', margin: '0 0 0.25rem 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={formatName(c.nombre)}>
                                  {formatName(c.nombre)}
                                </h4>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 700 }}>ID: {c.cedula}</span>
                                  {c.registration_source && (
                                    <span style={{
                                      fontSize: '0.6rem',
                                      fontWeight: 800,
                                      color: c.registration_source === 'Self' ? '#166534' : '#1d4ed8',
                                      background: c.registration_source === 'Self' ? '#f0fdf4' : '#eff6ff',
                                      padding: '1px 6px',
                                      borderRadius: '4px',
                                      border: `1px solid ${c.registration_source === 'Self' ? '#bbf7d0' : '#bfdbfe'}`
                                    }}>
                                      {c.registration_source.toUpperCase()}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Sede y Cumpleaños Tags */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569', background: '#f8fafc', padding: '0.2rem 0.5rem', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                                <Store size={12} color="#2563eb" /> {salonName}
                              </span>

                              {isBday && (
                                <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#db2777', background: '#fdf2f8', padding: '0.2rem 0.5rem', borderRadius: '6px', border: '1px solid #fbcfe8', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                                  <Cake size={12} /> Cumpleaños esta semana (-15%)
                                </span>
                              )}
                            </div>

                            {/* Caja de Estado de Membresía */}
                            {showMemberships && (
                            <div style={{ background: boxBg, padding: '0.85rem 1rem', borderRadius: '12px', marginBottom: '1.25rem', border: `1px solid ${boxBorder}` }}>
                              <p style={{ fontSize: '0.65rem', color: titleColor, fontWeight: 800, textTransform: 'uppercase', margin: '0 0 0.2rem 0', letterSpacing: '0.05em' }}>{titleText}</p>
                              <p style={{ fontSize: '0.88rem', fontWeight: 800, color: valueColor, margin: 0 }}>{valueText}</p>
                            </div>
                            )}

                            {/* Contactos */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.25rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.8rem', color: '#475569' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                  <Phone size={14} color="#64748b" />
                                  <span style={{ fontWeight: 700 }}>{c.telefono || 'Sin teléfono'}</span>
                                </div>
                                {waUrl && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.2rem 0.5rem', borderRadius: '6px', background: '#dcfce7', color: '#15803d', fontSize: '0.7rem', fontWeight: 800, textDecoration: 'none' }}
                                  >
                                    <MessageCircle size={12} /> WhatsApp
                                  </a>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', color: '#64748b' }}>
                                <Mail size={14} color="#64748b" style={{ flexShrink: 0 }} />
                                <span style={{ wordBreak: 'break-all', fontWeight: 600 }}>{c.email || 'Sin correo'}</span>
                              </div>
                            </div>
                          </div>

                          {/* Botón de Acción Inferior */}
                          <div style={{ paddingTop: '1rem', borderTop: '1px solid #f1f5f9' }}>
                            <button
                              className="btn-primary"
                              style={{ width: '100%', padding: '0.75rem', fontSize: '0.78rem', background: '#09090b', color: 'white', borderRadius: '12px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                            >
                              <Eye size={14} />
                              <span>Ver Historial Completo</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Controles de Paginación */}
                {totalPages > 1 && (
                  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem', marginTop: '2rem' }}>
                    <button
                      onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                      disabled={validPage === 1}
                      style={{
                        padding: '0.5rem 0.9rem',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        background: validPage === 1 ? '#f8fafc' : 'white',
                        color: validPage === 1 ? '#94a3b8' : '#0f172a',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: validPage === 1 ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      <ChevronLeft size={16} />
                      <span>Anterior</span>
                    </button>

                    <div style={{ display: 'flex', gap: '0.3rem' }}>
                      {Array.from({ length: totalPages }, (_, i) => i + 1)
                        .filter(p => p === 1 || p === totalPages || Math.abs(p - validPage) <= 1)
                        .map((p, idx, arr) => {
                          const prev = arr[idx - 1];
                          return (
                            <React.Fragment key={p}>
                              {prev && p - prev > 1 && (
                                <span style={{ padding: '0.5rem 0.4rem', color: '#94a3b8', fontSize: '0.8rem' }}>...</span>
                              )}
                              <button
                                onClick={() => setCurrentPage(p)}
                                style={{
                                  width: '36px',
                                  height: '36px',
                                  borderRadius: '10px',
                                  border: validPage === p ? 'none' : '1px solid #e2e8f0',
                                  background: validPage === p ? '#0f172a' : 'white',
                                  color: validPage === p ? 'white' : '#64748b',
                                  fontWeight: 800,
                                  fontSize: '0.8rem',
                                  cursor: 'pointer'
                                }}
                              >
                                {p}
                              </button>
                            </React.Fragment>
                          );
                        })}
                    </div>

                    <button
                      onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                      disabled={validPage === totalPages}
                      style={{
                        padding: '0.5rem 0.9rem',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        background: validPage === totalPages ? '#f8fafc' : 'white',
                        color: validPage === totalPages ? '#94a3b8' : '#0f172a',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: validPage === totalPages ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      <span>Siguiente</span>
                      <ChevronRight size={16} />
                    </button>
                  </div>
                )}

              </div>
            );
          })()}
        </div>
      )}
      {/* Card Update Modal */}
      {isUpdatingCard && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <motion.div 
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="surface-card" 
            style={{ width: '100%', maxWidth: '500px', padding: '2.5rem', position: 'relative' }}
          >
            <button 
              onClick={() => setIsUpdatingCard(false)}
              style={{ position: 'absolute', top: '1.5rem', right: '1.5rem', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
            >
              <Scissors size={20} style={{ transform: 'rotate(45deg)' }} /> {/* Using scissors as close icon for empresa theme */}
            </button>

            <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
              <div style={{ width: '60px', height: '60px', background: 'var(--bg-canvas)', borderRadius: '50%', margin: '0 auto 1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)' }}>
                <CreditCard size={30} />
              </div>
              <h3 style={{ fontSize: '1.5rem', fontWeight: 800 }}>Actualizar Tarjeta</h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>Vincula una nueva tarjeta para los cobros automáticos de <strong>{client.nombre}</strong>.</p>
            </div>

            <div style={{ background: 'var(--bg-canvas)', padding: '2rem', borderRadius: '16px', border: '1px solid var(--border-subtle)', textAlign: 'center' }}>
               {useSimulatedModal ? (
                 <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                   <div style={{ background: '#fef3c7', border: '1px solid #f59e0b', color: '#78350f', padding: '0.75rem', borderRadius: '8px', fontSize: '0.7rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                     ⚠️ Sandbox de CardNet offline. Modo de Simulación Local Activo.
                   </div>
                   
                   <div>
                     <label style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.25rem' }}>MARCA DE LA TARJETA</label>
                     <select 
                       className="input-field" 
                       style={{ fontSize: '0.8rem', padding: '0.5rem', width: '100%' }}
                       id="mock_brand_select"
                       defaultValue="Visa"
                     >
                       <option value="Visa">Visa</option>
                       <option value="MasterCard">MasterCard</option>
                       <option value="Amex">American Express</option>
                     </select>
                   </div>

                   <div>
                     <label style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.25rem' }}>NÚMERO DE TARJETA DE PRUEBAS</label>
                     <input 
                       type="text" 
                       className="input-field" 
                       style={{ fontSize: '0.8rem', padding: '0.5rem', width: '100%' }}
                       defaultValue="4000 1234 5678 9010"
                       disabled
                     />
                   </div>

                   <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                     <div>
                       <label style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.25rem' }}>EXPIRACIÓN (YYYYMM)</label>
                       <input 
                         type="text" 
                         className="input-field" 
                         id="mock_exp_input"
                         style={{ fontSize: '0.8rem', padding: '0.5rem', width: '100%' }}
                         defaultValue="203012"
                       />
                     </div>
                     <div>
                       <label style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.25rem' }}>CVV</label>
                       <input 
                         type="text" 
                         className="input-field" 
                         style={{ fontSize: '0.8rem', padding: '0.5rem', width: '100%' }}
                         defaultValue="123"
                         disabled
                       />
                     </div>
                   </div>

                   <button 
                     onClick={async () => {
                       try {
                         setIsProcessingCard(true);
                         setCardnetLog('');
                         const brand = document.getElementById("mock_brand_select").value;
                         const exp = document.getElementById("mock_exp_input").value;
                         const token = `mock_token_${brand.toLowerCase()}_${Date.now()}`;
                         
                         showNotification("Vinculando tarjeta de prueba localmente...");
                         const res = await dataService.updatePaymentMethod(client.id, token);
                         
                         if (res.success) {
                           showNotification("¡Tarjeta vinculada con éxito localmente!", "success");
                           setIsUpdatingCard(false);
                           setUseSimulatedModal(false);
                           await selectClient(client); // Refresh card info
                         } else {
                           throw new Error(res.error || "Error al vincular.");
                         }
                       } catch (e) {
                         setCardnetLog(e.message);
                       } finally {
                         setIsProcessingCard(false);
                       }
                     }}
                     className="btn-primary"
                     style={{ width: '100%', marginTop: '0.5rem', padding: '0.75rem', fontSize: '0.85rem' }}
                     disabled={isProcessingCard}
                   >
                     {isProcessingCard ? "VINCULANDO..." : "VINCULAR TARJETA DE PRUEBAS"}
                   </button>

                   {cardnetLog && (
                     <div style={{ marginTop: '0.5rem', padding: '1rem', background: '#fee2e2', color: '#991b1b', borderRadius: '8px', fontSize: '0.75rem' }}>
                        <strong>Error:</strong> {cardnetLog}
                      </div>
                   )}
                 </div>
               ) : isProcessingCard ? (
                 <p style={{ fontWeight: 600 }}>Cargando pasarela segura...</p>
               ) : (
                 <>
                   <form id="checkout_form_fake_profile">
                      <input type="hidden" id="PWToken" name="PWToken" />
                      <input type="hidden" id="SessionId" name="SessionId" />
                      <input type="hidden" id="UniqueID" name="UniqueID" />
                      <button id="btnCardNetUpdate" style={{ display: 'none' }}>Update</button>
                   </form>
                   <p style={{ fontSize: '0.875rem', marginBottom: '1rem' }}>Siga las instrucciones en la ventana emergente de CardNet.</p>
                   {cardnetLog && (
                     <div style={{ marginTop: '1rem', padding: '1rem', background: '#fee2e2', color: '#991b1b', borderRadius: '8px', fontSize: '0.75rem', textAlign: 'left' }}>
                        <strong>Error:</strong> {cardnetLog}
                      </div>
                   )}
                 </>
               )}
            </div>

            <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textAlign: 'center', marginTop: '1.5rem' }}>
              Esta operación no modifica sus planes actuales, solo cambia el método de cobro futuro.
            </p>
          </motion.div>
        </div>
      )}

      {/* Payment Confirmation Modal (Custom instead of Prompt) */}
      {showPaymentModal && pendingCharge && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '1rem' }}>
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            style={{ background: 'white', padding: '3rem', borderRadius: '24px', width: '100%', maxWidth: '450px', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}
          >
            <div style={{ marginBottom: '2rem' }}>
              <div style={{ width: '64px', height: '64px', background: '#f0f9ff', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                <CreditCard size={32} color="#0ea5e9" />
              </div>
              <h3 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: '0.5rem' }}>Confirmar Cobro</h3>
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                Se realizará el cobro del plan fijo a la tarjeta terminada en <strong>{pendingCharge.card.Last4}</strong>.
              </p>
            </div>

            <div style={{ background: '#f8fafc', padding: '1.5rem', borderRadius: '16px', border: '1px solid #e2e8f0', marginBottom: '2rem' }}>
               <p style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.5rem' }}>Monto a Facturar</p>
               <p style={{ fontSize: '2.5rem', fontWeight: 900, color: 'var(--text-primary)', margin: 0 }}>
                 RD$ {parseFloat(pendingCharge.amount).toLocaleString('en-US')}
               </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <button 
                onClick={confirmAndStartOTP}
                className="btn-primary"
                style={{ padding: '1.25rem', width: '100%', fontSize: '1rem', background: 'var(--text-primary)' }}
              >
                Confirmar y Generar Código
              </button>
              
              <button 
                onClick={() => { setShowPaymentModal(false); setPendingCharge(null); }}
                className="btn-secondary"
                style={{ padding: '1rem', width: '100%' }}
              >
                Cancelar
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* OTP Verification Modal */}
      {showOtpModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '1rem' }}>
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            style={{ background: 'white', padding: '3rem', borderRadius: '24px', width: '100%', maxWidth: '450px', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}
          >
            <div style={{ marginBottom: '2rem' }}>
              <div style={{ width: '64px', height: '64px', background: '#f8fafc', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                <ShieldCheck size={32} color="var(--text-primary)" />
              </div>
              <h3 style={{ fontSize: '1.5rem', fontWeight: 800, marginBottom: '0.5rem' }}>Verificar Consumo</h3>
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                Se ha enviado un código de seguridad al correo de <strong>{client.nombre}</strong>.
                Por favor, ingrésalo para descontar: <br/> <strong>{deductingService}</strong>.
              </p>
            </div>

            {/* Staff Selection Section */}
            {!pendingCharge && (
              <div style={{ marginBottom: '2rem', textAlign: 'left', background: '#f8fafc', padding: '1.5rem', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
                <p style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', color: '#64748b', marginBottom: '1rem' }}>Asignar Staff:</p>
                
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div>
                    <label style={{ fontSize: '0.65rem', fontWeight: 800, color: '#94a3b8', display: 'block', marginBottom: '0.4rem' }}>PELUQUERA / ESTILISTA</label>
                    <select 
                      className="input-field" 
                      style={{ fontSize: '0.85rem', padding: '0.5rem' }}
                      value={selectedStaff.peluquera}
                      onChange={e => setSelectedStaff({...selectedStaff, peluquera: e.target.value})}
                    >
                      <option value="">Seleccionar Profesional</option>
                      {employees.filter(e => e.rol === 'Peluquera').map(e => (
                        <option key={e.id} value={e.nombre}>{e.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: '0.65rem', fontWeight: 800, color: '#94a3b8', display: 'block', marginBottom: '0.4rem' }}>LAVA PELO</label>
                    <select 
                      className="input-field" 
                      style={{ fontSize: '0.85rem', padding: '0.5rem' }}
                      value={selectedStaff.lavaPelo}
                      onChange={e => setSelectedStaff({...selectedStaff, lavaPelo: e.target.value})}
                    >
                      <option value="">Seleccionar Profesional</option>
                      {employees.filter(e => e.rol === 'Lava pelo').map(e => (
                        <option key={e.id} value={e.nombre}>{e.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: '0.65rem', fontWeight: 800, color: '#94a3b8', display: 'block', marginBottom: '0.4rem' }}>MANICURISTA</label>
                    <select 
                      className="input-field" 
                      style={{ fontSize: '0.85rem', padding: '0.5rem' }}
                      value={selectedStaff.manicurista}
                      onChange={e => setSelectedStaff({...selectedStaff, manicurista: e.target.value})}
                    >
                      <option value="">Seleccionar Profesional</option>
                      {employees.filter(e => e.rol === 'Manicurista').map(e => (
                        <option key={e.id} value={e.nombre}>{e.nombre}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            <div style={{ marginBottom: '2rem' }}>
              <p style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', color: '#64748b', marginBottom: '1rem', textAlign: 'left' }}>Código de Seguridad:</p>
              <input 
                type="text" 
                maxLength="6"
                placeholder="0 0 0 0 0 0"
                value={otpValue}
                onChange={e => setOtpValue(e.target.value.replace(/\D/g, ''))}
                style={{ width: '100%', textAlign: 'center', letterSpacing: '0.5em', fontSize: '2rem', fontWeight: 800, padding: '1rem', border: '2px solid #e2e8f0', borderRadius: '12px', outline: 'none', transition: 'border-color 0.2s' }}
                onFocus={e => e.target.style.borderColor = 'var(--text-primary)'}
                onBlur={e => e.target.style.borderColor = '#e2e8f0'}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <button 
                onClick={handleVerifyOTP}
                disabled={isVerifying || otpValue.length < 6}
                className="btn-primary"
                style={{ padding: '1.25rem', width: '100%', fontSize: '1rem' }}
              >
                {isVerifying ? 'Verificando...' : 'Confirmar y Facturar'}
              </button>
              
              <button 
                onClick={() => setShowOtpModal(false)}
                className="btn-secondary"
                style={{ padding: '1rem', width: '100%' }}
              >
                Cancelar
              </button>

              <button 
                onClick={handleRequestAdminCode}
                style={{ background: 'none', border: 'none', color: '#6366f1', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline', marginTop: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', width: '100%' }}
              >
                <Smartphone size={14} />
                Solicitar código al administrador
              </button>
            </div>

            {(user?.role?.toLowerCase() === 'admin' || user?.role?.toLowerCase() === 'administrador') && (
              <div style={{ marginTop: '2rem', paddingTop: '2rem', borderTop: '1px dashed #e2e8f0' }}>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>Contingencia de Administrador:</p>
                {activeOtpCode ? (
                  <div style={{ background: '#f0f9ff', padding: '1rem', borderRadius: '8px', border: '1px solid #bae6fd' }}>
                    <span style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0369a1', letterSpacing: '0.1em' }}>{activeOtpCode}</span>
                    <p style={{ fontSize: '0.65rem', color: '#0369a1', marginTop: '0.25rem' }}>Dígale este código a la cajera.</p>
                  </div>
                ) : (
                  <button 
                    onClick={fetchActiveOTP}
                    style={{ background: 'none', border: 'none', color: 'var(--text-primary)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    Visualizar código enviado
                  </button>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}

      {/* Survey Modal */}
      {showSurveyModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000, padding: '1.5rem' }}>
          <motion.div 
            initial={{ opacity: 0, scale: 0.9, y: 30 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            style={{ background: 'white', width: '100%', maxWidth: '700px', borderRadius: '32px', padding: '3rem', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 30px 60px -12px rgba(0, 0, 0, 0.3)', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <div style={{ textAlign: 'center', marginBottom: '3rem' }}>
              <div style={{ background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)', width: '70px', height: '70px', borderRadius: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem', boxShadow: '0 10px 20px rgba(245, 158, 11, 0.2)' }}>
                <Award size={36} color="white" />
              </div>
              <h3 style={{ fontSize: '2rem', fontWeight: 900, color: '#1e293b', marginBottom: '0.75rem', letterSpacing: '-0.025em' }}>Tu Experiencia en Membresía</h3>
              <p style={{ color: '#64748b', fontSize: '1rem', fontWeight: 500 }}>Ayúdanos a brindarte un servicio de excelencia cada día.</p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem' }}>
              {/* Question List */}
              {[
                { id: 'q1', label: '1. ¿Qué tan satisfecha estás con el servicio recibido hoy?', icon: '✨' },
                { id: 'q2', label: '2. ¿Cómo calificarías el desempeño del personal (peluquera/lava pelo)?', icon: '👤' },
                { id: 'q3', label: '3. ¿Cómo calificarías el tiempo de espera?', icon: '⏳' },
                { id: 'q4', label: '4. ¿Cómo calificarías tu experiencia general en la empresa?', icon: '⭐' },
                { id: 'q5', label: '5. ¿Qué tan probable es que nos recomiendes a una amiga o familiar?', icon: '🤝' },
              ].map((q, idx) => (
                <div key={q.id} style={{ background: '#f8fafc', padding: '1.75rem', borderRadius: '24px', border: '1px solid #f1f5f9' }}>
                  <p style={{ fontWeight: 800, fontSize: '1rem', marginBottom: '1.25rem', color: '#334155', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontSize: '1.25rem' }}>{q.icon}</span> {q.label}
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(11, 1fr)', gap: '6px' }}>
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                      <button
                        key={n}
                        onClick={() => setSurveyForm({ ...surveyForm, [q.id]: n })}
                        style={{ 
                          height: '45px', 
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'center', 
                          borderRadius: '12px', 
                          border: surveyForm[q.id] === n ? '2px solid #09090b' : '1px solid #e2e8f0', 
                          background: surveyForm[q.id] === n ? '#09090b' : 'white', 
                          color: surveyForm[q.id] === n ? 'white' : '#64748b', 
                          fontSize: '0.9rem', 
                          fontWeight: 800, 
                          cursor: 'pointer',
                          transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                          boxShadow: surveyForm[q.id] === n ? '0 4px 12px rgba(0,0,0,0.15)' : 'none',
                          transform: surveyForm[q.id] === n ? 'scale(1.05)' : 'scale(1)'
                        }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.75rem', padding: '0 4px' }}>
                    <span style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 700 }}>Pobre</span>
                    <span style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 700 }}>Excelente</span>
                  </div>
                </div>
              ))}

              <div style={{ background: '#f8fafc', padding: '1.75rem', borderRadius: '24px', border: '1px solid #f1f5f9' }}>
                <p style={{ fontWeight: 800, fontSize: '1rem', marginBottom: '1.25rem', color: '#334155', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{ fontSize: '1.25rem' }}>📝</span> 6. ¿Tienes alguna sugerencia o comentario adicional?
                </p>
                <textarea 
                  value={surveyForm.q6}
                  onChange={e => setSurveyForm({ ...surveyForm, q6: e.target.value })}
                  placeholder="Escribe aquí tus sugerencias para ayudarnos a mejorar..."
                  style={{ width: '100%', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '1.25rem', minHeight: '120px', outline: 'none', fontSize: '0.95rem', fontWeight: 500, transition: 'border-color 0.2s', resize: 'vertical' }}
                  onFocus={e => e.target.style.borderColor = '#09090b'}
                  onBlur={e => e.target.style.borderColor = '#e2e8f0'}
                />
              </div>

              <div style={{ display: 'flex', gap: '1.25rem', marginTop: '1rem' }}>
                <button 
                  onClick={handleSurveySubmit}
                  disabled={isSubmittingSurvey}
                  className="btn-primary" 
                  style={{ flex: 2, padding: '1.5rem', fontSize: '1.1rem', background: '#09090b', borderRadius: '18px' }}
                >
                  {isSubmittingSurvey ? 'Enviando...' : 'Enviar Calificación'}
                </button>
                <button 
                  onClick={() => setShowSurveyModal(false)}
                  className="btn-secondary" 
                  style={{ flex: 1, padding: '1.5rem', borderRadius: '18px' }}
                >
                  Cerrar
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* Cancellation Verification Modal */}
      {actionModal.open && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(10px)', zIndex: 2500, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ width: '100%', maxWidth: '400px', background: 'white', padding: '2.5rem', borderRadius: '32px', textAlign: 'center' }}>
            <div style={{ width: '64px', height: '64px', background: '#fee2e2', color: '#ef4444', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
              <Scissors size={32} />
            </div>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '0.5rem' }}>Confirmar Cancelación</h3>
            <p style={{ fontSize: '0.875rem', color: '#64748b', marginBottom: '2rem' }}>
              Se ha enviado un código al correo de <strong>{client.email}</strong> para autorizar la cancelación del contrato.
            </p>
            <input 
              type="text" maxLength="6" placeholder="000000"
              style={{ width: '100%', textAlign: 'center', fontSize: '2rem', fontWeight: 900, letterSpacing: '8px', padding: '1rem', borderRadius: '16px', border: '2px solid #f1f5f9', background: '#f8fafc', marginBottom: '2rem', outline: 'none' }}
              value={actionModal.code}
              onChange={(e) => setActionModal({ ...actionModal, code: e.target.value.replace(/\D/g, '') })}
            />
            <div style={{ display: 'flex', gap: '1rem' }}>
              <button onClick={() => setActionModal({ open: false, type: null, code: '', loading: false })} style={{ flex: 1, padding: '1rem', borderRadius: '16px', border: '2px solid #f1f5f9', background: 'white', fontWeight: 800, cursor: 'pointer' }}>Volver</button>
              <button 
                onClick={handleConfirmCancel}
                style={{ flex: 1, padding: '1rem', borderRadius: '16px', border: 'none', background: '#ef4444', color: 'white', fontWeight: 800, cursor: 'pointer' }}
                disabled={actionModal.loading}
              >
                {actionModal.loading ? '...' : 'Confirmar'}
              </button>
            </div>

            {/* Visualizador de Código de Cancelación */}
            {isAdmin ? (
              <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px dashed #e2e8f0' }}>
                <div style={{ background: '#f0f9ff', padding: '1.25rem', borderRadius: '16px', border: '1px solid #bae6fd', textAlign: 'center' }}>
                  <p style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 0.5rem 0' }}>
                    🔑 Código de Cancelación (Vista Administrador):
                  </p>
                  {actionModal.activeCode || activeOtpCode ? (
                    <div>
                      <div style={{ fontSize: '2.2rem', fontWeight: 900, color: '#0284c7', letterSpacing: '8px', fontFamily: 'monospace', margin: '0.25rem 0' }}>
                        {actionModal.activeCode || activeOtpCode}
                      </div>
                      <p style={{ fontSize: '0.72rem', color: '#64748b', margin: '0.25rem 0 0.75rem 0' }}>
                        Este código fue enviado al correo del cliente y está visible exclusivamente para administración.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActionModal(prev => ({ ...prev, code: prev.activeCode || activeOtpCode }))}
                        style={{ background: '#0284c7', color: 'white', border: 'none', borderRadius: '10px', padding: '0.5rem 1.25rem', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer' }}
                      >
                        Autocompletar Código
                      </button>
                    </div>
                  ) : (
                    <button 
                      type="button"
                      onClick={fetchActiveOTP}
                      style={{ background: 'none', border: 'none', color: '#0284c7', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      👁️ Visualizar código de cancelación
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px dashed #e2e8f0' }}>
                <div style={{ background: '#f8fafc', padding: '1rem 1.25rem', borderRadius: '16px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                  <p style={{ fontSize: '0.78rem', color: '#64748b', margin: 0, lineHeight: 1.5 }}>
                    🔒 <strong>Autorización requerida:</strong> Por seguridad, el código de cancelación ha sido enviado únicamente al correo del cliente. Pídale el código al cliente o solicite autorización a un <strong>Administrador</strong>.
                  </p>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </div>
  );
};

export default ClientProfile;
