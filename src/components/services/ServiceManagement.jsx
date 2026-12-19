import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { 
  Sparkles, Plus, Search, Edit3, Trash2, Power, CheckCircle2, XCircle, 
  Tag, DollarSign, Percent, ShieldCheck, ArrowUpDown, Filter, AlertCircle,
  FileSpreadsheet, Upload, Download, FileText, ShoppingBag, Scissors, Package, X, Save, Check, User,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight
} from 'lucide-react';
import { dataService } from '../../utils/dataService';
import { useAuth } from '../../context/AuthContext';
import { hasUiPermission } from '../../utils/rbacCatalog';
import {
  downloadServicesExcelTemplate,
  parseServicesExcelFile,
  parseFlexiblePrice,
  splitDelimitedRow,
  mergeUnquotedThousandsAt
} from '../../utils/serviceExcelTemplate';

const ServiceManagement = () => {
  const { user, isAdmin } = useAuth();
  const canManageCommissions = Boolean(isAdmin || hasUiPermission(user, 'commissions.configure') || user?.permissions?.manage_staff);
  const submitInFlightRef = useRef(false);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Todas');
  const [statusFilter, setStatusFilter] = useState('Todos');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Modal States for Single Item
  const [showModal, setShowModal] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [formData, setFormData] = useState({
    nombre: '',
    descripcion: '',
    categoria: '',
    commission_category_id: '',
    precio: '',
    tipo_item: 'Servicio',
    sku: '',
    barcode: '',
    unit_of_measure: 'Unidad',
    costo: '',
    min_stock: '5',
    track_stock: true,
    activo: 1,
    genera_comision: 1,
    tipo_comision: 'Porcentaje',
    comision_valor: '15',
    aplica_itbis: 0,
    orden_visualizacion: '0',
    imagen_url: ''
  });

  // Modal States for Bulk Import (Carga Masiva)
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [parsedItems, setParsedItems] = useState([]);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [excelBusy, setExcelBusy] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [bulkResult, setBulkResult] = useState(null);

  const [categoriesList, setCategoriesList] = useState([]);
  const [commissionCategories, setCommissionCategories] = useState([]);

  const isCatActive = (estado) => ['activa', 'activo', 'active', '1', 'true'].includes(String(estado || '').trim().toLowerCase());

  const activeCommissionCategories = commissionCategories.filter(
    c => isCatActive(c.estado)
  );

  useEffect(() => {
    loadServices();

    const onCategoriesUpdated = () => {
      loadServices();
    };
    window.addEventListener('commissionCategoriesUpdated', onCategoriesUpdated);
    return () => window.removeEventListener('commissionCategoriesUpdated', onCategoriesUpdated);
  }, []);

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedCategory, statusFilter, itemsPerPage]);

  const loadServices = async () => {
    setLoading(true);
    try {
      const [data, commCats] = await Promise.all([
        dataService.getServices(),
        dataService.getCommissionCategories().catch(() => [])
      ]);
      setServices(data || []);
      const normalizedCommCats = Array.isArray(commCats) ? commCats : [];
      setCommissionCategories(normalizedCommCats);

      const activeCommCatNames = normalizedCommCats
        .filter(c => isCatActive(c.estado))
        .map(c => c.nombre)
        .filter(Boolean);
      const serviceCatNames = Array.isArray(data) ? data.map(s => s.categoria).filter(Boolean) : [];

      const combined = Array.from(new Set([...activeCommCatNames, ...serviceCatNames])).filter(Boolean);
      setCategoriesList(combined);
    } catch (e) {
      console.error('Error cargando servicios:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenNewModal = async () => {
    setEditingService(null);
    let currentActive = activeCommissionCategories;
    try {
      const commCats = await dataService.getCommissionCategories().catch(() => []);
      const normalized = Array.isArray(commCats) ? commCats : [];
      setCommissionCategories(normalized);
      currentActive = normalized.filter(c => isCatActive(c.estado));
    } catch {
      // fallback to existing state
    }
    const defaultCat = currentActive[0] || null;
    setFormData({
      nombre: '',
      descripcion: '',
      categoria: defaultCat?.nombre || '',
      commission_category_id: defaultCat ? String(defaultCat.id) : '',
      precio: '',
      tipo_item: 'Servicio',
      sku: '',
      barcode: '',
      unit_of_measure: 'Unidad',
      costo: '',
      min_stock: '5',
      track_stock: true,
      activo: 1,
      aplica_itbis: 0,
      orden_visualizacion: '0',
      imagen_url: ''
    });
    setShowModal(true);
  };

  const handleOpenEditModal = async (service) => {
    let allCats = commissionCategories;
    try {
      const commCats = await dataService.getCommissionCategories().catch(() => []);
      if (Array.isArray(commCats)) {
        allCats = commCats;
        setCommissionCategories(commCats);
      }
    } catch {
      // fallback
    }
    setEditingService(service);
    const isProduct = service.item_type === 'PRODUCTO' || service.tipo_item === 'Producto' || service.categoria === 'Productos';
    const matchedCommCat = allCats.find(
      c => (service.commission_category_id && Number(c.id) === Number(service.commission_category_id)) ||
        (service.categoria && String(c.nombre || '').toLowerCase() === String(service.categoria).toLowerCase())
    );
    setFormData({
      nombre: service.nombre || '',
      descripcion: service.descripcion || '',
      categoria: matchedCommCat?.nombre || service.categoria || '',
      commission_category_id: matchedCommCat ? String(matchedCommCat.id) : (service.commission_category_id ? String(service.commission_category_id) : ''),
      precio: service.precio || '',
      tipo_item: isProduct ? 'Producto' : 'Servicio',
      sku: service.sku || '',
      barcode: service.barcode || '',
      unit_of_measure: service.unit_of_measure || 'Unidad',
      costo: service.costo !== undefined && service.costo !== null ? String(service.costo) : (service.cost !== undefined && service.cost !== null ? String(service.cost) : ''),
      min_stock: service.min_stock !== undefined && service.min_stock !== null ? String(service.min_stock) : '5',
      track_stock: service.track_stock !== undefined ? Boolean(service.track_stock) : true,
      activo: service.activo !== undefined ? service.activo : 1,
      genera_comision: service.genera_comision !== undefined ? service.genera_comision : 1,
      tipo_comision: service.tipo_comision || 'Porcentaje',
      comision_valor: service.comision_valor !== undefined ? service.comision_valor : '15',
      aplica_itbis: service.aplica_itbis !== undefined ? service.aplica_itbis : 0,
      orden_visualizacion: service.orden_visualizacion || '0',
      imagen_url: service.imagen_url || ''
    });
    setShowModal(true);
  };

  const handleSaveService = async (e) => {
    e.preventDefault();
    if (submitInFlightRef.current) return;
    const cleanName = formData.nombre.trim();
    if (!cleanName) {
      alert('El nombre del servicio o ítem es obligatorio.');
      return;
    }
    if (!formData.commission_category_id) {
      alert('Debes seleccionar una categoría activa de Esquemas de comisiones.');
      return;
    }
    if (isNaN(parseFloat(formData.precio)) || parseFloat(formData.precio) < 0) {
      alert('Por favor ingresa un precio válido.');
      return;
    }

    // Check duplicate name (case-insensitive & trimmed)
    const isDuplicate = services.some(s => 
      s.nombre.trim().toLowerCase() === cleanName.toLowerCase() && 
      (!editingService || String(s.id) !== String(editingService.id))
    );

    if (isDuplicate) {
      alert(`⚠️ Ya existe un ítem registrado con el nombre "${cleanName}".\n\nNo se permiten nombres duplicados en el catálogo.`);
      return;
    }

    submitInFlightRef.current = true;
    setLoading(true);
    try {
      const payload = {
        ...formData,
        nombre: cleanName,
        commission_category_id: Number(formData.commission_category_id),
        item_type: formData.tipo_item === 'Producto' ? 'PRODUCTO' : 'SERVICIO',
        costo: formData.tipo_item === 'Producto' && formData.costo !== '' ? parseFloat(formData.costo) || 0 : 0,
        min_stock: formData.tipo_item === 'Producto' ? (parseInt(formData.min_stock, 10) || 0) : 0,
        track_stock: formData.tipo_item === 'Producto' ? Boolean(formData.track_stock) : false
      };
      if (editingService) {
        await dataService.updateService(editingService.id, payload);
        alert('✅ Ítem actualizado exitosamente.');
      } else {
        await dataService.createService(payload);
        alert('✅ Nuevo ítem registrado exitosamente.');
      }
      setShowModal(false);
      await loadServices();
    } catch (e) {
      alert('Error guardando servicio: ' + e.message);
    } finally {
      submitInFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleToggleStatus = async (id) => {
    try {
      const res = await dataService.toggleServiceStatus(id);
      await loadServices();
    } catch (e) {
      alert('Error cambiando estado del servicio: ' + e.message);
    }
  };

  const handleDeleteService = async (id) => {
    if (!window.confirm('¿Estás seguro de que deseas eliminar este servicio? Si ha sido facturado anteriormente, se desactivará en su lugar para proteger el histórico.')) {
      return;
    }
    try {
      const res = await dataService.deleteService(id);
      alert(res.message || 'Operación completada exitosamente.');
      await loadServices();
    } catch (e) {
      alert('Error eliminando servicio: ' + e.message);
    }
  };

  // --- CARGA MASIVA (BULK IMPORT LOGIC) ---
  const handleParseBulkText = (text) => {
    setBulkText(text);
    if (!text.trim()) {
      setParsedItems([]);
      return;
    }

    const defaultCategory = activeCommissionCategories[0]?.nombre || 'General';
    const lines = text.split('\n').filter(l => l.trim() !== '');
    const items = [];

    const parseItbisFlag = (val) => {
      const normalized = String(val || '').trim().toLowerCase();
      return normalized === '1' || normalized === 'si' || normalized === 'sí' || normalized === 'true' ? 1 : 0;
    };

    const isItbisToken = (val) => {
      const normalized = String(val || '').trim().toLowerCase();
      return ['0', '1', 'si', 'sí', 'no', 'true', 'false'].includes(normalized);
    };

    lines.forEach((line, index) => {
      // Ignore header line if present
      if (index === 0 && (line.toLowerCase().includes('nombre') || line.toLowerCase().includes('precio'))) {
        return;
      }

      // Split respecting quoted CSV values and handle tab, semicolon, or comma delimiters
      const parsedRow = splitDelimitedRow(line);
      const cols = parsedRow.delimiter === ',' ? mergeUnquotedThousandsAt(parsedRow.cols, 2) : parsedRow.cols;

      if (cols.length >= 2) {
        const nombre = cols[0].trim();
        const categoria = cols[1] && cols[1].trim() ? cols[1].trim() : defaultCategory;
        const precio = parseFlexiblePrice(cols[2], 0);

        let tipoItem = 'Servicio';
        let aplicaItbis = 0;

        if (cols[3] !== undefined && cols[3].trim() !== '') {
          const col3 = cols[3].trim();
          if (cols[4] === undefined && isItbisToken(col3)) {
            aplicaItbis = parseItbisFlag(col3);
          } else {
            tipoItem = col3.toLowerCase().startsWith('prod') ? 'Producto' : 'Servicio';
            if (cols[4] !== undefined && cols[4].trim() !== '') {
              aplicaItbis = parseItbisFlag(cols[4]);
            }
          }
        }

        if (nombre) {
          items.push({
            nombre,
            categoria,
            precio,
            tipo_item: tipoItem,
            item_type: tipoItem === 'Producto' ? 'PRODUCTO' : 'SERVICIO',
            aplica_itbis: aplicaItbis,
            activo: 1
          });
        }
      }
    });

    setParsedItems(items);
  };

  const handleDownloadExcelTemplate = async () => {
    setExcelBusy(true);
    try {
      await downloadServicesExcelTemplate(activeCommissionCategories);
    } catch (err) {
      alert('No se pudo generar la plantilla Excel: ' + (err?.message || err));
    } finally {
      setExcelBusy(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fileName = file.name || '';
    const lowerName = fileName.toLowerCase();

    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      setExcelBusy(true);
      try {
        const buffer = await file.arrayBuffer();
        const items = await parseServicesExcelFile(buffer, activeCommissionCategories);
        setBulkResult(null);
        if (!items.length) {
          alert('No se encontraron filas válidas en el archivo Excel. Asegúrate de completar la columna "Nombre *".');
          setParsedItems([]);
          setUploadedFileName('');
        } else {
          setParsedItems(items);
          setUploadedFileName(fileName);
          setBulkText('');
        }
      } catch (err) {
        alert('Error al leer el archivo Excel: ' + (err?.message || 'Formato inválido. Usa la plantilla .xlsx descargable.'));
      } finally {
        setExcelBusy(false);
        e.target.value = '';
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target.result;
      setBulkResult(null);
      setUploadedFileName(fileName);
      handleParseBulkText(content);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadSampleBulkData = () => {
    const cat1 = activeCommissionCategories[0]?.nombre || 'Peluquería';
    const cat2 = activeCommissionCategories[1]?.nombre || cat1;
    const cat3 = activeCommissionCategories[2]?.nombre || cat1;
    const sample = `Nombre,Categoría,Precio,Tipo,Aplica ITBIS
Corte de Dama Profesional,${cat1},1200,Servicio,No
Secado con Estilizado Avanzado,${cat1},750,Servicio,No
Manicura Rusa Spa,${cat2},850,Servicio,No
Shampoo Hidratante 500ml,${cat3},1450,Producto,Si`;
    handleParseBulkText(sample);
  };

  const handleExecuteBulkImport = async () => {
    if (parsedItems.length === 0) {
      alert('Por favor agrega al menos un ítem válido para importar.');
      return;
    }

    setBulkLoading(true);
    setBulkResult(null);
    try {
      const res = await dataService.bulkImportServices(parsedItems);
      await loadServices();
      const rowErrors = Array.isArray(res?.errors) ? res.errors : [];
      if (rowErrors.length > 0) {
        setBulkResult({
          message: res.message || `Se encontraron ${rowErrors.length} errores durante la importación.`,
          imported: Number(res.imported || 0),
          updated: Number(res.updated || 0),
          skipped: Number(res.skipped || rowErrors.length),
          errors: rowErrors,
        });
      } else {
        alert(`🎉 ${res.message || 'Carga masiva completada exitosamente.'}`);
        setShowBulkModal(false);
        setBulkText('');
        setParsedItems([]);
        setUploadedFileName('');
        setBulkResult(null);
      }
    } catch (err) {
      setBulkResult({
        message: 'Error ejecutando carga masiva: ' + (err?.message || 'Error desconocido'),
        imported: 0,
        updated: 0,
        skipped: parsedItems.length,
        errors: [],
      });
    } finally {
      setBulkLoading(false);
    }
  };

  // Filtering
  const filteredServices = services.filter(s => {
    const matchesSearch = s.nombre.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          (s.descripcion && s.descripcion.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchesCategory = selectedCategory === 'Todas' || s.categoria === selectedCategory;
    const matchesStatus = statusFilter === 'Todos' || 
                          (statusFilter === 'Activos' && s.activo === 1) || 
                          (statusFilter === 'Inactivos' && s.activo === 0);
    return matchesSearch && matchesCategory && matchesStatus;
  });

  // Pagination Calculations
  const totalPages = Math.max(1, Math.ceil(filteredServices.length / itemsPerPage));
  const validCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (validCurrentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, filteredServices.length);
  const paginatedServices = filteredServices.slice(startIndex, endIndex);

  const handleExportServices = () => {
    if (filteredServices.length === 0) return alert('No hay servicios para exportar.');
    const headers = ['ID', 'Nombre', 'Descripción', 'Categoría', 'Tipo', 'Precio (RD$)', 'ITBIS', 'Genera Comisión', 'Tipo Comisión', 'Comisión Valor', 'Estado'];
    const rows = filteredServices.map(s => [
      s.id,
      s.nombre || '',
      (s.descripcion || '').replace(/"/g, '""'),
      s.categoria || 'General',
      s.tipo_item || (s.categoria === 'Productos' ? 'Producto' : 'Servicio'),
      Number(s.precio || 0).toFixed(2),
      s.aplica_itbis === 1 ? '18% ITBIS' : 'Exento',
      s.genera_comision === 1 ? 'Sí' : 'No',
      s.tipo_comision || 'Porcentaje',
      s.comision_valor !== undefined ? `${s.comision_valor}%` : '15%',
      s.activo === 1 ? 'Activo' : 'Inactivo'
    ]);

    const csvContent = [headers, ...rows].map(e => e.map(val => `"${val}"`).join(';')).join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `catalogo_servicios_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '1.5rem' }}>
      
      {/* HEADER BANNER */}
      <div style={{ background: '#0f172a', color: '#ffffff', padding: '1.5rem 2rem', borderRadius: '20px', marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', boxShadow: '0 10px 25px -5px rgba(15,23,42,0.3)', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.25rem' }}>
            <Sparkles size={24} style={{ color: '#ec4899' }} />
            <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, letterSpacing: '-0.5px' }}>
              Gestión de Ítems y Catálogo de Servicios
            </h1>
          </div>
          <p style={{ margin: 0, fontSize: '0.85rem', color: '#94a3b8' }}>
            Administra los servicios, precios, comisiones e impuestos disponibles para facturación POS.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
          <button
            onClick={handleExportServices}
            style={{
              background: '#1e293b', color: '#ffffff', border: '1px solid #475569', padding: '0.75rem 1.15rem',
              borderRadius: '12px', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: '0.45rem'
            }}
            className="hover-lift"
          >
            <Download size={16} style={{ color: '#10b981' }} />
            <span>Exportar Catálogo</span>
          </button>

          <button
            onClick={() => setShowBulkModal(true)}
            style={{
              background: '#334155', color: '#ffffff', border: '1px solid #475569', padding: '0.75rem 1.15rem',
              borderRadius: '12px', fontWeight: 800, fontSize: '0.85rem', cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: '0.45rem'
            }}
            className="hover-lift"
          >
            <FileSpreadsheet size={16} style={{ color: '#38bdf8' }} />
            <span>Carga Masiva</span>
          </button>

          <button
            onClick={handleOpenNewModal}
            style={{
              background: '#be185d', color: '#ffffff', border: 'none', padding: '0.75rem 1.35rem',
              borderRadius: '12px', fontWeight: 800, fontSize: '0.875rem', cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: '0.45rem', boxShadow: '0 4px 12px rgba(190,24,93,0.3)'
            }}
            className="hover-lift"
          >
            <Plus size={18} />
            <span>+ Agregar Servicio</span>
          </button>
        </div>
      </div>

      {/* HISTORICAL INTEGRITY AUDIT BANNER */}
      <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '14px', padding: '0.875rem 1.25rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <ShieldCheck size={22} style={{ color: '#2563eb', flexShrink: 0 }} />
        <div style={{ fontSize: '0.82rem', color: '#1e40af', lineHeight: 1.4 }}>
          <strong>Protección de Datos Históricos Garantizada:</strong> Los cambios de precios realizados en esta sección aplican únicamente para nuevas facturas. Las facturas anteriores conservan su precio histórico sin alteración alguna.
        </div>
      </div>

      {/* FILTERS TOOLBAR */}
      <div style={{ background: '#ffffff', padding: '1.25rem', borderRadius: '16px', border: '1px solid #e2e8f0', marginBottom: '1.5rem', display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center', justifyContent: 'space-between' }}>
        
        {/* Search */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: '260px', background: '#f8fafc', padding: '0.5rem 0.875rem', borderRadius: '10px', border: '1px solid #cbd5e1' }}>
          <Search size={18} style={{ color: '#64748b' }} />
          <input
            type="text"
            placeholder="Buscar por nombre o descripción de servicio..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: '100%', background: 'transparent', border: 'none', outline: 'none', fontSize: '0.85rem', fontWeight: 600 }}
          />
        </div>

        {/* Category Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Tag size={16} style={{ color: '#64748b' }} />
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Categoría:</span>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            style={{ padding: '0.55rem 0.875rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 700, background: '#ffffff' }}
          >
            <option value="Todas">Todas</option>
            {categoriesList.map(cat => <option key={cat} value={cat}>{cat}</option>)}
          </select>
        </div>

        {/* Status Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Filter size={16} style={{ color: '#64748b' }} />
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569' }}>Estado:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ padding: '0.55rem 0.875rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 700, background: '#ffffff' }}
          >
            <option value="Todos">Todos ({services.length})</option>
            <option value="Activos">🟢 Solo Activos</option>
            <option value="Inactivos">🔴 Solo Inactivos</option>
          </select>
        </div>
      </div>

      {/* SERVICES TABLE */}
      <div style={{ background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: '#64748b' }}>
            Cargando catálogo de servicios...
          </div>
        ) : filteredServices.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem', color: '#94a3b8' }}>
            No se encontraron servicios que coincidan con la búsqueda.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 800 }}>
                <th style={{ padding: '0.875rem 1rem' }}>Servicio</th>
                <th style={{ padding: '0.875rem 1rem' }}>Categoría</th>
                <th style={{ padding: '0.875rem 1rem', textAlign: 'right' }}>Precio Base</th>
                <th style={{ padding: '0.875rem 1rem', textAlign: 'center' }}>ITBIS</th>
                <th style={{ padding: '0.875rem 1rem', textAlign: 'center' }}>Estado</th>
                <th style={{ padding: '0.875rem 1rem', textAlign: 'center' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {paginatedServices.map(s => (
                <tr key={s.id} style={{ borderBottom: '1px solid #f1f5f9', opacity: s.activo === 1 ? 1 : 0.65 }}>
                  
                  {/* Service Info */}
                  <td style={{ padding: '0.875rem 1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.9rem' }}>{s.nombre}</span>
                      {(s.item_type === 'PRODUCTO' || s.tipo_item === 'Producto') && (
                        <span style={{ background: '#f3e8ff', color: '#7e22ce', padding: '1px 7px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 800 }}>
                          PRODUCTO
                        </span>
                      )}
                    </div>
                    {(s.sku || s.barcode || s.item_type === 'PRODUCTO' || s.tipo_item === 'Producto') && (
                      <div style={{ fontSize: '0.73rem', color: '#64748b', marginTop: '0.15rem', display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        {s.sku && <span>SKU: <strong>{s.sku}</strong></span>}
                        {s.barcode && <span>Cód: <strong>{s.barcode}</strong></span>}
                        {(s.item_type === 'PRODUCTO' || s.tipo_item === 'Producto') && (
                          <span>Stock: <strong style={{ color: Number(s.current_stock || 0) <= Number(s.min_stock || 0) ? '#dc2626' : '#0f172a' }}>{Number(s.current_stock || 0)}</strong></span>
                        )}
                      </div>
                    )}
                    {s.descripcion && <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.15rem' }}>{s.descripcion}</div>}
                  </td>

                  {/* Category Badge */}
                  <td style={{ padding: '0.875rem 1rem' }}>
                    <span style={{ background: '#f1f5f9', color: '#475569', padding: '3px 10px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 700 }}>
                      {s.categoria}
                    </span>
                  </td>

                  {/* Price */}
                  <td style={{ padding: '0.875rem 1rem', textAlign: 'right', fontWeight: 900, color: '#0f172a', fontSize: '0.95rem' }}>
                    RD$ {Number(s.precio).toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                  </td>

                  {/* ITBIS */}
                  <td style={{ padding: '0.875rem 1rem', textAlign: 'center' }}>
                    {s.aplica_itbis === 1 ? (
                      <span style={{ background: '#f0fdf4', color: '#166534', padding: '2px 6px', borderRadius: '4px', fontSize: '0.7rem', fontWeight: 800 }}>
                        18% ITBIS
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>Exento</span>
                    )}
                  </td>

                  {/* Status Toggle */}
                  <td style={{ padding: '0.875rem 1rem', textAlign: 'center' }}>
                    <button
                      onClick={() => handleToggleStatus(s.id)}
                      style={{
                        background: s.activo === 1 ? '#dcfce7' : '#fee2e2',
                        color: s.activo === 1 ? '#15803d' : '#b91c1c',
                        border: `1px solid ${s.activo === 1 ? '#86efac' : '#fca5a5'}`,
                        padding: '4px 10px',
                        borderRadius: '20px',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      {s.activo === 1 ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                      <span>{s.activo === 1 ? 'ACTIVO' : 'INACTIVO'}</span>
                    </button>
                  </td>

                  {/* Actions */}
                  <td style={{ padding: '0.875rem 1rem', textAlign: 'center' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem' }}>
                      <button
                        onClick={() => handleOpenEditModal(s)}
                        title="Editar Servicio"
                        style={{ background: '#f1f5f9', color: '#334155', border: 'none', borderRadius: '8px', padding: '0.4rem 0.6rem', cursor: 'pointer' }}
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        onClick={() => handleDeleteService(s.id)}
                        title="Eliminar o Desactivar"
                        style={{ background: '#fef2f2', color: '#ef4444', border: 'none', borderRadius: '8px', padding: '0.4rem 0.6rem', cursor: 'pointer' }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>

                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* PAGINATION BAR */}
        {!loading && filteredServices.length > 0 && (
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '1rem 1.5rem',
            background: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
            flexWrap: 'wrap',
            gap: '1rem'
          }}>
            {/* Items per page selector & info */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', color: '#64748b', fontWeight: 600 }}>
                <span>Mostrar:</span>
                <select
                  value={itemsPerPage}
                  onChange={(e) => setItemsPerPage(Number(e.target.value))}
                  style={{
                    padding: '0.35rem 0.6rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    cursor: 'pointer'
                  }}
                >
                  <option value={10}>10 por página</option>
                  <option value={20}>20 por página</option>
                  <option value={50}>50 por página</option>
                  <option value={100}>100 por página</option>
                </select>
              </div>

              <div style={{ fontSize: '0.82rem', color: '#64748b', fontWeight: 600 }}>
                Mostrando <strong style={{ color: '#0f172a' }}>{filteredServices.length > 0 ? startIndex + 1 : 0}</strong> - <strong style={{ color: '#0f172a' }}>{endIndex}</strong> de <strong style={{ color: '#0f172a' }}>{filteredServices.length}</strong> servicios
              </div>
            </div>

            {/* Pagination navigation buttons */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                onClick={() => setCurrentPage(1)}
                disabled={validCurrentPage === 1}
                title="Primera página"
                style={{
                  padding: '0.45rem 0.6rem',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: validCurrentPage === 1 ? '#cbd5e1' : '#334155',
                  cursor: validCurrentPage === 1 ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <ChevronsLeft size={16} />
              </button>

              <button
                onClick={() => setCurrentPage(Math.max(1, validCurrentPage - 1))}
                disabled={validCurrentPage === 1}
                title="Página anterior"
                style={{
                  padding: '0.45rem 0.6rem',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: validCurrentPage === 1 ? '#cbd5e1' : '#334155',
                  cursor: validCurrentPage === 1 ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <ChevronLeft size={16} />
              </button>

              {/* Page Number Pills */}
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter(page => {
                  // Show first, last, current, and +/- 1 around current
                  if (page === 1 || page === totalPages) return true;
                  if (Math.abs(page - validCurrentPage) <= 1) return true;
                  return false;
                })
                .map((page, idx, arr) => {
                  const prevPage = arr[idx - 1];
                  const showEllipsis = prevPage && page - prevPage > 1;

                  return (
                    <React.Fragment key={page}>
                      {showEllipsis && (
                        <span style={{ padding: '0 0.35rem', color: '#94a3b8', fontSize: '0.85rem' }}>...</span>
                      )}
                      <button
                        onClick={() => setCurrentPage(page)}
                        style={{
                          minWidth: '34px',
                          height: '34px',
                          borderRadius: '8px',
                          border: validCurrentPage === page ? 'none' : '1px solid #e2e8f0',
                          background: validCurrentPage === page ? '#0f172a' : '#ffffff',
                          color: validCurrentPage === page ? '#ffffff' : '#334155',
                          fontWeight: 800,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        {page}
                      </button>
                    </React.Fragment>
                  );
                })}

              <button
                onClick={() => setCurrentPage(Math.min(totalPages, validCurrentPage + 1))}
                disabled={validCurrentPage >= totalPages}
                title="Página siguiente"
                style={{
                  padding: '0.45rem 0.6rem',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: validCurrentPage >= totalPages ? '#cbd5e1' : '#334155',
                  cursor: validCurrentPage >= totalPages ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <ChevronRight size={16} />
              </button>

              <button
                onClick={() => setCurrentPage(totalPages)}
                disabled={validCurrentPage >= totalPages}
                title="Última página"
                style={{
                  padding: '0.45rem 0.6rem',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  background: '#ffffff',
                  color: validCurrentPage >= totalPages ? '#cbd5e1' : '#334155',
                  cursor: validCurrentPage >= totalPages ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <ChevronsRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* SINGLE ITEM CREATE / EDIT MODAL - MODERN DESIGN (MATCHING MOCKUP) */}
      {showModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(6px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1100, padding: '1rem'
        }}>
          <div style={{
            background: '#ffffff', width: '100%', maxWidth: '520px',
            borderRadius: '24px', padding: '2rem',
            boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
            maxHeight: '92vh', overflowY: 'auto', position: 'relative'
          }}>
            
            {/* CLOSE BUTTON */}
            <button
              type="button"
              onClick={() => setShowModal(false)}
              style={{
                position: 'absolute', top: '1.25rem', right: '1.25rem',
                border: 'none', background: '#f4f4f5', color: '#71717a',
                width: '32px', height: '32px', borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', transition: 'all 0.2s'
              }}
            >
              <X size={18} />
            </button>

            {/* MODAL HEADER */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem', marginBottom: '1.5rem' }}>
              <div style={{
                background: '#f3e8ff', color: '#9333ea', width: '52px', height: '52px',
                borderRadius: '18px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0
              }}>
                <ShoppingBag size={26} />
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.3px' }}>
                  {editingService ? 'Editar Ítem' : 'Agregar Nuevo Ítem'}
                </h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: '#64748b' }}>
                  Crea un nuevo servicio o producto para tu catálogo.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveService}>
              
              {/* NOMBRE DEL ÍTEM */}
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', marginBottom: '0.35rem' }}>
                  Nombre del Ítem <span style={{ color: '#ec4899' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Corte de Dama Profesional"
                  value={formData.nombre}
                  onChange={(e) => setFormData({ ...formData, nombre: e.target.value })}
                  style={{
                    width: '100%', padding: '0.75rem 1rem', borderRadius: '12px',
                    border: '1px solid #e4e4e7', fontSize: '0.9rem', fontWeight: 600,
                    color: '#0f172a', background: '#fafafa', outline: 'none'
                  }}
                />
              </div>

              {/* CATEGORÍA Y PRECIO */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', marginBottom: '0.35rem' }}>
                    Categoría <span style={{ color: '#ec4899' }}>*</span>
                  </label>
                  {(() => {
                    const historicalInactiveCat = editingService
                      ? commissionCategories.find(
                          c =>
                            String(c.id) === String(formData.commission_category_id) &&
                            !isCatActive(c.estado)
                        )
                      : null;
                    return (
                      <>
                        <select
                          required
                          value={formData.commission_category_id}
                          onChange={(e) => {
                            const selected = activeCommissionCategories.find(
                              c => String(c.id) === String(e.target.value)
                            );
                            setFormData({
                              ...formData,
                              commission_category_id: e.target.value,
                              categoria: selected ? selected.nombre : ''
                            });
                          }}
                          style={{
                            width: '100%', padding: '0.75rem 1rem', borderRadius: '12px',
                            border: '1px solid #e4e4e7', fontSize: '0.88rem', fontWeight: 700,
                            color: '#0f172a', background: '#fafafa', outline: 'none', cursor: 'pointer'
                          }}
                        >
                          {activeCommissionCategories.length === 0 && !historicalInactiveCat && (
                            <option value="">Sin categorías activas en Esquemas de comisiones</option>
                          )}
                          {historicalInactiveCat && (
                            <option value={String(historicalInactiveCat.id)} disabled>
                              {historicalInactiveCat.nombre} (Inactiva — histórica)
                            </option>
                          )}
                          {activeCommissionCategories.map(cat => (
                            <option key={cat.id} value={String(cat.id)}>
                              {cat.nombre}
                            </option>
                          ))}
                        </select>
                        {activeCommissionCategories.length === 0 && (
                          <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: '#b45309', fontWeight: 600 }}>
                            No hay categorías activas configuradas en Esquemas de comisiones.{' '}
                            {canManageCommissions && (
                              <Link
                                to="/comisiones"
                                onClick={() => setShowModal(false)}
                                style={{ color: '#9333ea', textDecoration: 'underline', fontWeight: 700 }}
                              >
                                Configurar en Comisiones
                              </Link>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', marginBottom: '0.35rem' }}>
                    Precio <span style={{ color: '#ec4899' }}>*</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', border: '1px solid #e4e4e7', borderRadius: '12px', background: '#fafafa', overflow: 'hidden' }}>
                    <span style={{ padding: '0.75rem 0.85rem', background: '#f4f4f5', color: '#71717a', fontSize: '0.85rem', fontWeight: 800, borderRight: '1px solid #e4e4e7' }}>
                      RD$
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="0.00"
                      value={formData.precio}
                      onChange={(e) => setFormData({ ...formData, precio: e.target.value })}
                      style={{
                        width: '100%', padding: '0.75rem', border: 'none', background: 'transparent',
                        fontSize: '0.9rem', fontWeight: 800, color: '#0f172a', outline: 'none'
                      }}
                    />
                  </div>
                  <span style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '0.25rem', display: 'block' }}>
                    Precio base del ítem
                  </span>
                </div>
              </div>

              {/* TIPO DE ÍTEM (RADIO CARDS) */}
              {(() => {
                const isEditingProduct = Boolean(
                  editingService &&
                  (editingService.item_type === 'PRODUCTO' || editingService.tipo_item === 'Producto')
                );
                const currentStockQty = Number(editingService?.current_stock || 0);
                const blockConvertToService = isEditingProduct && currentStockQty !== 0;
                return (
              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', marginBottom: '0.5rem' }}>
                  Tipo de Ítem <span style={{ color: '#ec4899' }}>*</span>
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.85rem' }}>
                  
                  {/* CARD 1: SERVICIO */}
                  <div
                    onClick={() => {
                      if (blockConvertToService) return;
                      setFormData({ ...formData, tipo_item: 'Servicio' });
                    }}
                    title={blockConvertToService ? `Este producto tiene ${currentStockQty} en inventario. Ajusta el stock a 0 para cambiarlo a servicio.` : undefined}
                    style={{
                      border: formData.tipo_item === 'Servicio' ? '2px solid #d946ef' : '1px solid #e4e4e7',
                      background: formData.tipo_item === 'Servicio' ? '#fdf4ff' : (blockConvertToService ? '#f8fafc' : '#ffffff'),
                      borderRadius: '16px', padding: '1rem 0.85rem', textAlign: 'center',
                      cursor: blockConvertToService ? 'not-allowed' : 'pointer',
                      opacity: blockConvertToService ? 0.55 : 1,
                      transition: 'all 0.2s', position: 'relative'
                    }}
                  >
                    <div style={{
                      position: 'absolute', top: '0.75rem', right: '0.75rem',
                      width: '18px', height: '18px', borderRadius: '50%',
                      border: formData.tipo_item === 'Servicio' ? '5px solid #d946ef' : '2px solid #cbd5e1',
                      background: '#ffffff'
                    }}></div>

                    <div style={{
                      width: '42px', height: '42px', borderRadius: '50%',
                      background: '#fbcfe8', color: '#be185d', margin: '0 auto 0.6rem',
                      display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}>
                      <Scissors size={20} />
                    </div>
                    <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#d946ef', marginBottom: '0.2rem' }}>
                      Servicio
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#71717a', lineHeight: '1.25' }}>
                      Mano de obra o procedimiento realizado
                    </div>
                  </div>

                  {/* CARD 2: PRODUCTO */}
                  <div
                    onClick={() => setFormData({ ...formData, tipo_item: 'Producto', categoria: 'Productos' })}
                    style={{
                      border: formData.tipo_item === 'Producto' ? '2px solid #d946ef' : '1px solid #e4e4e7',
                      background: formData.tipo_item === 'Producto' ? '#fdf4ff' : '#ffffff',
                      borderRadius: '16px', padding: '1rem 0.85rem', textAlign: 'center',
                      cursor: 'pointer', transition: 'all 0.2s', position: 'relative'
                    }}
                  >
                    <div style={{
                      position: 'absolute', top: '0.75rem', right: '0.75rem',
                      width: '18px', height: '18px', borderRadius: '50%',
                      border: formData.tipo_item === 'Producto' ? '5px solid #d946ef' : '2px solid #cbd5e1',
                      background: '#ffffff'
                    }}></div>

                    <div style={{
                      width: '42px', height: '42px', borderRadius: '50%',
                      background: '#f3e8ff', color: '#9333ea', margin: '0 auto 0.6rem',
                      display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}>
                      <Package size={20} />
                    </div>
                    <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#9333ea', marginBottom: '0.2rem' }}>
                      Producto
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#71717a', lineHeight: '1.25' }}>
                      Artículo o producto físico para la venta
                    </div>
                  </div>

                </div>
                {blockConvertToService && (
                  <div style={{
                    marginTop: '0.55rem', padding: '0.5rem 0.75rem', borderRadius: '10px',
                    background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e',
                    fontSize: '0.75rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.45rem'
                  }}>
                    <AlertCircle size={14} style={{ flexShrink: 0 }} />
                    <span>Este producto tiene <strong>{currentStockQty}</strong> en inventario. Ajusta su stock a 0 para poder cambiarlo a servicio.</span>
                  </div>
                )}
              </div>
                );
              })()}

              {/* CAMPOS COMERCIALES Y DE INVENTARIO (SOLO PRODUCTO) */}
              {formData.tipo_item === 'Producto' && (
                <div style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '16px',
                  padding: '1rem 1.15rem',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.75rem' }}>
                    Ficha de Producto (Fuente única para Inventario)
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                        SKU
                      </label>
                      <input
                        type="text"
                        placeholder="Ej: SHAMP-001"
                        value={formData.sku}
                        onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                        style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                        Código de Barras
                      </label>
                      <input
                        type="text"
                        placeholder="Ej: 7461234567890"
                        value={formData.barcode}
                        onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                        style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                        Unidad
                      </label>
                      <input
                        type="text"
                        placeholder="Unidad / ml"
                        value={formData.unit_of_measure}
                        onChange={(e) => setFormData({ ...formData, unit_of_measure: e.target.value })}
                        style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                        Costo (RD$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={formData.costo}
                        onChange={(e) => setFormData({ ...formData, costo: e.target.value })}
                        style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                        Stock Mínimo
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={formData.min_stock}
                        onChange={(e) => setFormData({ ...formData, min_stock: e.target.value })}
                        style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                      />
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.track_stock)}
                      onChange={(e) => setFormData({ ...formData, track_stock: e.target.checked })}
                      style={{ width: '16px', height: '16px', accentColor: '#9333ea' }}
                    />
                    Controlar existencias en Inventario
                  </label>
                </div>
              )}

              {/* ITBIS (18%) CARD SECTION */}
              <div style={{
                background: 'linear-gradient(135deg, #fdf4ff 0%, #faf5ff 100%)',
                border: '1px solid #f0abfc', borderRadius: '18px',
                padding: '1.1rem 1.25rem', marginBottom: '1.25rem', position: 'relative', overflow: 'hidden'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.35rem' }}>
                  <div style={{ background: '#c084fc', color: '#ffffff', padding: '4px 7px', borderRadius: '7px', fontSize: '0.75rem', fontWeight: 900 }}>
                    %
                  </div>
                  <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800, color: '#0f172a' }}>
                    ITBIS (18%)
                  </h3>
                </div>

                <p style={{ margin: '0 0 0.85rem', fontSize: '0.78rem', color: '#64748b' }}>
                  Indica si este ítem está sujeto al impuesto ITBIS.
                </p>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={formData.aplica_itbis === 1}
                    onChange={(e) => setFormData({ ...formData, aplica_itbis: e.target.checked ? 1 : 0 })}
                    style={{ width: '18px', height: '18px', accentColor: '#c084fc', cursor: 'pointer' }}
                  />
                  <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#1e293b' }}>
                    Aplicar ITBIS (18%) a este ítem
                  </span>
                </label>
                <span style={{ fontSize: '0.73rem', color: '#64748b', display: 'block', marginLeft: '1.75rem', marginTop: '0.15rem' }}>
                  Este ítem tendrá el impuesto ITBIS del 18% en la facturación.
                </span>
              </div>



              {/* FOOTER ACTION BUTTONS */}
              <div style={{ display: 'flex', gap: '1rem', paddingTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  style={{
                    flex: 1, padding: '0.85rem', borderRadius: '14px',
                    border: '1px solid #e4e4e7', background: '#ffffff',
                    fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', color: '#3f3f46'
                  }}
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    flex: 1.3, padding: '0.85rem', borderRadius: '14px',
                    border: 'none', background: 'linear-gradient(135deg, #a855f7 0%, #d946ef 50%, #ec4899 100%)',
                    color: '#ffffff', fontWeight: 800, fontSize: '0.9rem',
                    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                    boxShadow: '0 4px 15px rgba(217,70,239,0.35)'
                  }}
                >
                  <Save size={18} />
                  <span>{editingService ? 'Guardar Cambios' : 'Guardar Ítem'}</span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* CARGA MASIVA (BULK IMPORT) MODAL */}
      {showBulkModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <div style={{ background: '#ffffff', width: '100%', maxWidth: '750px', borderRadius: '20px', padding: '1.75rem', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', maxHeight: '90vh', overflowY: 'auto' }}>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <FileSpreadsheet size={24} style={{ color: '#0284c7' }} />
                <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: '#0f172a' }}>
                  Carga Masiva de Ítems y Servicios
                </h2>
              </div>
              <button onClick={() => setShowBulkModal(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
                <XCircle size={20} />
              </button>
            </div>

            {activeCommissionCategories.length === 0 && (
              <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '12px', padding: '0.85rem 1rem', marginBottom: '1rem', fontSize: '0.82rem', color: '#92400e', lineHeight: 1.45, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div>
                  <strong>⚠️ Antes de importar, crea al menos una categoría de comisión activa.</strong><br />
                  Actualmente tu empresa no tiene categorías configuradas. Sin una categoría activa (por ejemplo <code>General</code>, <code>Peluquería</code> o <code>Uñas</code>), el sistema rechazará todas las filas al importar.
                </div>
                <Link
                  to="/comisiones"
                  onClick={() => setShowBulkModal(false)}
                  style={{ background: '#d97706', color: '#ffffff', padding: '0.45rem 0.85rem', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 800, textDecoration: 'none', whiteSpace: 'nowrap', alignSelf: 'center' }}
                >
                  Ir a Comisiones →
                </Link>
              </div>
            )}

            <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '12px', padding: '0.875rem 1rem', marginBottom: '1.25rem', fontSize: '0.8rem', color: '#0369a1', lineHeight: 1.45 }}>
              <strong>Flujo recomendado:</strong> <strong>1)</strong> Asegúrate de tener al menos una categoría activa en <em>Comisiones</em> → <strong>2)</strong> Descarga la <strong>Plantilla Visual Excel (.xlsx)</strong> → <strong>3)</strong> Llena tus filas usando los desplegables y sube el archivo.
              <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: '#0c4a6e' }}>
                <strong>Obligatorias:</strong> Nombre, Categoría, Precio Venta · <strong>Opcionales:</strong> Tipo, Aplica ITBIS, Costo, Duración, SKU, Subcategoría
              </div>
              {activeCommissionCategories.length > 0 && (
                <div style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: '#0c4a6e' }}>
                  <strong>Categorías activas:</strong> {activeCommissionCategories.map(c => c.nombre).join(', ')}
                </div>
              )}
            </div>

            {/* ACTION TOOLBAR INSIDE BULK MODAL */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', marginBottom: '1rem' }}>
              <button
                type="button"
                onClick={handleDownloadExcelTemplate}
                disabled={excelBusy}
                style={{ flex: '1.2 1 200px', background: '#059669', border: '1px solid #047857', color: '#ffffff', padding: '0.65rem 1rem', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 800, cursor: excelBusy ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', opacity: excelBusy ? 0.75 : 1 }}
              >
                <Download size={16} />
                <span>{excelBusy ? 'Generando...' : 'Descargar Plantilla Excel (.xlsx)'}</span>
              </button>

              <label style={{ flex: '1 1 180px', background: '#f1f5f9', border: '1px dashed #94a3b8', padding: '0.65rem 1rem', borderRadius: '10px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>
                <Upload size={16} />
                <span>Subir Excel (.xlsx) o CSV</span>
                <input type="file" accept=".xlsx,.xls,.csv,.txt,.json" onChange={handleFileUpload} style={{ display: 'none' }} />
              </label>

              <button
                type="button"
                onClick={handleLoadSampleBulkData}
                style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', color: '#be185d', padding: '0.65rem 0.9rem', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <FileText size={16} />
                <span>Ejemplo rápido</span>
              </button>
            </div>

            {uploadedFileName && (
              <div style={{ marginBottom: '0.85rem', padding: '0.5rem 0.75rem', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #a7f3d0', fontSize: '0.78rem', color: '#065f46', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <span><strong>Archivo cargado:</strong> {uploadedFileName}</span>
                <button
                  type="button"
                  onClick={() => { setUploadedFileName(''); setParsedItems([]); }}
                  style={{ background: 'transparent', border: 'none', color: '#065f46', fontWeight: 800, cursor: 'pointer', fontSize: '0.75rem' }}
                >
                  Quitar
                </button>
              </div>
            )}

            {/* TEXTAREA FOR DIRECT PASTE */}
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 800, color: '#334155', marginBottom: '0.35rem' }}>
                O pega tus datos estructurados aquí:
              </label>
              <textarea
                rows={4}
                placeholder="Nombre, Categoría, Precio, Tipo, Aplica ITBIS&#10;Corte de Dama, Peluquería, 1200, Servicio, No&#10;Shampoo 500ml, Productos, 1450, Producto, Si"
                value={bulkText}
                onChange={(e) => { setUploadedFileName(''); handleParseBulkText(e.target.value); }}
                style={{ width: '100%', padding: '0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', fontFamily: 'monospace', fontSize: '0.85rem', fontWeight: 600 }}
              />
            </div>

            {/* PREVIEW TABLE OF PARSED ITEMS */}
            {parsedItems.length > 0 && (
              <div style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#166534' }}>
                    ✅ {parsedItems.length} Ítems válidos reconocidos para importar:
                  </span>
                </div>

                {(() => {
                  const hasExtra = parsedItems.some(i => (i.costo > 0) || (i.sku) || (i.duracion && i.duracion !== 30));
                  return (
                    <div style={{ maxHeight: '200px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', textAlign: 'left' }}>
                        <thead style={{ background: '#f8fafc', position: 'sticky', top: 0 }}>
                          <tr style={{ color: '#475569', fontWeight: 800 }}>
                            <th style={{ padding: '6px 10px' }}>Nombre</th>
                            <th style={{ padding: '6px 10px' }}>Categoría</th>
                            <th style={{ padding: '6px 10px', textAlign: 'right' }}>Precio</th>
                            <th style={{ padding: '6px 10px', textAlign: 'center' }}>Tipo</th>
                            <th style={{ padding: '6px 10px', textAlign: 'center' }}>ITBIS</th>
                            {hasExtra && <th style={{ padding: '6px 10px', textAlign: 'right' }}>Costo</th>}
                            {hasExtra && <th style={{ padding: '6px 10px', textAlign: 'center' }}>Dur.</th>}
                            {hasExtra && <th style={{ padding: '6px 10px' }}>SKU</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {parsedItems.map((item, idx) => (
                            <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '6px 10px', fontWeight: 700, color: '#0f172a' }}>{item.nombre}</td>
                              <td style={{ padding: '6px 10px', color: '#64748b' }}>{item.categoria}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800 }}>RD$ {item.precio}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'center', color: item.tipo_item === 'Producto' ? '#7e22ce' : '#be185d', fontWeight: 700 }}>{item.tipo_item || 'Servicio'}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'center', color: item.aplica_itbis ? '#0369a1' : '#64748b', fontWeight: 700 }}>{item.aplica_itbis ? 'Sí (18%)' : 'No'}</td>
                              {hasExtra && <td style={{ padding: '6px 10px', textAlign: 'right', color: '#475569' }}>{item.costo ? `RD$ ${item.costo}` : '—'}</td>}
                              {hasExtra && <td style={{ padding: '6px 10px', textAlign: 'center', color: '#475569' }}>{item.duracion ? `${item.duracion}m` : '—'}</td>}
                              {hasExtra && <td style={{ padding: '6px 10px', color: '#64748b', fontFamily: 'monospace' }}>{item.sku || '—'}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            )}

            {bulkResult && (
              <div style={{ marginBottom: '1.25rem', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', padding: '0.85rem 1rem', fontSize: '0.8rem', color: '#991b1b' }}>
                <div style={{ fontWeight: 800, marginBottom: bulkResult.errors?.length ? '0.5rem' : 0 }}>
                  ⚠️ {bulkResult.message}
                </div>
                {bulkResult.errors && bulkResult.errors.length > 0 && (
                  <div style={{ maxHeight: '160px', overflowY: 'auto', background: '#ffffff', border: '1px solid #fee2e2', borderRadius: '8px', padding: '0.5rem 0.75rem' }}>
                    {bulkResult.errors.map((errItem, i) => (
                      <div key={i} style={{ padding: '0.3rem 0', borderBottom: i < bulkResult.errors.length - 1 ? '1px solid #fef2f2' : 'none', lineHeight: 1.35 }}>
                        <strong>Fila {errItem.row}{errItem.nombre ? ` (${errItem.nombre})` : ''}:</strong> {errItem.error}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* MODAL ACTION BUTTONS */}
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => { setShowBulkModal(false); setBulkResult(null); }}
                style={{ flex: 1, padding: '0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer', color: '#475569' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkImport}
                disabled={bulkLoading || parsedItems.length === 0}
                style={{ flex: 1.5, padding: '0.75rem', borderRadius: '10px', border: 'none', background: '#0284c7', color: '#ffffff', fontWeight: 800, cursor: 'pointer' }}
              >
                {bulkLoading ? 'Importando...' : `🚀 Confirmar e Importar ${parsedItems.length} Ítems`}
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

export default ServiceManagement;
