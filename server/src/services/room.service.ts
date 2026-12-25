/**
 * Room service — Supabase PostgreSQL queries.
 * All DB operations use the initialized `supabase` client from `src/db.ts`.
 */
import { supabase } from '../db';
import { AppError } from '../utils/appError';
import type { Room } from '../models/room.model';
import { getSocketBus } from '../socketBus';

/** Unambiguous uppercase alphanumeric characters for invite codes (no 0, 1, l, o) */
const INVITE_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Generate a unique 6-character uppercase alphanumeric invite code (e.g., AB7K9M). */
function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += INVITE_CODE_CHARS[Math.floor(Math.random() * INVITE_CODE_CHARS.length)];
  }
  return code;
}

/** Mapper: converts raw Supabase DB row (snake_case) to application Room model (camelCase). */
export function mapRoomSupabaseToTs(row: any): Room {
  return {
    id: String(row.id),
    title: row.title,
    purpose: row.purpose ?? undefined,
    scheduledAt: row.scheduled_at ? new Date(row.scheduled_at).toISOString() : new Date().toISOString(),
    durationMinutes: row.duration_minutes ?? 60,
    eligibility: typeof row.eligibility === 'object' && row.eligibility !== null
      ? row.eligibility
      : { camera: true, audio: true, screenShare: true },
    allowedEmails: Array.isArray(row.allowed_emails) ? row.allowed_emails.map((e: string) => e.toLowerCase().trim()) : [],
    ownerId: String(row.owner_id ?? row.interviewer_id ?? ''),
    interviewerId: String(row.owner_id ?? row.interviewer_id ?? ''),
    candidateId: row.candidate_id ? String(row.candidate_id) : undefined,
    participants: Array.isArray(row.participants) ? row.participants.map(String) : [],
    startRequestedByCandidate: Boolean(row.start_requested_by_candidate),
    status: row.status ?? 'pending',
    code: row.code ?? undefined,
    language: row.language ?? 'javascript',
    notes: row.notes ?? undefined,
    rating: row.rating ?? undefined,
    inviteCode: String(row.invite_code ?? ''),
    timer: {
      isRunning: Boolean(row.timer_is_running),
      startedAt: row.timer_started_at ? new Date(row.timer_started_at).toISOString() : null,
      pausedMs: Number(row.timer_paused_ms ?? 0),
    },
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

/** Generate a unique 6-character uppercase alphanumeric invite code (e.g., AB7K9M).
 * Retries automatically if a collision occurs in Supabase. */
export async function generateInviteCodeAsync(): Promise<string> {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code: string;

  // Generate and check for collisions up to 10 times
  for (let attempt = 0; attempt < 10; attempt++) {
    code = '';
    for (let i = 0; i < 6; i++) {
      code += charset[Math.floor(Math.random() * charset.length)];
    }

    const { error } = await supabase
      .from('rooms')
      .select('invite_code', { count: 'exact', head: true })
      .eq('invite_code', code);

    if (!error) {
      // Unique code found
      return code;
    }
    // Collision detected, retry
  }

  // Fallback: generate without collision check (extremely unlikely to need this)
  let fallback = '';
  for (let i = 0; i < 6; i++) {
    fallback += charset[Math.floor(Math.random() * charset.length)];
  }
  return fallback;
}

/** Check if user can participate in a room. */
function userCanParticipate(
  room: { interviewerId: string; participants: string[]; candidateId?: string; allowedEmails: string[] },
  userId: string,
  userEmail?: string
): { allowed: boolean; autoAdded: boolean } {
  if (room.interviewerId === userId) return { allowed: true, autoAdded: false };

  const parts = room.participants ?? [];
  if (parts.includes(userId)) return { allowed: true, autoAdded: false };

  if (room.candidateId && room.candidateId === userId) return { allowed: true, autoAdded: false };

  const allowedEmails = room.allowedEmails || [];
  const lower = userEmail?.toLowerCase();
  const emailMatches = lower && allowedEmails.some((e: string) => e.toLowerCase() === lower);

  if (emailMatches && !parts.includes(userId)) {
    // Auto-add user to participants — caller will persist this change
    return { allowed: true, autoAdded: true };
  }

  return { allowed: false, autoAdded: false };
}

/** Central participation check — used by chat endpoints and socket events. */
export function assertParticipant(room: any, userId: string, userEmail?: string): { allowed: boolean; autoAdded: boolean } {
  const mapped = 'ownerId' in room ? room : mapRoomSupabaseToTs(room);
  return userCanParticipate(mapped, userId, userEmail);
}

/** Timer state helper. */
function timerState(isRunning: boolean, startedAt: string | null, pausedMs: number) {
  return { isRunning, startedAt, pausedMs };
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
): Promise<Room> {
  const code = inviteCode ?? (await generateInviteCodeAsync());

  const { data, error } = await supabase
    .from('rooms')
    .insert({
      title,
      purpose,
      scheduled_at: scheduledAt,
      duration_minutes: durationMinutes ?? 60,
      eligibility: {
        camera: eligibility?.camera ?? true,
        audio: eligibility?.audio ?? true,
        screenShare: eligibility?.screenShare ?? true,
      },
      owner_id: interviewerId,
      allowed_emails: allowedEmails?.map((e: string) => e.toLowerCase()) ?? [],
      participants: [interviewerId],
      start_requested_by_candidate: false,
      language: 'javascript',
      invite_code: code.toUpperCase(),
      status: 'pending',
      timer_is_running: false,
      timer_started_at: null,
      timer_paused_ms: 0,
    })
    .select()
    .single();

  if (error) throw new Error(`Supabase create room error: ${error.message}`);
  if (!data) throw new Error('Room creation returned no data');

  return mapRoomSupabaseToTs(data);
}

/** Public lookup by invite code. */
export async function findByInviteCode(inviteCode: string): Promise<Room | null> {
  const { data, error } = await supabase
    .from('rooms')
    .select('*')
    .eq('invite_code', inviteCode.toUpperCase().trim())
    .single();

  if (error && error.code !== 'PGRST116') throw new Error(`Supabase findByInviteCode error: ${error.message}`);
  if (!data) return null;

  return mapRoomSupabaseToTs(data);
}

/** `GET /rooms/me` — one query for everything the user belongs to. */
export async function listMyRooms(userId: string, userEmail?: string): Promise<Room[]> {
  const { data, error } = await supabase
    .from('rooms')
    .select('*');

  if (error) throw new Error(`Supabase listMyRooms error: ${error.message}`);
  if (!data) return [];

  return data
    .map(mapRoomSupabaseToTs)
    .filter((room) => {
      // Include room if user is interviewer, participant, candidate (via allowedEmails), or owner
      if (room.ownerId === userId || room.participants.includes(userId)) return true;
      if (room.candidateId === userId) return true;
      if (room.allowedEmails && room.allowedEmails.some((e: string) => e.toLowerCase() === userEmail?.toLowerCase())) return true;
      return false;
    });
}

/** Find room by ID for auth checks. */
export async function findByIdForAuth(roomId: string): Promise<Room | null> {
  const { data, error } = await supabase
    .from('rooms')
    .select('*')
    .eq('id', roomId)
    .single();

  if (error && error.code !== 'PGRST116') throw new Error(`Supabase findByIdForAuth error: ${error.message}`);
  if (!data) return null;

  return mapRoomSupabaseToTs(data);
}

/** Join by invite code. */
export async function joinByInviteCode(inviteCode: string, userId: string, userEmail?: string): Promise<Room> {
  const room = await findByInviteCode(inviteCode);
  if (!room) throw new Error('Room not found');
  if (room.status === 'completed') throw new Error('This room is no longer accepting participants');

  const already = room.participants?.includes(userId);
  if (!already) {
    const updatedParticipants = [...(room.participants ?? []), userId];
    const { error } = await supabase
      .from('rooms')
      .update({ participants: updatedParticipants })
      .eq('id', room.id);

    if (error) {
      console.error(`Supabase update participants error: ${error.message}`);
      throw new Error(`Supabase update participants error: ${error.message}`);
    }
  }

  if (!room.candidateId) {
    const { error } = await supabase
      .from('rooms')
      .update({ candidate_id: userId })
      .eq('id', room.id);

    if (error) {
      console.error(`Supabase update candidate_id error: ${error.message}`);
      throw new Error(`Supabase update candidate_id error: ${error.message}`);
    }
  }

  const updated = await findByIdForAuth(room.id);
  if (!updated) throw new Error('Room not found');
  assertParticipant(updated, userId, userEmail);
  return updated;
}

/** Legacy `POST /:roomId/join`. */
export async function joinRoom(roomId: string, userId: string, userEmail?: string): Promise<Room> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (room.status === 'completed') throw new Error('This room is no longer accepting participants');

  const already = room.participants?.includes(userId);
  if (!already) {
    const { error } = await supabase
      .from('rooms')
      .update({ participants: [...room.participants, userId] })
      .eq('id', room.id);

    if (error) throw new Error(`Supabase update participants error: ${error.message}`);
  }

  if (!room.candidateId) {
    const { error } = await supabase
      .from('rooms')
      .update({ candidate_id: userId })
      .eq('id', room.id);

    if (error) throw new Error(`Supabase update candidate_id error: ${error.message}`);
  }

  const updated = await findByIdForAuth(roomId);
  if (!updated) throw new Error('Room not found');
  assertParticipant(updated, userId, userEmail);
  return updated;
}

/** Update room status. */
export async function updateStatus(
  roomId: string,
  userId: string,
  status: string,
  userEmail?: string
): Promise<Room> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');

  if (!userCanParticipate(room, userId, userEmail)) {
    throw new Error('Only a participant can change room status');
  }

  const { data, error } = await supabase
    .from('rooms')
    .update({ status })
    .eq('id', roomId)
    .select()
    .single();

  if (error) throw new Error(`Supabase update status error: ${error.message}`);
  if (!data) throw new Error('Room update returned no data');

  return mapRoomSupabaseToTs(data);
}

