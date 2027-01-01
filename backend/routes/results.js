const express = require('express');
const Match = require('../models/Match');
const Medal = require('../models/Medal');
const { feedFrom, bracketFrom, scheduleFrom, CATEGORIES } = require('../services/results');
const { logger } = require('../services/logger');
const { SPORTS } = require('../config/event');

const router = express.Router();

const SPORT_SLUGS = new Set(SPORTS.map(s => s.slug));

/**
 * How far back the feed looks for finished results. The tournament's match
 * list grows all week; without a window the feed would fetch every match ever
 * played on each poll, for the sake of showing the last six.
 */
const FEED_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * The most fixtures the public schedule will return. One edition of the fest
 * is a few hundred at most; this is headroom, not a target.
 */
const SCHEDULE_LIMIT = 1000;

/**
 * The payload every visitor polls while the fest is on.
 *
 * Two things keep it affordable on a free backend tier: the query asks only
 * for matches that can actually appear, and the response carries a short
 * cache header so repeat polls from the same browser cost nothing.
 */
router.get('/feed', async (_req, res) => {
  try {
    const since = new Date(Date.now() - FEED_WINDOW_MS);

    const [matches, medals] = await Promise.all([
      Match.find({
        status: { $ne: 'cancelled' },
        $or: [{ status: { $in: ['live', 'scheduled'] } }, { finishedAt: { $gte: since } }],
      })
        .sort({ startsAt: 1 })
        .limit(400)
        .lean(),
      Medal.find({}).lean(),
    ]);

    // Clients poll on a timer; a few seconds of staleness is invisible to a
    // reader and removes most of the repeat load.
    res.set('Cache-Control', 'public, max-age=15');
    res.json(feedFrom({ matches, medals }));
  } catch (error) {
    logger.error({ err: error }, 'Results feed error');
    res.status(500).json({ error: 'Could not load results' });
  }
});

/**
 * The full fixture list for the home page's schedule grid.
 *
 * Kept apart from /feed deliberately. The feed is polled every few seconds by
 * everyone watching a live match and is trimmed to suit that; this is read
 * once when somebody opens the home page and has to carry the whole week,
 * finished fixtures included. Two shapes, two cache lifetimes, one query each.
 */
router.get('/schedule', async (_req, res) => {
  try {
    // A bound rather than a page: fourteen sports across five days will not
    // approach this, and an unbounded find() on a free tier is how a slow
    // afternoon becomes an outage. The sort is ascending, so if the cap were
    // ever reached it is the LATEST fixtures that vanish -- the ones people
    // are looking for. Silently returning a short week is the one failure
    // here nobody would notice, so it is logged rather than swallowed.
    const matches = await Match.find({ status: { $ne: 'cancelled' } })
      .sort({ startsAt: 1 })
      .limit(SCHEDULE_LIMIT)
      .lean();

    if (matches.length === SCHEDULE_LIMIT) {
      logger.warn(
        { limit: SCHEDULE_LIMIT },
        'Schedule hit its fixture cap; the latest fixtures are being cut from the public grid'
      );
    }

    // A minute, not fifteen seconds: a schedule changes when an organiser
    // edits it, not when a point is scored.
    res.set('Cache-Control', 'public, max-age=60');
    res.json(scheduleFrom({ matches }));
  } catch (error) {
    logger.error({ err: error }, 'Schedule error');
    res.status(500).json({ error: 'Could not load the schedule' });
  }
});

/**
 * One sport's knockout tree. Kept out of the polled feed because it is large,
 * per-sport, and changes far less often than a score.
 */
router.get('/brackets', async (req, res) => {
  try {
    const sport = String(req.query.sport || '');
    const category = String(req.query.category || 'men');

    if (!SPORT_SLUGS.has(sport)) {
      return res.status(400).json({ error: 'Unknown sport' });
    }
    if (!CATEGORIES.includes(category)) {
      return res.status(400).json({ error: 'Unknown category' });
    }

    const matches = await Match.find({ sport, category, status: { $ne: 'cancelled' } })
      .sort({ startsAt: 1 })
      .limit(200)
      .lean();

    res.set('Cache-Control', 'public, max-age=60');
    res.json({ sport, category, rounds: bracketFrom(matches) });
  } catch (error) {
    logger.error({ err: error }, 'Brackets error');
    res.status(500).json({ error: 'Could not load the bracket' });
  }
});

module.exports = router;
