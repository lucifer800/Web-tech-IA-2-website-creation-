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

function verifyJwt(token) {
  try {
    return jwt.verify(token, requireSecret());
  } catch {
    return null;
  }
}

module.exports = { createVerifyToken, hashToken, signTeamToken, signAdminToken, verifyJwt };
