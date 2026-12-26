const nodemailer = require('nodemailer');
const { generateOtpCode, generateSalt, hashOtp, verifyOtpHash, maskEmail } = require('./cryptoStorage');

const PURPOSE_LABELS = {
  ACCESS: 'Acceso seguro a Préstame',
  SIGN_CONTRACT: 'Firma electrónica de Contrato de Préstamo',
  SIGN_DEDUCTION_AUTH: 'Firma electrónica de Autorización de Descuento por Nómina',
  DISBURSEMENT: 'Autorización final de Desembolso',
  EXTERNAL_CONFIRM: 'Confirmación de solicitud externa'
};

async function sendPrestaleEmail(pool, { to, subject, html, dryRun = false }) {
  if (dryRun) {
    return { sent: true, dryRun: true };
  }
  const [settings] = await pool.query('SELECT * FROM email_settings LIMIT 1');
  const s = settings[0] || {};
  const host = s.smtp_host || process.env.SMTP_HOST;
  const port = Number(s.smtp_port || process.env.SMTP_PORT || 465);
  const user = s.smtp_user || process.env.SMTP_USER;
  const pass = s.smtp_pass || process.env.SMTP_PASS;
  const fromName = s.smtp_from || 'PLAN BEAUTY · PRÉSTALE';

  if (!host || !user || !pass) {
    throw new Error('Servidor SMTP no configurado para enviar códigos OTP.');
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465 || process.env.SMTP_SECURE === 'true',
    auth: { user, pass }
  });

  await transporter.sendMail({
    from: `"${fromName}" <${user}>`,
    to,
    subject,
    html
  });

  return { sent: true, dryRun: false };
}

