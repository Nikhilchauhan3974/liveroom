# Phase 1: Architecture & Skeleton

## Folder Structure
We will use a mono-repo approach with `client` and `server` folders to keep code organized but close.

```text
/LiveRoom
├── /client           # React + Vite + TypeScript + Tailwind + Monaco
│   └── src
│       ├── components/  # HealthStatus, ProtectedRoute, form primitives
│       ├── lib/         # api.ts (fetch wrapper), auth.tsx (AuthContext)
│       ├── pages/       # Home, Login, Signup, Dashboard
│       └── main.tsx / App.tsx
├── /server           # Node.js + Express + TypeScript
│   └── src
│       ├── index.ts      # entry: Mongo + HTTP + graceful shutdown
│       ├── app.ts        # Express app factory (middleware order documented)
│       ├── db.ts
│       ├── config/env.ts # Zod-validated env
│       ├── models/       # user, room, chat
│       ├── routes/       # thin routers: health, auth, room
│       ├── controllers/  # HTTP ⇄ service translation
│       ├── services/     # auth.service (Phase 2), room.service (Phase 3)
│       ├── validators/   # Zod schemas + validateBody middleware
│       ├── middlewares/  # error, 404, auth (JWT cookie), rate-limit, pino logger
│       ├── socket/       # Socket.IO with JWT handshake auth
│       ├── types/        # AuthPrincipal, Express.Request augmentation
│       └── utils/        # AppError
├── server/openapi.yaml   # Swagger contract (served at /api/docs)
├── .env.example
└── README.md
```

## Data Models (Mongoose)
1. **User**: `email`, `password` (hashed), `role` ('interviewer' | 'candidate')
2. **Room**: `roomId` (unique ID), `interviewerId`, `candidateId` (optional), `code`, `chatHistory`, `timer`, `interviewerNotes`
3. **ChatMessage**: `roomId`, `senderId`, `content`, `timestamp`

## Design Choices
- **Monorepo**: Easier to manage one set of environment variables and common types.
- **Express + React as one origin**: Simplifies CORS and auth cookie handling significantly, perfect for a production-quality MVP on Render.
- **Socket.IO**: The industry standard for real-time bi-directional communication with robust fallback mechanisms (long polling).

## Deployment (Render)
- Render Free-Tier Limitations:
    - **Memory/CPU**: Shared, low limits. Good for hobby projects.
    - **Hibernation**: Apps spin down after 15 mins of inactivity.
    - **MongoDB Atlas**: The free M0 cluster is sufficient for this project.
    - **Verdict**: Perfectly fine for a student portfolio project.

## Next Steps
1. Initialize `client` (Vite) and `server` (Node/Express).
2. Setup basic folder structure.
3. Configure `package.json` scripts to build React and serve it from Express.
