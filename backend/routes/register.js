const crypto = require('crypto');
const axios = require('axios');
const Registration = require('../models/Registration');
const { generatePDF } = require('../services/pdfService');
const { passQrDataUrl } = require('../services/qrService');
const { sendConfirmationEmail } = require('../services/emailService');
const { createVerifyToken } = require('../services/tokens');
const { SPORTS_BY_SLUG, computeFee, isRegistrationOpen, DEADLINE } = require('../config/event');
const { logger } = require('../services/logger');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+\d][\d\s-]{7,19}$/;

function generateUniqueId() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `EC27-${ts}-${rand}`;
}

async function saveWithUniqueId(baseData, maxRetries = 5) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const registrationId = generateUniqueId();
      const registration = new Registration({ ...baseData, registrationId });
      await registration.save();
      return registration;
    } catch (err) {
      if (err.code === 11000 && i < maxRetries - 1) continue;
      throw err;
    }
  }
}

async function verifyCaptcha(token, remoteip) {
  if (!process.env.HCAPTCHA_SECRET) return true;
  if (!token) return false;
  try {
    const params = new URLSearchParams({
      secret: process.env.HCAPTCHA_SECRET,
      response: token,
      ...(remoteip ? { remoteip } : {}),
    });
    const { data } = await axios.post('https://api.hcaptcha.com/siteverify', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 5000,
    });
    return !!data.success;
  } catch {
    return false;
  }
}

function sanitize(s, max = 200) {
  return typeof s === 'string' ? s.trim().slice(0, max) : s;
}

function normalizePhone(phone) {
  return String(phone || '').replace(/[\s-]/g, '');
}

// Reject a sport whose team count already reached its cap.
async function findFullSports(slugs) {
  const full = [];
  for (const slug of slugs) {
    const sport = SPORTS_BY_SLUG[slug];
    if (!sport) continue;
    const taken = await Registration.countDocuments({
      selectedSports: slug,
      paymentStatus: { $ne: 'refunded' },
    });
    if (taken >= sport.capacity) full.push(sport.name);
  }
  return full;
}

async function deliverConfirmation(registration, verifyUrl) {
  try {
    // The gate pass goes on page 2 of the same PDF.
    const { dataUrl } = await passQrDataUrl(registration.registrationId);
    const pdfBuffer = Buffer.from(generatePDF(registration, dataUrl));
    registration.pdfGenerated = true;

    const { success } = await sendConfirmationEmail(registration, pdfBuffer, verifyUrl);
    registration.emailSent = success;

    await registration.save();
    logger.info(`Confirmation for ${registration.registrationId}: email ${success ? 'sent' : 'failed'}`);
  } catch (err) {
    logger.error({ err: err.message }, `Confirmation for ${registration.registrationId} failed`);
  }
}

async function handleRegister(req, res) {
  try {
    if (!isRegistrationOpen()) {
      return res.status(403).json({
        error: `Registration closed on ${DEADLINE.toLocaleDateString('en-IN', { dateStyle: 'long' })}.`,
        code: 'REGISTRATION_CLOSED',
      });
    }

    const b = req.body || {};
    const college = sanitize(b.college);
    const city = sanitize(b.city, 100);
    const leader = sanitize(b.leader, 100);
    const designation = sanitize(b.designation, 100);
    const phone = sanitize(b.phone, 20);
    const email = sanitize(b.email, 150);
    const rawSports = Array.isArray(b.selectedSports) ? b.selectedSports.slice(0, 50) : null;
    const accommodation = Math.max(0, Math.min(500, Number(b.accommodation) || 0));
    const captchaToken = b.captchaToken;

    if (!college || !city || !leader || !phone || !email || !rawSports || rawSports.length === 0) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Invalid email' });
    }
    if (!PHONE_RE.test(phone)) {
      return res.status(400).json({ error: 'Invalid phone number' });
    }

    // Only known sport slugs are accepted; unknown entries are a bad request.
    const uniqueRequested = new Set(rawSports);
    const selectedSports = [...uniqueRequested].filter(s => SPORTS_BY_SLUG[s]);
    if (selectedSports.length !== uniqueRequested.size) {
      return res.status(400).json({ error: 'Unknown sport in selection' });
    }

    const captchaOk = await verifyCaptcha(captchaToken, req.ip);
    if (!captchaOk) {
      return res.status(400).json({ error: 'Captcha verification failed' });
    }

    const normalizedEmail = email.toLowerCase();
    const existing = await Registration.findOne({
      $or: [{ email: normalizedEmail }, { phone }, { phone: normalizePhone(phone) }],
    }).select('registrationId email phone');

    if (existing) {
      const field = existing.email === normalizedEmail ? 'email address' : 'phone number';
      return res.status(409).json({
        error: `This ${field} is already registered (ID ${existing.registrationId}). Use the team login to view your entry.`,
        code: 'DUPLICATE',
        registrationId: existing.registrationId,
      });
    }

    const fullSports = await findFullSports(selectedSports);
    if (fullSports.length) {
      return res.status(403).json({
        error: `These sports are full: ${fullSports.join(', ')}. Please deselect them and try again.`,
        code: 'SPORT_FULL',
        fullSports,
      });
    }

    // Server-side fee is authoritative; any client-supplied total is ignored.
    const fee = computeFee(selectedSports, accommodation);

    const squads = {};
    for (const slug of selectedSports) {
      const max = SPORTS_BY_SLUG[slug].squad;
      const asked = Number(b.squads?.[slug]);
      squads[slug] = Number.isFinite(asked) ? Math.max(1, Math.min(max, Math.round(asked))) : max;
    }

    const verify = createVerifyToken();

    const registration = await saveWithUniqueId({
      college,
      city,
      leader,
      designation,
      phone,
      email: normalizedEmail,
      selectedSports,
      squads,
      accommodation,
      totalFee: fee.totalFee,
      discount: fee.discount,
      paymentStatus: 'unpaid',
      emailVerified: false,
      verifyTokenHash: verify.hash,
      verifyTokenExpires: verify.expires,
    });

    const base = process.env.PUBLIC_SITE_URL || 'http://localhost:5173';
    const verifyUrl = `${base.replace(/\/$/, '')}/verify/${verify.token}`;

    res.json({
      success: true,
      registrationId: registration.registrationId,
      message: `Registration successful! ID: ${registration.registrationId}`,
      emailSent: 'pending',
      fee,
      registration: {
        registrationId: registration.registrationId,
        college: registration.college,
        leader: registration.leader,
        email: registration.email,
        selectedSports: registration.selectedSports,
        totalFee: registration.totalFee,
        paymentStatus: registration.paymentStatus,
        emailVerified: registration.emailVerified,
      },
    });

    deliverConfirmation(registration, verifyUrl);
  } catch (error) {
    logger.error({ err: error }, 'Registration error');
    res.status(500).json({ error: 'Registration failed' });
  }
}

module.exports = handleRegister;