async function createAndSendOtp(pool, {
  companyId = 1,
  loanId = null,
  employeeId = null,
  externalBorrowerId = null,
  purpose = 'ACCESS',
  targetEmail,
  recipientName = 'Colaborador',
  contextLabel = '',
  policy = null,
  deviceInfo = '',
  ipAddress = '',
  dryRun = false
}) {
  if (!targetEmail || !String(targetEmail).includes('@')) {
    throw new Error('Correo electrónico personal inválido o no registrado.');
  }

  const ttlMinutes = Math.max(2, Math.min(30, Number(policy?.otp_ttl_minutes || 10)));
  const maxAttempts = Math.max(3, Math.min(10, Number(policy?.otp_max_attempts || 5)));

  // Invalidar OTPs pendientes previos del mismo propósito
  await pool.query(
    `UPDATE loan_otp_challenges
     SET status = 'SUPERSEDED'
     WHERE company_id = ? AND purpose = ? AND status = 'PENDING'
       AND COALESCE(employee_id, 0) = COALESCE(?, 0)
       AND COALESCE(loan_id, 0) = COALESCE(?, 0)`,
    [companyId, purpose, employeeId, loanId]
  );

  const code = generateOtpCode();
  const salt = generateSalt();
  const codeHash = hashOtp(code, salt);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  const [result] = await pool.query(
    `INSERT INTO loan_otp_challenges
      (company_id, loan_id, employee_id, external_borrower_id, purpose, target_email, code_hash, salt, max_attempts, expires_at, status, device_info, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
    [
      companyId,
      loanId || null,
      employeeId || null,
      externalBorrowerId || null,
      purpose,
      String(targetEmail).trim().toLowerCase(),
      codeHash,
      salt,
      maxAttempts,
      expiresAt,
      String(deviceInfo || '').slice(0, 250),
      String(ipAddress || '').slice(0, 60)
    ]
  );

  const label = PURPOSE_LABELS[purpose] || 'Verificación de seguridad';
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #0f172a; color: #fff; padding: 18px 24px;">
        <h2 style="margin: 0; font-size: 18px;">Préstame · Código de Seguridad</h2>
        <p style="margin: 4px 0 0; font-size: 12px; color: #93c5fd;">${label}</p>
      </div>
      <div style="padding: 24px; color: #0f172a;">
        <p style="margin: 0 0 12px;">Hola <strong>${recipientName}</strong>,</p>
        <p style="margin: 0 0 16px; font-size: 14px; color: #475569;">
          Usa el siguiente código de un solo uso para completar: <strong>${label}</strong>${contextLabel ? ` (${contextLabel})` : ''}.
        </p>
        <div style="background: #eff6ff; border: 2px dashed #2563eb; border-radius: 10px; padding: 16px; text-align: center; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #1e40af; margin-bottom: 16px;">
          ${code}
        </div>
        <p style="margin: 0; font-size: 12px; color: #64748b;">
          Este código expira en <strong>${ttlMinutes} minutos</strong> y es de un solo uso. Si no solicitaste esta operación, ignora este correo y notifica a administración.
        </p>
      </div>
    </div>
  `;

  await sendPrestaleEmail(pool, {
    to: String(targetEmail).trim(),
    subject: `Código de seguridad (${purpose === 'DISBURSEMENT' ? 'Desembolso' : 'Préstame'}): ${code}`,
    html,
    dryRun
  });

  return {
    challengeId: result.insertId,
    maskedEmail: maskEmail(targetEmail),
    expiresAt: expiresAt.toISOString(),
    ttlMinutes,
    ...(dryRun ? { _testCode: code } : {})
  };
}

async function verifyOtpChallenge(pool, { challengeId, companyId = 1, employeeId = null, loanId = null, purpose, code }) {
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, error: 'El código de seguridad debe tener 6 dígitos.' };
  }

  const [rows] = await pool.query(
    `SELECT * FROM loan_otp_challenges
     WHERE id = ? AND company_id = ? AND purpose = ?
     LIMIT 1`,
    [challengeId, companyId, purpose]
  );

  if (rows.length === 0) {
    return { valid: false, error: 'Desafío OTP no encontrado o propósito inválido.' };
  }
  const ch = rows[0];

  if (employeeId !== null && Number(ch.employee_id) !== Number(employeeId)) {
    return { valid: false, error: 'Este código OTP no pertenece al empleado indicado.' };
  }
  if (loanId !== null && Number(ch.loan_id || 0) !== Number(loanId)) {
    return { valid: false, error: 'Este código OTP no pertenece a esta solicitud.' };
  }
  if (ch.status === 'VERIFIED' || ch.used_at) {
    return { valid: false, error: 'Este código OTP ya fue utilizado.' };
  }
  if (ch.status === 'LOCKED') {
    return { valid: false, error: 'Código OTP bloqueado por exceso de intentos. Solicita uno nuevo.' };
  }
  if (ch.status === 'SUPERSEDED') {
    return { valid: false, error: 'Este código OTP fue reemplazado por uno más reciente.' };
  }
  if (new Date(ch.expires_at).getTime() < Date.now()) {
    await pool.query("UPDATE loan_otp_challenges SET status = 'EXPIRED' WHERE id = ?", [ch.id]);
    return { valid: false, error: 'El código OTP ha expirado. Solicita uno nuevo.' };
  }

  const isMatch = verifyOtpHash(cleanCode, ch.salt, ch.code_hash);
  if (!isMatch) {
    const newAttempts = Number(ch.attempts || 0) + 1;
    const locked = newAttempts >= Number(ch.max_attempts || 5);
    await pool.query(
      'UPDATE loan_otp_challenges SET attempts = ?, status = ? WHERE id = ?',
      [newAttempts, locked ? 'LOCKED' : 'PENDING', ch.id]
    );
    return {
      valid: false,
      error: locked
        ? 'Código OTP bloqueado por exceso de intentos. Solicita uno nuevo.'
        : `Código incorrecto. Intentos restantes: ${Math.max(0, Number(ch.max_attempts || 5) - newAttempts)}.`
    };
  }

  const [upd] = await pool.query(
    `UPDATE loan_otp_challenges
     SET status = 'VERIFIED', used_at = NOW(), attempts = attempts + 1
     WHERE id = ? AND status = 'PENDING' AND used_at IS NULL`,
    [ch.id]
  );
  if (upd.affectedRows === 0) {
    return { valid: false, error: 'Este código OTP ya fue utilizado.' };
  }

  return {
    valid: true,
    challengeId: ch.id,
    targetEmail: ch.target_email,
    employeeId: ch.employee_id,
    loanId: ch.loan_id,
    purpose: ch.purpose
  };
}

