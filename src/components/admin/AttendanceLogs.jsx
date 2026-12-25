import React, { useState, useEffect } from 'react';
import { 
  Clock, User, Calendar, MapPin, Smartphone, Image as ImageIcon, Search, Check, RefreshCw, Printer,
  TrendingUp, AlertTriangle, AlertOctagon, CheckCircle2, Palmtree, CalendarClock, Calculator, Users, Filter, ArrowLeft, Sparkles, ChevronRight, Info
} from 'lucide-react';
import { dataService } from '../../utils/dataService';
import { useAuth } from '../../context/AuthContext';

const format12h = (timeStr) => {
  if (!timeStr) return '';
  const parts = timeStr.split(':');
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1] ? parts[1].padStart(2, '0') : '00';
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  return `${hours}:${minutes} ${ampm}`;
};

const formatTimeShort = (timeStr) => {
  if (!timeStr) return '';
  const parts = timeStr.split(':');
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1] ? parseInt(parts[1], 10) : 0;
  const ampm = hours >= 12 ? 'p' : 'a';
  hours = hours % 12;
  hours = hours ? hours : 12;
  
  if (minutes === 0) {
    return `${hours}${ampm}`;
  }
  return `${hours}:${String(minutes).padStart(2, '0')}${ampm}`;
};

const normalizeDayName = (str) => {
  if (!str) return '';
  return str.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
};

const getEmployeeShiftForDate = (emp, dateStr) => {
  if (!emp || !dateStr) return { entrada: '08:00', salida: '17:00' };
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dayObj = new Date(Date.UTC(y, m - 1, d, 16, 0, 0));
    const rawDayName = dayObj.toLocaleDateString('es-DO', { weekday: 'long', timeZone: 'America/Santo_Domingo' });
    const normDay = normalizeDayName(rawDayName);

    if (emp.dias_laborables && typeof emp.dias_laborables === 'string' && emp.dias_laborables.trim().startsWith('{')) {
      const parsed = JSON.parse(emp.dias_laborables);
      const matchKey = Object.keys(parsed).find(k => normalizeDayName(k) === normDay);
      if (matchKey && parsed[matchKey] && parsed[matchKey].entrada && parsed[matchKey].salida) {
        return {
          entrada: parsed[matchKey].entrada.slice(0, 5),
          salida: parsed[matchKey].salida.slice(0, 5)
        };
      }
    }
    if (emp.hora_entrada && emp.hora_salida) {
      return {
        entrada: emp.hora_entrada.slice(0, 5),
        salida: emp.hora_salida.slice(0, 5)
      };
    }
  } catch (e) {}
  return { entrada: '08:00', salida: '17:00' };
};

const getDRDateKey = (timestamp) => {
  if (!timestamp) return '';
  if (typeof timestamp === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(timestamp.trim())) {
    return timestamp.trim();
  }
  try {
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return String(timestamp).slice(0, 10);
    return d.toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
  } catch (e) {
    return String(timestamp).slice(0, 10);
  }
};

const getDRHour = (timestamp) => {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santo_Domingo', hour: 'numeric', hourCycle: 'h23' });
    return parseInt(formatter.format(new Date(timestamp)), 10);
  } catch (e) {
    return new Date(timestamp).getHours();
  }
};

const getDRMinute = (timestamp) => {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santo_Domingo', minute: 'numeric' });
    return parseInt(formatter.format(new Date(timestamp)), 10);
  } catch (e) {
    return new Date(timestamp).getMinutes();
  }
};

const getDRDayOfWeek = (timestamp) => {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santo_Domingo', weekday: 'short' });
    return formatter.format(new Date(timestamp)); // 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'
  } catch (e) {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return days[new Date(timestamp).getDay()];
  }
};

const isSinglePunchActuallyCheckOut = (timestamp, scheduledIn, scheduledOut) => {
  if (!timestamp || !scheduledIn || !scheduledOut) return false;
  const parseMins = (t) => {
    const parts = String(t).trim().split(':').map(Number);
    if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
    return parts[0] * 60 + parts[1];
  };
  const schedInMins = parseMins(scheduledIn);
  const schedOutMins = parseMins(scheduledOut);
  if (schedInMins === null || schedOutMins === null || schedOutMins <= schedInMins) return false;
  const punchClockMins = getDRHour(timestamp) * 60 + getDRMinute(timestamp);
  const shiftDuration = schedOutMins - schedInMins;
  const minsAfterStart = punchClockMins - schedInMins;
  if (minsAfterStart < Math.max(120, Math.floor(shiftDuration * 0.55))) return false;
  return Math.abs(punchClockMins - schedOutMins) < Math.abs(punchClockMins - schedInMins);
};

// Resuelve ponches del día de forma cronológica:
// 1er ponche = Entrada, último ponche = Salida (si hay >= 10 min de separación).
// Si solo existe un ponche (o doble-tap < 10 min) y coincide con el cierre del turno asignado,
// se clasifica como Salida (falta Entrada) para no mostrar una tardanza falsa.
const resolveDayPunches = (dayLogs = [], scheduledIn = null, scheduledOut = null) => {
  const real = (dayLogs || [])
    .filter(l => l.type === 'Check-In' || l.type === 'Check-Out')
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  if (real.length === 0) {
    return { checkIn: null, checkOut: null, hasMultiplePunches: false, punchCount: 0 };
  }
  if (real.length === 1) {
    const p0 = real[0];
    const treatAsOut = p0.type === 'Check-Out' || isSinglePunchActuallyCheckOut(p0.timestamp, scheduledIn, scheduledOut);
    return {
      checkIn: treatAsOut ? null : p0,
      checkOut: treatAsOut ? p0 : null,
      hasMultiplePunches: false,
      punchCount: 1
    };
  }
  const first = real[0];
  const last = real[real.length - 1];
  const spanMs = new Date(last.timestamp).getTime() - new Date(first.timestamp).getTime();
  if (spanMs >= 10 * 60 * 1000) {
    return {
      checkIn: first,
      checkOut: last,
      hasMultiplePunches: real.length >= 3,
      punchCount: real.length
    };
  }
  const treatAsOut = first.type === 'Check-Out' || isSinglePunchActuallyCheckOut(first.timestamp, scheduledIn, scheduledOut);
  return {
    checkIn: treatAsOut ? null : first,
    checkOut: treatAsOut ? last : null,
    hasMultiplePunches: real.length >= 3,
    punchCount: real.length
  };
};

