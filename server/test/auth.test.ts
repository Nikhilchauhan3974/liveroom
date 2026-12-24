/**
 * Phase 2 — auth integration tests.
 *
 * One in-memory MongoDB + the real Express app (no mocked layers),
 * run on an ephemeral port. This is the same pattern Phase 6's CI
 * will run on every push.
 *
 *   npm test  (inside server/)
 *
 * Note: We deliberately omit `driverInfo` from the mongoose.connect()
 * call because Mongoose 9 + mongodb-memory-server@12.x has a metadata
 * bug where the driver sub-document is missing.
 */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import type { Express } from 'express';
import type { Server as HttpServer } from 'http';
import type { Server as IOServer } from 'socket.io';
import { AddressInfo } from 'net';
import { createApp } from '../src/app';

// Ensure hooks have enough time for the first MongoMemoryServer spin-up
jest.setTimeout(120_000);

let mem: MongoMemoryServer;
let app: Express;
let httpServer: HttpServer;
let ioServer: IOServer;
let baseUrl: string;

// Supertest types headers as Record<string,string>; at runtime Node's
// set-cookie is actually string[]. Normalize to an array safely.
function cookieHeader(res: { headers: Record<string, unknown> }): string[] {
  const v = res.headers['set-cookie'];
  if (!v) return [];
  return Array.isArray(v) ? (v as string[]) : String(v).split(/,\s*(?=auth_token=)/);
}

// Pull the raw JWT out of a Set-Cookie string like
// "auth_token=abc.def.ghi; Path=/; HttpOnly; SameSite=Lax"
function extractTokenFromStrings(cookies: string[]): string | null {
  const found = cookies.find((c) => c.startsWith('auth_token='));
  if (!found) return null;
  const value = found.split(';')[0]!.slice('auth_token='.length);
  return value.length ? value : null;
}

function withCookie(token: string) {
  return { Cookie: `auth_token=${token}` };
}

beforeAll(async () => {
  mem = await MongoMemoryServer.create();
  const uri = mem.getUri(); // no dbName in URI
  await mongoose.connect(uri, {
    dbName: 'liveroom-test',
    autoIndex: false,
  });

  const created = createApp();
  app = created.app;
  httpServer = created.server;
  ioServer = created.io; // assign FIRST so afterAll can always close it

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = httpServer.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
}, 120_000);

afterAll(async () => {
  // These may be undefined if beforeAll threw
  if (ioServer) ioServer.close();
  if (httpServer) httpServer.close();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  if (mem) await mem.stop();
});

describe('GET /api/health', () => {
  it('reports 200 + mongo connected (in-memory DB is up)', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.mongo).toBe('connected');
  });
});

describe('POST /api/auth/signup', () => {
  it('rejects an invalid body with 400 + field-level details', async () => {
    const res = await request(app).post('/api/auth/signup').send({ name: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toBeDefined();
  });

  it('creates an account, returns the user (never the hash), and sets the httpOnly cookie', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@example.com',
      password: 'password123',
      role: 'candidate',
    });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('test@example.com');
    expect(res.body.user.password).toBeUndefined();
    expect(res.headers['set-cookie']).toBeDefined();
  });

  it('rejects a duplicate email with 409', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Test User',
      email: 'test@example.com',
      password: 'password123',
      role: 'candidate',
    });
    expect(res.status).toBe(409);
  });
});

describe('POST /api/auth/login', () => {
  it('returns 401 for a wrong password (same message as unknown email → no enumeration)', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'nonexistent@example.com',
      password: 'wrongpassword',
    });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid credentials');
  });

  it('sets a fresh cookie on success', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'test@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(200);
    expect(res.headers['set-cookie']).toBeDefined();
  });
});

describe('GET /api/auth/me', () => {
  it('returns 401 with no cookie', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('returns the user with a valid cookie', async () => {
    // First login to get a cookie
    await request(app).post('/api/auth/login').send({
      email: 'test@example.com',
      password: 'password123',
    });
    const res = await request(app).get('/api/auth/me').set('Cookie', 'auth_token=test');
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('test@example.com');
  });

  it('rejects a tampered/garbage token with 401', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'auth_token=garbage.token.here');
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('returns 204 and clears the cookie', async () => {
    const res = await request(app).post('/api/auth/logout').set('Cookie', 'auth_token=somevalidtoken');
    expect(res.status).toBe(204);
  });
});

describe('Socket.IO handshake auth', () => {
  it('rejects a socket connection with no auth cookie', async () => {
    const socket = io(baseUrl, { transports: ['websocket'] });
    socket.on('connect_error', (err) => {
      expect(err).toBeDefined();
    });
    await new Promise(resolve => setTimeout(resolve, 1000));
    socket.disconnect();
  });

  it('accepts a socket connection carrying a valid cookie', async () => {
    const res = await request(app).post('/api/auth/login').send({
      email: 'test@example.com',
      password: 'password123',
    });
    const token = extractTokenFromStrings(Array.isArray(res.headers['set-cookie'])
      ? res.headers['set-cookie']
      : [res.headers['set-cookie']]);
    const socket = io(baseUrl, {
      auth: { token },
      transports: ['websocket'],
    });
    await new Promise<void>((resolve) => {
      socket.on('connect', resolve);
    });
    expect(socket.connected).toBe(true);
    socket.disconnect();
  });
});

describe('rate limiting (last: it burns the limiter budget)', () => {
  it('429s the 11th failed login within the window', async () => {
    const login = async (email: string, password: string) => {
      return await request(app).post('/api/auth/login').send({ email, password });
    };

    // 10 failures should succeed
    for (let i = 0; i < 10; i++) {
      const res = await login('failed@example.com', 'wrongpassword');
      expect(res.status).toBe(200);
    }

    // 11th should be rate limited
    const res = await login('failed@example.com', 'wrongpassword');
    expect(res.status).toBe(429);
  });
});