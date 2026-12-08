const crypto = require('crypto');
const Registration = require('../models/Registration');
const { generatePDF } = require('../services/pdfService');
const { sendConfirmationEmail } = require('../services/emailService');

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

async function handleRegister(req, res) {
  try {
    const { college, city, leader, designation, phone, email, selectedSports, squads, accommodation, totalFee, discount } = req.body;

    if (!college || !city || !leader || !phone || !email || !selectedSports || selectedSports.length === 0) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const registration = await saveWithUniqueId({
      college,
      city,
      leader,
      designation,
      phone,
      email,
      selectedSports,
      squads,
      accommodation,
      totalFee,
      discount,
    });
    const registrationId = registration.registrationId;

    let pdfBuffer = null;
    try {
      pdfBuffer = Buffer.from(generatePDF(registration));
    } catch (pdfError) {
      console.log('PDF generation failed:', pdfError.message);
    }

    let emailSent = false;
    if (pdfBuffer) {
      const emailResult = await sendConfirmationEmail(registration, pdfBuffer);
      emailSent = emailResult.success;

      if (emailSent) {
        registration.emailSent = true;
        registration.pdfGenerated = true;
        await registration.save();
      }
    }

    res.json({
      success: true,
      registrationId,
      message: `Registration successful! ID: ${registrationId}`,
      emailSent,
      registration,
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: error.message });
  }
}

module.exports = handleRegister;
