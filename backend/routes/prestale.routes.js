const express = require('express');
const { ensurePrestaleSchema } = require('../services/prestale/schema');
const {
  encryptSensitive,
  sha256Text,
  signKioskToken,
  verifyKioskToken,
  maskEmail,
  savePrivateFile,
  readPrivateFile
} = require('../services/prestale/cryptoStorage');
const {
  round2,
  calculateLoanSimulation,
  computeFundAvailable,
  evaluateEmployeeEligibility,
  previewExtraPayment
} = require('../services/prestale/calculator');
const {
  DEFAULT_CONTRACT_TEMPLATE,
  DEFAULT_DEDUCTION_AUTH_TEMPLATE,
  DEFAULT_ZERO_BALANCE_TEMPLATE,
  renderTemplate,
  buildLoanTemplateVars,
  generateDocumentPdfBuffer
} = require('../services/prestale/templates');
const {
  createAndSendOtp,
  verifyOtpChallenge,
  sendPrestaleEmail,
  sendLoanStatusEmail
} = require('../services/prestale/otpService');
const { cancelPendingDiscountsForLoan } = require('../services/prestale/payrollIntegration');

const ALL_PRESTALE_PERMS = [
  'loans_view',
  'loans_request',
  'loans_approve',
  'loans_disburse',
  'loans_pay',
  'loans_reverse',
  'loans_configure',
  'loans_audit',
  'loans_export'
];

