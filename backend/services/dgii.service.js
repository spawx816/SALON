'use strict';

const {
  getTenantDgiiRuntimeCredentials,
  mapEnvironmentToDgiiSdk,
  recordDgiiTransmission,
} = require('./tenant_dgii_config.service');

let dgiiEcfLib = {};
try { dgiiEcfLib = require('dgii-ecf'); } catch (e) { console.warn('dgii-ecf optional require notice in dgii.service:', e.message); }
const { Signature, ECF, convertECF32ToRFCE } = dgiiEcfLib;

function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getDgiiQrSubpath(environment) {
  if (environment === 'prod') return 'eCF';
  if (environment === 'cert') return 'certeCF';
  return 'testeCF';
}

function normalizeIssuer(runtimeCtx = null) {
  const src = runtimeCtx?.issuer || {};
  return {
    rnc_emisor: String(src.rnc_emisor || '').trim(),
    razon_social: String(src.razon_social || src.nombre_comercial || '').trim(),
    nombre_comercial: String(src.nombre_comercial || src.razon_social || '').trim(),
    sucursal_code: String(src.sucursal_code || '01').trim() || '01',
    direccion_emisor: String(src.direccion_emisor || '').trim(),
    municipio: String(src.municipio || '').trim(),
    provincia: String(src.provincia || '').trim(),
    telefono_emisor: String(src.telefono_emisor || '').trim(),
    correo_emisor: String(src.correo_emisor || '').trim(),
  };
}

function computeItemsAndTotalsXml(items) {
  let montoGravadoI1 = 0;
  let montoExento = 0;

  const itemsXml = (items || []).map((item, idx) => {
    const precio = Number(item.precioAplicado ?? item.precio ?? item.price ?? 0);
    const cant = Number(item.cantidad ?? item.qty ?? 1);
    const lineAmount = Number((precio * cant).toFixed(2));
    const hasItbis = Boolean(
      item.aplica_itbis === 1 ||
      item.aplica_itbis === true ||
      String(item.aplica_itbis || '').toLowerCase() === 'si' ||
      String(item.aplica_itbis || '').toLowerCase() === 'sí' ||
      Number(item.tax_rate || 0) > 0 ||
      Number(item.itbis || 0) > 0
    );

    if (hasItbis) {
      montoGravadoI1 = Number((montoGravadoI1 + lineAmount).toFixed(2));
    } else {
      montoExento = Number((montoExento + lineAmount).toFixed(2));
    }

    const indicadorFacturacion = hasItbis ? 1 : 4;
    const isProduct = String(item.item_type || item.tipo_item || '').toUpperCase().includes('PROD');
    const indicadorBienoServicio = isProduct ? 1 : 2;

    return `    <Item>
      <NumeroLinea>${idx + 1}</NumeroLinea>
      <IndicadorFacturacion>${indicadorFacturacion}</IndicadorFacturacion>
      <NombreItem>${escapeXml(item.nombre || item.service_name || item.name || 'Servicio')}</NombreItem>
      <IndicadorBienoServicio>${indicadorBienoServicio}</IndicadorBienoServicio>
      <CantidadItem>${cant.toFixed(2)}</CantidadItem>
      <PrecioUnitarioItem>${precio.toFixed(2)}</PrecioUnitarioItem>
      <MontoItem>${lineAmount.toFixed(2)}</MontoItem>
    </Item>`;
  }).join('\n');

  const totalItbis1 = Number((montoGravadoI1 * 0.18).toFixed(2));
  const montoTotal = Number((montoGravadoI1 + montoExento + totalItbis1).toFixed(2));

  return {
    itemsXml,
    montoGravadoI1,
    montoExento,
    totalItbis1,
    montoTotal,
  };
}

