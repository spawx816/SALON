import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft, FileText, Download, CheckCircle2, AlertTriangle,
  ShieldCheck, Landmark, RefreshCw, RotateCcw, Upload
} from 'lucide-react';
import { prestaleService } from '../../utils/prestaleService';

const fmtMoney = (v) =>
  `RD$ ${Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_STYLE = {
  DRAFT: { bg: '#f1f5f9', fg: '#475569', label: 'Borrador' },
  PENDING_REVIEW: { bg: '#fef3c7', fg: '#92400e', label: 'Pendiente evaluación' },
  CORRECTION_REQUESTED: { bg: '#ffedd5', fg: '#9a3412', label: 'Corrección solicitada' },
  APPROVED_RESERVED: { bg: '#dbeafe', fg: '#1e40af', label: 'Aprobado · Pendiente OTP' },
  DISBURSEMENT_AUTHORIZED: { bg: '#e0e7ff', fg: '#3730a3', label: 'Autorizado · Transferir' },
  ACTIVE: { bg: '#dcfce7', fg: '#166534', label: 'Activo' },
  LIQUIDATED: { bg: '#ecfdf5', fg: '#065f46', label: 'Liquidado' },
  REJECTED: { bg: '#fee2e2', fg: '#991b1b', label: 'Rechazado' },
  CANCELLED: { bg: '#f1f5f9', fg: '#64748b', label: 'Cancelado' }
};

const DOC_TYPE_LABELS = {
  HANDWRITTEN_LETTER: 'Solicitud manuscrita',
  ID_FRONT: 'Cédula (frente)',
  ID_BACK: 'Cédula (reverso)',
  CONTRACT_PDF: 'Contrato firmado (PDF)',
  DEDUCTION_AUTH_PDF: 'Autorización de cobro (PDF)',
  AMORTIZATION_TABLE: 'Tabla de amortización (PDF)',
  BANK_RECEIPT: 'Comprobante bancario',
  ZERO_BALANCE_CERT: 'Constancia de saldo cero',
  PAYMENT_RECEIPT: 'Recibo de pago'
};

const INST_STATUS_LABELS = {
  PAID: { label: 'Pagada', color: '#047857' },
  PENDING: { label: 'Pendiente', color: '#475569' },
  SCHEDULED: { label: 'Programada', color: '#1d4ed8' },
  PARTIAL: { label: 'Pago parcial', color: '#d97706' },
  SUSPENDED: { label: 'Suspendida', color: '#d97706' },
  OVERDUE: { label: 'Vencida', color: '#dc2626' },
  CANCELLED: { label: 'Cancelada', color: '#94a3b8' }
};

const PAYMENT_TYPE_LABELS = {
  PAYROLL_DEDUCTION: 'Descuento de nómina',
  EXTRA_CAPITAL: 'Abono a capital',
  ADVANCE_INSTALLMENT: 'Adelanto de cuotas',
  LIQUIDATION: 'Liquidación total',
  DIRECT_PAYMENT: 'Pago directo',
  REVERSAL: 'Reverso'
};

const AUDIT_EVENT_LABELS = {
  KIOSK_OTP_SENT: 'Código OTP de acceso enviado',
  KIOSK_OTP_VERIFIED: 'Identidad verificada con OTP',
  APPLICATION_DRAFT_CREATED: 'Borrador creado en tablet',
  ADMIN_MANUAL_DRAFT_CREATED: 'Solicitud manual creada',
  DOCUMENT_UPLOADED: 'Documento cargado',
  CONTRACT_SIGNED_OTP: 'Contrato firmado con OTP',
  DEDUCTION_AUTH_SIGNED_OTP: 'Autorización firmada con OTP',
  APPLICATION_SUBMITTED: 'Solicitud enviada a evaluación',
  CORRECTION_REQUESTED: 'Corrección solicitada',
  LOAN_APPROVED_RESERVED: 'Aprobado y capital reservado',
  LOAN_REJECTED: 'Solicitud rechazada',
  DISBURSEMENT_AUTHORIZED_OTP: 'Desembolso autorizado con OTP',
  TRANSFER_CONFIRMED_LOAN_ACTIVE: 'Transferencia confirmada (Activo)',
  PAYMENT_APPLIED: 'Pago registrado',
  PAYMENT_REVERSED: 'Pago reversado',
  LOAN_LIQUIDATED: 'Préstamo liquidado',
  PAYROLL_INSTALLMENT_PAID: 'Cuota cobrada en nómina',
  PAYROLL_INSTALLMENT_PARTIAL: 'Cobro parcial en nómina',
  PAYROLL_INSUFFICIENT_SALARY: 'Salario insuficiente en nómina',
  LOAN_LIQUIDATED_BY_PAYROLL: 'Liquidado por nómina',
  LOAN_INSTALLMENTS_SUSPENDED: 'Cuotas suspendidas (licencia)',
  LOAN_INSTALLMENTS_REACTIVATED: 'Cuotas reactivadas',
  EMPLOYEE_INACTIVATED_WITH_ACTIVE_LOAN: 'Alerta: empleado inactivado con deuda',
  FUND_CONTRIBUTION: 'Aporte al fondo',
  FUND_WITHDRAWAL: 'Retiro del fondo',
  FUND_REINVESTMENT: 'Reinversión en el fondo',
  POLICY_VERSION_CREATED: 'Nueva versión de política'
};

const fileToBase64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Error leyendo archivo.'));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });

export default function PrestaleDetailDrawer({ loanId, onBack, onChanged }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Approval form
  const [adjAmount, setAdjAmount] = useState('');
  const [adjTerm, setAdjTerm] = useState('');
  const [adjRate, setAdjRate] = useState('');
  const [adjFreq, setAdjFreq] = useState('quincenal');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [corrNotes, setCorrNotes] = useState('');
  const [rejReason, setRejReason] = useState('');

  // Transfer form
  const [trfBank, setTrfBank] = useState('Banreservas');
  const [trfRef, setTrfRef] = useState('');
  const [trfDate, setTrfDate] = useState(new Date().toISOString().split('T')[0]);
  const [trfReceipt, setTrfReceipt] = useState({ base64: null, mime: null, name: '' });

  // Extra payment form
  const [payType, setPayType] = useState('EXTRA_CAPITAL');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Transferencia');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payPreview, setPayPreview] = useState(null);

  const loadDetail = useCallback(async () => {
    if (!loanId) return;
    setLoading(true);
    setError('');
    try {
      const data = await prestaleService.getLoanDetail(loanId);
      setDetail(data);
      setAdjAmount(String(data.loan.approved_amount || data.loan.requested_amount || ''));
      setAdjTerm(String(data.loan.term_months || ''));
      setAdjRate(String(data.loan.monthly_interest_rate ?? ''));
      setAdjFreq(data.loan.payment_frequency === 'mensual' ? 'mensual' : 'quincenal');
      setApprovalNotes(data.loan.correction_notes || '');
      setPayPreview(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [loanId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  if (loading) {
    return <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>Cargando expediente...</div>;
  }
  if (!detail?.loan) {
    return (
      <div style={{ padding: '2rem', background: '#fff', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
        <p style={{ color: '#b91c1c', margin: '0 0 1rem' }}>{error || 'Préstamo no encontrado.'}</p>
        <button type="button" onClick={onBack} style={{ padding: '0.5rem 1rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>Volver</button>
      </div>
    );
  }

  const { loan, documents = [], signatures = [], installments = [], payments = [], audit = [], checklist = {} } = detail;
  const st = STATUS_STYLE[loan.status] || { bg: '#f1f5f9', fg: '#334155', label: loan.status };

  let evalSnap = null;
  try {
    if (loan.evaluation_snapshot_json) evalSnap = JSON.parse(loan.evaluation_snapshot_json);
  } catch (e) {}

  const handleAction = async (fn, successMsg) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(successMsg);
      await loadDetail();
      if (onChanged) onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = () =>
    handleAction(
      () => prestaleService.approveLoan(loan.id, {
        approved_amount: Number(adjAmount) || undefined,
        approved_term_months: Number(adjTerm) || undefined,
        approved_interest_rate: adjRate !== '' ? Number(adjRate) : undefined,
        approved_frequency: adjFreq || undefined,
        approval_notes: approvalNotes.trim() || undefined
      }),
      'Préstamo aprobado y capital reservado correctamente.'
    );

  const handleCorrection = () => {
    if (!corrNotes.trim()) { setError('Indica las observaciones de corrección.'); return; }
    handleAction(
      () => prestaleService.requestCorrection(loan.id, corrNotes.trim()),
      'Solicitud devuelta para corrección.'
    );
  };

  const handleReject = () => {
    if (!rejReason.trim()) { setError('Indica el motivo del rechazo.'); return; }
    handleAction(
      () => prestaleService.rejectLoan(loan.id, rejReason.trim()),
      'Solicitud rechazada y reserva liberada (si existía).'
    );
  };

  const handleConfirmTransfer = (e) => {
    e.preventDefault();
    handleAction(
      () => prestaleService.confirmTransfer(loan.id, {
        transfer_bank: trfBank,
        transfer_reference: trfRef.trim(),
        transfer_date: trfDate,
        transfer_amount: Number(loan.approved_amount || loan.requested_amount),
        receipt_base64: trfReceipt.base64,
        receipt_mime_type: trfReceipt.mime
      }),
      'Transferencia confirmada. Préstamo ACTIVO y calendario generado.'
    );
  };

  const handlePreviewPayment = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await prestaleService.previewPayment(loan.id, {
        payment_type: payType,
        amount: payType === 'LIQUIDATION' ? Number(loan.total_balance) : Number(payAmount)
      });
      setPayPreview(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPayment = () =>
    handleAction(
      () => prestaleService.applyPayment(loan.id, {
        payment_type: payType,
        amount: payType === 'LIQUIDATION' ? Number(loan.total_balance) : Number(payAmount),
        payment_method: payMethod,
        reference: payRef.trim(),
        notes: payNotes.trim()
      }),
      'Pago aplicado correctamente.'
    );

  const handleReversePayment = (p) => {
    const reason = window.prompt(`Justificación obligatoria para reversar el pago #${p.id} (${fmtMoney(p.amount)}):`);
    if (!reason || !reason.trim()) return;
    handleAction(
      () => prestaleService.reversePayment(loan.id, p.id, reason.trim()),
      `Pago #${p.id} reversado con registro de auditoría.`
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={onBack}
            style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '0.5rem 0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700, fontSize: '0.8rem' }}
          >
            <ArrowLeft size={15} /> Volver
          </button>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 900, color: '#0f172a' }}>
              {loan.borrower_name || 'Titular'} · {loan.reference}
            </h2>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              {loan.salon_name || 'Sucursal'} · Origen: {loan.origin} · Política v{loan.policy_version}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ background: st.bg, color: st.fg, padding: '0.35rem 0.85rem', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 800 }}>
            {st.label}
          </span>
          <button type="button" onClick={loadDetail} style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '0.45rem', cursor: 'pointer' }}>
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '0.75rem 1rem', borderRadius: '12px', fontSize: '0.82rem', fontWeight: 700, display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <AlertTriangle size={16} /> {error}
        </div>
      )}
      {notice && (
        <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', padding: '0.75rem 1rem', borderRadius: '12px', fontSize: '0.82rem', fontWeight: 700, display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <CheckCircle2 size={16} /> {notice}
        </div>
      )}

      {/* Top Financial Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem' }}>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '0.9rem 1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>Capital pendiente</span>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#1d4ed8' }}>{fmtMoney(loan.capital_balance)}</div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '0.9rem 1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>Interés pendiente</span>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#d97706' }}>{fmtMoney(loan.interest_balance)}</div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '0.9rem 1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>Total pagado</span>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#047857' }}>{fmtMoney(Number(loan.paid_capital || 0) + Number(loan.paid_interest || 0))}</div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #bfdbfe', borderRadius: '14px', padding: '0.9rem 1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#1e40af', fontWeight: 700 }}>Saldo total pendiente</span>
          <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#1e3a8a' }}>{fmtMoney(loan.total_balance)}</div>
        </div>
      </div>

      {/* Evaluation Snapshot */}
      {evalSnap && (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.25rem' }}>
          <h4 style={{ margin: '0 0 0.7rem', fontSize: '0.9rem', fontWeight: 900, color: '#0f172a' }}>Evaluación automática</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem', fontSize: '0.82rem' }}>
            <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Salario promedio real</span><strong>{fmtMoney(evalSnap.salary?.avgMonthlySalary)}</strong></div>
            <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Monto / plazo</span><strong>{fmtMoney(loan.approved_amount || loan.requested_amount)} / {loan.term_months} m</strong></div>
            <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Cuota / compromiso</span><strong>{fmtMoney(loan.installment_amount)} ({evalSnap.commitmentPct || 0}%)</strong></div>
            <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Antigüedad</span><strong>{evalSnap.employee?.tenureMonths ?? 0} meses</strong></div>
            <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Cobertura renuncia</span><strong>{fmtMoney(evalSnap.laborCoverage?.renunciaTotal)}</strong></div>
            <div><span style={{ color: '#64748b', display: 'block', fontSize: '0.7rem' }}>Cobertura desahucio</span><strong>{fmtMoney(evalSnap.laborCoverage?.desahucioTotal)}</strong></div>
          </div>
        </div>
      )}

      {/* Expedition & Documents */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.25rem' }}>
          <h4 style={{ margin: '0 0 0.7rem', fontSize: '0.9rem', fontWeight: 900, color: '#0f172a' }}>Expediente documental</h4>
          {documents.length === 0 ? (
            <p style={{ color: '#94a3b8', fontSize: '0.82rem', margin: 0 }}>Sin documentos cargados todavía.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {documents.map((d) => (
                <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0.75rem', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}>
                  <div>
                    <strong>{DOC_TYPE_LABELS[d.doc_type] || d.doc_type}</strong>
                    <span style={{ color: '#64748b', marginLeft: '0.4rem', fontSize: '0.72rem' }}>v{d.version}</span>
                  </div>
                  <button
                    type="button"
                    disabled={!d.file_size}
                    onClick={() => prestaleService.openAdminDocument(d.id).catch((e) => setError(e.message))}
                    style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '7px', padding: '0.3rem 0.65rem', fontSize: '0.72rem', fontWeight: 700, cursor: d.file_size ? 'pointer' : 'not-allowed', opacity: d.file_size ? 1 : 0.4, display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                  >
                    <Download size={12} /> Ver
                  </button>
                </div>
              ))}
            </div>
          )}
          {(() => {
            const pendingDocs = ['PENDING_REVIEW', 'DRAFT', 'CORRECTION_REQUESTED'].includes(loan.status)
              ? (checklist.submissionMissing || [])
              : (checklist.missing || []);
            if (pendingDocs.length === 0) return null;
            return (
              <div style={{ marginTop: '0.65rem', fontSize: '0.76rem', color: '#b45309', fontWeight: 700 }}>
                Pendiente: {pendingDocs.join(', ')}
              </div>
            );
          })()}
        </div>

        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.25rem' }}>
          <h4 style={{ margin: '0 0 0.7rem', fontSize: '0.9rem', fontWeight: 900, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <ShieldCheck size={16} color="#1d4ed8" /> Evidencia de firmas OTP
          </h4>
          {signatures.length === 0 ? (
            <p style={{ color: '#94a3b8', fontSize: '0.82rem', margin: 0 }}>Sin firmas OTP registradas.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {signatures.map((s) => (
                <div key={s.id} style={{ padding: '0.6rem 0.75rem', background: '#eff6ff', borderRadius: '10px', border: '1px solid #bfdbfe', fontSize: '0.78rem' }}>
                  <div style={{ fontWeight: 800, color: '#1e3a8a' }}>{s.doc_type === 'CONTRACT' ? 'Contrato de Préstamo' : 'Autorización de Descuento'} (v{s.document_version})</div>
                  <div style={{ color: '#1e40af' }}>{s.signer_email} · OTP #{s.otp_challenge_id}</div>
                  <div style={{ color: '#64748b', fontSize: '0.7rem' }}>{new Date(s.signed_at).toLocaleString('es-DO')} · SHA256: {String(s.document_sha256).slice(0, 18)}...</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* APPROVAL ACTIONS */}
      {['PENDING_REVIEW', 'DRAFT'].includes(loan.status) && (() => {
        const reqAmt = Number(loan.requested_amount || 0);
        const effAmt = Math.max(0, Number(adjAmount || 0));
        const effTerm = Math.max(1, parseInt(adjTerm || loan.term_months || 1, 10));
        const effRate = Math.max(0, Number(adjRate !== '' ? adjRate : loan.monthly_interest_rate || 0));
        const effFreq = adjFreq === 'mensual' ? 'mensual' : 'quincenal';
        const effCount = effFreq === 'mensual' ? effTerm : effTerm * 2;
        const effInterest = Math.round(effAmt * (effRate / 100) * effTerm * 100) / 100;
        const effTotal = Math.round((effAmt + effInterest) * 100) / 100;
        const effCuota = Math.round((effTotal / effCount) * 100) / 100;
        const isPartial = effAmt > 0 && effAmt < reqAmt;
        const isAdjusted =
          (effAmt !== reqAmt) ||
          (effTerm !== Number(loan.term_months)) ||
          (effRate !== Number(loan.monthly_interest_rate)) ||
          (effFreq !== (loan.payment_frequency || 'quincenal'));

        return (
          <div style={{ background: '#fff', border: '1px solid #bfdbfe', borderRadius: '16px', padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 900, color: '#1e3a8a' }}>
                Evaluación, edición y decisión de aprobación
              </h4>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span style={{ background: '#f1f5f9', color: '#334155', padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700 }}>
                  Solicitado: {fmtMoney(reqAmt)}
                </span>
                {isPartial ? (
                  <span style={{ background: '#fef3c7', color: '#92400e', padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                    Aprobación parcial
                  </span>
                ) : isAdjusted ? (
                  <span style={{ background: '#ffedd5', color: '#9a3412', padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                    Condiciones ajustadas
                  </span>
                ) : null}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem', marginBottom: '0.85rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.25rem' }}>Monto a aprobar (RD$)</label>
                <input type="number" step="100" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box', fontWeight: 700 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.25rem' }}>Plazo (meses)</label>
                <input type="number" min="1" max="24" value={adjTerm} onChange={(e) => setAdjTerm(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box', fontWeight: 700 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.25rem' }}>Tasa mensual (%)</label>
                <input type="number" step="0.1" min="0" value={adjRate} onChange={(e) => setAdjRate(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box', fontWeight: 700 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.25rem' }}>Frecuencia</label>
                <select value={adjFreq} onChange={(e) => setAdjFreq(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box', fontWeight: 700, background: '#fff' }}>
                  <option value="quincenal">Quincenal</option>
                  <option value="mensual">Mensual</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.6rem', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '0.75rem 0.95rem', marginBottom: '0.85rem', fontSize: '0.8rem' }}>
              <div><span style={{ display: 'block', fontSize: '0.68rem', color: '#64748b', fontWeight: 700 }}>Interés total</span><strong>{fmtMoney(effInterest)}</strong></div>
              <div><span style={{ display: 'block', fontSize: '0.68rem', color: '#64748b', fontWeight: 700 }}>Total a pagar</span><strong>{fmtMoney(effTotal)}</strong></div>
              <div><span style={{ display: 'block', fontSize: '0.68rem', color: '#64748b', fontWeight: 700 }}>Cuotas ({effCount})</span><strong style={{ color: '#1d4ed8' }}>{fmtMoney(effCuota)} / {effFreq === 'mensual' ? 'mes' : 'qna.'}</strong></div>
            </div>

            <div style={{ marginBottom: '0.85rem' }}>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.25rem' }}>
                Comentario de aprobación / ajuste (opcional, visible para el empleado en la tablet)
              </label>
              <input
                type="text"
                placeholder="Ej: Aprobado parcialmente según tu capacidad de pago actual..."
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                style={{ width: '100%', padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.82rem', boxSizing: 'border-box' }}
              />
            </div>

            {(() => {
              const canApproveDocs = checklist.submissionComplete ?? (checklist.hasLetter && checklist.hasIdFront && checklist.hasIdBack);
              const missingDocs = checklist.submissionMissing || [];
              return (
                <>
                  {!canApproveDocs && (
                    <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', padding: '0.7rem 0.9rem', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 700, marginBottom: '0.85rem' }}>
                      Aprobación bloqueada: el empleado debe completar desde la tablet ({missingDocs.join(', ')}) antes de poder aprobar esta solicitud.
                    </div>
                  )}
                  <p style={{ margin: '0 0 0.85rem', fontSize: '0.74rem', color: '#64748b' }}>
                    Al aprobar, el empleado verá las cuotas definitivas en la tablet, firmará el Contrato y la Autorización de Descuento con código OTP y luego autorizará el desembolso.
                  </p>
                  <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                    <button
                      type="button"
                      disabled={busy || !canApproveDocs}
                      onClick={handleApprove}
                      style={{ padding: '0.7rem 1.25rem', background: isPartial ? '#d97706' : '#1d4ed8', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 800, cursor: (busy || !canApproveDocs) ? 'not-allowed' : 'pointer', opacity: (busy || !canApproveDocs) ? 0.5 : 1 }}
                    >
                      {isPartial ? 'Aprobar parcialmente y reservar' : isAdjusted ? 'Aprobar con ajuste y reservar' : 'Aprobar y reservar capital'}
                    </button>
                  </div>
                </>
              );
            })()}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem', borderTop: '1px solid #f1f5f9', paddingTop: '0.9rem' }}>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <input type="text" placeholder="Observaciones de corrección..." value={corrNotes} onChange={(e) => setCorrNotes(e.target.value)} style={{ flex: 1, padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
                <button type="button" disabled={busy} onClick={handleCorrection} style={{ padding: '0.5rem 0.85rem', background: '#f59e0b', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}>Corregir</button>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <input type="text" placeholder="Motivo del rechazo..." value={rejReason} onChange={(e) => setRejReason(e.target.value)} style={{ flex: 1, padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
                <button type="button" disabled={busy} onClick={handleReject} style={{ padding: '0.5rem 0.85rem', background: '#dc2626', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}>Rechazar</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* APPROVED RESERVED — WAITING FOR EMPLOYEE OTP IN TABLET */}
      {loan.status === 'APPROVED_RESERVED' && (
        <div style={{ background: '#eff6ff', border: '1px solid #93c5fd', borderRadius: '16px', padding: '1.25rem' }}>
          <h4 style={{ margin: '0 0 0.35rem', fontSize: '1rem', fontWeight: 900, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <ShieldCheck size={18} color="#1d4ed8" /> Aprobada · Pendiente de autorización de desembolso (OTP en tablet)
          </h4>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.82rem', color: '#1e40af', lineHeight: 1.45 }}>
            Se reservó un capital de <strong>{fmtMoney(loan.approved_amount || loan.requested_amount)}</strong>
            {Number(loan.approved_amount || loan.requested_amount) !== Number(loan.requested_amount)
              ? ` (aprobación parcial sobre ${fmtMoney(loan.requested_amount)} solicitados)`
              : ''}.
            {' '}El empleado debe ingresar a <strong>Préstame</strong> en la tablet para
            {(!checklist.hasContractSigned || !checklist.hasDeductionAuthSigned)
              ? ' revisar sus cuotas definitivas, firmar el Contrato y la Autorización de Descuento con código OTP, y autorizar el desembolso.'
              : ' aprobar el desembolso con su código de seguridad OTP.'}
          </p>
          {loan.correction_notes && (
            <div style={{ background: '#fff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '0.6rem 0.85rem', fontSize: '0.8rem', color: '#1e3a8a', marginBottom: '0.85rem' }}>
              <strong>Nota enviada al empleado:</strong> {loan.correction_notes}
            </div>
          )}
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', borderTop: '1px solid #bfdbfe', paddingTop: '0.85rem' }}>
            <input type="text" placeholder="Motivo si el empleado desiste o se rechaza..." value={rejReason} onChange={(e) => setRejReason(e.target.value)} style={{ flex: 1, minWidth: '220px', padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid #93c5fd', fontSize: '0.8rem', background: '#fff' }} />
            <button type="button" disabled={busy} onClick={handleReject} style={{ padding: '0.5rem 0.9rem', background: '#dc2626', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}>
              Rechazar / liberar reserva
            </button>
          </div>
        </div>
      )}

      {/* BANK TRANSFER CONFIRMATION */}
      {loan.status === 'DISBURSEMENT_AUTHORIZED' && (
        <form onSubmit={handleConfirmTransfer} style={{ background: '#eff6ff', border: '2px solid #2563eb', borderRadius: '16px', padding: '1.25rem' }}>
          <h4 style={{ margin: '0 0 0.35rem', fontSize: '1rem', fontWeight: 900, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Landmark size={18} /> Registrar y confirmar transferencia bancaria
          </h4>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.78rem', color: '#1e40af' }}>
            El empleado ya autorizó el desembolso mediante OTP. Confirmar esta transferencia activará el préstamo y generará el calendario oficial de cuotas por {fmtMoney(loan.approved_amount || loan.requested_amount)}.
          </p>
          <div style={{ background: '#fff', border: '1px solid #93c5fd', borderRadius: '10px', padding: '0.65rem 0.9rem', marginBottom: '0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.8rem' }}>
            <div>
              <span style={{ display: 'block', fontSize: '0.68rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>Cuenta destino del colaborador</span>
              <strong style={{ color: '#0f172a' }}>
                {loan.bank_name
                  ? `${loan.bank_name}${loan.bank_account_type ? ` (${loan.bank_account_type})` : ''} · •••• ${loan.bank_account_last4 || '****'}`
                  : 'Sin cuenta bancaria registrada'}
              </strong>
              <span style={{ color: '#475569', marginLeft: '0.5rem', fontSize: '0.75rem' }}>
                Titular: {loan.bank_account_holder || loan.borrower_name || 'N/A'}
              </span>
            </div>
            <span style={{
              background: Number(loan.bank_verified) === 1 ? '#dcfce7' : '#fef3c7',
              color: Number(loan.bank_verified) === 1 ? '#166534' : '#92400e',
              padding: '0.2rem 0.6rem',
              borderRadius: '999px',
              fontSize: '0.7rem',
              fontWeight: 800
            }}>
              {Number(loan.bank_verified) === 1 ? 'Verificada ✓' : 'Sin verificar ⚠️'}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '0.85rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#1e3a8a', marginBottom: '0.2rem' }}>Banco emisor *</label>
              <input type="text" required value={trfBank} onChange={(e) => setTrfBank(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #93c5fd', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#1e3a8a', marginBottom: '0.2rem' }}>Referencia bancaria única *</label>
              <input type="text" required placeholder="Ej: BHD-984512" value={trfRef} onChange={(e) => setTrfRef(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #93c5fd', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#1e3a8a', marginBottom: '0.2rem' }}>Fecha transferencia *</label>
              <input type="date" required value={trfDate} onChange={(e) => setTrfDate(e.target.value)} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #93c5fd', boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#1e3a8a', marginBottom: '0.2rem' }}>Comprobante (opcional)</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.55rem', borderRadius: '8px', border: '1px dashed #2563eb', background: '#fff', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', color: '#1d4ed8' }}>
                <Upload size={14} /> {trfReceipt.name || 'Adjuntar imagen/PDF'}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const b64 = await fileToBase64(f);
                    setTrfReceipt({ base64: b64, mime: f.type, name: f.name });
                  }}
                />
              </label>
            </div>
          </div>
          <button type="submit" disabled={busy} style={{ padding: '0.75rem 1.5rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 900, cursor: 'pointer' }}>
            {busy ? 'Activando préstamo...' : 'Confirmar transferencia y activar préstamo'}
          </button>
        </form>
      )}

      {/* EXTRA PAYMENT / LIQUIDATION FORM */}
      {loan.status === 'ACTIVE' && (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem' }}>
          <h4 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', fontWeight: 900, color: '#0f172a' }}>Registrar abono extraordinario o liquidación</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.65rem', marginBottom: '0.75rem' }}>
            <select value={payType} onChange={(e) => { setPayType(e.target.value); setPayPreview(null); }} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700 }}>
              <option value="EXTRA_CAPITAL">Abono a capital</option>
              <option value="ADVANCE_INSTALLMENT">Adelanto de cuotas</option>
              <option value="DIRECT_PAYMENT">Pago directo</option>
              <option value="LIQUIDATION">Liquidación total</option>
            </select>
            {payType !== 'LIQUIDATION' && (
              <input type="number" step="0.01" placeholder="Monto RD$" value={payAmount} onChange={(e) => { setPayAmount(e.target.value); setPayPreview(null); }} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
            )}
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
              <option value="Transferencia">Transferencia</option>
              <option value="Efectivo">Efectivo</option>
              <option value="Nómina">Nómina</option>
            </select>
            <input type="text" placeholder="Referencia" value={payRef} onChange={(e) => setPayRef(e.target.value)} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          </div>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button type="button" disabled={busy || (payType !== 'LIQUIDATION' && !Number(payAmount))} onClick={handlePreviewPayment} style={{ padding: '0.6rem 1.1rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '9px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}>
              Previsualizar nuevo calendario
            </button>
            {payPreview && (
              <button type="button" disabled={busy} onClick={handleApplyPayment} style={{ padding: '0.6rem 1.2rem', background: '#047857', color: '#fff', border: 'none', borderRadius: '9px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}>
                Confirmar y aplicar {fmtMoney(payPreview.totalApplied)}
              </button>
            )}
          </div>
          {payPreview && (
            <div style={{ marginTop: '0.85rem', padding: '0.85rem 1rem', background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '12px', fontSize: '0.8rem' }}>
              <div><strong>Capital aplicado:</strong> {fmtMoney(payPreview.capitalApplied)} &nbsp;|&nbsp; <strong>Interés aplicado:</strong> {fmtMoney(payPreview.interestApplied)} &nbsp;|&nbsp; <strong>Recalcula interés:</strong> {payPreview.recalculateInterest ? 'Sí' : 'No'}</div>
              <div style={{ marginTop: '0.25rem' }}><strong>Nuevo saldo:</strong> Capital {fmtMoney(payPreview.newBalances.capital)} + Interés {fmtMoney(payPreview.newBalances.interest)} = <strong>{fmtMoney(payPreview.newBalances.total)}</strong> {payPreview.settlesLoan ? '· ¡Liquida el préstamo y genera Constancia de Saldo Cero!' : ''}</div>
            </div>
          )}
        </div>
      )}

      {/* Installments Table */}
      {installments.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
          <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid #f1f5f9', fontWeight: 900, fontSize: '0.9rem' }}>Calendario de cuotas ({installments.length})</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ background: '#1e3a8a', color: '#fff' }}>
                  <th style={{ padding: '0.55rem 0.8rem', textAlign: 'left' }}>Cuota</th>
                  <th style={{ padding: '0.55rem 0.8rem', textAlign: 'left' }}>Vencimiento</th>
                  <th style={{ padding: '0.55rem 0.8rem', textAlign: 'right' }}>Capital</th>
                  <th style={{ padding: '0.55rem 0.8rem', textAlign: 'right' }}>Interés</th>
                  <th style={{ padding: '0.55rem 0.8rem', textAlign: 'right' }}>Total</th>
                  <th style={{ padding: '0.55rem 0.8rem', textAlign: 'center' }}>Estado</th>
                </tr>
              </thead>
              <tbody>
                {installments.map((inst) => {
                  const stInst = INST_STATUS_LABELS[inst.status] || { label: inst.status, color: '#475569' };
                  return (
                    <tr key={inst.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.5rem 0.8rem', fontWeight: 800 }}>{String(inst.installment_number).padStart(2, '0')}</td>
                      <td style={{ padding: '0.5rem 0.8rem' }}>{String(inst.due_date).split('T')[0]}</td>
                      <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>{fmtMoney(inst.capital_amount)}</td>
                      <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>{fmtMoney(inst.interest_amount)}</td>
                      <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right', fontWeight: 800 }}>{fmtMoney(inst.total_amount)}</td>
                      <td style={{ padding: '0.5rem 0.8rem', textAlign: 'center', fontWeight: 800, color: stInst.color }}>{stInst.label}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payments History & Reversal */}
      {payments.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
          <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid #f1f5f9', fontWeight: 900, fontSize: '0.9rem' }}>Movimientos y pagos ({payments.length})</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '0.5rem 0.8rem', textAlign: 'left' }}>Fecha</th>
                  <th style={{ padding: '0.5rem 0.8rem', textAlign: 'left' }}>Tipo</th>
                  <th style={{ padding: '0.5rem 0.8rem', textAlign: 'left' }}>Referencia</th>
                  <th style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>Capital</th>
                  <th style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>Interés</th>
                  <th style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>Total</th>
                  <th style={{ padding: '0.5rem 0.8rem', textAlign: 'center' }}>Acción</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} style={{ borderBottom: '1px solid #f1f5f9', background: p.is_reversed ? '#fef2f2' : '#fff' }}>
                    <td style={{ padding: '0.5rem 0.8rem' }}>{String(p.payment_date).split('T')[0]}</td>
                    <td style={{ padding: '0.5rem 0.8rem', fontWeight: 700 }}>{PAYMENT_TYPE_LABELS[p.payment_type] || p.payment_type}{p.is_reversed ? ' (Reversado)' : ''}</td>
                    <td style={{ padding: '0.5rem 0.8rem', color: '#64748b' }}>{p.reference || '-'}</td>
                    <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>{fmtMoney(p.capital_applied)}</td>
                    <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>{fmtMoney(p.interest_applied)}</td>
                    <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right', fontWeight: 800, color: Number(p.amount) < 0 ? '#dc2626' : '#047857' }}>{fmtMoney(p.amount)}</td>
                    <td style={{ padding: '0.5rem 0.8rem', textAlign: 'center' }}>
                      {!p.is_reversed && p.payment_type !== 'REVERSAL' && (
                        <button type="button" disabled={busy} onClick={() => handleReversePayment(p)} style={{ background: '#fee2e2', color: '#b91c1c', border: 'none', borderRadius: '6px', padding: '0.25rem 0.55rem', fontSize: '0.7rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                          <RotateCcw size={11} /> Reversar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Loan Audit Timeline */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.25rem' }}>
        <h4 style={{ margin: '0 0 0.65rem', fontSize: '0.9rem', fontWeight: 900, color: '#0f172a' }}>Auditoría del préstamo</h4>
        {audit.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>Sin eventos aún.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.78rem' }}>
            {audit.map((a) => (
              <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', padding: '0.4rem 0', borderBottom: '1px solid #f1f5f9' }}>
                <div>
                  <strong style={{ color: '#1e3a8a' }}>{AUDIT_EVENT_LABELS[a.event_type] || a.event_type}</strong> — {a.description}
                </div>
                <span style={{ color: '#64748b', whiteSpace: 'nowrap', fontSize: '0.72rem' }}>
                  {a.actor_name} · {new Date(a.created_at).toLocaleString('es-DO')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
