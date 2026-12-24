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

export const statusBody = z.object({
  status: z.enum(['active', 'completed', 'archived'], 'Status must be active, completed or archived'),
});

export const notesBody = z.object({
  notes: z.string('notes must be a string').max(5000, 'Notes must be at most 5000 characters').optional(),
});

export const messageBody = z.object({
  text: z.string('Message is required').min(1, 'Message cannot be empty').max(5000, 'Message must be at most 5000 characters'),
});

/** GET /rooms/:roomId/messages query — cursor pagination. */
export const messagesQuery = z.object({
  limit: z.coerce.number('limit must be a number').int('limit must be an integer').min(1).max(100).default(50),
  before: z.coerce.date('before must be a valid date').optional(),
});

export type CreateRoomBody = z.infer<typeof createRoomBody>;
export type RoomParam = z.infer<typeof roomParam>;
export type StatusBody = z.infer<typeof statusBody>;
export type NotesBody = z.infer<typeof notesBody>;
export type MessageBody = z.infer<typeof messageBody>;
export type MessagesQuery = z.infer<typeof messagesQuery>;
