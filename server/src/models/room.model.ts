import mongoose, { Schema, Document, Types } from 'mongoose';

export type RoomStatus = 'active' | 'completed' | 'archived';

export interface RoomDocument extends Document {
  title: string;
  interviewerId: Types.ObjectId;
  candidateId?: Types.ObjectId; // Optional until someone joins or is assigned
  status: RoomStatus;
  inviteCode: string; // Random short string for the URL
  notes?: string; // Private interviewer notes (never sent to candidate)
  rating?: number; // 1-5 private interviewer rating (never sent to candidate)
  timerStartedAt?: Date; // Shared timer: set while running
  timerPausedMs: number; // Shared timer: accumulated elapsed time
  createdAt: Date;
  updatedAt: Date;
}

const roomSchema = new Schema<RoomDocument>(
  {
    title: { type: String, required: true, trim: true },
    interviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    candidateId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    status: {
      type: String,
      enum: ['active', 'completed', 'archived'],
      default: 'active',
    },
    inviteCode: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    notes: {
      type: String,
      select: false, // Defense in depth: never accidentally include notes in a query
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
    },
    timerStartedAt: { type: Date },
    timerPausedMs: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Room = mongoose.model<RoomDocument>('Room', roomSchema);
