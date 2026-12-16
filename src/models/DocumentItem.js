const mongoose = require('mongoose');

const documentItemSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    type: { type: String, default: 'Other', trim: true },
    date: { type: String, default: '' },
    ref: { type: String, default: '', trim: true, maxlength: 120 },
    note: { type: String, default: '', trim: true, maxlength: 600 },
    fileData: { type: String, default: '' },
    fileName: { type: String, default: '' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('DocumentItem', documentItemSchema);
