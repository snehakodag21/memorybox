const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    recoveryQuestion: { type: String, default: '', trim: true, maxlength: 160 },
    recoveryAnswerHash: { type: String, default: '' },
    journalPinHash: { type: String, default: '' },
    journalPinVersion: { type: Number, default: 0 }
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
