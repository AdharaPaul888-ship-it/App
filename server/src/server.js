require('dotenv').config();
const { connectDB } = require('./config/db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  await connectDB();
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Mini Digital Wallet API running on http://localhost:${PORT}`);
    console.log(`Auth mode: ${process.env.USE_STUB_AUTH === 'true' ? 'STUB' : 'JWT (10m expiry)'}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
