const { User, Transaction, runAtomic } = require('../models');

const MIN_ADD_POISHA = 10 * 100;         // 10.00 BDT
const MAX_ADD_POISHA = 10000 * 100;      // 10,000.00 BDT
const DAILY_ADD_LIMIT_POISHA = 20000 * 100; // 20,000.00 BDT
const STATEMENT_PAGE_SIZE = 10;

function createHttpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function poishaToBdt(poisha) {
  return Number((poisha / 100).toFixed(2));
}

function formatBdt(poisha) {
  return (poisha / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatLocalDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function getLocalDayBounds(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
  return { start, end };
}

function parseDateBoundary(dateStr, fieldLabel, isEnd = false) {
  if (dateStr === undefined || dateStr === null || String(dateStr).trim() === '') {
    return null;
  }
  const normalized = String(dateStr).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw createHttpError(400, `${fieldLabel} must be in YYYY-MM-DD format.`, 'INVALID_DATE');
  }
  const [y, m, d] = normalized.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() + 1 !== m ||
    probe.getUTCDate() !== d
  ) {
    throw createHttpError(400, `${fieldLabel} is not a valid calendar date.`, 'INVALID_DATE');
  }

  return {
    normalized,
    date: isEnd
      ? new Date(y, m - 1, d, 23, 59, 59, 999)
      : new Date(y, m - 1, d, 0, 0, 0, 0),
  };
}

function parseAddMoneyAmount(rawAmount) {
  if (
    rawAmount === null ||
    rawAmount === undefined ||
    typeof rawAmount === 'boolean' ||
    typeof rawAmount === 'object'
  ) {
    throw createHttpError(400, 'Please enter a valid amount between 10 and 10,000 BDT.', 'INVALID_AMOUNT');
  }

  const str = String(rawAmount).trim();
  if (!str) {
    throw createHttpError(400, 'Amount is required.', 'INVALID_AMOUNT');
  }

  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    throw createHttpError(400, 'Please enter a valid numeric amount.', 'INVALID_AMOUNT');
  }

  if (str.startsWith('-')) {
    throw createHttpError(400, 'Amount must be between 10 and 10,000 BDT.', 'INVALID_AMOUNT');
  }

  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw createHttpError(400, 'Amount can have at most 2 decimal places.', 'INVALID_DECIMALS');
  }

  const [intPart, decPart = ''] = str.split('.');
  const poisha = Number(intPart) * 100 + Number(decPart.padEnd(2, '0'));

  if (!Number.isSafeInteger(poisha) || poisha < MIN_ADD_POISHA || poisha > MAX_ADD_POISHA) {
    throw createHttpError(400, 'Amount must be between 10 and 10,000 BDT.', 'OUT_OF_RANGE');
  }

  return poisha;
}

function normalizeStatementType(rawType) {
  if (rawType === undefined || rawType === null || String(rawType).trim() === '') {
    return 'All';
  }
  const normalized = String(rawType).trim().toLowerCase();
  const map = {
    all: 'All',
    added: 'Added',
    sent: 'Sent',
    received: 'Received',
  };
  if (!map[normalized]) {
    throw createHttpError(400, 'Filter type must be All, Added, Sent, or Received.', 'INVALID_FILTER_TYPE');
  }
  return map[normalized];
}

async function computeDailyAddStats(userId, now = new Date()) {
  const { start, end } = getLocalDayBounds(now);
  const todayAdded = await Transaction.find({
    type: 'Added',
    to_user: userId,
    created_at: { $gte: start, $lte: end },
  }).lean();

  const addedPoisha = todayAdded.reduce((sum, tx) => sum + Math.round(Number(tx.amount) * 100), 0);
  const remainingPoisha = Math.max(0, DAILY_ADD_LIMIT_POISHA - addedPoisha);

  return {
    date: formatLocalDate(now),
    dailyLimit: poishaToBdt(DAILY_ADD_LIMIT_POISHA),
    addedToday: poishaToBdt(addedPoisha),
    remainingToday: poishaToBdt(remainingPoisha),
    addedPoisha,
    remainingPoisha,
  };
}

/**
 * Get current user's wallet overview + today's Add Money limit progress.
 */
