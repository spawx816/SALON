import React, { useState, useEffect, useRef } from 'react';
import { Camera, ShieldCheck, ShieldAlert, Clock, User, ArrowLeft, ArrowRight, CheckCircle, RefreshCw, MapPin, TrendingUp, Mail, X, DollarSign, Key, Calendar, FileText, Printer } from 'lucide-react';
import { dataService } from '../utils/dataService';
import { useTranslation } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';

// Umbral de distancia euclidiana para coincidencia de rostros.
// Un valor menor es más estricto (reduce falsos positivos de personas del mismo género).
// El valor por defecto de face-api es 0.60. Para máxima precisión ("lo más fiel posible")
// y evitar falsos positivos del mismo género, usamos 0.48 junto con el modelo SSD MobileNet V1.
const FACE_MATCH_THRESHOLD = 0.48;

const AttendanceKiosk = () => {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const isKioskOnlyUser = Boolean(
    user?.kioskOnly || String(user?.role || user?.rol || '').trim().toLowerCase() === 'kiosco_asistencia'
  );
  const [employees, setEmployees] = useState([]);
  const [salons, setSalons] = useState([]);
  const [kioskSalonId, setKioskSalonId] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [kioskActive, setKioskActive] = useState(false);
  const [sessionChecking, setSessionChecking] = useState(true);
  const [kioskLoadError, setKioskLoadError] = useState('');
  const [isDuplicateTab, setIsDuplicateTab] = useState(false);
  const kioskTabIdRef = useRef(`kiosk_tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const [kioskSessionInfo, setKioskSessionInfo] = useState(null);
  const [punchToken, setPunchToken] = useState('');
  const [kioskBannerError, setKioskBannerError] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [activationError, setActivationError] = useState('');
  const [showDeactivateModal, setShowDeactivateModal] = useState(false);
  const [deactivateEmail, setDeactivateEmail] = useState('');
  const [deactivatePassword, setDeactivatePassword] = useState('');
  const [deactivateError, setDeactivateError] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [password, setPassword] = useState('');
  const [step, setStep] = useState(1); // 1: Selector, 2: Contraseña, 3: Cámara/Ponche, 4: Éxito, 5: Comisiones

  // Commissions mode states
  const [commissionMode, setCommissionMode] = useState(false);
  const [commissionPin, setCommissionPin] = useState('');
  const [commissionPinSent, setCommissionPinSent] = useState(false);
  const [commissionPinSending, setCommissionPinSending] = useState(false);
  const [commissionPinVerifying, setCommissionPinVerifying] = useState(false);
  const [commissionPinError, setCommissionPinError] = useState('');
  const [commissionMaskedEmail, setCommissionMaskedEmail] = useState('');
  const [directPinMode, setDirectPinMode] = useState(false);
  const [employeeCommissions, setEmployeeCommissions] = useState([]);
  const [commissionLoading, setCommissionLoading] = useState(false);
  const [selectedQuincenaKey, setSelectedQuincenaKey] = useState('');
  const [quincenaPeriods, setQuincenaPeriods] = useState([]);
  const [commissionRemainingSeconds, setCommissionRemainingSeconds] = useState(600); // 10 minutos (600s)
  
  // Payslip mode states
  const [kioskViewTab, setKioskViewTab] = useState('commissions'); // 'commissions' | 'slip'
  const [employeeSlip, setEmployeeSlip] = useState(null);
  const [slipLoading, setSlipLoading] = useState(false);
  const [slipError, setSlipError] = useState('');
  const [expandedDiscountConcept, setExpandedDiscountConcept] = useState(null); // 'tardanzas' | 'ausencias' | 'servicios' | 'prestamos' | null

  const [punchType, setPunchType] = useState('Check-In'); // 'Check-In' o 'Check-Out'
  const [todayPunches, setTodayPunches] = useState([]);
  const [currentTime, setCurrentTime] = useState(new Date());
  
  // face-api states
  const [libraryLoaded, setLibraryLoaded] = useState(true);
  const [modelsLoaded, setModelsLoaded] = useState(true);
  const [matchingStatus, setMatchingStatus] = useState('idle'); // 'idle', 'matching', 'matched', 'mismatched', 'error'
  const [statusMessage, setStatusMessage] = useState('Cámara lista.');
  const [loading, setLoading] = useState(false);
  const [autoCountdown, setAutoCountdown] = useState(null); // null = idle, 3/2/1 = counting

  // Camera & Face recognition refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const isLoopActive = useRef(false);
  const loopTimeoutId = useRef(null);
  const referenceDescriptor = useRef(null);
  const countdownIntervalRef = useRef(null);
  
  // Stability trackers (hysteresis)
  const consecutiveMatchesRef = useRef(0);
  const consecutiveMismatchesRef = useRef(0);
  const isPunchingRef = useRef(false);

  // Load current time clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Refresh today's real punches from device-scoped kiosk endpoint
  const refreshTodayPunches = async () => {
    try {
      const res = await fetch('/api/kiosk/today', { credentials: 'include', cache: 'no-store' });
      if (res.status === 401) {
        setKioskActive(false);
        setKioskSessionInfo(null);
        setKioskBannerError('Este dispositivo fue revocado o su sesión expiró. Vuelve a vincularlo.');
        return;
      }
      const data = res.ok ? await res.json() : { punches: [] };
      setTodayPunches(Array.isArray(data?.punches) ? data.punches : []);
    } catch {
      setTodayPunches([]);
    }
  };

  const handleKioskLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch { /* ignore */ }
    stopCamera();
    try {
      logout();
    } catch { /* ignore */ }
    try {
      localStorage.removeItem('salon_pro_user');
    } catch { /* ignore */ }
    setKioskActive(false);
    setKioskSessionInfo(null);
    window.location.href = '/login';
  };

  const loadBoundKioskState = async () => {
    setSessionChecking(true);
    setKioskLoadError('');
    try {
      // Limpiar llaves legacy inseguras de localStorage (requieren revinculación autorizada)
      localStorage.removeItem('kiosk_active');
      localStorage.removeItem('kiosk_salon_id');

      const sessRes = await fetch('/api/kiosk/session', { credentials: 'include', cache: 'no-store' });
      if (!sessRes.ok && sessRes.status >= 500) {
        setKioskActive(false);
        setKioskSessionInfo(null);
        setKioskLoadError('El servidor de asistencia no está disponible temporalmente. Intenta reconectar en unos segundos.');
        return;
      }
      const sessData = sessRes.ok ? await sessRes.json().catch(() => ({ bound: false })) : { bound: false };

      if (sessData?.replaced) {
        setKioskActive(false);
        setKioskSessionInfo(null);
        setKioskLoadError(sessData.error || 'Tu sesión se cerró porque se inició sesión con esta cuenta en otro dispositivo.');
        try {
          localStorage.removeItem('salon_pro_user');
          sessionStorage.setItem('etereas_session_notice', 'Tu sesión se cerró porque se inició sesión con esta cuenta en otro dispositivo.');
        } catch { /* ignore */ }
        return;
      }

      if (sessData?.bound) {
        setKioskActive(true);
        setKioskSessionInfo(sessData);
        setKioskSalonId(sessData.branch?.id || '');
        setKioskBannerError('');
        const [empRes] = await Promise.all([
          fetch('/api/kiosk/employees', { credentials: 'include', cache: 'no-store' }),
          refreshTodayPunches(),
        ]);
        if (empRes.status === 401) {
          setKioskActive(false);
          setKioskSessionInfo(null);
          setKioskLoadError('Este dispositivo fue revocado o su sesión expiró. Vuelve a iniciar sesión.');
          return;
        }
        const empData = empRes.ok ? await empRes.json().catch(() => ({ employees: [] })) : { employees: [] };
        setEmployees(Array.isArray(empData?.employees) ? empData.employees : []);
      } else {
        setKioskActive(false);
        setKioskSessionInfo(null);
        if (isKioskOnlyUser) {
          setKioskLoadError('Este dispositivo fue revocado o la vinculación del kiosco expiró. Reintenta o vuelve a iniciar sesión con tu cuenta Kiosco.');
        } else {
          const sal = await dataService.getSalons().catch(() => []);
          setSalons(Array.isArray(sal) ? sal : []);
        }
      }
    } catch (err) {
      console.error('Error loading kiosk state:', err);
      setKioskActive(false);
      setKioskSessionInfo(null);
      setKioskLoadError('No se pudo conectar con el servidor de asistencia. Verifica tu conexión e intenta nuevamente.');
    } finally {
      setSessionChecking(false);
    }
  };

  // Check bound kiosk session on mount + prevent multiple simultaneous tabs/sessions
  useEffect(() => {
    const LOCK_KEY = 'etereas_kiosk_single_tab_lock';
    const tabId = kioskTabIdRef.current;
    let blocked = false;

    const checkAndClaimTabLock = () => {
      try {
        const raw = localStorage.getItem(LOCK_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.tabId !== tabId && Date.now() - Number(parsed.ts || 0) < 8000) {
            blocked = true;
            setIsDuplicateTab(true);
            return false;
          }
        }
        localStorage.setItem(LOCK_KEY, JSON.stringify({ tabId, ts: Date.now() }));
        blocked = false;
        setIsDuplicateTab(false);
        return true;
      } catch {
        return true;
      }
    };

    const claimed = checkAndClaimTabLock();
    let bc = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('etereas_kiosk_single_tab_channel');
        bc.onmessage = (ev) => {
          if (ev?.data?.type === 'PING_KIOSK_TAB' && !blocked && ev.data.tabId !== tabId) {
            bc.postMessage({ type: 'KIOSK_TAB_ALREADY_OPEN', ownerTabId: tabId });
          } else if (ev?.data?.type === 'KIOSK_TAB_ALREADY_OPEN' && ev.data.ownerTabId !== tabId && blocked) {
            setIsDuplicateTab(true);
          }
        };
        if (!claimed) {
          bc.postMessage({ type: 'PING_KIOSK_TAB', tabId });
        }
      }
    } catch {
      // BroadcastChannel optional
    }

    if (claimed) {
      loadBoundKioskState();
    } else {
      setSessionChecking(false);
    }

    const lockInterval = setInterval(() => {
      if (!blocked) {
        try {
          localStorage.setItem(LOCK_KEY, JSON.stringify({ tabId, ts: Date.now() }));
        } catch {}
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
        } catch {}
      }
    };
    window.addEventListener('beforeunload', releaseTabLock);

    return () => {
      clearInterval(lockInterval);
      window.removeEventListener('beforeunload', releaseTabLock);
      releaseTabLock();
      if (bc) {
        try { bc.close(); } catch {}
      }
    };
  }, []);

  // Revalidar periódicamente la sesión del Kiosco para cerrar de inmediato si fue revocada remotamente
  useEffect(() => {
    if (!kioskActive || isDuplicateTab) return undefined;
    const poll = setInterval(async () => {
      try {
        const res = await fetch('/api/kiosk/session', { credentials: 'include' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || (!data?.bound && !data?.active)) {
          setKioskActive(false);
          setKioskSessionInfo(null);
          setKioskLoadError('La sesión del Kiosco finalizó o fue revocada por el administrador.');
        }
      } catch {
        // Ignorar microcortes transitorios de red
      }
    }, 12000);

    const onInvalidated = () => {
      setKioskActive(false);
      setKioskSessionInfo(null);
      setKioskLoadError('La sesión de este usuario Kiosco fue cerrada o revocada.');
    };
    window.addEventListener('etereas:session-invalidated', onInvalidated);

    return () => {
      clearInterval(poll);
      window.removeEventListener('etereas:session-invalidated', onInvalidated);
    };
  }, [kioskActive, isDuplicateTab]);

  // Start Camera
  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: 'user' }
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Error accessing camera:", err);
      setMatchingStatus('error');
      setStatusMessage("No se pudo acceder a la cámara de la tableta.");
    }
  };

  // Stop Camera
  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject;
      const tracks = stream.getTracks();
      tracks.forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
  };

  // Verify PIN/Password on Kiosk via device-scoped endpoint
  const handleVerifyPassword = async (e) => {
    e.preventDefault();
    if (!selectedEmployee) return;

    try {
      const res = await fetch('/api/kiosk/verify-employee', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employee_id: selectedEmployee.id, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data.code === 'KIOSK_DEVICE_UNBOUND') {
        setKioskActive(false);
        setKioskSessionInfo(null);
        setKioskBannerError(data.error || 'Dispositivo revocado.');
        return;
      }
      if (res.ok && data.success && data.punch_token) {
        setPassword('');
        setPunchToken(data.punch_token);
        setStep(3);
        setMatchingStatus('matching');
        setStatusMessage('Preparando cámara...');
        setTimeout(() => {
          startCamera();
        }, 100);
      } else {
        alert(data.error || 'Contraseña o PIN incorrecto.');
      }
    } catch (err) {
      console.error(err);
      alert('Error al verificar contraseña.');
    }
  };

  const handleVideoPlay = () => {
    console.log("Webcam video started playing.");
    setMatchingStatus('matching');

    // Si no tiene foto de referencia, permitir confirmación manual con PIN + fotografía de evidencia
    if (!selectedEmployee || !selectedEmployee.has_profile_photo) {
      setStatusMessage("Cámara activa. Presione Confirmar Ponche (sin verificación facial).");
      return;
    }

    const useFaceCountdown =
      kioskSessionInfo?.biometricPolicy?.mode === 'pin_face_verify' ||
      kioskSessionInfo?.biometricPolicy?.providerConfigured;
    if (!useFaceCountdown) {
      setStatusMessage("Cámara activa. Presione Confirmar Ponche.");
      return;
    }

    setStatusMessage("Posiciónese frente a la cámara...");
    
    // Iniciar cuenta regresiva para captura automática (3 segundos)
    setAutoCountdown(3);
    let count = 3;
    
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
    }
    
    countdownIntervalRef.current = setInterval(() => {
      count -= 1;
      setAutoCountdown(count);
      if (count <= 0) {
        clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = null;
        setAutoCountdown(null);
        handlePunch();
      }
    }, 1000);
  };

  // Perform Clock-in or Clock-out
  const handlePunch = async () => {
    if (isPunchingRef.current) return;
    isPunchingRef.current = true;
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setAutoCountdown(null);

    setLoading(true);
    setMatchingStatus('matching');
    setStatusMessage('Registrando ponche de forma segura...');

    try {
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = 640;
      tempCanvas.height = 480;
      const ctx = tempCanvas.getContext('2d');
      if (videoRef.current) {
        ctx.drawImage(videoRef.current, 0, 0, 640, 480);
      }
      const capturedPhoto = tempCanvas.toDataURL('image/jpeg', 0.85);

      let gpsStr = null;
      try {
        if (navigator.geolocation) {
          const gpsPromise = new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 3000, enableHighAccuracy: false });
          });
          const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('GPS Timeout')), 3000));
          const position = await Promise.race([gpsPromise, timeoutPromise]);
          gpsStr = `${position.coords.latitude},${position.coords.longitude}`;
        }
      } catch (e) {
        console.warn('GPS Location access denied or timed out:', e.message);
      }

      const idempotencyKey = `KPU-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/kiosk/punch', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: selectedEmployee.id,
          type: punchType,
          photo: capturedPhoto,
          geolocation: gpsStr,
          deviceInfo: navigator.userAgent,
          punch_token: punchToken,
          idempotency_key: idempotencyKey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data.code === 'KIOSK_DEVICE_UNBOUND') {
        stopCamera();
        setKioskActive(false);
        setKioskSessionInfo(null);
        setKioskBannerError(data.error || 'Este dispositivo fue revocado.');
        return;
      }
      if (res.ok && data.success) {
        setMatchingStatus('matched');
        setStatusMessage(data.message || 'Ponche registrado con éxito.');
        setPunchToken('');
        stopCamera();
        await refreshTodayPunches();
        setStep(4);
      } else {
        setMatchingStatus('error');
        setStatusMessage(data.error || 'Error al validar o registrar el ponche.');
      }
    } catch (err) {
      setMatchingStatus('error');
      setStatusMessage('Error del sistema al procesar el ponche.');
      console.error('Error during punch action:', err);
    } finally {
      isPunchingRef.current = false;
      setLoading(false);
    }
  };

  const handleActivateKiosk = async (e) => {
    e.preventDefault();
    setLoading(true);
    setActivationError('');
    setKioskBannerError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActivationError(data.error || 'Error de autenticación.');
        return;
      }

      let targetBranchId = kioskSalonId;
      if (!targetBranchId) {
        const sal = await dataService.getSalons().catch(() => []);
        setSalons(sal || []);
        if (sal && sal.length === 1) {
          targetBranchId = sal[0].id;
          setKioskSalonId(targetBranchId);
        } else {
          setActivationError('Por favor selecciona una sucursal.');
          return;
        }
      }

      const bindRes = await fetch('/api/kiosk/bind', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch_id: targetBranchId,
          device_name: deviceName || undefined,
        }),
      });
      const bindData = await bindRes.json().catch(() => ({}));
      if (!bindRes.ok || !bindData.success) {
        setActivationError(bindData.error || 'No tienes permiso para vincular este dispositivo.');
        return;
      }

      setAdminEmail('');
      setAdminPassword('');
      setDeviceName('');
      await loadBoundKioskState();
    } catch (err) {
      setActivationError('Error de red o servidor.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleDeactivateKiosk = async (e) => {
    e.preventDefault();
    setLoading(true);
    setDeactivateError('');
    try {
      const res = await fetch('/api/kiosk/deactivate', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: deactivateEmail, password: deactivatePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setDeactivateError(data.error || 'Credenciales inválidas o sin permiso.');
        return;
      }

      localStorage.removeItem('kiosk_active');
      localStorage.removeItem('kiosk_salon_id');
      setKioskActive(false);
      setKioskSessionInfo(null);
      setKioskSalonId('');
      setEmployees([]);
      setTodayPunches([]);
      setShowDeactivateModal(false);
      setDeactivateEmail('');
      setDeactivatePassword('');
      handleCancelKiosk();
    } catch (err) {
      setDeactivateError('Error de red o servidor.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelKiosk = () => {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setAutoCountdown(null);
    consecutiveMatchesRef.current = 0;
    consecutiveMismatchesRef.current = 0;
    isPunchingRef.current = false;
    stopCamera();
    setPunchToken('');
    setPassword('');
    setSelectedEmployee(null);
    setMatchingStatus('idle');
    setStep(1);
    setCommissionMode(false);
    setKioskViewTab('commissions');
    setCommissionPin('');
    setCommissionPinSent(false);
    setCommissionPinSending(false);
    setCommissionPinVerifying(false);
    setCommissionPinError('');
    setCommissionMaskedEmail('');
    setDirectPinMode(false);
    setEmployeeCommissions([]);
    setEmployeeSlip(null);
    setSlipLoading(false);
    setSlipError('');
    fetch('/api/kiosk/self-service/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
  };

  // --- Commission & Payslip Flow Handlers ---
  const handleStartCommissionMode = (emp, initialTab = 'commissions') => {
    setSelectedEmployee(emp);
    setCommissionMode(true);
    setKioskViewTab(initialTab);
    setCommissionPin('');
    setCommissionPinSent(false);
    setCommissionPinSending(false);
    setCommissionPinVerifying(false);
    setCommissionPinError('');
    setCommissionMaskedEmail(emp?.masked_email || '');
    setDirectPinMode(false);
    setEmployeeCommissions([]);
    setEmployeeSlip(null);
    setSlipLoading(false);
    setSlipError('');
  };

  const handleSendCommissionPin = async (emp) => {
    const employee = emp || selectedEmployee;
    if (!employee) return;
    setCommissionPinSending(true);
    setCommissionPinError('');
    try {
      const res = await fetch('/api/kiosk/self-service/request-otp', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employee_id: employee.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.masked_email) setCommissionMaskedEmail(data.masked_email);
        setCommissionPinSent(true);
      } else {
        setCommissionPinError(data.error || 'Error enviando código al correo.');
      }
    } catch {
      setCommissionPinError('Error de conexión al enviar código.');
    } finally {
      setCommissionPinSending(false);
    }
  };

  // --- Generador de Quincenas (Mes actual y mes anterior) ---
  const generateQuincenaPeriods = () => {
    const periods = [];
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth(); // 0-indexed
    const currentDay = now.getDate();

    const monthNames = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];

    // Helper to format YYYY-MM-DD
    const pad = (n) => String(n).padStart(2, '0');

    // Mes anterior y Mes actual
    const monthsToProcess = [
      new Date(currentYear, currentMonth - 1, 1),
      new Date(currentYear, currentMonth, 1)
    ];

    monthsToProcess.forEach((mDate) => {
      const y = mDate.getFullYear();
      const m = mDate.getMonth();
      const mName = monthNames[m];
      const lastDay = new Date(y, m + 1, 0).getDate();

      // Q1: 1 al 15
      const isCurrentQ1 = (y === currentYear && m === currentMonth && currentDay <= 15);
      const isFutureQ1 = (y === currentYear && m === currentMonth && false);
      periods.push({
        key: `${y}-${pad(m + 1)}-Q1`,
        label: `1ra Quincena ${mName} (1 al 15)`,
        monthName: mName,
        year: y,
        startDate: `${y}-${pad(m + 1)}-01`,
        endDate: `${y}-${pad(m + 1)}-15`,
        isCurrent: isCurrentQ1,
        isFuture: isFutureQ1
      });

      // Q2: 16 al fin de mes (30 o 31 o 28/29)
      const isCurrentQ2 = (y === currentYear && m === currentMonth && currentDay > 15);
      const isFutureQ2 = (y === currentYear && m === currentMonth && currentDay <= 15);
      periods.push({
        key: `${y}-${pad(m + 1)}-Q2`,
        label: `2da Quincena ${mName} (16 al ${lastDay})`,
        monthName: mName,
        year: y,
        startDate: `${y}-${pad(m + 1)}-16`,
        endDate: `${y}-${pad(m + 1)}-${pad(lastDay)}`,
        isCurrent: isCurrentQ2,
        isFuture: isFutureQ2
      });
    });

    // Orden cronológico natural: de izquierda a derecha en el tiempo
    // Agosto 1-15 -> Agosto 16-Fin -> Septiembre 1-15 -> Septiembre 16-Fin
    return periods;
  };

  const fetchCommissionsForPeriod = async (_empId, startDate, endDate) => {
    setCommissionLoading(true);
    try {
      const url = `/api/kiosk/self-service/commissions?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`;
      const commRes = await fetch(url, { credentials: 'include', cache: 'no-store' });
      if (commRes.status === 401) {
        handleCancelKiosk();
        return;
      }
      const commData = commRes.ok ? await commRes.json() : { commissions: [] };
      setEmployeeCommissions(Array.isArray(commData?.commissions) ? commData.commissions : []);
    } catch {
      setEmployeeCommissions([]);
    } finally {
      setCommissionLoading(false);
    }
  };

  const fetchEmployeeSlipForPeriod = async (_empId, startDate, endDate) => {
    setSlipLoading(true);
    setSlipError('');
    try {
      const url = `/api/kiosk/self-service/payslip?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`;
      const res = await fetch(url, { credentials: 'include', cache: 'no-store' });
      if (res.status === 401) {
        handleCancelKiosk();
        return;
      }
      const data = res.ok ? await res.json() : null;
      const latestItem = Array.isArray(data?.payslips) && data.payslips.length > 0 ? data.payslips[0] : null;
      if (latestItem) {
        setEmployeeSlip({ success: true, item: latestItem });
      } else {
        setEmployeeSlip(null);
        setSlipError(data?.error || 'No hay volante registrado para este período.');
      }
    } catch {
      setEmployeeSlip(null);
      setSlipError('Error al consultar volante de pago.');
    } finally {
      setSlipLoading(false);
    }
  };

  const handleSelectQuincena = (periodKey) => {
    setSelectedQuincenaKey(periodKey);
    const found = quincenaPeriods.find(p => p.key === periodKey);
    if (found && selectedEmployee) {
      fetchCommissionsForPeriod(selectedEmployee.id, found.startDate, found.endDate);
      fetchEmployeeSlipForPeriod(selectedEmployee.id, found.startDate, found.endDate);
    }
  };

  const handleVerifyCommissionPin = async () => {
    const cleanPin = String(commissionPin || '').trim();
    if (!cleanPin || cleanPin.length < 4) return;
    setCommissionPinVerifying(true);
    setCommissionPinError('');
    try {
      const res = await fetch('/api/kiosk/self-service/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employee_id: selectedEmployee.id, pin: cleanPin }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const periods = generateQuincenaPeriods();
        setQuincenaPeriods(periods);
        const defaultPeriod = periods.find(p => p.isCurrent) || periods[0];
        setSelectedQuincenaKey(defaultPeriod ? defaultPeriod.key : '');
        setCommissionRemainingSeconds(600);
        if (defaultPeriod) {
          await Promise.all([
            fetchCommissionsForPeriod(selectedEmployee.id, defaultPeriod.startDate, defaultPeriod.endDate),
            fetchEmployeeSlipForPeriod(selectedEmployee.id, defaultPeriod.startDate, defaultPeriod.endDate)
          ]);
        }
        setStep(5);
      } else {
        setCommissionPinError(data.error || 'PIN incorrecto. Intenta nuevamente.');
      }
    } catch {
      setCommissionPinError('Error de red. Intenta nuevamente.');
    } finally {
      setCommissionPinVerifying(false);
    }
  };

  // Imprimir volante oficial desde el quiosco
  const handlePrintKioskSlip = () => {
    if (!employeeSlip || !employeeSlip.item) return;
    const item = employeeSlip.item;
    const period = employeeSlip.period;
    const printWin = window.open('', '_blank');
    const content = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Volante de Pago - ${item.employee_name}</title>
        <style>
          body { font-family: 'Helvetica Neue', Arial, sans-serif; padding: 25px; color: #1e293b; max-width: 700px; margin: 0 auto; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
          .title { font-size: 19px; font-weight: 900; margin: 0; color: #0f172a; }
          .subtitle { font-size: 12px; color: #64748b; margin-top: 4px; text-transform: uppercase; font-weight: 700; }
          .meta-box { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 12px; background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 18px; }
          .tables-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin-bottom: 20px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th { background: #f1f5f9; text-align: left; padding: 6px 8px; border-bottom: 2px solid #cbd5e1; font-weight: 800; font-size: 11px; }
          td { padding: 6px 8px; border-bottom: 1px solid #f1f5f9; }
          .total-box { background: #eff6ff; border: 2px solid #3b82f6; border-radius: 10px; padding: 12px; text-align: center; margin-bottom: 25px; }
          .total-title { font-size: 11px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; }
          .total-val { font-size: 22px; font-weight: 900; color: #1d4ed8; margin-top: 4px; }
          .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 40px; text-align: center; font-size: 11px; }
          .sig-line { border-top: 1px solid #000; margin-top: 35px; padding-top: 5px; font-weight: 700; }
          .badge { display: inline-block; padding: 3px 10px; border-radius: 20px; font-size: 10px; font-weight: 800; margin-top: 6px; }
          .badge-approved { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
          .badge-draft { background: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="header">
          <h1 class="title">VOLANTE OFICIAL DE PAGO DE NÓMINA</h1>
          <p class="subtitle">COMPROBANTE DE PAGO · ${period?.period_name || 'Octubre 2026'}</p>
          <div class="badge ${employeeSlip.isDraft ? 'badge-draft' : 'badge-approved'}">
            ${employeeSlip.isDraft ? '● EN PREPARACIÓN / BORRADOR' : '✓ NÓMINA APROBADA E INMUTABLE'}
          </div>
        </div>

        <div class="meta-box">
          <div><strong>Colaborador:</strong> ${item.employee_name}</div>
          <div><strong>Posición:</strong> ${item.posicion || 'Colaborador'}</div>
          <div><strong>ID / Ficha:</strong> #${item.employee_id}</div>
          <div><strong>Sucursal:</strong> ${item.sucursal || 'Principal'}</div>
          <div><strong>Período:</strong> ${period?.start_date || ''} al ${period?.end_date || ''}</div>
          <div><strong>Fecha Emisión:</strong> ${new Date().toLocaleDateString('es-DO')}</div>
        </div>

        <div class="tables-grid">
          <div>
            <table>
              <thead><tr><th>INGRESOS</th><th style="text-align: right;">RD$</th></tr></thead>
              <tbody>
                <tr><td>Salario Fijo Quincenal</td><td style="text-align: right;">${Number(item.salario_fijo || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Comisiones por Servicios</td><td style="text-align: right;">${Number(item.comisiones || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Horas Extras</td><td style="text-align: right;">${Number(item.horas_extras || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Día de Descanso Laborado</td><td style="text-align: right;">${Number(item.descanso || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Feriados Trabajados</td><td style="text-align: right;">${Number(item.feriados || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Otros Ingresos / Bonos</td><td style="text-align: right;">${Number(item.otros_ingresos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr style="font-weight: bold; background: #f0fdf4;"><td>TOTAL INGRESOS</td><td style="text-align: right; color: #16a34a;">RD$ ${Number(item.total_ingresos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
              </tbody>
            </table>
          </div>

          <div>
            <table>
              <thead><tr><th>DESCUENTOS</th><th style="text-align: right;">RD$</th></tr></thead>
              <tbody>
                <tr><td>TSS (Seguro / AFP 5.91%)</td><td style="text-align: right;">${Number(item.tss || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Servicios / Consumos Empresa</td><td style="text-align: right;">${Number(item.servicios || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Préstamos y Anticipos</td><td style="text-align: right;">${Number(item.prestamos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Ausencias</td><td style="text-align: right;">${Number(item.ausencias || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Tardanzas</td><td style="text-align: right;">${Number(item.tardanzas || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr><td>Otros Descuentos</td><td style="text-align: right;">${Number(item.otros_descuentos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
                <tr style="font-weight: bold; background: #fef2f2;"><td>TOTAL DESCUENTOS</td><td style="text-align: right; color: #dc2626;">RD$ ${Number(item.total_descuentos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="total-box">
          <div class="total-title">MONTO NETO A DESEMBOLSAR</div>
          <div class="total-val">RD$ ${Number(item.neto_pagar || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
        </div>

        <div class="signatures">
          <div>
            <div class="sig-line">Firma del Colaborador</div>
            <div>${item.employee_name}</div>
          </div>
          <div>
            <div class="sig-line">Por la Administración</div>
            <div>DEPARTAMENTO DE RECURSOS HUMANOS</div>
          </div>
        </div>

        <script>
          window.onload = function() { window.print(); }
        </script>
      </body>
      </html>
    `;
    printWin.document.write(content);
    printWin.document.close();
  };

  // Temporizador de 10 minutos para la pantalla de comisiones
  useEffect(() => {
    let timer = null;
    if (step === 5 && commissionMode) {
      timer = setInterval(() => {
        setCommissionRemainingSeconds(prev => {
          if (prev <= 1) {
            clearInterval(timer);
            handleCancelKiosk();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [step, commissionMode]);

  // Auto-redirect to home screen after successful punch (hands-free)
  useEffect(() => {
    if (step === 4) {
      const redirectTimer = setTimeout(() => {
        handleCancelKiosk();
      }, 3500);
      return () => clearTimeout(redirectTimer);
    }
  }, [step]);

  const filteredEmployees = employees;

  return (
    <div style={{ minHeight: 'calc(100vh - 100px)', display: 'flex', flexDirection: 'column', background: '#09090b', color: '#f8fafc', padding: '2rem 1.5rem', fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
      
      {/* Kiosk Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #1f1f23', paddingBottom: '1.5rem', marginBottom: '2.5rem', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          {kioskSessionInfo?.tenant?.logo_url && (
            <img
              src={kioskSessionInfo.tenant.logo_url}
              alt={kioskSessionInfo.tenant.name || 'Logo'}
              style={{ width: '44px', height: '44px', borderRadius: '10px', objectFit: 'contain', background: '#ffffff', padding: '4px' }}
            />
          )}
          <div>
            <h2 style={{ fontSize: '1.75rem', fontWeight: 900, margin: 0, color: '#ffffff', letterSpacing: '-0.5px' }}>
              {kioskSessionInfo?.tenant?.name ? `${kioskSessionInfo.tenant.name} — Kiosco` : 'Kiosco de Asistencia'}
            </h2>
            <p style={{ fontSize: '0.85rem', color: '#a1a1aa', margin: '0.25rem 0 0 0', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span>{kioskActive ? `Dispositivo: ${kioskSessionInfo?.device?.device_name || 'Vinculado'}` : 'Dispositivo no vinculado'}</span>
              {kioskActive && kioskSessionInfo?.branch?.name && (
                <>
                  <span style={{ color: '#27272a' }}>•</span>
                  <span style={{ color: '#10b981', fontWeight: 800 }}>📍 {kioskSessionInfo.branch.name}</span>
                  <span style={{ color: '#27272a' }}>•</span>
                  <span style={{ color: '#38bdf8', fontWeight: 700 }}>
                    {(kioskSessionInfo?.biometricPolicy?.mode === 'pin_face_verify' || kioskSessionInfo?.biometricPolicy?.providerConfigured)
                      ? '🛡️ Reconocimiento Facial (CompreFace)'
                      : '📸 PIN + Fotografía'}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
        
        {/* Real-time Clock + Logout */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: '#18181b', padding: '0.75rem 1.25rem', borderRadius: '12px', border: '1px solid #27272a' }}>
            <Clock size={20} color="#10b981" />
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '1.1rem', fontWeight: 900, letterSpacing: '0.5px' }}>
                {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </div>
              <div style={{ fontSize: '0.7rem', color: '#71717a', textTransform: 'capitalize', fontWeight: 700 }}>
                {currentTime.toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'short' })}
              </div>
            </div>
          </div>
          {(kioskActive || isKioskOnlyUser) && (
            <button
              type="button"
              onClick={handleKioskLogout}
              style={{
                padding: '0.65rem 1rem',
                borderRadius: '10px',
                border: '1px solid rgba(239,68,68,0.4)',
                background: 'rgba(239,68,68,0.12)',
                color: '#fca5a5',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              Cerrar Sesión
            </button>
          )}
        </div>
      </div>

      {/* Loading / Recoverable Error / Configuration View */}
      {sessionChecking ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', maxWidth: '480px', width: '100%', margin: '2rem auto' }}>
          <div style={{ background: '#18181b', border: '1px solid #27272a', padding: '2.5rem 2rem', borderRadius: '24px', width: '100%', textAlign: 'center' }}>
            <RefreshCw size={32} color="#10b981" style={{ marginBottom: '1rem' }} />
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: '0 0 0.5rem 0', color: '#ffffff' }}>Verificando Kiosco de Asistencia...</h3>
            <p style={{ fontSize: '0.85rem', color: '#a1a1aa', margin: 0 }}>Confirmando vinculación del dispositivo y sucursal asignada.</p>
          </div>
        </div>
      ) : isDuplicateTab || (!kioskActive && (isKioskOnlyUser || kioskLoadError)) ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', maxWidth: '500px', width: '100%', margin: '2rem auto' }}>
          <div style={{ background: '#18181b', border: '1px solid #27272a', padding: '2.5rem 2rem', borderRadius: '24px', width: '100%', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.5)', textAlign: 'center' }}>
            <div style={{ width: '60px', height: '60px', borderRadius: '50%', background: 'rgba(245, 158, 11, 0.12)', color: '#fbbf24', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
              <ShieldAlert size={30} />
            </div>
            <h3 style={{ fontSize: '1.35rem', fontWeight: 900, marginBottom: '0.5rem', color: '#ffffff' }}>
              {isDuplicateTab ? 'Kiosco ya abierto en otra ventana' : 'Kiosco no disponible'}
            </h3>
            <p style={{ fontSize: '0.88rem', color: '#a1a1aa', marginBottom: '1.5rem', lineHeight: 1.5 }}>
              {isDuplicateTab
                ? 'Por seguridad, el Kiosco de Asistencia no puede abrirse más de una vez simultáneamente. Utiliza la pestaña o ventana que ya se encuentra activa.'
                : (kioskLoadError || kioskBannerError || 'La sesión de este dispositivo expiró o fue revocada. Reintenta o vuelve a iniciar sesión.')}
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  if (isDuplicateTab) {
                    try {
                      const raw = localStorage.getItem('etereas_kiosk_single_tab_lock');
                      const parsed = raw ? JSON.parse(raw) : null;
                      if (parsed && parsed.tabId !== kioskTabIdRef.current && Date.now() - Number(parsed.ts || 0) < 8000) {
                        return;
                      }
                      localStorage.setItem('etereas_kiosk_single_tab_lock', JSON.stringify({ tabId: kioskTabIdRef.current, ts: Date.now() }));
                    } catch {}
                    setIsDuplicateTab(false);
                  }
                  loadBoundKioskState();
                }}
                style={{
                  padding: '0.75rem 1.35rem',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#10b981',
                  color: '#09090b',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                }}
              >
                Reintentar Conexión
              </button>
              {!isDuplicateTab && (
                <button
                  type="button"
                  onClick={handleKioskLogout}
                  style={{
                    padding: '0.75rem 1.35rem',
                    borderRadius: '12px',
                    border: '1px solid rgba(239,68,68,0.4)',
                    background: 'rgba(239,68,68,0.12)',
                    color: '#fca5a5',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                  }}
                >
                  Cerrar Sesión
                </button>
              )}
            </div>
          </div>
        </div>
      ) : !kioskActive ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', maxWidth: '480px', width: '100%', margin: '2rem auto' }}>
          <div style={{ background: '#18181b', border: '1px solid #27272a', padding: '2.5rem 2rem', borderRadius: '24px', width: '100%', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.5)' }}>
            <div style={{ width: '60px', height: '60px', borderRadius: '50%', background: 'rgba(16, 185, 129, 0.1)', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
              <ShieldCheck size={30} />
            </div>
            <h3 style={{ fontSize: '1.4rem', fontWeight: 900, marginBottom: '0.5rem', color: '#ffffff', textAlign: 'center', fontFamily: '"Plus Jakarta Sans", sans-serif' }}>Vincular Kiosco</h3>
            <p style={{ fontSize: '0.8rem', color: '#a1a1aa', marginBottom: '1.5rem', textAlign: 'center', lineHeight: 1.4, fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              Ingresa tus credenciales de Administrador/Propietario para vincular este dispositivo a una sucursal. La sesión administrativa se cerrará automáticamente tras vincular.
            </p>
            {kioskBannerError && (
              <div style={{ color: '#fbbf24', fontSize: '0.78rem', fontWeight: 700, background: 'rgba(245,158,11,0.12)', padding: '0.75rem', borderRadius: '10px', border: '1px solid rgba(245,158,11,0.3)', textAlign: 'center', marginBottom: '1rem' }}>
                ⚠️ {kioskBannerError}
              </div>
            )}

            <form onSubmit={handleActivateKiosk} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#a1a1aa', display: 'block', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Correo Electrónico</label>
                <input
                  type="email"
                  required
                  placeholder="ejemplo@correo.com"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  style={{
                    width: '100%', height: '48px', background: '#09090b', border: '1px solid #27272a',
                    borderRadius: '12px', padding: '0 1rem', color: 'white', fontSize: '0.9rem', outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#a1a1aa', display: 'block', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contraseña</label>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  style={{
                    width: '100%', height: '48px', background: '#09090b', border: '1px solid #27272a',
                    borderRadius: '12px', padding: '0 1rem', color: 'white', fontSize: '0.9rem', outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#a1a1aa', display: 'block', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Nombre del Dispositivo (opcional)</label>
                <input
                  type="text"
                  placeholder="Ej. Tablet Recepción"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  style={{
                    width: '100%', height: '48px', background: '#09090b', border: '1px solid #27272a',
                    borderRadius: '12px', padding: '0 1rem', color: 'white', fontSize: '0.9rem', outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.7rem', fontWeight: 800, color: '#a1a1aa', display: 'block', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Sucursal del Kiosco</label>
                <select
                  required={salons.length > 0}
                  value={kioskSalonId}
                  onChange={(e) => setKioskSalonId(e.target.value)}
                  style={{
                    width: '100%', height: '48px', background: '#09090b', border: '1px solid #27272a',
                    borderRadius: '12px', padding: '0 1rem', color: 'white', fontSize: '0.9rem', outline: 'none',
                    cursor: 'pointer', boxSizing: 'border-box'
                  }}
                >
                  <option value="" disabled>Selecciona una sucursal...</option>
                  {salons.map(s => (
                    <option key={s.id} value={s.id}>📍 {s.name}</option>
                  ))}
                </select>
              </div>

              {activationError && (
                <div style={{ color: '#ef4444', fontSize: '0.75rem', fontWeight: 700, background: 'rgba(239,68,68,0.1)', padding: '0.75rem', borderRadius: '10px', border: '1px solid rgba(239,68,68,0.2)', textAlign: 'center' }}>
                  ⚠️ {activationError}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%', height: '50px', background: '#10b981', color: '#09090b', border: 'none',
                  borderRadius: '30px', fontWeight: 900, fontSize: '0.95rem', cursor: loading ? 'not-allowed' : 'pointer',
                  boxShadow: '0 8px 20px rgba(16,185,129,0.2)', marginTop: '0.5rem', transition: 'all 0.2s ease'
                }}
              >
                {loading ? '⏳ Validando...' : 'Activar Kiosco'}
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Step 1: Employee Selector */
        step === 1 && !commissionMode && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', maxWidth: '800px', width: '100%', margin: '0 auto' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '1.5rem', color: '#ffffff', textAlign: 'center' }}>
              Selecciona tu Nombre para Iniciar
            </h3>
            
            {filteredEmployees.length === 0 ? (
              <div
                data-testid="kiosk-empty-employees"
                style={{
                  background: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: '18px',
                  padding: '2.5rem 2rem',
                  textAlign: 'center',
                  maxWidth: '520px',
                  margin: '1.5rem auto',
                  color: '#e4e4e7',
                }}
              >
                <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#27272a', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem' }}>
                  <User size={28} color="#a1a1aa" />
                </div>
                <h4 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#ffffff', marginBottom: '0.5rem' }}>
                  No hay colaboradores disponibles en esta sucursal
                </h4>
                <p style={{ fontSize: '0.88rem', color: '#a1a1aa', lineHeight: 1.5, marginBottom: '1.25rem' }}>
                  Para registrar asistencia en este kiosco, agrega al menos un colaborador activo asignado a esta sucursal desde el módulo de Equipo / Personal.
                </p>
                <button
                  type="button"
                  onClick={() => loadBoundKioskState()}
                  style={{
                    padding: '0.65rem 1.25rem',
                    borderRadius: '10px',
                    border: '1px solid #3f3f46',
                    background: '#27272a',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                  }}
                >
                  Actualizar lista
                </button>
              </div>
            ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1.25rem', flex: 1 }}>
              {filteredEmployees.map(emp => (
                <div
                  key={emp.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    padding: '1.5rem 1rem 1rem',
                    background: '#18181b',
                    border: '1px solid #27272a',
                    borderRadius: '16px',
                    transition: 'all 0.2s ease',
                    color: '#ffffff'
                  }}
                >
                  {/* Employee Photo */}
                  <div style={{ width: '64px', height: '64px', borderRadius: '50%', overflow: 'hidden', background: '#27272a', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '0.75rem', border: '2px solid #3f3f46' }}>
                    {emp.profile_photo ? (
                      <img src={emp.profile_photo} alt={emp.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <User size={30} color="#71717a" />
                    )}
                  </div>
                  <span style={{ fontSize: '0.95rem', fontWeight: 800, textAlign: 'center', wordBreak: 'break-word', marginBottom: '0.25rem' }}>
                    {emp.nombre}
                  </span>
                  <span style={{ fontSize: '0.7rem', color: '#71717a', textTransform: 'uppercase', marginBottom: '1rem', fontWeight: 700 }}>
                    {emp.rol || 'Empleado'}
                  </span>

                  {/* Three action buttons: Asistencia + Comisiones + Volante */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.4rem', width: '100%' }}>
                    {/* Asistencia Button */}
                    <button
                      onClick={async () => {
                        setSelectedEmployee(emp);
                        setCommissionMode(false);
                        const empPunches = todayPunches
                          .filter(p => String(p.employee_id) === String(emp.id) && (p.type === 'Check-In' || p.type === 'Check-Out'))
                          .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
                        const lastPunch = empPunches[empPunches.length - 1];
                        
                        let nextType = 'Check-In';
                        if (lastPunch && lastPunch.type === 'Check-In') {
                          nextType = 'Check-Out';
                        }
                        setPunchType(nextType);
                        setPassword('');

                        // Si CompreFace está activo y el colaborador tiene foto de referencia, iniciar ponche biométrico directo;
                        // si NO tiene foto de referencia, continuar a Step 2 (PIN + fotografía de evidencia manual sin verificación facial).
                        if (kioskSessionInfo?.biometricPolicy?.providerConfigured && emp.has_profile_photo) {
                          try {
                            const res = await fetch('/api/kiosk/start-face-punch', {
                              method: 'POST',
                              credentials: 'include',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ employee_id: emp.id }),
                            });
                            const data = await res.json().catch(() => ({}));
                            if (res.status === 401 && data.code === 'KIOSK_DEVICE_UNBOUND') {
                              setKioskActive(false);
                              setKioskSessionInfo(null);
                              setKioskBannerError(data.error || 'Dispositivo revocado.');
                              return;
                            }
                            if (res.ok && data.success && data.punch_token) {
                              setPunchToken(data.punch_token);
                              setStep(3);
                              setMatchingStatus('matching');
                              setStatusMessage('Preparando cámara para reconocimiento facial...');
                              setTimeout(() => {
                                startCamera();
                              }, 100);
                              return;
                            }
                            alert(data.error || 'No se pudo iniciar la verificación facial.');
                          } catch (err) {
                            console.error(err);
                            alert('Error al conectar con el servidor para reconocimiento facial.');
                          }
                          return;
                        }

                        setStep(2);
                      }}
                      style={{
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem',
                        padding: '0.55rem 0.35rem',
                        background: 'rgba(16,185,129,0.12)',
                        border: '1px solid rgba(16,185,129,0.35)',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        color: '#10b981',
                        fontSize: '0.62rem',
                        fontWeight: 800,
                        transition: 'all 0.15s ease',
                        textTransform: 'uppercase'
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(16,185,129,0.25)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'rgba(16,185,129,0.12)'; }}
                    >
                      <Clock size={15} />
                      Asistir
                    </button>

                    {/* Comisiones Button */}
                    <button
                      onClick={() => handleStartCommissionMode(emp, 'commissions')}
                      style={{
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem',
                        padding: '0.55rem 0.35rem',
                        background: 'rgba(139,92,246,0.12)',
                        border: '1px solid rgba(139,92,246,0.35)',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        color: '#a78bfa',
                        fontSize: '0.62rem',
                        fontWeight: 800,
                        transition: 'all 0.15s ease',
                        textTransform: 'uppercase'
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(139,92,246,0.25)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'rgba(139,92,246,0.12)'; }}
                    >
                      <TrendingUp size={15} />
                      Comisión
                    </button>

                    {/* Volante de Pago Button */}
                    <button
                      onClick={() => handleStartCommissionMode(emp, 'slip')}
                      style={{
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.25rem',
                        padding: '0.55rem 0.35rem',
                        background: 'rgba(59,130,246,0.12)',
                        border: '1px solid rgba(59,130,246,0.35)',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        color: '#60a5fa',
                        fontSize: '0.62rem',
                        fontWeight: 800,
                        transition: 'all 0.15s ease',
                        textTransform: 'uppercase'
                      }}
                      onMouseEnter={e => { e.currentTarget.style.background = 'rgba(59,130,246,0.25)'; }}
                      onMouseLeave={e => { e.currentTarget.style.background = 'rgba(59,130,246,0.12)'; }}
                    >
                      <FileText size={15} />
                      Volante
                    </button>
                  </div>
                </div>
              ))}
            </div>
            )}

            {!isKioskOnlyUser && (
              <button
                onClick={() => {
                  setShowDeactivateModal(true);
                }}
                style={{
                  marginTop: '3rem',
                  background: 'transparent',
                  border: 'none',
                  color: '#71717a',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  alignSelf: 'center',
                  fontWeight: 700
                }}
              >
                Cambiar de Sucursal (Configuración de Tablet)
              </button>
            )}
          </div>
        )
      )}

      {/* Step 2: Password/PIN Verification */}
      {step === 2 && selectedEmployee && (
        <div style={{ maxWidth: '400px', width: '100%', margin: 'auto', background: '#18181b', border: '1px solid #27272a', padding: '2.5rem', borderRadius: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.5)' }}>
          <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
            <div style={{ width: '64px', height: '64px', borderRadius: '50%', overflow: 'hidden', background: '#27272a', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem', border: '2px solid #10b981' }}>
              {selectedEmployee.profile_photo ? (
                <img src={selectedEmployee.profile_photo} alt={selectedEmployee.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <User size={30} color="#71717a" />
              )}
            </div>
            <h4 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>{selectedEmployee.nombre}</h4>
            <p style={{ fontSize: '0.8rem', color: '#a1a1aa', margin: '0.25rem 0 0 0' }}>Ingresa tu contraseña de acceso</p>
          </div>

          <form onSubmit={handleVerifyPassword} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <input
              type="password"
              placeholder="Contraseña"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                background: '#09090b',
                border: '1px solid #27272a',
                color: '#ffffff',
                height: '50px',
                borderRadius: '12px',
                padding: '0 1rem',
                fontSize: '1.1rem',
                textAlign: 'center',
                letterSpacing: '3px'
              }}
            />
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                onClick={handleCancelKiosk}
                style={{
                  height: '46px',
                  background: '#27272a',
                  color: '#f8fafc',
                  border: 'none',
                  borderRadius: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Volver
              </button>
              <button
                type="submit"
                style={{
                  height: '46px',
                  background: '#10b981',
                  color: '#09090b',
                  border: 'none',
                  borderRadius: '12px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Ingresar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Step 3: Biometric Check-In/Check-Out Camera */}
      {step === 3 && selectedEmployee && (
        <div style={{ maxWidth: '520px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem', flex: 1, justifyContent: 'center' }}>

          {/* Employee info card — glassmorphism */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: '1rem',
            background: 'rgba(24,24,27,0.8)', backdropFilter: 'blur(12px)',
            padding: '1rem 1.25rem', borderRadius: '20px',
            border: '1px solid rgba(255,255,255,0.07)',
            boxShadow: '0 4px 24px rgba(0,0,0,0.4)'
          }}>
            {/* Avatar */}
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <div style={{
                width: '54px', height: '54px', borderRadius: '50%',
                overflow: 'hidden', background: '#27272a',
                border: `3px solid ${punchType === 'Check-In' ? '#10b981' : '#f59e0b'}`,
                boxShadow: `0 0 16px ${punchType === 'Check-In' ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.4)'}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>
                {selectedEmployee.profile_photo
                  ? <img src={selectedEmployee.profile_photo} alt={selectedEmployee.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : <User size={24} color="#71717a" />}
              </div>
            </div>

            {/* Name + mode */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: '0.65rem', color: '#71717a', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', display: 'block' }}>Empleado Seleccionado</span>
              <span style={{ fontSize: '1rem', fontWeight: 900, color: '#fff', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{selectedEmployee.nombre}</span>
            </div>

            {/* Indicador de secuencia protegida Entrada -> Salida (impide ponches invertidos) */}
            <div
              title="La secuencia de ponche es automática (Entrada → Salida) para evitar registros invertidos"
              style={{
                display: 'flex', gap: '0.35rem',
                background: 'rgba(0,0,0,0.5)', padding: '4px',
                borderRadius: '50px', border: '1px solid rgba(255,255,255,0.12)',
                flexShrink: 0
              }}
            >
              <button
                type="button"
                disabled={punchType !== 'Check-In'}
                style={{
                  background: punchType === 'Check-In' ? '#10b981' : 'transparent',
                  color: punchType === 'Check-In' ? '#ffffff' : '#52525b',
                  border: 'none', borderRadius: '50px',
                  padding: '0.4rem 0.85rem',
                  fontSize: '0.75rem', fontWeight: 900,
                  cursor: punchType === 'Check-In' ? 'default' : 'not-allowed',
                  opacity: punchType === 'Check-In' ? 1 : 0.45,
                  transition: 'all 0.15s ease'
                }}
              >
                ✅ Entrada
              </button>
              <button
                type="button"
                disabled={punchType !== 'Check-Out'}
                style={{
                  background: punchType === 'Check-Out' ? '#f59e0b' : 'transparent',
                  color: punchType === 'Check-Out' ? '#ffffff' : '#52525b',
                  border: 'none', borderRadius: '50px',
                  padding: '0.4rem 0.85rem',
                  fontSize: '0.75rem', fontWeight: 900,
                  cursor: punchType === 'Check-Out' ? 'default' : 'not-allowed',
                  opacity: punchType === 'Check-Out' ? 1 : 0.45,
                  transition: 'all 0.15s ease'
                }}
              >
                🚪 Salida
              </button>
            </div>
          </div>

          {/* Camera frame */}
          <div style={{
            position: 'relative', width: '100%', aspectRatio: '4/3',
            background: '#0c0c0e', borderRadius: '28px', overflow: 'hidden',
            boxShadow: '0 32px 64px -12px rgba(0,0,0,0.7)',
            border: `2px solid ${matchingStatus === 'matched' ? 'rgba(16,185,129,0.5)' : (matchingStatus === 'mismatched' || matchingStatus === 'error') ? 'rgba(239,68,68,0.4)' : 'rgba(255,255,255,0.07)'}`,
            transition: 'border-color 0.4s ease'
          }}>
            <video ref={videoRef} width="640" height="480" autoPlay muted playsInline onPlay={handleVideoPlay}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            <canvas ref={canvasRef} width="640" height="480"
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />

            {/* Error Overlay con mensaje real y botón Reintentar */}
            {matchingStatus === 'error' && (
              <div style={{
                position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                background: 'rgba(9, 9, 11, 0.88)',
                backdropFilter: 'blur(8px)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                padding: '2rem', textAlign: 'center', zIndex: 15
              }}>
                <ShieldAlert size={48} color="#ef4444" style={{ marginBottom: '0.85rem' }} />
                <h4 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#ffffff', margin: '0 0 0.5rem 0' }}>
                  Verificación No Completada
                </h4>
                <p style={{ fontSize: '0.85rem', color: '#fca5a5', maxWidth: '360px', margin: '0 0 1.25rem 0', lineHeight: 1.5, fontWeight: 600 }}>
                  {statusMessage || 'No se pudo completar la verificación facial. Intenta nuevamente.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMatchingStatus('matching');
                    setStatusMessage('Reintentando verificación...');
                    handlePunch();
                  }}
                  disabled={loading}
                  style={{
                    padding: '0.65rem 1.4rem',
                    borderRadius: '999px',
                    border: '1px solid rgba(59,130,246,0.5)',
                    background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
                    color: '#ffffff',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    cursor: loading ? 'not-allowed' : 'pointer',
                  }}
                >
                  Reintentar
                </button>
              </div>
            )}

            {/* Corner bracket overlay — visual scan frame */}
            {['tl','tr','bl','br'].map(pos => {
              const isTop = pos.startsWith('t');
              const isLeft = pos.endsWith('l');
              return (
                <div key={pos} style={{
                  position: 'absolute',
                  top: isTop ? '12%' : 'auto', bottom: !isTop ? '12%' : 'auto',
                  left: isLeft ? '20%' : 'auto', right: !isLeft ? '20%' : 'auto',
                  width: '36px', height: '36px',
                  borderTop: isTop ? `3px solid ${matchingStatus === 'matched' ? '#10b981' : (matchingStatus === 'mismatched' || matchingStatus === 'error') ? '#ef4444' : '#3b82f6'}` : 'none',
                  borderBottom: !isTop ? `3px solid ${matchingStatus === 'matched' ? '#10b981' : (matchingStatus === 'mismatched' || matchingStatus === 'error') ? '#ef4444' : '#3b82f6'}` : 'none',
                  borderLeft: isLeft ? `3px solid ${matchingStatus === 'matched' ? '#10b981' : (matchingStatus === 'mismatched' || matchingStatus === 'error') ? '#ef4444' : '#3b82f6'}` : 'none',
                  borderRight: !isLeft ? `3px solid ${matchingStatus === 'matched' ? '#10b981' : (matchingStatus === 'mismatched' || matchingStatus === 'error') ? '#ef4444' : '#3b82f6'}` : 'none',
                  borderRadius: isTop && isLeft ? '8px 0 0 0' : isTop && !isLeft ? '0 8px 0 0' : !isTop && isLeft ? '0 0 0 8px' : '0 0 8px 0',
                  opacity: 0.85,
                  transition: 'border-color 0.4s ease',
                  pointerEvents: 'none',
                  zIndex: 10
                }} />
              );
            })}

            {/* Status pill — bottom of camera */}
            <div style={{
              position: 'absolute', bottom: '1rem', left: '50%', transform: 'translateX(-50%)',
              background: 'rgba(9,9,11,0.88)', backdropFilter: 'blur(12px)',
              padding: autoCountdown !== null ? '0.55rem 1.4rem 0.55rem 0.8rem' : '0.6rem 1.2rem',
              borderRadius: '50px',
              border: `1px solid ${matchingStatus === 'matched' ? 'rgba(16,185,129,0.45)' : (matchingStatus === 'mismatched' || matchingStatus === 'error') ? 'rgba(239,68,68,0.35)' : 'rgba(59,130,246,0.3)'}`,
              display: 'flex', alignItems: 'center', gap: '0.6rem',
              whiteSpace: 'nowrap', zIndex: 20,
              boxShadow: matchingStatus === 'matched' ? '0 4px 20px rgba(16,185,129,0.2)' : '0 4px 20px rgba(0,0,0,0.4)',
              transition: 'all 0.3s ease'
            }}>
              {/* Countdown bubble or icon */}
              {autoCountdown !== null ? (
                <div style={{
                  width: '28px', height: '28px', borderRadius: '50%',
                  background: 'rgba(16,185,129,0.15)',
                  border: '2px solid #10b981',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '0.85rem', fontWeight: 900, color: '#10b981',
                  animation: 'pulse 1s ease infinite',
                  flexShrink: 0
                }}>
                  {autoCountdown}
                </div>
              ) : matchingStatus === 'matched'
                ? <ShieldCheck size={17} color="#10b981" />
                : (matchingStatus === 'mismatched' || matchingStatus === 'error')
                  ? <ShieldAlert size={17} color="#ef4444" />
                  : <RefreshCw size={15} color="#3b82f6" style={{ animation: 'spin 1.5s linear infinite' }} />}
              <span style={{
                fontSize: '0.78rem', fontWeight: 700,
                color: autoCountdown !== null ? '#10b981' : matchingStatus === 'matched' ? '#10b981' : (matchingStatus === 'mismatched' || matchingStatus === 'error') ? '#ef4444' : '#93c5fd'
              }}>
                {autoCountdown !== null
                  ? `Registrando en ${autoCountdown}...`
                  : statusMessage}
              </span>
            </div>

            {/* No photo warning — top bar */}
            {!selectedEmployee.has_profile_photo && (
              <div style={{ position: 'absolute', top: '1rem', left: '1rem', right: '1rem', background: 'rgba(120,53,15,0.9)', backdropFilter: 'blur(8px)', border: '1px solid #d97706', padding: '0.6rem 0.9rem', borderRadius: '12px', color: '#fef3c7', fontSize: '0.72rem', fontWeight: 600, textAlign: 'center', zIndex: 20 }}>
                ⚠️ Sin foto de referencia — el ponche se registrará con PIN y fotografía de evidencia (sin verificación facial).
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.25rem' }}>
            <button
              onClick={handleCancelKiosk}
              style={{
                flex: '0 0 auto',
                height: '54px',
                padding: '0 1.5rem',
                background: 'rgba(39,39,42,0.7)',
                color: '#a1a1aa',
                border: '1px solid #3f3f46',
                borderRadius: '50px',
                fontWeight: 700,
                fontSize: '0.9rem',
                cursor: 'pointer',
                backdropFilter: 'blur(8px)',
                transition: 'all 0.15s ease',
                fontFamily: '"Plus Jakarta Sans", sans-serif'
              }}
            >
              Cancelar
            </button>
            <button
              onClick={handlePunch}
              disabled={loading}
              style={{
                flex: 1,
                height: '54px',
                background: punchType === 'Check-In'
                  ? 'linear-gradient(135deg, #10b981, #059669)'
                  : 'linear-gradient(135deg, #f59e0b, #d97706)',
                color: '#09090b',
                border: 'none',
                borderRadius: '50px',
                fontWeight: 900,
                fontSize: '1rem',
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.6 : 1,
                boxShadow: punchType === 'Check-In' ? '0 8px 24px rgba(16,185,129,0.35)' : '0 8px 24px rgba(245,158,11,0.35)',
                transition: 'all 0.3s ease',
                fontFamily: '"Plus Jakarta Sans", sans-serif',
                letterSpacing: '-0.01em'
              }}
            >
              {loading ? '⏳ Procesando...' : `Confirmar ${punchType === 'Check-In' ? 'Entrada' : 'Salida'}`}
            </button>
          </div>

          {/* Botón de omitir eliminado para producción */}
        </div>
      )}

      {/* Step 4: Success Feedback Screen */}
      {step === 4 && selectedEmployee && (
        <div style={{ maxWidth: '420px', width: '100%', margin: 'auto', background: '#18181b', border: '1px solid #27272a', padding: '3.5rem 2rem', borderRadius: '32px', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{
            width: '80px', height: '80px', borderRadius: '50%',
            background: 'rgba(16, 185, 129, 0.1)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: '1.5rem', color: '#10b981',
            boxShadow: '0 0 30px rgba(16, 185, 129, 0.15)',
            animation: 'scaleIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards'
          }}>
            <CheckCircle size={44} />
          </div>
          
          <h3 style={{ fontSize: '1.6rem', fontWeight: 900, marginBottom: '0.75rem', color: '#ffffff', letterSpacing: '-0.02em' }}>
            ¡Registro Exitoso!
          </h3>
          <p style={{ fontSize: '0.92rem', color: '#a1a1aa', margin: '0 0 2.5rem 0', lineHeight: 1.5 }}>
            Hola <strong style={{ color: '#ffffff' }}>{selectedEmployee.nombre}</strong>, tu registro de 
            <strong style={{ color: punchType === 'Check-In' ? '#10b981' : '#f59e0b' }}> {punchType === 'Check-In' ? 'Entrada' : 'Salida'}</strong> fue completado correctamente.
          </p>

          <button
            onClick={handleCancelKiosk}
            style={{
              width: '100%',
              height: '52px',
              background: '#09090b',
              color: '#ffffff',
              border: '1px solid #27272a',
              borderRadius: '50px',
              fontWeight: 800,
              fontSize: '0.9rem',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              fontFamily: '"Plus Jakarta Sans", sans-serif'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = '#10b981';
              e.currentTarget.style.background = '#18181b';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = '#27272a';
              e.currentTarget.style.background = '#09090b';
            }}
          >
            Volver al Inicio
          </button>

          <span style={{ fontSize: '0.75rem', color: '#71717a', marginTop: '1.25rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', display: 'inline-block', animation: 'blink 1.2s infinite' }} />
            Redireccionando automáticamente en unos segundos...
          </span>
        </div>
      )}
      
      {/* Step 5: Commission Viewer — PIN verification + display */}
      {commissionMode && selectedEmployee && step !== 5 && (
        <div style={{ maxWidth: '460px', width: '100%', margin: 'auto', background: '#18181b', border: '1px solid #27272a', padding: '2.5rem 2rem', borderRadius: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.5)' }}>
          <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
            <div style={{ width: '64px', height: '64px', borderRadius: '50%', overflow: 'hidden', background: '#27272a', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem', border: '2px solid #8b5cf6' }}>
              {selectedEmployee.profile_photo
                ? <img src={selectedEmployee.profile_photo} alt={selectedEmployee.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : <User size={30} color="#71717a" />}
            </div>
            <h4 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0, color: '#ffffff' }}>{selectedEmployee.nombre}</h4>
            <p style={{ fontSize: '0.8rem', color: '#a1a1aa', margin: '0.35rem 0 0 0' }}>
              {kioskViewTab === 'slip' ? 'Consulta de Volante de Pago' : 'Consulta de Comisiones'}
            </p>
          </div>

          {commissionPinSent || directPinMode ? (
            <div>
              {commissionPinSent ? (
                <div style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.25)', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.25rem', fontSize: '0.78rem', color: '#6ee7b7', textAlign: 'center' }}>
                  ✅ PIN enviado a tu correo{commissionMaskedEmail ? ` (${commissionMaskedEmail})` : ''}. Revisa tu bandeja de entrada.
                </div>
              ) : (
                <div style={{ background: 'rgba(139,92,246,0.1)', border: '1px solid rgba(139,92,246,0.25)', padding: '0.75rem 1rem', borderRadius: '10px', marginBottom: '1.25rem', fontSize: '0.78rem', color: '#c4b5fd', textAlign: 'center' }}>
                  🔑 Ingresa el PIN de acceso o clave de supervisión (2026).
                </div>
              )}

              <p style={{ fontSize: '0.7rem', fontWeight: 800, color: '#a1a1aa', textTransform: 'uppercase', marginBottom: '0.75rem' }}>
                Ingresa tu PIN:
              </p>
              <input
                type="password"
                maxLength={6}
                placeholder="• • • •"
                autoFocus
                value={commissionPin}
                onChange={e => setCommissionPin(e.target.value.replace(/\D/g, ''))}
                style={{ width: '100%', height: '54px', background: '#09090b', border: '1px solid #3f3f46', borderRadius: '12px', color: 'white', fontSize: '1.5rem', fontWeight: 800, textAlign: 'center', letterSpacing: '0.4em', outline: 'none', boxSizing: 'border-box' }}
              />
              {commissionPinError && <p style={{ color: '#ef4444', fontSize: '0.78rem', marginTop: '0.5rem' }}>⚠️ {commissionPinError}</p>}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr', gap: '0.75rem', marginTop: '1.25rem' }}>
                <button
                  onClick={handleCancelKiosk}
                  style={{ height: '46px', background: '#27272a', color: '#a1a1aa', border: 'none', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Cancelar
                </button>
                <button
                  onClick={handleVerifyCommissionPin}
                  disabled={commissionPinVerifying || commissionPin.length < 4}
                  style={{ height: '46px', background: kioskViewTab === 'slip' ? '#3b82f6' : '#8b5cf6', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 800, cursor: commissionPin.length < 4 ? 'not-allowed' : 'pointer', opacity: commissionPin.length < 4 ? 0.5 : 1 }}
                >
                  {commissionPinVerifying ? '⏳ Verificando...' : (kioskViewTab === 'slip' ? 'Ver Mi Volante' : 'Ver Mis Comisiones')}
                </button>
              </div>

              <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'center' }}>
                {commissionPinSent && (
                  <button
                    onClick={() => handleSendCommissionPin()}
                    disabled={commissionPinSending}
                    style={{ background: 'none', border: 'none', color: '#a78bfa', fontSize: '0.75rem', cursor: 'pointer', textDecoration: 'underline' }}
                  >
                    {commissionPinSending ? 'Reenviando...' : 'Reenviar PIN al correo'}
                  </button>
                )}
                {!directPinMode ? (
                  <button
                    onClick={() => { setDirectPinMode(true); setCommissionPinError(''); }}
                    style={{ background: 'none', border: 'none', color: '#71717a', fontSize: '0.72rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Key size={13} /> Usar PIN de Supervisión
                  </button>
                ) : (
                  <button
                    onClick={() => { setDirectPinMode(false); setCommissionPinError(''); }}
                    style={{ background: 'none', border: 'none', color: '#71717a', fontSize: '0.72rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Mail size={13} /> Volver a opción de correo
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div>
              {(selectedEmployee.has_email || selectedEmployee.masked_email || (selectedEmployee.email && selectedEmployee.email.includes('@'))) ? (
                /* Employee has an email registered */
                <div style={{ textAlign: 'center' }}>
                  <div style={{ background: 'rgba(139,92,246,0.1)', border: '1px solid rgba(139,92,246,0.3)', padding: '1.25rem', borderRadius: '14px', marginBottom: '1.25rem' }}>
                    <Mail size={28} color="#a78bfa" style={{ margin: '0 auto 0.75rem', display: 'block' }} />
                    <p style={{ fontSize: '0.85rem', color: '#d4d4d8', lineHeight: 1.5, margin: 0 }}>
                      Se enviará un PIN de 6 dígitos a tu correo registrado:
                    </p>
                    <p style={{ fontSize: '0.9rem', color: '#ffffff', fontWeight: 800, margin: '0.5rem 0 0' }}>
                      {selectedEmployee.masked_email || String(selectedEmployee.email || '').replace(/^(.{1,2}).*(@.+)$/, '$1***$2')}
                    </p>
                  </div>

                  {commissionPinError && <p style={{ color: '#ef4444', fontSize: '0.78rem', marginBottom: '0.75rem' }}>⚠️ {commissionPinError}</p>}

                  <button
                    onClick={() => handleSendCommissionPin()}
                    disabled={commissionPinSending}
                    style={{ width: '100%', height: '50px', background: '#8b5cf6', color: 'white', border: 'none', borderRadius: '14px', fontWeight: 900, fontSize: '0.95rem', cursor: commissionPinSending ? 'not-allowed' : 'pointer', opacity: commissionPinSending ? 0.7 : 1 }}
                  >
                    {commissionPinSending ? '⏳ Enviando PIN...' : '📧 Enviar PIN a mi Correo'}
                  </button>
                </div>
              ) : (
                /* Employee DOES NOT have an email registered — do not allow manual email entry */
                <div>
                  <div style={{ background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.3)', padding: '1.15rem', borderRadius: '14px', marginBottom: '1rem', textAlign: 'center' }}>
                    <p style={{ fontSize: '0.84rem', color: '#fde047', fontWeight: 700, margin: 0 }}>
                      ⚠️ No tienes un correo registrado en tu ficha.
                    </p>
                    <p style={{ fontSize: '0.76rem', color: '#a1a1aa', margin: '0.45rem 0 0', lineHeight: 1.45 }}>
                      Solicita a Administración que registre tu correo en Recursos Humanos para recibir el PIN, o ingresa con tu PIN de acceso abajo.
                    </p>
                  </div>

                  {commissionPinError && <p style={{ color: '#ef4444', fontSize: '0.78rem', marginBottom: '0.75rem' }}>⚠️ {commissionPinError}</p>}
                </div>
              )}

              {/* Direct PIN / Supervisor bypass option */}
              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid #27272a', textAlign: 'center' }}>
                <button
                  onClick={() => { setDirectPinMode(true); setCommissionPinError(''); }}
                  style={{ width: '100%', height: '44px', background: '#27272a', color: '#f4f4f5', border: '1px solid #3f3f46', borderRadius: '12px', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                >
                  <Key size={15} color="#fbbf24" /> Ingresar con PIN de Acceso o Supervisión (2026)
                </button>

                <button
                  onClick={handleCancelKiosk}
                  style={{ background: 'none', border: 'none', color: '#71717a', fontSize: '0.78rem', cursor: 'pointer', marginTop: '0.75rem' }}
                >
                  Cancelar y Volver
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 5: Commission & Payslip Results */}
      {step === 5 && selectedEmployee && (
        <div style={{ maxWidth: '680px', width: '100%', margin: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Header with 10-minute safety countdown */}
          <div style={{ background: '#18181b', border: '1px solid #3f3f46', padding: '1.25rem 1.5rem', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <div style={{ width: '52px', height: '52px', borderRadius: '50%', overflow: 'hidden', background: '#27272a', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #8b5cf6', flexShrink: 0 }}>
              {selectedEmployee.profile_photo
                ? <img src={selectedEmployee.profile_photo} alt={selectedEmployee.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : <User size={24} color="#71717a" />}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <p style={{ fontSize: '0.65rem', color: kioskViewTab === 'slip' ? '#60a5fa' : '#a78bfa', fontWeight: 800, textTransform: 'uppercase', margin: 0 }}>
                  {kioskViewTab === 'slip' ? 'Volante Oficial de Pago' : 'Consulta de Comisiones'}
                </p>
                <span style={{ 
                  background: commissionRemainingSeconds < 60 ? 'rgba(239,68,68,0.2)' : 'rgba(139,92,246,0.15)', 
                  color: commissionRemainingSeconds < 60 ? '#f87171' : '#c4b5fd', 
                  fontSize: '0.65rem', 
                  fontWeight: 800, 
                  padding: '2px 8px', 
                  borderRadius: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}>
                  <Clock size={11} />
                  Cierre auto en: {Math.floor(commissionRemainingSeconds / 60)}:{(commissionRemainingSeconds % 60).toString().padStart(2, '0')}
                </span>
              </div>
              <h4 style={{ fontSize: '1.15rem', fontWeight: 900, color: '#ffffff', margin: '0.2rem 0 0 0' }}>{selectedEmployee.nombre}</h4>
            </div>
            <div style={{ background: kioskViewTab === 'slip' ? 'rgba(59,130,246,0.15)' : 'rgba(139,92,246,0.15)', padding: '0.6rem', borderRadius: '12px' }}>
              {kioskViewTab === 'slip' ? <FileText size={22} color="#60a5fa" /> : <TrendingUp size={22} color="#a78bfa" />}
            </div>
          </div>

          {/* Segmented Switcher: [ Mis Comisiones ] | [ Mi Volante de Pago ] */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', background: '#18181b', padding: '6px', borderRadius: '14px', border: '1px solid #27272a' }}>
            <button
              type="button"
              onClick={() => setKioskViewTab('commissions')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem',
                padding: '0.7rem',
                borderRadius: '10px',
                border: 'none',
                background: kioskViewTab === 'commissions' ? '#8b5cf6' : 'transparent',
                color: kioskViewTab === 'commissions' ? '#ffffff' : '#a1a1aa',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              <TrendingUp size={16} /> Mis Comisiones
            </button>
            <button
              type="button"
              onClick={() => setKioskViewTab('slip')}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem',
                padding: '0.7rem',
                borderRadius: '10px',
                border: 'none',
                background: kioskViewTab === 'slip' ? '#3b82f6' : 'transparent',
                color: kioskViewTab === 'slip' ? '#ffffff' : '#a1a1aa',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              <FileText size={16} /> Mi Volante de Pago
            </button>
          </div>

          {/* Quincenas Tabs (Selector de Cortes) */}
          <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#a1a1aa', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Calendar size={13} color="#a78bfa" /> Seleccionar Período de Corte (Quincena)
              </span>
              <span style={{ fontSize: '0.68rem', color: '#71717a', fontWeight: 600 }}>
                Histórico (2 meses)
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '0.5rem' }}>
              {quincenaPeriods.map((period) => {
                const isSelected = period.key === selectedQuincenaKey;
                return (
                  <button
                    key={period.key}
                    type="button"
                    onClick={() => handleSelectQuincena(period.key)}
                    style={{
                      padding: '0.65rem 0.5rem',
                      background: isSelected ? (kioskViewTab === 'slip' ? '#3b82f6' : '#8b5cf6') : '#27272a',
                      color: isSelected ? '#ffffff' : '#d4d4d8',
                      border: isSelected ? (kioskViewTab === 'slip' ? '1px solid #60a5fa' : '1px solid #a78bfa') : '1px solid #3f3f46',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      fontSize: '0.75rem',
                      fontWeight: isSelected ? 800 : 600,
                      textAlign: 'center',
                      transition: 'all 0.15s ease',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '3px'
                    }}
                  >
                    <span style={{ fontWeight: 800 }}>{period.monthName}</span>
                    <span style={{ fontSize: '0.7rem', opacity: isSelected ? 1 : 0.85 }}>
                      {period.key.endsWith('Q1') ? '1 al 15' : '16 a Fin'}
                    </span>
                    {period.isCurrent ? (
                      <span style={{ fontSize: '0.6rem', background: isSelected ? '#ffffff' : 'rgba(16,185,129,0.2)', color: isSelected ? (kioskViewTab === 'slip' ? '#1d4ed8' : '#7c3aed') : '#34d399', fontWeight: 900, padding: '1px 6px', borderRadius: '8px', marginTop: '2px' }}>
                        En curso
                      </span>
                    ) : period.isFuture ? (
                      <span style={{ fontSize: '0.6rem', background: 'rgba(255,255,255,0.08)', color: '#a1a1aa', fontWeight: 700, padding: '1px 6px', borderRadius: '8px', marginTop: '2px' }}>
                        Próxima
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.6rem', background: 'rgba(255,255,255,0.05)', color: '#71717a', fontWeight: 600, padding: '1px 6px', borderRadius: '8px', marginTop: '2px' }}>
                        Cerrada
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* TAB 1: COMMISSIONS VIEW */}
          {kioskViewTab === 'commissions' && (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '20px', overflow: 'hidden' }}>
              {commissionLoading ? (
                <div style={{ padding: '3rem', textAlign: 'center' }}>
                  <RefreshCw size={24} color="#8b5cf6" style={{ animation: 'spin 1.5s linear infinite', margin: '0 auto 0.75rem', display: 'block' }} />
                  <p style={{ color: '#71717a', fontSize: '0.85rem' }}>Cargando comisiones del período...</p>
                </div>
              ) : employeeCommissions.length === 0 ? (
                <div style={{ padding: '3rem', textAlign: 'center' }}>
                  <DollarSign size={36} color="#3f3f46" style={{ margin: '0 auto 1rem', display: 'block' }} />
                  <p style={{ color: '#71717a', fontSize: '0.9rem', fontWeight: 700 }}>No hay comisiones registradas</p>
                  <p style={{ color: '#52525b', fontSize: '0.78rem', marginTop: '0.25rem' }}>en este período de corte seleccionado.</p>
                </div>
              ) : (
                <>
                  {/* Total summary */}
                  <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid #27272a', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(139,92,246,0.06)' }}>
                    <div>
                      <span style={{ fontSize: '0.72rem', color: '#a1a1aa', fontWeight: 800, textTransform: 'uppercase' }}>Total Acumulado en el Corte</span>
                      <p style={{ fontSize: '0.68rem', color: '#71717a', margin: '2px 0 0' }}>{employeeCommissions.length} servicio(s) comisionado(s)</p>
                    </div>
                    <span style={{ fontSize: '1.4rem', fontWeight: 900, color: '#a78bfa' }}>
                      RD$ {employeeCommissions.reduce((sum, c) => sum + (Number(c.monto_comision || c.amount || c.commission_amount || 0)), 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  {/* Commission rows */}
                  <div style={{ maxHeight: '380px', overflowY: 'auto' }}>
                    {employeeCommissions.map((comm, idx) => (
                      <div key={idx} style={{ padding: '0.85rem 1.5rem', borderBottom: idx < employeeCommissions.length - 1 ? '1px solid #27272a' : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <p style={{ fontSize: '0.85rem', fontWeight: 700, color: '#ffffff', margin: 0 }}>
                            {comm.service_name || comm.servicio || comm.description || 'Servicio'}
                          </p>
                          <p style={{ fontSize: '0.7rem', color: '#71717a', margin: '0.15rem 0 0' }}>
                            {comm.client_name || comm.cliente || comm.ticket_number || ''} • {(comm.created_at || comm.date) ? new Date(comm.created_at || comm.date).toLocaleDateString('es-DO') : ''}
                          </p>
                        </div>
                        <span style={{ fontSize: '0.95rem', fontWeight: 900, color: '#4ade80' }}>
                          +RD$ {Number(comm.monto_comision || comm.amount || comm.commission_amount || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: PAYSLIP VIEW (VOLANTE DE PAGO) */}
          {kioskViewTab === 'slip' && (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '20px', overflow: 'hidden' }}>
              {slipLoading ? (
                <div style={{ padding: '3.5rem', textAlign: 'center' }}>
                  <RefreshCw size={26} color="#3b82f6" style={{ animation: 'spin 1.5s linear infinite', margin: '0 auto 0.75rem', display: 'block' }} />
                  <p style={{ color: '#71717a', fontSize: '0.85rem' }}>Calculando volante de pago de la quincena...</p>
                </div>
              ) : !employeeSlip || !employeeSlip.item ? (
                <div style={{ padding: '3rem', textAlign: 'center' }}>
                  <FileText size={36} color="#3f3f46" style={{ margin: '0 auto 1rem', display: 'block' }} />
                  <p style={{ color: '#71717a', fontSize: '0.9rem', fontWeight: 700 }}>No hay cálculo de nómina disponible</p>
                  <p style={{ color: '#52525b', fontSize: '0.78rem', marginTop: '0.25rem' }}>{slipError || 'Este período aún no cuenta con registros de nómina calculados.'}</p>
                </div>
              ) : (
                <div style={{ padding: '1.25rem' }}>
                  {/* Status Banner & Action */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{
                        padding: '3px 9px',
                        borderRadius: '20px',
                        fontSize: '0.68rem',
                        fontWeight: 900,
                        background: employeeSlip.isDraft ? 'rgba(234,179,8,0.15)' : 'rgba(16,185,129,0.15)',
                        color: employeeSlip.isDraft ? '#facc15' : '#4ade80',
                        border: employeeSlip.isDraft ? '1px solid rgba(234,179,8,0.3)' : '1px solid rgba(16,185,129,0.3)'
                      }}>
                        {employeeSlip.isDraft ? '● EN CURSO (BORRADOR EN VIVO)' : '✓ NÓMINA APROBADA'}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: '#71717a' }}>
                        {employeeSlip.period?.period_name}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={handlePrintKioskSlip}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '0.45rem 0.85rem',
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '10px',
                        fontSize: '0.75rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <Printer size={13} /> Imprimir Volante
                    </button>
                  </div>

                  {/* Net Pay Highlight Card */}
                  <div style={{
                    background: 'linear-gradient(135deg, rgba(30,58,138,0.4) 0%, rgba(15,23,42,0.6) 100%)',
                    border: '1px solid rgba(59,130,246,0.35)',
                    borderRadius: '16px',
                    padding: '1.25rem 1.5rem',
                    textAlign: 'center',
                    marginBottom: '1.25rem'
                  }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                      Monto Neto a Recibir
                    </span>
                    <div style={{ fontSize: '2.1rem', fontWeight: 900, color: '#ffffff', marginTop: '0.2rem', fontFamily: 'monospace' }}>
                      RD$ {Number(employeeSlip.item.neto_pagar || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '1.5rem', marginTop: '0.5rem', fontSize: '0.75rem', color: '#cbd5e1' }}>
                      <span>Ingresos: <strong style={{ color: '#4ade80' }}>RD$ {Number(employeeSlip.item.total_ingresos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></span>
                      <span>•</span>
                      <span>Descuentos: <strong style={{ color: '#f87171' }}>RD$ {Number(employeeSlip.item.total_descuentos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></span>
                    </div>
                  </div>

                  {/* Dual Grid Breakdown */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
                    {/* Ingresos Box */}
                    <div style={{ background: '#09090b', border: '1px solid #27272a', borderRadius: '14px', padding: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#4ade80', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', justifyContent: 'space-between' }}>
                        <span>(+) Ingresos</span>
                        <span>Monto</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.8rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>Salario Fijo Quincenal</span>
                          <strong>RD$ {Number(employeeSlip.item.salario_fijo || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>Comisiones Servicios</span>
                          <strong>RD$ {Number(employeeSlip.item.comisiones || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>Horas Extras</span>
                          <strong>RD$ {Number(employeeSlip.item.horas_extras || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>Día de Descanso Laborado</span>
                          <strong style={{ color: '#38bdf8' }}>RD$ {Number(employeeSlip.item.descanso || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>Feriados Trabajados</span>
                          <strong>RD$ {Number(employeeSlip.item.feriados || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>Otros Ingresos / Bonos</span>
                          <strong>RD$ {Number(employeeSlip.item.otros_ingresos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #27272a', paddingTop: '0.5rem', marginTop: '0.2rem', color: '#4ade80', fontWeight: 800 }}>
                          <span>Total Ingresos</span>
                          <span>RD$ {Number(employeeSlip.item.total_ingresos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </div>

                    {/* Descuentos Box con Desglose Interactivo (Punto 6) */}
                    <div style={{ background: '#09090b', border: '1px solid #27272a', borderRadius: '14px', padding: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#f87171', textTransform: 'uppercase', marginBottom: '0.75rem', display: 'flex', justifyContent: 'space-between' }}>
                        <span>(-) Descuentos (Toca para ver desglose)</span>
                        <span>Monto</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.8rem' }}>
                        
                        {/* 1. TSS */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>TSS Ley (5.91%)</span>
                          <strong>RD$ {Number(employeeSlip.item.tss || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>

                        {/* 2. Servicios de Empresa */}
                        <div>
                          <div 
                            onClick={() => setExpandedDiscountConcept(expandedDiscountConcept === 'servicios' ? null : 'servicios')}
                            style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8', cursor: 'pointer', padding: '0.25rem 0', userSelect: 'none' }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: Number(employeeSlip.item.servicios || 0) > 0 ? '#60a5fa' : '#d4d4d8' }}>
                              <span>Servicios / Consumos de Empresa</span>
                              {Number(employeeSlip.item.servicios || 0) > 0 && (
                                <span style={{ fontSize: '0.7rem' }}>{expandedDiscountConcept === 'servicios' ? '▲' : '▼'}</span>
                              )}
                            </span>
                            <strong>RD$ {Number(employeeSlip.item.servicios || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          {expandedDiscountConcept === 'servicios' && (
                            <div style={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: '8px', padding: '0.6rem', marginTop: '0.3rem', fontSize: '0.74rem' }}>
                              <div style={{ fontWeight: 800, color: '#93c5fd', marginBottom: '0.4rem', borderBottom: '1px solid #27272a', paddingBottom: '0.25rem' }}>
                                Desglose de Consumos y Servicios:
                              </div>
                              {employeeSlip.item.detalles_json?.desglose_descuentos?.servicios?.items?.length > 0 ? (
                                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                                  <thead>
                                    <tr style={{ color: '#a1a1aa', borderBottom: '1px solid #27272a' }}>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Fecha</th>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Servicio / Producto</th>
                                      <th style={{ padding: '0.2rem 0.3rem', textAlign: 'right' }}>Monto</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {employeeSlip.item.detalles_json.desglose_descuentos.servicios.items.map((s, sIdx) => (
                                      <tr key={sIdx} style={{ borderBottom: '1px solid #27272a' }}>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#e4e4e7' }}>{s.fecha}</td>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#cbd5e1' }}>{s.servicio_producto}</td>
                                        <td style={{ padding: '0.25rem 0.3rem', textAlign: 'right', fontWeight: 700, color: '#f87171' }}>
                                          RD$ {Number(s.monto || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                  <tfoot>
                                    <tr style={{ fontWeight: 800, color: '#f87171' }}>
                                      <td colSpan="2" style={{ padding: '0.4rem 0.3rem' }}>Total Servicios</td>
                                      <td style={{ padding: '0.4rem 0.3rem', textAlign: 'right' }}>
                                        RD$ {Number(employeeSlip.item.servicios || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              ) : (
                                <div style={{ color: '#a1a1aa' }}>No hay consumos ni servicios registrados en el período.</div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* 3. Préstamos / Anticipos */}
                        <div>
                          <div 
                            onClick={() => setExpandedDiscountConcept(expandedDiscountConcept === 'prestamos' ? null : 'prestamos')}
                            style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8', cursor: 'pointer', padding: '0.25rem 0', userSelect: 'none' }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: Number(employeeSlip.item.prestamos || 0) > 0 ? '#60a5fa' : '#d4d4d8' }}>
                              <span>Préstamos / Anticipos</span>
                              {Number(employeeSlip.item.prestamos || 0) > 0 && (
                                <span style={{ fontSize: '0.7rem' }}>{expandedDiscountConcept === 'prestamos' ? '▲' : '▼'}</span>
                              )}
                            </span>
                            <strong>RD$ {Number(employeeSlip.item.prestamos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          {expandedDiscountConcept === 'prestamos' && (
                            <div style={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: '8px', padding: '0.6rem', marginTop: '0.3rem', fontSize: '0.74rem' }}>
                              <div style={{ fontWeight: 800, color: '#93c5fd', marginBottom: '0.4rem', borderBottom: '1px solid #27272a', paddingBottom: '0.25rem' }}>
                                Desglose de Préstamos y Adelantos:
                              </div>
                              {employeeSlip.item.detalles_json?.desglose_descuentos?.prestamos?.items?.length > 0 ? (
                                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                                  <thead>
                                    <tr style={{ color: '#a1a1aa', borderBottom: '1px solid #27272a' }}>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Concepto</th>
                                      <th style={{ padding: '0.2rem 0.3rem', textAlign: 'right' }}>Cuota desc.</th>
                                      <th style={{ padding: '0.2rem 0.3rem', textAlign: 'right' }}>Saldo pend.</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {employeeSlip.item.detalles_json.desglose_descuentos.prestamos.items.map((p, pIdx) => (
                                      <tr key={pIdx} style={{ borderBottom: '1px solid #27272a' }}>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#e4e4e7' }}>
                                          <div>{p.concepto}</div>
                                          <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{p.fecha}</div>
                                        </td>
                                        <td style={{ padding: '0.25rem 0.3rem', textAlign: 'right', fontWeight: 700, color: '#f87171' }}>
                                          RD$ {Number(p.cuota_descontada || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                        </td>
                                        <td style={{ padding: '0.25rem 0.3rem', textAlign: 'right', color: '#fbbf24', fontWeight: 650 }}>
                                          RD$ {Number(p.saldo_pendiente || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                  <tfoot>
                                    <tr style={{ fontWeight: 800, color: '#f87171' }}>
                                      <td style={{ padding: '0.4rem 0.3rem' }}>Total Cuotas</td>
                                      <td style={{ padding: '0.4rem 0.3rem', textAlign: 'right' }}>
                                        RD$ {Number(employeeSlip.item.prestamos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                      </td>
                                      <td></td>
                                    </tr>
                                  </tfoot>
                                </table>
                              ) : (
                                <div style={{ color: '#a1a1aa' }}>No hay préstamos ni anticipos en el período.</div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* 4. Ausencias */}
                        <div>
                          <div 
                            onClick={() => setExpandedDiscountConcept(expandedDiscountConcept === 'ausencias' ? null : 'ausencias')}
                            style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8', cursor: 'pointer', padding: '0.25rem 0', userSelect: 'none' }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: Number(employeeSlip.item.ausencias || 0) > 0 ? '#60a5fa' : '#d4d4d8' }}>
                              <span>Ausencias</span>
                              {Number(employeeSlip.item.ausencias || 0) > 0 && (
                                <span style={{ fontSize: '0.7rem' }}>{expandedDiscountConcept === 'ausencias' ? '▲' : '▼'}</span>
                              )}
                            </span>
                            <strong>RD$ {Number(employeeSlip.item.ausencias || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          {expandedDiscountConcept === 'ausencias' && (
                            <div style={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: '8px', padding: '0.6rem', marginTop: '0.3rem', fontSize: '0.74rem' }}>
                              <div style={{ fontWeight: 800, color: '#93c5fd', marginBottom: '0.4rem', borderBottom: '1px solid #27272a', paddingBottom: '0.25rem' }}>
                                Desglose de Ausencias Descontadas:
                              </div>
                              {employeeSlip.item.detalles_json?.desglose_descuentos?.ausencias?.items?.length > 0 ? (
                                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                                  <thead>
                                    <tr style={{ color: '#a1a1aa', borderBottom: '1px solid #27272a' }}>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Fecha</th>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Jornada</th>
                                      <th style={{ padding: '0.2rem 0.3rem', textAlign: 'right' }}>Monto</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {employeeSlip.item.detalles_json.desglose_descuentos.ausencias.items.map((a, aIdx) => (
                                      <tr key={aIdx} style={{ borderBottom: '1px solid #27272a' }}>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#e4e4e7' }}>{a.fecha}</td>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#cbd5e1' }}>{a.tipo || `${a.horas} hrs`}</td>
                                        <td style={{ padding: '0.25rem 0.3rem', textAlign: 'right', fontWeight: 700, color: '#f87171' }}>
                                          RD$ {Number(a.monto || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                  <tfoot>
                                    <tr style={{ fontWeight: 800, color: '#f87171' }}>
                                      <td colSpan="2" style={{ padding: '0.4rem 0.3rem' }}>Total Ausencias</td>
                                      <td style={{ padding: '0.4rem 0.3rem', textAlign: 'right' }}>
                                        RD$ {Number(employeeSlip.item.ausencias || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              ) : (
                                <div style={{ color: '#a1a1aa' }}>0 ausencias descontadas en el período.</div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* 5. Tardanzas */}
                        <div>
                          <div 
                            onClick={() => setExpandedDiscountConcept(expandedDiscountConcept === 'tardanzas' ? null : 'tardanzas')}
                            style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8', cursor: 'pointer', padding: '0.25rem 0', userSelect: 'none' }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: Number(employeeSlip.item.tardanzas || 0) > 0 ? '#60a5fa' : '#d4d4d8' }}>
                              <span>Tardanzas</span>
                              {Number(employeeSlip.item.tardanzas || 0) > 0 && (
                                <span style={{ fontSize: '0.7rem' }}>{expandedDiscountConcept === 'tardanzas' ? '▲' : '▼'}</span>
                              )}
                            </span>
                            <strong>RD$ {Number(employeeSlip.item.tardanzas || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                          </div>
                          {expandedDiscountConcept === 'tardanzas' && (
                            <div style={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: '8px', padding: '0.6rem', marginTop: '0.3rem', fontSize: '0.74rem' }}>
                              <div style={{ fontWeight: 800, color: '#93c5fd', marginBottom: '0.4rem', borderBottom: '1px solid #27272a', paddingBottom: '0.25rem' }}>
                                Desglose Diario de Tardanzas y Salidas Anticipadas:
                              </div>
                              {employeeSlip.item.detalles_json?.desglose_descuentos?.tardanzas?.items?.length > 0 ? (
                                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                                  <thead>
                                    <tr style={{ color: '#a1a1aa', borderBottom: '1px solid #27272a' }}>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Fecha</th>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Minutos</th>
                                      <th style={{ padding: '0.2rem 0.3rem' }}>Valor/Min</th>
                                      <th style={{ padding: '0.2rem 0.3rem', textAlign: 'right' }}>Monto</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {employeeSlip.item.detalles_json.desglose_descuentos.tardanzas.items.map((t, tIdx) => (
                                      <tr key={tIdx} style={{ borderBottom: '1px solid #27272a' }}>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#e4e4e7' }}>
                                          <div>{t.fecha}</div>
                                          <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{t.horario}</div>
                                        </td>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#f97316', fontWeight: 700 }}>
                                          <div>{t.minutos_descontados} min</div>
                                          <div style={{ fontSize: '0.65rem', color: '#a1a1aa' }}>{t.detalle_minutos}</div>
                                        </td>
                                        <td style={{ padding: '0.25rem 0.3rem', color: '#cbd5e1' }}>
                                          RD$ {Number(t.valor_minuto || 0).toFixed(2)}
                                        </td>
                                        <td style={{ padding: '0.25rem 0.3rem', textAlign: 'right', fontWeight: 700, color: '#f87171' }}>
                                          RD$ {Number(t.monto || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                  <tfoot>
                                    <tr style={{ fontWeight: 800, color: '#f87171' }}>
                                      <td colSpan="3" style={{ padding: '0.4rem 0.3rem' }}>
                                        Total Tardanzas ({employeeSlip.item.detalles_json.desglose_descuentos.tardanzas.total_minutos || 0} min)
                                      </td>
                                      <td style={{ padding: '0.4rem 0.3rem', textAlign: 'right' }}>
                                        RD$ {Number(employeeSlip.item.tardanzas || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              ) : (
                                <div style={{ color: '#a1a1aa' }}>0 tardanzas netas en el período.</div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* 6. Otros Descuentos */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#d4d4d8' }}>
                          <span>Otros Descuentos</span>
                          <strong>RD$ {Number(employeeSlip.item.otros_descuentos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                        </div>

                        {/* Total Descuentos */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #27272a', paddingTop: '0.5rem', marginTop: '0.2rem', color: '#f87171', fontWeight: 800 }}>
                          <span>Total Descuentos</span>
                          <span>RD$ {Number(employeeSlip.item.total_descuentos || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            onClick={handleCancelKiosk}
            style={{ height: '52px', background: '#09090b', color: '#ffffff', border: '1px solid #27272a', borderRadius: '50px', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', transition: 'all 0.2s ease' }}
          >
            Finalizar y Volver al Inicio
          </button>
        </div>
      )}

      {/* Deactivate Kiosk Modal */}
      {showDeactivateModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(9,9,11,0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 9999, padding: '1rem'
        }}>
          <div style={{
            background: '#18181b', border: '1px solid #27272a',
            padding: '2rem 1.75rem', borderRadius: '24px', maxWidth: '400px', width: '100%',
            boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)'
          }}>
            <h4 style={{ fontSize: '1.25rem', fontWeight: 900, color: 'white', margin: '0 0 0.5rem 0', fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              Desbloquear Quiosco
            </h4>
            <p style={{ fontSize: '0.8rem', color: '#a1a1aa', margin: '0 0 1.5rem 0', lineHeight: 1.4, fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              Para cambiar de sucursal o configurar el quiosco, introduce tus credenciales de Administrador o Recepcionista.
            </p>

            <form onSubmit={handleDeactivateKiosk} style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
              <div>
                <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#a1a1aa', display: 'block', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Correo Electrónico</label>
                <input
                  type="email"
                  required
                  placeholder="ejemplo@correo.com"
                  value={deactivateEmail}
                  onChange={(e) => setDeactivateEmail(e.target.value)}
                  style={{
                    width: '100%', height: '44px', background: '#09090b', border: '1px solid #27272a',
                    borderRadius: '10px', padding: '0 0.85rem', color: 'white', fontSize: '0.88rem', outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.68rem', fontWeight: 800, color: '#a1a1aa', display: 'block', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contraseña</label>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={deactivatePassword}
                  onChange={(e) => setDeactivatePassword(e.target.value)}
                  style={{
                    width: '100%', height: '44px', background: '#09090b', border: '1px solid #27272a',
                    borderRadius: '10px', padding: '0 0.85rem', color: 'white', fontSize: '0.88rem', outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {deactivateError && (
                <div style={{ color: '#ef4444', fontSize: '0.72rem', fontWeight: 700, background: 'rgba(239,68,68,0.08)', padding: '0.6rem', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.15)', textAlign: 'center' }}>
                  ⚠️ {deactivateError}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '0.75rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeactivateModal(false);
                    setDeactivateEmail('');
                    setDeactivatePassword('');
                    setDeactivateError('');
                  }}
                  style={{
                    height: '44px', background: '#27272a', color: '#a1a1aa', border: 'none',
                    borderRadius: '30px', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    height: '44px', background: '#ef4444', color: 'white', border: 'none',
                    borderRadius: '30px', fontWeight: 800, fontSize: '0.85rem', cursor: loading ? 'not-allowed' : 'pointer'
                  }}
                >
                  {loading ? '⏳ Validando...' : 'Desbloquear'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSS Animation Keyframes for Vladmandic spinner */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

export default AttendanceKiosk;
