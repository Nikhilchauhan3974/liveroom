import https from 'https';
import path from 'path';
import { supabase } from '../db';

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
  // Verify user is the interviewer by checking the room via Supabase
  const { data: room, error: roomError } = await supabase
    .from('rooms')
    .select('interviewer_id')
    .eq('id', roomId)
    .single();

  if (roomError) throw new Error('Room not found');
  if (room.interviewer_id !== userId) {
    throw new Error('Only the interviewer can generate AI summaries');
  }

  // Get the transcript from messages
  const { data: messages, error: msgError } = await supabase
    .from('messages')
    .select('*')
    .eq('room_id', roomId)
    .order('created_at', { ascending: true });

  if (msgError) throw new Error(`Error fetching messages: ${msgError.message}`);

  const transcriptLines = messages
    .filter((msg: any) => msg.text && msg.text.trim())
    .map(
      (msg: any) => `[${new Date(msg.created_at).toLocaleTimeString()}] ${
        msg.sender_name || 'Unknown'
      }: ${msg.text}`
    );

  const transcript = transcriptLines.join('\n') || 'No chat messages in this room.';

  // Get API key from environment
  const { env } = require('../config/env');
  const apiKey = env.GEMINI_API_KEY;

  // Generate summary
  const summary = await generateInterviewSummary(apiKey, transcript);

  // Save summary as notes if generated
  let saved = false;
  if (summary && summary !== 'No transcript available for summary generation.') {
    const { error: updateError } = await supabase
      .from('rooms')
      .update({ notes: summary })
      .eq('id', roomId);

    if (updateError) throw new Error(`Error saving notes: ${updateError.message}`);
    saved = true;
  }

  return { summary, saved };
}

/** Helper: safe string ID extraction */
function safeStringId(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && '_id' in val && val._id != null) {
    const id = String((val as { _id: unknown })._id);
    if (/^[0-9a-fA-F]{24}$/.test(id)) return id;
  }
  return String(val ?? '');
}

/** Helper: user ID match */
function userIdsMatch(a: string, b: string): boolean {
  const astr = safeStringId(a);
  const bstr = safeStringId(b);

  if (astr === bstr) return true;

  if (/^[0-9a-fA-F]{24}$/.test(astr) && /^[0-9a-fA-F]{24}$/.test(bstr)) {
    // ObjectId.compare is not available in Supabase, just compare strings
    return astr.toLowerCase() === bstr.toLowerCase();
  }
  return false;
}