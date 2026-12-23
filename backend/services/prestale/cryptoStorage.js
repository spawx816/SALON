const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const STORAGE_ROOT = path.resolve(__dirname, '..', '..', 'storage', 'prestale');
const MAX_FILE_BYTES = 6 * 1024 * 1024; // 6 MB

const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf'
};

function getDerivedKey() {
  const secret = process.env.PRESTALE_SECRET || process.env.JWT_SECRET || 'salon-pro-prestale-dev-key-v4';
  return crypto.scryptSync(secret, 'prestale-aes256-salt-v1', 32);
}

function getTokenSecret() {
  return process.env.PRESTALE_SECRET || process.env.JWT_SECRET || 'salon-pro-prestale-token-secret-v4';
}

function encryptSensitive(plainText) {
  if (plainText === null || plainText === undefined || String(plainText) === '') return null;
  const iv = crypto.randomBytes(12);
  const key = getDerivedKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSensitive(payload) {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const key = getDerivedKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch (err) {
    return null;
  }
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function generateSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function hashOtp(code, salt) {
  return crypto.createHmac('sha256', String(salt)).update(String(code).trim()).digest('hex');
}

function verifyOtpHash(code, salt, expectedHash) {
  if (!code || !salt || !expectedHash) return false;
  const actualHex = hashOtp(code, salt);
  try {
    const a = Buffer.from(actualHex, 'hex');
    const b = Buffer.from(String(expectedHash), 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch (err) {
    return false;
  }
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

function signKioskToken(payload, ttlSeconds = 300) {
  const nowSec = Math.floor(Date.now() / 1000);
  const bodyObj = {
    ...payload,
    iat: nowSec,
    exp: nowSec + Number(ttlSeconds || 300)
  };
  const bodyB64 = Buffer.from(JSON.stringify(bodyObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getTokenSecret()).update(bodyB64).digest('base64url');
  return `${bodyB64}.${sig}`;
}

function verifyKioskToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [bodyB64, sigB64] = parts;
  const expectedSig = crypto.createHmac('sha256', getTokenSecret()).update(bodyB64).digest('base64url');
  try {
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8'));
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch (err) {
    return null;
  }
}

function maskEmail(email) {
  if (!email || !String(email).includes('@')) return null;
  const [local, domain] = String(email).trim().split('@');
  if (!local || !domain) return null;
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.min(5, Math.max(2, local.length - visible.length)))}@${domain}`;
}

function maskAccount(accountNumber) {
  const clean = String(accountNumber || '').replace(/\D/g, '');
  if (!clean) return 'Sin cuenta registrada';
  const last4 = clean.slice(-4);
  return `•••• ${last4}`;
}

function parseBufferAndMime(bufferOrBase64, explicitMime = null) {
  if (Buffer.isBuffer(bufferOrBase64)) {
    return { buffer: bufferOrBase64, mimeType: String(explicitMime || 'application/pdf').toLowerCase() };
  }
  const raw = String(bufferOrBase64 || '').trim();
  const dataUrlMatch = raw.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    return {
      mimeType: dataUrlMatch[1].toLowerCase(),
      buffer: Buffer.from(dataUrlMatch[2], 'base64')
    };
  }
  if (!explicitMime) {
    throw new Error('Formato de archivo inválido. Se requiere base64 con tipo MIME o Buffer explícito.');
  }
  return {
    mimeType: String(explicitMime).toLowerCase(),
    buffer: Buffer.from(raw, 'base64')
  };
}

function savePrivateFile({ companyId = 1, loanId, docType, version = 1, bufferOrBase64, mimeType = null }) {
  const parsed = parseBufferAndMime(bufferOrBase64, mimeType);
  const ext = ALLOWED_MIME_TO_EXT[parsed.mimeType];
  if (!ext) {
    throw new Error(`Tipo de archivo no permitido (${parsed.mimeType}). Solo JPG, PNG, WEBP o PDF.`);
  }
  if (!parsed.buffer || parsed.buffer.length === 0) {
    throw new Error('El archivo está vacío.');
  }
  if (parsed.buffer.length > MAX_FILE_BYTES) {
    throw new Error('El archivo excede el tamaño máximo permitido (6 MB).');
  }

  const safeDocType = String(docType || 'DOC').replace(/[^A-Z0-9_]/gi, '_').toUpperCase();
  const safeCompany = parseInt(companyId, 10) || 1;
  const safeLoan = parseInt(loanId, 10) || 0;
  const safeVer = parseInt(version, 10) || 1;
  const fileName = `${safeDocType}_v${safeVer}_${Date.now()}.${ext}`;
  const relDir = path.join(`company_${safeCompany}`, `loan_${safeLoan}`);
  const absDir = path.join(STORAGE_ROOT, relDir);
  fs.mkdirSync(absDir, { recursive: true });

  const absPath = path.join(absDir, fileName);
  fs.writeFileSync(absPath, parsed.buffer);

  return {
    filePath: path.join(relDir, fileName).replace(/\\/g, '/'),
    mimeType: parsed.mimeType === 'image/jpg' ? 'image/jpeg' : parsed.mimeType,
    fileSize: parsed.buffer.length,
    sha256Hash: sha256Buffer(parsed.buffer)
  };
}

function readPrivateFile(relativePath) {
  if (!relativePath || typeof relativePath !== 'string') {
    throw new Error('Ruta de archivo inválida.');
  }
  const resolved = path.resolve(STORAGE_ROOT, relativePath);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Acceso denegado a ruta de archivo fuera del almacenamiento privado.');
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return fs.readFileSync(resolved);
}

function deletePrivateLoanDir(companyId = 1, loanId) {
  const safeCompany = parseInt(companyId, 10) || 1;
  const safeLoan = parseInt(loanId, 10);
  if (!safeLoan) return;
  const target = path.resolve(STORAGE_ROOT, `company_${safeCompany}`, `loan_${safeLoan}`);
  if (target.startsWith(STORAGE_ROOT + path.sep) && fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

module.exports = {
  STORAGE_ROOT,
  MAX_FILE_BYTES,
  encryptSensitive,
  decryptSensitive,
  generateOtpCode,
  generateSalt,
  hashOtp,
  verifyOtpHash,
  sha256Buffer,
  sha256Text,
  signKioskToken,
  verifyKioskToken,
  maskEmail,
  maskAccount,
  savePrivateFile,
  readPrivateFile,
  deletePrivateLoanDir
};