async function getWalletSummary(req, res, next) {
  try {
    const userId = req.user._id.toString();
    const daily = await computeDailyAddStats(userId);

    return res.status(200).json({
      user: req.user.toSafeObject(),
      dailyAddMoney: {
        date: daily.date,
        dailyLimit: daily.dailyLimit,
        addedToday: daily.addedToday,
        remainingToday: daily.remainingToday,
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * F3: Add money (10 to 10,000 BDT, max 2 decimals, max 20,000 BDT/day).
 */
async function addMoney(req, res, next) {
  try {
    const amountPoisha = parseAddMoneyAmount(req.body?.amount);
    const cleanNote = String(req.body?.note ?? '').trim().slice(0, 255) || 'Wallet top-up';
    const userId = req.user._id.toString();
    const now = new Date();

    const result = await runAtomic(async () => {
      const user = await User.findById(userId);
      if (!user) {
        throw createHttpError(404, 'User account not found.', 'USER_NOT_FOUND');
      }

      const daily = await computeDailyAddStats(userId, now);
      if (daily.addedPoisha + amountPoisha > DAILY_ADD_LIMIT_POISHA) {
        throw createHttpError(
          400,
          `Daily add money limit of 20,000.00 BDT exceeded. Added today: ${formatBdt(daily.addedPoisha)} BDT, remaining today: ${formatBdt(daily.remainingPoisha)} BDT.`,
          'DAILY_ADD_LIMIT_EXCEEDED'
        );
      }

      const currentBalancePoisha = Math.round(Number(user.balance || 0) * 100);
      const newBalance = poishaToBdt(currentBalancePoisha + amountPoisha);
      const addedAmount = poishaToBdt(amountPoisha);

      user.balance = newBalance;
      await user.save();

      const tx = await Transaction.create({
        type: 'Added',
        from_user: null,
        to_user: user._id,
        amount: addedAmount,
        fee: 0,
        note: cleanNote,
        created_at: now,
      });

      const newAddedTodayPoisha = daily.addedPoisha + amountPoisha;
      const newRemainingPoisha = Math.max(0, DAILY_ADD_LIMIT_POISHA - newAddedTodayPoisha);

      return {
        message: `${formatBdt(amountPoisha)} BDT added to your wallet.`,
        user: user.toSafeObject(),
        dailyAddMoney: {
          date: daily.date,
          dailyLimit: poishaToBdt(DAILY_ADD_LIMIT_POISHA),
          addedToday: poishaToBdt(newAddedTodayPoisha),
          remainingToday: poishaToBdt(newRemainingPoisha),
        },
        transaction: {
          id: tx._id.toString(),
          type: 'Added',
          amount: addedAmount,
          fee: 0,
          signedAmount: addedAmount,
          counterpartyName: 'Wallet Top-up',
          counterpartyEmail: null,
          note: cleanNote,
          createdAt: tx.created_at,
        },
      };
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

/**
 * F4: Statement and filters (newest first, Added/Sent/Received, type + date range, 10 rows/page).
 * Other users' transactions never appear.
 */
async function getStatement(req, res, next) {
  try {
    const userId = req.user._id;
    const filterType = normalizeStatementType(req.query.type);
    const parsedStart = parseDateBoundary(req.query.startDate, 'Start date', false);
    const parsedEnd = parseDateBoundary(req.query.endDate, 'End date', true);

    if (parsedStart && parsedEnd && parsedStart.normalized > parsedEnd.normalized) {
      throw createHttpError(400, 'Start date cannot be after end date.', 'INVALID_DATE_RANGE');
    }

    const pageParam = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isInteger(pageParam) || pageParam < 1) {
      throw createHttpError(400, 'Page must be a positive integer.', 'INVALID_PAGE');
    }

    let query;
    if (filterType === 'Added') {
      query = { type: 'Added', to_user: userId };
    } else if (filterType === 'Sent') {
      query = { type: 'Sent', from_user: userId };
    } else if (filterType === 'Received') {
      query = { type: 'Received', to_user: userId };
    } else {
      query = {
        $or: [
          { type: 'Added', to_user: userId },
          { type: 'Sent', from_user: userId },
          { type: 'Received', to_user: userId },
        ],
      };
    }

    if (parsedStart || parsedEnd) {
      query.created_at = {};
      if (parsedStart) query.created_at.$gte = parsedStart.date;
      if (parsedEnd) query.created_at.$lte = parsedEnd.date;
    }

    const totalRows = await Transaction.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalRows / STATEMENT_PAGE_SIZE));
    const offset = (pageParam - 1) * STATEMENT_PAGE_SIZE;

    const rows = await Transaction.find(query)
      .sort({ created_at: -1, _id: -1 })
      .skip(offset)
      .limit(STATEMENT_PAGE_SIZE)
      .populate('from_user', 'name email')
      .populate('to_user', 'name email')
      .lean();

    const transactions = rows.map((row) => {
      const amount = Number(Number(row.amount).toFixed(2));
      const fee = Number(Number(row.fee || 0).toFixed(2));

      if (row.type === 'Added') {
        return {
          id: row._id.toString(),
          type: 'Added',
          amount,
          fee,
          signedAmount: amount,
          counterpartyName: 'Wallet Top-up',
          counterpartyEmail: null,
          note: row.note || '',
          createdAt: row.created_at,
        };
      }

      if (row.type === 'Sent') {
        return {
          id: row._id.toString(),
          type: 'Sent',
          amount,
          fee,
          signedAmount: Number((-(amount + fee)).toFixed(2)),
          counterpartyName: row.to_user?.name || 'Unknown user',
          counterpartyEmail: row.to_user?.email || null,
          note: row.note || '',
          createdAt: row.created_at,
        };
      }

      return {
        id: row._id.toString(),
        type: 'Received',
        amount,
        fee,
        signedAmount: amount,
        counterpartyName: row.from_user?.name || 'Unknown user',
        counterpartyEmail: row.from_user?.email || null,
        note: row.note || '',
        createdAt: row.created_at,
      };
    });

    return res.status(200).json({
      filters: {
        type: filterType,
        startDate: parsedStart ? parsedStart.normalized : null,
        endDate: parsedEnd ? parsedEnd.normalized : null,
      },
      pagination: {
        page: pageParam,
        pageSize: STATEMENT_PAGE_SIZE,
        totalRows,
        totalPages,
        hasPrevPage: pageParam > 1,
        hasNextPage: pageParam < totalPages,
      },
      transactions,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  MIN_ADD_POISHA,
  MAX_ADD_POISHA,
  DAILY_ADD_LIMIT_POISHA,
  STATEMENT_PAGE_SIZE,
  formatLocalDate,
  getWalletSummary,
  addMoney,
  getStatement,
};
