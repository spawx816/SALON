const crypto = require('crypto');

const SCRYPT_PREFIX = 'scrypt$';
const KEY_LEN = 64;

function isHashedPassword(stored) {
  return typeof stored === 'string' && stored.startsWith(SCRYPT_PREFIX);
}

function hashPassword(plain) {
  if (plain === undefined || plain === null || String(plain).length === 0) {
    throw new Error('La contraseña no puede estar vacía.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, KEY_LEN).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

function verifyPassword(plain, stored) {
  if (plain === undefined || plain === null || stored === undefined || stored === null) {
    return false;
  }
  const plainStr = String(plain);
  const storedStr = String(stored);
  if (!plainStr || !storedStr) return false;

  if (isHashedPassword(storedStr)) {
    const parts = storedStr.split('$');
    if (parts.length !== 3) return false;
    const [, salt, keyHex] = parts;
    if (!salt || !keyHex) return false;
    try {
      const derivedBuf = crypto.scryptSync(plainStr, salt, KEY_LEN);
      const storedBuf = Buffer.from(keyHex, 'hex');
      if (derivedBuf.length !== storedBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, storedBuf);
    } catch {
      return false;
    }
  }

  // Legacy plaintext compatibility (constant-time compare)
  const a = Buffer.from(plainStr, 'utf8');
  const b = Buffer.from(storedStr, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function generateSecureOtp(digits = 6) {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits);
  return String(crypto.randomInt(min, max));
}

module.exports = {
  isHashedPassword,
  hashPassword,
  verifyPassword,
  generateSecureOtp
};
