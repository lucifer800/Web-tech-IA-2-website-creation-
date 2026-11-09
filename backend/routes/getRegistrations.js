const Registration = require('../models/Registration');

async function getRegistrations(req, res) {
  try {
    const registrations = await Registration.find()
      .sort({ createdAt: -1 })
      .select('registrationId college leader email selectedSports totalFee createdAt');

    res.json({
      success: true,
      count: registrations.length,
      registrations,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}

module.exports = getRegistrations;
