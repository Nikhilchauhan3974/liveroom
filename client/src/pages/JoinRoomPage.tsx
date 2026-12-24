import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { roomsApi, type RoomPublic, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PrimaryButton, ErrorBanner } from '../components/form';

/**
 * Candidate's view of an invite link.
 * Public — no auth required. The invite code IS the secret.
 */
export default function JoinRoomPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [inviteCode, setInviteCode] = useState('');
  const [room, setRoom] = useState<RoomPublic | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Parse invite code from URL: /join/:inviteCode
  useEffect(() => {
    const code = window.location.pathname.split('/join/')[1]?.toUpperCase();
    if (code) {
      setInviteCode(code);
      loadRoom(code);
    }
  }, []);

  async function loadRoom(code: string) {
    setLoading(true);
    setError(null);
    try {
      const data = await roomsApi.getByInviteCode(code);
      setRoom(data.room);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid or expired invite link');
    } finally {
      setLoading(false);
    }
  }

  async function handleJoin() {
    if (!room) return;
    setJoining(true);
    setError(null);
    try {
      await roomsApi.join(room.id);
      navigate(`/room/${room.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Not logged in — redirect to login with redirect back here
        navigate('/login', { state: { from: `/join/${inviteCode}` } });
      } else {
        setError(err instanceof ApiError ? err.message : 'Could not join room');
      }
    } finally {
      setJoining(false);
    }
  }

  async function handleLoginAndJoin() {
    navigate('/login', { state: { from: `/join/${inviteCode}` } });
  }

  async function handleSignupAndJoin() {
    navigate('/signup', { state: { from: `/join/${inviteCode}` } });
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-10">
      <Link to="/" className="mb-8 text-2xl font-bold tracking-tight">
        Live<span className="text-emerald-400">Room</span>
      </Link>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        {room ? (
          <>
            <h1 className="text-lg font-semibold text-slate-100">{room.title}</h1>
            <p className="mt-1 text-sm text-slate-400">
              Interviewer: <span className="font-medium">{room.interviewer.name}</span>
            </p>
            <p className="mt-1 text-sm text-slate-400">
              Status: <span className="font-medium capitalize">{room.status}</span>
            </p>
            {room.candidate ? (
              <p className="mt-1 text-sm text-slate-400">
                Candidate: <span className="font-medium">{room.candidate.name}</span> (joined)
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-400">Waiting for candidate to join…</p>
            )}

            {error && <ErrorBanner message={error} />}

            <div className="mt-5 space-y-3">
              {user ? (
                user.role === 'candidate' ? (
                  <PrimaryButton onClick={handleJoin} loading={joining}>
                    {joining ? 'Joining…' : 'Join this interview'}
                  </PrimaryButton>
                ) : (
                  <p className="text-center text-sm text-slate-400">
                    Interviewers cannot join as candidates.
                  </p>
                )
              ) : (
                <>
                  <PrimaryButton onClick={handleLoginAndJoin}>Sign in to join</PrimaryButton>
                  <PrimaryButton onClick={handleSignupAndJoin}>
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