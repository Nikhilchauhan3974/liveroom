import { Request, Response } from 'express';
import { createAISummary, getRoomTranscript } from '../services/ai-summary.service';

/**
 * POST /api/rooms/:roomId/summary
 * Generate an AI-powered interview summary using Gemini API.
 * Only the interviewer can trigger this.
 */
export async function generateRoomSummary(
  req: Request<{ roomId: string }>,
  res: Response
): Promise<void> {
  const { roomId } = req.params;
  const userId = (req as any).user?.id;
  const userEmail = (req as any).user?.email;

  if (!userId) {
    res.status(401).json({ message: 'Unauthorized - no user ID' });
    return;
  }

  try {
    const { summary, saved } = await createAISummary(roomId, userId, userEmail);

    if (summary === null) {
      res.status(500).json({
        message: 'Failed to generate AI summary. The Gemini API key may not be configured.',
      });
      return;
    }

    res.status(200).json({
      message: saved ? 'AI summary generated and saved as notes' : 'No summary generated',
      summary,
      saved,
    });
  } catch (error: any) {
    console.error('Error generating room summary:', error);
    res.status(500).json({ message: error.message || 'Internal server error' });
  }
}