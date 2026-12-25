import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  Copy,
  CopyPlus,
  KeyRound,
  MessageCircle,
  Play,
  X,
} from 'lucide-react';
import { roomsApi, type Room, type RoomStatus, ApiError } from '../lib/api';
import { VITE_API_URL } from '../lib/apiConfig';
import { useAuth } from '../lib/auth';
import Navbar from '../components/Navbar';
import { PrimaryButton, ErrorBanner, Field, TextInput, SelectInput } from '../components/form';

type Tab = 'incoming' | 'pending' | 'completed';

const STATUS_DOT: Record<RoomStatus, string> = {
  pending: 'bg-amber-400',
  upcoming: 'bg-sky-400',
  live: 'bg-emerald-400',
  completed: 'bg-slate-500',
};

function statusLabel(s: RoomStatus) {
  return s === 'upcoming' ? 'Upcoming' : s === 'live' ? 'Live' : s.charAt(0).toUpperCase() + s.slice(1);
}

function formatDate(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString([], {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    });
  } catch {
    return iso;
  }
}

/**
 * Dashboard — unified room list with filter tabs for BOTH roles:
 *   - "Incoming/Upcoming" = status upcoming + live
 *   - "Pending"
 *   - "Completed"
 * Interviewer additionally gets the Schedule Interview modal; candidate
 * gets the join-by-invite-code bar.
 */
