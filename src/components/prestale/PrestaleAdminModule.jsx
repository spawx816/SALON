import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, RefreshCw } from 'lucide-react';
import { prestaleService } from '../../utils/prestaleService';
import { dataService } from '../../utils/dataService';
import PrestaleSummaryTab from './PrestaleSummaryTab';
import PrestaleDetailDrawer from './PrestaleDetailDrawer';
import { PrestaleConfigTab } from './PrestaleFundAndConfigTabs';

const fmtMoney = (v) =>
  `RD$ ${Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_BADGE = {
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

const VALID_TABS = new Set(['summary', 'requests', 'active', 'next_payroll', 'history', 'audit', 'config']);
const AUDIT_EVENT_LABELS = {
  KIOSK_OTP_SENT: 'Código OTP enviado',
  KIOSK_OTP_VERIFIED: 'Identidad verificada con OTP',
  APPLICATION_DRAFT_CREATED: 'Borrador creado en tablet',
  ADMIN_MANUAL_DRAFT_CREATED: 'Solicitud manual creada',
  DOCUMENT_UPLOADED: 'Documento cargado',
  CONTRACT_SIGNED_OTP: 'Contrato firmado con OTP',
  DEDUCTION_AUTH_SIGNED_OTP: 'Autorización firmada con OTP',
  APPLICATION_SUBMITTED: 'Solicitud enviada',
  CORRECTION_REQUESTED: 'Corrección solicitada',
  LOAN_APPROVED_RESERVED: 'Aprobado y reservado',
  LOAN_REJECTED: 'Solicitud rechazada',
  DISBURSEMENT_AUTHORIZED_OTP: 'Desembolso autorizado (OTP)',
  TRANSFER_CONFIRMED_LOAN_ACTIVE: 'Transferencia confirmada',
  PAYMENT_APPLIED: 'Pago registrado',
  PAYMENT_REVERSED: 'Pago reversado',
  LOAN_LIQUIDATED: 'Préstamo liquidado',
  PAYROLL_INSTALLMENT_PAID: 'Cuota cobrada en nómina',
  PAYROLL_INSTALLMENT_PARTIAL: 'Cobro parcial en nómina',
  PAYROLL_INSUFFICIENT_SALARY: 'Salario insuficiente',
  LOAN_LIQUIDATED_BY_PAYROLL: 'Liquidado por nómina',
  LOAN_INSTALLMENTS_SUSPENDED: 'Cuotas suspendidas (licencia)',
  LOAN_INSTALLMENTS_REACTIVATED: 'Cuotas reactivadas',
  EMPLOYEE_INACTIVATED_WITH_ACTIVE_LOAN: 'Alerta: inactivado con deuda',
  FUND_CONTRIBUTION: 'Aporte al fondo',
  FUND_WITHDRAWAL: 'Retiro del fondo',
  FUND_REINVESTMENT: 'Reinversión en el fondo',
  POLICY_VERSION_CREATED: 'Política actualizada'
};
const REQUEST_ALL_STATUSES = ['PENDING_REVIEW', 'CORRECTION_REQUESTED', 'DRAFT', 'APPROVED_RESERVED', 'DISBURSEMENT_AUTHORIZED'];
const REQUEST_REVIEW_STATUSES = ['PENDING_REVIEW', 'CORRECTION_REQUESTED', 'DRAFT'];
const REQUEST_PENDING_DISB_STATUSES = ['APPROVED_RESERVED', 'DISBURSEMENT_AUTHORIZED'];
const REQUEST_READY_TRANSFER_STATUSES = ['DISBURSEMENT_AUTHORIZED'];

export default function PrestaleAdminModule() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || 'summary';
  const activeTab = VALID_TABS.has(rawTab) ? rawTab : 'summary';
  const subParam = searchParams.get('sub') || '';
  const stageParam = searchParams.get('stage') || 'all';

  const [selectedLoanId, setSelectedLoanId] = useState(null);
  const [salonFilter, setSalonFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [salons, setSalons] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loans, setLoans] = useState([]);
  const [nextPayroll, setNextPayroll] = useState({ dueDate: null, items: [], totals: { capital: 0, interest: 0, total: 0 } });
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Manual request modal
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({ borrower_type: 'employee', employee_id: '', amount: '5000', term_months: '3' });
  const [manualBusy, setManualBusy] = useState(false);
  const [manualErr, setManualErr] = useState('');

  const loadCore = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sum, lns, np, sal, emp] = await Promise.all([
        prestaleService.getSummary(salonFilter),
        prestaleService.getLoans({ salon_id: salonFilter }),
        prestaleService.getNextPayroll(),
        dataService.getSalons().catch(() => []),
        dataService.getEmployees(true).catch(() => [])
      ]);
      setSummary(sum);
      setLoans(Array.isArray(lns) ? lns : []);
      setNextPayroll(np || { dueDate: null, items: [], totals: { capital: 0, interest: 0, total: 0 } });
      setSalons(Array.isArray(sal) ? sal : []);
      setEmployees(Array.isArray(emp) ? emp : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [salonFilter]);

  useEffect(() => {
    loadCore();
  }, [loadCore]);

  useEffect(() => {
    setSelectedLoanId(null);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'audit') {
      prestaleService.getAuditLogs(150).then((rows) => setAuditLogs(Array.isArray(rows) ? rows : [])).catch((e) => setError(e.message));
    }
  }, [activeTab]);

  const handleNavigate = (target) => {
    setSelectedLoanId(null);
    if (target === 'disbursements') {
      setSearchParams({ tab: 'requests', stage: 'pending_disbursement' });
      return;
    }
    if (target === 'fund') {
      setSearchParams({ tab: 'config', sub: 'fund' });
      return;
    }
    setSearchParams(target === 'summary' ? {} : { tab: target });
  };

  const openLoanDetail = (loanId) => {
    setSelectedLoanId(loanId);
  };

  const handleCreateManual = async (e) => {
    e.preventDefault();
    setManualBusy(true);
    setManualErr('');
    try {
      const res = await prestaleService.createManualLoan({
        borrower_type: manualForm.borrower_type,
        employee_id: manualForm.employee_id ? Number(manualForm.employee_id) : undefined,
        amount: Number(manualForm.amount),
        term_months: Number(manualForm.term_months)
      });
      setShowManualModal(false);
      await loadCore();
      openLoanDetail(res.id);
    } catch (err) {
      setManualErr(err.message);
    } finally {
      setManualBusy(false);
    }
  };

  const filterList = (allowedStatuses) =>
    loans.filter((l) => {
      if (allowedStatuses && !allowedStatuses.includes(l.status)) return false;
      if (search.trim()) {
        const t = search.trim().toLowerCase();
        return (l.reference || '').toLowerCase().includes(t) || (l.borrower_name || '').toLowerCase().includes(t);
      }
      return true;
    });

  const renderLoanTable = (rows, emptyMsg, showFooterTotal = false) => {
    const totalPending = rows.reduce((s, r) => s + Number(r.total_balance || 0), 0);
    return (
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
            <thead>
              <tr style={{ background: '#1e3a8a', color: '#fff' }}>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'left' }}>Referencia</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'left' }}>Colaborador / Titular</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'left' }}>Sucursal</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'right' }}>Monto</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'right' }}>Saldo</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'center' }}>Cuotas</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'center' }}>Estado</th>
                <th style={{ padding: '0.7rem 0.9rem', textAlign: 'right' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr><td colSpan={8} style={{ padding: '2.5rem', textAlign: 'center', color: '#94a3b8' }}>{emptyMsg}</td></tr>
              ) : (
                rows.map((l) => {
                  const b = STATUS_BADGE[l.status] || { bg: '#f1f5f9', fg: '#334155', label: l.status };
                  return (
                    <tr key={l.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.65rem 0.9rem', fontWeight: 800, color: '#1d4ed8', whiteSpace: 'nowrap' }}>{l.reference}</td>
                      <td style={{ padding: '0.65rem 0.9rem', fontWeight: 700, color: '#0f172a' }}>
                        {l.borrower_name || 'Titular'}
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{l.borrower_position || ''}</div>
                      </td>
                      <td style={{ padding: '0.65rem 0.9rem', color: '#475569' }}>{l.salon_name || '-'}</td>
                      <td style={{ padding: '0.65rem 0.9rem', textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>{fmtMoney(l.approved_amount || l.requested_amount)}</td>
                      <td style={{ padding: '0.65rem 0.9rem', textAlign: 'right', fontWeight: 800, color: '#1e3a8a', whiteSpace: 'nowrap' }}>{fmtMoney(l.total_balance)}</td>
                      <td style={{ padding: '0.65rem 0.9rem', textAlign: 'center' }}>{l.paid_installments_count || 0}/{l.installment_count || 0}</td>
                      <td style={{ padding: '0.65rem 0.9rem', textAlign: 'center' }}>
                        <span style={{ background: b.bg, color: b.fg, padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800, whiteSpace: 'nowrap' }}>{b.label}</span>
                      </td>
                      <td style={{ padding: '0.65rem 0.9rem', textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => openLoanDetail(l.id)}
                          style={{ padding: '0.35rem 0.75rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                        >
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {showFooterTotal && rows.length > 0 && (
              <tfoot>
                <tr style={{ background: '#0f172a', color: '#fff', fontWeight: 900 }}>
                  <td colSpan={4} style={{ padding: '0.75rem 0.9rem' }}>Total pendiente ({rows.length} préstamo(s)):</td>
                  <td style={{ padding: '0.75rem 0.9rem', textAlign: 'right' }}>{fmtMoney(totalPending)}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    );
  };

  const getRequestStatuses = (stage) => {
    if (stage === 'review') return REQUEST_REVIEW_STATUSES;
    if (stage === 'pending_disbursement') return REQUEST_PENDING_DISB_STATUSES;
    if (stage === 'ready_transfer') return REQUEST_READY_TRANSFER_STATUSES;
    return REQUEST_ALL_STATUSES;
  };

  const requestCounts = {
    all: loans.filter((l) => REQUEST_ALL_STATUSES.includes(l.status)).length,
    review: loans.filter((l) => REQUEST_REVIEW_STATUSES.includes(l.status)).length,
    pending_disbursement: loans.filter((l) => REQUEST_PENDING_DISB_STATUSES.includes(l.status)).length,
    ready_transfer: loans.filter((l) => REQUEST_READY_TRANSFER_STATUSES.includes(l.status)).length
  };

  const requestFilters = [
    { id: 'all', label: 'Todas', count: requestCounts.all },
    { id: 'review', label: 'Por evaluar', count: requestCounts.review },
    { id: 'pending_disbursement', label: 'Pendientes de desembolso', count: requestCounts.pending_disbursement },
    { id: 'ready_transfer', label: 'Listas para transferir', count: requestCounts.ready_transfer }
  ];

  const activeStage = requestFilters.some((f) => f.id === stageParam) ? stageParam : 'all';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>
      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '0.75rem 1rem', borderRadius: '12px', fontSize: '0.82rem', fontWeight: 700 }}>
          {error}
        </div>
      )}

      {selectedLoanId ? (
        <PrestaleDetailDrawer
          loanId={selectedLoanId}
          onBack={() => setSelectedLoanId(null)}
          onChanged={loadCore}
        />
      ) : (
        <>
          {activeTab === 'summary' && (
            <PrestaleSummaryTab
              summary={summary}
              loans={loans}
              salons={salons}
              salonFilter={salonFilter}
              setSalonFilter={setSalonFilter}
              loading={loading}
              onRefresh={loadCore}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'requests' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Solicitudes</h2>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                    Evalúa solicitudes, da seguimiento a aprobadas pendientes de código OTP en tablet y confirma transferencias autorizadas.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input type="text" placeholder="Buscar titular o ref..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ padding: '0.5rem 0.7rem 0.5rem 2rem', borderRadius: '9px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
                  </div>
                  <button type="button" onClick={loadCore} style={{ padding: '0.5rem 0.85rem', borderRadius: '9px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <RefreshCw size={14} /> Actualizar
                  </button>
                  <button type="button" onClick={() => { setManualErr(''); setShowManualModal(true); }} style={{ padding: '0.5rem 1rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '9px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Plus size={16} /> Nueva solicitud manual
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {requestFilters.map((f) => {
                  const isActive = activeStage === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSearchParams(f.id === 'all' ? { tab: 'requests' } : { tab: 'requests', stage: f.id })}
                      style={{
                        padding: '0.45rem 0.9rem',
                        borderRadius: '999px',
                        border: isActive ? '1px solid #1d4ed8' : '1px solid #cbd5e1',
                        background: isActive ? '#1d4ed8' : '#fff',
                        color: isActive ? '#fff' : '#334155',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.45rem'
                      }}
                    >
                      <span>{f.label}</span>
                      <span
                        style={{
                          padding: '0.08rem 0.45rem',
                          borderRadius: '999px',
                          fontSize: '0.72rem',
                          background: isActive ? 'rgba(255,255,255,0.22)' : '#f1f5f9',
                          color: isActive ? '#fff' : '#475569'
                        }}
                      >
                        {f.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {renderLoanTable(
                filterList(getRequestStatuses(activeStage)),
                activeStage === 'pending_disbursement' || activeStage === 'ready_transfer'
                  ? 'No hay solicitudes pendientes de desembolso o transferencia.'
                  : 'No hay solicitudes pendientes en este momento.'
              )}
            </div>
          )}

          {activeTab === 'active' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Préstamos activos</h2>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>Cartera vigente con saldos separados entre capital e intereses.</p>
                </div>
                <button type="button" onClick={loadCore} style={{ padding: '0.45rem 0.85rem', borderRadius: '9px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <RefreshCw size={14} /> Actualizar
                </button>
              </div>
              {renderLoanTable(filterList(['ACTIVE']), 'No hay préstamos activos todavía.', true)}
            </div>
          )}

          {activeTab === 'next_payroll' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>
                  Próxima quincena {nextPayroll.dueDate ? `· ${nextPayroll.dueDate}` : ''}
                </h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>Cuotas programadas para integración con Descuentos → Nómina → Volante.</p>
              </div>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ background: '#1e3a8a', color: '#fff' }}>
                      <th style={{ padding: '0.7rem 0.9rem', textAlign: 'left' }}>Empleado</th>
                      <th style={{ padding: '0.7rem 0.9rem', textAlign: 'left' }}>Referencia</th>
                      <th style={{ padding: '0.7rem 0.9rem', textAlign: 'center' }}>Cuota #</th>
                      <th style={{ padding: '0.7rem 0.9rem', textAlign: 'right' }}>Capital</th>
                      <th style={{ padding: '0.7rem 0.9rem', textAlign: 'right' }}>Interés</th>
                      <th style={{ padding: '0.7rem 0.9rem', textAlign: 'right' }}>Total Cuota</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(nextPayroll.items || []).length === 0 ? (
                      <tr><td colSpan={6} style={{ padding: '2.5rem', textAlign: 'center', color: '#94a3b8' }}>No hay cuotas programadas para la próxima quincena.</td></tr>
                    ) : (
                      nextPayroll.items.map((i) => {
                        const remCap = Math.max(0, Number(i.capital_amount) - Number(i.paid_capital || 0));
                        const remInt = Math.max(0, Number(i.interest_amount) - Number(i.paid_interest || 0));
                        return (
                          <tr key={i.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.65rem 0.9rem', fontWeight: 700 }}>{i.employee_name || 'Empleado'}</td>
                            <td style={{ padding: '0.65rem 0.9rem', color: '#1d4ed8', fontWeight: 700 }}>{i.reference}</td>
                            <td style={{ padding: '0.65rem 0.9rem', textAlign: 'center' }}>#{i.installment_number}</td>
                            <td style={{ padding: '0.65rem 0.9rem', textAlign: 'right' }}>{fmtMoney(remCap)}</td>
                            <td style={{ padding: '0.65rem 0.9rem', textAlign: 'right' }}>{fmtMoney(remInt)}</td>
                            <td style={{ padding: '0.65rem 0.9rem', textAlign: 'right', fontWeight: 900 }}>{fmtMoney(remCap + remInt)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {(nextPayroll.items || []).length > 0 && (
                    <tfoot>
                      <tr style={{ background: '#0f172a', color: '#fff', fontWeight: 900 }}>
                        <td colSpan={3} style={{ padding: '0.75rem 0.9rem' }}>TOTAL PRÓXIMA QUINCENA:</td>
                        <td style={{ padding: '0.75rem 0.9rem', textAlign: 'right' }}>{fmtMoney(nextPayroll.totals.capital)}</td>
                        <td style={{ padding: '0.75rem 0.9rem', textAlign: 'right' }}>{fmtMoney(nextPayroll.totals.interest)}</td>
                        <td style={{ padding: '0.75rem 0.9rem', textAlign: 'right' }}>{fmtMoney(nextPayroll.totals.total)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}

          {activeTab === 'audit' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Auditoría</h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>Bitácora inalterable de operaciones, OTPs, aprobaciones, transferencias y reversiones.</p>
              </div>
              <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <thead>
                    <tr style={{ background: '#1e3a8a', color: '#fff' }}>
                      <th style={{ padding: '0.6rem 0.85rem', textAlign: 'left' }}>Fecha</th>
                      <th style={{ padding: '0.6rem 0.85rem', textAlign: 'left' }}>Evento</th>
                      <th style={{ padding: '0.6rem 0.85rem', textAlign: 'left' }}>Descripción</th>
                      <th style={{ padding: '0.6rem 0.85rem', textAlign: 'left' }}>Responsable</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.length === 0 ? (
                      <tr><td colSpan={4} style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8' }}>Sin eventos de auditoría registrados aún.</td></tr>
                    ) : (
                      auditLogs.map((a) => (
                        <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.55rem 0.85rem', whiteSpace: 'nowrap' }}>{new Date(a.created_at).toLocaleString('es-DO')}</td>
                          <td style={{ padding: '0.55rem 0.85rem', fontWeight: 800, color: '#1e3a8a' }}>{AUDIT_EVENT_LABELS[a.event_type] || a.event_type}</td>
                          <td style={{ padding: '0.55rem 0.85rem' }}>{a.description}</td>
                          <td style={{ padding: '0.55rem 0.85rem', color: '#475569' }}>{a.actor_name}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Histórico</h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>Préstamos liquidados, rechazados y cancelados conservados para trazabilidad.</p>
              </div>
              {renderLoanTable(filterList(['LIQUIDATED', 'REJECTED', 'CANCELLED']), 'Aún no hay préstamos en el histórico.')}
            </div>
          )}

          {activeTab === 'config' && (
            <PrestaleConfigTab initialSubTab={subParam === 'fund' ? 'fund' : 'policies'} />
          )}
        </>
      )}

      {/* Manual Request Modal */}
      {showManualModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 10040, background: 'rgba(15,23,42,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <form onSubmit={handleCreateManual} style={{ background: '#fff', borderRadius: '20px', padding: '1.5rem', width: '100%', maxWidth: '460px', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900 }}>Nueva solicitud manual</h3>
            {manualErr && <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '0.6rem 0.8rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 700 }}>{manualErr}</div>}

            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, marginBottom: '0.25rem' }}>Tipo de solicitante</label>
              <select value={manualForm.borrower_type} onChange={(e) => setManualForm({ ...manualForm, borrower_type: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                <option value="employee">Empleado activo</option>
                <option value="external">Persona externa (requiere validación jurídica)</option>
              </select>
            </div>

            {manualForm.borrower_type === 'employee' ? (
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, marginBottom: '0.25rem' }}>Empleado</label>
                <select required value={manualForm.employee_id} onChange={(e) => setManualForm({ ...manualForm, employee_id: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                  <option value="">Selecciona un colaborador...</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.nombre}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', padding: '0.75rem', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 700 }}>
                La cartera externa permanece deshabilitada por política hasta validación jurídica.
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, marginBottom: '0.25rem' }}>Monto (RD$)</label>
                <input type="number" required min="500" step="100" value={manualForm.amount} onChange={(e) => setManualForm({ ...manualForm, amount: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, marginBottom: '0.25rem' }}>Plazo (meses)</label>
                <input type="number" required min="1" max="12" value={manualForm.term_months} onChange={(e) => setManualForm({ ...manualForm, term_months: e.target.value })} style={{ width: '100%', padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', marginTop: '0.35rem' }}>
              <button type="button" onClick={() => setShowManualModal(false)} style={{ padding: '0.6rem 1rem', borderRadius: '9px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
              <button type="submit" disabled={manualBusy} style={{ padding: '0.6rem 1.2rem', borderRadius: '9px', border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>
                {manualBusy ? 'Creando...' : 'Crear borrador'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
