const crypto = require('crypto');
const axios = require('axios');
const Registration = require('../models/Registration');
const { generatePDF } = require('../services/pdfService');
const { sendConfirmationEmail } = require('../services/emailService');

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

async function deliverConfirmation(registration) {
  try {
    const pdfBuffer = Buffer.from(generatePDF(registration));
    registration.pdfGenerated = true;

    const { success } = await sendConfirmationEmail(registration, pdfBuffer);
    registration.emailSent = success;

    await registration.save();
    console.log(`Confirmation for ${registration.registrationId}: email ${success ? 'sent' : 'failed'}`);
  } catch (err) {
    console.error(`Confirmation for ${registration.registrationId} failed:`, err.message);
  }
}

async function handleRegister(req, res) {
  try {
    const b = req.body || {};
    const college = sanitize(b.college);
    const city = sanitize(b.city, 100);
    const leader = sanitize(b.leader, 100);
    const designation = sanitize(b.designation, 100);
    const phone = sanitize(b.phone, 20);
    const email = sanitize(b.email, 150);
    const selectedSports = Array.isArray(b.selectedSports) ? b.selectedSports.slice(0, 50) : null;
    const accommodation = sanitize(b.accommodation, 50);
    const captchaToken = b.captchaToken;

    if (!college || !city || !leader || !phone || !email || !selectedSports || selectedSports.length === 0) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Invalid email' });
    }
    if (!PHONE_RE.test(phone)) {
      return res.status(400).json({ error: 'Invalid phone number' });
    }
    if (typeof b.totalFee !== 'undefined' && (typeof b.totalFee !== 'number' || b.totalFee < 0 || b.totalFee > 10_000_000)) {
      return res.status(400).json({ error: 'Invalid fee' });
    }

    const captchaOk = await verifyCaptcha(captchaToken, req.ip);
    if (!captchaOk) {
      return res.status(400).json({ error: 'Captcha verification failed' });
    }

    const registration = await saveWithUniqueId({
      college,
      city,
      leader,
      designation,
      phone,
      email,
      selectedSports,
      squads: b.squads,
      accommodation,
      totalFee: b.totalFee,
      discount: b.discount,
    });
    const registrationId = registration.registrationId;

    res.json({
      success: true,
      registrationId,
      message: `Registration successful! ID: ${registrationId}`,
      emailSent: 'pending',
      registration,
    });

    deliverConfirmation(registration);
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed' });
  }
}

module.exports = handleRegister;
