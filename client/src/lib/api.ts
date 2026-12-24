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
  uptimeSec: number;
  mongo: string;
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

// Rooms
export interface Room {
  /** Mongoose may serialize as 'id' or '_id' — use fallback to avoid undefined. */
  id: string;
  /** Fallback field name from Mongoose document */
  _id?: string;
  title: string;
  status: 'active' | 'completed' | 'archived';
  interviewer: AuthUser;
  candidate?: AuthUser;
  inviteCode: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoomPublic {
  id: string;
  title: string;
  status: 'active' | 'completed' | 'archived';
  interviewer: AuthUser;
  candidate?: AuthUser;
}

export interface Message {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface TimerState {
  isRunning: boolean;
  startedAt: string | null;
  pausedMs: number;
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
  create: (title: string, allowedEmails?: string[]) =>
    request<{ room: Room }>('/api/rooms', { method: 'POST', body: JSON.stringify({ title, allowedEmails }) }),
  listMyRooms: () => request<{ rooms: Room[] }>('/api/rooms/me'),
  getByInviteCode: (inviteCode: string) =>
    request<{ room: RoomPublic }>(`/api/rooms/invite/${inviteCode}`),
  join: (roomId: string) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/join`, { method: 'POST' }),
  get: (roomId: string) => request<{ room: Room }>(`/api/rooms/${roomId}`),
  updateStatus: (roomId: string, status: Room['status']) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  getNotes: (roomId: string) => request<{ notes: string }>(`/api/rooms/${roomId}/notes`),
  setNotes: (roomId: string, notes: string) =>
    request<{ room: Room }>(`/api/rooms/${roomId}/notes`, { method: 'PATCH', body: JSON.stringify({ notes }) }),
  getMessages: (roomId: string, params?: { limit?: number; before?: string }) => {
    const search = new URLSearchParams();
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.before) search.set('before', params.before);
    return request<{ messages: Message[] }>(`/api/rooms/${roomId}/messages?${search}`);
  },
  addMessage: (roomId: string, text: string) =>
    request<{ message: Message }>(`/api/rooms/${roomId}/messages`, { method: 'POST', body: JSON.stringify({ text }) }),

  // Shared interview timer
  getTimer: (roomId: string) => request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer`),
  timerStart: (roomId: string) =>
    request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer/start`, { method: 'PATCH' }),
  timerStop: (roomId: string) =>
    request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer/stop`, { method: 'PATCH' }),
  timerReset: (roomId: string) =>
    request<{ timer: TimerState }>(`/api/rooms/${roomId}/timer/reset`, { method: 'PATCH' }),
};

export const getHealth = api.health;