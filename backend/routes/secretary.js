const express = require('express');
const rateLimit = require('express-rate-limit');

const Secretary = require('../models/Secretary');
const SportProfile = require('../models/SportProfile');
const Match = require('../models/Match');
const { signSecretaryToken } = require('../services/tokens');
const { applyProfileInput } = require('../services/sports');
const { applyMatchInput, matchSnapshot } = require('../services/results');
const { SPORTS } = require('../config/event');
const { requireStaff, requireSportAccess, canManageSport } = require('../middleware/auth');
const { logger, audit } = require('../services/logger');

const router = express.Router();
const SPORT_SLUGS = SPORTS.map(s => s.slug);

// Same shape as the admin login limiter: a secretary password is the only
// thing between a stranger and the live scoreboard.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in a few minutes.' },
});

// Guards the one route a locked-out secretary can still reach. Only a wrong
// CURRENT password burns an attempt: express-rate-limit counts every
// response >= 400 as a failure by default, which would mean the rules
// themselves -- "at least 10 characters", "not the one you already have" --
// used up her five tries on the one screen she is not allowed to leave.
// Keyed on the account, not the IP, because a whole venue shares one wifi.
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 401,
  keyGenerator: req => req.staff?.id || 'unknown',
  validate: { keyGeneratorIpFallback: false },
  message: { error: 'Too many attempts. Try again in a few minutes.' },
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const secretary = await Secretary.findOne({ username });
    // One message for every failure. Saying "no such user" would let anyone
    // enumerate which secretary accounts exist.
    const bad = () => res.status(401).json({ error: 'Incorrect username or password' });
    if (!secretary) return bad();
    if (!(await secretary.checkPassword(password))) return bad();
    if (!secretary.active) {
      return res.status(403).json({ error: 'This account has been suspended' });
    }

    secretary.lastLoginAt = new Date();
    await secretary.save();

    const token = signSecretaryToken(secretary);
    audit('secretary.login', { by: secretary.username, sports: secretary.sports });
    res.json({ token, secretary: secretary.toSelf() });
  } catch (error) {
    logger.error({ err: error }, 'secretary login failed');
    res.status(500).json({ error: 'Could not sign you in' });
  }
});

/** Who am I, and what may I touch. */
router.get('/me', requireStaff, (req, res) => {
  if (req.staff.kind === 'admin') {
    return res.json({
      kind: 'admin',
      name: req.staff.name,
      sports: SPORT_SLUGS,
      allSports: true,
    });
  }
  res.json({ kind: 'secretary', allSports: false, ...req.staff.doc.toSelf() });
});

// The limiter sits after requireStaff because it keys on the account, which
// only exists once the token has been read.
router.post('/me/password', requireStaff, passwordLimiter, async (req, res) => {
  if (req.staff.kind !== 'secretary') {
    return res.status(400).json({ error: 'The admin password is set in the environment' });
  }
  const current = String(req.body?.currentPassword || '');
  const next = String(req.body?.newPassword || '');

  if (next.length < 10) {
    return res.status(400).json({ error: 'Choose a password of at least 10 characters' });
  }
  // bcrypt reads 72 bytes and silently ignores the rest, so two different
  // long passwords can be the same password as far as the hash is concerned.
  if (Buffer.byteLength(next, 'utf8') > 72) {
    return res.status(400).json({ error: 'That password is too long — 72 characters at most' });
  }
  // A phone keyboard adds a trailing space more often than anyone expects,
  // and a password that cannot be retyped is a support call.
  if (next !== next.trim()) {
    return res.status(400).json({ error: 'Remove the space at the start or end' });
  }

  const secretary = req.staff.doc;
  if (!(await secretary.checkPassword(current))) {
    return res.status(401).json({ error: 'Your current password is not right' });
  }
  // Without this the gate is decorative: the password an admin handed over
  // is 12 characters, so it clears the 10-character minimum on its own, and
  // submitting it as the new one would drop the flag while changing nothing.
  // Compared against the stored hash rather than the submitted string, so a
  // retyped variant of the same password is caught too.
  if (await secretary.checkPassword(next)) {
    return res.status(400).json({
      error: 'That is the password you already have — choose a different one',
    });
  }

  secretary.passwordHash = await Secretary.hashPassword(next);
  secretary.passwordChangedAt = new Date();
  secretary.mustChangePassword = false;
  await secretary.save();

  audit('secretary.password.change', {
    by: secretary.username,
    as: 'secretary',
    secretaryId: String(secretary._id),
  });

  // A fresh token, or the epoch check would refuse the request she makes a
  // moment later and tell her she is signed out -- using the password she
  // chose ten seconds ago. Complying must not look like being locked out.
  res.json({ ok: true, token: signSecretaryToken(secretary) });
});

/**
 * The sports this staff member runs, each with its fixture counts — the
 * landing payload for a secretary dashboard.
 */
