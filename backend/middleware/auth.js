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

/**
 * Accept either an admin or a signed-in secretary, and attach who it is.
 *
 * The secretary's record is re-read on every request rather than trusted
 * from the token, so that suspending an account or taking a sport off
 * someone takes effect immediately instead of whenever their token expires.
 * An admin needs no lookup: there is one admin, defined by env.
 */
function requireStaff(req, res, next) {
  const token = bearer(req);
  if (!token) return res.status(401).json({ error: 'Authentication required' });

  const payload = verifyJwt(token);
  if (!payload) return res.status(401).json({ error: 'Invalid or expired session' });

  if (payload.role === 'admin') {
    req.auth = payload;
    req.staff = { kind: 'admin', name: payload.sub || 'admin', sports: null };
    return next();
  }

  if (payload.role !== 'secretary') {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }

  // Required lazily: this middleware is imported by route files that several
  // tests load without a database, and a top-level model require would pull
  // mongoose into those.
  const Secretary = require('../models/Secretary');

  Secretary.findById(payload.sub)
    .then(secretary => {
      if (!secretary || !secretary.active) {
        return res.status(401).json({ error: 'This account is no longer active' });
      }
      req.auth = payload;
      req.staff = {
        kind: 'secretary',
        id: String(secretary._id),
        name: secretary.username,
        sports: secretary.sports,
        doc: secretary,
      };
      next();
    })
    .catch(next);
}

/**
 * True when the signed-in staff member may act on this sport. Admins may act
 * on all of them; a secretary only on what they are assigned.
 */
function canManageSport(staff, sport) {
  if (!staff || !sport) return false;
  if (staff.kind === 'admin') return true;
  // Named explicitly rather than "anyone who is not an admin": this is the
  // check that keeps a cricket secretary out of football, and a future role
  // that happened to carry a sports array must not inherit access from it.
  if (staff.kind !== 'secretary') return false;
  return Array.isArray(staff.sports) && staff.sports.includes(sport);
}

/**
 * Guard a route that acts on one sport, named by `pick`.
 *
 * Returns 403 rather than 404 on a sport the secretary does not run: they are
 * authenticated and the thing exists, they simply may not touch it, and
 * saying so plainly beats a misleading "not found".
 */
function requireSportAccess(pick) {
  return (req, res, next) => {
    const sport = pick(req);
    if (!sport) return res.status(400).json({ error: 'No sport given' });
    if (!canManageSport(req.staff, sport)) {
      return res.status(403).json({ error: 'You do not manage this sport' });
    }
    next();
  };
}

module.exports = {
  requireAdmin: requireRole('admin'),
  requireTeam: requireRole('team'),
  requireSecretary: requireRole('secretary'),
  requireStaff,
  requireSportAccess,
  canManageSport,
};
