const mongoose = require('mongoose');
const { SPORTS, SPORTS_BY_SLUG } = require('../config/event');

const SPORT_SLUGS = SPORTS.map(s => s.slug);

/**
 * One entry on a sport's fee table.
 *
 * A list rather than fixed singles/doubles/team columns, because the 14
 * events do not share a shape: badminton has singles, doubles and mixed
 * doubles, cricket has only a squad fee, athletics charges per event. Fixed
 * columns would leave most sports with blanks and still not fit the ones
 * that need a fourth line.
 *
 * These are DISPLAY figures. What a college is actually invoiced comes from
 * config/event.js via computeFee, which is unit tested; a fee typed into an
 * admin form must not be able to change an invoice total.
 */
const feeLineSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 40 },
    amount: { type: Number, required: true, min: 0, max: 1000000 },
    note: { type: String, trim: true, default: '', maxlength: 80 },
  },
  { _id: false }
);

const sportProfileSchema = new mongoose.Schema({
  sport: { type: String, required: true, unique: true, enum: SPORT_SLUGS },
  sportName: { type: String },

  tagline: { type: String, trim: true, default: '', maxlength: 140 },
  about: { type: String, trim: true, default: '', maxlength: 1200 },

  format: { type: String, trim: true, default: '', maxlength: 300 },
  rules: { type: [{ type: String, trim: true, maxlength: 300 }], default: [] },

  venue: { type: String, trim: true, default: '', maxlength: 120 },
  scheduleNote: { type: String, trim: true, default: '', maxlength: 200 },

  fees: { type: [feeLineSchema], default: [] },

  // How a league table is scored. Three-one-nil is the football default,
  // but several events here use two-one-nil, and a wrong rule silently
  // produces a wrong ranking rather than an error.
  points: {
    win: { type: Number, default: 3, min: 0, max: 100 },
    draw: { type: Number, default: 1, min: 0, max: 100 },
    loss: { type: Number, default: 0, min: 0, max: 100 },
  },

  // How many of the table's top rows go through. Zero means the cut is
  // not decided yet, and nobody is highlighted — better than guessing and
  // showing a team as qualified when it is not.
  qualifiers: { type: Number, default: 0, min: 0, max: 64 },

  // Optional per-sport override. Null means the fest-wide deadline in
  // config/event.js applies, which is the case for most sports.
  registrationDeadline: { type: Date, default: null },

  // Lets the committee prepare a page before anyone can see it. Unpublished
  // profiles fall back to the name and fee from config, so a sport never
  // 404s just because nobody has filled its page in yet.
  published: { type: Boolean, default: false },

  updatedAt: { type: Date, default: Date.now },
  updatedBy: { type: String, default: '' },
});

sportProfileSchema.pre('validate', function setDerived() {
  this.sportName = SPORTS_BY_SLUG[this.sport]?.name || this.sport;
  this.updatedAt = new Date();
});

module.exports = mongoose.model('SportProfile', sportProfileSchema);
