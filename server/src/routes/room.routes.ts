import { Router } from 'express';
import { validateBody, validateParams, validateQuery } from '../middlewares/validate.middleware';
import { requireAuth, requireRole } from '../middlewares/auth.middleware';
import {
  createRoom,
  listMyRooms,
  getRoomByInviteCode,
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
} from '../controllers/room.controller';
import {
  createRoomBody,
  roomParam,
  inviteParam,
  statusBody,
  notesBody,
  messageBody,
  messagesQuery,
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

// My rooms (interviewers see their created rooms, candidates the ones they joined)
router.get('/me', listMyRooms);

// Candidate claims the seat in a room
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

// Private interviewer notes (select:false in the schema + explicit .select('+notes'))
router.get('/:roomId/notes', requireRole('interviewer'), validateParams(roomParam), getNotes);
router.patch(
  '/:roomId/notes',
  requireRole('interviewer'),
  validateParams(roomParam),
  validateBody(notesBody),
  setNotes
);

// Timer endpoints (interviewer-only)
router.patch('/:roomId/timer/start', requireRole('interviewer'), validateParams(roomParam), timerStart);
router.patch('/:roomId/timer/stop', requireRole('interviewer'), validateParams(roomParam), timerStop);
router.patch('/:roomId/timer/reset', requireRole('interviewer'), validateParams(roomParam), timerReset);

// Timer read (participants)
router.get('/:roomId/timer', validateParams(roomParam), getTimer);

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

export default router;
