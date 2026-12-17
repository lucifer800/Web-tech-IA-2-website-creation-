const Registration = require('../models/Registration');
const { SPORTS, DEADLINE, isRegistrationOpen, ACCOMMODATION_FEE } = require('../config/event');
const { logger } = require('../services/logger');

// Public: lets the registration form show live availability and the deadline.
async function meta(_req, res) {
  try {
    const perSport = await Registration.aggregate([
      { $match: { paymentStatus: { $ne: 'refunded' } } },
      { $unwind: '$selectedSports' },
      { $group: { _id: '$selectedSports', teams: { $sum: 1 } } },
    ]);

    const counts = Object.fromEntries(perSport.map(s => [s._id, s.teams]));

    res.json({
      success: true,
      registrationOpen: isRegistrationOpen(),
      deadline: DEADLINE.toISOString(),
      accommodationFee: ACCOMMODATION_FEE,
      sports: SPORTS.map(s => {
        const teams = counts[s.slug] || 0;
        return {
          slug: s.slug,
          name: s.name,
          fee: s.fee,
          squad: s.squad,
          capacity: s.capacity,
          teams,
          spotsLeft: Math.max(0, s.capacity - teams),
          full: teams >= s.capacity,
        };
      }),
    });
  } catch (error) {
    logger.error({ err: error }, 'Meta error');
    res.status(500).json({ error: 'Could not load event info' });
  }
}

module.exports = meta;
