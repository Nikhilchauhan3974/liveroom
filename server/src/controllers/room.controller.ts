import type { Request, Response, NextFunction } from 'express';
import * as roomService from '../services/room.service';
import { AppError } from '../utils/appError';

/**
 * Room controller — thin HTTP adapters.
 *
 * Each handler: read validated input from req → call the service →
 * shape the JSON response. All rules (roles, participation, notes
 * privacy) live in the service, so the handlers never get clever.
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

export async function listMyRooms(req: Request, res: Response, next: NextFunction) {
  try {
    const { user } = req;
    const rooms =
      user!.role === 'interviewer'
        ? await roomService.listByInterviewer(user!.id)
        : await roomService.listByCandidate(user!.id);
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

export async function joinRoom(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.joinRoom(paramRoomId(req), req.user!.id);
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function getRoom(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.findByIdForAuth(paramRoomId(req));
    if (!room) throw AppError.notFound('Room not found');
    roomService.assertParticipant(room, req.user!.id);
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
      req.body.status
    );
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function getNotes(req: Request, res: Response, next: NextFunction) {
  try {
    const notes = await roomService.getNotes(paramRoomId(req), req.user!.id);
    res.json({ notes });
  } catch (err) {
    next(err);
  }
}

export async function setNotes(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.setNotes(paramRoomId(req), req.user!.id, req.body.notes ?? '');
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
    const message = await roomService.addMessage(paramRoomId(req), req.user!.id, req.body.text);
    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
}

export async function getRating(req: Request, res: Response, next: NextFunction) {
  try {
    const rating = await roomService.getRating(paramRoomId(req), req.user!.id);
    res.json({ rating });
  } catch (err) {
    next(err);
  }
}

export async function setRating(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.setRating(paramRoomId(req), req.user!.id, req.body.rating);
    res.json({ room });
  } catch (err) {
    next(err);
  }
}

export async function timerStart(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.startTimer(paramRoomId(req), req.user!.id);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

export async function timerStop(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.stopTimer(paramRoomId(req), req.user!.id);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

export async function timerReset(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.resetTimer(paramRoomId(req), req.user!.id);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

export async function getTimer(req: Request, res: Response, next: NextFunction) {
  try {
    const timer = await roomService.getTimer(paramRoomId(req), req.user!.id);
    res.json({ timer });
  } catch (err) {
    next(err);
  }
}

export async function requestStart(req: Request, res: Response, next: NextFunction) {
  try {
    const room = await roomService.requestStart(paramRoomId(req), req.user!.id);
    res.json({ room });
  } catch (err) {
    next(err);
  }
}