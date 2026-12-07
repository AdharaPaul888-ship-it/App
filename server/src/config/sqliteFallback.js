const crypto = require('node:crypto');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let sqliteDb = null;
let txSeqCounter = 0;

function generateObjectId() {
  return crypto.randomBytes(12).toString('hex');
}

function initSqliteStore(dbPath = process.env.SQLITE_DB_PATH || path.join(__dirname, '..', '..', 'wallet_local.db')) {
  if (sqliteDb) return sqliteDb;

  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      _id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      balance REAL NOT NULL DEFAULT 0 CHECK (balance >= 0),
      pin_hash TEXT,
      pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
      pin_blocked_until TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      _id TEXT PRIMARY KEY,
      seq INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('Added', 'Sent', 'Received')),
      from_user TEXT,
      to_user TEXT,
      amount REAL NOT NULL CHECK (amount > 0),
      fee REAL NOT NULL DEFAULT 0 CHECK (fee >= 0),
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS money_requests (
      _id TEXT PRIMARY KEY,
      from_user TEXT NOT NULL,
      to_user TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tx_to_created ON transactions (to_user, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_from_created ON transactions (from_user, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_type_created ON transactions (type, created_at DESC);
  `);

  return sqliteDb;
}

function closeSqliteStore() {
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}

function getSqliteDb() {
  if (!sqliteDb) {
    return initSqliteStore();
  }
  return sqliteDb;
}

function attachUserMethods(raw) {
  if (!raw) return null;

  const doc = {
    ...raw,
    _id: String(raw._id),
    balance: Number(raw.balance ?? 0),
    pin_failed_attempts: Number(raw.pin_failed_attempts ?? 0),
    pin_blocked_until: raw.pin_blocked_until ? new Date(raw.pin_blocked_until) : null,
    created_at: raw.created_at ? new Date(raw.created_at) : new Date(),
    updated_at: raw.updated_at ? new Date(raw.updated_at) : new Date(),
  };

  doc._id.toString = () => doc._id;

  doc.getPinStatus = function getPinStatus(now = new Date()) {
    const blockedUntil = doc.pin_blocked_until ? new Date(doc.pin_blocked_until) : null;
    const remainingMs = blockedUntil ? blockedUntil.getTime() - now.getTime() : 0;
    const isBlocked = remainingMs > 0;

    return {
      hasPin: Boolean(doc.pin_hash),
      failedAttempts: doc.pin_failed_attempts || 0,
      isBlocked,
      blockedUntil: isBlocked ? blockedUntil.toISOString() : null,
      retryAfterSeconds: isBlocked ? Math.ceil(remainingMs / 1000) : 0,
    };
  };

  doc.toSafeObject = function toSafeObject() {
    const pinStatus = doc.getPinStatus();
    return {
      id: String(doc._id),
      name: doc.name,
      email: doc.email,
      balance: Number((doc.balance ?? 0).toFixed(2)),
      ...pinStatus,
      createdAt: doc.created_at,
    };
  };

  doc.toJSON = function toJSON() {
    return doc.toSafeObject();
  };

  doc.save = async function save() {
    const db = getSqliteDb();
    doc.updated_at = new Date();
    db.prepare(`
      UPDATE users
      SET name = ?, email = ?, password_hash = ?, balance = ?, pin_hash = ?,
          pin_failed_attempts = ?, pin_blocked_until = ?, updated_at = ?
      WHERE _id = ?
    `).run(
      String(doc.name).trim(),
      String(doc.email).trim().toLowerCase(),
      String(doc.password_hash),
      Number(doc.balance ?? 0),
      doc.pin_hash ?? null,
      Number(doc.pin_failed_attempts ?? 0),
      doc.pin_blocked_until ? new Date(doc.pin_blocked_until).toISOString() : null,
      doc.updated_at.toISOString(),
      String(doc._id)
    );
    return doc;
  };

  return doc;
}

function normalizeDocDates(doc) {
  if (!doc) return doc;
  const copy = { ...doc };
  if (copy.created_at) copy.created_at = new Date(copy.created_at);
  if (copy.updated_at) copy.updated_at = new Date(copy.updated_at);
  return copy;
}

function matchesCondition(value, condition) {
  if (condition && typeof condition === 'object' && !(condition instanceof Date)) {
    if ('$gte' in condition || '$lte' in condition || '$gt' in condition || '$lt' in condition) {
      const valTime = value instanceof Date ? value.getTime() : new Date(value).getTime();
      if ('$gte' in condition && valTime < new Date(condition.$gte).getTime()) return false;
      if ('$lte' in condition && valTime > new Date(condition.$lte).getTime()) return false;
      if ('$gt' in condition && valTime <= new Date(condition.$gt).getTime()) return false;
      if ('$lt' in condition && valTime >= new Date(condition.$lt).getTime()) return false;
      return true;
    }
  }
  if (condition === null) {
    return value === null || value === undefined;
  }
  if (value === null || value === undefined) {
    return false;
  }
  return String(value) === String(condition);
}

function matchesFilter(doc, filter = {}) {
  if (!filter || Object.keys(filter).length === 0) return true;
  for (const [key, val] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(val)) {
      if (!val.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$and' && Array.isArray(val)) {
      if (!val.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (!matchesCondition(doc[key], val)) return false;
  }
  return true;
}

function createQueryChain(loadRowsFn) {
  const state = {
    sortSpec: null,
    skipVal: 0,
    limitVal: null,
    populates: [],
    selectFields: null,
  };

  const chain = {
    sort(spec) {
      state.sortSpec = spec;
      return chain;
    },
    skip(n) {
      state.skipVal = Math.max(0, Number(n) || 0);
      return chain;
    },
    limit(n) {
      state.limitVal = Number(n);
      return chain;
    },
    populate(field, select) {
      state.populates.push({ field, select });
      return chain;
    },
    select(fields) {
      state.selectFields = fields;
      return chain;
    },
    lean() {
      return chain;
    },
    async exec() {
      return loadRowsFn(state);
    },
    then(onFulfilled, onRejected) {
      return chain.exec().then(onFulfilled, onRejected);
    },
  };

  return chain;
}

function makeSqliteModels() {
  const User = {
    async deleteMany(filter = {}) {
      const db = getSqliteDb();
      if (!filter || Object.keys(filter).length === 0) {
        db.exec('DELETE FROM users');
        return { acknowledged: true };
      }
      const rows = db.prepare('SELECT * FROM users').all().map(attachUserMethods);
      const delStmt = db.prepare('DELETE FROM users WHERE _id = ?');
      for (const row of rows) {
        if (matchesFilter(row, filter)) delStmt.run(row._id);
      }
      return { acknowledged: true };
    },

    async countDocuments(filter = {}) {
      const db = getSqliteDb();
      const rows = db.prepare('SELECT * FROM users').all().map(attachUserMethods);
      return rows.filter((r) => matchesFilter(r, filter)).length;
    },

    async create(input) {
      const db = getSqliteDb();
      const isArray = Array.isArray(input);
      const docs = isArray ? input : [input];
      const stmt = db.prepare(`
        INSERT INTO users (_id, name, email, password_hash, balance, pin_hash, pin_failed_attempts, pin_blocked_until, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const created = docs.map((d) => {
        const nowIso = new Date().toISOString();
        const doc = {
          _id: d._id ? String(d._id) : generateObjectId(),
          name: String(d.name).trim(),
          email: String(d.email).trim().toLowerCase(),
          password_hash: String(d.password_hash),
          balance: Number(d.balance ?? 0),
          pin_hash: d.pin_hash ?? null,
          pin_failed_attempts: Number(d.pin_failed_attempts ?? 0),
          pin_blocked_until: d.pin_blocked_until ? new Date(d.pin_blocked_until).toISOString() : null,
          created_at: d.created_at ? new Date(d.created_at).toISOString() : nowIso,
          updated_at: nowIso,
        };
        try {
          stmt.run(
            doc._id,
            doc.name,
            doc.email,
            doc.password_hash,
            doc.balance,
            doc.pin_hash,
            doc.pin_failed_attempts,
            doc.pin_blocked_until,
            doc.created_at,
            doc.updated_at
          );
        } catch (err) {
          if (String(err.message).includes('UNIQUE constraint failed: users.email')) {
            const dupErr = new Error('Duplicate email');
            dupErr.code = 11000;
            throw dupErr;
          }
          throw err;
        }
        return attachUserMethods(doc);
      });

      return isArray ? created : created[0];
    },

    find(filter = {}) {
      return createQueryChain((state) => {
        const db = getSqliteDb();
        let rows = db.prepare('SELECT * FROM users').all().map(attachUserMethods);
        rows = rows.filter((r) => matchesFilter(r, filter));

        if (state.sortSpec) {
          const entries = Object.entries(state.sortSpec);
          rows.sort((a, b) => {
            for (const [field, dir] of entries) {
              const av = a[field] instanceof Date ? a[field].getTime() : String(a[field] ?? '');
              const bv = b[field] instanceof Date ? b[field].getTime() : String(b[field] ?? '');
              if (av < bv) return dir < 0 ? 1 : -1;
              if (av > bv) return dir < 0 ? -1 : 1;
            }
            return 0;
          });
        }
        if (state.skipVal) rows = rows.slice(state.skipVal);
        if (state.limitVal !== null && state.limitVal !== undefined) rows = rows.slice(0, state.limitVal);

        if (state.selectFields) {
          const wanted = String(state.selectFields).split(/\s+/).filter(Boolean);
          rows = rows.map((r) => {
            const out = { _id: r._id };
            for (const f of wanted) {
              if (f in r) out[f] = r[f];
            }
            return out;
          });
        }
        return rows;
      });
    },

    findOne(filter = {}) {
      return createQueryChain(async (state) => {
        const rows = await User.find(filter).sort(state.sortSpec || {}).limit(1);
        return rows[0] || null;
      });
    },

    findById(id) {
      return createQueryChain(async () => {
        if (!id) return null;
        const db = getSqliteDb();
        const row = db.prepare('SELECT * FROM users WHERE _id = ?').get(String(id));
        return attachUserMethods(row);
      });
    },

    async findByIdAndUpdate(id, update = {}) {
      const db = getSqliteDb();
      const setFields = update.$set || update;
      const current = db.prepare('SELECT * FROM users WHERE _id = ?').get(String(id));
      if (!current) return null;

      const newBalance = setFields.balance !== undefined ? Number(setFields.balance) : current.balance;
      const updatedAt = new Date().toISOString();
      db.prepare('UPDATE users SET balance = ?, updated_at = ? WHERE _id = ?').run(
        newBalance,
        updatedAt,
        String(id)
      );
      return attachUserMethods(db.prepare('SELECT * FROM users WHERE _id = ?').get(String(id)));
    },
  };

  const Transaction = {
    async deleteMany(filter = {}) {
      const db = getSqliteDb();
      if (!filter || Object.keys(filter).length === 0) {
        db.exec('DELETE FROM transactions');
        return { acknowledged: true };
      }
      const rows = db.prepare('SELECT * FROM transactions').all().map(normalizeDocDates);
      const delStmt = db.prepare('DELETE FROM transactions WHERE _id = ?');
      for (const row of rows) {
        if (matchesFilter(row, filter)) delStmt.run(row._id);
      }
      return { acknowledged: true };
    },

    async create(input) {
      const db = getSqliteDb();
      const isArray = Array.isArray(input);
      const docs = isArray ? input : [input];
      const stmt = db.prepare(`
        INSERT INTO transactions (_id, seq, type, from_user, to_user, amount, fee, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const created = docs.map((d) => {
        txSeqCounter += 1;
        const doc = {
          _id: d._id ? String(d._id) : generateObjectId(),
          seq: txSeqCounter,
          type: String(d.type),
          from_user: d.from_user ? String(d.from_user) : null,
          to_user: d.to_user ? String(d.to_user) : null,
          amount: Number(d.amount),
          fee: Number(d.fee ?? 0),
          note: String(d.note ?? '').trim(),
          created_at: d.created_at ? new Date(d.created_at).toISOString() : new Date().toISOString(),
        };
        stmt.run(
          doc._id,
          doc.seq,
          doc.type,
          doc.from_user,
          doc.to_user,
          doc.amount,
          doc.fee,
          doc.note,
          doc.created_at
        );
        return normalizeDocDates(doc);
      });

      return isArray ? created : created[0];
    },

    async countDocuments(filter = {}) {
      const db = getSqliteDb();
      const rows = db.prepare('SELECT * FROM transactions').all().map(normalizeDocDates);
      return rows.filter((r) => matchesFilter(r, filter)).length;
    },

    find(filter = {}) {
      return createQueryChain((state) => {
        const db = getSqliteDb();
        let rows = db.prepare('SELECT * FROM transactions').all().map(normalizeDocDates);
        rows = rows.filter((r) => matchesFilter(r, filter));

        if (state.sortSpec) {
          const entries = Object.entries(state.sortSpec);
          rows.sort((a, b) => {
            for (const [field, dir] of entries) {
              let av;
              let bv;
              if (field === '_id') {
                av = a.seq;
                bv = b.seq;
              } else if (a[field] instanceof Date || b[field] instanceof Date) {
                av = new Date(a[field]).getTime();
                bv = new Date(b[field]).getTime();
              } else {
                av = a[field];
                bv = b[field];
              }
              if (av < bv) return dir < 0 ? 1 : -1;
              if (av > bv) return dir < 0 ? -1 : 1;
            }
            return 0;
          });
        }

        if (state.skipVal) rows = rows.slice(state.skipVal);
        if (state.limitVal !== null && state.limitVal !== undefined) rows = rows.slice(0, state.limitVal);

        if (state.populates.length > 0) {
          const users = db.prepare('SELECT _id, name, email FROM users').all();
          const userMap = new Map(users.map((u) => [String(u._id), u]));

          rows = rows.map((r) => {
            const copy = { ...r };
            for (const pop of state.populates) {
              const refId = copy[pop.field];
              if (refId) {
                copy[pop.field] = userMap.get(String(refId)) || null;
              }
            }
            return copy;
          });
        }

        return rows;
      });
    },
  };

  const MoneyRequest = {
    async deleteMany(filter = {}) {
      const db = getSqliteDb();
      if (!filter || Object.keys(filter).length === 0) {
        db.exec('DELETE FROM money_requests');
        return { acknowledged: true };
      }
      const rows = db.prepare('SELECT * FROM money_requests').all().map(normalizeDocDates);
      const delStmt = db.prepare('DELETE FROM money_requests WHERE _id = ?');
      for (const row of rows) {
        if (matchesFilter(row, filter)) delStmt.run(row._id);
      }
      return { acknowledged: true };
    },

    async countDocuments(filter = {}) {
      const db = getSqliteDb();
      const rows = db.prepare('SELECT * FROM money_requests').all().map(normalizeDocDates);
      return rows.filter((r) => matchesFilter(r, filter)).length;
    },

    async create(input) {
      const db = getSqliteDb();
      const isArray = Array.isArray(input);
      const docs = isArray ? input : [input];
      const stmt = db.prepare(`
        INSERT INTO money_requests (_id, from_user, to_user, amount, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const created = docs.map((d) => {
        const nowIso = new Date().toISOString();
        const doc = {
          _id: d._id ? String(d._id) : generateObjectId(),
          from_user: String(d.from_user),
          to_user: String(d.to_user),
          amount: Number(d.amount),
          status: String(d.status || 'pending'),
          created_at: d.created_at ? new Date(d.created_at).toISOString() : nowIso,
          updated_at: nowIso,
        };
        stmt.run(
          doc._id,
          doc.from_user,
          doc.to_user,
          doc.amount,
          doc.status,
          doc.created_at,
          doc.updated_at
        );
        return normalizeDocDates(doc);
      });

      return isArray ? created : created[0];
    },

    find(filter = {}) {
      return createQueryChain(() => {
        const db = getSqliteDb();
        return db
          .prepare('SELECT * FROM money_requests')
          .all()
          .map(normalizeDocDates)
          .filter((r) => matchesFilter(r, filter));
      });
    },
  };

  async function runSqliteTransaction(fn) {
    const db = getSqliteDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback if inactive
      }
      throw err;
    }
  }

  return { User, Transaction, MoneyRequest, runSqliteTransaction };
}

module.exports = {
  initSqliteStore,
  closeSqliteStore,
  makeSqliteModels,
};
