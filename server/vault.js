const crypto = require('crypto');

const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;

function derive(masterKey, label) {
  return Buffer.from(crypto.hkdfSync('sha256', masterKey, 'viral-counters', label, 32));
}

// Encrypts tenant secrets, hashes PINs and signs session cookies, all from one MASTER_KEY.
function createVault(masterKey) {
  if (!masterKey || String(masterKey).length < 32) {
    throw new Error('MASTER_KEY must be set to at least 32 characters. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  }
  const encKey = derive(masterKey, 'encryption');
  const pinKey = derive(masterKey, 'pin');
  const sessionKey = derive(masterKey, 'session');

  function encrypt(plain) {
    if (plain === null || plain === undefined || plain === '') return null;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
    const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
  }

  function decrypt(payload) {
    if (!payload) return null;
    const [version, iv, tag, data] = payload.split('.');
    if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unrecognised encrypted value.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  }

  // The PIN is keyed with MASTER_KEY before scrypt, so a leaked database alone can't be brute-forced.
  function pinDigest(pin, salt) {
    const keyed = crypto.createHmac('sha256', pinKey).update(String(pin)).digest();
    return crypto.scryptSync(keyed, salt, 32);
  }

  function hashPin(pin) {
    const salt = crypto.randomBytes(16);
    return `scrypt.${salt.toString('base64url')}.${pinDigest(pin, salt).toString('base64url')}`;
  }

  function verifyPin(pin, stored) {
    const [scheme, salt, hash] = String(stored || '').split('.');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const expected = Buffer.from(hash, 'base64url');
    const actual = pinDigest(pin, Buffer.from(salt, 'base64url'));
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  function sign(body) {
    return crypto.createHmac('sha256', sessionKey).update(body).digest('base64url');
  }

  function createSession(tenant, now = Date.now()) {
    const body = `${tenant.id}.${tenant.session_version}.${now + SESSION_TTL_MS}`;
    return `${body}.${sign(body)}`;
  }

  function verifySession(token, tenant, now = Date.now()) {
    const parts = String(token || '').split('.');
    if (parts.length !== 4) return false;
    const [id, version, expires, signature] = parts;
    const expected = Buffer.from(sign(`${id}.${version}.${expires}`));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return false;
    return Number(id) === tenant.id && Number(version) === tenant.session_version && Number(expires) > now;
  }

  return { encrypt, decrypt, hashPin, verifyPin, createSession, verifySession, sessionTtlMs: SESSION_TTL_MS };
}

const generateKey = () => crypto.randomBytes(16).toString('base64url');
const generatePin = () => String(crypto.randomInt(0, 10000)).padStart(4, '0');

module.exports = { createVault, generateKey, generatePin };
