import type { Request, Response, NextFunction } from 'express';
import * as roomService from '../services/room.service';
import { supabase } from '../db';
import { AppError } from '../utils/appError';

/**
 * Room controller — thin HTTP adapters.
 *
 * Each handler: read validated input from req → call the service →
 * shape the JSON response. All rules (roles, participation, notes
 * privacy) live in the service, so the handlers never get clever.
 *
 * JSON responses carry both `id` and `_id` as strings: Mongoose's `toJSON`
 * adds the `id` virtual next to the `_id` primary key, so plain
 * `res.json(room)` already satisfies the dual-id contract.
 */

function paramRoomId(req: Request): string {
  // The route's validateParams already proved this is a 24-char hex string.
  return req.params.roomId as string;
}

export async function createRoom(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.createRoom(
      req.user!.id,
      req.body.title,
      req.body.purpose,
      req.body.scheduledAt,
      req.body.durationMinutes,
      req.body.eligibility,
      req.body.allowedEmails,
      req.body.inviteCode
    );
    res.status(201).json({ room });
  } catch (err) {
    next(err);
  }
}

/**
 * `GET /rooms/me` — unified view: owned rooms + rooms the user is a
 * participant of + rooms whose allowedEmails list contains their email.
 */
export async function listMyRooms(req: Request, res: Response, next: NextFunction) {
  try {
    const { user } = req;
    const rooms = await roomService.listMyRooms(user!.id, user!.email);
    res.json({ rooms });
  } catch (err) {
    next(err);
  }
}

/** Public: the invite code is the room's secret — no auth on this route. */
export async function getRoomByInviteCode(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.findByInviteCode(req.params.inviteCode as string);
    if (!room) throw AppError.notFound('Invalid or expired invite link');
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

/** `POST /join` — join a room by its invite code (any role; participants can't re-own). */
export async function joinByInviteCode(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.joinByInviteCode(
      req.body.inviteCode as string,
      req.user!.id,
      req.user!.email
    );
    res.json({ room });
  } catch (err) {
    console.error(`joinByInviteCode error: ${err instanceof Error ? err.message : err}`);
    const message = err instanceof Error ? err.message : String(err);
    if (message === 'Room not found') {
      return res.status(404).json({ message });
    }
    if (message === 'This room is no longer accepting participants') {
      return res.status(403).json({ message });
    }
    return res.status(400).json({ message });
  }
}

/** Legacy join-by-roomId (`POST /:roomId/join`, candidate-only). */
export async function joinRoom(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.joinRoom(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function getRoom(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.findByIdForAuth(paramRoomId(req));
    if (!room) throw AppError.notFound('Room not found');
    const authResult = roomService.assertParticipant(room, req.user!.id, req.user!.email);
    if (!authResult.allowed) throw AppError.forbidden('You are not a participant in this room');
    // If auto-added, persist the participant update
    if (authResult.autoAdded) {
      await supabase.from('rooms').update({ participants: [...room.participants, req.user!.id] }).eq('id', room.id);
    }
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function updateStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.updateStatus(
      paramRoomId(req),
      req.user!.id,
      req.body.status,
      req.user!.email
    );
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function getNotes(req: Request, res: Response, next: NextFunction) {
  try {
    const notes = await roomService.getNotes(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ notes });
  } catch (err) {
    next(err);
  }
}

export async function setNotes(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.setNotes(
      paramRoomId(req),
      req.user!.id,
      req.body.notes ?? '',
      req.user!.email
    );
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function getMessages(req: Request, res: Response, next: NextFunction) {
  try {
    const messages = await roomService.getMessages(
      paramRoomId(req),
      req.user!.id,
      req.query.limit as unknown as number,
      req.query.before as unknown as Date | undefined
    );
    res.json({ messages });
  } catch (err) {
    next(err);
  }
}

export async function addMessage(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user!;
    const message = await roomService.addMessage(paramRoomId(req), user.id, req.body.text, user.role);
    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
}

export async function getRating(req: Request, res: Response, next: NextFunction) {
  try {
    const rating = await roomService.getRating(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ rating });
  } catch (err) {
    next(err);
  }
}

export async function setRating(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.setRating(
      paramRoomId(req),
      req.user!.id,
      req.body.rating as number,
      req.user!.email
    );
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function timerStart(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.startTimer(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

export async function timerStop(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.stopTimer(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

export async function timerReset(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.resetTimer(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

export async function getTimer(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.getTimer(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

/** Candidate signals readiness; the service flags the room + emits `room:start-requested`. */
export async function requestStart(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.requestStart(paramRoomId(req), req.user!.id, req.user!.email);
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

/** Switch the shared editor language; the socket relay tells the other pane. */
export async function setLanguage(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.setLanguage(
      paramRoomId(req),
      req.user!.id,
      req.body.language as string,
      req.user!.email
    );
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function generateRoomSummary(
  req: Request<{ roomId: string }>,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await import('../controllers/summary.controller');
    await result.generateRoomSummary(req, res);
  } catch (err) {
    next(err);
  }
}
