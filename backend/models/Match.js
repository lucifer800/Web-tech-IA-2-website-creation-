const mongoose = require('mongoose');
const { SPORTS, SPORTS_BY_SLUG } = require('../config/event');
const { ROUNDS, STATUSES, CATEGORIES, OUTCOMES } = require('../services/results');

const SPORT_SLUGS = SPORTS.map(s => s.slug);

// A side of a fixture. The score stays null until someone enters one, which
// is what separates "0-0 so far" from "no score recorded"; a default of 0
// would show every unplayed match as a goalless draw.
const sideSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    score: { type: Number, default: null, min: 0 },
    // What the secretary wrote on the score sheet for this side: only the
    // keys its sport's form defines. Mixed because the shape differs per
    // sport and is checked in services/scoring.js before it reaches here --
    // fourteen schemas would still need that check, and would freeze the
    // forms into the database.
    detail: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema({
  sport: { type: String, required: true, enum: SPORT_SLUGS, index: true },
  // Denormalised for display, but never accepted from the client: the
  // pre-validate hook below fills it from the canonical sport list, so it
  // cannot drift from the slug or be set to anything the committee did not
  // name.
  sportName: { type: String },

  category: { type: String, enum: CATEGORIES, default: 'men' },
  round: { type: String, enum: ROUNDS, default: 'league' },
  status: { type: String, enum: STATUSES, default: 'scheduled', index: true },

  // How the fixture ended, which the scoreline cannot say on its own. A side
  // that forfeits while ahead keeps the better score and still loses, so the
  // winner of anything other than a played match is recorded here rather
  // than inferred by comparing the two numbers.
  outcome: { type: String, enum: OUTCOMES, default: 'played' },
  // Which side was awarded the match. Only meaningful when outcome is
  // walkover, conceded or awarded; left null for a match played out.
  wonBy: { type: String, enum: ['A', 'B', null], default: null },

  teamA: { type: sideSchema, required: true },
  teamB: { type: sideSchema, required: true },

  // Score-sheet facts about the fixture rather than either side: overs per
  // side, set targets, how it was decided. Same contract as a side's detail.
  detail: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },

  venue: { type: String, trim: true, default: '' },
  // Shown with the result: "won on penalties", "rain affected", and so on.
  note: { type: String, trim: true, default: '', maxlength: 160 },
  // Keeps a result in the highlights reel after the 24-hour window closes.
  highlight: { type: Boolean, default: false },

  startsAt: { type: Date, required: true },
  finishedAt: { type: Date, default: null },

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

// The feed sorts upcoming fixtures by start time and recent results by finish
// time, on every poll. These indexes are what keep that cheap.
matchSchema.index({ status: 1, startsAt: 1 });
matchSchema.index({ finishedAt: -1 });
matchSchema.index({ sport: 1, category: 1, round: 1 });

matchSchema.pre('validate', function setDerived() {
  this.sportName = SPORTS_BY_SLUG[this.sport]?.name || this.sport;

  // finishedAt orders the results feed and decides which result the popup
  // announces, so it is stamped here rather than trusted from the caller.
  // An admin marking a match finished should not have to supply a timestamp,
  // and a wrong one would reorder the feed or re-announce an old result.
  if (this.status === 'finished' && !this.finishedAt) {
    this.finishedAt = new Date();
  }
  // Reopening a match closed by mistake must clear the stamp, or it keeps a
  // place in the results feed while no longer being a result.
  if (this.status !== 'finished' && this.finishedAt) {
    this.finishedAt = null;
  }

  this.updatedAt = new Date();
});

module.exports = mongoose.model('Match', matchSchema);
