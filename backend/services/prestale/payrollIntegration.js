const {
  round2,
  formatDateIso,
  getNextQuincenaDates,
  getNextMonthlyDates,
  computeFundAvailable
} = require('./calculator');
const {
  DEFAULT_ZERO_BALANCE_TEMPLATE,
  renderTemplate,
  buildLoanTemplateVars,
  generateDocumentPdfBuffer
} = require('./templates');
const { savePrivateFile } = require('./cryptoStorage');
const { sendLoanStatusEmail } = require('./otpService');

const toIsoDate = (val) => {
  if (!val) return '';
  if (val instanceof Date) return formatDateIso(val);
  return String(val).split('T')[0].slice(0, 10);
};

const isMissingTableError = (err) =>
  err && (err.code === 'ER_NO_SUCH_TABLE' || String(err.message || '').includes("doesn't exist"));

/**
 * Sincroniza de forma idempotente hacia `employee_discounts` las cuotas de Préstale
 * vencidas o que vencen dentro del rango [startDate, endDate] de una nómina.
 * Nunca duplica filas ni toca préstamos liquidados, empleados en Licencia o Inactivos.
 */
async function syncDueInstallmentsToDiscounts(connOrPool, startDate, endDate, staffIds = null) {
  if (!startDate || !endDate) {
    return { synced: 0, created: 0, updated: 0 };
  }

  let rows = [];
  try {
    const params = [endDate];
    let staffFilterSql = '';
    if (Array.isArray(staffIds) && staffIds.length > 0) {
      const numericIds = staffIds
        .map((id) => parseInt(String(id || '').replace(/\D/g, ''), 10))
        .filter((n) => !isNaN(n) && n > 0);
      if (numericIds.length === 0) {
        return { synced: 0, created: 0, updated: 0 };
      }
      staffFilterSql = 'AND l.employee_id IN (?)';
      params.push(numericIds);
    }

    const [instRows] = await connOrPool.query(
      `SELECT
         li.id AS installment_id,
         li.loan_id,
         li.installment_number,
         li.due_date,
         li.capital_amount,
         li.interest_amount,
         li.total_amount,
         li.paid_capital,
         li.paid_interest,
         li.status AS installment_status,
         li.employee_discount_id,
         l.reference,
         l.employee_id,
         l.installment_count,
         l.total_balance,
         sr.nombre AS employee_name,
         COALESCE(sr.status, 'Activo') AS employee_status
       FROM loan_installments li
       JOIN loans l ON li.loan_id = l.id
       LEFT JOIN staff_records sr ON l.employee_id = sr.id
       WHERE l.company_id = 1
         AND l.status = 'ACTIVE'
         AND l.borrower_type = 'employee'
         AND li.status IN ('PENDING','SCHEDULED','PARTIAL','OVERDUE')
         AND li.due_date <= ?
         AND COALESCE(sr.status, 'Activo') NOT IN ('Licencia', 'Inactivo')
         ${staffFilterSql}
       ORDER BY l.employee_id ASC, li.due_date ASC, li.installment_number ASC`,
      params
    );
    rows = instRows;
  } catch (err) {
    if (isMissingTableError(err)) {
      return { skipped: true, reason: 'no_tables', synced: 0, created: 0, updated: 0 };
    }
    throw err;
  }

  let created = 0;
  let updated = 0;

  for (const row of rows) {
    const remCap = round2(Math.max(0, Number(row.capital_amount || 0) - Number(row.paid_capital || 0)));
    const remInt = round2(Math.max(0, Number(row.interest_amount || 0) - Number(row.paid_interest || 0)));
    const remTotal = round2(remCap + remInt);
    if (remTotal <= 0.005) continue;

    const saldoAfter = round2(Math.max(0, Number(row.total_balance || 0) - remTotal));
    const dueIso = toIsoDate(row.due_date);
    const discountDate = dueIso >= startDate && dueIso <= endDate ? dueIso : endDate;
    const notes = `Préstale ${row.reference} · Cuota ${row.installment_number}/${row.installment_count} · Saldo: ${saldoAfter.toFixed(2)}`;
    const empName = row.employee_name || 'Colaborador';

    if (row.employee_discount_id) {
      const [existing] = await connOrPool.query(
        'SELECT id, status FROM employee_discounts WHERE id = ? LIMIT 1',
        [row.employee_discount_id]
      );
      if (existing.length > 0) {
        if (existing[0].status === 'Saldado') {
          continue;
        }
        if (existing[0].status !== 'Anulado') {
          await connOrPool.query(
            'UPDATE employee_discounts SET amount = ?, date = ?, notes = ?, employee_name = ? WHERE id = ?',
            [remTotal, discountDate, notes, empName, existing[0].id]
          );
          if (row.installment_status === 'PENDING') {
            await connOrPool.query(
              "UPDATE loan_installments SET status = 'SCHEDULED' WHERE id = ? AND status = 'PENDING'",
              [row.installment_id]
            );
          }
          updated++;
          continue;
        }
      }
    }

    // Fallback de idempotencia por referencia en notas si el enlace no estaba guardado
    const [byNotes] = await connOrPool.query(
      `SELECT id FROM employee_discounts
       WHERE employee_id = ?
         AND type = 'Prestamo'
         AND status = 'Pendiente'
         AND notes LIKE ?
       ORDER BY id DESC
       LIMIT 1`,
      [row.employee_id, `Préstale ${row.reference} · Cuota ${row.installment_number}/%`]
    );

    if (byNotes.length > 0) {
      await connOrPool.query(
        'UPDATE employee_discounts SET amount = ?, date = ?, notes = ?, employee_name = ? WHERE id = ?',
        [remTotal, discountDate, notes, empName, byNotes[0].id]
      );
      await connOrPool.query(
        "UPDATE loan_installments SET employee_discount_id = ?, status = IF(status='PENDING','SCHEDULED',status) WHERE id = ?",
        [byNotes[0].id, row.installment_id]
      );
      updated++;
    } else {
      const [ins] = await connOrPool.query(
        `INSERT INTO employee_discounts (employee_id, employee_name, type, amount, date, notes, status, created_by, created_at)
         VALUES (?, ?, 'Prestamo', ?, ?, ?, 'Pendiente', 'Préstale', NOW())`,
        [row.employee_id, empName, remTotal, discountDate, notes]
      );
      await connOrPool.query(
        "UPDATE loan_installments SET employee_discount_id = ?, status = IF(status='PENDING','SCHEDULED',status) WHERE id = ?",
        [ins.insertId, row.installment_id]
      );
      created++;
    }
  }

  return { synced: created + updated, created, updated };
}