const AttendanceLogs = () => {
  const { user: currentUser } = useAuth();
  const userRole = (currentUser?.role || currentUser?.role_name || '').toLowerCase();
  const isGlobalAdmin = (userRole === 'admin' || userRole === 'administrador') && !currentUser?.salon_id;
  const userSalonId = currentUser?.salon_id ? String(currentUser.salon_id) : '';
  const isAdminUser = userRole === 'admin' || userRole === 'administrador' || isGlobalAdmin;
  const canManageHolidays = isAdminUser || Boolean(currentUser?.permissions?.manage_settings) || Boolean(currentUser?.permissions?.manage_staff);

  const [logs, setLogs] = useState([]);
  const [todayLogs, setTodayLogs] = useState([]);
  const [todayLoading, setTodayLoading] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [filters, setFilters] = useState({
    startDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toLocaleDateString('sv-SE'), // últimos 7 días
    endDate: new Date().toLocaleDateString('sv-SE'),
    employeeId: '',
    salonId: (!isGlobalAdmin && userSalonId) ? userSalonId : '',
    status: '',
    type: ''
  });
  const [salons, setSalons] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [activeTab, setActiveTab] = useState('history'); // 'history', 'today', 'overrides'
  const [positionFilter, setPositionFilter] = useState('');

  // Lock salonId for branch-assigned users whenever currentUser is loaded
  useEffect(() => {
    if (!isGlobalAdmin && userSalonId) {
      setFilters(prev => ({ ...prev, salonId: userSalonId }));
    }
  }, [isGlobalAdmin, userSalonId]);

  // Schedule overrides states
  const [overridesList, setOverridesList] = useState([]);
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState(false);
  const [overrideMode, setOverrideMode] = useState('individual'); // 'individual', 'swap', 'self', or 'descanso'
  const [newOverrideForm, setNewOverrideForm] = useState({
    employeeId: '',
    employeeId2: '',
    date: new Date().toLocaleDateString('sv-SE'),
    dateFree: new Date().toLocaleDateString('sv-SE'),
    dateWork: new Date().toLocaleDateString('sv-SE'),
    newHoraEntrada: '08:00',
    newHoraSalida: '17:00',
    reason: '',
    adminPin: ''
  });

  // Pending logs state variables
  const [pendingLogs, setPendingLogs] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [selectedPendingRecord, setSelectedPendingRecord] = useState(null);
  const [notifyingRecordId, setNotifyingRecordId] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    checkInTime: '',
    checkOutTime: '',
    reason: ''
  });

  // Payroll / Summary state variables
  const [payrollPage, setPayrollPage] = useState(1);
  const [payrollSearch, setPayrollSearch] = useState('');
  const [payrollFilter, setPayrollFilter] = useState('all'); // 'all', 'tardy', 'overtime', 'absent'
  const [selectedEmployeeDetailId, setSelectedEmployeeDetailId] = useState(null);
  const [detailFilterTab, setDetailFilterTab] = useState('all'); // 'all', 'tardy', 'overtime', 'absent', 'incidents'
  const [syncingPayroll, setSyncingPayroll] = useState(false);

  // Holidays states
  const [holidays, setHolidays] = useState([]);
  const [holidayYear, setHolidayYear] = useState('2026');
  const [holidayLoading, setHolidayLoading] = useState(false);
  const [isHolidayModalOpen, setIsHolidayModalOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState(null);
  const [holidayForm, setHolidayForm] = useState({
    date: '',
    name: '',
    type: 'Oficial',
    rate_multiplier: 2.00,
    is_active: 1,
    notes: ''
  });

  // History Pagination & Timezone helpers
  const [historyPage, setHistoryPage] = useState(1);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const formatDRDate = (dateStr) => {
    if (!dateStr) return '';
    try {
      // If it contains a time portion (T or :), parse it fully using America/Santo_Domingo timezone
      if (dateStr.includes('T') || dateStr.includes(':')) {
        const date = new Date(dateStr);
        return date.toLocaleDateString('es-DO', {
          timeZone: 'America/Santo_Domingo',
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        });
      }
      // Parse YYYY-MM-DD as UTC noon to avoid any timezone boundary issues for date-only strings
      const parts = dateStr.split('-');
      if (parts.length !== 3) return dateStr;
      const utcDate = new Date(Date.UTC(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 16, 0, 0)); // 4pm UTC = noon DR (UTC-4)
      return utcDate.toLocaleDateString('es-DO', {
        timeZone: 'America/Santo_Domingo',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch (e) {
      return dateStr;
    }
  };


  const formatDRTime = (dateStr) => {
    if (!dateStr) return '';
    try {
      const date = new Date(dateStr);
      return date.toLocaleTimeString('es-DO', {
        timeZone: 'America/Santo_Domingo',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      });
    } catch (e) {
      return dateStr;
    }
  };

  const effectiveSalonId = (!isGlobalAdmin && userSalonId) ? userSalonId : filters.salonId;

  const loadLogs = async () => {
    setLoading(true);
    try {
      const activeFilters = {
        ...filters,
        salonId: effectiveSalonId
      };
      const data = await dataService.getAttendanceLogs(activeFilters);
      setLogs(data || []);
    } catch (err) {
      console.error("Error loading attendance history:", err);
    } finally {
      setLoading(false);
    }
  };

  const loadTodayLogs = async () => {
    setTodayLoading(true);
    try {
      const data = await dataService.getAttendanceToday({ salonId: effectiveSalonId });
      setTodayLogs(data || []);
    } catch (err) {
      console.error("Error loading today attendance logs:", err);
    } finally {
      setTodayLoading(false);
    }
  };


  useEffect(() => {
    const loadEmployees = async () => {
      try {
        const staff = await dataService.getEmployees();
        let activeStaff = [...(staff || [])];

        if (!isGlobalAdmin && userSalonId) {
          activeStaff = activeStaff.filter(emp => String(emp.salon_id) === String(userSalonId));
        }

        setEmployees(activeStaff);

        // Fetch overrides list on mount
        try {
          const overridesData = await dataService.getScheduleOverrides({ salonId: effectiveSalonId });
          setOverridesList(overridesData || []);
        } catch (ovErr) {
          console.error("Error loading overrides on mount:", ovErr);
        }

        // Fetch salons list
        const salonsRes = await fetch('/api/salons');
        if (salonsRes.ok) {
          const salonsData = await salonsRes.json();
          setSalons(salonsData || []);
        }
      } catch (err) {
        console.error("Error loading employees/salons:", err);
      }
    };
    loadEmployees();
  }, [isGlobalAdmin, userSalonId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const empId = params.get('employeeId');
    if (empId) {
      setFilters(prev => ({ ...prev, employeeId: empId }));
    }
  }, []);

  const loadOverrides = async () => {
    setLoading(true);
    try {
      const data = await dataService.getScheduleOverrides({ salonId: effectiveSalonId });
      setOverridesList(data || []);
    } catch (err) {
      console.error("Error loading schedule overrides:", err);
    } finally {
      setLoading(false);
    }
  };

  const loadPendingLogs = async () => {
    setPendingLoading(true);
    try {
      const activeFilters = {
        ...filters,
        salonId: effectiveSalonId
      };
      const data = await dataService.getAttendancePending(activeFilters);
      setPendingLogs(data || []);
    } catch (err) {
      console.error("Error loading pending logs:", err);
    } finally {
      setPendingLoading(false);
    }
  };

  const handleOpenAdjustModal = (record) => {
    setSelectedPendingRecord(record);
    setAdjustForm({
      checkInTime: record.checkIn ? record.checkIn.time.substring(0, 5) : (record.scheduledIn ? record.scheduledIn.substring(0, 5) : '09:00'),
      checkOutTime: record.checkOut ? record.checkOut.time.substring(0, 5) : (record.scheduledOut ? record.scheduledOut.substring(0, 5) : '18:00'),
      reason: ''
    });
    setIsAdjustModalOpen(true);
  };

  const handleSaveAdjustment = async (e) => {
    e.preventDefault();
    if (!adjustForm.reason.trim()) {
      alert("Por favor introduce el motivo del ajuste para la auditoría.");
      return;
    }

    if (adjustForm.checkInTime && adjustForm.checkOutTime) {
      const [inH, inM] = String(adjustForm.checkInTime).slice(0, 5).split(':').map(Number);
      const [outH, outM] = String(adjustForm.checkOutTime).slice(0, 5).split(':').map(Number);
      const inMins = inH * 60 + inM;
      const outMins = outH * 60 + outM;
      if (isNaN(inMins) || isNaN(outMins)) {
        alert("Por favor introduce horas válidas de entrada y salida.");
        return;
      }
      if (outMins <= inMins) {
        alert("La hora de salida debe ser posterior a la hora de entrada.");
        return;
      }
      if (outMins - inMins < 10) {
        alert("Debe haber al menos 10 minutos entre la entrada y la salida.");
        return;
      }
    }

    const storedUser = (() => {
      try { return JSON.parse(localStorage.getItem('salon_pro_user') || 'null'); } catch { return null; }
    })();
    const creatorName = currentUser?.nombre || currentUser?.name || storedUser?.nombre || 'Administrador';

    setLoading(true);
    try {
      const payload = {
        employeeId: selectedPendingRecord.employeeId,
        date: selectedPendingRecord.date,
        checkInTime: adjustForm.checkInTime || null,
        checkOutTime: adjustForm.checkOutTime || null,
        reason: adjustForm.reason,
        modifiedBy: creatorName
      };

      const res = await dataService.adjustAttendance(payload);
      if (res && res.success) {
        setIsAdjustModalOpen(false);
        await Promise.all([loadPendingLogs(), loadLogs(), loadTodayLogs()]);
        if (res.summary && res.summary.hasCheckIn && res.summary.hasCheckOut) {
          alert(`Ajuste aplicado y recalculado:\n• Horas netas: ${res.summary.workedHours} h\n• Tardanza neta: ${res.summary.latenessMinutes} min\n• Extras: ${res.summary.extraMinutes} min`);
        }
      } else {
        alert("Fallo al guardar ajuste: " + (res?.error || 'Error desconocido'));
      }
    } catch (err) {
      console.error("Error saving adjustment:", err);
      alert("Error al procesar el ajuste.");
    } finally {
      setLoading(false);
    }
  };

  const handleNotifyPending = async (record) => {
    const key = `${record.employeeId}:${record.date}`;
    setNotifyingRecordId(key);
    try {
      const res = await dataService.notifyPendingAttendance({
        employeeId: record.employeeId,
        date: record.date,
        incidentType: record.incidentType
      });
      if (res && res.success) {
        alert(res.message);
      } else {
        alert("Fallo al enviar notificación: " + (res?.error || 'Error desconocido'));
      }
    } catch (err) {
      console.error("Error sending pending notification:", err);
      alert("Error al enviar la notificación.");
    } finally {
      setNotifyingRecordId(null);
    }
  };

  const loadHolidays = async () => {
    setHolidayLoading(true);
    try {
      const data = await dataService.getHolidays(holidayYear);
      setHolidays(data || []);
    } catch (err) {
      console.error("Error loading holidays:", err);
    } finally {
      setHolidayLoading(false);
    }
  };

  useEffect(() => {
    loadHolidays();
  }, [holidayYear]);

  const handleOpenHolidayModal = (holiday = null) => {
    if (!canManageHolidays) {
      alert("Solo el personal administrador puede agregar o modificar feriados oficiales.");
      return;
    }
    if (holiday) {
      setEditingHoliday(holiday);
      setHolidayForm({
        date: holiday.date ? holiday.date.substring(0, 10) : '',
        name: holiday.name || '',
        type: holiday.type || 'Oficial',
        rate_multiplier: holiday.rate_multiplier !== undefined ? holiday.rate_multiplier : 2.00,
        is_active: holiday.is_active !== undefined ? holiday.is_active : 1,
        notes: holiday.notes || ''
      });
    } else {
      setEditingHoliday(null);
      setHolidayForm({
        date: `${holidayYear}-01-01`,
        name: '',
        type: 'Oficial',
        rate_multiplier: 2.00,
        is_active: 1,
        notes: ''
      });
    }
    setIsHolidayModalOpen(true);
  };

  const handleSaveHoliday = async (e) => {
    e.preventDefault();
    if (!canManageHolidays) {
      alert("No tienes permisos para modificar el calendario de feriados.");
      return;
    }
    if (!holidayForm.date || !holidayForm.name.trim()) {
      alert("Por favor indica la fecha y el nombre del día feriado.");
      return;
    }

    setHolidayLoading(true);
    try {
      let res;
      if (editingHoliday) {
        res = await dataService.updateHoliday(editingHoliday.id, holidayForm);
      } else {
        res = await dataService.saveHoliday(holidayForm);
      }

      if (res && res.success) {
        setIsHolidayModalOpen(false);
        setEditingHoliday(null);
        setHolidayForm({ date: '', name: '', type: 'Oficial', rate_multiplier: 2.00, is_active: 1, notes: '' });
        await loadHolidays();
      } else {
        alert("Fallo al guardar día feriado: " + (res?.error || 'Error desconocido'));
      }
    } catch (err) {
      console.error("Error saving holiday:", err);
      alert("Error al procesar la solicitud.");
    } finally {
      setHolidayLoading(false);
    }
  };

  const handleDeleteHoliday = async (id, name) => {
    if (!canManageHolidays) {
      alert("No tienes permisos para eliminar feriados.");
      return;
    }
    if (!window.confirm(`¿Estás seguro de que deseas eliminar el día feriado "${name}"?`)) {
      return;
    }

    setHolidayLoading(true);
    try {
      const res = await dataService.deleteHoliday(id);
      if (res && res.success) {
        await loadHolidays();
      } else {
        alert("Fallo al eliminar día feriado: " + (res?.error || 'Error desconocido'));
      }
    } catch (err) {
      console.error("Error deleting holiday:", err);
      alert("Error al procesar la solicitud.");
    } finally {
      setHolidayLoading(false);
    }
  };

  const handleToggleHolidayActive = async (holiday) => {
    if (!canManageHolidays) return;
    try {
      const newActive = holiday.is_active ? 0 : 1;
      await dataService.updateHoliday(holiday.id, { is_active: newActive });
      await loadHolidays();
    } catch (err) {
      console.error("Error toggling holiday active status:", err);
    }
  };

  const handleSeedDefaultHolidays = async () => {
    if (!canManageHolidays) return;
    if (!window.confirm(`¿Deseas restablecer los días feriados oficiales de República Dominicana para el año ${holidayYear}?`)) {
      return;
    }

    setHolidayLoading(true);
    try {
      const res = await dataService.seedHolidays(parseInt(holidayYear, 10));
      if (res && res.success) {
        await loadHolidays();
      } else {
        alert("Fallo al restablecer feriados: " + (res?.error || 'Error desconocido'));
      }
    } catch (err) {
      console.error("Error seeding holidays:", err);
      alert("Error al procesar la solicitud.");
    } finally {
      setHolidayLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'today' || activeTab === 'overrides') {
      loadOverrides();
    }
    if (activeTab === 'today') {
      loadTodayLogs();
    }
    if (activeTab === 'pending') {
      loadPendingLogs();
    }
    if (activeTab === 'holidays') {
      loadHolidays();
    }
  }, [activeTab]);

  const handleSaveOverride = async (e) => {
    e.preventDefault();
    
    const currentUser = JSON.parse(localStorage.getItem('user'));
    const creatorName = currentUser ? currentUser.nombre : 'Recepcionista';

    setLoading(true);
    try {
      let res;
      if (overrideMode === 'descanso') {
        if (!newOverrideForm.employeeId || !newOverrideForm.date || !newOverrideForm.reason) {
          alert("Por favor selecciona el empleado, la fecha y el motivo para el descanso extraordinario.");
          setLoading(false);
          return;
        }

        if (!isAdminUser && (!newOverrideForm.adminPin || !newOverrideForm.adminPin.trim())) {
          alert("🔒 Autorización Requerida: El perfil de Recepción debe ingresar el PIN de Administrador para asignar un descanso extraordinario.");
          setLoading(false);
          return;
        }

        const payload = {
          employeeId: newOverrideForm.employeeId,
          date: newOverrideForm.date,
          isDescanso: true,
          reason: newOverrideForm.reason,
          createdBy: creatorName,
          adminPin: newOverrideForm.adminPin,
          userRole: userRole
        };
        res = await dataService.saveScheduleOverride(payload);
      } else if (overrideMode === 'self') {
        if (!newOverrideForm.employeeId || !newOverrideForm.dateFree || !newOverrideForm.dateWork || !newOverrideForm.reason) {
          alert("Por favor selecciona el empleado, el día que tomará libre, el día que trabajará y el motivo.");
          setLoading(false);
          return;
        }
        if (newOverrideForm.dateFree === newOverrideForm.dateWork) {
          alert("La fecha que toma libre y la fecha que labora deben ser días diferentes.");
          setLoading(false);
          return;
        }

        const payload = {
          mode: 'self',
          employeeId1: newOverrideForm.employeeId,
          dateFree: newOverrideForm.dateFree,
          dateWork: newOverrideForm.dateWork,
          newHoraEntrada: (newOverrideForm.newHoraEntrada || '08:00') + ':00',
          newHoraSalida: (newOverrideForm.newHoraSalida || '17:00') + ':00',
          reason: newOverrideForm.reason,
          createdBy: creatorName
        };
        res = await dataService.saveScheduleSwap(payload);
      } else if (overrideMode === 'swap') {
        if (!newOverrideForm.employeeId || !newOverrideForm.employeeId2 || !newOverrideForm.date || !newOverrideForm.reason) {
          alert("Por favor selecciona ambos empleados, la fecha y el motivo para el intercambio.");
          setLoading(false);
          return;
        }
        if (newOverrideForm.employeeId === newOverrideForm.employeeId2) {
          alert("Debes seleccionar dos empleados diferentes.");
          setLoading(false);
          return;
        }

        const payload = {
          employeeId1: newOverrideForm.employeeId,
          employeeId2: newOverrideForm.employeeId2,
          date: newOverrideForm.date,
          reason: newOverrideForm.reason,
          createdBy: creatorName
        };
        res = await dataService.saveScheduleSwap(payload);
      } else {
        if (!newOverrideForm.employeeId || !newOverrideForm.date || !newOverrideForm.newHoraEntrada || !newOverrideForm.newHoraSalida || !newOverrideForm.reason) {
          alert("Por favor completa todos los campos del cambio temporal.");
          setLoading(false);
          return;
        }
        const payload = {
          employeeId: newOverrideForm.employeeId,
          date: newOverrideForm.date,
          newHoraEntrada: newOverrideForm.newHoraEntrada + ':00',
          newHoraSalida: newOverrideForm.newHoraSalida + ':00',
          reason: newOverrideForm.reason,
          createdBy: creatorName
        };
        res = await dataService.saveScheduleOverride(payload);
      }

      if (res && res.success) {
        setIsOverrideModalOpen(false);
        setNewOverrideForm({
          employeeId: '',
          employeeId2: '',
          date: new Date().toLocaleDateString('sv-SE'),
          dateFree: new Date().toLocaleDateString('sv-SE'),
          dateWork: new Date().toLocaleDateString('sv-SE'),
          newHoraEntrada: '08:00',
          newHoraSalida: '17:00',
          reason: '',
          adminPin: ''
        });
        await loadOverrides();
        // Recargar los logs históricos para actualizar la visualización
        await loadLogs();
        await loadTodayLogs();
      } else {
        alert("Fallo al guardar cambio temporal: " + (res?.error || 'Error desconocido'));
      }
    } catch (err) {
      console.error("Error saving override:", err);
      alert("Error al procesar la solicitud.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteOverride = async (id) => {
    if (!window.confirm("¿Estás seguro de que deseas anular este cambio de horario temporal?")) {
      return;
    }

    setLoading(true);
    try {
      const res = await dataService.deleteScheduleOverride(id);
      if (res && res.success) {
        await loadOverrides();
        await loadLogs();
        await loadTodayLogs();
      } else {
        alert("Fallo al anular cambio temporal: " + (res?.error || 'Error desconocido'));
      }
    } catch (err) {
      console.error("Error deleting override:", err);
      alert("Error al procesar la solicitud.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setHistoryPage(1);
    loadLogs();
    loadPendingLogs();
    if (activeTab === 'today') {
      loadTodayLogs();
    }
  }, [filters]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    if (name === 'salonId' && !isGlobalAdmin && userSalonId) {
      return;
    }
    setFilters(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectPeriodPreset = (presetKey) => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    
    let start = '';
    let end = '';

    if (presetKey === 'q1') {
      start = `${y}-${String(m + 1).padStart(2, '0')}-01`;
      end = `${y}-${String(m + 1).padStart(2, '0')}-15`;
    } else if (presetKey === 'q2') {
      const lastDay = new Date(y, m + 1, 0).getDate();
      start = `${y}-${String(m + 1).padStart(2, '0')}-16`;
      end = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    } else if (presetKey === 'prev_q2') {
      const prevDate = new Date(y, m, 0);
      const py = prevDate.getFullYear();
      const pm = prevDate.getMonth();
      const lastDay = prevDate.getDate();
      start = `${py}-${String(pm + 1).padStart(2, '0')}-16`;
      end = `${py}-${String(pm + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    } else if (presetKey === 'month') {
      const lastDay = new Date(y, m + 1, 0).getDate();
      start = `${y}-${String(m + 1).padStart(2, '0')}-01`;
      end = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    } else if (presetKey === '7days') {
      const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      start = past.toLocaleDateString('sv-SE');
      end = now.toLocaleDateString('sv-SE');
    }

    if (start && end) {
      setFilters(prev => ({ ...prev, startDate: start, endDate: end }));
      setPayrollPage(1);
      setHistoryPage(1);
    }
  };

  const getActivePeriodPreset = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const q1Start = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const q1End = `${y}-${String(m + 1).padStart(2, '0')}-15`;
    const lastDay = new Date(y, m + 1, 0).getDate();
    const q2Start = `${y}-${String(m + 1).padStart(2, '0')}-16`;
    const q2End = `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const monthStart = q1Start;
    const monthEnd = q2End;

    const prevDate = new Date(y, m, 0);
    const py = prevDate.getFullYear();
    const pm = prevDate.getMonth();
    const prevLastDay = prevDate.getDate();
    const prevQ2Start = `${py}-${String(pm + 1).padStart(2, '0')}-16`;
    const prevQ2End = `${py}-${String(pm + 1).padStart(2, '0')}-${String(prevLastDay).padStart(2, '0')}`;

    if (filters.startDate === q1Start && filters.endDate === q1End) return 'q1';
    if (filters.startDate === q2Start && filters.endDate === q2End) return 'q2';
    if (filters.startDate === prevQ2Start && filters.endDate === prevQ2End) return 'prev_q2';
    if (filters.startDate === monthStart && filters.endDate === monthEnd) return 'month';
    return 'custom';
  };

  const handleRefresh = async () => {
    if (activeTab === 'history') {
      await loadLogs();
    } else if (activeTab === 'today') {
      await loadTodayLogs();
    } else if (activeTab === 'pending') {
      await loadPendingLogs();
    } else if (activeTab === 'overrides') {
      await loadOverrides();
    } else if (activeTab === 'payroll') {
      await loadLogs();
    }
  };


  // Helper to generate full list of dates in range (e.g. quincena)
  const getDatesInRange = (startDateStr, endDateStr) => {
    const dates = [];
    if (!startDateStr || !endDateStr) return dates;
    try {
      const [sy, sm, sd] = startDateStr.split('-').map(Number);
      const [ey, em, ed] = endDateStr.split('-').map(Number);
      const curr = new Date(Date.UTC(sy, sm - 1, sd, 12, 0, 0));
      const end = new Date(Date.UTC(ey, em - 1, ed, 12, 0, 0));
      while (curr <= end) {
        dates.push(curr.toISOString().slice(0, 10));
        curr.setUTCDate(curr.getUTCDate() + 1);
      }
    } catch (e) {
      console.error("Error generating dates in range:", e);
    }
    return dates;
  };

  // Helper function to calculate net daily attendance, compensated tardiness, overtime, and holiday calculations
  const computeDetailedPayroll = (emp, empLogs) => {
    const dateRange = getDatesInRange(filters.startDate, filters.endDate);
    const todayDRStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
    const currentDRHour = getDRHour(new Date());
    const currentDRMinute = getDRMinute(new Date());

    // Group logs by Dominican Republic date (YYYY-MM-DD)
    const logsByDate = new Map();
    empLogs.forEach(log => {
      const dStr = getDRDateKey(log.timestamp);
      if (dStr) {
        if (!logsByDate.has(dStr)) logsByDate.set(dStr, []);
        logsByDate.get(dStr).push(log);
      }
    });

    // If date range is empty, fall back to logs dates
    const allDates = dateRange.length > 0 ? dateRange : Array.from(logsByDate.keys()).sort();

    let daysWorked = 0;
    let totalLateness = 0; // Net uncompensated lateness / missing minutes to deduct
    let totalOvertime = 0; // Net extra minutes
    let totalDescanso = 0; // Minutos netos trabajados en días de descanso semanal (al 100% regular)
    let absencesCount = 0;
    let totalCheckins = 0;
    let tardyCheckins = 0;
    let compensatedDaysCount = 0;
    let holidayHoursWorked = 0;
    let holidayPayAmount = 0;
    const holidayRecords = [];
    const dailyBreakdown = [];

    const baseSal = Number(emp.salario_base || 0);
    const effectiveBaseSal = baseSal > 0 ? baseSal : 20000;
    const hourlyRate = (effectiveBaseSal / 23.83 / 8);

    // Parse employee schedule from dias_laborables (which can be JSON or comma-separated)
    let parsedCustomSchedule = null;
    let isJsonSchedule = false;

    if (emp.dias_laborables && typeof emp.dias_laborables === 'string' && emp.dias_laborables.trim().startsWith('{')) {
      try {
        parsedCustomSchedule = JSON.parse(emp.dias_laborables);
        isJsonSchedule = true;
      } catch (e) {
        console.error("Error parsing dias_laborables JSON in computeDetailedPayroll:", e);
      }
    } else if (emp.horarios_rotativos) {
      try {
        parsedCustomSchedule = typeof emp.horarios_rotativos === 'string' ? JSON.parse(emp.horarios_rotativos) : emp.horarios_rotativos;
        isJsonSchedule = true;
      } catch (e) {}
    }

    allDates.forEach((dateStr) => {
      const dayLogs = logsByDate.get(dateStr) || [];
      const matchingHoliday = holidays.find(h => (h.is_active || h.is_active === 1) && (h.date === dateStr || h.date.startsWith(dateStr)));

      // Day of week name (lunes, martes, etc.)
      const [y, m, d] = dateStr.split('-').map(Number);
      const dayObj = new Date(Date.UTC(y, m - 1, d, 16, 0, 0));
      const rawDayName = dayObj.toLocaleDateString('es-DO', { weekday: 'long', timeZone: 'America/Santo_Domingo' });
      const normDay = normalizeDayName(rawDayName);
      const shortDayFormat = dayObj.toLocaleDateString('es-DO', { day: '2-digit', month: 'short', timeZone: 'America/Santo_Domingo' });

      // Determine assigned schedule for this date
      let isDayOff = false;
      let baseHoraEntrada = emp.hora_entrada || '08:00';
      let baseHoraSalida = emp.hora_salida || '17:00';

      // Check temporary override
      const override = overridesList.find(o => String(o.employee_id) === String(emp.id) && getDRDateKey(o.date) === dateStr && o.status !== 'Anulado');
      if (override) {
        const hasValidWorkingHours = override.new_hora_entrada && 
          override.new_hora_entrada !== '00:00:00' && 
          override.new_hora_salida && 
          override.new_hora_salida !== '00:00:00';

        if (hasValidWorkingHours) {
          baseHoraEntrada = override.new_hora_entrada;
          baseHoraSalida = override.new_hora_salida;
          isDayOff = false;
        } else {
          isDayOff = true;
          baseHoraEntrada = null;
          baseHoraSalida = null;
        }
      } else if (isJsonSchedule && parsedCustomSchedule) {
        const matchingKey = Object.keys(parsedCustomSchedule).find(k => normalizeDayName(k) === normDay);
        const daySched = matchingKey ? parsedCustomSchedule[matchingKey] : null;
        if (daySched && daySched.entrada && daySched.salida) {
          baseHoraEntrada = daySched.entrada;
          baseHoraSalida = daySched.salida;
          isDayOff = false;
        } else {
          isDayOff = true;
          baseHoraEntrada = null;
          baseHoraSalida = null;
        }
      } else if (emp.dias_laborables && typeof emp.dias_laborables === 'string' && !emp.dias_laborables.trim().startsWith('{')) {
        const workingDays = emp.dias_laborables.split(',').map(normalizeDayName);
        if (workingDays.includes(normDay)) {
          isDayOff = false;
        } else {
          isDayOff = true;
          baseHoraEntrada = null;
          baseHoraSalida = null;
        }
      } else if (!emp.dias_laborables) {
        // Si no tiene días configurados explícitamente, usa el horario general del empleado (lunes a sábado)
        isDayOff = (normDay === 'domingo');
      }

      // Resolve punches chronologically: first = Check-In, last = Check-Out (handles multiple punches & single late checkout)
      const { checkIn, checkOut, hasMultiplePunches, punchCount } = resolveDayPunches(
        dayLogs,
        isDayOff ? null : baseHoraEntrada,
        isDayOff ? null : baseHoraSalida
      );
      const absentLog = dayLogs.find(l => l.type === 'Ausencia');

      let assignedScheduleStr = isDayOff ? 'Descanso' : (baseHoraEntrada && baseHoraSalida ? `${format12h(baseHoraEntrada)} - ${format12h(baseHoraSalida)}` : '08:00 - 17:00');
      const formatPunchTime = (ts) => {
        if (!ts) return '—';
        try {
          const d = new Date(ts);
          if (isNaN(d.getTime())) return ts;
          return d.toLocaleTimeString('en-US', {
            timeZone: 'America/Santo_Domingo',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true
          });
        } catch (e) {
          return ts;
        }
      };

      let checkInStr = checkIn ? formatPunchTime(checkIn.timestamp) : '—';
      let checkOutStr = checkOut ? formatPunchTime(checkOut.timestamp) : '—';
      let dayLatenessMins = 0;
      let dayOvertimeMins = 0;
      let dayDescansoMins = 0;
      let dayWorkedMins = 0;
      let dayStatus = 'Completo';
      let dayStatusType = 'complete'; // 'complete', 'tardy', 'overtime', 'tardy_overtime', 'absent', 'dayoff', 'holiday', 'descanso'

      // Holiday calculation for hours worked on this day
      if (matchingHoliday && checkIn) {
        const inTime = new Date(checkIn.timestamp).getTime();
        const outTime = checkOut ? new Date(checkOut.timestamp).getTime() : null;
        let dayWorkedHours = 0;
        if (outTime && outTime > inTime) {
          dayWorkedHours = Math.round(((outTime - inTime) / (1000 * 60 * 60)) * 10) / 10;
        } else {
          dayWorkedHours = 8;
        }
        const multiplier = parseFloat(matchingHoliday.rate_multiplier || 2.00);
        const dayHolidayPay = Math.round(dayWorkedHours * hourlyRate * multiplier * 100) / 100;
        holidayHoursWorked += dayWorkedHours;
        holidayPayAmount += dayHolidayPay;
        holidayRecords.push({
          date: dateStr,
          name: matchingHoliday.name,
          hours: dayWorkedHours,
          multiplier,
          pay: dayHolidayPay
        });
      }

      if (isDayOff) {
        if (checkIn && checkOut) {
          // TRABAJÓ EN SU DÍA DE DESCANSO: PAGO AL 100% REGULAR (CATEGORÍA DESCANSO)
          daysWorked += 1;
          totalCheckins += 1;
          const inHour = getDRHour(checkIn.timestamp);
          const inMinute = getDRMinute(checkIn.timestamp);
          const outHour = getDRHour(checkOut.timestamp);
          const outMinute = getDRMinute(checkOut.timestamp);
          const inClockMins = inHour * 60 + inMinute;
          const outClockMins = outHour * 60 + outMinute;
          dayWorkedMins = Math.max(0, outClockMins - inClockMins);

          // Se clasifica en su categoría propia "Descanso" al 100% (no como hora extra)
          dayDescansoMins = dayWorkedMins;
          dayOvertimeMins = 0;
          dayLatenessMins = 0; // En día libre nunca hay penalidad de tardanza ni salida temprana
          totalDescanso += dayDescansoMins;
          dayStatus = 'Descanso Trabajado';
          dayStatusType = 'descanso';
        } else if (checkIn || checkOut) {
          daysWorked += 1;
          dayWorkedMins = 0;
          dayLatenessMins = 0;
          dayOvertimeMins = 0;
          dayDescansoMins = 0;
          dayStatus = checkIn ? 'Descanso (en turno)' : 'Descanso (falta entrada)';
          dayStatusType = 'incomplete';
        } else {
          dayStatus = 'Día libre';
          dayStatusType = 'dayoff';
        }
      } else if (!checkIn && !checkOut) {
        // Punto 4: Confirmar ausencias durante un turno abierto
        let isShiftClosed = dateStr < todayDRStr;
        if (dateStr === todayDRStr) {
          const effectiveSal = baseHoraSalida || '17:00';
          let scheduledSalMins = 17 * 60;
          try {
            const [sh, sm] = effectiveSal.split(':').map(Number);
            scheduledSalMins = sh * 60 + sm;
          } catch(e) {}
          const nowMins = currentDRHour * 60 + currentDRMinute;
          isShiftClosed = nowMins >= scheduledSalMins;
        }

        if (isShiftClosed) {
          dayStatus = 'Ausencia';
          dayStatusType = 'absent';
          absencesCount += 1;
        } else if (dateStr === todayDRStr) {
          dayStatus = 'Sin ponche (Turno abierto)';
          dayStatusType = 'scheduled';
        } else {
          dayStatus = 'Programado';
          dayStatusType = 'scheduled';
        }
      } else if (!checkIn && checkOut) {
        // Ponchó salida pero olvidó entrada
        daysWorked += 1;
        dayStatus = 'Falta Entrada';
        dayStatusType = 'incomplete';
      } else {
        // DÍA REGULAR CON CHECK-IN:
        daysWorked += 1;
        totalCheckins += 1;
        const morningLatenessMins = Number(checkIn.lateness_minutes) || 0;
        const isTardyCheckIn = morningLatenessMins > 15;
        if (isTardyCheckIn) tardyCheckins += 1;

        // Horarios oficiales programados
        const effectiveEnt = baseHoraEntrada || '08:00';
        const effectiveSal = baseHoraSalida || '17:00';
        let scheduledEntMins = 8 * 60;
        let scheduledSalMins = 17 * 60;
        let isScheduledUntil9PM = false;

        try {
          const [eh, em] = effectiveEnt.split(':').map(Number);
          const [sh, sm] = effectiveSal.split(':').map(Number);
          scheduledEntMins = eh * 60 + em;
          scheduledSalMins = sh * 60 + sm;
          if (sh === 21 && sm === 0) isScheduledUntil9PM = true;
        } catch (e) {}

        let scheduledSecs = (scheduledSalMins - scheduledEntMins) * 60;
        if (scheduledSecs <= 0) scheduledSecs += 86400;

        // Punto 1 y 2: Entrada del empleado frente a hora programada
        const inHour = getDRHour(checkIn.timestamp);
        const inMinute = getDRMinute(checkIn.timestamp);
        const inClockMins = inHour * 60 + inMinute;
        const rawDelayMins = Math.max(0, inClockMins - scheduledEntMins);
        const tardanzaEntrada = rawDelayMins > 15 ? rawDelayMins : 0;

        // Punto 2: Nueva regla de entradas anticipadas
        // Si llega > 15 min antes, se reconocen los minutos anticipados. Si llega <= 15 min antes, 0.
        const rawEarlyMins = Math.max(0, scheduledEntMins - inClockMins);
        const earlyExtraMins = rawEarlyMins > 15 ? rawEarlyMins : 0;

        if (checkOut) {
          const outHour = getDRHour(checkOut.timestamp);
          const outMinute = getDRMinute(checkOut.timestamp);
          const outDay = getDRDayOfWeek(checkOut.timestamp);
          const outClockMins = outHour * 60 + outMinute;

          // Duración trabajada en minutos de reloj consistentes con lo visualizado en tabla
          dayWorkedMins = Math.max(0, outClockMins - inClockMins);

          // Cierre oficial de salón según día de la semana (hora República Dominicana):
          // - Sábados: corte de cierre 6:00 PM (18:00 = 1080 min)
          // - Domingos: corte de cierre 5:00 PM (17:00 = 1020 min)
          // - Lunes a Viernes: corte de cierre 8:00 PM (20:00 = 1200 min)
          const closingCutoffMins = (outDay === 'Sat') ? (18 * 60) : (outDay === 'Sun') ? (17 * 60) : (20 * 60);

          let salidaAnticipada = 0;
          let isEarlyExit = false;
          let extraAtExit = 0;

          if (scheduledSalMins > closingCutoffMins) {
            if (outClockMins >= closingCutoffMins) {
              salidaAnticipada = 0;
              isEarlyExit = false;
              extraAtExit = Math.max(0, outClockMins - scheduledSalMins);
            } else {
              salidaAnticipada = scheduledSalMins - outClockMins;
              isEarlyExit = true;
              extraAtExit = 0;
            }
          } else {
            if (outClockMins >= scheduledSalMins) {
              salidaAnticipada = 0;
              isEarlyExit = false;
              extraAtExit = outClockMins - scheduledSalMins;
            } else {
              salidaAnticipada = scheduledSalMins - outClockMins;
              isEarlyExit = true;
              extraAtExit = 0;
            }
          }

          // Punto 1: Completar la jornada antes de generar extras:
          // El tiempo posterior a la salida (extraAtExit) primero debe compensar la llegada tardía (rawDelayMins),
          // incluso si estuvo dentro de la tolerancia de 15 minutos.
          const delayCompensatedAtExit = Math.min(rawDelayMins, extraAtExit);
          const netLateness = rawDelayMins > 15 ? Math.max(0, rawDelayMins - delayCompensatedAtExit) : 0;
          if (delayCompensatedAtExit > 0 && rawDelayMins > 15) compensatedDaysCount += 1;

          // Descuento neto del día:
          dayLatenessMins = netLateness + salidaAnticipada;
          totalLateness += dayLatenessMins;

          // Horas extras del día = entrada anticipada reconocida (>15m) + excedente a la salida tras compensar rawDelayMins
          const extraAfterExit = !isEarlyExit ? Math.max(0, extraAtExit - rawDelayMins) : 0;
          dayOvertimeMins = earlyExtraMins + extraAfterExit;
          totalOvertime += dayOvertimeMins;

          if (dayLatenessMins === 0) {
            if (dayOvertimeMins > 0 && rawDelayMins > 0) {
              dayStatus = 'Compensada + Horas extras';
              dayStatusType = 'overtime';
            } else if (dayOvertimeMins > 0) {
              dayStatus = 'Horas extras';
              dayStatusType = 'overtime';
            } else if (rawDelayMins > 0 && rawDelayMins <= 15) {
              dayStatus = 'Tolerancia matutina';
              dayStatusType = 'complete';
            } else if (rawDelayMins > 15 && delayCompensatedAtExit >= rawDelayMins) {
              dayStatus = 'Tardanza compensada';
              dayStatusType = 'complete';
            } else {
              dayStatus = 'Completo';
              dayStatusType = 'complete';
            }
          } else if (netLateness > 0 && isEarlyExit) {
            dayStatus = 'Tardanza y salida anticipada';
            dayStatusType = 'tardy';
          } else if (netLateness > 0) {
            dayStatus = 'Tardanza';
            dayStatusType = 'tardy';
          } else {
            dayStatus = 'Salida Temprana';
            dayStatusType = 'tardy';
          }
        } else {
          // Check-in only (en turno o falta salida)
          dayLatenessMins = tardanzaEntrada;
          totalLateness += dayLatenessMins;
          if (dateStr === todayDRStr) {
            dayStatus = isTardyCheckIn ? 'Tardanza (en turno)' : 'En turno';
            dayStatusType = isTardyCheckIn ? 'tardy' : 'complete';
          } else {
            dayStatus = isTardyCheckIn ? 'Tardanza (falta salida)' : 'Falta Salida';
            dayStatusType = 'incomplete';
          }
        }
      }

      dailyBreakdown.push({
        dateStr,
        formattedDate: shortDayFormat,
        dayName: rawDayName,
        assignedSchedule: assignedScheduleStr,
        checkInTime: checkInStr,
        checkOutTime: checkOutStr,
        latenessMinutes: dayLatenessMins,
        overtimeMinutes: dayOvertimeMins,
        descansoMinutes: dayDescansoMins,
        workedMinutes: dayWorkedMins,
        status: dayStatus,
        statusType: dayStatusType,
        hasMultiplePunches,
        punchCount,
        isHoliday: Boolean(matchingHoliday),
        holidayName: matchingHoliday?.name || null
      });
    });

    const punctualCheckins = Math.max(0, totalCheckins - tardyCheckins);
    const punctualityRate = totalCheckins > 0 ? Math.round((punctualCheckins / totalCheckins) * 100) : 100;

    return {
      ...emp,
      daysWorked,
      totalLateness,
      totalOvertime,
      totalDescanso,
      absencesCount,
      punctualityRate,
      tardyCheckins,
      compensatedDaysCount,
      holidayHoursWorked: Math.round(holidayHoursWorked * 10) / 10,
      holidayPayAmount: Math.round(holidayPayAmount * 100) / 100,
      holidayRecords,
      dailyBreakdown
    };
  };

  const handlePrintPayroll = () => {
    // 1. Gather all payroll metrics dynamically per employee in range
    const computedPayroll = employees.map(emp => {
      const empLogs = logs.filter(log => String(log.employee_id) === String(emp.id));
      return computeDetailedPayroll(emp, empLogs);
    });

    // 2. Filter list based on search term, filters, and parent search filters
    const filteredPayroll = computedPayroll.filter(p => {
      // Parent employee filter integration
      if (filters.employeeId && String(p.id) !== String(filters.employeeId)) return false;
      // Local name text search
      if (payrollSearch && !p.nombre.toLowerCase().includes(payrollSearch.toLowerCase())) return false;
      // Local status filters
      if (payrollFilter === 'tardy' && p.totalLateness === 0) return false;
      if (payrollFilter === 'overtime' && p.totalOvertime === 0) return false;
      if (payrollFilter === 'absent' && p.absencesCount === 0) return false;
      
      // Localidad filter integration
      if (filters.salonId && String(p.salon_id) !== String(filters.salonId)) return false;
      
      return true;
    });

    const activeSalon = salons.find(s => String(s.id) === String(effectiveSalonId));
    const salonName = activeSalon ? activeSalon.name.replace('Abatte Peluquería ', '') : (!isGlobalAdmin && userSalonId ? 'Mi Sucursal' : 'Todas las sucursales');
    
    const startStr = filters.startDate ? new Date(filters.startDate + 'T00:00:00').toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A';
    const endStr = filters.endDate ? new Date(filters.endDate + 'T00:00:00').toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A';
    const generationDate = new Date().toLocaleString('es-DO', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });

    const formatMins = (mins) => {
      if (!mins) return '0 min';
      const hrs = Math.floor(mins / 60);
      const remaining = mins % 60;
      if (hrs > 0) {
        return `${hrs}h ${remaining}m`;
      }
      return `${mins} min`;
    };

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert("Por favor, permite las ventanas emergentes para generar el PDF del reporte.");
      return;
    }

    printWindow.document.open();
    printWindow.document.write(`
      <html>
        <head>
          <title>Reporte de Nómina - Asistencia</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
            
            body {
              font-family: 'Plus Jakarta Sans', sans-serif;
              color: #0f172a;
              background: #ffffff;
              padding: 40px;
              margin: 0;
              line-height: 1.5;
            }
            
            .header-container {
              display: flex;
              justify-content: space-between;
              align-items: center;
              border-bottom: 3px solid #0f172a;
              padding-bottom: 16px;
              margin-bottom: 24px;
            }
            
            .logo-brand {
              font-size: 22px;
              font-weight: 900;
              letter-spacing: 0.05em;
              color: #0f172a;
            }
            
            .logo-sub {
              font-size: 22px;
              font-weight: 300;
              letter-spacing: 0.05em;
              color: #475569;
              margin-left: 4px;
            }
            
            .report-meta {
              text-align: right;
            }
            
            .report-tag {
              display: inline-block;
              background: #f1f5f9;
              color: #475569;
              font-size: 9px;
              font-weight: 800;
              padding: 3px 8px;
              border-radius: 4px;
              letter-spacing: 0.05em;
              margin-bottom: 4px;
            }
            
            .report-date {
              display: block;
              font-size: 11px;
              color: #64748b;
              font-weight: 500;
            }
            
            .main-title {
              font-size: 18px;
              font-weight: 800;
              color: #0f172a;
              margin: 0 0 4px 0;
              letter-spacing: -0.02em;
              text-transform: uppercase;
            }
            
            .subtitle {
              font-size: 12px;
              color: #64748b;
              margin: 0 0 24px 0;
              font-weight: 550;
            }

            .meta-grid {
              display: grid;
              grid-template-columns: repeat(4, 1fr);
              gap: 16px;
              margin-bottom: 30px;
              background: #f8fafc;
              padding: 16px 20px;
              border-radius: 12px;
              border: 1px solid #e2e8f0;
            }
            
            .meta-item {
              display: flex;
              flex-direction: column;
            }
            
            .meta-label {
              font-size: 9px;
              font-weight: 800;
              color: #64748b;
              text-transform: uppercase;
              letter-spacing: 0.05em;
              margin-bottom: 4px;
            }
            
            .meta-value {
              font-size: 13px;
              font-weight: 700;
              color: #0f172a;
            }
            
            table {
              width: 100%;
              border-collapse: collapse;
              margin-bottom: 35px;
            }
            
            tr {
              page-break-inside: avoid;
            }
            
            thead tr {
              background: #f8fafc;
            }
            
            th {
              padding: 12px 14px;
              font-size: 10px;
              font-weight: 800;
              color: #475569;
              text-transform: uppercase;
              letter-spacing: 0.05em;
              text-align: left;
              border-top: 1px solid #cbd5e1;
              border-bottom: 2px solid #cbd5e1;
            }
            
            td {
              padding: 12px 14px;
              font-size: 12px;
              border-bottom: 1px solid #e2e8f0;
              color: #334155;
              white-space: nowrap;
            }
            
            td.emp-cell {
              white-space: normal;
            }
            
            tr:nth-child(even) {
              background: #fafafb;
            }
            
            .emp-name {
              font-weight: 800;
              color: #09090b;
            }
            
            .emp-id {
              font-size: 10px;
              color: #94a3b8;
              font-weight: 500;
              margin-top: 2px;
            }
            
            .badge-tardy {
              background: #fff7ed;
              color: #c2410c;
              border: 1px solid #ffedd5;
              padding: 4px 8px;
              border-radius: 6px;
              font-weight: 700;
              font-size: 11px;
              display: inline-block;
            }
            
            .badge-overtime {
              background: #f0fdf4;
              color: #166534;
              border: 1px solid #dcfce7;
              padding: 4px 8px;
              border-radius: 6px;
              font-weight: 700;
              font-size: 11px;
              display: inline-block;
            }
            
            .badge-absences {
              background: #fef2f2;
              color: #991b1b;
              border: 1px solid #fee2e2;
              padding: 4px 8px;
              border-radius: 6px;
              font-weight: 700;
              font-size: 11px;
              display: inline-block;
            }

            .text-muted {
              color: #94a3b8;
              font-weight: 500;
            }

            .rate-pill {
              padding: 4px 10px;
              border-radius: 99px;
              font-weight: 800;
              font-size: 11px;
              text-align: center;
              display: inline-block;
            }

            .rate-excellent {
              background: #dcfce7;
              color: #15803d;
              border: 1px solid #bbf7d0;
            }
            
            .rate-warning {
              background: #fef3c7;
              color: #b45309;
              border: 1px solid #fde68a;
            }
            
            .rate-danger {
              background: #fee2e2;
              color: #b91c1c;
              border: 1px solid #fca5a5;
            }

            .signature-section {
              margin-top: 50px;
              display: grid;
              grid-template-columns: repeat(2, 1fr);
              gap: 40px;
              page-break-inside: avoid;
            }
            
            .signature-box {
              text-align: center;
            }
            
            .signature-line {
              border-top: 1.5px solid #cbd5e1;
              width: 200px;
              margin: 35px auto 6px auto;
            }
            
            .signature-title {
              font-size: 11px;
              color: #64748b;
              font-weight: 700;
            }
            
            .footer {
              margin-top: 50px;
              font-size: 10px;
              color: #94a3b8;
              text-align: center;
              border-top: 1px solid #f1f5f9;
              padding-top: 15px;
            }
          </style>
        </head>
        <body>
          <div class="header-container">
            <div class="logo-area">
              <span class="logo-brand">ABATTE</span><span class="logo-sub">PELUQUERÍA</span>
            </div>
            <div class="report-meta">
              <span class="report-tag">DOCUMENTO ADMINISTRATIVO</span>
              <span class="report-date">Generado: ${generationDate}</span>
            </div>
          </div>

          <h1 class="main-title">Resumen de Nómina y Asistencia</h1>
          <p class="subtitle">Reporte detallado de horas extras, tardanzas, ausencias y puntualidad acumulada</p>
          
          <div class="meta-grid">
            <div class="meta-item">
              <span class="meta-label">Sucursal / Localidad</span>
              <span class="meta-value">${salonName}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">Período de Reporte</span>
              <span class="meta-value">${startStr} - ${endStr}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">Fecha Impresión</span>
              <span class="meta-value">${generationDate.split(',')[0]}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">Total Empleados</span>
              <span class="meta-value">${filteredPayroll.length}</span>
            </div>
          </div>
          
          <table>
            <thead>
              <tr>
                <th style="width: 25%;">Empleado</th>
                <th style="text-align: center;">Días Laborados</th>
                <th style="text-align: center;">Tardanza Total</th>
                <th style="text-align: center;">Horas Extra</th>
                <th style="text-align: center;">Descanso</th>
                <th style="text-align: center;">Ausencias</th>
                <th style="text-align: center;">Puntualidad</th>
              </tr>
            </thead>
            <tbody>
              ${filteredPayroll.map(p => {
                const rateClass = p.punctualityRate >= 90 ? 'rate-excellent' : (p.punctualityRate >= 75 ? 'rate-warning' : 'rate-danger');
                const latenessText = p.totalLateness > 0 
                  ? `<span class="badge-tardy">${formatMins(p.totalLateness)}</span>` 
                  : '<span class="text-muted">0 min</span>';
                const overtimeText = p.totalOvertime > 0 
                  ? `<span class="badge-overtime">${formatMins(p.totalOvertime)}</span>` 
                  : '<span class="text-muted">0 min</span>';
                const descansoText = p.totalDescanso > 0 
                  ? `<span class="badge-overtime" style="background:#faf5ff; color:#7e22ce; border-color:#f3e8ff;">${formatMins(p.totalDescanso)}</span>` 
                  : '<span class="text-muted">0 min</span>';
                const absencesContent = p.absencesCount > 0 
                  ? `<span class="badge-absences">${p.absencesCount}</span>` 
                  : '<span class="text-muted">0</span>';

                return `
                  <tr>
                    <td class="emp-cell">
                      <div class="emp-name">${p.nombre}</div>
                      <div class="emp-id">ID: ${p.id}</div>
                    </td>
                    <td style="text-align: center; font-weight: 700;">${p.daysWorked} días</td>
                    <td style="text-align: center;">${latenessText}</td>
                    <td style="text-align: center;">${overtimeText}</td>
                    <td style="text-align: center;">${descansoText}</td>
                    <td style="text-align: center;">${absencesContent}</td>
                    <td style="text-align: center;">
                      <span class="rate-pill ${rateClass}">${p.punctualityRate}%</span>
                    </td>
                  </tr>
                `;
              }).join('')}
              ${filteredPayroll.length === 0 ? `
                <tr>
                  <td colspan="6" style="text-align: center; padding: 30px; color: #94a3b8; font-weight: 600;">
                    No se encontraron empleados que coincidan con los filtros.
                  </td>
                </tr>
              ` : ''}
            </tbody>
          </table>
          
          <div class="signature-section">
            <div class="signature-box">
              <div class="signature-line"></div>
              <span class="signature-title">Preparado Por (Gestión Humana)</span>
            </div>
            <div class="signature-box">
              <div class="signature-line"></div>
              <span class="signature-title">Autorizado Por (Administración)</span>
            </div>
          </div>
          
          <div class="footer">
            Este reporte es confidencial y para uso exclusivo administrativo de Abatte Peluquería.
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    setTimeout(() => {
      printWindow.print();
    }, 1000);
  };

  const handleSyncToPayroll = async () => {
    try {
      setSyncingPayroll(true);
      const periods = await dataService.getPayrollPeriods();
      if (!periods || periods.length === 0) {
        alert("No se encontraron períodos de nómina registrados. Por favor cree o active un período en el módulo de Nómina.");
        return;
      }

      // Buscar períodos editables (no aprobados/cerrados)
      const activePeriods = periods.filter(p => p.status !== 'Aprobada' && p.is_immutable !== 1);
      if (activePeriods.length === 0) {
        alert("Todas las nóminas registradas están aprobadas y cerradas. Debe crear un nuevo período o abrir un borrador para sincronizar asistencia.");
        return;
      }

      // Buscar período que coincida con el rango de fechas actual o tomar el más reciente activo
      let targetPeriod = activePeriods.find(p => {
        const pStart = p.start_date ? p.start_date.slice(0, 10) : '';
        const pEnd = p.end_date ? p.end_date.slice(0, 10) : '';
        return (filters.startDate >= pStart && filters.startDate <= pEnd) || (filters.endDate >= pStart && filters.endDate <= pEnd);
      });

      if (!targetPeriod) {
        targetPeriod = activePeriods[0];
      }

      const confirmMsg = `¿Deseas alimentar la plantilla de nómina para el período "${targetPeriod.period_name || 'Nómina'}" (${targetPeriod.start_date?.slice(0, 10)} al ${targetPeriod.end_date?.slice(0, 10)}) con las Horas Extras, Tardanzas y Asistencias reales calculadas?`;
      if (!window.confirm(confirmMsg)) {
        return;
      }

      const res = await dataService.syncPayrollRealData(targetPeriod.id);
      if (res && res.success) {
        alert(`¡Plantilla de nómina alimentada exitosamente! Se cargaron las Horas Extras, Tardanzas netas y Asistencias de ${res.items?.length || ''} colaboradores en "${targetPeriod.period_name}".`);
      } else {
        alert("Resultado de sincronización: " + (res?.message || res?.error || 'Datos sincronizados exitosamente.'));
      }
    } catch (err) {
      console.error("Error syncing attendance to payroll:", err);
      alert("Error al alimentar la plantilla de nómina: " + err.message);
    } finally {
      setSyncingPayroll(false);
    }
  };

  const getTodayStatus = (emp) => {
    // Determine the current weekday name in America/Santo_Domingo timezone
    const dayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santo_Domingo', weekday: 'long' });
    const enToEsDay = {
      'Sunday': 'Domingo',
      'Monday': 'Lunes',
      'Tuesday': 'Martes',
      'Wednesday': 'Miércoles',
      'Thursday': 'Jueves',
      'Friday': 'Viernes',
      'Saturday': 'Sábado'
    };
    const todayName = enToEsDay[dayFormatter.format(new Date())] || 'Lunes';

    // Format today's date in YYYY-MM-DD format using America/Santo_Domingo timezone
    const todayDRStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });

    // Check if there is an active override today for this employee
    const activeOverride = overridesList.find(o => {
      if (String(o.employee_id) !== String(emp.id) || o.status !== 'Activo') return false;
      if (!o.date) return false;
      const overrideDateStr = getDRDateKey(o.date);
      return overrideDateStr === todayDRStr;
    });

    let isWorkingDay = false;
    let empDailyHoraEntrada = emp.hora_entrada;
    let empDailyHoraSalida = emp.hora_salida;

    if (activeOverride) {
      const isRestOverride = !activeOverride.new_hora_entrada || activeOverride.new_hora_entrada === '00:00:00' || 
        (activeOverride.reason && (activeOverride.reason.toLowerCase().includes('libre') || activeOverride.reason.toLowerCase().includes('descanso')));
      if (isRestOverride) {
        isWorkingDay = false;
        empDailyHoraEntrada = null;
        empDailyHoraSalida = null;
      } else {
        isWorkingDay = true;
        empDailyHoraEntrada = activeOverride.new_hora_entrada;
        empDailyHoraSalida = activeOverride.new_hora_salida;
      }
    } else {
      if (emp.dias_laborables && emp.dias_laborables.trim().startsWith('{')) {
        try {
          const parsedSchedule = JSON.parse(emp.dias_laborables);
          const normalizedToday = normalizeDayName(todayName);
          const matchingKey = Object.keys(parsedSchedule).find(k => normalizeDayName(k) === normalizedToday);
          const daySched = matchingKey ? parsedSchedule[matchingKey] : null;
          if (daySched && daySched.entrada && daySched.salida) {
            isWorkingDay = true;
            empDailyHoraEntrada = daySched.entrada;
            empDailyHoraSalida = daySched.salida;
          }
        } catch (e) {
          console.error("Error parsing daily schedule JSON in getTodayStatus:", e);
        }
      } else {
        const workingDays = (emp.dias_laborables || '').split(',');
        const normalizedToday = normalizeDayName(todayName);
        isWorkingDay = emp.dias_laborables && workingDays.some(d => normalizeDayName(d) === normalizedToday);
      }
    }

    // 1. Check today's logs chronologically (first = entry, last = exit; handles multiple punches & single late checkout)
    const todayPunches = todayLogs.filter(log => String(log.employee_id) === String(emp.id));
    const { checkIn, checkOut, hasMultiplePunches, punchCount } = resolveDayPunches(
      todayPunches,
      isWorkingDay ? empDailyHoraEntrada : null,
      isWorkingDay ? empDailyHoraSalida : null
    );

    if (checkIn) {
      let checkInExtraMinutes = 0;
      if (empDailyHoraEntrada) {
        try {
          const [entH, entM] = empDailyHoraEntrada.split(':').map(Number);
          const checkInDate = new Date(checkIn.timestamp);
          const checkInDRStr = checkInDate.toLocaleString('en-US', { timeZone: 'America/Santo_Domingo' });
          const checkInDR = new Date(checkInDRStr);
          
          const scheduledEntryDR = new Date(checkInDRStr);
          scheduledEntryDR.setHours(entH, entM, 0, 0);

          const diffMs = scheduledEntryDR - checkInDR;
          const earlyMinutes = diffMs / (1000 * 60);
          const grace = emp.tolerancia_minutos !== null && emp.tolerancia_minutos !== undefined ? emp.tolerancia_minutos : 15;

          if (earlyMinutes > grace) {
            checkInExtraMinutes = Math.floor(earlyMinutes);
          }
        } catch (err) {
          console.error("Error calculating checkInExtraMinutes:", err);
        }
      }

      return {
        status: checkIn.status === 'Tardanza' ? 'Tardanza' : 'Presente',
        latenessMinutes: checkIn.lateness_minutes || 0,
        extraMinutes: checkOut ? (checkOut.extra_minutes || 0) : 0,
        time: new Date(checkIn.timestamp).toLocaleTimeString('es-DO', { timeZone: 'America/Santo_Domingo', hour: '2-digit', minute: '2-digit' }),
        outTime: checkOut ? new Date(checkOut.timestamp).toLocaleTimeString('es-DO', { timeZone: 'America/Santo_Domingo', hour: '2-digit', minute: '2-digit' }) : null,
        color: checkIn.status === 'Tardanza' ? '#d97706' : '#16a34a',
        bg: checkIn.status === 'Tardanza' ? '#fef3c7' : '#dcfce7',
        border: checkIn.status === 'Tardanza' ? '#fde68a' : '#bbf7d0',
        expectedEntrada: empDailyHoraEntrada,
        expectedSalida: empDailyHoraSalida,
        checkInExtraMinutes,
        hasMultiplePunches,
        punchCount
      };
    }

    if (!isWorkingDay) {
      return {
        status: 'No Laborable',
        time: null,
        color: '#64748b',
        bg: '#f1f5f9',
        border: '#e2e8f0',
        expectedEntrada: null,
        expectedSalida: null
      };
    }

    // 3. Check if shift start time + tolerance has passed
    if (empDailyHoraEntrada) {
      const [h, m, s] = empDailyHoraEntrada.split(':').map(Number);
      const nowDRStr = new Date().toLocaleString('en-US', { timeZone: 'America/Santo_Domingo' });
      const limitTime = new Date(nowDRStr);
      limitTime.setHours(h, m, s || 0, 0);
      const grace = emp.tolerancia_minutos !== null && emp.tolerancia_minutos !== undefined ? emp.tolerancia_minutos : 15;
      limitTime.setMinutes(limitTime.getMinutes() + grace);

      if (new Date(nowDRStr) > limitTime) {
        return {
          status: 'Ausente',
          time: null,
          color: '#dc2626',
          bg: '#fee2e2',
          border: '#fca5a5',
          expectedEntrada: empDailyHoraEntrada,
          expectedSalida: empDailyHoraSalida
        };
      }
    }

    return {
      status: 'Pendiente',
      time: null,
      color: '#2563eb',
      bg: '#dbeafe',
      border: '#bfdbfe',
      expectedEntrada: empDailyHoraEntrada,
      expectedSalida: empDailyHoraSalida
    };
  };

  const getScheduleForDay = (emp, dayName) => {
    let isWorking = false;
    let entrada = emp.hora_entrada;
    let salida = emp.hora_salida;

    if (emp.dias_laborables && emp.dias_laborables.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(emp.dias_laborables);
        const normalizedTarget = normalizeDayName(dayName);
        const matchingKey = Object.keys(parsed).find(k => normalizeDayName(k) === normalizedTarget);
        const daySched = matchingKey ? parsed[matchingKey] : null;
        if (daySched && daySched.entrada && daySched.salida) {
          isWorking = true;
          entrada = daySched.entrada;
          salida = daySched.salida;
        }
      } catch (e) {
        console.error("Error parsing schedule in weekly view:", e);
      }
    } else if (emp.dias_laborables) {
      const workingDays = (emp.dias_laborables || '').split(',');
      const normalizedTarget = normalizeDayName(dayName);
      isWorking = workingDays.some(d => normalizeDayName(d) === normalizedTarget);
    } else {
      isWorking = !!emp.hora_entrada;
    }

    return isWorking ? { entrada, salida } : null;
  };

  const getShiftBadgeStyles = (sched) => {
    if (!sched) {
      return {
        bg: '#f8fafc',
        color: '#94a3b8',
        border: '1px dashed #cbd5e1',
        label: 'Libre',
        fontWeight: 500
      };
    }
    
    const label = `${formatTimeShort(sched.entrada)} - ${formatTimeShort(sched.salida)}`;
    
    // Categorize shifts dynamically
    const isLate = sched.salida.startsWith('21:') || sched.salida.startsWith('20:') || sched.salida.startsWith('22:') || (sched.salida.includes && sched.salida.includes('PM') && (sched.salida.startsWith('9:') || sched.salida.startsWith('8:') || sched.salida.startsWith('10:')));
    const isHalfDay = sched.entrada.startsWith('08:') && (sched.salida.startsWith('12:') || sched.salida.startsWith('13:'));
    
    if (isLate) {
      return {
        bg: '#f3e8ff',
        color: '#6b21a8',
        border: '1px solid #e9d5ff',
        label,
        fontWeight: 750
      };
    }
    
    if (isHalfDay) {
      return {
        bg: '#fff7ed',
        color: '#c2410c',
        border: '1px solid #ffedd5',
        label,
        fontWeight: 750
      };
    }
    
    return {
      bg: '#f0fdf4',
      color: '#15803d',
      border: '1px solid #bbf7d0',
      label,
      fontWeight: 750
    };
  };

  const getCountBadgeStyles = (count) => {
    if (count === 0) {
      return {
        bg: '#fef2f2',
        color: '#b91c1c',
        border: '1px solid #fecaca',
        label: '0 personas'
      };
    }
    if (count <= 2) {
      return {
        bg: '#fffbeb',
        color: '#d97706',
        border: '1px solid #fde68a',
        label: `${count} ${count === 1 ? 'persona' : 'personas'}`
      };
    }
    return {
      bg: '#ecfdf5',
      color: '#047857',
      border: '1px solid #a7f3d0',
      label: `${count} personas`
    };
  };

  const filteredEmployees = effectiveSalonId
    ? employees.filter(emp => String(emp.salon_id) === String(effectiveSalonId))
    : employees;

  // Get all unique positions for the dropdown filter
  const uniquePositions = [...new Set(employees.map(emp => emp.rol || emp.posicion || emp.role_name || 'Personal').filter(Boolean))];

  const weeklyFilteredEmployees = employees.filter(emp => {
    const matchesSalon = !effectiveSalonId || String(emp.salon_id) === String(effectiveSalonId);
    const pos = emp.rol || emp.posicion || emp.role_name || 'Personal';
    const matchesPosition = !positionFilter || pos.toLowerCase().trim() === positionFilter.toLowerCase().trim();
    return matchesSalon && matchesPosition;
  });

  const todayStatuses = filteredEmployees.map(emp => ({ emp, result: getTodayStatus(emp) }));
  const totalCount = todayStatuses.length;
  const presentCount = todayStatuses.filter(s => s.result.status === 'Presente' || s.result.status === 'Tardanza').length;
  const absentCount = todayStatuses.filter(s => s.result.status === 'Ausente').length;
  const offCount = todayStatuses.filter(s => s.result.status === 'No Laborable').length;
  const pendingCount = todayStatuses.filter(s => s.result.status === 'Pendiente').length;

  // Filter out any phantom absences that might exist on days where the employee has a real punch
  const realPunchKeys = new Set(
    logs.filter(l => l.type === 'Check-In' || l.type === 'Check-Out')
        .map(l => `${l.employee_id}:${getDRDateKey(l.timestamp)}`)
  );
  const sanitizedLogs = logs.filter(l => {
    if (l.type === 'Ausencia') {
      const key = `${l.employee_id}:${getDRDateKey(l.timestamp)}`;
      return !realPunchKeys.has(key);
    }
    return true;
  });

  const itemsPerPage = 15;
  const indexOfLastLog = historyPage * itemsPerPage;
  const indexOfFirstLog = indexOfLastLog - itemsPerPage;
  const currentLogs = sanitizedLogs.slice(indexOfFirstLog, indexOfLastLog);
  const totalPages = Math.ceil(sanitizedLogs.length / itemsPerPage);

  const isAnyLoading = loading || todayLoading || pendingLoading;

  return (
    <div style={{ padding: isMobile ? '1rem' : '2rem', fontFamily: '"Plus Jakarta Sans", sans-serif', color: '#09090b' }}>
      
      {/* Header */}
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: isMobile ? 'flex-start' : 'center', 
        flexDirection: isMobile ? 'column' : 'row',
        gap: '1rem',
        marginBottom: isMobile ? '1.25rem' : '2rem' 
      }}>
        <div>
          <h2 style={{ fontSize: isMobile ? '1.35rem' : '1.5rem', fontWeight: 900, margin: 0 }}>Control de Asistencia</h2>
          <p style={{ fontSize: '0.85rem', color: '#64748b', margin: '0.25rem 0 0 0' }}>Historial y registros biométricos de poncheo del personal</p>
        </div>
        
        <button
          onClick={handleRefresh}
          disabled={isAnyLoading}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.6rem 1.2rem',
            background: 'white',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            fontSize: '0.85rem',
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 2px 5px rgba(0,0,0,0.02)',
            width: isMobile ? '100%' : 'auto',
            justifyContent: 'center'
          }}
        >
          <RefreshCw size={16} className={isAnyLoading ? 'animate-spin' : ''} style={{ animation: isAnyLoading ? 'spin 1s linear infinite' : 'none' }} />
          Actualizar
        </button>
      </div>

      {/* Segmented SaaS Tab Navigation */}
      <div 
        style={{ 
          display: 'flex', 
          background: '#f1f5f9', 
          padding: '0.35rem', 
          borderRadius: '14px', 
          border: '1px solid #e2e8f0', 
          marginBottom: '1.75rem', 
          flexWrap: 'wrap',
          gap: '0.25rem',
          alignItems: 'center',
          boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.02)'
        }}
      >
        {[
          { id: 'payroll', label: 'Resumen Nómina & Totales', icon: Calculator, isImportant: true },
          { id: 'today', label: 'Estatus de Hoy', icon: CheckCircle2 },
          { id: 'history', label: 'Historial de Ponches', icon: Clock },
          { id: 'pending', label: 'Pendientes', icon: AlertTriangle, badge: pendingLogs.length },
          { id: 'weekly', label: 'Horario Semanal', icon: CalendarClock },
          { id: 'holidays', label: 'Días Feriados', icon: Palmtree },
          { id: 'overrides', label: 'Cambios Temporales', icon: Calendar }
        ].map((tab) => {
          const isActive = activeTab === tab.id;
          const IconComponent = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                background: isActive ? '#ffffff' : 'transparent',
                border: isActive ? '1px solid rgba(0,0,0,0.08)' : '1px solid transparent',
                color: isActive ? '#0f172a' : '#64748b',
                fontWeight: isActive ? 800 : 650,
                fontSize: '0.84rem',
                padding: '0.55rem 1.05rem',
                borderRadius: '10px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: isActive ? '0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.03)' : 'none',
                fontFamily: '"Plus Jakarta Sans", sans-serif'
              }}
              onMouseEnter={(e) => {
                if (!isActive) {
                  e.currentTarget.style.color = '#0f172a';
                  e.currentTarget.style.background = 'rgba(255,255,255,0.6)';
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive) {
                  e.currentTarget.style.color = '#64748b';
                  e.currentTarget.style.background = 'transparent';
                }
              }}
            >
              <IconComponent 
                size={16} 
                color={isActive ? (tab.id === 'holidays' ? '#059669' : (tab.id === 'pending' ? '#dc2626' : '#2563eb')) : '#94a3b8'} 
              />
              <span>{tab.label}</span>
              {Boolean(tab.badge && tab.badge > 0) && (
                <span 
                  style={{ 
                    background: isActive ? '#fee2e2' : '#fecaca', 
                    color: '#dc2626', 
                    padding: '0.1rem 0.45rem', 
                    borderRadius: '999px', 
                    fontSize: '0.72rem', 
                    fontWeight: 900,
                    lineHeight: '1.2'
                  }}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'today' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          {/* Today Holiday Banner Alert */}
          {(() => {
            const todayDRStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
            const todayHoliday = holidays.find(h => (h.is_active || h.is_active === 1) && (h.date === todayDRStr || h.date.startsWith(todayDRStr)));
            if (!todayHoliday) return null;
            return (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '1rem 1.5rem', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: '1rem', boxShadow: '0 4px 12px rgba(16, 185, 129, 0.1)' }}>
                <span style={{ fontSize: '1.75rem' }}>🌴</span>
                <div>
                  <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#047857' }}>
                    ¡Hoy es Día Feriado Oficial: {todayHoliday.name}!
                  </h4>
                  <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: '#065f46' }}>
                    Todo el personal que registre ponche de asistencia hoy computará automáticamente sus horas para pago con el recargo legal ({todayHoliday.rate_multiplier || 2.00}x) en Nómina.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Localidad Filter Bar */}
          <div style={{ display: 'flex', justifyContent: 'flex-start', alignItems: 'center', background: '#f8fafc', padding: '1rem 1.5rem', borderRadius: '16px', border: '1px solid #e2e8f0', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Localidad:</span>
              {!isGlobalAdmin && userSalonId ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.5rem 0.9rem', background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 800 }}>
                  <MapPin size={15} />
                  <span>{salons.find(s => String(s.id) === String(userSalonId))?.name?.replace('Abatte Peluquería ', '') || 'Mi Sucursal'}</span>
                </div>
              ) : (
                <select
                  name="salonId"
                  value={filters.salonId}
                  onChange={handleFilterChange}
                  style={{ padding: '0.5rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer', fontWeight: 700, color: '#09090b', minWidth: '220px' }}
                >
                  <option value="">Todas las localidades</option>
                  {salons.map(sal => (
                    <option key={sal.id} value={sal.id}>{sal.name.replace('Abatte Peluquería ', '')}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Summary counters */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem' }}>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '1.25rem', borderRadius: '16px', textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: '#64748b', textTransform: 'uppercase', fontWeight: 800 }}>Total Activos</span>
              <h3 style={{ fontSize: '2rem', fontWeight: 900, margin: '0.25rem 0 0 0', color: '#09090b' }}>{totalCount}</h3>
            </div>
            <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '1.25rem', borderRadius: '16px', textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: '#047857', textTransform: 'uppercase', fontWeight: 800 }}>Presentes</span>
              <h3 style={{ fontSize: '2rem', fontWeight: 900, margin: '0.25rem 0 0 0', color: '#065f46' }}>{presentCount}</h3>
            </div>
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '1.25rem', borderRadius: '16px', textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: '#b91c1c', textTransform: 'uppercase', fontWeight: 800 }}>Ausentes</span>
              <h3 style={{ fontSize: '2rem', fontWeight: 900, margin: '0.25rem 0 0 0', color: '#991b1b' }}>{absentCount}</h3>
            </div>
            <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', padding: '1.25rem', borderRadius: '16px', textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: '#1d4ed8', textTransform: 'uppercase', fontWeight: 800 }}>Pendientes</span>
              <h3 style={{ fontSize: '2rem', fontWeight: 900, margin: '0.25rem 0 0 0', color: '#1e40af' }}>{pendingCount}</h3>
            </div>
            <div style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', padding: '1.25rem', borderRadius: '16px', textAlign: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: '#475569', textTransform: 'uppercase', fontWeight: 800 }}>Día Libre</span>
              <h3 style={{ fontSize: '2rem', fontWeight: 900, margin: '0.25rem 0 0 0', color: '#334155' }}>{offCount}</h3>
            </div>
          </div>

          {/* Grid of employees status */}
          {todayLoading ? (
            <div style={{ padding: '5rem 3rem', textAlign: 'center', color: '#64748b', background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
              <RefreshCw size={28} className="animate-spin" style={{ margin: '0 auto 1.25rem', animation: 'spin 1s linear infinite', color: '#10b981' }} />
              <span style={{ fontWeight: 650, fontSize: '0.95rem' }}>Cargando estatus de asistencia de hoy...</span>
            </div>
          ) : todayStatuses.length === 0 ? (
            <div style={{ padding: '5rem 3rem', textAlign: 'center', color: '#64748b', background: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
              <span style={{ fontWeight: 650, fontSize: '0.95rem' }}>No hay empleados registrados en esta localidad.</span>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '1.25rem' }}>
              {todayStatuses.map(({ emp, result }) => (
                <div 
                  key={emp.id} 
                  style={{ 
                    background: 'white', 
                    border: '1px solid #e2e8f0', 
                    borderRadius: '16px', 
                    padding: '1.25rem', 
                    boxShadow: '0 4px 10px rgba(0,0,0,0.01)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '1rem',
                    position: 'relative'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '50%', overflow: 'hidden', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {emp.profile_photo ? (
                        <img src={emp.profile_photo} alt={emp.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <span style={{ fontSize: '1.2rem', fontWeight: 800, color: '#64748b' }}>{emp.nombre.charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800, color: '#09090b' }}>{emp.nombre}</h4>
                      <p style={{ margin: '0.1rem 0 0 0', fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>{emp.rol || emp.posicion || emp.role_name || 'Personal'}</p>
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <span style={{ fontSize: '0.7rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 800, display: 'block' }}>Horario Laboral</span>
                      <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>
                        {result.expectedEntrada && result.expectedSalida
                          ? `${format12h(result.expectedEntrada)} - ${format12h(result.expectedSalida)}`
                          : 'No Laborable'}
                      </span>
                    </div>
                    <span style={{
                      padding: '0.35rem 0.75rem',
                      borderRadius: '99px',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                      color: result.color,
                      background: result.bg,
                      border: `1px solid ${result.border}`
                    }}>
                      {result.status === 'Tardanza' && result.latenessMinutes > 0
                        ? `Tardanza (+${result.latenessMinutes} min)`
                        : result.status}
                    </span>
                  </div>

                  {result.time && (
                    <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '0.5rem 0.75rem', fontSize: '0.75rem', color: '#475569', fontWeight: 650, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>
                        Entrada: <strong style={{ color: '#09090b' }}>{result.time}</strong>
                        {(!result.outTime && result.checkInExtraMinutes > 0) && (
                          <span style={{ color: '#16a34a', fontWeight: 800, marginLeft: '6px' }} title="Tiempo Extra por Entrada Anticipada">
                            (+{result.checkInExtraMinutes}m Extra)
                          </span>
                        )}
                      </span>
                      {result.outTime && (
                        <span>
                          Salida: <strong style={{ color: '#09090b' }}>{result.outTime}</strong>
                          {result.extraMinutes > 0 && <span style={{ color: '#16a34a', fontWeight: 800, marginLeft: '4px' }} title="Horas Extras">(+{result.extraMinutes}m Extra)</span>}
                        </span>
                      )}
                    </div>
                  )}
                  {result.hasMultiplePunches && (
                    <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#4338ca', background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: '8px', padding: '0.3rem 0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', alignSelf: 'flex-start' }}>
                      <span>🔄 Múltiples ponches ({result.punchCount}) · 1ra Entrada / Últ. Salida</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'pending' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Filters Box */}
          <div style={{ background: 'white', border: '1px solid #e2e8f0', padding: '1.5rem', borderRadius: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.25rem', marginBottom: '1rem', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha Inicio</label>
              <input
                type="date"
                name="startDate"
                value={filters.startDate}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha Fin</label>
              <input
                type="date"
                name="endDate"
                value={filters.endDate}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado</label>
              <select
                name="employeeId"
                value={filters.employeeId}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
              >
                <option value="">Todos los empleados</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Localidad</label>
              {!isGlobalAdmin && userSalonId ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.6rem 1rem', background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 800 }}>
                  <MapPin size={15} />
                  <span>{salons.find(s => String(s.id) === String(userSalonId))?.name?.replace('Abatte Peluquería ', '') || 'Mi Sucursal'}</span>
                </div>
              ) : (
                <select
                  name="salonId"
                  value={filters.salonId}
                  onChange={handleFilterChange}
                  style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
                >
                  <option value="">Todas las localidades</option>
                  {salons.map(sal => (
                    <option key={sal.id} value={sal.id}>{sal.name.replace('Abatte Peluquería ', '')}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Pending Logs List */}
          <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
            {pendingLoading ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
                <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 1rem', animation: 'spin 1s linear infinite' }} />
                <span>Cargando registros pendientes...</span>
              </div>
            ) : pendingLogs.length === 0 ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
                <Check size={32} style={{ color: '#16a34a', margin: '0 auto 1rem' }} />
                <h4 style={{ margin: 0, fontWeight: 800, color: '#09090b' }}>¡Todo al día!</h4>
                <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.85rem' }}>No hay registros de ponches pendientes para el periodo seleccionado.</p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '1rem', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado</th>
                      <th style={{ padding: '1rem', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha</th>
                      <th style={{ padding: '1rem', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Horario Teórico</th>
                      <th style={{ padding: '1rem', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Incidencia</th>
                      <th style={{ padding: '1rem', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Ponches Actuales</th>
                      <th style={{ padding: '1rem', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', textAlign: 'center' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingLogs.map((record) => {
                      const recordKey = `${record.employeeId}:${record.date}`;
                      
                      let badgeBg = '#fef2f2';
                      let badgeColor = '#dc2626';
                      let badgeLabel = 'Falta Entrada y Salida';
                      
                      if (record.incidentType === 'missing_checkin') {
                        badgeBg = '#fff7ed';
                        badgeColor = '#c2410c';
                        badgeLabel = 'Falta Entrada';
                      } else if (record.incidentType === 'missing_checkout') {
                        badgeBg = '#fff7ed';
                        badgeColor = '#c2410c';
                        badgeLabel = 'Falta Salida';
                      }

                      return (
                        <tr key={recordKey} style={{ borderBottom: '1px solid #e2e8f0' }} className="hover-row">
                          <td style={{ padding: '1rem' }}>
                            <span style={{ fontWeight: 800, color: '#09090b', display: 'block' }}>{record.employeeName}</span>
                            <span style={{ fontSize: '0.75rem', color: '#64748b' }}>ID: {record.employeeId}</span>
                          </td>
                          <td style={{ padding: '1rem', fontWeight: 700, fontSize: '0.85rem' }}>
                            {formatDRDate(record.date)}
                          </td>
                          <td style={{ padding: '1rem', fontSize: '0.85rem', color: '#475569' }}>
                            {record.scheduledIn ? `${format12h(record.scheduledIn)} - ${format12h(record.scheduledOut)}` : 'No configurado'}
                          </td>
                          <td style={{ padding: '1rem' }}>
                            <span style={{ background: badgeBg, color: badgeColor, padding: '0.3rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                              {badgeLabel}
                            </span>
                          </td>
                          <td style={{ padding: '1rem', fontSize: '0.8rem', color: '#475569' }}>
                            <div>Entrada: <strong>{record.checkIn ? format12h(record.checkIn.time) : '--'}</strong></div>
                            <div>Salida: <strong>{record.checkOut ? format12h(record.checkOut.time) : '--'}</strong></div>
                          </td>
                          <td style={{ padding: '1rem', display: 'flex', gap: '0.5rem', justifyContent: 'center', alignItems: 'center' }}>
                            <button
                              onClick={() => handleOpenAdjustModal(record)}
                              style={{
                                background: '#10b981',
                                color: 'white',
                                border: 'none',
                                padding: '0.4rem 0.8rem',
                                borderRadius: '8px',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}
                            >
                              Regularizar
                            </button>
                            <button
                              onClick={() => handleNotifyPending(record)}
                              disabled={notifyingRecordId === recordKey}
                              style={{
                                background: '#ffffff',
                                color: '#ef4444',
                                border: '1px solid #fee2e2',
                                padding: '0.4rem 0.8rem',
                                borderRadius: '8px',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}
                            >
                              {notifyingRecordId === recordKey ? (
                                <RefreshCw size={12} className="animate-spin" style={{ animation: 'spin 1s linear infinite' }} />
                              ) : (
                                'Aviso'
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'weekly' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Filters Bar & Print Button */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc', padding: '1rem 1.5rem', borderRadius: '16px', border: '1px solid #e2e8f0', gap: '1.5rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Localidad:</span>
                {!isGlobalAdmin && userSalonId ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.5rem 0.9rem', background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 800 }}>
                    <MapPin size={15} />
                    <span>{salons.find(s => String(s.id) === String(userSalonId))?.name?.replace('Abatte Peluquería ', '') || 'Mi Sucursal'}</span>
                  </div>
                ) : (
                  <select
                    name="salonId"
                    value={filters.salonId}
                    onChange={handleFilterChange}
                    style={{ padding: '0.5rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer', fontWeight: 700, color: '#09090b', minWidth: '200px' }}
                  >
                    <option value="">Todas las localidades</option>
                    {salons.map(sal => (
                      <option key={sal.id} value={sal.id}>{sal.name.replace('Abatte Peluquería ', '')}</option>
                    ))}
                  </select>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Posición / Rol:</span>
                <select
                  value={positionFilter}
                  onChange={(e) => setPositionFilter(e.target.value)}
                  style={{ padding: '0.5rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer', fontWeight: 700, color: '#09090b', minWidth: '200px' }}
                >
                  <option value="">Todas las posiciones</option>
                  {uniquePositions.map(pos => (
                    <option key={pos} value={pos}>{pos}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Print Button */}
            <button
              onClick={() => window.print()}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                background: '#09090b',
                color: 'white',
                border: 'none',
                padding: '0.6rem 1.25rem',
                borderRadius: '10px',
                fontSize: '0.85rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 2px 5px rgba(0,0,0,0.1)',
                transition: 'all 0.15s ease'
              }}
              className="no-print"
            >
              <Printer size={16} />
              Imprimir Horario
            </button>
          </div>

          {/* Turn colors Legend Row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap', padding: '0 0.5rem', fontSize: '0.78rem', color: '#475569', fontWeight: 650 }} className="no-print">
            <span style={{ fontWeight: 850, textTransform: 'uppercase', fontSize: '0.7rem', color: '#64748b' }}>Leyenda de Turnos:</span>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ width: '12px', height: '12px', borderRadius: '4px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}></span>
              <span>Día Completo (8h)</span>
            </div>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ width: '12px', height: '12px', borderRadius: '4px', background: '#fff7ed', border: '1px solid #ffedd5' }}></span>
              <span>Medio Día (4h - 6h)</span>
            </div>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ width: '12px', height: '12px', borderRadius: '4px', background: '#f3e8ff', border: '1px solid #e9d5ff' }}></span>
              <span>Tarde / Noche</span>
            </div>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ width: '12px', height: '12px', borderRadius: '4px', background: '#f8fafc', border: '1px dashed #cbd5e1' }}></span>
              <span>Día Libre</span>
            </div>
          </div>

          {/* Weekly Schedule Grid Table & Print Area Wrapper */}
          <div id="weekly-schedule-print-area" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Title visible only in print */}
            <div className="print-only" style={{ display: 'none', marginBottom: '1.5rem', borderBottom: '2px solid #cbd5e1', paddingBottom: '0.75rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 900, color: '#09090b' }}>Plan Beauty RD</h2>
              <h3 style={{ margin: '0.25rem 0 0 0', fontSize: '1.1rem', fontWeight: 700, color: '#475569' }}>Horario de Trabajo Semanal</h3>
              <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.8rem', color: '#64748b', fontWeight: 650 }}>
                {filters.salonId ? `Sucursal: ${salons.find(s => String(s.id) === String(filters.salonId))?.name || ''}` : 'Todas las sucursales'}
                {positionFilter ? ` | Posición: ${positionFilter}` : ''}
              </p>
            </div>

            <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '20px', overflow: 'hidden', boxShadow: '0 4px 15px rgba(0,0,0,0.02)' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ background: 'linear-gradient(to right, #f8fafc, #f1f5f9)', borderBottom: '2px solid #cbd5e1', color: '#475569', fontWeight: 800 }}>
                    <th style={{ padding: '1rem 1.25rem', width: '170px', letterSpacing: '0.05em', textTransform: 'uppercase', fontSize: '0.72rem' }}>Empleado</th>
                    {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(day => (
                      <th key={day} style={{ padding: '1rem 0.5rem', textAlign: 'center', letterSpacing: '0.05em', textTransform: 'uppercase', fontSize: '0.72rem' }}>{day}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {weeklyFilteredEmployees.map(emp => {
                    return (
                      <tr key={emp.id} style={{ borderBottom: '1px solid #f1f5f9', transition: 'all 0.15s ease' }} className="hover-row">
                        {/* Employee Name & Position Column */}
                        <td style={{ padding: '0.75rem 1.25rem', fontWeight: 700 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            <div className="no-print" style={{ 
                              width: '30px', 
                              height: '30px', 
                              borderRadius: '50%', 
                              overflow: 'hidden',
                              background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', 
                              color: 'white', 
                              display: 'flex', 
                              alignItems: 'center', 
                              justify: 'center', 
                              fontWeight: 800, 
                              fontSize: '0.8rem', 
                              flexShrink: 0,
                              boxShadow: '0 2px 4px rgba(16, 185, 129, 0.2)',
                              border: '1px solid #e2e8f0'
                            }}>
                              {emp.profile_photo ? (
                                <img src={emp.profile_photo} alt={emp.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                emp.nombre.charAt(0).toUpperCase()
                              )}
                            </div>
                            <div>
                              <div style={{ color: '#09090b', whiteSpace: 'nowrap', fontSize: '0.85rem', fontWeight: 800 }}>{emp.nombre.split(' ')[0]} {emp.nombre.split(' ')[1] || ''}</div>
                              <div className="no-print" style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 600 }}>{emp.rol || emp.posicion || emp.role_name || 'Personal'}</div>
                            </div>
                          </div>
                        </td>

                        {/* Week Days Columns */}
                        {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(day => {
                          const sched = getScheduleForDay(emp, day);
                          const styles = getShiftBadgeStyles(sched);
                          return (
                            <td key={day} style={{ padding: '0.75rem 0.4rem', textAlign: 'center' }}>
                              <div className="weekly-badge" style={{
                                display: 'inline-block',
                                padding: '0.3rem 0.55rem',
                                borderRadius: '8px',
                                background: styles.bg,
                                color: styles.color,
                                fontWeight: styles.fontWeight,
                                fontSize: '0.72rem',
                                border: styles.border,
                                whiteSpace: 'nowrap',
                                boxShadow: sched ? '0 1px 3px rgba(0,0,0,0.01)' : 'none',
                                transition: 'all 0.15s ease'
                              }}>
                                {styles.label}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}

                  {/* Empty state */}
                  {weeklyFilteredEmployees.length === 0 && (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '4rem 0', color: '#94a3b8', fontWeight: 600 }}>
                        No se encontraron empleados para los filtros seleccionados.
                      </td>
                    </tr>
                  )}
                </tbody>

                {/* Summary Row for count of active staff per day */}
                {weeklyFilteredEmployees.length > 0 && (
                  <tfoot>
                    <tr style={{ background: '#f8fafc', borderTop: '2px solid #cbd5e1', fontWeight: 800, color: '#09090b' }}>
                      <td style={{ padding: '1rem 1.25rem', color: '#475569' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.85rem', color: '#09090b' }}>Total Activos</div>
                        <div style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 500 }}>
                          {positionFilter ? `Posición: ${positionFilter}` : 'Todo el personal'}
                        </div>
                      </td>
                      {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(day => {
                        const count = weeklyFilteredEmployees.filter(emp => getScheduleForDay(emp, day) !== null).length;
                        const styles = getCountBadgeStyles(count);
                        return (
                          <td key={day} style={{ padding: '1rem 0.4rem', textAlign: 'center' }}>
                            <div className="weekly-count-badge" style={{
                              display: 'inline-block',
                              padding: '0.35rem 0.75rem',
                              borderRadius: '99px',
                              background: styles.bg,
                              color: styles.color,
                              fontWeight: 900,
                              fontSize: '0.78rem',
                              border: styles.border,
                              boxShadow: '0 1px 3px rgba(0,0,0,0.01)'
                            }}>
                              {styles.label}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      </div>
    )}

      {activeTab === 'history' && (
        <>
          {/* Quick Period Presets Bar */}
          <div style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '16px',
            padding: '0.85rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            flexWrap: 'wrap',
            marginBottom: '1rem',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.4rem', marginRight: '0.25rem' }}>
              <CalendarClock size={16} color="#3b82f6" />
              PERÍODO RÁPIDO:
            </span>
            
            {[
              { key: 'q1', label: '1ra Quincena (1-15)' },
              { key: 'q2', label: '2da Quincena (16-Fin)' },
              { key: 'prev_q2', label: 'Quincena Anterior' },
              { key: 'month', label: 'Mes Completo' },
              { key: '7days', label: 'Últimos 7 días' }
            ].map((preset) => {
              const isCurrent = getActivePeriodPreset() === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => handleSelectPeriodPreset(preset.key)}
                  style={{
                    padding: '0.4rem 0.85rem',
                    borderRadius: '8px',
                    fontSize: '0.8rem',
                    fontWeight: isCurrent ? 800 : 650,
                    border: isCurrent ? '1px solid #2563eb' : '1px solid #e2e8f0',
                    background: isCurrent ? '#eff6ff' : '#ffffff',
                    color: isCurrent ? '#1d4ed8' : '#475569',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Filters Box */}
          <div style={{ background: 'white', border: '1px solid #e2e8f0', padding: '1.5rem', borderRadius: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.25rem', marginBottom: '2.5rem', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha Inicio</label>
              <input
                type="date"
                name="startDate"
                value={filters.startDate}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha Fin</label>
              <input
                type="date"
                name="endDate"
                value={filters.endDate}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem' }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado</label>
              <select
                name="employeeId"
                value={filters.employeeId}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
              >
                <option value="">Todos los empleados</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Localidad</label>
              {!isGlobalAdmin && userSalonId ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.6rem 1rem', background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 800 }}>
                  <MapPin size={15} />
                  <span>{salons.find(s => String(s.id) === String(userSalonId))?.name?.replace('Abatte Peluquería ', '') || 'Mi Sucursal'}</span>
                </div>
              ) : (
                <select
                  name="salonId"
                  value={filters.salonId}
                  onChange={handleFilterChange}
                  style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
                >
                  <option value="">Todas las localidades</option>
                  {salons.map(sal => (
                    <option key={sal.id} value={sal.id}>{sal.name.replace('Abatte Peluquería ', '')}</option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Tipo de Registro</label>
              <select
                name="type"
                value={filters.type}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
              >
                <option value="">Todos</option>
                <option value="Check-In">Entrada</option>
                <option value="Check-Out">Salida</option>
                <option value="Ausencia">Ausencia</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Estatus</label>
              <select
                name="status"
                value={filters.status}
                onChange={handleFilterChange}
                style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
              >
                <option value="">Todos</option>
                <option value="Normal">Normal</option>
                <option value="Tardanza">Tardanza</option>
                <option value="Ausente">Ausente</option>
                <option value="Salida Temprana">Salida Temprana</option>
                <option value="Múltiples ponches">Múltiples ponches</option>
              </select>
            </div>
          </div>

          {/* Logs Table / Cards Grid */}
          {loading ? (
            <div style={{ textAlign: 'center', padding: '4rem 0' }}>
              <RefreshCw size={32} style={{ animation: 'spin 1.5s linear infinite', color: '#10b981', margin: '0 auto 1rem' }} />
              <p style={{ color: '#64748b', fontSize: '0.9rem' }}>Cargando registros de asistencia...</p>
            </div>
          ) : logs.length === 0 ? (
            <div style={{ background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '20px', padding: '6rem 2rem', textAlign: 'center' }}>
              <Clock size={40} color="#94a3b8" style={{ margin: '0 auto 1.5rem' }} />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: '#475569' }}>No se encontraron ponches</h3>
              <p style={{ fontSize: '0.85rem', color: '#64748b', margin: '0.25rem 0 0 0' }}>Prueba modificando los filtros de fecha o seleccionando otro empleado.</p>
            </div>
          ) : (
            <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '20px', overflow: 'hidden', boxShadow: '0 4px 15px rgba(0,0,0,0.02)' }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 800 }}>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Empleado</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Localidad</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Fecha y Hora</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Horario Asignado</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Tipo</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Estatus</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Foto de Validación</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Ubicación (GPS)</th>
                      <th style={{ padding: '1.25rem 1.5rem' }}>Dispositivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentLogs.map(log => {
                      return (
                        <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9', transition: 'background 0.15s ease' }} className="hover-row">
                          {/* Employee Info */}
                          <td style={{ padding: '1rem 1.5rem', fontWeight: 700 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                              <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#f1f5f9', color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.8rem' }}>
                                {log.employeeName?.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div style={{ color: '#09090b' }}>{log.employeeName}</div>
                                <div style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 500 }}>ID: {log.employee_id}</div>
                              </div>
                            </div>
                          </td>

                          {/* Localidad */}
                          <td style={{ padding: '1rem 1.5rem', fontWeight: 650, color: '#475569' }}>
                            {log.salonName?.replace('Abatte Peluquería ', '') || 'Oficina / General'}
                          </td>
      
                          {/* Time */}
                          <td style={{ padding: '1rem 1.5rem' }}>
                            <div style={{ fontWeight: 700, color: '#09090b' }}>{formatDRTime(log.timestamp)}</div>
                            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '2px' }}>{formatDRDate(log.timestamp)}</div>
                            {(() => {
                              const dKey = getDRDateKey(log.timestamp);
                              const matchHol = holidays.find(h => (h.is_active || h.is_active === 1) && (h.date === dKey || h.date.startsWith(dKey)));
                              if (!matchHol) return null;
                              return (
                                <div style={{ marginTop: '4px' }}>
                                  <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem',
                                    fontSize: '0.7rem',
                                    fontWeight: 800,
                                    color: '#047857',
                                    background: '#ecfdf5',
                                    padding: '0.15rem 0.5rem',
                                    borderRadius: '6px',
                                    border: '1px solid #a7f3d0'
                                  }}>
                                    🌴 Feriado: {matchHol.name}
                                  </span>
                                </div>
                              );
                            })()}
                          </td>
      
                          {/* Horario Asignado */}
                          <td style={{ padding: '1rem 1.5rem', color: '#09090b', fontWeight: 650 }}>
                            {(() => {
                              const logDateStr = getDRDateKey(log.timestamp);
                              const emp = employees.find(e => String(e.id) === String(log.employee_id));

                              // 1. Revisar override activo
                              const override = overridesList.find(o => String(o.employee_id) === String(log.employee_id) && getDRDateKey(o.date) === logDateStr && o.status !== 'Anulado');
                              if (override) {
                                const isRestOverride = !override.new_hora_entrada || override.new_hora_entrada === '00:00:00' || 
                                  (override.reason && (override.reason.toLowerCase().includes('libre') || override.reason.toLowerCase().includes('descanso')));
                                if (isRestOverride) {
                                  return (
                                    <div>
                                      <span style={{ color: '#475569', background: '#f1f5f9', padding: '0.2rem 0.5rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                        Día Libre (Override)
                                      </span>
                                    </div>
                                  );
                                }
                                return (
                                  <div>
                                    <div>{format12h(override.new_hora_entrada)} - {format12h(override.new_hora_salida)}</div>
                                    <div style={{ fontSize: '0.7rem', color: '#2563eb', fontWeight: 700 }}>Horario Especial</div>
                                  </div>
                                );
                              }

                              // 2. Resolver horario base desde emp y su esquema semanal
                              let horaEnt = log.hora_entrada;
                              let horaSal = log.hora_salida;
                              let isDayOff = false;

                              if (emp) {
                                const dayNames = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
                                let normDay = '';
                                try {
                                  const parts = logDateStr.split('-');
                                  if (parts.length === 3) {
                                    const dUtc = new Date(Date.UTC(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12, 0, 0));
                                    normDay = dayNames[dUtc.getUTCDay()];
                                  }
                                } catch (e) {}

                                if (emp.dias_laborables && typeof emp.dias_laborables === 'string' && emp.dias_laborables.trim().startsWith('{')) {
                                  try {
                                    const parsed = JSON.parse(emp.dias_laborables);
                                    const matchK = Object.keys(parsed).find(k => normalizeDayName(k) === normDay);
                                    const daySched = matchK ? parsed[matchK] : null;
                                    if (daySched && daySched.entrada && daySched.salida) {
                                      horaEnt = daySched.entrada;
                                      horaSal = daySched.salida;
                                      isDayOff = false;
                                    } else {
                                      isDayOff = true;
                                    }
                                  } catch (e) {}
                                } else if (emp.dias_laborables) {
                                  const workingDays = emp.dias_laborables.split(',').map(normalizeDayName);
                                  if (!workingDays.includes(normDay)) isDayOff = true;
                                }
                              }

                              if (isDayOff) {
                                return (
                                  <div>
                                    <span style={{ color: '#475569', background: '#f1f5f9', padding: '0.2rem 0.5rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                      Descanso
                                    </span>
                                  </div>
                                );
                              }

                              if (horaEnt && horaSal) {
                                return (
                                  <div>
                                    <div>{format12h(horaEnt)} - {format12h(horaSal)}</div>
                                    <div style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 500 }}>Tolerancia: {log.tolerancia_minutos ?? 15}m</div>
                                  </div>
                                );
                              }

                              return <span style={{ color: '#94a3b8' }}>Sin horario</span>;
                            })()}
                          </td>
      
                          {/* Type Pill */}
                          <td style={{ padding: '1rem 1.5rem' }}>
                            <span style={{
                              padding: '0.35rem 0.75rem',
                              borderRadius: '99px',
                              fontSize: '0.75rem',
                              fontWeight: 800,
                              background: log.type === 'Check-In' ? '#f0fdf4' : (log.type === 'Ausencia' ? '#fef2f2' : '#fff7ed'),
                              color: log.type === 'Check-In' ? '#15803d' : (log.type === 'Ausencia' ? '#991b1b' : '#c2410c'),
                              border: log.type === 'Check-In' ? '1px solid #bbf7d0' : (log.type === 'Ausencia' ? '1px solid #fecaca' : '1px solid #ffedd5')
                            }}>
                              {log.type === 'Check-In' ? 'Entrada' : (log.type === 'Ausencia' ? 'Ausencia' : 'Salida')}
                            </span>
                          </td>
      
                          {/* Estatus Pill */}
                          <td style={{ padding: '1rem 1.5rem' }}>
                            {(() => {
                              const logDateStr = getDRDateKey(log.timestamp);
                              const emp = employees.find(e => String(e.id) === String(log.employee_id));

                              // 1. Resolver horario y verificar si es descanso
                              let horaEnt = log.hora_entrada;
                              let horaSal = log.hora_salida;
                              let isDayOff = false;

                              const override = overridesList.find(o => String(o.employee_id) === String(log.employee_id) && getDRDateKey(o.date) === logDateStr && o.status !== 'Anulado');
                              if (override) {
                                const hasValidWorkingHours = override.new_hora_entrada && 
                                  override.new_hora_entrada !== '00:00:00' && 
                                  override.new_hora_salida && 
                                  override.new_hora_salida !== '00:00:00';

                                if (hasValidWorkingHours) {
                                  horaEnt = override.new_hora_entrada;
                                  horaSal = override.new_hora_salida;
                                  isDayOff = false;
                                } else {
                                  isDayOff = true;
                                }
                              } else if (emp) {
                                const dayNames = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
                                let normDay = '';
                                try {
                                  const parts = logDateStr.split('-');
                                  if (parts.length === 3) {
                                    const dUtc = new Date(Date.UTC(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12, 0, 0));
                                    normDay = dayNames[dUtc.getUTCDay()];
                                  }
                                } catch (e) {}

                                if (emp.dias_laborables && typeof emp.dias_laborables === 'string' && emp.dias_laborables.trim().startsWith('{')) {
                                  try {
                                    const parsed = JSON.parse(emp.dias_laborables);
                                    const matchK = Object.keys(parsed).find(k => normalizeDayName(k) === normDay);
                                    const daySched = matchK ? parsed[matchK] : null;
                                    if (daySched && daySched.entrada && daySched.salida) {
                                      horaEnt = daySched.entrada;
                                      horaSal = daySched.salida;
                                      isDayOff = false;
                                    } else {
                                      isDayOff = true;
                                    }
                                  } catch (e) {}
                                } else if (emp.dias_laborables) {
                                  const workingDays = emp.dias_laborables.split(',').map(normalizeDayName);
                                  if (!workingDays.includes(normDay)) isDayOff = true;
                                }
                              }

                              let badgeBg = '#f0fdf4';
                              let badgeColor = '#15803d';
                              let badgeBorder = '1px solid #bbf7d0';
                              let badgeText = log.type === 'Ausencia' ? 'Ausente' : (log.status || 'Normal');

                              if (log.type === 'Ausencia') {
                                badgeBg = '#fef2f2';
                                badgeColor = '#991b1b';
                                badgeBorder = '1px solid #fee2e2';
                                badgeText = 'Ausente';
                              } else if (log.status === 'Múltiples ponches') {
                                badgeBg = '#f3e8ff';
                                badgeColor = '#6b21a8';
                                badgeBorder = '1px solid #d8b4fe';
                                badgeText = 'Múltiples ponches (Ignorado)';
                              } else if (isDayOff) {
                                // Trabajo en día de descanso
                                badgeBg = '#f5f3ff';
                                badgeColor = '#6d28d9';
                                badgeBorder = '1px solid #ddd6fe';
                                badgeText = 'Descanso Trabajado (2.0x)';
                              } else {
                                let schedEntMins = 8 * 60;
                                let schedSalMins = 17 * 60;
                                try {
                                  if (horaEnt) {
                                    const [eh, em] = horaEnt.split(':').map(Number);
                                    schedEntMins = eh * 60 + em;
                                  }
                                  if (horaSal) {
                                    const [sh, sm] = horaSal.split(':').map(Number);
                                    schedSalMins = sh * 60 + sm;
                                  }
                                } catch (e) {}

                                if (log.type === 'Check-In') {
                                  const inHour = getDRHour(log.timestamp);
                                  const inMinute = getDRMinute(log.timestamp);
                                  const inClockMins = inHour * 60 + inMinute;
                                  const rawDelay = Math.max(0, inClockMins - schedEntMins);

                                  if (rawDelay <= 15) {
                                    badgeBg = '#f0fdf4';
                                    badgeColor = '#15803d';
                                    badgeBorder = '1px solid #bbf7d0';
                                    badgeText = rawDelay > 0 ? `Normal • Tolerancia (+${rawDelay}m)` : 'Normal';
                                  } else {
                                    // Retraso mayor a 15 min: buscar si compensó a la salida hoy
                                    const dayCheckOuts = logs.filter(l => 
                                      String(l.employee_id) === String(log.employee_id) && 
                                      l.type === 'Check-Out' && 
                                      getDRDateKey(l.timestamp) === logDateStr
                                    ).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
                                    
                                    const sameDayCheckout = dayCheckOuts[0] || null;
                                    if (sameDayCheckout) {
                                      const outHour = getDRHour(sameDayCheckout.timestamp);
                                      const outMinute = getDRMinute(sameDayCheckout.timestamp);
                                      const outDay = getDRDayOfWeek(sameDayCheckout.timestamp);
                                      const outClockMins = outHour * 60 + outMinute;
                                      const closingCutoffMins = (outDay === 'Sat') ? (18 * 60) : (outDay === 'Sun') ? (17 * 60) : (20 * 60);

                                      let extraAtExit = 0;
                                      let isEarlyExit = false;

                                      if (schedSalMins > closingCutoffMins) {
                                        if (outClockMins >= closingCutoffMins) {
                                          extraAtExit = Math.max(0, outClockMins - schedSalMins);
                                        } else {
                                          isEarlyExit = true;
                                        }
                                      } else {
                                        if (outClockMins >= schedSalMins) {
                                          extraAtExit = outClockMins - schedSalMins;
                                        } else {
                                          isEarlyExit = true;
                                        }
                                      }

                                      if (!isEarlyExit && extraAtExit > 0) {
                                        const compensated = Math.min(rawDelay, extraAtExit);
                                        const remaining = rawDelay - compensated;
                                        const surplusExtra = extraAtExit - compensated;

                                        if (remaining === 0) {
                                          badgeBg = '#eff6ff';
                                          badgeColor = '#1d4ed8';
                                          badgeBorder = '1px solid #bfdbfe';
                                          badgeText = surplusExtra > 0 
                                            ? `Tardanza (+${rawDelay}m) • Compensada (+${surplusExtra}m Extra)`
                                            : `Tardanza (+${rawDelay}m) • Compensada`;
                                        } else {
                                          badgeBg = '#fefce8';
                                          badgeColor = '#a16207';
                                          badgeBorder = '1px solid #fef08a';
                                          badgeText = `Tardanza (+${rawDelay}m) • Parcial (-${remaining}m netos)`;
                                        }
                                      } else {
                                        badgeBg = '#fef2f2';
                                        badgeColor = '#b91c1c';
                                        badgeBorder = '1px solid #fee2e2';
                                        badgeText = `Tardanza (+${rawDelay} min)`;
                                      }
                                    } else {
                                      badgeBg = '#fef2f2';
                                      badgeColor = '#b91c1c';
                                      badgeBorder = '1px solid #fee2e2';
                                      badgeText = `Tardanza (+${rawDelay} min)`;
                                    }
                                  }
                                } else if (log.type === 'Check-Out') {
                                  const outHour = getDRHour(log.timestamp);
                                  const outMinute = getDRMinute(log.timestamp);
                                  const outDay = getDRDayOfWeek(log.timestamp);
                                  const outClockMins = outHour * 60 + outMinute;
                                  const closingCutoffMins = (outDay === 'Sat') ? (18 * 60) : (outDay === 'Sun') ? (17 * 60) : (20 * 60);

                                  if (schedSalMins > closingCutoffMins) {
                                    if (outClockMins >= closingCutoffMins) {
                                      const extraAtExit = Math.max(0, outClockMins - schedSalMins);
                                      badgeBg = '#f0fdf4';
                                      badgeColor = '#15803d';
                                      badgeBorder = '1px solid #bbf7d0';
                                      badgeText = extraAtExit > 0 ? `Normal (+${extraAtExit}m Extra)` : 'Normal • Cierre Oficial';
                                    } else {
                                      const missingEarlyMins = schedSalMins - outClockMins;
                                      badgeBg = '#fffbeb';
                                      badgeColor = '#b45309';
                                      badgeBorder = '1px solid #fef3c7';
                                      badgeText = `Salida Temprana (-${missingEarlyMins}m)`;
                                    }
                                  } else {
                                    if (outClockMins >= schedSalMins) {
                                      const extraAtExit = outClockMins - schedSalMins;
                                      badgeBg = '#f0fdf4';
                                      badgeColor = '#15803d';
                                      badgeBorder = '1px solid #bbf7d0';
                                      badgeText = extraAtExit > 0 ? `Normal (+${extraAtExit}m Extra)` : 'Normal • Jornada Completa';
                                    } else {
                                      const missingEarlyMins = schedSalMins - outClockMins;
                                      badgeBg = '#fffbeb';
                                      badgeColor = '#b45309';
                                      badgeBorder = '1px solid #fef3c7';
                                      badgeText = `Salida Temprana (-${missingEarlyMins}m)`;
                                    }
                                  }
                                }
                              }

                              return (
                                <span style={{
                                  padding: '0.35rem 0.75rem',
                                  borderRadius: '99px',
                                  fontSize: '0.75rem',
                                  fontWeight: 800,
                                  background: badgeBg,
                                  color: badgeColor,
                                  border: badgeBorder
                                }}>
                                  {badgeText}
                                </span>
                              );
                            })()}
                          </td>
      
                          {/* Validation Photo preview */}
                          <td style={{ padding: '1rem 1.5rem' }}>
                            {log.photo ? (
                              <div 
                                onClick={() => setSelectedPhoto(log.photo)}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', color: '#09090b', fontWeight: 650 }}
                              >
                                <div style={{ width: '42px', height: '42px', borderRadius: '8px', overflow: 'hidden', border: '1px solid #e2e8f0', background: '#f8fafc', flexShrink: 0 }}>
                                  <img src={log.photo} alt="Validación" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                </div>
                                <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Ver foto</span>
                              </div>
                            ) : (
                              <span style={{ color: '#94a3b8' }}>Sin foto</span>
                            )}
                          </td>
      
                          {/* GPS Geolocation */}
                          <td style={{ padding: '1rem 1.5rem' }}>
                            {log.geolocation ? (
                              <a 
                                href={`https://www.google.com/maps/search/?api=1&query=${log.geolocation}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#2563eb', textDecoration: 'none', fontWeight: 700 }}
                              >
                                <MapPin size={15} />
                                <span>Mapa</span>
                              </a>
                            ) : (
                              <span style={{ color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                                <MapPin size={14} />
                                Sin GPS
                              </span>
                            )}
                          </td>
      
                          {/* Device Agent */}
                          <td style={{ padding: '1rem 1.5rem', color: '#64748b', fontSize: '0.75rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <Smartphone size={14} />
                              <span style={{ maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={log.device_info || ''}>
                                {log.device_info || 'N/A'}
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination controls */}
              {totalPages > 1 && (
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '1rem 1.5rem',
                  borderTop: '1px solid #f1f5f9',
                  background: '#f8fafc',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: '#475569'
                }}>
                  <div>
                    Mostrando <span style={{ color: '#09090b' }}>{indexOfFirstLog + 1}</span> - <span style={{ color: '#09090b' }}>{Math.min(indexOfLastLog, logs.length)}</span> de <span style={{ color: '#09090b' }}>{logs.length}</span> registros
                  </div>
                  
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      onClick={() => setHistoryPage(prev => Math.max(prev - 1, 1))}
                      disabled={historyPage === 1}
                      style={{
                        padding: '0.4rem 0.8rem',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        background: 'white',
                        color: historyPage === 1 ? '#cbd5e1' : '#475569',
                        cursor: historyPage === 1 ? 'not-allowed' : 'pointer',
                        fontWeight: 750,
                        fontSize: '0.75rem',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      Anterior
                    </button>
                    
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => {
                      if (totalPages > 5 && Math.abs(pageNum - historyPage) > 1 && pageNum !== 1 && pageNum !== totalPages) {
                        if (pageNum === 2 || pageNum === totalPages - 1) {
                          return <span key={pageNum} style={{ padding: '0.4rem 0.2rem', color: '#94a3b8' }}>...</span>;
                        }
                        return null;
                      }
                      return (
                        <button
                          key={pageNum}
                          onClick={() => setHistoryPage(pageNum)}
                          style={{
                            minWidth: '28px',
                            height: '28px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: '6px',
                            border: pageNum === historyPage ? '1px solid #10b981' : '1px solid #cbd5e1',
                            background: pageNum === historyPage ? '#10b981' : 'white',
                            color: pageNum === historyPage ? 'white' : '#475569',
                            cursor: 'pointer',
                            fontWeight: 800,
                            fontSize: '0.75rem',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          {pageNum}
                        </button>
                      );
                    })}
                    
                    <button
                      onClick={() => setHistoryPage(prev => Math.min(prev + 1, totalPages))}
                      disabled={historyPage === totalPages}
                      style={{
                        padding: '0.4rem 0.8rem',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        background: 'white',
                        color: historyPage === totalPages ? '#cbd5e1' : '#475569',
                        cursor: historyPage === totalPages ? 'not-allowed' : 'pointer',
                        fontWeight: 750,
                        fontSize: '0.75rem',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      Siguiente
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'overrides' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          
          {/* Overrides Header Actions */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <span style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 650 }}>
              Bitácora de autorizaciones de cambios temporales de horario
            </span>
            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Localidad:</span>
                {!isGlobalAdmin && userSalonId ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.5rem 0.9rem', background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 800 }}>
                    <MapPin size={15} />
                    <span>{salons.find(s => String(s.id) === String(userSalonId))?.name?.replace('Abatte Peluquería ', '') || 'Mi Sucursal'}</span>
                  </div>
                ) : (
                  <select
                    name="salonId"
                    value={filters.salonId}
                    onChange={handleFilterChange}
                    style={{ padding: '0.5rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', background: 'white', cursor: 'pointer', fontWeight: 700, color: '#09090b', minWidth: '180px' }}
                  >
                    <option value="">Todas las localidades</option>
                    {salons.map(sal => (
                      <option key={sal.id} value={sal.id}>{sal.name.replace('Abatte Peluquería ', '')}</option>
                    ))}
                  </select>
                )}
              </div>
              <button
                onClick={() => setIsOverrideModalOpen(true)}
                style={{
                  background: '#10b981',
                  color: 'white',
                  border: 'none',
                  padding: '0.6rem 1.25rem',
                  borderRadius: '10px',
                  fontSize: '0.85rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 2px 4px rgba(16,185,129,0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontFamily: '"Plus Jakarta Sans", sans-serif'
                }}
              >
                <Clock size={16} />
                Autorizar Cambio Temporal
              </button>
            </div>
          </div>

          {/* Overrides Audit Table */}
          <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800 }}>Empleado</th>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800 }}>Fecha Afectada</th>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800 }}>Horario Original</th>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800 }}>Nuevo Horario Temporal</th>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800 }}>Motivo</th>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800 }}>Autorizado Por</th>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800 }}>Fecha Registro</th>
                    <th style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 800, textAlign: 'center' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const filteredOverrides = filters.salonId
                      ? overridesList.filter(o => {
                          const emp = employees.find(e => String(e.id) === String(o.employee_id));
                          return emp && String(emp.salon_id) === String(filters.salonId);
                        })
                      : overridesList;

                    return (
                      <>
                        {filteredOverrides.map((o) => (
                          <tr key={o.id} className="hover-row" style={{ borderBottom: '1px solid #f1f5f9', opacity: o.status === 'Anulado' ? 0.6 : 1 }}>
                            <td style={{ padding: '1rem 1.5rem', fontWeight: 800, color: '#09090b' }}>
                              {o.employeeName}
                              <div style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 500 }}>ID: {o.employee_id}</div>
                            </td>
                            <td style={{ padding: '1rem 1.5rem', fontWeight: 700, color: '#475569' }}>
                              {formatDRDate(o.date)}
                            </td>
                            <td style={{ padding: '1rem 1.5rem', color: '#64748b', fontWeight: 600 }}>
                              {o.original_hora_entrada && o.original_hora_salida ? (
                                `${format12h(o.original_hora_entrada)} - ${format12h(o.original_hora_salida)}`
                              ) : (
                                <span style={{ color: '#94a3b8' }}>Sin horario base</span>
                              )}
                            </td>
                            <td style={{ padding: '1rem 1.5rem', color: o.status === 'Anulado' ? '#94a3b8' : '#10b981', fontWeight: 800, textDecoration: o.status === 'Anulado' ? 'line-through' : 'none' }}>
                              {!o.new_hora_entrada && !o.new_hora_salida ? (
                                <span style={{
                                  background: '#ecfdf5',
                                  color: '#059669',
                                  padding: '0.25rem 0.65rem',
                                  borderRadius: '6px',
                                  border: '1px solid #a7f3d0',
                                  fontSize: '0.78rem',
                                  fontWeight: 800
                                }}>
                                  🌴 Descanso Extraordinario
                                </span>
                              ) : (
                                `${format12h(o.new_hora_entrada)} - ${format12h(o.new_hora_salida)}`
                              )}
                            </td>
                            <td style={{ padding: '1rem 1.5rem', color: '#09090b', fontWeight: 650 }}>
                              {o.reason}
                            </td>
                            <td style={{ padding: '1rem 1.5rem', color: '#475569', fontWeight: 800 }}>
                              👤 {o.created_by}
                            </td>
                            <td style={{ padding: '1rem 1.5rem', color: '#94a3b8', fontSize: '0.75rem', fontWeight: 550 }}>
                              {new Date(o.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </td>
                            <td style={{ padding: '1rem 1.5rem', textAlign: 'center' }}>
                              {o.status === 'Anulado' ? (
                                <span style={{
                                  background: '#f1f5f9',
                                  color: '#64748b',
                                  padding: '0.3rem 0.6rem',
                                  borderRadius: '6px',
                                  fontSize: '0.75rem',
                                  fontWeight: 800,
                                  border: '1px solid #cbd5e1',
                                  display: 'inline-block'
                                }}>
                                  Anulado
                                </span>
                              ) : (
                                (() => {
                                  const todayDRStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
                                  const overrideDateStr = getDRDateKey(o.date);
                                  
                                  if (overrideDateStr < todayDRStr) {
                                    return (
                                      <span style={{
                                        background: '#e6f4ea',
                                        color: '#137333',
                                        padding: '0.3rem 0.6rem',
                                        borderRadius: '6px',
                                        fontSize: '0.75rem',
                                        fontWeight: 800,
                                        border: '1px solid #ceead6',
                                        display: 'inline-block'
                                      }}>
                                        Cumplido
                                      </span>
                                    );
                                  }
                                  
                                  return (
                                    <button
                                      onClick={() => handleDeleteOverride(o.id)}
                                      style={{
                                        background: '#ef4444',
                                        color: 'white',
                                        border: 'none',
                                        padding: '0.4rem 0.8rem',
                                        borderRadius: '8px',
                                        fontSize: '0.75rem',
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                        boxShadow: '0 2px 4px rgba(239,68,68,0.2)',
                                        fontFamily: '"Plus Jakarta Sans", sans-serif',
                                        transition: 'all 0.15s ease'
                                      }}
                                      onMouseEnter={(e) => e.target.style.background = '#dc2626'}
                                      onMouseLeave={(e) => e.target.style.background = '#ef4444'}
                                    >
                                      Anular
                                    </button>
                                  );
                                })()
                              )}
                            </td>
                          </tr>
                        ))}
                        {filteredOverrides.length === 0 && (
                          <tr>
                            <td colSpan="8" style={{ textAlign: 'center', padding: '3rem 0', color: '#94a3b8', fontWeight: 600 }}>
                              No se han registrado cambios de horario temporales para esta sucursal.
                            </td>
                          </tr>
                        )}
                      </>
                    );
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'payroll' && (() => {
        // 1. Gather all payroll metrics dynamically per employee in range
        const computedPayroll = employees.map(emp => {
          const empLogs = logs.filter(log => String(log.employee_id) === String(emp.id));
          return computeDetailedPayroll(emp, empLogs);
        });

        const activeEmpPayroll = selectedEmployeeDetailId 
          ? computedPayroll.find(p => String(p.id) === String(selectedEmployeeDetailId))
          : null;

        // Helper to format minutes
        const formatMins = (mins) => {
          if (!mins) return '0 min';
          const hrs = Math.floor(mins / 60);
          const remaining = mins % 60;
          if (hrs > 0) {
            return `${hrs}h ${remaining > 0 ? `${remaining}m` : ''}`.trim();
          }
          return `${mins} min`;
        };

        const getInitials = (name) => {
          if (!name) return 'EM';
          const parts = name.trim().split(' ');
          if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
          return name.slice(0, 2).toUpperCase();
        };

        // IF AN EMPLOYEE DETAIL IS SELECTED -> SHOW COMPLETE QUINCENA BREAKDOWN (Matching screenshot)
        if (activeEmpPayroll) {
          const filteredDaily = (activeEmpPayroll.dailyBreakdown || []).filter(d => {
            if (detailFilterTab === 'tardy') return d.latenessMinutes > 0 || (d.status && d.status.includes('Tardanza'));
            if (detailFilterTab === 'overtime') return d.overtimeMinutes > 0 || (d.status && d.status.includes('extra'));
            if (detailFilterTab === 'descanso') return (d.descansoMinutes > 0) || (d.status && d.status.includes('Descanso'));
            if (detailFilterTab === 'absent') return d.status === 'Ausencia';
            if (detailFilterTab === 'incidents') return d.latenessMinutes > 0 || d.status === 'Ausencia' || d.status === 'Salida Temprana' || (d.status && d.status.includes('Tardanza'));
            return true;
          });

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              
              {/* Back button & Employee header */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '20px', padding: '1.5rem 1.75rem', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
                <button
                  onClick={() => setSelectedEmployeeDetailId(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#2563eb',
                    fontWeight: 800,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: 0,
                    marginBottom: '1.25rem'
                  }}
                >
                  ← Todos los empleados
                </button>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{
                      width: '56px',
                      height: '56px',
                      borderRadius: '50%',
                      background: '#dbeafe',
                      color: '#1e40af',
                      fontWeight: 900,
                      fontSize: '1.3rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '2px solid #bfdbfe'
                    }}>
                      {getInitials(activeEmpPayroll.nombre)}
                    </div>
                    <div>
                      <h2 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 900, color: '#0f172a' }}>
                        {activeEmpPayroll.nombre}
                      </h2>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                        <select
                          value={activeEmpPayroll.id}
                          onChange={(e) => setSelectedEmployeeDetailId(e.target.value)}
                          style={{
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                            borderRadius: '8px',
                            color: '#475569',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            padding: '0.2rem 0.5rem',
                            cursor: 'pointer',
                            outline: 'none'
                          }}
                        >
                          {computedPayroll.map(emp => (
                            <option key={emp.id} value={emp.id}>Detalle de asistencia ▾ ({emp.nombre})</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      padding: '0.4rem 0.85rem',
                      borderRadius: '99px',
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      background: activeEmpPayroll.totalLateness > 0 ? '#fffbeb' : '#ecfdf5',
                      color: activeEmpPayroll.totalLateness > 0 ? '#d97706' : '#15803d',
                      border: activeEmpPayroll.totalLateness > 0 ? '1px solid #fef3c7' : '1px solid #a7f3d0'
                    }}>
                      {activeEmpPayroll.totalLateness > 0 ? '🕒 Con tardanzas / observaciones' : '✓ Asistencia al día'}
                    </span>
                  </div>
                </div>

                {/* 5 KPI Summary Cards (incluyendo Descanso trabajado) */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1rem', marginTop: '1.5rem' }}>
                  
                  {/* Card 1: Días trabajados */}
                  <div style={{ background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '16px', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#ecfdf5', color: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem' }}>
                      📅
                    </div>
                    <div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 650 }}>Días trabajados</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 900, color: '#0f172a' }}>{activeEmpPayroll.daysWorked}</div>
                    </div>
                  </div>

                  {/* Card 2: Tardanzas */}
                  <div style={{ background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '16px', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#fffbeb', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem' }}>
                      🕒
                    </div>
                    <div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 650 }}>Tardanzas netas</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 900, color: activeEmpPayroll.totalLateness > 0 ? '#d97706' : '#0f172a' }}>
                        {formatMins(activeEmpPayroll.totalLateness)}
                      </div>
                    </div>
                  </div>

                  {/* Card 3: Horas extras */}
                  <div style={{ background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '16px', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem' }}>
                      ⏱️
                    </div>
                    <div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 650 }}>Horas extras</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 900, color: activeEmpPayroll.totalOvertime > 0 ? '#2563eb' : '#0f172a' }}>
                        {formatMins(activeEmpPayroll.totalOvertime)}
                      </div>
                    </div>
                  </div>

                  {/* Card 4: Descanso trabajado (Punto 3) */}
                  <div style={{ background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '16px', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#faf5ff', color: '#7e22ce', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem' }}>
                      ☕
                    </div>
                    <div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 650 }}>Descanso trabajado</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 900, color: activeEmpPayroll.totalDescanso > 0 ? '#7e22ce' : '#0f172a' }}>
                        {formatMins(activeEmpPayroll.totalDescanso)}
                      </div>
                    </div>
                  </div>

                  {/* Card 5: Ausencias */}
                  <div style={{ background: '#f8fafc', border: '1px solid #f1f5f9', borderRadius: '16px', padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#fef2f2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem' }}>
                      👤
                    </div>
                    <div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 650 }}>Ausencias</div>
                      <div style={{ fontSize: '1.4rem', fontWeight: 900, color: activeEmpPayroll.absencesCount > 0 ? '#dc2626' : '#0f172a' }}>
                        {activeEmpPayroll.absencesCount} {activeEmpPayroll.absencesCount === 1 ? 'día' : 'días'}
                      </div>
                    </div>
                  </div>

                </div>
              </div>

              {/* Detalle diario Section */}
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '20px', padding: '1.5rem 1.75rem', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: '#0f172a' }}>Detalle diario</h3>
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                      {activeEmpPayroll.dailyBreakdown.length} días en el período
                    </p>
                  </div>

                  {/* Filter tabs */}
                  <div style={{ display: 'flex', gap: '0.35rem', background: '#f1f5f9', padding: '0.3rem', borderRadius: '12px' }}>
                    {[
                      { id: 'all', label: 'Todos' },
                      { id: 'tardy', label: 'Tardanzas' },
                      { id: 'overtime', label: 'Horas extras' },
                      { id: 'descanso', label: 'Descansos' },
                      { id: 'absent', label: 'Ausencias' },
                      { id: 'incidents', label: 'Incidencias' }
                    ].map(tab => (
                      <button
                        key={tab.id}
                        onClick={() => setDetailFilterTab(tab.id)}
                        style={{
                          padding: '0.4rem 0.85rem',
                          borderRadius: '8px',
                          border: 'none',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                          background: detailFilterTab === tab.id ? '#0f172a' : 'transparent',
                          color: detailFilterTab === tab.id ? '#ffffff' : '#64748b',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Day-by-Day Table */}
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '0.78rem', background: '#f8fafc' }}>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800 }}>Fecha</th>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800 }}>Horario asignado</th>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800 }}>Entrada</th>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800 }}>Salida</th>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800, textAlign: 'center' }}>Tardanza</th>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800, textAlign: 'center' }}>Horas extras</th>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800, textAlign: 'center' }}>Descanso trabajado</th>
                        <th style={{ padding: '0.75rem 1rem', fontWeight: 800 }}>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDaily.map((day, idx) => {
                        let statusBg = '#f1f5f9';
                        let statusColor = '#64748b';
                        let dotColor = '#94a3b8';

                        if (day.status === 'Completo' || day.status === 'Tardanza compensada') {
                          statusBg = '#ecfdf5';
                          statusColor = '#15803d';
                          dotColor = '#16a34a';
                        } else if (day.status === 'Tolerancia matutina') {
                          statusBg = '#f0fdfa';
                          statusColor = '#0f766e';
                          dotColor = '#14b8a6';
                        } else if (day.status.includes('Descanso Trabajado')) {
                          statusBg = '#faf5ff';
                          statusColor = '#7e22ce';
                          dotColor = '#9333ea';
                        } else if (day.status === 'Horas extras' || day.status === 'Compensada + Horas extras') {
                          statusBg = '#eff6ff';
                          statusColor = '#1d4ed8';
                          dotColor = '#2563eb';
                        } else if (day.status === 'Ausencia') {
                          statusBg = '#fef2f2';
                          statusColor = '#b91c1c';
                          dotColor = '#dc2626';
                        } else if (day.status === 'Salida Temprana' || day.status.includes('Tardanza') || day.status.includes('salida anticipada')) {
                          statusBg = '#fffbeb';
                          statusColor = '#b45309';
                          dotColor = '#d97706';
                        } else if (day.status.includes('Falta')) {
                          statusBg = '#fff7ed';
                          statusColor = '#c2410c';
                          dotColor = '#ea580c';
                        } else if (day.status.includes('En turno')) {
                          statusBg = '#f0fdf4';
                          statusColor = '#15803d';
                          dotColor = '#16a34a';
                        } else if (day.status === 'Día libre') {
                          statusBg = '#f8fafc';
                          statusColor = '#64748b';
                          dotColor = '#94a3b8';
                        }

                        return (
                          <tr key={idx} className="hover-row" style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.85rem 1rem', fontWeight: 800, color: '#0f172a' }}>
                              {day.formattedDate}
                              <span style={{ fontSize: '0.7rem', color: '#94a3b8', marginLeft: '0.4rem', textTransform: 'capitalize', fontWeight: 600 }}>
                                ({day.dayName.slice(0, 3)})
                              </span>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', color: day.assignedSchedule === 'Descanso' ? '#94a3b8' : '#334155', fontWeight: 600 }}>
                              {day.assignedSchedule}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', color: '#0f172a', fontWeight: 700 }}>
                              {day.checkInTime}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', color: '#0f172a', fontWeight: 700 }}>
                              {day.checkOutTime}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                              {day.latenessMinutes > 0 ? (
                                <span style={{ background: '#fffbeb', color: '#d97706', padding: '0.2rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                  {day.latenessMinutes} min
                                </span>
                              ) : (
                                <span style={{ color: '#cbd5e1' }}>—</span>
                              )}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                              {day.overtimeMinutes > 0 ? (
                                <span style={{ background: '#eff6ff', color: '#2563eb', padding: '0.2rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                  {day.overtimeMinutes >= 60 ? `${Math.floor(day.overtimeMinutes / 60)} h ${day.overtimeMinutes % 60 > 0 ? `${day.overtimeMinutes % 60}m` : ''}`.trim() : `${day.overtimeMinutes} min`}
                                </span>
                              ) : (
                                <span style={{ color: '#cbd5e1' }}>—</span>
                              )}
                            </td>
                            <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                              {day.descansoMinutes > 0 ? (
                                <span style={{ background: '#faf5ff', color: '#7e22ce', padding: '0.2rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                                  {day.descansoMinutes >= 60 ? `${Math.floor(day.descansoMinutes / 60)} h ${day.descansoMinutes % 60 > 0 ? `${day.descansoMinutes % 60}m` : ''}`.trim() : `${day.descansoMinutes} min`}
                                </span>
                              ) : (
                                <span style={{ color: '#cbd5e1' }}>—</span>
                              )}
                            </td>
                            <td style={{ padding: '0.85rem 1rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.35rem',
                                  padding: '0.25rem 0.65rem',
                                  borderRadius: '99px',
                                  fontSize: '0.75rem',
                                  fontWeight: 800,
                                  background: statusBg,
                                  color: statusColor
                                }}>
                                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: dotColor }}></span>
                                  {day.status}
                                </span>
                                {day.hasMultiplePunches && (
                                  <span
                                    title={`Se registraron ${day.punchCount} ponches ese día. Se tomó el primero como entrada y el último como salida.`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      padding: '0.2rem 0.5rem',
                                      borderRadius: '99px',
                                      fontSize: '0.68rem',
                                      fontWeight: 800,
                                      background: '#eef2ff',
                                      color: '#4338ca',
                                      border: '1px solid #c7d2fe'
                                    }}
                                  >
                                    Múltiples ponches ({day.punchCount})
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredDaily.length === 0 && (
                        <tr>
                          <td colSpan="8" style={{ textAlign: 'center', padding: '2.5rem 0', color: '#94a3b8', fontWeight: 600 }}>
                            No hay registros para este filtro en la quincena.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: '#f8fafc', borderTop: '2px solid #e2e8f0', fontWeight: 800 }}>
                        <td colSpan="4" style={{ padding: '1rem', color: '#0f172a', fontSize: '0.9rem' }}>
                          Total del período
                        </td>
                        <td style={{ padding: '1rem', textAlign: 'center' }}>
                          <span style={{ background: '#fffbeb', color: '#d97706', padding: '0.3rem 0.75rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 900 }}>
                            {formatMins(activeEmpPayroll.totalLateness)}
                          </span>
                        </td>
                        <td style={{ padding: '1rem', textAlign: 'center' }}>
                          <span style={{ background: '#eff6ff', color: '#2563eb', padding: '0.3rem 0.75rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 900 }}>
                            {formatMins(activeEmpPayroll.totalOvertime)}
                          </span>
                        </td>
                        <td style={{ padding: '1rem', textAlign: 'center' }}>
                          <span style={{ background: '#faf5ff', color: '#7e22ce', padding: '0.3rem 0.75rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 900 }}>
                            {formatMins(activeEmpPayroll.totalDescanso)}
                          </span>
                        </td>
                        <td style={{ padding: '1rem' }}>
                          {activeEmpPayroll.absencesCount > 0 ? (
                            <span style={{ background: '#fef2f2', color: '#dc2626', padding: '0.3rem 0.75rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 900 }}>
                              {activeEmpPayroll.absencesCount} {activeEmpPayroll.absencesCount === 1 ? 'ausencia' : 'ausencias'}
                            </span>
                          ) : (
                            <span style={{ color: '#16a34a', fontSize: '0.8rem', fontWeight: 700 }}>0 ausencias</span>
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

            </div>
          );
        }

        // 2. Filter list based on search term, filters, and parent search filters
        const filteredPayroll = computedPayroll.filter(p => {
          // Parent employee filter integration
          if (filters.employeeId && String(p.id) !== String(filters.employeeId)) return false;
          // Local name text search
          if (payrollSearch && !p.nombre.toLowerCase().includes(payrollSearch.toLowerCase())) return false;
          // Local status filters
          if (payrollFilter === 'tardy' && p.totalLateness === 0) return false;
          if (payrollFilter === 'overtime' && p.totalOvertime === 0) return false;
          if (payrollFilter === 'absent' && p.absencesCount === 0) return false;
          
          // Localidad filter integration
          if (filters.salonId && String(p.salon_id) !== String(filters.salonId)) return false;
          
          return true;
        });

        // 3. Paginate
        const itemsPerPage = 8;
        const totalPages = Math.ceil(filteredPayroll.length / itemsPerPage) || 1;
        const currentPagePayroll = Math.min(payrollPage, totalPages);
        const paginatedPayroll = filteredPayroll.slice(
          (currentPagePayroll - 1) * itemsPerPage,
          currentPagePayroll * itemsPerPage
        );

        // Calculate Totals for Executive KPI Cards
        const totalEmployeesCount = filteredPayroll.length;
        const totalOvertimeMinsAll = filteredPayroll.reduce((acc, curr) => acc + (curr.totalOvertime || 0), 0);
        const totalOvertimeHoursDecimal = (totalOvertimeMinsAll / 60).toFixed(1);
        const totalOvertimeFormatted = formatMins(totalOvertimeMinsAll);

        const totalDescansoMinsAll = filteredPayroll.reduce((acc, curr) => acc + (curr.totalDescanso || 0), 0);
        const totalDescansoHoursDecimal = (totalDescansoMinsAll / 60).toFixed(1);
        const totalDescansoFormatted = formatMins(totalDescansoMinsAll);

        const totalLatenessMinsAll = filteredPayroll.reduce((acc, curr) => acc + (curr.totalLateness || 0), 0);
        const totalLatenessFormatted = formatMins(totalLatenessMinsAll);

        const totalHolidayHoursAll = Math.round(filteredPayroll.reduce((acc, curr) => acc + (curr.holidayHoursWorked || 0), 0) * 10) / 10;
        const totalHolidayPayAll = Math.round(filteredPayroll.reduce((acc, curr) => acc + (curr.holidayPayAmount || 0), 0) * 100) / 100;

        const totalAbsencesAll = filteredPayroll.reduce((acc, curr) => acc + (curr.absencesCount || 0), 0);
        const activePreset = getActivePeriodPreset();

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            
            {/* Quick Period & Date Presets Bar */}
            <div style={{
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '16px',
              padding: '1rem 1.25rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '1rem',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.4rem', marginRight: '0.25rem' }}>
                  <CalendarClock size={16} color="#3b82f6" />
                  PERÍODO QUINCENAL:
                </span>
                
                {[
                  { key: 'q1', label: '1ra Quincena (1-15)' },
                  { key: 'q2', label: '2da Quincena (16-Fin)' },
                  { key: 'prev_q2', label: 'Quincena Anterior' },
                  { key: 'month', label: 'Mes Completo' },
                  { key: '7days', label: 'Últimos 7 días' }
                ].map((preset) => {
                  const isCurrent = activePreset === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => handleSelectPeriodPreset(preset.key)}
                      style={{
                        padding: '0.45rem 0.85rem',
                        borderRadius: '9px',
                        fontSize: '0.8rem',
                        fontWeight: isCurrent ? 800 : 650,
                        border: isCurrent ? '1px solid #2563eb' : '1px solid #e2e8f0',
                        background: isCurrent ? '#eff6ff' : '#ffffff',
                        color: isCurrent ? '#1d4ed8' : '#475569',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        boxShadow: isCurrent ? '0 1px 2px rgba(37,99,235,0.1)' : 'none'
                      }}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Direct Date Range Inputs */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>Desde:</span>
                  <input
                    type="date"
                    name="startDate"
                    value={filters.startDate}
                    onChange={handleFilterChange}
                    style={{
                      padding: '0.4rem 0.65rem',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      fontSize: '0.8rem',
                      fontWeight: 650,
                      color: '#0f172a',
                      background: '#f8fafc',
                      outline: 'none'
                    }}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>Hasta:</span>
                  <input
                    type="date"
                    name="endDate"
                    value={filters.endDate}
                    onChange={handleFilterChange}
                    style={{
                      padding: '0.4rem 0.65rem',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      fontSize: '0.8rem',
                      fontWeight: 650,
                      color: '#0f172a',
                      background: '#f8fafc',
                      outline: 'none'
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 5 Executive KPI Metric Cards */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '1rem'
            }}>
              {/* Card 1: Colaboradores */}
              <div style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '16px',
                padding: '1.2rem 1.3rem',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.75rem',
                borderTop: '3px solid #6366f1'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      COLABORADORES
                    </span>
                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#0f172a', marginTop: '0.25rem', letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                      {totalEmployeesCount}
                    </div>
                  </div>
                  <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Users size={20} color="#6366f1" />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: '#64748b', fontWeight: 650 }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#6366f1' }}></span>
                  <span>{filteredPayroll.length < computedPayroll.length ? 'Plantilla filtrada' : 'Total en nómina activa'}</span>
                </div>
              </div>

              {/* Card 2: Horas Extras Totales */}
              <div style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '16px',
                padding: '1.2rem 1.3rem',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.75rem',
                borderTop: '3px solid #2563eb'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      HORAS EXTRAS TOTALES
                    </span>
                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#2563eb', marginTop: '0.25rem', letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                      {totalOvertimeFormatted}
                    </div>
                  </div>
                  <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <TrendingUp size={20} color="#2563eb" />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: '#1e40af', fontWeight: 700 }}>
                  <span style={{ background: '#dbeafe', padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                    ~{totalOvertimeHoursDecimal} hrs
                  </span>
                  <span>adicionales acumuladas</span>
                </div>
              </div>

              {/* Card 3: Tardanzas Netas */}
              <div style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '16px',
                padding: '1.2rem 1.3rem',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.75rem',
                borderTop: '3px solid #f59e0b'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      TARDANZAS NETAS
                    </span>
                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: totalLatenessMinsAll > 0 ? '#d97706' : '#10b981', marginTop: '0.25rem', letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                      {totalLatenessFormatted}
                    </div>
                  </div>
                  <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#fffbeb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <AlertTriangle size={20} color="#d97706" />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: '#b45309', fontWeight: 700 }}>
                  <span style={{ background: '#fef3c7', padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                    {totalLatenessMinsAll} min
                  </span>
                  <span>netos tras 15m tolerancia</span>
                </div>
              </div>

              {/* Card 4: Feriados Oficiales */}
              <div style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '16px',
                padding: '1.2rem 1.3rem',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.75rem',
                borderTop: '3px solid #10b981'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      FERIADOS OFICIALES
                    </span>
                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: '#047857', marginTop: '0.25rem', letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                      {totalHolidayHoursAll} hrs
                    </div>
                  </div>
                  <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#ecfdf5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Palmtree size={20} color="#059669" />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: '#047857', fontWeight: 700 }}>
                  <span style={{ background: '#d1fae5', padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                    RD$ {totalHolidayPayAll.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                  </span>
                  <span>recargo legal 2.00x</span>
                </div>
              </div>

              {/* Card 5: Ausencias Injustificadas */}
              <div style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '16px',
                padding: '1.2rem 1.3rem',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.75rem',
                borderTop: totalAbsencesAll > 0 ? '3px solid #ef4444' : '3px solid #10b981'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                      AUSENCIAS TOTALES
                    </span>
                    <div style={{ fontSize: '1.85rem', fontWeight: 900, color: totalAbsencesAll > 0 ? '#dc2626' : '#10b981', marginTop: '0.25rem', letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>
                      {totalAbsencesAll}
                    </div>
                  </div>
                  <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: totalAbsencesAll > 0 ? '#fef2f2' : '#ecfdf5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <AlertOctagon size={20} color={totalAbsencesAll > 0 ? '#ef4444' : '#10b981'} />
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: totalAbsencesAll > 0 ? '#b91c1c' : '#059669', fontWeight: 700 }}>
                  <span style={{ background: totalAbsencesAll > 0 ? '#fee2e2' : '#d1fae5', padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                    {totalAbsencesAll > 0 ? `${totalAbsencesAll} faltas` : '100% Asistencia'}
                  </span>
                  <span>{totalAbsencesAll > 0 ? 'Deducibles de nómina' : 'Sin inasistencias'}</span>
                </div>
              </div>
            </div>

            {/* Smart Calculation Guidance Banner */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '14px',
              padding: '0.85rem 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '1rem',
              flexWrap: 'wrap'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '280px' }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#e0e7ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Info size={17} color="#4338ca" />
                </div>
                <div style={{ fontSize: '0.8rem', color: '#475569', lineHeight: 1.45 }}>
                  <strong style={{ color: '#0f172a' }}>Reglas de Cómputo Automático:</strong> Tolerancia matutina de 15 min exonerada • Cierres oficiales L-V (20:00), Sáb (18:00) y Dom (17:00) exoneran salida anticipada • Feriados con recargo 2.00x legal.
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '0.25rem 0.6rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>
                  🌅 15m Tolerancia
                </span>
                <span style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '0.25rem 0.6rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, color: '#334155' }}>
                  🏪 Cierres Tienda
                </span>
                <span style={{ background: '#ffffff', border: '1px solid #cbd5e1', padding: '0.25rem 0.6rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700, color: '#047857' }}>
                  🌴 Ley 2.00x
                </span>
              </div>
            </div>

            {/* Payroll Sub-Header Filter Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap', background: '#f8fafc', padding: '1rem', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', gap: '1rem', flex: 1, flexWrap: 'wrap' }}>
                
                {/* Search Bar */}
                <div style={{ position: 'relative', minWidth: '220px', flex: 1 }}>
                  <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '1rem', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    placeholder="Buscar empleado por nombre..."
                    value={payrollSearch}
                    onChange={(e) => { setPayrollSearch(e.target.value); setPayrollPage(1); }}
                    style={{ padding: '0.6rem 1rem 0.6rem 2.4rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', outline: 'none', background: 'white', width: '100%' }}
                  />
                </div>

                {/* Localidad Filter */}
                <div style={{ minWidth: '180px' }}>
                  {!isGlobalAdmin && userSalonId ? (
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.6rem 1rem', background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', borderRadius: '10px', fontSize: '0.85rem', fontWeight: 800, width: '100%', boxSizing: 'border-box' }}>
                      <MapPin size={15} />
                      <span>{salons.find(s => String(s.id) === String(userSalonId))?.name?.replace('Abatte Peluquería ', '') || 'Mi Sucursal'}</span>
                    </div>
                  ) : (
                    <select
                      name="salonId"
                      value={filters.salonId}
                      onChange={(e) => { handleFilterChange(e); setPayrollPage(1); }}
                      style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', outline: 'none', background: 'white', width: '100%', cursor: 'pointer', fontWeight: 650, color: '#334155' }}
                    >
                      <option value="">Todas las localidades</option>
                      {salons.map(sal => (
                        <option key={sal.id} value={sal.id}>{sal.name.replace('Abatte Peluquería ', '')}</option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Filter Selector */}
                <div style={{ minWidth: '180px' }}>
                  <select
                    value={payrollFilter}
                    onChange={(e) => { setPayrollFilter(e.target.value); setPayrollPage(1); }}
                    style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', outline: 'none', background: 'white', width: '100%', cursor: 'pointer', fontWeight: 650, color: '#334155' }}
                  >
                    <option value="all">Ver Todos los Empleados</option>
                    <option value="holidays">🌴 Solo con Feriados Trabajados</option>
                    <option value="tardy">⚠️ Solo con Tardanzas</option>
                    <option value="overtime">🚀 Solo con Horas Extras</option>
                    <option value="descanso">🏖️ Solo con Descansos</option>
                    <option value="absent">🛑 Solo con Ausencias</option>
                  </select>
                </div>

              </div>

              {/* Punto 5: Actualización automática en tiempo real & PDF Print */}
              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <div
                  title="Los ponches, horarios y descansos se sincronizan automáticamente en tiempo real con nómina"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    padding: '0.55rem 0.95rem',
                    borderRadius: '10px',
                    fontSize: '0.8rem',
                    fontWeight: 750,
                    background: '#f0fdf4',
                    color: '#15803d',
                    border: '1px solid #bbf7d0',
                    fontFamily: '"Plus Jakarta Sans", sans-serif'
                  }}
                >
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#22c55e', display: 'inline-block', boxShadow: '0 0 0 2px rgba(34, 197, 94, 0.2)' }}></span>
                  <span>Sincronización en vivo activa</span>
                </div>

                <button
                  onClick={handlePrintPayroll}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.6rem 1.25rem',
                    borderRadius: '10px',
                    fontSize: '0.85rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    background: 'white',
                    color: '#334155',
                    border: '1px solid #cbd5e1',
                    fontFamily: '"Plus Jakarta Sans", sans-serif'
                  }}
                >
                  <Printer size={15} />
                  <span>Imprimir / Guardar PDF</span>
                </button>
              </div>
            </div>

            {/* Summary Table */}
            <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '1rem 1.25rem', color: '#64748b', fontWeight: 800 }}>Empleado</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#64748b', fontWeight: 800, textAlign: 'center' }}>Días Laborados</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#047857', fontWeight: 800, textAlign: 'center' }}>🌴 Horas Feriados</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#047857', fontWeight: 800, textAlign: 'right' }}>💰 Pago Feriados</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#64748b', fontWeight: 800, textAlign: 'center' }}>Tardanza Neta</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#64748b', fontWeight: 800, textAlign: 'center' }}>Horas Extra Totales</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#7e22ce', fontWeight: 800, textAlign: 'center' }}>🏖️ Descanso</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#64748b', fontWeight: 800, textAlign: 'center' }}>Ausencias / Faltas</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#64748b', fontWeight: 800, textAlign: 'center' }}>Puntualidad</th>
                      <th style={{ padding: '1rem 1.25rem', color: '#64748b', fontWeight: 800, textAlign: 'center' }}>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedPayroll.map(p => (
                      <tr 
                        key={p.id} 
                        className="hover-row" 
                        style={{ borderBottom: '1px solid #f1f5f9', cursor: 'pointer' }}
                        onClick={() => setSelectedEmployeeDetailId(p.id)}
                      >
                        <td style={{ padding: '1rem 1.25rem', fontWeight: 800, color: '#09090b' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#dbeafe', color: '#1e40af', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 800 }}>
                              {getInitials(p.nombre)}
                            </div>
                            <div>
                              <div>{p.nombre}</div>
                              <div style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 500 }}>ID: {p.id} • {p.posicion || 'Colaborador'}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center', fontWeight: 700, color: '#475569' }}>
                          {p.daysWorked} días
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center', fontWeight: 800, color: p.holidayHoursWorked > 0 ? '#047857' : '#94a3b8' }}>
                          {p.holidayHoursWorked > 0 ? (
                            <span style={{ background: '#ecfdf5', color: '#047857', padding: '0.25rem 0.6rem', borderRadius: '6px', border: '1px solid #a7f3d0' }}>
                              🌴 {p.holidayHoursWorked} hrs
                            </span>
                          ) : '0 hrs'}
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'right', fontWeight: 900, color: p.holidayPayAmount > 0 ? '#047857' : '#94a3b8' }}>
                          {p.holidayPayAmount > 0 ? `RD$ ${p.holidayPayAmount.toLocaleString('es-DO', { minimumFractionDigits: 2 })}` : 'RD$ 0.00'}
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center', fontWeight: 700, color: p.totalLateness > 0 ? '#b91c1c' : '#64748b' }}>
                          {p.totalLateness > 0 ? (
                            <span style={{ background: '#fffbeb', color: '#d97706', padding: '0.25rem 0.55rem', borderRadius: '6px', fontWeight: 800 }}>
                              ⚠️ {formatMins(p.totalLateness)}
                            </span>
                          ) : '0 min'}
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center', fontWeight: 800, color: p.totalOvertime > 0 ? '#16a34a' : '#64748b' }}>
                          {p.totalOvertime > 0 ? (
                            <span style={{ background: '#eff6ff', color: '#2563eb', padding: '0.25rem 0.55rem', borderRadius: '6px', fontWeight: 800 }}>
                              🚀 {formatMins(p.totalOvertime)}
                            </span>
                          ) : '0 min'}
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center', fontWeight: 800, color: (p.totalDescanso || 0) > 0 ? '#7e22ce' : '#64748b' }}>
                          {(p.totalDescanso || 0) > 0 ? (
                            <span style={{ background: '#faf5ff', color: '#7e22ce', padding: '0.25rem 0.55rem', borderRadius: '6px', fontWeight: 800, border: '1px solid #f3e8ff' }}>
                              🏖️ {formatMins(p.totalDescanso)}
                            </span>
                          ) : '0 min'}
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center', fontWeight: 700, color: p.absencesCount > 0 ? '#b91c1c' : '#64748b' }}>
                          <span style={p.absencesCount > 0 ? { background: '#fef2f2', color: '#ef4444', padding: '0.25rem 0.5rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 } : {}}>
                            {p.absencesCount}
                          </span>
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>
                          <span style={{
                            padding: '0.25rem 0.6rem',
                            borderRadius: '99px',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            background: p.punctualityRate >= 90 ? '#dcfce7' : (p.punctualityRate >= 75 ? '#fef3c7' : '#fee2e2'),
                            color: p.punctualityRate >= 90 ? '#15803d' : (p.punctualityRate >= 75 ? '#b45309' : '#b91c1c')
                          }}>
                            {p.punctualityRate}%
                          </span>
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEmployeeDetailId(p.id);
                            }}
                            style={{
                              background: '#f1f5f9',
                              border: '1px solid #cbd5e1',
                              color: '#0f172a',
                              padding: '0.4rem 0.75rem',
                              borderRadius: '8px',
                              fontSize: '0.75rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem'
                            }}
                          >
                            👁️ Ver Quincena ▾
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredPayroll.length === 0 && (
                      <tr>
                        <td colSpan="9" style={{ textAlign: 'center', padding: '3rem 0', color: '#94a3b8', fontWeight: 600 }}>
                          {loading ? (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', color: '#4f46e5' }}>
                              <RefreshCw size={18} className="animate-spin" />
                              <span>Calculando nómina y horas de asistencia...</span>
                            </div>
                          ) : (
                            'No se encontraron empleados que coincidan con los filtros.'
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pagination Controls */}
            {filteredPayroll.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginTop: '0.5rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    onClick={() => setPayrollPage(prev => Math.max(1, prev - 1))}
                    disabled={currentPagePayroll === 1}
                    style={{
                      padding: '0.5rem 0.85rem',
                      background: 'white',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      color: '#64748b',
                      opacity: currentPagePayroll === 1 ? 0.5 : 1
                    }}
                  >
                    Anterior
                  </button>
                  <button
                    style={{
                      padding: '0.5rem 1rem',
                      background: '#09090b',
                      border: 'none',
                      color: 'white',
                      borderRadius: '8px',
                      fontSize: '0.8rem',
                      fontWeight: 800
                    }}
                  >
                    {currentPagePayroll} / {totalPages}
                  </button>
                  <button
                    onClick={() => setPayrollPage(prev => Math.min(totalPages, prev + 1))}
                    disabled={currentPagePayroll === totalPages}
                    style={{
                      padding: '0.5rem 0.85rem',
                      background: 'white',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      color: '#64748b',
                      opacity: currentPagePayroll === totalPages ? 0.5 : 1
                    }}
                  >
                    Siguiente
                  </button>
                </div>
                <div style={{ fontSize: '0.82rem', color: '#64748b', fontWeight: 650 }}>
                  Mostrando {(currentPagePayroll - 1) * itemsPerPage + 1} - {Math.min(currentPagePayroll * itemsPerPage, filteredPayroll.length)} de {filteredPayroll.length} empleados
                </div>
              </div>
            )}

          </div>
        );
      })()}

      {/* TAB: CALENDARIO DE DÍAS FERIADOS */}
      {activeTab === 'holidays' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
          
          {/* Header Banner & Controls */}
          <div style={{
            background: 'linear-gradient(135deg, #064e3b 0%, #047857 100%)',
            borderRadius: '20px',
            padding: isMobile ? '1.5rem' : '2rem',
            color: '#ffffff',
            boxShadow: '0 10px 25px -5px rgba(4, 120, 87, 0.3)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1.5rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
              <div style={{
                background: 'rgba(255, 255, 255, 0.15)',
                padding: '1rem',
                borderRadius: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backdropFilter: 'blur(4px)',
                border: '1px solid rgba(255, 255, 255, 0.2)'
              }}>
                <Calendar size={32} color="#ffffff" strokeWidth={2.3} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: isMobile ? '1.35rem' : '1.65rem', fontWeight: 900, margin: 0, letterSpacing: '-0.3px' }}>
                    Calendario Oficial de Días Feriados
                  </h2>
                  <span style={{
                    background: 'rgba(255, 255, 255, 0.2)',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    padding: '0.2rem 0.6rem',
                    borderRadius: '99px',
                    border: '1px solid rgba(255, 255, 255, 0.3)'
                  }}>
                    RD &middot; Ley Laboral Art. 205
                  </span>
                </div>
                <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.88rem', color: '#d1fae5', maxWidth: '650px' }}>
                  Control de días no laborables oficiales y festivos empresariales. Las horas trabajadas en estos días se computan automáticamente para pago con recargo legal en Nómina.
                </p>
              </div>
            </div>

            {/* Actions Bar */}
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              {/* Year Selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(255, 255, 255, 0.12)', padding: '0.35rem 0.75rem', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.25)' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 750, color: '#ecfdf5' }}>Año:</span>
                <select
                  value={holidayYear}
                  onChange={(e) => setHolidayYear(e.target.value)}
                  style={{ background: 'transparent', color: '#ffffff', fontWeight: 900, fontSize: '0.9rem', border: 'none', outline: 'none', cursor: 'pointer' }}
                >
                  <option value="2025" style={{ color: '#09090b' }}>2025</option>
                  <option value="2026" style={{ color: '#09090b' }}>2026</option>
                  <option value="2027" style={{ color: '#09090b' }}>2027</option>
                </select>
              </div>

              {canManageHolidays && (
                <>
                  <button
                    onClick={() => handleOpenHolidayModal()}
                    style={{
                      background: '#ffffff',
                      color: '#047857',
                      fontWeight: 850,
                      padding: '0.65rem 1.25rem',
                      borderRadius: '12px',
                      border: 'none',
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span>+ Agregar Feriado</span>
                  </button>

                  <button
                    onClick={handleSeedDefaultHolidays}
                    disabled={holidayLoading}
                    style={{
                      background: 'rgba(255, 255, 255, 0.15)',
                      color: '#ffffff',
                      fontWeight: 750,
                      padding: '0.65rem 1.1rem',
                      borderRadius: '12px',
                      border: '1px solid rgba(255, 255, 255, 0.3)',
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      backdropFilter: 'blur(4px)'
                    }}
                    title="Restablece los 12 feriados nacionales oficiales de la República Dominicana"
                  >
                    <RefreshCw size={14} className={holidayLoading ? 'animate-spin' : ''} />
                    <span>Restablecer Oficiales RD</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Quick Metrics KPI Cards */}
          {(() => {
            const todayDRStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
            const upcoming = holidays.filter(h => (h.is_active || h.is_active === 1) && h.date >= todayDRStr);
            const nextHol = upcoming.length > 0 ? upcoming[0] : null;
            const activeCount = holidays.filter(h => h.is_active || h.is_active === 1).length;

            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem' }}>
                <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
                  <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Feriados del Año</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.4rem' }}>
                    <h3 style={{ fontSize: '1.85rem', fontWeight: 900, color: '#09090b', margin: 0 }}>{holidays.length}</h3>
                    <span style={{ fontSize: '0.78rem', color: '#047857', fontWeight: 700 }}>({activeCount} activos)</span>
                  </div>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>Año fiscal {holidayYear}</p>
                </div>

                <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
                  <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Próximo Día Feriado</span>
                  <div style={{ marginTop: '0.4rem' }}>
                    {nextHol ? (
                      <div>
                        <h4 style={{ fontSize: '1.05rem', fontWeight: 900, color: '#047857', margin: 0 }}>{nextHol.name}</h4>
                        <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.78rem', color: '#475569', fontWeight: 700 }}>
                          📅 {formatDRDate(nextHol.date)}
                        </p>
                      </div>
                    ) : (
                      <div>
                        <h4 style={{ fontSize: '1rem', fontWeight: 800, color: '#94a3b8', margin: 0 }}>Sin feriados pendientes</h4>
                        <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.75rem', color: '#cbd5e1' }}>Completados en este ciclo</p>
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
                  <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Recargo de Ley República Dominicana</span>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.4rem' }}>
                    <h3 style={{ fontSize: '1.85rem', fontWeight: 900, color: '#047857', margin: 0 }}>2.00x</h3>
                    <span style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 800 }}>(+100% Recargo)</span>
                  </div>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.75rem', color: '#94a3b8' }}>Art. 205 Código de Trabajo RD</p>
                </div>

                <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
                  <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Cálculo por Horas Trabajadas</span>
                  <div style={{ marginTop: '0.4rem' }}>
                    <h4 style={{ fontSize: '0.95rem', fontWeight: 900, color: '#09090b', margin: 0 }}>Proporcional Exacto</h4>
                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                      Ej. 4h laboradas = 4h pagadas a tarifa doble de feriado.
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Banner Instructivo */}
          <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '1rem 1.25rem', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span style={{ fontSize: '1.2rem' }}>💡</span>
            <div style={{ fontSize: '0.82rem', color: '#065f46', lineHeight: 1.4 }}>
              <strong>Regla de Cálculo en Nómina:</strong> Todo empleado que registre ponche de asistencia en una fecha marcada como día feriado activo recibirá el pago correspondiente a las horas exactas trabajadas <code>(Salario Base / 23.83 / 8) &times; Multiplicador</code>, alimentando automáticamente la columna <strong>Feriados</strong> en el cálculo quincenal.
            </div>
          </div>

          {/* Holidays Data Table */}
          <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 10px rgba(0,0,0,0.01)' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 800 }}>
                    <th style={{ padding: '1rem 1.25rem' }}>Fecha</th>
                    <th style={{ padding: '1rem 1.25rem' }}>Día de la Semana</th>
                    <th style={{ padding: '1rem 1.25rem' }}>Nombre del Feriado</th>
                    <th style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>Tipo</th>
                    <th style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>Factor de Pago</th>
                    <th style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>Personal con Ponche</th>
                    <th style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>Estado</th>
                    {canManageHolidays && (
                      <th style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {holidayLoading ? (
                    <tr>
                      <td colSpan={canManageHolidays ? 8 : 7} style={{ textAlign: 'center', padding: '3rem 0', color: '#64748b' }}>
                        <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 0.5rem', animation: 'spin 1s linear infinite', color: '#10b981' }} />
                        <div>Cargando calendario de feriados...</div>
                      </td>
                    </tr>
                  ) : holidays.length === 0 ? (
                    <tr>
                      <td colSpan={canManageHolidays ? 8 : 7} style={{ textAlign: 'center', padding: '3rem 0', color: '#94a3b8', fontWeight: 600 }}>
                        No hay feriados registrados para el año {holidayYear}. {canManageHolidays ? 'Pulsa "Restablecer Oficiales RD" para cargar los feriados oficiales.' : ''}
                      </td>
                    </tr>
                  ) : (
                    holidays.map(holiday => {
                      const dayOfWeekNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
                      const holDateParts = holiday.date ? holiday.date.split('-') : [];
                      let dayName = '';
                      if (holDateParts.length === 3) {
                        const dObj = new Date(Date.UTC(parseInt(holDateParts[0]), parseInt(holDateParts[1]) - 1, parseInt(holDateParts[2]), 12, 0, 0));
                        dayName = dayOfWeekNames[dObj.getUTCDay()] || '';
                      }

                      // Check employees who punched on this holiday date in logs
                      const holidayPunches = logs.filter(l => getDRDateKey(l.timestamp) === holiday.date && l.type === 'Check-In');
                      const uniqueWorkedEmps = [...new Set(holidayPunches.map(p => p.employeeName || p.employee_id))];

                      return (
                        <tr key={holiday.id} className="hover-row" style={{ borderBottom: '1px solid #f1f5f9' }}>
                          {/* Date */}
                          <td style={{ padding: '1rem 1.25rem', fontWeight: 800, color: '#09090b', whiteSpace: 'nowrap' }}>
                            📅 {formatDRDate(holiday.date)}
                          </td>

                          {/* Weekday */}
                          <td style={{ padding: '1rem 1.25rem', fontWeight: 700, color: '#475569' }}>
                            <span style={{ background: '#f1f5f9', padding: '0.25rem 0.6rem', borderRadius: '6px', fontSize: '0.78rem', color: '#334155' }}>
                              {dayName || 'N/A'}
                            </span>
                          </td>

                          {/* Name & notes */}
                          <td style={{ padding: '1rem 1.25rem', fontWeight: 800, color: '#09090b' }}>
                            <div>{holiday.name}</div>
                            {holiday.notes && (
                              <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 500, marginTop: '2px' }}>
                                {holiday.notes}
                              </div>
                            )}
                          </td>

                          {/* Type */}
                          <td style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>
                            <span style={{
                              padding: '0.25rem 0.65rem',
                              borderRadius: '99px',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              background: holiday.type === 'Oficial' ? '#ecfdf5' : (holiday.type === 'Empresarial' ? '#f5f3ff' : '#eff6ff'),
                              color: holiday.type === 'Oficial' ? '#047857' : (holiday.type === 'Empresarial' ? '#6b21a8' : '#1d4ed8'),
                              border: holiday.type === 'Oficial' ? '1px solid #a7f3d0' : (holiday.type === 'Empresarial' ? '1px solid #ddd6fe' : '1px solid #bfdbfe')
                            }}>
                              {holiday.type || 'Oficial'}
                            </span>
                          </td>

                          {/* Rate Multiplier */}
                          <td style={{ padding: '1rem 1.25rem', textAlign: 'center', fontWeight: 850, color: '#047857' }}>
                            <span style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '0.25rem 0.6rem', borderRadius: '8px', fontSize: '0.8rem' }}>
                              {Number(holiday.rate_multiplier || 2.00).toFixed(2)}x ({(Number(holiday.rate_multiplier || 2.00) - 1) * 100}% extra)
                            </span>
                          </td>

                          {/* Employees who punched */}
                          <td style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>
                            {uniqueWorkedEmps.length > 0 ? (
                              <span style={{
                                background: '#dbeafe',
                                color: '#1e40af',
                                padding: '0.25rem 0.6rem',
                                borderRadius: '99px',
                                fontSize: '0.75rem',
                                fontWeight: 800,
                                border: '1px solid #bfdbfe',
                                cursor: 'help'
                              }} title={`Colaboradores: ${uniqueWorkedEmps.join(', ')}`}>
                                👥 {uniqueWorkedEmps.length} colaboradores
                              </span>
                            ) : (
                              <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>0 ponches</span>
                            )}
                          </td>

                          {/* Active / Inactive Switch */}
                          <td style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>
                            {canManageHolidays ? (
                              <button
                                type="button"
                                onClick={() => handleToggleHolidayActive(holiday)}
                                style={{
                                  border: 'none',
                                  background: holiday.is_active ? '#dcfce7' : '#f1f5f9',
                                  color: holiday.is_active ? '#15803d' : '#94a3b8',
                                  padding: '0.35rem 0.75rem',
                                  borderRadius: '99px',
                                  fontWeight: 800,
                                  fontSize: '0.75rem',
                                  cursor: 'pointer',
                                  transition: 'all 0.15s ease',
                                  border: holiday.is_active ? '1px solid #bbf7d0' : '1px solid #cbd5e1'
                                }}
                              >
                                {holiday.is_active ? '✓ Activo' : '✕ Inactivo'}
                              </button>
                            ) : (
                              <span style={{
                                display: 'inline-block',
                                background: holiday.is_active ? '#dcfce7' : '#f1f5f9',
                                color: holiday.is_active ? '#15803d' : '#94a3b8',
                                padding: '0.35rem 0.75rem',
                                borderRadius: '99px',
                                fontWeight: 800,
                                fontSize: '0.75rem',
                                border: holiday.is_active ? '1px solid #bbf7d0' : '1px solid #cbd5e1'
                              }}>
                                {holiday.is_active ? '✓ Activo' : '✕ Inactivo'}
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          {canManageHolidays && (
                            <td style={{ padding: '1rem 1.25rem', textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'center' }}>
                                <button
                                  onClick={() => handleOpenHolidayModal(holiday)}
                                  style={{
                                    background: 'white',
                                    border: '1px solid #cbd5e1',
                                    borderRadius: '8px',
                                    padding: '0.4rem 0.65rem',
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    color: '#334155',
                                    cursor: 'pointer'
                                  }}
                                >
                                  Editar
                                </button>
                                <button
                                  onClick={() => handleDeleteHoliday(holiday.id, holiday.name)}
                                  style={{
                                    background: '#fef2f2',
                                    border: '1px solid #fecaca',
                                    borderRadius: '8px',
                                    padding: '0.4rem 0.65rem',
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    color: '#dc2626',
                                    cursor: 'pointer'
                                  }}
                                >
                                  Eliminar
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* Modal - Crear / Editar Día Feriado */}
      {isHolidayModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(9, 9, 11, 0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', borderRadius: '24px', width: '90%', maxWidth: '480px', border: '1px solid #e2e8f0', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.15)', overflow: 'hidden' }}>
            
            {/* Modal Header */}
            <div style={{ padding: '1.25rem 1.75rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#09090b', letterSpacing: '-0.3px', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span>🌴</span> {editingHoliday ? 'Editar Día Feriado' : 'Registrar Nuevo Día Feriado'}
              </h3>
              <button
                onClick={() => setIsHolidayModalOpen(false)}
                style={{ border: 'none', background: 'transparent', fontSize: '1.2rem', cursor: 'pointer', color: '#94a3b8', fontWeight: 700 }}
              >
                ✕
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveHoliday} style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                  Fecha del Feriado *
                </label>
                <input
                  type="date"
                  required
                  value={holidayForm.date}
                  onChange={(e) => setHolidayForm({ ...holidayForm, date: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                  Nombre del Feriado *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Día de la Constitución, Viernes Santo..."
                  value={holidayForm.name}
                  onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', outline: 'none' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                    Tipo de Feriado
                  </label>
                  <select
                    value={holidayForm.type}
                    onChange={(e) => setHolidayForm({ ...holidayForm, type: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
                  >
                    <option value="Oficial">Oficial Nacional</option>
                    <option value="Empresarial">Festivo Empresa</option>
                    <option value="Especial">Especial / Local</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                    Multiplicador Pago *
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="1.0"
                    max="4.0"
                    required
                    value={holidayForm.rate_multiplier}
                    onChange={(e) => setHolidayForm({ ...holidayForm, rate_multiplier: parseFloat(e.target.value) || 2.00 })}
                    style={{ width: '100%', padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', outline: 'none' }}
                  />
                  <span style={{ fontSize: '0.68rem', color: '#047857', fontWeight: 650, marginTop: '2px', display: 'block' }}>
                    2.00x = 100% de recargo legal RD
                  </span>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                  Estado de Computación
                </label>
                <select
                  value={holidayForm.is_active}
                  onChange={(e) => setHolidayForm({ ...holidayForm, is_active: parseInt(e.target.value, 10) })}
                  style={{ width: '100%', padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', background: 'white', cursor: 'pointer' }}
                >
                  <option value="1">Activo (Aplica recargo automático en nómina)</option>
                  <option value="0">Inactivo (No computar para pago)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                  Notas / Observaciones
                </label>
                <textarea
                  rows="2"
                  placeholder="Información adicional sobre el feriado..."
                  value={holidayForm.notes}
                  onChange={(e) => setHolidayForm({ ...holidayForm, notes: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.85rem', outline: 'none', resize: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setIsHolidayModalOpen(false)}
                  disabled={holidayLoading}
                  style={{ background: '#f1f5f9', color: '#475569', border: 'none', padding: '0.65rem 1.2rem', borderRadius: '10px', fontSize: '0.85rem', fontWeight: 750, cursor: 'pointer' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={holidayLoading}
                  style={{ background: '#047857', color: 'white', border: 'none', padding: '0.65rem 1.4rem', borderRadius: '10px', fontSize: '0.85rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 4px 12px rgba(4, 120, 87, 0.25)' }}
                >
                  {holidayLoading ? 'Guardando...' : (editingHoliday ? 'Actualizar Feriado' : 'Guardar Día Feriado')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal - Authorize Temporary Schedule Override */}
      {isOverrideModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(9, 9, 11, 0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ background: 'white', borderRadius: '24px', width: '90%', maxWidth: '480px', border: '1px solid #e2e8f0', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.15)', overflow: 'hidden' }}>
            
            {/* Modal Header */}
            <div style={{ padding: '1.25rem 1.75rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#09090b', letterSpacing: '-0.3px' }}>Autorizar Cambio Temporal</h3>
              <button
                onClick={() => setIsOverrideModalOpen(false)}
                style={{ border: 'none', background: 'transparent', fontSize: '1.2rem', cursor: 'pointer', color: '#94a3b8', fontWeight: 700 }}
              >
                ✕
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveOverride} style={{ padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              
              {/* Mode Toggle (Pills) */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', background: '#f4f4f5', padding: '3px', borderRadius: '12px', border: '1px solid #e4e4e7', marginBottom: '0.25rem', gap: '3px' }}>
                <button
                  type="button"
                  onClick={() => setOverrideMode('individual')}
                  style={{
                    padding: '0.5rem 0.2rem', borderRadius: '9px', border: 'none',
                    background: overrideMode === 'individual' ? 'white' : 'transparent',
                    color: overrideMode === 'individual' ? '#09090b' : '#71717a',
                    fontWeight: overrideMode === 'individual' ? 800 : 600,
                    fontSize: '0.72rem', cursor: 'pointer', transition: 'all 0.15s ease',
                    boxShadow: overrideMode === 'individual' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                    textAlign: 'center', whiteSpace: 'nowrap'
                  }}
                >
                  Cambio Horario
                </button>
                <button
                  type="button"
                  onClick={() => setOverrideMode('descanso')}
                  style={{
                    padding: '0.5rem 0.2rem', borderRadius: '9px',
                    background: overrideMode === 'descanso' ? '#ecfdf5' : 'transparent',
                    color: overrideMode === 'descanso' ? '#047857' : '#71717a',
                    fontWeight: overrideMode === 'descanso' ? 800 : 600,
                    fontSize: '0.72rem', cursor: 'pointer', transition: 'all 0.15s ease',
                    boxShadow: overrideMode === 'descanso' ? '0 1px 3px rgba(16,185,129,0.2)' : 'none',
                    textAlign: 'center', whiteSpace: 'nowrap',
                    border: overrideMode === 'descanso' ? '1px solid #a7f3d0' : 'none'
                  }}
                >
                  🌴 Descanso Extra
                </button>
                <button
                  type="button"
                  onClick={() => setOverrideMode('swap')}
                  style={{
                    padding: '0.5rem 0.2rem', borderRadius: '9px', border: 'none',
                    background: overrideMode === 'swap' ? 'white' : 'transparent',
                    color: overrideMode === 'swap' ? '#09090b' : '#71717a',
                    fontWeight: overrideMode === 'swap' ? 800 : 600,
                    fontSize: '0.72rem', cursor: 'pointer', transition: 'all 0.15s ease',
                    boxShadow: overrideMode === 'swap' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                    textAlign: 'center', whiteSpace: 'nowrap'
                  }}
                >
                  🔁 Swap (2 Empleadas)
                </button>
                <button
                  type="button"
                  onClick={() => setOverrideMode('self')}
                  style={{
                    padding: '0.5rem 0.2rem', borderRadius: '9px', border: 'none',
                    background: overrideMode === 'self' ? 'white' : 'transparent',
                    color: overrideMode === 'self' ? '#09090b' : '#71717a',
                    fontWeight: overrideMode === 'self' ? 800 : 600,
                    fontSize: '0.72rem', cursor: 'pointer', transition: 'all 0.15s ease',
                    boxShadow: overrideMode === 'self' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                    textAlign: 'center', whiteSpace: 'nowrap'
                  }}
                >
                  🔄 Cambio Día Libre
                </button>
              </div>

              {overrideMode === 'descanso' ? (
                // Descanso Extraordinario Form Mode
                <>
                  <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '12px', padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#065f46', fontSize: '0.82rem', fontWeight: 800 }}>
                      🌴 Asignación de Día de Descanso Extraordinario
                    </div>
                    <p style={{ margin: 0, fontSize: '0.75rem', color: '#047857', lineHeight: 1.4 }}>
                      Este día se registrará como <strong>descanso autorizado excepcional</strong> para la fecha seleccionada. El día de descanso habitual del empleado se mantendrá intacto y <strong>no generará ausencia injustificada ni descuentos</strong>.
                    </p>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado</label>
                    <select
                      required
                      value={newOverrideForm.employeeId}
                      onChange={(e) => setNewOverrideForm(prev => ({ ...prev, employeeId: e.target.value }))}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none', background: 'white', cursor: 'pointer' }}
                    >
                      <option value="">Selecciona al empleado...</option>
                      {employees.map(emp => (
                        <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha de Descanso Extraordinario</label>
                    <input
                      type="date"
                      required
                      value={newOverrideForm.date}
                      onChange={(e) => setNewOverrideForm(prev => ({ ...prev, date: e.target.value }))}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                    />
                  </div>

                  {/* Control de Seguridad: Autorización por Perfil */}
                  {!isAdminUser ? (
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '0.85rem 1rem', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#991b1b', fontSize: '0.82rem', fontWeight: 800 }}>
                        🔒 Autorización de Administrador Requerida
                      </div>
                      <p style={{ margin: 0, fontSize: '0.74rem', color: '#b91c1c', lineHeight: 1.4 }}>
                        El personal de recepción requiere autorización con PIN de Administrador para asignar un descanso extraordinario.
                      </p>
                      <input
                        type="password"
                        maxLength={10}
                        required
                        placeholder="Ingrese PIN de Administrador"
                        value={newOverrideForm.adminPin}
                        onChange={(e) => setNewOverrideForm(prev => ({ ...prev, adminPin: e.target.value }))}
                        style={{ padding: '0.65rem 1rem', border: '1px solid #f87171', borderRadius: '10px', fontSize: '0.9rem', outline: 'none', background: 'white', fontWeight: 700 }}
                      />
                    </div>
                  ) : (
                    <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '0.5rem 0.85rem', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#166534', fontSize: '0.75rem', fontWeight: 700 }}>
                      ✓ Autorizado directamente como Administrador (no requiere PIN adicional)
                    </div>
                  )}
                </>
              ) : overrideMode === 'individual' ? (
                // Individual Form Mode
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado</label>
                    <select
                      required
                      value={newOverrideForm.employeeId}
                      onChange={(e) => setNewOverrideForm(prev => ({ ...prev, employeeId: e.target.value }))}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none', background: 'white', cursor: 'pointer' }}
                    >
                      <option value="">Selecciona al empleado...</option>
                      {employees.map(emp => (
                        <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha de Aplicación</label>
                    <input
                      type="date"
                      required
                      value={newOverrideForm.date}
                      onChange={(e) => setNewOverrideForm(prev => ({ ...prev, date: e.target.value }))}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Nueva Entrada</label>
                      <input
                        type="time"
                        required
                        value={newOverrideForm.newHoraEntrada}
                        onChange={(e) => setNewOverrideForm(prev => ({ ...prev, newHoraEntrada: e.target.value }))}
                        style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Nueva Salida</label>
                      <input
                        type="time"
                        required
                        value={newOverrideForm.newHoraSalida}
                        onChange={(e) => setNewOverrideForm(prev => ({ ...prev, newHoraSalida: e.target.value }))}
                        style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                      />
                    </div>
                  </div>
                </>
              ) : overrideMode === 'swap' ? (
                // Swap Form Mode between 2 employees
                <>
                  <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.76rem', color: '#1e40af', lineHeight: 1.4 }}>
                    ℹ️ <strong>Intercambio Automático Recíproco:</strong> En la fecha indicada, el <strong>Empleado A</strong> recibirá el turno/horario de <strong>Empleado B</strong>, y simultáneamente <strong>Empleado B</strong> recibirá el de <strong>Empleado A</strong> en una única confirmación.
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado A</label>
                    <select
                      required
                      value={newOverrideForm.employeeId}
                      onChange={(e) => setNewOverrideForm(prev => ({ ...prev, employeeId: e.target.value }))}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none', background: 'white', cursor: 'pointer' }}
                    >
                      <option value="">Selecciona empleado A...</option>
                      {employees.map(emp => (
                        <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado B (Intercambia con A)</label>
                    <select
                      required
                      value={newOverrideForm.employeeId2}
                      onChange={(e) => setNewOverrideForm(prev => ({ ...prev, employeeId2: e.target.value }))}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none', background: 'white', cursor: 'pointer' }}
                    >
                      <option value="">Selecciona empleado B...</option>
                      {employees.filter(emp => emp.id !== newOverrideForm.employeeId).map(emp => (
                        <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Fecha del Intercambio</label>
                    <input
                      type="date"
                      required
                      value={newOverrideForm.date}
                      onChange={(e) => setNewOverrideForm(prev => ({ ...prev, date: e.target.value }))}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                    />
                  </div>
                </>
              ) : (
                // Self-Swap Form Mode (Cambio de Día Libre - Misma Empleada)
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Empleado</label>
                    <select
                      required
                      value={newOverrideForm.employeeId}
                      onChange={(e) => {
                        const empId = e.target.value;
                        const selEmp = employees.find(emp => String(emp.id) === String(empId));
                        const shift = getEmployeeShiftForDate(selEmp, newOverrideForm.dateFree);
                        setNewOverrideForm(prev => ({ 
                          ...prev, 
                          employeeId: empId,
                          newHoraEntrada: shift.entrada,
                          newHoraSalida: shift.salida
                        }));
                      }}
                      style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none', background: 'white', cursor: 'pointer' }}
                    >
                      <option value="">Selecciona al empleado...</option>
                      {employees.map(emp => (
                        <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#e11d48', textTransform: 'uppercase' }}>Fecha que pasa a ser LIBRE</label>
                      <input
                        type="date"
                        required
                        value={newOverrideForm.dateFree}
                        onChange={(e) => {
                          const newDFree = e.target.value;
                          const selEmp = employees.find(emp => String(emp.id) === String(newOverrideForm.employeeId));
                          const shift = getEmployeeShiftForDate(selEmp, newDFree);
                          setNewOverrideForm(prev => ({ 
                            ...prev, 
                            dateFree: newDFree,
                            newHoraEntrada: shift.entrada,
                            newHoraSalida: shift.salida
                          }));
                        }}
                        style={{ padding: '0.65rem 1rem', border: '1px solid #fecdd3', background: '#fff1f2', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                      />
                      <span style={{ fontSize: '0.68rem', color: '#9f1239', fontWeight: 600 }}>Día que librará (sin falta)</span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#16a34a', textTransform: 'uppercase' }}>Fecha que LABORARÁ</label>
                      <input
                        type="date"
                        required
                        value={newOverrideForm.dateWork}
                        onChange={(e) => setNewOverrideForm(prev => ({ ...prev, dateWork: e.target.value }))}
                        style={{ padding: '0.65rem 1rem', border: '1px solid #bbf7d0', background: '#f0fdf4', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                      />
                      <span style={{ fontSize: '0.68rem', color: '#166534', fontWeight: 600 }}>Día libre que trabajará</span>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Entrada en día laborable</label>
                      <input
                        type="time"
                        required
                        value={newOverrideForm.newHoraEntrada}
                        onChange={(e) => setNewOverrideForm(prev => ({ ...prev, newHoraEntrada: e.target.value }))}
                        style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Salida en día laborable</label>
                      <input
                        type="time"
                        required
                        value={newOverrideForm.newHoraSalida}
                        onChange={(e) => setNewOverrideForm(prev => ({ ...prev, newHoraSalida: e.target.value }))}
                        style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                      />
                    </div>
                  </div>
                </>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Motivo / Justificación</label>
                <input
                  type="text"
                  required
                  placeholder={overrideMode === 'descanso' ? "Ej: Feriado dividido, permiso especial o descanso extraordinario" : overrideMode === 'self' ? "Ej: Cambió día libre de lunes a martes por diligencia personal" : overrideMode === 'swap' ? "Ej: Cambio de turno voluntario por viaje" : "Ej: Cita de salud o permiso especial"}
                  value={newOverrideForm.reason}
                  onChange={(e) => setNewOverrideForm(prev => ({ ...prev, reason: e.target.value }))}
                  style={{ padding: '0.65rem 1rem', border: '1px solid #cbd5e1', borderRadius: '10px', fontSize: '0.88rem', outline: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => setIsOverrideModalOpen(false)}
                  style={{ flex: 1, height: '48px', border: '1px solid #cbd5e1', background: 'white', color: '#64748b', borderRadius: '50px', fontWeight: 700, fontSize: '0.88rem', cursor: 'pointer', fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{ flex: 2, height: '48px', border: 'none', background: '#10b981', color: 'white', borderRadius: '50px', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', boxShadow: '0 4px 10px rgba(16,185,129,0.2)', fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                >
                  {loading ? 'Guardando...' : (overrideMode === 'descanso' ? 'Autorizar Descanso Extraordinario' : overrideMode === 'self' ? 'Confirmar Cambio de Día Libre' : overrideMode === 'swap' ? 'Confirmar Intercambio (Ambos)' : 'Confirmar Autorización')}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Full Photo Modal overlay */}
      {selectedPhoto && (
        <div 
          onClick={() => setSelectedPhoto(null)}
          style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', background: 'rgba(9, 9, 11, 0.75)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, cursor: 'zoom-out' }}
        >
          <div style={{ position: 'relative', maxWidth: '400px', width: '90%', background: 'white', borderRadius: '24px', overflow: 'hidden', border: '1px solid #e2e8f0', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
            <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 800, fontSize: '0.9rem' }}>Foto de Validación Biométrica</span>
              <button 
                onClick={() => setSelectedPhoto(null)}
                style={{ border: 'none', background: 'transparent', fontSize: '1.1rem', fontWeight: 800, cursor: 'pointer', color: '#64748b' }}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: '1.5rem', background: '#f8fafc', textAlign: 'center' }}>
              <img src={selectedPhoto} alt="Validación completa" style={{ width: '100%', height: '300px', objectFit: 'contain', borderRadius: '12px', background: 'white', border: '1px solid #e2e8f0' }} />
            </div>
          </div>
        </div>
      )}

      {/* Adjust Pending Modal */}
      {isAdjustModalOpen && selectedPendingRecord && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '1rem',
          backdropFilter: 'blur(4px)'
        }}>
          <div style={{
            background: 'white',
            borderRadius: '20px',
            padding: '2rem',
            width: '100%',
            maxWidth: '500px',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)',
            position: 'relative'
          }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 900, margin: '0 0 0.5rem 0', color: '#09090b' }}>Regularizar Ponches Omitidos</h3>
            <p style={{ fontSize: '0.85rem', color: '#64748b', margin: '0 0 1.5rem 0' }}>
              Ajuste manual para <strong>{selectedPendingRecord.employeeName}</strong> el <strong>{formatDRDate(selectedPendingRecord.date)}</strong>
            </p>

            <form onSubmit={handleSaveAdjustment} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              
              {/* Aviso cuando el sistema detectó automáticamente un ponche único nocturno como Salida */}
              {selectedPendingRecord.reclassifiedAsCheckOut && selectedPendingRecord.checkOut && (
                <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: '10px', padding: '0.65rem 0.85rem', fontSize: '0.75rem', color: '#92400e', fontWeight: 600 }}>
                  ℹ️ El ponche de las <strong>{selectedPendingRecord.checkOut.time.substring(0, 5)}</strong> se detectó automáticamente como <strong>Salida</strong> porque coincide con el cierre de su turno. Solo confirma la hora real de Entrada.
                </div>
              )}

              {/* Helper rápido cuando olvidó ponchar entrada y el ponche de salida quedó registrado como entrada */}
              {selectedPendingRecord.checkIn && !selectedPendingRecord.checkOut && (
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '0.65rem 0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.75rem', color: '#1e3a8a', fontWeight: 600 }}>
                    ¿Olvidó ponchar la entrada y el ponche de las <strong>{selectedPendingRecord.checkIn.time.substring(0, 5)}</strong> era la salida?
                  </span>
                  <button
                    type="button"
                    onClick={() => setAdjustForm(prev => ({
                      ...prev,
                      checkInTime: selectedPendingRecord.scheduledIn ? selectedPendingRecord.scheduledIn.substring(0, 5) : '09:00',
                      checkOutTime: selectedPendingRecord.checkIn.time.substring(0, 5)
                    }))}
                    style={{ padding: '0.35rem 0.7rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '7px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}
                  >
                    ⇄ Mover ponche a Salida
                  </button>
                </div>
              )}

              {/* Helper simétrico cuando el ponche quedó como Salida pero realmente era Entrada */}
              {!selectedPendingRecord.checkIn && selectedPendingRecord.checkOut && (
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '0.65rem 0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.75rem', color: '#1e3a8a', fontWeight: 600 }}>
                    ¿El ponche de las <strong>{selectedPendingRecord.checkOut.time.substring(0, 5)}</strong> era realmente la Entrada?
                  </span>
                  <button
                    type="button"
                    onClick={() => setAdjustForm(prev => ({
                      ...prev,
                      checkInTime: selectedPendingRecord.checkOut.time.substring(0, 5),
                      checkOutTime: selectedPendingRecord.scheduledOut ? selectedPendingRecord.scheduledOut.substring(0, 5) : '18:00'
                    }))}
                    style={{ padding: '0.35rem 0.7rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '7px', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}
                  >
                    ⇄ Mover ponche a Entrada
                  </button>
                </div>
              )}

              {/* Check-In input */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>Hora de Entrada (Check-In)</label>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '0.15rem 0.5rem', borderRadius: '99px', background: selectedPendingRecord.checkIn ? '#dcfce7' : '#fef3c7', color: selectedPendingRecord.checkIn ? '#166534' : '#92400e' }}>
                    {selectedPendingRecord.checkIn ? 'Registrado' : 'Faltante'}
                  </span>
                </div>
                <input
                  type="time"
                  value={adjustForm.checkInTime}
                  onChange={(e) => setAdjustForm(prev => ({ ...prev, checkInTime: e.target.value }))}
                  required
                  style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.9rem' }}
                />
              </div>

              {/* Check-Out input */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>Hora de Salida (Check-Out)</label>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '0.15rem 0.5rem', borderRadius: '99px', background: selectedPendingRecord.checkOut ? '#dcfce7' : '#fef3c7', color: selectedPendingRecord.checkOut ? '#166534' : '#92400e' }}>
                    {selectedPendingRecord.checkOut ? 'Registrado' : 'Faltante'}
                  </span>
                </div>
                <input
                  type="time"
                  value={adjustForm.checkOutTime}
                  onChange={(e) => setAdjustForm(prev => ({ ...prev, checkOutTime: e.target.value }))}
                  required
                  style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.9rem' }}
                />
              </div>

              {/* Reason description */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <label style={{ fontSize: '0.75rem', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>Motivo de la Regularización (Auditoría)</label>
                <textarea
                  placeholder="Ej. Olvidó ponchar salida al retirarse"
                  value={adjustForm.reason}
                  onChange={(e) => setAdjustForm(prev => ({ ...prev, reason: e.target.value }))}
                  required
                  rows={3}
                  style={{ padding: '0.6rem 1rem', border: '1px solid #cbd5e1', borderRadius: '8px', fontSize: '0.85rem', fontFamily: 'inherit', resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setIsAdjustModalOpen(false)}
                  disabled={loading}
                  style={{
                    background: '#f1f5f9',
                    color: '#475569',
                    border: 'none',
                    padding: '0.6rem 1.2rem',
                    borderRadius: '10px',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    background: '#10b981',
                    color: 'white',
                    border: 'none',
                    padding: '0.6rem 1.2rem',
                    borderRadius: '10px',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {loading ? 'Guardando...' : 'Aplicar Ajuste'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSS styling for hover rows and keyframes */}
      <style>{`
        .hover-row:hover {
          background: #f8fafc;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @media print {
          @page {
            size: landscape;
            margin: 8mm;
          }
          /* Reset heights and overflow to allow natural multi-page flow/pagination */
          html, body, #root, #root * {
            height: auto !important;
            overflow: visible !important;
          }
          body * {
            visibility: hidden;
          }
          #weekly-schedule-print-area, #weekly-schedule-print-area * {
            visibility: visible;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          #weekly-schedule-print-area {
            position: relative !important;
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .print-only {
            display: block !important;
          }
          .no-print {
            display: none !important;
          }
          /* Flat table look for clean print */
          #weekly-schedule-print-area table {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            border: 2px solid #334155 !important;
            box-shadow: none !important;
            border-radius: 0 !important;
          }
          #weekly-schedule-print-area th, 
          #weekly-schedule-print-area td {
            border: 1px solid #cbd5e1 !important;
            padding: 0.3rem 0.15rem !important;
            font-size: 0.68rem !important;
            text-align: center !important;
            vertical-align: middle !important;
            border-radius: 0 !important;
          }
          #weekly-schedule-print-area th:first-child, 
          #weekly-schedule-print-area td:first-child {
            text-align: left !important;
            padding-left: 0.5rem !important;
            width: 16% !important; /* Fixed width for employee name */
          }
          #weekly-schedule-print-area th {
            background-color: #f1f5f9 !important;
            color: #0f172a !important;
            font-weight: 800 !important;
            width: 12% !important; /* Equal widths for all 7 days */
          }
          .weekly-badge {
            background: transparent !important;
            border: none !important;
            color: #000000 !important;
            font-weight: 700 !important;
            padding: 0 !important;
            box-shadow: none !important;
            display: block !important;
            text-align: center !important;
          }
          .weekly-count-badge {
            background: transparent !important;
            border: none !important;
            color: #000000 !important;
            font-weight: 850 !important;
            padding: 0 !important;
            box-shadow: none !important;
            display: block !important;
            text-align: center !important;
          }
        }
      `}</style>
    </div>
  );
};

export default AttendanceLogs;
