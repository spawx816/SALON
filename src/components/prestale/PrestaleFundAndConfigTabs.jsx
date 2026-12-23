import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, AlertTriangle, Save, Landmark, Shield } from 'lucide-react';
import { prestaleService } from '../../utils/prestaleService';

const fmtMoney = (v) =>
  `RD$ ${Number(v || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const FUND_MOV_LABELS = {
  CONTRIBUTION: 'Aporte de capital',
  WITHDRAWAL: 'Retiro de fondo',
  RESERVE: 'Reserva por aprobación',
  RELEASE_RESERVE: 'Liberación de reserva',
  DISBURSEMENT: 'Desembolso',
  CAPITAL_RECOVERY: 'Recuperación de capital',
  INTEREST_INCOME: 'Ingreso por intereses',
  REINVESTMENT: 'Reinversión',
  REVERSAL: 'Reversión'
};

const TEMPLATE_VARS = [
  '{{empresa_nombre}}', '{{empresa_rnc}}', '{{empleado_nombre}}', '{{empleado_cedula}}',
  '{{empleado_direccion}}', '{{empleado_posicion}}', '{{sucursal}}', '{{correo_empleado}}',
  '{{cuenta_bancaria_mascara}}', '{{referencia}}', '{{monto_solicitado}}', '{{plazo_meses}}',
  '{{cantidad_cuotas}}', '{{frecuencia_pago}}', '{{tasa_mensual}}', '{{interes_total}}',
  '{{total_pagar}}', '{{cuota_quincenal}}', '{{capital_cuota}}', '{{interes_cuota}}', '{{fecha_actual}}'
];

export function PrestaleFundTab({ embedded = false }) {
  const [fundData, setFundData] = useState({ fund: {}, movements: [] });
  const [coverage, setCoverage] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [movType, setMovType] = useState('CONTRIBUTION');
  const [movAmt, setMovAmt] = useState('');
  const [movRef, setMovRef] = useState('');
  const [movNotes, setMovNotes] = useState('');
  const [editingProf, setEditingProf] = useState(null);
  const [profForm, setProfForm] = useState({ bank_name: '', account_type: 'Ahorros', account_number: '', account_holder_name: '', verified_email: '', bank_verified: true });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [f, c, p] = await Promise.all([
        prestaleService.getFund(),
        prestaleService.getCoverage(),
        prestaleService.getEmployeeProfiles()
      ]);
      setFundData(f || { fund: {}, movements: [] });
      setCoverage(Array.isArray(c) ? c : []);
      setProfiles(Array.isArray(p) ? p : []);
    } catch (e) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const handleAddMovement = async (e) => {
    e.preventDefault();
    setErr(''); setMsg(''); setBusy(true);
    try {
      await prestaleService.addFundMovement({ movement_type: movType, amount: Number(movAmt), reference: movRef, notes: movNotes });
      setMovAmt(''); setMovRef(''); setMovNotes('');
      setMsg('Movimiento del fondo registrado.');
      await loadAll();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!editingProf) return;
    setErr(''); setMsg(''); setBusy(true);
    try {
      await prestaleService.updateEmployeeProfile(editingProf.employee_id, profForm);
      setEditingProf(null);
      setMsg('Perfil bancario y correo actualizados (cifrado AES-256).');
      await loadAll();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const fund = fundData.fund || {};
  const totalBase = Math.max(1, Number(fund.total_assigned || 0) + Number(fund.total_reinvested || 0) - Number(fund.total_withdrawn || 0));
  const pctActive = Math.min(100, Math.round((Number(fund.total_disbursed_active || 0) / totalBase) * 100));
  const pctReserved = Math.min(100 - pctActive, Math.round((Number(fund.total_reserved || 0) / totalBase) * 100));
  const pctAvail = Math.max(0, 100 - pctActive - pctReserved);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {!embedded && (
        <div>
          <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Fondo de préstamos y cobertura laboral</h2>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>Controla capital disponible, exposición frente a prestaciones y cuentas bancarias verificadas.</p>
        </div>
      )}

      {err && <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '0.7rem 1rem', borderRadius: '10px', fontSize: '0.82rem', fontWeight: 700 }}><AlertTriangle size={14} style={{ display: 'inline', marginRight: 6 }} />{err}</div>}
      {msg && <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', padding: '0.7rem 1rem', borderRadius: '10px', fontSize: '0.82rem', fontWeight: 700 }}><CheckCircle2 size={14} style={{ display: 'inline', marginRight: 6 }} />{msg}</div>}

      {/* Fund Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem' }}>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>Fondo asignado</span>
          <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#0f172a' }}>{fmtMoney(fund.total_assigned)}</div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>Capital pendiente</span>
          <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#1d4ed8' }}>{fmtMoney(fund.total_disbursed_active)}</div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 700 }}>Capital reservado</span>
          <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#d97706' }}>{fmtMoney(fund.total_reserved)}</div>
        </div>
        <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '16px', padding: '1rem' }}>
          <span style={{ fontSize: '0.7rem', color: '#065f46', fontWeight: 700 }}>Disponible</span>
          <div style={{ fontSize: '1.3rem', fontWeight: 900, color: '#047857' }}>{fmtMoney(fund.available)}</div>
        </div>
      </div>

      {/* Distribution bar */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.25rem' }}>
        <div style={{ fontSize: '0.82rem', fontWeight: 800, marginBottom: '0.5rem' }}>Distribución del fondo</div>
        <div style={{ display: 'flex', height: '16px', borderRadius: '999px', overflow: 'hidden', background: '#e2e8f0' }}>
          <div style={{ width: `${pctActive}%`, background: '#1d4ed8' }} title={`Activo ${pctActive}%`} />
          <div style={{ width: `${pctReserved}%`, background: '#d97706' }} title={`Reservado ${pctReserved}%`} />
          <div style={{ width: `${pctAvail}%`, background: '#16a34a' }} title={`Disponible ${pctAvail}%`} />
        </div>
        <div style={{ display: 'flex', gap: '1rem', fontSize: '0.74rem', color: '#475569', marginTop: '0.45rem', fontWeight: 700 }}>
          <span>🔵 Colocado ({pctActive}%)</span>
          <span>🟡 Reservado ({pctReserved}%)</span>
          <span>🟢 Disponible ({pctAvail}%)</span>
        </div>
      </div>

      {/* Add Fund Movement */}
      <form onSubmit={handleAddMovement} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.25rem' }}>
        <h4 style={{ margin: '0 0 0.7rem', fontSize: '0.9rem', fontWeight: 900 }}>Registrar movimiento del fondo</h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.6rem' }}>
          <select value={movType} onChange={(e) => setMovType(e.target.value)} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontWeight: 700 }}>
            <option value="CONTRIBUTION">Aporte de capital</option>
            <option value="REINVESTMENT">Reinversión autorizada</option>
            <option value="WITHDRAWAL">Retiro de fondo</option>
          </select>
          <input type="number" step="0.01" min="1" required placeholder="Monto RD$" value={movAmt} onChange={(e) => setMovAmt(e.target.value)} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <input type="text" placeholder="Referencia" value={movRef} onChange={(e) => setMovRef(e.target.value)} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <input type="text" placeholder="Notas" value={movNotes} onChange={(e) => setMovNotes(e.target.value)} style={{ padding: '0.55rem', borderRadius: '8px', border: '1px solid #cbd5e1' }} />
          <button type="submit" disabled={busy} style={{ padding: '0.55rem 1rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 800, cursor: 'pointer' }}>Registrar</button>
        </div>
      </form>

      {/* Labor Coverage Monitor */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1rem 1.25rem' }}>
        <h4 style={{ margin: '0 0 0.7rem', fontSize: '0.9rem', fontWeight: 900 }}>Cobertura laboral estimada (préstamos activos)</h4>
        {coverage.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.82rem', color: '#94a3b8' }}>No hay préstamos activos para evaluar cobertura.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {coverage.map((c) => (
              <div key={c.employee_id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.2rem' }}>
                  <span>{c.nombre} (Deuda: {fmtMoney(c.capital_balance)})</span>
                  <span style={{ color: c.alert ? '#dc2626' : '#047857' }}>{c.coverage_pct}% {c.alert ? '⚠️' : '✓'}</span>
                </div>
                <div style={{ height: '8px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.min(100, c.coverage_pct)}%`, height: '100%', background: c.alert ? '#dc2626' : '#16a34a' }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Employee Bank Profiles */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
        <div style={{ padding: '0.9rem 1.25rem', borderBottom: '1px solid #f1f5f9', fontWeight: 900, fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Landmark size={16} color="#1d4ed8" /> Cuentas bancarias y correos verificados ({profiles.length} activos)
        </div>
        {editingProf && (
          <form onSubmit={handleSaveProfile} style={{ padding: '1rem 1.25rem', background: '#eff6ff', borderBottom: '1px solid #bfdbfe' }}>
            <div style={{ fontWeight: 800, marginBottom: '0.6rem', color: '#1e3a8a' }}>Editar datos bancarios: {editingProf.nombre}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.55rem', marginBottom: '0.6rem' }}>
              <input type="text" placeholder="Banco (ej: Banreservas)" value={profForm.bank_name} onChange={(e) => setProfForm({ ...profForm, bank_name: e.target.value })} style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #93c5fd' }} />
              <select value={profForm.account_type} onChange={(e) => setProfForm({ ...profForm, account_type: e.target.value })} style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #93c5fd' }}>
                <option value="Ahorros">Ahorros</option>
                <option value="Corriente">Corriente</option>
              </select>
              <input type="text" placeholder="Número de cuenta (cifrado)" value={profForm.account_number} onChange={(e) => setProfForm({ ...profForm, account_number: e.target.value })} style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #93c5fd' }} />
              <input type="email" placeholder="Correo verificado OTP" value={profForm.verified_email} onChange={(e) => setProfForm({ ...profForm, verified_email: e.target.value })} style={{ padding: '0.5rem', borderRadius: '8px', border: '1px solid #93c5fd' }} />
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: 700 }}>
                <input type="checkbox" checked={profForm.bank_verified} onChange={(e) => setProfForm({ ...profForm, bank_verified: e.target.checked })} />
                Cuenta verificada
              </label>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="submit" disabled={busy} style={{ padding: '0.5rem 1rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 800, cursor: 'pointer' }}>Guardar</button>
              <button type="button" onClick={() => setEditingProf(null)} style={{ padding: '0.5rem 1rem', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
            </div>
          </form>
        )}
        <div style={{ overflowX: 'auto', maxHeight: '340px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                <th style={{ padding: '0.55rem 0.9rem', textAlign: 'left' }}>Colaborador</th>
                <th style={{ padding: '0.55rem 0.9rem', textAlign: 'left' }}>Correo OTP</th>
                <th style={{ padding: '0.55rem 0.9rem', textAlign: 'left' }}>Banco / Cuenta</th>
                <th style={{ padding: '0.55rem 0.9rem', textAlign: 'center' }}>Acción</th>
              </tr>
            </thead>
            <tbody>
              {profiles.map((p) => (
                <tr key={p.employee_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '0.5rem 0.9rem', fontWeight: 700 }}>{p.nombre}<div style={{ fontSize: '0.68rem', color: '#64748b' }}>{p.posicion}</div></td>
                  <td style={{ padding: '0.5rem 0.9rem' }}>{p.verified_email || p.email || <span style={{ color: '#dc2626' }}>Sin correo</span>}</td>
                  <td style={{ padding: '0.5rem 0.9rem' }}>{p.bank_name ? `${p.bank_name} •••• ${p.account_last4} ${p.bank_verified ? '✅' : ''}` : <span style={{ color: '#94a3b8' }}>Sin registrar</span>}</td>
                  <td style={{ padding: '0.5rem 0.9rem', textAlign: 'center' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProf(p);
                        setProfForm({
                          bank_name: p.bank_name || '',
                          account_type: p.account_type || 'Ahorros',
                          account_number: '',
                          account_holder_name: p.account_holder_name || p.nombre,
                          verified_email: p.verified_email || p.email || '',
                          bank_verified: Boolean(p.bank_verified)
                        });
                      }}
                      style={{ padding: '0.3rem 0.65rem', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '7px', fontWeight: 800, fontSize: '0.72rem', cursor: 'pointer' }}
                    >
                      Configurar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fund Movements Table */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', overflow: 'hidden' }}>
        <div style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid #f1f5f9', fontWeight: 900, fontSize: '0.9rem' }}>Movimientos recientes del fondo</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                <th style={{ padding: '0.5rem 0.8rem', textAlign: 'left' }}>Fecha</th>
                <th style={{ padding: '0.5rem 0.8rem', textAlign: 'left' }}>Tipo</th>
                <th style={{ padding: '0.5rem 0.8rem', textAlign: 'left' }}>Referencia / Notas</th>
                <th style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>Monto</th>
                <th style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>Disponible después</th>
              </tr>
            </thead>
            <tbody>
              {(fundData.movements || []).length === 0 ? (
                <tr><td colSpan={5} style={{ padding: '1.5rem', textAlign: 'center', color: '#94a3b8' }}>Sin movimientos registrados.</td></tr>
              ) : (
                fundData.movements.map((m) => (
                  <tr key={m.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '0.5rem 0.8rem' }}>{new Date(m.created_at).toLocaleString('es-DO')}</td>
                    <td style={{ padding: '0.5rem 0.8rem', fontWeight: 800 }}>{FUND_MOV_LABELS[m.movement_type] || m.movement_type}</td>
                    <td style={{ padding: '0.5rem 0.8rem', color: '#64748b' }}>{m.reference || ''} {m.notes || ''}</td>
                    <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right', fontWeight: 800 }}>{fmtMoney(m.amount)}</td>
                    <td style={{ padding: '0.5rem 0.8rem', textAlign: 'right' }}>{fmtMoney(m.balance_after)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function PrestaleConfigTab({ initialSubTab = 'policies' }) {
  const [section, setSection] = useState(initialSubTab || 'policies');
  const [policy, setPolicy] = useState(null);
  const [versions, setVersions] = useState([]);
  const [tplTab, setTplTab] = useState('contract_template');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (initialSubTab) setSection(initialSubTab);
  }, [initialSubTab]);

  const loadPolicies = useCallback(async () => {
    try {
      const res = await prestaleService.getPolicies();
      setPolicy(res.active ? { ...res.active } : null);
      setVersions(res.versions || []);
    } catch (e) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => { loadPolicies(); }, [loadPolicies]);

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await prestaleService.savePolicy(policy);
      setMsg(`Nueva versión de política guardada (v${res.version}). Los préstamos vigentes no se alteran.`);
      await loadPolicies();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const sectionSwitcher = (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
      <div>
        <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>Configuración</h2>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
          Políticas, plantillas legales, fondo de préstamos, cobertura laboral y cuentas bancarias verificadas.
        </p>
      </div>
      <div style={{ display: 'flex', gap: '0.4rem', background: '#e2e8f0', padding: '0.3rem', borderRadius: '12px' }}>
        <button
          type="button"
          onClick={() => setSection('policies')}
          style={{
            padding: '0.45rem 0.95rem',
            borderRadius: '9px',
            border: 'none',
            background: section === 'policies' ? '#fff' : 'transparent',
            color: section === 'policies' ? '#1d4ed8' : '#475569',
            fontWeight: 800,
            fontSize: '0.8rem',
            cursor: 'pointer',
            boxShadow: section === 'policies' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none'
          }}
        >
          Políticas y Plantillas
        </button>
        <button
          type="button"
          onClick={() => setSection('fund')}
          style={{
            padding: '0.45rem 0.95rem',
            borderRadius: '9px',
            border: 'none',
            background: section === 'fund' ? '#fff' : 'transparent',
            color: section === 'fund' ? '#1d4ed8' : '#475569',
            fontWeight: 800,
            fontSize: '0.8rem',
            cursor: 'pointer',
            boxShadow: section === 'fund' ? '0 1px 4px rgba(15,23,42,0.08)' : 'none'
          }}
        >
          Fondo, Cobertura y Cuentas Bancarias
        </button>
      </div>
    </div>
  );

  if (section === 'fund') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        {sectionSwitcher}
        <PrestaleFundTab embedded />
      </div>
    );
  }

  if (!policy) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        {sectionSwitcher}
        <div style={{ padding: '2rem', color: '#64748b' }}>Cargando configuración de políticas...</div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {sectionSwitcher}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <p style={{ margin: 0, fontSize: '0.82rem', color: '#64748b' }}>
          Política activa: <strong>v{policy.version}</strong> ({versions.length} versión(es) histórica(s)). Guardar crea una nueva versión sin alterar contratos vigentes.
        </p>
        <button type="submit" disabled={busy} style={{ padding: '0.65rem 1.25rem', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 900, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Save size={16} /> {busy ? 'Guardando...' : 'Guardar nueva versión'}
        </button>
      </div>

      {err && <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '0.7rem 1rem', borderRadius: '10px', fontSize: '0.82rem', fontWeight: 700 }}>{err}</div>}
      {msg && <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', padding: '0.7rem 1rem', borderRadius: '10px', fontSize: '0.82rem', fontWeight: 700 }}>{msg}</div>}

      {/* Policy Parameters Grid */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem' }}>
        <h4 style={{ margin: '0 0 0.85rem', fontSize: '0.95rem', fontWeight: 900 }}>Parámetros de la política</h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem', fontSize: '0.8rem' }}>
          {[
            ['min_tenure_months', 'Antigüedad mínima (meses)'],
            ['salary_history_months', 'Histórico salarial (meses)'],
            ['monthly_interest_rate', 'Tasa mensual fija (%)'],
            ['max_term_months', 'Plazo máximo (meses)'],
            ['max_salary_installment_pct', 'Tope cuota / salario (%)'],
            ['coverage_ratio_pct', 'Cobertura laboral (%)'],
            ['min_amount', 'Monto mínimo (RD$)'],
            ['individual_max_amount', 'Tope individual (RD$)'],
            ['max_simultaneous_loans', 'Préstamos simultáneos máx.'],
            ['otp_ttl_minutes', 'Caducidad OTP (minutos)'],
            ['otp_max_attempts', 'Intentos OTP máx.']
          ].map(([key, label]) => (
            <div key={key}>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.25rem' }}>{label}</label>
              <input
                type="number"
                step="0.01"
                value={policy[key] ?? ''}
                onChange={(e) => setPolicy({ ...policy, [key]: Number(e.target.value) })}
                style={{ width: '100%', padding: '0.5rem 0.65rem', borderRadius: '8px', border: '1px solid #cbd5e1', boxSizing: 'border-box' }}
              />
            </div>
          ))}
          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#475569', marginBottom: '0.25rem' }}>Frecuencia de pago</label>
            <select value={policy.payment_frequency || 'quincenal'} onChange={(e) => setPolicy({ ...policy, payment_frequency: e.target.value })} style={{ width: '100%', padding: '0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
              <option value="quincenal">Quincenal</option>
              <option value="mensual">Mensual</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '1rem', paddingTop: '0.9rem', borderTop: '1px solid #f1f5f9', fontSize: '0.82rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700 }}>
            <input type="checkbox" checked={Boolean(policy.recalculate_interest_on_prepayment)} onChange={(e) => setPolicy({ ...policy, recalculate_interest_on_prepayment: e.target.checked ? 1 : 0 })} />
            Recalcular intereses futuros al abonar a capital o liquidar anticipadamente
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, color: '#92400e' }}>
            <input type="checkbox" checked={Boolean(policy.external_loans_enabled)} onChange={(e) => setPolicy({ ...policy, external_loans_enabled: e.target.checked ? 1 : 0 })} />
            Habilitar cartera de personas externas (mantener desactivado hasta validación jurídica)
          </label>
        </div>
      </div>

      {/* Editable Legal Templates */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.25rem' }}>
        <h4 style={{ margin: '0 0 0.25rem', fontSize: '0.95rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Shield size={16} color="#1d4ed8" /> Plantillas legales editables (se auto-rellenan en cada préstamo)
        </h4>
        <p style={{ margin: '0 0 0.85rem', fontSize: '0.76rem', color: '#64748b' }}>
          Coloca aquí el texto definitivo aprobado por ustedes. Haz clic en cualquier variable para insertarla al final.
        </p>

        <div style={{ display: 'flex', gap: '0.4rem', borderBottom: '1px solid #e2e8f0', marginBottom: '0.85rem' }}>
          {[
            ['contract_template', 'Contrato de Préstamo'],
            ['deduction_auth_template', 'Autorización de Descuento'],
            ['zero_balance_template', 'Constancia de Saldo Cero']
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTplTab(k)}
              style={{ padding: '0.55rem 0.9rem', border: 'none', background: 'none', borderBottom: tplTab === k ? '2px solid #1d4ed8' : '2px solid transparent', color: tplTab === k ? '#1d4ed8' : '#64748b', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.75rem' }}>
          {TEMPLATE_VARS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setPolicy({ ...policy, [tplTab]: `${policy[tplTab] || ''} ${v}` })}
              style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '6px', padding: '0.2rem 0.45rem', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}
            >
              {v}
            </button>
          ))}
        </div>

        <textarea
          rows={14}
          value={policy[tplTab] || ''}
          onChange={(e) => setPolicy({ ...policy, [tplTab]: e.target.value })}
          style={{ width: '100%', padding: '0.9rem', borderRadius: '12px', border: '1px solid #cbd5e1', fontFamily: 'monospace', fontSize: '0.8rem', lineHeight: 1.5, boxSizing: 'border-box' }}
        />
      </div>
    </form>
  );
}