/**
 * Aplica dentro de la transacción ACID de aprobación de nómina los cobros reales
 * hacia cuotas de Préstale, saldos de préstamos, fondo de préstamos y bitácora.
 * Soporta cobro parcial cuando el salario neto no alcanza para cubrir toda la cuota.
 */
async function applyPayrollApprovalToLoans(conn, { payrollId, startDate, endDate, items = [], approvedBy = 'Administrador' }) {
  try {
    const [already] = await conn.query(
      'SELECT COUNT(*) as cnt FROM loan_payments WHERE payroll_id = ? AND is_reversed = 0',
      [payrollId]
    );
    if (Number(already[0]?.cnt || 0) > 0) {
      return { skipped: true, reason: 'already_applied', appliedCount: 0, partialCount: 0, unpaidCount: 0, totalCapital: 0, totalInterest: 0 };
    }
  } catch (err) {
    if (isMissingTableError(err)) {
      return { skipped: true, reason: 'no_tables', appliedCount: 0, partialCount: 0, unpaidCount: 0, totalCapital: 0, totalInterest: 0 };
    }
    throw err;
  }

  let appliedCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let totalCapital = 0;
  let totalInterest = 0;
  const companyId = 1;

  for (const item of items) {
    const empId = parseInt(String(item.employee_id || '').replace(/\D/g, ''), 10);
    if (!empId || isNaN(empId)) continue;

    const [dueInsts] = await conn.query(
      `SELECT li.*, l.reference, l.installment_count, l.capital_balance, l.interest_balance, l.total_balance, l.paid_capital AS loan_paid_capital, l.paid_interest AS loan_paid_interest, l.paid_installments_count
       FROM loan_installments li
       JOIN loans l ON li.loan_id = l.id
       WHERE l.company_id = ?
         AND l.status = 'ACTIVE'
         AND l.borrower_type = 'employee'
         AND l.employee_id = ?
         AND li.status IN ('PENDING','SCHEDULED','PARTIAL','OVERDUE')
         AND li.due_date <= ?
       ORDER BY li.due_date ASC, li.installment_number ASC
       FOR UPDATE`,
      [companyId, empId, endDate]
    );

    if (dueInsts.length === 0) continue;

    const nonLoanDesc = round2(
      Number(item.tss || 0) +
      Number(item.servicios || 0) +
      Number(item.ausencias || 0) +
      Number(item.tardanzas || 0) +
      Number(item.otros_descuentos || 0)
    );
    const availableForLoans = round2(Math.max(0, Number(item.total_ingresos || 0) - nonLoanDesc));
    let remainingPool = round2(Math.min(Number(item.prestamos || 0), availableForLoans));

    for (const li of dueInsts) {
      const remCap = round2(Math.max(0, Number(li.capital_amount || 0) - Number(li.paid_capital || 0)));
      const remInt = round2(Math.max(0, Number(li.interest_amount || 0) - Number(li.paid_interest || 0)));
      const remTotal = round2(remCap + remInt);
      if (remTotal <= 0.005) continue;

      const applied = round2(Math.min(remainingPool, remTotal));

      if (applied <= 0.005) {
        if (li.employee_discount_id) {
          await conn.query(
            `UPDATE employee_discounts
             SET status = 'Anulado',
                 notes = CASE
                   WHEN notes IS NULL OR notes = '' THEN ?
                   ELSE CONCAT(notes, ?)
                 END
             WHERE id = ?`,
            [
              `No cubierto por salario neto en Nómina #${payrollId}`,
              ` [No cubierto por salario neto en Nómina #${payrollId}]`,
              li.employee_discount_id
            ]
          );
        }
        await conn.query(
          "UPDATE loan_installments SET status = 'OVERDUE', employee_discount_id = NULL WHERE id = ?",
          [li.id]
        );
        await conn.query(
          `INSERT INTO loan_audit_logs (company_id, loan_id, event_type, description, actor_type, actor_name, metadata_json)
           VALUES (?, ?, 'PAYROLL_INSUFFICIENT_SALARY', ?, 'system', ?, ?)`,
          [
            companyId,
            li.loan_id,
            `Cuota #${li.installment_number} de ${li.reference} marcada vencida por salario neto insuficiente en Nómina #${payrollId}.`,
            approvedBy,
            JSON.stringify({ payrollId, installmentId: li.id, dueAmount: remTotal, availableForLoans })
          ]
        );
        unpaidCount++;
        continue;
      }

      // Prelación estándar: interés primero, luego capital
      const intApplied = round2(Math.min(applied, remInt));
      const capApplied = round2(Math.min(round2(applied - intApplied), remCap));
      remainingPool = round2(Math.max(0, remainingPool - applied));

      const newPaidInt = round2(Number(li.paid_interest || 0) + intApplied);
      const newPaidCap = round2(Number(li.paid_capital || 0) + capApplied);
      const isFullyPaid =
        round2(Number(li.interest_amount || 0) - newPaidInt) <= 0.01 &&
        round2(Number(li.capital_amount || 0) - newPaidCap) <= 0.01;

      if (!isFullyPaid && li.employee_discount_id) {
        await conn.query(
          `UPDATE employee_discounts
           SET status = 'Saldado',
               notes = CASE
                 WHEN notes IS NULL OR notes = '' THEN ?
                 ELSE CONCAT(notes, ?)
               END
           WHERE id = ? AND status = 'Pendiente'`,
          [
            `Cobro parcial RD$ ${applied.toFixed(2)} en Nómina #${payrollId}`,
            ` [Cobro parcial RD$ ${applied.toFixed(2)} en Nómina #${payrollId}]`,
            li.employee_discount_id
          ]
        );
      }

      await conn.query(
        `UPDATE loan_installments
         SET paid_capital = ?,
             paid_interest = ?,
             payroll_id = ?,
             status = ?,
             paid_at = NOW(),
             employee_discount_id = ${isFullyPaid ? 'employee_discount_id' : 'NULL'}
         WHERE id = ?`,
        [newPaidCap, newPaidInt, payrollId, isFullyPaid ? 'PAID' : 'PARTIAL', li.id]
      );

      await conn.query(
        `INSERT INTO loan_payments
           (company_id, loan_id, installment_id, payment_type, amount, capital_applied, interest_applied, payment_date, payment_method, reference, payroll_id, notes, created_by)
         VALUES (?, ?, ?, 'PAYROLL_DEDUCTION', ?, ?, ?, ?, 'Descuento de Nómina', ?, ?, ?, ?)`,
        [
          companyId,
          li.loan_id,
          li.id,
          applied,
          capApplied,
          intApplied,
          endDate,
          `NOM-${payrollId}`,
          payrollId,
          `Cobro ${isFullyPaid ? 'total' : 'parcial'} cuota #${li.installment_number} en Nómina #${payrollId} (${startDate} al ${endDate})`,
          approvedBy
        ]
      );

      // Actualizar préstamo con lock FOR UPDATE
      const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ? FOR UPDATE', [li.loan_id]);
      const loan = loanRows[0];
      const newCapBal = Math.max(0, round2(Number(loan.capital_balance || 0) - capApplied));
      const newIntBal = Math.max(0, round2(Number(loan.interest_balance || 0) - intApplied));
      const newTotBal = round2(newCapBal + newIntBal);
      const newLoanPaidCap = round2(Number(loan.paid_capital || 0) + capApplied);
      const newLoanPaidInt = round2(Number(loan.paid_interest || 0) + intApplied);
      const newPaidInstCount = Number(loan.paid_installments_count || 0) + (isFullyPaid ? 1 : 0);
      const isLiquidated = newTotBal <= 0.01;

      await conn.query(
        `UPDATE loans
         SET capital_balance = ?,
             interest_balance = ?,
             total_balance = ?,
             paid_capital = ?,
             paid_interest = ?,
             paid_installments_count = ?,
             status = ?,
             liquidated_at = ${isLiquidated ? 'NOW()' : 'liquidated_at'}
         WHERE id = ?`,
        [
          newCapBal,
          newIntBal,
          newTotBal,
          newLoanPaidCap,
          newLoanPaidInt,
          newPaidInstCount,
          isLiquidated ? 'LIQUIDATED' : 'ACTIVE',
          li.loan_id
        ]
      );

      // Actualizar fondo y registrar movimientos separados de capital e interés
      const [fRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
      if (fRows.length > 0) {
        const fund = fRows[0];
        const newDisbursed = Math.max(0, round2(Number(fund.total_disbursed_active || 0) - capApplied));
        const newRecov = round2(Number(fund.total_recovered_capital || 0) + capApplied);
        const newIntColl = round2(Number(fund.total_collected_interest || 0) + intApplied);

        await conn.query(
          'UPDATE loan_fund_accounts SET total_disbursed_active = ?, total_recovered_capital = ?, total_collected_interest = ? WHERE id = ?',
          [newDisbursed, newRecov, newIntColl, fund.id]
        );

        const availAfter = computeFundAvailable({ ...fund, total_disbursed_active: newDisbursed });
        if (capApplied > 0) {
          await conn.query(
            `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
             VALUES (?, ?, ?, 'CAPITAL_RECOVERY', ?, ?, ?, ?, ?)`,
            [companyId, fund.id, li.loan_id, capApplied, availAfter, `NOM-${payrollId}`, `Recuperación capital Nómina #${payrollId} (${li.reference})`, approvedBy]
          );
        }
        if (intApplied > 0) {
          await conn.query(
            `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
             VALUES (?, ?, ?, 'INTEREST_INCOME', ?, ?, ?, ?, ?)`,
            [companyId, fund.id, li.loan_id, intApplied, availAfter, `NOM-${payrollId}`, `Ingreso financiero intereses Nómina #${payrollId} (${li.reference})`, approvedBy]
          );
        }
      }

      const eventType = isLiquidated
        ? 'LOAN_LIQUIDATED_BY_PAYROLL'
        : isFullyPaid
          ? 'PAYROLL_INSTALLMENT_PAID'
          : 'PAYROLL_INSTALLMENT_PARTIAL';

      await conn.query(
        `INSERT INTO loan_audit_logs (company_id, loan_id, event_type, description, actor_type, actor_name, metadata_json)
         VALUES (?, ?, ?, ?, 'system', ?, ?)`,
        [
          companyId,
          li.loan_id,
          eventType,
          `Nómina #${payrollId}: ${isFullyPaid ? 'cobro total' : 'cobro parcial'} cuota #${li.installment_number} de ${li.reference} (RD$ ${applied.toFixed(2)} — Cap: ${capApplied.toFixed(2)}, Int: ${intApplied.toFixed(2)}).`,
          approvedBy,
          JSON.stringify({ payrollId, installmentId: li.id, applied, capApplied, intApplied, isLiquidated })
        ]
      );

      if (isLiquidated) {
        try {
          const [[empRows], [profRows], [polRows]] = await Promise.all([
            conn.query('SELECT id, nombre, cedula, direccion, posicion, localidad, salon_id, email FROM staff_records WHERE id = ? LIMIT 1', [loan.employee_id]),
            conn.query('SELECT * FROM loan_employee_profiles WHERE company_id = ? AND employee_id = ? LIMIT 1', [companyId, loan.employee_id]),
            conn.query('SELECT zero_balance_template FROM loan_policies WHERE id = ? LIMIT 1', [loan.policy_id])
          ]);
          const emp = empRows[0] || {};
          const prof = profRows[0] || null;
          let salonName = emp.localidad || '';
          if (emp.salon_id) {
            const [sRows] = await conn.query('SELECT name FROM salons WHERE id = ? LIMIT 1', [emp.salon_id]);
            if (sRows[0]?.name) salonName = sRows[0].name;
          }
          const vars = buildLoanTemplateVars({
            loan: { ...loan, paid_capital: newLoanPaidCap, paid_interest: newLoanPaidInt },
            employee: emp,
            profile: prof,
            salonName
          });
          const certText = renderTemplate(polRows[0]?.zero_balance_template || DEFAULT_ZERO_BALANCE_TEMPLATE, vars);
          const certBuf = await generateDocumentPdfBuffer({
            title: `CONSTANCIA DE SALDO CERO — ${loan.reference}`,
            subtitle: 'Liquidación Total por Nómina',
            bodyText: certText
          });
          const savedCert = savePrivateFile({
            companyId,
            loanId: li.loan_id,
            docType: 'ZERO_BALANCE_CERT',
            version: 1,
            bufferOrBase64: certBuf,
            mimeType: 'application/pdf'
          });
          await conn.query(
            `INSERT INTO loan_documents (company_id, loan_id, doc_type, version, file_path, mime_type, file_size, sha256_hash, uploaded_by)
             VALUES (?, ?, 'ZERO_BALANCE_CERT', 1, ?, ?, ?, ?, ?)`,
            [companyId, li.loan_id, savedCert.filePath, savedCert.mimeType, savedCert.fileSize, savedCert.sha256Hash, approvedBy]
          );
          const targetEmail = (prof?.verified_email || emp?.email || '').trim().toLowerCase();
          if (targetEmail) {
            sendLoanStatusEmail(conn, {
              to: targetEmail,
              recipientName: emp?.nombre || 'Colaborador',
              reference: loan.reference,
              statusEvent: 'LIQUIDATED',
              loan: { ...loan, paid_capital: newLoanPaidCap, paid_interest: newLoanPaidInt }
            }).catch(() => {});
          }
        } catch (certErr) {
          console.warn(`[PRESTALE ZERO_BALANCE_CERT WARN for loan ${li.loan_id}]:`, certErr.message);
        }
      }

      totalCapital = round2(totalCapital + capApplied);
      totalInterest = round2(totalInterest + intApplied);
      if (isFullyPaid) appliedCount++;
      else partialCount++;
    }
  }

  return { appliedCount, partialCount, unpaidCount, totalCapital, totalInterest };
}

/**
 * Suspende automáticamente cuotas si el empleado pasa a Licencia, las reactiva
 * reprogramando vencimientos pasados si vuelve a Activo, y cancela descuentos futuros
 * si pasa a Inactivo (dejando alerta de liquidación en prestaciones).
 */
async function handleEmployeeStatusChangeForLoans(pool, { employeeId, oldStatus, newStatus, actorName = 'RRHH' }) {
  const empId = parseInt(String(employeeId || ''), 10);
  if (!empId || isNaN(empId) || oldStatus === newStatus) {
    return { action: 'none' };
  }

  try {
    const companyId = 1;
    const [activeLoans] = await pool.query(
      "SELECT id, reference, payment_frequency, capital_balance, total_balance FROM loans WHERE company_id = ? AND employee_id = ? AND borrower_type = 'employee' AND status = 'ACTIVE'",
      [companyId, empId]
    );
    if (activeLoans.length === 0) {
      return { action: 'none', loans: 0 };
    }

    if (newStatus === 'Licencia' && oldStatus !== 'Licencia') {
      let suspendedTotal = 0;
      for (const loan of activeLoans) {
        const [insts] = await pool.query(
          "SELECT id, employee_discount_id FROM loan_installments WHERE loan_id = ? AND status IN ('PENDING','SCHEDULED')",
          [loan.id]
        );
        if (insts.length === 0) continue;

        const discountIds = insts.map((i) => i.employee_discount_id).filter(Boolean);
        if (discountIds.length > 0) {
          await pool.query(
            `UPDATE employee_discounts
             SET status = 'Anulado',
                 notes = CASE
                   WHEN notes IS NULL OR notes = '' THEN 'Suspendido por licencia'
                   ELSE CONCAT(notes, ' [Suspendido por licencia]')
                 END
             WHERE id IN (?) AND status = 'Pendiente'`,
            [discountIds]
          );
        }

        await pool.query(
          "UPDATE loan_installments SET status = 'SUSPENDED', suspension_reason = 'Licencia médica/laboral', employee_discount_id = NULL WHERE loan_id = ? AND status IN ('PENDING','SCHEDULED')",
          [loan.id]
        );

        await pool.query(
          `INSERT INTO loan_audit_logs (company_id, loan_id, event_type, description, actor_type, actor_name, metadata_json)
           VALUES (?, ?, 'LOAN_INSTALLMENTS_SUSPENDED', ?, 'admin', ?, ?)`,
          [
            companyId,
            loan.id,
            `Se suspendieron ${insts.length} cuota(s) de ${loan.reference} porque el colaborador pasó a estado Licencia.`,
            actorName,
            JSON.stringify({ employeeId: empId, oldStatus, newStatus, count: insts.length })
          ]
        );
        suspendedTotal += insts.length;
      }
      return { action: 'suspended', suspendedCount: suspendedTotal, loans: activeLoans.length };
    }

    if (oldStatus === 'Licencia' && newStatus === 'Activo') {
      const todayIso = formatDateIso(new Date());
      let reactivatedTotal = 0;

      for (const loan of activeLoans) {
        const [suspInsts] = await pool.query(
          "SELECT id, installment_number, due_date FROM loan_installments WHERE loan_id = ? AND status = 'SUSPENDED' ORDER BY installment_number ASC",
          [loan.id]
        );
        if (suspInsts.length === 0) continue;

        const [otherInsts] = await pool.query(
          "SELECT due_date FROM loan_installments WHERE loan_id = ? AND status NOT IN ('SUSPENDED','CANCELLED','PAID')",
          [loan.id]
        );
        const occupiedDates = new Set(otherInsts.map((o) => toIsoDate(o.due_date)));
        let anchorIso = todayIso;
        for (const d of occupiedDates) {
          if (d > anchorIso) anchorIso = d;
        }

        const overdueSusp = suspInsts.filter((i) => toIsoDate(i.due_date) < todayIso);
        const freq = String(loan.payment_frequency || 'quincenal').toLowerCase() === 'mensual' ? 'mensual' : 'quincenal';
        const candidateDates = overdueSusp.length > 0
          ? (freq === 'mensual'
              ? getNextMonthlyDates(anchorIso, overdueSusp.length + occupiedDates.size + 4)
              : getNextQuincenaDates(anchorIso, overdueSusp.length + occupiedDates.size + 4))
            .filter((d) => !occupiedDates.has(d))
          : [];

        let cIdx = 0;
        for (const inst of suspInsts) {
          const currentDue = toIsoDate(inst.due_date);
          let nextDue = currentDue;
          if (currentDue < todayIso && cIdx < candidateDates.length) {
            nextDue = candidateDates[cIdx++];
            occupiedDates.add(nextDue);
          }
          await connUpdateReactivated(pool, inst.id, nextDue);
          reactivatedTotal++;
        }

        await pool.query(
          `INSERT INTO loan_audit_logs (company_id, loan_id, event_type, description, actor_type, actor_name, metadata_json)
           VALUES (?, ?, 'LOAN_INSTALLMENTS_REACTIVATED', ?, 'admin', ?, ?)`,
          [
            companyId,
            loan.id,
            `Se reactivaron ${suspInsts.length} cuota(s) de ${loan.reference} al regresar el colaborador a estado Activo.`,
            actorName,
            JSON.stringify({ employeeId: empId, oldStatus, newStatus, count: suspInsts.length, rescheduled: cIdx })
          ]
        );
      }
      return { action: 'reactivated', reactivatedCount: reactivatedTotal, loans: activeLoans.length };
    }

    if (newStatus === 'Inactivo' && oldStatus !== 'Inactivo') {
      for (const loan of activeLoans) {
        await cancelPendingDiscountsForLoan(pool, loan.id, 'Colaborador inactivado — liquidar en prestaciones');
        await pool.query(
          `INSERT INTO loan_audit_logs (company_id, loan_id, event_type, description, actor_type, actor_name, metadata_json)
           VALUES (?, ?, 'EMPLOYEE_INACTIVATED_WITH_ACTIVE_LOAN', ?, 'admin', ?, ?)`,
          [
            companyId,
            loan.id,
            `Alerta: colaborador pasó a Inactivo con préstamo activo ${loan.reference} (Saldo total: RD$ ${Number(loan.total_balance || 0).toFixed(2)}). Descuentos futuros anulados para liquidación en prestaciones.`,
            actorName,
            JSON.stringify({ employeeId: empId, capital_balance: loan.capital_balance, total_balance: loan.total_balance })
          ]
        );
      }
      return { action: 'inactivated_alert', loans: activeLoans.length };
    }

    return { action: 'none' };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { action: 'skipped', reason: 'no_tables' };
    }
    throw err;
  }
}

