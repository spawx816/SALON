import React from 'react';
import * as XLSX from 'xlsx';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend
} from 'recharts';
import { RefreshCw, FileSpreadsheet, ArrowRight } from 'lucide-react';

const fmtMoney = (v) =>
  `RD$ ${Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function PrestaleSummaryTab({
  summary,
  loans,
  salons,
  salonFilter,
  setSalonFilter,
  loading,
  onRefresh,
  onNavigate
}) {
  const kpis = summary?.kpis || {};
  const nextPayroll = summary?.nextPayroll || {};
  const projection = summary?.projection || [];
  const fund = summary?.fund || {};

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const kpiRows = [
      ['PRÉSTALE · RESUMEN DE CARTERA'],
      ['Fecha', new Date().toLocaleString('es-DO')],
      [],
      ['Indicador', 'Valor (RD$)'],
      ['Capital desembolsado', Number(kpis.capitalDisbursed || 0)],
      ['Capital recuperado', Number(kpis.capitalRecovered || 0)],
      ['Capital pendiente', Number(kpis.capitalPending || 0)],
      ['Intereses cobrados', Number(kpis.interestCollected || 0)],
      ['Intereses pendientes', Number(kpis.interestPending || 0)],
      ['Saldo total pendiente', Number(kpis.totalPending || 0)],
      ['Fondo disponible', Number(fund.available || 0)],
      ['Próxima quincena - Capital', Number(nextPayroll.capital || 0)],
      ['Próxima quincena - Interés', Number(nextPayroll.interest || 0)],
      ['Próxima quincena - Total', Number(nextPayroll.total || 0)]
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(kpiRows), 'Resumen');

    const loanRows = [
      ['Referencia', 'Titular', 'Tipo', 'Sucursal', 'Estado', 'Monto', 'Plazo (m)', 'Interés Total', 'Total a Pagar', 'Saldo Capital', 'Saldo Interés', 'Saldo Total']
    ];
    (loans || []).forEach((l) => {
      loanRows.push([
        l.reference,
        l.borrower_name || '',
        l.borrower_type,
        l.salon_name || '',
        l.status,
        Number(l.approved_amount || l.requested_amount || 0),
        Number(l.term_months || 0),
        Number(l.total_interest || 0),
        Number(l.total_payable || 0),
        Number(l.capital_balance || 0),
        Number(l.interest_balance || 0),
        Number(l.total_balance || 0)
      ]);
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(loanRows), 'Cartera');
    XLSX.writeFile(wb, `Prestale_Resumen_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const kpiCards = [
    { label: 'Capital desembolsado', value: fmtMoney(kpis.capitalDisbursed), color: '#0f172a', tab: 'active' },
    { label: 'Capital recuperado', value: fmtMoney(kpis.capitalRecovered), color: '#047857', tab: 'active' },
    { label: 'Capital pendiente', value: fmtMoney(kpis.capitalPending), color: '#1d4ed8', tab: 'active' },
    { label: 'Intereses cobrados', value: fmtMoney(kpis.interestCollected), color: '#047857', tab: 'active' },
    { label: 'Intereses pendientes', value: fmtMoney(kpis.interestPending), color: '#d97706', tab: 'active' },
    { label: 'Saldo total pendiente', value: fmtMoney(kpis.totalPending), color: '#1e3a8a', tab: 'active' }
  ];

  const indicatorPills = [
    { label: 'Activos', val: kpis.activeCount || 0, tab: 'active', bg: '#eff6ff', fg: '#1d4ed8' },
    { label: 'Liquidados', val: kpis.liquidatedCount || 0, tab: 'history', bg: '#ecfdf5', fg: '#047857' },
    { label: 'Solicitudes pendientes', val: kpis.pendingRequestsCount || 0, tab: 'requests', bg: '#fef3c7', fg: '#b45309' },
    { label: 'Desembolsos pendientes', val: kpis.pendingDisbursementsCount || 0, tab: 'disbursements', bg: '#dbeafe', fg: '#1e40af' },
    { label: 'Cuotas vencidas', val: kpis.overdueInstallmentsCount || 0, tab: 'next_payroll', bg: '#fee2e2', fg: '#b91c1c' },
    { label: 'Suspendidas', val: kpis.suspendedInstallmentsCount || 0, tab: 'active', bg: '#f1f5f9', fg: '#475569' },
    { label: 'Fondo disponible', val: fmtMoney(fund.available), tab: 'fund', bg: '#ecfdf5', fg: '#065f46' }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header & Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Resumen general</h2>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
            Vista central de cartera, recuperación y proyección financiera.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <select
            value={salonFilter}
            onChange={(e) => setSalonFilter(e.target.value)}
            style={{ padding: '0.5rem 0.75rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '0.82rem', fontWeight: 700 }}
          >
            <option value="all">Todas las sucursales</option>
            {(salons || []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={onRefresh}
            style={{ padding: '0.5rem 0.85rem', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualizar
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            style={{ padding: '0.5rem 0.95rem', borderRadius: '10px', border: 'none', background: '#047857', color: '#fff', fontSize: '0.82rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
          >
            <FileSpreadsheet size={15} /> Exportar Excel
          </button>
        </div>
      </div>

      {/* 6 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.85rem' }}>
        {kpiCards.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => onNavigate(c.tab)}
            style={{ textAlign: 'left', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.2rem', cursor: 'pointer', boxShadow: '0 2px 6px rgba(15,23,42,0.03)' }}
          >
            <span style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px' }}>{c.label}</span>
            <span style={{ display: 'block', marginTop: '0.35rem', fontSize: '1.35rem', fontWeight: 900, color: c.color }}>{c.value}</span>
          </button>
        ))}
      </div>

      {/* Blue Hero Next Quincena Card */}
      <button
        type="button"
        onClick={() => onNavigate('next_payroll')}
        style={{ width: '100%', textAlign: 'left', background: 'linear-gradient(135deg, #1d4ed8 0%, #1e3a8a 100%)', color: '#fff', border: 'none', borderRadius: '18px', padding: '1.35rem 1.5rem', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', boxShadow: '0 10px 24px rgba(29,78,216,0.22)' }}
      >
        <div>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#bfdbfe' }}>
            Próxima quincena {nextPayroll.dueDate ? `· ${nextPayroll.dueDate}` : '(sin cuotas programadas)'}
          </div>
          <div style={{ fontSize: '2rem', fontWeight: 900, margin: '0.2rem 0' }}>{fmtMoney(nextPayroll.total)}</div>
          <div style={{ fontSize: '0.82rem', color: '#dbeafe', fontWeight: 600 }}>
            Capital {fmtMoney(nextPayroll.capital)} &nbsp;|&nbsp; Interés {fmtMoney(nextPayroll.interest)} &nbsp;|&nbsp; {nextPayroll.count || 0} cuota(s)
          </div>
        </div>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', background: 'rgba(255,255,255,0.16)', padding: '0.55rem 0.9rem', borderRadius: '10px', fontSize: '0.82rem', fontWeight: 800 }}>
          Ver programación <ArrowRight size={15} />
        </span>
      </button>

      {/* Secondary Navigable Indicators */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
        {indicatorPills.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => onNavigate(p.tab)}
            style={{ background: p.bg, color: p.fg, border: '1px solid rgba(15,23,42,0.06)', borderRadius: '999px', padding: '0.45rem 0.85rem', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
          >
            <span>{p.label}:</span>
            <span>{p.val}</span>
          </button>
        ))}
      </div>

      {/* Recovery Projection Chart */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '18px', padding: '1.25rem' }}>
        <div style={{ marginBottom: '0.75rem' }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, color: '#0f172a' }}>Proyección de recuperación</h3>
          <p style={{ margin: '0.15rem 0 0', fontSize: '0.76rem', color: '#64748b' }}>
            Capital e intereses esperados por fecha de vencimiento quincenal.
          </p>
        </div>

        {projection.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
            No hay cuotas proyectadas aún. Se mostrarán automáticamente al confirmar transferencias bancarias.
          </div>
        ) : (
          <div style={{ width: '100%', height: '280px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projection}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="due_date" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip formatter={(val) => fmtMoney(val)} />
                <Legend />
                <Bar dataKey="capital" name="Capital" stackId="a" fill="#1d4ed8" radius={[0, 0, 0, 0]} />
                <Bar dataKey="interest" name="Interés" stackId="a" fill="#60a5fa" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
