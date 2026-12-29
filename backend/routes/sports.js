const express = require('express');

const Match = require('../models/Match');
const Medal = require('../models/Medal');
const Secretary = require('../models/Secretary');
const SportProfile = require('../models/SportProfile');
const { SPORTS } = require('../config/event');
const { sportPageFrom } = require('../services/sports');
const { formFor } = require('../services/scoring');
const { logger } = require('../services/logger');

const router = express.Router();
const SPORT_SLUGS = SPORTS.map(s => s.slug);

/** The card list: every sport, with just enough to render the rail. */
router.get('/', async (_req, res) => {
  try {
    const profiles = await SportProfile.find({}, 'sport tagline venue published');
    const byslug = new Map(profiles.map(p => [p.sport, p]));
    res.json({
      sports: SPORTS.map(s => ({
        slug: s.slug,
        name: s.name,
        fee: s.fee,
        squad: s.squad,
        capacity: s.capacity,
        tagline: byslug.get(s.slug)?.tagline || '',
        venue: byslug.get(s.slug)?.venue || '',
        published: Boolean(byslug.get(s.slug)?.published),
      })),
    });
  } catch (error) {
    logger.error({ err: error }, 'sport list failed');
    res.status(500).json({ error: 'Could not load the sports' });
  }
});

/**
 * Everything one sport page needs, in a single request.
 *
 * One round trip rather than four, because the page renders all four tabs
 * from the same data and the backend sleeps on a free tier — four cold
 * requests would mean four waits.
 */
router.get('/:sport', async (req, res) => {
  try {
    const { sport } = req.params;
    if (!SPORT_SLUGS.includes(sport)) {
      return res.status(404).json({ error: 'Unknown sport' });
    }

    const [profile, secretaries, matches, medals] = await Promise.all([
      SportProfile.findOne({ sport }),
      // Only secretaries who are still active appear publicly: a suspended
      // account's phone number should stop being advertised at once.
      Secretary.find({ sports: sport, active: true }).sort({ name: 1 }),
      Match.find({ sport }).sort({ startsAt: 1 }).limit(300),
      Medal.find({ sport }),
    ]);

    const page = sportPageFrom({ sport, profile, secretaries, matches, medals });
    if (!page) return res.status(404).json({ error: 'Unknown sport' });

    res.json({ sport: page });
  } catch (error) {
    logger.error({ err: error, sport: req.params.sport }, 'sport page failed');
    res.status(500).json({ error: 'Could not load that sport' });
  }
});

/**
 * The score sheet for one sport: the fields a secretary fills in, with their
 * labels, bounds and help text. Public because it is only labels -- the
 * arithmetic that turns these into a score stays on the server -- and because
 * the match centre uses the same labels to print a scoreline's detail back.
 */
router.get('/:sport/scoring', (req, res) => {
  const form = formFor(req.params.sport);
  if (!form) return res.status(404).json({ error: 'Unknown sport' });
  res.json({ form });
});

module.exports = router;
