const mongoose = require('mongoose');

async function connectDB(uri) {
  if (!uri) {
    throw new Error('MONGODB_URI is missing in your .env file.');
  }
  await mongoose.connect(uri);
  console.log('Connected to MongoDB Atlas (memorybox database).');
}

module.exports = { connectDB };
