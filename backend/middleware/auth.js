const { verifyJwt } = require('../services/tokens');

function bearer(req) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  return scheme && scheme.toLowerCase() === 'bearer' && token ? token : null;
}

function requireRole(role) {
  return (req, res, next) => {
    const token = bearer(req);
    if (!token) return res.status(401).json({ error: 'Authentication required' });

    const payload = verifyJwt(token);
    if (!payload || payload.role !== role) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    req.auth = payload;
    next();
  };
}

module.exports = {
  requireAdmin: requireRole('admin'),
  requireTeam: requireRole('team'),
};
