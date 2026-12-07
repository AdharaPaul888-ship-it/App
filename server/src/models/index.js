const { getDbMode } = require('../config/db');
const { makeSqliteModels } = require('../config/sqliteFallback');

const MongoUser = require('./User');
const MongoTransaction = require('./Transaction');
const MongoMoneyRequest = require('./MoneyRequest');

const sqliteModels = makeSqliteModels();

function createModelProxy(getTarget) {
  return new Proxy(
    {},
    {
      get(_obj, prop) {
        const target = getTarget();
        const value = target[prop];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }
  );
}

const User = createModelProxy(() => (getDbMode() === 'sqlite' ? sqliteModels.User : MongoUser));
const Transaction = createModelProxy(() =>
  getDbMode() === 'sqlite' ? sqliteModels.Transaction : MongoTransaction
);
const MoneyRequest = createModelProxy(() =>
  getDbMode() === 'sqlite' ? sqliteModels.MoneyRequest : MongoMoneyRequest
);

async function runAtomic(fn) {
  if (getDbMode() === 'sqlite') {
    return sqliteModels.runSqliteTransaction(fn);
  }
  return fn();
}

module.exports = {
  User,
  Transaction,
  MoneyRequest,
  runAtomic,
};
