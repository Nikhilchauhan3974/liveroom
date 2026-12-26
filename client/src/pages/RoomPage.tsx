import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  LogOut,
  Mic,
  MicOff,
  Monitor,
  Radio,
  Star,
  Video,
  VideoOff,
} from 'lucide-react';
import { roomsApi, ApiError, type Message, type Room, type TimerState } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getSocket } from '../lib/socket';
import { ErrorBanner, PrimaryButton } from '../components/form';
import CollabEditor from '../components/CollabEditor';
import ErrorBoundary from '../components/ErrorBoundary';
import Timer from '../components/Timer';

/* ──────────────────────────────────────────────────────────────────────────────
   Local types + helpers
──────────────────────────────────────────────────────────────────────────────── */

type MediaStatus = 'checking' | 'allowed' | 'denied';
type SideTab = 'chat' | 'timer' | 'notes';

/** What the socket roster gives us per seat. */
interface PresenceSeat {
  id: string;
  role?: string;
  name?: string;
}

/** The server's room payload is a superset of the client's `Room` type
 *  (snake_case Supabase fields mapped to camelCase in the service layer). */
interface RoomDetail extends Room {
  ownerId?: string;
  interviewerId?: string;
  candidateId?: string;
  timer?: TimerState;
  notes?: string;
  rating?: number;
}

/** Never throws on undefined/null names — always yields a 1-char initial. */
const safeInitial = (val: unknown, fallback = '?'): string => {
  const s = typeof val === 'string' ? val.trim() : '';
  return (s || fallback).slice(0, 1).toUpperCase();
};

const MEDIA_PILL: Record<MediaStatus, string> = {
  checking: 'border-slate-600/50 bg-slate-600/10 text-slate-300',
  allowed: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  denied: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

/** Public STUN servers for P2P candidate gathering (no TURN needed in-betweeen
 *  browsers on the same LAN / most public networks). */
const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
};

const fmtTime = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

/* ──────────────────────────────────────────────────────────────────────────────
   Stage A — Pre-Join Lobby
──────────────────────────────────────────────────────────────────────────────── */

interface LobbyProps {
  room: RoomDetail;
  userName: string;
  isInterviewer: boolean;
  mediaStatus: { cam: MediaStatus; mic: MediaStatus };
  streamRef: React.MutableRefObject<MediaStream | null>;
  requestPermissions: () => Promise<void>;
  onJoin: () => void;
  joinError: string | null;
}

