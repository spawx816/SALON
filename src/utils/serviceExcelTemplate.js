/**
 * Utilidad para generar y leer plantillas visuales de Excel (.xlsx)
 * para la importación masiva de servicios y productos.
 * Carga `exceljs` de forma dinámica para no incrementar el bundle inicial.
 */

const TEMPLATE_COLUMNS = [
  { key: 'nombre', header: 'Nombre *', width: 34, required: true, desc: 'Nombre exacto del servicio o producto. Si ya existe con el mismo nombre, se actualizará.', example: 'Corte de Dama Profesional', avoid: 'No dejar vacío.' },
  { key: 'categoria', header: 'Categoría *', width: 24, required: true, desc: 'Categoría de comisión activa (usa el menú desplegable).', example: 'Peluquería', avoid: 'No escribir una categoría que no exista en el sistema.' },
  { key: 'precio', header: 'Precio Venta (RD$) *', width: 20, required: true, desc: 'Precio al público en pesos dominicanos (solo números).', example: '1200', avoid: 'No escribir "RD$", "$", letras ni separadores de miles.' },
  { key: 'tipo', header: 'Tipo (Servicio / Producto)', width: 24, required: false, desc: 'Selecciona si es un Servicio o un Producto (por defecto: Servicio).', example: 'Servicio', avoid: 'Usar únicamente las opciones de la lista.' },
  { key: 'aplica_itbis', header: 'Aplica ITBIS (Si / No)', width: 22, required: false, desc: 'Indica si este ítem cobra 18% de ITBIS (por defecto: No).', example: 'No', avoid: 'Usar únicamente Si o No.' },
  { key: 'costo', header: 'Costo (RD$)', width: 16, required: false, desc: 'Costo interno del producto o insumo (opcional, solo números).', example: '650', avoid: 'No escribir "RD$" ni símbolos.' },
  { key: 'duracion', header: 'Duración (min)', width: 16, required: false, desc: 'Duración estimada en minutos para servicios (opcional, defecto: 30).', example: '45', avoid: 'No escribir "min" ni texto, solo número entero.' },
  { key: 'sku', header: 'SKU / Código', width: 18, required: false, desc: 'Código interno único o código de barras (opcional).', example: 'SHAMP-500ML', avoid: 'No repetir el mismo SKU en dos filas.' },
  { key: 'subcategoria', header: 'Subcategoría', width: 20, required: false, desc: 'Agrupación secundaria opcional (por defecto: General).', example: 'Cabello', avoid: 'Sin restricciones especiales.' },
];

const parseItbisFlag = (val) => {
  const normalized = String(val ?? '').trim().toLowerCase();
  return normalized === '1' || normalized === 'si' || normalized === 'sí' || normalized === 'true' || normalized === 's' ? 1 : 0;
};