router.get('/my-sports', requireStaff, async (req, res) => {
  try {
    const slugs = req.staff.kind === 'admin' ? SPORT_SLUGS : req.staff.sports;
    const [profiles, counts] = await Promise.all([
      SportProfile.find({ sport: { $in: slugs } }),
      Match.aggregate([
        { $match: { sport: { $in: slugs } } },
        { $group: { _id: { sport: '$sport', status: '$status' }, n: { $sum: 1 } } },
      ]),
    ]);

    const byslug = new Map(profiles.map(p => [p.sport, p]));
    const tally = new Map();
    for (const row of counts) {
      const t = tally.get(row._id.sport) || { scheduled: 0, live: 0, finished: 0, cancelled: 0 };
      t[row._id.status] = row.n;
      tally.set(row._id.sport, t);
    }

    res.json({
      sports: slugs.map(slug => {
        const sport = SPORTS.find(s => s.slug === slug);
        const profile = byslug.get(slug);
        return {
          slug,
          name: sport?.name || slug,
          published: Boolean(profile?.published),
          hasProfile: Boolean(profile),
          matches: tally.get(slug) || { scheduled: 0, live: 0, finished: 0, cancelled: 0 },
        };
      }),
    });
  } catch (error) {
    logger.error({ err: error }, 'my-sports failed');
    res.status(500).json({ error: 'Could not load your sports' });
  }
});

/** Read a profile for editing, creating an empty one on first open. */
router.get(
  '/sports/:sport/profile',
  requireStaff,
  requireSportAccess(req => req.params.sport),
  async (req, res) => {
    try {
      const { sport } = req.params;
      if (!SPORT_SLUGS.includes(sport)) return res.status(404).json({ error: 'Unknown sport' });
      const profile =
        (await SportProfile.findOne({ sport })) || new SportProfile({ sport });
      res.json({ profile });
    } catch (error) {
      logger.error({ err: error, sport: req.params.sport }, 'profile read failed');
      res.status(500).json({ error: 'Could not load that sport' });
    }
  }
);

router.put(
  '/sports/:sport/profile',
  requireStaff,
  requireSportAccess(req => req.params.sport),
  async (req, res) => {
    try {
      const { sport } = req.params;
      if (!SPORT_SLUGS.includes(sport)) return res.status(404).json({ error: 'Unknown sport' });

      const profile = (await SportProfile.findOne({ sport })) || new SportProfile({ sport });
      const before = {
        published: profile.published,
        fees: (profile.fees || []).length,
        rules: (profile.rules || []).length,
      };

      const problem = applyProfileInput(profile, req.body);
      if (problem) return res.status(400).json({ error: problem });

      profile.updatedBy = req.staff.name;
      await profile.save();

      audit('sport.profile.update', {
        by: req.staff.name,
        as: req.staff.kind,
        sport,
        before,
        after: {
          published: profile.published,
          fees: profile.fees.length,
          rules: profile.rules.length,
        },
      });
      res.json({ profile });
    } catch (error) {
      logger.error({ err: error, sport: req.params.sport }, 'profile save failed');
      res.status(500).json({ error: 'Could not save that sport' });
    }
  }
);

/**
 * Fixtures for one of my sports. The admin match routes stay where they are;
 * this is the scoped view, so a secretary never receives another sport's
 * fixtures in the first place.
 */
router.get(
  '/sports/:sport/matches',
  requireStaff,
  requireSportAccess(req => req.params.sport),
  async (req, res) => {
    try {
      const matches = await Match.find({ sport: req.params.sport }).sort({ startsAt: 1 }).limit(300);
      res.json({ matches });
    } catch (error) {
      logger.error({ err: error, sport: req.params.sport }, 'secretary match list failed');
      res.status(500).json({ error: 'Could not load fixtures' });
    }
  }
);

router.post(
  '/sports/:sport/matches',
  requireStaff,
  requireSportAccess(req => req.params.sport),
  async (req, res) => {
    try {
      const match = new Match({
        sport: req.params.sport,
        teamA: { name: 'TBC' },
        teamB: { name: 'TBC' },
        startsAt: new Date(),
      });
      // The sport comes from the guarded path, never the body: otherwise a
      // cricket secretary could post a football fixture past the guard.
      const problem = applyMatchInput(match, { ...req.body, sport: req.params.sport }, {
        sportSlugs: [req.params.sport],
      });
      if (problem) return res.status(400).json({ error: problem });

      await match.save();
      audit('match.create', {
        by: req.staff.name, as: req.staff.kind, sport: match.sport, matchId: String(match._id),
      });
      res.status(201).json({ match });
    } catch (error) {
      logger.error({ err: error }, 'secretary match create failed');
      res.status(500).json({ error: 'Could not create that fixture' });
    }
  }
);

router.patch('/matches/:id', requireStaff, async (req, res) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) return res.status(404).json({ error: 'No such fixture' });

    // Checked against the fixture's own sport, not anything in the URL or
    // body, so a secretary cannot edit another sport's match by its id.
    if (!canManageSport(req.staff, match.sport)) {
      return res.status(403).json({ error: 'You do not manage this sport' });
    }

    const before = matchSnapshot(match);

    // Moving a fixture to a sport they also run is allowed; to one they do
    // not is not, so the permitted set is theirs, not every slug.
    const allowed = req.staff.kind === 'admin' ? SPORT_SLUGS : req.staff.sports;
    const problem = applyMatchInput(match, req.body, { sportSlugs: allowed });
    if (problem) return res.status(400).json({ error: problem });

    await match.save();

    audit('match.update', {
      by: req.staff.name,
      as: req.staff.kind,
      sport: match.sport,
      matchId: String(match._id),
      before,
      after: matchSnapshot(match),
    });
    res.json({ match });
  } catch (error) {
    logger.error({ err: error }, 'secretary match update failed');
    res.status(500).json({ error: 'Could not save that fixture' });
  }
});

module.exports = router;
