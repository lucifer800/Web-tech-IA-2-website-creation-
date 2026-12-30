const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const Registration = require('../models/Registration');
const Match = require('../models/Match');
const Medal = require('../models/Medal');
const AuditEvent = require('../models/AuditEvent');
const { STATUSES, CATEGORIES, toCard, cleanText, applyMatchInput, matchSnapshot } = require('../services/results');
const { requireAdmin } = require('../middleware/auth');
const { signAdminToken, verifyPassCode } = require('../services/tokens');
const { sendPaymentReceipt } = require('../services/emailService');
const { SPORTS, SPORTS_BY_SLUG } = require('../config/event');
const { logger, audit } = require('../services/logger');
const { auditStats } = require('../services/auditStore');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const expectedUser = process.env.ADMIN_USERNAME;
    const expectedHash = process.env.ADMIN_PASSWORD_HASH;

    if (!expectedUser || !expectedHash) {
      return res.status(503).json({ error: 'Admin access is not configured on this server.' });
    }
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    // Always run the comparison so a wrong username and a wrong password
    // take the same amount of time.
    const userOk = username === expectedUser;
    const passOk = await bcrypt.compare(password, expectedHash);

    if (!userOk || !passOk) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    res.json({ success: true, token: signAdminToken(username) });
  } catch (error) {
    logger.error({ err: error }, 'Admin login error');
    res.status(500).json({ error: 'Login failed' });
  }
});

function buildQuery(q) {
  const filter = {};
  if (q.paymentStatus) filter.paymentStatus = String(q.paymentStatus);
  if (q.sport) filter.selectedSports = String(q.sport);
  if (q.verified === 'true') filter.emailVerified = true;
  if (q.verified === 'false') filter.emailVerified = false;
  if (q.search) {
    const safe = String(q.search).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(safe, 'i');
    filter.$or = [{ college: re }, { leader: re }, { email: re }, { registrationId: re }, { city: re }];
  }
  return filter;
}

router.get('/registrations', requireAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const filter = buildQuery(req.query);

    const [registrations, total] = await Promise.all([
      Registration.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Registration.countDocuments(filter),
    ]);

    res.json({ success: true, page, limit, total, registrations });
  } catch (error) {
    logger.error({ err: error }, 'Admin list error');
    res.status(500).json({ error: 'Could not load registrations' });
  }
});

function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  // Guard against spreadsheet formula injection in exported files.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

router.get('/registrations.csv', requireAdmin, async (req, res) => {
  try {
    const rows = await Registration.find(buildQuery(req.query)).sort({ createdAt: -1 });

    const header = [
      'registrationId', 'college', 'city', 'leader', 'designation', 'email', 'phone',
      'sports', 'squadTotal', 'accommodation', 'totalFee', 'discount', 'amountPaid',
      'paymentStatus', 'razorpayPaymentId', 'emailVerified', 'checkedIn', 'createdAt',
    ];

    const lines = [header.join(',')];
    for (const r of rows) {
      const squadTotal = Object.values(r.squads || {}).reduce((a, b) => a + (Number(b) || 0), 0);
      lines.push([
        r.registrationId,
        r.college,
        r.city,
        r.leader,
        r.designation,
        r.email,
        r.phone,
        (r.selectedSports || []).map(s => SPORTS_BY_SLUG[s]?.name || s).join(' | '),
        squadTotal,
        r.accommodation,
        r.totalFee,
        r.discount,
        r.amountPaid,
        r.paymentStatus,
        r.razorpayPaymentId,
        r.emailVerified,
        r.checkedIn,
        r.createdAt ? new Date(r.createdAt).toISOString() : '',
      ].map(csvCell).join(','));
    }

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="energy-cup-27-registrations-${stamp}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  } catch (error) {
    logger.error({ err: error }, 'Admin CSV error');
    res.status(500).json({ error: 'Could not export registrations' });
  }
});

const ALLOWED_STATUS = ['unpaid', 'pending', 'paid', 'refunded', 'failed'];