/** Private notes. */
export async function setNotes(
  roomId: string,
  userId: string,
  notes: string,
  userEmail?: string
): Promise<Room> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');

  if (!userCanParticipate(room, userId, userEmail)) throw new Error('You are not a participant in this room');

  const { data, error } = await supabase
    .from('rooms')
    .update({ notes })
    .eq('id', roomId)
    .select()
    .single();

  if (error) throw new Error(`Supabase set notes error: ${error.message}`);
  if (!data) throw new Error('Room update returned no data');

  return mapRoomSupabaseToTs(data);
}

export async function getNotes(roomId: string, userId: string, userEmail?: string): Promise<string> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');

  if (!userCanParticipate(room, userId, userEmail)) throw new Error('You are not a participant in this room');

  return room.notes ?? '';
}

/** Get timer state. */
export async function getTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw new Error('Not a participant');

  return timerState(
    room.timer.isRunning,
    room.timer.startedAt,
    room.timer.pausedMs
  );
}

/** Start timer. */
export async function startTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw new Error('Not a participant');
  if (room.interviewerId !== userId) {
    throw new Error('Only the interviewer can control the timer');
  }

  let startedAt = room.timer.startedAt;
  let pausedMs = room.timer.pausedMs;

  if (!room.timer.isRunning) {
    startedAt = new Date().toISOString();
    pausedMs = 0;
  }

  const { error } = await supabase
    .from('rooms')
    .update({ 
      timer_is_running: true,
      timer_started_at: startedAt,
      timer_paused_ms: pausedMs
    })
    .eq('id', roomId);

  if (error) throw new Error(`Supabase update timer error: ${error.message}`);

  return timerState(true, startedAt, pausedMs);
}

