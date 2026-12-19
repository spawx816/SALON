/**
 * Utilidad para exportar reportes de comisiones en Excel (.xlsx)
 * con formato ejecutivo, información del salón/sucursal, KPIs,
 * subtotales por colaborador y fórmulas reales de Excel (=SUM).
 * Carga `exceljs` de forma dinámica para no incrementar el bundle inicial.
 */

const CURRENCY_FMT = '"RD$ "#,##0.00';
const PCT_FMT = '0.0%';

const sanitizeFilePart = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);

const formatDateTime = (raw) => {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return String(raw);
  return `${dt.toLocaleDateString('es-DO')} ${dt.toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' })}`;
};

const formatPeriodLabel = (startDate, endDate) => {
  if (startDate && endDate) return `${startDate} al ${endDate}`;
  if (startDate) return `Desde ${startDate}`;
  if (endDate) return `Hasta ${endDate}`;
  return 'Todo el historial';
};

const thinBorder = (color = 'FFE2E8F0') => ({
  top: { style: 'thin', color: { argb: color } },
  bottom: { style: 'thin', color: { argb: color } },
  left: { style: 'thin', color: { argb: color } },
  right: { style: 'thin', color: { argb: color } },
});

const buildSalonMetaLine = (salonInfo = {}) => {
  const parts = [];
  if (salonInfo.branchName) parts.push(`Sucursal / Localidad: ${salonInfo.branchName}`);
  if (salonInfo.rnc) parts.push(`RNC: ${salonInfo.rnc}`);
  if (salonInfo.phone) parts.push(`Tel: ${salonInfo.phone}`);
  if (salonInfo.address) parts.push(`Dirección: ${salonInfo.address}`);
  return parts.length > 0 ? parts.join('   |   ') : 'Sucursal / Localidad: Todas las localidades';
};

const buildFiltersSummary = (filters = {}) => {
  const parts = [];
  if (filters.selectedLocation) parts.push(`Localidad: ${filters.selectedLocation}`);
  if (filters.selectedEmployeeName) parts.push(`Colaborador: ${filters.selectedEmployeeName}`);
  if (filters.serviceSearch) parts.push(`Servicio: "${filters.serviceSearch}"`);
  return parts.length > 0 ? parts.join(' · ') : 'Ninguno';
};

const resolveSafeBusinessName = (salonInfo = {}) => {
  const raw =
    salonInfo.businessName ||
    salonInfo.legalName ||
    salonInfo.branchName ||
    'SalonPro';
  return String(raw).trim() || 'SalonPro';
};

