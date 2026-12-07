require('dotenv').config();
const bcrypt = require('bcryptjs');
const { connectDB, disconnectDB } = require('../config/db');
const { User, Transaction, MoneyRequest } = require('../models');

/**
 * Seed script for Team 2: Mini Digital Wallet.
 * Per project spec: wallet app doesn't require an admin, so we create 3 normal users,
 * plus sample transactions and money_requests for testing across all features.
 */
async function seedDatabase({ closeConnection = true } = {}) {
  await connectDB();

  await Promise.all([
    User.deleteMany({}),
    Transaction.deleteMany({}),
    MoneyRequest.deleteMany({}),
  ]);

  const defaultPasswordHash = await bcrypt.hash('password123', 10);
  const alicePinHash = await bcrypt.hash('1234', 10);
  const bobPinHash = await bcrypt.hash('4321', 10);

  const [alice, bob, charlie] = await User.create([
    {
      name: 'Alice Rahman',
      email: 'alice@wallet.test',
      password_hash: defaultPasswordHash,
      balance: 5000,
      pin_hash: alicePinHash,
    },
    {
      name: 'Bob Karim',
      email: 'bob@wallet.test',
      password_hash: defaultPasswordHash,
      balance: 2500,
      pin_hash: bobPinHash,
    },
    {
      name: 'Charlie Islam',
      email: 'charlie@wallet.test',
      password_hash: defaultPasswordHash,
      balance: 0,
      pin_hash: null,
    },
  ]);

  const now = Date.now();
  const hoursAgo = (h) => new Date(now - h * 60 * 60 * 1000);

  await Transaction.create([
    {
      type: 'Added',
      from_user: null,
      to_user: alice._id,
      amount: 5505,
      fee: 0,
      note: 'Initial wallet top-up',
      created_at: hoursAgo(48),
    },
    {
      type: 'Sent',
      from_user: alice._id,
      to_user: bob._id,
      amount: 500,
      fee: 5,
      note: 'Lunch split',
      created_at: hoursAgo(24),
    },
    {
      type: 'Received',
      from_user: alice._id,
      to_user: bob._id,
      amount: 500,
      fee: 0,
      note: 'Lunch split',
      created_at: hoursAgo(24),
    },
    {
      type: 'Added',
      from_user: null,
      to_user: bob._id,
      amount: 2000,
      fee: 0,
      note: 'Bank deposit',
      created_at: hoursAgo(12),
    },
  ]);

  await MoneyRequest.create([
    {
      from_user: charlie._id,
      to_user: alice._id,
      amount: 300,
      status: 'pending',
    },
    {
      from_user: bob._id,
      to_user: alice._id,
      amount: 500,
      status: 'accepted',
    },
  ]);

  if (closeConnection) {
    console.log('Seeded Team 2 Mini Digital Wallet database successfully!');
    console.log('Users (all passwords: password123):');
    console.log(`  - ${alice.name} <${alice.email}> | ID: ${alice._id} | Balance: ${alice.balance} BDT | PIN: 1234`);
    console.log(`  - ${bob.name} <${bob.email}> | ID: ${bob._id} | Balance: ${bob.balance} BDT | PIN: 4321`);
    console.log(`  - ${charlie.name} <${charlie.email}> | ID: ${charlie._id} | Balance: ${charlie.balance} BDT | PIN: unset`);
    await disconnectDB();
  }

  return { alice, bob, charlie };
}

if (require.main === module) {
  seedDatabase().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}

module.exports = { seedDatabase };
