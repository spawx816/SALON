const PDFDocument = require('pdfkit');

const DEFAULT_CONTRACT_TEMPLATE = `CONTRATO DE PRÉSTAMO PERSONAL (BORRADOR EDITABLE — PENDIENTE VALIDACIÓN JURÍDICA)

Referencia del préstamo: {{referencia}}
Fecha de emisión: {{fecha_actual}}

ENTRE:
De una parte, {{empresa_nombre}}, sociedad comercial con RNC {{empresa_rnc}}, en lo adelante denominada LA EMPRESA;
y de la otra parte, {{empleado_nombre}}, titular de la cédula de identidad y electoral No. {{empleado_cedula}}, con domicilio en {{empleado_direccion}}, desempeñando el cargo de {{empleado_posicion}} en la sucursal {{sucursal}}, correo electrónico verificado {{correo_empleado}}, en lo adelante denominado EL DEUDOR.

PRIMERO — OBJETO Y MONTO:
EL DEUDOR solicita y acepta recibir en calidad de préstamo personal la suma de RD$ {{monto_solicitado}} (sujeto a aprobación final de LA EMPRESA), a ser desembolsado mediante transferencia bancaria a la cuenta {{cuenta_bancaria_mascara}}.

SEGUNDO — PLAZO, INTERESES Y FORMA DE PAGO:
El préstamo se pacta a un plazo de {{plazo_meses}} mes(es) ({{cantidad_cuotas}} cuotas {{frecuencia_pago}}), con una tasa de interés mensual fija de {{tasa_mensual}}%.
- Capital prestado: RD$ {{monto_solicitado}}
- Interés total pactado: RD$ {{interes_total}}
- Total a pagar: RD$ {{total_pagar}}
- Cuota estimada: RD$ {{cuota_quincenal}} (Capital: RD$ {{capital_cuota}} | Interés: RD$ {{interes_cuota}})

TERCERO — ACTIVACIÓN DEL PRÉSTAMO:
El préstamo únicamente quedará activo y exigible a partir de la confirmación bancaria de la transferencia efectuada por LA EMPRESA tras la autorización final del DEUDOR mediante código OTP independiente.

CUARTO — ABONOS, LICENCIAS Y TERMINACIÓN:
EL DEUDOR podrá realizar abonos extraordinarios o liquidar el saldo total en cualquier momento conforme a la política vigente del programa. En caso de licencia médica o suspensión justificada, el cobro de cuotas podrá suspenderse temporalmente. En caso de terminación de la relación laboral, las sumas pendientes serán exigibles conforme a la legislación laboral dominicana aplicable.

QUINTO — ACEPTACIÓN Y FIRMA ELECTRÓNICA:
EL DEUDOR declara haber leído y comprendido íntegramente el presente documento y acepta sus términos mediante validación de código de seguridad único (OTP) enviado a su correo personal verificado.`;

const DEFAULT_DEDUCTION_AUTH_TEMPLATE = `AUTORIZACIÓN EXPRESA DE DESCUENTO POR NÓMINA (BORRADOR EDITABLE — PENDIENTE VALIDACIÓN JURÍDICA)

Referencia vinculada: {{referencia}}
Fecha de emisión: {{fecha_actual}}

Yo, {{empleado_nombre}}, titular de la cédula de identidad y electoral No. {{empleado_cedula}}, empleado(a) de {{empresa_nombre}} (RNC {{empresa_rnc}}) en el cargo de {{empleado_posicion}}, sucursal {{sucursal}}, por medio de la presente AUTORIZO de manera expresa, libre y voluntaria a {{empresa_nombre}} a descontar de mis ingresos por concepto de salario y/o comisiones en nómina las cuotas correspondientes al préstamo de referencia {{referencia}}:

- Capital del préstamo: RD$ {{monto_solicitado}}
- Interés total: RD$ {{interes_total}}
- Total autorizado: RD$ {{total_pagar}}
- Plazo: {{plazo_meses}} mes(es) / {{cantidad_cuotas}} cuotas {{frecuencia_pago}}
- Cuota periódica: RD$ {{cuota_quincenal}} (Capital: RD$ {{capital_cuota}} | Interés: RD$ {{interes_cuota}})

Esta autorización solo entrará en vigencia una vez confirmada la transferencia bancaria del desembolso a mi cuenta registrada ({{cuenta_bancaria_mascara}}) y permanecerá vigente hasta la liquidación total del saldo pendiente.

En caso de desvinculación laboral, autorizo aplicar el saldo insoluto conforme a los límites y disposiciones legales vigentes en la República Dominicana.

FIRMA ELECTRÓNICA POR CÓDIGO OTP:
Esta autorización es confirmada de forma independiente mediante un código único de un solo uso (OTP) enviado a mi correo personal verificado ({{correo_empleado}}).`;

