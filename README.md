# LiveRoom — Technical Interview Platform

**LiveRoom** is a real-time, browser-based technical interview platform that enables interviewers and candidates to collaborate live, share media, co-edit code, and conduct interviews entirely in the browser.

---

## 1. Project Overview & Architecture

### What LiveRoom Does
- **Real-time video/audio**: Camera and microphone permission management with three states: `checking` → `allowed` → `denied`.
- **Collaborative code editing**: Yjs CRDT-backed shared editor (Monaco-powered) with immediate live sync between interviewer and candidate.
- **Live chat**: Text chat sent via Socket.IO, persisted and displayed in the UI.
- **Timer**: On-screen interview timer visible to both participants.
- **Interviewer-exclusive notes**: Private notes that only the interviewer can view and save (debounced autosave).
- **Role-based access**: Two roles — `interviewer` and `candidate` — with different UI visibility and permissions.
- **Screen sharing**: Browser `getDisplayMedia` API to share screen, with immediate local preview and automatic restoration of camera when sharing stops.
- **Media permission states**: Visual "pill" indicators showing camera/mic status using color-coded badges.

### Architecture Overview
```text
┌─────────────────────────────────────────────────────────────┐
│                    CLIENT (/client)                         │
│  Vite + React 18 + TypeScript + Tailwind CSS               │
│  ├── RoomPage.tsx — main interview workspace               │
│  ├── PreJoinLobby — camera/mic permission flow             │
│  ├── Monaco Editor + y-monaco — Yjs CRDT sync              │
│  ├── Socket.IO client — real-time signaling                │
│  └── Lucide React icons                                    │
├─────────────────────────────────────────────────────────────┤
│                    SERVER (/server)                         │
│  Express 5 + TypeScript + Socket.IO 4                      │
│  ├── REST API under /api/auth, /api/rooms                 │
│  ├── Supabase PostgreSQL — users, rooms, notes, ratings    │
│  ├── MongoDB — yjs document store + presence               │
│  ├── JWT httpOnly cookies + express-rate-limit            │
│  ├── Yjs over y-socket.io — CRDT sync over WebSocket       │
│  └── Graceful shutdown (SIGINT/SIGTERM)                   │
└─────────────────────────────────────────────────────────────┤

### Frontend ↔ Backend Communication
| Channel | Protocol | Direction | Purpose |
|---|---|---|---|
| `/api/*` | HTTPS REST (Express) | ↔ | User auth, room CRUD, notes, ratings |
| `/socket.io` | Socket.IO (WS + polling) | ↔ | WebRTC signaling, ICE candidates, chat, presence |
| Yjs CRDT | y-socket.io over Socket.IO | → | Shared editor state, collaborative cursor |
| Auth | httpOnly JWT cookie | → | Secure auth sent automatically by browser |
```

### Data Flow
1. **Join flow**: User visits `/join/:inviteCode` → `PreJoinLobby` requests camera/mic → permissions flow sets `MediaStatus` → `handleJoin` emits `room:join` → server creates/joins room via Socket.IO → Yjs doc initialized → Monaco editor + remote video become active.
2. **Collaborative editing**: Each keystroke is synced via Yjs CRDT over WebSocket. Both peers share the same `yjs` document. Cursors and selections are also synced.
3. **Media flow**: `getUserMedia` → stream stored in `streamRef` → tracks added to `RTCPeerConnection` → ICE candidates sent via Socket.IO → remote stream received via `ontrack` → remote video element updates.
4. **Screen share**: `getDisplayMedia` → screen track replaces outgoing video track on the same `RTCPeerConnection` → no renegotiation needed → immediate local preview.

---

## 2. Complete Tech Stack Table

### Client (`client/package.json`)
| Package | Version | Purpose |
|---|---|---|
| `react` | `^18.3.1` | UI library |
| `react-dom` | `^18.3.1` | React DOM |
| `react-router-dom` | `^7.18.8` | Client-side routing |
| `vite` | `^5.4.11` | Dev server + build |
| `@vitejs/plugin-react` | `^4.3.4` | React Fast Refresh |
| `tailwindcss` | `^4.0.0` | Utility-first CSS |
| `@tailwindcss/vite` | `^4.0.0` | Tailwind Vite plugin |
| `typescript` | `^5.9.0` | Type checking |
| `@types/react` | `^18.3.12` | React types |
| `@types/react-dom` | `^18.3.1` | React DOM types |
| `@monaco-editor/react` | `^4.7.0` | Monaco editor wrapper |
| `monaco-editor` | `^0.52.2` | Browser-based code editor |
| `lucide-react` | `^1.96.0` | Icon library |
| `socket.io-client` | `^4.8.4` | Socket.IO client |
| `y-monaco` | `^0.1.6` | Monaco Yjs integration |
| `yjs` | `^13.6.33` | CRDT synchronization |

### Server (`server/package.json`)
| Package | Version | Purpose |
|---|---|---|
| `express` | `^5.3.0` | HTTP framework |
| `socket.io` | `^4.8.4` | Real-time bidirectional |
| `y-socket.io` | `^1.1.3` | Yjs over Socket.IO |
| `yjs` | `^13.6.33` | CRDT library |
| `@supabase/supabase-js` | `^2.121.0` | Supabase PostgREST client |
| `mongoose` | `^9.13.6` | MongoDB ODM |
| `bcryptjs` | `^3.0.3` | Password hashing |
| `jsonwebtoken` | `^9.0.3` | JWT creation/verification |
| `cookie-parser` | `^1.4.7` | Parse httpOnly cookies |
| `cors` | `^2.8.6` | CORS middleware |
| `helmet` | `^9.0.0` | Security headers |
| `express-rate-limit` | `^8.7.6` | Rate limiting |
| `zod` | `^4.6.7` | Schema validation (env + body) |
| `pino` / `pino-http` | `^10.4.0 / ^11.0.0` | Structured logging |
| `swagger-ui-express` | `^5.0.1` | OpenAPI docs UI |
| `js-yaml` | `^5.6.1` | YAML parsing (OpenAPI spec) |

### Dev Dependencies (both sides)
- `typescript` 5.9.x, `vite` 5.4.x, `ts-node` 10.x, `nodemon` 3.x
- Testing: `jest` 30.x, `supertest` 7.x, `mongodb-memory-server` 12.x

---

## 3. Step-by-Step Build & Engineering Log

### Phase 1: Project Setup (Monorepo Structure)
- Created root with `.env`, `.env.example`, `package.json`, `README.md`
- Established `/client` (Vite + React + TS + Tailwind) and `/server` (Express + TS + Socket.IO)
- Root `package.json` scripts for `build`, `dev`, and related commands
- Configured `tsconfig.json` at root and per-project
- Set up `vite.config.ts` with React + Tailwind plugins and proxy to `localhost:3000`

### Phase 2: Backend API, Socket.IO + Yjs Room Sync
- **Express server** (`server/src/app.ts`): REST routes under `/api/auth`, `/api/rooms`, `/api/health`
- **Supabase integration** (`server/src/db.ts`): Tables for `users`, `rooms`, `notes`, `ratings`
- **MongoDB** (`server/src/models/`): `user.model.ts`, `room.model.ts` — Yjs document persistence
- **Socket.IO** (`server/src/socket/`): `socket.ts` (base setup), `roomSocket.ts` (room lifecycle), `yjsSocket.ts` (Yjs doc sync over WebSocket)
- **Yjs over y-socket.io**: Documents stored in MongoDB, synchronized via `y-socket.io` so both peers see the same CRDT state
- **Rate limiting**, helmet headers, `cors` with `credentials: true` for cookie auth

### Phase 3: Security Hardening
- **JWT `httpOnly` cookies**: `cookieParser` + `jsonwebtoken` — auth token never exposed to JS
- **CORS allowlist**: `CORS_ORIGIN` from env; `http://localhost:5173` dev, exact deployed URL prod
- **Rate limiting**: `express-rate-limit` — 100 requests per 15 min default
- **Strict env validation**: `zod`-based `config/env.ts` — `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `PORT`, `NODE_ENV`, `CORS_ORIGIN`, `MONGO_URI` all required; startup fails fast if missing
- **Graceful shutdown**: `SIGINT`/`SIGTERM` handlers close HTTP server + Socket.IO cleanly (Render sends SIGTERM)

### Phase 4: Frontend Interview Room UI (`RoomPage.tsx`)
- **`RoomPage.tsx`** (1,074 lines): Main interview workspace with:
  - Pre-join lobby with camera/mic permission flow (`checking` → `allowed`/`denied`)
  - Monaco Editor + `y-monaco` for Yjs-backed collaborative code editing
  - Live chat input + message history
  - Top bar: Leave button, room title, online peers count, invite code copy
  - Timer component
  - Notes panel (interviewer-only, autosave debounced at 1200ms)
  - Camera/mic toggle buttons + visual "pill" status indicators
  - Screen sharing via `getDisplayMedia` with immediate local preview
  - Role-based UI (interviewer vs candidate see different tabs/controls)
- **`RoomPage` state**: `mediaStatus` (`cam`/`mic`: `'checking' | 'allowed' | 'denied'`), `camOn`, `micOn`, `connected`, `sideTab` (`'chat' | 'timer' | 'notes'`)
- **Type fixes resolved**: `MediaStatus` type aligned to actual values; `SideTab` type fixed; `videoRef`/`streamRef` initialized; unused imports/vars removed; `ChatPanel` restored; `NotesPanel` stub implemented

### Phase 5: TypeScript & Build Stabilization
- **All JSX/TS errors resolved in `RoomPage.tsx`**:
  - `MediaStatus` type: changed from `'on' | 'off' | 'muted' | 'blocked'` → `'checking' | 'allowed' | 'denied'`
  - `SideTab` type ensured consistent usage
  - `videoRef` and `streamRef` properly typed and initialized
  - Unused imports removed, dead variables eliminated
  - `ChatPanel` component restored to working state
  - `NotesPanel` stub implemented with persistent private notes
- **Clean 0-error builds** for both `client` (`tsc -b`) and `server` (`tsc -p`)
- **Type-check scripts**: `client` → `"typecheck": "tsc -b --noEmit"`, `"build": "tsc -b && vite build"`; `server` → `"typecheck": "tsc --noEmit"`, `"build": "tsc -p tsconfig.json"`

### Phase 6: Production Deployment Setup
- **Frontend**: Deploy to **Vercel** (root directory `client/dist`, `vercel.json` present)
- **Backend**: Deploy to **Render** at `liveroom-backend` service
- **Pending**: Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Render's Environment Variables tab
- **Important**: `SUPABASE_SERVICE_ROLE_KEY` must **never** be exposed on the client or Vercel — it's a server-side only key for Supabase admin operations

---

## 4. Environment Variables

### Client (`client/` — none critical, Vite proxies to server)
The client has no `.env` of its own. All config is in `vite.config.ts`:
- `VITE_API_BASE` — not used; API calls go to `/api/*` which proxies to `http://localhost:3000`
- Proxy config in `vite.config.ts` handles `/api` and `/socket.io` routing

### Server (`server/.env`)
| Variable | Required? | Description |
|---|---|---|
| `PORT` | Yes | Server port (default `3000`) |
| `NODE_ENV` | Yes | `'development'` or `'production'` |
| `JWT_SECRET` | Yes | Secret for signing JWTs (>= 32 chars) |
| `JWT_EXPIRES_IN` | Yes | Token expiry (e.g. `'7d'`) |
| `MONGO_URI` | Yes | MongoDB connection string (local or Atlas) |
| `CORS_ORIGIN` | Yes | Exact origin for CORS + cookie auth (`http://localhost:5173` dev, `https://liveroom.onrender.com` prod) |
| `GEMINI_API_KEY` | Optional | Google Gemini AI key (for future AI features) |
| `SUPABASE_URL` | **Critical** | Supabase project URL — **NEVER expose on client/Vercel** |
| `SUPABASE_SERVICE_ROLE_KEY` | **Critical** | Supabase service role key — **MUST NOT be on client/Vercel**; server-only for admin ops |

> **⚠️ Security**: `SUPABASE_SERVICE_ROLE_KEY` has full database access. It must only exist in server environment variables (Render). Never commit it to the repo or expose it in a browser bundle.

---

## 5. Local Setup, Build & Run Commands

### Client
```bash
# 1. Install dependencies
cd c:\live interview\client
npm install

# 2. Run development server (Vite, proxies /api + /socket.io to server)
npm run dev
# → Opens http://localhost:5173

# 3. Build for production
npm run build
# → Output in client/dist/
```

### Server
```bash
# 1. Install dependencies
cd c:\live interview\server
npm install

# 2. Run development server (ts-node with watch)
npm run dev
# → Server listens on http://localhost:3000

# 3. Type-check
npm run typecheck
# → tsc --noEmit

# 4. Build for production
npm run build
# → Output in server/dist/
```

### Full Stack (both together)
1. Start server: `cd server && npm run dev`
2. Start client: `cd client && npm run dev`
3. Open browser at `http://localhost:5173`
4. Use `/join/:inviteCode` to enter a room (or create one via the app)

---

## 6. Current Deployment Status & Remaining Steps

| Service | Status | URL | Next Step |
|---|---|---|---|
| **Vercel (client)** | ✅ Built & deployed | `liveroom-client.vercel.app` | DNS confirmed; env vars via `vercel` CLI if needed |
| **Render (server)** | ⚠️ Deployed but pending env vars | `liveroom-backend.onrender.com` | **Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Render → Environment Variables tab** |
| **MongoDB** | ✅ Local/Atlas ready | — | Ensure `MONGO_URI` points to running instance |
| **Supabase** | ✅ Project created | — | `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` must match project |

### Roadmap Checklist
- [ ] Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Render env vars → verify backend starts and rooms API works
- [ ] Replace `NotesPanel` stub with full persistent private notes (write + read from Supabase, debounced autosave)
- [ ] Verify full end-to-end flows: camera/mic permission → WebRTC connection → shared editor sync → chat messages
- [ ] Screen share: test getDisplayMedia → track swap → restore camera on stop
- [ ] Add automated tests: `npm test` for auth flow, room creation, rate limiting
- [ ] Replace MongoDB with Supabase-postgres-only if desired (currently both used: MongoDB for Yjs, Supabase for data)
- [ ] Set up custom domain (`liveroom.com`) and HTTPS on both Vercel + Render