/** Stop timer. */
export async function stopTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw new Error('Not a participant');
  if (room.interviewerId !== userId) {
    throw new Error('Only the interviewer can control the timer');
  }

  let pausedMs = room.timer.pausedMs;
  let startedAt: string | null = room.timer.startedAt;

  if (room.timer.isRunning && room.timer.startedAt) {
    const startDate = new Date(room.timer.startedAt);
    const elapsed = Date.now() - startDate.getTime();
    pausedMs = pausedMs + Math.floor(elapsed / 1000);
    startedAt = null;
  }

  const { error } = await supabase
    .from('rooms')
    .update({ 
      timer_is_running: false,
      timer_started_at: startedAt,
      timer_paused_ms: pausedMs
    })
    .eq('id', roomId);

  if (error) throw new Error(`Supabase stop timer error: ${error.message}`);

  return timerState(false, startedAt, pausedMs);
}

/** Reset timer. */
export async function resetTimer(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{ isRunning: boolean; startedAt: string | null; pausedMs: number }> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw new Error('Not a participant');
  if (room.interviewerId !== userId) {
    throw new Error('Only the interviewer can control the timer');
  }

  const { error } = await supabase
    .from('rooms')
    .update({ 
      timer_is_running: false,
      timer_started_at: null,
      timer_paused_ms: 0
    })
    .eq('id', roomId);

  if (error) throw new Error(`Supabase reset timer error: ${error.message}`);

  return timerState(false, null, 0);
}

