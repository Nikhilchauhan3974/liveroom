import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { roomsApi, type Room, type Message, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PrimaryButton, ErrorBanner, Field } from '../components/form';
import CollabEditor from '../components/CollabEditor';
import Timer from '../components/Timer';

/**
 * Room view — the main interview workspace.
 * Contains: chat sidebar, collaborative editor placeholder, timer, and private notes (interviewer only).
 */
export default function RoomPage() {
  const { user } = useAuth();
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();

  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isInterviewer, setIsInterviewer] = useState(false);

  // Use fallback ID pattern: Mongoose may serialize as 'id' or '_id'
  const effectiveRoomId = roomId || (room?.id ?? room?._id);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!effectiveRoomId) return;
    loadRoom();
  }, [effectiveRoomId]);

  async function loadRoom() {
    setLoading(true);
    setError(null);
    try {
      const [roomData, messagesData] = await Promise.all([
        roomsApi.get(effectiveRoomId!),
        roomsApi.getMessages(effectiveRoomId!),
      ]);
      setRoom(roomData.room);
      setMessages(messagesData.messages.reverse()); // oldest first
      setIsInterviewer(roomData.room.interviewer.id === user?.id);
      if (isInterviewer) {
        loadNotes();
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        navigate('/app');
      }
      setError(err instanceof ApiError ? err.message : 'Failed to load room');
    } finally {
      setLoading(false);
    }
  }

  async function loadNotes() {
    if (!roomId) return;
    try {
      const data = await roomsApi.getNotes(roomId);
      setNotes(data.notes);
    } catch {
      // Ignore notes errors
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!newMessage.trim() || !roomId) return;
    setSending(true);
    setError(null);
    try {
      await roomsApi.addMessage(roomId, newMessage.trim());
      setNewMessage('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }

  async function handleSaveNotes() {
    if (!roomId || !isInterviewer) return;
    setSavingNotes(true);
    setError(null);
    try {
      await roomsApi.setNotes(roomId, notes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save notes');
    } finally {
      setSavingNotes(false);
    }
  }

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  if (!room || error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 text-center">
        {error ? (
          <ErrorBanner message={error} />
        ) : (
          <p className="text-slate-400">Room not found</p>
        )}
        <PrimaryButton onClick={() => navigate('/app')} className="mt-4 w-auto">
          Back to Dashboard
        </PrimaryButton>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-950">
      {/* Main content: Editor + Chat */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 bg-slate-900 px-4 py-3 shrink-0">
          <div>
            <h1 className="font-semibold text-slate-100 truncate">{room.title}</h1>
            <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
              <span className={`inline-flex h-1.5 w-1.5 rounded-full ${
                room.status === 'active' ? 'bg-emerald-400' :
                room.status === 'completed' ? 'bg-slate-400' : 'bg-rose-400'
              }`} />
              <span className="capitalize">{room.status}</span>
              <span>•</span>
              <span>Interviewer: {room.interviewer.name}</span>
              {room.candidate && (
                <>
                  <span>•</span>
                  <span>Candidate: {room.candidate.name}</span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isInterviewer && (
              <>
                <select
                  value={room.status}
                  onChange={(e) => roomsApi.updateStatus(roomId!, e.target.value as Room['status'])}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-sm text-slate-100 focus:ring-2 focus:border-emerald-400"
                >
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="archived">Archived</option>
                </select>
                <div className="flex items-center gap-2 ml-3">
                  <label className="text-xs text-slate-400">Timer:</label>
                  <Timer roomId={room.id} isInterviewer />
                </div>
              </>
            )}
          </div>
        </header>

        {/* Main area: Editor (left) + Chat/Notes (right) */}
        <div className="flex-1 flex overflow-hidden">
          {/* Collaborative editor — Yjs + Monaco over the shared socket */}
          <div className="flex-1 flex flex-col min-w-0 border-r border-slate-800 bg-slate-950">
            {user ? (
              <CollabEditor roomId={room.id} userId={user.id} userName={user.name} />
            ) : (
              <div className="flex-1 flex items-center justify-center text-slate-500">Editor</div>
            )}
          </div>

          {/* Sidebar: Chat + Notes */}
          <aside className="w-80 flex flex-col border-l border-slate-800 bg-slate-900 shrink-0">
            {/* Tabs */}
            <div className="flex border-b border-slate-800 shrink-0">
              <button
                className="flex-1 py-2 text-sm font-medium text-slate-300 border-b-2 border-emerald-400 bg-slate-800/50"
              >
                Chat
              </button>
              {isInterviewer && (
                <button className="flex-1 py-2 text-sm font-medium text-slate-500 hover:text-slate-300">
                  Notes
                </button>
              )}
            </div>

            {/* Chat panel */}
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Messages list */}
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {messages.length === 0 ? (
                  <p className="text-center text-sm text-slate-500 py-8">
                    No messages yet. Start the conversation!
                  </p>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex gap-2 ${msg.senderId === user?.id ? 'flex-row-reverse' : ''}`}
                    >
                      <div
                        className={`flex-1 max-w-[70%] ${
                          msg.senderId === user?.id ? 'text-right' : ''
                        }`}
                      >
                        <div className="flex items-baseline gap-1 mb-0.5">
                          <span className="text-xs font-medium text-slate-300">
                            {msg.senderName} {msg.senderId === user?.id ? '(You)' : ''}
                          </span>
                          <span className="text-xs text-slate-500">
                            {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div
                          className={`inline-block rounded-2xl px-3 py-1.5 text-sm ${
                            msg.senderId === user?.id
                              ? 'bg-emerald-500/20 text-slate-100 rounded-tr-md'
                              : 'bg-slate-800 text-slate-100 rounded-tl-md'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Message input */}
              <form onSubmit={handleSendMessage} className="border-t border-slate-800 p-3 shrink-0">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Type a message…"
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none focus:ring-2 focus:border-emerald-400"
                    disabled={sending}
                  />
                  <PrimaryButton type="submit" loading={sending} className="w-auto">
                    {sending ? 'Sending…' : 'Send'}
                  </PrimaryButton>
                </div>
              </form>
            </div>

            {/* Notes panel (interviewer only) */}
            {isInterviewer && (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto p-3">
                  <Field label="Private Notes (Interviewer only)">
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Your private interview notes…"
                      className="w-full h-full min-h-[200px] rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-none focus:ring-2 focus:border-emerald-400 resize-none"
                    />
                  </Field>
                </div>
                <div className="border-t border-slate-800 p-3 shrink-0">
                  <PrimaryButton onClick={handleSaveNotes} loading={savingNotes} className="w-full">
                    {savingNotes ? 'Saving…' : 'Save Notes'}
                  </PrimaryButton>
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}