export function parseFlexiblePrice(val, fallback = 0) {
  let raw = val;
  if (raw !== null && raw !== undefined && typeof raw === 'object') {
    if (typeof raw.result === 'number' || typeof raw.result === 'string') {
      raw = raw.result;
    } else if (Array.isArray(raw.richText)) {
      raw = raw.richText.map((t) => t.text || '').join('');
    } else if (raw.text !== undefined) {
      raw = raw.text;
    } else {
      return fallback;
    }
  }

  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : fallback;
  }

  let cleaned = String(raw ?? '')
    .replace(/RD\$|US\$|DOP|\$|€/gi, '')
    .replace(/[\s\u00A0]+/g, '')
    .trim();

  if (!cleaned) return fallback;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const commaCount = (cleaned.match(/,/g) || []).length;
    if (commaCount > 1 || /^-?\d{1,3}(,\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(cleaned) || /^-?[1-9]\d{0,2}\.\d{3}$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

export function splitDelimitedRow(line) {
  const str = String(line ?? '');
  let delimiter = ',';
  if (str.includes('\t')) delimiter = '\t';
  else if (str.includes(';')) delimiter = ';';

  const cols = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') {
      if (inQuotes && str[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());

  return { cols, delimiter };
}

export function mergeUnquotedThousandsAt(cols, priceColIndex) {
  if (!Array.isArray(cols) || priceColIndex < 0 || priceColIndex >= cols.length - 1) {
    return cols;
  }
  const result = [...cols];
  if (!/^\d{1,3}$/.test(result[priceColIndex])) return result;

  while (
    priceColIndex + 1 < result.length &&
    /^\d{3}(\.\d{1,2})?$/.test(result[priceColIndex + 1])
  ) {
    const nextPart = result[priceColIndex + 1];
    result[priceColIndex] = `${result[priceColIndex]}${nextPart}`;
    result.splice(priceColIndex + 1, 1);
    if (nextPart.includes('.')) break;
  }
  return result;
}

const parseNumeric = (val, fallback = 0) => parseFlexiblePrice(val, fallback);

const extractCellText = (cellValue) => {
  if (cellValue === null || cellValue === undefined) return '';
  if (typeof cellValue === 'object') {
    if (cellValue.result !== undefined && cellValue.result !== null) return String(cellValue.result).trim();
    if (Array.isArray(cellValue.richText)) return cellValue.richText.map((t) => t.text || '').join('').trim();
    if (cellValue.text !== undefined) return String(cellValue.text).trim();
  }
  return String(cellValue).trim();
};

export async function buildServicesWorkbook(activeCommissionCategories = []) {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default || ExcelJSModule;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Etereas SaaS';
  wb.created = new Date();

  const categoryNames = (Array.isArray(activeCommissionCategories) ? activeCommissionCategories : [])
    .map((c) => (typeof c === 'string' ? c : c?.nombre))
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  const safeCategories = categoryNames.length > 0 ? categoryNames : ['General'];

  const cat1 = safeCategories[0];
  const cat2 = safeCategories[1] || cat1;
  const cat3 = safeCategories[2] || cat1;

  // --- HOJA 1: CATALOGO (donde el usuario llena los datos) ---
  const ws = wb.addWorksheet('Catalogo', {
    views: [{ state: 'frozen', ySplit: 2 }],
  });

  // Configurar anchos de columnas
  ws.columns = TEMPLATE_COLUMNS.map((c) => ({ key: c.key, width: c.width }));

  // Fila 1: Banner visual de guía rápida
  ws.mergeCells('A1:I1');
  const banner = ws.getCell('A1');
  banner.value = 'PLANTILLA DE IMPORTACIÓN MASIVA · CATÁLOGO DE SERVICIOS Y PRODUCTOS  |  Las columnas con (*) son obligatorias. Consulta la pestaña "Instrucciones" si tienes dudas.';
  banner.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  banner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  banner.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 28;

  // Fila 2: Encabezados con colores por tipo de campo (Obligatorio vs Opcional)
  const headerRow = ws.getRow(2);
  headerRow.height = 30;
  TEMPLATE_COLUMNS.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: col.required ? 'FF1D4ED8' : 'FF475569' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FFFFFFFF' } },
      right: { style: 'thin', color: { argb: 'FFFFFFFF' } },
    };
  });

  // Filas 3-6: Ejemplos visuales listos para editar o reemplazar
  const sampleRows = [
    ['Corte de Dama Profesional', cat1, 1200, 'Servicio', 'No', 0, 45, '', 'Cabello'],
    ['Secado con Estilizado Avanzado', cat1, 750, 'Servicio', 'No', 0, 40, '', 'Cabello'],
    ['Manicura Rusa Spa', cat2, 850, 'Servicio', 'No', 0, 50, '', 'Uñas'],
    ['Shampoo Hidratante 500ml', cat3, 1450, 'Producto', 'Si', 780, 0, 'SHAMP-500ML', 'Reventa'],
  ];

  sampleRows.forEach((vals, rIdx) => {
    const row = ws.getRow(3 + rIdx);
    row.height = 22;
    vals.forEach((val, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = val;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: rIdx % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      if (cIdx === 2 || cIdx === 5) {
        cell.numFmt = '#,##0.00';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (cIdx === 3 || cIdx === 4 || cIdx === 6) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    });
  });

  // Formato limpio y bordes suaves en filas 7-500
  const maxRows = 500;
  for (let r = 7; r <= 60; r++) {
    const row = ws.getRow(r);
    row.height = 20;
    for (let c = 1; c <= TEMPLATE_COLUMNS.length; c++) {
      const cell = row.getCell(c);
      cell.border = {
        top: { style: 'hair', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } },
        left: { style: 'hair', color: { argb: 'FFCBD5E1' } },
        right: { style: 'hair', color: { argb: 'FFCBD5E1' } },
      };
      if (c === 3 || c === 6) cell.numFmt = '#,##0.00';
    }
  }

  // --- HOJA 3: LISTAS (para los menús desplegables de Excel) ---
  const wsLists = wb.addWorksheet('Listas', { state: 'veryHidden' });
  safeCategories.forEach((cat, idx) => {
    wsLists.getCell(`A${idx + 1}`).value = cat;
  });
  wsLists.getCell('B1').value = 'Servicio';
  wsLists.getCell('B2').value = 'Producto';
  wsLists.getCell('C1').value = 'Si';
  wsLists.getCell('C2').value = 'No';

  // Validaciones desplegables en Excel (filas 3 a 500)
  const catFormula = `=Listas!$A$1:$A$${safeCategories.length}`;
  for (let r = 3; r <= maxRows; r++) {
    ws.getCell(`B${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [catFormula],
      showErrorMessage: true,
      errorStyle: 'information',
      errorTitle: 'Categoría sugerida',
      error: 'Selecciona una categoría activa de tu lista de comisiones.',
    };
    ws.getCell(`D${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['=Listas!$B$1:$B$2'],
      showErrorMessage: true,
      errorStyle: 'warning',
      errorTitle: 'Tipo inválido',
      error: 'Selecciona "Servicio" o "Producto".',
    };
    ws.getCell(`E${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['=Listas!$C$1:$C$2'],
      showErrorMessage: true,
      errorStyle: 'warning',
      errorTitle: 'Valor inválido',
      error: 'Selecciona "Si" o "No".',
    };
  }

  ws.autoFilter = 'A2:I2';

  // --- HOJA 2: INSTRUCCIONES ---
  const wsHelp = wb.addWorksheet('Instrucciones');
  wsHelp.columns = [
    { width: 26 },
    { width: 14 },
    { width: 46 },
    { width: 26 },
    { width: 34 },
  ];

  wsHelp.mergeCells('A1:E1');
  const hBanner = wsHelp.getCell('A1');
  hBanner.value = 'GUÍA RÁPIDA DE LLENADO — IMPORTACIÓN MASIVA ETEREAS';
  hBanner.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  hBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  hBanner.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsHelp.getRow(1).height = 30;

  const hCols = ['Columna', '¿Obligatoria?', 'Qué colocar', 'Ejemplo', 'Evitar'];
  const hRow = wsHelp.getRow(3);
  hRow.height = 24;
  hCols.forEach((txt, i) => {
    const cell = hRow.getCell(i + 1);
    cell.value = txt;
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  TEMPLATE_COLUMNS.forEach((col, i) => {
    const r = wsHelp.getRow(4 + i);
    r.height = 28;
    const vals = [col.header, col.required ? 'SÍ' : 'No (opcional)', col.desc, col.example, col.avoid];
    vals.forEach((v, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      cell.value = v;
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: cIdx === 0 || (cIdx === 1 && col.required),
        color: { argb: cIdx === 1 && col.required ? 'FFB91C1C' : 'FF1E293B' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: i % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      cell.alignment = { vertical: 'middle', horizontal: cIdx === 1 ? 'center' : 'left', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  // Nota final + Categorías activas
  const noteRowIdx = 4 + TEMPLATE_COLUMNS.length + 2;
  wsHelp.mergeCells(`A${noteRowIdx}:E${noteRowIdx}`);
  const noteCell = wsHelp.getCell(`A${noteRowIdx}`);
  noteCell.value = `Categorías de comisión activas en tu empresa: ${safeCategories.join(', ')}`;
  noteCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0369A1' } };
  noteCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
  noteCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  wsHelp.getRow(noteRowIdx).height = 28;

  const tipRowIdx = noteRowIdx + 1;
  wsHelp.mergeCells(`A${tipRowIdx}:E${tipRowIdx}`);
  const tipCell = wsHelp.getCell(`A${tipRowIdx}`);
  tipCell.value = 'Consejo: Si un servicio o producto ya existe con el mismo Nombre, al importar se actualizarán sus datos en lugar de duplicarlo.';
  tipCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF334155' } };
  tipCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsHelp.getRow(tipRowIdx).height = 22;

  return wb;
}

export async function downloadServicesExcelTemplate(activeCommissionCategories = []) {
  const wb = await buildServicesWorkbook(activeCommissionCategories);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `plantilla_catalogo_etereas_${new Date().toISOString().split('T')[0]}.xlsx`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const mapHeaderToField = (rawHeader) => {
  const h = String(rawHeader || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\*/g, '')
    .trim();
  if (!h) return null;
  if (h.includes('tipo') || h === 'type') return 'tipo';
  if (h.includes('nombre') || h === 'name') return 'nombre';
  if (h.includes('subcat')) return 'subcategoria';
  if (h.includes('categ')) return 'categoria';
  if (h.includes('precio') || h.includes('price')) return 'precio';
  if (h.includes('itbis') || h.includes('impuesto') || h.includes('tax')) return 'aplica_itbis';
  if (h.includes('costo') || h.includes('cost')) return 'costo';
  if (h.includes('duracion') || h.includes('duration')) return 'duracion';
  if (h.includes('sku') || h.includes('codigo') || h.includes('code')) return 'sku';
  return null;
};

export async function parseServicesExcelFile(arrayBuffer, activeCommissionCategories = []) {
  const ExcelJSModule = await import('exceljs');
  const ExcelJS = ExcelJSModule.default || ExcelJSModule;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);

  const ws = wb.getWorksheet('Catalogo') || wb.worksheets.find((s) => s.state !== 'veryHidden' && s.name !== 'Instrucciones') || wb.worksheets[0];
  if (!ws) return [];

  const defaultCategory =
    (Array.isArray(activeCommissionCategories) && activeCommissionCategories[0]?.nombre) || 'General';

  // Detectar dinámicamente cuál es la fila de encabezados (fila 1, 2 o 3)
  let headerRowNumber = -1;
  let colMap = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const candidateMap = {};
    let hits = 0;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const field = mapHeaderToField(extractCellText(cell.value));
      if (field) {
        candidateMap[colNumber] = field;
        hits++;
      }
    });
    if (hits >= 2 && Object.values(candidateMap).includes('nombre')) {
      headerRowNumber = r;
      colMap = candidateMap;
      break;
    }
  }

  // Fallback posicional si el Excel no trae encabezados reconocibles
  const usePositional = headerRowNumber === -1;
  const startRow = usePositional ? 1 : headerRowNumber + 1;

  const items = [];
  for (let r = startRow; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const record = {};

    if (usePositional) {
      record.nombre = extractCellText(row.getCell(1).value);
      record.categoria = extractCellText(row.getCell(2).value);
      record.precio = row.getCell(3).value;
      record.tipo = extractCellText(row.getCell(4).value);
      record.aplica_itbis = extractCellText(row.getCell(5).value);
      record.costo = row.getCell(6).value;
      record.duracion = row.getCell(7).value;
      record.sku = extractCellText(row.getCell(8).value);
      record.subcategoria = extractCellText(row.getCell(9).value);
    } else {
      for (const [colNumStr, field] of Object.entries(colMap)) {
        const colNum = Number(colNumStr);
        const val = row.getCell(colNum).value;
        record[field] = field === 'precio' || field === 'costo' || field === 'duracion' ? val : extractCellText(val);
      }
    }

    const nombre = String(record.nombre || '').trim();
    if (!nombre) continue;

    const categoria = String(record.categoria || '').trim() || defaultCategory;
    const precio = parseNumeric(record.precio, 0);
    const costo = parseNumeric(record.costo, 0);
    const duracion = Math.max(0, Math.round(parseNumeric(record.duracion, 30))) || 30;
    const rawTipo = String(record.tipo || '').trim().toLowerCase();
    const tipoItem = rawTipo.startsWith('prod') ? 'Producto' : 'Servicio';
    const aplicaItbis = parseItbisFlag(record.aplica_itbis);
    const sku = String(record.sku || '').trim() || undefined;
    const subcategoria = String(record.subcategoria || '').trim() || 'General';

    items.push({
      nombre,
      categoria,
      precio,
      costo,
      duracion,
      sku,
      subcategoria,
      tipo_item: tipoItem,
      item_type: tipoItem === 'Producto' ? 'PRODUCTO' : 'SERVICIO',
      aplica_itbis: aplicaItbis,
      activo: 1,
    });
  }

  return items;
}
