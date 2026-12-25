/**
 * Tiny fetch wrapper. `credentials: 'include'` is what makes the httpOnly
 * JWT cookie travel with every request. In dev the request goes to
 * localhost:5173 and Vite proxies it; in prod it's same-origin —
 * "include" is required in both, and harmless when same-origin.
 */

import { apiBase } from './apiConfig';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
  }
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'interviewer' | 'candidate';
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiBase(path), {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let details: unknown;
    try {
      const body = (await res.json()) as { message?: string; details?: unknown };
      message = body.message ?? message;
      details = body.details;
    } catch {
      /* non-JSON error body — keep the generic message */
    }
    throw new ApiError(res.status, message, details);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  mongo: 'connected' | 'disconnected';
  uptimeSec: number;
  timestamp: string;
}

export interface SignupPayload {
  name: string;
  email: string;
  password: string;
  role: 'interviewer' | 'candidate';
}

export interface LoginPayload {
  email: string;
  password: string;
}

// ---- Rooms -------------------------------------------------------------

export type RoomStatus = 'pending' | 'upcoming' | 'live' | 'completed';
export type RoomLanguage = 'javascript' | 'typescript' | 'python' | 'java' | 'cpp' | 'c';

export interface Eligibility {
  camera: boolean;
  audio: boolean;
  screenShare: boolean;
}

/** Populated user shape as returned by the API (Mongoose virtuals give both id + _id). */
export interface PopulatedUser {
  id: string;
  _id?: string;
  name: string;
  email: string;
  role?: 'interviewer' | 'candidate';
}

export interface Room {
  /** Mongoose virtual (both are present on JSON responses). */
  id: string;
  _id?: string;
  title: string;
  purpose: string;
  scheduledAt: string;
  durationMinutes: number;
  eligibility: Eligibility;
  allowedEmails: string[];
  /** Owner/interviewer (populated). */
  interviewer: PopulatedUser;
  /** Assigned candidate seat (populated), if anyone has joined. */
  candidate?: PopulatedUser | null;
  /** Everyone who has joined (populated: name, email, role). */
  participants?: PopulatedUser[];
  startRequestedByCandidate: boolean;
  inviteCode: string;
  language: RoomLanguage | string;
  status: RoomStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RoomPublic {
  id: string;
  _id?: string;
  title: string;
  purpose: string;
  scheduledAt: string;
  status: RoomStatus;
  eligibility: Eligibility;
  interviewer: PopulatedUser;
  candidate?: PopulatedUser | null;
  inviteCode: string;
}

export interface Message {
  id: string;
  roomId: string;
  senderId: string;
  senderName?: string;
  senderRole?: string;
  text: string;
  createdAt: string;
}

export interface TimerState {
  isRunning: boolean;
  startedAt: string | null;
  pausedMs: number;
}

export interface PresenceUser {
  userId: string;
  name: string;
  role: 'interviewer' | 'candidate';
}

export interface CreateRoomPayload {
  title: string;
  purpose: string;
  scheduledAt: string;
  durationMinutes?: number;
  eligibility?: Eligibility;
  allowedEmails?: string[];
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  signup: (payload: SignupPayload) =>
    request<{ user: AuthUser }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: LoginPayload) =>
    request<{ user: AuthUser }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: AuthUser }>('/api/auth/me'),
};

export const roomsApi = {
  create: (payload: CreateRoomPayload) =>
    request<{ room: Room }>('/api/rooms', { method: 'POST', body: JSON.stringify(payload) }),
  listMyRooms: () => request<{ rooms: Room[] }>('/api/rooms/me'),
  getByInviteCode: (inviteCode: string) =>
    request<{ room: RoomPublic }>(`/api/rooms/invite/${encodeURIComponent(inviteCode)}`),
  /** Join by invite code (either role). */
  joinByInviteCode: (inviteCode: string) =>
    request<{ room: Room }>('/api/rooms/join', { method: 'POST', body: JSON.stringify({ inviteCode }) }),
  /** Legacy join by room ID (candidate role). */
  join: (roomId: string) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/join`, { method: 'POST' }),
  get: (roomId: string) => request<{ room: Room }>(`/api/rooms/${roomId}`),
  updateStatus: (roomId: string, status: RoomStatus) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  /** Candidate signals readiness (server flags the room + emits to the socket room). */
  requestStart: (roomId: string) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/request-start`, { method: 'POST' }),
  getNotes: (roomId: string) => request<{ notes: string }>(`/api/rooms/${roomId}/notes`),
  setNotes: (roomId: string, notes: string) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/notes`, { method: 'PATCH', body: JSON.stringify({ notes }) }),
  getRating: (roomId: string) => request<{ rating: number | undefined }>(`/api/rooms/${roomId}/rating`),
  setRating: (roomId: string, rating: number) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/rating`, { method: 'PUT', body: JSON.stringify({ rating }) }),
  getMessages: (roomId: string, params?: { limit?: number; before?: string }) => {
    const search = new URLSearchParams();
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.before) search.set('before', params.before);
    return request<{ messages: Message[] }>(`/api/rooms/${roomId}/messages?${search}`);
  },
  addMessage: (roomId: string, text: string) =>
    request<{ message: Message }>(`/api/rooms/${roomId}/messages`, { method: 'POST', body: JSON.stringify({ text }) }),
  setLanguage: (roomId: string, language: string) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/language`, { method: 'PATCH', body: JSON.stringify({ language }) }),

  // Shared interview timer
  getTimer: (roomId: string) => request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer`),
  timerStart: (roomId: string) =>
    request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer/start`, { method: 'POST' }),
  timerStop: (roomId: string) =>
    request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer/stop`, { method: 'POST' }),
  timerReset: (roomId: string) =>
    request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer/reset`, { method: 'POST' }),
};

export const getHealth = api.health;
