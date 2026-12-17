const express = require('express');
const rateLimit = require('express-rate-limit');
const Registration = require('../models/Registration');
const { requireTeam } = require('../middleware/auth');
const { signTeamToken, createVerifyToken } = require('../services/tokens');
const { sendVerificationEmail } = require('../services/emailService');
const { passQrDataUrl } = require('../services/qrService');
const { SPORTS_BY_SLUG } = require('../config/event');
const { logger } = require('../services/logger');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
});

function publicView(reg) {
  return {
    registrationId: reg.registrationId,
    college: reg.college,
    city: reg.city,
    leader: reg.leader,
    designation: reg.designation,
    email: reg.email,
    phone: reg.phone,
    accommodation: reg.accommodation,
    totalFee: reg.totalFee,
    discount: reg.discount,
    amountPaid: reg.amountPaid,
    paymentStatus: reg.paymentStatus,
    emailVerified: reg.emailVerified,
    checkedIn: reg.checkedIn,
    createdAt: reg.createdAt,
    sports: (reg.selectedSports || []).map(slug => ({
      slug,
      name: SPORTS_BY_SLUG[slug]?.name || slug,
      fee: SPORTS_BY_SLUG[slug]?.fee ?? null,
      squad: reg.squads?.[slug] ?? null,
    })),
  };
}

// Credentials are the registration ID plus the email it was registered with.
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const registrationId = String(req.body?.registrationId || '').trim().toUpperCase();
    const email = String(req.body?.email || '').trim().toLowerCase();

    if (!registrationId || !email) {
      return res.status(400).json({ error: 'Registration ID and email are required' });
    }

    const reg = await Registration.findOne({ registrationId, email });
    if (!reg) {
      return res.status(401).json({ error: 'No registration matches that ID and email.' });
    }

    res.json({
      success: true,
      token: signTeamToken(reg),
      team: publicView(reg),
      qr: await passQrDataUrl(reg.registrationId),
    });
  } catch (error) {
    logger.error({ err: error }, 'Team login error');
    res.status(500).json({ error: 'Login failed' });
  }
});

router.get('/me', requireTeam, async (req, res) => {
  try {
    const reg = await Registration.findOne({ registrationId: req.auth.sub });
    if (!reg) return res.status(404).json({ error: 'Registration not found' });
    res.json({ success: true, team: publicView(reg), qr: await passQrDataUrl(reg.registrationId) });
  } catch (error) {
    logger.error({ err: error }, 'Team fetch error');
    res.status(500).json({ error: 'Could not load registration' });
  }
});

router.post('/resend-verification', loginLimiter, requireTeam, async (req, res) => {
  try {
    const reg = await Registration.findOne({ registrationId: req.auth.sub })
      .select('+verifyTokenHash +verifyTokenExpires');
    if (!reg) return res.status(404).json({ error: 'Registration not found' });
    if (reg.emailVerified) return res.json({ success: true, alreadyVerified: true });

    const verify = createVerifyToken();
    reg.verifyTokenHash = verify.hash;
    reg.verifyTokenExpires = verify.expires;
    await reg.save();

    const base = (process.env.PUBLIC_SITE_URL || 'http://localhost:5173').replace(/\/$/, '');
    const { success } = await sendVerificationEmail(reg, `${base}/verify/${verify.token}`);

    res.json({ success, message: success ? 'Verification email sent.' : 'Could not send the email right now.' });
  } catch (error) {
    logger.error({ err: error }, 'Resend verification error');
    res.status(500).json({ error: 'Could not resend verification' });
  }
});

module.exports = router;
