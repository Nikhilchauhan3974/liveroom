import { Schema, model, type HydratedDocument, type Model } from 'mongoose';
import bcrypt from 'bcryptjs';

export type UserRole = 'interviewer' | 'candidate';

export interface User {
  name: string;
  email: string;
  password: string; // stored as a bcrypt hash, never plain text
  role: UserRole;
  createdAt: Date;
  /** instance methods */
  comparePassword(plain: string): Promise<boolean>;
}

/**
 * Mongoose distinguishes between the TypeScript "interface" (what you
 * expect a document to look like) and the "type" (the hydrated document
 * that Mongoose actually hands you, with its extra runtime methods).
 */
export type UserDocument = HydratedDocument<User>;

const userSchema = new Schema<User, Model<User>>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    password: { type: String, required: true, minlength: 8, select: false },
    role: {
      type: String,
      enum: ['interviewer', 'candidate'] as const,
      default: 'candidate',
    },
  },
  { timestamps: true }
);

/**
 * `select: false` on `password` means Mongoose will NOT load it in normal
 * queries. The auth routes explicitly `.select('+password')` when they
 * need it. This is defence-in-depth: a leak of query code can't leak hashes.
 */

/** Hash `password` in place before every save. */
userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.comparePassword = function comparePassword(plain: string) {
  return bcrypt.compare(plain, this.password);
};

export const User = model<User>('User', userSchema);
