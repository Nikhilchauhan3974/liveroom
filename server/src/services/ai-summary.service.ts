import https from 'https';
import path from 'path';
import { Types } from 'mongoose';
import { Room, type RoomDocument } from '../models/room.model';
import { getSocketBus } from '../socketBus';

/**
 * Calls the Gemini API to generate an interview summary.
 * Uses the native https module to avoid npm install dependency issues.
 *
 * @param apiKey Gemini API key from environment
 * @param transcript The chat transcript text to summarize
 * @returns AI-generated summary or null if the API call fails
 */
export async function generateInterviewSummary(
  apiKey: string,
  transcript: string
): Promise<string | null> {
  if (!apiKey || apiKey === 'your-gemini-api-key-here') {
    console.debug('Gemini API key not configured - returning null summary');
    return null;
  }

  if (!transcript || transcript.trim().length === 0) {
    return 'No transcript available for summary generation.';
  }

  const prompt = `
You are an AI assistant helping to summarize a technical interview session. 
Based on the following chat transcript from a technical interview, generate a concise summary 
that includes:

1. Key technical topics discussed
2. Candidate's demonstrated skills/knowledge
3. Areas that may need further exploration
4. Overall assessment (strong, mixed, or needs improvement)

Keep the summary under 200 words. Format it in markdown.

Transcript:
${transcript}
`;

  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    };

    const req = https.request(options, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        const status = res.statusCode ?? 500;
        if (status >= 400) {
          console.error(
            `Gemini API error: status ${status}, body: ${data}`
          );
          resolve(null);
          return;
        }

        try {
          const response = JSON.parse(data);
          const candidates = response?.candidates?.[0]?.content?.parts;
          if (candidates && candidates.length > 0) {
            const text = candidates
              .map((part: any) => part?.text ?? '')
              .join('');
            resolve(text || 'Unable to generate summary from API response.');
          } else {
            resolve('No summary content returned from Gemini API.');
          }
        } catch (e) {
          console.error('Error parsing Gemini API response:', e);
          resolve(null);
        }
      });
    });

    req.on('error', (e) => {
      console.error(`Gemini API request error: ${e.message}`);
      resolve(null);
    });

    req.write(JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }));
    req.end();
  });
}

/**
 * Extracts the chat transcript from a room's messages for summary generation.
 */
export async function getRoomTranscript(
  roomId: string
): Promise<string> {
  const room = await Room.findById(roomId);
  if (!room) throw new Error('Room not found');

  // Get messages - we'll use the chat model messages
  const { MessageModel } = require('../models/message.model');
  const messages = await MessageModel.find({ roomId })
    .sort({ createdAt: 1 })
    .lean();

  const transcriptLines = messages
    .filter((msg: any) => msg.text && msg.text.trim())
    .map(
      (msg: any) => `[${new Date(msg.createdAt).toLocaleTimeString()}] ${
        msg.senderName || 'Unknown'
      }: ${msg.text}`
    );

  return transcriptLines.join('\n') || 'No chat messages in this room.';
}

/**
 * Generates an AI-powered summary for a room and saves it as notes.
 * Only the interviewer can trigger this.
 */
export async function createAISummary(
  roomId: string,
  userId: string,
  userEmail?: string
): Promise<{
  summary: string | null;
  saved: boolean;
}> {
  // Verify user is the interviewer
  const room = await Room.findById(roomId);
  if (!room) throw new Error('Room not found');

  if (!userIdsMatch(String(room.interviewerId), userId)) {
    throw new Error('Only the interviewer can generate AI summaries');
  }

  // Get the transcript
  const transcript = await getRoomTranscript(roomId);

  // Get API key from environment
  const { env } = require('../config/env');
  const apiKey = env.GEMINI_API_KEY;

  // Generate summary
  const summary = await generateInterviewSummary(apiKey, transcript);

  // Save summary as notes if generated
  let saved = false;
  if (summary && summary !== 'No transcript available for summary generation.') {
    await Room.findByIdAndUpdate(roomId, { notes: summary }, { new: true });
    saved = true;
  }

  return { summary, saved };
}

/** Helper: safe string ID extraction (copied from room.service.ts) */
function safeStringId(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && '_id' in val && val._id != null) {
    const id = String((val as { _id: unknown })._id);
    if (/^[0-9a-fA-F]{24}$/.test(id)) return id;
  }
  return String(val ?? '');
}

/** Helper: user ID match (copied from room.service.ts) */
function userIdsMatch(a: string, b: string): boolean {
  const astr = safeStringId(a);
  const bstr = safeStringId(b);

  if (astr === bstr) return true;

  if (/^[0-9a-fA-F]{24}$/.test(astr) && /^[0-9a-fA-F]{24}$/.test(bstr)) {
    try {
      return new Types.ObjectId(astr).equals(new Types.ObjectId(bstr));
    } catch {
      return false;
    }
  }
  return false;
}