# LiveRoom — Real-Time Technical Interview Platform

LiveRoom lets an interviewer and a candidate interview **live in the browser**:
chat, a collaborative code editor (Yjs over Socket.IO), shared timer, presence,
typing indicators, and private interviewer notes that never reach the candidate.

> Status: **Phase 2 complete** — architecture, data models, health endpoint,
> and full authentication (signup/login/logout/me, httpOnly JWT cookie, roles,
> rate limiting, socket handshake auth, Jest + Socket.IO tests, Swagger docs).
> Phases 3–7 build on top of this.

## Architecture

```
Browser (React SPA)
   │  HTTPS + WebSocket  (single origin — cookies just work)
   ▼
Express 5 (Node + TypeScript)
   ├── REST  /api/auth, /api/rooms, /api/health
   ├── Socket.IO  (chat, presence, typing, Yjs doc updates, timer sync)
   │        │
   │        └── in-memory Yjs document per room (y-socket.io)
   ▼
MongoDB Atlas (Mongoose models: User, Room, ChatMessage)
```

**Key design decision — one origin:** Express serves the built React app,
so the browser sees a single site. httpOnly JWT cookies and the Socket.IO
upgrade share that origin: no CORS headaches in production, and
`SameSite=Lax` cookies work without any `credentials` flags.

### Folder structure (server)

```
server/src
├── index.ts            # process entry: Mongo + HTTP + graceful shutdown
├── app.ts              # Express app factory (testable, no listen side effects)
├── db.ts               # Mongo connection lifecycle
├── config/env.ts       # Zod-validated env — fails fast on bad config
├── models/             # Mongoose: user, room, chat
├── routes/             # thin routers: health, auth (stub), room (stub)
├── controllers/        # HTTP ⇄ service translation only
├── services/           # business logic + permission checks (Phase 2/3)
├── middlewares/        # error handler, 404, (later: auth, rate-limit)
├── socket/             # Socket.IO events + auth handshake
└── utils/              # AppError and friends
```

### Data models

| Model | Purpose | Privacy notes |
|---|---|---|
| `User` | account + role (`interviewer`/`candidate`) | `password` is `select: false`; bcrypt-hashed in a pre-save hook |
| `Room` | one interview session, shareable `code` | `notes` is `select: false` → invisible unless the requester is the interviewer |
| `ChatMessage` | persisted chat for reconnection | composite index `{ room, createdAt }` = one indexed scan to restore history |

## Getting started

```bash
# 1. environment
cp .env.example .env       # then fill in MONGO_URI + JWT_SECRET
# generate a secret: node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"

# 2. install (root, server, client)
npm install
npm install --prefix server
npm install --prefix client

# 3. run both — terminal 1: throwaway DB, terminal 2: Express + Vite
npm run memory-db --prefix server
npm run dev                # server logs + client on :5173
```

Open http://localhost:5173 — the landing page shows a **live backend
status dot** (green = Mongo reachable, amber = server up but DB down,
red = server unreachable). That same call is what Render's health check makes.

### Database (zero-setup default, or Atlas when you want persistence)

**No login is required to start.** The shipped `.env` points at a local
in-memory MongoDB on port 27017:

| Option | How | Persistence |
|---|---|---|
| In-memory DB (default) | `npm run memory-db --prefix server` (keep it running) | Gone when the process closes |
| Free Atlas M0 cluster | create at mongodb.com (free login), copy the SRV string into `.env` | Permanent |

Create a free **M0 cluster** (Atlas → New Cluster → Free) **only** when you
want data to survive, or when we deploy in Phase 7: make a `liveroom` DB
user with `ReadWrite`, allow your IP, and swap `MONGO_URI` to the SRV string.

### Testing (Phase 2+)

```bash
npm test --prefix server   # Jest: in-memory MongoDB + the real app, one process
```

Covers validation, signup/login/logout/me, httpOnly cookie flags, the
no-enumeration error, tampered-token rejection, Socket.IO handshake auth,
and the rate limiter — the same suite Phase 6's CI will run on every push.

Optional manual smoke test (server running): `node test-phase2.mjs`.

### API docs

With the server running: open **http://localhost:3000/api/docs** — interactive
Swagger UI generated from `server/openapi.yaml`.

### Deploy to Render

**Free-tier limits (checked 2026-12):**
- Web service: **512 MB RAM**, shared <1 vCPU, **spins down after 15 min idle**
  (~1 min cold-start on the next request).
- 750 free instance-hours/month, 5 GB egress, 500 build minutes.
- Atlas M0: 0.5 GB data storage, shared 2 vCPUs — plenty for this project.
- **Verdict:** fine for a portfolio project. Interviews need two people
  online at the same time, so the sleep only matters for the *first* page
  load after inactivity (a ~1-minute cold start).

Render plan (Phase 7 executes this):
1. **Web service** with a single Dockerfile: build `client`, build `server`,
   run `node server/dist/index.js` which serves `client/dist`.
2. Environment: `MONGO_URI`, `JWT_SECRET` (64-hex), `NODE_ENV=production`.
3. Health check path: `/api/health`.
4. GitHub Actions runs lint + tests + build on every push (Phase 6),
   so only green code reaches Render.

## Phase roadmap

1. ✅ Architecture, models, skeleton + health endpoint
2. ✅ Auth (signup/login/logout/me, httpOnly JWT cookie, roles, rate limiting, tests)
3. Rooms, invite links, chat + presence
4. Yjs collaborative editor
5. Timer, private notes/rating, reconnection
6. Tests (auth, permissions, sockets), security review, Docker + Nginx, CI
7. Production deploy + final README
8. *(optional)* server-side AI interview summary

## Interview questions to ask yourself

- Why one origin? (cookie auth, CORS, SameSite)
- Why `select: false` on password *and* notes? (defence in depth)
- What happens to a Socket.IO client when the page reloads mid-interview?
  (reconnection restores state from Mongo + Yjs doc snapshot)
