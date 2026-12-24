import mongoose from 'mongoose';
import { env } from './config/env';

/**
 * Connect to MongoDB.
 *
 * We do NOT crash the server if Mongo is briefly unreachable at boot
 * (cold starts, Render hibernation, Atlas maintenance): the connection
 * object keeps retrying, and GET /api/health reports 503 "degraded"
 * until it comes back. Render will keep the app up; requests that need
 * the DB simply fail fast with a clear error until it's healthy.
 */
export function connectDB(): Promise<typeof mongoose> {
  mongoose.connection.on('connected', () => console.log('✅ Mongo: connected'));
  mongoose.connection.on('error', (err) => console.error('❌ Mongo error:', err.message));
  mongoose.connection.on('disconnected', () => console.warn('⚠️ Mongo: disconnected'));

  // serverSelectionTimeoutMS: give up per-attempt quickly so health
  // checks respond in ~2s instead of 30s.
  return mongoose.connect(env.MONGO_URI, {
    serverSelectionTimeoutMS: 5_000,
  });
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}
