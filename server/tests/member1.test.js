require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const { connectDB, disconnectDB } = require('../src/config/db');
const { createApp } = require('../src/app');
const { User, Transaction, MoneyRequest } = require('../src/models');
const { seedDatabase } = require('../src/seed/seed');
const { verifyUserPin, requireTransactionPin } = require('../src/middleware/pinMiddleware');

const TEST_DB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/mini_digital_wallet_test';
const app = createApp();

test.before(async () => {
  await connectDB(TEST_DB_URI);
});

test.after(async () => {
  await User.deleteMany({});
  await Transaction.deleteMany({});
  await MoneyRequest.deleteMany({});
  await disconnectDB();
});

test.beforeEach(async () => {
  process.env.USE_STUB_AUTH = 'false';
  await User.deleteMany({});
  await Transaction.deleteMany({});
  await MoneyRequest.deleteMany({});
});

test('Shared skeleton: seedDatabase creates 3 normal users, transactions, and money_requests', async () => {
  const { alice, bob, charlie } = await seedDatabase({ closeConnection: false });

  assert.equal(await User.countDocuments(), 3);
  assert.equal(await Transaction.countDocuments(), 4);
  assert.equal(await MoneyRequest.countDocuments(), 2);

  assert.equal(alice.balance, 5000);
  assert.equal(bob.balance, 2500);
  assert.equal(charlie.balance, 0);
  assert.ok(alice.pin_hash);
  assert.equal(charlie.pin_hash, null);
});

test('Shared skeleton: stub auth middleware works when USE_STUB_AUTH=true and swaps cleanly', async () => {
  const { bob } = await seedDatabase({ closeConnection: false });
  process.env.USE_STUB_AUTH = 'true';

  const defaultRes = await request(app).get('/api/auth/me');
  assert.equal(defaultRes.status, 200);
  assert.equal(defaultRes.body.authMode, 'stub');
  assert.equal(defaultRes.body.user.email, 'alice@wallet.test');

  const headerRes = await request(app).get('/api/auth/me').set('x-user-id', bob._id.toString());
  assert.equal(headerRes.status, 200);
  assert.equal(headerRes.body.user.email, 'bob@wallet.test');

  process.env.USE_STUB_AUTH = 'false';
  const jwtRequiredRes = await request(app).get('/api/auth/me');
  assert.equal(jwtRequiredRes.status, 401);
});

test('F1: registration hashes password, enforces min 8 chars & unique email, starts with balance 0', async () => {
  const shortPwd = await request(app).post('/api/auth/register').send({
    name: 'Short Pass',
    email: 'short@wallet.test',
    password: '1234567',
  });
  assert.equal(shortPwd.status, 400);

  const registerRes = await request(app).post('/api/auth/register').send({
    name: 'Nadia Hasan',
    email: 'nadia@wallet.test',
    password: 'secretpassword',
    balance: 99999, // Must be ignored; new users always start at 0
  });
  assert.equal(registerRes.status, 201);
  assert.equal(registerRes.body.user.balance, 0);
  assert.equal(registerRes.body.user.password_hash, undefined);
  assert.equal(registerRes.body.user.pin_hash, undefined);
  assert.ok(registerRes.body.token);

  const dbUser = await User.findOne({ email: 'nadia@wallet.test' });
  assert.equal(dbUser.balance, 0);
  assert.notEqual(dbUser.password_hash, 'secretpassword');

  const duplicateRes = await request(app).post('/api/auth/register').send({
    name: 'Nadia Two',
    email: 'NADIA@wallet.test',
    password: 'secretpassword',
  });
  assert.equal(duplicateRes.status, 409);
});

