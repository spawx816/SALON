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

module.exports = {
  PURPOSE_LABELS,
  sendPrestaleEmail,
  createAndSendOtp,
  verifyOtpChallenge
};
