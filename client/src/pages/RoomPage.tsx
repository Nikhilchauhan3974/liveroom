import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Star } from 'lucide-react';
import { roomsApi, type Room, type Message, type PresenceUser, type RoomLanguage, ApiError } from '../lib/api';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { getSocket } from '../lib/socket';
import { PrimaryButton, ErrorBanner, Field } from '../components/form';
import CollabEditor from '../components/CollabEditor';
import Timer from '../components/Timer';

type SideTab = 'chat' | 'timer' | 'notes';

const LANGUAGES: { value: RoomLanguage; label: string }[] = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'cpp', label: 'C++' },
];

const STATUS_STYLE: Record<string, string> = {
  pending: 'bg-amber-400/10 text-amber-300 border-amber-400/40',
  upcoming: 'bg-sky-400/10 text-sky-300 border-sky-400/40',
  live: 'bg-emerald-400/10 text-emerald-300 border-emerald-400/40',
  completed: 'bg-slate-500/10 text-slate-400 border-slate-500/40',
};

/**
 * Live interview room — responsive split-pane:
 *   main pane : shared code editor (Yjs + Monaco, language selector)
 *   right bar : tabs → Chat / Timer / Notes & Rating (notes tab is
 *               interviewer-only; candidates never see it).
 * Top bar     : back link, title, status, eligibility pills, presence
 *               avatars, copy invite, connection status.
 */
