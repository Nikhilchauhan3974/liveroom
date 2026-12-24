import { Routes, Route, Navigate } from 'react-router-dom';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import RoomsPage from './pages/RoomsPage';
import JoinRoomPage from './pages/JoinRoomPage';
import RoomPage from './pages/RoomPage';
import ProtectedRoute from './components/ProtectedRoute';

/**
 * Route map.
 *
 *   /                    landing (public; shows status dot + links to auth/app)
 *   /login               public
 *   /signup              public
 *   /join/:inviteCode    public (invite IS the secret)
 *   /app                 protected (Phase 3) — room list/creator
 *   /room/:roomId        protected (Phase 3/4) — interview workspace
 */
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/join/:inviteCode" element={<JoinRoomPage />} />

      <Route element={<ProtectedRoute />}>
        <Route path="/app" element={<RoomsPage />} />
        <Route path="/room/:roomId" element={<RoomPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}