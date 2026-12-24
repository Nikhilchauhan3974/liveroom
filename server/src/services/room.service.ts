import { Types } from 'mongoose';
import { Room, type RoomDocument, type RoomStatus } from '../models/room.model';
import { Message } from '../models/message.model';
import { AppError } from '../utils/appError';

/** Generate a short, URL-safe invite code. */
function generateInviteCode(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${ts}${rand}`;
}

/** Timer state helper. */
function timerState(room: RoomDocument) {
  return {
    isRunning: room.timerStartedAt != null,
    startedAt: room.timerStartedAt ? room.timerStartedAt.toISOString() : null,
    pausedMs: room.timerPausedMs ?? 0,
  };
}

/**
 * Safely extract string ID, handling: string, ObjectId instance,
 * populated { _id }, plain { id }, null/undefined. Never throws BSONError.
 */
function safeStringId(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && '_id' in val && val._id != null) {
    const id = String((val as { _id: unknown })._id);
    if (/^[0-9a-fA-F]{24}$/.test(id)) return id;
  }
  return String(val ?? '');
}

function userIdsMatch(a: string, b: string): boolean {
  const astr = safeStringId(a);
  const bstr = safeStringId(b);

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

/** Check if user can participate in a room. */
function userCanParticipate(room: RoomDocument, userId: string, userEmail?: string): boolean {
  // Room owner (interviewer) always participates
  if (userIdsMatch(String(room.interviewerId), userId)) return true;

  // Assigned candidate participates
  const candidateId = (room as unknown as { candidateId?: Types.ObjectId }).candidateId;
  if (candidateId && userIdsMatch(String(candidateId), userId)) return true;

  // Check allowedEmails (case-insensitive)
  const allowedEmails = (room as unknown as { allowedEmails: string[] }).allowedEmails || [];
  const lower = userEmail?.toLowerCase();
  if (lower && allowedEmails.some((e) => e.toLowerCase() === lower)) return true;

  return false;
}

/** Central participation check — used by chat endpoints and socket events. */
export function assertParticipant(room: RoomDocument, userId: string, userEmail?: string): void {
  if (!userCanParticipate(room, userId, userEmail)) {
    console.debug(
      'assertParticipant: DENIED — room._id=%s interviewerId=%s userId=%s userEmail=%s',
      room._id,
      String(room.interviewerId),
      userId,
      userEmail
    );
    throw AppError.forbidden('You are not a participant in this room');
  }
}

/** Create a new room. */
export async function createRoom(
  interviewerId: string,
  title: string,
  purpose: string,
  scheduledAt: string,
  durationMinutes: number,
  eligibility: { camera?: boolean; audio?: boolean; screenShare?: boolean },
  allowedEmails: string[],
  inviteCode?: string
): Promise<RoomDocument> {
  const room = await Room.create({
    title,
    purpose,
    interviewerId: new Types.ObjectId(interviewerId),
    scheduledAt: new Date(scheduledAt),
    durationMinutes: durationMinutes ?? 60,
    eligibility: eligibility
      ? {
          camera: eligibility.camera ?? true,
          audio: eligibility.audio ?? true,
          screenShare: eligibility.screenShare ?? true,
        }
      : { camera: true, audio: true, screenShare: true },
    allowedEmails: allowedEmails ?? [],
    inviteCode: inviteCode ?? generateInviteCode(),
    status: 'pending',
  });
  return room;
}

/** Public lookup by invite code — the invite code is the room's password. */
export async function findByInviteCode(inviteCode: string): Promise<RoomDocument | null> {
  return Room.findOne({ inviteCode })
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
}

/** List rooms by interviewer. */
export async function listByInterviewer(interviewerId: string): Promise<RoomDocument[]> {
  return Room.find({ interviewerId }).sort({ createdAt: -1 });
}

/** List rooms by candidate. */
export async function listByCandidate(candidateId: string): Promise<RoomDocument[]> {
  const allRooms = await Room.find({});
  return allRooms
    .filter((room) => {
      const candidate = (room as unknown as { candidateId?: Types.ObjectId }).candidateId;
      return candidate ? String(candidate) === candidateId : false;
    })
    .sort((a, b) => {
      const aDate = a.scheduledAt?.getTime() ?? 0;
      const bDate = b.scheduledAt?.getTime() ?? 0;
      return aDate - bDate;
    });
}

/** Find room by ID for auth checks. */
export async function findByIdForAuth(roomId: string): Promise<RoomDocument | null> {
  return Room.findById(roomId)
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
}

/** Candidate claims the seat. Idempotent: re-joining is a no-op. */
export async function joinRoom(roomId: string, candidateId: string): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (room.status === 'completed') throw AppError.conflict('This room is no longer accepting participants');

  // If there's already a candidate and it's not this user, conflict
  const asObj = room as unknown as Record<string, any>;
  if (asObj.candidateId && !asObj.candidateId.equals(new Types.ObjectId(candidateId))) {
    throw AppError.conflict('This room already has a candidate');
  }

  if (!asObj.candidateId) {
    asObj.candidateId = new Types.ObjectId(candidateId);
    await room.save();
  }
  const populated = await Room.findById(room._id)
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
  if (!populated) throw AppError.notFound('Room not found');
  return populated;
}

/** Update room status. */
export async function updateStatus(
  roomId: string,
  userId: string,
  status: RoomStatus,
  userEmail?: string
): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');

  // Always allow the interviewer
  const interviewerId = String(room.interviewerId);
  if (userIdsMatch(interviewerId, userId)) {
    room.status = status;
    await room.save();
    return room;
  }

  // Check if candidate
  const asObj = room as unknown as Record<string, any>;
  const cand = asObj.candidateId ? String(asObj.candidateId._id ?? asObj.candidateId) : undefined;
  if (cand !== undefined && userIdsMatch(cand, userId)) {
    room.status = status;
    await room.save();
    return room;
  }

  // Check allowedEmails
  const allowedEmails = (room as unknown as { allowedEmails: string[] }).allowedEmails || [];
  if (userEmail && allowedEmails.includes(userEmail)) {
    room.status = status;
    await room.save();
    return room;
  }

  throw AppError.forbidden('Only the interviewer can change room status');
}

/** Private notes. `notes` is `select: false`, so a plain findById would
 * omit it even after a bug; we explicitly opt back in with '+notes'.
 */
export async function setNotes(
  roomId: string,
  userId: string,
  notes: string,
  userEmail?: string
): Promise<RoomDocument> {
  const room = await Room.findById(roomId).select('+notes');
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('You are not a participant in this room');
  room.notes = notes;
  await room.save();
  // Return WITHOUT notes to keep the response shape identical for the UI.
  const clean = await Room.findById(roomId);
  if (!clean) throw AppError.notFound('Room not found');
  return clean;
}

export async function getNotes(roomId: string, userId: string, userEmail?: string): Promise<string> {
  const room = await Room.findById(roomId).select('+notes');
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('You are not a participant in this room');
  return room.notes ?? '';
}

/** Get timer state (read-only). */
export async function getTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Not a participant');
  return timerState(room);
}

/** Only the interviewer controls the timer. Start is idempotent. */
export async function startTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Not a participant');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can control the timer');
  if (!room.timerStartedAt) {
    room.timerStartedAt = new Date();
    await room.save();
  }
  return timerState(room);
}

/** Stop accumulates the current segment into pausedMs and clears startedAt. */
export async function stopTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Not a participant');
  if (room.interviewerId.equals(userId)) {
    if (room.timerStartedAt) {
      room.timerPausedMs = (room.timerPausedMs ?? 0) + (Date.now() - room.timerStartedAt.getTime());
      room.timerStartedAt = undefined;
      await room.save();
    }
  }
  return timerState(room);
}

/** Reset clears everything — back to 00:00:00, stopped. */
export async function resetTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Not a participant');
  if (!room.interviewerId.equals(userId)) throw AppError.forbidden('Only the interviewer can control the timer');
  room.timerStartedAt = undefined;
  room.timerPausedMs = 0;
  await room.save();
  return timerState(room);
}

/** Private interviewer rating (1-5). Like notes, it is interviewer-only and
 * must never be returned to the candidate.
 */
export async function getRating(roomId: string, userId: string, userEmail?: string): Promise<number | undefined> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Only the interviewer can view rating');
  return room.rating;
}

export async function setRating(
  roomId: string,
  userId: string,
  rating: number,
  userEmail?: string
): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Only the interviewer can set rating');
  room.rating = rating;
  await room.save();
  return room;
}

/** Candidate requests to start the interview. */
export async function requestStart(roomId: string, candidateId: string, userEmail?: string): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, candidateId, userEmail)) throw AppError.forbidden('Not a participant');

  // Mark that a candidate has requested start
  (room as unknown as Record<string, any>).startRequestedByCandidate = true;
  await room.save();

  const populated = await Room.findById(room._id)
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
  if (!populated) throw AppError.notFound('Room not found');
  return populated;
}

/** Get chat history with pagination. */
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

/** Add a chat message. */
export async function addMessage(roomId: string, senderId: string, text: string) {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  assertParticipant(room, senderId);
  const message = await Message.create({ roomId, senderId, text });
  return message.populate('senderId', 'name email');
}
