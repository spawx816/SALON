'use strict';

const { sendMailWithRetry } = require('./platform_email.service');

const SANTO_DOMINGO_TZ = 'America/Santo_Domingo';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSantoDomingoToday(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: SANTO_DOMINGO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dateStr = formatter.format(date); // YYYY-MM-DD
  const [year, month, day] = dateStr.split('-').map((n) => parseInt(n, 10));
  return { dateStr, year, month, day };
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function normalizeBirthDate(val) {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, '0');
    const d = String(val.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(val).trim();
  if (!str) return null;
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const y = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const d = parseInt(match[3], 10);
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== m - 1 ||
    probe.getUTCDate() !== d
  ) {
    return null;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function isBirthdayToday(birthDateVal, today = getSantoDomingoToday()) {
  const norm = normalizeBirthDate(birthDateVal);
  if (!norm) return false;
  const [, bmStr, bdStr] = norm.split('-');
  const bm = parseInt(bmStr, 10);
  const bd = parseInt(bdStr, 10);
  if (bm === today.month && bd === today.day) return true;
  // Celebrar nacidos el 29 de febrero el día 28 en años no bisiestos
  if (bm === 2 && bd === 29 && !isLeapYear(today.year) && today.month === 2 && today.day === 28) {
    return true;
  }
  return false;
}

function computeTurningAge(birthDateVal, year) {
  const norm = normalizeBirthDate(birthDateVal);
  if (!norm) return null;
  const birthYear = parseInt(norm.slice(0, 4), 10);
  if (!Number.isFinite(birthYear) || birthYear < 1920 || birthYear >= year) return null;
  return year - birthYear;
}

function formatBirthDateSpanish(birthDateVal) {
  const norm = normalizeBirthDate(birthDateVal);
  if (!norm) return '';
  const [y, m, d] = norm.split('-');
  const months = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
  ];
  const monthName = months[parseInt(m, 10) - 1] || m;
  return `${parseInt(d, 10)} de ${monthName} de ${y}`;
}

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function resolveBranchAdminRecipients(pool, tenantId, branchId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, COALESCE(u.nombre, u.name, '') AS full_name,
            u.role, u.role_id, u.branch_id, u.salon_id,
            u.all_branches_access, u.authorized_branch_ids,
            r.nombre AS role_name, r.template_key, r.permisos
     FROM users u
     LEFT JOIN roles r ON r.id = u.role_id
     WHERE u.tenant_id = ?
       AND u.email IS NOT NULL AND TRIM(u.email) <> ''
       AND COALESCE(u.is_active, true) = true
       AND LOWER(COALESCE(u.estado, 'activo')) NOT IN ('inactivo', 'inactive', 'suspended', 'suspendido')
       AND LOWER(COALESCE(u.role, '')) NOT IN ('client', 'cliente', 'kiosco_asistencia', 'superadmin', 'vendedor')
     ORDER BY u.created_at ASC`,
    [tenantId]
  );

  const targetBranch = branchId != null ? String(branchId).trim() : '';
  const branchMatches = [];
  const tenantFallback = [];

  for (const u of rows || []) {
    const email = String(u.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) continue;

    const roleLower = String(u.role || '').trim().toLowerCase();
    const roleNameLower = String(u.role_name || '').trim().toLowerCase();
    const templateKey = String(u.template_key || '').trim().toLowerCase();
    const perms = safeParseJson(u.permisos, {});
    const authBranches = safeParseJson(u.authorized_branch_ids, []);

    const isOwner = roleLower === 'owner' || roleLower === 'propietario';
    const isAdminUser =
      roleLower === 'admin' ||
      roleLower === 'administrador' ||
      templateKey === 'operational_admin' ||
      roleNameLower.includes('administrador') ||
      roleNameLower.includes('gerente') ||
      (perms?.['staff.manage'] === true && perms?.['security.manage'] === true);

    if (!isOwner && !isAdminUser) continue;

    const candidate = {
      email,
      name: String(u.full_name || '').trim() || email,
      role: isOwner ? 'owner' : 'admin',
    };
    tenantFallback.push(candidate);

    const authList = Array.isArray(authBranches) ? authBranches.map((b) => String(b).trim()) : [];
    const matchesBranch =
      u.all_branches_access === true ||
      (targetBranch && (
        (u.branch_id != null && String(u.branch_id).trim() === targetBranch) ||
        (u.salon_id != null && String(u.salon_id).trim() === targetBranch) ||
        authList.includes(targetBranch)
      ));

    if (matchesBranch) {
      branchMatches.push(candidate);
    }
  }

  const chosen = branchMatches.length > 0 ? branchMatches : tenantFallback;
  const dedup = new Map();
  for (const c of chosen) {
    if (!dedup.has(c.email)) dedup.set(c.email, c);
  }
  return Array.from(dedup.values());
}

function buildBirthdayEmailHtml({ employeeName, position, branchName, businessName, birthDateStr, turningAge, phone, email }) {
  const safeName = escapeHtml(employeeName);
  const safePosition = escapeHtml(position || 'Colaboradora');
  const safeBranch = escapeHtml(branchName || 'Principal');
  const safeBusiness = escapeHtml(businessName || 'Tu salón');
  const safeBirthStr = escapeHtml(birthDateStr);
  const ageLine = turningAge != null ? ` (${turningAge} años)` : '';

  return `
    <div style="font-family:Inter,'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;color:#0f172a;">
      <div style="background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);padding:26px 28px;color:#ffffff;">
        <div style="font-size:12px;font-weight:800;letter-spacing:0.08em;color:#fbbf24;text-transform:uppercase;">Recordatorio de RRHH · ${safeBusiness}</div>
        <h1 style="margin:8px 0 0;font-size:22px;font-weight:800;line-height:1.3;">🎂 ¡Hoy cumple años ${safeName}!</h1>
      </div>
      <div style="padding:26px 28px;">
        <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#334155;">
          Hola, te avisamos que hoy está de cumpleaños una persona de tu equipo en la sucursal <strong>${safeBranch}</strong>.
        </p>
        <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:16px 18px;margin-bottom:18px;">
          <div style="font-size:17px;font-weight:800;color:#92400e;margin-bottom:8px;">${safeName}${escapeHtml(ageLine)}</div>
          <div style="font-size:14px;color:#78350f;line-height:1.7;">
            <div><strong>Cargo:</strong> ${safePosition}</div>
            <div><strong>Sucursal:</strong> ${safeBranch}</div>
            <div><strong>Fecha de nacimiento:</strong> ${safeBirthStr}</div>
            ${phone ? `<div><strong>Teléfono:</strong> ${escapeHtml(phone)}</div>` : ''}
            ${email ? `<div><strong>Correo:</strong> ${escapeHtml(email)}</div>` : ''}
          </div>
        </div>
        <p style="margin:0;font-size:13px;color:#64748b;line-height:1.5;">
          ¡Aprovecha para felicitarle y celebrar este día especial con el equipo!
        </p>
      </div>
      <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 28px;font-size:12px;color:#94a3b8;">
        Notificación automática de cumpleaños · ${safeBusiness}
      </div>
    </div>
  `;
}

async function sendBirthdayEmailForEmployee(pool, employeeRow, today = getSantoDomingoToday(), { dryRun = false } = {}) {
  const tenantId = employeeRow.tenant_id;
  const staffId = employeeRow.id;
  const birthDate = normalizeBirthDate(employeeRow.fecha_nacimiento);
  if (!birthDate) return { skipped: true, reason: 'invalid_birth_date' };

  const [existingRows] = await pool.query(
    `SELECT id, status FROM staff_birthday_notifications
     WHERE tenant_id = ? AND staff_id = ? AND birthday_year = ?
     LIMIT 1`,
    [tenantId, staffId, today.year]
  );
  if (existingRows && existingRows.length > 0 && existingRows[0].status === 'sent') {
    return { skipped: true, reason: 'already_sent', staffId, tenantId };
  }

  const recipients = await resolveBranchAdminRecipients(pool, tenantId, employeeRow.salon_id);
  if (!recipients.length) {
    return { skipped: true, reason: 'no_branch_admin_email', staffId, tenantId };
  }

  const recipientEmails = recipients.map((r) => r.email);
  const branchName = employeeRow.branch_name || employeeRow.localidad || 'Principal';
  const businessName = employeeRow.business_name || 'Etereas';
  const turningAge = computeTurningAge(birthDate, today.year);
  const subject = `🎂 ¡Hoy cumple años ${employeeRow.nombre}! — ${branchName} (${businessName})`;

  if (dryRun) {
    return {
      dryRun: true,
      staffId,
      tenantId,
      employeeName: employeeRow.nombre,
      branchName,
      recipients: recipientEmails,
      subject,
    };
  }

  const html = buildBirthdayEmailHtml({
    employeeName: employeeRow.nombre,
    position: employeeRow.posicion,
    branchName,
    businessName,
    birthDateStr: formatBirthDateSpanish(birthDate),
    turningAge,
    phone: employeeRow.contacto,
    email: employeeRow.email,
  });

  try {
    await sendMailWithRetry(pool, tenantId, businessName, {
      to: recipientEmails.join(', '),
      subject,
      html,
    });

    await pool.query(
      `INSERT INTO staff_birthday_notifications
         (tenant_id, staff_id, branch_id, birthday_year, birthday_date, recipients, status, error_message, sent_at)
       VALUES (?, ?, ?, ?, ?::date, ?, 'sent', NULL, NOW())
       ON CONFLICT (tenant_id, staff_id, birthday_year)
       DO UPDATE SET
         recipients = EXCLUDED.recipients,
         branch_id = EXCLUDED.branch_id,
         birthday_date = EXCLUDED.birthday_date,
         status = 'sent',
         error_message = NULL,
         sent_at = NOW()`,
      [tenantId, staffId, employeeRow.salon_id != null ? String(employeeRow.salon_id) : null, today.year, today.dateStr, recipientEmails.join(', ')]
    );

    return { sent: true, staffId, tenantId, employeeName: employeeRow.nombre, recipients: recipientEmails };
  } catch (err) {
    await pool.query(
      `INSERT INTO staff_birthday_notifications
         (tenant_id, staff_id, branch_id, birthday_year, birthday_date, recipients, status, error_message, sent_at)
       VALUES (?, ?, ?, ?, ?::date, ?, 'failed', ?, NOW())
       ON CONFLICT (tenant_id, staff_id, birthday_year)
       DO UPDATE SET
         recipients = EXCLUDED.recipients,
         status = 'failed',
         error_message = EXCLUDED.error_message,
         sent_at = NOW()`,
      [tenantId, staffId, employeeRow.salon_id != null ? String(employeeRow.salon_id) : null, today.year, today.dateStr, recipientEmails.join(', '), String(err?.message || err).slice(0, 500)]
    ).catch(() => {});

    return { failed: true, staffId, tenantId, employeeName: employeeRow.nombre, recipients: recipientEmails, error: err.message };
  }
}

async function processStaffBirthdays(pool, { tenantId = null, staffId = null, dryRun = false } = {}) {
  const today = getSantoDomingoToday();
  const params = [];
  const clauses = [
    `s.fecha_nacimiento IS NOT NULL`,
    `LOWER(COALESCE(s.status, 'activo')) IN ('activo', 'active')`,
    `LOWER(COALESCE(t.status, 'active')) = 'active'`,
  ];

  if (tenantId) {
    clauses.push('s.tenant_id = ?');
    params.push(tenantId);
  }
  if (staffId != null) {
    clauses.push('s.id::text = ?');
    params.push(String(staffId));
  }

  const [rows] = await pool.query(
    `SELECT s.id, s.tenant_id, s.nombre, s.posicion, s.localidad, s.salon_id,
            s.contacto, s.email, s.fecha_nacimiento,
            t.business_name,
            COALESCE(b.name, sal.name, s.localidad, 'Principal') AS branch_name
     FROM staff_records s
     INNER JOIN tenants t ON t.id = s.tenant_id
     LEFT JOIN branches b ON s.salon_id::text = b.id::text AND b.tenant_id = s.tenant_id
     LEFT JOIN salons sal ON s.salon_id::text = sal.id::text AND sal.tenant_id = s.tenant_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY s.tenant_id, s.id`,
    params
  );

  const summary = {
    date: today.dateStr,
    checked: (rows || []).length,
    matched: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    details: [],
  };

  for (const row of rows || []) {
    if (!isBirthdayToday(row.fecha_nacimiento, today)) continue;
    summary.matched += 1;
    const outcome = await sendBirthdayEmailForEmployee(pool, row, today, { dryRun });
    if (outcome.sent) summary.sent += 1;
    else if (outcome.failed) summary.failed += 1;
    else summary.skipped += 1;
    summary.details.push(outcome);
  }

  return summary;
}

async function notifyIfEmployeeBirthdayToday(pool, { tenantId, staffId }) {
  try {
    return await processStaffBirthdays(pool, { tenantId, staffId });
  } catch (err) {
    console.warn('[STAFF BIRTHDAY NOTIFY WARN]:', err.message);
    return { skipped: true, error: err.message };
  }
}

module.exports = {
  getSantoDomingoToday,
  normalizeBirthDate,
  isBirthdayToday,
  computeTurningAge,
  resolveBranchAdminRecipients,
  sendBirthdayEmailForEmployee,
  processStaffBirthdays,
  notifyIfEmployeeBirthdayToday,
};
