import { z } from 'zod';

/**
 * Room validators — Zod 4 schemas for every request part (body / params / query).
 *
 * Schemas are PLAIN `z.object(...)` (matching auth.validator's style):
 *   validateBody(createRoomBody)  → validates req.body
 *   validateParams(roomParam)    → validates req.params
 *   validateQuery(messagesQuery) → validates req.query
 *
 * The central error handler turns any ZodError into a 400 with per-field
 * messages, so the middleware just needs to `next(result.error)`.
 */

/** A 24-char hex MongoDB ObjectId. */
export const oidSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid room ID');

export const createRoomBody = z.object({
  title: z
    .string('Title is required')
    .min(3, 'Title must be at least 3 characters')
    .max(120, 'Title must be at most 120 characters'),
  purpose: z.string('Purpose is required').min(2, 'Purpose must be at least 2 characters').max(80, 'Purpose must be at most 80 characters'),
  scheduledAt: z.string().refine((val) => !isNaN(new Date(val).getTime()), 'Invalid ISO date'),
  durationMinutes: z.coerce.number().int().min(1).max(480).optional().default(60),
  eligibility: z
    .object({
      camera: z.boolean().default(false),
      audio: z.boolean().default(false),
      screenShare: z.boolean().default(false),
    })
    .optional(),
  allowedEmails: z.array(z.string().email()).default([]).optional(),
});

/** :roomId path param (used by most room routes). */
export const roomParam = z.object({ roomId: oidSchema });

/** :inviteCode path param — normalized to upper case (codes are stored upper). */
export const inviteParam = z.object({
  inviteCode: z
    .string('Invite code is required')
    .min(4, 'Invite code too short')
    .max(24, 'Invite code too long')
    .transform((s) => s.toUpperCase().trim()),
});

/** Status update body. */
export const statusBody = z.object({
  status: z.enum(['pending', 'upcoming', 'live', 'completed'], 'Status must be pending, upcoming, live or completed'),
});

/** Notes body. */
export const notesBody = z.object({
  notes: z.string('notes must be a string').max(5000, 'Notes must be at most 5000 characters').optional(),
});

/** Message body. */
export const messageBody = z.object({
  text: z.string('Message is required').min(1, 'Message cannot be empty').max(5000, 'Message must be at most 5000 characters'),
});

/** GET /rooms/:roomId/messages query — cursor pagination. */
export const messagesQuery = z.object({
  limit: z.coerce.number('limit must be a number').int('limit must be an integer').min(1).max(100).default(50),
  before: z.coerce.date('before must be a valid date').optional(),
});

/** POST /api/rooms/join body — join by invite code. */
export const joinBody = z.object({
  inviteCode: z
    .string('Invite code is required')
    .trim()
    .min(4, 'Invite code too short')
    .max(24, 'Invite code too long')
    .transform((s) => s.toUpperCase()),
});

/** PUT /api/rooms/:id/rating body. */
export const ratingBody = z.object({
  rating: z.coerce.number().int('Rating must be an integer').min(1, 'Rating is 1–5').max(5, 'Rating is 1–5'),
});

/** PATCH /api/rooms/:id/language body. */
export const languageBody = z.object({
  language: z.enum(['javascript', 'typescript', 'python', 'java', 'cpp', 'c'], 'Unsupported language'),
});

/** POST /api/rooms/:id/request-start body (candidate → interviewer) */
export const requestStartBody = z.object({
  candidateId: z.string().uuid('Invalid candidate ID').optional(),
});

/** GET /api/rooms/me — list rooms for authenticated user */
export const listMyRoomsQuery = z.object({
  status: z.enum(['pending', 'upcoming', 'live', 'completed']).optional(),
});

export type CreateRoomBody = z.infer<typeof createRoomBody>;
export type RoomParam = z.infer<typeof roomParam>;
export type InviteParam = z.infer<typeof inviteParam>;
export type StatusBody = z.infer<typeof statusBody>;
export type NotesBody = z.infer<typeof notesBody>;
export type MessageBody = z.infer<typeof messageBody>;
export type MessagesQuery = z.infer<typeof messagesQuery>;
export type JoinBody = z.infer<typeof joinBody>;
export type RatingBody = z.infer<typeof ratingBody>;
export type LanguageBody = z.infer<typeof languageBody>;
export type ListMyRoomsQuery = z.infer<typeof listMyRoomsQuery>;