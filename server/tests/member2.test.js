require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { PassThrough } = require('node:stream');

const { connectDB, disconnectDB } = require('../src/config/db');
const { createApp } = require('../src/app');
const { User, Transaction, MoneyRequest } = require('../src/models');
const { seedDatabase } = require('../src/seed/seed');
const { formatLocalDate } = require('../src/controllers/walletController');

process.env.USE_LOCAL_SQLITE = process.env.TEST_USE_MONGO === 'true' ? 'false' : 'true';
process.env.SQLITE_DB_PATH = ':memory:';

const app = createApp();

/**
 * In-process Express request helper (works reliably with or without TCP socket permissions).
 */
function invokeApi(path, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    socket.remoteAddress = '127.0.0.1';

    const req = new http.IncomingMessage(socket);
    req.method = options.method || 'GET';
    req.url = path;
    req.headers = {
      host: '127.0.0.1:5000',
      ...Object.fromEntries(
        Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)])
      ),
    };

    let bodyBuffer = null;
    if (options.body !== undefined) {
      bodyBuffer = Buffer.from(
        typeof options.body === 'string' ? options.body : JSON.stringify(options.body),
        'utf8'
      );
      req.headers['content-type'] = req.headers['content-type'] || 'application/json';
      req.headers['content-length'] = String(bodyBuffer.length);
    }

    const res = new http.ServerResponse(req);
    const chunks = [];

    const origWrite = res.write.bind(res);
    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return origWrite(chunk, encoding, cb);
    };

    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      origEnd(chunk, encoding, cb);

      const fullRaw = Buffer.concat(chunks).toString('utf8');
      const sepIndex = fullRaw.indexOf('\r\n\r\n');
      const bodyText = sepIndex >= 0 ? fullRaw.slice(sepIndex + 4) : fullRaw;
      const contentType = String(res.getHeader('content-type') || '');
      const body = contentType.includes('application/json') && bodyText ? JSON.parse(bodyText) : bodyText;

      resolve({ status: res.statusCode, body });
      return res;
    };

    res.on('error', reject);
    app(req, res);

    if (bodyBuffer) req.push(bodyBuffer);
    req.push(null);
  });
}