function formatStatusMoney(val) {
  return `RD$ ${Number(val || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStepTrackerHtml(activeStep, isRejected = false) {
  const steps = [
    { num: 1, label: 'Solicitud' },
    { num: 2, label: 'Evaluación' },
    { num: 3, label: 'Autorizar' },
    { num: 4, label: 'Activo' }
  ];

  const cells = steps.map((st, idx) => {
    const isDone = !isRejected && activeStep > st.num;
    const isCurrent = !isRejected && activeStep === st.num;
    const isFail = isRejected && st.num === 2;

    const circleBg = isFail ? '#dc2626' : isDone ? '#16a34a' : isCurrent ? '#1d4ed8' : '#e2e8f0';
    const circleFg = (isFail || isDone || isCurrent) ? '#ffffff' : '#64748b';
    const textColor = isFail ? '#991b1b' : isDone ? '#166534' : isCurrent ? '#1e3a8a' : '#94a3b8';
    const symbol = isFail ? '✕' : isDone ? '✓' : String(st.num);
    const barColor = !isRejected && activeStep > st.num ? '#16a34a' : '#e2e8f0';

    return `
      <td style="text-align:center; width:25%; vertical-align:top; padding:4px 2px;">
        <div style="width:28px; height:28px; line-height:28px; border-radius:50%; background:${circleBg}; color:${circleFg}; font-weight:900; font-size:13px; margin:0 auto 4px;">
          ${symbol}
        </div>
        <div style="font-size:11px; font-weight:${(isCurrent || isDone || isFail) ? '800' : '600'}; color:${textColor};">
          ${st.label}
        </div>
        ${idx < 3 ? `<div style="height:2px; background:${barColor}; margin-top:4px;"></div>` : ''}
      </td>
    `;
  }).join('');

  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse; margin:14px 0 18px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:10px;">
      <tr>${cells}</tr>
    </table>
  `;
}