export default function RoomsPage() {
  const { user } = useAuth();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('incoming');
  const [showSchedule, setShowSchedule] = useState(false);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await roomsApi.listMyRooms();
      setRooms(data.rooms);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load rooms');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  const visible = useMemo(() => {
    switch (tab) {
      case 'incoming':
        return rooms.filter((r) => r.status === 'upcoming' || r.status === 'live');
      case 'pending':
        return rooms.filter((r) => r.status === 'pending');
      case 'completed':
        return rooms.filter((r) => r.status === 'completed');
    }
  }, [rooms, tab]);

  const isInterviewer = user?.role === 'interviewer';

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'incoming', label: 'Incoming / Upcoming', count: rooms.filter((r) => r.status === 'upcoming' || r.status === 'live').length },
    { key: 'pending', label: 'Pending', count: rooms.filter((r) => r.status === 'pending').length },
    { key: 'completed', label: 'Completed', count: rooms.filter((r) => r.status === 'completed').length },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar />
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">
            {isInterviewer ? 'Your Interviews' : 'Your Interviews'}
          </h1>
          {isInterviewer && (
            <button
              onClick={() => setShowSchedule(true)}
              className="flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              <CalendarClock size={15} /> Schedule Interview
            </button>
          )}
        </div>

        {error && <div className="mt-4"><ErrorBanner message={error} /></div>}

        {/* Candidate: join by invite code */}
        {!isInterviewer && (
          <JoinByCodeBar
            onJoined={(room) => {
              setRooms((prev) => [room, ...prev]);
            }}
          />
        )}

        {/* Filter tabs */}
        <div className="mt-6 flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-lg border px-4 py-2 text-sm transition ${
                tab === t.key
                  ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300'
                  : 'border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              {t.label}
              <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-400">{t.count}</span>
            </button>
          ))}
        </div>

        {/* Room cards */}
        <div className="mt-5 space-y-4">
          {visible.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center">
              <MessageCircle size={28} className="mx-auto text-slate-600" />
              <p className="mt-3 text-sm text-slate-400">
                {tab === 'completed' ? 'Nothing completed yet.' : 'No interviews in this view yet.'}
              </p>
            </div>
          ) : (
            visible.map((room) => (
              <RoomCard key={room.id ?? room._id} room={room} isInterviewer={isInterviewer} onChanged={loadRooms} />
            ))
          )}
        </div>
      </main>

      {showSchedule && isInterviewer && (
        <ScheduleModal
          onClose={() => setShowSchedule(false)}
          onCreated={(room) => {
            setRooms((prev) => [room, ...prev]);
            setShowSchedule(false);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function JoinByCodeBar({ onJoined }: { onJoined: (room: Room) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { room } = await roomsApi.joinByInviteCode(code.trim());
      onJoined(room);
      setCode('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not join room');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
      <div className="flex items-center gap-2 text-sm font-medium text-slate-300">
        <KeyRound size={16} className="text-emerald-400" /> Join with invite code
      </div>
      <div className="mt-3 flex gap-2">
        <TextInput
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="Enter your invite code"
          aria-label="Invite code"
          disabled={busy}
        />
        <PrimaryButton type="submit" loading={busy} className="w-auto shrink-0">
          {busy ? 'Joining…' : 'Join'}
        </PrimaryButton>
      </div>
      {error && <div className="mt-2"><ErrorBanner message={error} /></div>}
    </form>
  );
}

// ---------------------------------------------------------------------------

function ScheduleModal({ onClose, onCreated }: { onClose: () => void; onCreated: (room: Room) => void }) {
  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState('');
  const [datetime, setDatetime] = useState('');
  const [duration, setDuration] = useState(60);
  const [camera, setCamera] = useState(true);
  const [audio, setAudio] = useState(true);
  const [screenShare, setScreenShare] = useState(true);
  const [candidateEmails, setCandidateEmails] = useState<string[]>([]);
  const [newEmail, setNewEmail] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !purpose.trim() || !datetime) return;
    setBusy(true);
    setError(null);
    try {
      const { room } = await roomsApi.create({
        title: title.trim(),
        purpose: purpose.trim(),
        scheduledAt: new Date(datetime).toISOString(),
        durationMinutes: duration,
        eligibility: { camera, audio, screenShare },
        allowedEmails: candidateEmails,
      });
      onCreated(room);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create room');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-100">Schedule Interview</h2>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={create} className="space-y-4" noValidate>
          {error && <ErrorBanner message={error} />}

          <Field label="Title">
            <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. System Design: URL Shortener" aria-required />
          </Field>
          <Field label="Purpose">
            <TextInput value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Senior backend screening" aria-required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date & time (UTC)">
              <TextInput type="datetime-local" value={datetime} onChange={(e) => setDatetime(e.target.value)} aria-required />
            </Field>
            <Field label="Duration (minutes)">
              <SelectInput value={String(duration)} onChange={(e) => setDuration(Number(e.target.value) || 60)} aria-label="Duration">
                <option value="30">30</option>
                <option value="45">45</option>
                <option value="60">60</option>
                <option value="90">90</option>
                <option value="120">120</option>
              </SelectInput>
            </Field>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-slate-300">Eligibility requirements</span>
            <div className="flex gap-4">
              {([
                ['Camera', camera, setCamera],
                ['Audio', audio, setAudio],
                ['Screen share', screenShare, setScreenShare],
              ] as const).map(([label, val, setter]) => (
                <label key={label} className="flex items-center gap-2 text-sm text-slate-300">
                  <input
                    type="checkbox"
                    checked={val}
                    onChange={(e) => setter(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-800 accent-emerald-500"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          {candidateEmails.length > 0 ? (
              <div className="flex flex-wrap gap-2 mb-3 text-xs text-slate-400">
                {candidateEmails.map((e, i) => (
                  <span
                    key={i}
                    className="rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-[10px]"
                  >
                    {e}
                    <button
                      onClick={() => setCandidateEmails(
                        candidateEmails.filter((_, idx) => idx !== i)
                      )}
                      className="ml-1 text-rose-400 hover:text-rose-300 text-[1px]"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            <div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-300">
                  Add candidate emails
                </label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="type email..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:ring-2 focus:border-emerald-400 focus:ring-emerald-400/30"
                  />
                  <PrimaryButton
                    onClick={() => {
                      if (newEmail.trim() && !candidateEmails.includes(newEmail.trim())) {
                        setCandidateEmails((prev) => [...prev, newEmail.trim()]);
                        setNewEmail('');
                      }
                    }}
                    className="w-auto shrink-0"
                  >
                    +Add
                  </PrimaryButton>
                </div>
              </div>
              {candidateEmails.length > 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  {candidateEmails.length} candidate{'s'.substring(0, 0)}
                </p>
              )}
            </div>

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500">
              Cancel
            </button>
            <PrimaryButton type="submit" loading={busy} className="w-auto">
              {busy ? 'Creating…' : 'Create room'}
            </PrimaryButton>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function RoomCard({
  room,
  isInterviewer,
  onChanged,
}: {
  room: Room;
  isInterviewer: boolean;
  onChanged: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const inviteUrl = `${VITE_API_URL}/join/${room.inviteCode}`;

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable — no-op */
    }
  }

  async function run(action: string, fn: () => Promise<unknown>) {
    setBusyAction(action);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed');
    } finally {
      setBusyAction(null);
    }
  }

  const eligibility: string[] = [];
  if (room.eligibility?.camera) eligibility.push('Camera');
  if (room.eligibility?.audio) eligibility.push('Audio');
  if (room.eligibility?.screenShare) eligibility.push('Screen share');

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 transition hover:border-slate-700">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-block h-2.5 w-2.5 rounded-full ${STATUS_DOT[room.status] ?? 'bg-slate-500'}`} />
            <Link to={`/room/${room.id ?? room._id}`} className="font-semibold text-slate-100 hover:text-emerald-400">
              {room.title}
            </Link>
            <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
              {statusLabel(room.status)}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-400">{room.purpose}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
            <span>
              {isInterviewer
                ? room.candidate
                  ? `Candidate: ${room.candidate.name}`
                  : 'Waiting for candidate…'
                : `Interviewer: ${room.interviewer?.name ?? '—'}`}
            </span>
            <span>•</span>
            <span>{formatDate(room.scheduledAt)} UTC</span>
            <span>•</span>
            <span>{room.durationMinutes} min</span>
            {eligibility.length > 0 && (
              <>
                <span>•</span>
                <span className="flex flex-wrap gap-1">
                  {eligibility.map((e) => (
                    <span key={e} className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                      {e}
                    </span>
                  ))}
                </span>
              </>
            )}
          </div>

          {/* Start-request alert (interviewer sees when a candidate is ready) */}
          {isInterviewer && room.startRequestedByCandidate && room.status !== 'live' && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-300">
              <Play size={13} />
              Candidate is ready — approve and start the interview.
            </div>
          )}

          {error && <div className="mt-2"><ErrorBanner message={error} /></div>}
        </div>

        {/* Actions */}
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex gap-2">
            {isInterviewer && room.status !== 'live' && room.status !== 'completed' && (
              <button
                onClick={() => run('start', () => roomsApi.updateStatus(room.id!, 'live'))}
                disabled={busyAction != null}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                <Play size={13} /> {busyAction === 'start' ? 'Starting…' : 'Start now'}
              </button>
            )}
            {isInterviewer && room.status === 'live' && (
              <button
                onClick={() => run('complete', () => roomsApi.updateStatus(room.id!, 'completed'))}
                disabled={busyAction != null}
                className="flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-400 disabled:opacity-60"
              >
                <Check size={13} /> Mark completed
              </button>
            )}
            <Link
              to={`/room/${room.id ?? room._id}`}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-700"
            >
              Open room
            </Link>
          </div>

          {/* Interviewer: copy invite link + candidate: request to start */}
          {isInterviewer ? (
            <button
              onClick={copyInvite}
              className="flex items-center gap-1.5 text-xs text-slate-400 transition hover:text-emerald-300"
            >
              {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
              {copied ? 'Copied!' : 'Copy invite link'}
              <span className="hidden font-mono text-[10px] text-slate-500 lg:inline">{room.inviteCode}</span>
            </button>
          ) : room.status !== 'completed' && !room.startRequestedByCandidate ? (
            <button
              onClick={() => run('request', () => roomsApi.requestStart(room.id!))}
              disabled={busyAction != null}
              className="flex items-center gap-1.5 text-xs text-slate-400 transition hover:text-emerald-300 disabled:opacity-60"
            >
              <CopyPlus size={12} />
              {busyAction === 'request' ? 'Requesting…' : 'Request to start'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
