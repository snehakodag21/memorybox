const mongoose = require('mongoose');

const albumSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', trim: true, maxlength: 400 },
    color: { type: String, default: '#d97757' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Album', albumSchema);