const applyBannerHeader = (ws, lastColLetter, salonInfo, reportTitle, filters, generatedBy) => {
  const businessName = resolveSafeBusinessName(salonInfo);
  const periodLabel = formatPeriodLabel(filters?.startDate, filters?.endDate);
  const generatedAt = new Date().toLocaleString('es-DO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // Fila 1: Banner oscuro con nombre del salón
  ws.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = ws.getCell('A1');
  titleCell.value = `${businessName.toUpperCase()} — ${reportTitle}`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 34;

  // Fila 2: Información del salón (sucursal, RNC, teléfono, dirección)
  ws.mergeCells(`A2:${lastColLetter}2`);
  const infoCell = ws.getCell('A2');
  infoCell.value = buildSalonMetaLine(salonInfo);
  infoCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFE2E8F0' } };
  infoCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  infoCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  ws.getRow(2).height = 24;

  // Fila 3: Metadatos de emisión y período
  ws.mergeCells(`A3:${lastColLetter}3`);
  const metaCell = ws.getCell('A3');
  const actor = generatedBy ? `   |   Emitido por: ${generatedBy}` : '';
  metaCell.value = `Período: ${periodLabel}   |   Filtros: ${buildFiltersSummary(filters)}   |   Generado: ${generatedAt}${actor}`;
  metaCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF334155' } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  ws.getRow(3).height = 21;

  ws.getRow(4).height = 10;
};

const getStatusColors = (statusRaw) => {
  const s = String(statusRaw || '').toLowerCase();
  if (s.includes('pagad')) return { fg: 'FFDCFCE7', text: 'FF166534' };
  if (s.includes('anul') || s.includes('cancel')) return { fg: 'FFFEE2E2', text: 'FF991B1B' };
  return { fg: 'FFFEF3C7', text: 'FF92400E' };
};

export async function buildCommissionsWorkbook({
  groupedCommissions = [],
  commissions = [],
  metrics = {},
  salonInfo = {},
  filters = {},
  generatedBy = '',
} = {}) {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default || ExcelJSModule;
  const wb = new ExcelJS.Workbook();
  const businessName = resolveSafeBusinessName(salonInfo);
  wb.creator = businessName;
  wb.lastModifiedBy = generatedBy || businessName;
  wb.created = new Date();
  wb.modified = new Date();

  const safeGroups = Array.isArray(groupedCommissions) ? groupedCommissions : [];
  const safeRows = Array.isArray(commissions) ? commissions : [];

  // Recalcular KPIs desde las filas activas exportadas para consistencia total
  let calcTotalBase = 0;
  let calcTotalComision = 0;
  let calcTotalServicios = 0;
  let calcTotalPendiente = 0;
  let calcTotalPagado = 0;

  safeGroups.forEach((g) => {
    const items = Array.isArray(g.items) ? g.items : [];
    items.forEach((c) => {
      const statusStr = String(c.status || '').toLowerCase();
      if (statusStr === 'anulada' || statusStr === 'cancelada') return;
      const commAmt = Number(c.monto_comision || 0);
      calcTotalComision += commAmt;
      calcTotalBase += Number(c.monto_base || 0);
      calcTotalServicios += Number(c.cantidad || 1);
      if (statusStr.includes('pagad')) calcTotalPagado += commAmt;
      else calcTotalPendiente += commAmt;
    });
  });

  const kpiTotalComision = safeGroups.length > 0 ? calcTotalComision : Number(metrics.totalGenerado || 0);
  const kpiTotalServicios = safeGroups.length > 0 ? calcTotalServicios : Number(metrics.count || safeRows.length);

  // =========================================================================
  // HOJA 1: RESUMEN POR COLABORADOR
  // =========================================================================
  const wsSummary = wb.addWorksheet('Resumen por Colaborador', {
    views: [{ state: 'frozen', ySplit: 8 }],
  });

  wsSummary.columns = [
    { key: 'idx', width: 6 },
    { key: 'name', width: 32 },
    { key: 'location', width: 24 },
    { key: 'services', width: 12 },
    { key: 'base', width: 20 },
    { key: 'pct', width: 13 },
    { key: 'pending', width: 18 },
    { key: 'paid', width: 18 },
    { key: 'total', width: 22 },
  ];

  applyBannerHeader(wsSummary, 'I', salonInfo, 'REPORTE DE COMISIONES', filters, generatedBy);

  // Filas 5-6: Tarjetas KPI
  const kpiBlocks = [
    { range: ['A', 'C'], label: 'TOTAL COMISIONES GENERADAS', value: kpiTotalComision, fmt: CURRENCY_FMT, bg: 'FFDCFCE7', labelColor: 'FF166534', valColor: 'FF15803D', border: 'FF86EFAC' },
    { range: ['D', 'E'], label: 'MONTO BASE (SIN ITBIS)', value: calcTotalBase, fmt: CURRENCY_FMT, bg: 'FFF8FAFC', labelColor: 'FF475569', valColor: 'FF0F172A', border: 'FFCBD5E1' },
    { range: ['F', 'G'], label: 'COLABORADORES', value: safeGroups.length, fmt: '#,##0', bg: 'FFFDF2F8', labelColor: 'FF9D174D', valColor: 'FFBE185D', border: 'FFFBCFE8' },
    { range: ['H', 'I'], label: 'SERVICIOS FACTURADOS', value: kpiTotalServicios, fmt: '#,##0', bg: 'FFEFF6FF', labelColor: 'FF1E40AF', valColor: 'FF1D4ED8', border: 'FFBFDBFE' },
  ];
  wsSummary.getRow(5).height = 17;
  wsSummary.getRow(6).height = 28;
  kpiBlocks.forEach((b) => {
    const [startCol, endCol] = b.range;
    wsSummary.mergeCells(`${startCol}5:${endCol}5`);
    wsSummary.mergeCells(`${startCol}6:${endCol}6`);
    const lCell = wsSummary.getCell(`${startCol}5`);
    lCell.value = b.label;
    lCell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: b.labelColor } };
    lCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: b.bg } };
    lCell.alignment = { vertical: 'bottom', horizontal: 'center' };

    const vCell = wsSummary.getCell(`${startCol}6`);
    vCell.value = b.value;
    vCell.numFmt = b.fmt;
    vCell.font = { name: 'Calibri', size: 13.5, bold: true, color: { argb: b.valColor } };
    vCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: b.bg } };
    vCell.alignment = { vertical: 'middle', horizontal: 'center' };

    const startIdx = wsSummary.getColumn(startCol).number;
    const endIdx = wsSummary.getColumn(endCol).number;
    for (let c = startIdx; c <= endIdx; c++) {
      wsSummary.getRow(5).getCell(c).border = {
        top: { style: 'thin', color: { argb: b.border } },
        left: c === startIdx ? { style: 'thin', color: { argb: b.border } } : undefined,
        right: c === endIdx ? { style: 'thin', color: { argb: b.border } } : undefined,
      };
      wsSummary.getRow(6).getCell(c).border = {
        bottom: { style: 'medium', color: { argb: b.border } },
        left: c === startIdx ? { style: 'thin', color: { argb: b.border } } : undefined,
        right: c === endIdx ? { style: 'thin', color: { argb: b.border } } : undefined,
      };
    }
  });
  wsSummary.getRow(7).height = 10;

  // Fila 8: Encabezado tabla resumen
  const summaryHeaders = [
    '#',
    'Colaborador',
    'Localidad / Sucursal',
    'Servicios',
    'Monto Base (RD$)',
    '% Efectivo',
    'Pendiente (RD$)',
    'Pagado (RD$)',
    'Total Comisión (RD$)',
  ];
  const sHeaderRow = wsSummary.getRow(8);
  sHeaderRow.height = 28;
  summaryHeaders.forEach((h, i) => {
    const cell = sHeaderRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFBE185D' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: i === 1 || i === 2 ? 'left' : i === 0 || i === 3 || i === 5 ? 'center' : 'right',
      wrapText: true,
    };
    cell.border = thinBorder('FF9D174D');
  });

  const dataStartRow = 9;
  safeGroups.forEach((g, idx) => {
    const rNum = dataStartRow + idx;
    const row = wsSummary.getRow(rNum);
    row.height = 22;
    const items = Array.isArray(g.items) ? g.items : [];
    let gPending = 0;
    let gPaid = 0;
    let gBase = 0;
    let gTotal = 0;
    let gQty = 0;

    items.forEach((c) => {
      const st = String(c.status || '').toLowerCase();
      if (st === 'anulada' || st === 'cancelada') return;
      const amt = Number(c.monto_comision || 0);
      gTotal += amt;
      gBase += Number(c.monto_base || 0);
      gQty += Number(c.cantidad || 1);
      if (st.includes('pagad')) gPaid += amt;
      else gPending += amt;
    });

    const zebra = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    const values = [
      idx + 1,
      g.name || 'Colaborador',
      g.location || salonInfo.branchName || 'Todas las localidades',
      gQty,
      gBase,
      gBase > 0 ? gTotal / gBase : 0,
      gPending,
      gPaid,
      gTotal,
    ];

    values.forEach((val, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = val;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebra } };
      cell.border = thinBorder('FFE2E8F0');
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: cIdx === 1 || cIdx === 8,
        color: { argb: cIdx === 8 ? 'FF15803D' : cIdx === 6 && gPending > 0 ? 'FF92400E' : 'FF1E293B' },
      };

      if (cIdx === 0 || cIdx === 3) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.numFmt = '#,##0';
      } else if (cIdx === 1 || cIdx === 2) {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      } else if (cIdx === 5) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.numFmt = PCT_FMT;
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = CURRENCY_FMT;
      }
    });
  });

  const dataEndRow = dataStartRow + safeGroups.length - 1;
  const totalRowNum = safeGroups.length > 0 ? dataEndRow + 1 : dataStartRow;
  const totalRow = wsSummary.getRow(totalRowNum);
  totalRow.height = 26;

  wsSummary.mergeCells(`A${totalRowNum}:C${totalRowNum}`);
  totalRow.getCell(1).value = `TOTAL GENERAL (${safeGroups.length} ${safeGroups.length === 1 ? 'colaborador' : 'colaboradores'})`;
  if (safeGroups.length > 0) {
    totalRow.getCell(4).value = { formula: `SUM(D${dataStartRow}:D${dataEndRow})`, result: calcTotalServicios };
    totalRow.getCell(5).value = { formula: `SUM(E${dataStartRow}:E${dataEndRow})`, result: calcTotalBase };
    totalRow.getCell(6).value = { formula: `IF(E${totalRowNum}>0,I${totalRowNum}/E${totalRowNum},0)`, result: calcTotalBase > 0 ? calcTotalComision / calcTotalBase : 0 };
    totalRow.getCell(7).value = { formula: `SUM(G${dataStartRow}:G${dataEndRow})`, result: calcTotalPendiente };
    totalRow.getCell(8).value = { formula: `SUM(H${dataStartRow}:H${dataEndRow})`, result: calcTotalPagado };
    totalRow.getCell(9).value = { formula: `SUM(I${dataStartRow}:I${dataEndRow})`, result: calcTotalComision };
  } else {
    totalRow.getCell(4).value = 0;
    totalRow.getCell(5).value = 0;
    totalRow.getCell(6).value = 0;
    totalRow.getCell(7).value = 0;
    totalRow.getCell(8).value = 0;
    totalRow.getCell(9).value = 0;
  }

  for (let c = 1; c <= 9; c++) {
    const cell = totalRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF166534' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF16A34A' } },
      bottom: { style: 'double', color: { argb: 'FF16A34A' } },
      left: { style: 'thin', color: { argb: 'FF86EFAC' } },
      right: { style: 'thin', color: { argb: 'FF86EFAC' } },
    };
    if (c === 1) cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    else if (c === 4) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.numFmt = '#,##0';
    } else if (c === 6) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.numFmt = PCT_FMT;
    } else if (c >= 5) {
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = CURRENCY_FMT;
    }
  }

  // Bloque de firmas 2 filas debajo del total
  const sigLineRow = totalRowNum + 4;
  const sigLabelRow = sigLineRow + 1;
  wsSummary.mergeCells(`B${sigLineRow}:C${sigLineRow}`);
  wsSummary.mergeCells(`B${sigLabelRow}:C${sigLabelRow}`);
  wsSummary.mergeCells(`G${sigLineRow}:H${sigLineRow}`);
  wsSummary.mergeCells(`G${sigLabelRow}:H${sigLabelRow}`);
  ['B', 'C'].forEach((col) => {
    wsSummary.getCell(`${col}${sigLineRow}`).border = { bottom: { style: 'thin', color: { argb: 'FF475569' } } };
  });
  ['G', 'H'].forEach((col) => {
    wsSummary.getCell(`${col}${sigLineRow}`).border = { bottom: { style: 'thin', color: { argb: 'FF475569' } } };
  });
  const prepLabel = wsSummary.getCell(`B${sigLabelRow}`);
  prepLabel.value = 'Preparado por';
  prepLabel.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF475569' } };
  prepLabel.alignment = { vertical: 'top', horizontal: 'center' };

  const appLabel = wsSummary.getCell(`G${sigLabelRow}`);
  appLabel.value = 'Aprobado por / Gerencia';
  appLabel.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF475569' } };
  appLabel.alignment = { vertical: 'top', horizontal: 'center' };

  wsSummary.autoFilter = 'A8:I8';
  wsSummary.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 1,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
  };

  // =========================================================================
  // HOJA 2: DETALLE DE COMISIONES
  // =========================================================================
  const wsDetail = wb.addWorksheet('Detalle de Comisiones', {
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  wsDetail.columns = [
    { key: 'employee', width: 26 },
    { key: 'ticket', width: 15 },
    { key: 'date', width: 20 },
    { key: 'location', width: 22 },
    { key: 'service', width: 32 },
    { key: 'qty', width: 8 },
    { key: 'base', width: 17 },
    { key: 'rule', width: 13 },
    { key: 'ruleDesc', width: 26 },
    { key: 'commission', width: 18 },
    { key: 'status', width: 14 },
  ];

  applyBannerHeader(wsDetail, 'K', salonInfo, 'DETALLE DE COMISIONES POR SERVICIO', filters, generatedBy);

  const detailHeaders = [
    'Colaborador',
    'Ticket',
    'Fecha y Hora',
    'Localidad / Sucursal',
    'Servicio Realizado',
    'Cant.',
    'Monto Base (RD$)',
    'Regla',
    'Detalle Regla',
    'Comisión Ganada (RD$)',
    'Estado',
  ];
  const dHeaderRow = wsDetail.getRow(5);
  dHeaderRow.height = 28;
  detailHeaders.forEach((h, i) => {
    const cell = dHeaderRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: i === 5 || i === 7 || i === 10 ? 'center' : i === 6 || i === 9 ? 'right' : 'left',
      wrapText: true,
    };
    cell.border = thinBorder('FF334155');
  });

  let cursorRow = 6;
  const subtotalRefs = [];

  safeGroups.forEach((g) => {
    const items = Array.isArray(g.items) ? g.items : [];
    if (items.length === 0) return;

    const groupStart = cursorRow;
    let groupBase = 0;
    let groupComm = 0;
    let groupQty = 0;

    items.forEach((c, idx) => {
      const row = wsDetail.getRow(cursorRow);
      row.height = 20;
      const zebra = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
      const statusText = c.status || 'Pendiente';
      const stColors = getStatusColors(statusText);
      const isAnulada = String(statusText).toLowerCase() === 'anulada' || String(statusText).toLowerCase() === 'cancelada';

      const qty = Number(c.cantidad || 1);
      const base = Number(c.monto_base || 0);
      const comm = Number(c.monto_comision || 0);
      if (!isAnulada) {
        groupQty += qty;
        groupBase += base;
        groupComm += comm;
      }

      const ruleBadge =
        c.tipo_comision === 'Porcentaje'
          ? `${Number(c.comision_valor || 0)}%`
          : `RD$ ${Number(c.comision_valor || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

      const rowVals = [
        g.name || c.employee_name || 'Colaborador',
        c.ticket_number || (c.visit_id ? `TK-${c.visit_id}` : '-'),
        formatDateTime(c.created_at),
        c.localidad || c.emp_localidad || g.location || salonInfo.branchName || '',
        c.service_name || '',
        qty,
        base,
        ruleBadge,
        c.rule_applied_description || '',
        comm,
        statusText,
      ];

      rowVals.forEach((val, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        cell.value = val;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cIdx === 10 ? stColors.fg : zebra } };
        cell.border = thinBorder('FFE2E8F0');
        cell.font = {
          name: 'Calibri',
          size: 9.5,
          bold: cIdx === 1 || cIdx === 9 || cIdx === 10,
          color: { argb: cIdx === 10 ? stColors.text : cIdx === 9 ? 'FF15803D' : 'FF1E293B' },
        };

        if (cIdx === 5) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
          cell.numFmt = '#,##0';
        } else if (cIdx === 6 || cIdx === 9) {
          cell.alignment = { vertical: 'middle', horizontal: 'right' };
          cell.numFmt = CURRENCY_FMT;
        } else if (cIdx === 7 || cIdx === 10) {
          cell.alignment = { vertical: 'middle', horizontal: 'center' };
        } else {
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        }
      });

      cursorRow++;
    });

    const groupEnd = cursorRow - 1;
    const subRow = wsDetail.getRow(cursorRow);
    subRow.height = 22;
    wsDetail.mergeCells(`A${cursorRow}:E${cursorRow}`);
    subRow.getCell(1).value = `SUBTOTAL — ${String(g.name || 'Colaborador').toUpperCase()} (${items.length} ${items.length === 1 ? 'servicio' : 'servicios'})`;
    subRow.getCell(6).value = { formula: `SUM(F${groupStart}:F${groupEnd})`, result: groupQty };
    subRow.getCell(7).value = { formula: `SUM(G${groupStart}:G${groupEnd})`, result: groupBase };
    subRow.getCell(10).value = { formula: `SUM(J${groupStart}:J${groupEnd})`, result: groupComm };

    for (let c = 1; c <= 11; c++) {
      const cell = subRow.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2F8' } };
      cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: c === 10 ? 'FF15803D' : 'FF831843' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFFBCFE8' } },
        bottom: { style: 'medium', color: { argb: 'FFF472B6' } },
        left: { style: 'thin', color: { argb: 'FFFCE7F3' } },
        right: { style: 'thin', color: { argb: 'FFFCE7F3' } },
      };
      if (c === 1) cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      else if (c === 6) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.numFmt = '#,##0';
      } else if (c === 7 || c === 10) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = CURRENCY_FMT;
      }
    }

    subtotalRefs.push(cursorRow);
    cursorRow++;
  });

  // Fila TOTAL GENERAL en hoja de detalle
  const grandRow = wsDetail.getRow(cursorRow);
  grandRow.height = 26;
  wsDetail.mergeCells(`A${cursorRow}:E${cursorRow}`);
  grandRow.getCell(1).value = `TOTAL GENERAL (${businessName.toUpperCase()})`;
  if (subtotalRefs.length > 0) {
    grandRow.getCell(6).value = { formula: subtotalRefs.map((r) => `F${r}`).join('+'), result: calcTotalServicios };
    grandRow.getCell(7).value = { formula: subtotalRefs.map((r) => `G${r}`).join('+'), result: calcTotalBase };
    grandRow.getCell(10).value = { formula: subtotalRefs.map((r) => `J${r}`).join('+'), result: calcTotalComision };
  } else {
    grandRow.getCell(6).value = 0;
    grandRow.getCell(7).value = 0;
    grandRow.getCell(10).value = 0;
  }

  for (let c = 1; c <= 11; c++) {
    const cell = grandRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF166534' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF16A34A' } },
      bottom: { style: 'double', color: { argb: 'FF16A34A' } },
      left: { style: 'thin', color: { argb: 'FF86EFAC' } },
      right: { style: 'thin', color: { argb: 'FF86EFAC' } },
    };
    if (c === 1) cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    else if (c === 6) {
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.numFmt = '#,##0';
    } else if (c === 7 || c === 10) {
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.numFmt = CURRENCY_FMT;
    }
  }

  wsDetail.autoFilter = 'A5:K5';
  wsDetail.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 1,
    margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.25, footer: 0.25 },
  };

  return wb;
}

export async function exportCommissionsToExcel(options = {}) {
  const { salonInfo = {}, filters = {}, singleEmployeeName = '' } = options;
  const wb = await buildCommissionsWorkbook(options);
  const buffer = await wb.xlsx.writeBuffer();

  const today = new Date().toISOString().split('T')[0];
  const parts = ['Comisiones', sanitizeFilePart(resolveSafeBusinessName(salonInfo))];
  if (salonInfo.branchName && !/todas/i.test(salonInfo.branchName)) {
    parts.push(sanitizeFilePart(salonInfo.branchName));
  }
  if (singleEmployeeName) {
    parts.push(sanitizeFilePart(singleEmployeeName));
  }
  if (filters.startDate && filters.endDate) {
    parts.push(`${filters.startDate}_al_${filters.endDate}`);
  } else {
    parts.push(today);
  }
  const filename = `${parts.filter(Boolean).join('_')}.xlsx`;

  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return filename;
}
