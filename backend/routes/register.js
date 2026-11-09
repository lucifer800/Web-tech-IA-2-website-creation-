const Registration = require('../models/Registration');
const { generatePDF } = require('../services/pdfService');
const { sendConfirmationEmail } = require('../services/emailService');

async function handleRegister(req, res) {
  try {
    const { college, city, leader, designation, phone, email, selectedSports, squads, accommodation, totalFee, discount } = req.body;

    if (!college || !city || !leader || !phone || !email || !selectedSports || selectedSports.length === 0) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const registrationId = 'EC27-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 5).toUpperCase();

    const registration = new Registration({
      registrationId,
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

    await registration.save();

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