async function loginAs(email, password = 'password123') {
  const res = await invokeApi('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200);
  return {
    token: res.body.token,
    user: res.body.user,
    authHeaders: { Authorization: `Bearer ${res.body.token}` },
  };
}

test.before(async () => {
  await connectDB();
});

test.after(async () => {
  await User.deleteMany({});
  await Transaction.deleteMany({});
  await MoneyRequest.deleteMany({});
  await disconnectDB();
});

test.beforeEach(async () => {
  process.env.USE_STUB_AUTH = 'false';
  await seedDatabase({ closeConnection: false });
});

test('F3 Add Money: rejects unauthenticated requests, invalid ranges (<10, >10000), and >2 decimals', async () => {
  const unauth = await invokeApi('/api/wallet/add-money', {
    method: 'POST',
    body: { amount: 100 },
  });
  assert.equal(unauth.status, 401);

  const alice = await loginAs('alice@wallet.test');

  const invalidAmounts = [9.99, 0, -50, 10000.01, 100.123, 'abc', ''];
  for (const amount of invalidAmounts) {
    const res = await invokeApi('/api/wallet/add-money', {
      method: 'POST',
      headers: alice.authHeaders,
      body: { amount, note: 'Invalid test' },
    });
    assert.equal(res.status, 400, `Expected 400 for amount ${JSON.stringify(amount)}`);
  }

  const summary = await invokeApi('/api/wallet/summary', { headers: alice.authHeaders });
  assert.equal(summary.status, 200);
  assert.equal(summary.body.user.balance, 5000);
});

test('F3 Add Money: updates balance, creates Added transaction, and enforces 20,000 BDT daily limit', async () => {
  const alice = await loginAs('alice@wallet.test');

  // Seeded Alice top-up was 48h ago, so today's added total starts at 0
  const add1 = await invokeApi('/api/wallet/add-money', {
    method: 'POST',
    headers: alice.authHeaders,
    body: { amount: 10000, note: 'First top-up' },
  });
  assert.equal(add1.status, 201);
  assert.equal(add1.body.user.balance, 15000);
  assert.equal(add1.body.dailyAddMoney.addedToday, 10000);
  assert.equal(add1.body.dailyAddMoney.remainingToday, 10000);
  assert.equal(add1.body.transaction.type, 'Added');

  const add2 = await invokeApi('/api/wallet/add-money', {
    method: 'POST',
    headers: alice.authHeaders,
    body: { amount: 10000, note: 'Second top-up' },
  });
  assert.equal(add2.status, 201);
  assert.equal(add2.body.user.balance, 25000);
  assert.equal(add2.body.dailyAddMoney.remainingToday, 0);

  // Exceeding 20,000 BDT daily limit is rejected
  const add3 = await invokeApi('/api/wallet/add-money', {
    method: 'POST',
    headers: alice.authHeaders,
    body: { amount: 10, note: 'Should exceed limit' },
  });
  assert.equal(add3.status, 400);
  assert.equal(add3.body.code, 'DAILY_ADD_LIMIT_EXCEEDED');

  // Bob can still add decimals independently
  const bob = await loginAs('bob@wallet.test');
  const bobAdd = await invokeApi('/api/wallet/add-money', {
    method: 'POST',
    headers: bob.authHeaders,
    body: { amount: 250.75, note: 'Bob decimal top-up' },
  });
  assert.equal(bobAdd.status, 201);
  assert.equal(bobAdd.body.user.balance, 2750.75);
});

test('F4 Statement: newest first, user isolation, type filters, and date range filters', async () => {
  const alice = await loginAs('alice@wallet.test');
  const bob = await loginAs('bob@wallet.test');
  const charlie = await loginAs('charlie@wallet.test');

  // Alice sees only her Sent (500) and Added (5505) newest first, never Bob's rows
  const aliceStmt = await invokeApi('/api/wallet/statement', { headers: alice.authHeaders });
  assert.equal(aliceStmt.status, 200);
  assert.equal(aliceStmt.body.pagination.totalRows, 2);
  assert.deepEqual(
    aliceStmt.body.transactions.map((t) => t.type),
    ['Sent', 'Added']
  );
  assert.ok(!aliceStmt.body.transactions.some((t) => t.note === 'Bank deposit'));

  // Bob sees only his Added (2000) and Received (500), never Alice's Initial top-up
  const bobStmt = await invokeApi('/api/wallet/statement', { headers: bob.authHeaders });
  assert.equal(bobStmt.status, 200);
  assert.equal(bobStmt.body.pagination.totalRows, 2);
  assert.deepEqual(
    bobStmt.body.transactions.map((t) => t.type),
    ['Added', 'Received']
  );
  assert.ok(!bobStmt.body.transactions.some((t) => t.note === 'Initial wallet top-up'));

  // Charlie sees 0 rows
  const charlieStmt = await invokeApi('/api/wallet/statement', { headers: charlie.authHeaders });
  assert.equal(charlieStmt.status, 200);
  assert.equal(charlieStmt.body.pagination.totalRows, 0);

  // Filter by type
  const sentOnly = await invokeApi('/api/wallet/statement?type=Sent', { headers: alice.authHeaders });
  assert.equal(sentOnly.body.transactions.length, 1);
  assert.equal(sentOnly.body.transactions[0].counterpartyName, 'Bob Karim');

  // Filter by today's date range after adding money today
  await invokeApi('/api/wallet/add-money', {
    method: 'POST',
    headers: alice.authHeaders,
    body: { amount: 120, note: 'Today filter test' },
  });
  const today = formatLocalDate(new Date());
  const todayStmt = await invokeApi(
    `/api/wallet/statement?startDate=${today}&endDate=${today}`,
    { headers: alice.authHeaders }
  );
  assert.equal(todayStmt.status, 200);
  assert.equal(todayStmt.body.transactions.length, 1);
  assert.equal(todayStmt.body.transactions[0].note, 'Today filter test');

  // Invalid date range & invalid type return 400
  const badRange = await invokeApi('/api/wallet/statement?startDate=2026-12-20&endDate=2026-12-01', {
    headers: alice.authHeaders,
  });
  assert.equal(badRange.status, 400);

  const badType = await invokeApi('/api/wallet/statement?type=InvalidType', {
    headers: alice.authHeaders,
  });
  assert.equal(badType.status, 400);
});

test('F4 Statement: paginates strictly at 10 rows per page', async () => {
  const alice = await loginAs('alice@wallet.test');
  const baseTime = Date.now();
  const extra = Array.from({ length: 12 }, (_, idx) => ({
    type: 'Added',
    from_user: null,
    to_user: alice.user.id,
    amount: 50 + idx,
    fee: 0,
    note: `Extra deposit ${idx + 1}`,
    created_at: new Date(baseTime - idx * 60000),
  }));
  await Transaction.create(extra);

  const page1 = await invokeApi('/api/wallet/statement?page=1', { headers: alice.authHeaders });
  assert.equal(page1.status, 200);
  assert.equal(page1.body.pagination.pageSize, 10);
  assert.equal(page1.body.pagination.totalRows, 14);
  assert.equal(page1.body.pagination.totalPages, 2);
  assert.equal(page1.body.transactions.length, 10);
  assert.equal(page1.body.pagination.hasNextPage, true);
  assert.equal(page1.body.pagination.hasPrevPage, false);

  const page2 = await invokeApi('/api/wallet/statement?page=2', { headers: alice.authHeaders });
  assert.equal(page2.status, 200);
  assert.equal(page2.body.transactions.length, 4);
  assert.equal(page2.body.pagination.hasNextPage, false);
  assert.equal(page2.body.pagination.hasPrevPage, true);
});
