import mongoose, { Schema, Document, Types } from 'mongoose';

export type RoomStatus = 'pending' | 'upcoming' | 'live' | 'completed';

/** Nested shared-timer subdocument (the live source of truth for the timer). */
export interface TimerDocument {
  isRunning: boolean;
  startedAt?: Date;
  pausedMs: number;
}

export interface RoomDocument extends Document {
  title: string;
  purpose: string;
  scheduledAt: Date;
  durationMinutes: number;
  eligibility: {
    camera: boolean;
    audio: boolean;
    screenShare: boolean;
  };
  allowedEmails: string[];
  ownerId?: Types.ObjectId; // alias of interviewerId for new documents
  interviewerId: Types.ObjectId; // the room's owner/creator (an interviewer)
  candidateId?: Types.ObjectId; // assigned candidate seat
  participants: Types.ObjectId[]; // everyone who has joined (owner included)
  startRequestedByCandidate: boolean;
  code: string; // optional short display code (distinct from the invite secret)
  inviteCode: string; // Random short string for the URL — the room's secret
  language: string; // active editor language ('javascript' | 'typescript' | ...)
  status: RoomStatus;
  notes?: string; // Private interviewer notes (never sent to candidate)
  rating?: number; // 1-5 private interviewer rating (never sent to candidate)
  timer: TimerDocument; // nested live timer state
  // Legacy flat timer fields (pre-nested migration; read once, then upgraded):
  timerStartedAt?: Date;
  timerPausedMs: number;
  createdAt: Date;
  updatedAt: Date;
}

const timerSchema = new Schema<TimerDocument>(
  {
    isRunning: { type: Boolean, default: false },
    startedAt: { type: Date },
    pausedMs: { type: Number, default: 0 },
  },
  { _id: false }
);

const roomSchema = new Schema<RoomDocument>(
  {
    title: { type: String, required: true, trim: true },
    purpose: { type: String, required: true, trim: true },
    scheduledAt: { type: Date, required: true },
    durationMinutes: { type: Number, default: 60 },
    eligibility: {
      camera: { type: Boolean, default: true },
      audio: { type: Boolean, default: true },
      screenShare: { type: Boolean, default: true },
    },
    allowedEmails: { type: [String], default: [] },
    interviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    candidateId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    participants: { type: [Schema.Types.ObjectId], ref: 'User', default: [], index: true },
    startRequestedByCandidate: { type: Boolean, default: false },
    code: { type: String, default: '' },
    language: { type: String, default: 'javascript' },
    status: {
      type: String,
      enum: ['pending', 'upcoming', 'live', 'completed'],
      default: 'pending',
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
    timer: { type: timerSchema, default: () => ({ isRunning: false, pausedMs: 0 }) },
    // Legacy flat fields (kept for existing production documents):
    timerStartedAt: { type: Date },
    timerPausedMs: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Room = mongoose.model<RoomDocument>('Room', roomSchema);
