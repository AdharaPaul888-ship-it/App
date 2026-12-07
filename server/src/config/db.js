const mongoose = require('mongoose');
const { initSqliteStore, closeSqliteStore } = require('./sqliteFallback');

const DEFAULT_URI = 'mongodb://127.0.0.1:27017/mini_digital_wallet';
let activeMode = 'mongo';

function getDbMode() {
  return activeMode;
}

/**
 * Connect to MongoDB using Mongoose.
 * If MongoDB is not running locally (or USE_LOCAL_SQLITE=true), transparently
 * falls back to Node's built-in SQLite store so the app and tests run anywhere.
 *
 * @param {string} [uri] Optional MongoDB connection string override.
 */
async function connectDB(uri = process.env.MONGODB_URI || DEFAULT_URI) {
  if (process.env.USE_LOCAL_SQLITE === 'true') {
    initSqliteStore(process.env.SQLITE_DB_PATH);
    activeMode = 'sqlite';
    return { mode: 'sqlite' };
  }

  if (mongoose.connection.readyState === 1) {
    activeMode = 'mongo';
    return mongoose.connection;
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 1500 });
    activeMode = 'mongo';
    return mongoose.connection;
  } catch (err) {
    // Clean up failed partial connection and activate zero-setup local SQLite store
    try {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    } catch {
      // Ignore cleanup error
    }
    console.warn(`MongoDB unavailable (${err.message}). Using local SQLite fallback.`);
    initSqliteStore(process.env.SQLITE_DB_PATH);
    activeMode = 'sqlite';
    return { mode: 'sqlite' };
  }
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  closeSqliteStore();
}

module.exports = { connectDB, disconnectDB, getDbMode, DEFAULT_URI };
