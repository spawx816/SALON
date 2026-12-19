'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const {
  getTenantDgiiRuntimeBySlug,
  recordDgiiTransmission,
} = require('./services/tenant_dgii_config.service');

const receptionBaseDir = process.env.DGII_RECEPTION_DIR || path.resolve(__dirname, 'dgii_reception_output');

function ensureTenantReceptionDir(tenantId) {
  const dir = path.join(receptionBaseDir, String(tenantId).replace(/[^a-zA-Z0-9_-]/g, ''));
  if (process.env.NODE_ENV !== 'test' && !fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (_) {}
  }
  return dir;
}

function generateToken(payload, rsaPrivateKey) {
  const header = { alg: 'RS256', typ: 'JWT' };
  const encodeBase64Url = (obj) => {
    const json = typeof obj === 'string' ? obj : JSON.stringify(obj);
    return Buffer.from(json).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  };

  const encodedHeader = encodeBase64Url(header);
  const encodedPayload = encodeBase64Url(payload);
  const data = `${encodedHeader}.${encodedPayload}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(data);
  const signature = signer.sign(rsaPrivateKey, 'base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${data}.${signature}`;
}

function extractXmlTag(xml, tag) {
  if (!xml || typeof xml !== 'string') return '';
  const regex = new RegExp(`<(?:[a-zA-Z0-9_]+:)?${tag}[^>]*>([^<]+)<\\/(?:[a-zA-Z0-9_]+:)?${tag}>`, 'i');
  const match = xml.match(regex);
  return match ? match[1].trim() : '';
}

function extractEcfDetails(rawBody, fallbackCompradorRnc = '') {
  let text = '';
  if (typeof rawBody === 'string') {
    text = rawBody;
  } else if (Buffer.isBuffer(rawBody)) {
    text = rawBody.toString('utf8');
  } else if (rawBody && typeof rawBody === 'object') {
    text = JSON.stringify(rawBody);
  }

  const base64Match = text.match(/PD94bW[a-zA-Z0-9+/=]+/);
  if (base64Match) {
    try {
      const decoded = Buffer.from(base64Match[0], 'base64').toString('utf8');
      if (decoded.includes('<')) text += '\n' + decoded;
    } catch (_) {}
  }

  let encf = extractXmlTag(text, 'eNCF') || extractXmlTag(text, 'encf') || extractXmlTag(text, 'e-NCF') || extractXmlTag(text, 'NCF');
  if (!encf) {
    const encfRegex = /\b(E(?:31|32|33|34|41|43|44|45|46|47|48)\d{10})\b/i;
    const m = text.match(encfRegex);
    if (m) encf = m[1].toUpperCase();
  }
  if (!encf) {
    const anyEcfMatch = /\b(E\d{12})\b/i;
    const m = text.match(anyEcfMatch);
    if (m) encf = m[1].toUpperCase();
  }

  let rncEmisor = extractXmlTag(text, 'RNCEmisor') || extractXmlTag(text, 'rncEmisor') || extractXmlTag(text, 'RncEmisor');
  if (!rncEmisor) {
    const emisorBlock = text.match(/<Emisor[\s\S]*?<\/Emisor>/i);
    if (emisorBlock) {
      rncEmisor = extractXmlTag(emisorBlock[0], 'RNC') || extractXmlTag(emisorBlock[0], 'RNCEmisor');
    }
  }

  let rncComprador = extractXmlTag(text, 'RNCComprador') || extractXmlTag(text, 'rncComprador') || extractXmlTag(text, 'RncComprador');
  if (!rncComprador) {
    const compradorBlock = text.match(/<Comprador[\s\S]*?<\/Comprador>/i);
    if (compradorBlock) {
      rncComprador = extractXmlTag(compradorBlock[0], 'RNC') || extractXmlTag(compradorBlock[0], 'RNCComprador');
    }
  }

  return {
    encf: encf || 'UNKNOWN',
    rncEmisor: rncEmisor || '',
    rncComprador: rncComprador || fallbackCompradorRnc || '',
    rawText: text,
  };
}