export default function RoomPage() {
  const { user } = useAuth();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'checking' | 'allowed' | 'denied'>('checking');
  const [micStatus, setMicStatus] = useState<'checking' | 'allowed' | 'denied'>('checking');
  const requestPermissions = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setCameraStatus('allowed');
      setMicStatus('allowed');
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setCameraStatus('denied');
      setMicStatus('denied');
    }
  };
  
  useEffect(() => {
    requestPermissions();
  }, []);
  const { roomId = '' } = useParams<{ roomId: string }>();
  const navigate = useNavigate();

  const [room, setRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [rating, setRatingState] = useState(0);
  const [language, setLanguage] = useState<RoomLanguage>('javascript');
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [connected, setConnected] = useState(false);
  const [sideTab, setSideTab] = useState<SideTab>('chat');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const isInterviewer = !!room && (room.interviewer?.id === user?.id || room.interviewer?._id === user?.id);
  const inviteUrl = `${window.location.origin}/join/${room?.inviteCode ?? ''}`;

  useEffect(() => {
    if (!roomId) return;
    loadRoom();
  }, [roomId]);

  async function loadRoom() {
    setLoading(true);
    setError(null);
    try {
      const [roomData, messagesData] = await Promise.all([
        roomsApi.get(roomId),
        roomsApi.getMessages(roomId, { limit: 100 }),
      ]);
      setRoom(roomData.room);
      setMessages(messagesData.messages.reverse()); // oldest first
      setLanguage((roomData.room.language as RoomLanguage) ?? 'javascript');
      if (roomData.room.interviewer?.id === user?.id) {
        void loadPrivate(roomData.room.id ?? roomData.room._id ?? roomId);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        navigate('/app');
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        setError('You are not a participant in this room.');
      } else {
        setError(err instanceof ApiError ? err.message : 'Failed to load room');
      }
    } finally {
      setLoading(false);
    }
  }

  async function loadPrivate(rid: string) {
    try {
      const [notesData, ratingData] = await Promise.all([roomsApi.getNotes(rid), roomsApi.getRating(rid)]);
      setNotes(notesData.notes);
      setRatingState(ratingData.rating ?? 0);
    } catch {
      // Non-fatal: private data is unavailable; the tabs still render.
    }
  }

  // ---- Socket: presence, live chat, start-request pings, connection state
  useEffect(() => {
    const socket = getSocket();
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onPresence = (payload: { roomId: string; users: PresenceUser[] }) => {
      if (payload.roomId === roomId) setPresence(payload.users ?? []);
    };
    const onChat = (msg: Message) => {
      // Server broadcasts to everyone EXCEPT the sender; dedupe defensively.
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    };
    const onHistory = (msgs: Message[]) => {
      // Restore path after reconnect: replace the local list.
      setMessages(msgs ?? []);
    };
    const onStartRequested = (payload: { roomId: string }) => {
      if (payload.roomId === roomId) setRoom((prev) => (prev ? { ...prev, startRequestedByCandidate: true } : prev));
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:presence', onPresence);
    socket.on('chat:message', onChat);
    socket.on('chat:history', onHistory);
    socket.on('room:start-requested', onStartRequested);

    socket.emit('room:join', roomId, () => {
      /* ack handled by the server-side presence broadcast */
    });

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:presence', onPresence);
      socket.off('chat:message', onChat);
      socket.off('chat:history', onHistory);
      socket.off('room:start-requested', onStartRequested);
      socket.emit('room:leave', roomId);
    };
  }, [roomId]);

  // ---- Chat send (Enter or button)
  const handleSend = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      const text = newMessage.trim();
      if (!text || !roomId) return;
      setSending(true);
      try {
        // Live-first: broadcast over the socket, then persist via REST.
        getSocket().emit('chat:message', { roomId, text });
        const { message } = await roomsApi.addMessage(roomId, text);
        setMessages((prev) => [...prev, message]);
        setNewMessage('');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Failed to send message');
      } finally {
        setSending(false);
      }
    },
    [newMessage, roomId]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // ---- Language switching (REST persists; socket tells the other pane)
  async function switchLanguage(lang: RoomLanguage) {
    setLanguage(lang);
    getSocket().emit('code:language', { roomId, language: lang });
    try {
      await roomsApi.setLanguage(roomId, lang);
    } catch {
      /* cosmetic failure — the peer still switched via the socket */
    }
  }

  // ---- Notes auto-save (debounced) + rating
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [notesSaved, setNotesSaved] = useState(false);

  useEffect(() => {
    if (!isInterviewer || !room) return;
    notesTimer.current = setTimeout(async () => {
      setSavingNotes(true);
      try {
        await roomsApi.setNotes(room.id ?? room._id ?? roomId, notes);
        setNotesSaved(true);
        setTimeout(() => setNotesSaved(false), 1200);
      } catch {
        /* keep the last good value; the Save button is the manual fallback */
      } finally {
        setSavingNotes(false);
      }
    }, 800);
    return () => {
      if (notesTimer.current) clearTimeout(notesTimer.current);
    };
  }, [notes, isInterviewer, room, roomId]);

  async function saveNow() {
    if (!isInterviewer) return;
    setSavingNotes(true);
    try {
      await roomsApi.setNotes(roomId, notes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save notes');
    } finally {
      setSavingNotes(false);
    }
  }

  async function pickRating(stars: number) {
    if (!isInterviewer) return;
    setRatingState(stars);
    try {
      await roomsApi.setRating(roomId, stars);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save rating');
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* no-op */
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  if (!room) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8 text-center">
        {error ? <ErrorBanner message={error} /> : <p className="text-slate-400">Room not found</p>}
        <PrimaryButton onClick={() => navigate('/app')} className="mt-4 w-auto">
          Back to Dashboard
        </PrimaryButton>
      </div>
    );
  }

  // Pre-join lobby / permission check
  if (!connected) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-slate-100">
        <h2 className="text-2xl font-bold mb-6">Join Interview</h2>
        <div className="bg-slate-800/50 rounded-2xl p-8 mb-8">
          <div className="flex items-center gap-3 mb-4">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="h-32 w-40 rounded-lg border border-slate-700"
            />
          </div>
          <div>
            <p className="text-sm text-slate-400 mb-2">Camera & Microphone Access</p>
            <div className="flex gap-2">
              <span className={`inline-flex items-center roundedbg-${
                cameraStatus === 'allowed' ? 'emerald-500' : cameraStatus === 'denied' ? 'rose-500' : 'amber-500'
              }/20 border-${
                cameraStatus === 'allowed' ? 'emerald-400' : cameraStatus === 'denied' ? 'rose-400' : 'amber-400'
              }/40 text-${
                cameraStatus === 'allowed' ? 'emerald-300' : cameraStatus === 'denied' ? 'rose-300' : 'amber-300'
              } px-3 py-1.5 text-xs font-medium ${
                cameraStatus === 'allowed' ? 'shadow-emerald-200' : cameraStatus === 'denied' ? 'shadow-rose-200' : 'shadow-amber-200'
              }`}>
                <span className="w-2 h-2 rounded-full {${
                  cameraStatus === 'allowed'
                    ? 'bg-emerald-400'
                    : cameraStatus === 'denied'
                    ? 'bg-rose-400'
                    : 'bg-amber-400'
                }}"></span>
                <span>{cameraStatus.toUpperCase()}</span>
              </span>
            </div>
            <div className="mt-3">
              <p className="text-xs text-slate-500">Camera: {cameraStatus}</p>
              <p className="text-xs text-slate-500">Microphone: {micStatus.toUpperCase()}</p>
              {cameraStatus !== 'allowed' || micStatus !== 'allowed' && (
                <button
                  onClick={() => requestPermissions()}
                  className="mt-2 rounded-lg border border-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  Request Permissions
                </button>
              )}
            </div>
          </div>
        </div>
        <button
          onClick={() => navigate('/app')}
          className="mt-6 rounded-lg border border-slate-600 px-4 py-2 text-sm text-slate-300 hover:text-slate-200"
        >
          Skip interview
        </button>
      </div>
    );
  }

  const eligibility: string[] = [];
  if (room.eligibility?.camera) eligibility.push('Camera');
  if (room.eligibility?.audio) eligibility.push('Audio');
  if (room.eligibility?.screenShare) eligibility.push('Screen share');

  const sideTabs: { key: SideTab; label: string; interviewerOnly?: boolean }[] = [
    { key: 'chat', label: 'Chat' },
    { key: 'timer', label: 'Timer' },
    { key: 'notes', label: 'Notes & Rating', interviewerOnly: true },
  ];

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      {/* ---- Top bar ---- */}
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-800 bg-slate-900 px-4 py-3">
        <Link to="/app" className="flex items-center gap-1.5 text-sm text-slate-400 transition hover:text-slate-200">
          <ArrowLeft size={15} /> Back to Dashboard
        </Link>
        <h1 className="min-w-0 flex-1 truncate font-semibold text-slate-100">{room.title}</h1>

        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_STYLE[room.status] ?? ''}`}>
          {room.status}
        </span>

        {eligibility.length > 0 && (
          <div className="hidden items-center gap-1 md:flex">
            {eligibility.map((e) => (
              <span key={e} className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                {e}
              </span>
            ))}
          </div>
        )}

        {/* Presence avatars */}
        <div className="flex items-center gap-1.5" title={presence.map((p) => p.name || p.userId).join(', ') || 'No one online yet'}>
          <div className="flex -space-x-1.5">
            {presence.slice(0, 4).map((p, i) => (
              <span
                key={`${p.userId}-${i}`}
                className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-[10px] font-bold text-slate-200"
              >
                {(p.name || p.userId).slice(0, 1).toUpperCase()}
              </span>
            ))}
          </div>
          <span className="text-xs text-slate-400">{presence.length} online</span>
        </div>

        <button
          onClick={copyInvite}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-slate-500"
        >
          {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy invite'}
        </button>

        <span className={`flex items-center gap-1.5 text-xs ${connected ? 'text-emerald-300' : 'text-rose-400'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-rose-400 animate-pulse'}`} />
          {connected ? 'Connected' : 'Reconnecting…'}
        </span>
      </header>

      {error && <div className="px-4 pt-3"><ErrorBanner message={error} /></div>}

      {/* Start-request alert (both roles see their own signal; interviewer approves) */}
      {room.startRequestedByCandidate && room.status !== 'live' && isInterviewer && (
        <div className="flex items-center justify-between border-b border-amber-400/30 bg-amber-400/10 px-4 py-2 text-sm text-amber-300">
          <span>The candidate is ready to start.</span>
          <button
            onClick={async () => {
              try {
                const { room: updated } = await roomsApi.updateStatus(roomId, 'live');
                setRoom(updated);
              } catch (err) {
                setError(err instanceof ApiError ? err.message : 'Failed to start');
              }
            }}
            className="rounded-lg bg-amber-400 px-3 py-1 text-xs font-semibold text-slate-950 transition hover:bg-amber-300"
          >
            Approve & start
          </button>
        </div>
      )}

      {/* ---- Split pane ---- */}
      <div className="flex flex-1 overflow-hidden">
        {/* Main pane: editor with language selector */}
        <div className="flex flex-1 flex-col min-w-0 border-r border-slate-800">
          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
            <select
              value={language}
              onChange={(e) => switchLanguage(e.target.value as RoomLanguage)}
              aria-label="Editor language"
              className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 outline-none focus:border-emerald-400"
            >
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>{l.label}</option>
              ))}
            </select>
            <span className="text-xs text-slate-500">Synced with your partner in real time</span>
          </div>
          <div className="min-h-0 flex-1">
            {user ? (
              <CollabEditor
                roomId={roomId}
                userId={user.id}
                userName={user.name}
                initialLanguage={language}
                onLanguageChange={(l) => setLanguage(l as RoomLanguage)}
              />
            ) : (
              <div className="flex h-full items-center justify-center text-slate-500">Editor</div>
            )}
          </div>
        </div>

        {/* Right sidebar: tabs */}
        <aside className="flex w-80 shrink-0 flex-col border-l border-slate-800 bg-slate-900 xl:w-96">
          <div className="flex border-b border-slate-800">
            {sideTabs
              .filter((t) => !t.interviewerOnly || isInterviewer)
              .map((t) => (
                <button
                  key={t.key}
                  onClick={() => setSideTab(t.key)}
                  className={`flex-1 py-2.5 text-xs font-medium transition ${
                    sideTab === t.key
                      ? 'border-b-2 border-emerald-400 bg-slate-800/50 text-slate-100'
                      : 'border-b-2 border-transparent text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
          </div>

          {/* ---- Chat ---- */}
          {sideTab === 'chat' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-3">
                {messages.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500">No messages yet. Start the conversation!</p>
                ) : (
                  <div className="space-y-3">
                    {messages.map((msg) => {
                      const mine = msg.senderId === user?.id;
                      return (
                        <div key={msg.id} className={`flex gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                          <div className="flex max-w-[75%] flex-col">
                            <div className="mb-0.5 flex items-baseline gap-1 text-xs">
                              <span className="font-medium text-slate-300">
                                {msg.senderName || (mine ? 'You' : 'Participant')}
                                {msg.senderRole === 'interviewer' ? ' (interviewer)' : ''}
                              </span>
                              <span className="text-slate-500">
                                {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <div
                              className={`inline-block rounded-2xl px-3 py-1.5 text-sm ${
                                mine ? 'rounded-tr-md bg-emerald-500/20' : 'rounded-tl-md bg-slate-800'
                              }`}
                            >
                              {msg.text}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
              <form onSubmit={handleSend} className="shrink-0 border-t border-slate-800 p-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Type a message…"
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30"
                    disabled={sending}
                  />
                  <PrimaryButton type="submit" loading={sending} className="w-auto shrink-0">
                    {sending ? '…' : 'Send'}
                  </PrimaryButton>
                </div>
              </form>
            </div>
          )}

          {/* ---- Timer ---- */}
          {sideTab === 'timer' && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
              <Timer roomId={roomId} isInterviewer={isInterviewer} />
              {isInterviewer ? (
                <p className="max-w-[240px] text-center text-xs text-slate-500">
                  You control the shared timer — the candidate sees the same clock in real time.
                </p>
              ) : (
                <p className="max-w-[240px] text-center text-xs text-slate-500">
                  The interviewer controls the timer. It will start when the interview begins.
                </p>
              )}
            </div>
          )}

          {/* ---- Notes & Rating (interviewer only) ---- */}
          {sideTab === 'notes' && isInterviewer && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto p-3">
                <Field label="Private notes (never visible to the candidate)">
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Strengths, gaps, follow-ups…"
                    className="min-h-[180px] w-full resize-none rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30"
                  />
                </Field>
                <div className="mt-3 flex items-center justify-between text-xs">
                  <span className="text-slate-500">
                    {savingNotes ? 'Saving…' : notesSaved ? 'Saved ✓' : 'Auto-saves as you type'}
                  </span>
                  <PrimaryButton onClick={saveNow} loading={savingNotes} className="w-auto">
                    Save now
                  </PrimaryButton>
                </div>
              </div>
              <div className="shrink-0 border-t border-slate-800 p-3">
                <span className="mb-1.5 block text-xs font-medium text-slate-400">Rate this candidate</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      onClick={() => pickRating(n)}
                      aria-label={`${n} star${n > 1 ? 's' : ''}`}
                      className="p-1 transition hover:scale-110"
                    >
                      <Star
                        size={20}
                        className={n <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-600'}
                      />
                    </button>
                  ))}
                </div>
                {rating > 0 && <p className="mt-1 text-xs text-amber-300">Rated {rating}/5</p>}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
