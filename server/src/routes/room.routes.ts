import { Router } from 'express';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate.middleware';
import { requireAuth, requireRole } from '../middlewares/auth.middleware';
import {
  createRoom,
  listMyRooms,
  getRoomByInviteCode,
  joinByInviteCode,
  joinRoom,
  getRoom,
  updateStatus,
  getNotes,
  setNotes,
  getMessages,
  addMessage,
  timerStart,
  timerStop,
  timerReset,
  getTimer,
  getRating,
  setRating,
  requestStart,
  setLanguage,
  generateRoomSummary
} from '../controllers/room.controller';
import {
  createRoomBody,
  roomParam,
  inviteParam,
  statusBody,
  notesBody,
  messageBody,
  messagesQuery,
  joinBody,
  ratingBody,
  languageBody,
  summaryParam
} from '../validators/room.validator';
import { makeLimiter } from '../middlewares/rateLimit.middleware';

const router = Router();

/**
 * /api/rooms
 *
 * The invite-code lookup is PUBLIC: the invite code IS the secret (like a
 * password for the room). Everything else sits behind requireAuth, and
 * role/participation checks happen again in the service layer — the
 * middleware only guarantees "this user is who the JWT says they are".
 */

// Public: resolve invite code → room info (the join page is rendered before login)
router.get('/invite/:inviteCode', validateParams(inviteParam), getRoomByInviteCode);

// Protected from here on
router.use(requireAuth);

// Create a room (interviewer only)
router.post(
  '/',
  makeLimiter({ windowMs: 60_000, max: 10, message: 'Too many room creation attempts, try again in a minute' }),
  requireRole('interviewer'),
  validateBody(createRoomBody),
  createRoom
);

// My rooms (owned + participating + allowedEmails match — one unified view)
router.get('/me', listMyRooms);

// Join a room by invite code (either role; claims the candidate seat when unclaimed)
router.post('/join', validateBody(joinBody), joinByInviteCode);

// Candidate claims the seat in a room (by room ID, legacy)
router.post('/:roomId/join', requireRole('candidate'), validateParams(roomParam), joinRoom);

// Room details (participants only — enforced in the service)
router.get('/:roomId', validateParams(roomParam), getRoom);

// Interviewer-only room lifecycle
router.patch(
  '/:roomId/status',
  requireRole('interviewer'),
  validateParams(roomParam),
  validateBody(statusBody),
  updateStatus
);

// Candidate signals readiness (service emits `room:start-requested` to the room)
router.post('/:roomId/request-start', validateParams(roomParam), requestStart);

// Private interviewer notes (select:false in the schema + explicit .select('+notes'))
router.get('/:roomId/notes', requireRole('interviewer'), validateParams(roomParam), getNotes);
router.patch(
  '/:roomId/notes',
  requireRole('interviewer'),
  validateParams(roomParam),
  validateBody(notesBody),
  setNotes
);

// Private interviewer rating (1–5)
router.get('/:roomId/rating', requireRole('interviewer'), validateParams(roomParam), getRating);
router.put(
  '/:roomId/rating',
  requireRole('interviewer'),
  validateParams(roomParam),
  validateBody(ratingBody),
  setRating
);

// Timer control (interviewer-only): PATCH stays canonical, POST mirrors it
router.patch('/:roomId/timer/start', requireRole('interviewer'), validateParams(roomParam), timerStart);
router.patch('/:roomId/timer/stop', requireRole('interviewer'), validateParams(roomParam), timerStop);
router.patch('/:roomId/timer/reset', requireRole('interviewer'), validateParams(roomParam), timerReset);
router.post('/:roomId/timer/start', requireRole('interviewer'), validateParams(roomParam), timerStart);
router.post('/:roomId/timer/stop', requireRole('interviewer'), validateParams(roomParam), timerStop);
router.post('/:roomId/timer/reset', requireRole('interviewer'), validateParams(roomParam), timerReset);

// Timer read (participants)
router.get('/:roomId/timer', validateParams(roomParam), getTimer);

// Shared editor language switch (participants)
router.patch('/:roomId/language', validateParams(roomParam), validateBody(languageBody), setLanguage);

// Chat history (REST fallback + initial-load for reconnection; live flow is Socket.IO)
router.get(
  '/:roomId/messages',
  validateParams(roomParam),
  validateQuery(messagesQuery),
  getMessages
);

// Send a chat message (30 msg/s per user — chat is real-time via socket, REST is the fallback)
router.post(
  '/:roomId/messages',
  makeLimiter({ windowMs: 1_000, max: 30, message: 'Slow down — too many messages' }),
  validateParams(roomParam),
  validateBody(messageBody),
  addMessage
);

// AI-powered interview summary (interviewer only)
router.post(
  '/:roomId/summary',
  requireRole('interviewer'),
  validateParams(roomParam),
  generateRoomSummary
);

export default router;