/** Private interviewer rating. */
export async function getRating(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<number | undefined> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (room.interviewerId !== userId) {
    throw new Error('Only the interviewer can view rating');
  }

  return room.rating;
}

export async function setRating(
  roomId: string,
  userId: string,
  rating: number,
  userEmail?: string
): Promise<Room> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (room.interviewerId !== userId) {
    throw new Error('Only the interviewer can set rating');
  }

  const { data, error } = await supabase
    .from('rooms')
    .update({ rating })
    .eq('id', roomId)
    .select()
    .single();

  if (error) throw new Error(`Supabase set rating error: ${error.message}`);
  if (!data) throw new Error('Room update returned no data');

  return mapRoomSupabaseToTs(data);
}

/** Switch language. */
export async function setLanguage(
  roomId: string,
  userId: string,
  language: string,
  userEmail?: string
): Promise<Room> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw new Error('Not a participant');

  const { data, error } = await supabase
    .from('rooms')
    .update({ language })
    .eq('id', roomId)
    .select()
    .single();

  if (error) throw new Error(`Supabase set language error: ${error.message}`);
  if (!data) throw new Error('Room update returned no data');

  return mapRoomSupabaseToTs(data);
}

/** Candidate requests to start the interview. */
export async function requestStart(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<Room> {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  if (!userCanParticipate(room, userId, userEmail)) throw new Error('Not a participant');
  if (room.interviewerId === userId) {
    throw new Error('The interviewer cannot request start');
  }

  const { data, error } = await supabase
    .from('rooms')
    .update({ start_requested_by_candidate: true })
    .eq('id', roomId)
    .select()
    .single();

  if (error) throw new Error(`Supabase request start error: ${error.message}`);
  if (!data) throw new Error('Room update returned no data');

  const populated = await findByIdForAuth(roomId);
  if (!populated) throw new Error('Room not found');
  return populated;
}

/** Get chat messages. */
export async function getMessages(
  roomId: string,
  userId: string,
  limit: number,
  before?: Date
) {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  assertParticipant(room, userId);

  let query = supabase
    .from('messages')
    .select('*')
    .eq('room_id', roomId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (before) {
    query = query.lt('created_at', before.toISOString());
  }

  const { data, error } = await query;

  if (error) throw new Error(`Supabase get messages error: ${error.message}`);
  if (!data) return [];

  return data.map((m: any) => ({
    id: String(m.id),
    roomId: String(m.room_id),
    senderId: String(m.sender_id),
    senderName: m.sender_name,
    senderRole: m.sender_role,
    text: m.text,
    createdAt: m.created_at,
  }));
}

/** Add a chat message. */
export async function addMessage(
  roomId: string,
  senderId: string,
  text: string,
  senderRole?: string
) {
  const room = await findByIdForAuth(roomId);
  if (!room) throw new Error('Room not found');
  assertParticipant(room, senderId);

  const { data: user, error: userError } = await supabase
    .from('users')
    .select('name, role')
    .eq('id', senderId)
    .single();

  if (userError) throw new Error(`Supabase get user error: ${userError.message}`);

  const { data, error } = await supabase
    .from('messages')
    .insert({
      room_id: roomId,
      sender_id: senderId,
      sender_name: user?.name,
      sender_role: senderRole ?? user?.role,
      text,
    })
    .select()
    .single();

  if (error) throw new Error(`Supabase add message error: ${error.message}`);
  if (!data) throw new Error('Message creation returned no data');

  return {
    id: String(data.id),
    roomId: String(data.room_id),
    senderId: String(data.sender_id),
    senderName: data.sender_name,
    senderRole: data.sender_role,
    text: data.text,
    createdAt: data.created_at,
  };
}
