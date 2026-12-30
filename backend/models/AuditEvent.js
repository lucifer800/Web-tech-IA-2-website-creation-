const mongoose = require('mongoose');

/**
 * One thing an organiser changed, kept where a log line cannot be kept.
 *
 * The site runs on Render's free tier, where stdout rotates and is gone. A
 * score dispute a week after the final is exactly when someone asks who
 * changed 2-1 to 2-0 and when, so that answer has to outlive a redeploy.
 *
 * Two decisions worth stating, because both were wrong in the first draft:
 *
 * `details` exists because Mongoose drops, in silence, every top-level key a
 * schema does not declare. The fourteen call sites pass their own shapes --
 * `by`, `matchId`, `registrationId`, `as` -- and a schema of neat columns
 * would have stored rows naming nobody and nothing while appearing to work.
 * The known keys are mapped onto columns in services/auditStore.js and
 * everything else lands here intact.
 *
 * `minimize: false` because Mongoose otherwise strips empty objects out of a
 * Mixed path, nested ones included. A fixture whose sheet is still blank has
 * `detail: {}`, and dropping it makes "the sheet was empty" indistinguishable
 * from "nobody recorded the sheet" -- a distinction an audit trail exists to
 * preserve.
 */
const auditEventSchema = new mongoose.Schema(
  {
    // What happened: 'match.update', 'medal.set', 'secretary.login', ...
    action: { type: String, required: true },

    // Who did it, as a username rather than a display name. For the shared
    // organiser account this is whatever ADMIN_USERNAME is set to, which
    // identifies the login and not the person at the keyboard -- a limit of
    // having one admin credential, recorded here so nobody reads more into
    // the name than it can carry.
    actor: { type: String, default: '' },
    actorKind: { type: String, enum: ['admin', 'secretary', 'system'], default: 'system' },

    // What it happened to, so a fixture's whole history is one query.
    subjectType: { type: String, default: '' },
    subjectId: { type: String, default: '' },
    sport: { type: String, default: '' },

    // The state either side of the change. Mixed because a volleyball sheet
    // and a medal podium are not the same shape and never will be.
    before: { type: mongoose.Schema.Types.Mixed, default: undefined },
    after: { type: mongoose.Schema.Types.Mixed, default: undefined },

    // Everything the call site passed that is not one of the columns above.
    details: { type: mongoose.Schema.Types.Mixed, default: undefined },

    at: { type: Date, default: Date.now },

    // Set only for events that should not be kept indefinitely -- a
    // secretary's login times are a record of when a named student worked,
    // which is nobody's business a year later. MongoDB's TTL ignores a
    // document whose field is absent, so a score change left without this
    // is kept until somebody deletes it on purpose.
    retainUntil: { type: Date, default: undefined },
  },
  { minimize: false }
);

// Indexed for the queries the audit screen actually makes: filter, then sort
// by time descending. A single-field index per column would let MongoDB use
// one of them and sort the rest in memory, which on a shared free-tier
// cluster is the difference between a page and a timeout.
auditEventSchema.index({ at: -1 });
auditEventSchema.index({ action: 1, at: -1 });
auditEventSchema.index({ sport: 1, action: 1, at: -1 });
auditEventSchema.index({ subjectId: 1, at: -1 });

// Expires only the documents that carry the field.
auditEventSchema.index({ retainUntil: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AuditEvent', auditEventSchema);
