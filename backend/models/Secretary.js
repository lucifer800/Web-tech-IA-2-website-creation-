const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { SPORTS } = require('../config/event');

const SPORT_SLUGS = SPORTS.map(s => s.slug);

/**
 * A sports secretary: someone who runs one or more of the 14 events.
 *
 * Their assigned sports are stored here rather than carried in the JWT, so
 * that reassigning or suspending someone takes effect on their next request
 * instead of whenever their token happens to expire. That costs one indexed
 * lookup per authenticated call, which at this scale is nothing next to
 * letting a removed secretary keep editing scores for another day.
 */
const secretarySchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    minlength: 3,
    maxlength: 32,
    match: /^[a-z0-9._-]+$/,
  },
  passwordHash: { type: String, required: true },

  name: { type: String, required: true, trim: true, maxlength: 80 },
  designation: { type: String, trim: true, default: 'Sports Secretary', maxlength: 60 },
  phone: { type: String, trim: true, default: '', maxlength: 20 },
  email: { type: String, trim: true, lowercase: true, default: '', maxlength: 120 },

  // Which events this person may touch. An empty list is a valid state — an
  // account can exist before the committee decides what it runs — and it
  // grants nothing, which is the safe direction to fail in.
  sports: {
    type: [{ type: String, enum: SPORT_SLUGS }],
    default: [],
  },

  // Suspending beats deleting: match edits reference who made them, and a
  // deleted account turns that history into a dangling id.
  active: { type: Boolean, default: true },

  // Set when an admin creates the account or resets the password, cleared
  // once the secretary chooses their own.
  mustChangePassword: { type: Boolean, default: true },

  // When the current password was set. Travels in the token so that changing
  // or resetting a password ends every session issued before it.
  //
  // The default is null, not Date.now. A function default is re-evaluated
  // every time Mongoose hydrates a document that lacks the field, so an
  // account created before this field existed would read back a DIFFERENT
  // value on every request and could never match a token. null means "no
  // epoch recorded", which is read as "accept any token for this account" --
  // so nobody holding a valid session is thrown out by the deploy.
  passwordChangedAt: { type: Date, default: null },

  lastLoginAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

secretarySchema.index({ sports: 1 });

secretarySchema.pre('validate', function stampUpdated() {
  this.updatedAt = new Date();
});

/** Cost 12 to match the admin password already in use. */
secretarySchema.statics.hashPassword = function hashPassword(plain) {
  return bcrypt.hash(String(plain), 12);
};

secretarySchema.methods.checkPassword = function checkPassword(plain) {
  return bcrypt.compare(String(plain), this.passwordHash);
};

/** Fields safe to send to a signed-in secretary about themselves. */
secretarySchema.methods.toSelf = function toSelf() {
  return {
    id: String(this._id),
    username: this.username,
    name: this.name,
    designation: this.designation,
    phone: this.phone,
    email: this.email,
    sports: this.sports,
    mustChangePassword: this.mustChangePassword,
  };
};

/**
 * Fields safe to show the public on a sport page. Deliberately narrower than
 * toSelf: a visitor gets the contact details the committee publishes, never
 * the username, the account state or the email.
 */
secretarySchema.methods.toPublic = function toPublic() {
  return {
    name: this.name,
    designation: this.designation,
    phone: this.phone,
  };
};

module.exports = mongoose.model('Secretary', secretarySchema);