function createDgiiService(pool) {
  function buildAndSignEcfXml(visit, items, runtimeCtx = null) {
    const encf = String(visit.ncf || 'E320000000001').trim();
    const tipoEcf = encf.startsWith('E31') ? '31' : (encf.startsWith('E34') ? '34' : (encf.startsWith('E33') ? '33' : '32'));
    const dateObj = new Date(visit.visited_at || Date.now());
    const pad = (n) => String(n).padStart(2, '0');
    const fechaEmision = `${pad(dateObj.getDate())}-${pad(dateObj.getMonth() + 1)}-${dateObj.getFullYear()}`;
    const fechaHoraFirma = `${fechaEmision} ${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}:${pad(dateObj.getSeconds())}`;
    const issuer = normalizeIssuer(runtimeCtx);
    const fechaVencimientoSecuencia = runtimeCtx?.sequenceExpirationDate || '31-12-2026';

    const { itemsXml, montoGravadoI1, montoExento, totalItbis1, montoTotal } = computeItemsAndTotalsXml(items);
    const finalTotal = Number.isFinite(montoTotal) && montoTotal > 0 ? montoTotal : Number(visit.total || 0);

    const rawXml = `<?xml version="1.0" encoding="utf-8"?>
<ECF>
  <Encabezado>
    <Version>1.0</Version>
    <IdDoc>
      <TipoeCF>${tipoEcf}</TipoeCF>
      <eNCF>${escapeXml(encf)}</eNCF>
      <FechaVencimientoSecuencia>${escapeXml(fechaVencimientoSecuencia)}</FechaVencimientoSecuencia>
      <IndicadorMontoGravado>0</IndicadorMontoGravado>
      <TipoIngresos>01</TipoIngresos>
      <TipoPago>1</TipoPago>
      <FechaEmision>${fechaEmision}</FechaEmision>
    </IdDoc>
    <Emisor>
      <RNCEmisor>${escapeXml(issuer.rnc_emisor)}</RNCEmisor>
      <RazonSocialEmisor>${escapeXml(issuer.razon_social)}</RazonSocialEmisor>
      <NombreComercial>${escapeXml(issuer.nombre_comercial)}</NombreComercial>
      <Sucursal>${escapeXml(issuer.sucursal_code)}</Sucursal>
      <DireccionEmisor>${escapeXml(issuer.direccion_emisor)}</DireccionEmisor>
      ${issuer.municipio ? `<Municipio>${escapeXml(issuer.municipio)}</Municipio>` : ''}
      ${issuer.provincia ? `<Provincia>${escapeXml(issuer.provincia)}</Provincia>` : ''}
      ${issuer.telefono_emisor ? `<TelefonoEmisor>${escapeXml(issuer.telefono_emisor)}</TelefonoEmisor>` : ''}
      ${issuer.correo_emisor ? `<CorreoEmisor>${escapeXml(issuer.correo_emisor)}</CorreoEmisor>` : ''}
      <FechaEmision>${fechaEmision}</FechaEmision>
    </Emisor>
    <Comprador>
      <RNCComprador>${escapeXml(visit.rnc_cliente || '')}</RNCComprador>
      <RazonSocialComprador>${escapeXml(visit.rzn_soc_cliente || visit.client_name || 'CONSUMIDOR FINAL')}</RazonSocialComprador>
    </Comprador>
    <Totales>
      <MontoGravadoTotal>${montoGravadoI1.toFixed(2)}</MontoGravadoTotal>
      <MontoGravadoI1>${montoGravadoI1.toFixed(2)}</MontoGravadoI1>
      <MontoExento>${montoExento.toFixed(2)}</MontoExento>
      ${montoGravadoI1 > 0 ? '<ITBIS1>18</ITBIS1>' : ''}
      <TotalITBIS>${totalItbis1.toFixed(2)}</TotalITBIS>
      <TotalITBIS1>${totalItbis1.toFixed(2)}</TotalITBIS1>
      <MontoTotal>${finalTotal.toFixed(2)}</MontoTotal>
    </Totales>
  </Encabezado>
  <DetallesItems>
${itemsXml}
  </DetallesItems>
  <FechaHoraFirma>${fechaHoraFirma}</FechaHoraFirma>
</ECF>`;

    let signedXml = rawXml;
    if (runtimeCtx?.key && runtimeCtx?.cert && Signature) {
      try {
        const signatureObj = new Signature(runtimeCtx.key, runtimeCtx.cert);
        signedXml = signatureObj.signXml(rawXml, 'ECF');
      } catch (signErr) {
        console.warn(`⚠️ [DGII] Error firmando XML e-CF para tenant ${runtimeCtx.tenantId || 'n/a'}:`, signErr.message);
      }
    }

    return { signedXml, fechaEmision, fechaHoraFirma };
  }

  async function allocateNextDgiiSequence(tipo = 'E34', tenantId = null) {
    if (!tenantId) {
      console.warn('⚠️ [DGII NCF] tenantId es requerido para asignar secuencia e-CF aislada.');
      return null;
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [batches] = await connection.query(
        `SELECT * FROM dgii_ncf_sequences
         WHERE tipo_comprobante = ? AND estado = 'Activo' AND cantidad_usada < cantidad_aprobada AND tenant_id = ?
         ORDER BY id ASC LIMIT 1 FOR UPDATE`,
        [tipo, tenantId]
      );

      if (batches.length === 0) {
        await connection.rollback();
        console.warn(`⚠️ [DGII NCF] No hay secuencias ${tipo} activas con saldo disponible para tenant ${tenantId}.`);
        return null;
      }

      const seq = batches[0];
      const prefix = seq.tipo_comprobante || seq.numero_desde.slice(0, 3);
      const rawSeqStr = seq.numero_desde.slice(prefix.length);
      const startNum = parseInt(rawSeqStr, 10) || 1;
      const currentAssignedNum = startNum + seq.cantidad_usada;
      const encfNumber = prefix + String(currentAssignedNum).padStart(10, '0');

      const newCantidadUsada = seq.cantidad_usada + 1;
      const newSecuenciaActual = currentAssignedNum;
      const newEstado = newCantidadUsada >= seq.cantidad_aprobada ? 'Agotado' : 'Activo';

      await connection.query(
        `UPDATE dgii_ncf_sequences
         SET cantidad_usada = ?, secuencia_actual = ?, estado = ?, updated_at = NOW()
         WHERE id = ? AND tenant_id = ?`,
        [newCantidadUsada, newSecuenciaActual, newEstado, seq.id, tenantId]
      );

      await connection.commit();
      console.log(`✅ [DGII SECUENCIA ATÓMICA]: Asignado ${encfNumber} (${newCantidadUsada}/${seq.cantidad_aprobada}) para tenant ${tenantId}`);
      return encfNumber;
    } catch (err) {
      await connection.rollback();
      console.error('[DGII ALLOCATE SEQUENCE ERROR]:', err);
      return null;
    } finally {
      connection.release();
    }
  }

  function buildAndSignNotaCreditoXml(visit, encfE34, voidReasonText, items, runtimeCtx = null) {
    const dateObj = new Date();
    const origDateObj = new Date(visit.visited_at || Date.now());
    const pad = (n) => String(n).padStart(2, '0');
    const fechaEmision = `${pad(dateObj.getDate())}-${pad(dateObj.getMonth() + 1)}-${dateObj.getFullYear()}`;
    const fechaNCFModificado = `${pad(origDateObj.getDate())}-${pad(origDateObj.getMonth() + 1)}-${origDateObj.getFullYear()}`;
    const fechaHoraFirma = `${fechaEmision} ${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}:${pad(dateObj.getSeconds())}`;
    const issuer = normalizeIssuer(runtimeCtx);
    const fechaVencimientoSecuencia = runtimeCtx?.sequenceExpirationDate || '31-12-2028';

    const { itemsXml, montoGravadoI1, montoExento, totalItbis1, montoTotal } = computeItemsAndTotalsXml(items);
    const finalTotal = Number.isFinite(montoTotal) && montoTotal > 0 ? montoTotal : Number(visit.total || 0);

    const rawXml = `<?xml version="1.0" encoding="utf-8"?>
<ECF>
  <Encabezado>
    <Version>1.0</Version>
    <IdDoc>
      <TipoeCF>34</TipoeCF>
      <eNCF>${escapeXml(encfE34)}</eNCF>
      <FechaVencimientoSecuencia>${escapeXml(fechaVencimientoSecuencia)}</FechaVencimientoSecuencia>
      <IndicadorMontoGravado>0</IndicadorMontoGravado>
      <TipoIngresos>01</TipoIngresos>
      <TipoPago>1</TipoPago>
      <FechaEmision>${fechaEmision}</FechaEmision>
    </IdDoc>
    <Emisor>
      <RNCEmisor>${escapeXml(issuer.rnc_emisor)}</RNCEmisor>
      <RazonSocialEmisor>${escapeXml(issuer.razon_social)}</RazonSocialEmisor>
      <NombreComercial>${escapeXml(issuer.nombre_comercial)}</NombreComercial>
      <DireccionEmisor>${escapeXml(issuer.direccion_emisor)}</DireccionEmisor>
      <FechaEmision>${fechaEmision}</FechaEmision>
    </Emisor>
    <Comprador>
      <RNCComprador>${escapeXml(visit.rnc_cliente || '')}</RNCComprador>
      <RazonSocialComprador>${escapeXml(visit.rzn_soc_cliente || visit.client_name || 'CONSUMIDOR FINAL')}</RazonSocialComprador>
    </Comprador>
    <Totales>
      <MontoGravadoTotal>${montoGravadoI1.toFixed(2)}</MontoGravadoTotal>
      <MontoGravadoI1>${montoGravadoI1.toFixed(2)}</MontoGravadoI1>
      <MontoExento>${montoExento.toFixed(2)}</MontoExento>
      ${montoGravadoI1 > 0 ? '<ITBIS1>18</ITBIS1>' : ''}
      <TotalITBIS>${totalItbis1.toFixed(2)}</TotalITBIS>
      <TotalITBIS1>${totalItbis1.toFixed(2)}</TotalITBIS1>
      <MontoTotal>${finalTotal.toFixed(2)}</MontoTotal>
    </Totales>
  </Encabezado>
  <DetallesItems>
${itemsXml}
  </DetallesItems>
  <InformacionReferencia>
    <NCFModificado>${escapeXml(visit.ncf)}</NCFModificado>
    <FechaNCFModificado>${fechaNCFModificado}</FechaNCFModificado>
    <CodigoModificacion>1</CodigoModificacion>
    <RazonModificacion>${escapeXml(voidReasonText || 'Anulación Total de Factura')}</RazonModificacion>
  </InformacionReferencia>
  <FechaHoraFirma>${fechaHoraFirma}</FechaHoraFirma>
</ECF>`;

    if (runtimeCtx?.key && runtimeCtx?.cert && Signature) {
      try {
        const signatureObj = new Signature(runtimeCtx.key, runtimeCtx.cert);
        const signed = signatureObj.signXml(rawXml, 'ECF');
        return { signedXml: signed, fechaHoraFirma, fechaEmision };
      } catch (e) {
        console.error(`Error signing Nota Credito XML (tenant ${runtimeCtx.tenantId || 'n/a'}):`, e.message);
      }
    }

    return { signedXml: rawXml, fechaHoraFirma, fechaEmision };
  }

  async function transmitInvoiceDirectlyToDgii(visitId, tenantId = null) {
    if (!tenantId) {
      console.warn('[DGII AUTO-TRANSMIT] tenantId es requerido para aislar la emisión e-CF.');
      return null;
    }

    const runtimeCtx = await getTenantDgiiRuntimeCredentials(pool, tenantId);
    if (!runtimeCtx || !ECF) {
      return null;
    }

    const sdkEnv = mapEnvironmentToDgiiSdk(runtimeCtx.environment);
    if (!sdkEnv) {
      return null;
    }

    try {
      const [visitRows] = await pool.query('SELECT * FROM visits WHERE id = ? AND tenant_id = ?', [visitId, tenantId]);
      if (!visitRows || visitRows.length === 0) return null;
      const visit = visitRows[0];
      if (!visit.ncf || !String(visit.ncf).toUpperCase().startsWith('E')) return null;

      let items = [];
      if (visit.items_detail) {
        try {
          items = typeof visit.items_detail === 'string' ? JSON.parse(visit.items_detail) : visit.items_detail;
        } catch (_) {}
      }
      if (!items || items.length === 0) {
        items = [{
          nombre: 'Servicio Profesional',
          precio: Number(visit.total || 0),
          cantidad: 1,
        }];
      }

      const { signedXml, fechaEmision, fechaHoraFirma } = buildAndSignEcfXml(visit, items, runtimeCtx);
      const rncEmisor = runtimeCtx.issuer.rnc_emisor;
      const totalNum = Number(visit.total || 0);
      const encf = String(visit.ncf).trim().toUpperCase();
      const isE32 = encf.startsWith('E32');
      const qrSubpath = getDgiiQrSubpath(runtimeCtx.environment);

      const ecfClient = new ECF({ key: runtimeCtx.key, cert: runtimeCtx.cert }, sdkEnv);
      await ecfClient.authenticate();

      let securityCode = visit.codigo_seguridad_ecf;
      let qrUrl = visit.qr_code_url;
      let trackId = null;
      let dgiiResp = null;

      if (isE32 && totalNum < 250000 && convertECF32ToRFCE) {
        const { xml: rfceRaw, securityCode: code } = convertECF32ToRFCE(signedXml);
        const signature = new Signature(runtimeCtx.key, runtimeCtx.cert);
        const signedRfce = signature.signXml(rfceRaw, 'RFCE');
        securityCode = code || securityCode;

        const rfceFileName = `${rncEmisor}${encf}.xml`;
        dgiiResp = await ecfClient.sendSummary(signedRfce, rfceFileName);
        trackId = dgiiResp?.trackId || null;
        qrUrl = `https://fc.dgii.gov.do/${qrSubpath}/ConsultaTimbreFC?RncEmisor=${rncEmisor}&ENCF=${encf}&MontoTotal=${totalNum.toFixed(2)}&CodigoSeguridad=${securityCode || ''}`;
      } else {
        const fileName = `${rncEmisor}${encf}.xml`;
        dgiiResp = await ecfClient.sendElectronicDocument(signedXml, fileName);
        trackId = dgiiResp?.trackId || null;
        qrUrl = `https://ecf.dgii.gov.do/${qrSubpath}/ConsultaTimbre?RncEmisor=${rncEmisor}&RncComprador=${visit.rnc_cliente || ''}&ENCF=${encf}&MontoTotal=${totalNum.toFixed(2)}&FechaEmision=${fechaEmision}&FechaFirma=${encodeURIComponent(fechaHoraFirma)}&CodigoSeguridad=${securityCode || ''}`;
      }

      await pool.query(
        'UPDATE visits SET codigo_seguridad_ecf = ?, qr_code_url = ? WHERE id = ? AND tenant_id = ?',
        [securityCode, qrUrl, visitId, tenantId]
      );

      await recordDgiiTransmission(pool, {
        tenantId,
        visitId,
        direction: 'outbound',
        encf,
        tipoEcf: encf.slice(1, 3),
        environment: runtimeCtx.environment,
        status: 'sent',
        trackId,
        securityCode,
        qrUrl,
        signedXml,
        dgiiResponse: dgiiResp,
      });

      return { success: true, encf, securityCode, qrUrl, trackId };
    } catch (err) {
      console.warn(`⚠️ [DGII AUTO-TRANSMIT ERROR] (tenant=${tenantId}, visit=${visitId}):`, err.message || err);
      await recordDgiiTransmission(pool, {
        tenantId,
        visitId,
        direction: 'outbound',
        encf: String(visitId),
        environment: runtimeCtx.environment,
        status: 'error',
        errorMessage: err.message || String(err),
      });
      return null;
    }
  }

  async function generateAndTransmitNotaCredito(visit, voidReasonText, userWhoVoided, tenantId = null) {
    if (!visit || !visit.ncf) return null;
    const resolvedTenantId = tenantId || visit.tenant_id || null;
    if (!resolvedTenantId) {
      console.warn('[DGII NOTA CREDITO] tenant_id es requerido para aislar la actualización.');
      return null;
    }

    const runtimeCtx = await getTenantDgiiRuntimeCredentials(pool, resolvedTenantId);
    if (!runtimeCtx) {
      return null;
    }

    try {
      const encfE34 = await allocateNextDgiiSequence('E34', resolvedTenantId);
      if (!encfE34) {
        console.warn(`⚠️ [DGII NOTA CREDITO]: No hay secuencias E34 disponibles para tenant ${resolvedTenantId}.`);
        return null;
      }

      let items = [];
      if (visit.items_detail) {
        try {
          items = typeof visit.items_detail === 'string' ? JSON.parse(visit.items_detail) : visit.items_detail;
        } catch (_) {}
      }
      if (!items || items.length === 0) {
        items = [{
          nombre: 'Anulación de servicio/producto',
          precio: Number(visit.total || 0),
          cantidad: 1,
        }];
      }

      const { signedXml } = buildAndSignNotaCreditoXml(visit, encfE34, voidReasonText, items, runtimeCtx);
      const rncEmisor = runtimeCtx.issuer.rnc_emisor;
      const fileName = `${rncEmisor}${encfE34}.xml`;
      const sdkEnv = mapEnvironmentToDgiiSdk(runtimeCtx.environment);

      let trackId = null;
      let dgiiResp = null;
      if (ECF && sdkEnv) {
        const ecfClient = new ECF({ key: runtimeCtx.key, cert: runtimeCtx.cert }, sdkEnv);
        await ecfClient.authenticate();
        dgiiResp = await ecfClient.sendElectronicDocument(signedXml, fileName);
        trackId = dgiiResp?.trackId || null;
      }

      await pool.query(
        `UPDATE visits SET
           ncf_nota_credito = ?,
           nota_credito_motivo = ?,
           nota_credito_fecha = NOW()
         WHERE id = ? AND tenant_id = ?`,
        [encfE34, voidReasonText, visit.id, resolvedTenantId]
      );

      await recordDgiiTransmission(pool, {
        tenantId: resolvedTenantId,
        visitId: visit.id,
        direction: 'outbound',
        encf: encfE34,
        tipoEcf: '34',
        environment: runtimeCtx.environment,
        status: trackId ? 'sent' : 'pending',
        trackId,
        signedXml,
        dgiiResponse: dgiiResp,
      });

      return encfE34;
    } catch (err) {
      console.error(`❌ [DGII NOTA CREDITO ERROR] (tenant=${resolvedTenantId}):`, err.message || err);
      return null;
    }
  }

  return {
    buildAndSignEcfXml,
    allocateNextDgiiSequence,
    buildAndSignNotaCreditoXml,
    transmitInvoiceDirectlyToDgii,
    generateAndTransmitNotaCredito,
  };
}

module.exports = { createDgiiService };
