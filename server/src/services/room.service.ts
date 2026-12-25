import { Types } from 'mongoose';
import { Room, type RoomDocument, type RoomStatus, type TimerDocument } from '../models/room.model';
import { Message } from '../models/message.model';
import { User } from '../models/user.model';
import { AppError } from '../utils/appError';
import { getSocketBus } from '../socketBus';

/** Generate a short, URL-safe invite code. */
function generateInviteCode(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${ts}${rand}`;
}

/**
 * Timer state helper. New documents use the nested `timer` subdocument;
 * pre-existing production documents still carry the flat
 * `timerStartedAt`/`timerPausedMs` fields — migrated on first write.
 */
function timerState(room: RoomDocument): { isRunning: boolean; startedAt: string | null; pausedMs: number } {
  const t: TimerDocument | undefined = room.timer;
  if (t && t.isRunning !== undefined) {
    return {
      isRunning: t.isRunning,
      startedAt: t.startedAt ? new Date(t.startedAt).toISOString() : null,
      pausedMs: t.pausedMs ?? 0,
    };
  }
  return {
    isRunning: room.timerStartedAt != null,
    startedAt: room.timerStartedAt ? room.timerStartedAt.toISOString() : null,
    pausedMs: room.timerPausedMs ?? 0,
  };
}

function normalizeTimer(room: RoomDocument): TimerDocument {
  const t = room.timer as TimerDocument;
  if (t && t.isRunning !== undefined) {
    return {
      isRunning: t.isRunning,
      startedAt: t.startedAt ? new Date(t.startedAt) : room.timerStartedAt ? new Date(room.timerStartedAt) : undefined,
      pausedMs: t.pausedMs ?? 0,
    };
  }
  return {
    isRunning: room.timerStartedAt != null,
    startedAt: room.timerStartedAt ? new Date(room.timerStartedAt) : undefined,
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

/**
 * Check if user can participate in a room:
 *   - the owner (interviewer)
 *   - anyone in `participants`
 *   - the assigned candidate seat
 *   - anyone whose email is in `allowedEmails` (case-insensitive)
 */
function userCanParticipate(room: RoomDocument, userId: string, userEmail?: string): boolean {
  if (userIdsMatch(String(room.interviewerId), userId)) return true;

  const parts = room.participants ?? [];
  for (const p of parts) {
    if (userIdsMatch(String(p), userId)) return true;
  }

  const candidateId = room.candidateId;
  if (candidateId && userIdsMatch(String(candidateId), userId)) return true;

  const allowedEmails = room.allowedEmails || [];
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

/** Create a new room. The creator is the owner AND the first participant. */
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
  const uid = new Types.ObjectId(interviewerId);
  const room = await Room.create({
    title,
    purpose,
    interviewerId: uid,
    ownerId: uid,
    scheduledAt: new Date(scheduledAt),
    durationMinutes: durationMinutes ?? 60,
    eligibility: eligibility
      ? {
          camera: eligibility.camera ?? true,
          audio: eligibility.audio ?? true,
          screenShare: eligibility.screenShare ?? true,
        }
      : { camera: true, audio: true, screenShare: true },
    allowedEmails: (allowedEmails ?? []).map((e) => e.toLowerCase()),
    participants: [uid],
    startRequestedByCandidate: false,
    language: 'javascript',
    inviteCode: inviteCode ?? generateInviteCode(),
    status: 'pending',
    timer: { isRunning: false, pausedMs: 0 },
  });
  return room;
}

/** Public lookup by invite code — the invite code is the room's password. */
export async function findByInviteCode(inviteCode: string): Promise<RoomDocument | null> {
  return Room.findOne({ inviteCode: inviteCode.toUpperCase().trim() })
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email');
}

/**
 * `GET /rooms/me` — one query for everything the user belongs to:
 * owned rooms, rooms where they're a participant, and rooms whose
 * `allowedEmails` list includes their email.
 */
export async function listMyRooms(userId: string, userEmail?: string): Promise<RoomDocument[]> {
  const uid = new Types.ObjectId(userId);
  const or: Record<string, unknown>[] = [{ interviewerId: uid }, { participants: uid }];
  if (userEmail) {
    or.push({ allowedEmails: userEmail }, { allowedEmails: userEmail.toLowerCase() });
  }
  const rooms = await Room.find({ $or: or })
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email')
    .populate('participants', 'name email role')
    .sort({ scheduledAt: 1 });

  // Case-insensitive email match (the query above is case-sensitive).
  return rooms.filter((room) => userCanParticipate(room, userId, userEmail));
}

/** Find room by ID for auth checks. */
export async function findByIdForAuth(roomId: string): Promise<RoomDocument | null> {
  return Room.findById(roomId)
    .populate('interviewerId', 'name email')
    .populate('candidateId', 'name email')
    .populate('participants', 'name email role');
}

/**
 * Join by invite code: claim the candidate seat AND add the user to
 * `participants` (idempotent — re-joining is a no-op).
 */
export async function joinByInviteCode(
  inviteCode: string,
  userId: string,
  userEmail?: string
): Promise<RoomDocument> {
  const room = await Room.findOne({ inviteCode: inviteCode.toUpperCase().trim() });
  if (!room) throw AppError.notFound('Room not found');
  if (room.status === 'completed') throw AppError.conflict('This room is no longer accepting participants');

  const uid = new Types.ObjectId(userId);
  const parts: unknown[] = room.participants ?? [];
  const already = parts.some((p) => userIdsMatch(String(p), userId));
  if (!already) room.participants = [...(parts as Types.ObjectId[]), uid];
  if (!room.candidateId) room.candidateId = uid;
  await room.save();

  const populated = await findByIdForAuth(String(room._id));
  if (!populated) throw AppError.notFound('Room not found');
  // Safety: the joining user is now a participant by construction.
  assertParticipant(populated, userId, userEmail);
  return populated;
}

/**
 * Legacy `POST /:roomId/join` — claim the seat by room ID.
 */
export async function joinRoom(roomId: string, userId: string, userEmail?: string): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (room.status === 'completed') throw AppError.conflict('This room is no longer accepting participants');

  const uid = new Types.ObjectId(userId);
  const parts: unknown[] = room.participants ?? [];
  const already = parts.some((p) => userIdsMatch(String(p), userId));
  if (!already) room.participants = [...(parts as Types.ObjectId[]), uid];
  if (!room.candidateId) room.candidateId = uid;
  await room.save();

  const populated = await findByIdForAuth(roomId);
  if (!populated) throw AppError.notFound('Room not found');
  assertParticipant(populated, userId, userEmail);
  return populated;
}

/** Update room status (participants only; the interviewer can always). */
export async function updateStatus(
  roomId: string,
  userId: string,
  status: RoomStatus,
  userEmail?: string
): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) {
    throw AppError.forbidden('Only a participant can change room status');
  }
  room.status = status;
  if (status === 'live') room.startRequestedByCandidate = false;
  await room.save();
  return room;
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
  if (!userIdsMatch(String(room.interviewerId), userId)) {
    throw AppError.forbidden('Only the interviewer can control the timer');
  }
  const t = normalizeTimer(room);
  if (!t.isRunning) {
    room.timer = { isRunning: true, startedAt: new Date(), pausedMs: t.pausedMs };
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
  const t = normalizeTimer(room);
  if (userIdsMatch(String(room.interviewerId), userId) && t.isRunning && t.startedAt) {
    room.timer = {
      isRunning: false,
      startedAt: undefined,
      pausedMs: t.pausedMs + (Date.now() - t.startedAt.getTime()),
    };
    await room.save();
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
  if (!userIdsMatch(String(room.interviewerId), userId)) {
    throw AppError.forbidden('Only the interviewer can control the timer');
  }
  room.timer = { isRunning: false, startedAt: undefined, pausedMs: 0 };
  await room.save();
  return timerState(room);
}

/** Private interviewer rating (1-5). Like notes, it is interviewer-only and
 * must never be returned to the candidate.
 */
export async function getRating(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<number | undefined> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userIdsMatch(String(room.interviewerId), userId)) {
    throw AppError.forbidden('Only the interviewer can view rating');
  }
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
  if (!userIdsMatch(String(room.interviewerId), userId)) {
    throw AppError.forbidden('Only the interviewer can set rating');
  }
  room.rating = rating;
  await room.save();
  return room;
}

/** Switch the shared editor language and persist it on the room. */
export async function setLanguage(
  roomId: string,
  userId: string,
  language: string,
  userEmail?: string
): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Not a participant');
  room.language = language;
  await room.save();
  return room;
}

/** Candidate requests to start the interview — flags the room and pings the room over Socket.IO. */
export async function requestStart(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<RoomDocument> {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw AppError.forbidden('Not a participant');
  if (userIdsMatch(String(room.interviewerId), userId)) {
    throw AppError.forbidden('The interviewer cannot request start');
  }

  room.startRequestedByCandidate = true;
  await room.save();

  // Live notification to anyone already in the room (interviewer dashboard, room view).
  getSocketBus()?.to(roomId).emit('room:start-requested', { roomId: String(room._id) });

  const populated = await findByIdForAuth(String(room._id));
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
    .lean();
}

/** Add a chat message (sender name/role denormalized at write time). */
export async function addMessage(
  roomId: string,
  senderId: string,
  text: string,
  senderRole?: string
) {
  const room = await Room.findById(roomId);
  if (!room) throw AppError.notFound('Room not found');
  assertParticipant(room, senderId);
  const sender = await User.findById(senderId).select('name role').lean();
  const message = await Message.create({
    roomId,
    senderId,
    text,
    senderName: sender?.name,
    senderRole: senderRole ?? sender?.role,
  });
  return message;
}
