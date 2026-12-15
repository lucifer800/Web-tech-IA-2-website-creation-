const mongoose = require('mongoose');

const registrationSchema = new mongoose.Schema({
  registrationId: { type: String, unique: true, required: true },
  college: { type: String, required: true },
  city: { type: String, required: true },
  leader: { type: String, required: true },
  designation: { type: String },
  phone: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  selectedSports: [String],
  squads: mongoose.Schema.Types.Mixed,
  accommodation: { type: Number, default: 0 },
  totalFee: { type: Number, required: true },
  discount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  emailSent: { type: Boolean, default: false },
  pdfGenerated: { type: Boolean, default: false },

  emailVerified: { type: Boolean, default: false },
  verifyTokenHash: { type: String, select: false },
  verifyTokenExpires: { type: Date, select: false },
  verifiedAt: { type: Date },

  paymentStatus: {
    type: String,
    enum: ['unpaid', 'pending', 'paid', 'refunded', 'failed'],
    default: 'unpaid',
  },
  amountPaid: { type: Number, default: 0 },
  razorpayOrderId: { type: String },
  razorpayPaymentId: { type: String },
  paidAt: { type: Date },
  paymentNote: { type: String },

  checkedIn: { type: Boolean, default: false },
  checkedInAt: { type: Date },
});

// Lookup indexes. Deliberately NOT unique: a unique index would fail to build
// if the existing collection already contains duplicate emails or phones.
// Duplicate rejection happens in routes/register.js before insert.
registrationSchema.index({ email: 1 });
registrationSchema.index({ phone: 1 });
registrationSchema.index({ razorpayOrderId: 1 });

module.exports = mongoose.model('Registration', registrationSchema);
