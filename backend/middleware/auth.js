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
 * The only routes a secretary may still reach while they are still using the
 * password an admin handed them.
 *
 * Matched against req.route.path -- the pattern Express registered -- and
 * never against the URL. Express matches routes case-insensitively by
 * default, so POST /api/secretary/SPORTS/cricket/matches reaches the
 * handler with req.params.sport === 'cricket' while req.path still reads
 * '/SPORTS/cricket/matches'. Any allow-list or deny-list written against the
 * URL is walked straight past by changing the case of one letter.
 */
const PASSWORD_EXEMPT = new Set(['/me', '/me/password']);

/** Set ENFORCE_PASSWORD_CHANGE=false to turn the gate off without a deploy. */
const enforcingPasswordChange = () => process.env.ENFORCE_PASSWORD_CHANGE !== 'false';

/**
 * Whether this request must be refused until the secretary picks their own
 * password. Pure, so the decision can be tested without Express, a database
 * or a live token -- this repository has no route-level test harness, and
 * the alternative is shipping the gate untested.
 */
function passwordChangePending(staff, routePath) {
  if (!staff || staff.kind !== 'secretary') return false;
  if (!staff.doc?.mustChangePassword) return false;
  // No route pattern means this did not run as route middleware. Rather than
  // guess what is being reached, refuse: a gate that fails open is worse than
  // one that fails loudly, and this is the branch a future refactor breaks.
  if (typeof routePath !== 'string') return true;
  return !PASSWORD_EXEMPT.has(routePath);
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
      if (!secretary) {
        return res.status(401).json({ error: 'Invalid or expired session' });
      }
      // 403 rather than 401, and named, to agree with what POST /login
      // already answers for the same account. The client needs to tell "you
      // have been suspended" apart from "your session ran out", because only
      // one of them is worth signing in again over.
      if (!secretary.active) {
        return res.status(403).json({
          error: 'This account has been suspended',
          code: 'ACCOUNT_SUSPENDED',
        });
      }

      // A token minted before the current password was set is spent. Only
      // checked once an epoch exists: accounts that predate this field read
      // null and keep their sessions, so shipping it throws nobody out.
      //
      // Named, because the common way to reach it is an organiser resetting
      // the password of someone who is signed in and working. "Invalid or
      // expired session" would be true and useless: her session is fine, her
      // password is not hers any more, and she needs to be told that rather
      // than left wondering what she did.
      if (secretary.passwordChangedAt
          && payload.pwAt !== secretary.passwordChangedAt.getTime()) {
        return res.status(401).json({
          error: 'Your password was changed, so this sign-in has ended. Sign in again with the new one.',
          code: 'SESSION_SUPERSEDED',
        });
      }

      const staff = {
        kind: 'secretary',
        id: String(secretary._id),
        name: secretary.username,
        sports: secretary.sports,
        doc: secretary,
      };

      // 428 Precondition Required, never 401 or 403. The dashboard signs
      // itself out on either of those, so a 403 here would bounce her to the
      // login screen, where the right password would log her straight back
      // in and straight back out -- a silent loop ending at the rate
      // limiter. 428 is also what makes this safe to deploy ahead of the
      // frontend: a bundle that has never heard of it shows the sentence
      // instead of signing her out.
      if (enforcingPasswordChange() && passwordChangePending(staff, req.route?.path)) {
        return res.status(428).json({
          error: 'Choose your own password before you start entering scores.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        });
      }

      req.auth = payload;
      req.staff = staff;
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
  PASSWORD_EXEMPT,
  passwordChangePending,
  requireAdmin: requireRole('admin'),
  requireTeam: requireRole('team'),
  requireSecretary: requireRole('secretary'),
  requireStaff,
  requireSportAccess,
  canManageSport,
};