async function connUpdateReactivated(pool, instId, nextDue) {
  await pool.query(
    "UPDATE loan_installments SET status = 'PENDING', suspension_reason = NULL, due_date = ? WHERE id = ?",
    [nextDue, instId]
  );
}

/**
 * Cancela cualquier descuento pendiente vinculado en `employee_discounts` para un préstamo
 * (ej. al liquidarse anticipadamente o al inactivar al colaborador).
 */
async function cancelPendingDiscountsForLoan(connOrPool, loanId, reason = 'Préstamo liquidado') {
  try {
    const [insts] = await connOrPool.query(
      'SELECT id, employee_discount_id FROM loan_installments WHERE loan_id = ? AND employee_discount_id IS NOT NULL',
      [loanId]
    );
    const discountIds = Array.from(new Set(insts.map((i) => i.employee_discount_id).filter(Boolean)));
    if (discountIds.length > 0) {
      await connOrPool.query(
        `UPDATE employee_discounts
         SET status = 'Anulado',
             notes = CASE
               WHEN notes IS NULL OR notes = '' THEN ?
               ELSE CONCAT(notes, ?)
             END
         WHERE id IN (?) AND status = 'Pendiente'`,
        [reason, ` [${reason}]`, discountIds]
      );
      await connOrPool.query(
        'UPDATE loan_installments SET employee_discount_id = NULL WHERE loan_id = ? AND employee_discount_id IN (?)',
        [loanId, discountIds]
      );
    }
    return { cancelled: discountIds.length };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { cancelled: 0, skipped: true };
    }
    throw err;
  }
}

module.exports = {
  syncDueInstallmentsToDiscounts,
  applyPayrollApprovalToLoans,
  handleEmployeeStatusChangeForLoans,
  cancelPendingDiscountsForLoan
};
