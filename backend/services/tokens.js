const crypto = require('crypto');
const jwt = require('jsonwebtoken');

function requireSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === 'your-secret-key') {
    throw new Error('JWT_SECRET is not configured');
  }
  return secret;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Email-verification tokens: the random value is mailed to the user,
// only its hash is stored, so a database leak cannot be replayed.
function createVerifyToken() {
  const token = crypto.randomBytes(32).toString('hex');
  return {
    token,
    hash: hashToken(token),
    expires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  };
}

function signTeamToken(registration) {
  return jwt.sign(
    { sub: registration.registrationId, email: registration.email, role: 'team' },
    requireSecret(),
    { expiresIn: '7d' }
  );
}

function signAdminToken(username) {
  return jwt.sign({ sub: username, role: 'admin' }, requireSecret(), { expiresIn: '12h' });
}

// A secretary's session. Only the id and the role travel in the token:
// which sports they run is read from their record on each request, so that
// reassigning or suspending someone takes effect at once rather than
// whenever the token they are holding happens to run out.
function signSecretaryToken(secretary) {
  const payload = { sub: String(secretary._id), role: 'secretary' };
  // Binds the session to the password it was issued under. Without this, a
  // stranger holding a leaked temporary password can sign in, sit on the
  // token while the password-change gate refuses every request, and be
  // handed full access the moment the real secretary complies -- because the
  // flag that was blocking them is cleared by her, for everyone.
  if (secretary.passwordChangedAt) {
    payload.pwAt = secretary.passwordChangedAt.getTime();
  }
  return jwt.sign(payload, requireSecret(), { expiresIn: '12h' });
}

// Venue pass codes: printed as a QR on the invoice, scanned at the gate.
// Derived from the registration ID, so the same registration always yields
// the same code and a reprinted invoice stays valid. Nothing is stored; the
// HMAC is what stops someone drawing their own QR for a team that never paid.
function passSignature(registrationId) {
  return crypto
    .createHmac('sha256', requireSecret())
    .update(`pass:${registrationId}`)
    .digest('hex')
    .slice(0, 20);
}

function createPassCode(registrationId) {
  return `${registrationId}.${passSignature(registrationId)}`;
}

// Returns the registration ID, or null if the code was forged or malformed.
function verifyPassCode(code) {
  const raw = String(code || '').trim();
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;

  const registrationId = raw.slice(0, dot).toUpperCase();
  const given = raw.slice(dot + 1).toLowerCase();
  if (!/^[A-Z0-9-]{6,40}$/.test(registrationId) || !/^[a-f0-9]{20}$/.test(given)) return null;

  const expected = passSignature(registrationId);
  // Both are 20 hex chars by the checks above, so the lengths always match.
  const ok = crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  return ok ? registrationId : null;
}

function verifyJwt(token) {
  try {
    return jwt.verify(token, requireSecret());
  } catch {
    return null;
  }
}

module.exports = {
  createVerifyToken,
  hashToken,
  signTeamToken,
  signAdminToken,
  signSecretaryToken,
  verifyJwt,
  createPassCode,
  verifyPassCode,
};
