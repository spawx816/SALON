import React, { useState, useEffect, useMemo } from 'react';
import { 
  Percent, DollarSign, Calendar, User, Filter, CheckCircle2, Clock, 
  Search, ShieldCheck, Plus, FileText, Tag, Sparkles, Layers,
  Trash2, Edit2, Info, ArrowRight, MapPin, ChevronDown, ChevronUp, Check, X, Users,
  FileSpreadsheet, Download
} from 'lucide-react';
import { dataService } from '../../utils/dataService';
import { useAuth } from '../../context/AuthContext';
import { useTenantBranding } from '../../context/TenantBrandingContext';
import { hasUiPermission } from '../../utils/rbacCatalog';
import { exportCommissionsToExcel } from '../../utils/commissionsExcelExport';

const CommissionManagement = () => {
  const { user } = useAuth();
  const { branding } = useTenantBranding();
  const canConfigureCommissions = hasUiPermission(user, 'commissions.configure');
  const [activeTab, setActiveTab] = useState('registro'); // 'registro' | 'esquemas' (Default to registro)

  // Categories, Schemes, Services & Rules Data
  const [categories, setCategories] = useState([]);
  const [schemes, setSchemes] = useState([]);
  const [allServices, setAllServices] = useState([]);
  const [selectedSchemeId, setSelectedSchemeId] = useState(null);
  const [schemeRules, setSchemeRules] = useState([]);

  // Commissions Log & Metrics
  const [commissions, setCommissions] = useState([]);
  const [metrics, setMetrics] = useState({ totalGenerado: 0, count: 0 });
  const [employees, setEmployees] = useState([]);
  const [salons, setSalons] = useState([]);
  const [tenantProfile, setTenantProfile] = useState(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [loading, setLoading] = useState(true);

  // Filters for Registro tab
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [selectedLocation, setSelectedLocation] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');

  // Modals
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryForm, setCategoryForm] = useState({ nombre: '', porcentaje: '', tipo: 'Porcentaje', estado: 'Activa' });

  const [showSchemeModal, setShowSchemeModal] = useState(false);
  const [editingScheme, setEditingScheme] = useState(null);
  const [schemeForm, setSchemeForm] = useState({ nombre: '', descripcion: '', tipo: 'Por Categorías', estado: 'Activo' });

  const [showRuleModal, setShowRuleModal] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    rule_type: 'servicio', // 'servicio' | 'categoria'
    category_name: '',
    service_name: '',
    service_id: '',
    tipo_calculo: 'Porcentaje', // 'Porcentaje' | 'Monto_Fijo'
    valor: '',
    prioridad: 1
  });

  // Modal Asignar Colaboradores a Esquema
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [schemeToAssign, setSchemeToAssign] = useState(null);
  const [selectedEmpIds, setSelectedEmpIds] = useState([]);
  const [isSavingAssignment, setIsSavingAssignment] = useState(false);

  useEffect(() => {
    loadAllData();
  }, []);

  useEffect(() => {
    if (activeTab === 'registro') {
      loadCommissions();
    }
  }, [activeTab, startDate, endDate, selectedEmployee, selectedLocation, serviceSearch]);

  useEffect(() => {
    if (selectedSchemeId) {
      loadSchemeRules(selectedSchemeId);
    }
  }, [selectedSchemeId]);

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [cats, schs, emps, sals, servs, tProfile] = await Promise.all([
        dataService.getCommissionCategories(),
        dataService.getCommissionSchemes(),
        dataService.getEmployees(),
        dataService.getSalons(),
        dataService.getServices().catch(() => []),
        dataService.getTenantProfile().catch(() => null)
      ]);
      setCategories(cats || []);
      setSchemes(schs || []);
      setEmployees(emps || []);
      setSalons(sals || []);
      setAllServices(Array.isArray(servs) ? servs : []);
      setTenantProfile(tProfile || null);

      if (schs && schs.length > 0 && !selectedSchemeId) {
        setSelectedSchemeId(schs[0].id);
      }
    } catch (e) {
      console.error('Error cargando datos de comisiones:', e);
    } finally {
      setLoading(false);
    }
  };

  const loadSchemeRules = async (schemeId) => {
    try {
      const rules = await dataService.getSchemeRules(schemeId);
      setSchemeRules(rules || []);
    } catch (e) {
      console.error('Error cargando reglas de esquema:', e);
    }
  };

  const loadCommissions = async () => {
    setLoading(true);
    try {
      const params = {};
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;
      if (selectedEmployee) params.employee_id = selectedEmployee;
      if (selectedLocation) params.localidad = selectedLocation;
      if (serviceSearch) params.service_name = serviceSearch;

      const res = await dataService.getCommissions(params);
      setCommissions(res.commissions || []);
      setMetrics(res.metrics || { totalGenerado: 0, count: 0 });
    } catch (e) {
      console.error('Error cargando comisiones:', e);
    } finally {
      setLoading(false);
    }
  };

  // --- HANDLERS: CATEGORÍAS ---
  const handleOpenCategoryModal = (cat = null) => {
    if (cat) {
      setEditingCategory(cat);
      setCategoryForm({ nombre: cat.nombre, porcentaje: cat.porcentaje, tipo: cat.tipo || 'Porcentaje', estado: cat.estado || 'Activa' });
    } else {
      setEditingCategory(null);
      setCategoryForm({ nombre: '', porcentaje: '', tipo: 'Porcentaje', estado: 'Activa' });
    }
    setShowCategoryModal(true);
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!categoryForm.nombre) return alert('El nombre de la categoría es obligatorio');
    try {
      const payload = editingCategory ? { ...categoryForm, id: editingCategory.id } : categoryForm;
      await dataService.saveCommissionCategory(payload);
      setShowCategoryModal(false);
      loadAllData();
      window.dispatchEvent(new CustomEvent('commissionCategoriesUpdated'));
      alert('Categoría guardada exitosamente');
    } catch (err) {
      alert('Error guardando categoría: ' + err.message);
    }
  };

  const handleDeleteCategory = async (id) => {
    if (!window.confirm('¿Estás seguro de eliminar esta categoría de comisión?')) return;
    try {
      await dataService.deleteCommissionCategory(id);
      loadAllData();
      window.dispatchEvent(new CustomEvent('commissionCategoriesUpdated'));
    } catch (err) {
      alert(err.message || 'Error eliminando categoría');
    }
  };

  // --- HANDLERS: ESQUEMAS ---
  const handleOpenSchemeModal = (sch = null) => {
    if (sch) {
      setEditingScheme(sch);
      setSchemeForm({ nombre: sch.nombre, descripcion: sch.descripcion || '', tipo: sch.tipo || 'Por Categorías', estado: sch.estado || 'Activo' });
    } else {
      setEditingScheme(null);
      setSchemeForm({ nombre: '', descripcion: '', tipo: 'Por Categorías', estado: 'Activo' });
    }
    setShowSchemeModal(true);
  };

  const handleSaveScheme = async (e) => {
    e.preventDefault();
    if (!schemeForm.nombre) return alert('El nombre del esquema es obligatorio');
    try {
      const payload = editingScheme ? { ...schemeForm, id: editingScheme.id } : schemeForm;
      await dataService.saveCommissionScheme(payload);
      setShowSchemeModal(false);
      loadAllData();
      alert('Esquema guardado exitosamente');
    } catch (err) {
      alert('Error guardando esquema: ' + err.message);
    }
  };

  const handleDeleteScheme = async (id) => {
    if (!window.confirm('¿Estás seguro de eliminar este esquema y sus reglas asociadas?')) return;
    try {
      await dataService.deleteCommissionScheme(id);
      if (selectedSchemeId === id) setSelectedSchemeId(null);
      loadAllData();
    } catch (err) {
      alert(err.message || 'Error eliminando esquema');
    }
  };

  const handleOpenAssignEmployees = (scheme) => {
    setSchemeToAssign(scheme);
    const assigned = (employees || []).filter(e => String(e.commission_scheme_id) === String(scheme.id)).map(e => e.id);
    setSelectedEmpIds(assigned);
    setAssignModalOpen(true);
  };

  const handleToggleEmp = (empId) => {
    setSelectedEmpIds(prev => 
      prev.includes(empId) ? prev.filter(id => id !== empId) : [...prev, empId]
    );
  };

  const handleSaveAssignment = async () => {
    if (!schemeToAssign) return;
    setIsSavingAssignment(true);
    try {
      await dataService.assignEmployeesToScheme(schemeToAssign.id, selectedEmpIds);
      await loadAllData();
      if (activeTab === 'registro') {
        await loadCommissions();
      }
      setAssignModalOpen(false);
      alert('Colaboradores asignados al esquema correctamente');
    } catch (err) {
      alert('Error asignando colaboradores: ' + err.message);
    } finally {
      setIsSavingAssignment(false);
    }
  };

  // --- HANDLERS: REGLAS DE ESQUEMA ---
  const handleOpenRuleModal = (initialTab = 'especial') => {
    if (!selectedSchemeId) return alert('Selecciona primero un esquema');
    const firstService = allServices[0];
    setRuleForm({
      rule_type: initialTab, // 'categoria' | 'servicio' | 'especial'
      category_name: initialTab === 'categoria' ? (categories[0]?.nombre || '') : '',
      service_name: (initialTab === 'servicio' || initialTab === 'especial') ? (firstService ? firstService.nombre : '') : '',
      service_id: (initialTab === 'servicio' || initialTab === 'especial') ? (firstService ? firstService.id : '') : '',
      tipo_calculo: 'Porcentaje',
      valor: '20',
      prioridad: 1,
      // Special Rule fields (matching user mockup)
      operacion: initialTab === 'especial' ? 'Restar' : '',
      monto_ajuste: initialTab === 'especial' ? 100 : 0,
      porcentaje_comision: 20,
      cantidad_meta: 100,
      bono_monto: 2000,
      bono_tipo: 'Fijo',
      periodo: 'Mensual',
      repeticion: 'Una vez por período',
      repeticion_limite: 1
    });
    setShowRuleModal(true);
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    if (ruleForm.rule_type === 'categoria' && !ruleForm.category_name) {
      return alert('Selecciona una categoría para la regla.');
    }
    if (ruleForm.rule_type === 'servicio' && !ruleForm.service_name) {
      return alert('Ingresa o selecciona el servicio para la excepción.');
    }
    if (ruleForm.rule_type === 'especial') {
      if (!ruleForm.service_name) {
        return alert('Selecciona el servicio / ítem del catálogo para la regla especial.');
      }
      if (ruleForm.operacion === 'Restar' || ruleForm.operacion === 'Sumar') {
        const ajuste = parseFloat(ruleForm.monto_ajuste);
        const pct = parseFloat(ruleForm.porcentaje_comision);
        if (isNaN(ajuste) || ajuste < 0) return alert('Ingresa un monto válido para restar/sumar.');
        if (isNaN(pct) || pct < 0) return alert('Ingresa un porcentaje de comisión válido.');
        ruleForm.valor = pct;
      } else if (ruleForm.operacion === 'Contar') {
        const meta = parseInt(ruleForm.cantidad_meta);
        const bono = parseFloat(ruleForm.bono_monto);
        if (isNaN(meta) || meta <= 0) return alert('Ingresa una cantidad de servicios meta válida (mayor a 0).');
        if (isNaN(bono) || bono < 0) return alert('Ingresa el monto del bono a pagar.');
        ruleForm.valor = bono;
      }
    } else {
      const val = parseFloat(ruleForm.valor);
      if (isNaN(val) || val < 0) return alert('Ingresa un valor válido');
    }

    try {
      await dataService.saveSchemeRule(selectedSchemeId, ruleForm);
      setShowRuleModal(false);
      loadSchemeRules(selectedSchemeId);
    } catch (err) {
      alert('Error guardando regla: ' + err.message);
    }
  };

  const handleDeleteRule = async (ruleId) => {
    if (!window.confirm('¿Deseas eliminar esta regla del esquema?')) return;
    try {
      await dataService.deleteSchemeRule(ruleId);
      loadSchemeRules(selectedSchemeId);
    } catch (err) {
      alert('Error eliminando regla');
    }
  };

  // Quick Date Range Helpers (Quincenas y Meses)
  const handleSetQuincena = (type) => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth(); // 0-indexed
    
    if (type === 'q1_actual') {
      const s = new Date(year, month, 1);
      const e = new Date(year, month, 15);
      setStartDate(s.toISOString().split('T')[0]);
      setEndDate(e.toISOString().split('T')[0]);
    } else if (type === 'q2_actual') {
      const s = new Date(year, month, 16);
      const e = new Date(year, month + 1, 0); // last day of current month
      setStartDate(s.toISOString().split('T')[0]);
      setEndDate(e.toISOString().split('T')[0]);
    } else if (type === 'mes_actual') {
      const s = new Date(year, month, 1);
      const e = new Date(year, month + 1, 0);
      setStartDate(s.toISOString().split('T')[0]);
      setEndDate(e.toISOString().split('T')[0]);
    } else if (type === 'mes_anterior') {
      const s = new Date(year, month - 1, 1);
      const e = new Date(year, month, 0);
      setStartDate(s.toISOString().split('T')[0]);
      setEndDate(e.toISOString().split('T')[0]);
    }
  };

  // Group commissions by Employee for organized per-employee report
  const groupedCommissions = useMemo(() => {
    if (!Array.isArray(commissions) || commissions.length === 0) return [];
    
    const groupsMap = new Map();
    
    commissions.forEach(c => {
      const isAnulada = c.status === 'Anulada' || c.status === 'Cancelada';
      const empKey = c.employee_id || c.employee_name || 'Desconocido';
      const empName = c.employee_name || 'Colaborador';
      const location = c.localidad || c.emp_localidad || 'Todas las localidades';
      
      if (!groupsMap.has(empKey)) {
        groupsMap.set(empKey, {
          id: empKey,
          name: empName,
          location: location,
          totalComision: 0,
          totalMontoBase: 0,
          totalServicios: 0,
          items: []
        });
      }
      
      const group = groupsMap.get(empKey);
      if (!isAnulada) {
        group.totalComision += Number(c.monto_comision || 0);
        group.totalMontoBase += Number(c.monto_base || 0);
        group.totalServicios += Number(c.cantidad || 1);
      }
      group.items.push(c);
    });
    
    return Array.from(groupsMap.values()).sort((a, b) => b.totalComision - a.totalComision);
  }, [commissions]);

  // Filter rules into Category Rules vs Service Exceptions vs Special Rules
  const catRules = schemeRules.filter(r => r.rule_type === 'categoria');
  const serviceExceptions = schemeRules.filter(r => r.rule_type === 'servicio');
  const specialRules = schemeRules.filter(r => r.rule_type === 'especial');
  const selectedSchemeObj = schemes.find(s => s.id === selectedSchemeId);

  const handleExportExcel = async (singleGroup = null) => {
    const groupsToExport = singleGroup ? [singleGroup] : groupedCommissions;
    const rowsToExport = singleGroup ? (singleGroup.items || []) : commissions;

    if (!groupsToExport.length && !rowsToExport.length) {
      alert('No hay comisiones para exportar con los filtros actuales.');
      return;
    }

    setExportingExcel(true);
    try {
      const selectedSalonObj = selectedLocation
        ? (salons || []).find((s) => s.name === selectedLocation || String(s.id) === String(selectedLocation))
        : (salons && salons.length === 1 ? salons[0] : null);

      const profileData = tenantProfile?.profile || tenantProfile?.tenant || tenantProfile || {};
      const brandingName = branding && !branding.is_default ? branding.business_name : '';
      const resolvedBusinessName =
        brandingName ||
        profileData.business_name ||
        profileData.trade_name ||
        profileData.company_name ||
        profileData.name ||
        user?.tenant_name ||
        selectedSalonObj?.name ||
        (salons && salons[0]?.name) ||
        branding?.business_name ||
        'SalonPro';

      const selectedEmpObj = selectedEmployee
        ? (employees || []).find((e) => String(e.id) === String(selectedEmployee))
        : null;

      await exportCommissionsToExcel({
        groupedCommissions: groupsToExport,
        commissions: rowsToExport,
        metrics: singleGroup
          ? { totalGenerado: singleGroup.totalComision, count: (singleGroup.items || []).length }
          : metrics,
        salonInfo: {
          businessName: resolvedBusinessName,
          legalName: profileData.legal_name || '',
          branchName: singleGroup?.location || selectedSalonObj?.name || selectedLocation || (salons?.length === 1 ? salons[0].name : 'Todas las localidades'),
          rnc: profileData.rnc || profileData.tax_id || '',
          phone: selectedSalonObj?.phone || profileData.phone || '',
          address: selectedSalonObj?.address || profileData.address || '',
        },
        filters: {
          startDate,
          endDate,
          selectedLocation,
          selectedEmployeeName: singleGroup ? singleGroup.name : (selectedEmpObj?.nombre || ''),
          serviceSearch,
        },
        generatedBy: user?.name || user?.nombre || user?.email || '',
        singleEmployeeName: singleGroup ? singleGroup.name : '',
      });
    } catch (err) {
      console.error('Error exportando comisiones a Excel:', err);
      alert('No se pudo exportar el archivo Excel: ' + (err?.message || err));
    } finally {
      setExportingExcel(false);
    }
  };

  // Unique employee count for metrics
  const uniqueEmpsCount = new Set(commissions.map(c => c.employee_id)).size;

  return (
    <div style={{ maxWidth: '1440px', margin: '0 auto', padding: '1.5rem', fontFamily: 'Inter, system-ui, sans-serif' }}>
      
      {/* HEADER BANNER */}
      <div style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)', color: '#ffffff', padding: '1.75rem 2rem', borderRadius: '24px', marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', boxShadow: '0 12px 30px -10px rgba(15,23,42,0.4)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.35rem' }}>
            <div style={{ background: '#be185d', padding: '0.45rem', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Percent size={22} style={{ color: '#ffffff' }} />
            </div>
            <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800, letterSpacing: '-0.5px' }}>
              Comisiones
            </h1>
          </div>
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#94a3b8' }}>
            Configura categorías, esquemas y reglas para calcular las comisiones de tus colaboradores.
          </p>
        </div>

        {/* TOP TAB SWITCHER */}
        <div style={{ background: 'rgba(255,255,255,0.08)', backdropFilter: 'blur(10px)', padding: '5px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.12)', display: 'flex', gap: '4px' }}>
          <button
            onClick={() => setActiveTab('esquemas')}
            style={{
              padding: '0.65rem 1.25rem',
              borderRadius: '10px',
              border: 'none',
              background: activeTab === 'esquemas' ? '#be185d' : 'transparent',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              transition: 'all 0.2s ease'
            }}
          >
            <Layers size={16} />
            <span>Configuración de Esquemas</span>
          </button>

          <button
            onClick={() => setActiveTab('registro')}
            style={{
              padding: '0.65rem 1.25rem',
              borderRadius: '10px',
              border: 'none',
              background: activeTab === 'registro' ? '#be185d' : 'transparent',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: '0.85rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              transition: 'all 0.2s ease'
            }}
          >
            <FileText size={16} />
            <span>Registro de Comisiones Generadas</span>
          </button>
        </div>
      </div>

      {/* TAB 1: ESQUEMAS Y CATEGORÍAS (3 COLUMNAS / PASOS) */}
      {activeTab === 'esquemas' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr 1.3fr', gap: '1.25rem', marginBottom: '1.5rem' }}>

            {/* STEP 1: CATEGORÍAS DE COMISIÓN */}
            <div style={{ background: '#ffffff', borderRadius: '20px', border: '1px solid #e2e8f0', padding: '1.25rem', display: 'flex', flexDirection: 'column', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ background: '#be185d', color: '#ffffff', width: '24px', height: '24px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 900 }}>1</span>
                  <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>Categorías de Comisión</h2>
                </div>
                {canConfigureCommissions && (
                <button
                  onClick={() => handleOpenCategoryModal()}
                  style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', padding: '0.4rem 0.75rem', borderRadius: '9px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <Plus size={14} /> Gestionar Categorías
                </button>
                )}
              </div>

              <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0 0 1rem' }}>
                Define la base de pago de los servicios.
              </p>

              {/* Blue Alert Notice */}
              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.75rem', marginBottom: '1rem', display: 'flex', gap: '0.5rem' }}>
                <Info size={16} style={{ color: '#2563eb', flexShrink: 0, marginTop: '2px' }} />
                <span style={{ fontSize: '0.73rem', color: '#1e40af', lineHeight: '1.35' }}>
                  Las comisiones se calculan sobre el precio final del servicio. Si aplicas descuentos, la comisión se genera en base al precio con descuento.
                </span>
              </div>

              {/* CATEGORIES TABLE */}
              <div style={{ flex: 1, overflowX: 'auto', marginBottom: '1rem' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', color: '#64748b', textAlign: 'left', fontWeight: 800, borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '0.5rem 0.6rem' }}>Categoría de Comisión</th>
                      <th style={{ padding: '0.5rem 0.6rem', textAlign: 'center' }}>% Comisión</th>
                      <th style={{ padding: '0.5rem 0.6rem', textAlign: 'center' }}>Servicios Vinculados</th>
                      <th style={{ padding: '0.5rem 0.6rem', textAlign: 'center' }}>Estado</th>
                      <th style={{ padding: '0.5rem 0.4rem', textAlign: 'center' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((cat) => (
                      <tr key={cat.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.55rem 0.6rem', fontWeight: 700, color: '#1e293b' }}>{cat.nombre}</td>
                        <td style={{ padding: '0.55rem 0.6rem', textAlign: 'center', fontWeight: 800, color: '#be185d' }}>
                          {cat.tipo === 'Porcentaje' ? `${cat.porcentaje}%` : `RD$ ${cat.porcentaje}`}
                        </td>
                        <td style={{ padding: '0.55rem 0.6rem', textAlign: 'center', fontWeight: 700, color: '#64748b' }}>
                          {cat.servicios_vinculados || 0}
                        </td>
                        <td style={{ padding: '0.55rem 0.6rem', textAlign: 'center' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: cat.estado === 'Activa' ? '#f0fdf4' : '#fef2f2', color: cat.estado === 'Activa' ? '#166534' : '#991b1b', padding: '2px 7px', borderRadius: '99px', fontSize: '0.68rem', fontWeight: 800 }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: cat.estado === 'Activa' ? '#22c55e' : '#ef4444' }}></span>
                            {cat.estado}
                          </span>
                        </td>
                        <td style={{ padding: '0.55rem 0.4rem', textAlign: 'center' }}>
                          <button onClick={() => handleOpenCategoryModal(cat)} style={{ border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer', padding: '2px' }}><Edit2 size={13} /></button>
                          <button onClick={() => handleDeleteCategory(cat.id)} style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', padding: '2px' }}><Trash2 size={13} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Bottom Info Box */}
              <div style={{ background: '#faf5ff', border: '1px solid #f3e8ff', borderRadius: '12px', padding: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#7e22ce', fontWeight: 800, fontSize: '0.75rem', marginBottom: '0.25rem' }}>
                  <Sparkles size={14} /> ¿Cómo funciona?
                </div>
                <p style={{ margin: 0, fontSize: '0.72rem', color: '#6b21a8', lineHeight: '1.4' }}>
                  Cada servicio debe pertenecer a una categoría. El porcentaje definido en la categoría será la base para la comisión de todos los servicios que la utilicen.
                </p>
              </div>

            </div>

            {/* STEP 2: ESQUEMAS DE COMISIÓN */}
            <div style={{ background: '#ffffff', borderRadius: '20px', border: '1px solid #e2e8f0', padding: '1.25rem', display: 'flex', flexDirection: 'column', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ background: '#be185d', color: '#ffffff', width: '24px', height: '24px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 900 }}>2</span>
                  <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>Esquemas de Comisión</h2>
                </div>
                {canConfigureCommissions && (
                <button
                  onClick={() => handleOpenSchemeModal()}
                  style={{ background: '#be185d', color: '#ffffff', border: 'none', padding: '0.45rem 0.85rem', borderRadius: '9px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', boxShadow: '0 2px 6px rgba(190,24,93,0.3)' }}
                >
                  <Plus size={14} /> Crear Esquema
                </button>
                )}
              </div>

              <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0 0 1rem' }}>
                Crea y administra los diferentes esquemas de pago. Asigna un esquema a cada colaborador desde el módulo de RRHH.
              </p>

              {/* SCHEMES TABLE */}
              <div style={{ flex: 1, overflowX: 'auto', marginBottom: '1rem' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', color: '#64748b', textAlign: 'left', fontWeight: 800, borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '0.5rem 0.6rem' }}>Esquema</th>
                      <th style={{ padding: '0.5rem 0.6rem' }}>Tipo</th>
                      <th style={{ padding: '0.5rem 0.6rem', textAlign: 'center' }}>Colaboradores Asignados</th>
                      <th style={{ padding: '0.5rem 0.6rem', textAlign: 'center' }}>Estado</th>
                      <th style={{ padding: '0.5rem 0.4rem', textAlign: 'center' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schemes.map((s) => (
                      <tr 
                        key={s.id} 
                        onClick={() => setSelectedSchemeId(s.id)}
                        style={{ 
                          borderBottom: '1px solid #f1f5f9', 
                          background: selectedSchemeId === s.id ? '#fdf2f8' : 'transparent',
                          cursor: 'pointer',
                          transition: 'background 0.15s'
                        }}
                      >
                        <td style={{ padding: '0.6rem 0.6rem' }}>
                          <div style={{ fontWeight: 800, color: selectedSchemeId === s.id ? '#be185d' : '#0f172a' }}>{s.nombre}</div>
                          {s.descripcion && <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{s.descripcion}</div>}
                        </td>
                        <td style={{ padding: '0.6rem 0.6rem' }}>
                          <span style={{ background: '#f1f5f9', color: '#475569', padding: '2px 7px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 800 }}>
                            {s.tipo}
                          </span>
                        </td>
                        <td style={{ padding: '0.6rem 0.6rem', textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleOpenAssignEmployees(s); }}
                            style={{
                              background: s.colaboradores_asignados > 0 ? '#fdf2f8' : '#f8fafc',
                              border: `1px solid ${s.colaboradores_asignados > 0 ? '#fbcfe8' : '#e2e8f0'}`,
                              color: s.colaboradores_asignados > 0 ? '#be185d' : '#64748b',
                              borderRadius: '8px',
                              padding: '3px 8px',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                            title="Haz clic para asignar colaboradores a este esquema"
                          >
                            <Users size={12} />
                            {s.colaboradores_asignados || 0}
                          </button>
                        </td>
                        <td style={{ padding: '0.6rem 0.6rem', textAlign: 'center' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: s.estado === 'Activo' ? '#f0fdf4' : '#fef2f2', color: s.estado === 'Activo' ? '#166534' : '#991b1b', padding: '2px 7px', borderRadius: '99px', fontSize: '0.68rem', fontWeight: 800 }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: s.estado === 'Activo' ? '#22c55e' : '#ef4444' }}></span>
                            {s.estado}
                          </span>
                        </td>
                        <td style={{ padding: '0.6rem 0.4rem', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                          <button onClick={() => handleOpenAssignEmployees(s)} style={{ border: 'none', background: 'transparent', color: '#be185d', cursor: 'pointer', padding: '2px', marginRight: '4px' }} title="Asignar colaboradores"><Users size={13} /></button>
                          <button onClick={() => handleOpenSchemeModal(s)} style={{ border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer', padding: '2px', marginRight: '4px' }} title="Editar esquema"><Edit2 size={13} /></button>
                          <button onClick={() => handleDeleteScheme(s.id)} style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', padding: '2px' }} title="Eliminar esquema"><Trash2 size={13} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Bottom Info Box */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '0.75rem' }}>
                <div style={{ fontWeight: 800, fontSize: '0.75rem', color: '#334155', marginBottom: '0.35rem' }}>
                  Tipos de esquema:
                </div>
                <ul style={{ margin: 0, paddingLeft: '1rem', fontSize: '0.71rem', color: '#64748b', lineHeight: '1.45' }}>
                  <li><strong>Por Categorías:</strong> Aplica un porcentaje o monto según la categoría del servicio.</li>
                  <li><strong>Personalizado:</strong> Permite reglas distintas por categoría y por servicio.</li>
                  <li><strong>Mixto:</strong> Combina categorías y servicios específicos con montos o porcentajes.</li>
                </ul>
              </div>

            </div>

            {/* COLUMNA 3: REGLAS Y EXCEPCIONES DEL ESQUEMA */}
            <div style={{ background: '#ffffff', borderRadius: '20px', border: '1px solid #e2e8f0', padding: '1.25rem', boxShadow: '0 4px 10px rgba(0,0,0,0.02)', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                    3. Reglas & Excepciones
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                    {selectedSchemeObj ? `Para: ${selectedSchemeObj.nombre}` : 'Selecciona un esquema'}
                  </span>
                </div>
              </div>

              <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0 0 0.85rem' }}>
                Define las reglas que utilizará el esquema para calcular las comisiones.
              </p>

              {/* SCHEME SELECTOR DROPDOWN */}
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#64748b', marginBottom: '0.25rem' }}>
                  Esquema seleccionado:
                </label>
                <select
                  value={selectedSchemeId || ''}
                  onChange={(e) => setSelectedSchemeId(Number(e.target.value))}
                  style={{ width: '100%', padding: '0.55rem', borderRadius: '10px', border: '1px solid #be185d', background: '#fdf2f8', fontSize: '0.85rem', fontWeight: 800, color: '#be185d', cursor: 'pointer' }}
                >
                  {schemes.map(s => (
                    <option key={s.id} value={s.id}>{s.nombre} ({s.tipo})</option>
                  ))}
                </select>
              </div>

              {/* REGLAS ESPECIALES (MÁXIMA PRIORIDAD) */}
              <div style={{ marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#be185d', marginBottom: '0.4rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>⭐ Reglas Especiales (Restar / Sumar / Contar)</span>
                  <span style={{ fontSize: '0.68rem', background: '#fdf2f8', color: '#be185d', border: '1px solid #fbcfe8', padding: '1px 6px', borderRadius: '6px', fontWeight: 800 }}>Máxima Prioridad</span>
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                  <thead>
                    <tr style={{ background: '#fdf2f8', color: '#be185d', textAlign: 'left', fontWeight: 800, borderBottom: '1px solid #fbcfe8' }}>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Servicio</th>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Operación</th>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Detalle de Regla</th>
                      <th style={{ padding: '0.4rem 0.4rem', textAlign: 'center' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {specialRules.length === 0 ? (
                      <tr><td colSpan={4} style={{ padding: '0.75rem', textAlign: 'center', color: '#94a3b8' }}>Sin reglas especiales configuradas.</td></tr>
                    ) : (
                      specialRules.map(r => (
                        <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.45rem 0.5rem', fontWeight: 800, color: '#0f172a' }}>{r.service_name}</td>
                          <td style={{ padding: '0.45rem 0.5rem' }}>
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '0.68rem',
                              fontWeight: 800,
                              background: r.operacion === 'Contar' ? '#eff6ff' : (r.operacion === 'Sumar' ? '#ecfdf5' : '#fef2f2'),
                              color: r.operacion === 'Contar' ? '#1d4ed8' : (r.operacion === 'Sumar' ? '#15803d' : '#b91c1c'),
                              border: `1px solid ${r.operacion === 'Contar' ? '#bfdbfe' : (r.operacion === 'Sumar' ? '#bbf7d0' : '#fecaca')}`
                            }}>
                              {r.operacion || 'Restar'}
                            </span>
                          </td>
                          <td style={{ padding: '0.45rem 0.5rem', fontWeight: 700, color: '#334155' }}>
                            {r.operacion === 'Contar' ? (
                              <span style={{ color: '#1d4ed8' }}>
                                Meta: <strong>{r.cantidad_meta}</strong> serv. → Bono <strong>RD${Number(r.bono_monto || 0).toLocaleString('es-DO')}</strong> ({r.periodo} · {r.repeticion})
                              </span>
                            ) : r.operacion === 'Sumar' ? (
                              <span>
                                Sumar <strong>RD${Number(r.monto_ajuste || 0).toLocaleString('es-DO')}</strong> → Paga <strong>{r.porcentaje_comision || r.valor}%</strong>
                              </span>
                            ) : (
                              <span>
                                Restar <strong>RD${Number(r.monto_ajuste || 0).toLocaleString('es-DO')}</strong> → Paga <strong>{r.porcentaje_comision || r.valor}%</strong>
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '0.45rem 0.4rem', textAlign: 'center' }}>
                            <button onClick={() => handleDeleteRule(r.id)} style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer' }}><Trash2 size={13} /></button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* EXCEPCIONES POR SERVICIO */}
              <div style={{ marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#991b1b', marginBottom: '0.4rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Excepciones por Servicio</span>
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', color: '#64748b', textAlign: 'left', fontWeight: 800, borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Servicio</th>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Tipo</th>
                      <th style={{ padding: '0.4rem 0.5rem', textAlign: 'center' }}>Valor</th>
                      <th style={{ padding: '0.4rem 0.5rem', textAlign: 'center' }}>Prioridad</th>
                      <th style={{ padding: '0.4rem 0.4rem', textAlign: 'center' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {serviceExceptions.length === 0 ? (
                      <tr><td colSpan={5} style={{ padding: '0.75rem', textAlign: 'center', color: '#94a3b8' }}>Sin excepciones por servicio configuradas.</td></tr>
                    ) : (
                      serviceExceptions.map(r => (
                        <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.45rem 0.5rem', fontWeight: 800, color: '#be185d' }}>{r.service_name}</td>
                          <td style={{ padding: '0.45rem 0.5rem', color: '#64748b' }}>{r.tipo_calculo}</td>
                          <td style={{ padding: '0.45rem 0.5rem', textAlign: 'center', fontWeight: 800, color: '#166534' }}>
                            {r.tipo_calculo === 'Porcentaje' ? `${r.valor}%` : `RD$ ${r.valor}`}
                          </td>
                          <td style={{ padding: '0.45rem 0.5rem', textAlign: 'center', fontWeight: 800 }}>{r.prioridad || 1}</td>
                          <td style={{ padding: '0.45rem 0.4rem', textAlign: 'center' }}>
                            <button onClick={() => handleDeleteRule(r.id)} style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer' }}><Trash2 size={13} /></button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* REGLAS POR CATEGORÍA */}
              <div style={{ marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.4rem' }}>
                  Reglas por Categoría
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', color: '#64748b', textAlign: 'left', fontWeight: 800, borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Categoría</th>
                      <th style={{ padding: '0.4rem 0.5rem' }}>Tipo</th>
                      <th style={{ padding: '0.4rem 0.5rem', textAlign: 'center' }}>Valor</th>
                      <th style={{ padding: '0.4rem 0.5rem', textAlign: 'center' }}>Prioridad</th>
                      <th style={{ padding: '0.4rem 0.4rem', textAlign: 'center' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {catRules.length === 0 ? (
                      <tr><td colSpan={5} style={{ padding: '0.75rem', textAlign: 'center', color: '#94a3b8' }}>Sin reglas por categoría configuradas.</td></tr>
                    ) : (
                      catRules.map(r => (
                        <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.45rem 0.5rem', fontWeight: 700, color: '#334155' }}>{r.category_name}</td>
                          <td style={{ padding: '0.45rem 0.5rem', color: '#64748b' }}>{r.tipo_calculo}</td>
                          <td style={{ padding: '0.45rem 0.5rem', textAlign: 'center', fontWeight: 800, color: '#be185d' }}>
                            {r.tipo_calculo === 'Porcentaje' ? `${r.valor}%` : `RD$ ${r.valor}`}
                          </td>
                          <td style={{ padding: '0.45rem 0.5rem', textAlign: 'center', fontWeight: 800 }}>{r.prioridad || 1}</td>
                          <td style={{ padding: '0.45rem 0.4rem', textAlign: 'center' }}>
                            <button onClick={() => handleDeleteRule(r.id)} style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer' }}><Trash2 size={13} /></button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Add Rule Button */}
              <button
                onClick={() => handleOpenRuleModal('especial')}
                style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', padding: '0.55rem', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', marginBottom: '1rem' }}
              >
                <Plus size={15} /> Agregar Regla o Excepción
              </button>

              {/* Bottom Priority Legend Box */}
              <div style={{ background: '#fffbe6', border: '1px solid #ffe58f', borderRadius: '12px', padding: '0.75rem', marginTop: 'auto' }}>
                <div style={{ fontWeight: 800, fontSize: '0.74rem', color: '#d48806', marginBottom: '0.35rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Sparkles size={14} /> Prioridad de Aplicación
                </div>
                <div style={{ fontSize: '0.71rem', color: '#8c6b00', lineHeight: '1.45' }}>
                  El sistema aplica las reglas en este orden:<br/>
                  <strong>1. Regla Especial</strong> (Restar / Sumar / Contar - Máxima Prioridad)<br/>
                  <strong>2. Excepción por Servicio</strong> (si existe)<br/>
                  <strong>3. Regla por Categoría</strong><br/>
                  <strong>4. Regla General del Esquema / Catálogo</strong>
                </div>
              </div>

            </div>

          </div>

          {/* BOTTOM FULL-WIDTH CALCULATION EXPLANATION CARD */}
          <div style={{ background: '#fff0f6', border: '1px solid #fcc2d7', borderRadius: '20px', padding: '1.25rem 1.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', boxShadow: '0 4px 15px rgba(190,24,93,0.05)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{ background: '#be185d', color: '#ffffff', width: '42px', height: '42px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Percent size={22} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#831843' }}>
                  Las comisiones se calculan siempre sobre el precio final del servicio
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#9f1239' }}>
                  Cuando aplicas descuentos en el POS, el sistema calcula automáticamente la comisión en base al precio con descuento y excluyendo el ITBIS.
                </p>
              </div>
            </div>

            <div style={{ background: '#ffffff', padding: '0.85rem 1.5rem', borderRadius: '14px', border: '1px solid #fbcfe8', display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Precio inicial: <strong>RD$ 1,000.00</strong></div>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>Descuento aplicado: <strong>20% (RD$ 200.00)</strong></div>
                <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#0f172a' }}>Precio final: RD$ 800.00</div>
              </div>
              <ArrowRight size={20} style={{ color: '#be185d' }} />
              <div>
                <span style={{ fontSize: '0.72rem', color: '#be185d', fontWeight: 800, textTransform: 'uppercase' }}>Comisión 20%</span>
                <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#be185d' }}>RD$ 160.00</div>
                <span style={{ fontSize: '0.68rem', color: '#94a3b8' }}>(Calculado sobre RD$ 800.00)</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: REGISTRO DE COMISIONES GENERADAS (VISTA PRINCIPAL ORGANIZADA POR EMPLEADO) */}
      {activeTab === 'registro' && (
        <div>
          {/* METRICS SUMMARY CARDS */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', boxShadow: '0 4px 10px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '0.73rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>💰 TOTAL COMISIONES GENERADAS</span>
              <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#166534', marginTop: '0.25rem' }}>
                RD$ {(metrics?.totalGenerado || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
              </div>
              <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Generadas automáticamente por POS</span>
            </div>

            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', boxShadow: '0 4px 10px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '0.73rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>👤 COLABORADORES CON COMISIÓN</span>
              <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#0f172a', marginTop: '0.25rem' }}>
                {uniqueEmpsCount} Colaboradores
              </div>
              <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Con servicios realizados en el período</span>
            </div>

            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem', boxShadow: '0 4px 10px rgba(0,0,0,0.02)' }}>
              <span style={{ fontSize: '0.73rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>📋 SERVICIOS REGISTRADOS</span>
              <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#be185d', marginTop: '0.25rem' }}>
                {metrics.count} Servicios
              </div>
              <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Líneas de servicio facturadas</span>
            </div>
          </div>

          {/* FILTERS TOOLBAR WITH SHORTCUTS */}
          <div style={{ background: '#ffffff', padding: '1.25rem', borderRadius: '16px', border: '1px solid #e2e8f0', marginBottom: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', boxShadow: '0 4px 10px rgba(0,0,0,0.02)' }}>
            
            {/* QUICK PRESETS ROW (QUINCENAS Y MESES) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.85rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginRight: '0.35rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Clock size={13} /> Cortes Quincenales:
              </span>
              <button
                type="button"
                onClick={() => handleSetQuincena('q1_actual')}
                style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', padding: '0.35rem 0.75rem', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
              >
                1ra Quincena (1 al 15)
              </button>
              <button
                type="button"
                onClick={() => handleSetQuincena('q2_actual')}
                style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', padding: '0.35rem 0.75rem', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
              >
                2da Quincena (16 al fin de mes)
              </button>
              <button
                type="button"
                onClick={() => handleSetQuincena('mes_actual')}
                style={{ background: '#f8fafc', border: '1px solid #cbd5e1', color: '#334155', padding: '0.35rem 0.75rem', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
              >
                Mes Actual
              </button>
              <button
                type="button"
                onClick={() => handleSetQuincena('mes_anterior')}
                style={{ background: '#f8fafc', border: '1px solid #cbd5e1', color: '#334155', padding: '0.35rem 0.75rem', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
              >
                Mes Anterior
              </button>
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                {(startDate || endDate || selectedEmployee || selectedLocation || serviceSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate('');
                      setEndDate('');
                      setSelectedEmployee('');
                      setSelectedLocation('');
                      setServiceSearch('');
                    }}
                    style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', padding: '0.35rem 0.75rem', borderRadius: '8px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Limpiar Filtros
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportExcel(null)}
                  disabled={exportingExcel || loading || groupedCommissions.length === 0}
                  style={{
                    background: exportingExcel || loading || groupedCommissions.length === 0 ? '#94a3b8' : '#059669',
                    border: 'none',
                    color: '#ffffff',
                    padding: '0.45rem 0.9rem',
                    borderRadius: '8px',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: exportingExcel || loading || groupedCommissions.length === 0 ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    boxShadow: exportingExcel || groupedCommissions.length === 0 ? 'none' : '0 2px 6px rgba(5,150,105,0.28)'
                  }}
                >
                  <FileSpreadsheet size={15} />
                  <span>{exportingExcel ? 'Generando...' : 'Exportar Excel (.xlsx)'}</span>
                </button>
              </div>
            </div>

            {/* MANUAL FILTERS ROW */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Calendar size={16} style={{ color: '#64748b' }} />
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Desde:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 700 }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Hasta:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 700 }}
                />
              </div>

              {/* FILTER BY LOCALIDAD / SUCURSAL */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <MapPin size={16} style={{ color: '#be185d' }} />
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Localidad:</span>
                <select
                  value={selectedLocation}
                  onChange={(e) => setSelectedLocation(e.target.value)}
                  style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 700 }}
                >
                  <option value="">Todas las localidades</option>
                  {salons.map(s => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
              </div>

              {/* FILTER BY EMPLOYEE */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <User size={16} style={{ color: '#64748b' }} />
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Empleado:</span>
                <select
                  value={selectedEmployee}
                  onChange={(e) => setSelectedEmployee(e.target.value)}
                  style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 700 }}
                >
                  <option value="">Todos los Colaboradores</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                  ))}
                </select>
              </div>

              <div style={{ flex: 1, minWidth: '200px' }}>
                <input
                  type="text"
                  placeholder="Buscar por servicio..."
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                  style={{ width: '100%', padding: '0.55rem 0.8rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 600 }}
                />
              </div>
            </div>

          </div>

          {/* REPORT VIEW: GROUPED BY EMPLOYEE ONE BY ONE */}
          {loading ? (
            <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '3rem', textAlign: 'center', color: '#64748b' }}>
              Cargando registros de comisiones...
            </div>
          ) : groupedCommissions.length === 0 ? (
            <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', padding: '3rem', textAlign: 'center', color: '#94a3b8' }}>
              No se encontraron registros de comisiones con los filtros aplicados.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {groupedCommissions.map((group) => (
                <div key={group.id} style={{ background: '#ffffff', borderRadius: '18px', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
                  
                  {/* EMPLOYEE HEADER ROW WITH TOTALS */}
                  <div style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', padding: '1rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                      <div style={{ width: '42px', height: '42px', borderRadius: '50%', background: '#fdf2f8', border: '1.5px solid #fbcfe8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#be185d', fontWeight: 900, fontSize: '1.1rem' }}>
                        👤
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                            {group.name}
                          </h3>
                          <span style={{ background: '#ffffff', border: '1px solid #cbd5e1', color: '#475569', fontSize: '0.725rem', fontWeight: 700, padding: '2px 8px', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                            <MapPin size={11} style={{ color: '#be185d' }} /> {group.location}
                          </span>
                        </div>
                        <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
                          {group.items.length} {group.items.length === 1 ? 'servicio registrado' : 'servicios registrados'} en el período
                        </span>
                      </div>
                    </div>

                    {/* TOTALS PILLS FOR THIS EMPLOYEE */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: '0.45rem 0.85rem', borderRadius: '12px', textAlign: 'right' }}>
                        <span style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 800, textTransform: 'uppercase', display: 'block' }}>Monto Base (Sin ITBIS)</span>
                        <strong style={{ fontSize: '0.9rem', color: '#0f172a', fontWeight: 800 }}>
                          RD$ {(group?.totalMontoBase || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                        </strong>
                      </div>

                      <div style={{ background: '#dcfce7', border: '1.5px solid #86efac', padding: '0.45rem 1rem', borderRadius: '12px', textAlign: 'right', boxShadow: '0 2px 6px rgba(22,101,52,0.06)' }}>
                        <span style={{ fontSize: '0.68rem', color: '#166534', fontWeight: 800, textTransform: 'uppercase', display: 'block' }}>Total Comisión Ganada</span>
                        <strong style={{ fontSize: '1.15rem', color: '#15803d', fontWeight: 900 }}>
                          RD$ {(group?.totalComision || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                        </strong>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleExportExcel(group)}
                        disabled={exportingExcel}
                        title={`Exportar comisiones de ${group.name} a Excel`}
                        style={{
                          background: '#ecfdf5',
                          border: '1px solid #6ee7b7',
                          color: '#047857',
                          padding: '0.5rem 0.75rem',
                          borderRadius: '10px',
                          fontSize: '0.75rem',
                          fontWeight: 800,
                          cursor: exportingExcel ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem'
                        }}
                      >
                        <Download size={14} />
                        <span>Excel</span>
                      </button>
                    </div>
                  </div>

                  {/* DETAILED SERVICES TABLE FOR THIS EMPLOYEE */}
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.825rem' }}>
                      <thead>
                        <tr style={{ background: '#ffffff', borderBottom: '1px solid #f1f5f9', color: '#64748b', fontWeight: 800, fontSize: '0.725rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                          <th style={{ padding: '0.65rem 1rem' }}>Ticket</th>
                          <th style={{ padding: '0.65rem 1rem' }}>Fecha y Hora</th>
                          <th style={{ padding: '0.65rem 1rem' }}>Localidad</th>
                          <th style={{ padding: '0.65rem 1rem' }}>Servicio Realizado</th>
                          <th style={{ padding: '0.65rem 1rem', textAlign: 'right' }}>Monto Base (Sin ITBIS)</th>
                          <th style={{ padding: '0.65rem 1rem', textAlign: 'center' }}>Regla Aplicada</th>
                          <th style={{ padding: '0.65rem 1rem', textAlign: 'right' }}>Comisión Ganada</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.items.map((c) => (
                          <tr key={c.id} style={{ borderBottom: '1px solid #f8fafc' }}>
                            <td style={{ padding: '0.65rem 1rem', fontWeight: 800, color: '#0f172a' }}>
                              {c.ticket_number || `TK-${c.visit_id}`}
                            </td>
                            <td style={{ padding: '0.65rem 1rem', color: '#64748b', fontSize: '0.775rem' }}>
                              {new Date(c.created_at).toLocaleDateString('es-DO')} {new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </td>
                            <td style={{ padding: '0.65rem 1rem', color: '#475569', fontSize: '0.78rem' }}>
                              {c.localidad || c.emp_localidad || group.location}
                            </td>
                            <td style={{ padding: '0.65rem 1rem', color: '#1e293b', fontWeight: 700 }}>
                              {c.service_name} {c.cantidad > 1 ? `(x${c.cantidad})` : ''}
                            </td>
                            <td style={{ padding: '0.65rem 1rem', textAlign: 'right', color: '#64748b', fontWeight: 600 }}>
                              RD$ {Number(c.monto_base).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                            </td>
                            <td style={{ padding: '0.65rem 1rem', textAlign: 'center' }}>
                              <span style={{ background: '#fdf2f8', color: '#be185d', padding: '2px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 800 }}>
                                {c.tipo_comision === 'Porcentaje' ? `${c.comision_valor}%` : `RD$ ${c.comision_valor}`}
                              </span>
                              {c.rule_applied_description && (
                                <div
                                  style={{
                                    fontSize: '0.68rem',
                                    color: /fallback|por defecto \(15%\)/i.test(c.rule_applied_description) ? '#b45309' : '#94a3b8',
                                    background: /fallback|por defecto \(15%\)/i.test(c.rule_applied_description) ? '#fef3c7' : 'transparent',
                                    padding: /fallback|por defecto \(15%\)/i.test(c.rule_applied_description) ? '2px 6px' : '0',
                                    borderRadius: '4px',
                                    fontWeight: /fallback|por defecto \(15%\)/i.test(c.rule_applied_description) ? 700 : 400,
                                    marginTop: '2px',
                                    display: 'inline-block',
                                  }}
                                >
                                  {c.rule_applied_description}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '0.65rem 1rem', textAlign: 'right', fontWeight: 900, color: '#15803d', fontSize: '0.9rem' }}>
                              RD$ {Number(c.monto_comision).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ background: '#fcf8fa', borderTop: '1.5px solid #fbcfe8' }}>
                          <td colSpan={4} style={{ padding: '0.75rem 1rem', fontWeight: 800, color: '#831843', fontSize: '0.8rem' }}>
                            SUBTOTAL PARA {group.name.toUpperCase()} ({group.items.length} {group.items.length === 1 ? 'servicio' : 'servicios'}):
                          </td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: 800, color: '#0f172a', fontSize: '0.85rem' }}>
                            RD$ {(group?.totalMontoBase || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                          </td>
                          <td></td>
                          <td style={{ padding: '0.75rem 1rem', textAlign: 'right', fontWeight: 900, color: '#15803d', fontSize: '1.05rem' }}>
                            RD$ {(group?.totalComision || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- MODAL 1: CREAR/EDITAR CATEGORÍA DE COMISIÓN --- */}
      {showCategoryModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: '20px', width: '100%', maxWidth: '440px', padding: '1.75rem', boxShadow: '0 20px 40px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                {editingCategory ? 'Editar Categoría' : 'Nueva Categoría de Comisión'}
              </h3>
              <button onClick={() => setShowCategoryModal(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
            </div>

            <form onSubmit={handleSaveCategory}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Nombre de Categoría *</label>
                <input
                  type="text" required placeholder="Ej: Servicios 20%"
                  value={categoryForm.nombre} onChange={e => setCategoryForm({ ...categoryForm, nombre: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Tipo</label>
                  <select
                    value={categoryForm.tipo} onChange={e => setCategoryForm({ ...categoryForm, tipo: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                  >
                    <option value="Porcentaje">Porcentaje (%)</option>
                    <option value="Monto_Fijo">Monto Fijo (RD$)</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Valor *</label>
                  <input
                    type="number" step="0.01" required placeholder="20"
                    value={categoryForm.porcentaje} onChange={e => setCategoryForm({ ...categoryForm, porcentaje: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 800 }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Estado</label>
                <select
                  value={categoryForm.estado} onChange={e => setCategoryForm({ ...categoryForm, estado: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                >
                  <option value="Activa">Activa</option>
                  <option value="Inactiva">Inactiva</option>
                </select>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowCategoryModal(false)} style={{ padding: '0.65rem 1.25rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
                <button type="submit" style={{ padding: '0.65rem 1.25rem', borderRadius: '10px', border: 'none', background: '#be185d', color: '#ffffff', fontWeight: 800, cursor: 'pointer' }}>Guardar Categoría</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 2: CREAR/EDITAR ESQUEMA DE COMISIÓN --- */}
      {showSchemeModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#ffffff', borderRadius: '20px', width: '100%', maxWidth: '480px', padding: '1.75rem', boxShadow: '0 20px 40px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                {editingScheme ? 'Editar Esquema' : 'Crear Nuevo Esquema de Comisión'}
              </h3>
              <button onClick={() => setShowSchemeModal(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
            </div>

            <form onSubmit={handleSaveScheme}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Nombre del Esquema *</label>
                <input
                  type="text" required placeholder="Ej: Comisión Estándar, Comisión Senior..."
                  value={schemeForm.nombre} onChange={e => setSchemeForm({ ...schemeForm, nombre: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Descripción</label>
                <input
                  type="text" placeholder="Ej: Esquema general para la mayoría del personal"
                  value={schemeForm.descripcion} onChange={e => setSchemeForm({ ...schemeForm, descripcion: e.target.value })}
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 600 }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1.5rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Tipo de Esquema</label>
                  <select
                    value={schemeForm.tipo} onChange={e => setSchemeForm({ ...schemeForm, tipo: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                  >
                    <option value="Por Categorías">Por Categorías</option>
                    <option value="Personalizado">Personalizado</option>
                    <option value="Mixto">Mixto</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Estado</label>
                  <select
                    value={schemeForm.estado} onChange={e => setSchemeForm({ ...schemeForm, estado: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                  >
                    <option value="Activo">Activo</option>
                    <option value="Inactivo">Inactivo</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowSchemeModal(false)} style={{ padding: '0.65rem 1.25rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
                <button type="submit" style={{ padding: '0.65rem 1.25rem', borderRadius: '10px', border: 'none', background: '#be185d', color: '#ffffff', fontWeight: 800, cursor: 'pointer' }}>Guardar Esquema</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL 3: AGREGAR REGLA O EXCEPCIÓN A ESQUEMA --- */}
      {showRuleModal && (() => {
        const selectedService = allServices.find(s => s.nombre === ruleForm.service_name) || allServices[0];
        const servicePrice = Number(selectedService?.precio || 500);
        const ajusteVal = parseFloat(ruleForm.monto_ajuste) || 0;
        const pctVal = parseFloat(ruleForm.porcentaje_comision) || 0;
        const baseCalculo = ruleForm.operacion === 'Sumar' ? (servicePrice + ajusteVal) : Math.max(0, servicePrice - ajusteVal);
        const previewResult = Number(((baseCalculo * pctVal) / 100).toFixed(2));

        return (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
            <div style={{ background: '#ffffff', borderRadius: '20px', width: '100%', maxWidth: '480px', padding: '1.75rem', boxShadow: '0 20px 40px rgba(0,0,0,0.2)', maxHeight: '92vh', overflowY: 'auto' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: '#0f172a' }}>
                  Agregar Regla / Excepción al Esquema
                </h3>
                <button onClick={() => setShowRuleModal(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
              </div>

              <form onSubmit={handleSaveRule}>
                {/* 3-TAB SELECTOR (Matching User Mockup) */}
                <div style={{ marginBottom: '1.25rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr', gap: '0.4rem', background: '#f8fafc', padding: '4px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
                    <button
                      type="button"
                      onClick={() => setRuleForm({
                        ...ruleForm,
                        rule_type: 'categoria',
                        category_name: ruleForm.category_name || categories[0]?.nombre || '',
                        service_name: '',
                        service_id: '',
                        operacion: '',
                        monto_ajuste: 0
                      })}
                      style={{
                        padding: '0.55rem 0.4rem',
                        borderRadius: '8px',
                        border: ruleForm.rule_type === 'categoria' ? '1.5px solid #be185d' : 'none',
                        background: ruleForm.rule_type === 'categoria' ? '#ffffff' : 'transparent',
                        color: ruleForm.rule_type === 'categoria' ? '#be185d' : '#64748b',
                        fontWeight: 800,
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        boxShadow: ruleForm.rule_type === 'categoria' ? '0 2px 5px rgba(0,0,0,0.05)' : 'none'
                      }}
                    >
                      Por categoría
                    </button>
                    <button
                      type="button"
                      onClick={() => setRuleForm({
                        ...ruleForm,
                        rule_type: 'servicio',
                        category_name: '',
                        service_name: ruleForm.service_name || allServices[0]?.nombre || '',
                        service_id: ruleForm.service_id || allServices[0]?.id || '',
                        operacion: '',
                        monto_ajuste: 0
                      })}
                      style={{
                        padding: '0.55rem 0.4rem',
                        borderRadius: '8px',
                        border: ruleForm.rule_type === 'servicio' ? '1.5px solid #be185d' : 'none',
                        background: ruleForm.rule_type === 'servicio' ? '#ffffff' : 'transparent',
                        color: ruleForm.rule_type === 'servicio' ? '#be185d' : '#64748b',
                        fontWeight: 800,
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        boxShadow: ruleForm.rule_type === 'servicio' ? '0 2px 5px rgba(0,0,0,0.05)' : 'none'
                      }}
                    >
                      Excepción por servicio
                    </button>
                    <button
                      type="button"
                      onClick={() => setRuleForm({
                        ...ruleForm,
                        rule_type: 'especial',
                        category_name: '',
                        service_name: ruleForm.service_name || allServices[0]?.nombre || '',
                        service_id: ruleForm.service_id || allServices[0]?.id || '',
                        operacion: ruleForm.operacion || 'Restar',
                        monto_ajuste: ruleForm.monto_ajuste || 100
                      })}
                      style={{
                        padding: '0.55rem 0.4rem',
                        borderRadius: '8px',
                        border: ruleForm.rule_type === 'especial' ? '1.5px solid #be185d' : 'none',
                        background: ruleForm.rule_type === 'especial' ? '#fdf2f8' : 'transparent',
                        color: ruleForm.rule_type === 'especial' ? '#be185d' : '#64748b',
                        fontWeight: 900,
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        boxShadow: ruleForm.rule_type === 'especial' ? '0 2px 5px rgba(190,24,93,0.1)' : 'none'
                      }}
                    >
                      Regla especial
                    </button>
                  </div>
                </div>

                {/* --- TAB 1: POR CATEGORÍA --- */}
                {ruleForm.rule_type === 'categoria' && (
                  <div>
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>Categoría de Comisión *</label>
                      <select
                        value={ruleForm.category_name} onChange={e => setRuleForm({ ...ruleForm, category_name: e.target.value })}
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                      >
                        {categories.map(c => (
                          <option key={c.id} value={c.nombre}>{c.nombre}</option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1.5rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Tipo de Cálculo</label>
                        <select
                          value={ruleForm.tipo_calculo} onChange={e => setRuleForm({ ...ruleForm, tipo_calculo: e.target.value })}
                          style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                        >
                          <option value="Porcentaje">Porcentaje (%)</option>
                          <option value="Monto_Fijo">Monto Fijo (RD$)</option>
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Valor *</label>
                        <input
                          type="number" step="0.01" required placeholder="25"
                          value={ruleForm.valor} onChange={e => setRuleForm({ ...ruleForm, valor: e.target.value })}
                          style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 800 }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* --- TAB 2: EXCEPCIÓN POR SERVICIO --- */}
                {ruleForm.rule_type === 'servicio' && (
                  <div>
                    <div style={{ marginBottom: '1rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                        <label style={{ fontSize: '0.8rem', fontWeight: 800, color: '#334155' }}>
                          Servicio / Ítem del Catálogo *
                        </label>
                        <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#be185d', background: '#fdf2f8', padding: '2px 8px', borderRadius: '9999px', border: '1px solid #fce7f3' }}>
                          {allServices.length} ítems registrados
                        </span>
                      </div>
                      <select
                        value={ruleForm.service_name}
                        onChange={e => {
                          const selected = allServices.find(s => s.nombre === e.target.value);
                          setRuleForm({
                            ...ruleForm,
                            service_name: e.target.value,
                            service_id: selected?.id || ''
                          });
                        }}
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1.5px solid #be185d', fontWeight: 700, fontSize: '0.85rem', background: '#ffffff' }}
                        required
                      >
                        <option value="">-- Selecciona un Servicio / Ítem --</option>
                        {allServices.map(s => (
                          <option key={s.id} value={s.nombre}>
                            {s.nombre} {s.precio ? `· RD$ ${Number(s.precio).toLocaleString('es-DO')}` : ''} {s.categoria ? `· [${s.categoria}]` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1.5rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Tipo de Cálculo</label>
                        <select
                          value={ruleForm.tipo_calculo} onChange={e => setRuleForm({ ...ruleForm, tipo_calculo: e.target.value })}
                          style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                        >
                          <option value="Porcentaje">Porcentaje (%)</option>
                          <option value="Monto_Fijo">Monto Fijo (RD$)</option>
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.25rem' }}>Valor *</label>
                        <input
                          type="number" step="0.01" required placeholder="25"
                          value={ruleForm.valor} onChange={e => setRuleForm({ ...ruleForm, valor: e.target.value })}
                          style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontWeight: 800 }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* --- TAB 3: REGLA ESPECIAL (RESTADO, SUMADO O CONTAR METAS) --- */}
                {ruleForm.rule_type === 'especial' && (
                  <div>
                    {/* Servicio / Ítem del catálogo * */}
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                        Servicio / Ítem del catálogo *
                      </label>
                      <select
                        value={ruleForm.service_name}
                        onChange={e => {
                          const selected = allServices.find(s => s.nombre === e.target.value);
                          setRuleForm({
                            ...ruleForm,
                            service_name: e.target.value,
                            service_id: selected?.id || ''
                          });
                        }}
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem', background: '#ffffff' }}
                        required
                      >
                        <option value="">-- Selecciona un Servicio / Ítem --</option>
                        {allServices.map(s => (
                          <option key={s.id} value={s.nombre}>
                            {s.nombre} {s.precio ? `· RD$${Number(s.precio).toLocaleString('es-DO')}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Operación * */}
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                        Operación *
                      </label>
                      <select
                        value={ruleForm.operacion || 'Restar'}
                        onChange={e => setRuleForm({ ...ruleForm, operacion: e.target.value })}
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 800, fontSize: '0.85rem', background: '#ffffff' }}
                      >
                        <option value="Restar">Restar</option>
                        <option value="Sumar">Sumar</option>
                        <option value="Contar">Contar</option>
                      </select>
                      <span style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '3px', display: 'block', fontWeight: 600 }}>
                        Opciones: Restar, Sumar o Contar
                      </span>
                    </div>

                    {/* FIELDS FOR RESTAR / SUMAR */}
                    {(ruleForm.operacion === 'Restar' || ruleForm.operacion === 'Sumar') && (
                      <>
                        <div style={{ marginBottom: '1rem' }}>
                          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                            {ruleForm.operacion === 'Restar' ? 'Monto a restar *' : 'Monto a sumar *'}
                          </label>
                          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                            <span style={{ position: 'absolute', left: '12px', fontWeight: 800, fontSize: '0.85rem', color: '#64748b' }}>RD$</span>
                            <input
                              type="number"
                              step="0.01"
                              required
                              placeholder="100"
                              value={ruleForm.monto_ajuste}
                              onChange={e => setRuleForm({ ...ruleForm, monto_ajuste: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 0.65rem 0.65rem 2.75rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 800, fontSize: '0.9rem' }}
                            />
                          </div>
                        </div>

                        <div style={{ marginBottom: '1.25rem' }}>
                          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                            Comisión a pagar *
                          </label>
                          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                            <input
                              type="number"
                              step="0.01"
                              required
                              placeholder="20"
                              value={ruleForm.porcentaje_comision}
                              onChange={e => setRuleForm({ ...ruleForm, porcentaje_comision: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 2rem 0.65rem 0.75rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 800, fontSize: '0.9rem' }}
                            />
                            <span style={{ position: 'absolute', right: '12px', fontWeight: 800, fontSize: '0.9rem', color: '#64748b' }}>%</span>
                          </div>
                        </div>

                        {/* LIVE PREVIEW BOX (Restar / Sumar) */}
                        <div style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', borderRadius: '14px', padding: '0.85rem 1rem', marginBottom: '1.25rem' }}>
                          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#be185d', textTransform: 'uppercase', marginBottom: '0.25rem', letterSpacing: '0.5px' }}>
                            Vista previa
                          </div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#0f172a' }}>
                            {ruleForm.operacion === 'Restar' ? (
                              <span>(RD${servicePrice.toLocaleString('es-DO')} – RD${ajusteVal.toLocaleString('es-DO')}) × {pctVal}% = <strong style={{ color: '#be185d' }}>RD${previewResult.toLocaleString('es-DO')}</strong></span>
                            ) : (
                              <span>(RD${servicePrice.toLocaleString('es-DO')} + RD${ajusteVal.toLocaleString('es-DO')}) × {pctVal}% = <strong style={{ color: '#be185d' }}>RD${previewResult.toLocaleString('es-DO')}</strong></span>
                            )}
                          </div>
                        </div>
                      </>
                    )}

                    {/* FIELDS FOR CONTAR */}
                    {ruleForm.operacion === 'Contar' && (
                      <>
                        <div style={{ marginBottom: '1rem' }}>
                          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                            Cantidad de servicios *
                          </label>
                          <input
                            type="number"
                            min="1"
                            required
                            placeholder="100"
                            value={ruleForm.cantidad_meta}
                            onChange={e => setRuleForm({ ...ruleForm, cantidad_meta: e.target.value })}
                            style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 800, fontSize: '0.9rem' }}
                          />
                        </div>

                        <div style={{ marginBottom: '1rem' }}>
                          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                            Bono fijo a pagar *
                          </label>
                          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                            <span style={{ position: 'absolute', left: '12px', fontWeight: 800, fontSize: '0.85rem', color: '#64748b' }}>RD$</span>
                            <input
                              type="number"
                              step="0.01"
                              required
                              placeholder="2000"
                              value={ruleForm.bono_monto}
                              onChange={e => setRuleForm({ ...ruleForm, bono_monto: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 0.65rem 0.65rem 2.75rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 800, fontSize: '0.9rem' }}
                            />
                          </div>
                        </div>

                        <div style={{ marginBottom: '1rem' }}>
                          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                            Período
                          </label>
                          <select
                            value={ruleForm.periodo || 'Mensual'}
                            onChange={e => setRuleForm({ ...ruleForm, periodo: e.target.value })}
                            style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem', background: '#ffffff' }}
                          >
                            <option value="Mensual">Mensual</option>
                            <option value="Quincenal">Quincenal</option>
                            <option value="Semanal">Semanal</option>
                            <option value="Diario">Diario</option>
                          </select>
                        </div>

                        <div style={{ marginBottom: '1.25rem' }}>
                          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                            Repetición
                          </label>
                          <select
                            value={ruleForm.repeticion || 'Una vez por período'}
                            onChange={e => {
                              const val = e.target.value;
                              const lim = val.toLowerCase().includes('dos') ? 2 : (val.toLowerCase().includes('sin l') ? 0 : 1);
                              setRuleForm({ ...ruleForm, repeticion: val, repeticion_limite: lim });
                            }}
                            style={{ width: '100%', padding: '0.65rem', borderRadius: '10px', border: '1.5px solid #cbd5e1', fontWeight: 700, fontSize: '0.85rem', background: '#ffffff' }}
                          >
                            <option value="Una vez por período">Una vez por período</option>
                            <option value="Dos veces por período">Dos veces por período</option>
                            <option value="Sin límite (cada vez que complete la meta)">Sin límite (cada vez que complete la meta)</option>
                          </select>
                        </div>

                        {/* LIVE PREVIEW BOX (Contar) */}
                        <div style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', borderRadius: '14px', padding: '0.85rem 1rem', marginBottom: '1.25rem' }}>
                          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#be185d', textTransform: 'uppercase', marginBottom: '0.25rem', letterSpacing: '0.5px' }}>
                            Vista previa
                          </div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#0f172a' }}>
                            Al alcanzar <strong>{ruleForm.cantidad_meta || 100} {ruleForm.service_name || 'servicios'}</strong>: bono de <strong style={{ color: '#be185d' }}>RD${Number(ruleForm.bono_monto || 2000).toLocaleString('es-DO')}</strong>
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px', fontWeight: 600 }}>
                            {ruleForm.periodo || 'Mensual'} • {ruleForm.repeticion || 'Una vez por período'}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* FOOTER ACTION BUTTONS */}
                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                  <button
                    type="button"
                    onClick={() => setShowRuleModal(false)}
                    style={{ padding: '0.65rem 1.25rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer', color: '#475569' }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    style={{ padding: '0.65rem 1.5rem', borderRadius: '10px', border: 'none', background: '#be185d', color: '#ffffff', fontWeight: 900, cursor: 'pointer', boxShadow: '0 3px 10px rgba(190,24,93,0.3)' }}
                  >
                    Guardar regla
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* --- MODAL 4: ASIGNAR COLABORADORES A ESQUEMA --- */}
      {assignModalOpen && schemeToAssign && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '24px', width: '100%', maxWidth: '560px', padding: '1.75rem', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)' }}>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '0.75rem', borderBottom: '1px solid #f1f5f9' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Users size={20} color="#be185d" />
                  Asignar Colaboradores
                </h3>
                <p style={{ margin: '3px 0 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  Esquema seleccionado: <strong style={{ color: '#be185d' }}>{schemeToAssign.nombre}</strong> ({schemeToAssign.tipo})
                </p>
              </div>
              <button onClick={() => setAssignModalOpen(false)} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}><X size={20} /></button>
            </div>

            <div style={{ background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '12px', padding: '0.75rem 1rem', marginBottom: '1rem', fontSize: '0.75rem', color: '#9f1239', lineHeight: 1.4 }}>
              💡 <strong>Regla del sistema:</strong> Solo los colaboradores marcados tendrán este esquema activo y generarán comisiones. Si un empleado no tiene ningún esquema asignado, no generará comisiones.
            </div>

            <div style={{ flex: 1, overflowY: 'auto', paddingRight: '0.5rem', marginBottom: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {employees && employees.length > 0 ? (
                employees.map(emp => {
                  const isChecked = selectedEmpIds.includes(emp.id);
                  const otherScheme = schemes.find(s => s.id !== schemeToAssign.id && String(s.id) === String(emp.commission_scheme_id));
                  
                  return (
                    <div 
                      key={emp.id}
                      onClick={() => handleToggleEmp(emp.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.75rem 1rem',
                        borderRadius: '12px',
                        border: `1.5px solid ${isChecked ? '#f472b6' : '#e2e8f0'}`,
                        background: isChecked ? '#fdf2f8' : '#ffffff',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <input 
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}} // Handled by outer div
                          style={{ width: '18px', height: '18px', accentColor: '#be185d', cursor: 'pointer' }}
                        />
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.85rem', color: '#0f172a' }}>
                            {emp.nombre}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            {emp.posicion || 'Colaborador'} • {emp.localidad || 'Sin sucursal fija'}
                          </div>
                        </div>
                      </div>

                      <div>
                        {isChecked ? (
                          <span style={{ background: '#be185d', color: '#ffffff', padding: '3px 8px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 800 }}>
                            Asignado
                          </span>
                        ) : otherScheme ? (
                          <span style={{ background: '#f1f5f9', color: '#64748b', padding: '3px 8px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 700 }}>
                            En: {otherScheme.nombre}
                          </span>
                        ) : (
                          <span style={{ background: '#fee2e2', color: '#991b1b', padding: '3px 8px', borderRadius: '6px', fontSize: '0.68rem', fontWeight: 700 }}>
                            Sin Esquema
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>
                  No hay colaboradores registrados.
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.75rem', borderTop: '1px solid #f1f5f9' }}>
              <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 700 }}>
                {selectedEmpIds.length} colaborador(es) seleccionado(s)
              </div>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button 
                  type="button" 
                  onClick={() => setAssignModalOpen(false)} 
                  disabled={isSavingAssignment}
                  style={{ padding: '0.65rem 1.25rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}
                >
                  Cancelar
                </button>
                <button 
                  type="button" 
                  onClick={handleSaveAssignment} 
                  disabled={isSavingAssignment}
                  style={{ padding: '0.65rem 1.5rem', borderRadius: '10px', border: 'none', background: '#be185d', color: '#ffffff', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  {isSavingAssignment ? 'Guardando...' : 'Guardar Asignaciones'}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

export default CommissionManagement;
