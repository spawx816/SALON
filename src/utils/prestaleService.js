const BASE_URL = '/api/prestale';

function getAdminAuthHeaders() {
  try {
    if (typeof window === 'undefined') return {};
    const saved = window.localStorage.getItem('salon_pro_user');
    if (!saved) return {};
    const u = JSON.parse(saved);
    const headers = {};
    if (u?.sessionId) headers['x-session-id'] = String(u.sessionId);
    if (u?.id) headers['x-user-id'] = String(u.id);
    if (u?.role) headers['x-user-role'] = String(u.role);
    if (u?.nombre || u?.name) headers['x-user-name'] = String(u.nombre || u.name);
    return headers;
  } catch {
    return {};
  }
}

async function requestJson(path, { method = 'GET', body = null, kioskToken = null, headers = {} } = {}) {
  const isKiosk = Boolean(kioskToken) || path.startsWith('/kiosk');
  const finalHeaders = {
    ...(isKiosk ? {} : getAdminAuthHeaders()),
    ...headers
  };
  if (body !== null) {
    finalHeaders['Content-Type'] = 'application/json';
  }
  if (kioskToken) {
    finalHeaders['x-prestale-token'] = kioskToken;
  }
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: finalHeaders,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  let data = {};
  try {
    data = await res.json();
  } catch (e) {
    data = {};
  }
  if (!res.ok) {
    const err = new Error(data.error || `Error del servidor (${res.status})`);
    err.status = res.status;
    err.code = data.code;
    err.data = data;
    throw err;
  }
  return data;
}

async function openProtectedDocument(path, kioskToken = null) {
  const isKiosk = Boolean(kioskToken) || path.startsWith('/kiosk');
  const headers = kioskToken
    ? { 'x-prestale-token': kioskToken }
    : (isKiosk ? {} : getAdminAuthHeaders());
  const res = await fetch(`${BASE_URL}${path}`, { headers });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'No se pudo abrir el documento.');
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  window.open(blobUrl, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  return blobUrl;
}

export const prestaleService = {
  // === PRÉSTAME (KIOSCO / EMPLEADO) ===
  getKioskEmployees: () => requestJson('/kiosk/employees'),
  sendKioskAccessOtp: (employeeId) => requestJson('/kiosk/otp/send', { method: 'POST', body: { employee_id: employeeId } }),
  verifyKioskAccessOtp: (employeeId, challengeId, code) =>
    requestJson('/kiosk/otp/verify', { method: 'POST', body: { employee_id: employeeId, challenge_id: challengeId, code } }),
  getKioskMe: (token) => requestJson('/kiosk/me', { kioskToken: token }),
  simulateKioskLoan: (token, amount, termMonths) =>
    requestJson('/kiosk/simulate', { method: 'POST', kioskToken: token, body: { amount, term_months: termMonths } }),
  createKioskApplication: (token, amount, termMonths) =>
    requestJson('/kiosk/applications', { method: 'POST', kioskToken: token, body: { amount, term_months: termMonths } }),
  getKioskApplicationTemplates: (token, loanId) =>
    requestJson(`/kiosk/applications/${loanId}/templates`, { kioskToken: token }),
  uploadKioskDocument: (token, loanId, docType, fileBase64, mimeType) =>
    requestJson(`/kiosk/applications/${loanId}/documents`, {
      method: 'POST',
      kioskToken: token,
      body: { doc_type: docType, file_base64: fileBase64, mime_type: mimeType }
    }),
  sendKioskSignOtp: (token, loanId, docType) =>
    requestJson(`/kiosk/applications/${loanId}/sign/otp`, { method: 'POST', kioskToken: token, body: { doc_type: docType } }),
  verifyKioskSignOtp: (token, loanId, docType, challengeId, code) =>
    requestJson(`/kiosk/applications/${loanId}/sign/verify`, {
      method: 'POST',
      kioskToken: token,
      body: { doc_type: docType, challenge_id: challengeId, code }
    }),
  submitKioskApplication: (token, loanId) =>
    requestJson(`/kiosk/applications/${loanId}/submit`, { method: 'POST', kioskToken: token, body: {} }),
  sendKioskDisbursementOtp: (token, loanId) =>
    requestJson(`/kiosk/loans/${loanId}/disbursement/otp`, { method: 'POST', kioskToken: token, body: {} }),
  confirmKioskDisbursement: (token, loanId, challengeId, code) =>
    requestJson(`/kiosk/loans/${loanId}/disbursement/confirm`, {
      method: 'POST',
      kioskToken: token,
      body: { challenge_id: challengeId, code }
    }),
  openKioskDocument: (token, docId) => openProtectedDocument(`/kiosk/documents/${docId}`, token),

  // === PRÉSTALE (ADMINISTRACIÓN) ===
  getSummary: (salonId = 'all') => requestJson(`/summary?salon_id=${encodeURIComponent(salonId)}`),
  getLoans: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v) !== '') qs.append(k, String(v));
    });
    return requestJson(`/loans?${qs.toString()}`);
  },
  getLoanDetail: (loanId) => requestJson(`/loans/${loanId}`),
  createManualLoan: (payload) => requestJson('/loans/manual', { method: 'POST', body: payload }),
  approveLoan: (loanId, payload = {}) => requestJson(`/loans/${loanId}/approve`, { method: 'POST', body: payload }),
  requestCorrection: (loanId, notes) => requestJson(`/loans/${loanId}/request-correction`, { method: 'POST', body: { notes } }),
  rejectLoan: (loanId, reason) => requestJson(`/loans/${loanId}/reject`, { method: 'POST', body: { reason } }),
  confirmTransfer: (loanId, payload) => requestJson(`/loans/${loanId}/confirm-transfer`, { method: 'POST', body: payload }),
  getNextPayroll: () => requestJson('/next-payroll'),
  previewPayment: (loanId, payload) => requestJson(`/loans/${loanId}/payments/preview`, { method: 'POST', body: payload }),
  applyPayment: (loanId, payload) => requestJson(`/loans/${loanId}/payments`, { method: 'POST', body: payload }),
  reversePayment: (loanId, paymentId, reason) =>
    requestJson(`/loans/${loanId}/payments/${paymentId}/reverse`, { method: 'POST', body: { reason } }),
  getFund: () => requestJson('/fund'),
  addFundMovement: (payload) => requestJson('/fund/movements', { method: 'POST', body: payload }),
  getCoverage: () => requestJson('/coverage'),
  getEmployeeProfiles: () => requestJson('/employee-profiles'),
  updateEmployeeProfile: (employeeId, payload) =>
    requestJson(`/employee-profiles/${employeeId}`, { method: 'PUT', body: payload }),
  getPolicies: () => requestJson('/policies'),
  savePolicy: (payload) => requestJson('/policies', { method: 'POST', body: payload }),
  getAuditLogs: (limit = 100) => requestJson(`/audit?limit=${limit}`),
  openAdminDocument: (docId) => openProtectedDocument(`/documents/${docId}`)
};
