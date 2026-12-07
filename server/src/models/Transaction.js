const mongoose = require('mongoose');

/**
 * Shared Transaction schema (used by Member 2 F3/F4 & Member 3 F5/F6).
 * Fields follow the project specification:
 *   transactions (type, from_user, to_user, amount, fee, created_at, note)
 */
const transactionSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['Added', 'Sent', 'Received'],
      required: true,
    },
    from_user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    to_user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    amount: {
      type: Number,
      required: true,
      min: [0.01, 'Amount must be greater than 0'],
    },
    fee: {
      type: Number,
      default: 0,
      min: [0, 'Fee cannot be negative'],
    },
    note: {
      type: String,
      default: '',
      trim: true,
      maxlength: [255, 'Note cannot exceed 255 characters'],
    },
    created_at: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'transactions',
  }
);

transactionSchema.index({ from_user: 1, created_at: -1 });
transactionSchema.index({ to_user: 1, created_at: -1 });
transactionSchema.index({ type: 1, created_at: -1 });

module.exports = mongoose.model('Transaction', transactionSchema);
