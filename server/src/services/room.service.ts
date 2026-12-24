import { Types } from 'mongoose';
import { Room, type RoomDocument, type RoomStatus } from '../models/room.model';
import { Message } from '../models/message.model';
import { AppError } from '../utils/appError';

/**
 * Room service — all business logic for rooms, notes and chat.
 *
 * Controllers stay thin: they hand over IDs and validated input; every
 * rule ("only participants can read this", "notes are interviewer-only")
 * is enforced HERE. Authorization is checked twice: the middleware proves
 * "who are you" (JWT), the service proves "what may you do" (room rules).
 */

/**
 * Generate a short, URL-safe invite code.
 * Timestamp + random suffix, base36 — short, human-shareable, low collision.
 */
function generateInviteCode(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${ts}${rand}`;
}

export async function createRoom(interviewerId: string, title: string): Promise<RoomDocument> {
  const room = await Room.create({
    title,
    interviewerId,
    inviteCode: generateInviteCode(),
    status: 'active',
  });
  return room;
}

/**
 * Public lookup by invite code — the invite code is the room's password.
 * Populates both users so the join page can show "Interview: X".
 */
export async function findByInviteCode(inviteCode: string): Promise<RoomDocument | null> {
  return Room.findOne({ inviteCode })
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
}

export async function findByIdForAuth(roomId: string): Promise<RoomDocument | null> {
  return Room.findById(roomId)
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
}

export async function listByInterviewer(interviewerId: string): Promise<RoomDocument[]> {
  return Room.find({ interviewerId }).sort({ createdAt: -1 });
}

export async function listByCandidate(candidateId: string): Promise<RoomDocument[]> {
  return Room.find({ candidateId }).sort({ createdAt: -1 });
}

/**
 * Candidate claims the seat. Idempotent: re-joining is a no-op.
 * A room holds exactly one candidate — a second candidate gets a 409.
 */
export async function joinRoom(roomId: string, candidateId: string): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (room.status !== 'active') throw AppError.conflict('This room is no longer accepting participants');
  if (room.candidateId && !room.candidateId.equals(candidateId)) {
    throw AppError.conflict('This room already has a candidate');
  }
  if (!room.candidateId) {
    room.candidateId = new Types.ObjectId(candidateId);
    await room.save();
  }
  const populated = await Room.findById(room._id)
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
  if (!populated) throw AppError.notFound('Room not found');
  return populated;
}

/** Only the interviewer can move a room to completed/archived. */
export async function updateStatus(roomId: string, userId: string, status: RoomStatus): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can change room status');
  room.status = status;
  await room.save();
  return room;
}

/**
 * Private notes. `notes` is `select: false`, so a plain findById would
 * omit it even after a bug; we explicitly opt back in with '+notes'.
 */
export async function setNotes(roomId: string, userId: string, notes: string): Promise<RoomDocument> {
  const room = await Room.findById(roomId).select('+notes');
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can edit notes');
  room.notes = notes;
  await room.save();
  // Return WITHOUT notes to keep the response shape identical for the UI.
  const clean = await Room.findById(roomId);
  return clean!;
}

export async function getNotes(roomId: string, userId: string): Promise<string> {
  const room = await Room.findById(roomId).select('+notes');
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can view notes');
  return room.notes ?? '';
}

/**
 * Central participation check — used by chat endpoints and socket events.
 * Works on both raw and populated room docs.
 * Checks interviewerId, candidateId, then denies with debug log.
 */
export function assertParticipant(room: RoomDocument, userId: string): void {
  // 1. Check if the user is the room creator (interviewer)
  const interviewerId = String(room.interviewerId);
  if (userIdsMatch(interviewerId, userId)) {
    console.debug('assertParticipant: owner check passed for room', room._id);
    return;
  }

  // 2. Check candidateId
  const asObj = room as unknown as Record<string, any>;
  const cand = asObj.candidateId ? String(asObj.candidateId._id ?? asObj.candidateId) : undefined;
  if (cand !== undefined && userIdsMatch(cand, userId)) {
    console.debug('assertParticipant: candidate check passed for room', room._id);
    return;
  }

  // 3. String-level fallback match
  if (userIdsMatch(interviewerId, userId)) {
    console.debug('assertParticipant: interviewer string match passed for room', room._id);
    return;
  }
  if (cand !== undefined && userIdsMatch(cand, userId)) {
    console.debug('assertParticipant: candidate string match passed for room', room._id);
    return;
  }

  // 4. Denied — log warning with key fields (no secrets) for debugging
  console.debug(
    'assertParticipant: DENIED — room.id=%s interviewerId=%s userId=%s',
    room._id,
    interviewerId,
    userId
  );
  throw AppError.forbidden('You are not a participant in this room');
}

function userIdsMatch(a: string, b: string): boolean {
  // Safely extract string ID, handling: string, ObjectId instance, populated { _id }, null/undefined
  const safeString = (val: unknown): string => {
    if (typeof val === 'string') return val;
    if (val && typeof val === 'object' && '_id' in val && val._id != null) {
      // Populated Mongoose doc or ObjectId instance — String() gives hex string or "object Object"
      const id = String((val as { _id: unknown })._id);
      // If it's "object Object" we fall through to the hex string check below
      if (/^[0-9a-fA-F]{24}$/.test(id)) return id;
    }
    return String(val ?? '');
  };

  const astr = safeString(a);
  const bstr = safeString(b);
  // Compare as strings first (handles case where one is already a hex string)
  if (astr === bstr) return true;
  // Try ObjectId comparison only if both look like 24-char hex strings
  if (/^[0-9a-fA-F]{24}$/.test(astr) && /^[0-9a-fA-F]{24}$/.test(bstr)) {
    try {
      return new Types.ObjectId(astr).equals(new Types.ObjectId(bstr));
    } catch {
      return false;
    }
  }
  return false;
}

export async function addMessage(roomId: string, senderId: string, text: string) {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  assertParticipant(room, senderId);
  const message = await Message.create({ roomId, senderId, text });
  return message.populate('senderId', 'name email');
}

/**
 * Chat history, newest-first, cursor-paginated (`before` = timestamp of the
 * oldest message you already have). The client loads the first page on
 * mount and uses it for reconnection; live messages come over the socket.
 */
export async function getMessages(
  roomId: string,
  userId: string,
  limit: number,
  before?: Date
) {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  assertParticipant(room, userId);
  const query: Record<string, unknown> = { roomId };
  if (before) query.createdAt = { $lt: before };
  return Message.find(query)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('senderId', 'name email')
    .lean();
}

/**
 * Shared interview timer. The SERVER is the source of truth:
 *   timerStartedAt — set while running (elapsed = now - startedAt + pausedMs)
 *   timerPausedMs  — accumulated time from previous run segments
 * Any client (including a reconnecting one) can compute the same elapsed
 * value from these two fields, so the timer survives drops and rejoins.
 */
export interface TimerState {
  isRunning: boolean;
  startedAt: string | null; // ISO timestamp of the current run segment
  pausedMs: number; // accumulated paused/elapsed time from earlier segments
}

function timerState(room: RoomDocument): TimerState {
  return {
    isRunning: room.timerStartedAt != null,
    startedAt: room.timerStartedAt ? room.timerStartedAt.toISOString() : null,
    pausedMs: room.timerPausedMs ?? 0,
  };
}

/** Participants (both roles) can read the timer — they both see it tick. */
export async function getTimer(roomId: string, userId: string): Promise<TimerState> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  assertParticipant(room, userId);
  return timerState(room);
}

/** Only the interviewer controls the timer. Start is idempotent. */
export async function startTimer(roomId: string, userId: string): Promise<TimerState> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can control the timer');
  if (!room.timerStartedAt) {
    room.timerStartedAt = new Date();
    await room.save();
  }
  return timerState(room);
}

/** Stop accumulates the current segment into pausedMs and clears startedAt. */
export async function stopTimer(roomId: string, userId: string): Promise<TimerState> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can control the timer');
  if (room.timerStartedAt) {
    room.timerPausedMs = (room.timerPausedMs ?? 0) + (Date.now() - room.timerStartedAt.getTime());
    room.timerStartedAt = undefined;
    await room.save();
  }
  return timerState(room);
}

/** Reset clears everything — back to 00:00:00, stopped. */
export async function resetTimer(roomId: string, userId: string): Promise<TimerState> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can control the timer');
  room.timerStartedAt = undefined;
  room.timerPausedMs = 0;
  await room.save();
  return timerState(room);
}

/**
 * Private interviewer rating (1-5). Like notes, it is interviewer-only and
 * must never be returned to the candidate.
 */
export async function getRating(roomId: string, userId: string): Promise<number | undefined> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can view rating');
  return room.rating;
}

export async function setRating(roomId: string, userId: string, rating: number): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can set rating');
  room.rating = rating;
  await room.save();
  return room;
}
