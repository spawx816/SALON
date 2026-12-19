'use strict';

const express = require('express');
const { getTenantDgiiRuntimeCredentials } = require('../services/tenant_dgii_config.service');

let dgiiEcfLib = {};
try { dgiiEcfLib = require('dgii-ecf'); } catch (e) { console.warn('dgii-ecf optional require notice in invoices.routes:', e.message); }
const { getCodeSixDigitfromSignature } = dgiiEcfLib;
let PDFDocument = null;
try { PDFDocument = require('pdfkit'); } catch (e) { console.warn('pdfkit optional require notice in invoices.routes:', e.message); }
let QRCode = null;
try { QRCode = require('qrcode'); } catch (e) { console.warn('qrcode optional require notice in invoices.routes:', e.message); }

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getQrSubpath(environment) {
  if (environment === 'prod') return 'eCF';
  if (environment === 'cert') return 'certeCF';
  return 'testeCF';
}

function createInvoicesRouter(pool, options = {}) {
  const router = express.Router();
  const dgiiService = options?.dgiiService || null;

  async function resolveTenantInvoiceContext(tenantId) {
    const runtimeCtx = await getTenantDgiiRuntimeCredentials(pool, tenantId).catch(() => null);
    if (runtimeCtx) return runtimeCtx;

    let tenant = null;
    try {
      const [rows] = await pool.query(
        'SELECT id, business_name, rnc, address, phone, email FROM tenants WHERE id = ? LIMIT 1',
        [tenantId]
      );
      tenant = rows?.[0] || null;
    } catch (_) {}

    return {
      tenantId: String(tenantId),
      enabled: false,
      environment: 'disabled',
      issuer: {
        rnc_emisor: String(tenant?.rnc || '').replace(/\D/g, ''),
        razon_social: String(tenant?.business_name || 'Mi Empresa'),
        nombre_comercial: String(tenant?.business_name || 'Mi Empresa'),
        sucursal_code: '01',
        direccion_emisor: String(tenant?.address || ''),
        municipio: '',
        provincia: '',
        telefono_emisor: String(tenant?.phone || ''),
        correo_emisor: String(tenant?.email || ''),
      },
      key: null,
      cert: null,
    };
  }

  function buildEcfXmlSafe(visit, items, runtimeCtx) {
    if (dgiiService && typeof dgiiService.buildAndSignEcfXml === 'function') {
      return dgiiService.buildAndSignEcfXml(visit, items, runtimeCtx);
    }
    const dateObj = new Date(visit.visited_at || Date.now());
    const pad = (n) => String(n).padStart(2, '0');
    const fechaEmision = `${pad(dateObj.getDate())}-${pad(dateObj.getMonth() + 1)}-${dateObj.getFullYear()}`;
    const fechaHoraFirma = `${fechaEmision} ${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}:${pad(dateObj.getSeconds())}`;
    return { signedXml: '', fechaEmision, fechaHoraFirma };
  }

  async function generatePaso5InvoicePdf(visit, items, signedXml, fechaEmision, fechaHoraFirma, runtimeCtx = null) {
    const issuer = runtimeCtx?.issuer || {};
    const encf = visit.ncf || 'SIN-NCF';
    const total = Number(visit.total || 0);
    const rncEmisor = issuer.rnc_emisor || '';
    const razonSocialEmisor = issuer.razon_social || issuer.nombre_comercial || 'Empresa';
    const nombreComercial = issuer.nombre_comercial || razonSocialEmisor;
    const direccionEmisor = issuer.direccion_emisor || '';
    const rncComprador = visit.rnc_cliente || '';
    const razonSocialComprador = visit.rzn_soc_cliente || visit.client_name || 'CONSUMIDOR FINAL';

    let montoGravado = 0;
    let montoExento = 0;
    for (const item of items || []) {
      const precio = Number(item.precioAplicado ?? item.precio ?? item.price ?? 0);
      const cant = Number(item.cantidad ?? item.qty ?? 1);
      const lineTotal = precio * cant;
      const hasItbis = Boolean(
        item.aplica_itbis === 1 ||
        item.aplica_itbis === true ||
        Number(item.tax_rate || 0) > 0 ||
        Number(item.itbis || 0) > 0
      );
      if (hasItbis) montoGravado += lineTotal;
      else montoExento += lineTotal;
    }
    const totalItbis = Number((montoGravado * 0.18).toFixed(2));
    const displayTotal = total > 0 ? total : Number((montoGravado + montoExento + totalItbis).toFixed(2));

    let codigoSeguridad = visit.codigo_seguridad_ecf || '';
    if (!codigoSeguridad && signedXml && typeof getCodeSixDigitfromSignature === 'function') {
      try {
        codigoSeguridad = getCodeSixDigitfromSignature(signedXml);
      } catch (_) {}
    }

    const qrSubpath = getQrSubpath(runtimeCtx?.environment);
    const isElectronic = String(encf).toUpperCase().startsWith('E');
    const qrUrl = visit.qr_code_url || (
      isElectronic && rncEmisor
        ? `https://ecf.dgii.gov.do/${qrSubpath}/ConsultaTimbre?RncEmisor=${rncEmisor}&RncComprador=${rncComprador}&ENCF=${encf}&MontoTotal=${displayTotal.toFixed(2)}&FechaEmision=${fechaEmision}&FechaFirma=${encodeURIComponent(fechaHoraFirma)}&CodigoSeguridad=${codigoSeguridad}`
        : null
    );

    let qrBuffer = null;
    if (QRCode && qrUrl) {
      try {
        qrBuffer = await QRCode.toBuffer(qrUrl, { errorCorrectionLevel: 'M', type: 'png', margin: 1, width: 250 });
      } catch (_) {}
    }

    return new Promise((resolve, reject) => {
      if (!PDFDocument) return reject(new Error('PDFDocument no disponible'));
      const doc = new PDFDocument({
        size: 'LETTER',
        margins: { top: 40, bottom: 40, left: 40, right: 40 },
        info: {
          Title: `Factura ${encf}`,
          Author: razonSocialEmisor,
          Subject: isElectronic ? 'Factura Electrónica e-CF' : 'Factura Comercial',
        },
      });

      const buffers = [];
      doc.on('data', (b) => buffers.push(b));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const PRIMARY = '#2B6CB0';
      const TEXT_DARK = '#1E293B';
      const BORDER_COLOR = '#CBD5E1';
      const HEADER_BG = '#E2E8F0';

      doc.fontSize(14).font('Helvetica-Bold').fillColor(PRIMARY).text(nombreComercial, 40, 45);
      doc.fontSize(9).font('Helvetica').fillColor(TEXT_DARK)
        .text(razonSocialEmisor, 40, 62)
        .text(`RNC: ${rncEmisor || 'N/A'}`, 40, 74)
        .text(`Dirección: ${direccionEmisor || 'N/A'}`, 40, 86, { width: 240 })
        .text(`Fecha Emisión: ${fechaEmision}`, 40, 110);

      let headerRightY = 45;
      doc.fontSize(11).font('Helvetica-Bold').fillColor(PRIMARY)
        .text(
          visit.ncf_name
            ? visit.ncf_name.toUpperCase()
            : (isElectronic ? 'FACTURA ELECTRÓNICA (e-CF)' : 'FACTURA COMERCIAL'),
          270,
          headerRightY,
          { width: 300, align: 'right' }
        );
      headerRightY += 17;

      doc.fontSize(10).font('Helvetica-Bold').fillColor(TEXT_DARK)
        .text(`${isElectronic ? 'e-NCF' : 'NCF'}: ${encf}`, 270, headerRightY, { width: 300, align: 'right' });
      headerRightY += 15;

      doc.fontSize(8.5).font('Helvetica').fillColor(TEXT_DARK)
        .text('Tipo de Ingreso: 01 - No Financieros', 270, headerRightY, { width: 300, align: 'right' });

      const boxY = 135;
      doc.rect(40, boxY, 532, 50).fillAndStroke('#F8FAFC', BORDER_COLOR);
      doc.fontSize(9).font('Helvetica-Bold').fillColor(TEXT_DARK).text('DATOS DEL RECEPTOR', 48, boxY + 7);
      doc.fontSize(8.5).font('Helvetica')
        .text(`Razón Social / Nombre: ${razonSocialComprador}`, 48, boxY + 22)
        .text(`RNC / Cédula Receptor: ${rncComprador || 'N/A (Consumidor Final)'}`, 48, boxY + 34);

      const tableTop = 195;
      doc.rect(40, tableTop, 532, 20).fillAndStroke(HEADER_BG, BORDER_COLOR);
      doc.fontSize(8.5).font('Helvetica-Bold').fillColor(TEXT_DARK)
        .text('Línea', 45, tableTop + 5, { width: 30 })
        .text('Descripción del Servicio / Producto', 80, tableTop + 5, { width: 270 })
        .text('Cant.', 355, tableTop + 5, { width: 40, align: 'center' })
        .text('Precio Unit.', 400, tableTop + 5, { width: 80, align: 'right' })
        .text('Monto Total', 485, tableTop + 5, { width: 80, align: 'right' });

      let currentY = tableTop + 20;
      (items || []).forEach((item, idx) => {
        const precio = Number(item.precioAplicado ?? item.precio ?? item.price ?? 0);
        const cant = Number(item.cantidad ?? item.qty ?? 1);
        const itemTotal = precio * cant;

        if (idx % 2 === 1) {
          doc.rect(40, currentY, 532, 18).fill('#F8FAFC');
        }
        doc.rect(40, currentY, 532, 18).stroke(BORDER_COLOR);

        doc.fontSize(8).font('Helvetica').fillColor(TEXT_DARK)
          .text(String(idx + 1), 45, currentY + 4, { width: 30 })
          .text(item.nombre || item.service_name || item.name || 'Servicio Facturado', 80, currentY + 4, { width: 270 })
          .text(cant.toFixed(2), 355, currentY + 4, { width: 40, align: 'center' })
          .text(`RD$ ${precio.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 400, currentY + 4, { width: 80, align: 'right' })
          .text(`RD$ ${itemTotal.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 485, currentY + 4, { width: 80, align: 'right' });

        currentY += 18;
      });

      const totalsY = currentY + 12;
      doc.rect(340, totalsY, 232, 64).fillAndStroke('#F8FAFC', BORDER_COLOR);
      doc.fontSize(9).font('Helvetica').fillColor(TEXT_DARK)
        .text('Monto Gravado (18%):', 350, totalsY + 7)
        .text(`RD$ ${montoGravado.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 450, totalsY + 7, { width: 112, align: 'right' })
        .text('Monto Exento:', 350, totalsY + 21)
        .text(`RD$ ${montoExento.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 450, totalsY + 21, { width: 112, align: 'right' })
        .text('Total ITBIS (18%):', 350, totalsY + 35)
        .text(`RD$ ${totalItbis.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 450, totalsY + 35, { width: 112, align: 'right' });

      doc.fontSize(10).font('Helvetica-Bold').fillColor(PRIMARY)
        .text('TOTAL FACTURADO:', 350, totalsY + 49)
        .text(`RD$ ${displayTotal.toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 450, totalsY + 49, { width: 112, align: 'right' });

      const footerY = totalsY + 78;
      if (qrBuffer) {
        doc.image(qrBuffer, 40, footerY, { width: 85, height: 85 });
      }

      if (isElectronic) {
        doc.fontSize(7.5).font('Helvetica').fillColor(TEXT_DARK)
          .text(`Código de Seguridad: ${codigoSeguridad || 'N/A'}`, 135, footerY + 10)
          .text(`Fecha y Hora de Firma Digital: ${fechaHoraFirma}`, 135, footerY + 22)
          .text(`TrackID DGII: ${visit.dgii_track_id || 'Pendiente / Registrado'}`, 135, footerY + 34)
          .text('Documento Electrónico Tributario regulado por la DGII - República Dominicana.', 135, footerY + 46, { width: 350 });
      } else {
        doc.fontSize(7.5).font('Helvetica').fillColor(TEXT_DARK)
          .text(`Comprobante: ${encf}`, 40, footerY + 10)
          .text(`Emitido por ${razonSocialEmisor}.`, 40, footerY + 22);
      }

      doc.end();
    });
  }

  function parseVisitItems(visit) {
    let items = [];
    try {
      items = typeof visit.items_detail === 'string' ? JSON.parse(visit.items_detail) : (visit.items_detail || []);
    } catch (_) {}
    if (!items.length && visit.servicios) {
      try {
        const srvs = typeof visit.servicios === 'string' && visit.servicios.startsWith('[')
          ? JSON.parse(visit.servicios)
          : (Array.isArray(visit.servicios) ? visit.servicios : [visit.servicios]);
        items = srvs.map((s) => ({ nombre: s, precioAplicado: visit.total, cantidad: 1 }));
      } catch (_) {}
    }
    return items;
  }

  // === LIST INVOICES (SCOPED BY TENANT) ===
  router.get('/', async (req, res) => {
    try {
      const tenantId = req.tenantId;
      if (!tenantId) {
        return res.status(403).json({ error: 'Contexto de empresa requerido.' });
      }
      const [rows] = await pool.query(
        'SELECT * FROM visits WHERE tenant_id = ? AND ncf IS NOT NULL ORDER BY visited_at DESC LIMIT 100',
        [tenantId]
      );
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === DOWNLOAD PDF ===
  router.get('/:id/download-pdf', async (req, res) => {
    try {
      const tenantId = req.tenantId;
      const { id } = req.params;
      const [visits] = await pool.query('SELECT * FROM visits WHERE id = ? AND tenant_id = ?', [id, tenantId]);
      if (!visits.length) return res.status(404).json({ error: 'Factura no encontrada' });
      const visit = visits[0];
      const items = parseVisitItems(visit);
      const runtimeCtx = await resolveTenantInvoiceContext(tenantId);
      const { signedXml, fechaEmision, fechaHoraFirma } = buildEcfXmlSafe(visit, items, runtimeCtx);
      const pdfBuffer = await generatePaso5InvoicePdf(visit, items, signedXml, fechaEmision, fechaHoraFirma, runtimeCtx);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="Factura_${visit.ncf || visit.id}.pdf"`);
      res.send(pdfBuffer);
    } catch (err) {
      console.error('[INVOICE PDF DOWNLOAD ERROR]:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // === DOWNLOAD SIGNED e-CF XML (MULTI-TENANT) ===
  router.get('/:id/download-ecf-xml', async (req, res) => {
    try {
      const tenantId = req.tenantId;
      const { id } = req.params;
      const [visits] = await pool.query('SELECT * FROM visits WHERE id = ? AND tenant_id = ?', [id, tenantId]);
      if (!visits.length) return res.status(404).json({ error: 'Factura no encontrada' });
      const visit = visits[0];
      const items = parseVisitItems(visit);
      const runtimeCtx = await resolveTenantInvoiceContext(tenantId);
      const { signedXml } = buildEcfXmlSafe(visit, items, runtimeCtx);

      if (!signedXml) {
        return res.status(400).json({ error: 'Esta empresa no tiene facturación electrónica e-CF configurada.' });
      }
      res.setHeader('Content-Type', 'application/xml');
      res.setHeader('Content-Disposition', `attachment; filename="${visit.ncf || 'e-CF'}.xml"`);
      res.send(signedXml);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // === EMAIL INVOICE ENDPOINT (MULTI-TENANT) ===
  router.post('/:id/send-email', async (req, res) => {
    try {
      const tenantId = req.tenantId;
      const { id } = req.params;
      const { recipient_email } = req.body;

      const [visits] = await pool.query('SELECT * FROM visits WHERE id = ? AND tenant_id = ?', [id, tenantId]);
      if (!visits.length) return res.status(404).json({ error: 'Factura no encontrada' });
      const visit = visits[0];

      const targetEmail = recipient_email || visit.client_email || visit.email;
      if (!targetEmail) {
        return res.status(400).json({ error: 'Debe especificar el correo electrónico destinatario.' });
      }

      const items = parseVisitItems(visit);
      const runtimeCtx = await resolveTenantInvoiceContext(tenantId);
      const issuer = runtimeCtx.issuer || {};
      const brandLabel = escapeHtml(issuer.nombre_comercial || issuer.razon_social || 'Factura');
      const rncLabel = issuer.rnc_emisor ? ` • RNC: ${escapeHtml(issuer.rnc_emisor)}` : '';
      const hasEcf = Boolean(visit.ncf && String(visit.ncf).toUpperCase().startsWith('E'));
      const encf = visit.ncf || `TICKET-${visit.id}`;

      const itemsHtml = items.map((i) => `
        <tr>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #1e293b;">${escapeHtml(i.nombre || i.service_name || i.name || 'Servicio')}</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; text-align: center; color: #64748b;">${Number(i.cantidad || i.qty || 1)}</td>
          <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; text-align: right; font-weight: 700; color: #0f172a;">RD$ ${Number(i.precioAplicado ?? i.precio ?? i.price ?? 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</td>
        </tr>
      `).join('');

      const { signedXml, fechaEmision, fechaHoraFirma } = buildEcfXmlSafe(visit, items, runtimeCtx);
      const pdfBuffer = await generatePaso5InvoicePdf(visit, items, signedXml, fechaEmision, fechaHoraFirma, runtimeCtx);

      const emailHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
          <div style="background: #0f172a; padding: 24px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 22px; letter-spacing: 1px; color: #ffffff;">${brandLabel}</h1>
            <p style="margin: 4px 0 0; font-size: 12px; color: #cbd5e1; text-transform: uppercase;">
              ${hasEcf ? escapeHtml(visit.ncf_name || 'COMPROBANTE FISCAL ELECTRÓNICO (e-CF)') : escapeHtml(visit.ncf_name || 'Comprobante de Facturación')}
            </p>
          </div>
          <div style="padding: 24px;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 16px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 12px;">
              <div>
                <p style="margin: 0; font-size: 12px; color: #64748b;">Factura / Ticket #</p>
                <h3 style="margin: 2px 0 0; font-size: 16px; color: #0f172a;">${escapeHtml(visit.ticket_number || `SD-${visit.id}`)}</h3>
                ${visit.ncf ? `
                  <div style="margin-top: 6px; padding: 4px 8px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 6px;">
                    <p style="margin: 0; font-size: 10px; color: #1e40af; font-weight: 700; text-transform: uppercase;">${hasEcf ? 'e-NCF DGII' : 'NCF'}</p>
                    <p style="margin: 2px 0 0; font-size: 14px; font-weight: 900; color: #1d4ed8; letter-spacing: 0.5px;">${escapeHtml(visit.ncf)}</p>
                  </div>
                ` : ''}
              </div>
              <div style="text-align: right;">
                <p style="margin: 0; font-size: 12px; color: #64748b;">Fecha de emisión</p>
                <p style="margin: 2px 0 0; font-size: 13px; font-weight: 700; color: #0f172a;">${escapeHtml(fechaEmision)}</p>
              </div>
            </div>

            <div style="background: #f8fafc; padding: 12px 16px; border-radius: 10px; margin-bottom: 20px; border: 1px solid #e2e8f0;">
              <p style="margin: 0; font-size: 13px; color: #0f172a;"><strong>Cliente:</strong> ${escapeHtml(visit.rzn_soc_cliente || visit.client_name || 'Cliente General')}</p>
              ${visit.rnc_cliente ? `<p style="margin: 3px 0 0; font-size: 12px; color: #0f172a;"><strong>RNC / Cédula Receptor:</strong> ${escapeHtml(visit.rnc_cliente)}</p>` : ''}
              <p style="margin: 4px 0 0; font-size: 12px; color: #64748b;"><strong>Método de pago:</strong> ${escapeHtml(visit.metodo_pago || 'Efectivo')}</p>
            </div>

            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
              <thead>
                <tr style="background: #E2E8F0; text-align: left;">
                  <th style="padding: 8px 12px; font-size: 11px; text-transform: uppercase; color: #2D3748;">Descripción</th>
                  <th style="padding: 8px 12px; font-size: 11px; text-transform: uppercase; color: #2D3748; text-align: center;">Cant.</th>
                  <th style="padding: 8px 12px; font-size: 11px; text-transform: uppercase; color: #2D3748; text-align: right;">Total</th>
                </tr>
              </thead>
              <tbody>${itemsHtml}</tbody>
            </table>

            <div style="text-align: right; border-top: 2px solid #0f172a; padding-top: 12px;">
              <p style="margin: 0; font-size: 18px; font-weight: 900; color: #0f172a;">Total Facturado: RD$ ${Number(visit.total || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</p>
            </div>

            <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #f1f5f9; text-align: center; font-size: 11px; color: #94a3b8;">
              <p style="margin: 0;">${escapeHtml(issuer.razon_social || issuer.nombre_comercial || '')}${rncLabel}</p>
            </div>
          </div>
        </div>
      `;

      const attachments = [
        {
          filename: `Factura_${encf}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ];
      if (hasEcf && signedXml) {
        attachments.push({
          filename: `${encf}.xml`,
          content: signedXml,
          contentType: 'application/xml',
        });
      }

      const { resolveTransporterForTenant } = require('../services/platform_email.service');
      const { transporter, fromAddress } = await resolveTransporterForTenant(pool, tenantId, issuer.nombre_comercial || 'Etereas');
      if (!transporter) {
        return res.status(503).json({ error: 'No hay transporte SMTP configurado (ni por empresa ni global).' });
      }

      await transporter.sendMail({
        from: fromAddress,
        to: targetEmail,
        subject: `${hasEcf ? 'Factura Electrónica e-CF' : 'Factura'} (${encf}) - ${issuer.nombre_comercial || 'Etereas'}`,
        html: emailHtml,
        attachments,
      });

      res.json({ success: true, message: `Factura enviada exitosamente a ${targetEmail}` });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return { router, buildAndSignEcfXml: buildEcfXmlSafe, generatePaso5InvoicePdf };
}

module.exports = { createInvoicesRouter };