test('F1: login issues 10-minute JWT and expired tokens return 401 SESSION_EXPIRED', async () => {
  await request(app).post('/api/auth/register').send({
    name: 'Tariq',
    email: 'tariq@wallet.test',
    password: 'password123',
  });

  const badLogin = await request(app).post('/api/auth/login').send({
    email: 'tariq@wallet.test',
    password: 'wrongpassword',
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await request(app).post('/api/auth/login').send({
    email: 'tariq@wallet.test',
    password: 'password123',
  });
  assert.equal(goodLogin.status, 200);
  const decoded = jwt.decode(goodLogin.body.token);
  assert.equal(decoded.exp - decoded.iat, 600); // 10 minutes = 600 seconds

  const meRes = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${goodLogin.body.token}`);
  assert.equal(meRes.status, 200);
  assert.equal(meRes.body.user.email, 'tariq@wallet.test');

  const secret = process.env.JWT_SECRET || 'mini-digital-wallet-dev-secret-change-me';
  const expiredToken = jwt.sign(
    { userId: goodLogin.body.user.id, email: 'tariq@wallet.test' },
    secret,
    { expiresIn: -1 }
  );
  const expiredRes = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${expiredToken}`);
  assert.equal(expiredRes.status, 401);
  assert.equal(expiredRes.body.code, 'SESSION_EXPIRED');
});

test('F2: set 4-digit PIN hashed, change PIN requires old PIN, 3 wrong entries block for 30s, correct PIN resets counter', async () => {
  const regRes = await request(app).post('/api/auth/register').send({
    name: 'Samira',
    email: 'samira@wallet.test',
    password: 'password123',
  });
  const token = regRes.body.token;
  const authHeader = { Authorization: `Bearer ${token}` };

  // Invalid PIN formats rejected
  const invalidPinRes = await request(app).post('/api/pin/set').set(authHeader).send({ pin: '12a4' });
  assert.equal(invalidPinRes.status, 400);

  // Set 4-digit PIN
  const setRes = await request(app).post('/api/pin/set').set(authHeader).send({ pin: '0429' });
  assert.equal(setRes.status, 201);
  assert.equal(setRes.body.pinStatus.hasPin, true);

  const userInDb = await User.findOne({ email: 'samira@wallet.test' });
  assert.ok(userInDb.pin_hash);
  assert.notEqual(userInDb.pin_hash, '0429');

  // Change PIN fails with wrong old PIN
  const badChangeRes = await request(app)
    .put('/api/pin/change')
    .set(authHeader)
    .send({ oldPin: '9999', newPin: '5678' });
  assert.equal(badChangeRes.status, 401);
  assert.equal(badChangeRes.body.pinStatus.failedAttempts, 1);

  // Change PIN succeeds with correct old PIN and resets counter to 0
  const goodChangeRes = await request(app)
    .put('/api/pin/change')
    .set(authHeader)
    .send({ oldPin: '0429', newPin: '5678' });
  assert.equal(goodChangeRes.status, 200);
  assert.equal(goodChangeRes.body.pinStatus.failedAttempts, 0);

  // 2 wrong entries + 1 correct entry resets counter
  const w1 = await request(app).post('/api/pin/verify').set(authHeader).send({ pin: '1111' });
  assert.equal(w1.status, 401);
  assert.equal(w1.body.pinStatus.failedAttempts, 1);

  const w2 = await request(app).post('/api/pin/verify').set(authHeader).send({ pin: '2222' });
  assert.equal(w2.status, 401);
  assert.equal(w2.body.pinStatus.failedAttempts, 2);

  const okReset = await request(app).post('/api/pin/verify').set(authHeader).send({ pin: '5678' });
  assert.equal(okReset.status, 200);
  assert.equal(okReset.body.verified, true);
  assert.equal(okReset.body.pinStatus.failedAttempts, 0);

  // 3 wrong entries in a row block for 30 seconds
  await request(app).post('/api/pin/verify').set(authHeader).send({ pin: '0000' });
  await request(app).post('/api/pin/verify').set(authHeader).send({ pin: '0001' });
  const w3 = await request(app).post('/api/pin/verify').set(authHeader).send({ pin: '0002' });
  assert.equal(w3.status, 429);
  assert.equal(w3.body.code, 'PIN_BLOCKED');
  assert.equal(w3.body.pinStatus.isBlocked, true);
  assert.ok(w3.body.pinStatus.retryAfterSeconds > 0 && w3.body.pinStatus.retryAfterSeconds <= 30);

  // Even correct PIN is rejected while blocked
  const blockedAttempt = await request(app).post('/api/pin/verify').set(authHeader).send({ pin: '5678' });
  assert.equal(blockedAttempt.status, 429);
  assert.equal(blockedAttempt.body.code, 'PIN_BLOCKED');

  // After 30 seconds elapse, correct PIN succeeds and resets counter
  const refreshedUser = await User.findOne({ email: 'samira@wallet.test' });
  const after31Seconds = new Date(Date.now() + 31 * 1000);
  const unblockedResult = await verifyUserPin(refreshedUser, '5678', after31Seconds);
  assert.equal(unblockedResult.ok, true);
  assert.equal(unblockedResult.pinStatus.failedAttempts, 0);
  assert.equal(unblockedResult.pinStatus.isBlocked, false);

  // Reusable requireTransactionPin middleware works for Member 3 Send Money integration
  let nextCalled = false;
  const fakeRes = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  await requireTransactionPin({ user: refreshedUser, body: { pin: '5678' } }, fakeRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});
