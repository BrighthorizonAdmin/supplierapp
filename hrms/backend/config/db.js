const mongoose = require('mongoose');

/**
 * Connects to MongoDB using MONGODB_URI from .env.
 * Exits the process if the connection fails, so the server never runs without a database.
 */
async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is not set. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }

  try {
    const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    console.log(`MongoDB connected: ${conn.connection.host}:${conn.connection.port}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    console.error(`MongoDB connection failed: ${err.message}`);
    console.error('Is MongoDB running? Check the MongoDB service or start mongod, then try again.');
    process.exit(1);
  }
}

module.exports = connectDB;