router.patch('/registrations/:registrationId', requireAdmin, async (req, res) => {
  try {
    const reg = await Registration.findOne({ registrationId: req.params.registrationId });
    if (!reg) return res.status(404).json({ error: 'Registration not found' });

    const b = req.body || {};
    let receiptTarget = null;
    // Captured before the writes so the audit line can show what changed.
    const before = {
      paymentStatus: reg.paymentStatus,
      amountPaid: reg.amountPaid,
      checkedIn: reg.checkedIn,
    };

    if (typeof b.paymentStatus === 'string') {
      if (!ALLOWED_STATUS.includes(b.paymentStatus)) {
        return res.status(400).json({ error: 'Invalid payment status' });
      }
      const becamePaid = b.paymentStatus === 'paid' && reg.paymentStatus !== 'paid';
      reg.paymentStatus = b.paymentStatus;
      if (becamePaid) {
        reg.paidAt = new Date();
        if (!reg.amountPaid) reg.amountPaid = reg.totalFee;
        receiptTarget = reg;
      }
    }

    if (typeof b.amountPaid !== 'undefined') {
      const amount = Number(b.amountPaid);
      if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) {
        return res.status(400).json({ error: 'Invalid amount' });
      }
      reg.amountPaid = Math.round(amount);
    }

    if (typeof b.paymentNote === 'string') reg.paymentNote = b.paymentNote.slice(0, 500);

    if (typeof b.checkedIn === 'boolean') {
      reg.checkedIn = b.checkedIn;
      reg.checkedInAt = b.checkedIn ? new Date() : undefined;
    }

    await reg.save();

    audit('registration.update', {
      by: req.auth?.sub,
      registrationId: reg.registrationId,
      before,
      after: {
        paymentStatus: reg.paymentStatus,
        amountPaid: reg.amountPaid,
        checkedIn: reg.checkedIn,
      },
    });

    if (receiptTarget) {
      sendPaymentReceipt(receiptTarget)
        .catch(e => logger.error({ err: e.message, registrationId: reg.registrationId }, 'receipt failed'));
    }

    res.json({ success: true, registration: reg });
  } catch (error) {
    logger.error({ err: error.message, stack: error.stack }, 'admin update failed');
    res.status(500).json({ error: 'Could not update registration' });
  }
});

// Gate check-in. Accepts either a scanned pass code or a bare registration ID
// typed in by hand, so a dead phone camera never blocks the queue.
router.post('/checkin', requireAdmin, async (req, res) => {
  try {
    const input = String(req.body?.code || '').trim();
    if (!input) return res.status(400).json({ error: 'Nothing scanned' });

    // A scanned QR carries a signature; a typed ID does not.
    const signed = verifyPassCode(input);
    const manual = !signed;
    const registrationId = signed || input.toUpperCase();

    if (!/^[A-Z0-9-]{6,40}$/.test(registrationId)) {
      return res.status(400).json({ error: 'That is not a valid pass or registration ID.' });
    }

    const reg = await Registration.findOne({ registrationId });
    if (!reg) {
      return res.status(404).json({ error: `No registration found for ${registrationId}` });
    }

    const already = reg.checkedIn;
    if (!already) {
      reg.checkedIn = true;
      reg.checkedInAt = new Date();
      await reg.save();
      audit('checkin', {
        by: req.auth?.sub,
        registrationId: reg.registrationId,
        manual,
        paymentStatus: reg.paymentStatus,
      });
    }

    res.json({
      success: true,
      alreadyCheckedIn: already,
      manual,
      team: {
        registrationId: reg.registrationId,
        college: reg.college,
        city: reg.city,
        leader: reg.leader,
        phone: reg.phone,
        paymentStatus: reg.paymentStatus,
        totalFee: reg.totalFee,
        amountPaid: reg.amountPaid,
        accommodation: reg.accommodation,
        checkedInAt: reg.checkedInAt,
        sports: (reg.selectedSports || []).map(slug => ({
          name: SPORTS_BY_SLUG[slug]?.name || slug,
          squad: reg.squads?.[slug] ?? null,
        })),
      },
    });
  } catch (error) {
    logger.error({ err: error.message, stack: error.stack }, 'check-in failed');
    res.status(500).json({ error: 'Check-in failed' });
  }
});

