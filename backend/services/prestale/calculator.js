function round2(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

function formatDateIso(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getNextQuincenaDates(startDate = new Date(), count = 10) {
  const base = startDate instanceof Date ? new Date(startDate.getTime()) : new Date(`${String(startDate).split('T')[0]}T12:00:00`);
  const dates = [];
  let y = base.getFullYear();
  let m = base.getMonth();
  const day = base.getDate();

  // Next payroll cutoff strictly after base date
  let nextSlot = day < 15 ? 15 : 2; // 15 => 15th, 2 => end of month
  if (day >= 15) {
    const lastDay = new Date(y, m + 1, 0).getDate();
    if (day < lastDay) {
      nextSlot = 2;
    } else {
      m += 1;
      if (m > 11) { m = 0; y += 1; }
      nextSlot = 15;
    }
  }

  for (let i = 0; i < count; i++) {
    const lastDay = new Date(y, m + 1, 0).getDate();
    const targetDay = nextSlot === 15 ? 15 : lastDay;
    dates.push(formatDateIso(new Date(y, m, targetDay, 12, 0, 0)));

    if (nextSlot === 15) {
      nextSlot = 2;
    } else {
      nextSlot = 15;
      m += 1;
      if (m > 11) { m = 0; y += 1; }
    }
  }
  return dates;
}

function getNextMonthlyDates(startDate = new Date(), count = 6) {
  const base = startDate instanceof Date ? new Date(startDate.getTime()) : new Date(`${String(startDate).split('T')[0]}T12:00:00`);
  const dates = [];
  const targetDay = Math.min(28, base.getDate() || 15);
  for (let i = 1; i <= count; i++) {
    const d = new Date(base.getFullYear(), base.getMonth() + i, targetDay, 12, 0, 0);
    dates.push(formatDateIso(d));
  }
  return dates;
}

function calculateLoanSimulation({ amount, termMonths, monthlyInterestRate, paymentFrequency = 'quincenal', startDate = new Date() }) {
  const principal = round2(amount);
  const months = Math.max(1, parseInt(termMonths, 10) || 1);
  const rate = Math.max(0, Number(monthlyInterestRate || 0));
  const freq = String(paymentFrequency || 'quincenal').toLowerCase() === 'mensual' ? 'mensual' : 'quincenal';

  const totalInterest = round2(principal * (rate / 100) * months);
  const totalPayable = round2(principal + totalInterest);
  const installmentCount = freq === 'mensual' ? months : months * 2;

  const baseCapital = round2(principal / installmentCount);
  const baseInterest = round2(totalInterest / installmentCount);

  const dueDates = freq === 'mensual'
    ? getNextMonthlyDates(startDate, installmentCount)
    : getNextQuincenaDates(startDate, installmentCount);

  const schedule = [];
  let sumCap = 0;
  let sumInt = 0;

  for (let i = 1; i <= installmentCount; i++) {
    const isLast = i === installmentCount;
    const cap = isLast ? round2(principal - sumCap) : baseCapital;
    const intr = isLast ? round2(totalInterest - sumInt) : baseInterest;
    sumCap = round2(sumCap + cap);
    sumInt = round2(sumInt + intr);

    schedule.push({
      installment_number: i,
      due_date: dueDates[i - 1],
      capital_amount: cap,
      interest_amount: intr,
      total_amount: round2(cap + intr)
    });
  }

  return {
    principal,
    termMonths: months,
    monthlyInterestRate: rate,
    paymentFrequency: freq,
    installmentCount,
    totalInterest,
    totalPayable,
    installmentAmount: round2(totalPayable / installmentCount),
    capitalPerInstallment: baseCapital,
    interestPerInstallment: baseInterest,
    schedule
  };
}

/**
 * Estimación de prestaciones laborales RD (Código de Trabajo):
 * - Salario diario promedio = salario mensual / 23.83
 * - Renuncia (derechos adquiridos): regalía pascual proporcional + vacaciones no gozadas estimadas
 * - Desahucio: derechos adquiridos + preaviso (Art. 76) + cesantía (Art. 80)
 */
function computeDominicanLaborCoverage({ avgMonthlySalary, tenureMonths, hireDate = null, asOfDate = new Date() }) {
  const monthly = Math.max(0, Number(avgMonthlySalary || 0));
  const daily = monthly / 23.83;
  const months = Math.max(0, Number(tenureMonths || 0));
  const years = Math.floor(months / 12);
  const remMonths = months % 12;

  // Regalía pascual proporcional del año calendario en curso
  const curMonth = asOfDate.getMonth() + 1;
  let regaliaMonths = curMonth;
  if (hireDate) {
    const hd = new Date(hireDate);
    if (!isNaN(hd.getTime()) && hd.getFullYear() === asOfDate.getFullYear()) {
      regaliaMonths = Math.max(1, curMonth - hd.getMonth());
    }
  }
  const regaliaProporcional = round2((monthly * Math.min(12, regaliaMonths)) / 12);

  // Vacaciones (Art. 177): <1 año proporcional 14 días, 1-5 años 14 días, >=5 años 18 días
  let vacationDays = 0;
  if (months >= 60) vacationDays = 18;
  else if (months >= 12) vacationDays = 14;
  else if (months >= 5) vacationDays = round2((months / 12) * 14);
  const vacacionesEstimadas = round2(daily * vacationDays);

  // Preaviso (Art. 76): 3-6m: 7 días | 6-12m: 14 días | >=12m: 28 días
  let preavisoDays = 0;
  if (months >= 12) preavisoDays = 28;
  else if (months >= 6) preavisoDays = 14;
  else if (months >= 3) preavisoDays = 7;
  const preavisoEstimado = round2(daily * preavisoDays);

  // Cesantía (Art. 80): 3-6m: 6d | 6-12m: 13d | 1-5a: 21d/año | >=5a: 23d/año (+ fracción >=3m)
  let cesantiaDays = 0;
  if (months >= 12) {
    const daysPerYear = years >= 5 ? 23 : 21;
    cesantiaDays = years * daysPerYear;
    if (remMonths >= 6) cesantiaDays += 13;
    else if (remMonths >= 3) cesantiaDays += 6;
  } else if (months >= 6) {
    cesantiaDays = 13;
  } else if (months >= 3) {
    cesantiaDays = 6;
  }
  const cesantiaEstimada = round2(daily * cesantiaDays);

  const renunciaTotal = round2(regaliaProporcional + vacacionesEstimadas);
  const desahucioTotal = round2(renunciaTotal + preavisoEstimado + cesantiaEstimada);

  return {
    avgMonthlySalary: round2(monthly),
    dailySalary: round2(daily),
    tenureMonths: months,
    regaliaProporcional,
    vacationDays,
    vacacionesEstimadas,
    preavisoDays,
    preavisoEstimado,
    cesantiaDays,
    cesantiaEstimada,
    renunciaTotal,
    desahucioTotal
  };
}

function computeFundAvailable(fundRow) {
  if (!fundRow) return 0;
  return round2(
    Number(fundRow.total_assigned || 0)
    + Number(fundRow.total_reinvested || 0)
    - Number(fundRow.total_withdrawn || 0)
    - Number(fundRow.total_disbursed_active || 0)
    - Number(fundRow.total_reserved || 0)
  );
}

function getTenureMonths(hireDate, asOfDate = new Date()) {
  if (!hireDate) return 0;
  const hd = new Date(hireDate);
  if (isNaN(hd.getTime())) return 0;
  let months = (asOfDate.getFullYear() - hd.getFullYear()) * 12 + (asOfDate.getMonth() - hd.getMonth());
  if (asOfDate.getDate() < hd.getDate()) months -= 1;
  return Math.max(0, months);
}

async function evaluateEmployeeEligibility(pool, { companyId = 1, employeeId, requestedAmount = null, termMonths = null }) {
  const [[empRows], [profileRows], [policyRows], [fundRows], [activeLoansRows], [pendingDiscRows]] = await Promise.all([
    pool.query('SELECT id, nombre, cedula, posicion, localidad, salon_id, email, fecha_entrada, status, tipo_salario, salario_base FROM staff_records WHERE id = ? LIMIT 1', [employeeId]),
    pool.query('SELECT * FROM loan_employee_profiles WHERE company_id = ? AND employee_id = ? LIMIT 1', [companyId, employeeId]),
    pool.query('SELECT * FROM loan_policies WHERE company_id = ? AND is_active = 1 ORDER BY version DESC, id DESC LIMIT 1', [companyId]),
    pool.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? LIMIT 1', [companyId]),
    pool.query(
      `SELECT id, reference, status, capital_balance, interest_balance, total_balance, installment_amount, payment_frequency
       FROM loans
       WHERE company_id = ? AND employee_id = ? AND status IN ('PENDING_REVIEW','CORRECTION_REQUESTED','APPROVED_RESERVED','DISBURSEMENT_AUTHORIZED','ACTIVE')`,
      [companyId, employeeId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount), 0) as pending_discounts
       FROM employee_discounts
       WHERE employee_id = ? AND status IN ('Pendiente', 'Aplicado')`,
      [employeeId]
    )
  ]);

  if (empRows.length === 0) {
    throw new Error('Empleado no encontrado en RRHH.');
  }

  const employee = empRows[0];
  const profile = profileRows[0] || null;
  const policy = policyRows[0] || null;
  if (!policy) {
    throw new Error('No hay política de préstamos configurada.');
  }

  const fund = fundRows[0] || { total_assigned: 0, total_disbursed_active: 0, total_reserved: 0, total_withdrawn: 0, total_reinvested: 0 };
  const fundAvailable = Math.max(0, computeFundAvailable(fund));

  const historyMonths = Math.max(1, Number(policy.salary_history_months || 6));
  // Promedio real de nóminas aprobadas (READ-ONLY)
  const [payRows] = await pool.query(
    `SELECT pi.total_ingresos, pi.neto_pagar, pp.start_date, pp.end_date
     FROM payroll_items pi
     JOIN payroll_periods pp ON pi.payroll_id = pp.id
     WHERE pp.status = 'Aprobada'
       AND (pi.employee_id = ? OR LOWER(TRIM(pi.employee_name)) = LOWER(TRIM(?)))
     ORDER BY pp.end_date DESC
     LIMIT ?`,
    [String(employeeId), employee.nombre, historyMonths * 2]
  );

  let avgMonthlySalary = 0;
  let salarySource = 'staff_records_base';
  if (payRows.length > 0) {
    const avgPerQuincena = payRows.reduce((s, r) => s + Number(r.total_ingresos || r.neto_pagar || 0), 0) / payRows.length;
    avgMonthlySalary = round2(avgPerQuincena * 2);
    salarySource = `payroll_approved_${payRows.length}_quincenas`;
  } else {
    avgMonthlySalary = round2(Number(employee.salario_base || 0));
  }

  const tenureMonths = getTenureMonths(employee.fecha_entrada);
  const laborCoverage = computeDominicanLaborCoverage({
    avgMonthlySalary,
    tenureMonths,
    hireDate: employee.fecha_entrada
  });

  const existingLoanBalance = round2(activeLoansRows.reduce((s, l) => s + Number(l.capital_balance || 0), 0));
  const existingInstallmentsPerQuincena = round2(
    activeLoansRows
      .filter(l => l.status === 'ACTIVE')
      .reduce((s, l) => s + Number(l.installment_amount || 0), 0)
  );
  const pendingDiscounts = round2(Number(pendingDiscRows[0]?.pending_discounts || 0));

  const effectiveTerm = Math.min(
    Number(policy.max_term_months || 6),
    Math.max(1, parseInt(termMonths || policy.max_term_months || 6, 10))
  );
  const rate = Number(policy.monthly_interest_rate || 10);
  const freq = policy.payment_frequency || 'quincenal';
  const instCount = freq === 'mensual' ? effectiveTerm : effectiveTerm * 2;

  // Capacidad de pago: % máximo de ingreso mensual promedio menos compromisos actuales
  const maxPeriodicPayment = round2(
    (avgMonthlySalary / (freq === 'mensual' ? 1 : 2)) * (Number(policy.max_salary_installment_pct || 30) / 100)
    - existingInstallmentsPerQuincena
  );
  const totalFactor = 1 + (rate / 100) * effectiveTerm;
  const capacityMax = maxPeriodicPayment > 0
    ? round2((maxPeriodicPayment * instCount) / totalFactor)
    : 0;

  const coverageBase = Math.max(0, laborCoverage.desahucioTotal - existingLoanBalance - pendingDiscounts);
  const coverageMax = round2(coverageBase * (Number(policy.coverage_ratio_pct || 100) / 100));
  const individualMax = round2(Number(policy.individual_max_amount || 50000));

  const maxLoanCapital = Math.max(0, Math.floor(Math.min(capacityMax, coverageMax, fundAvailable, individualMax) / 100) * 100);

  const reasons = [];
  if (employee.status !== 'Activo') reasons.push(`Estado laboral actual: ${employee.status} (debe estar Activo).`);
  if (tenureMonths < Number(policy.min_tenure_months || 6)) {
    reasons.push(`Antigüedad insuficiente (${tenureMonths} meses; mínimo requerido: ${policy.min_tenure_months} meses).`);
  }
  const activeCount = activeLoansRows.filter(l => ['APPROVED_RESERVED', 'DISBURSEMENT_AUTHORIZED', 'ACTIVE'].includes(l.status)).length;
  if (activeCount >= Number(policy.max_simultaneous_loans || 1)) {
    reasons.push(`Ya posee ${activeCount} préstamo(s) activo(s) o reservado(s) (máximo: ${policy.max_simultaneous_loans}).`);
  }
  if (!profile?.verified_email && !employee.email) {
    reasons.push('No tiene correo personal registrado para verificación OTP.');
  }
  if (fundAvailable <= 0) {
    reasons.push('El fondo de préstamos no tiene capital disponible en este momento.');
  }
  const minAmount = Number(policy.min_amount || 1000);
  if (fundAvailable > 0 && maxLoanCapital < minAmount) {
    reasons.push(`Tu capacidad/cobertura estimada actual (RD$ ${maxLoanCapital.toLocaleString('es-DO')}) es menor al monto mínimo de RD$ ${minAmount.toLocaleString('es-DO')}.`);
  }

  let simulation = null;
  let commitmentPct = 0;
  if (requestedAmount && Number(requestedAmount) > 0) {
    simulation = calculateLoanSimulation({
      amount: Number(requestedAmount),
      termMonths: effectiveTerm,
      monthlyInterestRate: rate,
      paymentFrequency: freq
    });
    const baseIncomePerPeriod = freq === 'mensual' ? avgMonthlySalary : avgMonthlySalary / 2;
    commitmentPct = baseIncomePerPeriod > 0
      ? round2((simulation.installmentAmount / baseIncomePerPeriod) * 100)
      : 0;
  }

  return {
    eligible: reasons.length === 0,
    blockingReasons: reasons,
    employee: {
      id: employee.id,
      nombre: employee.nombre,
      cedula: employee.cedula,
      posicion: employee.posicion,
      localidad: employee.localidad,
      salon_id: employee.salon_id,
      status: employee.status,
      fecha_entrada: employee.fecha_entrada,
      tenureMonths,
      hasVerifiedEmail: Boolean(profile?.email_verified_at),
      hasEmail: Boolean(profile?.verified_email || employee.email),
      bankVerified: Boolean(profile?.bank_verified),
      bankName: profile?.bank_name || null,
      bankLast4: profile?.account_last4 || null
    },
    salary: {
      avgMonthlySalary,
      salarySource,
      approvedPayrollsCount: payRows.length
    },
    commitments: {
      activeLoansCount: activeCount,
      openRequestsCount: activeLoansRows.length,
      existingLoanBalance,
      existingInstallmentsPerQuincena,
      pendingDiscounts
    },
    laborCoverage,
    limits: {
      capacityMax,
      coverageMax,
      fundAvailable,
      individualMax,
      maxLoanCapital,
      maxPeriodicPayment: Math.max(0, maxPeriodicPayment),
      maxSalaryInstallmentPct: Number(policy.max_salary_installment_pct || 30),
      minAmount: Number(policy.min_amount || 1000),
      maxTermMonths: Number(policy.max_term_months || 6),
      monthlyInterestRate: rate,
      paymentFrequency: freq
    },
    simulation,
    commitmentPct,
    policyVersion: policy.version
  };
}

/**
 * Previsualiza el efecto de un abono extraordinario, adelanto o liquidación sin mutar BD.
 */
function previewExtraPayment({ loan, pendingInstallments = [], paymentAmount, paymentType = 'EXTRA_CAPITAL', recalculateInterest = true }) {
  const amt = round2(paymentAmount);
  const currentCap = round2(loan.capital_balance);
  const currentInt = round2(loan.interest_balance);
  const currentTot = round2(currentCap + currentInt);
  const rate = Number(loan.monthly_interest_rate || 0);

  if (amt <= 0) {
    throw new Error('El monto del abono debe ser mayor que cero.');
  }

  let capitalApplied = 0;
  let interestApplied = 0;
  let newCapitalBalance = currentCap;
  let newInterestBalance = currentInt;
  let remainingInstallments = [];
  let installmentUpdates = [];
  let settlesLoan = false;

  if (paymentType === 'LIQUIDATION') {
    capitalApplied = currentCap;
    if (recalculateInterest) {
      // Liquidación anticipada: cobra intereses solo de cuotas vencidas/parciales si hubiera, exonerando intereses futuros no devengados
      const accruedInt = round2(
        pendingInstallments
          .filter(i => i.status === 'OVERDUE' || i.status === 'PARTIAL')
          .reduce((s, i) => s + Math.max(0, Number(i.interest_amount) - Number(i.paid_interest || 0)), 0)
      );
      interestApplied = Math.min(currentInt, accruedInt);
      newInterestBalance = 0;
    } else {
      interestApplied = currentInt;
      newInterestBalance = 0;
    }
    newCapitalBalance = 0;
    settlesLoan = true;
  } else if (paymentType === 'EXTRA_CAPITAL') {
    capitalApplied = Math.min(currentCap, amt);
    interestApplied = amt > currentCap ? Math.min(currentInt, round2(amt - currentCap)) : 0;
    newCapitalBalance = round2(currentCap - capitalApplied);

    const openCount = Math.max(1, pendingInstallments.length);
    if (newCapitalBalance <= 0.01) {
      newCapitalBalance = 0;
      newInterestBalance = recalculateInterest ? 0 : round2(currentInt - interestApplied);
      settlesLoan = newInterestBalance <= 0.01;
    } else if (recalculateInterest) {
      const remMonths = loan.payment_frequency === 'mensual' ? openCount : openCount / 2;
      newInterestBalance = round2(newCapitalBalance * (rate / 100) * remMonths);
    } else {
      newInterestBalance = round2(currentInt - interestApplied);
    }

    if (!settlesLoan && openCount > 0) {
      const baseCap = round2(newCapitalBalance / openCount);
      const baseInt = round2(newInterestBalance / openCount);
      let sC = 0;
      let sI = 0;
      remainingInstallments = pendingInstallments.map((inst, idx) => {
        const isLast = idx === pendingInstallments.length - 1;
        const c = isLast ? round2(newCapitalBalance - sC) : baseCap;
        const i = isLast ? round2(newInterestBalance - sI) : baseInt;
        sC = round2(sC + c);
        sI = round2(sI + i);
        return {
          installment_number: inst.installment_number,
          due_date: inst.due_date,
          capital_amount: c,
          interest_amount: i,
          total_amount: round2(c + i)
        };
      });
    }
  } else {
    // ADVANCE_INSTALLMENT / DIRECT_PAYMENT: cubre primero interés vencido y luego capital de las cuotas en orden
    let rem = amt;
    for (const inst of pendingInstallments) {
      if (rem <= 0) {
        remainingInstallments.push({
          installment_number: inst.installment_number,
          due_date: inst.due_date,
          capital_amount: round2(Number(inst.capital_amount) - Number(inst.paid_capital || 0)),
          interest_amount: round2(Number(inst.interest_amount) - Number(inst.paid_interest || 0)),
          total_amount: round2(Number(inst.total_amount) - Number(inst.paid_capital || 0) - Number(inst.paid_interest || 0))
        });
        continue;
      }
      const needInt = round2(Math.max(0, Number(inst.interest_amount) - Number(inst.paid_interest || 0)));
      const needCap = round2(Math.max(0, Number(inst.capital_amount) - Number(inst.paid_capital || 0)));
      const payInt = Math.min(rem, needInt);
      rem = round2(rem - payInt);
      const payCap = Math.min(rem, needCap);
      rem = round2(rem - payCap);
      interestApplied = round2(interestApplied + payInt);
      capitalApplied = round2(capitalApplied + payCap);

      if (payInt > 0.005 || payCap > 0.005) {
        const newPaidInt = round2(Number(inst.paid_interest || 0) + payInt);
        const newPaidCap = round2(Number(inst.paid_capital || 0) + payCap);
        const isFullyPaid =
          round2(Number(inst.interest_amount) - newPaidInt) <= 0.01 &&
          round2(Number(inst.capital_amount) - newPaidCap) <= 0.01;
        installmentUpdates.push({
          id: inst.id,
          installment_number: inst.installment_number,
          payCap,
          payInt,
          newPaidCap,
          newPaidInt,
          isFullyPaid
        });
      }

      const leftInt = round2(needInt - payInt);
      const leftCap = round2(needCap - payCap);
      if (leftInt + leftCap > 0.01) {
        remainingInstallments.push({
          installment_number: inst.installment_number,
          due_date: inst.due_date,
          capital_amount: leftCap,
          interest_amount: leftInt,
          total_amount: round2(leftCap + leftInt)
        });
      }
    }
    newCapitalBalance = round2(Math.max(0, currentCap - capitalApplied));
    newInterestBalance = round2(Math.max(0, currentInt - interestApplied));
    settlesLoan = newCapitalBalance <= 0.01 && newInterestBalance <= 0.01;
  }

  return {
    paymentType,
    recalculateInterest: Boolean(recalculateInterest),
    requestedAmount: amt,
    totalApplied: round2(capitalApplied + interestApplied),
    capitalApplied,
    interestApplied,
    previousBalances: { capital: currentCap, interest: currentInt, total: currentTot },
    newBalances: {
      capital: newCapitalBalance,
      interest: newInterestBalance,
      total: round2(newCapitalBalance + newInterestBalance)
    },
    settlesLoan,
    remainingInstallments,
    installmentUpdates
  };
}

module.exports = {
  round2,
  formatDateIso,
  getNextQuincenaDates,
  getNextMonthlyDates,
  calculateLoanSimulation,
  computeDominicanLaborCoverage,
  computeFundAvailable,
  getTenureMonths,
  evaluateEmployeeEligibility,
  previewExtraPayment
};
