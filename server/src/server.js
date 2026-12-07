require('dotenv').config();
const { connectDB, getDbMode } = require('./config/db');
const { User } = require('./models');
const { seedDatabase } = require('./seed/seed');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  await connectDB();

  // Auto-seed sample users/transactions if database is currently empty
  const existingUsers = await User.countDocuments();
  if (existingUsers === 0) {
    await seedDatabase({ closeConnection: false });
    console.log('Auto-seeded sample users and transactions.');
  }

  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Mini Digital Wallet API running on http://localhost:${PORT}`);
    console.log(
      `DB mode: ${getDbMode()} | Auth mode: ${process.env.USE_STUB_AUTH === 'true' ? 'STUB' : 'JWT (10m expiry)'}`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