router.get('/stats', requireAdmin, async (_req, res) => {
  try {
    const [all, paid, verified, checkedIn, revenueAgg, perSport] = await Promise.all([
      Registration.countDocuments({}),
      Registration.countDocuments({ paymentStatus: 'paid' }),
      Registration.countDocuments({ emailVerified: true }),
      Registration.countDocuments({ checkedIn: true }),
      Registration.aggregate([
        { $group: { _id: null, collected: { $sum: '$amountPaid' }, billed: { $sum: '$totalFee' } } },
      ]),
      Registration.aggregate([
        { $unwind: '$selectedSports' },
        { $group: { _id: '$selectedSports', teams: { $sum: 1 } } },
      ]),
    ]);

    const counts = Object.fromEntries(perSport.map(s => [s._id, s.teams]));

    res.json({
      success: true,
      totals: {
        registrations: all,
        paid,
        unpaid: all - paid,
        verified,
        unverified: all - verified,
        checkedIn,
        revenueCollected: revenueAgg[0]?.collected || 0,
        revenueBilled: revenueAgg[0]?.billed || 0,
      },
      sports: SPORTS.map(s => ({
        slug: s.slug,
        name: s.name,
        teams: counts[s.slug] || 0,
        capacity: s.capacity,
        spotsLeft: Math.max(0, s.capacity - (counts[s.slug] || 0)),
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'Admin stats error');
    res.status(500).json({ error: 'Could not load stats' });
  }
});

/* ------------------------------------------------------------------ *
 * Matches and medals — what the control desk edits during the fest.
 *
 * These write the data behind the public results feed, so a mistake here
 * is visible to every visitor within one poll. Each field is validated
 * rather than merged in wholesale: the client is trusted for nothing but
 * the values the committee is supposed to set, which keeps derived fields
 * (sportName, finishedAt) under the model's control.
 * ------------------------------------------------------------------ */

const SPORT_SLUG_LIST = SPORTS.map(s => s.slug);

const applyMatchFields = (match, body) =>
  applyMatchInput(match, body, { sportSlugs: SPORT_SLUG_LIST });

router.get('/matches', requireAdmin, async (req, res) => {
  try {
    const filter = {};
    if (typeof req.query.sport === 'string' && SPORT_SLUG_LIST.includes(req.query.sport)) {
      filter.sport = req.query.sport;
    }
    if (typeof req.query.status === 'string' && STATUSES.includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const matches = await Match.find(filter).sort({ startsAt: -1 }).limit(300).lean();
    res.json({ matches: matches.map(toCard), sports: SPORTS.map(s => ({ slug: s.slug, name: s.name })) });
  } catch (error) {
    logger.error({ err: error }, 'Admin matches list error');
    res.status(500).json({ error: 'Could not load matches' });
  }
});

router.post('/matches', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!SPORT_SLUG_LIST.includes(b.sport)) return res.status(400).json({ error: 'Unknown sport' });
    if (!b.teamA?.name || !b.teamB?.name) {
      return res.status(400).json({ error: 'Both teams need a name' });
    }
    if (!b.startsAt) return res.status(400).json({ error: 'A start time is required' });

    const match = new Match({
      sport: b.sport,
      teamA: { name: String(b.teamA.name).trim().slice(0, 80) },
      teamB: { name: String(b.teamB.name).trim().slice(0, 80) },
      startsAt: new Date(b.startsAt),
    });

    const problem = applyMatchFields(match, b);
    if (problem) return res.status(400).json({ error: problem });

    await match.save();
    audit('match.create', { id: String(match._id), sport: match.sport, by: req.auth?.sub });
    res.status(201).json({ match: toCard(match) });
  } catch (error) {
    logger.error({ err: error }, 'Admin match create error');
    res.status(500).json({ error: 'Could not create the match' });
  }
});

router.patch('/matches/:id', requireAdmin, async (req, res) => {
  try {
    const match = await Match.findById(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const before = matchSnapshot(match);

    const problem = applyMatchFields(match, req.body);
    if (problem) return res.status(400).json({ error: problem });

    await match.save();
    audit('match.update', {
      id: String(match._id),
      sport: match.sport,
      before,
      after: matchSnapshot(match),
      by: req.auth?.sub,
    });
    res.json({ match: toCard(match) });
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ error: 'Match not found' });
    logger.error({ err: error }, 'Admin match update error');
    res.status(500).json({ error: 'Could not update the match' });
  }
});

router.delete('/matches/:id', requireAdmin, async (req, res) => {
  try {
    const match = await Match.findByIdAndDelete(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    // The whole fixture, because after this call there is nowhere else to
    // read it from. A row saying only that something was deleted cannot
    // answer the question anyone asks afterwards, which is what it said.
    audit('match.delete', {
      id: req.params.id,
      sport: match.sport,
      before: matchSnapshot(match),
      by: req.auth?.sub,
    });
    res.json({ ok: true });
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ error: 'Match not found' });
    logger.error({ err: error }, 'Admin match delete error');
    res.status(500).json({ error: 'Could not delete the match' });
  }
});