function PreJoinLobby({
  room,
  userName,
  isInterviewer,
  mediaStatus,
  streamRef,
  requestPermissions,
  onJoin,
  joinError,
}: LobbyProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  // Attach the stored stream to the preview <video> (guarded — ref may be null).
  useEffect(() => {
    if (videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [mediaStatus.cam, mediaStatus.mic, streamRef]);

  const camAllowed = mediaStatus.cam === 'allowed';
  const anyDenied = mediaStatus.cam === 'denied' || mediaStatus.mic === 'denied';
  const anyChecking = mediaStatus.cam === 'checking' || mediaStatus.mic === 'checking';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-950 p-6">
      <div className="flex items-center gap-3 text-slate-400">
        <Link to="/" className="rounded-lg p-2 transition hover:bg-slate-800">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <p className="text-sm font-semibold text-slate-100">{room.title || 'Loading…'}</p>
          <p className="text-xs text-slate-500">
            {isInterviewer ? "You're the Interviewer" : "You're the Candidate"} · {userName}
          </p>
        </div>
      </div>

      {/* Video preview card */}
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-black shadow-2xl ring-1 ring-slate-800">
        <video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full object-cover" />

        {(!camAllowed || !streamRef.current) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/85">
            <VideoOff className="h-12 w-12 text-slate-600" />
            <p className="px-6 text-center text-sm text-slate-400">
              {anyDenied
                ? 'Camera or microphone was blocked. You can still join without them.'
                : anyChecking
                  ? 'Waiting for camera & mic permissions…'
                  : 'Camera is off — you can still join the interview.'}
            </p>
            <button
              onClick={() => requestPermissions()}
              className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              Retry permissions
            </button>
          </div>
        )}

        {/* Status pills */}
        <div className="absolute bottom-3 left-3 flex gap-2">
          <span className={`rounded-full border px-3 py-1 text-xs font-medium ${MEDIA_PILL[mediaStatus.cam]}`}>
            {mediaStatus.cam === 'allowed' ? 'Camera on' : mediaStatus.cam === 'denied' ? 'Camera off' : 'Camera…'}
          </span>
          <span className={`rounded-full border px-3 py-1 text-xs font-medium ${MEDIA_PILL[mediaStatus.mic]}`}>
            {mediaStatus.mic === 'allowed' ? 'Mic on' : mediaStatus.mic === 'denied' ? 'Mic off' : 'Mic…'}
          </span>
        </div>
      </div>

      {joinError && <div className="w-full max-w-lg"><ErrorBanner message={joinError} /></div>}

      <div className="w-full max-w-lg">
        <PrimaryButton onClick={onJoin}>
          <span className="flex items-center gap-2 text-base">
            <Check className="h-5 w-5" /> Join Interview
          </span>
        </PrimaryButton>
      </div>
      <p className="max-w-xs text-center text-xs text-slate-500">
        You can join even if the camera or mic are off. The room will wait for both
        participants to be present before the shared editor activates.
      </p>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────────────
   RoomPage
──────────────────────────────────────────────────────────────────────────────── */

export default function RoomPage() {
  const { user } = useAuth();
  const { roomId = '' } = useParams<{ roomId: string }>();
  const navigate = useNavigate();

  /* ── Refs ────────────────────────────────────────────────────────────────── */
  const streamRef = useRef<MediaStream | null>(null);
  const notesTimer = useRef<number | undefined>(undefined);

  // WebRTC state (lives in refs — re-created lazily, survives re-renders).
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const videoSenderRef = useRef<RTCRtpSender | null>(null);
  const audioSenderRef = useRef<RTCRtpSender | null>(null);
  const activeVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const isOffererRef = useRef(false);
  const webrtcNegotiatedRef = useRef(false);
  const screenShareStreamRef = useRef<MediaStream | null>(null);

  /* ── State ───────────────────────────────────────────────────────────────── */
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [mediaStatus, setMediaStatus] = useState<{ cam: MediaStatus; mic: MediaStatus }>({
    cam: 'checking',
    mic: 'checking',
  });
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);

  const [connected, setConnected] = useState(false);
  const [presence, setPresence] = useState<PresenceSeat[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [language, setLanguage] = useState<string>('javascript');
  const [sideTab, setSideTab] = useState<SideTab>('chat');
  const [notes, setNotes] = useState('');
  const [rating, setRating] = useState(0);
  const [notesSaved, setNotesSaved] = useState(false);

  // WebRTC UI state.
  const [sharing, setSharing] = useState(false);
  const [remoteVideoActive, setRemoteVideoActive] = useState(false);

  /* ── Derived ─────────────────────────────────────────────────────────────── */
  const isInterviewer = useMemo(() => {
    if (!room || !user) return false;
    return room.ownerId === user.id || room.interviewerId === user.id;
  }, [room, user]);

  const safePresence = Array.isArray(presence) ? presence : [];
  const safeMessages = Array.isArray(messages) ? messages : [];

  /* ── Media permissions ───────────────────────────────────────────────────── */
  const requestPermissions = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Media unavailable');
      setMediaStatus({ cam: 'checking', mic: 'checking' });
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = stream;
      setMediaStatus({ cam: 'allowed', mic: 'allowed' });
      setCamOn(true);
      setMicOn(true);
    } catch {
      // Denial is not fatal — joining is still allowed (observer fallback).
      setMediaStatus({ cam: 'denied', mic: 'denied' });
    }
  }, []);

  useEffect(() => {
    requestPermissions();
    // Clean up the stream when the whole page unmounts.
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [requestPermissions]);

  const toggleCamera = useCallback(() => {
    setCamOn((prev) => {
      const next = !prev;
      streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
      return next;
    });
  }, []);

  const toggleMic = useCallback(() => {
    setMicOn((prev) => {
      const next = !prev;
      streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
      return next;
    });
  }, []);

  /* ── Load room + initial data ────────────────────────────────────────────── */
  useEffect(() => {
    if (!roomId || !user) return;
    let cancelled = false;

    (async () => {
      setLoadError(null);
      try {
        const { room: r } = await roomsApi.get(roomId);
        if (cancelled) return;
        const detail = r as RoomDetail;
        setRoom(detail);
        setLanguage(detail.language || 'javascript');

        // Chat history.
        try {
          const { messages: msgs } = await roomsApi.getMessages(roomId, { limit: 50 });
          if (!cancelled) setMessages(Array.isArray(msgs) ? msgs : []);
        } catch {
          /* non-fatal */
        }

        // Interviewer-only private data.
        if (isInterviewer) {
          try {
            const [n, rt] = await Promise.all([
              roomsApi.getNotes(roomId).catch(() => ({ notes: '' })),
              roomsApi.getRating(roomId).catch(() => ({ rating: undefined })),
            ]);
            if (cancelled) return;
            setNotes(typeof n.notes === 'string' ? n.notes : '');
            setRating(typeof rt.rating === 'number' ? rt.rating : 0);
          } catch {
            /* non-fatal */
          }
        }
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof ApiError ? err.message : 'Could not load this room');
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, user, isInterviewer]);

  /* ── Socket wiring ───────────────────────────────────────────────────────── */
  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    const onPresence = (payload: { roomId?: string; users?: unknown }) => {
      if (payload?.roomId && payload.roomId !== roomId) return;
      setPresence(Array.isArray(payload?.users) ? (payload.users as PresenceSeat[]) : []);
    };

    const onChat = (msg: Message) => {
      if (msg?.roomId !== roomId) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    };

    const onLanguage = (payload: { roomId?: string; language?: string }) => {
      if (payload?.roomId !== roomId || !payload.language) return;
      setLanguage(payload.language);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:presence', onPresence);
    socket.on('chat:message', onChat);
    socket.on('code:language', onLanguage);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:presence', onPresence);
      socket.off('chat:message', onChat);
      socket.off('code:language', onLanguage);
    };
  }, [roomId]);

  /* ── Stage transitions ───────────────────────────────────────────────────── */
  const handleJoin = useCallback(() => {
    if (!roomId) return;
    setJoinError(null);
    setJoined(true);
    const socket = getSocket();
    socket.emit('room:join', roomId, (res: { ok?: boolean; error?: string }) => {
      if (!res?.ok) setJoinError(res?.error ?? 'Could not join the room');
    });
  }, [roomId]);

  const handleLeave = useCallback(() => {
    if (roomId) {
      const socket = getSocket();
      socket.emit('webrtc:leave', { roomId });
      socket.emit('room:leave', roomId);
      socket.emit('yjs-leave-room', roomId);
    }
    // Tear down WebRTC (peers receive `webrtc:leave` via the server relay).
    pcRef.current?.close();
    pcRef.current = null;
    webrtcNegotiatedRef.current = false;
    isOffererRef.current = false;
    pendingIceRef.current = [];
    screenShareStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
    screenShareStreamRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    navigate('/');
  }, [roomId, navigate]);

  /* ── Chat ────────────────────────────────────────────────────────────────── */
  const sendChat = useCallback(() => {
    const text = chatInput.trim();
    if (!text || !roomId || !user) return;
    getSocket().emit('chat:message', { roomId, text }, (res: { ok?: boolean; error?: string }) => {
      if (!res?.ok) setJoinError(res?.error ?? 'Could not send the message');
    });
    setChatInput('');
  }, [chatInput, roomId, user]);

  /* ── Language ────────────────────────────────────────────────────────────── */
  const changeLanguage = useCallback(
    (lang: string) => {
      setLanguage(lang);
      getSocket().emit('code:language', { roomId, language: lang });
    },
    [roomId],
  );

  /* ── WebRTC P2P video/audio (signaling relayed by the server) ───────────── */
  /** Lazily create the RTCPeerConnection, attach local tracks (or run
   *  recvonly when the local browser has no camera), wire up ICE + ontrack. */
  const ensurePc = useCallback((): RTCPeerConnection => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    // Outgoing tracks: active video (camera or screen-share) + mic, if any.
    const localStream = streamRef.current;
    const videoTrack = activeVideoTrackRef.current ?? localStream?.getVideoTracks()[0] ?? null;
    const audioTrack = localStream?.getAudioTracks()[0] ?? null;
    const carrier = localStream ?? (videoTrack ? new MediaStream([videoTrack]) : undefined);
    if (videoTrack && carrier) {
      videoSenderRef.current = pc.addTrack(videoTrack, carrier);
    }
    if (audioTrack && carrier) {
      audioSenderRef.current = pc.addTrack(audioTrack, carrier);
    }
    // Always be able to RECEIVE even with no local media (recvonly fallback).
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });

    pc.onicecandidate = (ev) => {
      if (ev.candidate && roomId) {
        getSocket().emit('webrtc:ice-candidate', {
          roomId,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (stream && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;
        setRemoteVideoActive(true);
      }
    };

    return pc;
  }, [roomId]);

  /** Create the offer. */
  const createOffer = useCallback(async () => {
    const pc = ensurePc();
    isOffererRef.current = true;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      getSocket().emit('webrtc:offer', { roomId, sdp: offer });
    } catch (err) {
      console.error('[webrtc] createOffer failed:', err);
      isOffererRef.current = false;
    }
  }, [ensurePc, roomId]);

  /** Who initiates the call? Deterministic rule so both sides agree without
   *  racing (glare): the room owner/interviewer offers; otherwise the
   *  participant with the higher userId offers. */
  const shouldOffer = useMemo(() => {
    if (!room || !user) return false;
    const remote = safePresence.find((p) => p.id !== user.id);
    if (!remote) return false;
    if (user.id === room.ownerId) return true;
    if (remote.role === 'interviewer' && user.role !== 'interviewer') return false;
    return remote.id > user.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, user, safePresence]);

  // Socket-driven WebRTC signaling (offer/answer/ICE/leave).
  useEffect(() => {
    const socket = getSocket();

    const onOffer = async (payload: { roomId?: string; sdp?: RTCSessionDescriptionInit; from?: string }) => {
      if (payload?.roomId !== roomId || !payload.sdp) return;
      try {
        const pc = ensurePc();
        isOffererRef.current = false;
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        // Flush ICE candidates queued before the remote description landed.
        for (const c of pendingIceRef.current) {
          await pc.addIceCandidate(c as RTCIceCandidateInit).catch(() => {});
        }
        pendingIceRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', { roomId, sdp: answer });
      } catch (err) {
        console.error('[webrtc] offer handling failed:', err);
      }
    };

    const onAnswer = async (payload: { roomId?: string; sdp?: RTCSessionDescriptionInit }) => {
      if (payload?.roomId !== roomId || !payload.sdp) return;
      const pc = pcRef.current;
      if (!pc) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        for (const c of pendingIceRef.current) {
          await pc.addIceCandidate(c as RTCIceCandidateInit).catch(() => {});
        }
        pendingIceRef.current = [];
      } catch (err) {
        console.error('[webrtc] answer handling failed:', err);
      }
    };

    const onIce = async (payload: { roomId?: string; candidate?: unknown }) => {
      if (payload?.roomId !== roomId || !payload.candidate) return;
      const candidate = payload.candidate as RTCIceCandidateInit;
      const pc = pcRef.current;
      if (!pc) {
        pendingIceRef.current.push(candidate);
        return;
      }
      if (pc.remoteDescription) {
        await pc.addIceCandidate(candidate).catch(() => {});
      } else {
        pendingIceRef.current.push(candidate);
      }
    };

    const onPeerLeave = () => {
      // The other side disconnected — tear down so a fresh join can
      // renegotiate cleanly.
      pcRef.current?.close();
      pcRef.current = null;
      webrtcNegotiatedRef.current = false;
      isOffererRef.current = false;
      pendingIceRef.current = [];
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      setRemoteVideoActive(false);
    };

    socket.on('webrtc:offer', onOffer);
    socket.on('webrtc:answer', onAnswer);
    socket.on('webrtc:ice-candidate', onIce);
    socket.on('webrtc:leave', onPeerLeave);

    return () => {
      socket.off('webrtc:offer', onOffer);
      socket.off('webrtc:answer', onAnswer);
      socket.off('webrtc:ice-candidate', onIce);
      socket.off('webrtc:leave', onPeerLeave);
    };
  }, [roomId, ensurePc]);

  // Initiate the call once we're connected and we're the deterministic offerer.
  useEffect(() => {
    if (!shouldOffer || !connected) return;
    if (webrtcNegotiatedRef.current) return;
    webrtcNegotiatedRef.current = true;
    void createOffer();
  }, [shouldOffer, connected, createOffer]);

  /** Announce readiness (server relays to the room). */
  useEffect(() => {
    if (!joined) return;
    getSocket().emit('webrtc:ready', { roomId });
  }, [joined, roomId]);

  /** Screen share: getDisplayMedia → replace the outgoing video track on the
   *  RTCPeerConnection sender (peers keep the same stream — no renegotiation).
   *  Toggling off (or the browser's own "Stop sharing" button) restores cam. */
  const toggleScreenShare = useCallback(async () => {
    if (!sharing) {
      try {
        if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('getDisplayMedia unavailable');
        const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        screenShareStreamRef.current = screen;
        const screenVideo = screen.getVideoTracks()[0];
        if (!screenVideo) return;
        activeVideoTrackRef.current = screenVideo;

        // Make sure a video sender exists (create the connection if needed).
        ensurePc();
        const pc = pcRef.current!;
        const sender = videoSenderRef.current ?? pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          videoSenderRef.current = sender;
          await sender.replaceTrack(screenVideo);
        }
        // The browser's own "Stop sharing" button ends the track.
        screenVideo.onended = () => {
          setSharing(false);
          screenShareStreamRef.current = null;
          const camTrack = streamRef.current?.getVideoTracks()[0] ?? null;
          activeVideoTrackRef.current = camTrack;
          const pc2 = pcRef.current;
          const sender2 = videoSenderRef.current ?? pc2?.getSenders().find((s) => s.track?.kind === 'video');
          if (pc2 && sender2) sender2.replaceTrack(camTrack).catch(() => {});
        };
        setSharing(true);
      } catch (err) {
        console.error('[webrtc] getDisplayMedia failed:', err);
      }
    } else {
      // Stop sharing — restore the camera track on the same sender.
      screenShareStreamRef.current?.getVideoTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      screenShareStreamRef.current = null;
      setSharing(false);
      const camTrack = streamRef.current?.getVideoTracks()[0] ?? null;
      activeVideoTrackRef.current = camTrack;
      const pc = pcRef.current;
      const sender = videoSenderRef.current ?? pc?.getSenders().find((s) => s.track?.kind === 'video');
      if (pc && sender) sender.replaceTrack(camTrack).catch(() => {});
    }
  }, [sharing, ensurePc]);

  /* ── Notes auto-save (interviewer only, debounced) ───────────────────────── */
  const changeNotes = useCallback((value: string) => {
    setNotes(value);
    setNotesSaved(false);
    window.clearTimeout(notesTimer.current);
    notesTimer.current = window.setTimeout(() => {
      roomsApi
        .setNotes(roomId, value)
        .then(() => setNotesSaved(true))
        .catch(() => {});
    }, 1200);
  }, [roomId]);

  const changeRating = useCallback(
    (value: number) => {
      setRating(value);
      roomsApi.setRating(roomId, value).catch(() => {});
    },
    [roomId],
  );

  /* ── Candidate "request start" ───────────────────────────────────────────── */
  const requestStart = useCallback(() => {
    roomsApi
      .requestStart(roomId)
      .then(() => setRoom((prev) => (prev ? { ...prev, startRequestedByCandidate: true } : prev)))
      .catch((err) => setJoinError(err instanceof ApiError ? err.message : 'Could not request start'));
  }, [roomId]);

  /* ── Render ──────────────────────────────────────────────────────────────── */
  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <ErrorBanner message={loadError} />
          <Link
            to="/"
            className="mt-4 inline-block rounded-lg bg-slate-800 px-4 py-2 text-sm text-slate-200 transition hover:bg-slate-700"
          >
            ← Back to home
          </Link>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  /* ── Stage A: Pre-Join Lobby ────────────────────────────────────────────── */
  if (!joined) {
    return (
      <ErrorBoundary label="Room Lobby">
        <PreJoinLobby
          room={room}
          userName={user.name || user.email}
          isInterviewer={isInterviewer}
          mediaStatus={mediaStatus}
          streamRef={streamRef}
          requestPermissions={requestPermissions}
          onJoin={handleJoin}
          joinError={joinError}
        />
      </ErrorBoundary>
    );
  }

  /* ── Stage B: Live 3-Pane Room ──────────────────────────────────────────── */
  const remote = safePresence.find((p) => p.id !== user.id);

  return (
    <ErrorBoundary label="Interview Room">
      <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
        {/* Top bar */}
        <header className="flex items-center gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2.5">
          <button
            onClick={handleLeave}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800"
            title="Leave room"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{room.title}</h1>

          <div className="hidden items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-400 sm:flex">
            <Radio className="h-3 w-3 animate-pulse" /> LIVE
          </div>

          <div
            className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-400"
            title={
              safePresence.length === 0
                ? 'Waiting for peers…'
                : safePresence
                    .map((p) =>
                      p.id === user.id
                        ? 'You'
                        : p.name
                          ? `${p.name}${p.role ? ` (${p.role})` : ''}`
                          : p.role ?? 'Peer'
                    )
                    .join(' · ')
            }
          >
            {safePresence.length} online
          </div>

          {room.inviteCode && (
            <button
              onClick={() => {
                navigator.clipboard?.writeText(room.inviteCode).catch(() => {});
              }}
              title="Copy invite code"
              className="hidden rounded-lg bg-slate-800 px-3 py-1 font-mono text-xs text-slate-300 transition hover:bg-slate-700 md:block"
            >
              {room.inviteCode} <Copy className="ml-1 inline h-3 w-3" />
            </button>
          )}

          <span
            className={`h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-rose-500'}`}
            title={connected ? 'Connected' : 'Disconnected'}
          />

          <button
            onClick={handleLeave}
            className="flex items-center gap-1.5 rounded-lg bg-rose-500/80 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-600"
          >
            <LogOut className="h-3.5 w-3.5" /> Leave
          </button>
        </header>

        {joinError && (
          <div className="border-b border-slate-800 px-3 py-2">
            <ErrorBanner message={joinError} />
          </div>
        )}

        {/* Candidate: request-start strip */}
        {!isInterviewer && (
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/60 px-4 py-2">
            <p className="text-xs text-slate-400">
              {room.startRequestedByCandidate
                ? 'You requested to start — the interviewer will begin the interview.'
                : 'When you are ready, let the interviewer know.'}
            </p>
            {!room.startRequestedByCandidate && (
              <button
                onClick={requestStart}
                className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                Request to start
              </button>
            )}
          </div>
        )}

        {/* Interviewer: candidate-ready banner */}
        {isInterviewer && room.startRequestedByCandidate && (
          <div className="flex items-center justify-between border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2">
            <p className="text-xs font-medium text-emerald-300">
              The candidate is ready — start the interview timer when you begin.
            </p>
            <button
              onClick={() => setSideTab('timer')}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              Open timer
            </button>
          </div>
        )}

        {/* Main layout */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-3">
          {/* Editor (65%) */}
          <section className="flex min-h-0 flex-col border-b border-slate-800 lg:col-span-2 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/50 px-3 py-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-400">
                Language
                <select
                  value={language}
                  onChange={(e) => changeLanguage(e.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
                >
                  <option value="javascript">JavaScript</option>
                  <option value="typescript">TypeScript</option>
                  <option value="python">Python</option>
                  <option value="java">Java</option>
                  <option value="cpp">C / C++</option>
                </select>
              </label>
            </div>
            <div className="min-h-0 flex-1">
              <ErrorBoundary label="Code Editor">
                <CollabEditor
                  roomId={room.id}
                  userId={user.id}
                  userName={user.name || user.email}
                  initialLanguage={language}
                  onLanguageChange={setLanguage}
                />
              </ErrorBoundary>
            </div>
          </section>

          {/* Sidebar (35%) */}
          <aside className="flex min-h-0 flex-col bg-slate-900/40">
            {/* Video tiles */}
            <div className="grid grid-cols-2 gap-2 border-b border-slate-800 p-3">
              <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-800/80 shadow-inner">
                {camOn && streamRef.current ? (
                  <LocalVideoTile streamRef={streamRef} />
                ) : (
                  <AvatarPlaceholder label={user.name || user.email} role={isInterviewer ? 'Interviewer' : 'Candidate'} />
                )}
                <span className="absolute bottom-1 left-1 rounded bg-slate-950/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                  You {isInterviewer ? '· Interviewer' : '· Candidate'}
                </span>
              </div>

              <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-800/80 shadow-inner">
                <RemoteVideoTile
                  videoRef={remoteVideoRef}
                  active={remoteVideoActive}
                  label={remote?.name || remote?.role || 'Peer'}
                />
                <span className="absolute bottom-1 left-1 rounded bg-slate-950/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                  {remote ? remote.name || remote.role || 'Peer' : '—'}
                </span>
                {remoteVideoActive && (
                  <span
                    className={`absolute right-1 top-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      sharing ? 'bg-emerald-500/80 text-slate-950' : 'bg-slate-950/70 text-emerald-300'
                    }`}
                  >
                    {sharing ? 'Sharing' : 'Live'}
                  </span>
                )}
              </div>
            </div>

            {/* Media controls */}
            <div className="flex gap-2 border-b border-slate-800 px-3 py-2">
              <button
                onClick={toggleMic}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  micOn ? 'bg-slate-800 text-slate-200 hover:bg-slate-700' : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                }`}
              >
                {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                {micOn ? 'Mute' : 'Unmute'}
              </button>
              <button
                onClick={toggleCamera}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  camOn ? 'bg-slate-800 text-slate-200 hover:bg-slate-700' : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                }`}
              >
                {camOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
                {camOn ? 'Stop cam' : 'Start cam'}
              </button>
              <button
                onClick={() => void toggleScreenShare()}
                title={sharing ? 'Stop sharing screen' : 'Share your screen'}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  sharing
                    ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" /> {sharing ? 'Stop share' : 'Share'}
              </button>
            </div>

            {/* Tabs */}
            <div className="flex border-b border-slate-800">
              {(['chat', 'timer', 'notes'] as SideTab[]).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setSideTab(tab)}
                  className={`flex-1 border-b-2 px-3 py-2 text-xs font-medium transition ${
                    sideTab === tab ? 'border-emerald-400 text-emerald-300' : 'border-transparent text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {tab === 'chat' ? 'Chat' : tab === 'timer' ? 'Timer' : 'Notes'}
                </button>
              ))}
            </div>

            {/* Tab content */}
            <div className="min-h-0 flex-1 overflow-hidden">
              <ErrorBoundary label="Side Panel">
                {sideTab === 'chat' && (
                  <ChatPanel messages={safeMessages} input={chatInput} onInput={setChatInput} onSend={sendChat} />
                )}
                {sideTab === 'timer' && (
                  <div className="flex h-full flex-col items-center justify-center gap-4 p-4">
                    <ErrorBoundary label="Timer">
                      <Timer roomId={room.id} isInterviewer={isInterviewer} />
                    </ErrorBoundary>
                    {isInterviewer ? (
                      <p className="text-center text-xs text-slate-500">
                        Only you can start, pause or reset the shared timer.
                      </p>
                    ) : (
                      <p className="text-center text-xs text-slate-500">
                        The interviewer controls the timer. It starts when they begin the interview.
                      </p>
                    )}
                  </div>
                )}
                {sideTab === 'notes' && (
                  <NotesPanel
                    isInterviewer={isInterviewer}
                    notes={notes}
                    onNotesChange={changeNotes}
                    notesSaved={notesSaved}
                    rating={rating}
                    onRatingChange={changeRating}
                  />
                )}
              </ErrorBoundary>
            </div>
          </aside>
        </div>
      </div>
    </ErrorBoundary>
  );
}

/* ──────────────────────────────────────────────────────────────────────────────
   Sub-components
──────────────────────────────────────────────────────────────────────────────── */

function LocalVideoTile({ streamRef }: { streamRef: React.MutableRefObject<MediaStream | null> }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && streamRef.current) ref.current.srcObject = streamRef.current;
  });
  return <video ref={ref} autoPlay playsInline muted className="h-full w-full object-cover" />;
}

/** Remote peer video — always rendered so the stream has a target the moment
 *  WebRTC delivers it; shows a placeholder until a remote stream arrives. */
function RemoteVideoTile({
  videoRef,
  active,
  label,
}: {
  videoRef: React.MutableRefObject<HTMLVideoElement | null>;
  active: boolean;
  label: string;
}) {
  const innerRef = useRef<HTMLVideoElement>(null);
  // Keep the shared ref (used by the WebRTC ontrack handler) pointing at the
  // mounted element so remote streams can be attached any time.
  useEffect(() => {
    videoRef.current = innerRef.current;
    return () => {
      videoRef.current = null;
    };
  }, [videoRef]);

  return active ? (
    <video ref={innerRef} autoPlay playsInline className="h-full w-full object-contain" />
  ) : (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 text-slate-500">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-700 text-sm font-bold text-slate-300">
        {safeInitial(label, '?')}
      </span>
      <span className="text-[10px]">{label} — waiting for video…</span>
    </div>
  );
}

function AvatarPlaceholder({ label, role }: { label: string; role: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 text-slate-500">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-700 text-sm font-bold text-slate-300">
        {safeInitial(label, role?.slice(0, 1) || '?')}
      </span>
      <span className="text-[10px]">{role}</span>
    </div>
  );
}

function ChatPanel({
  messages,
  input,
  onInput,
  onSend,
}: {
  messages: Message[];
  input: string;
  onInput: (v: string) => void;
  onSend: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div className="flex h-full flex-col">
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {messages.length === 0 && <p className="text-center text-xs text-slate-500">No messages yet — say hello 👋</p>}
        {messages.map((msg) => {
          const name = msg.senderName || 'User';
          const time = fmtTime(msg.createdAt);
          return (
            <div key={msg.id} className="max-w-[85%] rounded-xl bg-slate-800/80 p-2.5 text-sm">
              <p className="mb-0.5 text-xs font-semibold text-slate-400">
                {safeInitial(name)} · {name}
                {msg.senderRole ? <span className="font-normal text-slate-500"> ({msg.senderRole})</span> : null}
              </p>
              <p className="whitespace-pre-wrap break-words text-slate-100">{msg.text}</p>
              {time ? <p className="mt-1 text-right text-[10px] text-slate-500">{time}</p> : null}
            </div>
          );
        })}
      </div>
      <div className="border-t border-slate-800 p-3">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => onInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            placeholder="Type a message…"
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          <button
            onClick={onSend}
            className="rounded-lg bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}

function NotesPanel({
  isInterviewer,
  notes,
  onNotesChange,
  notesSaved,
  rating,
  onRatingChange,
}: {
  isInterviewer: boolean;
  notes: string;
  onNotesChange: (v: string) => void;
  notesSaved: boolean;
  rating: number;
  onRatingChange: (v: number) => void;
}) {
  if (!isInterviewer) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-xs leading-relaxed text-slate-500">
        Private notes and ratings are visible to the interviewer only.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Private notes</p>
        {notesSaved && <span className="text-[10px] font-medium text-emerald-400">Saved ✓</span>}
      </div>
      <textarea
        value={notes}
        onChange={(e) => onNotesChange(e.target.value)}
        rows={8}
        placeholder="Strengths, weaknesses, follow-ups… (never shown to the candidate)"
        className="min-h-0 flex-1 resize-none rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400 focus:outline-none"
      />
      <div>
        <p className="mb-1.5 text-xs font-semibold text-slate-400">Candidate rating</p>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              onClick={() => onRatingChange(star === rating ? 0 : star)}
              title={`Rate ${star}/5`}
              className={`transition ${star <= rating ? 'text-amber-400' : 'text-slate-600 hover:text-amber-300'}`}
            >
              <Star className="h-5 w-5" fill={star <= rating ? 'currentColor' : 'none'} />
            </button>
          ))}
          {rating > 0 && <span className="ml-2 self-center text-xs text-slate-400">{rating}/5</span>}
        </div>
      </div>
      <p className="text-[10px] text-slate-500">Notes save automatically. Ratings are private to you.</p>
    </div>
  );
}
