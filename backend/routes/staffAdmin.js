const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');

const Secretary = require('../models/Secretary');
const { SPORTS } = require('../config/event');
const { requireAdmin } = require('../middleware/auth');
const { logger, audit } = require('../services/logger');

const router = express.Router();
const SPORT_SLUGS = SPORTS.map(s => s.slug);

// Deliberately loose: this catches a typo or a phone number pasted into the
// wrong box, not every address RFC 5322 forbids. The committee is the one
// who writes to it, so a false "looks fine" costs a bounced email, while a
// false "looks wrong" would lock out a real address.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX = 120;
const BAD_EMAIL = "That email address doesn't look right";

const NO_SUCH_SECRETARY = 'No such secretary';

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

/**
 * An address as it will be stored, or null if it would be stored wrong.
 *
 * Over-long addresses are refused rather than cut to length: the cut-down
 * string could still match the pattern and be saved as somebody else's
 * address, which is worse than asking the organiser to check it.
 */
function cleanEmail(value) {
  const email = String(value).trim().toLowerCase();
  if (!email) return '';
  if (email.length > EMAIL_MAX || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

/**
 * Only an id this database could have issued gets as far as a query.
 *
 * Anything else makes Mongoose throw a CastError, which used to surface as
 * a 500 -- an alarm in the logs for what is really a stale link. The strict
 * form is used: it accepts exactly a 24-character hex string, which is the
 * only shape of id this API ever hands out.
 */
const isSecretaryId = id => mongoose.isObjectIdOrHexString(id);

const FIELD_LABELS = {
  username: 'username',
  name: 'name',
  designation: 'designation',
  phone: 'phone number',
  email: 'email address',
  sports: 'sport list',
};

/**
 * A sentence for the organiser out of a Mongoose ValidationError.
 *
 * Never error.message: Mongoose quotes the offending value in it, and the
 * value is somebody's name or email. Only the field is named.
 */
function validationMessage(error) {
  const path = Object.keys(error.errors || {})[0] || '';
  const label = FIELD_LABELS[path.split('.')[0]];
  if (!label) return 'Some of those details are not valid';
  const kind = error.errors[path]?.kind;
  if (kind === 'maxlength') return `That ${label} is too long`;
  if (kind === 'required') return `The ${label} is missing`;
  return `That ${label} is not valid`;
}

const isValidationError = error => error instanceof mongoose.Error.ValidationError;

// The race between findOne and create: two organisers, or one double-click,
// creating the same username. The unique index is what actually decides it.
const isDuplicateKey = error => error?.code === 11000;

// Field names only. The error itself carries the rejected values, and the
// rejected values are personal data.
const rejectedFields = error => Object.keys(error.errors || {});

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

    const email = cleanEmail(req.body?.email || '');
    if (email === null) return res.status(400).json({ error: BAD_EMAIL });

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
      email,
      sports,
      mustChangePassword: true,
      passwordChangedAt: new Date(),
    });

    // The password is never logged: it goes in the response body once, for
    // the admin to hand over, and only its hash is kept.
    audit('secretary.create', { by: req.auth.sub, username, sports });
    res.status(201).json({ secretary: secretary.toSelf(), temporaryPassword: password });
  } catch (error) {
    if (isDuplicateKey(error)) {
      return res.status(409).json({ error: 'That username is taken' });
    }
    if (isValidationError(error)) {
      logger.warn({ fields: rejectedFields(error) }, 'secretary create rejected');
      return res.status(400).json({ error: validationMessage(error) });
    }
    logger.error({ err: error }, 'secretary create failed');
    res.status(500).json({ error: 'Could not create that account' });
  }
});

router.patch('/secretaries/:id', requireAdmin, async (req, res) => {
  try {
    if (!isSecretaryId(req.params.id)) {
      return res.status(404).json({ error: NO_SUCH_SECRETARY });
    }
    const secretary = await Secretary.findById(req.params.id);
    if (!secretary) return res.status(404).json({ error: NO_SUCH_SECRETARY });

    // Everything is checked before anything is written to the document, so
    // a refused request leaves it exactly as it was read.
    if (typeof req.body?.name === 'string' && !req.body.name.trim()) {
      return res.status(400).json({ error: 'A name is required' });
    }

    let email;
    if (typeof req.body?.email === 'string') {
      email = cleanEmail(req.body.email);
      if (email === null) return res.status(400).json({ error: BAD_EMAIL });
    }

    const sports = cleanSports(req.body?.sports);
    if (sports === null) return res.status(400).json({ error: 'Unknown sport in the list' });

    const before = { sports: [...secretary.sports], active: secretary.active };

    for (const [field, max] of [['name', 80], ['designation', 60], ['phone', 20]]) {
      if (typeof req.body?.[field] === 'string') {
        secretary[field] = req.body[field].trim().slice(0, max);
      }
    }
    if (typeof email === 'string') secretary.email = email;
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
    if (isValidationError(error)) {
      logger.warn({ fields: rejectedFields(error) }, 'secretary update rejected');
      return res.status(400).json({ error: validationMessage(error) });
    }
    logger.error({ err: error }, 'secretary update failed');
    res.status(500).json({ error: 'Could not save that account' });
  }
});

router.post('/secretaries/:id/password', requireAdmin, async (req, res) => {
  try {
    if (!isSecretaryId(req.params.id)) {
      return res.status(404).json({ error: NO_SUCH_SECRETARY });
    }
    const secretary = await Secretary.findById(req.params.id);
    if (!secretary) return res.status(404).json({ error: NO_SUCH_SECRETARY });

    const password = temporaryPassword();
    secretary.passwordHash = await Secretary.hashPassword(password);
    secretary.passwordChangedAt = new Date();
    secretary.mustChangePassword = true;
    // Only the three password fields are checked: a sport since dropped from
    // the list must not block the reset that locks out a leaked password.
    await secretary.save({ validateModifiedOnly: true });

    audit('secretary.password.reset', { by: req.auth.sub, username: secretary.username });
    res.json({ temporaryPassword: password });
  } catch (error) {
    if (isValidationError(error)) {
      logger.warn({ fields: rejectedFields(error) }, 'secretary password reset rejected');
      return res.status(400).json({ error: validationMessage(error) });
    }
    logger.error({ err: error }, 'secretary password reset failed');
    res.status(500).json({ error: 'Could not reset that password' });
  }
});

module.exports = router;
