const mongoose = require('mongoose');
const { SPORTS, SPORTS_BY_SLUG } = require('../config/event');
const { CATEGORIES } = require('../services/results');

const SPORT_SLUGS = SPORTS.map(s => s.slug);

/**
 * The three medallists for one event (a sport and category pair).
 *
 * Medals are recorded rather than inferred from match results. Each sport
 * settles third place differently — some play a bronze match, some award it
 * to both beaten semi-finalists, athletics has no bracket at all — so a rule
 * guessed in code would be wrong somewhere, and wrong on the leaderboard that
 * decides the overall champion.
 *
 * Any of the three may be blank while an event is still being decided.
 */
const medalSchema = new mongoose.Schema({
  sport: { type: String, required: true, enum: SPORT_SLUGS },
  sportName: { type: String },
  category: { type: String, enum: CATEGORIES, default: 'men' },

  gold: { type: String, trim: true, default: '' },
  silver: { type: String, trim: true, default: '' },
  bronze: { type: String, trim: true, default: '' },

  decidedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// One medal record per event. Without this, editing a result twice would
// create a second record and quietly double that university's medal count on
// the leaderboard.
medalSchema.index({ sport: 1, category: 1 }, { unique: true });

medalSchema.pre('validate', function setDerived() {
  this.sportName = SPORTS_BY_SLUG[this.sport]?.name || this.sport;
  this.updatedAt = new Date();
});

module.exports = mongoose.model('Medal', medalSchema);
