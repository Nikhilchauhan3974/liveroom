import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { roomsApi, type Room, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PrimaryButton, ErrorBanner } from '../components/form';

/**
 * Dashboard — lists rooms for the authenticated user.
 * Interviewers see their created rooms + "Create Room" button.
 * Candidates see rooms they've joined.
 */
export default function RoomsPage() {
  const { user } = useAuth();

  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');

  useEffect(() => {
    loadRooms();
  }, []);

  async function loadRooms() {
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
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const data = await roomsApi.create(newTitle.trim(), candidateEmail ? [candidateEmail] : []);
      setRooms([data.room, ...rooms]);
      setNewTitle('');
      setCandidateEmail('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create room');
    } finally {
      setCreating(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold tracking-tight">
          {user?.role === 'interviewer' ? 'Your Interviews' : 'Your Interviews'}
        </h1>
        {user?.role === 'interviewer' && (
          <form onSubmit={handleCreate} className="flex gap-2" noValidate>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Interview title (e.g., System Design: URL Shortener)"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:ring-2 focus:border-emerald-400 focus:ring-emerald-400/30"
              aria-label="New room title"
            />
            {user?.role === 'interviewer' && (
              <input
                type="email"
                value={candidateEmail}
                onChange={(e) => setCandidateEmail(e.target.value)}
                placeholder="Candidate email (optional, for allowedEmails)"
                className="ml-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:ring-2 focus:border-emerald-400 focus:ring-emerald-400/30"
                aria-label="Candidate email"
              />
            )}
            <PrimaryButton type="submit" loading={creating}>
              {creating ? 'Creating…' : 'Create Room'}
            </PrimaryButton>
          </form>
        )}
      </div>

      {error && <ErrorBanner message={error} />}

      {rooms.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center">
          {user?.role === 'interviewer' ? (
            <>
              <h2 className="text-lg font-semibold text-slate-100">No interviews yet</h2>
              <p className="mt-2 text-sm text-slate-400">
                Create your first interview room above to get started.
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold text-slate-100">No interviews yet</h2>
              <p className="mt-2 text-sm text-slate-400">
                When an interviewer invites you, the room will appear here.
              </p>
            </>
          )}
        </div>
      ) : (
        <ul className="space-y-3" role="list">
          {rooms.map((room) => (
            <li
              key={room.id ?? room._id}
              className="group rounded-xl border border-slate-800 bg-slate-900/50 p-4 transition:hover:border-slate-700"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <Link
                    to={user?.role === 'interviewer' ? `/room/${room.id ?? room._id}` : `/room/${room.id ?? room._id}`}
                    className="font-semibold text-slate-100 hover:text-emerald-400 truncate block"
                  >
                    {room.title}
                  </Link>
                  <div className="mt-1 flex items-center gap-3 text-sm text-slate-400">
                    <span className="flex items-center gap-1">
                      <span className={`inline-flex h-2 w-2 rounded-full ${
                        room.status === 'active' ? 'bg-emerald-400' :
                        room.status === 'completed' ? 'bg-slate-400' : 'bg-rose-400'
                      }`} />
                      <span className="capitalize">{room.status}</span>
                    </span>
                    <span>•</span>
                    <span>
                      {user?.role === 'interviewer'
                        ? room.candidate
                          ? `Candidate: ${room.candidate.name}`
                          : 'Waiting for candidate…'
                        : `Interviewer: ${room.interviewer.name}`}
                    </span>
                    <span>•</span>
                    <span>Invite: <code className="font-mono text-xs bg-slate-800 px-1 rounded">{room.inviteCode}</code></span>
                  </div>
                </div>
                {user?.role === 'interviewer' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to={`/room/${room.id ?? room._id}`}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-100 hover:bg-slate-700 transition"
                    >
                      Open
                    </Link>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
