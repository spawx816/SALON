import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard, FileCheck2, Landmark, Briefcase, CalendarClock,
  UserCheck, Wallet, ShieldCheck, History, Settings, Plus, Search, RefreshCw
} from 'lucide-react';
import { prestaleService } from '../../utils/prestaleService';
import { dataService } from '../../utils/dataService';
import PrestaleSummaryTab from './PrestaleSummaryTab';
import PrestaleDetailDrawer from './PrestaleDetailDrawer';
import { PrestaleFundTab, PrestaleConfigTab } from './PrestaleFundAndConfigTabs';

const fmtMoney = (v) =>
  `RD$ ${Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_BADGE = {
  DRAFT: { bg: '#f1f5f9', fg: '#475569', label: 'Borrador' },
  PENDING_REVIEW: { bg: '#fef3c7', fg: '#92400e', label: 'Pendiente' },
  CORRECTION_REQUESTED: { bg: '#ffedd5', fg: '#9a3412', label: 'Corrección' },
  APPROVED_RESERVED: { bg: '#dbeafe', fg: '#1e40af', label: 'Aprobado' },
  DISBURSEMENT_AUTHORIZED: { bg: '#e0e7ff', fg: '#3730a3', label: 'Autorizado' },
  ACTIVE: { bg: '#dcfce7', fg: '#166534', label: 'Activo' },
  LIQUIDATED: { bg: '#ecfdf5', fg: '#065f46', label: 'Liquidado' },
  REJECTED: { bg: '#fee2e2', fg: '#991b1b', label: 'Rechazado' },
  CANCELLED: { bg: '#f1f5f9', fg: '#64748b', label: 'Cancelado' }
};

const NAV_ITEMS = [
  { id: 'summary', label: 'Resumen general', icon: LayoutDashboard },
  { id: 'requests', label: 'Solicitudes', icon: FileCheck2 },
  { id: 'disbursements', label: 'Desembolsos', icon: Landmark },
  { id: 'active', label: 'Préstamos activos', icon: Briefcase },
  { id: 'next_payroll', label: 'Próxima quincena', icon: CalendarClock },
  { id: 'detail', label: 'Detalle por empleado', icon: UserCheck },
  { id: 'fund', label: 'Fondo de préstamos', icon: Wallet },
  { id: 'audit', label: 'Auditoría', icon: ShieldCheck },
  { id: 'history', label: 'Histórico', icon: History },
  { id: 'config', label: 'Configuración', icon: Settings }
];

export default function PrestaleAdminModule() {
  const [activeTab, setActiveTab] = useState('summary');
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
    if (activeTab === 'audit') {
      prestaleService.getAuditLogs(150).then((rows) => setAuditLogs(Array.isArray(rows) ? rows : [])).catch((e) => setError(e.message));
    }
  }, [activeTab]);

  const openLoanDetail = (loanId) => {
    setSelectedLoanId(loanId);
    setActiveTab('detail');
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

  return (
    <div style={{ display: 'flex', minHeight: 'calc(100vh - 100px)', background: '#f1f5f9', borderRadius: '20px', overflow: 'hidden', border: '1px solid #cbd5e1', boxShadow: '0 8px 30px rgba(15,23,42,0.06)' }}>
      {/* Blue Préstale Sidebar (PDF v4.0) */}
      <aside style={{ width: '235px', background: 'linear-gradient(180deg, #1e3a8a 0%, #0f172a 100%)', color: '#fff', padding: '1.25rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.3rem', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0 0.5rem 1.1rem', borderBottom: '1px solid rgba(255,255,255,0.12)', marginBottom: '0.5rem' }}>
          <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#2563eb', color: '#fff', fontWeight: 900, fontSize: '1.15rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>P</div>
          <div>
            <div style={{ fontWeight: 900, fontSize: '1.05rem', lineHeight: 1.1 }}>Préstale</div>
            <div style={{ fontSize: '0.66rem', color: '#93c5fd' }}>Cartera & Fondo v4.0</div>
          </div>
        </div>

        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.65rem 0.85rem',
                borderRadius: '10px',
                border: 'none',
                background: active ? '#2563eb' : 'transparent',
                color: active ? '#fff' : '#cbd5e1',
                fontWeight: active ? 800 : 600,
                fontSize: '0.82rem',
                cursor: 'pointer',
                textAlign: 'left'
              }}
            >
              <Icon size={16} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </aside>

      {/* Main Content */}
      <main style={{ flex: 1, padding: '1.5rem', overflowY: 'auto', minWidth: 0 }}>
        {error && (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '0.75rem 1rem', borderRadius: '12px', marginBottom: '1rem', fontSize: '0.82rem', fontWeight: 700 }}>
            {error}
          </div>
        )}

        {activeTab === 'summary' && (
          <PrestaleSummaryTab
            summary={summary}
            loans={loans}
            salons={salons}
            salonFilter={salonFilter}
            setSalonFilter={setSalonFilter}
            loading={loading}
            onRefresh={loadCore}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        )}

        {activeTab === 'requests' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Solicitudes</h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>Evalúa expedientes completos enviados desde Préstame o crea solicitudes manuales.</p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative' }}>
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                  <input type="text" placeholder="Buscar titular o ref..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ padding: '0.5rem 0.7rem 0.5rem 2rem', borderRadius: '9px', border: '1px solid #cbd5e1', fontSize: '0.8rem' }} />
                </div>
                <button type="button" onClick={() => { setManualErr(''); setShowManualModal(true); }} style={{ padding: '0.5rem 1rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '9px', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Plus size={16} /> Nueva solicitud manual
                </button>
              </div>
            </div>
            {renderLoanTable(filterList(['PENDING_REVIEW', 'CORRECTION_REQUESTED', 'DRAFT']), 'No hay solicitudes pendientes en este momento.')}
          </div>
        )}

        {activeTab === 'disbursements' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Desembolsos pendientes</h2>
              <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                Confirma transferencias bancarias únicamente en préstamos autorizados mediante OTP por el empleado.
              </p>
            </div>
            {renderLoanTable(filterList(['DISBURSEMENT_AUTHORIZED', 'APPROVED_RESERVED']), 'No hay desembolsos pendientes de transferencia.')}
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

        {activeTab === 'detail' && (
          selectedLoanId ? (
            <PrestaleDetailDrawer
              loanId={selectedLoanId}
              onBack={() => setActiveTab('active')}
              onChanged={loadCore}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Detalle por empleado</h2>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>Selecciona cualquier préstamo para ver su expediente, calendario, abonos y auditoría.</p>
              {renderLoanTable(loans, 'Aún no hay préstamos registrados.')}
            </div>
          )
        )}

        {activeTab === 'fund' && <PrestaleFundTab />}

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
                        <td style={{ padding: '0.55rem 0.85rem', fontWeight: 800, color: '#1e3a8a' }}>{a.event_type}</td>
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

        {activeTab === 'config' && <PrestaleConfigTab />}
      </main>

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
