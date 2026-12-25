import express, { type Express, type Request, type Response } from 'express';
import http from 'http';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import { Server } from 'socket.io';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { healthRouter } from './routes/health.routes';
import { authRouter } from './routes/auth.routes';
import roomRouter from './routes/room.routes';
import { requestLogger } from './middlewares/requestLogger.middleware';
import { errorMiddleware } from './middlewares/error.middleware';
import { notFoundHandler } from './middlewares/notFound.middleware';
import { initSocket } from './socket/socket';
import { initRoomSocket } from './socket/roomSocket';
import { initYjsSocket } from './socket/yjsSocket';
import { setSocketBus } from './socketBus';

export function createApp(): { app: Express; server: http.Server; io: Server } {
  const app = express();
  app.set('trust proxy', 1);
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
  });

  // --- Middleware, in this exact order (each line earns its place) ---
  app.use(helmet());                          // sensible security headers (CSP, HSTS, …)
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true })); // lock cross-origin requests to our SPA
  app.use(cookieParser());                    // req.cookies ← the httpOnly JWT lives here
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(requestLogger);                     // structured JSON logs, one line per request

  // --- API routes ---
  app.get('/health', (_req: Request, res: Response) => res.status(200).end('ok')); // Render's health check path (cheap: no DB)
  app.use('/api/health', healthRouter);        // our richer status, used by the UI's status dot

  // Interactive API docs (the OpenAPI contract lives in server/openapi.yaml).
  // Cwd is the server/ folder under both ts-node (dev) and node dist (prod),
  // so look there first, then fall back to the repo root (root-scripted runs).
  const specCandidates = [
    path.resolve(process.cwd(), 'openapi.yaml'),
    path.resolve(process.cwd(), '..', 'openapi.yaml'),
  ];
  const specPath = specCandidates.find((p) => existsSync(p));
  if (specPath) {
    const spec = yaml.load(readFileSync(specPath, 'utf8')) as Record<string, unknown> | undefined;
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec ?? null));
  } else {
    // Spec missing (e.g. stripped from a container image) — degrade, don't crash.
    app.get('/api/docs', (_req, res) => res.status(404).json({ message: 'API docs not available' }));
  }

  app.use('/api/auth', authRouter);
  app.use('/api/rooms', roomRouter);

  // --- Static build (production only) ---
  // Express serving the built SPA = one origin. In dev, the client lives on
  // Vite's :5173 and proxies /api + /socket.io to us.
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (env.NODE_ENV === 'production' && existsSync(clientDist)) {
    app.use(express.static(clientDist));
    // Any non-API, non-socket path that doesn't match a real file →
    // let React Router handle it client-side.
    app.get(/^(?!\/(api|socket\.io|health)).*/i, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  // 404 + error handlers MUST be registered last
  app.use(notFoundHandler);
  app.use(errorMiddleware);

  initSocket(io);
  initRoomSocket(io);
  initYjsSocket(io);
  setSocketBus(io); // services can now fan out room events (request-start, …)

  return { app, server, io };
}
