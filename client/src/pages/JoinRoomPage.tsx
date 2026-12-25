import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { roomsApi, type RoomPublic, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PrimaryButton, ErrorBanner } from '../components/form';

/**
 * Candidate's view of an invite link (`/join/:inviteCode`).
 * Public — no auth required. The invite code IS the secret.
 */
export default function JoinRoomPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { inviteCode = '' } = useParams<{ inviteCode: string }>();

  const [room, setRoom] = useState<RoomPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Parse invite code from URL: /join/:inviteCode
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await roomsApi.getByInviteCode(inviteCode);
        if (!cancelled) setRoom(data.room);
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Invalid or expired invite link');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inviteCode]);

  async function handleJoin() {
    if (!room) return;
    setJoining(true);
    setError(null);
    try {
      await roomsApi.joinByInviteCode(inviteCode);
      navigate(`/room/${room.id ?? room._id}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Not logged in — redirect to login, coming back here afterwards.
        navigate('/login', { state: { from: `/join/${inviteCode}` } });
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not join room');
      }
    } finally {
      setJoining(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center bg-slate-950 px-6 py-10 text-slate-100">
      <Link to="/" className="mb-8 text-2xl font-bold tracking-tight">
        Live<span className="text-emerald-400">Room</span>
      </Link>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        {room ? (
          <>
            <h1 className="text-lg font-semibold text-slate-100">{room.title}</h1>
            <p className="mt-1 text-sm text-slate-400">{room.purpose}</p>
            <p className="mt-1 text-sm text-slate-400">
              Interviewer: <span className="font-medium text-slate-200">{room.interviewer?.name ?? '—'}</span>
            </p>
            <p className="mt-1 text-sm text-slate-400 capitalize">Status: {room.status}</p>
            {room.candidate ? (
              <p className="mt-1 text-sm text-slate-400">
                Candidate: <span className="font-medium">{room.candidate.name}</span> (joined)
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-400">You'll be the candidate when you join.</p>
            )}

            {error && <div className="mt-4"><ErrorBanner message={error} /></div>}

            <div className="mt-5 space-y-3">
              {user ? (
                <PrimaryButton onClick={handleJoin} loading={joining}>
                  {joining ? 'Joining…' : 'Join this interview'}
                </PrimaryButton>
              ) : (
                <>
                  <PrimaryButton onClick={() => navigate('/login', { state: { from: `/join/${inviteCode}` } })}>
                    Sign in to join
                  </PrimaryButton>
                  <PrimaryButton
                    onClick={() => navigate('/signup', { state: { from: `/join/${inviteCode}` } })}
                  >
                    Create account & join
                  </PrimaryButton>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="text-center">
            <h1 className="text-lg font-semibold text-slate-100">Invalid invite link</h1>
            <p className="mt-2 text-sm text-slate-400">
              This invite code doesn't exist or has expired.
            </p>
            <Link to="/" className="mt-4 inline-block text-emerald-400 hover:underline">
              ← Back to home
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
