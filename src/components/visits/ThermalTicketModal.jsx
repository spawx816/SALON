import React, { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { QRCodeSVG } from '../../utils/qrCodeGenerator';
import { useTenantBranding } from '../../context/TenantBrandingContext';

/**
 * Modal de Impresión de Ticket Térmico Homologado POS (80mm / 60mm de cabezal)
 * Soporta branding multi-tenant dinámico con fallback neutral a SalonPro.
 */
export const ThermalTicketModal = ({
  isOpen,
  onClose,
  printableTicketData,
  currentUser = null
}) => {
  const { branding } = useTenantBranding();
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [tenantServices, setTenantServices] = useState([]);
  const [templateReady, setTemplateReady] = useState(false);

  useEffect(() => {
    if (!isOpen || !printableTicketData) {
      setTemplateReady(false);
      return undefined;
    }

    let cancelled = false;
    setTemplateReady(false);
    setActiveTemplate(null);
    setTenantServices([]);

    const branchParam = printableTicketData.branch_id || printableTicketData.salon_id || '';
    const tplFetch = fetch(`/api/print-templates/active?document_type=ticket_venta${branchParam ? `&branch_id=${encodeURIComponent(branchParam)}` : ''}`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    const srvFetch = fetch(`/api/services${branchParam ? `?salon_id=${encodeURIComponent(branchParam)}` : ''}`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    Promise.all([tplFetch, srvFetch])
      .then(([tplData, srvData]) => {
        if (cancelled) return;
        if (tplData?.template) setActiveTemplate(tplData.template);
        const list = Array.isArray(srvData) ? srvData : (Array.isArray(srvData?.services) ? srvData.services : []);
        const names = list
          .filter((s) => s && s.activo !== 0 && s.activo !== false && (s.nombre || s.name))
          .map((s) => String(s.nombre || s.name).trim())
          .filter(Boolean);
        setTenantServices(names);
      })
      .finally(() => {
        if (!cancelled) setTemplateReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, printableTicketData]);

  useEffect(() => {
    if (!isOpen || !printableTicketData || !templateReady) return undefined;
    const timer = setTimeout(() => {
      window.print();
    }, 250);
    return () => clearTimeout(timer);
  }, [isOpen, printableTicketData, templateReady]);

  if (!isOpen || !printableTicketData) return null;

  const ticket = printableTicketData;
  const tplCfg = activeTemplate?.config_json || {};
  const paperWidth = activeTemplate?.paper_width || '80mm';
  const printSafeWidth = paperWidth === '58mm' ? '46mm' : '60mm';
  const SIZE_MAP = {
    sm: { fontSize: '9px', heading: '11px' },
    md: { fontSize: '9.5px', heading: '13px' },
    lg: { fontSize: '10.5px', heading: '16px' },
    xl: { fontSize: '11.5px', heading: '18px' },
  };
  const DEFAULT_BLOCK_ORDER = [
    { id: 'logo', visible: true, align: 'center', size: 'md' },
    { id: 'business_name', visible: true, align: 'center', size: 'lg' },
    { id: 'datetime', visible: true, align: 'left', size: 'sm' },
    { id: 'customer', visible: true, align: 'left', size: 'sm' },
    { id: 'items_table', visible: true, align: 'left', size: 'sm' },
    { id: 'totals', visible: true, align: 'right', size: 'md' },
    { id: 'qr', visible: true, align: 'center', size: 'sm' },
    { id: 'footer', visible: true, align: 'center', size: 'sm' },
  ];
  const configuredBlocks = Array.isArray(tplCfg.blocks) && tplCfg.blocks.length > 0
    ? tplCfg.blocks
    : DEFAULT_BLOCK_ORDER;
  const customChecklist = Array.isArray(tplCfg.checklist_items) && tplCfg.checklist_items.length > 0
    ? tplCfg.checklist_items.map((it) => it.name)
    : null;
  const isCartItemsMode = tplCfg.checklist_mode === 'cart_items' && !ticket.isHandwrittenWorksheet;
  const checklistStyle = ticket.isHandwrittenWorksheet
    ? 'checkbox_only'
    : (tplCfg.checklist_style || 'price_line');
  const showTotalBox = ticket.isHandwrittenWorksheet
    ? false
    : (tplCfg.show_total_box !== false);
  const showLogoFlag = tplCfg.show_logo !== false;
  const titleText = tplCfg.title_text || '';
  const staffLabel = tplCfg.staff_label || 'ATENDIDO POR:';
  const subtitleText = tplCfg.subtitle_text || '';
  const customQrUrl = tplCfg.qr_url || '';
  const showBenefitsBox = tplCfg.show_benefits_box === true;
  const showQrMenu = tplCfg.show_qr_menu === true || Boolean(ticket.ncf || ticket.qrUrl);

  const businessName =
    ticket.business_name ||
    ticket.salon_name ||
    branding?.business_name ||
    'SalonPro';

  const logoUrl = tplCfg.logo_url || ticket.logo_url || branding?.logo_url;
  const receiptHeader =
    ticket.receipt_header || branding?.receipt_header || '';
  const receiptFooter =
    tplCfg.footer_text ||
    ticket.receipt_footer ||
    branding?.receipt_footer ||
    '¡Gracias por preferirnos! ♡';

  const rncEmisor = ticket.rncEmisor || ticket.rnc || branding?.rnc || '';
  const rawDate = ticket.dateFormatted || new Date().toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const dgiiFechaEmision = rawDate.replace(/\//g, '-');
  const dgiiFechaFirma = `${dgiiFechaEmision}%20${encodeURIComponent(
    new Date().toLocaleTimeString('en-GB', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  )}`;
  const qrFallbackUrl = customQrUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  const matchServiceForRow = (srvName) => {
    const list = Array.isArray(ticket.services) ? ticket.services : [];
    const target = String(srvName || '').toLowerCase().trim();
    if (!target || list.length === 0) return null;
    const exact = list.find((s) => String(s?.nombre || s?.name || '').toLowerCase().trim() === target);
    if (exact) return exact;
    const partials = list.filter((s) => {
      const candidate = String(s?.nombre || s?.name || '').toLowerCase().trim();
      return candidate && (candidate.includes(target) || target.includes(candidate));
    });
    return partials.length === 1 ? partials[0] : null;
  };

  const hasVisibleBusinessNameBlock = configuredBlocks.some((b) => b.id === 'business_name' && b.visible !== false);

  const renderThermalBlock = (block) => {
    if (!block) return null;
    const align = block.align || 'left';
    const sizes = SIZE_MAP[block.size] || SIZE_MAP.sm;
    const rowJustify = align === 'center' ? 'center' : (align === 'right' ? 'flex-end' : 'flex-start');

    switch (block.id) {
      case 'logo':
        if (block.visible === false || !showLogoFlag || !logoUrl) return null;
        return (
          <div key="logo" style={{ textAlign: align, marginBottom: '4px' }}>
            <img
              src={logoUrl}
              alt={businessName}
              style={{ maxWidth: '140px', maxHeight: '42px', objectFit: 'contain', filter: 'grayscale(100%) contrast(200%)' }}
            />
          </div>
        );

      case 'business_name':
        if (block.visible === false) return null;
        return (
          <div key="business_name" style={{ textAlign: align, marginBottom: '6px' }}>
            <div style={{
              fontSize: sizes.heading,
              fontWeight: 900,
              letterSpacing: '1.5px',
              lineHeight: '1.1',
              textTransform: 'uppercase',
              fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
            }}>
              {businessName}
            </div>
            {titleText ? (
              <div style={{ fontSize: '10px', fontWeight: 800, letterSpacing: '0.8px', marginTop: '2px', textTransform: 'uppercase' }}>
                {titleText}
              </div>
            ) : null}
            {subtitleText ? (
              <div style={{
                fontSize: '9.5px',
                fontWeight: 800,
                letterSpacing: '1.2px',
                marginTop: '2px',
                color: '#000000',
                textTransform: 'uppercase'
              }}>
                {subtitleText}
              </div>
            ) : null}
            {receiptHeader ? (
              <div style={{
                fontSize: '9px',
                fontWeight: 700,
                letterSpacing: '1px',
                marginTop: '2px',
                color: '#000000',
                textTransform: 'uppercase'
              }}>
                {receiptHeader}
              </div>
            ) : null}
          </div>
        );

      case 'datetime':
        if (block.visible === false) return null;
        return (
          <div key="datetime" style={{ textAlign: align, fontSize: sizes.fontSize, lineHeight: '1.35', marginBottom: '3px', borderTop: '1.5px dotted #000000', paddingTop: '5px' }}>
            <div style={{ display: 'flex', justifyContent: rowJustify, alignItems: 'baseline', marginBottom: '2px', gap: '4px' }}>
              <span style={{ fontWeight: 800, minWidth: align === 'left' ? '78px' : undefined }}>TICKET No.:</span>
              <span style={{ fontWeight: 900, fontSize: '12px', letterSpacing: '0.5px' }}>
                {ticket.ticketNumber || 'SD-0251'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: rowJustify, alignItems: 'baseline', marginBottom: '2px', gap: '4px' }}>
              <span style={{ fontWeight: 800, minWidth: align === 'left' ? '50px' : undefined }}>FECHA:</span>
              <span style={{ borderBottom: '1px solid #000000', flex: align === 'left' ? 1 : undefined, paddingLeft: '3px', paddingRight: '3px', fontWeight: 600 }}>
                {rawDate}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: rowJustify, alignItems: 'baseline', marginBottom: '2px', gap: '4px' }}>
              <span style={{ fontWeight: 800, minWidth: align === 'left' ? '50px' : undefined }}>HORA:</span>
              <span style={{ borderBottom: '1px solid #000000', flex: align === 'left' ? 1 : undefined, paddingLeft: '3px', paddingRight: '3px', fontWeight: 600 }}>
                {ticket.timeFormatted || new Date().toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: true })}
              </span>
            </div>
            {ticket.ncf && !ticket.isPrecuenta && (
              <div style={{ display: 'flex', justifyContent: rowJustify, alignItems: 'baseline', marginBottom: '2px', background: '#f8fafc', border: '1px solid #000000', padding: '1px 3px', borderRadius: '2px', gap: '4px' }}>
                <span style={{ fontWeight: 900, minWidth: align === 'left' ? '50px' : undefined }}>
                  {String(ticket.ncf).toUpperCase().startsWith('E') ? 'e-NCF:' : 'NCF:'}
                </span>
                <span style={{ fontWeight: 900, fontSize: '11px', letterSpacing: '0.5px' }}>
                  {ticket.ncf}
                </span>
              </div>
            )}
          </div>
        );

      case 'customer':
        if (block.visible === false) return null;
        return (
          <div key="customer" style={{ textAlign: align, fontSize: sizes.fontSize, lineHeight: '1.35', marginBottom: '5px' }}>
            <div style={{ display: 'flex', justifyContent: rowJustify, alignItems: 'baseline', marginBottom: '2px', gap: '4px' }}>
              <span style={{ fontWeight: 800, minWidth: align === 'left' ? '55px' : undefined }}>CLIENTE:</span>
              <span style={{ borderBottom: '1px solid #000000', flex: align === 'left' ? 1 : undefined, paddingLeft: '3px', paddingRight: '3px', fontWeight: 800, textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ticket.clientName || 'CLIENTE GENERAL'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: rowJustify, alignItems: 'baseline', gap: '4px' }}>
              <span style={{ fontWeight: 800, minWidth: align === 'left' ? '90px' : undefined }}>{staffLabel}</span>
              <span style={{ borderBottom: '1px solid #000000', flex: align === 'left' ? 1 : undefined, paddingLeft: '3px', paddingRight: '3px', fontWeight: 600, textTransform: 'capitalize' }}>
                {ticket.receptionistName || currentUser?.nombre || currentUser?.name || 'Staff Recepción'}
              </span>
            </div>
          </div>
        );

      case 'items_table': {
        if (block.visible === false) return null;
        const benefitsNode = showBenefitsBox ? (
          <div style={{
            border: '1.5px solid #000000',
            borderRadius: '4px',
            display: 'flex',
            margin: '5px 0 7px 0',
            padding: '4px 5px',
            alignItems: 'center'
          }}>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '4px', borderRight: '1.5px solid #000000', paddingRight: '4px' }}>
              <span style={{ fontSize: '14px', lineHeight: 1 }}>💎</span>
              <div style={{ fontSize: '7px', lineHeight: 1.15 }}>
                <div style={{ fontWeight: 900, textTransform: 'uppercase' }}>MEMBRESÍA ACTIVA</div>
                <div style={{ fontSize: '9.5px', fontWeight: 900, marginTop: '1px' }}>
                  {ticket.isPlanBeauty ? (ticket.planWashesAvailable ? `${ticket.planWashesAvailable} disp.` : 'Lavado disp.') : 'Lavado disp.'}
                </div>
              </div>
            </div>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '4px', paddingLeft: '5px' }}>
              <span style={{ fontSize: '14px', lineHeight: 1 }}>📅</span>
              <div style={{ fontSize: '7px', lineHeight: 1.15 }}>
                <div style={{ fontWeight: 900, textTransform: 'uppercase' }}>SEMANA CUMPLEAÑOS</div>
                <div style={{ fontSize: '7.5px', fontWeight: 800, marginTop: '1px' }}>
                  15% DESC. DISPONIBLE
                </div>
              </div>
            </div>
          </div>
        ) : null;

        if (isCartItemsMode && Array.isArray(ticket.services) && ticket.services.length > 0) {
          return (
            <div key="items_table">
              {benefitsNode}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontWeight: 900,
                fontSize: sizes.fontSize,
                letterSpacing: '0.6px',
                borderBottom: '1.5px solid #000000',
                paddingBottom: '2px',
                marginBottom: '4px'
              }}>
                <span>DETALLE</span>
                <span>IMPORTE</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginBottom: '6px' }}>
                {ticket.services.map((srv, idx) => {
                  const qty = Number(srv?.cantidad || srv?.qty || 1);
                  const lineTotal = Number(srv?.subtotal ?? (Number(srv?.precio || srv?.price || 0) * qty));
                  return (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: sizes.fontSize, gap: '6px' }}>
                      <span style={{ fontWeight: 600, color: '#000000', flex: 1 }}>
                        {qty > 1 ? `${qty}x ` : ''}{srv?.nombre || srv?.name || 'Servicio'}
                      </span>
                      <span style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>
                        RD$ {lineTotal.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        const checklistRows = customChecklist || (tenantServices.length > 0 ? tenantServices : [
          '________________________',
          '________________________',
          '________________________',
          '________________________',
          '________________________',
          '________________________',
        ]);

        return (
          <div key="items_table">
            {benefitsNode}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontWeight: 900,
              fontSize: sizes.fontSize,
              letterSpacing: '0.8px',
              borderBottom: '1.5px solid #000000',
              paddingBottom: '2px',
              marginBottom: '3px'
            }}>
              <span>SERVICIO</span>
              <span style={{ paddingRight: '4px' }}>
                {checklistStyle === 'checkbox_only' ? 'MARCAR' : 'PRECIO'}
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {checklistRows.map((srv, idx) => {
                const matchedService = matchServiceForRow(srv);
                return (
                  <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: sizes.fontSize, padding: '2px 0' }}>
                    <span style={{ fontWeight: 600, color: '#000000' }}>
                      {checklistStyle === 'checkbox_price' ? '☐ ' : ''}{srv}
                    </span>
                    {checklistStyle === 'checkbox_only' ? (
                      <span style={{ display: 'inline-block', width: '11px', height: '11px', border: '1.3px solid #000000', marginRight: '10px', flexShrink: 0 }} />
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'baseline', minWidth: '74px', justifyContent: 'flex-end', paddingRight: '2px' }}>
                        <span style={{ fontWeight: 700, marginRight: '3px', fontSize: '8px' }}>RD$</span>
                        <span style={{ borderBottom: '1px solid #777777', width: '46px', display: 'inline-block', textAlign: 'right', fontWeight: 800, fontSize: '8.5px' }}>
                          {matchedService?.precio ? Number(matchedService.precio).toLocaleString('es-DO') : ''}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case 'totals':
        if (block.visible === false || !showTotalBox) return null;
        return (
          <div key="totals" style={{ display: 'flex', justifyContent: align === 'left' ? 'flex-start' : (align === 'center' ? 'center' : 'space-between'), alignItems: 'center', gap: '8px', margin: '7px 0 5px 0', paddingTop: '2px' }}>
            <span style={{ fontSize: sizes.heading, fontWeight: 900, letterSpacing: '0.5px' }}>
              TOTAL RD$
            </span>
            <div style={{
              border: '1.5px solid #000000',
              width: '85px',
              height: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 900,
              fontSize: sizes.fontSize,
              marginRight: '2px'
            }}>
              {ticket.totalAmount ? `RD$ ${Number(ticket.totalAmount).toLocaleString('es-DO', { minimumFractionDigits: 2 })}` : ''}
            </div>
          </div>
        );

      case 'qr': {
        const mustShowFiscalQr = Boolean(ticket.ncf || ticket.qrUrl);
        if (!mustShowFiscalQr && (block.visible === false || !showQrMenu)) return null;
        const qrValue =
          (ticket.qrUrl && ticket.qrUrl.replace('https://fc.dgii.gov.do/eCF/ConsultaTimbre?', 'https://ecf.dgii.gov.do/eCF/ConsultaTimbre?')) ||
          (ticket.ncf
            ? (ticket.ncf.startsWith('E32') && Number(ticket.totalAmount || 0) < 250000
                ? `https://fc.dgii.gov.do/eCF/ConsultaTimbreFC?RncEmisor=${rncEmisor}&ENCF=${ticket.ncf}&MontoTotal=${Number(ticket.totalAmount || 0).toFixed(2)}&CodigoSeguridad=${ticket.securityCode || '000000'}`
                : `https://ecf.dgii.gov.do/eCF/ConsultaTimbre?RncEmisor=${rncEmisor}&RncComprador=${ticket.clientRnc || ''}&ENCF=${ticket.ncf}&MontoTotal=${Number(ticket.totalAmount || 0).toFixed(2)}&FechaEmision=${dgiiFechaEmision}&FechaFirma=${dgiiFechaFirma}&CodigoSeguridad=${ticket.securityCode || '000000'}`)
            : qrFallbackUrl);
        if (!qrValue) return null;
        return (
          <div key="qr" style={{ display: 'flex', justifyContent: rowJustify, alignItems: 'center', gap: '8px', margin: '6px 0 4px 0' }}>
            <div style={{ background: '#ffffff', padding: '1px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <QRCodeSVG
                value={qrValue}
                size={58}
                level="L"
                includeMargin={false}
              />
            </div>
            <div style={{ height: '34px', borderLeft: '1.5px solid #000000' }} />
            <div style={{
              fontSize: '8.5px',
              fontWeight: 900,
              letterSpacing: '1px',
              lineHeight: '1.3',
              textAlign: 'left'
            }}>
              {ticket.ncf && !ticket.isPrecuenta ? (
                <>TIMBRE FISCAL<br />DGII OFICIAL</>
              ) : (
                <>MENÚ DE<br />SERVICIOS</>
              )}
            </div>
          </div>
        );
      }

      case 'footer':
        if (block.visible === false) return null;
        return (
          <div key="footer" style={{
            textAlign: align,
            marginTop: '4px',
            fontFamily: '"Dancing Script", "Brush Script MT", "Caveat", cursive',
            fontSize: block.size === 'lg' ? '18px' : (block.size === 'xl' ? '20px' : '16px'),
            fontWeight: 700,
            color: '#000000',
            lineHeight: '1.2'
          }}>
            {receiptFooter}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0,0,0,0.7)',
      backdropFilter: 'blur(3px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
      padding: '1rem'
    }}>
      {/* Print CSS Rules for Thermal Printing (60mm printable safety width) */}
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #pos-thermal-ticket-80mm, #pos-thermal-ticket-80mm * {
            visibility: visible !important;
          }
          #pos-thermal-ticket-80mm {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: ${printSafeWidth} !important;
            max-width: ${printSafeWidth} !important;
            margin: 0 !important;
            padding: 1mm 1mm 6mm 0.5mm !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
            border: none !important;
            box-sizing: border-box !important;
          }
          .no-print-thermal {
            display: none !important;
          }
        }
      `}</style>

      <div style={{
        background: '#ffffff',
        width: '100%',
        maxWidth: '380px',
        maxHeight: '92vh',
        borderRadius: '16px',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
        overflow: 'hidden'
      }}>
        {/* Modal Actions Bar (Header) */}
        <div className="no-print-thermal" style={{
          padding: '0.85rem 1.25rem',
          background: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Printer size={18} style={{ color: '#be185d' }} />
            <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
              {ticket.isHandwrittenWorksheet
                ? 'Hoja de Trabajo (Para Llenar a Mano)'
                : (ticket.isPrecuenta ? 'Precuenta POS (Pendiente de Pago)' : 'Ticket Térmico 80mm')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: '0.2rem' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Container with exact Physical Preview */}
        <div style={{ overflowY: 'auto', flex: 1, padding: '1rem', background: '#f1f5f9', display: 'flex', justifyContent: 'center' }}>
          {/* === TICKET FÍSICO 80MM (COMPACTO Y AJUSTADO A LA IZQUIERDA) === */}
          <div
            id="pos-thermal-ticket-80mm"
            style={{
              width: '250px',
              background: '#ffffff',
              padding: '10px 6px 14px 6px',
              boxShadow: '0 4px 20px rgba(0,0,0,0.08)',
              borderRadius: '6px',
              color: '#000000',
              fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
              fontSize: '9.5px',
              lineHeight: '1.2',
              boxSizing: 'border-box'
            }}
          >
            {/* BANNER PRECUENTA OBLIGATORIO */}
            {ticket.isPrecuenta && (
              <div style={{
                border: '1.5px solid #000000',
                background: '#ffffff',
                padding: '4px 2px',
                textAlign: 'center',
                fontWeight: 900,
                fontSize: '9px',
                lineHeight: '1.25',
                margin: '2px 0 6px 0',
                letterSpacing: '0.4px',
                boxSizing: 'border-box'
              }}>
                PRECUENTA — NO ES FACTURA FISCAL — PENDIENTE DE PAGO
              </div>
            )}

            {/* Título / Subtítulo si el bloque Nombre de empresa está oculto */}
            {!hasVisibleBusinessNameBlock && (titleText || subtitleText) && (
              <div style={{ textAlign: 'center', marginBottom: '4px' }}>
                {titleText ? (
                  <div style={{ fontSize: '11px', fontWeight: 900, letterSpacing: '0.8px', textTransform: 'uppercase' }}>
                    {titleText}
                  </div>
                ) : null}
                {subtitleText ? (
                  <div style={{ fontSize: '9.5px', fontWeight: 800, letterSpacing: '1.2px', marginTop: '2px', textTransform: 'uppercase' }}>
                    {subtitleText}
                  </div>
                ) : null}
              </div>
            )}

            {/* Bloques renderizados en el orden, visibilidad, alineación y tamaño configurados */}
            {configuredBlocks.map(renderThermalBlock)}
          </div>
        </div>

        {/* Modal Footer Controls */}
        <div className="no-print-thermal" style={{ padding: '0.85rem 1.25rem', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={onClose}
            style={{ flex: 1, padding: '0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, color: '#475569', cursor: 'pointer' }}
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            style={{ flex: 1.5, padding: '0.65rem', borderRadius: '8px', border: 'none', background: '#be185d', color: '#ffffff', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', cursor: 'pointer', boxShadow: '0 4px 12px rgba(190,24,93,0.3)' }}
          >
            <Printer size={16} />
            <span>Imprimir Ticket ({paperWidth})</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ThermalTicketModal;
