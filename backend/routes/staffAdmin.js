const express = require('express');
const crypto = require('crypto');

const Secretary = require('../models/Secretary');
const { SPORTS } = require('../config/event');
const { requireAdmin } = require('../middleware/auth');
const { logger, audit } = require('../services/logger');

const router = express.Router();
const SPORT_SLUGS = SPORTS.map(s => s.slug);

/**
 * A readable starting password.
 *
 * Generated here rather than chosen by the admin, so that no one types
 * "cricket123" for fourteen accounts, and shown exactly once — the hash is
 * all that is stored. The account is flagged mustChangePassword, so it is a
 * handover credential rather than the secretary's real one.
 */
function temporaryPassword() {
  return crypto.randomBytes(9).toString('base64url');
}

function cleanSports(value) {
  if (typeof value === 'undefined') return undefined;
  if (!Array.isArray(value)) return null;
  const slugs = [...new Set(value.map(v => String(v)))];
  if (slugs.some(s => !SPORT_SLUGS.includes(s))) return null;
  return slugs;
}

router.get('/secretaries', requireAdmin, async (_req, res) => {
  try {
    const secretaries = await Secretary.find().sort({ name: 1 });
    res.json({
      secretaries: secretaries.map(s => ({
        ...s.toSelf(),
        active: s.active,
        lastLoginAt: s.lastLoginAt,
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'secretary list failed');
    res.status(500).json({ error: 'Could not load secretaries' });
  }
});

router.post('/secretaries', requireAdmin, async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      return res.status(400).json({ error: 'Username: 3-32 characters, letters, digits, . _ -' });
    }
    if (!name) return res.status(400).json({ error: 'A name is required' });

    const sports = cleanSports(req.body?.sports ?? []);
    if (sports === null) return res.status(400).json({ error: 'Unknown sport in the list' });

    if (await Secretary.findOne({ username })) {
      return res.status(409).json({ error: 'That username is taken' });
    }

    const password = temporaryPassword();
    const secretary = await Secretary.create({
      username,
      name,
      passwordHash: await Secretary.hashPassword(password),
      designation: String(req.body?.designation || 'Sports Secretary').trim().slice(0, 60),
      phone: String(req.body?.phone || '').trim().slice(0, 20),
      email: String(req.body?.email || '').trim().toLowerCase().slice(0, 120),
      sports,
      mustChangePassword: true,
      passwordChangedAt: new Date(),
    });

    // The password is never logged: it goes in the response body once, for
    // the admin to hand over, and only its hash is kept.
    audit('secretary.create', { by: req.auth.sub, username, sports });
    res.status(201).json({ secretary: secretary.toSelf(), temporaryPassword: password });
  } catch (error) {
    logger.error({ err: error }, 'secretary create failed');
    res.status(500).json({ error: 'Could not create that account' });
  }
});

router.patch('/secretaries/:id', requireAdmin, async (req, res) => {
  try {
    const secretary = await Secretary.findById(req.params.id);
    if (!secretary) return res.status(404).json({ error: 'No such secretary' });

    const before = { sports: [...secretary.sports], active: secretary.active };

    for (const [field, max] of [['name', 80], ['designation', 60], ['phone', 20]]) {
      if (typeof req.body?.[field] === 'string') {
        secretary[field] = req.body[field].trim().slice(0, max);
      }
    }
    if (typeof req.body?.email === 'string') {
      secretary.email = req.body.email.trim().toLowerCase().slice(0, 120);
    }

    const sports = cleanSports(req.body?.sports);
    if (sports === null) return res.status(400).json({ error: 'Unknown sport in the list' });
    if (sports) secretary.sports = sports;

    if (typeof req.body?.active === 'boolean') secretary.active = req.body.active;

    await secretary.save();
    audit('secretary.update', {
      by: req.auth.sub,
      username: secretary.username,
      before,
      after: { sports: secretary.sports, active: secretary.active },
    });
    res.json({ secretary: { ...secretary.toSelf(), active: secretary.active } });
  } catch (error) {
    logger.error({ err: error }, 'secretary update failed');
    res.status(500).json({ error: 'Could not save that account' });
  }
});

router.post('/secretaries/:id/password', requireAdmin, async (req, res) => {
  try {
    const secretary = await Secretary.findById(req.params.id);
    if (!secretary) return res.status(404).json({ error: 'No such secretary' });

    const password = temporaryPassword();
    secretary.passwordHash = await Secretary.hashPassword(password);
    secretary.passwordChangedAt = new Date();
    secretary.mustChangePassword = true;
    await secretary.save();

    audit('secretary.password.reset', { by: req.auth.sub, username: secretary.username });
    res.json({ temporaryPassword: password });
  } catch (error) {
    logger.error({ err: error }, 'secretary password reset failed');
    res.status(500).json({ error: 'Could not reset that password' });
  }
});

module.exports = router;
