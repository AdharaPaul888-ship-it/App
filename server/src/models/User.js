const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [1, 'Name cannot be empty'],
      maxlength: [100, 'Name is too long'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    password_hash: {
      type: String,
      required: true,
    },
    balance: {
      type: Number,
      default: 0,
      min: [0, 'Balance cannot be negative'],
    },
    pin_hash: {
      type: String,
      default: null,
    },
    pin_failed_attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    pin_blocked_until: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'users',
  }
);

/**
 * Compute live PIN lock status without exposing sensitive hashes.
 * @param {Date} [now]
 */
userSchema.methods.getPinStatus = function getPinStatus(now = new Date()) {
  const blockedUntil = this.pin_blocked_until ? new Date(this.pin_blocked_until) : null;
  const remainingMs = blockedUntil ? blockedUntil.getTime() - now.getTime() : 0;
  const isBlocked = remainingMs > 0;

  return {
    hasPin: Boolean(this.pin_hash),
    failedAttempts: this.pin_failed_attempts || 0,
    isBlocked,
    blockedUntil: isBlocked ? blockedUntil.toISOString() : null,
    retryAfterSeconds: isBlocked ? Math.ceil(remainingMs / 1000) : 0,
  };
};

/**
 * Return safe user payload for API responses (strips password_hash and pin_hash).
 */
userSchema.methods.toSafeObject = function toSafeObject() {
  const pinStatus = this.getPinStatus();
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    balance: Number((this.balance ?? 0).toFixed(2)),
    ...pinStatus,
    createdAt: this.created_at,
  };
};

userSchema.set('toJSON', {
  transform(_doc, ret) {
    const hasPin = Boolean(ret.pin_hash);
    delete ret.password_hash;
    delete ret.pin_hash;
    delete ret.__v;
    ret.id = ret._id ? ret._id.toString() : undefined;
    ret.hasPin = hasPin;
    return ret;
  },
});

module.exports = mongoose.model('User', userSchema);