async function sendLoanStatusEmail(pool, {
  to,
  recipientName = 'Colaborador',
  reference = '',
  statusEvent,
  loan = {},
  extra = {},
  dryRun = false
}) {
  if (!to || !String(to).includes('@')) {
    return { sent: false, reason: 'missing_email' };
  }

  const reqAmt = Number(loan.requested_amount || 0);
  const appAmt = Number(loan.approved_amount || loan.requested_amount || 0);
  const termMonths = Number(loan.term_months || 0);
  const instCount = Number(loan.installment_count || 0);
  const instAmt = Number(loan.installment_amount || 0);
  const rateVal = Number(loan.monthly_interest_rate || 0);
  const totalPayable = Number(loan.total_payable || 0);
  const freqRaw = String(loan.payment_frequency || 'quincenal').toLowerCase();
  const freqLabel = freqRaw === 'mensual' ? 'mensuales' : 'quincenales';
  const freqSingle = freqRaw === 'mensual' ? 'Mensual' : 'Quincenal';
  const bankMask = loan.bank_name
    ? `${loan.bank_name} •••• ${loan.bank_account_last4 || '****'}`
    : 'Pendiente de confirmar';

  const CONFIG = {
    SUBMITTED: {
      step: 2,
      rejected: false,
      badgeBg: '#fef3c7',
      badgeFg: '#92400e',
      badgeText: 'En evaluación',
      subject: `Recibimos tu solicitud de préstamo ${reference}`,
      headline: 'Solicitud enviada correctamente',
      intro: 'Hemos recibido tu solicitud junto con tu carta manuscrita y fotos de tu cédula. El equipo de administración la revisará pronto.',
      nextSteps: [
        'No necesitas hacer nada en la tablet por ahora.',
        'Te avisaremos por este correo apenas sea aprobada, requiera corrección o tenga una respuesta.',
        'Cuando sea aprobada, pasarás por la tablet para revisar tus <strong>cuotas definitivas</strong>, firmar el <strong>Contrato</strong> y la <strong>Autorización de descuento</strong>, y autorizar el desembolso con OTP.'
      ]
    },
    CORRECTION_REQUESTED: {
      step: 1,
      rejected: false,
      badgeBg: '#ffedd5',
      badgeFg: '#9a3412',
      badgeText: 'Corrección requerida',
      subject: `Acción requerida en tu solicitud ${reference}`,
      headline: 'Necesitamos un ajuste en tu expediente',
      intro: 'Para continuar con la evaluación de tu préstamo, necesitamos que corrijas o actualices lo siguiente:',
      noteTitle: 'Observación de administración',
      nextSteps: [
        'Acércate a la tablet del salón y toca <strong>Préstame</strong> junto a tu nombre.',
        'Ingresa con el código OTP que te llegará a tu correo.',
        'Toca <strong>Continuar expediente</strong>, realiza la corrección indicada y vuelve a enviar la solicitud.'
      ]
    },
    APPROVED: {
      step: 3,
      rejected: false,
      badgeBg: '#dbeafe',
      badgeFg: '#1e40af',
      badgeText: extra.isPartial ? 'Aprobada (parcial) · Pendiente OTP' : 'Aprobada · Pendiente OTP',
      subject: `¡Tu préstamo ${reference} fue aprobado! Falta tu autorización`,
      headline: extra.isPartial ? '¡Préstamo aprobado parcialmente!' : '¡Tu solicitud fue aprobada!',
      intro: extra.conditionsChanged
        ? 'Tu préstamo fue aprobado con condiciones ajustadas y el capital ya está reservado. Solo falta que revises tus cuotas definitivas, firmes el contrato y la autorización de descuento, y autorices el desembolso en la tablet.'
        : 'Tu préstamo fue aprobado y el capital ya está reservado. Para que Finanzas pueda transferirte, solo falta que revises tus cuotas aprobadas, firmes tus documentos y autorices el desembolso en la tablet.',
      noteTitle: 'Nota de administración',
      nextSteps: [
        'Ve a la tablet del salón, selecciona tu nombre y toca <strong>Préstame</strong>.',
        'Ingresa con el código OTP de acceso que recibirás en tu correo.',
        'Revisa tus <strong>cuotas definitivas</strong> y firma con OTP el <strong>Contrato</strong> y la <strong>Autorización de descuento</strong>.',
        'Pulsa <strong>Autorizar desembolso con código OTP</strong> para que Finanzas realice tu transferencia.'
      ]
    },
    REJECTED: {
      step: 2,
      rejected: true,
      badgeBg: '#fee2e2',
      badgeFg: '#991b1b',
      badgeText: 'No aprobada',
      subject: `Actualización sobre tu solicitud ${reference}`,
      headline: 'Tu solicitud no fue aprobada',
      intro: 'Lamentamos informarte que en esta ocasión no pudimos aprobar tu solicitud de préstamo.',
      noteTitle: 'Motivo indicado',
      nextSteps: [
        'Si tienes dudas sobre el motivo, puedes conversar directamente con administración.',
        'Cuando cumplas nuevamente las condiciones del programa, podrás realizar una nueva solicitud desde la tablet.'
      ]
    },
    DISBURSEMENT_AUTHORIZED: {
      step: 3,
      rejected: false,
      badgeBg: '#e0e7ff',
      badgeFg: '#3730a3',
      badgeText: 'Autorizado · Pendiente depósito',
      subject: `Autorización de desembolso registrada (${reference})`,
      headline: 'Autorización recibida por Finanzas',
      intro: 'Confirmamos que autorizaste el desembolso mediante código OTP. Tu préstamo todavía <strong>no tiene deuda activa</strong> hasta que se realice la transferencia bancaria.',
      nextSteps: [
        'No necesitas realizar otra acción en la tablet por ahora.',
        `Finanzas realizará la transferencia a tu cuenta <strong>${escapeHtml(bankMask)}</strong>.`,
        'Recibirás otro correo con tu comprobante y tu calendario de cuotas apenas se confirme el depósito.'
      ]
    },
    ACTIVE: {
      step: 4,
      rejected: false,
      badgeBg: '#dcfce7',
      badgeFg: '#166534',
      badgeText: 'Préstamo activo',
      subject: `Transferencia confirmada · Préstamo activo ${reference}`,
      headline: '¡Tu préstamo ya está activo!',
      intro: 'Finanzas confirmó la transferencia bancaria a tu cuenta. Tu tabla oficial de cuotas ya está disponible.',
      nextSteps: [
        `Verifica el depósito en tu cuenta (${escapeHtml(extra.transferBank || loan.transfer_bank || bankMask)}${extra.transferReference ? ` · Ref: ${escapeHtml(extra.transferReference)}` : ''}).`,
        'Las cuotas se descontarán automáticamente en nómina según tu calendario.',
        'Puedes consultar tu saldo, cada cuota y descargar tu contrato o tabla en PDF en la tablet → <strong>Préstame</strong>.'
      ]
    },
    LIQUIDATED: {
      step: 4,
      rejected: false,
      badgeBg: '#ecfdf5',
      badgeFg: '#065f46',
      badgeText: 'Liquidado · Saldo RD$ 0.00',
      subject: `¡Felicidades! Préstamo liquidado (${reference})`,
      headline: 'Tu préstamo quedó totalmente saldado',
      intro: 'Confirmamos que tu saldo pendiente llegó a <strong>RD$ 0.00</strong>. Ya generamos tu Constancia de Saldo Cero.',
      nextSteps: [
        'No se aplicarán más descuentos en nómina por este préstamo.',
        'Puedes descargar tu <strong>Constancia de Saldo Cero</strong> desde la tablet → <strong>Préstame</strong> → pestaña <strong>Documentos</strong>.'
      ]
    }
  };

  const cfg = CONFIG[statusEvent];
  if (!cfg) return { sent: false, reason: 'unknown_event' };

  const noteHtml = extra.extraNote
    ? `<div style="background:#fffbeb; border:1px solid #fcd34d; border-radius:10px; padding:12px 14px; margin:14px 0; font-size:13px; color:#78350f;">
         <strong>${cfg.noteTitle || 'Nota'}:</strong> ${escapeHtml(extra.extraNote)}
       </div>`
    : '';

  const partialHtml = (statusEvent === 'APPROVED' && extra.isPartial)
    ? `<div style="background:#fef3c7; border:1px solid #f59e0b; border-radius:8px; padding:8px 12px; margin-bottom:12px; font-size:12px; font-weight:700; color:#92400e;">
         Aprobación parcial: Solicitado ${formatStatusMoney(reqAmt)} → Aprobado ${formatStatusMoney(appAmt)}
       </div>`
    : '';

  const detailRows = [];
  detailRows.push(['Referencia', escapeHtml(reference)]);
  if (statusEvent === 'SUBMITTED') {
    detailRows.push(['Monto solicitado', formatStatusMoney(reqAmt)]);
    if (termMonths > 0) detailRows.push(['Plazo', `${termMonths} mes(es)`]);
    if (rateVal >= 0) detailRows.push(['Interés', `${rateVal}% mensual`]);
    detailRows.push(['Frecuencia de pago', freqSingle]);
  } else {
    detailRows.push([statusEvent === 'APPROVED' || statusEvent === 'ACTIVE' || statusEvent === 'DISBURSEMENT_AUTHORIZED' ? 'Monto aprobado' : 'Monto solicitado', formatStatusMoney(statusEvent === 'REJECTED' ? reqAmt : appAmt)]);
    if (termMonths > 0) detailRows.push(['Plazo', `${termMonths} mes(es)${instCount > 0 ? ` (${instCount} cuotas ${freqLabel})` : ''}`]);
    if (rateVal >= 0 && statusEvent !== 'REJECTED') detailRows.push(['Interés', `${rateVal}% mensual`]);
    if (instAmt > 0 && statusEvent !== 'REJECTED') detailRows.push([`Cuota ${freqRaw === 'mensual' ? 'mensual' : 'quincenal'}`, formatStatusMoney(instAmt)]);
    if (totalPayable > 0 && statusEvent !== 'REJECTED') detailRows.push(['Total a pagar', formatStatusMoney(totalPayable)]);
  }
  if (statusEvent === 'ACTIVE') {
    if (extra.transferDate) detailRows.push(['Fecha de transferencia', escapeHtml(extra.transferDate)]);
    if (extra.transferReference) detailRows.push(['Referencia bancaria', escapeHtml(extra.transferReference)]);
    if (extra.firstDueDate) detailRows.push(['Primera cuota', escapeHtml(extra.firstDueDate)]);
  }
  if (statusEvent === 'LIQUIDATED') {
    detailRows.push(['Saldo actual', 'RD$ 0.00']);
  }

  const detailsTableHtml = detailRows.map(([k, v]) => `
    <tr>
      <td style="padding:5px 0; color:#64748b; font-size:13px;">${k}:</td>
      <td style="padding:5px 0; color:#0f172a; font-size:13px; font-weight:700; text-align:right;">${v}</td>
    </tr>
  `).join('');

  const stepsListHtml = cfg.nextSteps.map((s, idx) => `
    <tr>
      <td style="width:24px; vertical-align:top; padding:4px 0;">
        <div style="width:20px; height:20px; line-height:20px; border-radius:50%; background:#1d4ed8; color:#ffffff; font-size:11px; font-weight:800; text-align:center;">${idx + 1}</div>
      </td>
      <td style="vertical-align:top; padding:4px 0 6px 8px; font-size:13px; color:#1e293b; line-height:1.45;">${s}</td>
    </tr>
  `).join('');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width:560px; margin:0 auto; border:1px solid #e2e8f0; border-radius:14px; overflow:hidden; background:#ffffff;">
      <div style="background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%); color:#ffffff; padding:20px 24px;">
        <div style="font-size:11px; font-weight:700; color:#93c5fd; letter-spacing:0.6px; text-transform:uppercase;">Préstame · Plan Beauty RD</div>
        <h2 style="margin:6px 0 8px; font-size:20px; line-height:1.25;">${cfg.headline}</h2>
        <span style="display:inline-block; background:${cfg.badgeBg}; color:${cfg.badgeFg}; padding:4px 10px; border-radius:999px; font-size:11px; font-weight:800;">
          ${cfg.badgeText}
        </span>
      </div>

      <div style="padding:22px 24px; color:#0f172a;">
        <p style="margin:0 0 8px; font-size:14px;">Hola <strong>${escapeHtml(recipientName)}</strong>,</p>
        <p style="margin:0 0 12px; font-size:14px; color:#475569; line-height:1.5;">${cfg.intro}</p>

        ${buildStepTrackerHtml(cfg.step, cfg.rejected)}
        ${partialHtml}
        ${noteHtml}

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; margin-bottom:16px;">
          ${detailsTableHtml}
        </table>

        <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:10px; padding:14px 16px;">
          <div style="font-size:13px; font-weight:900; color:#1e3a8a; margin-bottom:8px;">¿Qué debes hacer ahora?</div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
            ${stepsListHtml}
          </table>
        </div>

        <p style="margin:18px 0 0; font-size:11px; color:#94a3b8; text-align:center;">
          Notificación automática del programa Préstame · Si tienes dudas, consulta con administración.
        </p>
      </div>
    </div>
  `;

  await sendPrestaleEmail(pool, {
    to: String(to).trim(),
    subject: cfg.subject,
    html,
    dryRun
  });

  return { sent: true, statusEvent, dryRun };
}

module.exports = {
  PURPOSE_LABELS,
  sendPrestaleEmail,
  sendLoanStatusEmail,
  createAndSendOtp,
  verifyOtpChallenge
};