function createPrestaleRouter(pool, options = {}) {
  const router = express.Router();
  const dryRunEmail = Boolean(options.dryRunEmail);
  const onOtpCreatedForTest = typeof options.onOtpCreatedForTest === 'function' ? options.onOtpCreatedForTest : null;

  let schemaReady = false;
  const ensureReady = async () => {
    if (schemaReady) return;
    await ensurePrestaleSchema(pool);
    schemaReady = true;
  };

  // Feature flag check (enabled by default unless explicitly set to 'false')
  router.use(async (req, res, next) => {
    if (process.env.PRESTALE_ENABLED === 'false') {
      return res.status(503).json({ error: 'Módulo Préstale deshabilitado temporalmente.' });
    }
    try {
      await ensureReady();
      next();
    } catch (err) {
      console.error('[PRESTALE SCHEMA INIT ERROR]:', err.message);
      res.status(500).json({ error: 'Error inicializando esquema de Préstale.' });
    }
  });

  const getClientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();

  const logAudit = async (connOrPool, { companyId = 1, loanId = null, eventType, description, actorType = 'system', actorId = null, actorName = 'Sistema', metadata = null, ipAddress = '' }) => {
    await connOrPool.query(
      `INSERT INTO loan_audit_logs (company_id, loan_id, event_type, description, actor_type, actor_id, actor_name, metadata_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [companyId, loanId, eventType, description, actorType, actorId ? String(actorId) : null, actorName, metadata ? JSON.stringify(metadata) : null, String(ipAddress || '').slice(0, 60)]
    );
  };

  const getActivePolicy = async (connOrPool, companyId = 1) => {
    const [rows] = await connOrPool.query(
      'SELECT * FROM loan_policies WHERE company_id = ? AND is_active = 1 ORDER BY version DESC, id DESC LIMIT 1',
      [companyId]
    );
    return rows[0] || null;
  };

  const getNextLoanReference = async (connOrPool, companyId = 1) => {
    const [rows] = await connOrPool.query(
      "SELECT MAX(CAST(SUBSTRING_INDEX(reference, '-', -1) AS UNSIGNED)) as max_num FROM loans WHERE company_id = ? AND reference LIKE 'PRE-%'",
      [companyId]
    );
    const nextNum = Number(rows[0]?.max_num || 0) + 1;
    return `PRE-${String(nextNum).padStart(6, '0')}`;
  };

  const getEmployeeContext = async (connOrPool, companyId, employeeId) => {
    const [[empRows], [profRows]] = await Promise.all([
      connOrPool.query(
        'SELECT id, nombre, cedula, direccion, posicion, localidad, salon_id, email, fecha_entrada, status, salario_base, tipo_salario FROM staff_records WHERE id = ? LIMIT 1',
        [employeeId]
      ),
      connOrPool.query(
        'SELECT * FROM loan_employee_profiles WHERE company_id = ? AND employee_id = ? LIMIT 1',
        [companyId, employeeId]
      )
    ]);
    const employee = empRows[0] || null;
    const profile = profRows[0] || null;
    let salonName = employee?.localidad || '';
    if (employee?.salon_id) {
      const [sRows] = await connOrPool.query('SELECT name FROM salons WHERE id = ? LIMIT 1', [employee.salon_id]);
      if (sRows[0]?.name) salonName = sRows[0].name;
    }
    return { employee, profile, salonName };
  };

  const getTargetEmail = (employee, profile) => {
    return (profile?.verified_email || employee?.email || '').trim().toLowerCase();
  };

  // Notificación no bloqueante al correo del empleado con estado y paso a paso
  const notifyEmployeeLoanStatus = async (loanId, statusEvent, extra = {}) => {
    try {
      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? LIMIT 1', [loanId]);
      const loan = loanRows[0];
      if (!loan || !loan.employee_id) return;
      const { employee, profile } = await getEmployeeContext(pool, loan.company_id || 1, loan.employee_id);
      const targetEmail = getTargetEmail(employee, profile);
      if (!targetEmail) return;
      await sendLoanStatusEmail(pool, {
        to: targetEmail,
        recipientName: employee?.nombre || 'Colaborador',
        reference: loan.reference,
        statusEvent,
        loan,
        extra,
        dryRun: dryRunEmail
      });
    } catch (mailErr) {
      console.warn(`[PRESTALE STATUS EMAIL WARN ${statusEvent} loan#${loanId}]:`, mailErr.message);
    }
  };

  const getSignatureState = async (connOrPool, loanId) => {
    const [docs] = await connOrPool.query(
      "SELECT doc_type, MAX(version) as max_ver FROM loan_documents WHERE loan_id = ? AND doc_type IN ('HANDWRITTEN_LETTER','ID_FRONT','ID_BACK','CONTRACT_PDF','DEDUCTION_AUTH_PDF') GROUP BY doc_type",
      [loanId]
    );
    const [sigs] = await connOrPool.query(
      'SELECT doc_type, MAX(document_version) as signed_ver FROM loan_signatures WHERE loan_id = ? GROUP BY doc_type',
      [loanId]
    );
    const docVer = Object.fromEntries(docs.map(d => [d.doc_type, Number(d.max_ver || 0)]));
    const sigVer = Object.fromEntries(sigs.map(s => [s.doc_type, Number(s.signed_ver || 0)]));

    const hasLetter = (docVer.HANDWRITTEN_LETTER || 0) > 0;
    const hasIdFront = (docVer.ID_FRONT || 0) > 0;
    const hasIdBack = (docVer.ID_BACK || 0) > 0;
    const hasContractSigned = (sigVer.CONTRACT || 0) > 0 && (sigVer.CONTRACT || 0) >= (docVer.CONTRACT_PDF || 0);
    const hasDeductionAuthSigned = (sigVer.DEDUCTION_AUTH || 0) > 0 && (sigVer.DEDUCTION_AUTH || 0) >= (docVer.DEDUCTION_AUTH_PDF || 0);

    const submissionMissing = [];
    if (!hasLetter) submissionMissing.push('Carta manuscrita');
    if (!hasIdFront) submissionMissing.push('Cédula (frente)');
    if (!hasIdBack) submissionMissing.push('Cédula (reverso)');

    const signingMissing = [];
    if (!hasContractSigned) signingMissing.push('Contrato firmado con OTP');
    if (!hasDeductionAuthSigned) signingMissing.push('Autorización de descuento firmada con OTP');

    const missing = [...submissionMissing, ...signingMissing];

    return {
      submissionComplete: submissionMissing.length === 0,
      signingComplete: signingMissing.length === 0,
      complete: missing.length === 0,
      hasLetter,
      hasIdFront,
      hasIdBack,
      hasContractSigned,
      hasDeductionAuthSigned,
      submissionMissing,
      signingMissing,
      missing,
      docVer,
      sigVer
    };
  };

  // --- AUTH MIDDLEWARE ---

  const requireKioskToken = (req, res, next) => {
    const token = req.headers['x-prestale-token'];
    const decoded = verifyKioskToken(token);
    if (!decoded || !decoded.employeeId) {
      return res.status(401).json({
        error: 'Sesión privada de Préstame expirada o no válida. Verifica tu identidad nuevamente con código OTP.',
        code: 'KIOSK_OTP_REQUIRED'
      });
    }
    req.kioskAuth = decoded;
    next();
  };

  const requirePerm = (permKey) => async (req, res, next) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Sesión requerida para acceder a Préstale.', code: 'AUTH_REQUIRED' });
    }
    if (req.authUser.role === 'admin') {
      return next();
    }
    try {
      const [rows] = await pool.query(
        'SELECT r.permisos FROM users u LEFT JOIN roles r ON u.role_id = r.id WHERE u.id = ? LIMIT 1',
        [req.authUser.id]
      );
      const raw = rows[0]?.permisos;
      let perms = {};
      if (raw) {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed) && parsed.includes('all')) return next();
        perms = parsed || {};
      }
      if (perms[permKey] === true || perms.loans_all === true) {
        return next();
      }
      return res.status(403).json({
        error: `Permiso insuficiente (${permKey}).`,
        code: 'FORBIDDEN_LOAN_PERM'
      });
    } catch (err) {
      return res.status(403).json({ error: 'No se pudieron verificar los permisos.' });
    }
  };

  const getActorName = (req) => req.authUser?.nombre || 'Administrador';

  // =====================================================================
  // 1. KIOSK / PRÉSTAME (EMPLEADO EN TABLET)
  // =====================================================================

  router.get('/kiosk/employees', async (req, res) => {
    try {
      const companyId = 1;
      const [rows] = await pool.query(`
        SELECT sr.id, sr.nombre, sr.posicion, sr.salon_id, sr.email,
               lep.verified_email, lep.email_verified_at, lep.bank_name, lep.account_last4, lep.bank_verified
        FROM staff_records sr
        LEFT JOIN loan_employee_profiles lep ON lep.company_id = ? AND lep.employee_id = sr.id
        WHERE sr.status = 'Activo'
        ORDER BY sr.nombre ASC
      `, [companyId]);

      res.json(rows.map(r => {
        const mail = (r.verified_email || r.email || '').trim();
        return {
          id: r.id,
          nombre: r.nombre,
          posicion: r.posicion,
          salon_id: r.salon_id,
          has_email: Boolean(mail && mail.includes('@')),
          email_verified: Boolean(r.email_verified_at),
          masked_email: mail ? maskEmail(mail) : null,
          has_bank_account: Boolean(r.bank_name && r.account_last4),
          bank_verified: Boolean(r.bank_verified),
          bank_last4: r.account_last4 || null
        };
      }));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Paso 1: Solicitar OTP de acceso (NO permite cambiar el correo desde aquí)
  router.post('/kiosk/otp/send', async (req, res) => {
    try {
      const companyId = 1;
      const { employee_id } = req.body;
      if (!employee_id) {
        return res.status(400).json({ error: 'employee_id es requerido.' });
      }
      const { employee, profile } = await getEmployeeContext(pool, companyId, employee_id);
      if (!employee || employee.status !== 'Activo') {
        return res.status(404).json({ error: 'Empleado activo no encontrado.' });
      }
      const targetEmail = getTargetEmail(employee, profile);
      if (!targetEmail || !targetEmail.includes('@')) {
        return res.status(400).json({ error: 'No tienes un correo personal registrado. Solicita a Administración que registre y verifique tu correo.' });
      }
      const policy = await getActivePolicy(pool, companyId);
      const otpRes = await createAndSendOtp(pool, {
        companyId,
        employeeId: employee.id,
        purpose: 'ACCESS',
        targetEmail,
        recipientName: employee.nombre,
        policy,
        deviceInfo: req.headers['user-agent'] || '',
        ipAddress: getClientIp(req),
        dryRun: dryRunEmail
      });
      if (onOtpCreatedForTest && otpRes._testCode) {
        onOtpCreatedForTest({ purpose: 'ACCESS', challengeId: otpRes.challengeId, code: otpRes._testCode });
      }
      await logAudit(pool, {
        companyId,
        eventType: 'KIOSK_OTP_SENT',
        description: `OTP de acceso enviado a ${otpRes.maskedEmail}`,
        actorType: 'employee',
        actorId: employee.id,
        actorName: employee.nombre,
        ipAddress: getClientIp(req)
      });
      const { _testCode, ...publicRes } = otpRes;
      res.json({ success: true, ...publicRes });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/kiosk/otp/verify', async (req, res) => {
    try {
      const companyId = 1;
      const { employee_id, challenge_id, code } = req.body;
      if (!employee_id || !challenge_id || !code) {
        return res.status(400).json({ error: 'employee_id, challenge_id y code son requeridos.' });
      }
      const check = await verifyOtpChallenge(pool, {
        challengeId: challenge_id,
        companyId,
        employeeId: employee_id,
        purpose: 'ACCESS',
        code
      });
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      const { employee, profile } = await getEmployeeContext(pool, companyId, employee_id);
      if (!employee) return res.status(404).json({ error: 'Empleado no encontrado.' });

      // Marcar correo verificado en loan_employee_profiles (NO altera staff_records)
      await pool.query(
        `INSERT INTO loan_employee_profiles (company_id, employee_id, verified_email, email_verified_at, updated_by)
         VALUES (?, ?, ?, NOW(), 'OTP_ACCESS')
         ON DUPLICATE KEY UPDATE verified_email = VALUES(verified_email), email_verified_at = NOW()`,
        [companyId, employee.id, check.targetEmail]
      );

      const ttlSeconds = 300; // Cierre automático por inactividad (5 min)
      const token = signKioskToken({
        companyId,
        employeeId: employee.id,
        otpChallengeId: check.challengeId,
        email: check.targetEmail
      }, ttlSeconds);

      await logAudit(pool, {
        companyId,
        eventType: 'KIOSK_OTP_VERIFIED',
        description: `Identidad verificada en tablet mediante OTP #${check.challengeId}`,
        actorType: 'employee',
        actorId: employee.id,
        actorName: employee.nombre,
        ipAddress: getClientIp(req)
      });

      res.json({
        success: true,
        token,
        expiresInSeconds: ttlSeconds,
        employee: {
          id: employee.id,
          nombre: employee.nombre,
          posicion: employee.posicion,
          masked_email: maskEmail(check.targetEmail),
          bank_name: profile?.bank_name || null,
          bank_last4: profile?.account_last4 || null
        }
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Consulta privada del empleado autenticado por OTP
  router.get('/kiosk/me', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const evaluation = await evaluateEmployeeEligibility(pool, { companyId, employeeId });
      const [loans] = await pool.query(
        `SELECT l.*,
                COALESCE(lep.bank_name, l.bank_name) as bank_name,
                COALESCE(lep.account_last4, l.bank_account_last4) as bank_account_last4,
                lep.account_type as bank_account_type,
                lep.account_holder_name as bank_account_holder,
                COALESCE(lep.bank_verified, 0) as bank_verified
         FROM loans l
         LEFT JOIN loan_employee_profiles lep ON lep.company_id = l.company_id AND lep.employee_id = l.employee_id
         WHERE l.company_id = ? AND l.employee_id = ?
         ORDER BY l.created_at DESC`,
        [companyId, employeeId]
      );
      const enriched = [];
      for (const l of loans) {
        const [docs] = await pool.query(
          'SELECT id, doc_type, version, mime_type, file_size, sha256_hash, created_at FROM loan_documents WHERE loan_id = ? AND file_size > 0 AND file_path IS NOT NULL ORDER BY created_at DESC',
          [l.id]
        );
        const [insts] = await pool.query(
          'SELECT * FROM loan_installments WHERE loan_id = ? ORDER BY installment_number ASC',
          [l.id]
        );
        const [pays] = await pool.query(
          'SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY created_at DESC',
          [l.id]
        );
        const checklist = await getSignatureState(pool, l.id);
        enriched.push({ ...l, documents: docs, installments: insts, payments: pays, checklist });
      }
      res.json({ evaluation, loans: enriched });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/kiosk/simulate', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const { amount, term_months } = req.body;
      if (!amount || Number(amount) <= 0) {
        return res.status(400).json({ error: 'Monto inválido.' });
      }
      const evaluation = await evaluateEmployeeEligibility(pool, {
        companyId,
        employeeId,
        requestedAmount: Number(amount),
        termMonths: term_months
      });
      res.json(evaluation);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Crear borrador de solicitud con contrato y autorización renderizados automáticamente
  router.post('/kiosk/applications', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const { amount, term_months } = req.body;
      const reqAmount = round2(amount);

      const evaluation = await evaluateEmployeeEligibility(pool, {
        companyId,
        employeeId,
        requestedAmount: reqAmount,
        termMonths: term_months
      });
      if (!evaluation.eligible) {
        return res.status(400).json({ error: evaluation.blockingReasons.join(' '), evaluation });
      }
      if (reqAmount < evaluation.limits.minAmount) {
        return res.status(400).json({ error: `El monto mínimo es RD$ ${evaluation.limits.minAmount.toLocaleString('es-DO')}.` });
      }
      if (reqAmount > evaluation.limits.maxLoanCapital) {
        return res.status(400).json({ error: `El monto excede tu máximo disponible estimado (RD$ ${evaluation.limits.maxLoanCapital.toLocaleString('es-DO')}).` });
      }

      const policy = await getActivePolicy(pool, companyId);
      const { employee, profile, salonName } = await getEmployeeContext(pool, companyId, employeeId);
      const reference = await getNextLoanReference(pool, companyId);
      const sim = evaluation.simulation;

      const [ins] = await pool.query(
        `INSERT INTO loans
          (company_id, reference, borrower_type, employee_id, salon_id, origin, policy_id, policy_version, status,
           requested_amount, term_months, installment_count, payment_frequency, monthly_interest_rate,
           total_interest, total_payable, installment_amount, evaluation_snapshot_json,
           bank_name, bank_account_last4, created_by)
         VALUES (?, ?, 'employee', ?, ?, 'tablet_prestame', ?, ?, 'DRAFT',
                 ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          companyId, reference, employeeId, employee.salon_id || null, policy.id, policy.version,
          sim.principal, sim.termMonths, sim.installmentCount, sim.paymentFrequency, sim.monthlyInterestRate,
          sim.totalInterest, sim.totalPayable, sim.installmentAmount, JSON.stringify(evaluation),
          profile?.bank_name || null, profile?.account_last4 || null, employee.nombre
        ]
      );
      const loanId = ins.insertId;

      const loanRow = {
        id: loanId,
        reference,
        requested_amount: sim.principal,
        term_months: sim.termMonths,
        installment_count: sim.installmentCount,
        payment_frequency: sim.paymentFrequency,
        monthly_interest_rate: sim.monthlyInterestRate,
        total_interest: sim.totalInterest,
        total_payable: sim.totalPayable,
        installment_amount: sim.installmentAmount,
        bank_name: profile?.bank_name || null,
        bank_account_last4: profile?.account_last4 || null
      };

      const vars = buildLoanTemplateVars({ loan: loanRow, employee, profile, salonName });
      const renderedContract = renderTemplate(policy.contract_template || DEFAULT_CONTRACT_TEMPLATE, vars);
      const renderedAuth = renderTemplate(policy.deduction_auth_template || DEFAULT_DEDUCTION_AUTH_TEMPLATE, vars);

      await logAudit(pool, {
        companyId,
        loanId,
        eventType: 'APPLICATION_DRAFT_CREATED',
        description: `Borrador ${reference} creado desde Préstame por RD$ ${sim.principal.toFixed(2)} (${sim.termMonths} meses)`,
        actorType: 'employee',
        actorId: employeeId,
        actorName: employee.nombre,
        ipAddress: getClientIp(req)
      });

      res.json({
        success: true,
        loan: loanRow,
        rendered_documents: {
          contract: { text: renderedContract, sha256: sha256Text(renderedContract) },
          deduction_auth: { text: renderedAuth, sha256: sha256Text(renderedAuth) }
        },
        checklist: await getSignatureState(pool, loanId)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Obtener plantillas rellenadas de una solicitud existente (para continuar borrador o re-firmar tras cambio de condiciones)
  router.get('/kiosk/applications/:id/templates', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const loanId = parseInt(req.params.id, 10);
      const [loanRows] = await pool.query(
        'SELECT * FROM loans WHERE id = ? AND company_id = ? AND employee_id = ? LIMIT 1',
        [loanId, companyId, employeeId]
      );
      if (loanRows.length === 0) return res.status(404).json({ error: 'Solicitud no encontrada.' });
      const loan = loanRows[0];
      const [polRows] = await pool.query('SELECT * FROM loan_policies WHERE id = ? LIMIT 1', [loan.policy_id]);
      const policy = polRows[0] || (await getActivePolicy(pool, companyId));
      const { employee, profile, salonName } = await getEmployeeContext(pool, companyId, employeeId);
      const vars = buildLoanTemplateVars({ loan, employee, profile, salonName });
      const renderedContract = renderTemplate(policy?.contract_template || DEFAULT_CONTRACT_TEMPLATE, vars);
      const renderedAuth = renderTemplate(policy?.deduction_auth_template || DEFAULT_DEDUCTION_AUTH_TEMPLATE, vars);

      res.json({
        success: true,
        loan,
        rendered_documents: {
          contract: { text: renderedContract, sha256: sha256Text(renderedContract) },
          deduction_auth: { text: renderedAuth, sha256: sha256Text(renderedAuth) }
        },
        checklist: await getSignatureState(pool, loanId)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Subida de carta manuscrita y cédula frente/reverso a almacenamiento privado
  router.post('/kiosk/applications/:id/documents', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const loanId = parseInt(req.params.id, 10);
      const { doc_type, file_base64, mime_type } = req.body;
      const allowedDocs = ['HANDWRITTEN_LETTER', 'ID_FRONT', 'ID_BACK'];
      if (!allowedDocs.includes(doc_type)) {
        return res.status(400).json({ error: 'Tipo de documento inválido para esta carga.' });
      }
      if (!file_base64) {
        return res.status(400).json({ error: 'Archivo base64 requerido.' });
      }
      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? AND company_id = ? AND employee_id = ? LIMIT 1', [loanId, companyId, employeeId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Solicitud no encontrada.' });
      if (!['DRAFT', 'CORRECTION_REQUESTED'].includes(loanRows[0].status)) {
        return res.status(400).json({ error: 'Esta solicitud ya no admite cambios en sus documentos.' });
      }

      const { employee } = await getEmployeeContext(pool, companyId, employeeId);
      const uploaderName = employee?.nombre || `EMP-${employeeId}`;

      const [verRows] = await pool.query('SELECT COALESCE(MAX(version), 0) as v FROM loan_documents WHERE loan_id = ? AND doc_type = ?', [loanId, doc_type]);
      const version = Number(verRows[0]?.v || 0) + 1;
      const saved = savePrivateFile({ companyId, loanId, docType: doc_type, version, bufferOrBase64: file_base64, mimeType: mime_type });

      const [ins] = await pool.query(
        `INSERT INTO loan_documents (company_id, loan_id, doc_type, version, file_path, mime_type, file_size, sha256_hash, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [companyId, loanId, doc_type, version, saved.filePath, saved.mimeType, saved.fileSize, saved.sha256Hash, uploaderName]
      );

      await logAudit(pool, {
        companyId,
        loanId,
        eventType: 'DOCUMENT_UPLOADED',
        description: `Documento ${doc_type} v${version} cargado desde tablet`,
        actorType: 'employee',
        actorId: employeeId,
        actorName: uploaderName,
        metadata: { documentId: ins.insertId, doc_type, version, sha256: saved.sha256Hash },
        ipAddress: getClientIp(req)
      });

      res.json({
        success: true,
        document_id: ins.insertId,
        doc_type,
        version,
        sha256_hash: saved.sha256Hash,
        checklist: await getSignatureState(pool, loanId)
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Solicitar OTP independiente para firmar Contrato o Autorización de Descuento
  router.post('/kiosk/applications/:id/sign/otp', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const loanId = parseInt(req.params.id, 10);
      const { doc_type } = req.body; // 'CONTRACT' | 'DEDUCTION_AUTH'
      if (!['CONTRACT', 'DEDUCTION_AUTH'].includes(doc_type)) {
        return res.status(400).json({ error: 'doc_type debe ser CONTRACT o DEDUCTION_AUTH.' });
      }
      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? AND company_id = ? AND employee_id = ? LIMIT 1', [loanId, companyId, employeeId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Solicitud no encontrada.' });
      const loan = loanRows[0];
      if (!['DRAFT', 'CORRECTION_REQUESTED', 'APPROVED_RESERVED'].includes(loan.status)) {
        return res.status(400).json({ error: 'Estado no válido para firma electrónica.' });
      }
      const { employee, profile } = await getEmployeeContext(pool, companyId, employeeId);
      const targetEmail = getTargetEmail(employee, profile);
      const policy = await getActivePolicy(pool, companyId);
      const purpose = doc_type === 'CONTRACT' ? 'SIGN_CONTRACT' : 'SIGN_DEDUCTION_AUTH';

      const otpRes = await createAndSendOtp(pool, {
        companyId,
        loanId,
        employeeId,
        purpose,
        targetEmail,
        recipientName: employee.nombre,
        contextLabel: loan.reference,
        policy,
        deviceInfo: req.headers['user-agent'] || '',
        ipAddress: getClientIp(req),
        dryRun: dryRunEmail
      });
      if (onOtpCreatedForTest && otpRes._testCode) {
        onOtpCreatedForTest({ purpose, loanId, challengeId: otpRes.challengeId, code: otpRes._testCode });
      }
      const { _testCode, ...publicRes } = otpRes;
      res.json({ success: true, doc_type, ...publicRes });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Verificar OTP independiente y sellar PDF firmado del Contrato o Autorización
  router.post('/kiosk/applications/:id/sign/verify', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const loanId = parseInt(req.params.id, 10);
      const { doc_type, challenge_id, code } = req.body;
      if (!['CONTRACT', 'DEDUCTION_AUTH'].includes(doc_type)) {
        return res.status(400).json({ error: 'doc_type debe ser CONTRACT o DEDUCTION_AUTH.' });
      }
      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? AND company_id = ? AND employee_id = ? LIMIT 1', [loanId, companyId, employeeId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Solicitud no encontrada.' });
      const loan = loanRows[0];

      const purpose = doc_type === 'CONTRACT' ? 'SIGN_CONTRACT' : 'SIGN_DEDUCTION_AUTH';
      const check = await verifyOtpChallenge(pool, {
        challengeId: challenge_id,
        companyId,
        employeeId,
        loanId,
        purpose,
        code
      });
      if (!check.valid) return res.status(400).json({ error: check.error });

      const { employee, profile, salonName } = await getEmployeeContext(pool, companyId, employeeId);
      const [polRows] = await pool.query('SELECT * FROM loan_policies WHERE id = ? LIMIT 1', [loan.policy_id]);
      const policy = polRows[0] || (await getActivePolicy(pool, companyId));
      const vars = buildLoanTemplateVars({ loan, employee, profile, salonName });

      const pdfDocType = doc_type === 'CONTRACT' ? 'CONTRACT_PDF' : 'DEDUCTION_AUTH_PDF';
      const title = doc_type === 'CONTRACT'
        ? `CONTRATO DE PRÉSTAMO — ${loan.reference}`
        : `AUTORIZACIÓN DE DESCUENTO POR NÓMINA — ${loan.reference}`;
      const bodyText = renderTemplate(
        doc_type === 'CONTRACT'
          ? (policy?.contract_template || DEFAULT_CONTRACT_TEMPLATE)
          : (policy?.deduction_auth_template || DEFAULT_DEDUCTION_AUTH_TEMPLATE),
        vars
      );
      const textHash = sha256Text(bodyText);
      const signedAtIso = new Date().toISOString();

      const [verRows] = await pool.query('SELECT COALESCE(MAX(version), 0) as v FROM loan_documents WHERE loan_id = ? AND doc_type = ?', [loanId, pdfDocType]);
      const version = Number(verRows[0]?.v || 0) + 1;

      const pdfBuf = await generateDocumentPdfBuffer({
        title,
        subtitle: `Documento Electrónico Firmado · ${employee.nombre}`,
        bodyText,
        metadataRows: [
          ['Referencia', loan.reference],
          ['Empleado', `${employee.nombre} (Cédula: ${employee.cedula || 'N/A'})`],
          ['Monto', `RD$ ${vars.monto_solicitado}`],
          ['Plazo', `${loan.term_months} meses (${loan.installment_count} cuotas ${loan.payment_frequency})`],
          ['Versión', `v${version}`]
        ],
        signatureBlock: {
          signerName: employee.nombre,
          signerEmail: check.targetEmail,
          signedAt: signedAtIso,
          otpChallengeId: check.challengeId,
          documentSha256: textHash
        }
      });

      const saved = savePrivateFile({
        companyId,
        loanId,
        docType: pdfDocType,
        version,
        bufferOrBase64: pdfBuf,
        mimeType: 'application/pdf'
      });

      const [docIns] = await pool.query(
        `INSERT INTO loan_documents (company_id, loan_id, doc_type, version, file_path, mime_type, file_size, sha256_hash, rendered_text_snapshot, uploaded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [companyId, loanId, pdfDocType, version, saved.filePath, saved.mimeType, saved.fileSize, saved.sha256Hash, bodyText, employee.nombre]
      );

      await pool.query(
        `INSERT INTO loan_signatures (company_id, loan_id, doc_type, document_version, document_sha256, otp_challenge_id, signer_name, signer_email, device_info, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [companyId, loanId, doc_type, version, saved.sha256Hash, check.challengeId, employee.nombre, check.targetEmail, String(req.headers['user-agent'] || '').slice(0, 250), getClientIp(req)]
      );

      await logAudit(pool, {
        companyId,
        loanId,
        eventType: doc_type === 'CONTRACT' ? 'CONTRACT_SIGNED_OTP' : 'DEDUCTION_AUTH_SIGNED_OTP',
        description: `${doc_type} v${version} firmado mediante OTP #${check.challengeId}`,
        actorType: 'employee',
        actorId: employeeId,
        actorName: employee.nombre,
        metadata: { documentId: docIns.insertId, otpChallengeId: check.challengeId, sha256: saved.sha256Hash },
        ipAddress: getClientIp(req)
      });

      res.json({
        success: true,
        doc_type,
        version,
        document_id: docIns.insertId,
        sha256_hash: saved.sha256Hash,
        checklist: await getSignatureState(pool, loanId)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Enviar solicitud a evaluación administrativa (bloquea si falta cualquier requisito)
  router.post('/kiosk/applications/:id/submit', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const loanId = parseInt(req.params.id, 10);
      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? AND company_id = ? AND employee_id = ? LIMIT 1', [loanId, companyId, employeeId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Solicitud no encontrada.' });
      const loan = loanRows[0];
      if (!['DRAFT', 'CORRECTION_REQUESTED'].includes(loan.status)) {
        return res.status(400).json({ error: `La solicitud ya se encuentra en estado ${loan.status}.` });
      }

      const checklist = await getSignatureState(pool, loanId);
      if (!checklist.submissionComplete) {
        return res.status(400).json({
          error: `Expediente incompleto. Faltan: ${checklist.submissionMissing.join(', ')}.`,
          checklist
        });
      }

      await pool.query("UPDATE loans SET status = 'PENDING_REVIEW' WHERE id = ?", [loanId]);
      const { employee } = await getEmployeeContext(pool, companyId, employeeId);
      await logAudit(pool, {
        companyId,
        loanId,
        eventType: 'APPLICATION_SUBMITTED',
        description: `Solicitud ${loan.reference} enviada a evaluación con documentos completos (carta manuscrita y cédula).`,
        actorType: 'employee',
        actorId: employeeId,
        actorName: employee?.nombre || `EMP-${employeeId}`,
        ipAddress: getClientIp(req)
      });

      notifyEmployeeLoanStatus(loanId, 'SUBMITTED').catch(() => {});

      res.json({ success: true, reference: loan.reference, status: 'PENDING_REVIEW', checklist });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // OTP independiente de desembolso (solo cuando ya está APPROVED_RESERVED y sin cambios pendientes de firma)
  router.post('/kiosk/loans/:id/disbursement/otp', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const loanId = parseInt(req.params.id, 10);
      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? AND company_id = ? AND employee_id = ? LIMIT 1', [loanId, companyId, employeeId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Préstamo no encontrado.' });
      const loan = loanRows[0];
      if (loan.status !== 'APPROVED_RESERVED') {
        return res.status(400).json({ error: 'Este préstamo no está listo para autorización de desembolso.' });
      }
      const checklist = await getSignatureState(pool, loanId);
      if (!checklist.hasContractSigned || !checklist.hasDeductionAuthSigned) {
        return res.status(400).json({ error: 'Debes firmar el Contrato de Préstamo y la Autorización de Descuento con código OTP antes de autorizar el desembolso.', checklist });
      }
      const { employee, profile } = await getEmployeeContext(pool, companyId, employeeId);
      const policy = await getActivePolicy(pool, companyId);
      const otpRes = await createAndSendOtp(pool, {
        companyId,
        loanId,
        employeeId,
        purpose: 'DISBURSEMENT',
        targetEmail: getTargetEmail(employee, profile),
        recipientName: employee.nombre,
        contextLabel: `${loan.reference} · RD$ ${Number(loan.approved_amount || loan.requested_amount).toFixed(2)}`,
        policy,
        deviceInfo: req.headers['user-agent'] || '',
        ipAddress: getClientIp(req),
        dryRun: dryRunEmail
      });
      if (onOtpCreatedForTest && otpRes._testCode) {
        onOtpCreatedForTest({ purpose: 'DISBURSEMENT', loanId, challengeId: otpRes.challengeId, code: otpRes._testCode });
      }
      const { _testCode, ...publicRes } = otpRes;
      res.json({ success: true, ...publicRes });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Confirmar autorización de desembolso (NO activa la deuda hasta confirmación bancaria)
  router.post('/kiosk/loans/:id/disbursement/confirm', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const loanId = parseInt(req.params.id, 10);
      const { challenge_id, code } = req.body;

      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? AND company_id = ? AND employee_id = ? LIMIT 1', [loanId, companyId, employeeId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Préstamo no encontrado.' });
      const loan = loanRows[0];
      if (loan.status !== 'APPROVED_RESERVED') {
        return res.status(400).json({ error: 'No se puede autorizar nuevamente o el estado no es válido.' });
      }

      const checklist = await getSignatureState(pool, loanId);
      if (!checklist.hasContractSigned || !checklist.hasDeductionAuthSigned) {
        return res.status(400).json({ error: 'Debes firmar el Contrato de Préstamo y la Autorización de Descuento con código OTP antes de autorizar el desembolso.', checklist });
      }

      const check = await verifyOtpChallenge(pool, {
        challengeId: challenge_id,
        companyId,
        employeeId,
        loanId,
        purpose: 'DISBURSEMENT',
        code
      });
      if (!check.valid) return res.status(400).json({ error: check.error });

      const [upd] = await pool.query(
        "UPDATE loans SET status = 'DISBURSEMENT_AUTHORIZED', disbursement_authorized_at = NOW() WHERE id = ? AND status = 'APPROVED_RESERVED'",
        [loanId]
      );
      if (upd.affectedRows === 0) {
        return res.status(409).json({ error: 'Esta autorización ya fue procesada previamente.' });
      }

      const { employee } = await getEmployeeContext(pool, companyId, employeeId);
      await logAudit(pool, {
        companyId,
        loanId,
        eventType: 'DISBURSEMENT_AUTHORIZED_OTP',
        description: `Desembolso autorizado con OTP #${check.challengeId}. Pendiente de transferencia bancaria (deuda aún no activa).`,
        actorType: 'employee',
        actorId: employeeId,
        actorName: employee?.nombre || `EMP-${employeeId}`,
        metadata: { otpChallengeId: check.challengeId },
        ipAddress: getClientIp(req)
      });

      notifyEmployeeLoanStatus(loanId, 'DISBURSEMENT_AUTHORIZED').catch(() => {});

      res.json({ success: true, status: 'DISBURSEMENT_AUTHORIZED', message: 'Autorización registrada. El préstamo se activará al confirmarse la transferencia bancaria.' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Descarga segura de documentos propios desde tablet
  router.get('/kiosk/documents/:docId', requireKioskToken, async (req, res) => {
    try {
      const { companyId, employeeId } = req.kioskAuth;
      const [rows] = await pool.query(
        `SELECT d.* FROM loan_documents d JOIN loans l ON d.loan_id = l.id
         WHERE d.id = ? AND d.company_id = ? AND l.employee_id = ? LIMIT 1`,
        [req.params.docId, companyId, employeeId]
      );
      if (rows.length === 0) return res.status(404).json({ error: 'Documento no encontrado.' });
      const doc = rows[0];
      const buf = readPrivateFile(doc.file_path);
      if (!buf) return res.status(404).json({ error: 'Archivo físico no encontrado.' });
      res.set('Content-Type', doc.mime_type || 'application/octet-stream');
      res.set('Cache-Control', 'private, no-store');
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // =====================================================================
  // 2. ADMINISTRACIÓN / PRÉSTALE
  // =====================================================================

  router.get('/summary', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const { salon_id } = req.query;
      const salonCond = (salon_id && salon_id !== 'all') ? ' AND l.salon_id = ?' : '';
      const params = (salon_id && salon_id !== 'all') ? [companyId, parseInt(salon_id, 10)] : [companyId];

      const [[loans], [fundRows], [insts]] = await Promise.all([
        pool.query(`SELECT l.* FROM loans l WHERE l.company_id = ? ${salonCond}`, params),
        pool.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? LIMIT 1', [companyId]),
        pool.query(
          `SELECT li.* FROM loan_installments li JOIN loans l ON li.loan_id = l.id
           WHERE l.company_id = ? AND l.status = 'ACTIVE' AND li.status IN ('PENDING','SCHEDULED','PARTIAL','OVERDUE','SUSPENDED') ${salonCond}
           ORDER BY li.due_date ASC`,
          params
        )
      ]);

      const activeLoans = loans.filter(l => l.status === 'ACTIVE');
      const liquidatedLoans = loans.filter(l => l.status === 'LIQUIDATED');
      const pendingRequests = loans.filter(l => ['PENDING_REVIEW', 'CORRECTION_REQUESTED'].includes(l.status));
      const pendingDisbursements = loans.filter(l => ['APPROVED_RESERVED', 'DISBURSEMENT_AUTHORIZED'].includes(l.status));

      const capitalDisbursed = round2(loans.filter(l => ['ACTIVE', 'LIQUIDATED'].includes(l.status)).reduce((s, l) => s + Number(l.approved_amount || l.requested_amount || 0), 0));
      const capitalRecovered = round2(loans.filter(l => ['ACTIVE', 'LIQUIDATED'].includes(l.status)).reduce((s, l) => s + Number(l.paid_capital || 0), 0));
      const capitalPending = round2(activeLoans.reduce((s, l) => s + Number(l.capital_balance || 0), 0));
      const interestCollected = round2(loans.filter(l => ['ACTIVE', 'LIQUIDATED'].includes(l.status)).reduce((s, l) => s + Number(l.paid_interest || 0), 0));
      const interestPending = round2(activeLoans.reduce((s, l) => s + Number(l.interest_balance || 0), 0));
      const totalPending = round2(capitalPending + interestPending);

      const nextDueDate = insts.find(i => ['PENDING', 'SCHEDULED', 'PARTIAL', 'OVERDUE'].includes(i.status))?.due_date || null;
      const nextDueIso = nextDueDate ? (nextDueDate instanceof Date ? nextDueDate.toISOString().split('T')[0] : String(nextDueDate).split('T')[0]) : null;
      const nextInsts = nextDueIso ? insts.filter(i => {
        const d = i.due_date instanceof Date ? i.due_date.toISOString().split('T')[0] : String(i.due_date).split('T')[0];
        return d === nextDueIso && ['PENDING', 'SCHEDULED', 'PARTIAL', 'OVERDUE'].includes(i.status);
      }) : [];

      const byDueDate = {};
      insts.forEach(i => {
        const d = i.due_date instanceof Date ? i.due_date.toISOString().split('T')[0] : String(i.due_date).split('T')[0];
        if (!byDueDate[d]) byDueDate[d] = { due_date: d, capital: 0, interest: 0, total: 0, count: 0 };
        const remCap = Math.max(0, Number(i.capital_amount) - Number(i.paid_capital || 0));
        const remInt = Math.max(0, Number(i.interest_amount) - Number(i.paid_interest || 0));
        byDueDate[d].capital = round2(byDueDate[d].capital + remCap);
        byDueDate[d].interest = round2(byDueDate[d].interest + remInt);
        byDueDate[d].total = round2(byDueDate[d].total + remCap + remInt);
        byDueDate[d].count += 1;
      });

      const fund = fundRows[0] || { total_assigned: 0, total_disbursed_active: 0, total_reserved: 0, total_recovered_capital: 0, total_collected_interest: 0, total_withdrawn: 0, total_reinvested: 0 };

      res.json({
        kpis: {
          capitalDisbursed,
          capitalRecovered,
          capitalPending,
          interestCollected,
          interestPending,
          totalPending,
          activeCount: activeLoans.length,
          liquidatedCount: liquidatedLoans.length,
          pendingRequestsCount: pendingRequests.length,
          pendingDisbursementsCount: pendingDisbursements.length,
          overdueInstallmentsCount: insts.filter(i => i.status === 'OVERDUE').length,
          suspendedInstallmentsCount: insts.filter(i => i.status === 'SUSPENDED').length
        },
        nextPayroll: {
          dueDate: nextDueIso,
          count: nextInsts.length,
          capital: round2(nextInsts.reduce((s, i) => s + Math.max(0, Number(i.capital_amount) - Number(i.paid_capital || 0)), 0)),
          interest: round2(nextInsts.reduce((s, i) => s + Math.max(0, Number(i.interest_amount) - Number(i.paid_interest || 0)), 0)),
          total: round2(nextInsts.reduce((s, i) => s + Math.max(0, Number(i.total_amount) - Number(i.paid_capital || 0) - Number(i.paid_interest || 0)), 0))
        },
        projection: Object.values(byDueDate).slice(0, 12),
        fund: { ...fund, available: computeFundAvailable(fund) }
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/loans', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const { status, salon_id, employee_id, borrower_type, search } = req.query;
      const where = ['l.company_id = ?'];
      const params = [companyId];
      if (status && status !== 'all') { where.push('l.status = ?'); params.push(status); }
      if (salon_id && salon_id !== 'all') { where.push('l.salon_id = ?'); params.push(parseInt(salon_id, 10)); }
      if (employee_id && employee_id !== 'all') { where.push('l.employee_id = ?'); params.push(parseInt(employee_id, 10)); }
      if (borrower_type && borrower_type !== 'all') { where.push('l.borrower_type = ?'); params.push(borrower_type); }
      if (search && String(search).trim()) {
        const term = `%${String(search).trim()}%`;
        where.push('(l.reference LIKE ? OR COALESCE(sr.nombre, eb.full_name, "") LIKE ?)');
        params.push(term, term);
      }

      const [rows] = await pool.query(`
        SELECT l.*,
               COALESCE(sr.nombre, eb.full_name) as borrower_name,
               COALESCE(sr.posicion, eb.occupation) as borrower_position,
               s.name as salon_name
        FROM loans l
        LEFT JOIN staff_records sr ON l.employee_id = sr.id
        LEFT JOIN loan_external_borrowers eb ON l.external_borrower_id = eb.id
        LEFT JOIN salons s ON l.salon_id = s.id
        WHERE ${where.join(' AND ')}
        ORDER BY l.created_at DESC
      `, params);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/loans/:id', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const [loanRows] = await pool.query(`
        SELECT l.*, COALESCE(sr.nombre, eb.full_name) as borrower_name, sr.cedula as borrower_cedula,
               sr.posicion as borrower_position, s.name as salon_name,
               COALESCE(lep.bank_name, l.bank_name) as bank_name,
               COALESCE(lep.account_last4, l.bank_account_last4) as bank_account_last4,
               lep.account_type as bank_account_type,
               lep.account_holder_name as bank_account_holder,
               COALESCE(lep.bank_verified, 0) as bank_verified
        FROM loans l
        LEFT JOIN staff_records sr ON l.employee_id = sr.id
        LEFT JOIN loan_external_borrowers eb ON l.external_borrower_id = eb.id
        LEFT JOIN salons s ON l.salon_id = s.id
        LEFT JOIN loan_employee_profiles lep ON lep.company_id = l.company_id AND lep.employee_id = l.employee_id
        WHERE l.id = ? AND l.company_id = ? LIMIT 1
      `, [loanId, companyId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Préstamo no encontrado.' });
      const [[docs], [sigs], [insts], [pays], [audit], checklist] = await Promise.all([
        pool.query('SELECT id, doc_type, version, mime_type, file_size, sha256_hash, uploaded_by, created_at FROM loan_documents WHERE loan_id = ? AND file_size > 0 AND file_path IS NOT NULL ORDER BY created_at DESC', [loanId]),
        pool.query('SELECT * FROM loan_signatures WHERE loan_id = ? ORDER BY signed_at DESC', [loanId]),
        pool.query('SELECT * FROM loan_installments WHERE loan_id = ? ORDER BY installment_number ASC', [loanId]),
        pool.query('SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY created_at DESC', [loanId]),
        pool.query('SELECT * FROM loan_audit_logs WHERE loan_id = ? ORDER BY created_at DESC', [loanId]),
        getSignatureState(pool, loanId)
      ]);
      res.json({ loan: loanRows[0], documents: docs, signatures: sigs, installments: insts, payments: pays, audit: audit, checklist });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Solicitud manual desde administración (empleado o externo si está habilitado en política)
  router.post('/loans/manual', requirePerm('loans_request'), async (req, res) => {
    try {
      const companyId = 1;
      const { borrower_type = 'employee', employee_id, external_borrower, amount, term_months } = req.body;
      const policy = await getActivePolicy(pool, companyId);
      if (borrower_type === 'external' && Number(policy?.external_loans_enabled || 0) !== 1) {
        return res.status(403).json({
          error: 'Los préstamos a personas externas están deshabilitados por política hasta validación jurídica.'
        });
      }
      if (borrower_type !== 'employee') {
        return res.status(400).json({ error: 'Flujo externo pendiente de habilitación jurídica.' });
      }
      if (!employee_id || !amount || Number(amount) <= 0) {
        return res.status(400).json({ error: 'employee_id y amount son requeridos.' });
      }
      const evaluation = await evaluateEmployeeEligibility(pool, { companyId, employeeId: employee_id, requestedAmount: Number(amount), termMonths: term_months });
      const { employee, profile } = await getEmployeeContext(pool, companyId, employee_id);
      const reference = await getNextLoanReference(pool, companyId);
      const sim = evaluation.simulation;

      const [ins] = await pool.query(
        `INSERT INTO loans
          (company_id, reference, borrower_type, employee_id, salon_id, origin, policy_id, policy_version, status,
           requested_amount, term_months, installment_count, payment_frequency, monthly_interest_rate,
           total_interest, total_payable, installment_amount, evaluation_snapshot_json,
           bank_name, bank_account_last4, created_by)
         VALUES (?, ?, 'employee', ?, ?, 'admin_manual', ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          companyId, reference, employee_id, employee?.salon_id || null, policy.id, policy.version,
          sim.principal, sim.termMonths, sim.installmentCount, sim.paymentFrequency, sim.monthlyInterestRate,
          sim.totalInterest, sim.totalPayable, sim.installmentAmount, JSON.stringify(evaluation),
          profile?.bank_name || null, profile?.account_last4 || null, getActorName(req)
        ]
      );
      await logAudit(pool, {
        companyId,
        loanId: ins.insertId,
        eventType: 'ADMIN_MANUAL_DRAFT_CREATED',
        description: `Solicitud manual ${reference} creada por ${getActorName(req)}`,
        actorType: 'admin',
        actorId: req.authUser?.id,
        actorName: getActorName(req),
        ipAddress: getClientIp(req)
      });
      res.json({ success: true, id: ins.insertId, reference, evaluation });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Aprobar y reservar capital de forma transaccional
  router.post('/loans/:id/approve', requirePerm('loans_approve'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const {
        approved_amount,
        approved_term_months,
        approved_interest_rate,
        approved_frequency,
        approval_notes
      } = req.body;

      await conn.beginTransaction();
      const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ? AND company_id = ? FOR UPDATE', [loanId, companyId]);
      if (loanRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({ error: 'Solicitud no encontrada.' });
      }
      const loan = loanRows[0];
      if (!['PENDING_REVIEW', 'DRAFT'].includes(loan.status)) {
        await conn.rollback();
        return res.status(400).json({ error: `No se puede aprobar un préstamo en estado ${loan.status}.` });
      }

      const checklist = await getSignatureState(conn, loanId);
      if (!checklist.submissionComplete) {
        await conn.rollback();
        return res.status(400).json({ error: `Expediente incompleto. Faltan: ${checklist.submissionMissing.join(', ')}.`, checklist });
      }

      const finalAmount = round2(approved_amount || loan.requested_amount);
      const finalTerm = Math.max(1, parseInt(approved_term_months || loan.term_months, 10));
      const finalRate = (approved_interest_rate !== undefined && approved_interest_rate !== '' && !isNaN(Number(approved_interest_rate)))
        ? Math.max(0, round2(approved_interest_rate))
        : Number(loan.monthly_interest_rate);
      const finalFreq = (approved_frequency === 'mensual' || approved_frequency === 'quincenal')
        ? approved_frequency
        : loan.payment_frequency;
      const cleanApprovalNotes = approval_notes && String(approval_notes).trim() ? String(approval_notes).trim() : null;

      const conditionsChanged =
        (finalAmount !== round2(loan.requested_amount)) ||
        (finalTerm !== Number(loan.term_months)) ||
        (finalRate !== round2(loan.monthly_interest_rate)) ||
        (finalFreq !== loan.payment_frequency);

      const [fundRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
      const fund = fundRows[0];
      if (!fund) {
        await conn.rollback();
        return res.status(400).json({ error: 'Fondo de préstamos no inicializado.' });
      }
      const available = computeFundAvailable(fund);
      if (available < finalAmount) {
        await conn.rollback();
        return res.status(400).json({ error: `Fondos insuficientes. Disponible: RD$ ${available.toFixed(2)}, requerido: RD$ ${finalAmount.toFixed(2)}.` });
      }

      const sim = calculateLoanSimulation({
        amount: finalAmount,
        termMonths: finalTerm,
        monthlyInterestRate: finalRate,
        paymentFrequency: finalFreq
      });

      const newReserved = round2(Number(fund.total_reserved || 0) + finalAmount);
      await conn.query('UPDATE loan_fund_accounts SET total_reserved = ? WHERE id = ?', [newReserved, fund.id]);
      const newAvail = round2(available - finalAmount);
      await conn.query(
        `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
         VALUES (?, ?, ?, 'RESERVE', ?, ?, ?, ?, ?)`,
        [companyId, fund.id, loanId, finalAmount, newAvail, loan.reference, `Reserva al aprobar ${loan.reference}`, getActorName(req)]
      );

      await conn.query(
        `UPDATE loans SET status = 'APPROVED_RESERVED', approved_amount = ?, term_months = ?, installment_count = ?,
          monthly_interest_rate = ?, payment_frequency = ?, correction_notes = ?,
          total_interest = ?, total_payable = ?, installment_amount = ?, approved_by = ?, approved_at = NOW()
         WHERE id = ?`,
        [finalAmount, sim.termMonths, sim.installmentCount, finalRate, finalFreq, cleanApprovalNotes, sim.totalInterest, sim.totalPayable, sim.installmentAmount, getActorName(req), loanId]
      );

      // Si las condiciones cambiaron, marcar nuevas versiones de docs para exigir nueva firma OTP
      if (conditionsChanged) {
        await conn.query(
          `INSERT INTO loan_documents (company_id, loan_id, doc_type, version, file_path, mime_type, file_size, sha256_hash, uploaded_by)
           SELECT company_id, loan_id, doc_type, MAX(version) + 1, NULL, 'application/pdf', 0, '', 'CONDITIONS_CHANGED'
           FROM loan_documents WHERE loan_id = ? AND doc_type IN ('CONTRACT_PDF', 'DEDUCTION_AUTH_PDF')
           GROUP BY company_id, loan_id, doc_type`,
          [loanId]
        );
      }

      await logAudit(conn, {
        companyId,
        loanId,
        eventType: 'LOAN_APPROVED_RESERVED',
        description: `Préstamo ${loan.reference} aprobado y RD$ ${finalAmount.toFixed(2)} reservados. Pendiente de firma de contrato/autorización y autorización de desembolso con OTP en tablet.${conditionsChanged ? ' Condiciones ajustadas respecto a la solicitud.' : ''}${cleanApprovalNotes ? ` Nota: ${cleanApprovalNotes}` : ''}`,
        actorType: 'admin',
        actorId: req.authUser?.id,
        actorName: getActorName(req),
        metadata: { finalAmount, finalTerm, finalRate, finalFreq, approval_notes: cleanApprovalNotes, conditionsChanged, fundAvailableAfter: newAvail },
        ipAddress: getClientIp(req)
      });

      await conn.commit();
      notifyEmployeeLoanStatus(loanId, 'APPROVED', {
        conditionsChanged,
        isPartial: finalAmount < round2(loan.requested_amount),
        extraNote: cleanApprovalNotes
      }).catch(() => {});
      res.json({
        success: true,
        status: 'APPROVED_RESERVED',
        approved_amount: finalAmount,
        requires_resign: conditionsChanged,
        fund_available_after: newAvail
      });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  router.post('/loans/:id/request-correction', requirePerm('loans_approve'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const { notes } = req.body;
      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT * FROM loans WHERE id = ? AND company_id = ? FOR UPDATE', [loanId, companyId]);
      if (rows.length === 0) { await conn.rollback(); return res.status(404).json({ error: 'Solicitud no encontrada.' }); }
      const loan = rows[0];

      if (loan.status === 'APPROVED_RESERVED') {
        const [fRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
        const fund = fRows[0];
        const amt = round2(loan.approved_amount || loan.requested_amount);
        await conn.query('UPDATE loan_fund_accounts SET total_reserved = GREATEST(0, total_reserved - ?) WHERE id = ?', [amt, fund.id]);
        await conn.query(
          `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
           VALUES (?, ?, ?, 'RELEASE_RESERVE', ?, ?, ?, 'Liberación por solicitud de corrección', ?)`,
          [companyId, fund.id, loanId, amt, computeFundAvailable({ ...fund, total_reserved: Math.max(0, Number(fund.total_reserved) - amt) }), loan.reference, getActorName(req)]
        );
      }

      await conn.query("UPDATE loans SET status = 'CORRECTION_REQUESTED', correction_notes = ? WHERE id = ?", [notes || 'Favor revisar expediente.', loanId]);
      await logAudit(conn, { companyId, loanId, eventType: 'CORRECTION_REQUESTED', description: notes || 'Corrección solicitada', actorType: 'admin', actorId: req.authUser?.id, actorName: getActorName(req), ipAddress: getClientIp(req) });
      await conn.commit();
      notifyEmployeeLoanStatus(loanId, 'CORRECTION_REQUESTED', {
        extraNote: notes || 'Favor revisar expediente.'
      }).catch(() => {});
      res.json({ success: true, status: 'CORRECTION_REQUESTED' });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  router.post('/loans/:id/reject', requirePerm('loans_approve'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        return res.status(400).json({ error: 'Debes indicar el motivo del rechazo.' });
      }
      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT * FROM loans WHERE id = ? AND company_id = ? FOR UPDATE', [loanId, companyId]);
      if (rows.length === 0) { await conn.rollback(); return res.status(404).json({ error: 'Solicitud no encontrada.' }); }
      const loan = rows[0];
      if (['ACTIVE', 'LIQUIDATED'].includes(loan.status)) {
        await conn.rollback();
        return res.status(400).json({ error: 'No se puede rechazar un préstamo activo o liquidado.' });
      }

      if (['APPROVED_RESERVED', 'DISBURSEMENT_AUTHORIZED'].includes(loan.status)) {
        const [fRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
        const fund = fRows[0];
        const amt = round2(loan.approved_amount || loan.requested_amount);
        const newReserved = Math.max(0, round2(Number(fund.total_reserved) - amt));
        await conn.query('UPDATE loan_fund_accounts SET total_reserved = ? WHERE id = ?', [newReserved, fund.id]);
        await conn.query(
          `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
           VALUES (?, ?, ?, 'RELEASE_RESERVE', ?, ?, ?, 'Liberación de reserva por rechazo', ?)`,
          [companyId, fund.id, loanId, amt, computeFundAvailable({ ...fund, total_reserved: newReserved }), loan.reference, getActorName(req)]
        );
      }

      await conn.query("UPDATE loans SET status = 'REJECTED', rejection_reason = ? WHERE id = ?", [String(reason).trim(), loanId]);
      await logAudit(conn, { companyId, loanId, eventType: 'LOAN_REJECTED', description: String(reason).trim(), actorType: 'admin', actorId: req.authUser?.id, actorName: getActorName(req), ipAddress: getClientIp(req) });
      await conn.commit();
      notifyEmployeeLoanStatus(loanId, 'REJECTED', {
        extraNote: String(reason).trim()
      }).catch(() => {});
      res.json({ success: true, status: 'REJECTED' });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  // Confirmar transferencia bancaria -> ACTIVA el préstamo y genera cuotas
  router.post('/loans/:id/confirm-transfer', requirePerm('loans_disburse'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const { transfer_bank, transfer_reference, transfer_date, transfer_amount, receipt_base64, receipt_mime_type } = req.body;

      if (!transfer_bank || !transfer_reference || !transfer_date) {
        return res.status(400).json({ error: 'Banco, referencia bancaria única y fecha de transferencia son obligatorios.' });
      }
      const cleanRef = String(transfer_reference).trim();

      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT * FROM loans WHERE id = ? AND company_id = ? FOR UPDATE', [loanId, companyId]);
      if (rows.length === 0) { await conn.rollback(); return res.status(404).json({ error: 'Préstamo no encontrado.' }); }
      const loan = rows[0];
      if (loan.status !== 'DISBURSEMENT_AUTHORIZED') {
        await conn.rollback();
        return res.status(400).json({ error: `Solo se puede confirmar transferencia en estado DISBURSEMENT_AUTHORIZED (actual: ${loan.status}).` });
      }

      const [dupRef] = await conn.query('SELECT id FROM loans WHERE transfer_reference = ? LIMIT 1', [cleanRef]);
      if (dupRef.length > 0) {
        await conn.rollback();
        return res.status(409).json({ error: 'Esta referencia bancaria ya fue utilizada en otro desembolso.' });
      }

      const principal = round2(loan.approved_amount || loan.requested_amount);
      if (transfer_amount !== undefined && Math.abs(round2(transfer_amount) - principal) > 0.01) {
        await conn.rollback();
        return res.status(400).json({ error: `El monto transferido debe coincidir exactamente con el aprobado (RD$ ${principal.toFixed(2)}).` });
      }

      const sim = calculateLoanSimulation({
        amount: principal,
        termMonths: loan.term_months,
        monthlyInterestRate: Number(loan.monthly_interest_rate),
        paymentFrequency: loan.payment_frequency,
        startDate: transfer_date
      });

      const [fRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
      const fund = fRows[0];
      const newReserved = Math.max(0, round2(Number(fund.total_reserved) - principal));
      const newDisbursed = round2(Number(fund.total_disbursed_active) + principal);
      await conn.query('UPDATE loan_fund_accounts SET total_reserved = ?, total_disbursed_active = ? WHERE id = ?', [newReserved, newDisbursed, fund.id]);
      await conn.query(
        `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
         VALUES (?, ?, ?, 'DISBURSEMENT', ?, ?, ?, ?, ?)`,
        [companyId, fund.id, loanId, principal, computeFundAvailable({ ...fund, total_reserved: newReserved, total_disbursed_active: newDisbursed }), cleanRef, `Desembolso confirmado ${loan.reference} (${transfer_bank})`, getActorName(req)]
      );

      for (const inst of sim.schedule) {
        await conn.query(
          `INSERT INTO loan_installments (company_id, loan_id, installment_number, due_date, capital_amount, interest_amount, total_amount, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
          [companyId, loanId, inst.installment_number, inst.due_date, inst.capital_amount, inst.interest_amount, inst.total_amount]
        );
      }

      await conn.query(
        `UPDATE loans SET
           status = 'ACTIVE',
           total_interest = ?,
           total_payable = ?,
           installment_amount = ?,
           capital_balance = ?,
           interest_balance = ?,
           total_balance = ?,
           transfer_bank = ?,
           transfer_reference = ?,
           transfer_date = ?,
           transfer_amount = ?,
           transfer_confirmed_by = ?,
           transfer_confirmed_at = NOW()
         WHERE id = ?`,
        [
          sim.totalInterest, sim.totalPayable, sim.installmentAmount,
          sim.principal, sim.totalInterest, sim.totalPayable,
          String(transfer_bank).trim(), cleanRef, transfer_date, principal, getActorName(req), loanId
        ]
      );

      if (receipt_base64) {
        const savedRec = savePrivateFile({ companyId, loanId, docType: 'BANK_RECEIPT', version: 1, bufferOrBase64: receipt_base64, mimeType: receipt_mime_type });
        await conn.query(
          `INSERT INTO loan_documents (company_id, loan_id, doc_type, version, file_path, mime_type, file_size, sha256_hash, uploaded_by)
           VALUES (?, ?, 'BANK_RECEIPT', 1, ?, ?, ?, ?, ?)`,
          [companyId, loanId, savedRec.filePath, savedRec.mimeType, savedRec.fileSize, savedRec.sha256Hash, getActorName(req)]
        );
      }

      // Generar PDF de tabla de amortización oficial
      const { employee } = await getEmployeeContext(conn, companyId, loan.employee_id);
      const amortBuf = await generateDocumentPdfBuffer({
        title: `TABLA DE AMORTIZACIÓN — ${loan.reference}`,
        subtitle: `Fecha efectiva de transferencia: ${transfer_date}`,
        metadataRows: [
          ['Colaborador', employee?.nombre || 'N/A'],
          ['Banco / Referencia', `${transfer_bank} / ${cleanRef}`],
          ['Capital Desembolsado', `RD$ ${principal.toFixed(2)}`],
          ['Interés Total', `RD$ ${sim.totalInterest.toFixed(2)}`],
          ['Total a Pagar', `RD$ ${sim.totalPayable.toFixed(2)}`]
        ],
        tableHeaders: ['#', 'Vencimiento', 'Capital', 'Interés', 'Total Cuota'],
        tableRows: sim.schedule.map(i => [
          String(i.installment_number).padStart(2, '0'),
          i.due_date,
          `RD$ ${i.capital_amount.toFixed(2)}`,
          `RD$ ${i.interest_amount.toFixed(2)}`,
          `RD$ ${i.total_amount.toFixed(2)}`
        ])
      });
      const savedAmort = savePrivateFile({ companyId, loanId, docType: 'AMORTIZATION_TABLE', version: 1, bufferOrBase64: amortBuf, mimeType: 'application/pdf' });
      await conn.query(
        `INSERT INTO loan_documents (company_id, loan_id, doc_type, version, file_path, mime_type, file_size, sha256_hash, uploaded_by)
         VALUES (?, ?, 'AMORTIZATION_TABLE', 1, ?, ?, ?, ?, ?)`,
        [companyId, loanId, savedAmort.filePath, savedAmort.mimeType, savedAmort.fileSize, savedAmort.sha256Hash, getActorName(req)]
      );

      await logAudit(conn, {
        companyId,
        loanId,
        eventType: 'TRANSFER_CONFIRMED_LOAN_ACTIVE',
        description: `Transferencia confirmada (${transfer_bank} ref: ${cleanRef}). Préstamo ACTIVO con ${sim.installmentCount} cuotas.`,
        actorType: 'admin',
        actorId: req.authUser?.id,
        actorName: getActorName(req),
        metadata: { transfer_bank, transfer_reference: cleanRef, transfer_date, principal, totalInterest: sim.totalInterest },
        ipAddress: getClientIp(req)
      });

      await conn.commit();
      notifyEmployeeLoanStatus(loanId, 'ACTIVE', {
        transferBank: transfer_bank,
        transferReference: cleanRef,
        transferDate: transfer_date,
        firstDueDate: sim.schedule[0]?.due_date
      }).catch(() => {});
      res.json({ success: true, status: 'ACTIVE', schedule: sim.schedule, totals: { principal, totalInterest: sim.totalInterest, totalPayable: sim.totalPayable } });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  router.get('/next-payroll', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const [rows] = await pool.query(`
        SELECT li.*, l.reference, l.employee_id, sr.nombre as employee_name, s.name as salon_name
        FROM loan_installments li
        JOIN loans l ON li.loan_id = l.id
        LEFT JOIN staff_records sr ON l.employee_id = sr.id
        LEFT JOIN salons s ON l.salon_id = s.id
        WHERE l.company_id = ? AND l.status = 'ACTIVE' AND li.status IN ('PENDING','SCHEDULED','PARTIAL','OVERDUE')
        ORDER BY li.due_date ASC, sr.nombre ASC
      `, [companyId]);
      if (rows.length === 0) return res.json({ dueDate: null, items: [], totals: { capital: 0, interest: 0, total: 0 } });
      const firstDate = rows[0].due_date instanceof Date ? rows[0].due_date.toISOString().split('T')[0] : String(rows[0].due_date).split('T')[0];
      const items = rows.filter(r => {
        const d = r.due_date instanceof Date ? r.due_date.toISOString().split('T')[0] : String(r.due_date).split('T')[0];
        return d === firstDate;
      });
      res.json({
        dueDate: firstDate,
        items,
        totals: {
          capital: round2(items.reduce((s, i) => s + Math.max(0, Number(i.capital_amount) - Number(i.paid_capital || 0)), 0)),
          interest: round2(items.reduce((s, i) => s + Math.max(0, Number(i.interest_amount) - Number(i.paid_interest || 0)), 0)),
          total: round2(items.reduce((s, i) => s + Math.max(0, Number(i.total_amount) - Number(i.paid_capital || 0) - Number(i.paid_interest || 0)), 0))
        }
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Previsualización y aplicación de abonos / liquidación
  router.post('/loans/:id/payments/preview', requirePerm('loans_pay'), async (req, res) => {
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const { amount, payment_type = 'EXTRA_CAPITAL' } = req.body;
      const [loanRows] = await pool.query('SELECT * FROM loans WHERE id = ? AND company_id = ? LIMIT 1', [loanId, companyId]);
      if (loanRows.length === 0) return res.status(404).json({ error: 'Préstamo no encontrado.' });
      const loan = loanRows[0];
      const [polRows] = await pool.query('SELECT recalculate_interest_on_prepayment FROM loan_policies WHERE id = ? LIMIT 1', [loan.policy_id]);
      const recalc = Number(polRows[0]?.recalculate_interest_on_prepayment ?? 1) === 1;
      const [insts] = await pool.query(
        "SELECT * FROM loan_installments WHERE loan_id = ? AND status IN ('PENDING','SCHEDULED','PARTIAL','OVERDUE','SUSPENDED') ORDER BY installment_number ASC",
        [loanId]
      );
      const preview = previewExtraPayment({ loan, pendingInstallments: insts, paymentAmount: amount || loan.total_balance, paymentType: payment_type, recalculateInterest: recalc });
      res.json(preview);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.post('/loans/:id/payments', requirePerm('loans_pay'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const { amount, payment_type = 'EXTRA_CAPITAL', payment_date, payment_method = 'Transferencia', reference = '', notes = '' } = req.body;

      await conn.beginTransaction();
      const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ? AND company_id = ? FOR UPDATE', [loanId, companyId]);
      if (loanRows.length === 0) { await conn.rollback(); return res.status(404).json({ error: 'Préstamo no encontrado.' }); }
      const loan = loanRows[0];
      if (loan.status !== 'ACTIVE') {
        await conn.rollback();
        return res.status(400).json({ error: `Solo se pueden aplicar pagos a préstamos activos (actual: ${loan.status}).` });
      }

      const [polRows] = await conn.query('SELECT * FROM loan_policies WHERE id = ? LIMIT 1', [loan.policy_id]);
      const policy = polRows[0] || (await getActivePolicy(conn, companyId));
      const recalc = Number(policy?.recalculate_interest_on_prepayment ?? 1) === 1;

      const [insts] = await conn.query(
        "SELECT * FROM loan_installments WHERE loan_id = ? AND status IN ('PENDING','SCHEDULED','PARTIAL','OVERDUE','SUSPENDED') ORDER BY installment_number ASC FOR UPDATE",
        [loanId]
      );
      const preview = previewExtraPayment({
        loan,
        pendingInstallments: insts,
        paymentAmount: payment_type === 'LIQUIDATION' ? (amount || loan.total_balance) : amount,
        paymentType: payment_type,
        recalculateInterest: recalc
      });

      const payDate = payment_date || new Date().toISOString().split('T')[0];
      const linkedInstId = (Array.isArray(preview.installmentUpdates) && preview.installmentUpdates.length === 1)
        ? preview.installmentUpdates[0].id
        : null;
      const [payIns] = await conn.query(
        `INSERT INTO loan_payments (company_id, loan_id, installment_id, payment_type, amount, capital_applied, interest_applied, payment_date, payment_method, reference, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [companyId, loanId, linkedInstId, payment_type, preview.totalApplied, preview.capitalApplied, preview.interestApplied, payDate, payment_method, reference || null, notes || null, getActorName(req)]
      );

      // Actualizar cuotas
      let nextInstallmentAmount = Number(loan.installment_amount || 0);
      if (preview.settlesLoan) {
        await conn.query(
          "UPDATE loan_installments SET status = 'PAID', paid_capital = capital_amount, paid_interest = interest_amount, paid_at = NOW() WHERE loan_id = ? AND status IN ('PENDING','SCHEDULED','PARTIAL','OVERDUE','SUSPENDED')",
          [loanId]
        );
        await cancelPendingDiscountsForLoan(conn, loanId, 'Liquidado anticipadamente');
      } else if (preview.remainingInstallments.length > 0 && payment_type === 'EXTRA_CAPITAL') {
        for (const rInst of preview.remainingInstallments) {
          await conn.query(
            `UPDATE loan_installments
             SET capital_amount = ?, interest_amount = ?, total_amount = ?,
                 paid_capital = 0, paid_interest = 0,
                 status = IF(status = 'PARTIAL', 'PENDING', status)
             WHERE loan_id = ? AND installment_number = ?`,
            [rInst.capital_amount, rInst.interest_amount, rInst.total_amount, loanId, rInst.installment_number]
          );
        }
        nextInstallmentAmount = round2(preview.remainingInstallments[0].total_amount);
      } else if (Array.isArray(preview.installmentUpdates) && preview.installmentUpdates.length > 0) {
        for (const upd of preview.installmentUpdates) {
          await conn.query(
            `UPDATE loan_installments
             SET paid_capital = ?, paid_interest = ?, status = ?, paid_at = IF(? = 1, NOW(), paid_at)
             WHERE id = ?`,
            [upd.newPaidCap, upd.newPaidInt, upd.isFullyPaid ? 'PAID' : 'PARTIAL', upd.isFullyPaid ? 1 : 0, upd.id]
          );
          if (upd.isFullyPaid) {
            const [dRows] = await conn.query('SELECT employee_discount_id FROM loan_installments WHERE id = ? LIMIT 1', [upd.id]);
            const discId = dRows[0]?.employee_discount_id;
            if (discId) {
              await conn.query(
                `UPDATE employee_discounts
                 SET status = 'Anulado',
                     notes = CASE
                       WHEN notes IS NULL OR notes = '' THEN 'Cubierta por pago directo/adelanto'
                       ELSE CONCAT(notes, ' [Cubierta por pago directo/adelanto]')
                     END
                 WHERE id = ? AND status = 'Pendiente'`,
                [discId]
              );
              await conn.query('UPDATE loan_installments SET employee_discount_id = NULL WHERE id = ?', [upd.id]);
            }
          }
        }
      }

      const [paidCntRows] = await conn.query("SELECT COUNT(*) as cnt FROM loan_installments WHERE loan_id = ? AND status = 'PAID'", [loanId]);
      const paidInstCount = Number(paidCntRows[0]?.cnt || 0);

      const newPaidCap = round2(Number(loan.paid_capital || 0) + preview.capitalApplied);
      const newPaidInt = round2(Number(loan.paid_interest || 0) + preview.interestApplied);
      const newStatus = preview.settlesLoan ? 'LIQUIDATED' : 'ACTIVE';

      await conn.query(
        `UPDATE loans SET capital_balance = ?, interest_balance = ?, total_balance = ?,
          paid_capital = ?, paid_interest = ?, paid_installments_count = ?, installment_amount = ?,
          status = ?, liquidated_at = ${preview.settlesLoan ? 'NOW()' : 'liquidated_at'}
         WHERE id = ?`,
        [preview.newBalances.capital, preview.newBalances.interest, preview.newBalances.total, newPaidCap, newPaidInt, paidInstCount, nextInstallmentAmount, newStatus, loanId]
      );

      // Actualizar fondo: capital recuperado reduce total_disbursed_active; interés suma a total_collected_interest
      const [fRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
      const fund = fRows[0];
      const newDisbursed = Math.max(0, round2(Number(fund.total_disbursed_active) - preview.capitalApplied));
      const newRecov = round2(Number(fund.total_recovered_capital) + preview.capitalApplied);
      const newIntColl = round2(Number(fund.total_collected_interest) + preview.interestApplied);
      await conn.query(
        'UPDATE loan_fund_accounts SET total_disbursed_active = ?, total_recovered_capital = ?, total_collected_interest = ? WHERE id = ?',
        [newDisbursed, newRecov, newIntColl, fund.id]
      );
      if (preview.capitalApplied > 0) {
        await conn.query(
          `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
           VALUES (?, ?, ?, 'CAPITAL_RECOVERY', ?, ?, ?, ?, ?)`,
          [companyId, fund.id, loanId, preview.capitalApplied, computeFundAvailable({ ...fund, total_disbursed_active: newDisbursed }), reference || loan.reference, `Recuperación capital (${payment_type})`, getActorName(req)]
        );
      }
      if (preview.interestApplied > 0) {
        await conn.query(
          `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
           VALUES (?, ?, ?, 'INTEREST_INCOME', ?, ?, ?, ?, ?)`,
          [companyId, fund.id, loanId, preview.interestApplied, computeFundAvailable({ ...fund, total_disbursed_active: newDisbursed }), reference || loan.reference, `Ingreso financiero intereses (${payment_type})`, getActorName(req)]
        );
      }

      let zeroBalanceDocId = null;
      if (preview.settlesLoan) {
        const { employee, profile, salonName } = await getEmployeeContext(conn, companyId, loan.employee_id);
        const vars = buildLoanTemplateVars({ loan: { ...loan, paid_capital: newPaidCap, paid_interest: newPaidInt }, employee, profile, salonName });
        const certText = renderTemplate(policy?.zero_balance_template || DEFAULT_ZERO_BALANCE_TEMPLATE, vars);
        const certBuf = await generateDocumentPdfBuffer({
          title: `CONSTANCIA DE SALDO CERO — ${loan.reference}`,
          subtitle: 'Liquidación Total de Préstamo',
          bodyText: certText
        });
        const savedCert = savePrivateFile({ companyId, loanId, docType: 'ZERO_BALANCE_CERT', version: 1, bufferOrBase64: certBuf, mimeType: 'application/pdf' });
        const [certIns] = await conn.query(
          `INSERT INTO loan_documents (company_id, loan_id, doc_type, version, file_path, mime_type, file_size, sha256_hash, uploaded_by)
           VALUES (?, ?, 'ZERO_BALANCE_CERT', 1, ?, ?, ?, ?, ?)`,
          [companyId, loanId, savedCert.filePath, savedCert.mimeType, savedCert.fileSize, savedCert.sha256Hash, getActorName(req)]
        );
        zeroBalanceDocId = certIns.insertId;
      }

      await logAudit(conn, {
        companyId,
        loanId,
        eventType: preview.settlesLoan ? 'LOAN_LIQUIDATED' : 'PAYMENT_APPLIED',
        description: `Pago ${payment_type} RD$ ${preview.totalApplied.toFixed(2)} (Capital: ${preview.capitalApplied.toFixed(2)}, Interés: ${preview.interestApplied.toFixed(2)})`,
        actorType: 'admin',
        actorId: req.authUser?.id,
        actorName: getActorName(req),
        metadata: { paymentId: payIns.insertId, preview, zeroBalanceDocId },
        ipAddress: getClientIp(req)
      });

      await conn.commit();
      if (preview.settlesLoan) {
        notifyEmployeeLoanStatus(loanId, 'LIQUIDATED').catch(() => {});
      }
      res.json({ success: true, payment_id: payIns.insertId, status: newStatus, zero_balance_doc_id: zeroBalanceDocId, preview });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  // Reversión justificada (NO elimina movimientos confirmados)
  router.post('/loans/:id/payments/:paymentId/reverse', requirePerm('loans_reverse'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const loanId = parseInt(req.params.id, 10);
      const paymentId = parseInt(req.params.paymentId, 10);
      const { reason } = req.body;
      if (!reason || !String(reason).trim()) {
        return res.status(400).json({ error: 'Debes proporcionar una justificación para la reversión.' });
      }
      await conn.beginTransaction();
      const [payRows] = await conn.query('SELECT * FROM loan_payments WHERE id = ? AND loan_id = ? AND company_id = ? FOR UPDATE', [paymentId, loanId, companyId]);
      if (payRows.length === 0) { await conn.rollback(); return res.status(404).json({ error: 'Pago no encontrado.' }); }
      const orig = payRows[0];
      if (orig.is_reversed || orig.payment_type === 'REVERSAL') {
        await conn.rollback();
        return res.status(400).json({ error: 'Este pago ya fue reversado o es una reversión.' });
      }
      const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ? FOR UPDATE', [loanId]);
      const loan = loanRows[0];

      await conn.query('UPDATE loan_payments SET is_reversed = 1, reversal_reason = ? WHERE id = ?', [String(reason).trim(), paymentId]);
      const [revIns] = await conn.query(
        `INSERT INTO loan_payments (company_id, loan_id, payment_type, amount, capital_applied, interest_applied, payment_date, payment_method, reference, reversed_payment_id, reversal_reason, created_by)
         VALUES (?, ?, 'REVERSAL', ?, ?, ?, CURDATE(), 'Reversión', ?, ?, ?, ?)`,
        [companyId, loanId, -Number(orig.amount), -Number(orig.capital_applied), -Number(orig.interest_applied), orig.reference, orig.id, String(reason).trim(), getActorName(req)]
      );

      // Reabrir cuota(s) afectada(s) para que nómina pueda cobrarlas nuevamente si corresponde
      if (orig.installment_id) {
        const [instRows] = await conn.query('SELECT * FROM loan_installments WHERE id = ? FOR UPDATE', [orig.installment_id]);
        if (instRows.length > 0) {
          const inst = instRows[0];
          const revCap = Math.max(0, round2(Number(inst.paid_capital || 0) - Number(orig.capital_applied || 0)));
          const revInt = Math.max(0, round2(Number(inst.paid_interest || 0) - Number(orig.interest_applied || 0)));
          const revStatus = (revCap + revInt > 0.005) ? 'PARTIAL' : 'PENDING';
          await conn.query(
            'UPDATE loan_installments SET paid_capital = ?, paid_interest = ?, status = ?, paid_at = NULL, employee_discount_id = NULL WHERE id = ?',
            [revCap, revInt, revStatus, inst.id]
          );
        }
      } else {
        const [instRows] = await conn.query(
          "SELECT * FROM loan_installments WHERE loan_id = ? AND status IN ('PAID','PARTIAL') ORDER BY installment_number DESC FOR UPDATE",
          [loanId]
        );
        let remCapToUnwind = round2(Number(orig.capital_applied || 0));
        let remIntToUnwind = round2(Number(orig.interest_applied || 0));
        for (const inst of instRows) {
          if (remCapToUnwind <= 0.005 && remIntToUnwind <= 0.005) break;
          const curCap = Number(inst.paid_capital || 0);
          const curInt = Number(inst.paid_interest || 0);
          const decCap = Math.min(curCap, remCapToUnwind);
          const decInt = Math.min(curInt, remIntToUnwind);
          if (decCap <= 0.005 && decInt <= 0.005) continue;
          const nextCap = Math.max(0, round2(curCap - decCap));
          const nextInt = Math.max(0, round2(curInt - decInt));
          remCapToUnwind = Math.max(0, round2(remCapToUnwind - decCap));
          remIntToUnwind = Math.max(0, round2(remIntToUnwind - decInt));
          const revStatus = (nextCap + nextInt > 0.005) ? 'PARTIAL' : 'PENDING';
          await conn.query(
            'UPDATE loan_installments SET paid_capital = ?, paid_interest = ?, status = ?, paid_at = NULL, employee_discount_id = NULL WHERE id = ?',
            [nextCap, nextInt, revStatus, inst.id]
          );
        }
      }

      const [paidCntAfter] = await conn.query("SELECT COUNT(*) as cnt FROM loan_installments WHERE loan_id = ? AND status = 'PAID'", [loanId]);
      const paidInstCountAfter = Number(paidCntAfter[0]?.cnt || 0);

      const newCapBal = round2(Number(loan.capital_balance) + Number(orig.capital_applied));
      const newIntBal = round2(Number(loan.interest_balance) + Number(orig.interest_applied));
      const newPaidCap = Math.max(0, round2(Number(loan.paid_capital) - Number(orig.capital_applied)));
      const newPaidInt = Math.max(0, round2(Number(loan.paid_interest) - Number(orig.interest_applied)));
      await conn.query(
        `UPDATE loans SET capital_balance = ?, interest_balance = ?, total_balance = ?, paid_capital = ?, paid_interest = ?, paid_installments_count = ?, status = 'ACTIVE', liquidated_at = NULL WHERE id = ?`,
        [newCapBal, newIntBal, round2(newCapBal + newIntBal), newPaidCap, newPaidInt, paidInstCountAfter, loanId]
      );

      const [fRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
      const fund = fRows[0];
      const newDisbursed = round2(Number(fund.total_disbursed_active) + Number(orig.capital_applied));
      const newRecov = Math.max(0, round2(Number(fund.total_recovered_capital) - Number(orig.capital_applied)));
      const newIntColl = Math.max(0, round2(Number(fund.total_collected_interest) - Number(orig.interest_applied)));
      await conn.query('UPDATE loan_fund_accounts SET total_disbursed_active = ?, total_recovered_capital = ?, total_collected_interest = ? WHERE id = ?', [newDisbursed, newRecov, newIntColl, fund.id]);
      await conn.query(
        `INSERT INTO loan_fund_movements (company_id, fund_id, loan_id, movement_type, amount, balance_after, reference, notes, created_by)
         VALUES (?, ?, ?, 'REVERSAL', ?, ?, ?, ?, ?)`,
        [companyId, fund.id, loanId, -Number(orig.capital_applied), computeFundAvailable({ ...fund, total_disbursed_active: newDisbursed }), loan.reference, `Reversión pago #${orig.id}: ${reason}`, getActorName(req)]
      );

      await logAudit(conn, { companyId, loanId, eventType: 'PAYMENT_REVERSED', description: `Pago #${orig.id} reversado: ${reason}`, actorType: 'admin', actorId: req.authUser?.id, actorName: getActorName(req), metadata: { originalPaymentId: orig.id, reversalPaymentId: revIns.insertId }, ipAddress: getClientIp(req) });
      await conn.commit();
      res.json({ success: true, reversal_payment_id: revIns.insertId, balances: { capital: newCapBal, interest: newIntBal, total: round2(newCapBal + newIntBal) } });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  // Fondo de préstamos
  router.get('/fund', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const [[fundRows], [movs]] = await Promise.all([
        pool.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? LIMIT 1', [companyId]),
        pool.query('SELECT * FROM loan_fund_movements WHERE company_id = ? ORDER BY created_at DESC LIMIT 100', [companyId])
      ]);
      const fund = fundRows[0] || {};
      res.json({ fund: { ...fund, available: computeFundAvailable(fund) }, movements: movs });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/fund/movements', requirePerm('loans_configure'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const { movement_type, amount, reference = '', notes = '' } = req.body;
      const amt = round2(amount);
      if (!['CONTRIBUTION', 'WITHDRAWAL', 'REINVESTMENT'].includes(movement_type) || amt <= 0) {
        return res.status(400).json({ error: 'Tipo de movimiento (CONTRIBUTION, WITHDRAWAL, REINVESTMENT) y monto positivo son requeridos.' });
      }
      await conn.beginTransaction();
      const [fRows] = await conn.query('SELECT * FROM loan_fund_accounts WHERE company_id = ? FOR UPDATE', [companyId]);
      const fund = fRows[0];
      const currentAvail = computeFundAvailable(fund);
      if (movement_type === 'WITHDRAWAL' && amt > currentAvail) {
        await conn.rollback();
        return res.status(400).json({ error: `Fondos disponibles insuficientes para retiro (Disponible: RD$ ${currentAvail.toFixed(2)}).` });
      }

      const updFund = { ...fund };
      if (movement_type === 'CONTRIBUTION') updFund.total_assigned = round2(Number(fund.total_assigned) + amt);
      if (movement_type === 'REINVESTMENT') updFund.total_reinvested = round2(Number(fund.total_reinvested) + amt);
      if (movement_type === 'WITHDRAWAL') updFund.total_withdrawn = round2(Number(fund.total_withdrawn) + amt);

      await conn.query(
        'UPDATE loan_fund_accounts SET total_assigned = ?, total_reinvested = ?, total_withdrawn = ? WHERE id = ?',
        [updFund.total_assigned, updFund.total_reinvested, updFund.total_withdrawn, fund.id]
      );
      const newAvail = computeFundAvailable(updFund);
      await conn.query(
        `INSERT INTO loan_fund_movements (company_id, fund_id, movement_type, amount, balance_after, reference, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [companyId, fund.id, movement_type, amt, newAvail, reference || null, notes || null, getActorName(req)]
      );
      await logAudit(conn, { companyId, eventType: `FUND_${movement_type}`, description: `Movimiento de fondo ${movement_type}: RD$ ${amt.toFixed(2)}`, actorType: 'admin', actorId: req.authUser?.id, actorName: getActorName(req), ipAddress: getClientIp(req) });
      await conn.commit();
      res.json({ success: true, fund: { ...updFund, available: newAvail } });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  // Cobertura laboral estimada de préstamos activos
  router.get('/coverage', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const [activeLoans] = await pool.query("SELECT DISTINCT employee_id FROM loans WHERE company_id = ? AND status = 'ACTIVE' AND employee_id IS NOT NULL", [companyId]);
      const items = [];
      for (const r of activeLoans) {
        const evalRes = await evaluateEmployeeEligibility(pool, { companyId, employeeId: r.employee_id });
        const balance = evalRes.commitments.existingLoanBalance;
        const coveragePct = balance > 0 ? round2(Math.min(999, (evalRes.laborCoverage.desahucioTotal / balance) * 100)) : 100;
        items.push({
          employee_id: r.employee_id,
          nombre: evalRes.employee.nombre,
          capital_balance: balance,
          renuncia_total: evalRes.laborCoverage.renunciaTotal,
          desahucio_total: evalRes.laborCoverage.desahucioTotal,
          coverage_pct: coveragePct,
          alert: coveragePct < 100
        });
      }
      res.json(items);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Perfiles bancarios y verificación de correo (sin alterar staff_records)
  router.get('/employee-profiles', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const [rows] = await pool.query(`
        SELECT sr.id as employee_id, sr.nombre, sr.posicion, sr.email, sr.status,
               lep.bank_name, lep.account_type, lep.account_last4, lep.account_holder_name,
               lep.bank_verified, lep.verified_email, lep.email_verified_at
        FROM staff_records sr
        LEFT JOIN loan_employee_profiles lep ON lep.company_id = ? AND lep.employee_id = sr.id
        WHERE sr.status = 'Activo'
        ORDER BY sr.nombre ASC
      `, [companyId]);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/employee-profiles/:employeeId', requirePerm('loans_configure'), async (req, res) => {
    try {
      const companyId = 1;
      const employeeId = parseInt(req.params.employeeId, 10);
      const { bank_name, account_type, account_number, account_holder_name, bank_verified, verified_email } = req.body;
      const cleanAcc = account_number ? String(account_number).replace(/\s+/g, '') : null;
      const enc = cleanAcc ? encryptSensitive(cleanAcc) : null;
      const last4 = cleanAcc ? cleanAcc.replace(/\D/g, '').slice(-4) : null;

      await pool.query(
        `INSERT INTO loan_employee_profiles
          (company_id, employee_id, bank_name, account_type, account_number_encrypted, account_last4, account_holder_name, bank_verified, bank_verified_by, bank_verified_at, verified_email, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           bank_name = COALESCE(VALUES(bank_name), bank_name),
           account_type = COALESCE(VALUES(account_type), account_type),
           account_number_encrypted = COALESCE(VALUES(account_number_encrypted), account_number_encrypted),
           account_last4 = COALESCE(VALUES(account_last4), account_last4),
           account_holder_name = COALESCE(VALUES(account_holder_name), account_holder_name),
           bank_verified = VALUES(bank_verified),
           bank_verified_by = IF(VALUES(bank_verified) = 1, VALUES(bank_verified_by), bank_verified_by),
           bank_verified_at = IF(VALUES(bank_verified) = 1, NOW(), bank_verified_at),
           verified_email = COALESCE(VALUES(verified_email), verified_email),
           updated_by = VALUES(updated_by)`,
        [
          companyId, employeeId, bank_name || null, account_type || null, enc, last4, account_holder_name || null,
          bank_verified ? 1 : 0, getActorName(req), bank_verified ? new Date() : null,
          verified_email ? String(verified_email).trim().toLowerCase() : null, getActorName(req)
        ]
      );
      res.json({ success: true, account_last4: last4 });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Políticas versionadas y plantillas editables de Contrato / Autorización
  router.get('/policies', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const [rows] = await pool.query('SELECT * FROM loan_policies WHERE company_id = ? ORDER BY version DESC, id DESC', [companyId]);
      res.json({ active: rows.find(r => r.is_active === 1) || rows[0] || null, versions: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/policies', requirePerm('loans_configure'), async (req, res) => {
    const conn = await pool.getConnection();
    try {
      const companyId = 1;
      const p = req.body;
      await conn.beginTransaction();
      const [verRows] = await conn.query('SELECT COALESCE(MAX(version), 0) as v FROM loan_policies WHERE company_id = ?', [companyId]);
      const nextVer = Number(verRows[0]?.v || 0) + 1;
      await conn.query('UPDATE loan_policies SET is_active = 0 WHERE company_id = ?', [companyId]);
      const toBit = (v, def = 1) => {
        if (v === undefined || v === null) return def;
        if (v === false || v === 0 || v === '0' || v === 'false') return 0;
        return 1;
      };
      const [ins] = await conn.query(
        `INSERT INTO loan_policies
          (company_id, version, is_active, min_tenure_months, salary_history_months, monthly_interest_rate,
           max_term_months, max_salary_installment_pct, coverage_ratio_pct, individual_max_amount, min_amount,
           payment_frequency, max_simultaneous_loans, recalculate_interest_on_prepayment,
           otp_ttl_minutes, otp_max_attempts, require_otp, require_documents,
           external_loans_enabled, external_fund_limit, external_monthly_rate, external_max_term_months,
           contract_template, deduction_auth_template, zero_balance_template, created_by)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          companyId, nextVer,
          p.min_tenure_months ?? 6, p.salary_history_months ?? 6, p.monthly_interest_rate ?? 10.00,
          p.max_term_months ?? 6, p.max_salary_installment_pct ?? 30.00, p.coverage_ratio_pct ?? 100.00,
          p.individual_max_amount ?? 50000.00, p.min_amount ?? 1000.00,
          p.payment_frequency || 'quincenal', p.max_simultaneous_loans ?? 1,
          toBit(p.recalculate_interest_on_prepayment, 1),
          p.otp_ttl_minutes ?? 10, p.otp_max_attempts ?? 5,
          toBit(p.require_otp, 1), toBit(p.require_documents, 1),
          toBit(p.external_loans_enabled, 0), p.external_fund_limit ?? 0.00,
          p.external_monthly_rate ?? 10.00, p.external_max_term_months ?? 6,
          p.contract_template || DEFAULT_CONTRACT_TEMPLATE,
          p.deduction_auth_template || DEFAULT_DEDUCTION_AUTH_TEMPLATE,
          p.zero_balance_template || DEFAULT_ZERO_BALANCE_TEMPLATE,
          getActorName(req)
        ]
      );
      await logAudit(conn, { companyId, eventType: 'POLICY_VERSION_CREATED', description: `Nueva versión de política v${nextVer} guardada`, actorType: 'admin', actorId: req.authUser?.id, actorName: getActorName(req), ipAddress: getClientIp(req) });
      await conn.commit();
      res.json({ success: true, id: ins.insertId, version: nextVer });
    } catch (err) {
      await conn.rollback();
      res.status(500).json({ error: err.message });
    } finally {
      conn.release();
    }
  });

  router.get('/audit', requirePerm('loans_audit'), async (req, res) => {
    try {
      const companyId = 1;
      const limit = Math.min(500, Math.max(10, parseInt(req.query.limit, 10) || 100));
      const [rows] = await pool.query('SELECT * FROM loan_audit_logs WHERE company_id = ? ORDER BY created_at DESC LIMIT ?', [companyId, limit]);
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/documents/:docId', requirePerm('loans_view'), async (req, res) => {
    try {
      const companyId = 1;
      const [rows] = await pool.query('SELECT * FROM loan_documents WHERE id = ? AND company_id = ? LIMIT 1', [req.params.docId, companyId]);
      if (rows.length === 0) return res.status(404).json({ error: 'Documento no encontrado.' });
      const doc = rows[0];
      const buf = readPrivateFile(doc.file_path);
      if (!buf) return res.status(404).json({ error: 'Archivo físico no encontrado.' });
      res.set('Content-Type', doc.mime_type || 'application/octet-stream');
      res.set('Cache-Control', 'private, no-store');
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = { createPrestaleRouter, ALL_PRESTALE_PERMS };
