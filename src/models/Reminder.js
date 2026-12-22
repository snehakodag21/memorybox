const mongoose = require('mongoose');

const reminderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, default: 'Birthday', trim: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    birthDate: { type: String, default: '', match: /^(|\d{4}-\d{2}-\d{2})$/ },
    photo: { type: String, default: '' },
    note: { type: String, default: '', trim: true, maxlength: 400 }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Reminder', reminderSchema);