router.get('/medals', requireAdmin, async (_req, res) => {
  try {
    const medals = await Medal.find({}).lean();
    res.json({ medals });
  } catch (error) {
    logger.error({ err: error }, 'Admin medals list error');
    res.status(500).json({ error: 'Could not load medals' });
  }
});

/**
 * Upsert the medallists for one event.
 *
 * An upsert keyed on (sport, category) rather than a create: the unique index
 * on the model would reject a second record anyway, and editing a podium
 * after a protest is normal, not an error.
 */
router.put('/medals', requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    if (!SPORT_SLUG_LIST.includes(b.sport)) return res.status(400).json({ error: 'Unknown sport' });

    const category = CATEGORIES.includes(b.category) ? b.category : 'men';
    const podium = {
      gold: cleanText(b.gold, { max: 80 }) || '',
      silver: cleanText(b.silver, { max: 80 }) || '',
      bronze: cleanText(b.bronze, { max: 80 }) || '',
    };

    const medal = await Medal.findOne({ sport: b.sport, category });
    // Taken before the assignment below overwrites it. A medal is the most
    // disputed thing at a sports fest and the route's own comment says a
    // podium is re-cut after a protest as a matter of course, so recording
    // only where it landed and never where it came from answers none of the
    // questions a protest raises.
    const before = medal
      ? { gold: medal.gold, silver: medal.silver, bronze: medal.bronze }
      : null;
    if (medal) {
      Object.assign(medal, podium);
      await medal.save();
    } else {
      await Medal.create({ sport: b.sport, category, ...podium });
    }

    audit('medal.set', { sport: b.sport, category, before, after: podium, by: req.auth?.sub });
    res.json({ ok: true, sport: b.sport, category, ...podium });
  } catch (error) {
    logger.error({ err: error }, 'Admin medal set error');
    res.status(500).json({ error: 'Could not save the medals' });
  }
});

// Reading the trail is itself a privileged action, so it gets its own limit:
// without one, a single request with a big enough limit is an export of the
// whole collection from a free-tier cluster.
const auditLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Slow down.' },
});

/**
 * The change history, newest first.
 *
 * Filters match the compound indexes on the model, so a query narrows on the
 * index rather than loading every row and sorting it in memory -- the
 * difference between a page and a timeout on a shared cluster.
 */
router.get('/audit', auditLimiter, requireAdmin, async (req, res) => {
  try {
    const filter = {};
    if (req.query.action) filter.action = String(req.query.action);
    if (req.query.sport) filter.sport = String(req.query.sport);
    if (req.query.subjectId) filter.subjectId = String(req.query.subjectId);

    if (req.query.from || req.query.to) {
      filter.at = {};
      const from = new Date(String(req.query.from || ''));
      const to = new Date(String(req.query.to || ''));
      if (!Number.isNaN(from.getTime())) filter.at.$gte = from;
      if (!Number.isNaN(to.getTime())) filter.at.$lte = to;
      if (!Object.keys(filter.at).length) delete filter.at;
    }

    // Clamped server-side, the same way the registrations list is: a limit
    // the caller chooses is a limit an attacker chooses.
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);

    const [total, events] = await Promise.all([
      AuditEvent.countDocuments(filter),
      AuditEvent.find(filter).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ]);

    res.json({ page, limit, total, events, health: auditStats() });
  } catch (error) {
    logger.error({ err: error }, 'audit read failed');
    res.status(500).json({ error: 'Could not load the history' });
  }
});

module.exports = router;
