const Registration = require('../models/Registration');
const { hashToken } = require('../services/tokens');
const { logger } = require('../services/logger');

async function verifyEmail(req, res) {
  try {
    const raw = String(req.params.token || '');
    if (!/^[a-f0-9]{64}$/.test(raw)) {
      return res.status(400).json({ error: 'Malformed verification link', code: 'BAD_TOKEN' });
    }

    const registration = await Registration.findOne({ verifyTokenHash: hashToken(raw) })
      .select('+verifyTokenHash +verifyTokenExpires');

    if (!registration) {
      return res.status(404).json({ error: 'This verification link is not valid.', code: 'BAD_TOKEN' });
    }

    if (registration.emailVerified) {
      return res.json({ success: true, alreadyVerified: true, registrationId: registration.registrationId });
    }

    if (registration.verifyTokenExpires && registration.verifyTokenExpires < new Date()) {
      return res.status(410).json({
        error: 'This verification link has expired. Request a new one from the team login.',
        code: 'EXPIRED',
      });
    }

    registration.emailVerified = true;
    registration.verifiedAt = new Date();
    registration.verifyTokenHash = undefined;
    registration.verifyTokenExpires = undefined;
    await registration.save();

    res.json({
      success: true,
      registrationId: registration.registrationId,
      college: registration.college,
      leader: registration.leader,
    });
  } catch (error) {
    logger.error({ err: error }, 'Verify error');
    res.status(500).json({ error: 'Verification failed' });
  }
}

module.exports = verifyEmail;
