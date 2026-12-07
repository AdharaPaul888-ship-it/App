const mongoose = require('mongoose');

const DEFAULT_URI = 'mongodb://127.0.0.1:27017/mini_digital_wallet';

/**
 * Connect to MongoDB using Mongoose.
 * @param {string} [uri] Optional MongoDB connection string override.
 */
async function connectDB(uri = process.env.MONGODB_URI || DEFAULT_URI) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  await mongoose.connect(uri);
  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = { connectDB, disconnectDB, DEFAULT_URI };
