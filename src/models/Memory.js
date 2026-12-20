const mongoose = require('mongoose');

const memorySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    category: { type: String, default: 'Everyday', trim: true },
    albumId: { type: String, default: '' },
    people: { type: [String], default: [] },
    photo: { type: String, default: '' },
    photos: { type: [String], default: [] },
    video: { type: String, default: '' },
    songTitle: { type: String, default: '', trim: true, maxlength: 140 },
    songUrl: { type: String, default: '', trim: true, maxlength: 500 },
    story: { type: String, required: true, trim: true, maxlength: 4000 },
    unlockDate: { type: String, default: '', match: /^(|\d{4}-\d{2}-\d{2})$/ },
    favorite: { type: Boolean, default: false }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Memory', memorySchema);
