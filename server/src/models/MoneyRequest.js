const mongoose = require('mongoose');

/**
 * Shared MoneyRequest schema (from project specification).
 * Fields: money_requests (from_user, to_user, amount, status)
 */
const moneyRequestSchema = new mongoose.Schema(
  {
    from_user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    to_user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: [0.01, 'Amount must be greater than 0'],
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled'],
      default: 'pending',
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'money_requests',
  }
);

moneyRequestSchema.index({ from_user: 1, to_user: 1, status: 1 });

module.exports = mongoose.model('MoneyRequest', moneyRequestSchema);
