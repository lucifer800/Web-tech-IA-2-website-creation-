const mongoose = require('mongoose');

const registrationSchema = new mongoose.Schema({
  registrationId: { type: String, unique: true, required: true },
  college: { type: String, required: true },
  city: { type: String, required: true },
  leader: { type: String, required: true },
  designation: { type: String },
  phone: { type: String, required: true },
  email: { type: String, required: true },
  selectedSports: [String],
  squads: mongoose.Schema.Types.Mixed,
  accommodation: { type: Number, default: 0 },
  totalFee: { type: Number, required: true },
  discount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  emailSent: { type: Boolean, default: false },
  pdfGenerated: { type: Boolean, default: false },
});

module.exports = mongoose.model('Registration', registrationSchema);