const DEFAULT_ZERO_BALANCE_TEMPLATE = `CONSTANCIA DE SALDO CERO Y LIQUIDACIÓN DE PRÉSTAMO

Referencia: {{referencia}}
Fecha de emisión: {{fecha_actual}}

{{empresa_nombre}} (RNC {{empresa_rnc}}) certifica que {{empleado_nombre}}, titular de la cédula No. {{empleado_cedula}}, ha liquidado en su totalidad el préstamo personal identificado con la referencia {{referencia}}.

- Capital desembolsado: RD$ {{monto_solicitado}}
- Capital pagado: RD$ {{capital_pagado}}
- Intereses pagados: RD$ {{intereses_pagados}}
- Saldo pendiente actual: RD$ 0.00

Se expide la presente constancia para fines de registro y tranquilidad del colaborador.`;

function fmtMoney(val) {
  return Number(val || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function renderTemplate(templateStr, vars = {}) {
  return String(templateStr || '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) => {
    return vars[key] !== undefined && vars[key] !== null ? String(vars[key]) : '';
  });
}

function buildLoanTemplateVars({ loan = {}, employee = {}, profile = {}, salonName = '', companyName = 'ABATTE PELUQUERIA, SRL', companyRnc = '131917038' }) {
  const installmentCount = Number(loan.installment_count || 1);
  const amount = Number(loan.approved_amount ?? loan.requested_amount ?? 0);
  const totalInterest = Number(loan.total_interest || 0);
  const totalPayable = Number(loan.total_payable || (amount + totalInterest));
  const installmentAmount = Number(loan.installment_amount || (totalPayable / Math.max(1, installmentCount)));
  const capitalCuota = installmentCount > 0 ? amount / installmentCount : 0;
  const interesCuota = installmentCount > 0 ? totalInterest / installmentCount : 0;
  const bankLabel = profile?.bank_name
    ? `${profile.bank_name} •••• ${profile.account_last4 || '****'}`
    : (loan.bank_name ? `${loan.bank_name} •••• ${loan.bank_account_last4 || '****'}` : 'Pendiente de registro bancario');

  const freqMap = {
    quincenal: 'quincenales',
    mensual: 'mensuales'
  };

  return {
    empresa_nombre: companyName,
    empresa_rnc: companyRnc,
    empleado_nombre: employee.nombre || 'Colaborador',
    empleado_cedula: employee.cedula || 'N/A',
    empleado_direccion: employee.direccion || 'Santo Domingo, RD',
    empleado_posicion: employee.posicion || 'Colaborador',
    sucursal: salonName || employee.localidad || 'Principal',
    correo_empleado: profile?.verified_email || employee.email || 'No registrado',
    cuenta_bancaria_mascara: bankLabel,
    referencia: loan.reference || 'PRE-PENDIENTE',
    monto_solicitado: fmtMoney(amount),
    plazo_meses: String(loan.term_months || 0),
    cantidad_cuotas: String(installmentCount),
    frecuencia_pago: freqMap[String(loan.payment_frequency || 'quincenal').toLowerCase()] || 'quincenales',
    tasa_mensual: Number(loan.monthly_interest_rate || 0).toFixed(2),
    interes_total: fmtMoney(totalInterest),
    total_pagar: fmtMoney(totalPayable),
    cuota_quincenal: fmtMoney(installmentAmount),
    capital_cuota: fmtMoney(capitalCuota),
    interes_cuota: fmtMoney(interesCuota),
    capital_pagado: fmtMoney(loan.paid_capital || 0),
    intereses_pagados: fmtMoney(loan.paid_interest || 0),
    fecha_actual: new Date().toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' })
  };
}

function generateDocumentPdfBuffer({ title, subtitle = '', bodyText = '', metadataRows = [], signatureBlock = null, tableRows = null, tableHeaders = null }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'LETTER', margin: 48 });
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header bar
      doc.rect(0, 0, doc.page.width, 72).fill('#0f172a');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(16).text('PRÉSTALE · PLAN BEAUTY RD', 48, 22);
      if (subtitle) {
        doc.fillColor('#93c5fd').font('Helvetica').fontSize(9.5).text(subtitle, 48, 44);
      }

      doc.moveDown(2.6);
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(14).text(title, 48, 92);
      doc.moveTo(48, doc.y + 4).lineTo(doc.page.width - 48, doc.y + 4).strokeColor('#cbd5e1').lineWidth(1).stroke();
      doc.moveDown(1);

      // Metadata grid
      if (Array.isArray(metadataRows) && metadataRows.length > 0) {
        metadataRows.forEach(([label, val]) => {
          doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#475569').text(`${label}: `, 48, doc.y, { continued: true });
          doc.font('Helvetica').fontSize(9.5).fillColor('#0f172a').text(String(val ?? ''));
        });
        doc.moveDown(0.8);
      }

      // Main body text
      if (bodyText) {
        doc.font('Helvetica').fontSize(9.5).fillColor('#1e293b').text(bodyText, 48, doc.y, {
          width: doc.page.width - 96,
          lineGap: 3,
          align: 'left'
        });
        doc.moveDown(1.2);
      }

      // Optional table (e.g., Amortization schedule)
      if (Array.isArray(tableHeaders) && Array.isArray(tableRows) && tableRows.length > 0) {
        const colCount = tableHeaders.length;
        const availWidth = doc.page.width - 96;
        const colW = availWidth / colCount;

        let y = doc.y + 4;
        if (y > doc.page.height - 120) {
          doc.addPage();
          y = 48;
        }
        doc.rect(48, y, availWidth, 20).fill('#1e3a8a');
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
        tableHeaders.forEach((h, i) => {
          doc.text(String(h), 52 + i * colW, y + 6, { width: colW - 8, align: i >= 2 ? 'right' : 'left' });
        });
        y += 22;

        tableRows.forEach((r, idx) => {
          if (y > doc.page.height - 80) {
            doc.addPage();
            y = 48;
          }
          if (idx % 2 === 1) {
            doc.rect(48, y - 2, availWidth, 18).fill('#f1f5f9');
          }
          doc.fillColor('#0f172a').font('Helvetica').fontSize(8.5);
          r.forEach((cell, i) => {
            doc.text(String(cell ?? ''), 52 + i * colW, y + 3, { width: colW - 8, align: i >= 2 ? 'right' : 'left' });
          });
          y += 18;
        });
        doc.y = y + 10;
      }

      // Optional OTP Electronic Signature Seal
      if (signatureBlock) {
        let sy = doc.y + 12;
        if (sy > doc.page.height - 140) {
          doc.addPage();
          sy = 48;
        }
        doc.roundedRect(48, sy, doc.page.width - 96, 92, 6).fillAndStroke('#eff6ff', '#2563eb');
        doc.fillColor('#1e40af').font('Helvetica-Bold').fontSize(10).text('SELLO DE FIRMA ELECTRÓNICA MEDIANTE OTP', 60, sy + 12);
        doc.fillColor('#0f172a').font('Helvetica').fontSize(8.5);
        doc.text(`Firmante: ${signatureBlock.signerName || ''}`, 60, sy + 30);
        doc.text(`Correo verificado: ${signatureBlock.signerEmail || ''}`, 60, sy + 44);
        doc.text(`Fecha y hora: ${signatureBlock.signedAt || new Date().toISOString()}`, 60, sy + 58);
        doc.text(`Evidencia OTP ID: #${signatureBlock.otpChallengeId || ''}  |  SHA-256: ${String(signatureBlock.documentSha256 || '').slice(0, 32)}...`, 60, sy + 72);
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  DEFAULT_CONTRACT_TEMPLATE,
  DEFAULT_DEDUCTION_AUTH_TEMPLATE,
  DEFAULT_ZERO_BALANCE_TEMPLATE,
  renderTemplate,
  buildLoanTemplateVars,
  generateDocumentPdfBuffer
};