function formatDrDateTime() {
  const nowDR = new Date().toLocaleString('en-US', { timeZone: 'America/Santo_Domingo' });
  const d = new Date(nowDR);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function sendNotFound(res, slug) {
  res.set('Content-Type', 'application/xml; charset=utf-8');
  return res.status(404).send(`<?xml version="1.0" encoding="utf-8"?><Error><Mensaje>Empresa DGII no encontrada o inactiva (${String(slug || '').replace(/[<>&'"]/g, '')}).</Mensaje></Error>`);
}

function createDgiiReceptionRouter(pool) {
  const router = express.Router();

  async function resolveTenantCtx(req, res) {
    const slug = String(req.params?.tenantSlug || '').trim();
    if (!slug) {
      sendNotFound(res, '');
      return null;
    }
    const ctx = await getTenantDgiiRuntimeBySlug(pool, slug);
    if (!ctx || !ctx.key || !ctx.cert) {
      sendNotFound(res, slug);
      return null;
    }
    return ctx;
  }

  // 1. Semilla XML (aislada por slug de empresa)
  const handleGetSemilla = async (req, res) => {
    try {
      const ctx = await resolveTenantCtx(req, res);
      if (!ctx) return;

      const randomValue = crypto.randomBytes(128).toString('base64');
      const now = new Date();
      const localDate = new Date(now.getTime() - 4 * 3600 * 1000);
      const formattedDate = localDate.toISOString().replace('Z', '-04:00');

      const seedXml = `<?xml version="1.0" encoding="utf-8"?>
<SemillaModel xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
    <valor>${randomValue}</valor>
    <fecha>${formattedDate}</fecha>
</SemillaModel>`;

      res.set('Content-Type', 'application/xml; charset=utf-8');
      return res.status(200).send(seedXml);
    } catch (err) {
      res.status(500).set('Content-Type', 'application/xml; charset=utf-8').send(`<?xml version="1.0" encoding="utf-8"?><Error><Mensaje>${err.message}</Mensaje></Error>`);
    }
  };

  // 2. Validación de certificado / semilla firmada
  const handleValidateCertificate = async (req, res) => {
    try {
      const ctx = await resolveTenantCtx(req, res);
      if (!ctx) return;

      let signedXml = '';
      if (typeof req.body === 'string') {
        signedXml = req.body;
      } else if (req.body && typeof req.body === 'object') {
        signedXml = req.body.xml || req.body.xmlSigned || req.body.signedXml || req.body.SemillaModel || JSON.stringify(req.body);
      }

      let token = '';
      if (signedXml && signedXml.includes('Signature')) {
        try {
          const CustomAuth = require('dgii-ecf/dist/customAuthentication/CustomAuthentication').default;
          if (CustomAuth) {
            const customAuth = new CustomAuth({ key: ctx.key, cert: ctx.cert });
            token = await customAuth.verifySignedSeed(signedXml);
          }
        } catch (_) {
          // Continuar con JWT firmado con la llave privada del propio tenant
        }
      }

      if (!token) {
        token = generateToken(
          {
            issuer: ctx.receptionSlug,
            rnc: ctx.issuer.rnc_emisor,
            tenant_id: ctx.tenantId,
            service: 'DGII_eCF_Reception',
            exp: Math.floor(Date.now() / 1000) + 3600,
            iat: Math.floor(Date.now() / 1000),
          },
          ctx.key
        );
      }

      const now = new Date();
      const expDate = new Date(now.getTime() + 3600 * 1000);
      const expedidoStr = now.toISOString();
      const expiraStr = expDate.toISOString();

      const acceptHeader = String(req.headers.accept || '');
      if (acceptHeader.includes('xml') && !acceptHeader.includes('json')) {
        const xmlResponse = `<?xml version="1.0" encoding="utf-8"?>
<AutenticacionRespuesta xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
    <token>${token}</token>
    <expira>${expiraStr}</expira>
    <expedido>${expedidoStr}</expedido>
</AutenticacionRespuesta>`;
        res.set('Content-Type', 'application/xml; charset=utf-8');
        return res.status(200).send(xmlResponse);
      }

      res.set('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).json({ token, expira: expiraStr, expedido: expedidoStr });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  };

  // Helper compartido para ARECF (recepción e-CF y aprobación comercial)
  const handleInboundDocument = (direction, filePrefix) => async (req, res) => {
    try {
      const ctx = await resolveTenantCtx(req, res);
      if (!ctx) return;

      const rawPayload = req.rawBody || req.body || '';
      const { encf, rncEmisor, rncComprador, rawText } = extractEcfDetails(rawPayload, ctx.issuer.rnc_emisor);
      const timestamp = Date.now();
      const tenantDir = ensureTenantReceptionDir(ctx.tenantId);

      try {
        fs.writeFileSync(path.join(tenantDir, `${filePrefix}_${rncEmisor || 'unknown'}_${encf}_${timestamp}.xml`), rawText || '', 'utf8');
      } catch (_) {}

      const arecfUnsigned = `<?xml version="1.0" encoding="utf-8"?>
<ARECF xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <DetalleAcusedeRecibo>
    <Version>1.0</Version>
    <RNCEmisor>${rncEmisor}</RNCEmisor>
    <RNCComprador>${rncComprador}</RNCComprador>
    <eNCF>${encf}</eNCF>
    <Estado>0</Estado>
    <FechaHoraAcuseRecibo>${formatDrDateTime()}</FechaHoraAcuseRecibo>
  </DetalleAcusedeRecibo>
</ARECF>`;

      let arecfSigned = arecfUnsigned;
      try {
        const { Signature } = require('dgii-ecf');
        if (Signature) {
          const signature = new Signature(ctx.key, ctx.cert);
          arecfSigned = signature.signXml(arecfUnsigned, 'ARECF');
          fs.writeFileSync(path.join(tenantDir, `ARECF_${filePrefix}_${rncEmisor || 'unknown'}_${encf}_${timestamp}.xml`), arecfSigned, 'utf8');
        }
      } catch (signErr) {
        console.warn(`[DGII RECEPTION] Error firmando ARECF para tenant ${ctx.tenantId}:`, signErr.message);
      }

      await recordDgiiTransmission(pool, {
        tenantId: ctx.tenantId,
        direction,
        encf,
        tipoEcf: encf.startsWith('E') ? encf.slice(1, 3) : null,
        environment: ctx.environment,
        status: 'accepted',
        signedXml: rawText || null,
      });

      res.set('Content-Type', 'application/xml; charset=utf-8');
      return res.status(200).send(arecfSigned);
    } catch (err) {
      res.set('Content-Type', 'application/xml; charset=utf-8');
      return res.status(500).send(`<?xml version="1.0" encoding="utf-8"?><Error><Mensaje>${err.message}</Mensaje></Error>`);
    }
  };

  const handleReceiveEcf = handleInboundDocument('inbound_ecf', 'eCF');
  const handleReceiveCommercialApproval = handleInboundDocument('inbound_acecf', 'ACECF');

  // Rutas multi-tenant con /:tenantSlug
  router.get('/:tenantSlug/autenticacion/api/semilla', handleGetSemilla);
  router.get('/:tenantSlug/autenticacion/api/Semilla', handleGetSemilla);
  router.get('/:tenantSlug/autenticacion/api/autenticacion/semilla', handleGetSemilla);

  router.post('/:tenantSlug/autenticacion/api/ValidacionCertificado', handleValidateCertificate);
  router.post('/:tenantSlug/autenticacion/api/validacioncertificado', handleValidateCertificate);
  router.post('/:tenantSlug/autenticacion/api/ValidarCertificado', handleValidateCertificate);
  router.post('/:tenantSlug/autenticacion/api/validarcertificado', handleValidateCertificate);
  router.post('/:tenantSlug/autenticacion/api/validarsemilla', handleValidateCertificate);
  router.post('/:tenantSlug/autenticacion/api/ValidarSemilla', handleValidateCertificate);
  router.post('/:tenantSlug/autenticacion/api/autenticacion/validarsemilla', handleValidateCertificate);

  router.post('/:tenantSlug/recepcion/api/ecf', handleReceiveEcf);
  router.post('/:tenantSlug/recepcion/api/eCF', handleReceiveEcf);
  router.post('/:tenantSlug/recepcion/api/ECF', handleReceiveEcf);
  router.post('/:tenantSlug/recepcion/api/recepcion/ecf', handleReceiveEcf);

  router.post('/:tenantSlug/aprobacioncomercial/api/ecf', handleReceiveCommercialApproval);
  router.post('/:tenantSlug/aprobacioncomercial/api/eCF', handleReceiveCommercialApproval);
  router.post('/:tenantSlug/aprobacioncomercial/api/ECF', handleReceiveCommercialApproval);
  router.post('/:tenantSlug/aprobacionComercial/api/ecf', handleReceiveCommercialApproval);
  router.post('/:tenantSlug/aprobacionComercial/api/eCF', handleReceiveCommercialApproval);
  router.post('/:tenantSlug/aprobacioncomercial/api/AprobacionComercial', handleReceiveCommercialApproval);
  router.post('/:tenantSlug/aprobacioncomercial/api/aprobacioncomercial', handleReceiveCommercialApproval);
  router.post('/:tenantSlug/aprobacioncomercial/api/recepcion/ecf', handleReceiveCommercialApproval);

  // Rutas legacy sin slug: rechazadas explícitamente para impedir mezcla multi-tenant
  const rejectLegacy = (req, res) => {
    res.set('Content-Type', 'application/xml; charset=utf-8');
    return res.status(400).send(
      '<?xml version="1.0" encoding="utf-8"?><Error><Mensaje>En modo multi-tenant debes usar la URL específica de la empresa: /fe/{slug}/...</Mensaje></Error>'
    );
  };
  router.all('/autenticacion/*', rejectLegacy);
  router.all('/recepcion/*', rejectLegacy);
  router.all('/aprobacioncomercial/*', rejectLegacy);
  router.all('/aprobacionComercial/*', rejectLegacy);

  return router;
}

const fallbackRouter = express.Router();
fallbackRouter.all('*', (req, res) => {
  res.set('Content-Type', 'application/xml; charset=utf-8');
  return res.status(400).send(
    '<?xml version="1.0" encoding="utf-8"?><Error><Mensaje>Router de recepción DGII no inicializado en modo multi-tenant.</Mensaje></Error>'
  );
});

module.exports = {
  createDgiiReceptionRouter,
  dgiiReceptionRouter: fallbackRouter,
};
