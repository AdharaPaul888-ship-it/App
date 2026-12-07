# Team 2: Mini Digital Wallet (SE331 Lab Final)

Shared skeleton + **Member 1 (F1: Registration & Login, F2: Transaction PIN)** + **Member 2 (F3: Add Money, F4: Statement & Filters)** built with **React + Node.js/Express + MongoDB (Mongoose)** (with automatic zero-setup local SQLite fallback when MongoDB is not running locally).

## Project Structure

```
.
├── package.json                  # Root helper scripts (install, dev, seed, test)
├── server/                       # Node.js + Express + MongoDB backend
│   ├── src/
│   │   ├── app.js                # Express app & route mounting
│   │   ├── server.js             # Entry point (connects MongoDB, starts HTTP server)
│   │   ├── config/
│   │   │   ├── db.js             # Mongoose connector + automatic local SQLite fallback
│   │   │   └── sqliteFallback.js # Local SQLite adapter when MongoDB is unavailable
│   │   ├── models/               # Shared DB schema for whole team
│   │   │   ├── User.js           # name, email, password_hash, balance, pin_hash, lockout fields
│   │   │   ├── Transaction.js    # type (Added|Sent|Received), from_user, to_user, amount, fee, created_at, note
│   │   │   └── MoneyRequest.js   # from_user, to_user, amount, status
│   │   ├── middleware/
│   │   │   ├── authMiddleware.js # SINGLE-PLACE auth: JWT (10m expiry) + USE_STUB_AUTH swap
│   │   │   ├── stubAuth.js       # Stub auth middleware (reads x-user-id / default seeded user)
│   │   │   └── pinMiddleware.js  # Reusable PIN verify & 30s lockout check (F2 & F5)
│   │   ├── controllers/
│   │   │   ├── authController.js   # F1 Register, Login, Current User
│   │   │   ├── pinController.js    # F2 Set PIN, Change PIN, Verify PIN, Lock Status
│   │   │   └── walletController.js # F3 Add Money & F4 Statement and Filters
│   │   ├── routes/
│   │   │   ├── authRoutes.js
│   │   │   ├── pinRoutes.js
│   │   │   ├── walletRoutes.js   # Member 2 routes (/api/wallet/summary, /add-money, /statement)
│   │   │   └── index.js
│   │   └── seed/
│   │       └── seed.js           # Seeds 3 normal users, sample transactions, money_requests
│   └── tests/
│       ├── member1.test.js       # Integration tests for F1, F2, stub auth, and models
│       └── member2.test.js       # Integration tests for F3 Add Money & F4 Statement/Filters
└── client/                       # React + Vite frontend
    └── src/
        ├── api/client.js         # API client with Bearer token + 401 auto-redirect
        ├── context/AuthContext.jsx # Session state & 10-minute JWT auto-expiry timer
        ├── components/           # Navbar, ProtectedRoute, AddMoneyPanel, StatementPanel
        └── pages/                # LoginPage, RegisterPage, DashboardPage (F2, F3, F4 UI)
```

## Quick Start

1. **Install dependencies**:
   ```bash
   npm run install:all
   ```
2. **Database**: Connects to MongoDB at `MONGODB_URI` if running (`mongodb://127.0.0.1:27017/mini_digital_wallet`), or automatically falls back to a local SQLite store (`server/wallet_local.db`) so it runs without installing MongoDB.
3. **Seed sample data** (3 normal users + transactions + money requests):
   ```bash
   npm run seed
   ```
   Seeded demo accounts (password for all: `password123`):
   - `alice@wallet.test` — Balance: 5000 BDT, PIN: `1234`
   - `bob@wallet.test` — Balance: 2500 BDT, PIN: `4321`
   - `charlie@wallet.test` — Balance: 0 BDT, PIN: unset
4. **Run backend & frontend**:
   ```bash
   npm run dev
   ```
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:5000
5. **Run all automated tests (Member 1 & Member 2)**:
   ```bash
   npm test
   ```

## Stub Auth vs Real Auth (Single-Place Swap)

All protected routes use `requireAuth` from `server/src/middleware/authMiddleware.js`.
- By default (`USE_STUB_AUTH=false`), real JWT authentication (10-minute expiry) is active.
- For teammates testing without login, set `USE_STUB_AUTH=true` in `server/.env` and optionally pass `x-user-id` (or `x-user-email`) header; otherwise it defaults to `alice@wallet.test`.

## Handoff Notes for Member 2 & Member 3

- **Auth**: Protect your routes with `requireAuth` (`req.user` contains the authenticated `User` document).
- **Models**: Import `{ User, Transaction, MoneyRequest }` from `server/src/models`.
- **PIN Check (F5 Send Money)**: Call `verifyUserPin(req.user._id, req.body.pin)` or attach `requireTransactionPin` from `server/src/middleware/pinMiddleware.js` — it enforces the 4-digit PIN check, 3 wrong attempts -> 30-second block, and resets the counter on a correct PIN.
